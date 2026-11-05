"use client";

import React, { useEffect, useState, useRef, useMemo } from "react";
import Link from "next/link";
import {
  collection,
  query,
  orderBy,
  limit,
  onSnapshot,
} from "firebase/firestore";
import {
  Megaphone,
  ThumbsUp,
  ThumbsDown,
  ShieldCheck,
  AlertCircle,
  Loader2,
  Sparkles,
} from "lucide-react";
import { getFirebaseClient } from "@/lib/firebase/client";
import { trpc } from "@/lib/trpc/client";
import { useAuth } from "@/lib/auth/AuthContext";

export type ReactionType = "LIKE" | "DISLIKE";

export interface AnnouncementItem {
  id: string;
  eventId: string;
  authorId: string;
  authorDisplayName: string;
  content: string;
  text?: string;
  metrics: {
    likeCount: number;
    dislikeCount: number;
  };
  userReaction: ReactionType | null;
  createdAt: string;
}

export interface EventAnnouncementsProps {
  eventId: string;
  eventTitle?: string;
  initialAnnouncements?: AnnouncementItem[];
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

export function EventAnnouncements({
  eventId,
  eventTitle,
  initialAnnouncements,
}: EventAnnouncementsProps) {
  const { user, isAnonymous, loading: authLoading } = useAuth();
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>(
    initialAnnouncements || []
  );
  const [loading, setLoading] = useState(initialAnnouncements === undefined);
  const [error, setError] = useState<string | null>(null);
  const [reactingId, setReactingId] = useState<string | null>(null);
  const [promptNoticeId, setPromptNoticeId] = useState<string | null>(null);

  // Cache authenticated caller's reaction state per announcement
  const userReactionsRef = useRef<Map<string, ReactionType | null>>(
    new Map(
      initialAnnouncements
        ? initialAnnouncements.map((a) => [a.id, a.userReaction])
        : []
    )
  );

  const isRegisteredUser = Boolean(user && !isAnonymous);

  // 1. Subscribe to real-time Firestore announcements
  useEffect(() => {
    if (!eventId) return;

    let unsubscribe: (() => void) | undefined;

    async function setupListener() {
      if (initialAnnouncements === undefined) {
        setLoading(true);
      }
      setError(null);

      try {
        const client = getFirebaseClient();
        if (!client?.firestore) {
          fallbackFetch();
          return;
        }

        const annCol = collection(client.firestore, `events/${eventId}/announcements`);
        const q = query(annCol, orderBy("createdAt", "desc"), limit(20));

        unsubscribe = onSnapshot(
          q,
          (snapshot) => {
            // Preserve caller's reaction state when snapshot fires
            setAnnouncements((prev) => {
              const prevMap = new Map<string, ReactionType | null>();
              prev.forEach((a) => prevMap.set(a.id, a.userReaction));

              return snapshot.docs.map((docSnap) => {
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

                const metrics = data.metrics || {};
                const likeCount = Math.max(0, Number(metrics.likeCount) || 0);
                const dislikeCount = Math.max(0, Number(metrics.dislikeCount) || 0);

                const cachedReaction = userReactionsRef.current.get(docSnap.id);
                const prevReaction = prevMap.get(docSnap.id);
                const resolvedReaction =
                  cachedReaction !== undefined ? cachedReaction : (prevReaction ?? null);

                return {
                  id: docSnap.id,
                  eventId,
                  authorId: data.authorId || "",
                  authorDisplayName: data.authorDisplayName || "Event Host",
                  content: data.content || data.text || "",
                  metrics: {
                    likeCount,
                    dislikeCount,
                  },
                  userReaction: resolvedReaction,
                  createdAt: createdAtStr,
                };
              });
            });

            setLoading(false);
          },
          (err) => {
            console.error("Firestore announcements onSnapshot error:", err);
            fallbackFetch();
          }
        );
      } catch (err) {
        console.error("Failed to setup announcements listener:", err);
        fallbackFetch();
      }
    }

    async function fallbackFetch() {
      try {
        const res = await trpc.announcements.list.query({ eventId, limit: 20 });
        res.announcements.forEach((a) => {
          userReactionsRef.current.set(a.id, a.userReaction);
        });
        setAnnouncements(res.announcements);
      } catch {
        setError("Unable to load announcements at this time.");
      } finally {
        setLoading(false);
      }
    }

    setupListener();

    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, [eventId, initialAnnouncements]);

  // 2. Synchronize registered user's reaction state on initial load / auth change
  useEffect(() => {
    if (!eventId || !isRegisteredUser) {
      userReactionsRef.current.clear();
      return;
    }

    let cancelled = false;

    async function syncReactions() {
      try {
        const res = await trpc.announcements.list.query({ eventId, limit: 20 });
        if (cancelled) return;

        res.announcements.forEach((a) => {
          userReactionsRef.current.set(a.id, a.userReaction);
        });

        setAnnouncements((prev) =>
          prev.map((item) => {
            if (userReactionsRef.current.has(item.id)) {
              return {
                ...item,
                userReaction: userReactionsRef.current.get(item.id) ?? null,
              };
            }
            return item;
          })
        );
      } catch (err) {
        console.warn("Failed to synchronize user reactions:", err);
      }
    }

    syncReactions();

    return () => {
      cancelled = true;
    };
  }, [eventId, isRegisteredUser, user?.uid]);

  // Derived announcements list respecting guest anonymity (DEC-03)
  const activeAnnouncements = useMemo(() => {
    if (!isRegisteredUser) {
      return announcements.map((a) =>
        a.userReaction !== null ? { ...a, userReaction: null } : a
      );
    }
    return announcements;
  }, [announcements, isRegisteredUser]);

  // 3. Handle reaction submission
  const handleReaction = async (announcementId: string, type: ReactionType) => {
    if (authLoading) return;

    // DEC-03: Guest visitors cannot submit reactions; show notice
    if (!isRegisteredUser) {
      setPromptNoticeId(promptNoticeId === announcementId ? null : announcementId);
      return;
    }

    setReactingId(announcementId);

    // Optimistically update local state
    let anticipatedReaction: ReactionType | null = null;
    setAnnouncements((prev) =>
      prev.map((a) => {
        if (a.id !== announcementId) return a;

        const currentReaction = a.userReaction;
        let nextReaction: ReactionType | null = null;
        let nextLikes = a.metrics.likeCount;
        let nextDislikes = a.metrics.dislikeCount;

        if (currentReaction === type) {
          // Toggle off
          nextReaction = null;
          if (type === "LIKE") nextLikes = Math.max(0, nextLikes - 1);
          else nextDislikes = Math.max(0, nextDislikes - 1);
        } else if (currentReaction === null) {
          // New reaction
          nextReaction = type;
          if (type === "LIKE") nextLikes += 1;
          else nextDislikes += 1;
        } else {
          // Switching
          nextReaction = type;
          if (type === "LIKE") {
            nextLikes += 1;
            nextDislikes = Math.max(0, nextDislikes - 1);
          } else {
            nextDislikes += 1;
            nextLikes = Math.max(0, nextLikes - 1);
          }
        }

        anticipatedReaction = nextReaction;
        return {
          ...a,
          userReaction: nextReaction,
          metrics: {
            likeCount: nextLikes,
            dislikeCount: nextDislikes,
          },
        };
      })
    );

    if (anticipatedReaction !== undefined) {
      userReactionsRef.current.set(announcementId, anticipatedReaction);
    }

    try {
      const res = await trpc.announcements.react.mutate({
        eventId,
        announcementId,
        type,
      });

      userReactionsRef.current.set(announcementId, res.userReaction);

      // Reconcile with authoritative server counts
      setAnnouncements((prev) =>
        prev.map((a) =>
          a.id === announcementId
            ? {
                ...a,
                userReaction: res.userReaction,
                metrics: res.metrics,
              }
            : a
        )
      );
    } catch (err) {
      console.error("Failed to submit reaction:", err);
      // Re-fetch to recover from optimistic state divergence
      try {
        const fresh = await trpc.announcements.list.query({ eventId, limit: 20 });
        fresh.announcements.forEach((a) => {
          userReactionsRef.current.set(a.id, a.userReaction);
        });
        setAnnouncements(fresh.announcements);
      } catch {}
    } finally {
      setReactingId(null);
    }
  };

  return (
    <section
      data-testid="event-announcements-section"
      className="w-full flex flex-col gap-4 pt-6 border-t border-white/10"
      aria-label={eventTitle ? `Announcements for ${eventTitle}` : "Event Announcements"}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400">
            <Megaphone className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-xl font-semibold text-white flex items-center gap-2">
              Announcements
              {!loading && (
                <span
                  data-testid="announcements-count-badge"
                  className="text-xs font-medium px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-slate-400"
                >
                  {activeAnnouncements.length}
                </span>
              )}
            </h2>
            <p className="text-xs text-slate-400">Live updates directly from the host</p>
          </div>
        </div>
      </div>

      {loading ? (
        <div
          data-testid="announcements-loading-skeleton"
          className="flex flex-col gap-3"
        >
          {[1, 2].map((i) => (
            <div
              key={i}
              className="bg-[#131127]/40 border border-white/5 rounded-2xl p-4 animate-pulse flex flex-col gap-3"
            >
              <div className="flex items-center gap-2">
                <div className="w-6 h-6 rounded-full bg-slate-800" />
                <div className="w-28 h-3.5 bg-slate-800 rounded" />
                <div className="w-12 h-3 bg-slate-850 rounded ml-auto" />
              </div>
              <div className="w-full h-4 bg-slate-800/60 rounded" />
              <div className="w-2/3 h-4 bg-slate-800/60 rounded" />
              <div className="flex gap-2 pt-2">
                <div className="w-16 h-7 bg-slate-800 rounded-lg" />
                <div className="w-16 h-7 bg-slate-800 rounded-lg" />
              </div>
            </div>
          ))}
        </div>
      ) : error ? (
        <div
          data-testid="announcements-error-banner"
          className="flex items-center gap-2.5 p-4 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs"
        >
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      ) : activeAnnouncements.length === 0 ? (
        <div
          data-testid="announcements-empty-state"
          className="flex flex-col items-center justify-center py-8 px-4 rounded-2xl border border-dashed border-white/10 bg-white/[0.01] text-center"
        >
          <div className="w-9 h-9 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center text-slate-500 mb-2">
            <Megaphone className="w-4 h-4" />
          </div>
          <p className="text-sm font-medium text-slate-300">No announcements yet</p>
          <p className="text-xs text-slate-500 mt-1 max-w-xs">
            The host hasn&apos;t posted any announcements for this event yet.
          </p>
        </div>
      ) : (
        <div
          data-testid="announcements-list"
          className="flex flex-col gap-3"
          role="feed"
          aria-label="Event announcements feed"
        >
          {activeAnnouncements.map((ann) => (
            <article
              key={ann.id}
              data-testid={`announcement-item-${ann.id}`}
              className="p-4 sm:p-5 rounded-2xl bg-[#131127]/80 border border-amber-500/20 backdrop-blur-md relative overflow-hidden flex flex-col gap-3 shadow-lg shadow-black/20"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-6 h-6 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 flex items-center justify-center text-[10px] font-bold shrink-0">
                    {ann.authorDisplayName.charAt(0).toUpperCase()}
                  </div>
                  <span
                    data-testid={`announcement-author-${ann.id}`}
                    className="text-xs font-semibold text-slate-200 truncate"
                  >
                    {ann.authorDisplayName}
                  </span>
                  <span className="flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.2 bg-amber-500/20 border border-amber-500/30 text-amber-300 rounded-md">
                    <ShieldCheck className="w-3 h-3" />
                    HOST
                  </span>
                </div>

                <time
                  dateTime={ann.createdAt}
                  className="text-[11px] text-slate-500 shrink-0 font-medium"
                >
                  {formatRelativeTime(ann.createdAt)}
                </time>
              </div>

              <p
                data-testid={`announcement-content-${ann.id}`}
                className="text-xs sm:text-sm text-slate-200 leading-relaxed whitespace-pre-wrap break-words"
              >
                {ann.content || ann.text}
              </p>

              {/* Reaction Controls (REQ-03) */}
              <div className="flex items-center gap-2 pt-1 border-t border-white/5">
                {/* LIKE Button */}
                <button
                  type="button"
                  data-testid={`like-button-${ann.id}`}
                  onClick={() => handleReaction(ann.id, "LIKE")}
                  disabled={reactingId === ann.id}
                  aria-label={`Like announcement, ${ann.metrics.likeCount} likes`}
                  aria-pressed={ann.userReaction === "LIKE"}
                  className={`px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50 ${
                    ann.userReaction === "LIKE"
                      ? "bg-cyan-500/20 border-cyan-500/50 text-cyan-300 shadow-sm shadow-cyan-950/40"
                      : "bg-white/5 hover:bg-white/10 border-white/10 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <ThumbsUp
                    className={`w-3.5 h-3.5 ${
                      ann.userReaction === "LIKE" ? "fill-cyan-400/30 text-cyan-300" : ""
                    }`}
                  />
                  <span data-testid={`like-count-${ann.id}`}>{ann.metrics.likeCount}</span>
                </button>

                {/* DISLIKE Button */}
                <button
                  type="button"
                  data-testid={`dislike-button-${ann.id}`}
                  onClick={() => handleReaction(ann.id, "DISLIKE")}
                  disabled={reactingId === ann.id}
                  aria-label={`Dislike announcement, ${ann.metrics.dislikeCount} dislikes`}
                  aria-pressed={ann.userReaction === "DISLIKE"}
                  className={`px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50 ${
                    ann.userReaction === "DISLIKE"
                      ? "bg-rose-500/20 border-rose-500/50 text-rose-300 shadow-sm shadow-rose-950/40"
                      : "bg-white/5 hover:bg-white/10 border-white/10 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <ThumbsDown
                    className={`w-3.5 h-3.5 ${
                      ann.userReaction === "DISLIKE" ? "fill-rose-400/30 text-rose-300" : ""
                    }`}
                  />
                  <span data-testid={`dislike-count-${ann.id}`}>{ann.metrics.dislikeCount}</span>
                </button>

                {reactingId === ann.id && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400 ml-1" />
                )}
              </div>

              {/* Anonymous Visitor Prompt (DEC-03) */}
              {promptNoticeId === ann.id && !isRegisteredUser && (
                <div
                  data-testid={`reaction-signin-notice-${ann.id}`}
                  className="mt-2 p-3 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-center gap-2 text-indigo-300">
                    <Sparkles className="w-4 h-4 shrink-0 text-indigo-400" />
                    <span>A registered QueueFlow account is required to react to announcements.</span>
                  </div>
                  <Link
                    href={`/auth?redirect=${encodeURIComponent(`/events/${eventId}`)}`}
                    className="shrink-0 px-3 py-1 bg-white/10 hover:bg-white/15 border border-white/10 rounded-lg text-cyan-300 font-semibold transition-colors"
                  >
                    Sign In →
                  </Link>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

