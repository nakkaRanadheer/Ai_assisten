import { ProviderId, SttEngine } from "./types";

const STT_TIMEOUT_MS = 18_000;

export interface SttResult {
  text: string;
  engine: string;
}

function getFileExtension(mimeType: string): string {
  const lower = mimeType.toLowerCase();
  if (lower.includes("wav")) return "wav";
  if (lower.includes("ogg")) return "ogg";
  if (lower.includes("mp4") || lower.includes("m4a")) return "m4a";
  if (lower.includes("mpeg") || lower.includes("mp3")) return "mp3";
  return "webm";
}

function normalizeLanguage(lang?: string): string | undefined {
  if (!lang || lang === "auto") return undefined;
  // OpenAI Whisper expects ISO-639-1 ("en"), whereas Deepgram accepts "en-US", "en-IN", etc.
  return lang.split("-")[0] || undefined;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = STT_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function transcribeWithOpenAI(
  audioBuffer: Buffer,
  mimeType: string,
  apiKey: string,
  baseUrl: string,
  language?: string
): Promise<SttResult> {
  const model = process.env.OPENAI_STT_MODEL?.trim() || "whisper-1";
  const ext = getFileExtension(mimeType);
  const form = new FormData();
  const uint8 = new Uint8Array(audioBuffer);
  const blob = new Blob([uint8], { type: mimeType || "audio/webm" });
  form.append("file", blob, `speech.${ext}`);
  form.append("model", model);
  const isoLang = normalizeLanguage(language);
  if (isoLang) {
    form.append("language", isoLang);
  }
  form.append(
    "prompt",
    "Software engineering interview. Terms: JavaScript, TypeScript, Node.js, React, Angular, MongoDB, SQL, PostgreSQL, Big-O, DSA, REST, GraphQL, WebSocket, microservices."
  );

  const endpoint = `${baseUrl.replace(/\/+$/, "")}/audio/transcriptions`;
  const res = await fetchWithTimeout(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
    },
    body: form,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(
      `OpenAI STT error (${res.status}): ${errText.slice(0, 220) || res.statusText}`
    );
  }

  const data = (await res.json()) as { text?: string };
  return {
    text: (data.text ?? "").trim(),
    engine: `openai:${model}`,
  };
}

async function transcribeWithDeepgram(
  audioBuffer: Buffer,
  mimeType: string,
  apiKey: string,
  language?: string
): Promise<SttResult> {
  const params = new URLSearchParams({
    model: "nova-2",
    smart_format: "true",
    punctuate: "true",
    filler_words: "false",
  });
  if (language && language !== "auto") {
    params.set("language", language);
  } else {
    params.set("detect_language", "true");
  }

  const res = await fetchWithTimeout(
    `https://api.deepgram.com/v1/listen?${params.toString()}`,
    {
      method: "POST",
      headers: {
        Authorization: `Token ${apiKey}`,
        "Content-Type": mimeType || "audio/webm",
      },
      body: new Uint8Array(audioBuffer),
    }
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(
      `Deepgram STT error (${res.status}): ${errText.slice(0, 220) || res.statusText}`
    );
  }

  const data = (await res.json()) as {
    results?: {
      channels?: Array<{
        alternatives?: Array<{ transcript?: string }>;
      }>;
    };
  };

  const transcript =
    data.results?.channels?.[0]?.alternatives?.[0]?.transcript?.trim() ?? "";

  return {
    text: transcript,
    engine: "deepgram:nova-2",
  };
}

async function transcribeWithGemini(
  audioBase64: string,
  mimeType: string,
  apiKey: string,
  model?: string,
  language?: string
): Promise<SttResult> {
  const resolvedModel =
    model?.trim() || process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";
  const cleanMimeType = (mimeType || "audio/webm").split(";")[0].trim() || "audio/webm";
  const langHint =
    language && language !== "auto" ? ` The speaker is using ${language}.` : "";

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    resolvedModel
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const res = await fetchWithTimeout(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [
        {
          role: "user",
          parts: [
            {
              text:
                "Transcribe the spoken audio accurately as plain text only. Do not answer the question, summarize, or add quotes/commentary. If there is no clear speech, return an empty string." +
                langHint,
            },
            {
              inlineData: {
                mimeType: cleanMimeType,
                data: audioBase64,
              },
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0,
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(
      `Gemini STT error (${res.status}): ${errText.slice(0, 220) || res.statusText}`
    );
  }

  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };

  const text = (
    data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? ""
  ).trim();

  return {
    text,
    engine: `gemini:${resolvedModel}`,
  };
}

export async function transcribeAudio(opts: {
  audioBase64: string;
  mimeType: string;
  engine: SttEngine;
  provider?: ProviderId;
  model?: string;
  clientApiKey?: string;
  clientSttKey?: string;
  clientOpenaiSttKey?: string;
  baseUrl?: string;
  language?: string;
}): Promise<SttResult> {
  const audioBuffer = Buffer.from(opts.audioBase64, "base64");
  if (audioBuffer.length < 400) {
    return { text: "", engine: "skipped" };
  }

  const deepgramKey =
    opts.clientSttKey?.trim() || process.env.DEEPGRAM_API_KEY?.trim() || "";
  const openaiKey =
    opts.clientOpenaiSttKey?.trim() ||
    (opts.provider === "openai" || !opts.provider
      ? opts.clientApiKey?.trim()
      : "") ||
    process.env.OPENAI_API_KEY?.trim() ||
    "";
  const geminiKey =
    (opts.provider === "gemini" ? opts.clientApiKey?.trim() : "") ||
    process.env.GEMINI_API_KEY?.trim() ||
    "";
  const openaiBaseUrl =
    (opts.provider === "openai" || !opts.provider ? opts.baseUrl?.trim() : "") ||
    process.env.OPENAI_BASE_URL?.trim() ||
    "https://api.openai.com/v1";

  const resolvedEngine: SttEngine =
    opts.engine === "auto"
      ? deepgramKey
        ? "deepgram"
        : openaiKey
        ? "openai"
        : geminiKey
        ? "gemini"
        : "browser"
      : opts.engine;

  if (resolvedEngine === "deepgram") {
    if (!deepgramKey) {
      throw new Error(
        "Deepgram API key is missing. Add DEEPGRAM_API_KEY in .env.local or Settings, or switch STT Engine."
      );
    }
    return transcribeWithDeepgram(audioBuffer, opts.mimeType, deepgramKey, opts.language);
  }

  if (resolvedEngine === "openai") {
    if (!openaiKey) {
      throw new Error(
        "OpenAI API key is required for Whisper transcription. Add OPENAI_API_KEY in .env.local or Settings."
      );
    }
    return transcribeWithOpenAI(
      audioBuffer,
      opts.mimeType,
      openaiKey,
      openaiBaseUrl,
      opts.language
    );
  }

  if (resolvedEngine === "gemini") {
    if (!geminiKey) {
      throw new Error(
        "Gemini API key is required for Gemini audio transcription. Add GEMINI_API_KEY in .env.local or Settings."
      );
    }
    const geminiModel = opts.provider === "gemini" ? opts.model : undefined;
    return transcribeWithGemini(
      opts.audioBase64,
      opts.mimeType,
      geminiKey,
      geminiModel,
      opts.language
    );
  }

  throw new Error(
    "No server Speech-to-Text API key configured. Add DEEPGRAM_API_KEY, OPENAI_API_KEY, or GEMINI_API_KEY in .env.local or Settings."
  );
}
