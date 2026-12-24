import {
  HistoryTurn,
  ProviderId,
  QuestionAnalysis,
  QuestionCategory,
  RuntimeConfig,
} from "./types";
import { buildAnalysisPrompt, heuristicAnalyze } from "./question-utils";

const LLM_TIMEOUT_MS = 35_000;
const ANALYZE_TIMEOUT_MS = 10_000;

export function resolveProvider(config: RuntimeConfig): {
  provider: ProviderId;
  model: string;
  apiKey: string;
  baseUrl: string;
} {
  const provider: ProviderId = config.provider;
  if (provider === "openai") {
    return {
      provider: "openai",
      model: config.model?.trim() || process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini",
      apiKey: config.apiKey?.trim() || process.env.OPENAI_API_KEY?.trim() || "",
      baseUrl: (
        config.baseUrl?.trim() ||
        process.env.OPENAI_BASE_URL?.trim() ||
        "https://api.openai.com/v1"
      ).replace(/\/+$/, ""),
    };
  }
  if (provider === "gemini") {
    return {
      provider: "gemini",
      model: config.model?.trim() || process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite",
      apiKey: config.apiKey?.trim() || process.env.GEMINI_API_KEY?.trim() || "",
      baseUrl: "",
    };
  }
  return {
    provider: "ollama",
    model: config.model?.trim() || process.env.OLLAMA_MODEL?.trim() || "llama3.2",
    apiKey: "",
    baseUrl: (
      config.baseUrl?.trim() ||
      process.env.OLLAMA_BASE_URL?.trim() ||
      "http://localhost:11434"
    ).replace(/\/+$/, ""),
  };
}

function combineSignals(parent: AbortSignal, timeoutMs: number): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const onParentAbort = () => controller.abort(parent.reason);
  if (parent.aborted) {
    controller.abort(parent.reason);
  } else {
    parent.addEventListener("abort", onParentAbort, { once: true });
  }
  const timer = setTimeout(() => {
    controller.abort(new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s`));
  }, timeoutMs);

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      parent.removeEventListener("abort", onParentAbort);
    },
  };
}

async function readErrorBody(res: Response): Promise<string> {
  const raw = await res.text().catch(() => "");
  if (!raw) return `HTTP ${res.status} ${res.statusText}`;
  try {
    const parsed = JSON.parse(raw) as { error?: string | { message?: string }; message?: string };
    if (typeof parsed.error === "string") return parsed.error;
    if (parsed.error?.message) return parsed.error.message;
    if (parsed.message) return parsed.message;
  } catch {
    // Plain text fallback
  }
  return raw.slice(0, 260);
}

const VALID_CATEGORIES = new Set<QuestionCategory>([
  "JavaScript",
  "Node.js",
  "React",
  "Angular",
  "MongoDB",
  "SQL",
  "DSA",
  "System Design",
  "HR / Behavioral",
  "General Tech",
  "Follow-up",
  "Incomplete",
]);

function safeParseAnalysis(raw: string, fallback: QuestionAnalysis): QuestionAnalysis {
  const cleaned = raw
    .trim()
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/, "");
  const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
  if (!jsonMatch) return fallback;

  try {
    const parsed = JSON.parse(jsonMatch[0]) as Partial<QuestionAnalysis>;
    const category =
      parsed.category && VALID_CATEGORIES.has(parsed.category)
        ? parsed.category
        : fallback.category;
    const expectedDepth =
      parsed.expectedDepth === "Quick" ||
      parsed.expectedDepth === "Standard" ||
      parsed.expectedDepth === "Deep Dive"
        ? parsed.expectedDepth
        : fallback.expectedDepth;
    const responseFormat =
      parsed.responseFormat === "code" ||
      parsed.responseFormat === "explanation" ||
      parsed.responseFormat === "example" ||
      parsed.responseFormat === "code+explanation" ||
      parsed.responseFormat === "behavioral"
        ? parsed.responseFormat
        : fallback.responseFormat;

    const correctedQuestion =
      typeof parsed.correctedQuestion === "string"
        ? parsed.correctedQuestion.trim().slice(0, 400)
        : undefined;

    return {
      category,
      isCompleteQuestion:
        typeof parsed.isCompleteQuestion === "boolean"
          ? parsed.isCompleteQuestion
          : fallback.isCompleteQuestion,
      correctedQuestion: correctedQuestion || undefined,
      concepts: Array.isArray(parsed.concepts)
        ? parsed.concepts.filter((c): c is string => typeof c === "string").slice(0, 5)
        : fallback.concepts,
      expectedDepth,
      keywords: Array.isArray(parsed.keywords)
        ? parsed.keywords.filter((k): k is string => typeof k === "string").slice(0, 8)
        : fallback.keywords,
      responseFormat,
      isFollowUp:
        typeof parsed.isFollowUp === "boolean" ? parsed.isFollowUp : fallback.isFollowUp,
      reason: typeof parsed.reason === "string" ? parsed.reason : fallback.reason,
    };
  } catch {
    return fallback;
  }
}

export async function analyzeQuestionWithLLM(
  question: string,
  history: HistoryTurn[],
  config: RuntimeConfig,
  parentSignal: AbortSignal
): Promise<QuestionAnalysis> {
  const fallback = heuristicAnalyze(question, history);
  const resolved = resolveProvider(config);

  if (resolved.provider !== "ollama" && !resolved.apiKey) {
    return fallback;
  }

  const prompt = buildAnalysisPrompt(question, history);
  const { signal, cleanup } = combineSignals(parentSignal, ANALYZE_TIMEOUT_MS);

  try {
    if (resolved.provider === "openai") {
      const res = await fetch(`${resolved.baseUrl}/chat/completions`, {
        method: "POST",
        signal,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${resolved.apiKey}`,
        },
        body: JSON.stringify({
          model: resolved.model,
          temperature: 0.1,
          max_tokens: 260,
          response_format: { type: "json_object" },
          messages: [
            {
              role: "system",
              content: "You are a precise interview question classifier. Output JSON only.",
            },
            { role: "user", content: prompt },
          ],
        }),
      });
      if (!res.ok) return fallback;
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      return safeParseAnalysis(data.choices?.[0]?.message?.content ?? "", fallback);
    }

    if (resolved.provider === "gemini") {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        resolved.model
      )}:generateContent?key=${encodeURIComponent(resolved.apiKey)}`;
      const res = await fetch(endpoint, {
        method: "POST",
        signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.1,
            maxOutputTokens: 280,
            responseMimeType: "application/json",
          },
        }),
      });
      if (!res.ok) return fallback;
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text =
        data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
      return safeParseAnalysis(text, fallback);
    }

    // Ollama
    const res = await fetch(`${resolved.baseUrl}/api/chat`, {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: resolved.model,
        stream: false,
        format: "json",
        messages: [{ role: "user", content: prompt }],
      }),
    });
    if (!res.ok) return fallback;
    const data = (await res.json()) as { message?: { content?: string } };
    return safeParseAnalysis(data.message?.content ?? "", fallback);
  } catch {
    return fallback;
  } finally {
    cleanup();
  }
}

export async function streamAnswer(opts: {
  question: string;
  systemPrompt: string;
  history: HistoryTurn[];
  config: RuntimeConfig;
  signal: AbortSignal;
  onDelta: (text: string) => void;
}): Promise<{ provider: ProviderId; model: string }> {
  const resolved = resolveProvider(opts.config);
  if (resolved.provider !== "ollama" && !resolved.apiKey) {
    throw new Error(
      `${resolved.provider === "openai" ? "OpenAI" : "Gemini"} API key is missing. Add it to .env.local or Settings.`
    );
  }

  const trimmedHistory = opts.history.slice(-12);
  const attemptStream = async (): Promise<void> => {
    const { signal, cleanup } = combineSignals(opts.signal, LLM_TIMEOUT_MS);
    try {
      if (resolved.provider === "openai") {
        const messages = [
          { role: "system", content: opts.systemPrompt },
          ...trimmedHistory.map((m) => ({ role: m.role, content: m.content })),
          { role: "user", content: opts.question },
        ];
        const res = await fetch(`${resolved.baseUrl}/chat/completions`, {
          method: "POST",
          signal,
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${resolved.apiKey}`,
          },
          body: JSON.stringify({
            model: resolved.model,
            messages,
            stream: true,
            temperature: 0.4,
          }),
        });
        if (!res.ok || !res.body) {
          throw new Error(`OpenAI error: ${await readErrorBody(res)}`);
        }
        await consumeSseStream(res.body, (jsonStr) => {
          const chunk = JSON.parse(jsonStr) as {
            choices?: Array<{ delta?: { content?: string } }>;
          };
          const delta = chunk.choices?.[0]?.delta?.content;
          if (delta) opts.onDelta(delta);
        });
        return;
      }

      if (resolved.provider === "gemini") {
        // Normalize turn order for Gemini: skip leading model turns and merge consecutive same-role turns
        const contents: Array<{ role: "user" | "model"; parts: Array<{ text: string }> }> = [];
        for (const m of trimmedHistory) {
          const text = m.content.trim();
          if (!text) continue;
          const role: "user" | "model" = m.role === "assistant" ? "model" : "user";
          if (contents.length === 0 && role === "model") continue;
          const prev = contents[contents.length - 1];
          if (prev && prev.role === role) {
            prev.parts[0].text += `\n\n${text}`;
          } else {
            contents.push({ role, parts: [{ text }] });
          }
        }
        const last = contents[contents.length - 1];
        if (last && last.role === "user") {
          last.parts[0].text += `\n\n${opts.question}`;
        } else {
          contents.push({ role: "user", parts: [{ text: opts.question }] });
        }
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          resolved.model
        )}:streamGenerateContent?alt=sse&key=${encodeURIComponent(resolved.apiKey)}`;
        const res = await fetch(endpoint, {
          method: "POST",
          signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: opts.systemPrompt }] },
            contents,
          }),
        });
        if (!res.ok || !res.body) {
          throw new Error(`Gemini error: ${await readErrorBody(res)}`);
        }
        await consumeSseStream(res.body, (jsonStr) => {
          const chunk = JSON.parse(jsonStr) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          };
          const parts = chunk.candidates?.[0]?.content?.parts ?? [];
          for (const part of parts) {
            if (part.text) opts.onDelta(part.text);
          }
        });
        return;
      }

      // Ollama
      const messages = [
        { role: "system", content: opts.systemPrompt },
        ...trimmedHistory.map((m) => ({ role: m.role, content: m.content })),
        { role: "user", content: opts.question },
      ];
      let res: Response;
      try {
        res = await fetch(`${resolved.baseUrl}/api/chat`, {
          method: "POST",
          signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model: resolved.model,
            messages,
            stream: true,
          }),
        });
      } catch (err) {
        if (opts.signal.aborted) throw err;
        throw new Error(
          `Cannot reach Ollama at ${resolved.baseUrl}. Start Ollama or switch AI Provider to Gemini/OpenAI in Settings.`
        );
      }
      if (!res.ok || !res.body) {
        throw new Error(`Ollama error: ${await readErrorBody(res)}`);
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          try {
            const chunk = JSON.parse(trimmed) as {
              message?: { content?: string };
              error?: string;
            };
            if (chunk.error) throw new Error(chunk.error);
            if (chunk.message?.content) opts.onDelta(chunk.message.content);
          } catch (err) {
            if (err instanceof SyntaxError) continue;
            throw err;
          }
        }
      }
    } finally {
      cleanup();
    }
  };

  let emittedAny = false;
  const wrappedOnDelta = opts.onDelta;
  opts.onDelta = (delta: string) => {
    if (delta) emittedAny = true;
    wrappedOnDelta(delta);
  };

  try {
    await attemptStream();
  } catch (err) {
    // Single quick retry for transient network failures before any tokens were streamed
    const msg = err instanceof Error ? err.message : "";
    const isAbort = opts.signal.aborted;
    const isAuthOrConfig = /401|403|404|api key|cannot reach ollama/i.test(msg);
    if (!emittedAny && !isAbort && !isAuthOrConfig) {
      await new Promise((r) => setTimeout(r, 450));
      await attemptStream();
    } else {
      throw err;
    }
  }

  return { provider: resolved.provider, model: resolved.model };
}

async function consumeSseStream(
  body: ReadableStream<Uint8Array>,
  onJson: (jsonStr: string) => void
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const jsonStr = trimmed.slice(5).trim();
      if (!jsonStr || jsonStr === "[DONE]") continue;
      try {
        onJson(jsonStr);
      } catch {
        // Ignore malformed SSE chunk
      }
    }
  }
}
