import React from "react";

export function EventCardSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="flex flex-col rounded-3xl bg-[#131127]/60 border border-white/5 overflow-hidden animate-pulse select-none"
    >
      {/* Cover Skeleton */}
      <div className="h-44 w-full bg-white/[0.04] relative">
        <div className="absolute top-3.5 left-3.5 w-16 h-6 rounded-full bg-white/[0.06]" />
        <div className="absolute top-3.5 right-3.5 w-20 h-6 rounded-full bg-white/[0.06]" />
      </div>

      {/* Content Skeleton */}
      <div className="p-5 flex flex-col flex-1 gap-3">
        {/* Title */}
        <div className="space-y-2">
          <div className="h-5 w-3/4 bg-white/[0.07] rounded-lg" />
          <div className="h-3.5 w-full bg-white/[0.03] rounded-md" />
          <div className="h-3.5 w-4/5 bg-white/[0.03] rounded-md" />
        </div>

        {/* Location & Host meta */}
        <div className="mt-2 space-y-2">
          <div className="h-4 w-1/2 bg-white/[0.04] rounded-md" />
          <div className="h-4 w-2/5 bg-white/[0.04] rounded-md" />
        </div>

        {/* Live Wait Info / Mode Chip Placeholder */}
        <div className="mt-2 h-7 w-1/3 bg-white/[0.04] rounded-xl" />

        {/* Action Button Skeleton */}
        <div className="mt-4 pt-3 border-t border-white/5 flex items-center justify-between">
          <div className="h-4 w-24 bg-white/[0.05] rounded-md" />
          <div className="h-9 w-28 bg-white/[0.08] rounded-xl" />
        </div>
      </div>
    </div>
  );
}
