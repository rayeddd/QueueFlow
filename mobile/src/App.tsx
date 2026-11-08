import { BottomNav } from './components/BottomNav';
import { QueueFlowLogo } from './components/brand/QueueFlowLogo';
import { PushNotificationCoordinator } from './components/PushNotificationCoordinator';
import { AuthProvider } from './context/AuthContext';
import { NavigationProvider, useNavigation } from './context/NavigationContext';
import { ExploreScreen } from './screens/ExploreScreen';
import { MyActivityScreen } from './screens/MyActivityScreen';
import { ProfileScreen } from './screens/ProfileScreen';
import { TicketDetailScreen } from './screens/TicketDetailScreen';
import { AppointmentDetailScreen } from './screens/AppointmentDetailScreen';

export function MobileAppContent() {
  const { activeTab, activeDetail, selectTab } = useNavigation();

  return (
    <div className="min-h-screen bg-[#0B0A1A] text-slate-100 flex flex-col font-sans pb-24 relative selection:bg-cyan-500/30 selection:text-cyan-200">
      {/* Background ambient lighting */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
        <div className="absolute -top-36 left-1/2 -translate-x-1/2 w-[600px] h-[400px] bg-cyan-500/10 rounded-full blur-[130px]" />
        <div className="absolute top-1/3 -left-36 w-[450px] h-[450px] bg-indigo-600/10 rounded-full blur-[130px]" />
        <div className="absolute bottom-1/4 -right-36 w-[400px] h-[400px] bg-cyan-600/5 rounded-full blur-[130px]" />
      </div>

      {/* Top Header: Rendered when browsing tabs */}
      {!activeDetail && (
        <header className="sticky top-0 z-30 w-full bg-[#131127]/80 backdrop-blur-xl border-b border-white/5 px-4 py-3 flex items-center justify-between">
          <button
            type="button"
            onClick={() => selectTab('explore')}
            className="flex items-center gap-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 rounded-lg text-left"
            aria-label="QueueFlow Home"
          >
            <QueueFlowLogo variant="full" size="md" showTagline={false} />
          </button>
        </header>
      )}

      {/* Main Content Area */}
      <main className={`relative z-10 flex-1 px-4 max-w-md mx-auto w-full ${activeDetail ? 'pt-4' : 'py-6'}`}>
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
