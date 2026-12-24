"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { SttEngine } from "@/lib/types";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
  message?: string;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function chooseMimeType(): string {
  if (typeof MediaRecorder === "undefined") return "audio/webm";
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/ogg;codecs=opus",
    "audio/mp4",
  ];
  for (const type of candidates) {
    if (MediaRecorder.isTypeSupported(type)) return type;
  }
  return "audio/webm";
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || "");
      const idx = result.indexOf(",");
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error("Failed to encode audio segment."));
    reader.readAsDataURL(blob);
  });
}

export interface UseVoiceCaptureOptions {
  engine: SttEngine;
  hasServerStt: boolean;
  serverSttLabel?: string;
  language: string;
  silenceThresholdMs: number;
  noiseGate: number;
  onTranscriptFinal: (text: string) => void;
  onAudioFinal: (audioBase64: string, mimeType: string) => void;
  onError: (message: string) => void;
}

export function useVoiceCapture(opts: UseVoiceCaptureOptions) {
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [silenceProgress, setSilenceProgress] = useState(0);
  const [interimText, setInterimText] = useState("");
  const [activeEngineLabel, setActiveEngineLabel] = useState<string>("idle");
  const [permissionError, setPermissionError] = useState<string | null>(null);

  const optsRef = useRef(opts);
  optsRef.current = opts;

  const isListeningRef = useRef(false);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);

  // Server MediaRecorder refs
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const speechDetectedInSegmentRef = useRef(false);
  const speechStartedAtRef = useRef<number>(0);
  const lastVoiceAtRef = useRef<number>(0);
  const flushingRef = useRef(false);
  const mimeTypeRef = useRef<string>("audio/webm");
  const resolvedModeRef = useRef<"server" | "browser">("browser");

  // Browser Web Speech API refs
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const finalBufferRef = useRef<string>("");
  const liveInterimRef = useRef<string>("");
  const browserSilenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const browserRestartingRef = useRef(false);
  const browserFatalErrorRef = useRef(false);

  const resolveMode = useCallback((): "server" | "browser" => {
    const { engine, hasServerStt } = optsRef.current;
    if (engine === "openai" || engine === "deepgram" || engine === "gemini") {
      return "server";
    }
    if (engine === "browser") return "browser";
    // "auto": prefer server STT when configured (works reliably inside Electron)
    return hasServerStt ? "server" : "browser";
  }, []);

  const stopBrowserTimer = useCallback(() => {
    if (browserSilenceTimerRef.current) {
      clearTimeout(browserSilenceTimerRef.current);
      browserSilenceTimerRef.current = null;
    }
  }, []);

  const flushBrowserTranscript = useCallback(() => {
    stopBrowserTimer();
    const combined = `${finalBufferRef.current} ${liveInterimRef.current}`
      .replace(/\s+/g, " ")
      .trim();
    finalBufferRef.current = "";
    liveInterimRef.current = "";
    setInterimText("");
    setSilenceProgress(0);
    if (combined) {
      optsRef.current.onTranscriptFinal(combined);
    }
  }, [stopBrowserTimer]);

  const scheduleBrowserFlush = useCallback(() => {
    stopBrowserTimer();
    const delay = optsRef.current.silenceThresholdMs;
    lastVoiceAtRef.current = Date.now();
    browserSilenceTimerRef.current = setTimeout(() => {
      flushBrowserTranscript();
    }, delay);
  }, [flushBrowserTranscript, stopBrowserTimer]);

  const startMediaRecorderSegment = useCallback(() => {
    const stream = streamRef.current;
    if (!stream || !isListeningRef.current) return;
    if (typeof MediaRecorder === "undefined") {
      optsRef.current.onError("MediaRecorder is not supported in this environment.");
      return;
    }

    chunksRef.current = [];
    speechDetectedInSegmentRef.current = false;
    speechStartedAtRef.current = 0;

    try {
      const mimeType = chooseMimeType();
      mimeTypeRef.current = mimeType;
      const recorder = new MediaRecorder(stream, {
        mimeType,
        audioBitsPerSecond: 32_000,
      });

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const hadSpeech = speechDetectedInSegmentRef.current;
        const duration = speechStartedAtRef.current
          ? Date.now() - speechStartedAtRef.current
          : 0;
        const captured = chunksRef.current;
        chunksRef.current = [];
        speechDetectedInSegmentRef.current = false;
        speechStartedAtRef.current = 0;
        setSilenceProgress(0);
        setIsSpeaking(false);

        const shouldSend = hadSpeech && duration >= 450 && captured.length > 0;
        flushingRef.current = false;

        if (shouldSend) {
          const blob = new Blob(captured, { type: mimeTypeRef.current });
          void blobToBase64(blob)
            .then((base64) => {
              optsRef.current.onAudioFinal(base64, mimeTypeRef.current);
            })
            .catch((err) => {
              optsRef.current.onError(
                err instanceof Error ? err.message : "Failed to prepare audio."
              );
            });
        }

        if (isListeningRef.current && resolvedModeRef.current === "server") {
          startMediaRecorderSegment();
        }
      };

      recorder.start(200);
      recorderRef.current = recorder;
    } catch (err) {
      optsRef.current.onError(
        err instanceof Error ? err.message : "Could not start audio recorder."
      );
    }
  }, []);

  const flushServerSegment = useCallback(() => {
    const rec = recorderRef.current;
    if (!rec || rec.state === "inactive" || flushingRef.current) return;
    flushingRef.current = true;
    try {
      rec.stop();
    } catch {
      flushingRef.current = false;
    }
  }, []);

  const startVadLoop = useCallback(() => {
    const analyser = analyserRef.current;
    if (!analyser) return;
    const dataArray = new Uint8Array(analyser.fftSize);
    let lastUiUpdate = 0;

    const tick = () => {
      if (!isListeningRef.current) return;
      analyser.getByteTimeDomainData(dataArray);

      let sumSquares = 0;
      for (let i = 0; i < dataArray.length; i++) {
        const normalized = (dataArray[i] - 128) / 128;
        sumSquares += normalized * normalized;
      }
      const rms = Math.sqrt(sumSquares / dataArray.length);
      const now = Date.now();
      const { noiseGate, silenceThresholdMs } = optsRef.current;

      const active = rms >= noiseGate;
      if (active) {
        if (!speechDetectedInSegmentRef.current && resolvedModeRef.current === "server") {
          speechDetectedInSegmentRef.current = true;
          speechStartedAtRef.current = now;
        }
        lastVoiceAtRef.current = now;
      }

      if (now - lastUiUpdate >= 65) {
        lastUiUpdate = now;
        const scaledLevel = Math.min(1, rms / 0.16);
        setAudioLevel(scaledLevel);
        setIsSpeaking(active);

        if (resolvedModeRef.current === "server") {
          if (speechDetectedInSegmentRef.current) {
            const silentFor = now - lastVoiceAtRef.current;
            const prog = Math.min(1, Math.max(0, silentFor / silenceThresholdMs));
            setSilenceProgress(prog);

            const maxSegmentMs = 24_000;
            const segmentAge = now - speechStartedAtRef.current;
            if (silentFor >= silenceThresholdMs || segmentAge >= maxSegmentMs) {
              setSilenceProgress(0);
              flushServerSegment();
            }
          } else {
            setSilenceProgress(0);
          }
        } else {
          // Browser mode silence countdown visual
          const hasText = Boolean(
            finalBufferRef.current.trim() || liveInterimRef.current.trim()
          );
          if (hasText) {
            const silentFor = now - lastVoiceAtRef.current;
            setSilenceProgress(Math.min(1, Math.max(0, silentFor / silenceThresholdMs)));
          } else {
            setSilenceProgress(0);
          }
        }
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
  }, [flushServerSegment]);

  const stop = useCallback(() => {
    isListeningRef.current = false;
    setIsListening(false);
    setIsSpeaking(false);
    setAudioLevel(0);
    setSilenceProgress(0);
    setActiveEngineLabel("idle");
    stopBrowserTimer();

    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      try {
        // Send pending speech when user stops manually
        recorderRef.current.stop();
      } catch {
        // Ignore stop errors
      }
    }
    recorderRef.current = null;

    if (recognitionRef.current) {
      const rec = recognitionRef.current;
      recognitionRef.current = null;
      const hadFatalError = browserFatalErrorRef.current;
      const pending = hadFatalError
        ? ""
        : `${finalBufferRef.current} ${liveInterimRef.current}`
            .replace(/\s+/g, " ")
            .trim();
      try {
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        if (hadFatalError) {
          rec.abort();
        } else {
          rec.stop();
        }
      } catch {
        // Ignore
      }
      if (hadFatalError) {
        finalBufferRef.current = "";
        liveInterimRef.current = "";
        setInterimText("");
      } else if (pending) {
        finalBufferRef.current = "";
        liveInterimRef.current = "";
        setInterimText("");
        optsRef.current.onTranscriptFinal(pending);
      }
    }

    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }

    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    analyserRef.current = null;
  }, [stopBrowserTimer]);

  const startBrowserRecognition = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      optsRef.current.onError(
        "Browser Speech-to-Text is unavailable here. Add DEEPGRAM_API_KEY, OPENAI_API_KEY, or GEMINI_API_KEY in .env.local or Settings for real-time server STT."
      );
      return false;
    }

    browserFatalErrorRef.current = false;
    const recognition = new Ctor();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang =
      optsRef.current.language && optsRef.current.language !== "auto"
        ? optsRef.current.language
        : "en-US";

    recognition.onresult = (event) => {
      let interim = "";
      let appendedFinal = false;

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const transcript = result[0]?.transcript ?? "";
        if (result.isFinal) {
          finalBufferRef.current = `${finalBufferRef.current} ${transcript}`
            .replace(/\s+/g, " ")
            .trim();
          appendedFinal = true;
        } else {
          interim += transcript;
        }
      }

      liveInterimRef.current = interim.trim();
      const preview = `${finalBufferRef.current} ${liveInterimRef.current}`
        .replace(/\s+/g, " ")
        .trim();
      setInterimText(preview);

      if (preview) {
        scheduleBrowserFlush();
      } else if (appendedFinal) {
        scheduleBrowserFlush();
      }
    };

    recognition.onerror = (event) => {
      if (event.error === "no-speech" || event.error === "aborted") return;
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        browserFatalErrorRef.current = true;
        setPermissionError("Microphone or speech service permission denied.");
        optsRef.current.onError(
          "Browser Speech service was denied. Add DEEPGRAM_API_KEY, OPENAI_API_KEY, or GEMINI_API_KEY in .env.local or Settings for reliable STT."
        );
        stop();
        return;
      }
      if (event.error === "network") {
        browserFatalErrorRef.current = true;
        optsRef.current.onError(
          "Browser Speech API network error (Electron Chromium blocks Google Speech). Add DEEPGRAM_API_KEY, OPENAI_API_KEY, or GEMINI_API_KEY in .env.local (or Settings → Voice & STT) and run the WebSocket server (npm run electron:dev or npm run ws:start)."
        );
        stop();
        return;
      }
      optsRef.current.onError(`Speech recognition error: ${event.error}`);
    };

    recognition.onend = () => {
      if (
        !isListeningRef.current ||
        resolvedModeRef.current !== "browser" ||
        browserFatalErrorRef.current ||
        recognitionRef.current !== recognition
      ) {
        return;
      }
      if (browserRestartingRef.current) return;
      browserRestartingRef.current = true;
      setTimeout(() => {
        browserRestartingRef.current = false;
        if (
          !isListeningRef.current ||
          resolvedModeRef.current !== "browser" ||
          browserFatalErrorRef.current ||
          recognitionRef.current !== recognition
        ) {
          return;
        }
        try {
          recognition.start();
        } catch {
          // Ignore invalid state if already started
        }
      }, 220);
    };

    try {
      recognition.start();
      recognitionRef.current = recognition;
      return true;
    } catch (err) {
      optsRef.current.onError(
        err instanceof Error ? err.message : "Could not start Speech Recognition."
      );
      return false;
    }
  }, [scheduleBrowserFlush, stop]);

  const start = useCallback(async () => {
    if (isListeningRef.current) return;
    setPermissionError(null);

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      const msg = "Microphone capture is unavailable in this environment.";
      setPermissionError(msg);
      optsRef.current.onError(msg);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });

      streamRef.current = stream;

      const audioCtx = new AudioContext();
      audioCtxRef.current = audioCtx;
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.6;
      source.connect(analyser);
      analyserRef.current = analyser;

      const mode = resolveMode();
      resolvedModeRef.current = mode;
      isListeningRef.current = true;
      setIsListening(true);

      if (mode === "server") {
        const eng =
          optsRef.current.engine === "auto"
            ? optsRef.current.serverSttLabel || "Server STT"
            : optsRef.current.engine === "deepgram"
            ? "Deepgram"
            : optsRef.current.engine === "gemini"
            ? "Gemini STT"
            : "Whisper";
        setActiveEngineLabel(eng);
        startMediaRecorderSegment();
      } else {
        setActiveEngineLabel("Browser STT");
        const ok = startBrowserRecognition();
        if (!ok) {
          stop();
          return;
        }
      }

      startVadLoop();
    } catch (err) {
      const msg =
        err instanceof Error && err.name === "NotAllowedError"
          ? "Microphone permission denied. Allow microphone access and try again."
          : err instanceof Error
          ? err.message
          : "Could not access microphone.";
      setPermissionError(msg);
      optsRef.current.onError(msg);
      stop();
    }
  }, [resolveMode, startBrowserRecognition, startMediaRecorderSegment, startVadLoop, stop]);

  const toggle = useCallback(() => {
    if (isListeningRef.current) {
      stop();
    } else {
      void start();
    }
  }, [start, stop]);

  const forceFinalize = useCallback(() => {
    if (!isListeningRef.current) return;
    if (resolvedModeRef.current === "server") {
      if (speechDetectedInSegmentRef.current || chunksRef.current.length > 0) {
        speechDetectedInSegmentRef.current = true;
        if (!speechStartedAtRef.current) {
          speechStartedAtRef.current = Date.now() - 800;
        }
        flushServerSegment();
      }
    } else {
      flushBrowserTranscript();
    }
  }, [flushBrowserTranscript, flushServerSegment]);

  const clearInterim = useCallback(() => {
    finalBufferRef.current = "";
    liveInterimRef.current = "";
    setInterimText("");
    setSilenceProgress(0);
    stopBrowserTimer();
    if (resolvedModeRef.current === "server") {
      speechDetectedInSegmentRef.current = false;
      speechStartedAtRef.current = 0;
      chunksRef.current = [];
    }
  }, [stopBrowserTimer]);

  useEffect(() => {
    return () => {
      stop();
    };
  }, [stop]);

  return {
    isListening,
    isSpeaking,
    audioLevel,
    silenceProgress,
    interimText,
    activeEngineLabel,
    permissionError,
    start,
    stop,
    toggle,
    forceFinalize,
    clearInterim,
  };
}
