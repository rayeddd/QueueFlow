"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  User,
  Shield,
  Ticket,
  Sparkles,
  ChevronRight,
  Compass,
  Info,
  Layers,
} from "lucide-react";
import { onAuthStateChanged, signInAnonymously, type User as FirebaseUser } from "firebase/auth";
import { getFirebaseClient } from "@/lib/firebase/client";
import { QueueFlowLogo } from "@/components/brand/QueueFlowLogo";
import { BottomNav } from "@/components/navigation/BottomNav";

export default function ProfileClient() {
  const [currentUser, setCurrentUser] = useState<FirebaseUser | null>(null);
  const [authReady, setAuthReady] = useState(false);

  useEffect(() => {
    const { auth } = getFirebaseClient();
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (user) {
        setCurrentUser(user);
        setAuthReady(true);
        return;
      }
      try {
        const cred = await signInAnonymously(auth);
        setCurrentUser(cred.user);
        setAuthReady(true);
      } catch (err) {
        console.error("Auth init error in profile", err);
      }
    });

    return () => unsubscribe();
  }, []);

  return (
    <div className="min-h-screen bg-[#0B0A1A] text-slate-100 flex flex-col font-sans selection:bg-cyan-500/30 selection:text-cyan-200">
      {/* Background Ambient Glow */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
        <div className="absolute -top-40 left-1/2 -translate-x-1/2 w-[600px] h-[500px] bg-cyan-500/10 rounded-full blur-[140px]" />
        <div className="absolute top-1/3 -right-40 w-[450px] h-[450px] bg-indigo-600/10 rounded-full blur-[140px]" />
      </div>

      {/* Header */}
      <header className="relative z-10 w-full border-b border-white/5 bg-[#131127]/80 backdrop-blur-md sticky top-0">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link href="/" aria-label="QueueFlow Home">
            <QueueFlowLogo variant="full" size="md" showTagline={false} />
          </Link>
          <div className="flex items-center gap-2">
            <Link
              href="/"
              className="text-xs sm:text-sm font-semibold text-slate-300 hover:text-white px-3 py-2 min-h-[44px] flex items-center gap-1.5 transition-colors"
            >
              <Compass className="w-4 h-4 text-cyan-400" />
              <span>Explore</span>
            </Link>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 flex-1 max-w-3xl mx-auto w-full px-4 sm:px-6 py-6 sm:py-8 flex flex-col gap-6 pb-28 md:pb-12">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
            Account Profile
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Manage your session identity and access both your hosted events and attendee tickets.
          </p>
        </div>

        {/* Identity Card */}
        <div className="p-5 sm:p-6 rounded-3xl bg-[#131127]/80 border border-white/10 shadow-xl flex flex-col gap-4">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-300">
              <User className="w-7 h-7" />
            </div>

            <div className="flex flex-col gap-1 min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-bold text-base sm:text-lg text-white">
                  {currentUser?.isAnonymous ? "Guest Session" : currentUser?.displayName || "Authenticated User"}
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-cyan-500/10 text-cyan-300 border border-cyan-500/20">
                  {currentUser?.isAnonymous ? "Anonymous" : "Verified"}
                </span>
              </div>

              <p className="text-xs text-slate-400 font-mono truncate">
                UID: {authReady && currentUser ? currentUser.uid : "Loading session..."}
              </p>
            </div>
          </div>

          <div className="pt-4 border-t border-white/5 flex items-start gap-2.5 text-xs text-slate-400 leading-relaxed">
            <Info className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
            <p>
              QueueFlow uses a single unified account model. There are no mutually exclusive host and attendee roles: you can organize events and wait in queues simultaneously.
            </p>
          </div>
        </div>

        {/* Quick Links Section */}
        <div className="flex flex-col gap-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400 px-1">
            Activity &amp; Management
          </h2>

          <div className="grid grid-cols-1 gap-2.5">
            <Link
              href="/activity"
              className="p-4 rounded-2xl bg-[#131127]/60 hover:bg-[#131127] border border-white/5 hover:border-cyan-500/30 transition-all flex items-center justify-between gap-3 group min-h-[56px]"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400 group-hover:scale-105 transition-transform">
                  <Ticket className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-sm font-semibold text-white group-hover:text-cyan-300 transition-colors">
                    My Activity
                  </span>
                  <p className="text-xs text-slate-400">
                    Active tickets, upcoming appointments, and past visit history
                  </p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-cyan-300 group-hover:translate-x-0.5 transition-all" />
            </Link>

            <Link
              href="/host"
              className="p-4 rounded-2xl bg-[#131127]/60 hover:bg-[#131127] border border-white/5 hover:border-cyan-500/30 transition-all flex items-center justify-between gap-3 group min-h-[56px]"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400 group-hover:scale-105 transition-transform">
                  <Layers className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-sm font-semibold text-white group-hover:text-cyan-300 transition-colors">
                    Host Hub
                  </span>
                  <p className="text-xs text-slate-400">
                    Manage hosted events, active queues, and call visitors
                  </p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-cyan-300 group-hover:translate-x-0.5 transition-all" />
            </Link>

            <Link
              href="/host/new"
              className="p-4 rounded-2xl bg-[#131127]/60 hover:bg-[#131127] border border-white/5 hover:border-cyan-500/30 transition-all flex items-center justify-between gap-3 group min-h-[56px]"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center text-purple-400 group-hover:scale-105 transition-transform">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-sm font-semibold text-white group-hover:text-cyan-300 transition-colors">
                    Create New Event
                  </span>
                  <p className="text-xs text-slate-400">
                    Set up a new virtual queue or appointment service
                  </p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-cyan-300 group-hover:translate-x-0.5 transition-all" />
            </Link>
          </div>
        </div>

        {/* Security & Architecture Note */}
        <div className="p-4 rounded-2xl bg-white/5 border border-white/5 flex items-start gap-3 text-xs text-slate-400">
          <Shield className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
          <p>
            QueueFlow verifies authorization at the event level. Your private host actions are isolated and protected through Firebase Auth and server-side rules.
          </p>
        </div>
      </main>

      {/* Global Bottom Navigation */}
      <BottomNav />
    </div>
  );
}
