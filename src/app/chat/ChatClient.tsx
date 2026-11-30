"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ChevronLeft,
  Sparkles,
  Send,
  Bot,
  User,
  Compass,
  Loader2,
  AlertTriangle,
  RefreshCw,
  Trash2,
  Plus,
  History,
  Info,
  ExternalLink,
  Eraser,
} from "lucide-react";
import { QueueFlowLogo } from "@/components/brand/QueueFlowLogo";
import { useAuth } from "@/lib/auth/AuthContext";

interface GroundedEventRef {
  id: string;
  title: string;
  category: string;
  supportedModes: string[];
  placeName?: string;
  waitingCount?: number;
  baselineWaitMins?: number | null;
}

interface ChatMessage {
  id: string;
  sender: "user" | "assistant";
  text: string;
  timestamp: string;
  mode?: "ai" | "degraded";
  truncated?: boolean;
  groundedEvents?: GroundedEventRef[];
}

interface ConversationSummary {
  id: string;
  title: string;
  updatedAt: string;
  messageCount: number;
}

const SUGGESTED_PROMPTS = [
  "What queues are active right now?",
  "Check my active tickets and estimated wait time",
  "How do I book an appointment on QueueFlow?",
];

const DEFAULT_DISCLAIMER =
  "AI-generated guidance based on QueueFlow records. Verify live queue positions and slot availability directly on event pages.";

export default function ChatClient() {
  const searchParams = useSearchParams();
  const initialQuery = (searchParams.get("q") || "").trim();
  const { user, loading: authLoading, ensureAnonymousUser } = useAuth();
  const currentUid = user?.uid ?? null;
  const [trackedUid, setTrackedUid] = useState<string | null>(currentUid);

  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [memorySummary, setMemorySummary] = useState<string | null>(null);
  const [showHistoryDrawer, setShowHistoryDrawer] = useState(false);

  const [sending, setSending] = useState(false);
  const [loadingConversations, setLoadingConversations] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [rateLimitBanner, setRateLimitBanner] = useState<string | null>(null);
  const [disclaimer, setDisclaimer] = useState(DEFAULT_DISCLAIMER);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);

  if (trackedUid !== currentUid) {
    const prevUid = trackedUid;
    setTrackedUid(currentUid);
    // Reset thread UI on real UID change or sign-out, not when null -> initial anonymous session initializes.
    if (prevUid !== null) {
      setConversationId(null);
      setMessages([]);
      setConversations([]);
      setMemorySummary(null);
      setErrorBanner(null);
      setRateLimitBanner(null);
      setLastFailedPrompt(null);
    }
  }

  const isMountedRef = useRef(true);
  const sendingRef = useRef(false);
  const activeUidRef = useRef<string | null>(currentUid);
  const prevEffectUidRef = useRef<string | null>(currentUid);
  const autoSubmittedQueryRef = useRef<string | null>(null);
  const activeAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      activeAbortRef.current?.abort();
    };
  }, []);

  const getBearerHeaders = useCallback(async (targetUser = user): Promise<Record<string, string>> => {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (targetUser && typeof targetUser.getIdToken === "function") {
      try {
        const token = await targetUser.getIdToken();
        if (token) headers["Authorization"] = `Bearer ${token}`;
      } catch {
        // Handled by caller fallback / auth error handling
      }
    }
    return headers;
  }, [user]);

  const loadConversationsList = useCallback(async () => {
    if (!currentUid || !user || typeof user.getIdToken !== "function") {
      return;
    }

    try {
      const headers = await getBearerHeaders();
      if (!headers["Authorization"] || !isMountedRef.current || activeUidRef.current !== currentUid) {
        return;
      }
      setLoadingConversations(true);
      const res = await fetch("/api/ai/conversations", { headers });
      if (!res.ok || !isMountedRef.current || activeUidRef.current !== currentUid) return;
      const data = (await res.json()) as {
        conversations?: ConversationSummary[];
        memory?: { summary?: string } | null;
      };
      setConversations(Array.isArray(data.conversations) ? data.conversations : []);
      setMemorySummary(data.memory?.summary || null);
    } catch {
      // Nonfatal background list refresh
    } finally {
      if (isMountedRef.current && activeUidRef.current === currentUid) {
        setLoadingConversations(false);
      }
    }
  }, [currentUid, user, getBearerHeaders]);

  // Synchronize external refs and reload persisted conversations when active Firebase UID changes
  useEffect(() => {
    const prevUid = prevEffectUidRef.current;
    prevEffectUidRef.current = currentUid;
    activeUidRef.current = currentUid;
    if (prevUid !== null && prevUid !== currentUid) {
      activeAbortRef.current?.abort();
    }
    if (!authLoading && currentUid) {
      let cancelled = false;
      void Promise.resolve().then(() => {
        if (!cancelled) {
          void loadConversationsList();
        }
      });
      return () => {
        cancelled = true;
      };
    }
  }, [currentUid, authLoading, loadConversationsList]);

  const submitPrompt = useCallback(
    async (rawText: string) => {
      const trimmed = rawText.trim();
      if (!trimmed || sendingRef.current) return;

      let expectedUid = currentUid;
      sendingRef.current = true;
      setSending(true);
      setErrorBanner(null);
      setRateLimitBanner(null);
      setLastFailedPrompt(null);

      const now = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      const userMsg: ChatMessage = {
        id: `msg-user-${Date.now()}`,
        sender: "user",
        text: trimmed,
        timestamp: now,
      };
      setMessages((prev) => [...prev, userMsg]);
      setInput("");

      activeAbortRef.current?.abort();
      const controller = new AbortController();
      activeAbortRef.current = controller;

      try {
        let headers = await getBearerHeaders();
        if (!headers["Authorization"] && !user && typeof ensureAnonymousUser === "function") {
          const anonUser = await ensureAnonymousUser();
          if (anonUser) {
            expectedUid = anonUser.uid;
            activeUidRef.current = anonUser.uid;
            headers = await getBearerHeaders(anonUser);
          }
        }
        if (!headers["Authorization"]) {
          setErrorBanner("Unable to establish a Firebase session. Please try again.");
          setLastFailedPrompt(trimmed);
          return;
        }

        const res = await fetch("/api/ai/chat", {
          method: "POST",
          headers,
          body: JSON.stringify({
            message: trimmed,
            ...(conversationId ? { conversationId } : {}),
          }),
          signal: controller.signal,
        });

        const payload = (await res.json()) as {
          reply?: string;
          fallbackSummary?: string;
          disclaimer?: string;
          mode?: "ai" | "degraded";
          truncated?: boolean;
          conversationId?: string;
          memorySummary?: string;
          groundedEvents?: GroundedEventRef[];
          error?: string;
          retryAfterSeconds?: number;
        };

        if (!isMountedRef.current || controller.signal.aborted || activeUidRef.current !== expectedUid) {
          return;
        }

        if (payload.disclaimer) setDisclaimer(payload.disclaimer);

        if (res.status === 429) {
          setRateLimitBanner(
            payload.error ||
              `Rate limit reached. Please wait ${payload.retryAfterSeconds ?? 30}s before sending another message.`
          );
          setLastFailedPrompt(trimmed);
          return;
        }

        if (res.status === 503 && payload.mode === "degraded") {
          setErrorBanner(payload.error || "QueueFlow AI service is temporarily unavailable.");
          setMessages((prev) => [
            ...prev,
            {
              id: `msg-degraded-${Date.now()}`,
              sender: "assistant",
              text: payload.fallbackSummary || "Live QueueFlow data is available on Explore and Event pages.",
              timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
              mode: "degraded",
              groundedEvents: Array.isArray(payload.groundedEvents) ? payload.groundedEvents : [],
            },
          ]);
          return;
        }

        if (!res.ok || !payload.reply) {
          setErrorBanner(payload.error || "Unable to get a response right now. Please try again.");
          setLastFailedPrompt(trimmed);
          return;
        }

        if (payload.conversationId) {
          setConversationId(payload.conversationId);
        }
        if (typeof payload.memorySummary === "string") {
          setMemorySummary(payload.memorySummary);
        }

        setMessages((prev) => [
          ...prev,
          {
            id: `msg-asst-${Date.now()}`,
            sender: "assistant",
            text: payload.reply!,
            timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            mode: "ai",
            truncated: Boolean(payload.truncated),
            groundedEvents: Array.isArray(payload.groundedEvents) ? payload.groundedEvents : [],
          },
        ]);

        if (expectedUid) {
          void loadConversationsList();
        }
      } catch (err: unknown) {
        if (!isMountedRef.current || controller.signal.aborted || activeUidRef.current !== expectedUid) {
          return;
        }
        setErrorBanner(
          err instanceof Error && err.message ? err.message : "Network error contacting QueueFlow AI."
        );
        setLastFailedPrompt(trimmed);
      } finally {
        sendingRef.current = false;
        if (isMountedRef.current) {
          setSending(false);
        }
      }
    },
    [currentUid, user, conversationId, ensureAnonymousUser, getBearerHeaders, loadConversationsList]
  );

  // Auto-submit `?q=` query once auth initialization settles
  useEffect(() => {
    if (
      !authLoading &&
      initialQuery &&
      autoSubmittedQueryRef.current !== initialQuery &&
      !sendingRef.current
    ) {
      autoSubmittedQueryRef.current = initialQuery;
      void submitPrompt(initialQuery);
    }
  }, [authLoading, initialQuery, submitPrompt]);

  const handleLoadConversation = async (targetId: string) => {
    if (!currentUid) return;
    setErrorBanner(null);
    setRateLimitBanner(null);
    try {
      const headers = await getBearerHeaders();
      const res = await fetch(
        `/api/ai/conversations?conversationId=${encodeURIComponent(targetId)}`,
        { headers }
      );
      if (!res.ok) throw new Error("Could not load conversation.");
      const data = (await res.json()) as {
        conversation: { id: string };
        messages: Array<{
          id: string;
          role: "user" | "assistant";
          content: string;
          createdAt: string;
          mode?: "ai" | "degraded";
        }>;
      };
      if (!isMountedRef.current || activeUidRef.current !== currentUid) return;
      setConversationId(data.conversation.id);
      setMessages(
        (data.messages || []).map((m) => ({
          id: m.id,
          sender: m.role,
          text: m.content,
          mode: m.mode,
          timestamp: m.createdAt
            ? new Date(m.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
            : "",
        }))
      );
      setShowHistoryDrawer(false);
    } catch (err: unknown) {
      setErrorBanner(err instanceof Error ? err.message : "Failed to load conversation.");
    }
  };

  const handleDeleteConversation = async (targetId: string) => {
    if (!currentUid) return;
    try {
      const headers = await getBearerHeaders();
      const res = await fetch(
        `/api/ai/conversations?conversationId=${encodeURIComponent(targetId)}`,
        { method: "DELETE", headers }
      );
      if (!res.ok) throw new Error("Failed to delete conversation.");
      if (!isMountedRef.current) return;
      setConversations((prev) => prev.filter((c) => c.id !== targetId));
      if (conversationId === targetId) {
        setConversationId(null);
        setMessages([]);
      }
    } catch (err: unknown) {
      setErrorBanner(err instanceof Error ? err.message : "Unable to delete conversation.");
    }
  };

  const handleClearMemory = async () => {
    if (!currentUid) return;
    try {
      const headers = await getBearerHeaders();
      const res = await fetch("/api/ai/conversations?scope=memory", {
        method: "DELETE",
        headers,
      });
      if (!res.ok) throw new Error("Failed to clear AI memory.");
      if (!isMountedRef.current) return;
      setMemorySummary(null);
    } catch (err: unknown) {
      setErrorBanner(err instanceof Error ? err.message : "Unable to clear memory.");
    }
  };

  const handleNewChat = () => {
    activeAbortRef.current?.abort();
    setConversationId(null);
    setMessages([]);
    setErrorBanner(null);
    setRateLimitBanner(null);
    setLastFailedPrompt(null);
    setShowHistoryDrawer(false);
  };

  return (
    <div className="flex flex-col min-h-screen bg-[#0B0A1A] text-slate-100 selection:bg-cyan-500/30 selection:text-cyan-200">
      {/* Ambient lighting */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
        <div className="absolute -top-40 left-1/2 -translate-x-1/2 w-[600px] h-[400px] bg-cyan-500/10 rounded-full blur-[140px]" />
        <div className="absolute top-1/2 -left-40 w-[400px] h-[400px] bg-indigo-600/10 rounded-full blur-[140px]" />
      </div>

      {/* Header */}
      <header className="relative z-10 w-full border-b border-white/5 bg-[#131127]/80 backdrop-blur-md sticky top-0">
        <div className="max-w-2xl mx-auto px-4 h-14 sm:h-16 flex items-center justify-between gap-2">
          <Link
            href="/"
            className="flex items-center gap-1.5 text-xs sm:text-sm font-medium text-slate-400 hover:text-white transition-colors group py-2 pr-2"
          >
            <ChevronLeft className="w-4 h-4 transition-transform group-hover:-translate-x-1 text-slate-400" />
            <span>Home</span>
          </Link>

          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-cyan-500/20 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="text-left">
              <h1 className="text-sm font-bold text-white flex items-center gap-1.5 leading-tight">
                QueueFlow AI
                <span className="text-[10px] font-semibold text-cyan-400/90 bg-cyan-500/10 px-1.5 py-0.2 rounded border border-cyan-500/20">
                  Read-Only
                </span>
              </h1>
              <p className="text-[10px] text-slate-400">Queues, Schedules &amp; Events</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {currentUid && (
              <button
                type="button"
                data-testid="toggle-history-btn"
                onClick={() => setShowHistoryDrawer((v) => !v)}
                aria-label="Conversation history and memory"
                className="min-h-[38px] px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-medium text-slate-200 flex items-center gap-1"
              >
                <History className="w-3.5 h-3.5 text-cyan-400" />
                <span className="hidden sm:inline">History</span>
              </button>
            )}
            <button
              type="button"
              data-testid="new-chat-btn"
              onClick={handleNewChat}
              aria-label="New conversation"
              className="min-h-[38px] px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-medium text-slate-200 flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5 text-cyan-400" />
              <span className="hidden sm:inline">New</span>
            </button>
            <QueueFlowLogo variant="icon" size="sm" />
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 flex-1 max-w-2xl mx-auto w-full px-4 py-5 flex flex-col gap-4 overflow-y-auto pb-36">
        {/* AI-vs-Authoritative-Data Disclaimer */}
        <div
          data-testid="ai-disclaimer"
          className="p-3 rounded-xl bg-[#131127]/80 border border-cyan-500/20 flex items-start gap-2.5 text-[11px] text-slate-300"
        >
          <Info className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
          <span>{disclaimer}</span>
        </div>

        {/* History & Memory Drawer */}
        {showHistoryDrawer && currentUid && (
          <section
            data-testid="ai-history-panel"
            className="p-4 rounded-2xl bg-[#131127] border border-white/10 space-y-3 shadow-xl"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                Saved Conversations ({conversations.length})
              </h2>
              {memorySummary && (
                <button
                  type="button"
                  data-testid="clear-ai-memory-btn"
                  onClick={() => void handleClearMemory()}
                  className="text-[11px] text-amber-300 hover:text-amber-200 inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-500/10 border border-amber-500/20"
                >
                  <Eraser className="w-3 h-3" />
                  <span>Clear Memory</span>
                </button>
              )}
            </div>

            {memorySummary && (
              <p
                data-testid="ai-memory-summary"
                className="text-[11px] text-slate-400 bg-[#0B0A1A]/70 p-2.5 rounded-lg border border-white/5"
              >
                Memory context: {memorySummary}
              </p>
            )}

            {loadingConversations ? (
              <p className="text-xs text-slate-400">Loading conversations...</p>
            ) : conversations.length === 0 ? (
              <p className="text-xs text-slate-400">No saved conversations yet.</p>
            ) : (
              <ul className="space-y-1.5">
                {conversations.map((conv) => (
                  <li
                    key={conv.id}
                    className={`flex items-center justify-between gap-2 p-2 rounded-xl border ${
                      conv.id === conversationId
                        ? "bg-cyan-500/10 border-cyan-500/30"
                        : "bg-[#0B0A1A]/60 border-white/5"
                    }`}
                  >
                    <button
                      type="button"
                      data-testid={`load-conv-${conv.id}`}
                      onClick={() => void handleLoadConversation(conv.id)}
                      className="flex-1 text-left min-w-0 text-xs text-white font-medium truncate"
                    >
                      {conv.title}
                    </button>
                    <button
                      type="button"
                      data-testid={`delete-conv-${conv.id}`}
                      aria-label={`Delete conversation ${conv.title}`}
                      onClick={() => void handleDeleteConversation(conv.id)}
                      className="p-1.5 rounded-lg text-rose-300 hover:bg-rose-500/15 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {/* Rate-limit or Error Banner */}
        {rateLimitBanner && (
          <div
            role="alert"
            data-testid="chat-rate-limit-banner"
            className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex items-center justify-between gap-2"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              <span>{rateLimitBanner}</span>
            </div>
            {lastFailedPrompt && (
              <button
                type="button"
                data-testid="chat-retry-btn"
                onClick={() => void submitPrompt(lastFailedPrompt)}
                className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-100 font-semibold flex items-center gap-1 shrink-0"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Retry</span>
              </button>
            )}
          </div>
        )}

        {errorBanner && (
          <div
            role="alert"
            data-testid="chat-error-banner"
            className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200 flex items-center justify-between gap-2"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{errorBanner}</span>
            </div>
            {lastFailedPrompt && (
              <button
                type="button"
                data-testid="chat-retry-btn"
                onClick={() => void submitPrompt(lastFailedPrompt)}
                className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-100 font-semibold flex items-center gap-1 shrink-0"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Retry</span>
              </button>
            )}
          </div>
        )}

        {/* Empty State */}
        {messages.length === 0 && !sending && (
          <div
            data-testid="chat-empty-state"
            className="p-6 rounded-2xl bg-[#131127]/60 border border-white/10 text-center space-y-4 my-2"
          >
            <div className="w-12 h-12 rounded-2xl bg-cyan-500/15 border border-cyan-500/25 flex items-center justify-center text-cyan-400 mx-auto">
              <Sparkles className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-bold text-white">Ask QueueFlow AI</h2>
              <p className="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
                Ask about active queues, wait times, appointment availability, your active tickets, or hosted events.
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              {SUGGESTED_PROMPTS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => void submitPrompt(q)}
                  className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-200 transition-colors"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Message List */}
        <div className="space-y-4" data-testid="chat-messages-list">
          {messages.map((msg) => (
            <div
              key={msg.id}
              data-testid={`chat-msg-${msg.sender}`}
              className={`flex gap-3 max-w-[90%] sm:max-w-[82%] ${
                msg.sender === "user" ? "ml-auto flex-row-reverse" : "mr-auto"
              }`}
            >
              <div
                className={`w-8 h-8 rounded-xl shrink-0 flex items-center justify-center text-xs font-bold ${
                  msg.sender === "user"
                    ? "bg-gradient-to-tr from-cyan-600 to-indigo-600 text-white"
                    : "bg-[#131127] border border-white/10 text-cyan-400"
                }`}
              >
                {msg.sender === "user" ? <User className="w-4 h-4" /> : <Bot className="w-4 h-4" />}
              </div>

              <div className="space-y-2 min-w-0">
                <div
                  className={`p-3.5 sm:p-4 rounded-2xl text-sm leading-relaxed ${
                    msg.sender === "user"
                      ? "bg-cyan-600/90 text-white rounded-tr-sm"
                      : msg.mode === "degraded"
                      ? "bg-amber-950/30 border border-amber-500/30 text-amber-100 rounded-tl-sm"
                      : "bg-[#131127]/90 border border-white/10 text-slate-200 rounded-tl-sm"
                  }`}
                >
                  {msg.mode === "degraded" && (
                    <span className="block text-[10px] font-bold uppercase tracking-wider text-amber-300 mb-1">
                      Live Catalog Fallback (AI Unavailable)
                    </span>
                  )}
                  <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                  {msg.truncated && (
                    <span
                      data-testid="chat-msg-truncated"
                      className="block mt-2 text-[11px] font-medium text-amber-300"
                    >
                      Response hit the output limit and may be incomplete — send a follow-up to continue.
                    </span>
                  )}
                  {msg.timestamp && (
                    <span
                      className={`block text-[10px] mt-1.5 font-mono ${
                        msg.sender === "user" ? "text-cyan-200/80 text-right" : "text-slate-400"
                      }`}
                    >
                      {msg.timestamp}
                    </span>
                  )}
                </div>

                {msg.groundedEvents && msg.groundedEvents.length > 0 && (
                  <div className="flex flex-wrap gap-1.5" data-testid="grounded-event-links">
                    {msg.groundedEvents.slice(0, 4).map((ev) => (
                      <Link
                        key={ev.id}
                        href={`/events/${ev.id}`}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#131127] hover:bg-white/10 border border-white/10 text-[11px] text-cyan-300 font-medium"
                      >
                        <span>{ev.title}</span>
                        {typeof ev.waitingCount === "number" && (
                          <span className="text-slate-400">({ev.waitingCount} waiting)</span>
                        )}
                        <ExternalLink className="w-3 h-3 text-slate-400" />
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}

          {sending && (
            <div
              data-testid="chat-loading-indicator"
              className="flex items-center gap-2 text-xs text-slate-400 pl-2"
            >
              <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
              <span>Checking live QueueFlow records...</span>
            </div>
          )}
        </div>

        <div className="pt-2 flex justify-center">
          <Link
            href="/"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-xs font-medium text-slate-300 hover:text-white transition-all"
          >
            <Compass className="w-3.5 h-3.5 text-cyan-400" />
            <span>Browse Active Queues on Home</span>
          </Link>
        </div>
      </main>

      {/* Input Footer */}
      <footer className="fixed bottom-0 left-0 right-0 z-30 bg-[#131127]/95 backdrop-blur-xl border-t border-white/10 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 px-4 shadow-2xl">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitPrompt(input);
          }}
          data-testid="chat-input-form"
          className="max-w-2xl mx-auto flex items-center gap-2"
        >
          <input
            type="text"
            data-testid="chat-message-input"
            value={input}
            disabled={sending}
            maxLength={500}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about queues, wait times, or appointments..."
            aria-label="Type message to AI assistant"
            className="flex-1 bg-[#0B0A1A] border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500/50 focus:ring-1 focus:ring-cyan-500/50 transition-all min-h-[44px] disabled:opacity-50"
          />
          <button
            type="submit"
            data-testid="chat-send-btn"
            disabled={sending || !input.trim()}
            aria-label="Send message"
            className="min-w-[44px] min-h-[44px] rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed text-white flex items-center justify-center transition-all shadow-md shadow-cyan-900/30 cursor-pointer"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </footer>
    </div>
  );
}
