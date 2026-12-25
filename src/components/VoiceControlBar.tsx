"use client";

import {
  Loader2,
  Mic,
  MicOff,
  Send,
  Trash2,
  Wifi,
  WifiOff,
  Zap,
} from "lucide-react";
import { AnswerMode } from "@/lib/types";
import { WsConnectionState } from "@/hooks/useInterviewSocket";

interface VoiceControlBarProps {
  isListening: boolean;
  isSpeaking: boolean;
  audioLevel: number;
  silenceProgress: number;
  interimText: string;
  activeEngineLabel: string;
  pipelineStatus: string | null;
  wsStatus: WsConnectionState;
  rttMs: number | null;
  answerMode: AnswerMode;
  compact?: boolean;
  onToggleListen: () => void;
  onForceFinalize: () => void;
  onClearInterim: () => void;
  onToggleAnswerMode: () => void;
}

export function VoiceControlBar({
  isListening,
  isSpeaking,
  audioLevel,
  silenceProgress,
  interimText,
  activeEngineLabel,
  pipelineStatus,
  wsStatus,
  rttMs,
  answerMode,
  compact = false,
  onToggleListen,
  onForceFinalize,
  onClearInterim,
  onToggleAnswerMode,
}: VoiceControlBarProps) {
  const barHeights = [0.45, 0.75, 1, 0.7, 0.5];

  return (
    <div className="shrink-0 border-b border-slate-800/80 bg-slate-950/65 px-3 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Mic control + Audio Level */}
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <button
            type="button"
            onClick={onToggleListen}
            title="Start/stop live voice listening (Ctrl+Shift+V)"
            className={`relative flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[11px] font-semibold transition ${
              isListening
                ? "bg-emerald-500 text-slate-950 shadow-[0_0_16px_rgba(16,185,129,0.45)] hover:bg-emerald-400"
                : "border border-slate-700/80 bg-slate-900 text-slate-200 hover:border-emerald-500/45 hover:text-emerald-200"
            }`}
          >
            {isListening ? (
              <Mic className="h-3.5 w-3.5" />
            ) : (
              <MicOff className="h-3.5 w-3.5 text-slate-400" />
            )}
            <span>{isListening ? "Listening" : "Listen"}</span>
          </button>

          {/* Animated level meter */}
          {isListening && (
            <div className="flex h-5 items-center gap-0.5 px-1" aria-hidden="true">
              {barHeights.map((mult, idx) => {
                const heightPx = Math.max(
                  4,
                  Math.round((isSpeaking ? Math.max(0.25, audioLevel) : 0.08) * 18 * mult)
                );
                return (
                  <span
                    key={idx}
                    className={`w-1 rounded-full transition-all duration-75 ${
                      isSpeaking ? "bg-emerald-400" : "bg-slate-600"
                    }`}
                    style={{ height: `${heightPx}px` }}
                  />
                );
              })}
            </div>
          )}

          {!compact && (
            <span className="truncate text-[10px] text-slate-400">
              {pipelineStatus ? (
                <span className="inline-flex items-center gap-1 text-sky-300">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  {pipelineStatus}
                </span>
              ) : isListening ? (
                <span className="text-emerald-300/90">
                  {activeEngineLabel} · {isSpeaking ? "Speech detected" : "Ready"}
                </span>
              ) : (
                "Voice standby · Ctrl+Shift+V"
              )}
            </span>
          )}
        </div>

        {/* Right: Answer Mode + WS status */}
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleAnswerMode}
            title="Switch default answer mode"
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium transition ${
              answerMode === "short"
                ? "border-emerald-500/35 bg-emerald-500/15 text-emerald-300"
                : "border-sky-500/35 bg-sky-500/15 text-sky-300"
            }`}
          >
            <Zap className="h-2.5 w-2.5" />
            {answerMode === "short" ? "Short" : "Detailed"}
          </button>

          <span
            title={
              wsStatus === "connected"
                ? `Real-time WebSocket connected${rttMs ? ` (${rttMs}ms)` : ""}`
                : `WebSocket ${wsStatus} — falling back to HTTP if needed`
            }
            className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[9.5px] font-mono ${
              wsStatus === "connected"
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                : wsStatus === "reconnecting" || wsStatus === "connecting"
                ? "border-amber-500/30 bg-amber-500/10 text-amber-300"
                : "border-rose-500/30 bg-rose-500/10 text-rose-300"
            }`}
          >
            {wsStatus === "connected" ? (
              <Wifi className="h-2.5 w-2.5" />
            ) : (
              <WifiOff className="h-2.5 w-2.5" />
            )}
            {wsStatus === "connected" ? (rttMs ? `${rttMs}ms` : "WS") : wsStatus}
          </span>
        </div>
      </div>

      {/* Live interim transcript / silence countdown bar */}
      {(isListening && (interimText || silenceProgress > 0.05)) && (
        <div className="mt-2 rounded-lg border border-slate-700/60 bg-slate-900/90 px-2.5 py-1.5">
          <div className="flex items-start justify-between gap-2">
            <p className="min-w-0 flex-1 text-[11px] leading-snug text-slate-200">
              {interimText ? (
                interimText
              ) : (
                <span className="italic text-slate-400">
                  Capturing spoken question... pause when finished.
                </span>
              )}
            </p>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={onForceFinalize}
                title="Finalize and answer now"
                className="rounded p-1 text-emerald-300 transition hover:bg-emerald-500/20"
              >
                <Send className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={onClearInterim}
                title="Discard current utterance"
                className="rounded p-1 text-slate-400 transition hover:bg-slate-800 hover:text-rose-300"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          </div>

          {silenceProgress > 0.05 && (
            <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-emerald-400 transition-all duration-75"
                style={{ width: `${Math.round(silenceProgress * 100)}%` }}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
