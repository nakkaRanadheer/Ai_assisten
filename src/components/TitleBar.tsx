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
  const [menuOpen, setMenuOpen] = useState(false);
  const isProtected = desktop?.contentProtection ?? false;

  return (
    <header className="drag-region relative z-40 flex h-11 shrink-0 items-center justify-between gap-2 border-b border-slate-700/40 bg-slate-950/75 px-2.5 select-none">
      <div className="flex min-w-0 items-center gap-1.5">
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
          Interview Assist App
        </span>

        {desktop ? (
          <button
            type="button"
            onClick={onToggleProtection}
            title="Toggle screen-share protection (Ctrl+Shift+H)"
            className={`no-drag flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-1.5 py-0.5 text-[10px] font-medium transition ${
              isProtected
                ? "border border-emerald-500/30 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                : "border border-amber-500/30 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25"
            }`}
          >
            <EyeOff className="h-2.5 w-2.5 shrink-0" />
            <span>{isProtected ? "Hidden" : "Visible"}</span>
          </button>
        ) : (
          <span className="shrink-0 whitespace-nowrap rounded-full border border-slate-600/40 bg-slate-800/70 px-2 py-0.5 text-[10px] text-slate-300">
            Browser
          </span>
        )}
      </div>

      <div className="no-drag flex shrink-0 items-center gap-0.5">
        <button
          type="button"
          onClick={onNewChat}
          title="New chat"
          aria-label="New chat"
          className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-emerald-500/30 bg-emerald-500/15 font-medium text-emerald-300 transition hover:bg-emerald-500/25 hover:text-emerald-200 ${
            desktop ? "mr-0.5 px-1.5 py-0.5 text-[10px]" : "mr-1 px-2 py-1 text-[11px]"
          }`}
        >
          <Plus className="h-3 w-3 shrink-0" />
          <span>{desktop ? "New" : "New Chat"}</span>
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
          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              title="Window controls (Snap, Compact, Pin, Click-through)"
              className={`rounded-md p-1.5 transition ${
                menuOpen || desktop.compactMode || desktop.clickThrough
                  ? "bg-slate-800/80 text-emerald-300"
                  : "text-slate-400 hover:bg-slate-800/80 hover:text-slate-100"
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
            </button>
            {menuOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setMenuOpen(false)}
                  aria-hidden="true"
                />
                <div className="absolute right-0 top-8 z-50 w-48 rounded-lg border border-slate-700/70 bg-slate-950/95 p-1.5 shadow-2xl">
                  <div className="space-y-0.5 pb-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        onToggleCompact();
                        setMenuOpen(false);
                      }}
                      className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-[11px] text-slate-200 transition hover:bg-slate-800"
                    >
                      <span className="flex items-center gap-2">
                        {desktop.compactMode ? (
                          <Maximize2 className="h-3 w-3 text-emerald-400" />
                        ) : (
                          <Minimize2 className="h-3 w-3 text-slate-400" />
                        )}
                        {desktop.compactMode ? "Expand window" : "Compact mode"}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onTogglePin();
                        setMenuOpen(false);
                      }}
                      className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-[11px] text-slate-200 transition hover:bg-slate-800"
                    >
                      <span className="flex items-center gap-2">
                        <Pin
                          className={`h-3 w-3 ${
                            desktop.alwaysOnTop ? "text-sky-400" : "text-slate-500"
                          }`}
                        />
                        Always on top
                      </span>
                      <span className="text-[10px] text-slate-400">
                        {desktop.alwaysOnTop ? "On" : "Off"}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onToggleClickThrough();
                        setMenuOpen(false);
                      }}
                      className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-[11px] text-slate-200 transition hover:bg-slate-800"
                    >
                      <span className="flex items-center gap-2">
                        <MousePointerClick
                          className={`h-3 w-3 ${
                            desktop.clickThrough ? "text-violet-400" : "text-slate-500"
                          }`}
                        />
                        Click-through
                      </span>
                      <span className="text-[10px] text-slate-400">
                        {desktop.clickThrough ? "On" : "Off"}
                      </span>
                    </button>
                  </div>
                  <div className="border-t border-slate-800 pt-1.5">
                    <div className="px-2 pb-1 text-[9.5px] font-medium uppercase tracking-wider text-slate-500">
                      Snap Position
                    </div>
                    {SNAP_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          onSnap(opt.id);
                          setMenuOpen(false);
                        }}
                        className="block w-full rounded px-2 py-1 text-left text-[11px] text-slate-300 transition hover:bg-slate-800 hover:text-emerald-200"
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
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
            <span className="mx-0.5 h-4 w-px bg-slate-700/60" />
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
              title="Quit Interview Assist App"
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
