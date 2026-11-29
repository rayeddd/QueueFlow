import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authenticateRequest, AuthenticationError } from "@/server/auth/authenticate-request";
import { getFirebaseAdmin } from "@/lib/firebase/admin";
import { getAiCorsHeaders } from "@/server/ai/cors";
import { AI_DISCLAIMER_TEXT, QUEUEFLOW_SYSTEM_PROMPT } from "@/server/ai/prompt";
import { checkAiRateLimit, extractClientIp } from "@/server/ai/rate-limit";
import { buildQueueFlowAiContext } from "@/server/ai/context";
import { generateQueueFlowAiReply, type ProviderHistoryTurn } from "@/server/ai/provider";
import {
  ConversationOwnershipError,
  isValidConversationId,
  loadConversationAndMemory,
  saveConversationTurn,
} from "@/server/ai/memory";

const MAX_MESSAGE_CHARS = 500;
const MAX_STATELESS_HISTORY = 6;

const chatRequestSchema = z.object({
  message: z
    .string()
    .transform((s) => s.trim())
    .refine((s) => s.length >= 1, "Message is required.")
    .refine((s) => s.length <= MAX_MESSAGE_CHARS, `Message must be ${MAX_MESSAGE_CHARS} characters or less.`),
  conversationId: z
    .string()
    .trim()
    .refine(isValidConversationId, "Invalid conversationId format.")
    .optional(),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().trim().min(1).max(MAX_MESSAGE_CHARS),
      })
    )
    .max(MAX_STATELESS_HISTORY)
    .optional(),
});

export async function OPTIONS(req: NextRequest) {
  const origin = req.headers.get("origin");
  return new NextResponse(null, {
    status: 204,
    headers: getAiCorsHeaders(origin, "POST, OPTIONS"),
  });
}

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  const corsHeaders = getAiCorsHeaders(origin, "POST, OPTIONS");

  try {
    // 1. Optional Authentication: verify Bearer token if header is provided; reject invalid tokens cleanly.
    let uid: string | null = null;
    if (req.headers.get("authorization")) {
      try {
        const user = await authenticateRequest(req);
        uid = user.uid;
      } catch (authErr) {
        return NextResponse.json(
          {
            error:
              authErr instanceof AuthenticationError
                ? authErr.message
                : "Invalid authentication token.",
          },
          { status: 401, headers: corsHeaders }
        );
      }
    }

    // 2. Parse & validate payload strictly (ignore/reject any client-supplied uid impersonation)
    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400, headers: corsHeaders }
      );
    }

    const parsed = chatRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message || "Invalid AI chat request.",
        },
        { status: 400, headers: corsHeaders }
      );
    }

    const { message, conversationId: requestedConvId, history: clientHistory } = parsed.data;

    // 3. Enforce Rate Limiting (UID + IP)
    const rate = checkAiRateLimit({
      uid,
      clientIp: extractClientIp(req),
    });
    if (!rate.allowed) {
      return NextResponse.json(
        {
          error: `Too many AI requests. Please wait ${rate.retryAfterSeconds}s and try again.`,
          retryAfterSeconds: rate.retryAfterSeconds,
        },
        {
          status: 429,
          headers: {
            ...corsHeaders,
            "Retry-After": String(rate.retryAfterSeconds),
          },
        }
      );
    }

    const { adminFirestore } = getFirebaseAdmin();

    // 4. Server-loaded authoritative history for authenticated conversations only;
    //    never trust client-supplied assistant turns as trusted model history.
    let existingMemory = null;
    let promptHistory: ProviderHistoryTurn[] = [];
    let untrustedPriorTurns: ProviderHistoryTurn[] | undefined;
    if (uid) {
      const loaded = await loadConversationAndMemory({
        db: adminFirestore,
        uid,
        conversationId: requestedConvId,
      });
      existingMemory = loaded.memory;
      promptHistory = loaded.recentMessages.map((m) => ({
        role: m.role,
        content: m.content,
      }));
    } else if (requestedConvId) {
      return NextResponse.json(
        { error: "Authentication required to continue a saved conversation." },
        { status: 401, headers: corsHeaders }
      );
    } else if (clientHistory && clientHistory.length > 0) {
      untrustedPriorTurns = clientHistory;
    }

    // 5. Assemble grounded live QueueFlow Firestore context
    const context = await buildQueueFlowAiContext({
      db: adminFirestore,
      uid,
      query: message,
    });

    // 6. Call server-side LLM provider with strict prompt separation & timeout
    const aiResult = await generateQueueFlowAiReply({
      systemPrompt: QUEUEFLOW_SYSTEM_PROMPT,
      liveContextJson: context.promptContextJson,
      memorySummary: existingMemory?.summary ?? null,
      history: promptHistory,
      untrustedPriorTurns,
      userMessage: message,
    });

    if (!aiResult.ok) {
      return NextResponse.json(
        {
          error: aiResult.message,
          mode: "degraded",
          degraded: true,
          degradedReason: aiResult.reason,
          disclaimer:
            "QueueFlow AI model is currently unavailable. Showing live QueueFlow catalog summary only (not AI-generated).",
          fallbackSummary: context.fallbackSummary,
          groundedEvents: context.groundedEvents,
        },
        { status: 503, headers: corsHeaders }
      );
    }

    // 7. Persist turn & compact memory strictly scoped to authenticated uid
    let savedConversationId: string | undefined;
    let updatedMemorySummary: string | undefined;
    if (uid) {
      const saved = await saveConversationTurn({
        db: adminFirestore,
        uid,
        conversationId: requestedConvId,
        userMessage: message,
        assistantReply: aiResult.text,
        mode: "ai",
        groundedEvents: context.groundedEvents,
        existingMemory,
      });
      savedConversationId = saved.conversationId;
      updatedMemorySummary = saved.memory.summary;
    }

    return NextResponse.json(
      {
        reply: aiResult.text,
        mode: "ai",
        degraded: false,
        provider: aiResult.provider,
        model: aiResult.model,
        disclaimer: AI_DISCLAIMER_TEXT,
        groundedEvents: context.groundedEvents,
        ...(savedConversationId ? { conversationId: savedConversationId } : {}),
        ...(updatedMemorySummary !== undefined ? { memorySummary: updatedMemorySummary } : {}),
      },
      { status: 200, headers: corsHeaders }
    );
  } catch (err: unknown) {
    if (err instanceof ConversationOwnershipError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.code === "FORBIDDEN" ? 403 : 404, headers: corsHeaders }
      );
    }
    console.error("[QueueFlow AI] Unexpected /api/ai/chat error:", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500, headers: corsHeaders }
    );
  }
}

