import { useState } from 'react';
import { Layers, Sparkles, BellRing, Clock, ShieldCheck, Ticket, User, Search } from 'lucide-react';
import { BottomNav, NavTab } from './components/BottomNav';

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('explore');

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans pb-24">
      {/* Top Header / Status Area */}
      <header className="sticky top-0 z-30 bg-slate-950/80 backdrop-blur-md border-b border-slate-800/60 px-4 py-3.5 flex items-center justify-between">
        <div className="flex items-center space-x-2.5">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-indigo-600 to-cyan-500 flex items-center justify-center shadow-lg shadow-indigo-500/20">
            <Layers className="w-4 h-4 text-white" />
          </div>
          <div>
            <h1 className="font-bold text-base tracking-tight leading-none text-white">QueueFlow</h1>
            <span className="text-[10px] text-cyan-400 font-medium tracking-wide">Android Edition</span>
          </div>
        </div>

        <div className="flex items-center space-x-1.5 px-2.5 py-1 rounded-full bg-slate-900 border border-slate-800 text-[11px] text-slate-400">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
          <span>v0.1 Foundation</span>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 px-4 py-6 max-w-md mx-auto w-full">
        {activeTab === 'explore' && (
          <div className="space-y-6">
            {/* Hero Brand Section */}
            <section className="space-y-3">
              <div className="inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded-full bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 text-xs font-medium">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Next-Gen Queue Management</span>
              </div>

              <h2 className="text-2xl font-extrabold tracking-tight text-white leading-tight">
                Find it. Book it. <br />
                <span className="text-transparent bg-clip-text bg-gradient-to-r from-indigo-400 via-cyan-400 to-indigo-300">
                  Skip the wait.
                </span>
              </h2>

              <p className="text-sm text-slate-400 leading-relaxed">
                Welcome to QueueFlow on Android. Track your live queue position, receive real-time proximity alerts, and manage event entries without waiting in physical lines.
              </p>
            </section>

            {/* Discovery Search Placeholder */}
            <section className="rounded-2xl bg-gradient-to-b from-slate-900/90 to-slate-900/40 border border-slate-800 p-4 space-y-3.5 shadow-xl shadow-black/40">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-300 uppercase tracking-wider">Live Discovery</span>
                <span className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-indigo-950 text-indigo-300 border border-indigo-800/60">
                  Coming in Milestone 1
                </span>
              </div>

              <div className="relative">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                <input
                  type="text"
                  readOnly
                  placeholder="Search active queues, clinics, venues..."
                  className="w-full bg-slate-950/80 border border-slate-800 rounded-xl pl-9 pr-3 py-2.5 text-xs text-slate-300 placeholder-slate-500 cursor-not-allowed focus:outline-none"
                />
              </div>

              <div className="p-3.5 rounded-xl bg-slate-950/60 border border-dashed border-slate-800/80 text-center space-y-1">
                <p className="text-xs font-medium text-slate-300">Discovery & Event Booking Placeholder</p>
                <p className="text-[11px] text-slate-500">
                  Live tRPC event browsing and ticket creation will be connected in Milestone 1.
                </p>
              </div>
            </section>

            {/* Architectural Highlights */}
            <section className="space-y-2.5">
              <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider px-1">
                Foundation Architecture
              </h3>

              <div className="grid grid-cols-1 gap-2.5">
                <div className="p-3.5 rounded-xl bg-slate-900/60 border border-slate-800/70 flex items-start space-x-3">
                  <div className="p-2 rounded-lg bg-indigo-500/10 text-indigo-400 shrink-0">
                    <BellRing className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-xs font-semibold text-white">Native FCM Push Notifications</h4>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Progressive proximity alerts (Level 1, 2, 3) delivered straight to Android system tray.
                    </p>
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-900/60 border border-slate-800/70 flex items-start space-x-3">
                  <div className="p-2 rounded-lg bg-cyan-500/10 text-cyan-400 shrink-0">
                    <Clock className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-xs font-semibold text-white">Real-Time Queue State</h4>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Authoritative live wait times and position calculations shared with the web platform.
                    </p>
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-900/60 border border-slate-800/70 flex items-start space-x-3">
                  <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400 shrink-0">
                    <ShieldCheck className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-xs font-semibold text-white">Seamless Guest Identity</h4>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Instant anonymous queueing with lossless upgrade to email or registered accounts.
                    </p>
                  </div>
                </div>
              </div>
            </section>
          </div>
        )}

        {activeTab === 'tickets' && (
          <div className="flex flex-col items-center justify-center text-center py-12 px-4 space-y-4">
            <div className="w-16 h-16 rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-center text-slate-500">
              <Ticket className="w-8 h-8 text-indigo-400" />
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-bold text-white">No Active Tickets</h3>
              <p className="text-xs text-slate-400 max-w-xs leading-relaxed">
                When you join an event queue or reserve an appointment slot, your live ticket token and position updates will be tracked here.
              </p>
            </div>
            <span className="text-[11px] px-3 py-1 rounded-full bg-slate-900 border border-slate-800 text-slate-400">
              Ticket Tracking Placeholder — Milestone 1
            </span>
          </div>
        )}

        {activeTab === 'profile' && (
          <div className="flex flex-col items-center justify-center text-center py-12 px-4 space-y-4">
            <div className="w-16 h-16 rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-center text-slate-500">
              <User className="w-8 h-8 text-cyan-400" />
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-bold text-white">Guest Session</h3>
              <p className="text-xs text-slate-400 max-w-xs leading-relaxed">
                QueueFlow supports seamless anonymous access as well as registered user sign-in and account linking.
              </p>
            </div>
            <span className="text-[11px] px-3 py-1 rounded-full bg-slate-900 border border-slate-800 text-slate-400">
              Authentication Module Placeholder — Milestone 1
            </span>
          </div>
        )}
      </main>

      {/* Bottom Navigation Shell */}
      <BottomNav activeTab={activeTab} onSelectTab={setActiveTab} />
    </div>
  );
}
