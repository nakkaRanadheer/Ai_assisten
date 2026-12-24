"use client";

import {
  AlertTriangle,
  CheckCircle2,
  Keyboard,
  Mic,
  Shield,
  Volume2,
  X,
} from "lucide-react";
import {
  PROVIDER_META,
  ProviderId,
  ProviderSettings,
  ServerProviderStatus,
  STT_LANGUAGES,
  SttEngine,
  VoiceSettings,
} from "@/lib/types";
import { DesktopState, SnapPosition } from "@/types/desktop";

interface SettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  settings: ProviderSettings;
  onChangeSettings: (next: ProviderSettings) => void;
  voiceSettings: VoiceSettings;
  onChangeVoiceSettings: (next: VoiceSettings) => void;
  serverStatus: ServerProviderStatus | null;
  hasServerStt: boolean;
  desktop: DesktopState | null;
  onUpdateDesktop: {
    setContentProtection: (enabled: boolean) => void;
    setAlwaysOnTop: (enabled: boolean) => void;
    setClickThrough: (enabled: boolean) => void;
    setSkipTaskbar: (enabled: boolean) => void;
    setCompactMode: (enabled: boolean) => void;
    snap: (position: SnapPosition) => void;
    setOpacity: (value: number) => void;
  };
}

export function SettingsDrawer({
  open,
  onClose,
  settings,
  onChangeSettings,
  voiceSettings,
  onChangeVoiceSettings,
  serverStatus,
  hasServerStt,
  desktop,
  onUpdateDesktop,
}: SettingsDrawerProps) {
  if (!open) return null;

  const meta = PROVIDER_META[settings.provider];
  const providerServer = serverStatus?.[settings.provider];

  const handleProviderChange = (provider: ProviderId) => {
    const serverDefaultModel = serverStatus?.[provider]?.defaultModel;
    const serverDefaultBaseUrl =
      provider === "openai"
        ? serverStatus?.openai.defaultBaseUrl
        : provider === "ollama"
        ? serverStatus?.ollama.defaultBaseUrl
        : "";

    onChangeSettings({
      ...settings,
      provider,
      model: serverDefaultModel || PROVIDER_META[provider].defaultModel,
      baseUrl: serverDefaultBaseUrl || PROVIDER_META[provider].placeholderBaseUrl,
      apiKey: "",
    });
  };

  return (
    <div className="absolute inset-0 z-30 flex justify-end bg-black/45 backdrop-blur-[2px]">
      <div className="flex h-full w-full max-w-[380px] flex-col border-l border-slate-700/50 bg-slate-950/95 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-100">Settings</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4 text-xs">
          {/* Voice & Speech-to-Text */}
          <section className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/60 p-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
              <Mic className="h-3.5 w-3.5 text-emerald-400" />
              Real-Time Voice & Speech-to-Text
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  { id: "auto", label: "Auto (Recommended)" },
                  { id: "deepgram", label: "Deepgram Nova-2" },
                  { id: "openai", label: "OpenAI Whisper" },
                  { id: "gemini", label: "Gemini STT" },
                  { id: "browser", label: "Browser Speech" },
                ] as Array<{ id: SttEngine; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() =>
                    onChangeVoiceSettings({ ...voiceSettings, sttEngine: opt.id })
                  }
                  className={`rounded-lg border px-2 py-1.5 text-[10.5px] font-medium transition ${
                    opt.id === "auto" ? "col-span-2" : ""
                  } ${
                    voiceSettings.sttEngine === opt.id
                      ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-200"
                      : "border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-700 hover:text-slate-200"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap gap-1.5 text-[10px]">
              {serverStatus?.deepgram.configured && (
                <span className="inline-flex items-center gap-1 rounded bg-emerald-500/10 px-1.5 py-0.5 text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" /> Deepgram key detected
                </span>
              )}
              {serverStatus?.whisperStt.configured && (
                <span className="inline-flex items-center gap-1 rounded bg-emerald-500/10 px-1.5 py-0.5 text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" /> Whisper STT ready
                </span>
              )}
              {(serverStatus?.geminiStt?.configured ||
                serverStatus?.gemini.configured) && (
                <span className="inline-flex items-center gap-1 rounded bg-emerald-500/10 px-1.5 py-0.5 text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" /> Gemini STT ready
                </span>
              )}
            </div>

            {!hasServerStt && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-[10.5px] leading-relaxed text-amber-200">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                <span>
                  No server STT key configured. Electron blocks Google Browser Speech
                  API. Add <code className="rounded bg-black/30 px-1">DEEPGRAM_API_KEY</code>,{" "}
                  <code className="rounded bg-black/30 px-1">OPENAI_API_KEY</code>, or{" "}
                  <code className="rounded bg-black/30 px-1">GEMINI_API_KEY</code> in{" "}
                  <code className="rounded bg-black/30 px-1">.env.local</code> (or below)
                  and restart with <code className="rounded bg-black/30 px-1">npm run electron:dev</code>.
                </span>
              </div>
            )}

            {(voiceSettings.sttEngine === "deepgram" ||
              voiceSettings.sttEngine === "auto") && (
              <label className="block space-y-1">
                <span className="text-[11px] text-slate-400">
                  Deepgram API Key (optional, fastest STT)
                </span>
                <input
                  type="password"
                  value={voiceSettings.sttApiKey}
                  onChange={(e) =>
                    onChangeVoiceSettings({
                      ...voiceSettings,
                      sttApiKey: e.target.value,
                    })
                  }
                  placeholder="Optional if DEEPGRAM_API_KEY is in .env.local"
                  autoComplete="off"
                  className="w-full rounded-lg border border-slate-700/80 bg-slate-950/80 px-2.5 py-1.5 text-xs text-slate-100 outline-none focus:border-emerald-500/60"
                />
              </label>
            )}

            {(voiceSettings.sttEngine === "openai" ||
              voiceSettings.sttEngine === "auto") &&
              settings.provider !== "openai" &&
              !serverStatus?.whisperStt.configured && (
                <label className="block space-y-1">
                  <span className="text-[11px] text-slate-400">
                    OpenAI API Key for Whisper STT (optional)
                  </span>
                  <input
                    type="password"
                    value={voiceSettings.openaiSttApiKey ?? ""}
                    onChange={(e) =>
                      onChangeVoiceSettings({
                        ...voiceSettings,
                        openaiSttApiKey: e.target.value,
                      })
                    }
                    placeholder="sk-... (optional if OPENAI_API_KEY is in .env.local)"
                    autoComplete="off"
                    className="w-full rounded-lg border border-slate-700/80 bg-slate-950/80 px-2.5 py-1.5 text-xs text-slate-100 outline-none focus:border-emerald-500/60"
                  />
                </label>
              )}

            <label className="block space-y-1">
              <span className="text-[11px] text-slate-400">Accent / Language</span>
              <select
                value={voiceSettings.sttLanguage}
                onChange={(e) =>
                  onChangeVoiceSettings({
                    ...voiceSettings,
                    sttLanguage: e.target.value,
                  })
                }
                className="w-full rounded-lg border border-slate-700/80 bg-slate-950/80 px-2.5 py-1.5 text-xs text-slate-100 outline-none focus:border-emerald-500/60"
              >
                {STT_LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.label}
                  </option>
                ))}
              </select>
            </label>

            <div>
              <div className="mb-1 flex items-center justify-between text-[11px] text-slate-300">
                <span>End-of-question silence pause</span>
                <span className="font-mono text-slate-400">
                  {(voiceSettings.silenceThresholdMs / 1000).toFixed(1)}s
                </span>
              </div>
              <input
                type="range"
                min={900}
                max={3000}
                step={100}
                value={voiceSettings.silenceThresholdMs}
                onChange={(e) =>
                  onChangeVoiceSettings({
                    ...voiceSettings,
                    silenceThresholdMs: Number(e.target.value),
                  })
                }
                className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-slate-700 accent-emerald-400"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between text-[11px] text-slate-300">
                <span>Background noise gate</span>
                <span className="font-mono text-slate-400">
                  {Math.round(voiceSettings.noiseGate * 1000)}
                </span>
              </div>
              <input
                type="range"
                min={0.01}
                max={0.1}
                step={0.005}
                value={voiceSettings.noiseGate}
                onChange={(e) =>
                  onChangeVoiceSettings({
                    ...voiceSettings,
                    noiseGate: Number(e.target.value),
                  })
                }
                className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-slate-700 accent-emerald-400"
              />
            </div>

            <ToggleRow
              label="Auto-answer completed questions"
              description="Immediately analyze & stream answers after silence"
              checked={voiceSettings.autoAnswer}
              onChange={(v) =>
                onChangeVoiceSettings({ ...voiceSettings, autoAnswer: v })
              }
            />
          </section>

          {/* Answer Presentation & Accessibility */}
          <section className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/60 p-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
              <Volume2 className="h-3.5 w-3.5 text-sky-400" />
              Answer Presentation & Accessibility
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {(["short", "detailed"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() =>
                    onChangeVoiceSettings({ ...voiceSettings, answerMode: mode })
                  }
                  className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium capitalize transition ${
                    voiceSettings.answerMode === mode
                      ? "border-sky-500/50 bg-sky-500/15 text-sky-200"
                      : "border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-700"
                  }`}
                >
                  {mode} mode
                </button>
              ))}
            </div>

            <ToggleRow
              label="Highlight technical keywords"
              description="Emphasize key concepts inside answers"
              checked={voiceSettings.highlightKeywords}
              onChange={(v) =>
                onChangeVoiceSettings({ ...voiceSettings, highlightKeywords: v })
              }
            />

            <ToggleRow
              label="Auto-speak answers (TTS)"
              description="Read completed answers aloud automatically"
              checked={voiceSettings.ttsAutoSpeak}
              onChange={(v) =>
                onChangeVoiceSettings({ ...voiceSettings, ttsAutoSpeak: v })
              }
            />

            <div>
              <div className="mb-1 flex items-center justify-between text-[11px] text-slate-300">
                <span>Speech rate (TTS)</span>
                <span className="font-mono text-slate-400">
                  {voiceSettings.ttsRate.toFixed(2)}x
                </span>
              </div>
              <input
                type="range"
                min={0.8}
                max={1.5}
                step={0.05}
                value={voiceSettings.ttsRate}
                onChange={(e) =>
                  onChangeVoiceSettings({
                    ...voiceSettings,
                    ttsRate: Number(e.target.value),
                  })
                }
                className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-slate-700 accent-sky-400"
              />
            </div>
          </section>

          {/* Desktop Privacy Section */}
          <section className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/60 p-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
              <Shield className="h-3.5 w-3.5 text-emerald-400" />
              Screen-Share Privacy & Window
            </div>

            {desktop ? (
              <div className="space-y-2.5">
                <ToggleRow
                  label="Hide from screen share"
                  description="Uses OS content protection (WDA_EXCLUDEFROMCAPTURE)"
                  checked={desktop.contentProtection}
                  onChange={onUpdateDesktop.setContentProtection}
                />
                <ToggleRow
                  label="Always on top"
                  description="Keep floating above other windows"
                  checked={desktop.alwaysOnTop}
                  onChange={onUpdateDesktop.setAlwaysOnTop}
                />
                <ToggleRow
                  label="Compact mode"
                  description="Shrink window to mini live assistant view"
                  checked={desktop.compactMode}
                  onChange={onUpdateDesktop.setCompactMode}
                />
                <ToggleRow
                  label="Click-through mode"
                  description="Let mouse clicks pass through this window"
                  checked={desktop.clickThrough}
                  onChange={onUpdateDesktop.setClickThrough}
                />
                <ToggleRow
                  label="Hide from taskbar"
                  description="Keep accessible from the system tray"
                  checked={desktop.skipTaskbar}
                  onChange={onUpdateDesktop.setSkipTaskbar}
                />

                <div>
                  <div className="mb-1.5 text-[11px] text-slate-300">Quick reposition</div>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { id: "top-left", label: "Top-L" },
                        { id: "center", label: "Center" },
                        { id: "top-right", label: "Top-R" },
                        { id: "bottom-left", label: "Bot-L" },
                        { id: "bottom-right", label: "Bot-R" },
                      ] as Array<{ id: SnapPosition; label: string }>
                    ).map((pos) => (
                      <button
                        key={pos.id}
                        type="button"
                        onClick={() => onUpdateDesktop.snap(pos.id)}
                        className="rounded border border-slate-700/80 bg-slate-950/60 px-2 py-1 text-[10px] text-slate-300 transition hover:border-emerald-500/40 hover:text-emerald-200"
                      >
                        {pos.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="pt-1">
                  <div className="mb-1.5 flex items-center justify-between text-[11px] text-slate-300">
                    <span>Window opacity</span>
                    <span className="font-mono text-slate-400">
                      {Math.round(desktop.opacity * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.35}
                    max={1}
                    step={0.01}
                    value={desktop.opacity}
                    onChange={(e) => onUpdateDesktop.setOpacity(Number(e.target.value))}
                    className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-slate-700 accent-emerald-400"
                  />
                </div>
              </div>
            ) : (
              <p className="leading-relaxed text-slate-400">
                You are viewing the app in a standard browser tab. Launch with{" "}
                <code className="rounded bg-slate-800 px-1 py-0.5 text-emerald-300">
                  npm run electron:dev
                </code>{" "}
                for OS-level screen-share protection.
              </p>
            )}
          </section>

          {/* AI Provider Section */}
          <section className="space-y-3">
            <h3 className="text-xs font-semibold text-slate-200">AI Provider</h3>
            <div className="grid grid-cols-3 gap-1.5">
              {(["openai", "gemini", "ollama"] as ProviderId[]).map((id) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleProviderChange(id)}
                  className={`rounded-lg border px-2 py-2 text-[11px] font-medium transition ${
                    settings.provider === id
                      ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-200"
                      : "border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-700 hover:text-slate-200"
                  }`}
                >
                  {id === "openai" ? "OpenAI" : id === "gemini" ? "Gemini" : "Ollama"}
                </button>
              ))}
            </div>

            {providerServer?.configured && settings.provider !== "ollama" && (
              <div className="flex items-center gap-1.5 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                Server key detected in .env.local
              </div>
            )}

            <label className="block space-y-1">
              <span className="text-[11px] text-slate-400">Model</span>
              <input
                type="text"
                value={settings.model}
                onChange={(e) => onChangeSettings({ ...settings, model: e.target.value })}
                placeholder={meta.defaultModel}
                className="w-full rounded-lg border border-slate-700/80 bg-slate-900 px-3 py-2 text-xs text-slate-100 outline-none focus:border-emerald-500/60"
              />
            </label>

            {settings.provider !== "ollama" && (
              <label className="block space-y-1">
                <span className="text-[11px] text-slate-400">{meta.keyLabel}</span>
                <input
                  type="password"
                  value={settings.apiKey}
                  onChange={(e) =>
                    onChangeSettings({ ...settings, apiKey: e.target.value })
                  }
                  placeholder={meta.keyPlaceholder}
                  autoComplete="off"
                  className="w-full rounded-lg border border-slate-700/80 bg-slate-900 px-3 py-2 text-xs text-slate-100 outline-none focus:border-emerald-500/60"
                />
              </label>
            )}

            {settings.provider !== "gemini" && (
              <label className="block space-y-1">
                <span className="text-[11px] text-slate-400">Base URL</span>
                <input
                  type="text"
                  value={settings.baseUrl}
                  onChange={(e) =>
                    onChangeSettings({ ...settings, baseUrl: e.target.value })
                  }
                  placeholder={meta.placeholderBaseUrl}
                  className="w-full rounded-lg border border-slate-700/80 bg-slate-900 px-3 py-2 text-xs text-slate-100 outline-none focus:border-emerald-500/60"
                />
              </label>
            )}

            <label className="block space-y-1">
              <span className="text-[11px] text-slate-400">System Prompt</span>
              <textarea
                rows={3}
                value={settings.systemPrompt}
                onChange={(e) =>
                  onChangeSettings({ ...settings, systemPrompt: e.target.value })
                }
                className="w-full resize-none rounded-lg border border-slate-700/80 bg-slate-900 px-3 py-2 text-xs leading-relaxed text-slate-100 outline-none focus:border-emerald-500/60"
              />
            </label>
          </section>

          {/* Hotkeys Reference */}
          <section className="space-y-2 rounded-xl border border-slate-800 bg-slate-900/60 p-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
              <Keyboard className="h-3.5 w-3.5 text-sky-400" />
              Global Hotkeys (Desktop Mode)
            </div>
            <div className="space-y-1.5 text-[11px] text-slate-400">
              <HotkeyRow label="Show / hide overlay" keys="Ctrl+Shift+Space" />
              <HotkeyRow label="Toggle voice listening" keys="Ctrl+Shift+V" />
              <HotkeyRow label="Toggle screen protection" keys="Ctrl+Shift+H" />
              <HotkeyRow label="Toggle click-through" keys="Ctrl+Shift+M" />
              <HotkeyRow label="Cycle opacity" keys="Ctrl+Shift+O" />
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

function ToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-3 rounded-lg py-1 text-left"
    >
      <div>
        <div className="text-xs font-medium text-slate-200">{label}</div>
        <div className="text-[10px] text-slate-400">{description}</div>
      </div>
      <span
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition ${
          checked ? "bg-emerald-500" : "bg-slate-700"
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition ${
            checked ? "translate-x-[18px]" : "translate-x-1"
          }`}
        />
      </span>
    </button>
  );
}

function HotkeyRow({ label, keys }: { label: string; keys: string }) {
  return (
    <div className="flex items-center justify-between">
      <span>{label}</span>
      <kbd className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 font-mono text-[10px] text-slate-200">
        {keys}
      </kbd>
    </div>
  );
}
