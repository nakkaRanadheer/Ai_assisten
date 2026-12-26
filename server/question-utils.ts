import {
  AnswerMode,
  ExpectedDepth,
  HistoryTurn,
  QuestionAnalysis,
  QuestionCategory,
  ResponseFormat,
} from "./types";

const FILLER_WORDS =
  /\b(uh+|um+|er+|ah+|hmm+|you know|i mean|kind of|sort of|like|basically|actually)\b/gi;

const INCOMPLETE_ENDINGS =
  /\b(and|or|but|so|because|if|when|while|that|which|who|where|whose|whom|with|for|to|of|in|on|at|by|from|about|into|onto|between|whether|such as|for example|like|the|a|an|this|these|those|my|your|our|their|is|are|was|were|can|could|would|should|will|do|does|did|have|has|had|tell me|can you|could you|explain|describe|how do you|what is|what are|why do|why does)$/i;

const QUESTION_STARTERS =
  /^(what|how|why|when|where|which|who|can|could|would|should|do|does|did|is|are|was|were|will|explain|describe|compare|differentiate|walk me through|tell me|give|write|implement|design|optimize|debug|solve|suppose|imagine|have you)\b/i;

const FOLLOW_UP_PATTERN =
  /^(and |also |what about|how about|why so|why is that|can you elaborate|more detail|elaborate|expand on|give an example|show code|what if|how would that|follow[- ]?up|in that case|that one|this approach|its complexity|time complexity|space complexity)\b/i;

export function normalizeText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(FILLER_WORDS, " ")
    .replace(/[^\w\s+#.]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function cleanTranscript(raw: string): string {
  return raw
    .replace(/\s+/g, " ")
    .replace(/\s+([?.!,;:])/g, "$1")
    .trim();
}

export function tokenize(raw: string): string[] {
  const normalized = normalizeText(raw);
  if (!normalized) return [];
  const stop = new Set([
    "the",
    "a",
    "an",
    "is",
    "are",
    "to",
    "of",
    "in",
    "on",
    "for",
    "and",
    "or",
    "me",
    "you",
    "can",
    "could",
    "would",
    "please",
    "about",
    "that",
    "this",
    "it",
    "be",
    "as",
    "at",
    "by",
    "with",
  ]);
  return normalized
    .split(" ")
    .filter((tok) => tok.length > 1 && !stop.has(tok));
}

const BACKCHANNEL_WORD =
  "(?:ok|okay|yeah|yes|no|yep|nope|right|sure|got it|mm+|mhm+|uh huh|huh|hmm+|thanks|thank you|alright|cool|great|fine|good|nice|hello|hi|hey|bye|goodbye)";

const BACKCHANNEL_PATTERN = new RegExp(
  `^${BACKCHANNEL_WORD}(?:\\s+${BACKCHANNEL_WORD})*$`,
  "i"
);

const DANGLING_END_WORDS =
  /\s+(and|or|but|so|because|if|when|while|that|which|who|where|whose|whom|with|for|to|of|in|on|at|by|from|about|into|onto|between|whether|such as|for example|like|the|a|an|this|these|those|my|your|our|their|is|are|was|were|can|could|would|should|will|do|does|did|have|has|had)$/i;

const QUESTION_WORD_START =
  /^(what|how|why|when|where|which|who|can|could|would|should|do|does|did|is|are|was|were|will|have)\b/i;

export function isNoiseOrBackchannel(raw: string): { isNoise: boolean; reason: string } {
  const text = cleanTranscript(raw);
  const normalized = normalizeText(text);
  const words = normalized ? normalized.split(" ") : [];

  if (!text || words.length === 0) {
    return { isNoise: true, reason: "Empty utterance" };
  }
  if (words.length <= 3 && BACKCHANNEL_PATTERN.test(normalized)) {
    return { isNoise: true, reason: "Conversational acknowledgment, not a question" };
  }
  if (words.length === 1 && words[0].length <= 2) {
    return { isNoise: true, reason: "Short noise fragment" };
  }
  return { isNoise: false, reason: "" };
}

export function autoCorrectQuestion(
  raw: string,
  hasConversationContext: boolean
): { question: string; corrected: boolean; canAnswer: boolean; reason: string } {
  const original = cleanTranscript(raw);
  const noise = isNoiseOrBackchannel(original);
  if (noise.isNoise) {
    return { question: original, corrected: false, canAnswer: false, reason: noise.reason };
  }

  const initialComp = checkCompleteness(original, hasConversationContext);
  if (initialComp.complete) {
    return {
      question: original,
      corrected: false,
      canAnswer: true,
      reason: initialComp.reason,
    };
  }

  // Strip trailing ellipses, dashes, commas, semicolons
  let candidate = original
    .replace(/(\.\.\.|…|—|-|,|;|:)+$/g, "")
    .replace(/^(uh+|um+|er+|ah+|hmm+|so|basically|actually)[,\s]+/i, "")
    .trim();

  // Strip dangling trailing connectors/prepositions while preserving meaningful content
  for (let i = 0; i < 4; i++) {
    const next = candidate.replace(DANGLING_END_WORDS, "").trim();
    if (next === candidate) break;
    if (tokenize(next).length === 0) break;
    candidate = next;
  }

  candidate = candidate.replace(/[.,;:]+$/g, "").trim();
  const meaningfulTokens = tokenize(candidate);
  if (meaningfulTokens.length === 0) {
    return {
      question: original,
      corrected: false,
      canAnswer: false,
      reason: initialComp.reason,
    };
  }

  // Remove orphaned incomplete prompt openers with nothing after them
  if (/^(tell me|can you|could you|explain|describe|how do you|what is|what are|why do|why does)$/i.test(candidate)) {
    return {
      question: original,
      corrected: false,
      canAnswer: false,
      reason: "No topic detected in fragment",
    };
  }

  // Ensure incomplete noun phrases / fragments become clear interview prompts
  if (/\b(difference between)\s+\S+$/i.test(candidate) && !/\band\b|\bvs\.?\b|\bversus\b/i.test(candidate)) {
    // Keep as-is; LLM analysis will infer the paired concept if known
    candidate = candidate.replace(/^difference between/i, "What is the difference between");
  } else if (!QUESTION_STARTERS.test(candidate) && !candidate.endsWith("?")) {
    if (/\b(vs\.?|versus|difference)\b/i.test(candidate)) {
      candidate = `Explain ${candidate}`;
    } else if (/^(time|space)\s+complexity\b/i.test(candidate)) {
      candidate = `What is the ${candidate}`;
    } else {
      candidate = `Explain ${candidate}`;
    }
  }

  // Capitalize first letter
  if (candidate.length > 0) {
    candidate = candidate.charAt(0).toUpperCase() + candidate.slice(1);
  }

  // Add appropriate terminal punctuation
  if (!/[?!.]$/.test(candidate)) {
    candidate += QUESTION_WORD_START.test(candidate) ? "?" : ".";
  }

  return {
    question: candidate,
    corrected: candidate.toLowerCase() !== original.toLowerCase(),
    canAnswer: true,
    reason: `Auto-corrected incomplete fragment (${initialComp.reason})`,
  };
}

export function checkCompleteness(
  raw: string,
  hasConversationContext: boolean
): { complete: boolean; reason: string } {
  const text = cleanTranscript(raw);
  const normalized = normalizeText(text);
  const words = normalized ? normalized.split(" ") : [];

  if (!text || words.length === 0) {
    return { complete: false, reason: "Empty utterance" };
  }

  // Very short fragments are almost always incomplete or backchannel ("okay", "yeah", "right")
  if (words.length <= 3 && BACKCHANNEL_PATTERN.test(normalized)) {
    return { complete: false, reason: "Conversational acknowledgment, not a question" };
  }

  // Incomplete trailing conjunction/preposition/verb fragment
  const withoutPunct = text.replace(/[.,;:]+$/, "").trim();
  if (!text.endsWith("?") && INCOMPLETE_ENDINGS.test(withoutPunct)) {
    return {
      complete: false,
      reason: "Utterance appears cut off mid-sentence",
    };
  }

  if (words.length < 3 && !text.endsWith("?") && !hasConversationContext) {
    return {
      complete: false,
      reason: "Too short to be a complete interview question",
    };
  }

  // Trailing ellipsis indicates speaker paused mid-thought
  if (text.endsWith("...") || text.endsWith("—") || text.endsWith("-")) {
    return { complete: false, reason: "Speaker appears to be pausing mid-question" };
  }

  if (text.endsWith("?") || QUESTION_STARTERS.test(text) || words.length >= 5) {
    return { complete: true, reason: "Looks like a complete question" };
  }

  if (hasConversationContext && FOLLOW_UP_PATTERN.test(text)) {
    return { complete: true, reason: "Complete follow-up prompt" };
  }

  return {
    complete: false,
    reason: "Waiting for more context to confirm the question is complete",
  };
}

export class QuestionDeduplicator {
  private recent: Array<{ normalized: string; tokens: Set<string>; ts: number }> = [];
  private readonly ttlMs: number;
  private readonly similarityThreshold: number;

  constructor(ttlMs = 45_000, similarityThreshold = 0.84) {
    this.ttlMs = ttlMs;
    this.similarityThreshold = similarityThreshold;
  }

  private prune(now: number): void {
    this.recent = this.recent.filter((item) => now - item.ts <= this.ttlMs);
  }

  isDuplicate(text: string): { duplicate: boolean; detail: string } {
    const now = Date.now();
    this.prune(now);

    const normalized = normalizeText(text);
    if (!normalized) return { duplicate: true, detail: "Empty normalized text" };

    const tokens = new Set(tokenize(text));

    for (const prev of this.recent) {
      if (prev.normalized === normalized) {
        return {
          duplicate: true,
          detail: "Identical question was just processed",
        };
      }

      if (tokens.size >= 3 && prev.tokens.size >= 3) {
        let intersection = 0;
        for (const tok of tokens) {
          if (prev.tokens.has(tok)) intersection++;
        }
        const union = tokens.size + prev.tokens.size - intersection;
        const jaccard = union > 0 ? intersection / union : 0;
        if (jaccard >= this.similarityThreshold) {
          return {
            duplicate: true,
            detail: `Very similar question already processed (${Math.round(jaccard * 100)}% overlap)`,
          };
        }
      }
    }

    return { duplicate: false, detail: "" };
  }

  record(text: string): void {
    const now = Date.now();
    this.prune(now);
    const normalized = normalizeText(text);
    if (!normalized) return;
    this.recent.push({
      normalized,
      tokens: new Set(tokenize(text)),
      ts: now,
    });
    if (this.recent.length > 30) {
      this.recent.shift();
    }
  }

  reset(): void {
    this.recent = [];
  }
}

const KEYWORD_CATALOG: Array<{ pattern: RegExp; category: QuestionCategory; label: string }> = [
  { pattern: /\b(useeffect|usestate|usememo|usecallback|useref|usecontext|jsx|virtual dom|reconciliation|fiber|hydration|next\.?js|redux|react)\b/i, category: "React", label: "React" },
  { pattern: /\b(rxjs|ngoninit|ngmodule|dependency injection|change detection|zone\.?js|angular|directive|pipe|observable|standalone component)\b/i, category: "Angular", label: "Angular" },
  { pattern: /\b(event loop|libuv|streams?|buffer|middleware|express|worker threads|cluster|process\.nexttick|setimmediate|node\.?js|commonjs|es modules)\b/i, category: "Node.js", label: "Node.js" },
  { pattern: /\b(mongodb|mongoose|aggregation|pipeline|\$match|\$lookup|\$group|replica set|sharding|bson|nosql|objectid|compound index)\b/i, category: "MongoDB", label: "MongoDB" },
  { pattern: /\b(sql|postgres|mysql|join|left join|inner join|group by|having|window function|cte|index|acid|transaction|normalization|deadlock|query plan)\b/i, category: "SQL", label: "SQL" },
  { pattern: /\b(closure|hoisting|prototype|promise|async\/?await|this keyword|currying|debounce|throttle|event delegation|bubbling|capturing|microtask|macrotask|map|weakmap|javascript|typescript)\b/i, category: "JavaScript", label: "JavaScript" },
  { pattern: /\b(time complexity|space complexity|big[- ]?o|binary search|hash ?map|two pointer|sliding window|dynamic programming|dp|dfs|bfs|tree|graph|heap|linked list|stack|queue|trie|sorting|leetcode|algorithm|data structure|dsa)\b/i, category: "DSA", label: "DSA" },
  { pattern: /\b(system design|scale|scalability|load balancer|rate limit|cache|redis|kafka|microservice|sharding|cdn|cap theorem|consistency|throughput|latency)\b/i, category: "System Design", label: "System Design" },
  { pattern: /\b(tell me about yourself|strengths?|weakness(es)?|conflict|disagreement|challenge|proud of|why (do you want|this role|should we hire)|where do you see yourself|leadership|deadline|mistake|failure|teamwork|salary|notice period|relocate|culture)\b/i, category: "HR / Behavioral", label: "HR / Behavioral" },
];

function detectCategoryFromText(text: string): {
  category: QuestionCategory;
  score: number;
  keywords: string[];
} {
  const categoryScores = new Map<QuestionCategory, number>();
  const keywords = new Set<string>();

  for (const entry of KEYWORD_CATALOG) {
    const matches = text.match(new RegExp(entry.pattern.source, "gi"));
    if (matches && matches.length > 0) {
      categoryScores.set(
        entry.category,
        (categoryScores.get(entry.category) ?? 0) + matches.length
      );
      for (const m of matches) {
        keywords.add(m.trim());
      }
    }
  }

  let category: QuestionCategory = "General Tech";
  let bestScore = 0;
  for (const [cat, score] of categoryScores.entries()) {
    if (score > bestScore) {
      bestScore = score;
      category = cat;
    }
  }
  return { category, score: bestScore, keywords: Array.from(keywords).slice(0, 8) };
}

export function heuristicAnalyze(
  question: string,
  history: HistoryTurn[] = []
): QuestionAnalysis {
  const hasHistory = history.length > 0;
  const lower = question.toLowerCase();
  const isFollowUp = hasHistory && FOLLOW_UP_PATTERN.test(question.trim());

  const detected = detectCategoryFromText(question);
  let category: QuestionCategory =
    detected.score > 0 ? detected.category : isFollowUp ? "Follow-up" : "General Tech";
  const kwList = detected.keywords;

  // Inherit active technical category from recent chat history on follow-ups
  if (hasHistory && (category === "Follow-up" || (category === "General Tech" && isFollowUp))) {
    for (let i = history.length - 1; i >= 0; i--) {
      if (history[i].role !== "user") continue;
      const prevDetected = detectCategoryFromText(history[i].content);
      if (prevDetected.score > 0) {
        category = prevDetected.category;
        break;
      }
    }
  }

  const wantsCode =
    /\b(write|implement|code|function|query|snippet|build|reverse|sort|find|solve|example code|how would you code)\b/i.test(
      lower
    );
  const wantsExample = /\b(example|scenario|real[- ]?world|use case)\b/i.test(lower);

  let responseFormat: ResponseFormat = "explanation";
  if (category === "HR / Behavioral") {
    responseFormat = "behavioral";
  } else if (wantsCode && category === "DSA") {
    responseFormat = "code+explanation";
  } else if (wantsCode) {
    responseFormat = "code+explanation";
  } else if (wantsExample) {
    responseFormat = "example";
  } else if (/\b(difference|compare|vs\.?|versus|why|how does|explain)\b/i.test(lower)) {
    responseFormat = wantsExample ? "example" : "explanation";
  }

  let expectedDepth: ExpectedDepth = "Standard";
  if (
    /\b(deep dive|in detail|internally|under the hood|architecture|scale|optimize|trade[- ]?offs?|design)\b/i.test(
      lower
    ) ||
    category === "System Design"
  ) {
    expectedDepth = "Deep Dive";
  } else if (/^(what is|define|name|list)\b/i.test(lower) && question.split(" ").length < 8) {
    expectedDepth = "Quick";
  }

  const concepts =
    kwList.length > 0
      ? kwList.slice(0, 4)
      : tokenize(question)
          .slice(0, 4)
          .map((t) => t.charAt(0).toUpperCase() + t.slice(1));

  return {
    category,
    isCompleteQuestion: true,
    concepts,
    expectedDepth,
    keywords: kwList.length > 0 ? kwList : concepts,
    responseFormat,
    isFollowUp,
  };
}

function formatRecentHistory(history: HistoryTurn[]): string {
  const recent = history.slice(-6);
  if (recent.length === 0) return "None (first question in session).";
  return recent
    .map((turn) => {
      const limit = turn.role === "user" ? 200 : 260;
      const snippet = turn.content.replace(/\s+/g, " ").trim().slice(0, limit);
      const label = turn.role === "user" ? "User" : "Assistant";
      return `${label}: ${snippet}${turn.content.length > limit ? "..." : ""}`;
    })
    .join("\n");
}

export function buildAnalysisPrompt(
  question: string,
  history: HistoryTurn[] = []
): string {
  const hasHistory = history.length > 0;
  return [
    "Analyze and auto-correct the following spoken interview question transcript using the recent chat history for continuity.",
    hasHistory
      ? "RECENT CHAT HISTORY (oldest to newest):\n" + formatRecentHistory(history)
      : "There is no prior conversation context.",
    "",
    "AUTO-CORRECTION & CONTINUITY RULES:",
    "- Fix obvious speech-to-text typos (e.g. 'use memo' -> 'useMemo', 'node js' -> 'Node.js', 'sql joint' -> 'SQL join', 'close your' -> 'closure').",
    "- If there is prior chat history and the transcript is a follow-up or uses references ('it', 'that', 'this', 'its complexity', 'give an example', 'show code', 'why?', 'and in TypeScript?', 'compare with ...'), resolve the reference using the recent chat history and write the complete, self-contained interview question in `correctedQuestion`, set `isFollowUp`: true, and inherit the active topic `category` unless the user clearly switches topics.",
    "- If the transcript is an incomplete fragment or cut off mid-sentence (e.g. 'difference between useMemo and', 'what is closure in', 'react hooks'), reconstruct the clearest, most likely complete interview question in `correctedQuestion` and set `isCompleteQuestion` to true.",
    "- If it is already a clear complete standalone question, set `correctedQuestion` to the cleaned/typo-fixed version.",
    "- ONLY set `isCompleteQuestion` to false (and `correctedQuestion` to \"\") if there is NO meaningful topic or interview intent at all (e.g. pure greetings, 'okay', 'yeah', 'um', random noise).",
    "",
    "Return ONLY valid JSON matching this exact schema (no markdown fences, no commentary):",
    "{",
    '  "category": "JavaScript" | "Node.js" | "React" | "Angular" | "MongoDB" | "SQL" | "DSA" | "System Design" | "HR / Behavioral" | "General Tech" | "Follow-up" | "Incomplete",',
    '  "isCompleteQuestion": boolean,',
    '  "correctedQuestion": string, // clean, complete, context-resolved interview question',
    '  "concepts": string[],        // 1-5 core concepts involved',
    '  "expectedDepth": "Quick" | "Standard" | "Deep Dive",',
    '  "keywords": string[],        // 3-8 important technical terms to highlight in the answer',
    '  "responseFormat": "code" | "explanation" | "example" | "code+explanation" | "behavioral",',
    '  "isFollowUp": boolean,',
    '  "reason": string             // concise 1-line note',
    "}",
    "",
    `Transcript: ${JSON.stringify(question)}`,
  ].join("\n");
}

export function buildAnswerSystemPrompt(
  analysis: QuestionAnalysis,
  answerMode: AnswerMode,
  customPrompt?: string
): string {
  const modeGuidance =
    answerMode === "short"
      ? [
          "ANSWER MODE: SHORT (Quick Glance).",
          "- Keep the answer crisp, scannable, and speakable in ~20-30 seconds.",
          "- Lead with the direct 1-2 sentence answer immediately.",
          "- Use 2-4 tight bullet points for key details or trade-offs.",
          "- Include code ONLY if strictly requested, keeping it minimal and clean.",
        ].join("\n")
      : [
          "ANSWER MODE: DETAILED.",
          "- Give a clear, well-structured, interview-ready response.",
          "- Start with a concise core definition/answer, then break down mechanics, edge cases, and practical real-world usage.",
          "- Include clean, idiomatic code examples where helpful.",
          "- Mention trade-offs, pitfalls, or production scenarios.",
        ].join("\n");

  let domainGuidance = "";
  if (analysis.category === "HR / Behavioral") {
    domainGuidance = [
      "STYLE: HR / BEHAVIORAL.",
      "- Write in a natural, first-person, warm, and professional voice.",
      "- Keep it conversational and authentic — avoid corporate buzzwords, robotic phrasing, or rigid headers.",
      "- Subtly reflect Situation -> Action -> Result with concrete, believable phrasing (leaving short [bracketed] placeholders only if personal metrics/names help).",
      "- Do NOT include code blocks.",
    ].join("\n");
  } else if (analysis.category === "DSA") {
    domainGuidance = [
      "STYLE: DATA STRUCTURES & ALGORITHMS.",
      "- Briefly state the intuition/approach and why it beats the brute-force idea.",
      "- Provide clean, well-commented solution code (JavaScript by default unless another language is requested).",
      "- Explicitly state **Time Complexity** and **Space Complexity** in Big-O notation with brief justification.",
      "- Note key edge cases (empty input, duplicates, single element, etc.).",
    ].join("\n");
  } else if (
    ["JavaScript", "Node.js", "React", "Angular", "MongoDB", "SQL"].includes(
      analysis.category
    )
  ) {
    domainGuidance = [
      `STYLE: ${analysis.category.toUpperCase()} TECHNICAL INTERVIEW.`,
      "- Be technically exact and practical.",
      "- Use accurate terminology and mention common gotchas or performance implications.",
      analysis.responseFormat.includes("code") ||
      analysis.responseFormat === "example" ||
      answerMode === "detailed"
        ? `- Provide clean, idiomatic ${analysis.category} code/query example and briefly tie it to a real-world development scenario.`
        : "- Give a crisp explanation with a short real-world example if useful.",
    ].join("\n");
  } else if (analysis.category === "System Design") {
    domainGuidance = [
      "STYLE: SYSTEM DESIGN.",
      "- Cover core requirements, high-level components, data flow, scaling/bottlenecks, and key trade-offs clearly.",
      "- Keep structure scannable with crisp bullet points.",
    ].join("\n");
  } else {
    domainGuidance = [
      "STYLE: TECHNICAL INTERVIEW.",
      "- Give an accurate, structured, practical answer with clear terminology.",
      "- Use real-world scenarios or concise code when relevant.",
    ].join("\n");
  }

  const baseRole =
    customPrompt?.trim() ||
    "You are Interview Assist App, a real-time voice interview assistant. Help the candidate respond accurately, naturally, and confidently.";

  const continuityGuidance = analysis.isFollowUp
    ? [
        "CONTINUITY (FOLLOW-UP):",
        "- Build directly on the previous messages in this chat session.",
        "- Keep variable names, examples, and technical framing consistent with prior answers.",
        "- Avoid repeating basics already explained — focus directly on the follow-up point.",
      ].join("\n")
    : "";

  return [
    baseRole,
    "",
    `DETECTED CATEGORY: ${analysis.category} | DEPTH: ${analysis.expectedDepth} | FORMAT: ${analysis.responseFormat}`,
    analysis.concepts.length
      ? `KEY CONCEPTS: ${analysis.concepts.join(", ")}`
      : "",
    analysis.keywords.length
      ? `IMPORTANT KEYWORDS: ${analysis.keywords.join(", ")}`
      : "",
    continuityGuidance,
    "",
    modeGuidance,
    "",
    domainGuidance,
    "",
    "Formatting: Use clean Markdown. Never echo the analysis JSON or meta-instructions. Just deliver the answer directly.",
  ]
    .filter(Boolean)
    .join("\n");
}
