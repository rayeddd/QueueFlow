import { Layers } from 'lucide-react';
import { BottomNav } from './components/BottomNav';
import { PushNotificationCoordinator } from './components/PushNotificationCoordinator';
import { AuthProvider, useAuth } from './context/AuthContext';
import { NavigationProvider, useNavigation } from './context/NavigationContext';
import { ExploreScreen } from './screens/ExploreScreen';
import { MyActivityScreen } from './screens/MyActivityScreen';
import { ProfileScreen } from './screens/ProfileScreen';
import { TicketDetailScreen } from './screens/TicketDetailScreen';
import { AppointmentDetailScreen } from './screens/AppointmentDetailScreen';

export function MobileAppContent() {
  const { activeTab, activeDetail, selectTab } = useNavigation();
  const { user, loading, isAnonymous } = useAuth();

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans pb-24">
      {/* Top Header / Status Area: Rendered when browsing tabs */}
      {!activeDetail && (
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
      )}

      {/* Main Content Area */}
      <main className={`flex-1 px-4 max-w-md mx-auto w-full ${activeDetail ? 'pt-4' : 'py-6'}`}>
        {/* Full-Screen Detail Views */}
        {activeDetail?.type === 'ticket' && (
          <TicketDetailScreen
            eventId={activeDetail.eventId}
            ticketId={activeDetail.ticketId}
            originatingTab={activeDetail.originatingTab}
          />
        )}

        {activeDetail?.type === 'appointment' && (
          <AppointmentDetailScreen
            eventId={activeDetail.eventId}
            ticketId={activeDetail.ticketId}
            originatingTab={activeDetail.originatingTab}
          />
        )}

        {/* Tab Views */}
        {!activeDetail && (
          <>
            {activeTab === 'explore' && <ExploreScreen />}
            {activeTab === 'activity' && <MyActivityScreen />}
            {activeTab === 'profile' && <ProfileScreen />}
          </>
        )}
      </main>

      {/* Bottom Navigation Shell: Hidden during full-screen detail views */}
      <BottomNav
        activeTab={activeTab}
        onSelectTab={selectTab}
        hidden={Boolean(activeDetail)}
      />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <NavigationProvider>
        <PushNotificationCoordinator />
        <MobileAppContent />
      </NavigationProvider>
    </AuthProvider>
  );
}
