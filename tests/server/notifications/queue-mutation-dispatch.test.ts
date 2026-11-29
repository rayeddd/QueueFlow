import { describe, it, expect, vi, beforeEach } from "vitest";
import { appRouter } from "@/server/trpc/router";
import { FakeFirestore } from "../../helpers/fake-firestore";
import { hashDeviceToken } from "@/server/trpc/routers/notifications";

let db: FakeFirestore;
let mockSendEachForMulticast: ReturnType<typeof vi.fn>;

vi.mock("@/lib/firebase/admin", () => ({
  getFirebaseAdmin: () => ({
    adminFirestore: db,
    adminMessaging: {
      sendEachForMulticast: (...args: unknown[]) => mockSendEachForMulticast(...args),
    },
  }),
}));

const EVENT_ID = "evt_queue_flow";
const SESSION_ID = new Date().toISOString().slice(0, 10);
const HOST_UID = "host_user_1";
const ATTENDEE_1 = "attendee_bob";
const ATTENDEE_2 = "attendee_charlie";
const ATTENDEE_3 = "attendee_david";
const ATTENDEE_4 = "attendee_elena";

const TOKEN_1 = "fcm_token_bob_1";
const TOKEN_2 = "fcm_token_charlie_2";
const TOKEN_3 = "fcm_token_david_3";
const TOKEN_4 = "fcm_token_elena_4";

function caller(uid: string) {
  return appRouter.createCaller({
    user: { uid, email: `${uid}@example.com`, emailVerified: true },
    req: new Request("http://localhost:3000/api/trpc"),
  });
}

function registerDeviceToken(userId: string, token: string) {
  const hash = hashDeviceToken(token);
  db.seed(`device_installations/${hash}`, {
    token,
    tokenHash: hash,
    userId,
    platform: "web",
    categories: { queueProximity: true, announcements: true, appointmentReminders: true },
  });
}

describe("Phase 10 — Task 10.3: Queue Mutations Proximity Dispatch Integration", () => {
  beforeEach(() => {
    db = new FakeFirestore();
    mockSendEachForMulticast = vi.fn().mockResolvedValue({
      successCount: 1,
      failureCount: 0,
      responses: [{ success: true }],
    });

    // Seed test event with UTC schedule
    db.seed(`events/${EVENT_ID}`, {
      title: "Tech Expo Queue",
      hostUserId: HOST_UID,
      status: "ACTIVE",
      supportedModes: ["LIVE_QUEUE"],
      schedule: { type: "RECURRING", timezone: "UTC", rules: [], exceptions: [] },
      location: { placeName: "Station 1" },
    });

    // Seed active session
    db.seed(`events/${EVENT_ID}/sessions/${SESSION_ID}`, {
      eventId: EVENT_ID,
      date: SESSION_ID,
      status: "ACTIVE",
      queueState: {
        nextSequence: 5,
        currentlyServingSequence: 0,
        activeWaitingCount: 4,
      },
    });

    // Register devices for attendees
    registerDeviceToken(ATTENDEE_1, TOKEN_1);
    registerDeviceToken(ATTENDEE_2, TOKEN_2);
    registerDeviceToken(ATTENDEE_3, TOKEN_3);
    registerDeviceToken(ATTENDEE_4, TOKEN_4);
  });

  it("callNext transitions oldest WAITING ticket to CALLED (Level 3) and advances downstream queue (Level 1)", async () => {
    // t1: index 0 (0 ahead)
    db.seed(`events/${EVENT_ID}/tickets/t1`, {
      sessionId: SESSION_ID,
      status: "WAITING",
      attendee: { userId: ATTENDEE_1, name: "Bob" },
      queueData: { tokenSequence: 1, displayToken: "A1" },
      highestPushedTier: 2,
    });
    // t2: index 1 (1 ahead)
    db.seed(`events/${EVENT_ID}/tickets/t2`, {
      sessionId: SESSION_ID,
      status: "WAITING",
      attendee: { userId: ATTENDEE_2, name: "Charlie" },
      queueData: { tokenSequence: 2, displayToken: "A2" },
      highestPushedTier: 2,
    });
    // t3: index 2 before callNext, becomes index 1 (1 ahead) -> receives Level 2 ("You're Up Next!")
    db.seed(`events/${EVENT_ID}/tickets/t3`, {
      sessionId: SESSION_ID,
      status: "WAITING",
      attendee: { userId: ATTENDEE_3, name: "David" },
      queueData: { tokenSequence: 3, displayToken: "A3" },
      highestPushedTier: 0,
    });
    // t4: index 3 before callNext, becomes index 2 (2 ahead) -> receives Level 1 ("Getting Closer!")
    db.seed(`events/${EVENT_ID}/tickets/t4`, {
      sessionId: SESSION_ID,
      status: "WAITING",
      attendee: { userId: ATTENDEE_4, name: "Elena" },
      queueData: { tokenSequence: 4, displayToken: "A4" },
      highestPushedTier: 0,
    });

    // Host calls next ticket
    const result = await caller(HOST_UID).tickets.callNext({ eventId: EVENT_ID });
    expect(result.ticketId).toBe("t1");
    expect(result.displayToken).toBe("A1");

    const callArgsList = mockSendEachForMulticast.mock.calls.map(
      (c: unknown[]) => (c[0] as { tokens: string[]; notification: { title: string; body: string } })
    );

    // t1 must receive Level 3 CALLED push
    // t3 must receive Level 2 Up Next push (now 1 person ahead)
    // t4 must receive Level 1 Getting Closer push (now 2 people ahead)
    expect(mockSendEachForMulticast).toHaveBeenCalledTimes(3);

    const calledPush = callArgsList.find((c) => c.tokens[0] === TOKEN_1);
    expect(calledPush).toBeDefined();
    expect(calledPush!.notification.title).toBe("🚨 It's Your Turn! (A1)");
    expect(calledPush!.notification.body).toContain("Station 1");

    const upNextPush = callArgsList.find((c) => c.tokens[0] === TOKEN_3);
    expect(upNextPush).toBeDefined();
    expect(upNextPush!.notification.title).toBe("You're Up Next! (A3)");

    const closerPush = callArgsList.find((c) => c.tokens[0] === TOKEN_4);
    expect(closerPush).toBeDefined();
    expect(closerPush!.notification.title).toBe("Getting Closer! (A4)");

    // Highest pushed tier recorded in ticket docs
    expect(db.getData(`events/${EVENT_ID}/tickets/t1`)?.highestPushedTier).toBe(3);
    expect(db.getData(`events/${EVENT_ID}/tickets/t3`)?.highestPushedTier).toBe(2);
    expect(db.getData(`events/${EVENT_ID}/tickets/t4`)?.highestPushedTier).toBe(1);
  });

  it("completeTicket resolves CALLED ticket post-transaction and does not re-dispatch on duplicate calls", async () => {
    db.seed(`events/${EVENT_ID}/tickets/t1`, {
      sessionId: SESSION_ID,
      status: "CALLED",
      attendee: { userId: ATTENDEE_1, name: "Bob" },
      queueData: { tokenSequence: 1, displayToken: "A1" },
      highestPushedTier: 3,
    });

    // Host completes ticket
    const res1 = await caller(HOST_UID).tickets.completeTicket({ eventId: EVENT_ID, ticketId: "t1" });
    expect(res1.status).toBe("COMPLETED");

    mockSendEachForMulticast.mockClear();

    // Idempotent retry of completeTicket
    const res2 = await caller(HOST_UID).tickets.completeTicket({ eventId: EVENT_ID, ticketId: "t1" });
    expect(res2.status).toBe("COMPLETED");
    expect(res2.alreadyResolved).toBe(true);

    // No duplicate push sent on retry
    expect(mockSendEachForMulticast).not.toHaveBeenCalled();
  });

  it("skipTicket resolves CALLED ticket to SKIPPED post-transaction and avoids duplicate pushes", async () => {
    db.seed(`events/${EVENT_ID}/tickets/t1`, {
      sessionId: SESSION_ID,
      status: "CALLED",
      attendee: { userId: ATTENDEE_1, name: "Bob" },
      queueData: { tokenSequence: 1, displayToken: "A1" },
      highestPushedTier: 3,
    });

    const res1 = await caller(HOST_UID).tickets.skipTicket({ eventId: EVENT_ID, ticketId: "t1" });
    expect(res1.status).toBe("SKIPPED");

    mockSendEachForMulticast.mockClear();

    // Idempotent retry of skipTicket
    const res2 = await caller(HOST_UID).tickets.skipTicket({ eventId: EVENT_ID, ticketId: "t1" });
    expect(res2.status).toBe("SKIPPED");
    expect(res2.alreadyResolved).toBe(true);

    expect(mockSendEachForMulticast).not.toHaveBeenCalled();
  });

  it("markNoShowTicket resolves CALLED ticket to NO_SHOW post-transaction and avoids duplicate pushes", async () => {
    db.seed(`events/${EVENT_ID}/tickets/t1`, {
      sessionId: SESSION_ID,
      status: "CALLED",
      attendee: { userId: ATTENDEE_1, name: "Bob" },
      queueData: { tokenSequence: 1, displayToken: "A1" },
      highestPushedTier: 3,
    });

    const res1 = await caller(HOST_UID).tickets.markNoShowTicket({ eventId: EVENT_ID, ticketId: "t1" });
    expect(res1.status).toBe("NO_SHOW");

    mockSendEachForMulticast.mockClear();

    // Idempotent retry of markNoShowTicket
    const res2 = await caller(HOST_UID).tickets.markNoShowTicket({ eventId: EVENT_ID, ticketId: "t1" });
    expect(res2.status).toBe("NO_SHOW");
    expect(res2.alreadyResolved).toBe(true);

    expect(mockSendEachForMulticast).not.toHaveBeenCalled();
  });

  it("cancelTicket causes downstream attendee to advance and jump directly to Tier 2 without false CALLED", async () => {
    // t1 is WAITING at index 0
    db.seed(`events/${EVENT_ID}/tickets/t1`, {
      sessionId: SESSION_ID,
      status: "WAITING",
      attendee: { userId: ATTENDEE_1, name: "Bob" },
      queueData: { tokenSequence: 1, displayToken: "A1" },
      highestPushedTier: 2,
    });

    // t2 had 3+ people ahead (highestPushedTier: 0), now directly jumps to 0 people ahead when t1 cancels!
    db.seed(`events/${EVENT_ID}/tickets/t2`, {
      sessionId: SESSION_ID,
      status: "WAITING",
      attendee: { userId: ATTENDEE_2, name: "Charlie" },
      queueData: { tokenSequence: 2, displayToken: "A2" },
      highestPushedTier: 0,
    });

    // Bob cancels his ticket
    const cancelRes = await caller(ATTENDEE_1).tickets.cancelTicket({ eventId: EVENT_ID, ticketId: "t1" });
    expect(cancelRes.status).toBe("CANCELLED");

    // Charlie is now at index 0 (0 people ahead while WAITING)
    // Must receive Level 2 ("You're Up Next!"), NOT false Level 3 CALLED!
    expect(mockSendEachForMulticast).toHaveBeenCalledTimes(1);
    const callArgs = mockSendEachForMulticast.mock.calls[0][0];

    expect(callArgs.tokens).toEqual([TOKEN_2]);
    expect(callArgs.notification.title).toBe("You're Up Next! (A2)");
    expect(callArgs.notification.title).not.toContain("It's Your Turn");
    expect(callArgs.notification.body).toContain("next in line");

    expect(db.getData(`events/${EVENT_ID}/tickets/t2`)?.highestPushedTier).toBe(2);

    mockSendEachForMulticast.mockClear();

    // Idempotent repeat cancel
    const cancelRepeat = await caller(ATTENDEE_1).tickets.cancelTicket({ eventId: EVENT_ID, ticketId: "t1" });
    expect(cancelRepeat.alreadyCancelled).toBe(true);
    expect(mockSendEachForMulticast).not.toHaveBeenCalled();
  });

  it("zero people ahead while WAITING never generates a false CALLED push", async () => {
    // t1 has highestPushedTier: 2 and is at index 0 (0 people ahead while WAITING)
    db.seed(`events/${EVENT_ID}/tickets/t1`, {
      sessionId: SESSION_ID,
      status: "WAITING",
      attendee: { userId: ATTENDEE_1, name: "Bob" },
      queueData: { tokenSequence: 1, displayToken: "A1" },
      highestPushedTier: 2,
    });

    // Another WAITING ticket cancels behind t1
    db.seed(`events/${EVENT_ID}/tickets/t2`, {
      sessionId: SESSION_ID,
      status: "WAITING",
      attendee: { userId: ATTENDEE_2, name: "Charlie" },
      queueData: { tokenSequence: 2, displayToken: "A2" },
      highestPushedTier: 0,
    });

    await caller(ATTENDEE_2).tickets.cancelTicket({ eventId: EVENT_ID, ticketId: "t2" });

    // t1 was already Tier 2 and is still WAITING at index 0: no push should be dispatched for t1
    const t1Calls = mockSendEachForMulticast.mock.calls.filter(
      (c: unknown[]) => (c[0] as { tokens: string[] }).tokens.includes(TOKEN_1)
    );
    expect(t1Calls.length).toBe(0);
  });

  it("AUD-02 end-to-end: updatePreferences without token disables and re-enables callNext FCM dispatch", async () => {
    // Seed 2 waiting tickets for Bob and Charlie
    db.seed(`events/${EVENT_ID}/tickets/t1`, {
      sessionId: SESSION_ID,
      status: "WAITING",
      attendee: { userId: ATTENDEE_1, name: "Bob" },
      queueData: { tokenSequence: 1, displayToken: "A1" },
      highestPushedTier: 2,
    });
    db.seed(`events/${EVENT_ID}/tickets/t2`, {
      sessionId: SESSION_ID,
      status: "WAITING",
      attendee: { userId: ATTENDEE_2, name: "Charlie" },
      queueData: { tokenSequence: 2, displayToken: "A2" },
      highestPushedTier: 0,
    });

    // 1. Bob disables queueProximity from Preferences UI (without passing raw FCM token)
    await caller(ATTENDEE_1).notifications.updatePreferences({
      categories: { queueProximity: false, announcements: true, appointmentReminders: true },
    });

    // Call Next calls Bob -> Bob must NOT receive CALLED push, while opted-in Charlie advances to index 0 (NEXT)
    await caller(HOST_UID).tickets.callNext({ eventId: EVENT_ID });
    const firstCallTokens = mockSendEachForMulticast.mock.calls.flatMap(
      (c: unknown[]) => (c[0] as { tokens: string[] }).tokens
    );
    expect(firstCallTokens).not.toContain(TOKEN_1);
    expect(firstCallTokens).toEqual([TOKEN_2]);

    mockSendEachForMulticast.mockClear();

    // Complete t1 (Bob) before calling next per AUD-08 single active CALLED invariant
    await caller(HOST_UID).tickets.completeTicket({ eventId: EVENT_ID, ticketId: "t1" });

    // 2. Charlie disables queueProximity, then re-enables it before being called -> CALLED push must deliver
    await caller(ATTENDEE_2).notifications.updatePreferences({
      categories: { queueProximity: false, announcements: true, appointmentReminders: true },
    });
    await caller(ATTENDEE_2).notifications.updatePreferences({
      categories: { queueProximity: true, announcements: true, appointmentReminders: true },
    });

    await caller(HOST_UID).tickets.callNext({ eventId: EVENT_ID });
    expect(mockSendEachForMulticast).toHaveBeenCalledTimes(1);
    expect(mockSendEachForMulticast.mock.calls[0][0].tokens).toEqual([TOKEN_2]);
    expect(mockSendEachForMulticast.mock.calls[0][0].data.type).toBe("CALLED");
  });
});
