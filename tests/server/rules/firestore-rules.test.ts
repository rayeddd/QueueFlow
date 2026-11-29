import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";

const RULES_PATH = path.resolve(__dirname, "../../../firestore.rules");

/**
 * Structural security-rule verification for AUD-03 (comment update hardening).
 * NOTE: Live Firestore Rules Emulator execution requires Java + Firebase Emulator Suite
 * (unavailable in this local environment), so this suite enforces exact structural/CEL
 * invariants directly on firestore.rules without claiming emulator execution.
 */
describe("AUD-03: Firestore Security Rules Comment Update Validation", () => {
  const rulesText = fs.readFileSync(RULES_PATH, "utf8");

  it("preserves public read, server-only create, and author/host delete on event comments", () => {
    const commentsMatch = rulesText.match(/match \/comments\/\{commentId\}\s*\{([\s\S]*?)\n\s*\}/);
    expect(commentsMatch).not.toBeNull();
    const block = commentsMatch![1];

    expect(block).toContain("allow read: if true;");
    expect(block).toContain("allow create: if false;");
    expect(block).toContain("allow delete: if isAuthenticated() && (");
    expect(block).toContain("request.auth.token.firebase.sign_in_provider != 'anonymous'");
    expect(block).toContain("isEventHost(eventId)");
  });

  it("enforces authenticated non-anonymous ownership and calls isValidCommentUpdate() on comment updates", () => {
    const commentsMatch = rulesText.match(/match \/comments\/\{commentId\}\s*\{([\s\S]*?)\n\s*\}/);
    expect(commentsMatch).not.toBeNull();
    const block = commentsMatch![1];

    expect(block).toContain("allow update: if isAuthenticated()");
    expect(block).toContain("request.auth.token.firebase.sign_in_provider != 'anonymous'");
    expect(block).toContain(
      "(resource.data.authorId == request.auth.uid || resource.data.userId == request.auth.uid)"
    );
    expect(block).toContain("&& isValidCommentUpdate();");

    // Confirm the permissive OR shortcut from pre-6.8.1 is completely removed
    expect(block).not.toMatch(/request\.resource\.data\.text\s*!=\s*null[\s\S]*?\|\|[\s\S]*?request\.resource\.data\.content\s*!=\s*null/);
  });

  it("validates text and content independently, enforces text == content parity when both exist, and restricts affectedKeys to ['text', 'content']", () => {
    expect(rulesText).toContain("function isValidCommentText(text)");
    expect(rulesText).toContain("text is string");
    expect(rulesText).toContain("text.trim().size() > 0");
    expect(rulesText).toContain("text.size() <= 500");

    expect(rulesText).toContain("function isValidCommentField(field, affected)");
    expect(rulesText).toContain(
      "(!(field in request.resource.data) && !affected.hasAny([field]))"
    );
    expect(rulesText).toContain(
      "(field in request.resource.data && isValidCommentText(request.resource.data[field]))"
    );

    expect(rulesText).toContain("function isValidCommentUpdate()");
    expect(rulesText).toContain("let affected = request.resource.data.diff(resource.data).affectedKeys();");
    expect(rulesText).toContain("let hasText = 'text' in request.resource.data;");
    expect(rulesText).toContain("let hasContent = 'content' in request.resource.data;");
    expect(rulesText).toContain("affected.hasOnly(['text', 'content'])");
    expect(rulesText).toContain("affected.hasAny(['text', 'content'])");
    expect(rulesText).toContain("(hasText || hasContent)");
    expect(rulesText).toContain("&& isValidCommentField('text', affected)");
    expect(rulesText).toContain("&& isValidCommentField('content', affected)");
    expect(rulesText).toContain(
      "&& (!hasText || !hasContent || request.resource.data.text == request.resource.data.content);"
    );
  });

  describe("AUD-20 structural CEL evaluation against comment update scenarios (static invariant check, not emulator runtime)", () => {
    /**
     * Exact JS translation of the CEL logic inside firestore.rules for structural scenario verification.
     * Note: This tests our rule expression semantics deterministically in Node without claiming
     * Firebase Emulator runtime execution (Java + @firebase/rules-unit-testing unavailable locally).
     */
    function extractRuleHelpersFromSource() {
      const updateFn = rulesText.match(/function isValidCommentUpdate\(\)\s*\{([\s\S]*?)\}/);
      expect(updateFn).not.toBeNull();
      const body = updateFn![1];
      return body;
    }

    function evaluateTranslatedCommentUpdate(
      existingDoc: Record<string, unknown>,
      incomingDoc: Record<string, unknown>,
      auth: { uid: string; provider: string } | null
    ): boolean {
      // Ensure rulesText still matches the exact clauses modeled below
      const body = extractRuleHelpersFromSource();
      expect(body).toContain("(!hasText || !hasContent || request.resource.data.text == request.resource.data.content)");

      if (!auth || auth.provider === "anonymous") return false;
      if (existingDoc.authorId !== auth.uid && existingDoc.userId !== auth.uid) return false;

      const allKeys = new Set([...Object.keys(existingDoc), ...Object.keys(incomingDoc)]);
      const affected: string[] = [];
      for (const k of allKeys) {
        const inExisting = Object.prototype.hasOwnProperty.call(existingDoc, k);
        const inIncoming = Object.prototype.hasOwnProperty.call(incomingDoc, k);
        if (inExisting !== inIncoming || existingDoc[k] !== incomingDoc[k]) {
          affected.push(k);
        }
      }

      if (!affected.every((k) => k === "text" || k === "content")) return false;
      if (!affected.some((k) => k === "text" || k === "content")) return false;

      const hasText = Object.prototype.hasOwnProperty.call(incomingDoc, "text");
      const hasContent = Object.prototype.hasOwnProperty.call(incomingDoc, "content");
      if (!hasText && !hasContent) return false;

      const isValidText = (val: unknown): boolean =>
        typeof val === "string" && val.trim().length > 0 && val.length <= 500;

      const isValidField = (field: "text" | "content"): boolean => {
        const present = Object.prototype.hasOwnProperty.call(incomingDoc, field);
        const wasAffected = affected.includes(field);
        return (!present && !wasAffected) || (present && isValidText(incomingDoc[field]));
      };

      if (!isValidField("text") || !isValidField("content")) return false;
      if (hasText && hasContent && incomingDoc.text !== incomingDoc.content) return false;

      return true;
    }

    const baseComment = {
      eventId: "evt_1",
      userId: "user_author",
      authorId: "user_author",
      authorDisplayName: "Alice",
      text: "Original comment",
      content: "Original comment",
      createdAt: "2026-01-01T00:00:00Z",
    };
    const authorAuth = { uid: "user_author", provider: "password" };

    it("allows valid dual-field update with identical text and content by owner", () => {
      const updated = { ...baseComment, text: "Updated body", content: "Updated body" };
      expect(evaluateTranslatedCommentUpdate(baseComment, updated, authorAuth)).toBe(true);
    });

    it("rejects mismatched text and content values", () => {
      const mismatched = { ...baseComment, text: "Body A", content: "Body B" };
      expect(evaluateTranslatedCommentUpdate(baseComment, mismatched, authorAuth)).toBe(false);
    });

    it("rejects partial update mutating only text when document also has content", () => {
      const partialTextOnly = { ...baseComment, text: "Updated text only" };
      expect(evaluateTranslatedCommentUpdate(baseComment, partialTextOnly, authorAuth)).toBe(false);
    });

    it("rejects partial update mutating only content when document also has text", () => {
      const partialContentOnly = { ...baseComment, content: "Updated content only" };
      expect(evaluateTranslatedCommentUpdate(baseComment, partialContentOnly, authorAuth)).toBe(false);
    });

    it("rejects invalid types, null, empty, whitespace-only, oversized (>500), and deleted fields", () => {
      const badPayloads = [
        { ...baseComment, text: 123, content: 123 },
        { ...baseComment, text: null, content: null },
        { ...baseComment, text: "", content: "" },
        { ...baseComment, text: "   \t\n ", content: "   \t\n " },
        { ...baseComment, text: "x".repeat(501), content: "x".repeat(501) },
        (() => {
          const copy: Record<string, unknown> = { ...baseComment, content: "New only" };
          delete copy.text;
          return copy;
        })(),
      ];

      for (const payload of badPayloads) {
        expect(evaluateTranslatedCommentUpdate(baseComment, payload, authorAuth)).toBe(false);
      }
    });

    it("rejects immutable field modification and unauthorized / anonymous / non-owner updates", () => {
      const tamperedAuthor = { ...baseComment, text: "Ok", content: "Ok", authorId: "attacker" };
      expect(evaluateTranslatedCommentUpdate(baseComment, tamperedAuthor, authorAuth)).toBe(false);

      const tamperedCreatedAt = { ...baseComment, text: "Ok", content: "Ok", createdAt: "1999-01-01" };
      expect(evaluateTranslatedCommentUpdate(baseComment, tamperedCreatedAt, authorAuth)).toBe(false);

      const validUpdate = { ...baseComment, text: "Edited", content: "Edited" };
      expect(evaluateTranslatedCommentUpdate(baseComment, validUpdate, null)).toBe(false);
      expect(
        evaluateTranslatedCommentUpdate(baseComment, validUpdate, { uid: "user_author", provider: "anonymous" })
      ).toBe(false);
      expect(
        evaluateTranslatedCommentUpdate(baseComment, validUpdate, { uid: "other_user", provider: "password" })
      ).toBe(false);
    });
  });

  describe("R3-A: AI Conversations & Memory Server-Only Rules", () => {
    it("denies all direct client SDK reads and writes to aiConversations, nested messages, and aiMemory", () => {
      const usersBlockMatch = rulesText.match(/match \/users\/\{userId\}\s*\{([\s\S]*?)\n\s*\}\s*\n\s*\/\/ --- USERNAMES/);
      expect(usersBlockMatch).not.toBeNull();
      const usersBlock = usersBlockMatch![1];

      expect(usersBlock).toContain("match /aiConversations/{conversationId}");
      expect(usersBlock).toContain("match /messages/{messageId}");
      expect(usersBlock).toContain("match /aiMemory/{memoryDocId}");

      const convMatch = usersBlock.match(/match \/aiConversations\/\{conversationId\}\s*\{([\s\S]*?)match \/messages\/\{messageId\}\s*\{([\s\S]*?)\}/);
      expect(convMatch).not.toBeNull();
      expect(convMatch![1]).toContain("allow read, write: if false;");
      expect(convMatch![2]).toContain("allow read, write: if false;");

      const memMatch = usersBlock.match(/match \/aiMemory\/\{memoryDocId\}\s*\{([\s\S]*?)\}/);
      expect(memMatch).not.toBeNull();
      expect(memMatch![1]).toContain("allow read, write: if false;");
    });
  });

  describe("R3-B: Event Telemetry Server-Only Rules", () => {
    it("denies all direct client SDK reads and writes to events/{eventId}/telemetry/{telemetryId}", () => {
      const telemetryMatch = rulesText.match(/match \/telemetry\/\{telemetryId\}\s*\{([\s\S]*?)\}/);
      expect(telemetryMatch).not.toBeNull();
      expect(telemetryMatch![1]).toContain("allow read, write: if false;");
    });
  });
});

