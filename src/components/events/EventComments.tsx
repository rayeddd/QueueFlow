"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { MessageSquare, Send, AlertCircle, Loader2, Sparkles, User, ShieldCheck } from "lucide-react";
import { useAuth } from "@/lib/auth/AuthContext";
import { getFirebaseClient } from "@/lib/firebase/client";
import { collection, query, orderBy, onSnapshot, limit } from "firebase/firestore";
import { trpc } from "@/lib/trpc/client";

export interface EventComment {
  id: string;
  eventId: string;
  userId: string;
  authorId?: string;
  authorDisplayName: string;
  authorUsername?: string | null;
  content: string;
  text?: string;
  createdAt: string;
  isHost?: boolean;
}

export interface EventCommentsProps {
  eventId: string;
  eventTitle?: string;
  initialComments?: EventComment[];
}

function formatRelativeTime(dateStr: string): string {
  try {
    const d = new Date(dateStr);
    const now = new Date();
    const diffSec = Math.floor((now.getTime() - d.getTime()) / 1000);

    if (isNaN(diffSec) || diffSec < 10) return "Just now";
    if (diffSec < 60) return `${diffSec}s ago`;
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h ago`;
    const diffDays = Math.floor(diffHr / 24);
    if (diffDays < 7) return `${diffDays}d ago`;

    return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  } catch {
    return "Recently";
  }
}

export function EventComments({ eventId, eventTitle, initialComments }: EventCommentsProps) {
  const { user, isAnonymous, loading: authLoading } = useAuth();
  const [comments, setComments] = useState<EventComment[]>(initialComments || []);
  const [loading, setLoading] = useState(initialComments === undefined);
  const [listenerError, setListenerError] = useState<string | null>(null);

  // Composer state
  const [content, setContent] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const commentsEndRef = useRef<HTMLDivElement>(null);
  const isRegisteredUser = Boolean(user && !isAnonymous);

  // 1. Subscribe to real-time Firestore comments
  useEffect(() => {
    if (!eventId) return;

    let unsubscribe: (() => void) | undefined;

    async function setupListener() {
      if (initialComments === undefined) {
        setLoading(true);
      }
      setListenerError(null);

      try {
        const { firestore } = getFirebaseClient();
        const commentsCol = collection(firestore, `events/${eventId}/comments`);
        const q = query(commentsCol, orderBy("createdAt", "asc"), limit(100));

        unsubscribe = onSnapshot(
          q,
          (snapshot) => {
            const items: EventComment[] = snapshot.docs.map((docSnap) => {
              const data = docSnap.data();
              let createdAtStr = new Date().toISOString();
              if (data.createdAt) {
                if (typeof data.createdAt.toDate === "function") {
                  createdAtStr = data.createdAt.toDate().toISOString();
                } else if (data.createdAt instanceof Date) {
                  createdAtStr = data.createdAt.toISOString();
                } else if (typeof data.createdAt === "string") {
                  createdAtStr = data.createdAt;
                }
              }

              return {
                id: docSnap.id,
                eventId,
                userId: data.userId || data.authorId || "",
                authorDisplayName: data.authorDisplayName || "QueueFlow User",
                authorUsername: data.authorUsername || null,
                content: data.content || data.text || "",
                createdAt: createdAtStr,
                isHost: Boolean(data.isHost),
              };
            });

            setComments(items);
            setLoading(false);
          },
          (err) => {
            console.error("Firestore onSnapshot error:", err);
            // Fall back to tRPC list query if Firestore client listener fails (e.g. offline or test environment)
            fallbackFetch();
          }
        );
      } catch (err) {
        console.error("Failed to setup comments listener:", err);
        fallbackFetch();
      }
    }

    async function fallbackFetch() {
      try {
        const res = await trpc.comments.list.query({ eventId, limit: 100 });
        setComments(
          res.comments.map((c) => ({
            id: c.id,
            eventId: c.eventId,
            userId: c.userId,
            authorDisplayName: c.authorDisplayName,
            authorUsername: c.authorUsername,
            content: c.content,
            createdAt: c.createdAt,
            isHost: c.isHost,
          }))
        );
      } catch {
        setListenerError("Unable to load comments at this time.");
      } finally {
        setLoading(false);
      }
    }

    setupListener();

    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, [eventId, initialComments]);

  // 2. Handle comment submission via authoritative tRPC endpoint
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = content.trim();

    if (!trimmed) {
      setSubmitError("Comment cannot be empty.");
      return;
    }

    if (trimmed.length > 500) {
      setSubmitError("Comment cannot exceed 500 characters.");
      return;
    }

    setSubmitting(true);
    setSubmitError(null);

    try {
      const newComment = await trpc.comments.post.mutate({
        eventId,
        content: trimmed,
      });

      // Clear form
      setContent("");

      // Optimistically append if not already in listener
      setComments((prev) => {
        if (prev.some((c) => c.id === newComment.id)) return prev;
        return [
          ...prev,
          {
            id: newComment.id,
            eventId: newComment.eventId,
            userId: newComment.userId,
            authorDisplayName: newComment.authorDisplayName,
            authorUsername: newComment.authorUsername,
            content: newComment.content,
            createdAt: newComment.createdAt,
            isHost: newComment.isHost,
          },
        ];
      });

      // Smooth scroll to bottom
      setTimeout(() => {
        commentsEndRef.current?.scrollIntoView({ behavior: "smooth" });
      }, 100);
    } catch (err: unknown) {
      console.error("Failed to post comment:", err);
      const msg = err instanceof Error ? err.message : "Failed to post comment. Please try again.";
      setSubmitError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const charsRemaining = 500 - content.length;
  const isOverLimit = charsRemaining < 0;

  return (
    <section
      data-testid="event-comments-section"
      className="w-full flex flex-col gap-6 pt-8 border-t border-white/10"
      aria-label={eventTitle ? `Discussion for ${eventTitle}` : "Event Discussion and Comments"}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400">
            <MessageSquare className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-xl font-semibold text-white flex items-center gap-2">
              Discussion
              {!loading && (
                <span
                  data-testid="comments-count-badge"
                  className="text-xs font-medium px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-slate-400"
                >
                  {comments.length}
                </span>
              )}
            </h2>
            <p className="text-xs text-slate-400">Real-time questions, updates, and feedback</p>
          </div>
        </div>
      </div>

      {/* Composer Section */}
      <div
        data-testid="comment-composer-container"
        className="bg-[#131127]/80 border border-white/10 rounded-2xl p-4 sm:p-5 backdrop-blur-md relative overflow-hidden"
      >
        {authLoading ? (
          <div className="flex items-center justify-center py-6 text-slate-400 text-xs gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-cyan-500" />
            <span>Checking authentication...</span>
          </div>
        ) : isRegisteredUser ? (
          <form onSubmit={handleSubmit} className="flex flex-col gap-3">
            <div className="flex items-center gap-2 text-xs text-slate-400 mb-1">
              <User className="w-3.5 h-3.5 text-cyan-400" />
              <span>
                Posting as{" "}
                <strong className="text-slate-200">
                  {user?.displayName || "QueueFlow User"}
                </strong>
              </span>
            </div>

            <div className="relative">
              <textarea
                data-testid="comment-input"
                value={content}
                onChange={(e) => {
                  setContent(e.target.value);
                  if (submitError) setSubmitError(null);
                }}
                disabled={submitting}
                placeholder="Ask a question or share an update..."
                rows={3}
                maxLength={500}
                className="w-full bg-[#0B0A1A]/80 border border-white/10 rounded-xl px-4 py-3 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/50 focus:ring-1 focus:ring-cyan-500/50 resize-none transition-all disabled:opacity-50"
              />
            </div>

            {submitError && (
              <div
                data-testid="comment-submit-error"
                className="flex items-center gap-2 text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 px-3 py-2 rounded-xl"
              >
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{submitError}</span>
              </div>
            )}

            <div className="flex items-center justify-between pt-1">
              <span
                data-testid="char-counter"
                className={`text-xs ${
                  isOverLimit
                    ? "text-rose-400 font-semibold"
                    : charsRemaining < 50
                    ? "text-amber-400"
                    : "text-slate-500"
                }`}
              >
                {charsRemaining} characters left
              </span>

              <button
                type="submit"
                data-testid="post-comment-button"
                disabled={submitting || !content.trim() || isOverLimit}
                className="px-4 py-2 bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed border border-cyan-500/30 rounded-xl text-xs font-bold text-white transition-all shadow-md shadow-cyan-950/20 flex items-center gap-1.5"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Posting...</span>
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    <span>Post Comment</span>
                  </>
                )}
              </button>
            </div>
          </form>
        ) : (
          /* Anonymous / Guest Notice (DEC-03) */
          <div
            data-testid="anonymous-comment-notice"
            className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 py-1"
          >
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400 shrink-0 mt-0.5 sm:mt-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div>
                <p className="text-xs sm:text-sm font-medium text-slate-200">
                  Join the conversation
                </p>
                <p className="text-xs text-slate-400 mt-0.5">
                  A registered QueueFlow account is required to post comments. Everyone can read real-time discussions.
                </p>
              </div>
            </div>

            <Link
              href={`/auth?redirect=${encodeURIComponent(`/events/${eventId}`)}`}
              data-testid="sign-in-to-comment-link"
              className="shrink-0 px-4 py-2 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl text-xs font-semibold text-cyan-300 transition-colors flex items-center gap-1.5"
            >
              <span>Sign In or Register →</span>
            </Link>
          </div>
        )}
      </div>

      {/* Comments Feed */}
      <div className="flex flex-col gap-3">
        {loading ? (
          <div
            data-testid="comments-loading-skeleton"
            className="flex flex-col gap-3"
          >
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="bg-[#131127]/40 border border-white/5 rounded-2xl p-4 animate-pulse flex flex-col gap-2"
              >
                <div className="flex items-center gap-2">
                  <div className="w-6 h-6 rounded-full bg-slate-800" />
                  <div className="w-24 h-3.5 bg-slate-800 rounded" />
                  <div className="w-12 h-3 bg-slate-850 rounded ml-auto" />
                </div>
                <div className="w-full h-3.5 bg-slate-800/60 rounded mt-1" />
                <div className="w-2/3 h-3.5 bg-slate-800/60 rounded" />
              </div>
            ))}
          </div>
        ) : listenerError ? (
          <div
            data-testid="comments-error-banner"
            className="flex items-center gap-2.5 p-4 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs"
          >
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
            <span>{listenerError}</span>
          </div>
        ) : comments.length === 0 ? (
          <div
            data-testid="comments-empty-state"
            className="flex flex-col items-center justify-center py-10 px-4 rounded-2xl border border-dashed border-white/10 bg-white/[0.01] text-center"
          >
            <div className="w-10 h-10 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center text-slate-500 mb-2.5">
              <MessageSquare className="w-5 h-5" />
            </div>
            <p className="text-sm font-medium text-slate-300">No comments yet</p>
            <p className="text-xs text-slate-500 mt-1 max-w-xs">
              Be the first to ask a question or leave a note for the host and fellow attendees.
            </p>
          </div>
        ) : (
          <div
            data-testid="comments-list"
            className="flex flex-col gap-3"
            role="feed"
            aria-label="Event comments feed"
          >
            {comments.map((comment) => (
              <article
                key={comment.id}
                data-testid={`comment-item-${comment.id}`}
                className={`p-4 rounded-2xl border transition-all ${
                  comment.isHost
                    ? "bg-cyan-950/20 border-cyan-500/30"
                    : "bg-[#131127]/60 border-white/5 hover:border-white/10"
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div
                      className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 ${
                        comment.isHost
                          ? "bg-cyan-500/20 text-cyan-300 border border-cyan-500/40"
                          : "bg-indigo-600/20 text-indigo-300 border border-indigo-500/30"
                      }`}
                    >
                      {comment.authorDisplayName.charAt(0).toUpperCase()}
                    </div>
                    <span
                      data-testid={`comment-author-${comment.id}`}
                      className="text-xs font-semibold text-slate-200 truncate"
                    >
                      {comment.authorDisplayName}
                    </span>
                    {comment.authorUsername && (
                      <span className="text-[11px] text-slate-500 truncate hidden sm:inline">
                        @{comment.authorUsername}
                      </span>
                    )}
                    {comment.isHost && (
                      <span
                        data-testid={`host-badge-${comment.id}`}
                        className="flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.2 bg-cyan-500/20 border border-cyan-500/40 text-cyan-300 rounded-md"
                      >
                        <ShieldCheck className="w-3 h-3" />
                        HOST
                      </span>
                    )}
                  </div>

                  <time
                    dateTime={comment.createdAt}
                    className="text-[11px] text-slate-500 shrink-0 font-medium"
                  >
                    {formatRelativeTime(comment.createdAt)}
                  </time>
                </div>

                <p
                  data-testid={`comment-text-${comment.id}`}
                  className="text-xs sm:text-sm text-slate-300 leading-relaxed whitespace-pre-wrap break-words pl-8"
                >
                  {comment.content || comment.text}
                </p>
              </article>
            ))}
            <div ref={commentsEndRef} />
          </div>
        )}
      </div>
    </section>
  );
}
