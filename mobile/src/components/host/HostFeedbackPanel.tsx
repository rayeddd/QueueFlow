import { useState, useEffect, useCallback, type FC } from 'react';
import { Star, AlertTriangle, Loader2, MessageSquare, RefreshCw } from 'lucide-react';
import { trpc, type ReviewItem } from '../../lib/api';

export interface HostFeedbackPanelProps {
  eventId: string;
}

export function mergeHostReviews(existing: ReviewItem[], incoming: ReviewItem[]): ReviewItem[] {
  const seen = new Set(existing.map((r) => r.id));
  const merged = [...existing];
  for (const item of incoming) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      merged.push(item);
    }
  }
  return merged;
}

function formatReviewDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(new Date(iso));
  } catch {
    return 'Recently';
  }
}

export const HostFeedbackPanel: FC<HostFeedbackPanelProps> = ({ eventId }) => {
  const [average, setAverage] = useState(0);
  const [count, setCount] = useState(0);
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadFeedback = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [summaryRes, reviewsRes] = await Promise.all([
        trpc.ratings.getSummary.query({ eventId }),
        trpc.ratings.listReviews.query({ eventId, limit: 10 }),
      ]);
      const total = Math.max(0, Number(summaryRes.count) || 0);
      setCount(total);
      setAverage(total > 0 ? Math.max(0, Number(summaryRes.average) || 0) : 0);
      setReviews(reviewsRes.reviews || []);
      setNextCursor(reviewsRes.nextCursor ?? null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load attendee feedback.');
    } finally {
      setLoading(false);
    }
  }, [eventId]);

  useEffect(() => {
    void loadFeedback();
  }, [loadFeedback]);

  const handleLoadMore = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    setError(null);
    try {
      const res = await trpc.ratings.listReviews.query({
        eventId,
        limit: 10,
        cursor: nextCursor,
      });
      setReviews((prev) => mergeHostReviews(prev, res.reviews || []));
      setNextCursor(res.nextCursor ?? null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load more reviews.');
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <section
      className="p-4 rounded-2xl bg-[#131127] border border-white/10 space-y-3.5 shadow-xl"
      data-testid="host-feedback-panel"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
          <h3 className="text-sm font-bold text-white">Attendee Feedback</h3>
        </div>
        <div className="flex items-center gap-2 px-2.5 py-1 rounded-xl bg-[#0B0A1A]/70 border border-white/10 text-xs">
          <span className="font-black text-white" data-testid="host-feedback-average">
            {count > 0 ? average.toFixed(1) : '—'}
          </span>
          <span className="text-slate-400" data-testid="host-feedback-count">
            ({count})
          </span>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          data-testid="host-feedback-error"
          className="p-3 rounded-xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200 flex items-center justify-between gap-2"
        >
          <span className="flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{error}</span>
          </span>
          <button
            type="button"
            onClick={() => void loadFeedback()}
            className="min-h-[36px] px-2.5 py-1 rounded-lg bg-white/10 text-white text-[11px] font-semibold shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {loading ? (
        <div
          className="flex items-center gap-2 text-xs text-slate-400 py-3"
          data-testid="host-feedback-loading"
        >
          <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
          <span>Loading attendee feedback...</span>
        </div>
      ) : reviews.length === 0 ? (
        <div
          className="p-4 rounded-xl bg-[#0B0A1A]/60 border border-white/5 text-center space-y-1"
          data-testid="host-feedback-empty"
        >
          <MessageSquare className="w-5 h-5 text-slate-500 mx-auto" />
          <p className="text-xs font-semibold text-slate-300">No attendee reviews yet</p>
          <p className="text-[11px] text-slate-500">
            Verified attendee ratings and anonymized comments will appear here.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5" data-testid="host-feedback-list">
          {reviews.map((rev) => (
            <article
              key={rev.id}
              data-testid={`host-review-item-${rev.id}`}
              className="p-3 rounded-xl bg-[#0B0A1A]/70 border border-white/10 space-y-1.5 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-0.5" aria-label={`${rev.score} out of 5 stars`}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <Star
                      key={n}
                      className={`w-3.5 h-3.5 ${
                        n <= rev.score ? 'fill-amber-400 text-amber-400' : 'text-slate-600'
                      }`}
                    />
                  ))}
                </div>
                <span className="text-[11px] text-slate-400">{formatReviewDate(rev.createdAt)}</span>
              </div>
              {rev.comment && <p className="text-slate-200 leading-relaxed">{rev.comment}</p>}
            </article>
          ))}

          {nextCursor && (
            <button
              type="button"
              disabled={loadingMore}
              onClick={() => void handleLoadMore()}
              data-testid="host-feedback-load-more"
              className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-200"
            >
              {loadingMore ? 'Loading...' : 'Load More Reviews'}
            </button>
          )}
        </div>
      )}
    </section>
  );
};

