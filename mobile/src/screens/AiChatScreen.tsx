import { useCallback, useEffect, useRef, useState, type FC } from 'react';
import {
  ChevronLeft,
  Sparkles,
  Send,
  Bot,
  User,
  Loader2,
  AlertTriangle,
  RefreshCw,
  Trash2,
  Plus,
  History,
  Info,
  ExternalLink,
  Eraser,
} from 'lucide-react';
import {
  sendAiChatMessage,
  fetchAiConversations,
  fetchAiConversationDetail,
  deleteAiConversation,
  clearAiMemory,
  type AiGroundedEventRef,
  type AiConversationSummary,
} from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useOptionalNavigation } from '../context/NavigationContext';

export interface MobileChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  timestamp: string;
  mode?: 'ai' | 'degraded';
  truncated?: boolean;
  groundedEvents?: AiGroundedEventRef[];
}

export interface AiChatScreenProps {
  initialQuery?: string;
}

const SUGGESTED_PROMPTS = [
  'What queues are active right now?',
  'Check my active tickets and estimated wait time',
  'How do I book an appointment on QueueFlow?',
];

const DEFAULT_DISCLAIMER =
  'AI-generated guidance based on QueueFlow records. Verify live queue positions and slot availability directly on event pages.';

export const AiChatScreen: FC<AiChatScreenProps> = ({ initialQuery }) => {
  const { user, loading: authLoading, ensureAnonymousUser } = useAuth();
  const nav = useOptionalNavigation();
  const currentUid = user?.uid ?? null;
  const [trackedUid, setTrackedUid] = useState<string | null>(currentUid);

  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<MobileChatMessage[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [conversations, setConversations] = useState<AiConversationSummary[]>([]);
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

  const loadConversationsList = useCallback(async () => {
    if (!currentUid) {
      return;
    }

    try {
      await Promise.resolve();
      if (!isMountedRef.current || activeUidRef.current !== currentUid) return;
      setLoadingConversations(true);
      const data = await fetchAiConversations();
      if (!isMountedRef.current || activeUidRef.current !== currentUid) return;
      setConversations(data.conversations);
      setMemorySummary(data.memory?.summary || null);
    } catch {
      // Background conversation list failures must stay non-fatal
    } finally {
      if (isMountedRef.current && activeUidRef.current === currentUid) {
        setLoadingConversations(false);
      }
    }
  }, [currentUid]);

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

      const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const userMsg: MobileChatMessage = {
        id: `m-user-${Date.now()}`,
        sender: 'user',
        text: trimmed,
        timestamp: now,
      };
      setMessages((prev) => [...prev, userMsg]);
      setInput('');

      activeAbortRef.current?.abort();
      const controller = new AbortController();
      activeAbortRef.current = controller;

      try {
        let authToken: string | undefined;
        if (user && typeof user.getIdToken === 'function') {
          try {
            authToken = (await user.getIdToken()) || undefined;
          } catch {
            // Fall through to ensureAnonymousUser / currentUser check
          }
        } else if (!user && typeof ensureAnonymousUser === 'function') {
          const anonUser = await ensureAnonymousUser();
          if (anonUser) {
            expectedUid = anonUser.uid;
            activeUidRef.current = anonUser.uid;
            authToken =
              typeof anonUser.getIdToken === 'function'
                ? (await anonUser.getIdToken()) || undefined
                : undefined;
          }
        }

        if (!expectedUid || !authToken) {
          setErrorBanner('Unable to establish a Firebase session. Please try again.');
          setLastFailedPrompt(trimmed);
          return;
        }

        const response = await sendAiChatMessage({
          message: trimmed,
          ...(conversationId ? { conversationId } : {}),
          authToken,
          signal: controller.signal,
        });

        if (!isMountedRef.current || controller.signal.aborted || activeUidRef.current !== expectedUid) {
          return;
        }

        if (response.disclaimer) setDisclaimer(response.disclaimer);

        if (response.mode === 'rate_limited') {
          setRateLimitBanner(
            response.error ||
              `Rate limit reached. Please wait ${response.retryAfterSeconds ?? 30}s before sending another message.`
          );
          setLastFailedPrompt(trimmed);
          return;
        }

        if (response.mode === 'degraded') {
          setErrorBanner(response.error || 'QueueFlow AI service is temporarily unavailable.');
          setMessages((prev) => [
            ...prev,
            {
              id: `m-degraded-${Date.now()}`,
              sender: 'assistant',
              text:
                response.fallbackSummary ||
                'Live QueueFlow data is available on Explore and Event pages.',
              timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              mode: 'degraded',
              groundedEvents: response.groundedEvents,
            },
          ]);
          return;
        }

        if (!response.ok || !response.reply) {
          setErrorBanner(
            response.error || 'Unable to get a response right now. Please try again.'
          );
          setLastFailedPrompt(trimmed);
          return;
        }

        if (response.conversationId) {
          setConversationId(response.conversationId);
        }
        if (typeof response.memorySummary === 'string') {
          setMemorySummary(response.memorySummary);
        }

        setMessages((prev) => [
          ...prev,
          {
            id: `m-asst-${Date.now()}`,
            sender: 'assistant',
            text: response.reply!,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            mode: 'ai',
            truncated: Boolean(response.truncated),
            groundedEvents: response.groundedEvents,
          },
        ]);

        if (expectedUid) {
          void loadConversationsList();
        }
      } catch (err: unknown) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        if (!isMountedRef.current || activeUidRef.current !== expectedUid) return;
        setErrorBanner(
          err instanceof Error
            ? err.message
            : 'Network error communicating with QueueFlow AI. Please check your connection.'
        );
        setLastFailedPrompt(trimmed);
      } finally {
        sendingRef.current = false;
        if (isMountedRef.current) {
          setSending(false);
        }
      }
    },
    [currentUid, user, conversationId, ensureAnonymousUser, loadConversationsList]
  );

  // Auto-submit optional initialQuery once Auth initializes
  useEffect(() => {
    const cleanQuery = (initialQuery || '').trim();
    if (
      !authLoading &&
      cleanQuery &&
      autoSubmittedQueryRef.current !== cleanQuery &&
      messages.length === 0
    ) {
      autoSubmittedQueryRef.current = cleanQuery;
      void submitPrompt(cleanQuery);
    }
  }, [authLoading, initialQuery, messages.length, submitPrompt]);

  const handleLoadConversation = async (id: string) => {
    try {
      setErrorBanner(null);
      const data = await fetchAiConversationDetail(id);
      if (!isMountedRef.current) return;
      setConversationId(id);
      setMessages(
        data.messages.map((m) => ({
          id: m.id,
          sender: m.role,
          text: m.content,
          timestamp: m.createdAt
            ? new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            : '',
          mode: 'ai',
          groundedEvents: m.groundedEvents,
        }))
      );
      setShowHistoryDrawer(false);
    } catch (err: unknown) {
      if (isMountedRef.current) {
        setErrorBanner(
          err instanceof Error ? err.message : 'Unable to load conversation.'
        );
      }
    }
  };

  const handleDeleteConversation = async (id: string) => {
    try {
      await deleteAiConversation(id);
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (conversationId === id) {
        setConversationId(null);
        setMessages([]);
      }
    } catch (err: unknown) {
      if (isMountedRef.current) {
        setErrorBanner(
          err instanceof Error ? err.message : 'Unable to delete conversation.'
        );
      }
    }
  };

  const handleClearMemory = async () => {
    try {
      await clearAiMemory();
      setMemorySummary(null);
    } catch (err: unknown) {
      if (isMountedRef.current) {
        setErrorBanner(
          err instanceof Error ? err.message : 'Unable to clear AI memory.'
        );
      }
    }
  };

  const handleNewChat = () => {
    setConversationId(null);
    setMessages([]);
    setErrorBanner(null);
    setRateLimitBanner(null);
    setLastFailedPrompt(null);
    setShowHistoryDrawer(false);
  };

  return (
    <div className="flex flex-col min-h-[calc(100vh-5rem)] pb-24">
      {/* Header */}
      <header className="flex items-center justify-between gap-2 pb-3 border-b border-white/10">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            data-testid="ai-chat-back-btn"
            onClick={() => nav?.goBack()}
            aria-label="Go back"
            className="min-w-[44px] min-h-[44px] -ml-2 flex items-center justify-center rounded-xl text-slate-300 hover:text-white hover:bg-white/5 transition-colors"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <div className="w-8 h-8 rounded-xl bg-cyan-500/20 border border-cyan-500/30 flex items-center justify-center text-cyan-400 shrink-0">
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm font-bold text-white flex items-center gap-1.5 leading-tight truncate">
              <span>QueueFlow AI</span>
              <span className="text-[10px] font-semibold text-cyan-300 bg-cyan-500/15 px-1.5 py-0.5 rounded border border-cyan-500/25 shrink-0">
                Read-Only
              </span>
            </h1>
            <p className="text-[11px] text-slate-400 truncate">Queues, schedules &amp; events</p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {currentUid && (
            <button
              type="button"
              data-testid="mobile-toggle-history-btn"
              onClick={() => setShowHistoryDrawer((v) => !v)}
              aria-label="Conversation history and memory"
              className="min-w-[44px] min-h-[44px] px-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-medium text-slate-200 flex items-center justify-center gap-1"
            >
              <History className="w-4 h-4 text-cyan-400" />
            </button>
          )}
          <button
            type="button"
            data-testid="mobile-new-chat-btn"
            onClick={handleNewChat}
            aria-label="New conversation"
            className="min-w-[44px] min-h-[44px] px-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-medium text-slate-200 flex items-center justify-center gap-1"
          >
            <Plus className="w-4 h-4 text-cyan-400" />
          </button>
        </div>
      </header>

      <div className="flex-1 flex flex-col gap-3 py-3">
        {/* AI Disclaimer */}
        <div
          data-testid="mobile-ai-disclaimer"
          className="flex items-start gap-2 px-3 py-2 rounded-xl bg-cyan-500/5 border border-cyan-500/20 text-[11px] text-slate-300 leading-snug"
        >
          <Info className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
          <span>{disclaimer}</span>
        </div>

        {/* Saved History & Memory Panel */}
        {showHistoryDrawer && currentUid && (
          <section
            data-testid="mobile-ai-history-panel"
            className="p-3.5 rounded-2xl bg-[#131127]/95 border border-white/10 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                Your QueueFlow AI History
              </h2>
              {memorySummary && (
                <button
                  type="button"
                  data-testid="mobile-clear-ai-memory-btn"
                  onClick={() => void handleClearMemory()}
                  className="min-h-[36px] px-2.5 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/20 text-[11px] font-medium text-rose-300 flex items-center gap-1"
                >
                  <Eraser className="w-3 h-3" />
                  <span>Clear Memory</span>
                </button>
              )}
            </div>

            {memorySummary && (
              <div
                data-testid="mobile-ai-memory-summary"
                className="p-2.5 rounded-xl bg-[#0B0A1A] border border-white/10 text-xs text-slate-300"
              >
                <span className="block text-[10px] font-semibold uppercase tracking-wider text-cyan-400 mb-0.5">
                  Remembered Context
                </span>
                {memorySummary}
              </div>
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
                        ? 'bg-cyan-500/10 border-cyan-500/30'
                        : 'bg-[#0B0A1A]/60 border-white/5'
                    }`}
                  >
                    <button
                      type="button"
                      data-testid={`mobile-load-conv-${conv.id}`}
                      onClick={() => void handleLoadConversation(conv.id)}
                      className="flex-1 min-h-[36px] text-left min-w-0 text-xs text-white font-medium truncate"
                    >
                      {conv.title}
                    </button>
                    <button
                      type="button"
                      data-testid={`mobile-delete-conv-${conv.id}`}
                      aria-label={`Delete conversation ${conv.title}`}
                      onClick={() => void handleDeleteConversation(conv.id)}
                      className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-rose-300 hover:bg-rose-500/15 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {/* Rate-Limit Banner */}
        {rateLimitBanner && (
          <div
            role="alert"
            data-testid="mobile-chat-rate-limit-banner"
            className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex items-center justify-between gap-2"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              <span>{rateLimitBanner}</span>
            </div>
            {lastFailedPrompt && (
              <button
                type="button"
                data-testid="mobile-chat-retry-btn"
                onClick={() => void submitPrompt(lastFailedPrompt)}
                className="min-h-[36px] px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-100 font-semibold flex items-center gap-1 shrink-0"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Retry</span>
              </button>
            )}
          </div>
        )}

        {/* Error Banner */}
        {errorBanner && (
          <div
            role="alert"
            data-testid="mobile-chat-error-banner"
            className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200 flex items-center justify-between gap-2"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{errorBanner}</span>
            </div>
            {lastFailedPrompt && (
              <button
                type="button"
                data-testid="mobile-chat-retry-btn"
                onClick={() => void submitPrompt(lastFailedPrompt)}
                className="min-h-[36px] px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-100 font-semibold flex items-center gap-1 shrink-0"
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
            data-testid="mobile-chat-empty-state"
            className="p-5 rounded-2xl bg-[#131127]/60 border border-white/10 text-center space-y-3 my-1"
          >
            <div className="w-11 h-11 rounded-2xl bg-cyan-500/15 border border-cyan-500/25 flex items-center justify-center text-cyan-400 mx-auto">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h2 className="text-sm font-bold text-white">Ask QueueFlow AI</h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                Ask about active queues, wait times, appointment availability, your tickets, or hosted events.
              </p>
            </div>
            <div className="flex flex-col gap-2">
              {SUGGESTED_PROMPTS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => void submitPrompt(q)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-200 text-left transition-colors"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Messages */}
        <div className="space-y-3.5" data-testid="mobile-chat-messages-list">
          {messages.map((msg) => (
            <div
              key={msg.id}
              data-testid={`mobile-chat-msg-${msg.sender}`}
              className={`flex gap-2.5 max-w-[92%] ${
                msg.sender === 'user' ? 'ml-auto flex-row-reverse' : 'mr-auto'
              }`}
            >
              <div
                className={`w-7 h-7 rounded-xl shrink-0 flex items-center justify-center text-xs font-bold ${
                  msg.sender === 'user'
                    ? 'bg-gradient-to-tr from-cyan-600 to-indigo-600 text-white'
                    : 'bg-[#131127] border border-white/10 text-cyan-400'
                }`}
              >
                {msg.sender === 'user' ? <User className="w-3.5 h-3.5" /> : <Bot className="w-3.5 h-3.5" />}
              </div>

              <div className="space-y-2 min-w-0">
                <div
                  className={`p-3 rounded-2xl text-xs sm:text-sm leading-relaxed ${
                    msg.sender === 'user'
                      ? 'bg-cyan-600/90 text-white rounded-tr-sm'
                      : msg.mode === 'degraded'
                      ? 'bg-amber-950/30 border border-amber-500/30 text-amber-100 rounded-tl-sm'
                      : 'bg-[#131127]/90 border border-white/10 text-slate-200 rounded-tl-sm'
                  }`}
                >
                  {msg.mode === 'degraded' && (
                    <span className="block text-[10px] font-bold uppercase tracking-wider text-amber-300 mb-1">
                      Live Catalog Fallback (AI Unavailable)
                    </span>
                  )}
                  <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                  {msg.truncated && (
                    <span
                      data-testid="mobile-chat-msg-truncated"
                      className="block mt-1.5 text-[11px] font-medium text-amber-300"
                    >
                      Response hit the output limit and may be incomplete — send a follow-up to continue.
                    </span>
                  )}
                  {msg.timestamp && (
                    <span
                      className={`block text-[10px] mt-1 font-mono ${
                        msg.sender === 'user' ? 'text-cyan-200/80 text-right' : 'text-slate-400'
                      }`}
                    >
                      {msg.timestamp}
                    </span>
                  )}
                </div>

                {msg.groundedEvents && msg.groundedEvents.length > 0 && (
                  <div
                    className="flex flex-wrap gap-1.5"
                    data-testid="mobile-grounded-event-links"
                  >
                    {msg.groundedEvents.slice(0, 4).map((ev) => (
                      <button
                        key={ev.id}
                        type="button"
                        data-testid={`mobile-grounded-event-${ev.id}`}
                        onClick={() => nav?.pushRoute({ name: 'event-detail', eventId: ev.id })}
                        className="min-h-[36px] inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#131127] hover:bg-white/10 border border-white/10 text-[11px] text-cyan-300 font-medium"
                      >
                        <span>{ev.title}</span>
                        {typeof ev.waitingCount === 'number' && (
                          <span className="text-slate-400">({ev.waitingCount} waiting)</span>
                        )}
                        <ExternalLink className="w-3 h-3 text-slate-400" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}

          {sending && (
            <div
              data-testid="mobile-chat-loading-indicator"
              className="flex items-center gap-2 text-xs text-slate-400 pl-2"
            >
              <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
              <span>Checking live QueueFlow records...</span>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Input Dock */}
      <div className="fixed bottom-0 left-0 right-0 z-30 bg-[#131127]/95 backdrop-blur-xl border-t border-white/10 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2.5 px-4">
        <form
          data-testid="mobile-chat-input-form"
          onSubmit={(e) => {
            e.preventDefault();
            void submitPrompt(input);
          }}
          className="max-w-md mx-auto flex items-center gap-2"
        >
          <input
            type="text"
            data-testid="mobile-chat-message-input"
            value={input}
            disabled={sending}
            maxLength={500}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about queues, wait times, or appointments..."
            aria-label="Type message to QueueFlow AI"
            className="flex-1 min-h-[44px] bg-[#0B0A1A] border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500/50 focus:ring-1 focus:ring-cyan-500/50 disabled:opacity-50"
          />
          <button
            type="submit"
            data-testid="mobile-chat-send-btn"
            disabled={sending || !input.trim()}
            aria-label="Send message"
            className="min-w-[44px] min-h-[44px] rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed text-white flex items-center justify-center transition-all"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
};
