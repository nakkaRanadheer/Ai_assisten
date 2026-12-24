# Parikit AI — Initial Version (v0.1.0) Documentation

This document explains the initial version of **Parikit AI**, a floating **AI Real-Time Voice Interview Assistant** built with **Electron.js**, **React / Next.js**, **Node.js + WebSocket (`ws`)**, **Speech-to-Text (STT)**, and **LLM APIs** (OpenAI, Gemini, and local Ollama).

---

## 1. Overview

Parikit AI started as a lightweight, screen-share protected floating chat overlay (`electron/` + `src/`). In this initial complete version (`v0.1.0`), it has been expanded into a real-time voice interview assistant that can:

- Float compactly above other desktop windows with user-controlled **screen-share protection**.
- Listen to spoken questions through the microphone with **Voice Activity Detection (VAD)** and noise suppression.
- Ignore incomplete fragments, short acknowledgments, and duplicate questions.
- Analyze each question (category, concepts, expected depth, keywords, response format).
- Stream concise (**Short**) or in-depth (**Detailed**) answers tailored to technical, DSA, and HR/behavioral interviews.
- Highlight technical keywords, support **Text-to-Speech (TTS)** playback, and maintain conversation history for follow-ups.

---

## 2. System Architecture

The application runs as **three cooperating processes**:

1. **Electron Shell (`electron/`)** — Manages the native floating desktop window, screen-share content protection, system tray, global hotkeys, window position persistence, and microphone permissions.
2. **Next.js / React Frontend (`src/`)** — Renders the translucent overlay UI, handles microphone capture/VAD, displays live transcripts, analysis badges, highlighted Markdown answers, TTS playback, settings, and fallback HTTP API routes (`/api/chat`, `/api/config`).
3. **Node.js WebSocket Server (`server/`)** — Handles real-time bidirectional streaming on port `3001` (`ws://localhost:3001`), running STT transcription, completeness/duplicate filtering, question analysis, and LLM answer streaming.

```mermaid
flowchart LR
  Mic["Microphone (Web Audio VAD)"] --> UI["React / Next.js UI (port 3000)"]
  UI <-->|"Electron IPC (preload.ts)"| Shell["Electron Shell (Always-on-Top / Privacy)"]
  UI <-->|"WebSocket (ws://localhost:3001)"| WS["Node.js WS Server (server/)"]
  WS --> STT["STT API (OpenAI Whisper / Deepgram)"]
  WS --> Filters["Completeness + Dedupe Filters"]
  Filters --> Analyzer["AI Question Analysis (JSON / Heuristic)"]
  Analyzer --> LLM["Streaming LLM (OpenAI / Gemini / Ollama)"]
  UI -.->|"Fallback HTTP (images or WS offline)"| API["Next.js /api/chat"]
```

---

## 3. Real-Time Processing Flow

When a user clicks **Listen** (or presses `Ctrl+Shift+V`):

1. **Audio Capture & VAD (`src/hooks/useVoiceCapture.ts`)**
   - Requests microphone access with `echoCancellation`, `noiseSuppression`, and `autoGainControl`.
   - Computes live RMS energy through Web Audio `AnalyserNode` to drive the level meter and filter out background noise below the configured **noise gate**.
   - Tracks silence after speech ends; once silence hits the configured threshold (`0.9s – 3.0s`, default `1.5s`), the utterance is finalized.
2. **Speech-to-Text (`src/hooks/useVoiceCapture.ts` + `server/stt.ts`)**
   - **Auto mode (default):** Prefers server-side STT (**Deepgram Nova-2** or **OpenAI Whisper `whisper-1`**) when a key is configured because Electron's built-in Chromium often restricts Google Web Speech services.
   - **Browser Speech mode:** Uses `SpeechRecognition` / `webkitSpeechRecognition` for live interim streaming in supported browsers.
   - Supports language/accent presets (`Auto-detect`, `en-US`, `en-IN`, `en-GB`, `en-AU`, `en-CA`).
3. **Completeness Guard (`server/question-utils.ts`)**
   - Rejects empty utterances, short backchannels (e.g. `"okay"`, `"yeah"`, `"right"`), trailing ellipses, and phrases ending mid-clause (e.g. `"tell me about"`, `"and"`).
4. **Duplicate Prevention (`server/question-utils.ts`)**
   - Compares normalized text and token overlap (Jaccard similarity ≥ `0.84` within a rolling 45-second window) to avoid re-answering the same question.
5. **Question Analysis (`server/llm.ts` + `server/question-utils.ts`)**
   - Requests structured JSON classification from the active LLM (with a fast deterministic heuristic fallback if offline or timed out):
     - `category`: `JavaScript`, `Node.js`, `React`, `Angular`, `MongoDB`, `SQL`, `DSA`, `System Design`, `HR / Behavioral`, `General Tech`, `Follow-up`, or `Incomplete`
     - `isCompleteQuestion`: boolean
     - `concepts`: 1–5 core concepts
     - `expectedDepth`: `Quick`, `Standard`, or `Deep Dive`
     - `keywords`: 3–8 technical terms to highlight
     - `responseFormat`: `code`, `explanation`, `example`, `code+explanation`, or `behavioral`
     - `isFollowUp`: boolean
6. **Streaming Answer Generation (`server/llm.ts`)**
   - Streams tokens over WebSocket using tailored system prompts:
     - **Short Mode:** Direct 1–2 sentence lead + 2–4 concise bullets (speakable in ~20–30s).
     - **Detailed Mode:** Structured breakdown, idiomatic code examples, edge cases, and real-world scenarios.
     - **DSA:** Approach, code, explicit **Time Complexity** and **Space Complexity** (Big-O), and edge cases.
     - **HR / Behavioral:** Natural, conversational first-person answers without robotic phrasing or code.
   - Sends up to 10 recent turns of conversation history so follow-up questions keep full context.
7. **Presentation (`src/components/MessageItem.tsx`)**
   - Renders streamed Markdown with copyable code blocks.
   - Highlights analyzed technical keywords directly in prose (code blocks stay untouched).
   - Provides **Speak / Stop** TTS controls, one-click **Detailed / Shorten** regeneration, and latency metrics.

---

## 4. Folder & File Guide

### Electron Shell (`electron/`)
| File | Responsibility |
| --- | --- |
| `electron/main.ts` | Creates frameless translucent window, applies `setContentProtection`, always-on-top, click-through, opacity, compact mode, corner snapping, bounds persistence (`window-bounds.json`), mic permission handlers, tray menu, and global hotkeys. |
| `electron/preload.ts` | Safe `contextBridge` API (`window.parikitDesktop`) exposing window controls and state/voice event listeners to the renderer. |

### WebSocket Backend (`server/`)
| File | Responsibility |
| --- | --- |
| `server/ws-server.ts` | Standalone `ws` server managing connections, heartbeats, cancellation, audio/transcript/ask events, and the full processing pipeline. |
| `server/stt.ts` | OpenAI Whisper (`audio/transcriptions`) and Deepgram (`nova-2`) audio transcription clients with timeouts. |
| `server/llm.ts` | Structured JSON question analyzer + streaming answer generator for OpenAI, Gemini, and Ollama with timeout guards and single transient retry. |
| `server/question-utils.ts` | Normalization, filler stripping, completeness checks, `QuestionDeduplicator`, heuristic fallback analyzer, and prompt builders. |
| `server/env.ts` | Zero-dependency loader for `.env.local` and `.env`. |
| `server/types.ts` | Shared protocol and domain types for the Node.js WebSocket server. |

### Frontend (`src/`)
| File | Responsibility |
| --- | --- |
| `src/app/page.tsx` & `layout.tsx` | Next.js App Router entry point and metadata. |
| `src/app/api/chat/route.ts` | Streaming HTTP chat endpoint (used for image attachments or when WebSocket is offline). |
| `src/app/api/config/route.ts` | Reports configured server API keys, default models, default provider, and WS port (without exposing secret values). |
| `src/hooks/useVoiceCapture.ts` | Microphone access, Web Audio VAD, MediaRecorder segmentation, and Web Speech API integration. |
| `src/hooks/useInterviewSocket.ts` | WebSocket client with auto-reconnect, ping/pong RTT, capabilities sync, and cancellation. |
| `src/components/ChatApp.tsx` | Main state coordinator unifying voice capture, WebSocket pipeline, HTTP fallback, conversation history, sample questions, and drawers. |
| `src/components/VoiceControlBar.tsx` | Mic toggle, animated audio meter, interim transcript preview, silence countdown, `Short`/`Detailed` switch, and WS status badge. |
| `src/components/AnalysisBadgeBar.tsx` | Category, depth, format, follow-up, and keyword badge strip on answer cards. |
| `src/components/MessageItem.tsx` | Markdown renderer with copyable code blocks, prose keyword highlighting, TTS toggle, mode regeneration, and latency badge. |
| `src/components/TitleBar.tsx` | Draggable title bar with screen-share shield badge, session actions, reposition popover, compact toggle, pin, click-through, settings, and window controls. |
| `src/components/SettingsDrawer.tsx` | Controls for STT engine, Deepgram key, accent/language, silence pause, noise gate, auto-answer, TTS rate, keyword highlight, window privacy/layout, AI provider/model/key, and hotkeys. |
| `src/lib/types.ts` & `src/lib/providers.ts` | Frontend types, defaults, sample questions, and HTTP streaming provider helpers. |
| `src/types/desktop.d.ts` | TypeScript declarations for `window.parikitDesktop`. |

---

## 5. WebSocket Message Protocol

**Client → Server**
- `ping` — Measures round-trip latency (`rttMs`).
- `audio_chunk` — Sends base64 audio segment + runtime config + recent history for server STT & pipeline.
- `transcript` — Sends finalized browser Speech-to-Text transcript for pipeline processing.
- `ask` — Sends typed/sample question or regenerates an existing answer in `short` / `detailed` mode.
- `cancel` — Aborts an active LLM request (or all active requests).
- `reset_dedupe` — Clears the duplicate-question window (used when starting a new session).

**Server → Client**
- `connected` — Reports available backend capabilities (`openai`, `gemini`, `ollama`, `deepgram`, `whisperStt`, `defaultProvider`).
- `pong` — Replies to `ping` with timestamps.
- `transcript_result` — Emits recognized text, STT engine used, and transcription latency.
- `status` — Emits current stage (`transcribing`, `analyzing`, `generating`).
- `analysis` — Emits structured `QuestionAnalysis` and analysis latency.
- `answer_delta` — Streams incremental answer text tokens.
- `answer_done` — Signals completion with `answerMode`, `totalLatencyMs`, `provider`, and `model`.
- `ignored` — Reports skipped utterance with `reason` (`incomplete`, `duplicate`, or `empty`) and `detail`.
- `error` — Surfaces structured error with `code`, `message`, and `retryable`.

---

## 6. Configuration & Environment Variables

Copy `.env.example` to `.env.local` and configure the keys you want to use:

| Variable | Purpose | Default |
| --- | --- | --- |
| `OPENAI_API_KEY` | Enables OpenAI analysis, streaming answers, and Whisper STT | *(empty)* |
| `OPENAI_BASE_URL` | Base URL for OpenAI or compatible APIs (Groq, OpenRouter, etc.) | `https://api.openai.com/v1` |
| `OPENAI_MODEL` | Chat/analysis model | `gpt-4o-mini` |
| `OPENAI_STT_MODEL` | Whisper transcription model | `whisper-1` |
| `DEEPGRAM_API_KEY` | Optional fast STT provider (`nova-2`) | *(empty)* |
| `GEMINI_API_KEY` | Optional Google Gemini LLM key | *(empty)* |
| `GEMINI_MODEL` | Gemini model | `gemini-2.5-flash` |
| `OLLAMA_BASE_URL` | Local Ollama endpoint (no key required) | `http://localhost:11434` |
| `OLLAMA_MODEL` | Ollama model | `llama3.2` |
| `PARIKIT_WS_PORT` | Port for the Node.js WebSocket server | `3001` |

*(API keys can also be entered in the in-app **Settings** drawer and are stored locally in `localStorage`.)*

---

## 7. Scripts & Hotkeys

### npm Scripts
*(On Windows PowerShell where script execution is restricted, use `npm.cmd` instead of `npm`.)*

| Command | Description |
| --- | --- |
| `npm run electron:dev` | Compiles Electron & WS server, then starts Next.js dev server + WS server + Electron desktop overlay. |
| `npm run electron:start` | Compiles Electron & WS server, builds Next.js for production, then runs all three. |
| `npm run typecheck` | Runs TypeScript checks for `tsconfig.json`, `tsconfig.electron.json`, and `tsconfig.server.json`. |
| `npm run electron:compile` | Compiles `electron/` → `dist-electron/`. |
| `npm run server:compile` | Compiles `server/` → `dist-server/`. |
| `npm run ws:start` | Starts only the compiled WebSocket server. |
| `npm run dev` | Starts only the Next.js frontend in browser mode (no OS screen-share protection). |
| `npm run build` | Builds the Next.js production bundle. |

### Global Hotkeys (Desktop Mode)
| Shortcut | Action |
| --- | --- |
| `Ctrl+Shift+Space` | Show / hide overlay |
| `Ctrl+Shift+V` | Toggle real-time voice listening |
| `Ctrl+Shift+H` | Toggle screen-share protection (`Hidden` / `Visible`) |
| `Ctrl+Shift+M` | Toggle click-through mode |
| `Ctrl+Shift+O` | Cycle window opacity |

---

## 8. Verification Status & Known Limitations

### Verified in Initial Version
- Dependencies installed (`ws`, `@types/ws`).
- TypeScript checks passed across all three targets (`tsconfig.json`, `tsconfig.electron.json`, `tsconfig.server.json`).
- `electron:compile`, `server:compile`, and `next build` all completed cleanly.
- Live WebSocket smoke test against `dist-server/ws-server.js` confirmed:
  - Connection handshake (`connected`) and heartbeat (`pong`).
  - Incomplete utterances (e.g. `"tell me about"`) are filtered out.
  - Technical questions (React `useMemo` vs `useCallback`) classify accurately as `React`.
  - Repeated identical questions are skipped as `duplicate`.
  - Behavioral questions classify accurately as `HR / Behavioral` with `behavioral` format.

### Current Limitations & Next Steps
- **API Keys Needed for Live Answers:** No `.env.local` file is present yet, so live STT transcription and streamed AI responses require adding `OPENAI_API_KEY` (and/or `DEEPGRAM_API_KEY`, `GEMINI_API_KEY`, or running Ollama).
- **Screen-Share Protection Scope:** `BrowserWindow.setContentProtection(true)` hides the window from standard OS capture APIs (Zoom, Meet, Teams, Discord, OBS), not hardware capture cards, external cameras, or specialized proctoring tools.
- **Suggested v0.2 Enhancements:**
  - True streaming partial transcripts over Deepgram Live WebSocket API (instead of end-of-utterance segments).
  - System/loopback audio capture option so interviewer voice from headphones/speakers can be transcribed directly alongside microphone input.
  - Packaging an installable desktop binary via `electron-builder`.
  - Automated unit tests for completeness, deduplication, and heuristic classification rules.
