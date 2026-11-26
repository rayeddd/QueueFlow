import { useState, useEffect, useId, type FC, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useOptionalNavigation } from '../../context/NavigationContext';
import {
  Star,
  AlertCircle,
  Loader2,
  CheckCircle2,
  Edit3,
  MessageSquare,
  X,
  RefreshCw,
} from 'lucide-react';
import {
  useEventRatings,
  RATING_COMMENT_MAX_LENGTH,
} from '../../hooks/useEventRatings';
import type { RatingSummaryResult, ReviewItem, UserRatingItem } from '../../lib/api';

const STAR_LABELS = ['Poor', 'Fair', 'Good', 'Very Good', 'Excellent'] as const;

function formatReviewDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(new Date(iso));
  } catch {
    return 'Recent visit';
  }
}

export interface StarSelectorProps {
  value: number;
  onChange: (score: number) => void;
  disabled?: boolean;
  label?: string;
}

export const StarSelector: FC<StarSelectorProps> = ({
  value,
  onChange,
  disabled = false,
  label = 'Select a star rating from 1 to 5',
}) => {
  return (
    <div className="space-y-1.5">
      <div
        role="radiogroup"
        aria-label={label}
        data-testid="rating-star-selector"
        className="flex items-center gap-1.5"
      >
        {[1, 2, 3, 4, 5].map((star) => {
          const isSelected = star <= value;
          const isChecked = star === value;
          return (
            <button
              key={star}
              type="button"
              role="radio"
              aria-checked={isChecked}
              aria-label={`${star} ${star === 1 ? 'star' : 'stars'} - ${STAR_LABELS[star - 1]}`}
              data-testid={`star-option-${star}`}
              disabled={disabled}
              onClick={() => onChange(star)}
              className={`min-w-[44px] min-h-[44px] rounded-xl border flex items-center justify-center transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 disabled:opacity-50 ${
                isSelected
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-400'
                  : 'bg-slate-950/70 border-white/10 text-slate-500 hover:border-amber-500/30 hover:text-amber-300'
              }`}
            >
              <Star
                className={`w-5 h-5 ${
                  isSelected ? 'fill-amber-400 text-amber-400' : 'text-slate-500'
                }`}
                aria-hidden="true"
              />
            </button>
          );
        })}
      </div>
      <p className="text-xs text-amber-300 font-medium" data-testid="selected-star-label">
        {value >= 1 && value <= 5
          ? `${value}/5 · ${STAR_LABELS[value - 1]}`
          : 'Tap a star to rate'}
      </p>
    </div>
  );
};

export interface RatingSummaryCardProps {
  average: number;
  count: number;
}

export const RatingSummaryCard: FC<RatingSummaryCardProps> = ({ average, count }) => {
  const safeCount = Math.max(0, Number(count) || 0);
  const safeAvg = safeCount > 0 ? Math.max(0, Number(average) || 0) : 0;

  return (
    <div
      data-testid="mobile-rating-summary-card"
      className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-slate-950/60 border border-white/10"
    >
      <div className="flex items-center gap-3">
        <div className="text-center min-w-[48px]">
          <div
            data-testid="mobile-rating-average"
            className="text-2xl font-black text-white leading-none"
          >
            {safeCount > 0 ? safeAvg.toFixed(1) : '—'}
          </div>
          <span className="text-[10px] text-slate-500 font-medium">out of 5</span>
        </div>

        <div className="h-8 w-px bg-white/10" aria-hidden="true" />

        <div className="space-y-1">
          <div
            className="flex items-center gap-0.5"
            role="img"
            aria-label={
              safeCount > 0
                ? `Average rating ${safeAvg.toFixed(1)} out of 5 stars`
                : 'No ratings yet'
            }
          >
            {[1, 2, 3, 4, 5].map((starIdx) => {
              const filled = safeCount > 0 && starIdx <= Math.round(safeAvg);
              return (
                <Star
                  key={starIdx}
                  className={`w-3.5 h-3.5 ${
                    filled ? 'fill-amber-400 text-amber-400' : 'text-slate-600 fill-slate-800'
                  }`}
                />
              );
            })}
          </div>
          <p className="text-xs text-slate-400 font-medium" data-testid="mobile-rating-count">
            {safeCount === 0
              ? 'No ratings yet'
              : `${safeCount} ${safeCount === 1 ? 'rating' : 'ratings'}`}
          </p>
        </div>
      </div>
    </div>
  );
};

export interface ReviewCardItemProps {
  review: ReviewItem;
}

export const ReviewCardItem: FC<ReviewCardItemProps> = ({ review }) => {
  const hasComment = typeof review.comment === 'string' && review.comment.trim().length > 0;

  return (
    <article
      data-testid={`mobile-review-item-${review.id}`}
      className="p-3.5 rounded-xl bg-slate-950/60 border border-white/10 space-y-2"
    >
      <div className="flex items-center justify-between gap-2">
        <div
          className="flex items-center gap-0.5"
          role="img"
          aria-label={`${review.score} out of 5 stars`}
        >
          {[1, 2, 3, 4, 5].map((starIdx) => (
            <Star
              key={starIdx}
              className={`w-3.5 h-3.5 ${
                starIdx <= review.score
                  ? 'fill-amber-400 text-amber-400'
                  : 'text-slate-600 fill-slate-800'
              }`}
            />
          ))}
        </div>
        <span className="text-[11px] text-slate-500">{formatReviewDate(review.createdAt)}</span>
      </div>

      {hasComment ? (
        <p
          data-testid={`mobile-review-comment-${review.id}`}
          className="text-xs text-slate-200 leading-relaxed whitespace-pre-line break-words"
        >
          {review.comment}
        </p>
      ) : (
        <p
          data-testid={`mobile-review-star-only-${review.id}`}
          className="text-[11px] text-slate-500 italic"
        >
          Star rating only
        </p>
      )}

      <div className="text-[11px] font-medium text-slate-400">Verified Attendee</div>
    </article>
  );
};

export interface RatingFormFieldsProps {
  initialScore?: number;
  initialComment?: string | null;
  isEditing?: boolean;
  submitting: boolean;
  submitError: string | null;
  onSubmit: (score: number, comment: string) => Promise<void>;
  onCancel?: () => void;
}

export const RatingFormFields: FC<RatingFormFieldsProps> = ({
  initialScore = 0,
  initialComment = '',
  isEditing = false,
  submitting,
  submitError,
  onSubmit,
  onCancel,
}) => {
  const commentId = useId();
  const [score, setScore] = useState<number>(initialScore);
  const [comment, setComment] = useState<string>(initialComment ?? '');
  const [localError, setLocalError] = useState<string | null>(null);

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (score < 1 || score > 5) {
      setLocalError('Please choose a star rating from 1 to 5.');
      return;
    }
    setLocalError(null);
    await onSubmit(score, comment);
  };

  const displayError = localError || submitError;

  return (
    <form onSubmit={handleFormSubmit} className="space-y-4">
      <div className="space-y-1.5">
        <span className="block text-xs font-semibold text-slate-200">Your Score</span>
        <StarSelector value={score} onChange={setScore} disabled={submitting} />
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs">
          <label htmlFor={commentId} className="font-semibold text-slate-200">
            Written Review <span className="text-slate-500 font-normal">(optional)</span>
          </label>
          <span
            data-testid="rating-char-counter"
            className={`text-[11px] font-mono ${
              comment.length >= RATING_COMMENT_MAX_LENGTH ? 'text-amber-400' : 'text-slate-400'
            }`}
          >
            {comment.length}/{RATING_COMMENT_MAX_LENGTH}
          </span>
        </div>
        <textarea
          id={commentId}
          value={comment}
          onChange={(e) => setComment(e.target.value.slice(0, RATING_COMMENT_MAX_LENGTH))}
          maxLength={RATING_COMMENT_MAX_LENGTH}
          rows={3}
          disabled={submitting}
          placeholder="Share how your visit went (optional)..."
          className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-white/10 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500 resize-none disabled:opacity-50"
        />
      </div>

      {displayError && (
        <div
          role="alert"
          data-testid="rating-submit-error"
          className="p-3 rounded-xl bg-rose-950/40 border border-rose-500/30 flex items-center gap-2 text-xs text-rose-200"
        >
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{displayError}</span>
        </div>
      )}

      <div className={`grid gap-2.5 ${onCancel ? 'grid-cols-2' : 'grid-cols-1'}`}>
        {onCancel && (
          <button
            type="button"
            disabled={submitting}
            onClick={onCancel}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition-colors disabled:opacity-50"
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          data-testid="rating-submit-button"
          disabled={submitting}
          className="min-h-[44px] px-4 py-2.5 rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 text-white text-xs font-semibold transition-all flex items-center justify-center gap-2 disabled:opacity-50"
        >
          {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          <span>
            {submitting
              ? 'Saving...'
              : isEditing
              ? 'Update Rating'
              : 'Submit Rating'}
          </span>
        </button>
      </div>
    </form>
  );
};

export interface RatingFormModalProps {
  isOpen: boolean;
  eventTitle?: string;
  existingRating: UserRatingItem | null;
  submitting: boolean;
  submitError: string | null;
  onSubmit: (score: number, comment: string) => Promise<void>;
  onClose: () => void;
}

function renderModalLayer(content: ReactNode) {
  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
}

export const RatingFormModal: FC<RatingFormModalProps> = ({
  isOpen,
  eventTitle,
  existingRating,
  submitting,
  submitError,
  onSubmit,
  onClose,
}) => {
  const titleId = useId();
  const nav = useOptionalNavigation();
  useEffect(() => {
    if (!isOpen || !nav) return;
    return nav.registerModal(onClose);
  }, [isOpen, onClose, nav]);

  if (!isOpen) return null;

  return renderModalLayer(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-testid="rating-form-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 pb-[max(1rem,env(safe-area-inset-bottom))] bg-black/75 backdrop-blur-sm"
    >
      <div className="w-full max-w-sm rounded-2xl bg-[#131127] border border-white/15 p-5 shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 id={titleId} className="text-base font-bold text-white">
              {existingRating ? 'Edit Your Rating' : 'Rate Your Visit'}
            </h3>
            {eventTitle && (
              <p className="text-xs text-slate-400 truncate max-w-[240px]">{eventTitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close rating dialog"
            className="min-w-[40px] min-h-[40px] rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <RatingFormFields
          initialScore={existingRating?.score ?? 0}
          initialComment={existingRating?.comment ?? ''}
          isEditing={Boolean(existingRating)}
          submitting={submitting}
          submitError={submitError}
          onSubmit={onSubmit}
          onCancel={onClose}
        />
      </div>
    </div>
  );
};

export interface EventRatingSectionProps {
  eventId: string;
  eventTitle?: string;
  isVisitCompleted?: boolean;
  allowSubmit?: boolean;
  inlineFormWhenEligible?: boolean;
  initialSummary?: RatingSummaryResult | null;
  initialReviews?: ReviewItem[];
  initialNextCursor?: string | null;
  initialLoading?: boolean;
  initialSummaryError?: string | null;
  initialShowModal?: boolean;
}

export const EventRatingSection: FC<EventRatingSectionProps> = ({
  eventId,
  eventTitle,
  isVisitCompleted = false,
  allowSubmit = true,
  inlineFormWhenEligible = false,
  initialSummary = null,
  initialReviews = [],
  initialNextCursor = null,
  initialLoading = false,
  initialSummaryError = null,
  initialShowModal = false,
}) => {
  const {
    average,
    count,
    userRating,
    canRate,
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
  } = useEventRatings({
    eventId,
    initialSummary,
    initialReviews,
    initialNextCursor,
    initialLoading,
    initialSummaryError,
  });

  const [showModal, setShowModal] = useState(initialShowModal);

  const handleOpenModal = () => {
    clearFeedbackNotices();
    setShowModal(true);
  };

  const handleFormSubmit = async (score: number, comment: string) => {
    const ok = await submitRating(score, comment);
    if (ok) {
      setShowModal(false);
    }
  };

  return (
    <section
      data-testid="mobile-event-ratings-section"
      aria-label="Ratings and Reviews"
      className="p-4 sm:p-5 rounded-2xl bg-[#131127]/85 border border-white/10 shadow-xl space-y-4"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400 shrink-0">
            <Star className="w-4 h-4 fill-amber-400 text-amber-400" aria-hidden="true" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-white">Ratings &amp; Reviews</h3>
            <p className="text-[11px] text-slate-400">Verified attendee feedback</p>
          </div>
        </div>

        {(summaryError || reviewsError) && (
          <button
            type="button"
            onClick={() => void reload()}
            aria-label="Retry loading ratings"
            className="min-h-[40px] px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-cyan-300 flex items-center gap-1"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry</span>
          </button>
        )}
      </div>

      {/* Summary Error */}
      {summaryError && (
        <div
          role="alert"
          data-testid="mobile-rating-summary-error"
          className="p-3 rounded-xl bg-rose-950/30 border border-rose-500/30 flex items-center gap-2 text-xs text-rose-200"
        >
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{summaryError}</span>
        </div>
      )}

      {/* Summary Card */}
      {loadingSummary ? (
        <div
          data-testid="mobile-rating-loading"
          aria-busy="true"
          className="p-3.5 rounded-2xl bg-slate-950/60 border border-white/10 flex items-center gap-2.5 text-xs text-slate-400"
        >
          <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
          <span>Loading rating summary...</span>
        </div>
      ) : (
        <RatingSummaryCard average={average} count={count} />
      )}

      {/* Success Notice */}
      {successMessage && (
        <div
          role="status"
          data-testid="mobile-rating-success"
          className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center gap-2 text-xs text-emerald-300"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{successMessage}</span>
        </div>
      )}

      {/* Attendee Rating Eligibility CTA / Saved Rating Card */}
      {allowSubmit && isVisitCompleted && !loadingSummary && (
        <>
          {canRate ? (
            inlineFormWhenEligible ? (
              <div
                data-testid="mobile-inline-rating-form"
                className="p-3.5 rounded-2xl bg-slate-950/70 border border-cyan-500/20 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-cyan-300">
                    {userRating ? 'Update Your Rating' : 'Rate Your Visit'}
                  </span>
                </div>
                <RatingFormFields
                  initialScore={userRating?.score ?? 0}
                  initialComment={userRating?.comment ?? ''}
                  isEditing={Boolean(userRating)}
                  submitting={submitting}
                  submitError={submitError}
                  onSubmit={handleFormSubmit}
                />
              </div>
            ) : userRating ? (
              <div
                data-testid="mobile-user-rating-card"
                className="p-3.5 rounded-2xl bg-indigo-950/30 border border-indigo-500/30 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-300">
                      Your Rating
                    </span>
                    <div
                      className="flex items-center gap-0.5"
                      role="img"
                      aria-label={`Your rating: ${userRating.score} out of 5 stars`}
                    >
                      {[1, 2, 3, 4, 5].map((starIdx) => (
                        <Star
                          key={starIdx}
                          className={`w-3.5 h-3.5 ${
                            starIdx <= userRating.score
                              ? 'fill-amber-400 text-amber-400'
                              : 'text-slate-600 fill-slate-800'
                          }`}
                        />
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    data-testid="edit-rating-button"
                    onClick={handleOpenModal}
                    className="min-h-[44px] px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white flex items-center gap-1.5"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-cyan-300" />
                    <span>Edit Rating</span>
                  </button>
                </div>

                {userRating.comment ? (
                  <p className="text-xs text-slate-200 leading-relaxed whitespace-pre-line">
                    {userRating.comment}
                  </p>
                ) : (
                  <p className="text-[11px] text-slate-400 italic">Star rating only</p>
                )}
              </div>
            ) : (
              <button
                type="button"
                data-testid="rate-your-visit-button"
                onClick={handleOpenModal}
                className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-xs font-semibold transition-all flex items-center justify-center gap-2"
              >
                <Star className="w-4 h-4 fill-amber-400 text-amber-400" aria-hidden="true" />
                <span>Rate your visit</span>
              </button>
            )
          ) : (
            <div
              data-testid="mobile-rating-ineligible-notice"
              className="p-3 rounded-xl bg-slate-950/60 border border-white/10 text-xs text-slate-400"
            >
              Only verified attendees (not event hosts) with a completed visit can submit a rating.
            </div>
          )}
        </>
      )}

      {/* Reviews Feed */}
      {reviewsError && (
        <div
          role="alert"
          data-testid="mobile-reviews-error"
          className="p-3 rounded-xl bg-rose-950/30 border border-rose-500/30 flex items-center gap-2 text-xs text-rose-200"
        >
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{reviewsError}</span>
        </div>
      )}

      {loadingReviews && reviews.length === 0 ? (
        <div
          data-testid="mobile-reviews-loading"
          className="flex items-center gap-2 text-xs text-slate-400 py-2"
        >
          <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
          <span>Loading attendee reviews...</span>
        </div>
      ) : reviews.length === 0 ? (
        <div
          data-testid="mobile-reviews-empty"
          className="p-4 rounded-xl bg-slate-950/40 border border-dashed border-white/10 text-center space-y-1"
        >
          <MessageSquare className="w-5 h-5 text-slate-500 mx-auto" aria-hidden="true" />
          <p className="text-xs font-medium text-slate-300">No reviews yet</p>
          <p className="text-[11px] text-slate-500">
            Completed visit feedback will appear here.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5" data-testid="mobile-reviews-list">
          {reviews.map((review) => (
            <ReviewCardItem key={review.id} review={review} />
          ))}

          {nextCursor && (
            <button
              type="button"
              data-testid="mobile-reviews-load-more"
              onClick={() => void loadMore()}
              disabled={loadingMore}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-200 flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />}
              <span>Load More Reviews</span>
            </button>
          )}
        </div>
      )}

      <RatingFormModal
        isOpen={showModal}
        eventTitle={eventTitle}
        existingRating={userRating}
        submitting={submitting}
        submitError={submitError}
        onSubmit={handleFormSubmit}
        onClose={() => setShowModal(false)}
      />
    </section>
  );
};

export interface EventRatingsModalProps {
  isOpen: boolean;
  eventId: string;
  eventTitle?: string;
  isVisitCompleted?: boolean;
  allowSubmit?: boolean;
  inlineFormWhenEligible?: boolean;
  onClose: () => void;
}

/**
 * Reusable full-featured ratings modal/sheet shared by Explore EventCard and MyActivity history entries.
 */
export const EventRatingsModal: FC<EventRatingsModalProps> = ({
  isOpen,
  eventId,
  eventTitle,
  isVisitCompleted = false,
  allowSubmit = false,
  inlineFormWhenEligible = false,
  onClose,
}) => {
  const headingId = useId();
  const nav = useOptionalNavigation();
  useEffect(() => {
    if (!isOpen || !nav) return;
    return nav.registerModal(onClose);
  }, [isOpen, onClose, nav]);

  if (!isOpen) return null;

  return renderModalLayer(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={headingId}
      data-testid="mobile-event-ratings-modal"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/75 backdrop-blur-sm"
    >
      <div className="w-full max-w-md max-h-[85vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-[#0B0A1A] border border-white/15 p-4 sm:p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id={headingId} className="text-base font-bold text-white truncate">
              {eventTitle || 'Event Feedback'}
            </h2>
            <p className="text-xs text-slate-400">Attendee ratings &amp; verified reviews</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close reviews modal"
            data-testid="close-event-ratings-modal"
            className="min-w-[44px] min-h-[44px] rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <EventRatingSection
          eventId={eventId}
          eventTitle={eventTitle}
          isVisitCompleted={isVisitCompleted}
          allowSubmit={allowSubmit}
          inlineFormWhenEligible={inlineFormWhenEligible}
        />
      </div>
    </div>
  );
};

