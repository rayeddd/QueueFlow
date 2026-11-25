import { NextRequest, NextResponse } from "next/server";
import { getFirebaseAdmin } from "@/lib/firebase/admin";
import { getYouTubeWatchUrl } from "@/lib/events/youtube";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ eventId: string }> }
) {
  try {
    const { eventId } = await params;

    if (!eventId) {
      return NextResponse.json(
        { error: "Event ID is required" },
        { status: 400 }
      );
    }

    const { adminFirestore } = getFirebaseAdmin();
    const eventDoc = await adminFirestore.collection("events").doc(eventId).get();

    if (!eventDoc.exists) {
      return NextResponse.json(
        { error: "Event not found" },
        { status: 404 }
      );
    }

    const data = eventDoc.data();

    if (data?.status !== "ACTIVE") {
      return NextResponse.json(
        { error: "Event not found" }, // Return 404 to avoid exposing existence of non-public events
        { status: 404 }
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

    return NextResponse.json({ data: event });
  } catch (error) {
    console.error("Error fetching event:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
