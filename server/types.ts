export type ProviderId = "openai" | "gemini" | "ollama";
export type AnswerMode = "short" | "detailed";
export type SttEngine = "auto" | "openai" | "deepgram" | "gemini" | "browser";

export type QuestionCategory =
  | "JavaScript"
  | "Node.js"
  | "React"
  | "Angular"
  | "MongoDB"
  | "SQL"
  | "DSA"
  | "System Design"
  | "HR / Behavioral"
  | "General Tech"
  | "Follow-up"
  | "Incomplete";

export type ExpectedDepth = "Quick" | "Standard" | "Deep Dive";

export type ResponseFormat =
  | "code"
  | "explanation"
  | "example"
  | "code+explanation"
  | "behavioral";

export interface QuestionAnalysis {
  category: QuestionCategory;
  isCompleteQuestion: boolean;
  concepts: string[];
  expectedDepth: ExpectedDepth;
  keywords: string[];
  responseFormat: ResponseFormat;
  isFollowUp: boolean;
  correctedQuestion?: string;
  reason?: string;
}

export interface HistoryTurn {
  role: "user" | "assistant";
  content: string;
}

export interface RuntimeConfig {
  provider: ProviderId;
  model?: string;
  apiKey?: string;
  baseUrl?: string;
  systemPrompt?: string;
  sttEngine?: SttEngine;
  sttApiKey?: string;
  openaiSttApiKey?: string;
  sttLanguage?: string;
  answerMode?: AnswerMode;
  skipDedupe?: boolean;
  skipCompletenessCheck?: boolean;
}

export type ClientMessage =
  | { type: "ping"; ts: number }
  | {
      type: "audio_chunk";
      id: string;
      audioBase64: string;
      mimeType: string;
      isFinal: boolean;
      config: RuntimeConfig;
      history: HistoryTurn[];
      autoAnswer?: boolean;
    }
  | {
      type: "transcript";
      id: string;
      text: string;
      isFinal: boolean;
      config: RuntimeConfig;
      history: HistoryTurn[];
      autoAnswer?: boolean;
    }
  | {
      type: "ask";
      id: string;
      question: string;
      config: RuntimeConfig;
      history: HistoryTurn[];
      existingAnalysis?: QuestionAnalysis;
    }
  | { type: "cancel"; id?: string }
  | { type: "reset_dedupe" };

export type ServerMessage =
  | { type: "pong"; ts: number; serverTs: number }
  | {
      type: "connected";
      capabilities: {
        openai: boolean;
        gemini: boolean;
        ollama: boolean;
        deepgram: boolean;
        whisperStt: boolean;
        geminiStt: boolean;
        defaultProvider: ProviderId;
      };
    }
  | {
      type: "transcript_result";
      id: string;
      text: string;
      isFinal: boolean;
      engine: string;
      latencyMs: number;
    }
  | {
      type: "status";
      id: string;
      stage: "transcribing" | "analyzing" | "generating" | "ignored" | "complete";
      message?: string;
    }
  | {
      type: "analysis";
      id: string;
      question: string;
      originalQuestion?: string;
      autoCorrected?: boolean;
      analysis: QuestionAnalysis;
      latencyMs: number;
    }
  | {
      type: "answer_delta";
      id: string;
      delta: string;
    }
  | {
      type: "answer_done";
      id: string;
      answerMode: AnswerMode;
      totalLatencyMs: number;
      provider: ProviderId;
      model: string;
    }
  | {
      type: "ignored";
      id: string;
      reason: "incomplete" | "duplicate" | "empty";
      text: string;
      detail: string;
    }
  | {
      type: "error";
      id?: string;
      code: string;
      message: string;
      retryable: boolean;
    };
