import { NextRequest, NextResponse } from "next/server";
import { getFirebaseAdmin } from "@/lib/firebase/admin";
import { getYouTubeWatchUrl } from "@/lib/events/youtube";
import { checkRestRateLimit, RATE_LIMIT_POLICIES } from "@/server/rate-limit";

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
      Vary: "Origin",
    };
  }
  return {
    Vary: "Origin",
  };
}

export async function OPTIONS(req: NextRequest) {
  const origin = req.headers.get("origin");
  return new NextResponse(null, {
    status: 204,
    headers: getCorsHeaders(origin),
  });
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ eventId: string }> }
) {
  const origin = req.headers.get("origin");
  const corsHeaders = getCorsHeaders(origin);

  const limited = checkRestRateLimit(req, corsHeaders, RATE_LIMIT_POLICIES.eventDetail);
  if (limited) return limited;

  try {
    const { eventId } = await params;

    if (!eventId) {
      return NextResponse.json(
        { error: "Event ID is required" },
        { status: 400, headers: corsHeaders }
      );
    }

    const { adminFirestore } = getFirebaseAdmin();
    const eventDoc = await adminFirestore.collection("events").doc(eventId).get();

    if (!eventDoc.exists) {
      return NextResponse.json(
        { error: "Event not found" },
        { status: 404, headers: corsHeaders }
      );
    }

    const data = eventDoc.data();

    if (data?.status !== "ACTIVE") {
      return NextResponse.json(
        { error: "Event not found" }, // Return 404 to avoid exposing existence of non-public events
        { status: 404, headers: corsHeaders }
      );
    }

    const event = {
      id: eventDoc.id,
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
      defaultApptConfig: data.defaultApptConfig || null,
      defaultQueueConfig: data.defaultQueueConfig || null,
      intakeSchema: Array.isArray(data.intakeSchema) ? data.intakeSchema : [],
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

    return NextResponse.json({ data: event }, { headers: corsHeaders });
  } catch (error) {
    console.error("Error fetching event:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500, headers: corsHeaders }
    );
  }
}
