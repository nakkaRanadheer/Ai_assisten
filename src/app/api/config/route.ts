import { NextResponse } from "next/server";
import { ProviderId, ServerProviderStatus } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function isOllamaReachable(baseUrl: string): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 700);
  try {
    const res = await fetch(`${baseUrl.replace(/\/+$/, "")}/api/tags`, {
      signal: controller.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function GET(): Promise<NextResponse<ServerProviderStatus>> {
  const openaiConfigured = Boolean(process.env.OPENAI_API_KEY?.trim());
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
  const deepgramConfigured = Boolean(process.env.DEEPGRAM_API_KEY?.trim());
  const ollamaBaseUrl =
    process.env.OLLAMA_BASE_URL?.trim() || "http://localhost:11434";
  const ollamaConfigured = await isOllamaReachable(ollamaBaseUrl);
  const defaultProvider: ProviderId = openaiConfigured
    ? "openai"
    : geminiConfigured
    ? "gemini"
    : "ollama";

  return NextResponse.json({
    gemini: {
      configured: geminiConfigured,
      defaultModel: process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite",
    },
    openai: {
      configured: openaiConfigured,
      defaultModel: process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini",
      defaultBaseUrl:
        process.env.OPENAI_BASE_URL?.trim() || "https://api.openai.com/v1",
    },
    ollama: {
      configured: ollamaConfigured,
      defaultModel: process.env.OLLAMA_MODEL?.trim() || "llama3.2",
      defaultBaseUrl: ollamaBaseUrl,
    },
    deepgram: {
      configured: deepgramConfigured,
    },
    whisperStt: {
      configured: openaiConfigured,
      model: process.env.OPENAI_STT_MODEL?.trim() || "whisper-1",
    },
    geminiStt: {
      configured: geminiConfigured,
      model: process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite",
    },
    wsPort: Number(process.env.PARIKIT_WS_PORT || process.env.WS_PORT || 3001),
    wsUrl:
      process.env.PARIKIT_WS_URL?.trim() ||
      process.env.NEXT_PUBLIC_WS_URL?.trim() ||
      undefined,
    defaultProvider,
  });
}
