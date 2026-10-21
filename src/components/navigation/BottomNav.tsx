"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Compass, Sparkles, Ticket, PlusCircle } from "lucide-react";
import { getLatestActiveTicketPointer, type ActiveTicketPointer } from "@/lib/tickets/storage";

export function BottomNav() {
  const pathname = usePathname();
  const [activeTicket, setActiveTicket] = useState<ActiveTicketPointer | null>(null);

  useEffect(() => {
    const handle = requestAnimationFrame(() => {
      setActiveTicket(getLatestActiveTicketPointer());
    });
    return () => cancelAnimationFrame(handle);
  }, [pathname]);

  const isExplore = pathname === "/" || pathname === "/events";
  const isChat = pathname === "/chat";
  const isTicket = pathname?.startsWith("/ticket");
  const isHost = pathname?.startsWith("/host");

  const ticketHref = activeTicket
    ? `/ticket/${activeTicket.eventId}/${activeTicket.ticketId}`
    : "/events";

  return (
    <nav
      aria-label="Mobile Navigation"
      className="fixed bottom-0 left-0 right-0 z-40 md:hidden bg-[#131127]/90 backdrop-blur-xl border-t border-white/10 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 px-3 shadow-2xl transition-all"
    >
      <div className="grid grid-cols-4 items-center justify-between max-w-md mx-auto">
        {/* 1. Explore */}
        <Link
          href="/"
          className={`flex flex-col items-center justify-center min-h-[44px] min-w-[44px] py-1 gap-1 text-[11px] font-medium transition-colors ${
            isExplore
              ? "text-cyan-400"
              : "text-slate-400 hover:text-slate-200 active:text-cyan-400"
          }`}
          aria-current={isExplore ? "page" : undefined}
        >
          <div className="relative">
            <Compass className="w-5 h-5 transition-transform active:scale-90" />
            {isExplore && (
              <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-cyan-400 shadow-[0_0_6px_rgba(6,182,212,0.8)]" />
            )}
          </div>
          <span>Explore</span>
        </Link>

        {/* 2. AI Assistant */}
        <Link
          href="/chat"
          className={`flex flex-col items-center justify-center min-h-[44px] min-w-[44px] py-1 gap-1 text-[11px] font-medium transition-colors ${
            isChat
              ? "text-cyan-400"
              : "text-slate-400 hover:text-slate-200 active:text-cyan-400"
          }`}
          aria-current={isChat ? "page" : undefined}
        >
          <div className="relative">
            <Sparkles className="w-5 h-5 transition-transform active:scale-90" />
            {isChat && (
              <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-cyan-400 shadow-[0_0_6px_rgba(6,182,212,0.8)]" />
            )}
          </div>
          <span>Assistant</span>
        </Link>

        {/* 3. My Ticket */}
        <Link
          href={ticketHref}
          className={`flex flex-col items-center justify-center min-h-[44px] min-w-[44px] py-1 gap-1 text-[11px] font-medium transition-colors relative ${
            isTicket
              ? "text-cyan-400"
              : "text-slate-400 hover:text-slate-200 active:text-cyan-400"
          }`}
          aria-current={isTicket ? "page" : undefined}
        >
          <div className="relative">
            <Ticket className="w-5 h-5 transition-transform active:scale-90" />
            {activeTicket?.displayToken && (
              <span className="absolute -top-1.5 -right-3 px-1.5 py-0.2 rounded-full text-[9px] font-bold bg-cyan-500 text-cyan-950 font-mono shadow-[0_0_8px_rgba(6,182,212,0.6)]">
                {activeTicket.displayToken}
              </span>
            )}
            {isTicket && (
              <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-cyan-400 shadow-[0_0_6px_rgba(6,182,212,0.8)]" />
            )}
          </div>
          <span>My Ticket</span>
        </Link>

        {/* 4. Host Hub */}
        <Link
          href="/host/new"
          className={`flex flex-col items-center justify-center min-h-[44px] min-w-[44px] py-1 gap-1 text-[11px] font-medium transition-colors ${
            isHost
              ? "text-cyan-400"
              : "text-slate-400 hover:text-slate-200 active:text-cyan-400"
          }`}
          aria-current={isHost ? "page" : undefined}
        >
          <div className="relative">
            <PlusCircle className="w-5 h-5 transition-transform active:scale-90" />
            {isHost && (
              <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-cyan-400 shadow-[0_0_6px_rgba(6,182,212,0.8)]" />
            )}
          </div>
          <span>Host</span>
        </Link>
      </div>
    </nav>
  );
}
