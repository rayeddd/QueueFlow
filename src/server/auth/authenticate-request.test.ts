import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { authenticateRequest, AuthenticationError } from "./authenticate-request";

test("HTTP request authentication helper", async (t) => {
  await t.test("Rejects missing authorization header", async () => {
    const req = new Request("http://localhost");
    await assert.rejects(
      authenticateRequest(req),
      (err: unknown) => err instanceof AuthenticationError && err.message === "Missing Authorization header."
    );
  });

  await t.test("Rejects malformed scheme", async () => {
    const req = new Request("http://localhost", {
      headers: { authorization: "Basic token123" }
    });
    await assert.rejects(
      authenticateRequest(req),
      (err: unknown) => err instanceof AuthenticationError && err.message.includes("Malformed Authorization header")
    );
  });

  await t.test("Rejects empty token", async () => {
    const req = new Request("http://localhost", {
      headers: { authorization: "Bearer" }
    });
    await assert.rejects(
      authenticateRequest(req),
      (err: unknown) => err instanceof AuthenticationError && err.message.includes("Malformed Authorization header")
    );
  });

  await t.test("Rejects invalid/expired token", async () => {
    const req = new Request("http://localhost", {
      headers: { authorization: "Bearer invalid_token" }
    });
    
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const mockVerify = mock.fn((_token: string) => Promise.reject(new Error("Invalid or expired ID token.")));
    
    await assert.rejects(
      authenticateRequest(req, mockVerify),
      (err: unknown) => err instanceof AuthenticationError && err.message === "Invalid or expired ID token."
    );
  });

  await t.test("Accepts valid token", async () => {
    const req = new Request("http://localhost", {
      headers: { authorization: "Bearer valid_token" }
    });
    
    const mockUser = { uid: "user123", email: "test@example.com" };
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const mockVerify = mock.fn((_token: string) => Promise.resolve(mockUser));
    
    const user = await authenticateRequest(req, mockVerify);
    
    assert.deepEqual(user, mockUser);
    assert.equal(mockVerify.mock.calls.length, 1);
    assert.equal(mockVerify.mock.calls[0].arguments[0], "valid_token");
  });
});
