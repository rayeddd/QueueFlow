import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest, AuthenticationError } from "@/server/auth/authenticate-request";
import { getFirebaseAdmin } from "@/lib/firebase/admin";
import { getAiCorsHeaders } from "@/server/ai/cors";
import { checkAiRateLimit, extractClientIp } from "@/server/ai/rate-limit";
import {
  clearUserAiMemory,
  ConversationOwnershipError,
  deleteUserConversation,
  getUserConversation,
  isValidConversationId,
  listUserConversations,
} from "@/server/ai/memory";

export async function OPTIONS(req: NextRequest) {
  const origin = req.headers.get("origin");
  return new NextResponse(null, {
    status: 204,
    headers: getAiCorsHeaders(origin, "GET, DELETE, OPTIONS"),
  });
}

async function requireAuthUid(req: NextRequest): Promise<string> {
  const user = await authenticateRequest(req);
  return user.uid;
}

export async function GET(req: NextRequest) {
  const origin = req.headers.get("origin");
  const corsHeaders = getAiCorsHeaders(origin, "GET, DELETE, OPTIONS");
  const conversationId = req.nextUrl.searchParams.get("conversationId")?.trim();

  try {
    const uid = await requireAuthUid(req);
    const rate = checkAiRateLimit({
      uid,
      clientIp: extractClientIp(req),
      namespace: "conversations",
      uidLimit: 30,
      ipLimit: 40,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        {
          error: `Too many requests. Please wait ${rate.retryAfterSeconds}s and try again.`,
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

    if (conversationId) {
      if (!isValidConversationId(conversationId)) {
        return NextResponse.json(
          { error: "Invalid conversationId format." },
          { status: 400, headers: corsHeaders }
        );
      }
      const result = await getUserConversation({
        db: adminFirestore,
        uid,
        conversationId,
      });
      return NextResponse.json(result, { status: 200, headers: corsHeaders });
    }

    const list = await listUserConversations({
      db: adminFirestore,
      uid,
    });
    return NextResponse.json(list, { status: 200, headers: corsHeaders });
  } catch (err: unknown) {
    if (err instanceof AuthenticationError) {
      return NextResponse.json(
        { error: err.message },
        { status: 401, headers: corsHeaders }
      );
    }
    if (err instanceof ConversationOwnershipError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.code === "FORBIDDEN" ? 403 : 404, headers: corsHeaders }
      );
    }
    console.error("[QueueFlow AI] GET /api/ai/conversations error:", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500, headers: corsHeaders }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const origin = req.headers.get("origin");
  const corsHeaders = getAiCorsHeaders(origin, "GET, DELETE, OPTIONS");
  const conversationId = req.nextUrl.searchParams.get("conversationId")?.trim();
  const scope = req.nextUrl.searchParams.get("scope")?.trim();

  try {
    const uid = await requireAuthUid(req);
    const rate = checkAiRateLimit({
      uid,
      clientIp: extractClientIp(req),
      namespace: "conversations",
      uidLimit: 30,
      ipLimit: 40,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        {
          error: `Too many requests. Please wait ${rate.retryAfterSeconds}s and try again.`,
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

    if (scope === "memory") {
      await clearUserAiMemory({ db: adminFirestore, uid });
      return NextResponse.json({ clearedMemory: true }, { status: 200, headers: corsHeaders });
    }

    if (!conversationId || !isValidConversationId(conversationId)) {
      return NextResponse.json(
        { error: "A valid conversationId or scope=memory is required." },
        { status: 400, headers: corsHeaders }
      );
    }

    await deleteUserConversation({
      db: adminFirestore,
      uid,
      conversationId,
    });
    return NextResponse.json({ deletedConversationId: conversationId }, { status: 200, headers: corsHeaders });
  } catch (err: unknown) {
    if (err instanceof AuthenticationError) {
      return NextResponse.json(
        { error: err.message },
        { status: 401, headers: corsHeaders }
      );
    }
    if (err instanceof ConversationOwnershipError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.code === "FORBIDDEN" ? 403 : 404, headers: corsHeaders }
      );
    }
    console.error("[QueueFlow AI] DELETE /api/ai/conversations error:", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500, headers: corsHeaders }
    );
  }
}

