"use client";

import React, { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  Check,
  Copy,
  Mic,
  Square,
  Volume2,
  Zap,
} from "lucide-react";
import { AnswerMode, ChatMessage } from "@/lib/types";
import { AnalysisBadgeBar } from "./AnalysisBadgeBar";

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildKeywordRegex(keywords?: string[]): RegExp | null {
  if (!keywords || keywords.length === 0) return null;
  const cleaned = Array.from(
    new Set(
      keywords
        .map((k) => k.trim())
        .filter((k) => k.length >= 2)
    )
  ).sort((a, b) => b.length - a.length);
  if (cleaned.length === 0) return null;
  const pattern = cleaned.map(escapeRegExp).join("|");
  return new RegExp(`\\b(${pattern})\\b`, "gi");
}

function highlightTextNode(node: React.ReactNode, regex: RegExp | null): React.ReactNode {
  if (!regex) return node;
  if (typeof node === "string") {
    const parts = node.split(regex);
    if (parts.length <= 1) return node;
    return parts.map((part, idx) =>
      idx % 2 === 1 ? (
        <mark
          key={idx}
          className="rounded bg-emerald-500/20 px-1 py-0.2 font-medium text-emerald-200 ring-1 ring-emerald-500/30"
        >
          {part}
        </mark>
      ) : (
        <React.Fragment key={idx}>{part}</React.Fragment>
      )
    );
  }
  if (Array.isArray(node)) {
    return node.map((child, idx) => (
      <React.Fragment key={idx}>{highlightTextNode(child, regex)}</React.Fragment>
    ));
  }
  return node;
}

function CodeBlock({
  className,
  children,
}: {
  className?: string;
  children?: React.ReactNode;
}) {
  const [copied, setCopied] = useState(false);
  const text = String(children ?? "").replace(/\n$/, "");
  const isBlock = Boolean(className) || text.includes("\n");

  if (!isBlock) {
    return (
      <code className="rounded bg-slate-800/90 px-1 py-0.5 font-mono text-[11px] text-emerald-300">
        {children}
      </code>
    );
  }

  const language = className?.replace("language-", "") || "code";

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="my-2 overflow-hidden rounded-lg border border-slate-700/60 bg-slate-950/90">
      <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900/80 px-2.5 py-1 text-[10px] text-slate-400">
        <span className="font-mono uppercase">{language}</span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="flex items-center gap-1 text-slate-400 transition hover:text-slate-100"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-emerald-400" /> Copied
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" /> Copy
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-2.5 font-mono text-[11px] leading-relaxed text-slate-200">
        <code>{text}</code>
      </pre>
    </div>
  );
}

export function MessageItem({
  message,
  streaming,
  highlightKeywords = true,
  isSpeaking = false,
  onToggleSpeak,
  onSwitchMode,
}: {
  message: ChatMessage;
  streaming?: boolean;
  highlightKeywords?: boolean;
  isSpeaking?: boolean;
  onToggleSpeak?: (message: ChatMessage) => void;
  onSwitchMode?: (message: ChatMessage, targetMode: AnswerMode) => void;
}) {
  const [copied, setCopied] = useState(false);
  const isUser = message.role === "user";

  const keywordRegex =
    !isUser && highlightKeywords && message.analysis?.keywords?.length
      ? buildKeywordRegex(message.analysis.keywords)
      : null;

  const handleCopyMessage = async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard unavailable
    }
  };

  const nextMode: AnswerMode = message.answerMode === "detailed" ? "short" : "detailed";

  return (
    <div
      className={`group animate-fade-in flex flex-col gap-1 ${
        isUser ? "items-end" : "items-start"
      }`}
    >
      <div
        className={`max-w-[94%] rounded-2xl px-3 py-2 text-[12.5px] leading-relaxed ${
          isUser
            ? "border border-emerald-500/30 bg-emerald-600/20 text-slate-100"
            : "w-full border border-slate-700/45 bg-slate-900/85 text-slate-200"
        }`}
      >
        {isUser && message.source === "voice" && (
          <div className="mb-1 flex items-center gap-1 text-[9.5px] font-medium text-emerald-300/80">
            <Mic className="h-2.5 w-2.5" />
            <span>Spoken question</span>
            {message.sttEngine && (
              <span className="font-mono text-emerald-200/60">
                · {message.sttEngine}
              </span>
            )}
          </div>
        )}

        {!isUser && message.analysis && (
          <AnalysisBadgeBar analysis={message.analysis} />
        )}

        {message.images && message.images.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {message.images.map((img) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={img.id}
                src={img.dataUrl}
                alt={img.name}
                className="max-h-36 rounded-lg border border-slate-700/60 object-cover"
              />
            ))}
          </div>
        )}

        {isUser ? (
          <p className="whitespace-pre-wrap break-words">{message.content}</p>
        ) : message.content ? (
          <div className="space-y-2 break-words [&>ol]:list-decimal [&>ol]:pl-5 [&>p]:leading-relaxed [&>ul]:list-disc [&>ul]:pl-5">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={{
                code: ({ className, children }) => (
                  <CodeBlock className={className}>{children}</CodeBlock>
                ),
                p: ({ children }) => <p>{highlightTextNode(children, keywordRegex)}</p>,
                li: ({ children }) => <li>{highlightTextNode(children, keywordRegex)}</li>,
                strong: ({ children }) => (
                  <strong className="font-semibold text-white">
                    {highlightTextNode(children, keywordRegex)}
                  </strong>
                ),
                a: ({ href, children }) => (
                  <a
                    href={href}
                    target="_blank"
                    rel="noreferrer"
                    className="text-sky-400 underline hover:text-sky-300"
                  >
                    {children}
                  </a>
                ),
              }}
            >
              {message.content}
            </ReactMarkdown>
            {streaming && (
              <span className="inline-block h-3.5 w-1.5 animate-pulse rounded-sm bg-emerald-400 align-middle" />
            )}
          </div>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-400">
            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-emerald-400" />
            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-emerald-400 [animation-delay:120ms]" />
            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-emerald-400 [animation-delay:240ms]" />
            <span>{message.analysis ? "Writing answer..." : "Analyzing question..."}</span>
          </span>
        )}
      </div>

      {!isUser && message.content && !streaming && (
        <div className="flex flex-wrap items-center gap-2 px-1 text-[10px] text-slate-500">
          <button
            type="button"
            onClick={() => void handleCopyMessage()}
            className="flex items-center gap-1 transition hover:text-slate-200"
          >
            {copied ? (
              <>
                <Check className="h-3 w-3 text-emerald-400" /> Copied
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" /> Copy
              </>
            )}
          </button>

          {onToggleSpeak && (
            <button
              type="button"
              onClick={() => onToggleSpeak(message)}
              className={`flex items-center gap-1 transition ${
                isSpeaking ? "text-emerald-300" : "hover:text-slate-200"
              }`}
              title={isSpeaking ? "Stop speaking" : "Read answer aloud"}
            >
              {isSpeaking ? (
                <>
                  <Square className="h-2.5 w-2.5 fill-current" /> Stop
                </>
              ) : (
                <>
                  <Volume2 className="h-3 w-3" /> Speak
                </>
              )}
            </button>
          )}

          {onSwitchMode && message.questionText && (
            <button
              type="button"
              onClick={() => onSwitchMode(message, nextMode)}
              className="flex items-center gap-1 text-sky-400/90 transition hover:text-sky-300"
              title={`Re-generate ${nextMode} answer`}
            >
              <Zap className="h-2.5 w-2.5" />
              {nextMode === "detailed" ? "Detailed" : "Shorten"}
            </button>
          )}

          {message.answerMode && (
            <span className="rounded bg-slate-800/70 px-1.5 py-0.5 font-mono text-[9px] uppercase text-slate-400">
              {message.answerMode}
            </span>
          )}

          {typeof message.latencyMs === "number" && (
            <span className="font-mono text-[9.5px] text-slate-500">
              {(message.latencyMs / 1000).toFixed(2)}s
            </span>
          )}
        </div>
      )}
    </div>
  );
}
