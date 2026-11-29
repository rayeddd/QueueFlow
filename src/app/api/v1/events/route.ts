import { NextRequest, NextResponse } from "next/server";
import { getFirebaseAdmin } from "@/lib/firebase/admin";
import { getYouTubeWatchUrl } from "@/lib/events/youtube";
import { checkRestRateLimit, RATE_LIMIT_POLICIES } from "@/server/rate-limit";
import { z } from "zod";

function isAllowedOrigin(origin: string | null): boolean {
  if (!origin) return false;
  if (origin === "https://localhost" || origin === "capacitor://localhost") {
    return true;
  }
  if (process.env.NODE_ENV !== "production") {
    return origin === "http://localhost:5173" || origin === "http://localhost:4173";
  }
  return false;
}

function getCorsHeaders(origin: string | null): Record<string, string> {
  if (isAllowedOrigin(origin)) {
    return {
      "Access-Control-Allow-Origin": origin!,
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Max-Age": "86400",
      "Vary": "Origin",
    };
  }
  return {
    "Vary": "Origin",
  };
}

export async function OPTIONS(req: NextRequest) {
  const origin = req.headers.get("origin");
  return new NextResponse(null, {
    status: 204,
    headers: getCorsHeaders(origin),
  });
}

const querySchema = z.object({
  status: z.literal("ACTIVE").optional(),
  category: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(10),
  cursor: z.string().optional(),
});

export async function GET(req: NextRequest) {
  const origin = req.headers.get("origin");
  const corsHeaders = getCorsHeaders(origin);

  const limited = checkRestRateLimit(req, corsHeaders, RATE_LIMIT_POLICIES.eventsList);
  if (limited) return limited;

  // Read searchParams outside the try-catch block.
  // Next.js throws an internal bailout error here during static prerendering to switch to dynamic rendering.
  // By not catching it, we allow Next.js to handle the interruption gracefully.
  const searchParams = Object.fromEntries(req.nextUrl.searchParams.entries());

  try {
    const query = querySchema.safeParse(searchParams);

    if (!query.success) {
      return NextResponse.json(
        { error: "Invalid query parameters", details: query.error.format() },
        { status: 400, headers: corsHeaders }
      );
    }

    const { category, limit, cursor } = query.data;

    const { adminFirestore } = getFirebaseAdmin();
    let eventsRef: FirebaseFirestore.Query = adminFirestore.collection("events");

    // Public discovery is restricted to ACTIVE events
    eventsRef = eventsRef.where("status", "==", "ACTIVE");

    if (category) {
      eventsRef = eventsRef.where("category", "==", category);
    }

    // Default sorting by createdAt desc, with __name__ as tie-breaker
    eventsRef = eventsRef.orderBy("createdAt", "desc").orderBy("__name__", "desc");

    if (cursor) {
      const cursorDoc = await adminFirestore.collection("events").doc(cursor).get();
      if (!cursorDoc.exists) {
        return NextResponse.json(
          { error: "Invalid cursor" },
          { status: 400, headers: corsHeaders }
        );
      }

      const cursorData = cursorDoc.data();
      if (cursorData?.status !== "ACTIVE") {
        return NextResponse.json(
          { error: "Incompatible cursor: event is not ACTIVE" },
          { status: 400, headers: corsHeaders }
        );
      }
      if (category && cursorData?.category !== category) {
        return NextResponse.json(
          { error: "Incompatible cursor: category mismatch" },
          { status: 400, headers: corsHeaders }
        );
      }

      eventsRef = eventsRef.startAfter(cursorDoc);
    }

    // Fetch one extra to determine if next page exists
    eventsRef = eventsRef.limit(limit + 1);

    const snapshot = await eventsRef.get();

    const hasMore = snapshot.docs.length > limit;
    const actualDocs = hasMore ? snapshot.docs.slice(0, limit) : snapshot.docs;

    const events = actualDocs.map((doc) => {
      const data = doc.data();
      // Only expose safe public fields
      return {
        id: doc.id,
        hostDisplayName: data.hostDisplayName || "Unknown Host",
        title: data.title || "",
        description: data.description || "",
        category: data.category || "",
        coverImageUrl: data.coverImageUrl || null,
        youtubeVideoUrl: getYouTubeWatchUrl(data.youtubeVideoUrl),
        status: data.status,
        supportedModes: Array.isArray(data.supportedModes) ? data.supportedModes : [],
        location: data.location || null,
        schedule: data.schedule || null,
        ratingMetrics: data.ratingMetrics
          ? {
              average: Math.max(0, Number(data.ratingMetrics.average) || 0),
              count: Math.max(0, Number(data.ratingMetrics.count) || 0),
            }
          : null,
        createdAt: data.createdAt?.toDate
          ? data.createdAt.toDate().toISOString()
          : typeof data.createdAt === 'string'
            ? data.createdAt
            : null,
      };
    });

    const nextCursor = hasMore ? actualDocs[actualDocs.length - 1].id : null;

    return NextResponse.json(
      {
        data: events,
        metadata: {
          nextCursor,
          count: events.length,
        },
      },
      {
        headers: corsHeaders,
      }
    );
  } catch (error) {
    console.error("Error fetching events:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500, headers: corsHeaders }
    );
  }
}
