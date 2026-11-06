import { useState } from 'react';
import { Layers, Sparkles, Ticket } from 'lucide-react';
import { BottomNav, NavTab } from './components/BottomNav';
import { AuthProvider, useAuth } from './context/AuthContext';
import { BackendConnectivityCard } from './components/BackendConnectivityCard';
import { PushNotificationCard } from './components/PushNotificationCard';

function MobileAppContent() {
  const [activeTab, setActiveTab] = useState<NavTab>('explore');
  const { user, loading, isAnonymous } = useAuth();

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
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              loading
                ? 'bg-amber-400 animate-ping'
                : user
                ? 'bg-emerald-500 animate-pulse'
                : 'bg-slate-500'
            }`}
          />
          <span>
            {loading ? 'Connecting...' : isAnonymous ? 'Guest Session' : 'Member Session'}
          </span>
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

            {/* Live Backend & Auth Connectivity Section */}
            <BackendConnectivityCard />

            {/* Native Android Push Notifications */}
            <PushNotificationCard onNavigateToTab={setActiveTab} />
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
          <div className="space-y-4">
            <div className="px-1">
              <h2 className="text-base font-bold text-white">Identity & Settings</h2>
              <p className="text-xs text-slate-400">Manage your guest session, credentials, and backend connection.</p>
            </div>
            <BackendConnectivityCard />
            <PushNotificationCard onNavigateToTab={setActiveTab} />
          </div>
        )}
      </main>

      {/* Bottom Navigation Shell */}
      <BottomNav activeTab={activeTab} onSelectTab={setActiveTab} />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <MobileAppContent />
    </AuthProvider>
  );
}
