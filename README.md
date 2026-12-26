# Interview Assist App — Real-Time Voice Interview Assistant

A lightweight, floating AI desktop interview assistant built with **Electron.js**, **React.js / Next.js**, **Node.js + WebSocket (`ws`)**, **real-time Speech-to-Text**, and **OpenAI API** (with optional Gemini & local Ollama support).

It captures spoken questions in real time, filters incomplete fragments and duplicate prompts, analyzes the question category/depth/concepts, and streams concise or detailed technically accurate answers with highlighted keywords, text-to-speech, conversation memory, and OS-level screen-share privacy controls.

## Features

### 1. Floating Assistant Interface (Electron)
- Frameless, translucent, compact **always-on-top** window that can be moved, resized, minimized, or hidden to the system tray.
- **Compact mode** toggle shrinks the overlay to a mini live-listening pill.
- **Reposition presets** (`Top Left`, `Top Right`, `Center`, `Bottom Left`, `Bottom Right`) and automatic window bounds persistence.
- **Screen-share privacy** using `BrowserWindow.setContentProtection(true)` (`WDA_EXCLUDEFROMCAPTURE` on Windows, `NSWindow.sharingType = .none` on macOS) plus opacity slider, click-through mode, and taskbar hiding.
- Explicit Electron **microphone permission handling** for the app's own origin.

### 2. Real-Time Voice Recognition
- Microphone capture with `echoCancellation`, `noiseSuppression`, and `autoGainControl`.
- Live **Web Audio API VAD (Voice Activity Detection)** with an animated level meter, configurable noise gate, and end-of-question silence pause indicator.
- Multi-engine Speech-to-Text:
  - **OpenAI Whisper (`whisper-1`)** via the Node.js WebSocket server (recommended for Electron reliability and accent coverage).
  - **Deepgram Nova-2** (optional ultra-low-latency STT).
  - **Browser Web Speech API** (instant streaming interim transcripts when running in Chromium/Chrome).
- Configurable accent/language (`Auto-detect`, `en-US`, `en-IN`, `en-GB`, `en-AU`, `en-CA`).
- **Completeness guard** avoids answering half-finished thoughts or short backchannels (`"okay"`, `"yeah"`).

### 3. AI Question Analysis & Intelligent Answer Generation
Every finalized question goes through a two-stage WebSocket pipeline:
1. **Structured Question Analysis** — detects:
   - Category (`JavaScript`, `Node.js`, `React`, `Angular`, `MongoDB`, `SQL`, `DSA`, `System Design`, `HR / Behavioral`, `General Tech`, `Follow-up`)
   - Technical concepts involved
   - Expected answer depth (`Quick`, `Standard`, `Deep Dive`)
   - Important keywords to highlight
   - Response format (`code`, `explanation`, `example`, `code+explanation`, `behavioral`)
2. **Tailored Streaming Answer Generation**:
   - **Technical (JS, Node.js, React, Angular, MongoDB, SQL)**: accurate explanations, idiomatic examples, real-world scenarios.
   - **DSA**: approach, clean code, explicit **Time & Space Complexity (Big-O)**, and edge cases.
   - **HR / Behavioral**: natural, conversational, professional first-person answers.

### 4. Answer Presentation & Performance
- Live token streaming over WebSocket with latency & RTT display.
- **Keyword highlighting** directly in rendered Markdown prose (code blocks stay untouched).
- **Short / Detailed** answer mode toggle (both globally and per-answer regeneration).
- **Text-to-Speech (TTS)** play/stop & adjustable rate for accessibility.
- **Duplicate question suppression** (normalized + Jaccard token similarity within a rolling window).
- **Conversation history** persisted in `localStorage` for contextual follow-ups.
- Graceful timeout handling, transient retry, automatic WebSocket reconnect, and HTTP fallback when WebSocket is offline.

## Quick Start

1. Install dependencies:
   ```bash
   npm install
   ```

2. Configure environment keys in `.env.local`:
   ```bash
   copy .env.example .env.local
   ```
   Recommended setup: set `OPENAI_API_KEY` (powers question analysis, answer generation, **and** Whisper Speech-to-Text). Optionally add `DEEPGRAM_API_KEY`, `GEMINI_API_KEY`, or use local **Ollama**.

3. Run the full **Desktop + WebSocket + Next.js** app:
   ```bash
   npm run electron:dev
   ```

   For a production build:
   ```bash
   npm run electron:start
   ```

   *(To run only the web UI and WebSocket server, run `npm run server:compile && npm run ws:start` and `npm run dev` in separate terminals.)*

## Global Hotkeys (Desktop Mode)

| Shortcut | Action |
| --- | --- |
| `Ctrl+Shift+Space` | Show / hide overlay |
| `Ctrl+Shift+V` | Toggle real-time voice listening |
| `Ctrl+Shift+H` | Toggle screen-share protection (`Hidden` / `Visible`) |
| `Ctrl+Shift+M` | Toggle click-through mode |
| `Ctrl+Shift+O` | Cycle window opacity |

## Architecture

- `electron/` — Electron main process, IPC preload bridge, content protection, tray menu, bounds persistence, mic permissions.
- `server/` — Standalone Node.js WebSocket server (`ws`) for STT, completeness guard, deduplication, AI question analysis, and streamed answer generation.
- `src/` — React/Next.js frontend, custom hooks (`useVoiceCapture`, `useInterviewSocket`), Markdown/code rendering with keyword highlighting, TTS, and fallback HTTP API routes (`/api/chat`, `/api/config`).
