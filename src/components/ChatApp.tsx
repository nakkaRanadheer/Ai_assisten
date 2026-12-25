"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ImagePlus,
  Info,
  Mic,
  Plus,
  Send,
  ShieldCheck,
  Square,
  Trash2,
  X,
} from "lucide-react";
import {
  AnswerMode,
  ChatMessage,
  ChatThread,
  DEFAULT_SYSTEM_PROMPT,
  DEFAULT_VOICE_SETTINGS,
  ImageAttachment,
  PROVIDER_META,
  ProviderSettings,
  QuestionAnalysis,
  SAMPLE_INTERVIEW_QUESTIONS,
  ServerProviderStatus,
  VoiceSettings,
} from "@/lib/types";
import { DesktopState } from "@/types/desktop";
import {
  useInterviewSocket,
  WsHistoryTurn,
  WsRuntimeConfig,
  WsServerEvent,
} from "@/hooks/useInterviewSocket";
import { useVoiceCapture } from "@/hooks/useVoiceCapture";
import { MessageItem } from "./MessageItem";
import { SettingsDrawer } from "./SettingsDrawer";
import { TitleBar } from "./TitleBar";
import { VoiceControlBar } from "./VoiceControlBar";

const THREADS_KEY = "parikit_threads_v1";
const SETTINGS_KEY = "parikit_settings_v1";
const VOICE_SETTINGS_KEY = "parikit_voice_settings_v1";

function createId(): string {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function createEmptyThread(): ChatThread {
  return {
    id: createId(),
    title: "Interview Session",
    messages: [],
    updatedAt: Date.now(),
  };
}

const DEFAULT_SETTINGS: ProviderSettings = {
  provider: "openai",
  model: PROVIDER_META.openai.defaultModel,
  apiKey: "",
  baseUrl: PROVIDER_META.openai.placeholderBaseUrl,
  systemPrompt: DEFAULT_SYSTEM_PROMPT,
};

function readFileAsAttachment(file: File): Promise<ImageAttachment> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      resolve({
        id: createId(),
        name: file.name || "image.png",
        mimeType: file.type || "image/png",
        dataUrl: String(reader.result),
      });
    };
    reader.onerror = () => reject(new Error("Could not read image file."));
    reader.readAsDataURL(file);
  });
}

function stripMarkdownForSpeech(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, " Code snippet omitted. ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_#>~-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

interface PendingTurnMeta {
  threadId: string;
  assistantMessageId: string;
  userMessageId?: string;
  source: "voice" | "text" | "sample";
  accumulated: string;
  sttEngine?: string;
  questionText?: string;
  analysis?: QuestionAnalysis;
}

export function ChatApp() {
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [activeId, setActiveId] = useState<string>("");
  const [settings, setSettings] = useState<ProviderSettings>(DEFAULT_SETTINGS);
  const [voiceSettings, setVoiceSettings] =
    useState<VoiceSettings>(DEFAULT_VOICE_SETTINGS);
  const [serverStatus, setServerStatus] = useState<ServerProviderStatus | null>(null);
  const [desktop, setDesktop] = useState<DesktopState | null>(null);

  const [input, setInput] = useState("");
  const [attachments, setAttachments] = useState<ImageAttachment[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [pipelineStatus, setPipelineStatus] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const activeWsRequestIdRef = useRef<string | null>(null);
  const pendingTurnsRef = useRef<Map<string, PendingTurnMeta>>(new Map());
  const threadsRef = useRef<ChatThread[]>([]);
  const activeIdRef = useRef<string>("");
  const voiceSettingsRef = useRef<VoiceSettings>(voiceSettings);
  const settingsRef = useRef<ProviderSettings>(settings);

  threadsRef.current = threads;
  activeIdRef.current = activeId;
  voiceSettingsRef.current = voiceSettings;
  settingsRef.current = settings;

  const stopSpeech = useCallback(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingMessageId(null);
  }, []);

  const speakText = useCallback(
    (messageId: string, content: string) => {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) {
        setError("Text-to-speech is not supported on this system.");
        return;
      }
      window.speechSynthesis.cancel();
      const plain = stripMarkdownForSpeech(content);
      if (!plain) return;

      const utterance = new SpeechSynthesisUtterance(plain);
      utterance.rate = voiceSettingsRef.current.ttsRate;
      utterance.onend = () => setSpeakingMessageId(null);
      utterance.onerror = () => setSpeakingMessageId(null);
      setSpeakingMessageId(messageId);
      window.speechSynthesis.speak(utterance);
    },
    []
  );

  const handleToggleSpeak = useCallback(
    (msg: ChatMessage) => {
      if (speakingMessageId === msg.id) {
        stopSpeech();
      } else {
        speakText(msg.id, msg.content);
      }
    },
    [speakingMessageId, speakText, stopSpeech]
  );

  const showTransientNotice = useCallback((text: string) => {
    setNotice(text);
    setTimeout(() => {
      setNotice((prev) => (prev === text ? null : prev));
    }, 4500);
  }, []);

  const ensureActiveThread = useCallback((): ChatThread => {
    const found =
      threadsRef.current.find((t) => t.id === activeIdRef.current) ??
      threadsRef.current[0];
    if (found) return found;
    const fresh = createEmptyThread();
    setThreads([fresh]);
    setActiveId(fresh.id);
    return fresh;
  }, []);

  const getHistoryTurns = useCallback((thread: ChatThread): WsHistoryTurn[] => {
    return thread.messages
      .filter((m) => Boolean(m.content.trim()))
      .slice(-12)
      .map((m) => ({
        role: m.role,
        content: m.content,
      }));
  }, []);

  const buildRuntimeConfig = useCallback(
    (overrides?: Partial<WsRuntimeConfig>): WsRuntimeConfig => {
      const s = settingsRef.current;
      const v = voiceSettingsRef.current;
      return {
        provider: s.provider,
        model: s.model,
        apiKey: s.apiKey || undefined,
        baseUrl: s.baseUrl || undefined,
        systemPrompt: s.systemPrompt,
        sttEngine: v.sttEngine,
        sttApiKey: v.sttApiKey || undefined,
        openaiSttApiKey: v.openaiSttApiKey || undefined,
        sttLanguage: v.sttLanguage,
        answerMode: v.answerMode,
        ...overrides,
      };
    },
    []
  );

  const handleWsEvent = useCallback(
    (event: WsServerEvent) => {
      if (event.type === "status") {
        setPipelineStatus(event.message || event.stage);
        return;
      }

      if (event.type === "ignored") {
        setPipelineStatus(null);
        const pending = pendingTurnsRef.current.get(event.id);
        if (pending) {
          // Remove empty placeholder if this came from a typed/sample call
          setThreads((prev) =>
            prev.map((t) =>
              t.id === pending.threadId
                ? {
                    ...t,
                    messages: t.messages.filter(
                      (m) => m.id !== pending.assistantMessageId
                    ),
                  }
                : t
            )
          );
          pendingTurnsRef.current.delete(event.id);
        }
        if (activeWsRequestIdRef.current === event.id) {
          activeWsRequestIdRef.current = null;
          setIsStreaming(false);
        }
        if (event.reason !== "empty") {
          showTransientNotice(
            event.reason === "incomplete"
              ? `Skipped incomplete speech: ${event.detail}`
              : `Skipped duplicate question: ${event.detail}`
          );
        }
        return;
      }

      if (event.type === "transcript_result") {
        let pending = pendingTurnsRef.current.get(event.id);
        if (!pending && event.isFinal) {
          const thread = ensureActiveThread();
          const userMessageId = createId();
          const assistantMessageId = createId();
          pending = {
            threadId: thread.id,
            userMessageId,
            assistantMessageId,
            source: "voice",
            accumulated: "",
            sttEngine: event.engine,
            questionText: event.text,
          };
          pendingTurnsRef.current.set(event.id, pending);
          setError(null);

          if (voiceSettingsRef.current.autoAnswer) {
            activeWsRequestIdRef.current = event.id;
            setIsStreaming(true);
            setThreads((prev) =>
              prev.map((t) =>
                t.id === thread.id
                  ? {
                      ...t,
                      title:
                        t.messages.length === 0 ? event.text.slice(0, 42) : t.title,
                      messages: [
                        ...t.messages,
                        {
                          id: userMessageId,
                          role: "user",
                          content: event.text,
                          createdAt: Date.now(),
                          source: "voice",
                          sttEngine: event.engine,
                        },
                        {
                          id: assistantMessageId,
                          role: "assistant",
                          content: "",
                          createdAt: Date.now(),
                          questionText: event.text,
                          answerMode: voiceSettingsRef.current.answerMode,
                        },
                      ],
                      updatedAt: Date.now(),
                    }
                  : t
              )
            );
          } else {
            setInput(event.text);
            pendingTurnsRef.current.delete(event.id);
          }
        }
        return;
      }

      if (event.type === "analysis") {
        let pending = pendingTurnsRef.current.get(event.id);
        if (!pending) {
          const thread = ensureActiveThread();
          const userMessageId = createId();
          const assistantMessageId = createId();
          pending = {
            threadId: thread.id,
            userMessageId,
            assistantMessageId,
            source: "voice",
            accumulated: "",
            questionText: event.question,
            analysis: event.analysis,
          };
          pendingTurnsRef.current.set(event.id, pending);
          activeWsRequestIdRef.current = event.id;
          setIsStreaming(true);
          setThreads((prev) =>
            prev.map((t) =>
              t.id === thread.id
                ? {
                    ...t,
                    title:
                      t.messages.length === 0
                        ? event.question.slice(0, 42)
                        : t.title,
                    messages: [
                      ...t.messages,
                      {
                        id: userMessageId,
                        role: "user",
                        content: event.question,
                        createdAt: Date.now(),
                        source: "voice",
                      },
                      {
                        id: assistantMessageId,
                        role: "assistant",
                        content: "",
                        createdAt: Date.now(),
                        questionText: event.question,
                        analysis: event.analysis,
                        answerMode: voiceSettingsRef.current.answerMode,
                      },
                    ],
                    updatedAt: Date.now(),
                  }
                : t
            )
          );
          return;
        }

        pending.analysis = event.analysis;
        pending.questionText = event.question;
        if (event.autoCorrected && event.question) {
          showTransientNotice(`Auto-corrected question: "${event.question}"`);
        }
        setThreads((prev) =>
          prev.map((t) =>
            t.id === pending!.threadId
              ? {
                  ...t,
                  messages: t.messages.map((m) => {
                    if (m.id === pending!.assistantMessageId) {
                      return {
                        ...m,
                        questionText: event.question,
                        analysis: event.analysis,
                      };
                    }
                    if (
                      event.autoCorrected &&
                      pending!.userMessageId &&
                      m.id === pending!.userMessageId
                    ) {
                      return {
                        ...m,
                        content: event.question,
                      };
                    }
                    return m;
                  }),
                }
              : t
          )
        );
        return;
      }

      if (event.type === "answer_delta") {
        const pending = pendingTurnsRef.current.get(event.id);
        if (!pending) return;
        pending.accumulated += event.delta;
        const content = pending.accumulated;
        setThreads((prev) =>
          prev.map((t) =>
            t.id === pending.threadId
              ? {
                  ...t,
                  messages: t.messages.map((m) =>
                    m.id === pending.assistantMessageId ? { ...m, content } : m
                  ),
                  updatedAt: Date.now(),
                }
              : t
          )
        );
        return;
      }

      if (event.type === "answer_done") {
        const pending = pendingTurnsRef.current.get(event.id);
        setPipelineStatus(null);
        if (pending) {
          const finalText = pending.accumulated;
          const msgId = pending.assistantMessageId;
          setThreads((prev) =>
            prev.map((t) =>
              t.id === pending.threadId
                ? {
                    ...t,
                    messages: t.messages.map((m) =>
                      m.id === msgId
                        ? {
                            ...m,
                            answerMode: event.answerMode,
                            latencyMs: event.totalLatencyMs,
                            provider: event.provider,
                            model: event.model,
                          }
                        : m
                    ),
                    updatedAt: Date.now(),
                  }
                : t
            )
          );
          pendingTurnsRef.current.delete(event.id);

          if (voiceSettingsRef.current.ttsAutoSpeak && finalText) {
            speakText(msgId, finalText);
          }
        }
        if (activeWsRequestIdRef.current === event.id) {
          activeWsRequestIdRef.current = null;
          setIsStreaming(false);
        }
        return;
      }

      if (event.type === "error") {
        setPipelineStatus(null);
        setError(event.message);
        if (event.id) {
          const pending = pendingTurnsRef.current.get(event.id);
          if (pending && !pending.accumulated) {
            setThreads((prev) =>
              prev.map((t) =>
                t.id === pending.threadId
                  ? {
                      ...t,
                      messages: t.messages.filter(
                        (m) => m.id !== pending.assistantMessageId
                      ),
                    }
                  : t
              )
            );
          }
          pendingTurnsRef.current.delete(event.id);
          if (activeWsRequestIdRef.current === event.id) {
            activeWsRequestIdRef.current = null;
            setIsStreaming(false);
          }
        }
      }
    },
    [ensureActiveThread, showTransientNotice, speakText]
  );

  const wsPort = serverStatus?.wsPort || 3001;
  const socket = useInterviewSocket(wsPort, handleWsEvent, serverStatus?.wsUrl);

  const hasDeepgramStt = Boolean(
    voiceSettings.sttApiKey.trim() ||
      socket.capabilities?.deepgram ||
      serverStatus?.deepgram.configured
  );
  const hasWhisperStt = Boolean(
    voiceSettings.openaiSttApiKey?.trim() ||
      socket.capabilities?.whisperStt ||
      serverStatus?.whisperStt.configured ||
      (settings.provider === "openai" && settings.apiKey.trim())
  );
  const hasGeminiStt = Boolean(
    socket.capabilities?.geminiStt ||
      socket.capabilities?.gemini ||
      serverStatus?.geminiStt?.configured ||
      serverStatus?.gemini.configured ||
      (settings.provider === "gemini" && settings.apiKey.trim())
  );
  const hasServerStt = hasDeepgramStt || hasWhisperStt || hasGeminiStt;
  const serverSttLabel = hasDeepgramStt
    ? "Deepgram"
    : hasWhisperStt
    ? "Whisper"
    : hasGeminiStt
    ? "Gemini STT"
    : undefined;

  const handleVoiceTranscriptFinal = useCallback(
    (text: string) => {
      if (!voiceSettingsRef.current.autoAnswer) {
        setInput((prev) => `${prev} ${text}`.trim());
        return;
      }
      const reqId = createId();
      const thread = ensureActiveThread();
      const history = getHistoryTurns(thread);

      if (socket.isConnected) {
        const sent = socket.sendTranscript({
          id: reqId,
          text,
          isFinal: true,
          config: buildRuntimeConfig(),
          history,
          autoAnswer: true,
        });
        if (sent) return;
      }

      // HTTP fallback when WebSocket is offline
      void handleSendViaHttp(text, [], "voice");
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [buildRuntimeConfig, ensureActiveThread, getHistoryTurns, socket]
  );

  const handleVoiceAudioFinal = useCallback(
    (audioBase64: string, mimeType: string) => {
      if (!socket.isConnected) {
        setError(
          "WebSocket server is offline (port 3001). Start with `npm run electron:dev`, or run `npm run server:compile && npm run ws:start` alongside `npm run dev`."
        );
        return;
      }
      const reqId = createId();
      const thread = ensureActiveThread();
      const history = getHistoryTurns(thread);

      socket.sendAudioChunk({
        id: reqId,
        audioBase64,
        mimeType,
        isFinal: true,
        config: buildRuntimeConfig(),
        history,
        autoAnswer: voiceSettingsRef.current.autoAnswer,
      });
    },
    [buildRuntimeConfig, ensureActiveThread, getHistoryTurns, socket]
  );

  const voice = useVoiceCapture({
    engine: voiceSettings.sttEngine,
    hasServerStt,
    serverSttLabel,
    language: voiceSettings.sttLanguage,
    silenceThresholdMs: voiceSettings.silenceThresholdMs,
    noiseGate: voiceSettings.noiseGate,
    onTranscriptFinal: handleVoiceTranscriptFinal,
    onAudioFinal: handleVoiceAudioFinal,
    onError: (msg) => setError(msg),
  });

  // Hydrate from localStorage + server config + Electron bridge
  useEffect(() => {
    try {
      const savedThreads = localStorage.getItem(THREADS_KEY);
      if (savedThreads) {
        const parsed = JSON.parse(savedThreads) as ChatThread[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          setThreads(parsed);
          setActiveId(parsed[0].id);
        } else {
          const fresh = createEmptyThread();
          setThreads([fresh]);
          setActiveId(fresh.id);
        }
      } else {
        const fresh = createEmptyThread();
        setThreads([fresh]);
        setActiveId(fresh.id);
      }

      const savedSettings = localStorage.getItem(SETTINGS_KEY);
      const hasSavedProvider = Boolean(savedSettings);
      if (savedSettings) {
        setSettings({
          ...DEFAULT_SETTINGS,
          ...(JSON.parse(savedSettings) as Partial<ProviderSettings>),
        });
      }

      const savedVoice = localStorage.getItem(VOICE_SETTINGS_KEY);
      if (savedVoice) {
        setVoiceSettings({
          ...DEFAULT_VOICE_SETTINGS,
          ...(JSON.parse(savedVoice) as Partial<VoiceSettings>),
        });
      }

      void fetch("/api/config")
        .then((res) => (res.ok ? (res.json() as Promise<ServerProviderStatus>) : null))
        .then((data) => {
          if (!data) return;
          setServerStatus(data);
          // Auto-select a configured server provider if user has no saved key for the saved provider
          setSettings((prev) => {
            const p = data.defaultProvider;
            if (!hasSavedProvider) {
              return {
                ...prev,
                provider: p,
                model: data[p].defaultModel,
                baseUrl:
                  p === "openai"
                    ? data.openai.defaultBaseUrl
                    : p === "ollama"
                    ? data.ollama.defaultBaseUrl
                    : "",
              };
            }
            const hasKeyForCurrent =
              prev.provider === "ollama"
                ? data.ollama.configured
                : Boolean(prev.apiKey.trim()) || data[prev.provider].configured;
            if (!hasKeyForCurrent && p !== "ollama" && data[p].configured) {
              return {
                ...prev,
                provider: p,
                model: data[p].defaultModel,
                baseUrl: p === "openai" ? data.openai.defaultBaseUrl : "",
              };
            }
            if (prev.provider === "gemini" && prev.model === "gemini-2.5-flash") {
              return { ...prev, model: data.gemini.defaultModel };
            }
            return prev;
          });
        })
        .catch(() => undefined);
    } catch {
      const fresh = createEmptyThread();
      setThreads([fresh]);
      setActiveId(fresh.id);
    }

    setHydrated(true);

    if (typeof window !== "undefined" && window.parikitDesktop) {
      const bridge = window.parikitDesktop;
      void bridge.getState().then(setDesktop);
      const unsubState = bridge.onStateChange(setDesktop);
      return unsubState;
    }
  }, []);

  // Register Electron Ctrl+Shift+V hotkey handler
  useEffect(() => {
    if (typeof window === "undefined" || !window.parikitDesktop) return;
    const unsubVoice = window.parikitDesktop.onVoiceToggle(() => {
      voice.toggle();
    });
    return unsubVoice;
  }, [voice]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(THREADS_KEY, JSON.stringify(threads));
    } catch {
      // Ignore quota errors
    }
  }, [threads, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Ignore
    }
  }, [settings, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(VOICE_SETTINGS_KEY, JSON.stringify(voiceSettings));
    } catch {
      // Ignore
    }
  }, [voiceSettings, hydrated]);

  const activeThread = threads.find((t) => t.id === activeId) ?? threads[0] ?? null;

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [activeThread?.messages.length, isStreaming]);

  const addImages = async (files: FileList | File[]) => {
    const imageFiles = Array.from(files).filter((f) => f.type.startsWith("image/"));
    if (!imageFiles.length) return;
    try {
      const loaded = await Promise.all(imageFiles.slice(0, 4).map(readFileAsAttachment));
      setAttachments((prev) => [...prev, ...loaded].slice(0, 4));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to attach image.");
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.files;
    if (items && items.length > 0) {
      const hasImage = Array.from(items).some((f) => f.type.startsWith("image/"));
      if (hasImage) {
        e.preventDefault();
        void addImages(items);
      }
    }
  };

  const handleNewChat = () => {
    if (isStreaming) {
      abortRef.current?.abort();
      if (activeWsRequestIdRef.current) {
        socket.cancel(activeWsRequestIdRef.current);
        activeWsRequestIdRef.current = null;
      }
      setIsStreaming(false);
    }
    stopSpeech();
    socket.resetDedupe();
    setInput("");
    setAttachments([]);
    setHistoryOpen(false);
    setError(null);
    setPipelineStatus(null);

    const current = threadsRef.current.find((t) => t.id === activeIdRef.current);
    if (current && current.messages.length === 0) {
      return;
    }

    const fresh = createEmptyThread();
    setThreads((prev) => [fresh, ...prev]);
    setActiveId(fresh.id);
  };

  const handleDeleteThread = (id: string) => {
    setThreads((prev) => {
      const next = prev.filter((t) => t.id !== id);
      if (next.length === 0) {
        const fresh = createEmptyThread();
        setActiveId(fresh.id);
        return [fresh];
      }
      if (activeId === id) {
        setActiveId(next[0].id);
      }
      return next;
    });
  };

  const handleStop = () => {
    abortRef.current?.abort();
    if (activeWsRequestIdRef.current) {
      socket.cancel(activeWsRequestIdRef.current);
      pendingTurnsRef.current.delete(activeWsRequestIdRef.current);
      activeWsRequestIdRef.current = null;
    }
    setPipelineStatus(null);
    setIsStreaming(false);
  };

  const handleSendViaHttp = async (
    text: string,
    imgs: ImageAttachment[],
    source: "voice" | "text" | "sample"
  ) => {
    const thread = ensureActiveThread();
    setError(null);

    const userMessage: ChatMessage = {
      id: createId(),
      role: "user",
      content: text,
      images: imgs.length ? imgs : undefined,
      createdAt: Date.now(),
      source,
    };
    const assistantMessageId = createId();
    const assistantPlaceholder: ChatMessage = {
      id: assistantMessageId,
      role: "assistant",
      content: "",
      createdAt: Date.now(),
      questionText: text,
      answerMode: voiceSettingsRef.current.answerMode,
    };

    const threadId = thread.id;
    const conversationHistory = [...thread.messages, userMessage];

    setThreads((prev) =>
      prev.map((t) =>
        t.id === threadId
          ? {
              ...t,
              title:
                t.messages.length === 0
                  ? (text || "Image prompt").slice(0, 42)
                  : t.title,
              messages: [...t.messages, userMessage, assistantPlaceholder],
              updatedAt: Date.now(),
            }
          : t
      )
    );
    setIsStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;
    const startMs = Date.now();

    try {
      const modeHint =
        voiceSettingsRef.current.answerMode === "short"
          ? "\nKeep the answer concise and scannable (20-30s spoken length)."
          : "\nGive a detailed, structured answer with examples and real-world scenarios.";
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          provider: settingsRef.current.provider,
          model: settingsRef.current.model,
          apiKey: settingsRef.current.apiKey || undefined,
          baseUrl: settingsRef.current.baseUrl || undefined,
          systemPrompt: `${settingsRef.current.systemPrompt}${modeHint}`,
          messages: conversationHistory.map((m) => ({
            role: m.role,
            content: m.content,
            images: m.images?.map((i) => ({
              mimeType: i.mimeType,
              dataUrl: i.dataUrl,
            })),
          })),
        }),
      });

      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || `Request failed with status ${res.status}`);
      }

      if (!res.body) {
        throw new Error("Empty response stream from server.");
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let accumulated = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const events = buffer.split("\n\n");
        buffer = events.pop() ?? "";

        for (const event of events) {
          const line = event
            .split("\n")
            .find((l) => l.trim().startsWith("data:"));
          if (!line) continue;
          const payloadStr = line.trim().slice(5).trim();
          if (!payloadStr || payloadStr === "[DONE]") continue;
          try {
            const payload = JSON.parse(payloadStr) as {
              text?: string;
              error?: string;
            };
            if (payload.error) throw new Error(payload.error);
            if (payload.text) {
              accumulated += payload.text;
              setThreads((prev) =>
                prev.map((t) =>
                  t.id === threadId
                    ? {
                        ...t,
                        messages: t.messages.map((m) =>
                          m.id === assistantMessageId
                            ? { ...m, content: accumulated }
                            : m
                        ),
                        updatedAt: Date.now(),
                      }
                    : t
                )
              );
            }
          } catch (err) {
            if (err instanceof SyntaxError) continue;
            throw err;
          }
        }
      }

      setThreads((prev) =>
        prev.map((t) =>
          t.id === threadId
            ? {
                ...t,
                messages: t.messages.map((m) =>
                  m.id === assistantMessageId
                    ? { ...m, latencyMs: Date.now() - startMs }
                    : m
                ),
              }
            : t
        )
      );
      if (voiceSettingsRef.current.ttsAutoSpeak && accumulated) {
        speakText(assistantMessageId, accumulated);
      }
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) {
        const message = err instanceof Error ? err.message : "Something went wrong.";
        setError(message);
        setThreads((prev) =>
          prev.map((t) =>
            t.id === threadId
              ? {
                  ...t,
                  messages: t.messages.filter(
                    (m) => !(m.id === assistantMessageId && !m.content)
                  ),
                }
              : t
          )
        );
      }
    } finally {
      abortRef.current = null;
      setIsStreaming(false);
    }
  };

  const handleAskText = (
    rawText: string,
    source: "text" | "sample" = "text"
  ) => {
    if (isStreaming) return;
    const text = rawText.trim();
    if (!text && attachments.length === 0) return;

    const currentAttachments = [...attachments];
    setInput("");
    setAttachments([]);
    setError(null);

    // Use HTTP route for image attachments (vision) or when WS is offline
    if (currentAttachments.length > 0 || !socket.isConnected) {
      void handleSendViaHttp(text, currentAttachments, source);
      return;
    }

    const thread = ensureActiveThread();
    const reqId = createId();
    const userMessageId = createId();
    const assistantMessageId = createId();
    const history = getHistoryTurns(thread);

    pendingTurnsRef.current.set(reqId, {
      threadId: thread.id,
      userMessageId,
      assistantMessageId,
      source,
      accumulated: "",
      questionText: text,
    });
    activeWsRequestIdRef.current = reqId;
    setIsStreaming(true);

    setThreads((prev) =>
      prev.map((t) =>
        t.id === thread.id
          ? {
              ...t,
              title: t.messages.length === 0 ? text.slice(0, 42) : t.title,
              messages: [
                ...t.messages,
                {
                  id: userMessageId,
                  role: "user",
                  content: text,
                  createdAt: Date.now(),
                  source,
                },
                {
                  id: assistantMessageId,
                  role: "assistant",
                  content: "",
                  createdAt: Date.now(),
                  questionText: text,
                  answerMode: voiceSettingsRef.current.answerMode,
                },
              ],
              updatedAt: Date.now(),
            }
          : t
      )
    );

    const sent = socket.askQuestion({
      id: reqId,
      question: text,
      config: buildRuntimeConfig({
        skipDedupe: true,
        skipCompletenessCheck: true,
      }),
      history,
    });

    if (!sent) {
      pendingTurnsRef.current.delete(reqId);
      activeWsRequestIdRef.current = null;
      setIsStreaming(false);
      void handleSendViaHttp(text, currentAttachments, source);
    }
  };

  const handleSwitchAnswerMode = (message: ChatMessage, targetMode: AnswerMode) => {
    if (isStreaming || !message.questionText || !activeThread) return;
    if (!socket.isConnected) {
      setError("Connect to WebSocket server to switch answer depth dynamically.");
      return;
    }

    setError(null);
    const reqId = createId();
    const threadId = activeThread.id;
    const history = getHistoryTurns(activeThread).filter(
      (h) => h.content !== message.content
    );

    pendingTurnsRef.current.set(reqId, {
      threadId,
      assistantMessageId: message.id,
      source: message.source || "text",
      accumulated: "",
      questionText: message.questionText,
      analysis: message.analysis,
    });
    activeWsRequestIdRef.current = reqId;
    setIsStreaming(true);

    setThreads((prev) =>
      prev.map((t) =>
        t.id === threadId
          ? {
              ...t,
              messages: t.messages.map((m) =>
                m.id === message.id
                  ? { ...m, content: "", answerMode: targetMode }
                  : m
              ),
            }
          : t
      )
    );

    socket.askQuestion({
      id: reqId,
      question: message.questionText,
      existingAnalysis: message.analysis,
      config: buildRuntimeConfig({
        answerMode: targetMode,
        skipDedupe: true,
        skipCompletenessCheck: true,
      }),
      history,
    });
  };

  const bridge = typeof window !== "undefined" ? window.parikitDesktop : undefined;
  const isCompact = desktop?.compactMode ?? false;

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden rounded-2xl border border-slate-700/50 bg-[rgba(10,14,24,0.92)] text-slate-100 shadow-2xl backdrop-blur-xl">
      <TitleBar
        desktop={desktop}
        onToggleProtection={() => {
          if (bridge && desktop) {
            void bridge.setContentProtection(!desktop.contentProtection);
          }
        }}
        onTogglePin={() => {
          if (bridge && desktop) {
            void bridge.setAlwaysOnTop(!desktop.alwaysOnTop);
          }
        }}
        onToggleClickThrough={() => {
          if (bridge && desktop) {
            void bridge.setClickThrough(!desktop.clickThrough);
          }
        }}
        onToggleCompact={() => {
          if (bridge && desktop) {
            void bridge.setCompactMode(!desktop.compactMode);
          }
        }}
        onSnap={(pos) => {
          if (bridge) {
            void bridge.snap(pos);
          }
        }}
        onNewChat={handleNewChat}
        onToggleHistory={() => {
          setHistoryOpen((v) => !v);
          setSettingsOpen(false);
        }}
        onToggleSettings={() => {
          setSettingsOpen((v) => !v);
          setHistoryOpen(false);
        }}
        onMinimize={() => void bridge?.minimize()}
        onHide={() => void bridge?.hide()}
        onClose={() => void bridge?.close()}
      />

      <VoiceControlBar
        isListening={voice.isListening}
        isSpeaking={voice.isSpeaking}
        audioLevel={voice.audioLevel}
        silenceProgress={voice.silenceProgress}
        interimText={voice.interimText}
        activeEngineLabel={voice.activeEngineLabel}
        pipelineStatus={pipelineStatus}
        wsStatus={socket.status}
        rttMs={socket.rttMs}
        answerMode={voiceSettings.answerMode}
        compact={isCompact}
        onToggleListen={voice.toggle}
        onForceFinalize={voice.forceFinalize}
        onClearInterim={voice.clearInterim}
        onToggleAnswerMode={() =>
          setVoiceSettings((prev) => ({
            ...prev,
            answerMode: prev.answerMode === "short" ? "detailed" : "short",
          }))
        }
      />

      <div className="relative flex flex-1 flex-col overflow-hidden">
        {/* History Drawer */}
        {historyOpen && (
          <div className="absolute inset-0 z-20 flex bg-black/45 backdrop-blur-[2px]">
            <div className="flex h-full w-64 flex-col border-r border-slate-700/50 bg-slate-950/95 shadow-xl">
              <div className="flex items-center justify-between border-b border-slate-800 px-3 py-2.5">
                <span className="text-xs font-semibold text-slate-200">
                  Interview Sessions
                </span>
                <button
                  type="button"
                  onClick={() => setHistoryOpen(false)}
                  className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="border-b border-slate-800/70 p-2">
                <button
                  type="button"
                  onClick={handleNewChat}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-3 py-2 text-xs font-medium text-emerald-200 transition hover:bg-emerald-500/25"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>New Chat</span>
                </button>
              </div>
              <div className="flex-1 space-y-1 overflow-y-auto p-2">
                {threads.map((t) => (
                  <div
                    key={t.id}
                    className={`group flex items-center justify-between gap-1 rounded-lg px-2.5 py-2 text-xs transition ${
                      t.id === activeThread?.id
                        ? "bg-emerald-500/15 text-emerald-200"
                        : "text-slate-400 hover:bg-slate-900 hover:text-slate-200"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (t.id !== activeId) {
                          socket.resetDedupe();
                        }
                        setActiveId(t.id);
                        setHistoryOpen(false);
                      }}
                      className="flex-1 truncate text-left"
                    >
                      {t.title}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteThread(t.id)}
                      title="Delete session"
                      className="rounded p-1 opacity-0 transition hover:bg-rose-500/20 hover:text-rose-300 group-hover:opacity-100"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
            <div
              className="flex-1"
              onClick={() => setHistoryOpen(false)}
              aria-hidden="true"
            />
          </div>
        )}

        {/* Settings Drawer */}
        <SettingsDrawer
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          settings={settings}
          onChangeSettings={setSettings}
          voiceSettings={voiceSettings}
          onChangeVoiceSettings={setVoiceSettings}
          serverStatus={serverStatus}
          hasServerStt={hasServerStt}
          desktop={desktop}
          onUpdateDesktop={{
            setContentProtection: (v) => void bridge?.setContentProtection(v),
            setAlwaysOnTop: (v) => void bridge?.setAlwaysOnTop(v),
            setClickThrough: (v) => void bridge?.setClickThrough(v),
            setSkipTaskbar: (v) => void bridge?.setSkipTaskbar(v),
            setCompactMode: (v) => void bridge?.setCompactMode(v),
            snap: (pos) => void bridge?.snap(pos),
            setOpacity: (v) => void bridge?.setOpacity(v),
          }}
        />

        {/* Browser mode notice */}
        {!desktop && hydrated && !isCompact && (
          <div className="flex items-center gap-2 border-b border-amber-500/20 bg-amber-500/10 px-3 py-1.5 text-[10.5px] text-amber-200">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span className="truncate">
              Browser tab is visible on screen share. Run{" "}
              <code className="rounded bg-black/30 px-1 font-mono text-[10px]">
                npm run electron:dev
              </code>{" "}
              for hidden desktop mode.
            </span>
          </div>
        )}

        {/* Messages */}
        <main
          className="flex-1 space-y-3 overflow-y-auto px-3 py-3"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (e.dataTransfer.files?.length) {
              void addImages(e.dataTransfer.files);
            }
          }}
        >
          {activeThread && activeThread.messages.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center px-3 text-center">
              <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl border border-emerald-500/30 bg-emerald-500/15 text-emerald-400">
                {voice.isListening ? (
                  <Mic className="h-5 w-5 animate-pulse" />
                ) : (
                  <ShieldCheck className="h-5 w-5" />
                )}
              </div>
              <h1 className="text-sm font-semibold text-slate-100">
                {voice.isListening
                  ? "Listening for Interview Questions"
                  : "Real-Time Voice Interview Assistant"}
              </h1>
              {!isCompact && (
                <>
                  <p className="mt-1 max-w-[300px] text-[11.5px] leading-relaxed text-slate-400">
                    Click <strong className="text-emerald-300">Listen</strong> (or press{" "}
                    <code className="rounded bg-slate-800 px-1 font-mono text-[10px]">
                      Ctrl+Shift+V
                    </code>
                    ) to capture spoken questions, analyze technical concepts, and stream
                    tailored answers with keyword highlights.
                  </p>
                  <div className="mt-4 flex flex-wrap justify-center gap-1.5">
                    {SAMPLE_INTERVIEW_QUESTIONS.map((sample) => (
                      <button
                        key={sample.label}
                        type="button"
                        onClick={() => handleAskText(sample.text, "sample")}
                        className="rounded-full border border-slate-700/70 bg-slate-900/75 px-2.5 py-1 text-[10.5px] text-slate-300 transition hover:border-emerald-500/45 hover:text-emerald-200"
                      >
                        Try {sample.label}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          ) : (
            activeThread?.messages.map((msg, idx) => (
              <MessageItem
                key={msg.id}
                message={msg}
                streaming={
                  isStreaming &&
                  msg.role === "assistant" &&
                  idx === activeThread.messages.length - 1
                }
                highlightKeywords={voiceSettings.highlightKeywords}
                isSpeaking={speakingMessageId === msg.id}
                onToggleSpeak={handleToggleSpeak}
                onSwitchMode={handleSwitchAnswerMode}
              />
            ))
          )}
          <div ref={bottomRef} />
        </main>

        {/* Transient notice (incomplete/duplicate filter) */}
        {notice && (
          <div className="mx-3 mb-2 flex items-center gap-2 rounded-lg border border-sky-500/25 bg-sky-500/10 px-2.5 py-1.5 text-[10.5px] text-sky-200">
            <Info className="h-3.5 w-3.5 shrink-0 text-sky-400" />
            <span className="truncate">{notice}</span>
          </div>
        )}

        {/* Error banner */}
        {error && (
          <div className="mx-3 mb-2 flex items-start justify-between gap-2 rounded-lg border border-rose-500/30 bg-rose-500/15 px-3 py-2 text-[11px] text-rose-200">
            <span className="break-words">{error}</span>
            <button
              type="button"
              onClick={() => setError(null)}
              className="shrink-0 text-rose-300 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Composer */}
        {!isCompact && (
          <footer className="border-t border-slate-800/80 bg-slate-950/75 p-2.5">
            {attachments.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-1.5">
                {attachments.map((img) => (
                  <div key={img.id} className="relative">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={img.dataUrl}
                      alt={img.name}
                      className="h-12 w-12 rounded-lg border border-slate-700 object-cover"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setAttachments((prev) =>
                          prev.filter((item) => item.id !== img.id)
                        )
                      }
                      className="absolute -right-1 -top-1 rounded-full bg-slate-900 p-0.5 text-slate-300 ring-1 ring-slate-700 hover:text-white"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-end gap-1.5 rounded-xl border border-slate-700/70 bg-slate-900/90 px-2 py-1.5 focus-within:border-emerald-500/50">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files) void addImages(e.target.files);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title="Attach screenshot (or paste / drag & drop)"
                className="mb-0.5 rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
              >
                <ImagePlus className="h-4 w-4" />
              </button>

              <textarea
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onPaste={handlePaste}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    handleAskText(input, "text");
                  }
                }}
                placeholder="Type or ask a follow-up question... (Enter to send)"
                className="max-h-28 min-h-[28px] flex-1 resize-none bg-transparent py-1 text-xs text-slate-100 placeholder-slate-500 outline-none"
              />

              {isStreaming ? (
                <button
                  type="button"
                  onClick={handleStop}
                  title="Stop generating"
                  className="mb-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-rose-500/20 text-rose-300 transition hover:bg-rose-500/30"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleAskText(input, "text")}
                  disabled={!input.trim() && attachments.length === 0}
                  title="Send question"
                  className="mb-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-500 text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-400"
                >
                  <Send className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="mt-1.5 flex items-center justify-between gap-2 px-1 text-[10px] text-slate-500">
              <span className="min-w-0 truncate font-mono">
                {settings.provider} · {settings.model}
              </span>
              <span className="shrink-0 whitespace-nowrap">
                <span className="hidden min-[440px]:inline">
                  Ctrl+Shift+Space overlay · Ctrl+Shift+V mic
                </span>
                <span className="min-[440px]:hidden">Ctrl+Shift+V mic</span>
              </span>
            </div>
          </footer>
        )}
      </div>
    </div>
  );
}
