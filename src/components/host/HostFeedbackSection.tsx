"use client";

import React, { useEffect, useState } from "react";
import { Star, AlertCircle, Loader2, MessageSquare } from "lucide-react";
import { trpc } from "@/lib/trpc/client";
import { mergePaginatedReviews, type ReviewItem } from "@/components/events/EventRatingSection";

export interface HostFeedbackSectionProps {
  eventId: string;
  isAuthorized?: boolean;
  initialAverage?: number;
  initialCount?: number;
  initialReviews?: ReviewItem[];
  initialNextCursor?: string | null;
  initialLoading?: boolean;
  initialError?: string | null;
}

function formatReviewDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    }).format(new Date(iso));
  } catch {
    return "Recently";
  }
}

/**
 * Displays aggregate rating summary and anonymized attendee reviews on the Host Dashboard.
 * Reads exclusively via authorized tRPC rating procedures; never exposes private attendee identities.
 */
export function HostFeedbackSection({
  eventId,
  isAuthorized = true,
  initialAverage = 0,
  initialCount = 0,
  initialReviews = [],
  initialNextCursor = null,
  initialLoading = false,
  initialError = null,
}: HostFeedbackSectionProps) {
  const [summary, setSummary] = useState<{ average: number; count: number } | null>(null);
  const [reviews, setReviews] = useState<ReviewItem[]>(initialReviews);
  const [nextCursor, setNextCursor] = useState<string | null>(initialNextCursor);
  const [loading, setLoading] = useState(initialLoading);
  const [hasFetched, setHasFetched] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(initialError);

  const count = Math.max(0, Number(summary?.count ?? initialCount) || 0);
  const average = count > 0 ? Math.max(0, Number(summary?.average ?? initialAverage) || 0) : 0;
  const showLoading =
    loading || (!hasFetched && !error && isAuthorized && count > 0 && reviews.length === 0);

  useEffect(() => {
    if (!eventId || !isAuthorized) return;

    let active = true;
    const loadFeedback = async () => {
      try {
        const [summaryRes, reviewsRes] = await Promise.all([
          trpc.ratings.getSummary.query({ eventId }),
          trpc.ratings.listReviews.query({ eventId, limit: 10 }),
        ]);

        if (!active) return;

        const nextCount = Math.max(0, Number(summaryRes.count) || 0);
        setSummary({
          count: nextCount,
          average: nextCount > 0 ? Math.max(0, Number(summaryRes.average) || 0) : 0,
        });
        setReviews(reviewsRes.reviews);
        setNextCursor(reviewsRes.nextCursor ?? null);
        setError(null);
      } catch (err: unknown) {
        if (!active) return;
        const msg =
          err instanceof Error && err.message
            ? err.message
            : "Unable to load attendee feedback right now.";
        setError(msg);
      } finally {
        if (active) {
          setHasFetched(true);
          setLoading(false);
        }
      }
    };

    void loadFeedback();

    return () => {
      active = false;
    };
  }, [eventId, isAuthorized]);

  const handleLoadMore = async () => {
    if (!nextCursor || loadingMore || !isAuthorized) return;
    setLoadingMore(true);
    setError(null);
    try {
      const res = await trpc.ratings.listReviews.query({
        eventId,
        limit: 10,
        cursor: nextCursor,
      });
      setReviews((prev) => mergePaginatedReviews(prev, res.reviews));
      setNextCursor(res.nextCursor ?? null);
    } catch (err: unknown) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : "Failed to load more attendee reviews.";
      setError(msg);
    } finally {
      setLoadingMore(false);
    }
  };

  if (!isAuthorized) {
    return null;
  }

  return (
    <section
      data-testid="host-feedback-section"
      aria-label="Attendee Feedback"
      className="bg-[#131127]/70 backdrop-blur-xl border border-white/10 rounded-3xl p-6 shadow-xl flex flex-col gap-5"
    >
      {/* Header & Aggregate Summary */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400 shrink-0">
            <Star className="w-5 h-5 fill-amber-400 text-amber-400" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              Attendee Feedback
              {count > 0 && (
                <span
                  data-testid="host-feedback-count-badge"
                  className="text-xs font-semibold px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-slate-300"
                >
                  {count}
                </span>
              )}
            </h2>
            <p className="text-xs text-slate-400">
              Verified ratings and anonymized comments for your event
            </p>
          </div>
        </div>

        <div
          data-testid="host-feedback-summary-card"
          className="flex items-center gap-3 bg-white/[0.03] border border-white/10 px-4 py-2.5 rounded-2xl shrink-0"
        >
          <div className="flex flex-col items-center">
            <span
              data-testid="host-feedback-average"
              className="text-2xl font-black text-white leading-none tracking-tight"
            >
              {count > 0 ? average.toFixed(1) : "—"}
            </span>
            <span className="text-[10px] text-slate-500 font-medium">out of 5</span>
          </div>

          <div className="h-8 w-px bg-white/10" aria-hidden="true" />

          <div className="flex flex-col gap-1">
            <div
              className="flex items-center gap-0.5"
              role="img"
              aria-label={
                count > 0
                  ? `Average rating: ${average.toFixed(1)} out of 5 stars`
                  : "No ratings yet"
              }
            >
              {[1, 2, 3, 4, 5].map((starIdx) => {
                const isFilled = count > 0 && starIdx <= Math.round(average);
                return (
                  <Star
                    key={starIdx}
                    className={`w-3.5 h-3.5 ${
                      isFilled
                        ? "fill-amber-400 text-amber-400"
                        : "text-slate-600 fill-slate-800"
                    }`}
                  />
                );
              })}
            </div>
            <span
              data-testid="host-feedback-total-count"
              className="text-xs text-slate-400 font-medium"
            >
              {count === 0
                ? "No ratings yet"
                : `${count} ${count === 1 ? "rating" : "ratings"}`}
            </span>
          </div>
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div
          data-testid="host-feedback-error"
          role="alert"
          className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex items-center gap-2.5 text-rose-200 text-xs"
        >
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Loading State */}
      {showLoading ? (
        <div
          data-testid="host-feedback-loading"
          className="flex items-center gap-2.5 text-xs text-slate-400 py-4"
        >
          <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
          <span>Loading attendee feedback...</span>
        </div>
      ) : reviews.length === 0 ? (
        <div
          data-testid="host-feedback-empty"
          className="rounded-2xl bg-white/[0.02] border border-dashed border-white/10 p-6 text-center flex flex-col items-center gap-2"
        >
          <MessageSquare className="w-6 h-6 text-slate-500" aria-hidden="true" />
          <p className="text-sm font-medium text-slate-300">
            No attendee reviews yet
          </p>
          <p className="text-xs text-slate-500 max-w-md">
            Once attendees complete their visit and submit ratings, their star scores and feedback will appear here.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <div
            data-testid="host-feedback-reviews-list"
            className="grid grid-cols-1 md:grid-cols-2 gap-3"
          >
            {reviews.map((rev) => {
              const hasComment =
                typeof rev.comment === "string" && rev.comment.trim().length > 0;
              return (
                <article
                  key={rev.id}
                  data-testid="host-feedback-review-item"
                  className="bg-white/[0.03] border border-white/10 rounded-2xl p-4 flex flex-col gap-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div
                      className="flex items-center gap-1"
                      role="img"
                      aria-label={`${rev.score} out of 5 stars`}
                    >
                      {[1, 2, 3, 4, 5].map((starIdx) => (
                        <Star
                          key={starIdx}
                          className={`w-3.5 h-3.5 ${
                            starIdx <= rev.score
                              ? "fill-amber-400 text-amber-400"
                              : "text-slate-600 fill-slate-800"
                          }`}
                        />
                      ))}
                    </div>
                    <span className="text-[11px] text-slate-500">
                      {formatReviewDate(rev.createdAt)}
                    </span>
                  </div>

                  {hasComment ? (
                    <p
                      data-testid="host-feedback-review-comment"
                      className="text-xs text-slate-200 leading-relaxed whitespace-pre-line break-words"
                    >
                      {rev.comment}
                    </p>
                  ) : (
                    <p
                      data-testid="host-feedback-review-star-only"
                      className="text-[11px] text-slate-500 italic"
                    >
                      Star rating only
                    </p>
                  )}

                  <span className="text-[11px] font-medium text-slate-400">
                    Verified Attendee
                  </span>
                </article>
              );
            })}
          </div>

          {nextCursor && (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                data-testid="host-feedback-load-more"
                onClick={handleLoadMore}
                disabled={loadingMore}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-200 transition-colors flex items-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Load More Reviews</span>
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

