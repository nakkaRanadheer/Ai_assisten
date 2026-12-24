import { ChatRequestBody } from "./types";

function parseDataUrl(dataUrl: string): { mimeType: string; base64: string } | null {
  const match = /^data:([^;]+);base64,(.+)$/.exec(dataUrl);
  if (!match) return null;
  return { mimeType: match[1], base64: match[2] };
}

function makeStreamEncoder(
  handler: (emit: (token: string) => void) => Promise<void>
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const sendEvent = (payload: Record<string, string>) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
      };

      try {
        await handler((token) => {
          if (token) sendEvent({ text: token });
        });
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
      } catch (err) {
        const message = err instanceof Error ? err.message : "Unknown streaming error";
        sendEvent({ error: message });
      } finally {
        controller.close();
      }
    },
  });
}

async function readErrorBody(res: Response): Promise<string> {
  const raw = await res.text().catch(() => "");
  if (!raw) return `HTTP ${res.status} ${res.statusText}`;
  try {
    const parsed = JSON.parse(raw) as { error?: string | { message?: string }; message?: string };
    if (typeof parsed.error === "string") return parsed.error;
    if (parsed.error?.message) return parsed.error.message;
    if (parsed.message) return parsed.message;
  } catch {
    // Plain text fallback
  }
  return raw.slice(0, 300);
}

export function streamGemini(body: ChatRequestBody): ReadableStream<Uint8Array> {
  const apiKey = body.apiKey?.trim() || process.env.GEMINI_API_KEY?.trim();
  const model = body.model?.trim() || process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";

  if (!apiKey) {
    throw new Error(
      "Gemini API key is missing. Add GEMINI_API_KEY to .env.local or enter it in Settings."
    );
  }

  return makeStreamEncoder(async (emit) => {
    const contents = body.messages.map((msg) => {
      const parts: Array<Record<string, unknown>> = [];
      if (msg.content.trim()) {
        parts.push({ text: msg.content });
      }
      if (msg.images?.length) {
        for (const img of msg.images) {
          const parsed = parseDataUrl(img.dataUrl);
          if (parsed) {
            parts.push({
              inline_data: {
                mime_type: parsed.mimeType,
                data: parsed.base64,
              },
            });
          }
        }
      }
      return {
        role: msg.role === "assistant" ? "model" : "user",
        parts: parts.length ? parts : [{ text: "" }],
      };
    });

    const payload: Record<string, unknown> = { contents };
    if (body.systemPrompt?.trim()) {
      payload.systemInstruction = {
        parts: [{ text: body.systemPrompt.trim() }],
      };
    }

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`;

    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (!res.ok || !res.body) {
      throw new Error(`Gemini error: ${await readErrorBody(res)}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const jsonStr = trimmed.slice(5).trim();
        if (!jsonStr || jsonStr === "[DONE]") continue;
        try {
          const chunk = JSON.parse(jsonStr) as {
            candidates?: Array<{
              content?: { parts?: Array<{ text?: string }> };
            }>;
          };
          const parts = chunk.candidates?.[0]?.content?.parts ?? [];
          for (const part of parts) {
            if (part.text) emit(part.text);
          }
        } catch {
          // Skip malformed SSE line
        }
      }
    }
  });
}

export function streamOpenAI(body: ChatRequestBody): ReadableStream<Uint8Array> {
  const apiKey = body.apiKey?.trim() || process.env.OPENAI_API_KEY?.trim();
  const baseUrl = (
    body.baseUrl?.trim() ||
    process.env.OPENAI_BASE_URL?.trim() ||
    "https://api.openai.com/v1"
  ).replace(/\/+$/, "");
  const model = body.model?.trim() || process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini";

  if (!apiKey) {
    throw new Error(
      "OpenAI API key is missing. Add OPENAI_API_KEY to .env.local or enter it in Settings."
    );
  }

  return makeStreamEncoder(async (emit) => {
    const messages: Array<Record<string, unknown>> = [];
    if (body.systemPrompt?.trim()) {
      messages.push({ role: "system", content: body.systemPrompt.trim() });
    }

    for (const msg of body.messages) {
      if (msg.images?.length && msg.role === "user") {
        const contentParts: Array<Record<string, unknown>> = [];
        if (msg.content.trim()) {
          contentParts.push({ type: "text", text: msg.content });
        }
        for (const img of msg.images) {
          contentParts.push({
            type: "image_url",
            image_url: { url: img.dataUrl },
          });
        }
        messages.push({ role: msg.role, content: contentParts });
      } else {
        messages.push({ role: msg.role, content: msg.content });
      }
    }

    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages,
        stream: true,
      }),
    });

    if (!res.ok || !res.body) {
      throw new Error(`OpenAI-compatible error: ${await readErrorBody(res)}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const jsonStr = trimmed.slice(5).trim();
        if (!jsonStr || jsonStr === "[DONE]") continue;
        try {
          const chunk = JSON.parse(jsonStr) as {
            choices?: Array<{ delta?: { content?: string } }>;
          };
          const delta = chunk.choices?.[0]?.delta?.content;
          if (delta) emit(delta);
        } catch {
          // Skip malformed SSE line
        }
      }
    }
  });
}

export function streamOllama(body: ChatRequestBody): ReadableStream<Uint8Array> {
  const baseUrl = (
    body.baseUrl?.trim() ||
    process.env.OLLAMA_BASE_URL?.trim() ||
    "http://localhost:11434"
  ).replace(/\/+$/, "");
  const model = body.model?.trim() || process.env.OLLAMA_MODEL?.trim() || "llama3.2";

  return makeStreamEncoder(async (emit) => {
    const messages: Array<Record<string, unknown>> = [];
    if (body.systemPrompt?.trim()) {
      messages.push({ role: "system", content: body.systemPrompt.trim() });
    }

    for (const msg of body.messages) {
      const images =
        msg.images
          ?.map((img) => parseDataUrl(img.dataUrl)?.base64)
          .filter((b): b is string => Boolean(b)) ?? [];
      const entry: Record<string, unknown> = {
        role: msg.role,
        content: msg.content,
      };
      if (images.length) entry.images = images;
      messages.push(entry);
    }

    let res: Response;
    try {
      res = await fetch(`${baseUrl}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          messages,
          stream: true,
        }),
      });
    } catch {
      throw new Error(
        `Cannot reach Ollama at ${baseUrl}. Start Ollama or switch AI Provider to Gemini/OpenAI in Settings.`
      );
    }

    if (!res.ok || !res.body) {
      throw new Error(`Ollama error: ${await readErrorBody(res)}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const chunk = JSON.parse(trimmed) as {
            message?: { content?: string };
            error?: string;
          };
          if (chunk.error) throw new Error(chunk.error);
          if (chunk.message?.content) emit(chunk.message.content);
        } catch (err) {
          if (err instanceof SyntaxError) continue;
          throw err;
        }
      }
    }
  });
}
