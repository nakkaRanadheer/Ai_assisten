"use client";

import { Code2, CornerDownRight, Layers, Sparkles, Tag } from "lucide-react";
import { QuestionAnalysis, QuestionCategory } from "@/lib/types";

const CATEGORY_STYLES: Record<QuestionCategory, string> = {
  JavaScript: "border-amber-500/35 bg-amber-500/15 text-amber-200",
  "Node.js": "border-lime-500/35 bg-lime-500/15 text-lime-200",
  React: "border-sky-500/35 bg-sky-500/15 text-sky-200",
  Angular: "border-rose-500/35 bg-rose-500/15 text-rose-200",
  MongoDB: "border-emerald-500/35 bg-emerald-500/15 text-emerald-200",
  SQL: "border-indigo-500/35 bg-indigo-500/15 text-indigo-200",
  DSA: "border-purple-500/35 bg-purple-500/15 text-purple-200",
  "System Design": "border-cyan-500/35 bg-cyan-500/15 text-cyan-200",
  "HR / Behavioral": "border-pink-500/35 bg-pink-500/15 text-pink-200",
  "General Tech": "border-slate-500/35 bg-slate-500/15 text-slate-200",
  "Follow-up": "border-violet-500/35 bg-violet-500/15 text-violet-200",
  Incomplete: "border-amber-500/35 bg-amber-500/15 text-amber-200",
};

const FORMAT_LABELS: Record<QuestionAnalysis["responseFormat"], string> = {
  code: "Code",
  explanation: "Explanation",
  example: "Example",
  "code+explanation": "Code + Explain",
  behavioral: "Conversational",
};

export function AnalysisBadgeBar({ analysis }: { analysis: QuestionAnalysis }) {
  const catStyle =
    CATEGORY_STYLES[analysis.category] ||
    "border-slate-600/40 bg-slate-800/70 text-slate-200";

  return (
    <div className="mb-2 space-y-1.5 border-b border-slate-700/40 pb-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <span
          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${catStyle}`}
        >
          <Sparkles className="h-2.5 w-2.5" />
          {analysis.category}
        </span>
        <span className="inline-flex items-center gap-1 rounded-full border border-slate-700/70 bg-slate-950/60 px-2 py-0.5 text-[10px] text-slate-300">
          <Layers className="h-2.5 w-2.5 text-slate-400" />
          {analysis.expectedDepth}
        </span>
        <span className="inline-flex items-center gap-1 rounded-full border border-slate-700/70 bg-slate-950/60 px-2 py-0.5 text-[10px] text-slate-300">
          <Code2 className="h-2.5 w-2.5 text-slate-400" />
          {FORMAT_LABELS[analysis.responseFormat]}
        </span>
        {analysis.isFollowUp && (
          <span className="inline-flex items-center gap-1 rounded-full border border-violet-500/35 bg-violet-500/15 px-2 py-0.5 text-[10px] text-violet-200">
            <CornerDownRight className="h-2.5 w-2.5" />
            Follow-up
          </span>
        )}
      </div>

      {analysis.keywords.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          <Tag className="h-2.5 w-2.5 shrink-0 text-slate-500" />
          {analysis.keywords.slice(0, 6).map((kw) => (
            <span
              key={kw}
              className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-[9.5px] font-medium text-emerald-300/90 ring-1 ring-emerald-500/20"
            >
              {kw}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
