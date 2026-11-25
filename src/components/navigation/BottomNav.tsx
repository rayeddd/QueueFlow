"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "framer-motion";
import { Compass, Ticket, Layers, User } from "lucide-react";
import { QF_SPRING } from "@/lib/motion/presets";
import { getLatestActiveTicketPointer, type ActiveTicketPointer } from "@/lib/tickets/storage";

const ACTIVE_DOT_CLASS =
  "absolute -bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-cyan-400 shadow-[0_0_6px_rgba(6,182,212,0.8)]";

function NavActiveDot({ supportsMotion }: { supportsMotion: boolean }) {
  if (!supportsMotion) {
    return <span className={ACTIVE_DOT_CLASS} aria-hidden="true" />;
  }
  return (
    <motion.span
      layoutId="bottom-nav-active-dot"
      transition={QF_SPRING}
      className={ACTIVE_DOT_CLASS}
      aria-hidden="true"
    />
  );
}

export function BottomNav({
  initialActiveTicket,
}: {
  initialActiveTicket?: ActiveTicketPointer | null;
} = {}) {
  const pathname = usePathname();
  const [activeTicket, setActiveTicket] = useState<ActiveTicketPointer | null>(
    initialActiveTicket ?? null
  );

  useEffect(() => {
    const handle = requestAnimationFrame(() => {
      setActiveTicket(getLatestActiveTicketPointer());
    });
    return () => cancelAnimationFrame(handle);
  }, [pathname]);

  const isDiscover = pathname === "/" || pathname === "/events";
  const isActivity = pathname === "/activity" || Boolean(pathname?.startsWith("/ticket"));
  const isHost = Boolean(pathname?.startsWith("/host"));
  const isProfile = pathname === "/profile";
  const supportsMotion =
    typeof window === "undefined" || typeof window.addEventListener === "function";

  return (
    <nav
      aria-label="Mobile Navigation"
      className="fixed bottom-0 left-0 right-0 z-40 md:hidden bg-[#131127]/90 backdrop-blur-xl border-t border-white/10 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 px-3 shadow-2xl transition-all"
    >
      <div className="grid grid-cols-4 items-center justify-between max-w-md mx-auto">
        {/* 1. Discover */}
        <Link
          href="/"
          className={`flex flex-col items-center justify-center min-h-[44px] min-w-[44px] py-1 gap-1 text-[11px] font-medium transition-colors ${
            isDiscover
              ? "text-cyan-400 font-semibold"
              : "text-slate-400 hover:text-slate-200 active:text-cyan-400"
          }`}
          aria-current={isDiscover ? "page" : undefined}
        >
          <div className="relative">
            <Compass className="w-5 h-5 transition-transform active:scale-90" />
            {isDiscover && <NavActiveDot supportsMotion={supportsMotion} />}
          </div>
          <span>Discover</span>
        </Link>

        {/* 2. My Activity (with Active Ticket token badge when available) */}
        <Link
          href="/activity"
          className={`flex flex-col items-center justify-center min-h-[44px] min-w-[44px] py-1 gap-1 text-[11px] font-medium transition-colors relative ${
            isActivity
              ? "text-cyan-400 font-semibold"
              : "text-slate-400 hover:text-slate-200 active:text-cyan-400"
          }`}
          aria-current={isActivity ? "page" : undefined}
        >
          <div className="relative">
            <Ticket className="w-5 h-5 transition-transform active:scale-90" />
            {activeTicket?.displayToken && (
              <span className="absolute -top-1.5 -right-3 px-1.5 py-0.2 rounded-full text-[9px] font-bold bg-cyan-500 text-cyan-950 font-mono shadow-[0_0_8px_rgba(6,182,212,0.6)]">
                {activeTicket.displayToken}
              </span>
            )}
            {isActivity && <NavActiveDot supportsMotion={supportsMotion} />}
          </div>
          <span>Activity</span>
        </Link>

        {/* 3. Host Hub (active for /host, /host/new, /host/[eventId]) */}
        <Link
          href="/host"
          className={`flex flex-col items-center justify-center min-h-[44px] min-w-[44px] py-1 gap-1 text-[11px] font-medium transition-colors ${
            isHost
              ? "text-cyan-400 font-semibold"
              : "text-slate-400 hover:text-slate-200 active:text-cyan-400"
          }`}
          aria-current={isHost ? "page" : undefined}
        >
          <div className="relative">
            <Layers className="w-5 h-5 transition-transform active:scale-90" />
            {isHost && <NavActiveDot supportsMotion={supportsMotion} />}
          </div>
          <span>Host Hub</span>
        </Link>

        {/* 4. Profile */}
        <Link
          href="/profile"
          className={`flex flex-col items-center justify-center min-h-[44px] min-w-[44px] py-1 gap-1 text-[11px] font-medium transition-colors ${
            isProfile
              ? "text-cyan-400 font-semibold"
              : "text-slate-400 hover:text-slate-200 active:text-cyan-400"
          }`}
          aria-current={isProfile ? "page" : undefined}
        >
          <div className="relative">
            <User className="w-5 h-5 transition-transform active:scale-90" />
            {isProfile && <NavActiveDot supportsMotion={supportsMotion} />}
          </div>
          <span>Profile</span>
        </Link>
      </div>
    </nav>
  );
}
