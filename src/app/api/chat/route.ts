import { NextRequest, NextResponse } from "next/server";
import { streamGemini, streamOllama, streamOpenAI } from "@/lib/providers";
import { ChatRequestBody } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest): Promise<Response> {
  let body: ChatRequestBody;
  try {
    body = (await req.json()) as ChatRequestBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 });
  }

  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    return NextResponse.json(
      { error: "At least one message is required." },
      { status: 400 }
    );
  }

  try {
    let stream: ReadableStream<Uint8Array>;
    switch (body.provider) {
      case "gemini":
        stream = streamGemini(body);
        break;
      case "openai":
        stream = streamOpenAI(body);
        break;
      case "ollama":
        stream = streamOllama(body);
        break;
      default:
        return NextResponse.json(
          { error: `Unsupported provider: ${String(body.provider)}` },
          { status: 400 }
        );
    }

    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to start AI stream.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
