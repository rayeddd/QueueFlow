import { BottomNav } from './components/BottomNav';
import { ErrorBoundary } from './components/ErrorBoundary';
import { QueueFlowLogo } from './components/brand/QueueFlowLogo';
import { PushNotificationCoordinator } from './components/PushNotificationCoordinator';
import { AuthProvider } from './context/AuthContext';
import { NavigationProvider, useNavigation } from './context/NavigationContext';
import { ExploreScreen } from './screens/ExploreScreen';
import { MyActivityScreen } from './screens/MyActivityScreen';
import { HostHubScreen } from './screens/HostHubScreen';
import { ProfileScreen } from './screens/ProfileScreen';
import { TicketDetailScreen } from './screens/TicketDetailScreen';
import { AppointmentDetailScreen } from './screens/AppointmentDetailScreen';
import { EventDetailScreen } from './screens/EventDetailScreen';
import { JoinQueueScreen } from './screens/JoinQueueScreen';
import { BookAppointmentScreen } from './screens/BookAppointmentScreen';
import { HostCreateEventScreen } from './screens/HostCreateEventScreen';
import { HostEditEventScreen } from './screens/HostEditEventScreen';
import { HostDashboardScreen } from './screens/HostDashboardScreen';
import { AiChatScreen } from './screens/AiChatScreen';

export function MobileAppContent() {
  const { activeTab, activeDetail, currentRoute, selectTab } = useNavigation();
  const isRouteOverlayOpen = Boolean(activeDetail || currentRoute);

  return (
    <div className="min-h-screen bg-[#0B0A1A] text-slate-100 flex flex-col font-sans pb-24 relative selection:bg-cyan-500/30 selection:text-cyan-200">
      {/* Background ambient lighting */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
        <div className="absolute -top-36 left-1/2 -translate-x-1/2 w-[600px] h-[400px] bg-cyan-500/10 rounded-full blur-[130px]" />
        <div className="absolute top-1/3 -left-36 w-[450px] h-[450px] bg-indigo-600/10 rounded-full blur-[130px]" />
        <div className="absolute bottom-1/4 -right-36 w-[400px] h-[400px] bg-cyan-600/5 rounded-full blur-[130px]" />
      </div>

      {/* Top Header: Rendered when browsing tabs */}
      {!isRouteOverlayOpen && (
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
      <main className={`relative z-10 flex-1 px-4 max-w-md mx-auto w-full ${isRouteOverlayOpen ? 'pt-[max(2.25rem,env(safe-area-inset-top))]' : 'py-6'}`}>
        {/* Full-Screen Stack & Detail Views */}
        {currentRoute?.name === 'event-detail' && (
          <EventDetailScreen
            eventId={currentRoute.eventId}
            originatingTab={activeTab}
          />
        )}

        {currentRoute?.name === 'join-queue' && (
          <JoinQueueScreen
            eventId={currentRoute.eventId}
            originatingTab={activeTab}
          />
        )}

        {currentRoute?.name === 'book-appointment' && (
          <BookAppointmentScreen
            eventId={currentRoute.eventId}
            rescheduleTicketId={currentRoute.rescheduleTicketId}
            originatingTab={activeTab}
          />
        )}

        {currentRoute?.name === 'host-create-event' && <HostCreateEventScreen />}

        {currentRoute?.name === 'host-edit-event' && (
          <HostEditEventScreen eventId={currentRoute.eventId} />
        )}

        {currentRoute?.name === 'host-dashboard' && (
          <HostDashboardScreen eventId={currentRoute.eventId} />
        )}

        {currentRoute?.name === 'ai-chat' && (
          <AiChatScreen initialQuery={currentRoute.initialQuery} />
        )}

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
        {!isRouteOverlayOpen && (
          <>
            {activeTab === 'explore' && <ExploreScreen />}
            {activeTab === 'activity' && <MyActivityScreen />}
            {activeTab === 'host' && <HostHubScreen />}
            {activeTab === 'profile' && <ProfileScreen />}
          </>
        )}
      </main>

      {/* Bottom Navigation Shell: Hidden during full-screen stack/detail views */}
      <BottomNav
        activeTab={activeTab}
        onSelectTab={selectTab}
        hidden={isRouteOverlayOpen}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <NavigationProvider>
          <PushNotificationCoordinator />
          <MobileAppContent />
        </NavigationProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
