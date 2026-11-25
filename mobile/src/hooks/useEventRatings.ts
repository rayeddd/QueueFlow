import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth, type AuthContextValue } from '../context/AuthContext';
import { getMobileFirebaseClient } from '../lib/firebase';
import {
  trpc,
  type RatingSummaryResult,
  type ReviewItem,
  type UserRatingItem,
} from '../lib/api';

export const RATING_COMMENT_MAX_LENGTH = 500;

/**
 * Deduplicates paginated review pages by opaque review ID, preserving order.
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

/**
 * Formats rating API errors into clean, user-facing messages without leaking raw internals.
 */
export function formatRatingError(err: unknown): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  const lower = raw.toLowerCase();

  if (lower.includes('hosts cannot rate') || lower.includes('own event')) {
    return 'Event hosts cannot rate their own event.';
  }
  if (lower.includes('completed ticket') || lower.includes('eligible')) {
    return 'Only attendees with a completed visit for this event can submit a rating.';
  }
  if (lower.includes('unauthorized') || lower.includes('sign in') || lower.includes('token')) {
    return 'Please wait a moment for your session to refresh and try again.';
  }
  if (lower.includes('cursor')) {
    return 'Unable to load older reviews right now. Please refresh and try again.';
  }
  if (
    lower.includes('network') ||
    lower.includes('failed to fetch') ||
    lower.includes('fetch failed') ||
    lower.includes('timeout')
  ) {
    return 'Network connection error. Please check your connection and try again.';
  }
  if (lower.includes('not found')) {
    return 'This event could not be found.';
  }

  return raw && raw.length <= 160
    ? raw
    : 'Unable to complete rating request right now. Please try again.';
}

export interface UseEventRatingsOptions {
  eventId: string;
  enabled?: boolean;
  initialSummary?: RatingSummaryResult | null;
  initialReviews?: ReviewItem[];
  initialNextCursor?: string | null;
  initialLoading?: boolean;
  initialSummaryError?: string | null;
}

export interface UseEventRatingsResult {
  average: number;
  count: number;
  userRating: UserRatingItem | null;
  canRate: boolean;
  eligibleTicketId: string | null;
  reviews: ReviewItem[];
  nextCursor: string | null;
  loadingSummary: boolean;
  loadingReviews: boolean;
  loadingMore: boolean;
  submitting: boolean;
  summaryError: string | null;
  reviewsError: string | null;
  submitError: string | null;
  successMessage: string | null;
  submitRating: (score: number, comment?: string) => Promise<boolean>;
  loadMore: () => Promise<void>;
  reload: () => Promise<void>;
  clearFeedbackNotices: () => void;
}

export function useEventRatings({
  eventId,
  enabled = true,
  initialSummary = null,
  initialReviews = [],
  initialNextCursor = null,
  initialLoading = false,
  initialSummaryError = null,
}: UseEventRatingsOptions): UseEventRatingsResult {
  let authContext: AuthContextValue | null = null;
  try {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    authContext = useAuth();
  } catch {
    authContext = null;
  }
  const userUid = authContext?.user?.uid ?? null;

  const [average, setAverage] = useState<number>(
    initialSummary && initialSummary.count > 0 ? Math.max(0, Number(initialSummary.average) || 0) : 0
  );
  const [count, setCount] = useState<number>(
    initialSummary ? Math.max(0, Number(initialSummary.count) || 0) : 0
  );
  const [userRating, setUserRating] = useState<UserRatingItem | null>(
    initialSummary?.userRating ?? null
  );
  const [canRate, setCanRate] = useState<boolean>(Boolean(initialSummary?.canRate));
  const [eligibleTicketId, setEligibleTicketId] = useState<string | null>(
    initialSummary?.eligibleTicketId ?? null
  );

  const [reviews, setReviews] = useState<ReviewItem[]>(initialReviews);
  const [nextCursor, setNextCursor] = useState<string | null>(initialNextCursor);

  const [loadingSummary, setLoadingSummary] = useState<boolean>(initialLoading);
  const [loadingReviews, setLoadingReviews] = useState<boolean>(initialLoading);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);

  const [summaryError, setSummaryError] = useState<string | null>(initialSummaryError);
  const [reviewsError, setReviewsError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const requestSeqRef = useRef(0);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const applyFetchResults = useCallback(
    (
      summaryOutcome: PromiseSettledResult<RatingSummaryResult>,
      reviewsOutcome: PromiseSettledResult<{ reviews: ReviewItem[]; nextCursor: string | null }>
    ) => {
      if (summaryOutcome.status === 'fulfilled') {
        const s = summaryOutcome.value;
        const nextCount = Math.max(0, Number(s.count) || 0);
        setCount(nextCount);
        setAverage(nextCount > 0 ? Math.max(0, Number(s.average) || 0) : 0);
        setUserRating(s.userRating ?? null);
        setCanRate(Boolean(s.canRate));
        setEligibleTicketId(s.eligibleTicketId ?? null);
        setSummaryError(null);
      } else {
        setSummaryError(formatRatingError(summaryOutcome.reason));
      }

      if (reviewsOutcome.status === 'fulfilled') {
        setReviews(reviewsOutcome.value.reviews);
        setNextCursor(reviewsOutcome.value.nextCursor ?? null);
        setReviewsError(null);
      } else {
        setReviewsError(formatRatingError(reviewsOutcome.reason));
      }

      setLoadingSummary(false);
      setLoadingReviews(false);
    },
    []
  );

  const reload = useCallback(async () => {
    if (!eventId || !enabled) return;

    const seq = ++requestSeqRef.current;
    setLoadingSummary(true);
    setLoadingReviews(true);
    setSummaryError(null);
    setReviewsError(null);

    const [summaryOutcome, reviewsOutcome] = await Promise.allSettled([
      trpc.ratings.getSummary.query({ eventId }),
      trpc.ratings.listReviews.query({ eventId, limit: 10 }),
    ]);

    if (!isMountedRef.current || seq !== requestSeqRef.current) return;
    applyFetchResults(summaryOutcome, reviewsOutcome);
  }, [eventId, enabled, applyFetchResults]);

  useEffect(() => {
    if (!enabled || !eventId) return;
    if (initialSummary || initialReviews.length > 0 || initialSummaryError) return;

    let cancelled = false;
    const seq = ++requestSeqRef.current;

    void Promise.allSettled([
      trpc.ratings.getSummary.query({ eventId }),
      trpc.ratings.listReviews.query({ eventId, limit: 10 }),
    ]).then(([summaryOutcome, reviewsOutcome]) => {
      if (cancelled || !isMountedRef.current || seq !== requestSeqRef.current) return;
      applyFetchResults(summaryOutcome, reviewsOutcome);
    });

    return () => {
      cancelled = true;
    };
  }, [enabled, eventId, userUid, applyFetchResults, initialSummary, initialReviews.length, initialSummaryError]);

  const loadMore = useCallback(async () => {
    if (!eventId || !nextCursor || loadingMore) return;
    setLoadingMore(true);
    setReviewsError(null);
    try {
      const page = await trpc.ratings.listReviews.query({
        eventId,
        limit: 10,
        cursor: nextCursor,
      });
      if (!isMountedRef.current) return;
      setReviews((prev) => mergePaginatedReviews(prev, page.reviews));
      setNextCursor(page.nextCursor ?? null);
    } catch (err: unknown) {
      if (!isMountedRef.current) return;
      setReviewsError(formatRatingError(err));
    } finally {
      if (isMountedRef.current) setLoadingMore(false);
    }
  }, [eventId, nextCursor, loadingMore]);

  const ensureAuthToken = useCallback(
    async (forceRefresh = false): Promise<string | null> => {
      if (authContext?.ensureAnonymousUser && !authContext.user) {
        await authContext.ensureAnonymousUser();
      }
      if (authContext?.getIdToken) {
        return await authContext.getIdToken(forceRefresh);
      }
      const { auth } = getMobileFirebaseClient();
      if (auth?.currentUser) {
        return await auth.currentUser.getIdToken(forceRefresh);
      }
      return null;
    },
    [authContext]
  );

  const submitRating = useCallback(
    async (score: number, comment?: string): Promise<boolean> => {
      if (!eventId || submitting) return false;
      setSubmitting(true);
      setSubmitError(null);
      setSuccessMessage(null);

      const cleanComment = comment ? comment.trim().slice(0, RATING_COMMENT_MAX_LENGTH) : undefined;

      try {
        await ensureAuthToken(false);

        let res;
        try {
          res = await trpc.ratings.submit.mutate({
            eventId,
            score,
            comment: cleanComment || undefined,
          });
        } catch (firstErr: unknown) {
          const msg = firstErr instanceof Error ? firstErr.message.toLowerCase() : '';
          if (msg.includes('unauthorized')) {
            await ensureAuthToken(true);
            res = await trpc.ratings.submit.mutate({
              eventId,
              score,
              comment: cleanComment || undefined,
            });
          } else {
            throw firstErr;
          }
        }

        if (!isMountedRef.current) return true;

        const nextCount = Math.max(0, Number(res.metrics.count) || 0);
        setCount(nextCount);
        setAverage(nextCount > 0 ? Math.max(0, Number(res.metrics.average) || 0) : 0);
        setUserRating((prev) => ({
          score: res.score,
          comment: res.comment,
          createdAt: prev?.createdAt || new Date().toISOString(),
          updatedAt: res.isUpdate ? new Date().toISOString() : null,
        }));
        setCanRate(true);
        setSuccessMessage(
          res.isUpdate
            ? 'Your rating has been updated.'
            : 'Thank you for rating your visit!'
        );

        // Authoritatively refresh summary and first page of reviews
        try {
          const [summaryRes, reviewsRes] = await Promise.all([
            trpc.ratings.getSummary.query({ eventId }),
            trpc.ratings.listReviews.query({ eventId, limit: 10 }),
          ]);
          if (isMountedRef.current) {
            const refreshedCount = Math.max(0, Number(summaryRes.count) || 0);
            setCount(refreshedCount);
            setAverage(
              refreshedCount > 0 ? Math.max(0, Number(summaryRes.average) || 0) : 0
            );
            setUserRating((prev) =>
              summaryRes.userRating ?? {
                score: res.score,
                comment: res.comment,
                createdAt: prev?.createdAt || new Date().toISOString(),
                updatedAt: res.isUpdate ? new Date().toISOString() : null,
              }
            );
            setCanRate(Boolean(summaryRes.canRate));
            setEligibleTicketId(summaryRes.eligibleTicketId ?? null);
            setReviews(reviewsRes.reviews);
            setNextCursor(reviewsRes.nextCursor ?? null);
          }
        } catch {
          // Submit already succeeded; keep authoritative mutation metrics
        }

        return true;
      } catch (err: unknown) {
        if (!isMountedRef.current) return false;
        setSubmitError(formatRatingError(err));
        return false;
      } finally {
        if (isMountedRef.current) setSubmitting(false);
      }
    },
    [eventId, submitting, ensureAuthToken]
  );

  const clearFeedbackNotices = useCallback(() => {
    setSubmitError(null);
    setSuccessMessage(null);
  }, []);

  return {
    average,
    count,
    userRating,
    canRate,
    eligibleTicketId,
    reviews,
    nextCursor,
    loadingSummary,
    loadingReviews,
    loadingMore,
    submitting,
    summaryError,
    reviewsError,
    submitError,
    successMessage,
    submitRating,
    loadMore,
    reload,
    clearFeedbackNotices,
  };
}
