"use client";

import { useState } from "react";
import {
  EyeOff,
  History,
  LayoutGrid,
  Maximize2,
  Minimize2,
  Minus,
  MousePointerClick,
  Pin,
  Plus,
  Settings,
  Shield,
  ShieldOff,
  X,
} from "lucide-react";
import { DesktopState, SnapPosition } from "@/types/desktop";

interface TitleBarProps {
  desktop: DesktopState | null;
  onToggleProtection: () => void;
  onTogglePin: () => void;
  onToggleClickThrough: () => void;
  onToggleCompact: () => void;
  onSnap: (position: SnapPosition) => void;
  onNewChat: () => void;
  onToggleHistory: () => void;
  onToggleSettings: () => void;
  onMinimize: () => void;
  onHide: () => void;
  onClose: () => void;
}

const SNAP_OPTIONS: Array<{ id: SnapPosition; label: string }> = [
  { id: "top-left", label: "Top Left" },
  { id: "top-right", label: "Top Right" },
  { id: "center", label: "Center" },
  { id: "bottom-left", label: "Bottom Left" },
  { id: "bottom-right", label: "Bottom Right" },
];

export function TitleBar({
  desktop,
  onToggleProtection,
  onTogglePin,
  onToggleClickThrough,
  onToggleCompact,
  onSnap,
  onNewChat,
  onToggleHistory,
  onToggleSettings,
  onMinimize,
  onHide,
  onClose,
}: TitleBarProps) {
  const [snapMenuOpen, setSnapMenuOpen] = useState(false);
  const isProtected = desktop?.contentProtection ?? false;

  return (
    <header className="drag-region relative flex h-11 shrink-0 items-center justify-between border-b border-slate-700/40 bg-slate-950/75 px-3 select-none">
      <div className="flex min-w-0 items-center gap-2">
        <div
          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${
            desktop
              ? isProtected
                ? "bg-emerald-500/20 text-emerald-400"
                : "bg-amber-500/20 text-amber-400"
              : "bg-sky-500/20 text-sky-400"
          }`}
        >
          {desktop && !isProtected ? (
            <ShieldOff className="h-3.5 w-3.5" />
          ) : (
            <Shield className="h-3.5 w-3.5" />
          )}
        </div>
        <span className="truncate text-xs font-semibold tracking-wide text-slate-100">
          Parikit AI
        </span>

        {desktop ? (
          <button
            type="button"
            onClick={onToggleProtection}
            title="Toggle screen-share protection (Ctrl+Shift+H)"
            className={`no-drag flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium transition ${
              isProtected
                ? "border border-emerald-500/30 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                : "border border-amber-500/30 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25"
            }`}
          >
            <EyeOff className="h-2.5 w-2.5" />
            {isProtected ? "Hidden" : "Visible"}
          </button>
        ) : (
          <span className="rounded-full border border-slate-600/40 bg-slate-800/70 px-2 py-0.5 text-[10px] text-slate-300">
            Browser
          </span>
        )}
      </div>

      <div className="no-drag flex items-center gap-0.5">
        <button
          type="button"
          onClick={onNewChat}
          title="New session"
          className="rounded-md p-1.5 text-slate-400 transition hover:bg-slate-800/80 hover:text-slate-100"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={onToggleHistory}
          title="Conversation history"
          className="rounded-md p-1.5 text-slate-400 transition hover:bg-slate-800/80 hover:text-slate-100"
        >
          <History className="h-3.5 w-3.5" />
        </button>
        {desktop && (
          <>
            <div className="relative">
              <button
                type="button"
                onClick={() => setSnapMenuOpen((v) => !v)}
                title="Reposition window"
                className="rounded-md p-1.5 text-slate-400 transition hover:bg-slate-800/80 hover:text-slate-100"
              >
                <LayoutGrid className="h-3.5 w-3.5" />
              </button>
              {snapMenuOpen && (
                <div className="absolute right-0 top-8 z-40 w-32 rounded-lg border border-slate-700/70 bg-slate-950/95 p-1 shadow-xl">
                  {SNAP_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        onSnap(opt.id);
                        setSnapMenuOpen(false);
                      }}
                      className="block w-full rounded px-2.5 py-1.5 text-left text-[11px] text-slate-300 transition hover:bg-slate-800 hover:text-emerald-200"
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={onToggleCompact}
              title={desktop.compactMode ? "Expand window" : "Compact mode"}
              className={`rounded-md p-1.5 transition ${
                desktop.compactMode
                  ? "text-emerald-400 hover:bg-slate-800/80"
                  : "text-slate-400 hover:bg-slate-800/80 hover:text-slate-100"
              }`}
            >
              {desktop.compactMode ? (
                <Maximize2 className="h-3.5 w-3.5" />
              ) : (
                <Minimize2 className="h-3.5 w-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={onTogglePin}
              title={desktop.alwaysOnTop ? "Unpin from top" : "Keep always on top"}
              className={`rounded-md p-1.5 transition ${
                desktop.alwaysOnTop
                  ? "text-sky-400 hover:bg-slate-800/80"
                  : "text-slate-500 hover:bg-slate-800/80 hover:text-slate-200"
              }`}
            >
              <Pin className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onToggleClickThrough}
              title="Click-through mode (Ctrl+Shift+M)"
              className={`rounded-md p-1.5 transition ${
                desktop.clickThrough
                  ? "text-violet-400 hover:bg-slate-800/80"
                  : "text-slate-500 hover:bg-slate-800/80 hover:text-slate-200"
              }`}
            >
              <MousePointerClick className="h-3.5 w-3.5" />
            </button>
          </>
        )}
        <button
          type="button"
          onClick={onToggleSettings}
          title="Settings"
          className="rounded-md p-1.5 text-slate-400 transition hover:bg-slate-800/80 hover:text-slate-100"
        >
          <Settings className="h-3.5 w-3.5" />
        </button>

        {desktop && (
          <>
            <span className="mx-1 h-4 w-px bg-slate-700/60" />
            <button
              type="button"
              onClick={onMinimize}
              title="Minimize"
              className="rounded-md p-1.5 text-slate-400 transition hover:bg-slate-800/80 hover:text-slate-100"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onHide}
              title="Hide to tray (Ctrl+Shift+Space to restore)"
              className="rounded-md p-1.5 text-slate-400 transition hover:bg-slate-800/80 hover:text-emerald-300"
            >
              <EyeOff className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              title="Quit Parikit AI"
              className="rounded-md p-1.5 text-slate-400 transition hover:bg-rose-500/20 hover:text-rose-300"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </>
        )}
      </div>
    </header>
  );
}
