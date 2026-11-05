"use client";

import React, { useState, useEffect } from "react";
import {
  collection,
  query,
  orderBy,
  limit,
  onSnapshot,
} from "firebase/firestore";
import { Megaphone, Send, ThumbsUp, ThumbsDown, Loader2, AlertCircle, CheckCircle2 } from "lucide-react";
import { getFirebaseClient } from "@/lib/firebase/client";
import { trpc } from "@/lib/trpc/client";

interface HostAnnouncementComposerProps {
  eventId: string;
}

interface HostAnnouncementItem {
  id: string;
  content: string;
  metrics: {
    likeCount: number;
    dislikeCount: number;
  };
  createdAt: string;
}

export function HostAnnouncementComposer({ eventId }: HostAnnouncementComposerProps) {
  const [content, setContent] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [recentAnnouncements, setRecentAnnouncements] = useState<HostAnnouncementItem[]>([]);

  // Listen to recent announcements for this event to show host live counts
  useEffect(() => {
    if (!eventId) return;

    let unsubscribe: (() => void) | undefined;

    try {
      const client = getFirebaseClient();
      if (client?.firestore) {
        const col = collection(client.firestore, `events/${eventId}/announcements`);
        const q = query(col, orderBy("createdAt", "desc"), limit(5));

        unsubscribe = onSnapshot(
          q,
          (snapshot) => {
            const items: HostAnnouncementItem[] = snapshot.docs.map((d) => {
              const data = d.data();
              const metrics = data.metrics || {};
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
                id: d.id,
                content: data.content || data.text || "",
                metrics: {
                  likeCount: Math.max(0, Number(metrics.likeCount) || 0),
                  dislikeCount: Math.max(0, Number(metrics.dislikeCount) || 0),
                },
                createdAt: createdAtStr,
              };
            });
            setRecentAnnouncements(items);
          },
          (err) => {
            console.warn("Could not listen to host announcements:", err);
          }
        );
      }
    } catch (err) {
      console.warn("Failed to set up host announcements listener:", err);
    }

    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, [eventId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = content.trim();

    if (!trimmed) {
      setError("Announcement content cannot be empty.");
      return;
    }

    if (trimmed.length > 1000) {
      setError("Announcement cannot exceed 1000 characters.");
      return;
    }

    setSubmitting(true);
    setError(null);
    setSuccess(null);

    try {
      await trpc.announcements.post.mutate({
        eventId,
        content: trimmed,
      });

      setContent("");
      setSuccess("Announcement broadcast successfully to all attendees!");
      setTimeout(() => setSuccess(null), 4000);
    } catch (err: unknown) {
      console.error("Failed to post announcement:", err);
      const msg = err instanceof Error ? err.message : "Failed to broadcast announcement.";
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const charsRemaining = 1000 - content.length;

  return (
    <div
      data-testid="host-announcement-composer"
      className="bg-[#131127]/80 backdrop-blur-md border border-white/10 rounded-3xl p-6 shadow-xl flex flex-col gap-5"
    >
      <div className="flex items-center gap-2.5">
        <div className="w-8 h-8 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400">
          <Megaphone className="w-4 h-4" />
        </div>
        <div>
          <h3 className="text-sm font-bold text-white">Broadcast Announcement</h3>
          <p className="text-xs text-slate-400">Send a live notification to all attendees</p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <div className="relative">
          <textarea
            data-testid="host-announcement-input"
            value={content}
            onChange={(e) => {
              setContent(e.target.value);
              if (error) setError(null);
            }}
            disabled={submitting}
            placeholder="E.g. Estimated wait times, room change, or service updates..."
            rows={3}
            maxLength={1000}
            className="w-full bg-[#0B0A1A]/80 border border-white/10 rounded-xl px-4 py-3 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500/50 focus:ring-1 focus:ring-amber-500/50 resize-none transition-all disabled:opacity-50"
          />
        </div>

        {error && (
          <div
            data-testid="host-announcement-error"
            className="flex items-center gap-2 text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 px-3 py-2 rounded-xl"
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {success && (
          <div
            data-testid="host-announcement-success"
            className="flex items-center gap-2 text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-3 py-2 rounded-xl"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{success}</span>
          </div>
        )}

        <div className="flex items-center justify-between pt-1">
          <span
            data-testid="host-announcement-char-counter"
            className={`text-xs ${
              charsRemaining < 0
                ? "text-rose-400 font-semibold"
                : charsRemaining < 100
                ? "text-amber-400"
                : "text-slate-500"
            }`}
          >
            {charsRemaining} characters left
          </span>

          <button
            type="submit"
            data-testid="publish-announcement-button"
            disabled={submitting || !content.trim() || charsRemaining < 0}
            className="px-4 py-2 bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-500 hover:to-orange-500 disabled:opacity-40 disabled:cursor-not-allowed border border-amber-500/30 rounded-xl text-xs font-bold text-white transition-all shadow-md shadow-amber-950/20 flex items-center gap-1.5 cursor-pointer"
          >
            {submitting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Broadcasting...</span>
              </>
            ) : (
              <>
                <Send className="w-3.5 h-3.5" />
                <span>Broadcast</span>
              </>
            )}
          </button>
        </div>
      </form>

      {/* Recent Broadcasts with Live Reactions */}
      {recentAnnouncements.length > 0 && (
        <div className="pt-3 border-t border-white/5 flex flex-col gap-2.5">
          <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
            Recent Broadcasts & Live Reactions
          </p>
          <div className="flex flex-col gap-2">
            {recentAnnouncements.map((ann) => (
              <div
                key={ann.id}
                data-testid={`host-recent-announcement-${ann.id}`}
                className="p-3 rounded-xl bg-white/[0.02] border border-white/5 flex flex-col gap-1.5 text-xs"
              >
                <p className="text-slate-200 line-clamp-2">{ann.content}</p>
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span>{new Date(ann.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                  <div className="flex items-center gap-3">
                    <span className="flex items-center gap-1 text-cyan-400 font-medium">
                      <ThumbsUp className="w-3 h-3" />
                      <span data-testid={`host-like-count-${ann.id}`}>{ann.metrics.likeCount}</span>
                    </span>
                    <span className="flex items-center gap-1 text-rose-400 font-medium">
                      <ThumbsDown className="w-3 h-3" />
                      <span data-testid={`host-dislike-count-${ann.id}`}>{ann.metrics.dislikeCount}</span>
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

