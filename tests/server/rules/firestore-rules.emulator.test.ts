import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import fs from "fs";
import path from "path";
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";

const DEMO_PROJECT_ID = "demo-queueflow-rules";
const RULES_PATH = path.resolve(__dirname, "../../../firestore.rules");

function parseEmulatorHostPort(): { host: string; port: number } {
  const raw = process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080";
  const lastColon = raw.lastIndexOf(":");
  if (lastColon === -1) {
    return { host: raw, port: 8080 };
  }
  const host = raw.slice(0, lastColon);
  const port = Number(raw.slice(lastColon + 1));
  return {
    host: host || "127.0.0.1",
    port: Number.isFinite(port) && port > 0 ? port : 8080,
  };
}

describe("QueueFlow Firestore Security Rules (Live Emulator Execution)", () => {
  let testEnv: RulesTestEnvironment;

  const EVENT_ID = "evt_main";
  const OTHER_EVENT_ID = "evt_other";
  const HOST_UID = "uid_host_1";
  const OTHER_HOST_UID = "uid_host_2";
  const AUTHOR_UID = "uid_author_1";
  const OTHER_UID = "uid_user_2";
  const ANON_UID = "uid_anon_1";
  const OTHER_ANON_UID = "uid_anon_2";

  const COMMENT_DUAL_ID = "cmt_dual";
  const COMMENT_LEGACY_TEXT_ID = "cmt_legacy_text";
  const COMMENT_USERID_ONLY_ID = "cmt_userid_only";
  const COMMENT_AUTHORID_ONLY_ID = "cmt_authorid_only";
  const REGISTERED_TICKET_ID = "tkt_reg";
  const ANON_TICKET_ID = "tkt_anon";
  const OTHER_EVENT_TICKET_ID = "tkt_other_evt";

  beforeAll(async () => {
    expect(DEMO_PROJECT_ID).toBe("demo-queueflow-rules");
    const { host, port } = parseEmulatorHostPort();
    const rules = fs.readFileSync(RULES_PATH, "utf8");

    testEnv = await initializeTestEnvironment({
      projectId: DEMO_PROJECT_ID,
      firestore: {
        rules,
        host,
        port,
      },
    });
  }, 30_000);

  afterAll(async () => {
    if (testEnv) {
      await testEnv.cleanup();
    }
  }, 30_000);

  beforeEach(async () => {
    await testEnv.clearFirestore();

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();

      await db.doc(`users/${AUTHOR_UID}`).set({
        uid: AUTHOR_UID,
        displayName: "Alice Author",
        email: "alice@example.com",
      });
      await db.doc(`users/${ANON_UID}`).set({
        uid: ANON_UID,
        displayName: "Guest User",
      });
      await db.doc(`users/${AUTHOR_UID}/aiConversations/conv_1`).set({
        title: "Wait inquiry",
        updatedAt: "2026-11-29T00:00:00Z",
      });
      await db.doc(`users/${AUTHOR_UID}/aiConversations/conv_1/messages/msg_1`).set({
        role: "user",
        content: "How long is the line?",
      });
      await db.doc(`users/${AUTHOR_UID}/aiMemory/profile`).set({
        summary: "Prefers morning slots",
      });
      await db.doc(`users/${ANON_UID}/aiConversations/conv_anon`).set({
        title: "Anon thread",
      });
      await db.doc("usernames/alice").set({ uid: AUTHOR_UID });
      await db.doc("device_installations/hash_1").set({
        userId: AUTHOR_UID,
        token: "fcm_token_secret",
      });

      await db.doc(`events/${EVENT_ID}`).set({
        title: "Main Campus Clinic",
        hostUserId: HOST_UID,
        hostDisplayName: "Dr. Host",
        status: "ACTIVE",
      });
      await db.doc(`events/${EVENT_ID}/sessions/2026-11-29`).set({
        status: "ACTIVE",
        queueState: { currentlyServingSequence: 1, activeWaitingCount: 3 },
      });
      await db.doc(`events/${EVENT_ID}/sessions/2026-11-29/slots/0900`).set({
        currentOccupancy: 1,
        maxCapacity: 4,
      });
      await db.doc(`events/${EVENT_ID}/tickets/${REGISTERED_TICKET_ID}`).set({
        status: "WAITING",
        attendee: { userId: AUTHOR_UID, name: "Alice", phone: "+15550001111" },
        queueData: { tokenSequence: 2, displayToken: "A-002" },
      });
      await db.doc(`events/${EVENT_ID}/tickets/${ANON_TICKET_ID}`).set({
        status: "WAITING",
        attendee: { userId: ANON_UID, name: "Walk-in Guest" },
        queueData: { tokenSequence: 3, displayToken: "A-003" },
      });
      await db.doc(`events/${EVENT_ID}/comments/${COMMENT_DUAL_ID}`).set({
        eventId: EVENT_ID,
        userId: AUTHOR_UID,
        authorId: AUTHOR_UID,
        authorDisplayName: "Alice Author",
        text: "Original comment",
        content: "Original comment",
        createdAt: "2026-11-29T00:00:00Z",
      });
      await db.doc(`events/${EVENT_ID}/comments/${COMMENT_LEGACY_TEXT_ID}`).set({
        eventId: EVENT_ID,
        userId: AUTHOR_UID,
        authorId: AUTHOR_UID,
        authorDisplayName: "Alice Author",
        text: "Legacy text-only comment",
        createdAt: "2026-11-29T00:01:00Z",
      });
      await db.doc(`events/${EVENT_ID}/comments/${COMMENT_USERID_ONLY_ID}`).set({
        eventId: EVENT_ID,
        userId: AUTHOR_UID,
        authorDisplayName: "Alice Author",
        text: "Legacy userId-only",
        content: "Legacy userId-only",
      });
      await db.doc(`events/${EVENT_ID}/comments/${COMMENT_AUTHORID_ONLY_ID}`).set({
        eventId: EVENT_ID,
        authorId: AUTHOR_UID,
        authorDisplayName: "Alice Author",
        text: "Legacy authorId-only",
        content: "Legacy authorId-only",
      });
      await db.doc(`events/${EVENT_ID}/announcements/ann_1`).set({
        title: "Door 2 open",
        body: "Proceed to counter B",
      });
      await db.doc(`events/${EVENT_ID}/announcements/ann_1/reactions/${AUTHOR_UID}`).set({
        emoji: "thumbs_up",
      });
      await db.doc(`events/${EVENT_ID}/ratings/${AUTHOR_UID}`).set({
        userId: AUTHOR_UID,
        rating: 5,
        reviewText: "Fast queue",
      });
      await db.doc(`events/${EVENT_ID}/telemetry/service`).set({
        schemaVersion: 2,
        completedCount: 10,
        validObservationCount: 8,
        rollingAvgServiceMins: 6.5,
      });

      await db.doc(`events/${OTHER_EVENT_ID}`).set({
        title: "Other Venue",
        hostUserId: OTHER_HOST_UID,
        status: "ACTIVE",
      });
      await db.doc(`events/${OTHER_EVENT_ID}/tickets/${OTHER_EVENT_TICKET_ID}`).set({
        status: "WAITING",
        attendee: { userId: OTHER_UID, name: "Bob" },
      });
      await db.doc(`events/${OTHER_EVENT_ID}/comments/cmt_other`).set({
        eventId: OTHER_EVENT_ID,
        userId: OTHER_UID,
        authorId: OTHER_UID,
        text: "Other event comment",
        content: "Other event comment",
      });
    });
  }, 30_000);

  function unauthDb() {
    return testEnv.unauthenticatedContext().firestore();
  }

  function anonDb(uid = ANON_UID) {
    return testEnv
      .authenticatedContext(uid, { firebase: { sign_in_provider: "anonymous" } })
      .firestore();
  }

  function regDb(uid = AUTHOR_UID, provider: "password" | "google.com" = "password") {
    return testEnv
      .authenticatedContext(uid, { firebase: { sign_in_provider: provider } })
      .firestore();
  }

  describe("A. Guest and Anonymous Access", () => {
    it("allows unauthenticated guests to read intentionally public events and subcollections", async () => {
      const db = unauthDb();
      await assertSucceeds(db.collection("events").get());
      await assertSucceeds(db.doc(`events/${EVENT_ID}`).get());
      await assertSucceeds(db.doc(`events/${EVENT_ID}/sessions/2026-11-29`).get());
      await assertSucceeds(db.doc(`events/${EVENT_ID}/sessions/2026-11-29/slots/0900`).get());
      await assertSucceeds(db.doc(`events/${EVENT_ID}/comments/${COMMENT_DUAL_ID}`).get());
      await assertSucceeds(db.doc(`events/${EVENT_ID}/announcements/ann_1`).get());
      await assertSucceeds(
        db.doc(`events/${EVENT_ID}/announcements/ann_1/reactions/${AUTHOR_UID}`).get()
      );
    });

    it("denies unauthenticated guests from reading private documents and creating comments or writes", async () => {
      const db = unauthDb();
      await assertFails(db.doc(`users/${AUTHOR_UID}`).get());
      await assertFails(db.collection("users").get());
      await assertFails(db.doc(`events/${EVENT_ID}/tickets/${REGISTERED_TICKET_ID}`).get());
      await assertFails(db.doc(`events/${EVENT_ID}/ratings/${AUTHOR_UID}`).get());
      await assertFails(db.doc(`events/${EVENT_ID}/telemetry/service`).get());
      await assertFails(db.doc("usernames/alice").get());
      await assertFails(db.doc("device_installations/hash_1").get());
      await assertFails(
        db.doc(`events/${EVENT_ID}/comments/guest_cmt`).set({
          authorId: "guest",
          text: "Hello",
          content: "Hello",
        })
      );
    });

    it("enforces anonymous UID boundaries on tickets/users while blocking anonymous comment mutations", async () => {
      const aDb = anonDb(ANON_UID);

      // Anonymous guest can read their own ticket & own user doc if present
      await assertSucceeds(aDb.doc(`events/${EVENT_ID}/tickets/${ANON_TICKET_ID}`).get());
      await assertSucceeds(aDb.doc(`users/${ANON_UID}`).get());

      // Cannot read other users' private profile or tickets
      await assertFails(aDb.doc(`users/${AUTHOR_UID}`).get());
      await assertFails(aDb.doc(`events/${EVENT_ID}/tickets/${REGISTERED_TICKET_ID}`).get());

      const otherAnon = anonDb(OTHER_ANON_UID);
      await assertFails(otherAnon.doc(`events/${EVENT_ID}/tickets/${ANON_TICKET_ID}`).get());

      // Anonymous user cannot create comments
      await assertFails(
        aDb.doc(`events/${EVENT_ID}/comments/anon_new`).set({
          eventId: EVENT_ID,
          userId: ANON_UID,
          authorId: ANON_UID,
          text: "Anon hello",
          content: "Anon hello",
        })
      );

      // Even if a comment existed matching anon UID, anonymous provider cannot update or delete it
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await ctx.firestore().doc(`events/${EVENT_ID}/comments/cmt_anon_owned`).set({
          eventId: EVENT_ID,
          userId: ANON_UID,
          authorId: ANON_UID,
          text: "Seeded",
          content: "Seeded",
        });
      });

      await assertFails(
        aDb.doc(`events/${EVENT_ID}/comments/cmt_anon_owned`).update({
          text: "Edited",
          content: "Edited",
        })
      );
      await assertFails(aDb.doc(`events/${EVENT_ID}/comments/cmt_anon_owned`).delete());
    });
  });

  describe("B. Comments (Creation, Update Validation & Ownership)", () => {
    it("denies direct client SDK comment creation even by registered author with valid fields", async () => {
      const db = regDb(AUTHOR_UID);
      await assertFails(
        db.doc(`events/${EVENT_ID}/comments/direct_create`).set({
          eventId: EVENT_ID,
          userId: AUTHOR_UID,
          authorId: AUTHOR_UID,
          text: "Direct client insert",
          content: "Direct client insert",
        })
      );
    });

    it("allows registered authors (password or google.com) to update dual-field, legacy text-only, userId-only, and authorId-only comments within 500 chars", async () => {
      const db = regDb(AUTHOR_UID);
      const googleDb = regDb(AUTHOR_UID, "google.com");

      await assertSucceeds(
        db.doc(`events/${EVENT_ID}/comments/${COMMENT_DUAL_ID}`).update({
          text: "Updated comment body",
          content: "Updated comment body",
        })
      );

      await assertSucceeds(
        googleDb.doc(`events/${EVENT_ID}/comments/${COMMENT_DUAL_ID}`).update({
          text: "a".repeat(500),
          content: "a".repeat(500),
        })
      );

      await assertSucceeds(
        db.doc(`events/${EVENT_ID}/comments/${COMMENT_LEGACY_TEXT_ID}`).update({
          text: "Updated legacy comment",
        })
      );

      await assertSucceeds(
        db.doc(`events/${EVENT_ID}/comments/${COMMENT_USERID_ONLY_ID}`).update({
          text: "Updated userId-only",
          content: "Updated userId-only",
        })
      );

      await assertSucceeds(
        db.doc(`events/${EVENT_ID}/comments/${COMMENT_AUTHORID_ONLY_ID}`).update({
          text: "Updated authorId-only",
          content: "Updated authorId-only",
        })
      );
    });

    it("rejects mismatched fields, partial dual-field edits, extra unexpected keys, invalid types/lengths, and protected field tampering", async () => {
      const db = regDb(AUTHOR_UID);
      const dualRef = db.doc(`events/${EVENT_ID}/comments/${COMMENT_DUAL_ID}`);

      // Mismatched text & content
      await assertFails(dualRef.update({ text: "Body A", content: "Body B" }));

      // Partial update leaves existing text != content
      await assertFails(dualRef.update({ text: "Only text mutated" }));
      await assertFails(dualRef.update({ content: "Only content mutated" }));

      // No-op or deleting required text field or adding unexpected key
      await assertFails(dualRef.update({ text: "Original comment", content: "Original comment" }));
      await assertFails(
        dualRef.update({ text: "Valid", content: "Valid", extraField: "injected" })
      );
      await assertFails(
        dualRef.set({
          eventId: EVENT_ID,
          userId: AUTHOR_UID,
          authorId: AUTHOR_UID,
          authorDisplayName: "Alice Author",
          content: "Removed text key",
          createdAt: "2026-11-29T00:00:00Z",
        })
      );

      // Invalid types, empty, whitespace-only, > 500 chars
      await assertFails(dualRef.update({ text: 123, content: 123 }));
      await assertFails(dualRef.update({ text: null, content: null }));
      await assertFails(dualRef.update({ text: "", content: "" }));
      await assertFails(dualRef.update({ text: "   \n\t ", content: "   \n\t " }));
      await assertFails(dualRef.update({ text: "x".repeat(501), content: "x".repeat(501) }));

      // Attempting to mutate immutable / ownership fields
      await assertFails(dualRef.update({ text: "Tamper", content: "Tamper", authorId: OTHER_UID }));
      await assertFails(dualRef.update({ text: "Tamper", content: "Tamper", userId: OTHER_UID }));
      await assertFails(
        dualRef.update({
          text: "Tamper",
          content: "Tamper",
          createdAt: "1999-01-01T00:00:00Z",
        })
      );
      await assertFails(
        dualRef.update({ text: "Tamper", content: "Tamper", authorDisplayName: "Host" })
      );
    });

    it("prevents non-owners from updating/deleting comments while permitting author and event host deletes (including legacy userId-only)", async () => {
      const otherDb = regDb(OTHER_UID);
      await assertFails(
        otherDb.doc(`events/${EVENT_ID}/comments/${COMMENT_DUAL_ID}`).update({
          text: "Hijacked",
          content: "Hijacked",
        })
      );
      await assertFails(
        otherDb.doc(`events/${EVENT_ID}/comments/${COMMENT_USERID_ONLY_ID}`).update({
          text: "Hijacked",
          content: "Hijacked",
        })
      );
      await assertFails(otherDb.doc(`events/${EVENT_ID}/comments/${COMMENT_DUAL_ID}`).delete());
      await assertFails(
        otherDb.doc(`events/${EVENT_ID}/comments/${COMMENT_USERID_ONLY_ID}`).delete()
      );

      // Registered author can delete their own comments (including legacy single-field variants)
      const authorDb = regDb(AUTHOR_UID);
      await assertSucceeds(
        authorDb.doc(`events/${EVENT_ID}/comments/${COMMENT_LEGACY_TEXT_ID}`).delete()
      );
      await assertSucceeds(
        authorDb.doc(`events/${EVENT_ID}/comments/${COMMENT_USERID_ONLY_ID}`).delete()
      );

      // Event host can moderate/delete comments on their event
      const hostDb = regDb(HOST_UID);
      await assertSucceeds(hostDb.doc(`events/${EVENT_ID}/comments/${COMMENT_DUAL_ID}`).delete());
      await assertSucceeds(
        hostDb.doc(`events/${EVENT_ID}/comments/${COMMENT_AUTHORID_ONLY_ID}`).delete()
      );
    });
  });

  describe("C. AI Conversations and Memory (Server-Only Admin SDK Contract)", () => {
    it("denies direct client reads, list queries, and writes to aiConversations, messages, and aiMemory for owner, other user, anonymous, and guest", async () => {
      const actors = [
        { db: regDb(AUTHOR_UID), ownerUid: AUTHOR_UID },
        { db: regDb(OTHER_UID), ownerUid: AUTHOR_UID },
        { db: anonDb(ANON_UID), ownerUid: ANON_UID },
        { db: unauthDb(), ownerUid: AUTHOR_UID },
      ];

      for (const { db, ownerUid } of actors) {
        await assertFails(db.doc(`users/${ownerUid}/aiConversations/conv_1`).get());
        await assertFails(db.collection(`users/${ownerUid}/aiConversations`).get());
        await assertFails(
          db.doc(`users/${ownerUid}/aiConversations/conv_1/messages/msg_1`).get()
        );
        await assertFails(db.doc(`users/${ownerUid}/aiMemory/profile`).get());
        await assertFails(db.collection(`users/${ownerUid}/aiMemory`).get());

        await assertFails(
          db.doc(`users/${ownerUid}/aiConversations/conv_new`).set({ title: "Injected" })
        );
        await assertFails(
          db.doc(`users/${ownerUid}/aiConversations/conv_1/messages/msg_new`).set({
            role: "assistant",
            content: "Spoofed",
          })
        );
        await assertFails(
          db.doc(`users/${ownerUid}/aiMemory/profile`).set({ summary: "Poisoned" })
        );
        await assertFails(db.doc(`users/${ownerUid}/aiMemory/profile`).delete());
      }
    });
  });

  describe("D. Telemetry (Server-Only Admin SDK Contract)", () => {
    it("denies direct client SDK reads, list queries, and writes to telemetry for host, ticket owner, other user, anonymous, and guest", async () => {
      const contexts = [
        unauthDb(),
        anonDb(ANON_UID),
        regDb(OTHER_UID),
        regDb(AUTHOR_UID), // ticket owner
        regDb(HOST_UID),   // event host
      ];

      for (const db of contexts) {
        const ref = db.doc(`events/${EVENT_ID}/telemetry/service`);
        await assertFails(ref.get());
        await assertFails(db.collection(`events/${EVENT_ID}/telemetry`).get());
        await assertFails(ref.set({ completedCount: 999, schemaVersion: 2 }));
        await assertFails(ref.update({ rollingAvgServiceMins: 1 }));
        await assertFails(ref.delete());
      }
    });
  });

  describe("E. Host and Event Ownership + Subcollection Isolation", () => {
    it("allows event host and ticket owner to read authorized tickets while denying cross-user and cross-event ticket reads", async () => {
      const hostDb = regDb(HOST_UID);
      const otherHostDb = regDb(OTHER_HOST_UID);
      const ownerDb = regDb(AUTHOR_UID);
      const otherUserDb = regDb(OTHER_UID);

      // Authorized reads
      await assertSucceeds(ownerDb.doc(`events/${EVENT_ID}/tickets/${REGISTERED_TICKET_ID}`).get());
      await assertSucceeds(hostDb.doc(`events/${EVENT_ID}/tickets/${REGISTERED_TICKET_ID}`).get());
      await assertSucceeds(hostDb.doc(`events/${EVENT_ID}/tickets/${ANON_TICKET_ID}`).get());
      await assertSucceeds(hostDb.collection(`events/${EVENT_ID}/tickets`).get());
      await assertSucceeds(
        ownerDb
          .collection(`events/${EVENT_ID}/tickets`)
          .where("attendee.userId", "==", AUTHOR_UID)
          .get()
      );

      // Client collectionGroup("tickets") has no top-level wildcard match, keeping cross-event queries Admin-SDK-only
      await assertFails(
        ownerDb.collectionGroup("tickets").where("attendee.userId", "==", AUTHOR_UID).get()
      );

      // Cross-user and unfiltered collection/collectionGroup denials
      await assertFails(otherUserDb.doc(`events/${EVENT_ID}/tickets/${REGISTERED_TICKET_ID}`).get());
      await assertFails(ownerDb.collection(`events/${EVENT_ID}/tickets`).get());
      await assertFails(ownerDb.collectionGroup("tickets").get());

      // Cross-event isolation: OTHER_HOST_UID cannot read EVENT_ID tickets or moderate EVENT_ID comments
      await assertFails(
        otherHostDb.doc(`events/${EVENT_ID}/tickets/${REGISTERED_TICKET_ID}`).get()
      );
      await assertFails(
        otherHostDb.doc(`events/${EVENT_ID}/comments/${COMMENT_DUAL_ID}`).delete()
      );

      // HOST_UID cannot read OTHER_EVENT_ID tickets or moderate OTHER_EVENT_ID comments
      await assertFails(
        hostDb.doc(`events/${OTHER_EVENT_ID}/tickets/${OTHER_EVENT_TICKET_ID}`).get()
      );
      await assertFails(hostDb.doc(`events/${OTHER_EVENT_ID}/comments/cmt_other`).delete());
    });

    it("denies direct client writes (including host self-writes & ownership forgery) on server-managed collections", async () => {
      const hostDb = regDb(HOST_UID);
      const attackerDb = regDb(OTHER_UID);

      // Events & nested queue state are tRPC-only even for host
      await assertFails(
        attackerDb.doc("events/forged_evt").set({
          hostUserId: OTHER_UID,
          title: "Forged",
          status: "ACTIVE",
        })
      );
      await assertFails(hostDb.doc(`events/${EVENT_ID}`).update({ title: "Client edit" }));
      await assertFails(attackerDb.doc(`events/${EVENT_ID}`).update({ hostUserId: OTHER_UID }));
      await assertFails(hostDb.doc(`events/${EVENT_ID}`).delete());

      await assertFails(
        hostDb.doc(`events/${EVENT_ID}/sessions/2026-11-29`).update({ status: "PAUSED" })
      );
      await assertFails(
        hostDb.doc(`events/${EVENT_ID}/sessions/2026-11-29/slots/0900`).update({
          currentOccupancy: 0,
        })
      );
      await assertFails(
        hostDb.doc(`events/${EVENT_ID}/tickets/${REGISTERED_TICKET_ID}`).update({
          status: "COMPLETED",
        })
      );
      await assertFails(
        attackerDb.doc(`events/${EVENT_ID}/tickets/forged_tkt`).set({
          status: "WAITING",
          attendee: { userId: OTHER_UID },
        })
      );
      await assertFails(
        hostDb.doc(`events/${EVENT_ID}/announcements/ann_new`).set({ title: "Client ann" })
      );
      await assertFails(
        attackerDb
          .doc(`events/${EVENT_ID}/announcements/ann_1/reactions/${OTHER_UID}`)
          .set({ emoji: "heart" })
      );
    });
  });

  describe("F. Regression, Identity, Ratings, Default-Deny & Boundary Conditions", () => {
    it("allows /users/{uid} read only for owner and blocks all client writes & cross-user queries", async () => {
      const ownerDb = regDb(AUTHOR_UID);
      const otherDb = regDb(OTHER_UID);

      await assertSucceeds(ownerDb.doc(`users/${AUTHOR_UID}`).get());
      await assertFails(otherDb.doc(`users/${AUTHOR_UID}`).get());
      await assertFails(ownerDb.collection("users").get());
      await assertFails(ownerDb.doc(`users/${AUTHOR_UID}`).update({ displayName: "Spoof" }));
      await assertFails(ownerDb.doc(`users/${AUTHOR_UID}`).set({ role: "admin" }));
      await assertFails(ownerDb.doc(`users/${AUTHOR_UID}`).delete());
    });

    it("denies all direct client access to ratings, usernames, device_installations, and unmapped collections", async () => {
      const ownerDb = regDb(AUTHOR_UID);
      const hostDb = regDb(HOST_UID);

      await assertFails(ownerDb.doc(`events/${EVENT_ID}/ratings/${AUTHOR_UID}`).get());
      await assertFails(hostDb.doc(`events/${EVENT_ID}/ratings/${AUTHOR_UID}`).get());
      await assertFails(ownerDb.collection(`events/${EVENT_ID}/ratings`).get());
      await assertFails(
        ownerDb.doc(`events/${EVENT_ID}/ratings/${AUTHOR_UID}`).set({ rating: 1 })
      );

      await assertFails(ownerDb.doc("usernames/alice").get());
      await assertFails(ownerDb.collection("usernames").get());
      await assertFails(ownerDb.doc("usernames/new_name").set({ uid: AUTHOR_UID }));

      await assertFails(ownerDb.doc("device_installations/hash_1").get());
      await assertFails(ownerDb.collection("device_installations").get());
      await assertFails(
        ownerDb.doc("device_installations/hash_new").set({ userId: AUTHOR_UID })
      );

      // Implicit default-deny on unmapped root and event subcollections
      await assertFails(hostDb.doc("admin_secrets/config").get());
      await assertFails(hostDb.doc("admin_secrets/config").set({ flag: true }));
      await assertFails(hostDb.doc(`events/${EVENT_ID}/private_notes/n1`).get());
      await assertFails(hostDb.doc(`events/${EVENT_ID}/private_notes/n1`).set({ text: "x" }));
    });

    it("handles nonexistent parent event lookups cleanly without rule errors", async () => {
      const db = regDb(HOST_UID);
      await assertFails(db.doc("events/nonexistent_evt/tickets/tkt_missing").get());
      await assertFails(db.doc("events/nonexistent_evt/comments/cmt_missing").delete());
    });
  });
});
