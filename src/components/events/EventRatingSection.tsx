"use client";

import React, { useEffect, useState, useId, useRef } from "react";
import Link from "next/link";
import { doc, onSnapshot } from "firebase/firestore";
import {
  Star,
  CheckCircle2,
  AlertCircle,
  Loader2,
  TicketCheck,
  Edit3,
  MessageSquare,
  Sparkles,
} from "lucide-react";
import { getFirebaseClient } from "@/lib/firebase/client";
import { trpc } from "@/lib/trpc/client";
import { useAuth } from "@/lib/auth/AuthContext";

export interface UserRatingData {
  score: number;
  comment?: string | null;
  createdAt: string;
  updatedAt?: string | null;
}

export interface ReviewItem {
  id: string;
  score: number;
  comment: string | null;
  createdAt: string;
}

export interface EventRatingSectionProps {
  eventId: string;
  eventTitle?: string;
  initialAverage?: number;
  initialCount?: number;
  initialCanRate?: boolean;
  initialUserRating?: UserRatingData | null;
  initialReviews?: ReviewItem[];
  initialNextCursor?: string | null;
  initialSummaryError?: string | null;
}

/**
 * Computes next 1–5 star rating for WAI-ARIA radio group arrow key navigation.
 */
export function getNextStarOnKey(key: string, currentStar: number): number | null {
  if (key === "ArrowRight" || key === "ArrowDown") {
    return currentStar >= 5 ? 1 : currentStar + 1;
  }
  if (key === "ArrowLeft" || key === "ArrowUp") {
    return currentStar <= 1 ? 5 : currentStar - 1;
  }
  return null;
}

/**
 * Appends incoming paginated reviews while deduplicating by opaque review ID.
 */
export function mergePaginatedReviews(
  existing: ReviewItem[],
  incoming: ReviewItem[]
): ReviewItem[] {
  if (incoming.length === 0) return existing;
  const seen = new Set(existing.map((item) => item.id));
  const uniqueIncoming = incoming.filter((item) => !seen.has(item.id));
  return [...existing, ...uniqueIncoming];
}

export function EventRatingSection({
  eventId,
  eventTitle,
  initialAverage = 0,
  initialCount = 0,
  initialCanRate,
  initialUserRating,
  initialReviews,
  initialNextCursor = null,
  initialSummaryError = null,
}: EventRatingSectionProps) {
  const { user, loading: authLoading } = useAuth();
  const feedbackInputId = useId();
  const starButtonRefs = useRef<Array<HTMLButtonElement | null>>([]);

  // Metrics state (updated via Firestore onSnapshot or tRPC fallback)
  const [average, setAverage] = useState(initialAverage);
  const [count, setCount] = useState(initialCount);

  // User eligibility & active rating state
  const [loadingSummary, setLoadingSummary] = useState(
    initialCanRate !== undefined || initialUserRating !== undefined || initialSummaryError !== null
      ? false
      : true
  );
  const [summaryError, setSummaryError] = useState<string | null>(initialSummaryError);
  const [canRate, setCanRate] = useState(initialCanRate ?? false);
  const [userRating, setUserRating] = useState<UserRatingData | null>(
    initialUserRating ?? null
  );

  // Form input state
  const [selectedScore, setSelectedScore] = useState<number>(initialUserRating?.score ?? 0);
  const [hoverScore, setHoverScore] = useState<number>(0);
  const [comment, setComment] = useState(initialUserRating?.comment ?? "");
  const [isEditing, setIsEditing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);

  // Public reviews pagination state
  const [reviews, setReviews] = useState<ReviewItem[]>(initialReviews ?? []);
  const [nextCursor, setNextCursor] = useState<string | null>(initialNextCursor);
  const [loadingReviews, setLoadingReviews] = useState(initialReviews === undefined);
  const [loadingMoreReviews, setLoadingMoreReviews] = useState(false);
  const [reviewsError, setReviewsError] = useState<string | null>(null);

  // 1. Subscribe to real-time Firestore event document for live aggregate metric updates
  useEffect(() => {
    if (!eventId) return;

    let unsubscribe: (() => void) | undefined;
    try {
      const client = getFirebaseClient();
      if (client?.firestore) {
        const eventDocRef = doc(client.firestore, "events", eventId);
        unsubscribe = onSnapshot(
          eventDocRef,
          (snap) => {
            if (snap.exists()) {
              const data = snap.data();
              const metrics = data?.ratingMetrics;
              if (metrics) {
                setAverage(Math.max(0, Number(metrics.average) || 0));
                setCount(Math.max(0, Number(metrics.count) || 0));
              }
            }
          },
          (err) => {
            console.warn("Firestore rating snapshot listener error:", err);
          }
        );
      }
    } catch (err) {
      console.warn("Could not setup rating snapshot listener:", err);
    }

    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, [eventId]);

  // 2. Fetch rating summary, eligibility, and user's rating via tRPC
  useEffect(() => {
    if (!eventId) return;

    let cancelled = false;

    async function fetchSummary() {
      setLoadingSummary(true);
      setSummaryError(null);
      try {
        const summary = await trpc.ratings.getSummary.query({ eventId });
        if (cancelled) return;

        setAverage(summary.average);
        setCount(summary.count);
        setCanRate(summary.canRate);
        setUserRating(summary.userRating);

        if (summary.userRating) {
          setSelectedScore(summary.userRating.score);
          setComment(summary.userRating.comment || "");
        }
      } catch (err) {
        console.warn("Failed to fetch rating summary:", err);
        if (!cancelled) {
          setSummaryError("Unable to load rating eligibility right now. Please refresh to try again.");
        }
      } finally {
        if (!cancelled) setLoadingSummary(false);
      }
    }

    fetchSummary();

    return () => {
      cancelled = true;
    };
  }, [eventId, user?.uid]);

  // 3. Fetch public feedback reviews (initial page)
  useEffect(() => {
    if (!eventId) return;

    let cancelled = false;

    async function fetchReviews() {
      setLoadingReviews(true);
      setReviewsError(null);
      try {
        const res = await trpc.ratings.listReviews.query({ eventId, limit: 10 });
        if (cancelled) return;
        setReviews(res.reviews);
        setNextCursor(res.nextCursor ?? null);
      } catch (err) {
        console.warn("Failed to fetch reviews list:", err);
        if (!cancelled) {
          setReviewsError("Unable to load attendee reviews right now.");
        }
      } finally {
        if (!cancelled) setLoadingReviews(false);
      }
    }

    fetchReviews();

    return () => {
      cancelled = true;
    };
  }, [eventId]);

  const handleLoadMoreReviews = async () => {
    if (!nextCursor || loadingMoreReviews) return;

    setLoadingMoreReviews(true);
    setReviewsError(null);
    try {
      const res = await trpc.ratings.listReviews.query({
        eventId,
        limit: 10,
        cursor: nextCursor,
      });

      if (res.reviews.length === 0) {
        setNextCursor(null);
        return;
      }

      setReviews((prev) => mergePaginatedReviews(prev, res.reviews));
      setNextCursor(res.nextCursor ?? null);
    } catch (err) {
      console.warn("Failed to load more reviews:", err);
      setReviewsError("Could not load additional reviews. Please try again.");
    } finally {
      setLoadingMoreReviews(false);
    }
  };

  // 4. Handle rating submission or update
  const handleSubmitRating = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedScore < 1 || selectedScore > 5) {
      setError("Please select a star rating from 1 to 5.");
      return;
    }

    setSubmitting(true);
    setError(null);
    setSuccessNotice(null);

    try {
      const res = await trpc.ratings.submit.mutate({
        eventId,
        score: selectedScore,
        comment: comment.trim() || undefined,
      });

      // Update local state with authoritative server response
      setAverage(res.metrics.average);
      setCount(res.metrics.count);
      setUserRating({
        score: res.score,
        comment: res.comment,
        createdAt: new Date().toISOString(),
        updatedAt: res.isUpdate ? new Date().toISOString() : null,
      });
      setIsEditing(false);
      setSuccessNotice(
        res.isUpdate
          ? "Your rating has been updated successfully!"
          : "Thank you for rating this event!"
      );

      // Refresh first page of reviews list
      try {
        const updated = await trpc.ratings.listReviews.query({ eventId, limit: 10 });
        setReviews(updated.reviews);
        setNextCursor(updated.nextCursor ?? null);
      } catch {}
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to submit rating. Please try again.";
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleStarKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, currentStar: number) => {
    if (submitting) return;

    const nextStar = getNextStarOnKey(e.key, currentStar);
    if (nextStar !== null) {
      e.preventDefault();
      setSelectedScore(nextStar);
      setHoverScore(0);
      starButtonRefs.current[nextStar - 1]?.focus();
    }
  };

  const activeDisplayScore = hoverScore || selectedScore;
  const charsRemaining = 500 - comment.length;
  const writtenReviewsCount = reviews.filter(
    (rev) => typeof rev.comment === "string" && rev.comment.trim().length > 0
  ).length;

  return (
    <section
      id="ratings"
      data-testid="event-ratings-section"
      className="w-full flex flex-col gap-6 pt-6 border-t border-white/10 scroll-mt-24"
      aria-label={eventTitle ? `Ratings and reviews for ${eventTitle}` : "Event Ratings and Reviews"}
    >
      {/* Header & Aggregate Summary */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400 shrink-0">
            <Star className="w-5 h-5 fill-amber-400 text-amber-400" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-white flex items-center gap-2">
              Ratings & Reviews
              {count > 0 && (
                <span
                  data-testid="ratings-count-badge"
                  className="text-xs font-semibold px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-slate-400"
                >
                  {count}
                </span>
              )}
            </h2>
            <p className="text-xs text-slate-400">Feedback from verified attendees</p>
          </div>
        </div>

        {/* Aggregate Score Card */}
        <div
          data-testid="ratings-aggregate-card"
          className="flex items-center gap-3 bg-[#131127]/80 border border-white/10 px-4 py-2.5 rounded-2xl shadow-md"
        >
          <div className="flex flex-col items-center">
            <span
              data-testid="ratings-average-value"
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
              aria-label={`Average rating: ${average.toFixed(1)} out of 5 stars`}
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
              data-testid="ratings-total-count"
              className="text-xs text-slate-400 font-medium"
            >
              {count === 0
                ? "No ratings yet"
                : `${count} ${count === 1 ? "rating" : "ratings"}`}
            </span>
          </div>
        </div>
      </div>

      {/* User Rating / Submission Area */}
      {summaryError && (
        <div
          role="status"
          data-testid="ratings-summary-error"
          className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-200 flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 text-amber-400" />
          <span>{summaryError}</span>
        </div>
      )}

      {!(!authLoading && !user) && (loadingSummary || authLoading) ? (
        <div
          data-testid="ratings-loading-skeleton"
          className="p-5 rounded-2xl bg-white/[0.02] border border-white/5 animate-pulse flex flex-col gap-3"
        >
          <div className="w-48 h-4 bg-slate-800 rounded" />
          <div className="w-32 h-6 bg-slate-800 rounded" />
        </div>
      ) : userRating && !isEditing ? (
        /* State 1: User has already rated — display their rating with edit CTA */
        <div
          data-testid="user-submitted-rating-card"
          className="p-5 rounded-2xl bg-[#131127]/60 border border-amber-500/20 flex flex-col gap-3 shadow-md"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
                <TicketCheck className="w-4 h-4 text-emerald-400" />
                Your Verified Rating
              </span>
              <span className="text-[11px] text-slate-500">
                {userRating.updatedAt ? "Updated" : "Submitted"}
              </span>
            </div>

            <button
              type="button"
              data-testid="edit-rating-button"
              onClick={() => setIsEditing(true)}
              className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-300 hover:text-white transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <Edit3 className="w-3.5 h-3.5 text-cyan-400" />
              <span>Edit Rating</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <div
              className="flex items-center gap-1"
              role="img"
              aria-label={`You rated ${userRating.score} out of 5 stars`}
            >
              {[1, 2, 3, 4, 5].map((starIdx) => (
                <Star
                  key={starIdx}
                  data-testid={`user-rated-star-${starIdx}`}
                  className={`w-5 h-5 ${
                    starIdx <= userRating.score
                      ? "fill-amber-400 text-amber-400"
                      : "text-slate-700 fill-slate-800"
                  }`}
                />
              ))}
            </div>
            <span
              data-testid="user-rating-score-text"
              className="text-sm font-bold text-white"
            >
              {userRating.score} / 5
            </span>
          </div>

          {userRating.comment && (
            <p
              data-testid="user-rating-comment-text"
              className="text-xs text-slate-300 leading-relaxed bg-white/[0.02] p-3 rounded-xl border border-white/5 whitespace-pre-wrap"
            >
              &ldquo;{userRating.comment}&rdquo;
            </p>
          )}

          {successNotice && (
            <p
              data-testid="rating-success-message"
              className="text-xs text-emerald-400 font-medium flex items-center gap-1.5 mt-1"
            >
              <CheckCircle2 className="w-4 h-4" />
              {successNotice}
            </p>
          )}
        </div>
      ) : canRate || isEditing ? (
        /* State 2: User is eligible or editing — display interactive rating form */
        <form
          onSubmit={handleSubmitRating}
          data-testid="rating-submission-form"
          className="p-5 rounded-2xl bg-[#131127]/80 border border-cyan-500/20 flex flex-col gap-4 shadow-lg shadow-black/20"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
                <TicketCheck className="w-4 h-4 text-emerald-400" />
                {isEditing ? "Update Your Rating" : "Rate Your Experience"}
              </h3>
            </div>
            {isEditing && (
              <button
                type="button"
                onClick={() => {
                  setIsEditing(false);
                  if (userRating) {
                    setSelectedScore(userRating.score);
                    setComment(userRating.comment || "");
                  }
                }}
                className="text-xs text-slate-400 hover:text-white transition-colors"
              >
                Cancel
              </button>
            )}
          </div>

          {/* Interactive Star Row */}
          <div className="flex flex-col gap-1.5">
            <span className="text-xs text-slate-400">
              Select your score (1 to 5 stars):
            </span>
            <div
              data-testid="interactive-star-group"
              role="radiogroup"
              aria-label="Rating score from 1 to 5 stars"
              className="flex items-center gap-1.5"
            >
              {[1, 2, 3, 4, 5].map((starIdx) => {
                const isHighlighted = starIdx <= activeDisplayScore;
                return (
                  <button
                    key={starIdx}
                    ref={(el) => {
                      starButtonRefs.current[starIdx - 1] = el;
                    }}
                    type="button"
                    role="radio"
                    aria-checked={selectedScore === starIdx}
                    aria-label={`${starIdx} star${starIdx > 1 ? "s" : ""}`}
                    data-testid={`star-button-${starIdx}`}
                    disabled={submitting}
                    onClick={() => setSelectedScore(starIdx)}
                    onKeyDown={(e) => handleStarKeyDown(e, starIdx)}
                    onMouseEnter={() => setHoverScore(starIdx)}
                    onMouseLeave={() => setHoverScore(0)}
                    onFocus={() => setHoverScore(starIdx)}
                    onBlur={() => setHoverScore(0)}
                    className="p-1 rounded-lg hover:bg-white/5 transition-all focus:outline-none focus:ring-2 focus:ring-amber-400/50 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <Star
                      className={`w-7 h-7 sm:w-8 sm:h-8 transition-transform duration-150 ${
                        isHighlighted
                          ? "fill-amber-400 text-amber-400 scale-110 drop-shadow-[0_0_8px_rgba(251,191,36,0.4)]"
                          : "text-slate-600 fill-slate-800 hover:text-slate-400"
                      }`}
                    />
                  </button>
                );
              })}
              {selectedScore > 0 && (
                <span
                  data-testid="selected-score-label"
                  className="text-xs font-bold text-amber-300 ml-2"
                >
                  {selectedScore} / 5
                </span>
              )}
            </div>
          </div>

          {/* Optional Feedback Comment */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor={feedbackInputId}
                className="text-xs font-semibold text-slate-300"
              >
                Feedback Comments <span className="text-slate-500 font-normal">(Optional)</span>
              </label>
              <span
                data-testid="rating-char-counter"
                className={`text-[11px] ${
                  charsRemaining < 50 ? "text-amber-400 font-medium" : "text-slate-500"
                }`}
              >
                {charsRemaining} characters left
              </span>
            </div>
            <textarea
              id={feedbackInputId}
              data-testid="rating-comment-input"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              maxLength={500}
              disabled={submitting}
              rows={3}
              placeholder="What went well? Any tips for future attendees?"
              className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-xs sm:text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400/30 transition-all resize-none"
            />
          </div>

          {error && (
            <div
              data-testid="rating-error-banner"
              className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-300 flex items-center gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="submit"
              data-testid="submit-rating-button"
              disabled={submitting || selectedScore === 0 || charsRemaining < 0}
              className="px-5 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 disabled:opacity-40 disabled:cursor-not-allowed font-bold text-xs text-white shadow-md shadow-amber-950/20 transition-all flex items-center gap-1.5 cursor-pointer"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Submitting...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{isEditing ? "Update Rating" : "Submit Rating"}</span>
                </>
              )}
            </button>
          </div>
        </form>
      ) : (
        /* State 3: User is ineligible — display informative reason */
        <div
          data-testid="ratings-ineligible-card"
          className="p-4 sm:p-5 rounded-2xl bg-white/[0.02] border border-white/5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs"
        >
          <div className="flex items-start gap-3">
            <div className="w-8 h-8 rounded-xl bg-slate-800/80 border border-white/10 flex items-center justify-center text-slate-400 shrink-0 mt-0.5">
              <TicketCheck className="w-4 h-4 text-slate-400" />
            </div>
            <div>
              <p className="font-semibold text-slate-200">
                {!user
                  ? "Have you attended this event?"
                  : "Completed ticket required to rate"}
              </p>
              <p className="text-slate-400 mt-0.5 max-w-md leading-relaxed">
                {!user
                  ? "Sign in with your account to leave verified feedback for completed visits."
                  : user.isAnonymous
                  ? "You are currently in an active guest session. Only attendees with a completed ticket or appointment for this event are eligible to submit a rating."
                  : "Only visitors who have completed an appointment or live-queue ticket for this event are eligible to submit a rating."}
              </p>
            </div>
          </div>

          {!user && (
            <Link
              href={`/auth?mode=signin&redirect=/events/${eventId}`}
              data-testid="rating-signin-cta"
              className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-cyan-300 hover:text-cyan-200 transition-all shrink-0 self-stretch sm:self-auto text-center"
            >
              Sign In to Rate
            </Link>
          )}
        </div>
      )}

      {/* Public Reviews List */}
      <div className="flex flex-col gap-3 pt-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-300 flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-slate-400" />
            <span>Recent Attendee Feedback</span>
          </h3>
          {(count > 0 || reviews.length > 0) && (
            <span
              data-testid="ratings-vs-written-summary"
              className="text-[11px] text-slate-400"
            >
              {count} total {count === 1 ? "rating" : "ratings"} &bull; {writtenReviewsCount} written
            </span>
          )}
        </div>

        {loadingReviews ? (
          <div className="flex items-center gap-2 text-xs text-slate-500 py-3">
            <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
            <span>Loading attendee reviews...</span>
          </div>
        ) : (
          <>
            {writtenReviewsCount === 0 && (
              <div
                data-testid={reviews.length === 0 ? "no-reviews-fallback" : "no-written-feedback-notice"}
                className="p-5 rounded-2xl border border-dashed border-white/10 bg-white/[0.01] text-center"
              >
                <p className="text-xs text-slate-400 font-medium">
                  No written feedback yet.
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {count === 0 && reviews.length === 0
                    ? "Be the first attendee with a completed ticket to rate this event!"
                    : "Submitted ratings so far are star-only without written comments."}
                </p>
              </div>
            )}

            {reviews.length > 0 && (
              <div
                data-testid="reviews-list"
                className="flex flex-col gap-2.5"
                role="feed"
                aria-label="Attendee feedback reviews"
              >
                {reviews.map((rev) => {
                  const trimmedComment =
                    typeof rev.comment === "string" ? rev.comment.trim() : "";

                  return (
                    <article
                      key={rev.id}
                      role="article"
                      data-testid="review-card-item"
                      aria-label={`Attendee rating ${rev.score} out of 5 stars`}
                      className="p-3.5 rounded-xl bg-[#131127]/60 border border-white/5 flex flex-col gap-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <div
                            className="flex items-center gap-0.5"
                            role="img"
                            aria-label={`Rated ${rev.score} out of 5 stars`}
                          >
                            {[1, 2, 3, 4, 5].map((s) => (
                              <Star
                                key={s}
                                className={`w-3.5 h-3.5 ${
                                  s <= rev.score
                                    ? "fill-amber-400 text-amber-400"
                                    : "text-slate-700 fill-slate-800"
                                }`}
                              />
                            ))}
                          </div>
                          <span className="text-slate-400 text-[11px] font-medium">
                            Verified Attendee
                          </span>
                          {!trimmedComment && (
                            <span
                              data-testid="star-only-label"
                              className="text-[10px] text-slate-500 px-1.5 py-0.5 rounded bg-white/5"
                            >
                              Star rating only
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-slate-500 shrink-0">
                          {new Date(rev.createdAt).toLocaleDateString(undefined, {
                            month: "short",
                            day: "numeric",
                          })}
                        </span>
                      </div>

                      {trimmedComment ? (
                        <p
                          data-testid="review-comment-text"
                          className="text-slate-200 leading-relaxed whitespace-pre-wrap"
                        >
                          {trimmedComment}
                        </p>
                      ) : null}
                    </article>
                  );
                })}
              </div>
            )}

            {reviewsError && (
              <div
                role="alert"
                data-testid="reviews-error-banner"
                className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-300 flex items-center gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                <span>{reviewsError}</span>
              </div>
            )}

            {nextCursor && (
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  data-testid="load-more-reviews-button"
                  disabled={loadingMoreReviews}
                  onClick={handleLoadMoreReviews}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-200 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 cursor-pointer"
                >
                  {loadingMoreReviews ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
                      <span>Loading more...</span>
                    </>
                  ) : (
                    <span>Load More Reviews</span>
                  )}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
