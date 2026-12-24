import http from "http";
import { WebSocket, WebSocketServer } from "ws";
import { loadEnv } from "./env";
import { analyzeQuestionWithLLM, streamAnswer } from "./llm";
import {
  autoCorrectQuestion,
  buildAnswerSystemPrompt,
  cleanTranscript,
  QuestionDeduplicator,
} from "./question-utils";
import { transcribeAudio } from "./stt";
import {
  AnswerMode,
  ClientMessage,
  HistoryTurn,
  ProviderId,
  QuestionAnalysis,
  RuntimeConfig,
  ServerMessage,
} from "./types";

loadEnv();

const PORT = Number(
  process.env.PORT || process.env.PARIKIT_WS_PORT || process.env.WS_PORT || 3001
);

function getCapabilities() {
  const openai = Boolean(process.env.OPENAI_API_KEY?.trim());
  const gemini = Boolean(process.env.GEMINI_API_KEY?.trim());
  const deepgram = Boolean(process.env.DEEPGRAM_API_KEY?.trim());
  const defaultProvider: ProviderId = openai
    ? "openai"
    : gemini
    ? "gemini"
    : "ollama";
  return {
    openai,
    gemini,
    ollama: true,
    deepgram,
    whisperStt: openai,
    geminiStt: gemini,
    defaultProvider,
  };
}

function sendJson(ws: WebSocket, msg: ServerMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

async function processQuestionPipeline(opts: {
  ws: WebSocket;
  id: string;
  question: string;
  config: RuntimeConfig;
  history: HistoryTurn[];
  deduplicator: QuestionDeduplicator;
  activeControllers: Map<string, AbortController>;
  existingAnalysis?: QuestionAnalysis;
  startedAt: number;
}): Promise<void> {
  const {
    ws,
    id,
    config,
    history,
    deduplicator,
    activeControllers,
    existingAnalysis,
    startedAt,
  } = opts;

  const cleaned = cleanTranscript(opts.question);
  if (!cleaned) {
    sendJson(ws, {
      type: "ignored",
      id,
      reason: "empty",
      text: "",
      detail: "No speech detected.",
    });
    return;
  }

  // 1. Noise guard + heuristic auto-correction for incomplete spoken questions
  let workingQuestion = cleaned;
  let heuristicCorrected = false;
  if (!config.skipCompletenessCheck) {
    const auto = autoCorrectQuestion(cleaned, history.length > 0);
    if (!auto.canAnswer) {
      sendJson(ws, {
        type: "ignored",
        id,
        reason: "incomplete",
        text: cleaned,
        detail: auto.reason,
      });
      return;
    }
    workingQuestion = auto.question;
    heuristicCorrected = auto.corrected;
  }

  // Cancel any stale in-flight request only if explicitly replaced? Here each request gets its own controller.
  const controller = new AbortController();
  activeControllers.set(id, controller);

  try {
    // 2. Question Analysis + LLM auto-correction
    let analysis = existingAnalysis;
    let effectiveQuestion = workingQuestion;
    let autoCorrected = heuristicCorrected;
    if (!analysis) {
      const analyzeStart = Date.now();
      sendJson(ws, {
        type: "status",
        id,
        stage: "analyzing",
        message: "Analyzing & refining question...",
      });

      analysis = await analyzeQuestionWithLLM(
        cleaned,
        history,
        config,
        controller.signal
      );

      if (controller.signal.aborted) return;

      const llmCorrected = analysis.correctedQuestion
        ? cleanTranscript(analysis.correctedQuestion)
        : "";
      if (llmCorrected) {
        effectiveQuestion = llmCorrected;
        autoCorrected =
          llmCorrected.toLowerCase() !== cleaned.toLowerCase();
      } else if (!config.skipCompletenessCheck && !analysis.isCompleteQuestion && !heuristicCorrected) {
        sendJson(ws, {
          type: "ignored",
          id,
          reason: "incomplete",
          text: cleaned,
          detail: analysis.reason || "No complete question intent detected.",
        });
        return;
      }

      // 3. Duplicate question prevention (against corrected question)
      if (!config.skipDedupe) {
        const dup = deduplicator.isDuplicate(effectiveQuestion);
        if (dup.duplicate) {
          sendJson(ws, {
            type: "ignored",
            id,
            reason: "duplicate",
            text: effectiveQuestion,
            detail: dup.detail,
          });
          return;
        }
      }

      sendJson(ws, {
        type: "analysis",
        id,
        question: effectiveQuestion,
        originalQuestion: autoCorrected ? cleaned : undefined,
        autoCorrected,
        analysis,
        latencyMs: Date.now() - analyzeStart,
      });
    } else if (!config.skipDedupe) {
      const dup = deduplicator.isDuplicate(effectiveQuestion);
      if (dup.duplicate) {
        sendJson(ws, {
          type: "ignored",
          id,
          reason: "duplicate",
          text: effectiveQuestion,
          detail: dup.detail,
        });
        return;
      }
    }

    // Record after accepting so incomplete fragments don't block the full version
    if (!config.skipDedupe) {
      deduplicator.record(effectiveQuestion);
    }

    // 4. Stream Answer Generation
    const answerMode: AnswerMode = config.answerMode || "short";
    sendJson(ws, {
      type: "status",
      id,
      stage: "generating",
      message: `Generating ${answerMode} answer...`,
    });

    const systemPrompt = buildAnswerSystemPrompt(
      analysis,
      answerMode,
      config.systemPrompt
    );

    const { provider, model } = await streamAnswer({
      question: effectiveQuestion,
      systemPrompt,
      history,
      config,
      signal: controller.signal,
      onDelta: (delta) => {
        if (!controller.signal.aborted) {
          sendJson(ws, { type: "answer_delta", id, delta });
        }
      },
    });

    if (controller.signal.aborted) return;

    sendJson(ws, {
      type: "answer_done",
      id,
      answerMode,
      totalLatencyMs: Date.now() - startedAt,
      provider,
      model,
    });
  } catch (err) {
    if (controller.signal.aborted) return;
    const message = err instanceof Error ? err.message : "Failed to generate answer.";
    const retryable = !/api key|401|403/i.test(message);
    sendJson(ws, {
      type: "error",
      id,
      code: "LLM_ERROR",
      message,
      retryable,
    });
  } finally {
    activeControllers.delete(id);
  }
}

const httpServer = http.createServer((req, res) => {
  const reqUrl = (req.url || "/").split("?")[0];
  if (reqUrl === "/" || reqUrl === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        status: "ok",
        service: "parikit-ws",
        capabilities: getCapabilities(),
      })
    );
    return;
  }
  res.writeHead(404, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ error: "Not found" }));
});

const wss = new WebSocketServer({ server: httpServer });

httpServer.listen(PORT, "0.0.0.0", () => {
  console.log(
    `[Parikit WS] Real-time interview WebSocket server listening on ws://0.0.0.0:${PORT}`
  );
});

wss.on("connection", (ws: WebSocket) => {
  const deduplicator = new QuestionDeduplicator();
  const activeControllers = new Map<string, AbortController>();
  let isAlive = true;

  ws.on("pong", () => {
    isAlive = true;
  });

  const heartbeat = setInterval(() => {
    if (!isAlive) {
      ws.terminate();
      return;
    }
    isAlive = false;
    ws.ping();
  }, 25_000);

  sendJson(ws, {
    type: "connected",
    capabilities: getCapabilities(),
  });

  ws.on("message", (rawData) => {
    let msg: ClientMessage;
    try {
      msg = JSON.parse(rawData.toString("utf8")) as ClientMessage;
    } catch {
      sendJson(ws, {
        type: "error",
        code: "BAD_JSON",
        message: "Invalid WebSocket message format.",
        retryable: false,
      });
      return;
    }

    if (msg.type === "ping") {
      sendJson(ws, { type: "pong", ts: msg.ts, serverTs: Date.now() });
      return;
    }

    if (msg.type === "reset_dedupe") {
      deduplicator.reset();
      return;
    }

    if (msg.type === "cancel") {
      if (msg.id) {
        activeControllers.get(msg.id)?.abort();
        activeControllers.delete(msg.id);
      } else {
        for (const ctrl of activeControllers.values()) {
          ctrl.abort();
        }
        activeControllers.clear();
      }
      return;
    }

    if (msg.type === "audio_chunk") {
      const startedAt = Date.now();
      void (async () => {
        try {
          if (msg.isFinal) {
            sendJson(ws, {
              type: "status",
              id: msg.id,
              stage: "transcribing",
              message: "Transcribing speech...",
            });
          }

          const stt = await transcribeAudio({
            audioBase64: msg.audioBase64,
            mimeType: msg.mimeType,
            engine: msg.config.sttEngine || "auto",
            provider: msg.config.provider,
            model: msg.config.model,
            clientApiKey: msg.config.apiKey,
            clientSttKey: msg.config.sttApiKey,
            clientOpenaiSttKey: msg.config.openaiSttApiKey,
            baseUrl: msg.config.baseUrl,
            language: msg.config.sttLanguage,
          });

          const text = cleanTranscript(stt.text);
          if (!text) {
            if (msg.isFinal) {
              sendJson(ws, {
                type: "ignored",
                id: msg.id,
                reason: "empty",
                text: "",
                detail: "No clear speech recognized in audio segment.",
              });
            }
            return;
          }

          sendJson(ws, {
            type: "transcript_result",
            id: msg.id,
            text,
            isFinal: msg.isFinal,
            engine: stt.engine,
            latencyMs: Date.now() - startedAt,
          });

          if (msg.isFinal && msg.autoAnswer !== false) {
            await processQuestionPipeline({
              ws,
              id: msg.id,
              question: text,
              config: msg.config,
              history: msg.history || [],
              deduplicator,
              activeControllers,
              startedAt,
            });
          }
        } catch (err) {
          const message =
            err instanceof Error ? err.message : "Audio transcription failed.";
          sendJson(ws, {
            type: "error",
            id: msg.id,
            code: "STT_ERROR",
            message,
            retryable: !/api key|missing/i.test(message),
          });
        }
      })();
      return;
    }

    if (msg.type === "transcript") {
      const startedAt = Date.now();
      const text = cleanTranscript(msg.text);
      if (!msg.isFinal || msg.autoAnswer === false) return;
      void processQuestionPipeline({
        ws,
        id: msg.id,
        question: text,
        config: msg.config,
        history: msg.history || [],
        deduplicator,
        activeControllers,
        startedAt,
      });
      return;
    }

    if (msg.type === "ask") {
      const startedAt = Date.now();
      void processQuestionPipeline({
        ws,
        id: msg.id,
        question: msg.question,
        config: msg.config,
        history: msg.history || [],
        deduplicator,
        activeControllers,
        existingAnalysis: msg.existingAnalysis,
        startedAt,
      });
    }
  });

  ws.on("close", () => {
    clearInterval(heartbeat);
    for (const ctrl of activeControllers.values()) {
      ctrl.abort();
    }
    activeControllers.clear();
  });
});

function shutdown(): void {
  wss.close(() => {
    httpServer.close(() => process.exit(0));
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
