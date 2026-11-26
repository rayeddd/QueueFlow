import { useState, type FC } from 'react';
import { Users, Calendar, MapPin, Clock, User, Star, HelpCircle, ArrowRight } from 'lucide-react';
import { QueueFlowLogo } from '../brand/QueueFlowLogo';
import { EventRatingsModal } from '../ratings/EventRatingSection';
import { useOptionalNavigation } from '../../context/NavigationContext';
import {
  type DiscoveryEventItem,
  isAppointmentEvent,
  isLiveQueueEvent,
} from '../../lib/api';

export interface EventCardProps {
  event: DiscoveryEventItem;
}

/**
 * Mobile-optimized event discovery card.
 * Single-column layout adhering to QueueFlow dark midnight brand tokens and touch constraints.
 */
export const EventCard: FC<EventCardProps> = ({ event }) => {
  const [imageError, setImageError] = useState(false);
  const [showReviews, setShowReviews] = useState(false);
  const nav = useOptionalNavigation();

  const isAppointment = isAppointmentEvent(event);
  const isLiveQueue = isLiveQueueEvent(event);
  const isActive = event.status === 'ACTIVE';

  const openDetails = () => {
    nav?.pushRoute({ name: 'event-detail', eventId: event.id });
  };

  const showCoverImage = Boolean(event.coverImageUrl) && !imageError;

  return (
    <article
      data-testid={`event-card-${event.id}`}
      className="group relative flex flex-col rounded-2xl sm:rounded-3xl bg-[#131127]/80 hover:bg-[#131127] border border-white/10 hover:border-cyan-500/30 overflow-hidden shadow-xl transition-all duration-300"
    >
      {/* Visual Header / Cover Image Area */}
      <div className="relative h-40 w-full bg-slate-900 overflow-hidden">
        {showCoverImage ? (
          <img
            src={event.coverImageUrl!}
            alt={event.title}
            onError={() => setImageError(true)}
            className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
          />
        ) : (
          <div
            data-testid={`event-card-fallback-${event.id}`}
            className="w-full h-full bg-gradient-to-br from-indigo-950 via-[#131127] to-cyan-950 flex items-center justify-center"
          >
            <QueueFlowLogo variant="icon" size="sm" />
          </div>
        )}

        {/* Gradient Scrim for Contrast */}
        <div className="absolute inset-0 bg-gradient-to-t from-[#131127] via-transparent to-black/40 pointer-events-none" />

        {/* Category Pill (Top Left) */}
        <div className="absolute top-3 left-3">
          <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-black/60 backdrop-blur-md text-cyan-300 border border-white/15 uppercase tracking-wider shadow-sm">
            {event.category || 'General'}
          </span>
        </div>

        {/* Mode Badge (Top Right) */}
        <div className="absolute top-3 right-3">
          {isAppointment ? (
            <span
              data-testid={`event-mode-appointment-${event.id}`}
              className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-indigo-600/90 text-indigo-50 border border-indigo-400/30 uppercase tracking-wider flex items-center gap-1 shadow-md"
            >
              <Calendar className="w-3 h-3 text-indigo-200" />
              <span>Appointment</span>
            </span>
          ) : isLiveQueue ? (
            <span
              data-testid={`event-mode-walkin-${event.id}`}
              className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-cyan-500 text-cyan-950 uppercase tracking-wider flex items-center gap-1 shadow-md shadow-cyan-950/40"
            >
              <Users className="w-3 h-3 text-cyan-950" />
              <span>Live Queue</span>
            </span>
          ) : (
            <span
              data-testid={`event-mode-other-${event.id}`}
              className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-slate-700/80 text-slate-300 border border-white/10 uppercase tracking-wider flex items-center gap-1 shadow-md"
            >
              <HelpCircle className="w-3 h-3 text-slate-400" />
              <span>{event.supportedModes[0] || 'Standard'}</span>
            </span>
          )}
        </div>
      </div>

      {/* Content Area */}
      <div className="p-4 sm:p-5 flex flex-col flex-1">
        {/* Title & Status */}
        <div className="flex items-start justify-between gap-2 mb-1.5">
          <h3 className="text-base sm:text-lg font-bold text-white group-hover:text-cyan-300 transition-colors line-clamp-1 leading-snug">
            {event.title}
          </h3>
          {isActive ? (
            <span
              data-testid={`event-status-active-${event.id}`}
              className="shrink-0 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              Active
            </span>
          ) : (
            <span
              data-testid={`event-status-inactive-${event.id}`}
              className="shrink-0 inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-500/10 text-slate-400 border border-slate-500/20"
            >
              Inactive
            </span>
          )}
        </div>

        {/* Host line & Aggregate Rating */}
        <div className="flex items-center justify-between gap-2 mb-2.5 text-xs text-slate-400">
          <p className="flex items-center gap-1.5 truncate">
            <User className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <span className="truncate">Hosted by {event.hostDisplayName}</span>
          </p>

          <button
            type="button"
            data-testid={`event-card-rating-${event.id}`}
            onClick={() => setShowReviews(true)}
            aria-label={`View ratings and reviews for ${event.title}`}
            className={`shrink-0 inline-flex items-center gap-1 min-h-[32px] px-2.5 py-1 rounded-full text-[11px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
              event.ratingMetrics && event.ratingMetrics.count > 0
                ? 'font-semibold text-amber-400 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/20'
                : 'font-medium text-slate-400 bg-white/5 hover:bg-white/10 border border-white/10'
            }`}
          >
            <Star
              className={`w-3 h-3 ${
                event.ratingMetrics && event.ratingMetrics.count > 0
                  ? 'fill-amber-400 text-amber-400'
                  : 'text-slate-400'
              }`}
              aria-hidden="true"
            />
            {event.ratingMetrics && event.ratingMetrics.count > 0 ? (
              <>
                <span>{event.ratingMetrics.average.toFixed(1)}</span>
                <span className="text-slate-300 font-normal">({event.ratingMetrics.count})</span>
              </>
            ) : (
              <span>Reviews</span>
            )}
          </button>
        </div>

        {/* Description snippet */}
        <p className="text-xs sm:text-sm text-slate-300 line-clamp-2 mb-3 leading-relaxed">
          {event.description || 'No description provided.'}
        </p>

        {/* Metadata info: Location & Timezone */}
        <div className="mt-auto space-y-1.5 pt-2 border-t border-white/5 text-xs text-slate-300">
          {event.location?.placeName && (
            <div className="flex items-center gap-2 text-slate-300">
              <MapPin className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <span className="truncate">{event.location.placeName}</span>
            </div>
          )}

          {event.schedule?.timezone && (
            <div className="flex items-center gap-2 text-slate-400">
              <Clock className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
              <span className="truncate">Timezone: {event.schedule.timezone}</span>
            </div>
          )}
        </div>

        {/* Action Button: Open Event Details */}
        <div className="mt-3 pt-3 border-t border-white/5">
          <button
            type="button"
            onClick={openDetails}
            data-testid={`event-card-open-${event.id}`}
            aria-label={`View details for ${event.title}`}
            className={`w-full min-h-[44px] py-2.5 px-4 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-between gap-2 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 ${
              isAppointment
                ? 'bg-indigo-600/25 hover:bg-indigo-600/35 text-indigo-100 border border-indigo-500/35'
                : 'bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-100 border border-cyan-500/35'
            }`}
          >
            <span className="flex items-center gap-2">
              {isAppointment ? (
                <Calendar className="w-4 h-4 text-indigo-300 shrink-0" />
              ) : (
                <Users className="w-4 h-4 text-cyan-300 shrink-0" />
              )}
              <span>View Event Details</span>
            </span>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </button>
        </div>
      </div>

      {showReviews && (
        <EventRatingsModal
          isOpen={true}
          eventId={event.id}
          eventTitle={event.title}
          allowSubmit={false}
          isVisitCompleted={false}
          onClose={() => setShowReviews(false)}
        />
      )}
    </article>
  );
};

