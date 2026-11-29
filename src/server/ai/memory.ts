import "server-only";
import { randomUUID } from "node:crypto";
import type { Firestore } from "firebase-admin/firestore";
import { sanitizeUntrustedText } from "./prompt";

export const MAX_CONVERSATIONS_LIST = 20;
export const MAX_RECENT_MESSAGES_FOR_PROMPT = 10;
export const MAX_MESSAGES_PER_CONVERSATION = 50;
export const MAX_MEMORY_SUMMARY_CHARS = 500;
export const MAX_CONVERSATION_TITLE_CHARS = 80;

export type AiConversationRole = "user" | "assistant";

export interface StoredAiMessage {
  id: string;
  uid: string;
  role: AiConversationRole;
  content: string;
  createdAt: string;
  mode?: "ai" | "degraded";
  groundedEventIds?: string[];
}

export interface StoredAiConversationSummary {
  id: string;
  uid: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messageCount: number;
  totalMessageCount?: number;
}

export interface StoredAiMemoryProfile {
  uid: string;
  summary: string;
  preferredCategories: string[];
  recentEventIds: string[];
  updatedAt: string;
}

export class ConversationOwnershipError extends Error {
  constructor(
    readonly code: "NOT_FOUND" | "FORBIDDEN",
    message: string
  ) {
    super(message);
    this.name = "ConversationOwnershipError";
  }
}

/**
 * Removes email addresses and 7+ digit phone numbers so personal contact details
 * are never persisted in QueueFlow AI compact memory summaries.
 */
export function scrubSensitivePii(text: string): string {
  return text
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email-omitted]")
    .replace(/(?:\+?\d[\d\s().-]{6,}\d)/g, "[number-omitted]");
}

export function isValidConversationId(id: string): boolean {
  return /^[A-Za-z0-9_-]{4,64}$/.test(id);
}

function buildConversationTitle(firstMessage: string): string {
  const scrubbed = scrubSensitivePii(sanitizeUntrustedText(firstMessage, MAX_CONVERSATION_TITLE_CHARS));
  return scrubbed || "QueueFlow Chat";
}

export function buildUpdatedMemorySummary(params: {
  existing: StoredAiMemoryProfile | null;
  userMessage: string;
  groundedEvents: Array<{ id: string; title: string; category?: string }>;
  uid: string;
  nowIso: string;
}): StoredAiMemoryProfile {
  const prevCategories = params.existing?.preferredCategories ?? [];
  const nextCategories = Array.from(
    new Set([
      ...params.groundedEvents
        .map((e) => e.category)
        .filter((c): c is string => typeof c === "string" && c.trim().length > 0),
      ...prevCategories,
    ])
  ).slice(0, 4);

  const nextEventIds = Array.from(
    new Set([
      ...params.groundedEvents.map((e) => e.id),
      ...(params.existing?.recentEventIds ?? []),
    ])
  ).slice(0, 6);

  const eventNames = params.groundedEvents
    .slice(0, 3)
    .map((e) => sanitizeUntrustedText(e.title, 48))
    .filter(Boolean);

  const scrubbedQuestion = scrubSensitivePii(sanitizeUntrustedText(params.userMessage, 140));
  const parts: string[] = [];
  if (nextCategories.length > 0) {
    parts.push(`Categories of interest: ${nextCategories.join(", ")}.`);
  }
  if (eventNames.length > 0) {
    parts.push(`Recent events discussed: ${eventNames.join(", ")}.`);
  }
  if (scrubbedQuestion) {
    parts.push(`Latest topic: ${scrubbedQuestion}`);
  }

  let summary = parts.join(" ").trim();
  if (summary.length > MAX_MEMORY_SUMMARY_CHARS) {
    summary = `${summary.slice(0, MAX_MEMORY_SUMMARY_CHARS - 3)}...`;
  }

  return {
    uid: params.uid,
    summary,
    preferredCategories: nextCategories,
    recentEventIds: nextEventIds,
    updatedAt: params.nowIso,
  };
}

export async function loadConversationAndMemory(params: {
  db: Firestore;
  uid: string;
  conversationId?: string;
}): Promise<{
  memory: StoredAiMemoryProfile | null;
  recentMessages: StoredAiMessage[];
}> {
  const userRef = params.db.collection("users").doc(params.uid);
  const memorySnap = await userRef.collection("aiMemory").doc("profile").get();

  let memory: StoredAiMemoryProfile | null = null;
  if (memorySnap.exists) {
    const mData = memorySnap.data()!;
    if (mData.uid === params.uid) {
      memory = {
        uid: params.uid,
        summary: typeof mData.summary === "string" ? mData.summary : "",
        preferredCategories: Array.isArray(mData.preferredCategories)
          ? (mData.preferredCategories as string[])
          : [],
        recentEventIds: Array.isArray(mData.recentEventIds)
          ? (mData.recentEventIds as string[])
          : [],
        updatedAt: typeof mData.updatedAt === "string" ? mData.updatedAt : "",
      };
    }
  }

  if (!params.conversationId) {
    return { memory, recentMessages: [] };
  }

  const convRef = userRef.collection("aiConversations").doc(params.conversationId);
  const convSnap = await convRef.get();
  if (!convSnap.exists) {
    throw new ConversationOwnershipError("NOT_FOUND", "Conversation not found.");
  }
  const convData = convSnap.data()!;
  if (convData.uid !== params.uid) {
    throw new ConversationOwnershipError("FORBIDDEN", "Access to this conversation is denied.");
  }

  const msgsSnap = await convRef
    .collection("messages")
    .orderBy("createdAt", "desc")
    .limit(MAX_RECENT_MESSAGES_FOR_PROMPT)
    .get();

  const recentMessages: StoredAiMessage[] = msgsSnap.docs
    .map((doc) => {
      const d = doc.data();
      if (d.uid !== params.uid) return null;
      const role: AiConversationRole = d.role === "assistant" ? "assistant" : "user";
      return {
        id: doc.id,
        uid: params.uid,
        role,
        content: typeof d.content === "string" ? d.content : "",
        createdAt: typeof d.createdAt === "string" ? d.createdAt : "",
        mode: d.mode === "ai" || d.mode === "degraded" ? d.mode : undefined,
        groundedEventIds: Array.isArray(d.groundedEventIds)
          ? (d.groundedEventIds as string[])
          : undefined,
      } as StoredAiMessage;
    })
    .filter((m): m is StoredAiMessage => m !== null)
    .reverse();

  return { memory, recentMessages };
}

export async function saveConversationTurn(params: {
  db: Firestore;
  uid: string;
  conversationId?: string;
  userMessage: string;
  assistantReply: string;
  mode: "ai" | "degraded";
  groundedEvents: Array<{ id: string; title: string; category?: string }>;
  existingMemory: StoredAiMemoryProfile | null;
}): Promise<{ conversationId: string; memory: StoredAiMemoryProfile }> {
  const userRef = params.db.collection("users").doc(params.uid);
  const nowMs = Date.now();
  const userNowIso = new Date(nowMs).toISOString();
  const assistantNowIso = new Date(nowMs + 1).toISOString();

  const conversationId = params.conversationId || `conv_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const convRef = userRef.collection("aiConversations").doc(conversationId);
  const convSnap = await convRef.get();

  let prevTotalCount = 0;
  let existingTitle = buildConversationTitle(params.userMessage);
  let createdAt = userNowIso;

  if (convSnap.exists) {
    const existing = convSnap.data()!;
    if (existing.uid !== params.uid) {
      throw new ConversationOwnershipError("FORBIDDEN", "Access to this conversation is denied.");
    }
    prevTotalCount =
      typeof existing.totalMessageCount === "number"
        ? existing.totalMessageCount
        : typeof existing.messageCount === "number"
        ? existing.messageCount
        : 0;
    if (typeof existing.title === "string" && existing.title.trim()) {
      existingTitle = existing.title;
    }
    if (typeof existing.createdAt === "string" && existing.createdAt) {
      createdAt = existing.createdAt;
    }
  } else if (params.conversationId) {
    throw new ConversationOwnershipError("NOT_FOUND", "Conversation not found.");
  }

  const totalMessageCount = prevTotalCount + 2;
  const retainedMessageCount = Math.min(MAX_MESSAGES_PER_CONVERSATION, totalMessageCount);
  const userMsgId = `msg_${nowMs}_u_${randomUUID().slice(0, 6)}`;
  const asstMsgId = `msg_${nowMs + 1}_a_${randomUUID().slice(0, 6)}`;

  const batch = params.db.batch();
  batch.set(convRef, {
    uid: params.uid,
    title: existingTitle,
    createdAt,
    updatedAt: assistantNowIso,
    messageCount: retainedMessageCount,
    totalMessageCount,
  });

  batch.set(convRef.collection("messages").doc(userMsgId), {
    uid: params.uid,
    role: "user",
    content: params.userMessage,
    createdAt: userNowIso,
  });

  batch.set(convRef.collection("messages").doc(asstMsgId), {
    uid: params.uid,
    role: "assistant",
    content: params.assistantReply,
    createdAt: assistantNowIso,
    mode: params.mode,
    groundedEventIds: params.groundedEvents.map((e) => e.id),
  });

  const updatedMemory = buildUpdatedMemorySummary({
    existing: params.existingMemory,
    userMessage: params.userMessage,
    groundedEvents: params.groundedEvents,
    uid: params.uid,
    nowIso: assistantNowIso,
  });

  batch.set(userRef.collection("aiMemory").doc("profile"), updatedMemory);
  await batch.commit();

  // Trim oldest messages beyond MAX_MESSAGES_PER_CONVERSATION so stored docs === retainedMessageCount
  if (totalMessageCount > MAX_MESSAGES_PER_CONVERSATION) {
    const msgsAfterInsert = await convRef
      .collection("messages")
      .orderBy("createdAt", "asc")
      .get();
    const excess = msgsAfterInsert.docs.length - MAX_MESSAGES_PER_CONVERSATION;
    if (excess > 0) {
      const cleanupBatch = params.db.batch();
      msgsAfterInsert.docs.slice(0, excess).forEach((doc) => cleanupBatch.delete(doc.ref));
      await cleanupBatch.commit();
    }
  }

  return { conversationId, memory: updatedMemory };
}

export async function listUserConversations(params: {
  db: Firestore;
  uid: string;
}): Promise<{
  conversations: StoredAiConversationSummary[];
  memory: StoredAiMemoryProfile | null;
}> {
  const userRef = params.db.collection("users").doc(params.uid);
  const [convSnap, memSnap] = await Promise.all([
    userRef
      .collection("aiConversations")
      .orderBy("updatedAt", "desc")
      .limit(MAX_CONVERSATIONS_LIST)
      .get(),
    userRef.collection("aiMemory").doc("profile").get(),
  ]);

  const conversations: StoredAiConversationSummary[] = convSnap.docs
    .map((doc) => {
      const d = doc.data();
      if (d.uid !== params.uid) return null;
      return {
        id: doc.id,
        uid: params.uid,
        title: typeof d.title === "string" ? d.title : "QueueFlow Chat",
        createdAt: typeof d.createdAt === "string" ? d.createdAt : "",
        updatedAt: typeof d.updatedAt === "string" ? d.updatedAt : "",
        messageCount: typeof d.messageCount === "number" ? d.messageCount : 0,
        ...(typeof d.totalMessageCount === "number"
          ? { totalMessageCount: d.totalMessageCount }
          : {}),
      };
    })
    .filter((c): c is StoredAiConversationSummary => c !== null);

  let memory: StoredAiMemoryProfile | null = null;
  if (memSnap.exists && memSnap.data()?.uid === params.uid) {
    const m = memSnap.data()!;
    memory = {
      uid: params.uid,
      summary: typeof m.summary === "string" ? m.summary : "",
      preferredCategories: Array.isArray(m.preferredCategories)
        ? (m.preferredCategories as string[])
        : [],
      recentEventIds: Array.isArray(m.recentEventIds)
        ? (m.recentEventIds as string[])
        : [],
      updatedAt: typeof m.updatedAt === "string" ? m.updatedAt : "",
    };
  }

  return { conversations, memory };
}

export async function getUserConversation(params: {
  db: Firestore;
  uid: string;
  conversationId: string;
}): Promise<{
  conversation: StoredAiConversationSummary;
  messages: StoredAiMessage[];
}> {
  const convRef = params.db
    .collection("users")
    .doc(params.uid)
    .collection("aiConversations")
    .doc(params.conversationId);

  const convSnap = await convRef.get();
  if (!convSnap.exists) {
    throw new ConversationOwnershipError("NOT_FOUND", "Conversation not found.");
  }
  const d = convSnap.data()!;
  if (d.uid !== params.uid) {
    throw new ConversationOwnershipError("FORBIDDEN", "Access to this conversation is denied.");
  }

  const msgsSnap = await convRef
    .collection("messages")
    .orderBy("createdAt", "asc")
    .limit(MAX_MESSAGES_PER_CONVERSATION)
    .get();

  const messages: StoredAiMessage[] = msgsSnap.docs
    .map((mDoc) => {
      const m = mDoc.data();
      if (m.uid !== params.uid) return null;
      return {
        id: mDoc.id,
        uid: params.uid,
        role: m.role === "assistant" ? ("assistant" as const) : ("user" as const),
        content: typeof m.content === "string" ? m.content : "",
        createdAt: typeof m.createdAt === "string" ? m.createdAt : "",
        mode: m.mode === "ai" || m.mode === "degraded" ? m.mode : undefined,
        groundedEventIds: Array.isArray(m.groundedEventIds)
          ? (m.groundedEventIds as string[])
          : undefined,
      } as StoredAiMessage;
    })
    .filter((m): m is StoredAiMessage => m !== null);

  return {
    conversation: {
      id: convSnap.id,
      uid: params.uid,
      title: typeof d.title === "string" ? d.title : "QueueFlow Chat",
      createdAt: typeof d.createdAt === "string" ? d.createdAt : "",
      updatedAt: typeof d.updatedAt === "string" ? d.updatedAt : "",
      messageCount: typeof d.messageCount === "number" ? d.messageCount : messages.length,
      ...(typeof d.totalMessageCount === "number"
        ? { totalMessageCount: d.totalMessageCount }
        : {}),
    },
    messages,
  };
}

export async function deleteUserConversation(params: {
  db: Firestore;
  uid: string;
  conversationId: string;
}): Promise<void> {
  const convRef = params.db
    .collection("users")
    .doc(params.uid)
    .collection("aiConversations")
    .doc(params.conversationId);

  const convSnap = await convRef.get();
  if (!convSnap.exists) {
    throw new ConversationOwnershipError("NOT_FOUND", "Conversation not found.");
  }
  if (convSnap.data()?.uid !== params.uid) {
    throw new ConversationOwnershipError("FORBIDDEN", "Access to this conversation is denied.");
  }

  const msgsSnap = await convRef.collection("messages").get();
  const batch = params.db.batch();
  msgsSnap.docs.forEach((doc) => batch.delete(doc.ref));
  batch.delete(convRef);
  await batch.commit();
}

export async function clearUserAiMemory(params: {
  db: Firestore;
  uid: string;
}): Promise<void> {
  const memRef = params.db
    .collection("users")
    .doc(params.uid)
    .collection("aiMemory")
    .doc("profile");
  const snap = await memRef.get();
  if (snap.exists && snap.data()?.uid !== params.uid) {
    throw new ConversationOwnershipError("FORBIDDEN", "Access to this memory profile is denied.");
  }
  await memRef.delete();
}

