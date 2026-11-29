import "server-only";
import { FieldValue } from "firebase-admin/firestore";
import { getFirebaseAdmin } from "@/lib/firebase/admin";

export interface PushNotificationPayload {
  title: string;
  body: string;
  data?: Record<string, string>;
}

export type NotificationCategory = "queueProximity" | "announcements" | "appointmentReminders";

export const ANDROID_NOTIFICATION_CHANNEL_ID = "queueflow_alerts_v2";

export interface DispatchResult {
  sentCount: number;
  failureCount: number;
  prunedTokenCount: number;
}

/**
 * Sends a push notification to all registered and eligible devices belonging to the specified user IDs.
 * Strictly respects recipient category preferences and prunes expired/invalid FCM tokens.
 * Executes outside transaction callbacks to ensure delivery failures never roll back database writes.
 */
export async function sendPushNotificationToUsers(
  userIds: string[],
  payload: PushNotificationPayload,
  category: NotificationCategory = "queueProximity"
): Promise<DispatchResult> {
  const result: DispatchResult = {
    sentCount: 0,
    failureCount: 0,
    prunedTokenCount: 0,
  };

  const uniqueUserIds = Array.from(new Set(userIds.filter((id) => Boolean(id))));
  if (uniqueUserIds.length === 0) {
    return result;
  }

  const { adminFirestore, adminMessaging } = getFirebaseAdmin();

  try {
    // 1. Fetch authoritative user-level notification preferences (when present)
    const userPrefRefs = uniqueUserIds.map((uid) =>
      adminFirestore.collection("users").doc(uid).collection("preferences").doc("notifications")
    );
    const userPrefSnaps = await adminFirestore.getAll(...userPrefRefs);
    const userPrefMap = new Map<string, Record<string, boolean> | null>();
    userPrefSnaps.forEach((snap, idx) => {
      const uid = uniqueUserIds[idx];
      const data = snap.exists ? snap.data() : undefined;
      userPrefMap.set(uid, data?.categories && typeof data.categories === "object" ? data.categories : null);
    });

    // 2. Query device installations for all recipient users (chunked into in-queries of 30)
    const chunkSize = 30;
    const tokenDocs: Array<{ token: string; tokenHash: string; userId: string }> = [];

    for (let i = 0; i < uniqueUserIds.length; i += chunkSize) {
      const slice = uniqueUserIds.slice(i, i + chunkSize);
      const querySnap = await adminFirestore
        .collection("device_installations")
        .where("userId", "in", slice)
        .get();

      for (const doc of querySnap.docs) {
        const data = doc.data();
        if (!data?.token) continue;
        // Authoritative user preferences take precedence over installation copies; fallback to installation categories
        const userCategories = userPrefMap.get(data.userId);
        const isEnabled = userCategories
          ? userCategories[category] !== false
          : data.categories?.[category] !== false;
        if (isEnabled) {
          tokenDocs.push({
            token: data.token,
            tokenHash: doc.id,
            userId: data.userId,
          });
        }
      }
    }

    if (tokenDocs.length === 0) {
      return result;
    }

    // Deduplicate tokens
    const uniqueTokensMap = new Map<string, { tokenHash: string; userId: string }>();
    for (const item of tokenDocs) {
      if (!uniqueTokensMap.has(item.token)) {
        uniqueTokensMap.set(item.token, { tokenHash: item.tokenHash, userId: item.userId });
      }
    }

    const tokens = Array.from(uniqueTokensMap.keys());
    const deadTokenHashes: string[] = [];

    // 2. Multicast dispatch in batches of 500 (FCM batch limit)
    const batchSize = 500;
    for (let i = 0; i < tokens.length; i += batchSize) {
      const tokenBatch = tokens.slice(i, i + batchSize);

      try {
        const response = await adminMessaging.sendEachForMulticast({
          tokens: tokenBatch,
          notification: {
            title: payload.title,
            body: payload.body,
          },
          data: payload.data,
          android: {
            notification: {
              channelId: ANDROID_NOTIFICATION_CHANNEL_ID,
              sound: "default",
            },
            priority: "high",
          },
          webpush: {
            notification: {
              icon: "/icon-192.png",
              badge: "/icon-192.png",
            },
            fcmOptions: {
              link: payload.data?.url || "/",
            },
          },
        });

        result.sentCount += response.successCount;
        result.failureCount += response.failureCount;

        // 3. Inspect individual delivery responses for dead/unregistered tokens
        response.responses.forEach((resp, idx) => {
          if (!resp.success && resp.error) {
            const errorCode = resp.error.code;
            // Only prune on genuine dead-token error codes; do NOT prune on general invalid-argument payload issues
            if (
              errorCode === "messaging/registration-token-not-registered" ||
              errorCode === "messaging/invalid-registration-token"
            ) {
              const deadToken = tokenBatch[idx];
              const meta = uniqueTokensMap.get(deadToken);
              if (meta?.tokenHash) {
                deadTokenHashes.push(meta.tokenHash);
              }
            }
          }
        });
      } catch (batchErr) {
        console.error("FCM batch multicast failed:", batchErr);
        result.failureCount += tokenBatch.length;
      }
    }

    // 4. Prune dead tokens from Firestore
    if (deadTokenHashes.length > 0) {
      const deletePromises = deadTokenHashes.map(async (hash) => {
        try {
          await adminFirestore.collection("device_installations").doc(hash).delete();
        } catch {
          // Ignore deletion error
        }
      });
      await Promise.all(deletePromises);
      result.prunedTokenCount = deadTokenHashes.length;
    }

    return result;
  } catch (err) {
    console.error("Push notification dispatch failed:", err);
    return result;
  }
}

/**
 * Calculates authoritative queue proximity after a queue advance (callNext, cancelTicket)
 * and dispatches appropriate push notifications.
 *
 * Implements server-side transition deduplication (highestPushedTier tracking on ticket):
 * - Level 1 (CLOSER): 2 people ahead
 * - Level 2 (NEXT): 1 person ahead
 * - 0 people ahead while WAITING: NO PUSH (strictly avoids false CALLED notifications)
 * - Level 3 (CALLED): Authoritative host call action
 */
export async function dispatchQueueProximityPush(
  eventId: string,
  sessionId: string,
  options?: {
    calledTicket?: {
      ticketId: string;
      userId: string;
      displayToken: string;
      eventTitle: string;
      location?: string;
    };
  }
): Promise<void> {
  const { adminFirestore } = getFirebaseAdmin();

  try {
    // 1. Authoritative CALLED Push (Level 3: "It's your turn!")
    if (options?.calledTicket) {
      const { ticketId, userId, displayToken, eventTitle, location } = options.calledTicket;
      const locationText = location ? ` at ${location}` : "";

      await sendPushNotificationToUsers(
        [userId],
        {
          title: `🚨 It's Your Turn! (${displayToken})`,
          body: `Your ticket is now being called${locationText} for ${eventTitle}. Please proceed immediately.`,
          data: {
            eventId,
            ticketId,
            type: "CALLED",
            url: `/ticket/${eventId}/${ticketId}`,
          },
        },
        "queueProximity"
      );

      // Record highestPushedTier: 3 on ticket
      try {
        await adminFirestore
          .collection("events")
          .doc(eventId)
          .collection("tickets")
          .doc(ticketId)
          .update({
            highestPushedTier: 3,
            updatedAt: FieldValue.serverTimestamp(),
          });
      } catch (err) {
        console.warn(`Could not update highestPushedTier for called ticket ${ticketId}:`, err);
      }
    }

    // 2. Downstream Waiting Attendee Proximity (Levels 1 & 2)
    // Fetch event metadata for notification title
    const eventSnap = await adminFirestore.collection("events").doc(eventId).get();
    const eventTitle = eventSnap.data()?.title || "QueueFlow";

    // Query the top 3 waiting tickets in this queue session
    const waitingSnap = await adminFirestore
      .collection("events")
      .doc(eventId)
      .collection("tickets")
      .where("sessionId", "==", sessionId)
      .where("status", "==", "WAITING")
      .orderBy("queueData.tokenSequence", "asc")
      .limit(3)
      .get();

    for (let index = 0; index < waitingSnap.docs.length; index++) {
      const doc = waitingSnap.docs[index];
      const data = doc.data();
      const userId = data.attendee?.userId;
      const displayToken = data.queueData?.displayToken || "Token";
      const highestPushedTier = typeof data.highestPushedTier === "number" ? data.highestPushedTier : 0;

      if (!userId) continue;

      if (index === 0) {
        // 0 people ahead while WAITING: attendee is next in line to be called.
        // If they progressed normally (already received Tier 2), do not send duplicate push.
        // If they jumped directly from >= 3 people ahead (highestPushedTier < 2), deliver Level 2 ("You're up next!").
        // DO NOT send CALLED (Level 3); they have not been called yet.
        if (highestPushedTier < 2) {
          await sendPushNotificationToUsers(
            [userId],
            {
              title: `You're Up Next! (${displayToken})`,
              body: `You are next in line for ${eventTitle}. Please be ready near the service point.`,
              data: {
                eventId,
                ticketId: doc.id,
                type: "NEXT",
                url: `/ticket/${eventId}/${doc.id}`,
              },
            },
            "queueProximity"
          );

          await doc.ref.update({
            highestPushedTier: 2,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      } else if (index === 1) {
        // 1 person ahead: Level 2 — "You're up next!"
        if (highestPushedTier < 2) {
          await sendPushNotificationToUsers(
            [userId],
            {
              title: `You're Up Next! (${displayToken})`,
              body: `Only 1 person ahead of you for ${eventTitle}. Please be ready near the service point.`,
              data: {
                eventId,
                ticketId: doc.id,
                type: "NEXT",
                url: `/ticket/${eventId}/${doc.id}`,
              },
            },
            "queueProximity"
          );

          await doc.ref.update({
            highestPushedTier: 2,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      } else if (index === 2) {
        // 2 people ahead: Level 1 — "You're getting closer!"
        if (highestPushedTier < 1) {
          await sendPushNotificationToUsers(
            [userId],
            {
              title: `Getting Closer! (${displayToken})`,
              body: `You have 2 people ahead of you in line for ${eventTitle}. Please head toward the venue.`,
              data: {
                eventId,
                ticketId: doc.id,
                type: "CLOSER",
                url: `/ticket/${eventId}/${doc.id}`,
              },
            },
            "queueProximity"
          );

          await doc.ref.update({
            highestPushedTier: 1,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      }
    }
  } catch (err) {
    console.error("Queue proximity push dispatch failed:", err);
  }
}

/**
 * Dispatches an announcement push notification to all attendees with active tickets for the event.
 */
export async function dispatchAnnouncementPush(
  eventId: string,
  eventTitle: string,
  announcement: {
    id: string;
    content: string;
    authorId: string;
  }
): Promise<void> {
  const { adminFirestore } = getFirebaseAdmin();

  try {
    // 1. Query active tickets (including booked appointments) for this event
    const ticketsSnap = await adminFirestore
      .collection("events")
      .doc(eventId)
      .collection("tickets")
      .where("status", "in", ["WAITING", "NEXT", "CALLED", "BOOKED", "CHECKED_IN"])
      .get();

    // 2. Collect unique recipient user IDs (excluding the host)
    const recipientUserIds = new Set<string>();
    for (const doc of ticketsSnap.docs) {
      const attendeeId = doc.data().attendee?.userId;
      if (attendeeId && attendeeId !== announcement.authorId) {
        recipientUserIds.add(attendeeId);
      }
    }

    if (recipientUserIds.size === 0) {
      return;
    }

    // 3. Truncate content to max 120 characters
    const textSnippet =
      announcement.content.length > 120
        ? `${announcement.content.slice(0, 117)}...`
        : announcement.content;

    // 4. Dispatch notification
    await sendPushNotificationToUsers(
      Array.from(recipientUserIds),
      {
        title: `📢 Update: ${eventTitle}`,
        body: textSnippet,
        data: {
          eventId,
          announcementId: announcement.id,
          type: "ANNOUNCEMENT",
          url: `/events/${eventId}`,
        },
      },
      "announcements"
    );
  } catch (err) {
    console.error("Announcement push dispatch failed:", err);
  }
}
