"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnswerMode, ProviderId, QuestionAnalysis, SttEngine } from "@/lib/types";

export interface WsCapabilities {
  openai: boolean;
  gemini: boolean;
  ollama: boolean;
  deepgram: boolean;
  whisperStt: boolean;
  geminiStt: boolean;
  defaultProvider: ProviderId;
}

export interface WsRuntimeConfig {
  provider: ProviderId;
  model?: string;
  apiKey?: string;
  baseUrl?: string;
  systemPrompt?: string;
  sttEngine?: SttEngine;
  sttApiKey?: string;
  openaiSttApiKey?: string;
  sttLanguage?: string;
  answerMode?: AnswerMode;
  skipDedupe?: boolean;
  skipCompletenessCheck?: boolean;
}

export interface WsHistoryTurn {
  role: "user" | "assistant";
  content: string;
}

export type WsConnectionState = "connecting" | "connected" | "reconnecting" | "offline";

export type WsServerEvent =
  | { type: "pong"; ts: number; serverTs: number }
  | { type: "connected"; capabilities: WsCapabilities }
  | {
      type: "transcript_result";
      id: string;
      text: string;
      isFinal: boolean;
      engine: string;
      latencyMs: number;
    }
  | {
      type: "status";
      id: string;
      stage: "transcribing" | "analyzing" | "generating" | "ignored" | "complete";
      message?: string;
    }
  | {
      type: "analysis";
      id: string;
      question: string;
      originalQuestion?: string;
      autoCorrected?: boolean;
      analysis: QuestionAnalysis;
      latencyMs: number;
    }
  | { type: "answer_delta"; id: string; delta: string }
  | {
      type: "answer_done";
      id: string;
      answerMode: AnswerMode;
      totalLatencyMs: number;
      provider: ProviderId;
      model: string;
    }
  | {
      type: "ignored";
      id: string;
      reason: "incomplete" | "duplicate" | "empty";
      text: string;
      detail: string;
    }
  | {
      type: "error";
      id?: string;
      code: string;
      message: string;
      retryable: boolean;
    };

function resolveWebSocketUrl(wsPort: number, wsUrl?: string): string {
  const configured = (wsUrl || process.env.NEXT_PUBLIC_WS_URL || "").trim();
  if (configured) {
    return configured
      .replace(/^http:\/\//i, "ws://")
      .replace(/^https:\/\//i, "wss://")
      .replace(/\/+$/, "");
  }
  const protocol = window.location.protocol === "https:" ? "wss" : "ws";
  const host = window.location.hostname || "localhost";
  return `${protocol}://${host}:${wsPort}`;
}

export function useInterviewSocket(
  wsPort: number,
  onEvent: (event: WsServerEvent) => void,
  wsUrl?: string
) {
  const [status, setStatus] = useState<WsConnectionState>("connecting");
  const [capabilities, setCapabilities] = useState<WsCapabilities | null>(null);
  const [rttMs, setRttMs] = useState<number | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const onEventRef = useRef(onEvent);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const attemptsRef = useRef(0);
  const disposedRef = useRef(false);

  onEventRef.current = onEvent;

  useEffect(() => {
    if (typeof window === "undefined") return;
    disposedRef.current = false;

    const connect = () => {
      if (disposedRef.current) return;
      const url = resolveWebSocketUrl(wsPort, wsUrl);

      try {
        const ws = new WebSocket(url);
        wsRef.current = ws;

        ws.onopen = () => {
          attemptsRef.current = 0;
          setStatus("connected");
          ws.send(JSON.stringify({ type: "ping", ts: Date.now() }));
          if (pingTimerRef.current) clearInterval(pingTimerRef.current);
          pingTimerRef.current = setInterval(() => {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: "ping", ts: Date.now() }));
            }
          }, 20_000);
        };

        ws.onmessage = (event) => {
          try {
            const parsed = JSON.parse(String(event.data)) as WsServerEvent;
            if (parsed.type === "pong") {
              setRttMs(Math.max(1, Date.now() - parsed.ts));
              return;
            }
            if (parsed.type === "connected") {
              setCapabilities(parsed.capabilities);
            }
            onEventRef.current(parsed);
          } catch {
            // Ignore malformed WS frames
          }
        };

        ws.onclose = () => {
          if (pingTimerRef.current) {
            clearInterval(pingTimerRef.current);
            pingTimerRef.current = null;
          }
          if (disposedRef.current) return;
          attemptsRef.current += 1;
          setStatus(attemptsRef.current <= 3 ? "reconnecting" : "offline");
          const delay = Math.min(8000, 900 * Math.pow(1.4, attemptsRef.current - 1));
          reconnectTimerRef.current = setTimeout(connect, delay);
        };

        ws.onerror = () => {
          // Close handler will schedule reconnect
        };
      } catch {
        setStatus("offline");
        attemptsRef.current += 1;
        reconnectTimerRef.current = setTimeout(connect, 2500);
      }
    };

    connect();

    return () => {
      disposedRef.current = true;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      if (pingTimerRef.current) clearInterval(pingTimerRef.current);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [wsPort, wsUrl]);

  const sendRaw = useCallback((payload: Record<string, unknown>): boolean => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify(payload));
    return true;
  }, []);

  const sendAudioChunk = useCallback(
    (opts: {
      id: string;
      audioBase64: string;
      mimeType: string;
      isFinal: boolean;
      config: WsRuntimeConfig;
      history: WsHistoryTurn[];
      autoAnswer?: boolean;
    }) => sendRaw({ type: "audio_chunk", ...opts }),
    [sendRaw]
  );

  const sendTranscript = useCallback(
    (opts: {
      id: string;
      text: string;
      isFinal: boolean;
      config: WsRuntimeConfig;
      history: WsHistoryTurn[];
      autoAnswer?: boolean;
    }) => sendRaw({ type: "transcript", ...opts }),
    [sendRaw]
  );

  const askQuestion = useCallback(
    (opts: {
      id: string;
      question: string;
      config: WsRuntimeConfig;
      history: WsHistoryTurn[];
      existingAnalysis?: QuestionAnalysis;
    }) => sendRaw({ type: "ask", ...opts }),
    [sendRaw]
  );

  const cancel = useCallback(
    (id?: string) => sendRaw({ type: "cancel", id }),
    [sendRaw]
  );

  const resetDedupe = useCallback(
    () => sendRaw({ type: "reset_dedupe" }),
    [sendRaw]
  );

  return {
    status,
    isConnected: status === "connected",
    capabilities,
    rttMs,
    sendAudioChunk,
    sendTranscript,
    askQuestion,
    cancel,
    resetDedupe,
  };
}
