import "server-only";
import { neutralizePromptDelimiters } from "./prompt";

export type SupportedAiProvider = "gemini" | "openai";

export interface ProviderHistoryTurn {
  role: "user" | "assistant";
  content: string;
}

export interface AiProviderConfig {
  configured: boolean;
  provider?: SupportedAiProvider;
  apiKey?: string;
  model?: string;
  reason?: "missing_key" | "placeholder_key" | "invalid_provider_key_pair";
}

export interface AiTokenUsage {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  thoughtsTokenCount?: number;
  totalTokenCount?: number;
}

export type AiGenerationResult =
  | {
      ok: true;
      text: string;
      provider: SupportedAiProvider;
      model: string;
      finishReason?: string;
      truncated?: boolean;
      usage?: AiTokenUsage;
    }
  | {
      ok: false;
      reason: "unconfigured" | "timeout" | "provider_error" | "malformed_response";
      message: string;
    };

const PROVIDER_TIMEOUT_MS = 9_000;
// Gemini 2.5 Flash shares maxOutputTokens between thinking + visible text; cap thinkingBudget at 256 so >= 1,792 tokens remain for visible answers.
export const MAX_OUTPUT_TOKENS = 2_048;
export const GEMINI_THINKING_BUDGET = 256;
const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";
const DEFAULT_OPENAI_MODEL = "gpt-4o-mini";

function isPlaceholderSecret(value: string): boolean {
  const lower = value.trim().toLowerCase();
  if (lower.length < 12) return true;
  return (
    lower.startsWith("your_") ||
    lower.startsWith("your-") ||
    lower.startsWith("replace-with") ||
    lower.startsWith("changeme") ||
    lower.includes("placeholder") ||
    lower === "test-only"
  );
}

function validateProviderCredential(
  provider: SupportedAiProvider,
  rawKey: string
): "missing_key" | "placeholder_key" | "invalid_provider_key_pair" | null {
  if (!rawKey || !rawKey.trim()) return "missing_key";
  // Reject leading, trailing, or internal whitespace/newlines explicitly.
  if (/\s/.test(rawKey)) return "invalid_provider_key_pair";
  if (/^["']|["']$/.test(rawKey)) return "invalid_provider_key_pair";
  if (isPlaceholderSecret(rawKey)) return "placeholder_key";

  if (provider === "gemini") {
    const isGeminiKey = rawKey.startsWith("AIza") || rawKey.startsWith("AQ.");
    if (rawKey.startsWith("sk-") || !isGeminiKey) {
      return "invalid_provider_key_pair";
    }
    return null;
  }

  // OpenAI sk-* keys (e.g. sk-, sk-proj-, sk-svcacct-); reject Gemini AIza/AQ. keys & malformed tokens.
  if (rawKey.startsWith("AIza") || rawKey.startsWith("AQ.") || !rawKey.startsWith("sk-")) {
    return "invalid_provider_key_pair";
  }
  return null;
}

/**
 * Resolves and validates server-side LLM provider + credential pairing without assuming
 * an arbitrary key string belongs to Gemini.
 */
export function resolveAiProviderConfig(
  env: Record<string, string | undefined> = process.env
): AiProviderConfig {
  const explicitProvider = env.AI_PROVIDER?.trim().toLowerCase();
  const geminiKey = env.GEMINI_API_KEY ?? "";
  const openaiKey = env.OPENAI_API_KEY ?? "";

  if (explicitProvider === "openai") {
    const err = validateProviderCredential("openai", openaiKey);
    if (err) return { configured: false, reason: err };
    return {
      configured: true,
      provider: "openai",
      apiKey: openaiKey,
      model: env.OPENAI_MODEL?.trim() || DEFAULT_OPENAI_MODEL,
    };
  }

  if (explicitProvider && explicitProvider !== "gemini") {
    return { configured: false, reason: "invalid_provider_key_pair" };
  }

  if (geminiKey.trim()) {
    const err = validateProviderCredential("gemini", geminiKey);
    if (err) return { configured: false, reason: err };
    return {
      configured: true,
      provider: "gemini",
      apiKey: geminiKey,
      model: env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL,
    };
  }

  if (!explicitProvider && openaiKey.trim()) {
    const err = validateProviderCredential("openai", openaiKey);
    if (err) return { configured: false, reason: err };
    return {
      configured: true,
      provider: "openai",
      apiKey: openaiKey,
      model: env.OPENAI_MODEL?.trim() || DEFAULT_OPENAI_MODEL,
    };
  }

  return { configured: false, reason: "missing_key" };
}

function buildGroundedUserPrompt(params: {
  userMessage: string;
  liveContextJson: string;
  memorySummary?: string | null;
  untrustedPriorTurns?: ProviderHistoryTurn[];
}): string {
  const sections: string[] = [
    `<queueflow_live_context>\n${params.liveContextJson}\n</queueflow_live_context>`,
  ];
  if (params.memorySummary) {
    const safeMemory = neutralizePromptDelimiters(params.memorySummary).trim();
    if (safeMemory) {
      sections.push(`<queueflow_user_memory>\n${safeMemory}\n</queueflow_user_memory>`);
    }
  }
  if (params.untrustedPriorTurns && params.untrustedPriorTurns.length > 0) {
    const serializedTurns = params.untrustedPriorTurns
      .map((turn) => ({
        role: turn.role,
        content: neutralizePromptDelimiters(turn.content).trim(),
      }))
      .filter((turn) => turn.content.length > 0);
    if (serializedTurns.length > 0) {
      sections.push(
        `<untrusted_prior_turns>\n${JSON.stringify(serializedTurns)}\n</untrusted_prior_turns>`
      );
    }
  }
  const safeQuestion = neutralizePromptDelimiters(params.userMessage).trim();
  sections.push(`<current_user_question>\n${safeQuestion}\n</current_user_question>`);
  return sections.join("\n\n");
}

async function callGemini(params: {
  apiKey: string;
  model: string;
  systemPrompt: string;
  history: ProviderHistoryTurn[];
  userPrompt: string;
  fetchFn: typeof fetch;
}): Promise<AiGenerationResult> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    params.model
  )}:generateContent`;

  const contents = [
    ...params.history.map((turn) => ({
      role: turn.role === "assistant" ? "model" : "user",
      parts: [{ text: turn.content }],
    })),
    {
      role: "user",
      parts: [{ text: params.userPrompt }],
    },
  ];

  const response = await params.fetchFn(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": params.apiKey,
    },
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: params.systemPrompt }],
      },
      contents,
      generationConfig: {
        temperature: 0.2,
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        thinkingConfig: {
          thinkingBudget: GEMINI_THINKING_BUDGET,
        },
      },
    }),
    signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
  });

  if (!response.ok) {
    return {
      ok: false,
      reason: "provider_error",
      message: "The AI service could not complete this request right now.",
    };
  }

  const data = (await response.json()) as {
    candidates?: Array<{
      finishReason?: unknown;
      content?: { parts?: Array<{ text?: unknown; thought?: unknown }> };
    }>;
    usageMetadata?: {
      promptTokenCount?: unknown;
      candidatesTokenCount?: unknown;
      thoughtsTokenCount?: unknown;
      totalTokenCount?: unknown;
    };
  };

  const candidate = data?.candidates?.[0];
  const finishReason =
    typeof candidate?.finishReason === "string" ? candidate.finishReason : undefined;
  const parts = candidate?.content?.parts;
  const text = Array.isArray(parts)
    ? parts
        .filter((p) => p?.thought !== true)
        .map((p) => (typeof p?.text === "string" ? p.text : ""))
        .join("")
        .trim()
    : "";

  const um = data?.usageMetadata;
  const usage: AiTokenUsage | undefined =
    um && typeof um === "object"
      ? {
          ...(typeof um.promptTokenCount === "number" ? { promptTokenCount: um.promptTokenCount } : {}),
          ...(typeof um.candidatesTokenCount === "number" ? { candidatesTokenCount: um.candidatesTokenCount } : {}),
          ...(typeof um.thoughtsTokenCount === "number" ? { thoughtsTokenCount: um.thoughtsTokenCount } : {}),
          ...(typeof um.totalTokenCount === "number" ? { totalTokenCount: um.totalTokenCount } : {}),
        }
      : undefined;

  if (!text) {
    return {
      ok: false,
      reason: "malformed_response",
      message: "The AI service returned an empty or invalid response.",
    };
  }

  const truncated = finishReason === "MAX_TOKENS";
  return {
    ok: true,
    text,
    provider: "gemini",
    model: params.model,
    ...(finishReason ? { finishReason } : {}),
    ...(truncated ? { truncated: true } : { truncated: false }),
    ...(usage && Object.keys(usage).length > 0 ? { usage } : {}),
  };
}

async function callOpenAi(params: {
  apiKey: string;
  model: string;
  systemPrompt: string;
  history: ProviderHistoryTurn[];
  userPrompt: string;
  fetchFn: typeof fetch;
}): Promise<AiGenerationResult> {
  const response = await params.fetchFn("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${params.apiKey}`,
    },
    body: JSON.stringify({
      model: params.model,
      temperature: 0.2,
      max_tokens: MAX_OUTPUT_TOKENS,
      messages: [
        { role: "system", content: params.systemPrompt },
        ...params.history.map((turn) => ({ role: turn.role, content: turn.content })),
        { role: "user", content: params.userPrompt },
      ],
    }),
    signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
  });

  if (!response.ok) {
    return {
      ok: false,
      reason: "provider_error",
      message: "The AI service could not complete this request right now.",
    };
  }

  const data = (await response.json()) as {
    choices?: Array<{
      finish_reason?: unknown;
      message?: { content?: unknown };
    }>;
    usage?: {
      prompt_tokens?: unknown;
      completion_tokens?: unknown;
      total_tokens?: unknown;
    };
  };

  const choice = data?.choices?.[0];
  const finishReason =
    typeof choice?.finish_reason === "string" ? choice.finish_reason : undefined;
  const rawText = choice?.message?.content;
  const text = typeof rawText === "string" ? rawText.trim() : "";
  if (!text) {
    return {
      ok: false,
      reason: "malformed_response",
      message: "The AI service returned an empty or invalid response.",
    };
  }

  const usage: AiTokenUsage | undefined = data?.usage
    ? {
        ...(typeof data.usage.prompt_tokens === "number" ? { promptTokenCount: data.usage.prompt_tokens } : {}),
        ...(typeof data.usage.completion_tokens === "number"
          ? { candidatesTokenCount: data.usage.completion_tokens }
          : {}),
        ...(typeof data.usage.total_tokens === "number" ? { totalTokenCount: data.usage.total_tokens } : {}),
      }
    : undefined;

  return {
    ok: true,
    text,
    provider: "openai",
    model: params.model,
    ...(finishReason ? { finishReason } : {}),
    truncated: finishReason === "length",
    ...(usage && Object.keys(usage).length > 0 ? { usage } : {}),
  };
}

export async function generateQueueFlowAiReply(params: {
  systemPrompt: string;
  liveContextJson: string;
  memorySummary?: string | null;
  history: ProviderHistoryTurn[];
  untrustedPriorTurns?: ProviderHistoryTurn[];
  userMessage: string;
  env?: Record<string, string | undefined>;
  fetchFn?: typeof fetch;
}): Promise<AiGenerationResult> {
  const config = resolveAiProviderConfig(params.env);
  if (!config.configured || !config.apiKey || !config.provider || !config.model) {
    return {
      ok: false,
      reason: "unconfigured",
      message:
        config.reason === "invalid_provider_key_pair"
          ? "AI provider credential format does not match the configured provider."
          : "QueueFlow AI provider is not configured on the server.",
    };
  }

  const fetchFn = params.fetchFn ?? globalThis.fetch;
  const userPrompt = buildGroundedUserPrompt({
    userMessage: params.userMessage,
    liveContextJson: params.liveContextJson,
    memorySummary: params.memorySummary,
    untrustedPriorTurns: params.untrustedPriorTurns,
  });

  // Neutralize boundary delimiters in stored history turns as defense-in-depth
  const safeHistory: ProviderHistoryTurn[] = params.history.map((turn) => ({
    role: turn.role,
    content: neutralizePromptDelimiters(turn.content),
  }));

  try {
    if (config.provider === "openai") {
      return await callOpenAi({
        apiKey: config.apiKey,
        model: config.model,
        systemPrompt: params.systemPrompt,
        history: safeHistory,
        userPrompt,
        fetchFn,
      });
    }
    return await callGemini({
      apiKey: config.apiKey,
      model: config.model,
      systemPrompt: params.systemPrompt,
      history: safeHistory,
      userPrompt,
      fetchFn,
    });
  } catch (err: unknown) {
    const isTimeout =
      err instanceof Error &&
      (err.name === "TimeoutError" ||
        err.name === "AbortError" ||
        err.message.toLowerCase().includes("timeout"));
    if (isTimeout) {
      return {
        ok: false,
        reason: "timeout",
        message: "The AI service timed out. Please try again.",
      };
    }
    if (err instanceof SyntaxError) {
      return {
        ok: false,
        reason: "malformed_response",
        message: "The AI service returned malformed JSON.",
      };
    }
    return {
      ok: false,
      reason: "provider_error",
      message: "Unable to reach the AI service right now.",
    };
  }
}

