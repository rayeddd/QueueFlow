import type { FC } from 'react';

/**
 * Mobile skeleton loader for EventCard.
 * Matches single-column card dimensions and layout structure.
 */
export const EventCardSkeleton: FC = () => {
  return (
    <div
      aria-hidden="true"
      data-testid="event-card-skeleton"
      className="flex flex-col rounded-2xl sm:rounded-3xl bg-[#131127]/60 border border-white/5 overflow-hidden animate-pulse select-none"
    >
      {/* Cover Skeleton */}
      <div className="h-40 w-full bg-white/[0.04] relative">
        <div className="absolute top-3 left-3 w-16 h-5 rounded-full bg-white/[0.06]" />
        <div className="absolute top-3 right-3 w-20 h-5 rounded-full bg-white/[0.06]" />
      </div>

      {/* Content Skeleton */}
      <div className="p-4 sm:p-5 flex flex-col flex-1 gap-3">
        {/* Title & Status */}
        <div className="flex items-start justify-between gap-2">
          <div className="h-5 w-3/4 bg-white/[0.07] rounded-lg" />
          <div className="h-4 w-12 bg-white/[0.05] rounded-full" />
        </div>

        {/* Host & Rating */}
        <div className="flex items-center justify-between gap-2">
          <div className="h-3.5 w-1/2 bg-white/[0.04] rounded-md" />
          <div className="h-4 w-14 bg-white/[0.05] rounded-full" />
        </div>

        {/* Description snippet */}
        <div className="space-y-1.5 my-1">
          <div className="h-3.5 w-full bg-white/[0.03] rounded-md" />
          <div className="h-3.5 w-4/5 bg-white/[0.03] rounded-md" />
        </div>

        {/* Location & Timezone metadata */}
        <div className="pt-2 border-t border-white/5 space-y-1.5">
          <div className="h-3.5 w-3/5 bg-white/[0.04] rounded-md" />
          <div className="h-3.5 w-2/5 bg-white/[0.04] rounded-md" />
        </div>

        {/* Action Button Skeleton */}
        <div className="mt-2 pt-3 border-t border-white/5">
          <div className="h-11 w-full bg-white/[0.06] rounded-xl" />
        </div>
      </div>
    </div>
  );
};

