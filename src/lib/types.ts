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

export interface ImageAttachment {
  id: string;
  name: string;
  mimeType: string;
  dataUrl: string; // data:<mime>;base64,<data>
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  images?: ImageAttachment[];
  createdAt: number;
  source?: "voice" | "text" | "sample";
  questionText?: string;
  analysis?: QuestionAnalysis;
  answerMode?: AnswerMode;
  latencyMs?: number;
  sttEngine?: string;
  provider?: ProviderId;
  model?: string;
}

export interface ChatThread {
  id: string;
  title: string;
  messages: ChatMessage[];
  updatedAt: number;
}

export interface VoiceSettings {
  sttEngine: SttEngine;
  sttApiKey: string; // Optional Deepgram API key
  openaiSttApiKey?: string; // Optional OpenAI key for Whisper STT when using another chat provider
  sttLanguage: string; // "auto", "en-US", "en-IN", "en-GB", "en-AU", etc.
  silenceThresholdMs: number; // 900 - 3000 ms
  noiseGate: number; // 0.01 - 0.12 RMS threshold
  autoAnswer: boolean;
  answerMode: AnswerMode;
  highlightKeywords: boolean;
  ttsRate: number; // 0.8 - 1.5
  ttsAutoSpeak: boolean;
}

export interface ProviderSettings {
  provider: ProviderId;
  model: string;
  apiKey: string;
  baseUrl: string;
  systemPrompt: string;
}

export interface ServerProviderStatus {
  gemini: { configured: boolean; defaultModel: string };
  openai: { configured: boolean; defaultModel: string; defaultBaseUrl: string };
  ollama: { configured: boolean; defaultModel: string; defaultBaseUrl: string };
  deepgram: { configured: boolean };
  whisperStt: { configured: boolean; model: string };
  geminiStt: { configured: boolean; model: string };
  wsPort: number;
  wsUrl?: string;
  defaultProvider: ProviderId;
}

export interface ChatRequestBody {
  provider: ProviderId;
  model?: string;
  apiKey?: string;
  baseUrl?: string;
  systemPrompt?: string;
  messages: Array<{
    role: "user" | "assistant";
    content: string;
    images?: Array<{ mimeType: string; dataUrl: string }>;
  }>;
}

export const DEFAULT_SYSTEM_PROMPT =
  "You are Interview Assist App, a real-time voice interview assistant. Give accurate, confident, natural answers tailored to software engineering and behavioral interviews.";

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  sttEngine: "auto",
  sttApiKey: "",
  openaiSttApiKey: "",
  sttLanguage: "auto",
  silenceThresholdMs: 1500,
  noiseGate: 0.028,
  autoAnswer: true,
  answerMode: "short",
  highlightKeywords: true,
  ttsRate: 1.05,
  ttsAutoSpeak: false,
};

export const STT_LANGUAGES = [
  { code: "auto", label: "Auto-detect" },
  { code: "en-US", label: "English (US)" },
  { code: "en-IN", label: "English (India)" },
  { code: "en-GB", label: "English (UK)" },
  { code: "en-AU", label: "English (AU)" },
  { code: "en-CA", label: "English (CA)" },
];

export const SAMPLE_INTERVIEW_QUESTIONS = [
  {
    label: "React",
    text: "What is the difference between useMemo and useCallback in React, and when should you actually use them?",
  },
  {
    label: "DSA",
    text: "How would you find two numbers in an array that add up to a target sum? Write the code and explain the time and space complexity.",
  },
  {
    label: "SQL",
    text: "Explain the difference between INNER JOIN, LEFT JOIN, and a correlated subquery in SQL with an example.",
  },
  {
    label: "Node.js",
    text: "How does the Node.js event loop handle microtasks versus macrotasks like process.nextTick and setImmediate?",
  },
  {
    label: "Angular",
    text: "How does change detection work in Angular and how does OnPush improve performance?",
  },
  {
    label: "MongoDB",
    text: "When should you embed documents versus reference them in MongoDB? Give a real-world example.",
  },
  {
    label: "HR",
    text: "Tell me about a challenging technical disagreement you had with a teammate and how you resolved it.",
  },
];

export const PROVIDER_META: Record<
  ProviderId,
  {
    label: string;
    defaultModel: string;
    placeholderBaseUrl: string;
    supportsVision: boolean;
    keyLabel: string;
    keyPlaceholder: string;
  }
> = {
  openai: {
    label: "OpenAI / Compatible",
    defaultModel: "gpt-4o-mini",
    placeholderBaseUrl: "https://api.openai.com/v1",
    supportsVision: true,
    keyLabel: "OpenAI API Key (also enables Whisper STT)",
    keyPlaceholder: "sk-...",
  },
  gemini: {
    label: "Google Gemini",
    defaultModel: "gemini-3.5-flash-lite",
    placeholderBaseUrl: "",
    supportsVision: true,
    keyLabel: "Gemini API Key (optional if set in .env.local)",
    keyPlaceholder: "AIza...",
  },
  ollama: {
    label: "Local Ollama",
    defaultModel: "llama3.2",
    placeholderBaseUrl: "http://localhost:11434",
    supportsVision: true,
    keyLabel: "API Key (not needed for local Ollama)",
    keyPlaceholder: "Leave empty",
  },
};
