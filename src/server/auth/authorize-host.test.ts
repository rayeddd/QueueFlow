import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { authorizeEventHost, AuthorizationError } from "./authorize-host";
import type { Firestore } from "firebase-admin/firestore";

test("Event-scoped host authorization helper", async (t) => {

  const createMockFirestore = (
    docExists: boolean,
    hostUserId?: string,
    throwError?: Error
  ) => {
    const getMock = mock.fn(async () => {
      if (throwError) throw throwError;
      return {
        exists: docExists,
        data: () => (docExists ? { hostUserId } : undefined)
      };
    });

    const docMock = mock.fn(() => ({ get: getMock }));
    const collectionMock = mock.fn(() => ({ doc: docMock }));

    return {
      collection: collectionMock
    } as unknown as Firestore;
  };

  await t.test("Rejects missing or invalid event ID", async () => {
    await assert.rejects(
      authorizeEventHost("", "host123", createMockFirestore(true, "host123")),
      (err: unknown) => err instanceof AuthorizationError && err.message === "Invalid event ID."
    );
  });

  await t.test("Rejects missing or invalid user ID", async () => {
    await assert.rejects(
      authorizeEventHost("event123", "   ", createMockFirestore(true, "host123")),
      (err: unknown) => err instanceof AuthorizationError && err.message === "Invalid user ID."
    );
  });

  await t.test("Rejects nonexistent event safely", async () => {
    await assert.rejects(
      authorizeEventHost("event123", "host123", createMockFirestore(false)),
      (err: unknown) => err instanceof AuthorizationError && err.message === "Unauthorized access to event."
    );
  });

  await t.test("Rejects mismatched host UID safely", async () => {
    await assert.rejects(
      authorizeEventHost("event123", "imposter456", createMockFirestore(true, "host123")),
      (err: unknown) => err instanceof AuthorizationError && err.message === "Unauthorized access to event."
    );
  });

  await t.test("Rejects and fails closed on Firestore error", async () => {
    await assert.rejects(
      authorizeEventHost("event123", "host123", createMockFirestore(true, "host123", new Error("Database offline"))),
      (err: unknown) => err instanceof AuthorizationError && err.message === "An error occurred during authorization."
    );
  });

  await t.test("Accepts matching host UID", async () => {
    await assert.doesNotReject(
      authorizeEventHost("event123", "host123", createMockFirestore(true, "host123"))
    );
  });
});
