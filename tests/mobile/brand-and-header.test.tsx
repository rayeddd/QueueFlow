import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueueFlowIcon, QueueFlowLogo } from '../../mobile/src/components/brand/QueueFlowLogo';
import { BottomNav } from '../../mobile/src/components/BottomNav';
import { MobileAppContent } from '../../mobile/src/App';
import * as NavContext from '../../mobile/src/context/NavigationContext';

// Mock navigation context hook
vi.mock('../../mobile/src/context/NavigationContext', async () => {
  const actual = await vi.importActual<typeof import('../../mobile/src/context/NavigationContext')>(
    '../../mobile/src/context/NavigationContext'
  );
  return {
    ...actual,
    useNavigation: vi.fn(),
  };
});

// Mock screens to keep App tests focused on shell and header
vi.mock('../../mobile/src/screens/ExploreScreen', () => ({
  ExploreScreen: () => <div data-testid="explore-screen">Explore Content</div>,
}));

vi.mock('../../mobile/src/screens/MyActivityScreen', () => ({
  MyActivityScreen: () => <div data-testid="activity-screen">Activity Content</div>,
}));

vi.mock('../../mobile/src/screens/ProfileScreen', () => ({
  ProfileScreen: () => <div data-testid="profile-screen">Profile Content</div>,
}));

vi.mock('../../mobile/src/screens/TicketDetailScreen', () => ({
  TicketDetailScreen: () => <div data-testid="ticket-detail-screen">Ticket Detail</div>,
}));

vi.mock('../../mobile/src/screens/AppointmentDetailScreen', () => ({
  AppointmentDetailScreen: () => <div data-testid="appointment-detail-screen">Appointment Detail</div>,
}));

describe('Task 10.4.5 Stage 6.3.4: Brand Identity & Header Parity', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('Canonical QueueFlowIcon SVG', () => {
    it('renders SVG with viewBox 0 0 512 512 and custom or default dimensions', () => {
      const defaultIcon = renderToStaticMarkup(<QueueFlowIcon />);
      expect(defaultIcon).toContain('viewBox="0 0 512 512"');
      expect(defaultIcon).toContain('width="40"');
      expect(defaultIcon).toContain('height="40"');

      const customIcon = renderToStaticMarkup(<QueueFlowIcon size={28} className="custom-class" />);
      expect(customIcon).toContain('width="28"');
      expect(customIcon).toContain('height="28"');
      expect(customIcon).toContain('custom-class');
    });

    it('contains all 3 phase squircles with respective gradients and filters', () => {
      const icon = renderToStaticMarkup(<QueueFlowIcon />);
      // Filter definitions
      expect(icon).toContain('id="qf-mob-glow"');
      expect(icon).toContain('id="qf-mob-shadow-1"');
      expect(icon).toContain('id="qf-mob-shadow-2"');
      // Gradient definitions
      expect(icon).toContain('id="qf-mob-node1"');
      expect(icon).toContain('id="qf-mob-node2"');
      expect(icon).toContain('id="qf-mob-node3"');
      expect(icon).toContain('id="qf-mob-rim2"');
      expect(icon).toContain('id="qf-mob-rim3"');
      // 3 node paths
      expect(icon).toContain('fill="url(#qf-mob-node1)"');
      expect(icon).toContain('fill="url(#qf-mob-node2)"');
      expect(icon).toContain('fill="url(#qf-mob-node3)"');
    });
  });

  describe('QueueFlowLogo Component Variants & Sizes', () => {
    it('renders icon-only variant with appropriate accessibility attributes', () => {
      const markup = renderToStaticMarkup(<QueueFlowLogo variant="icon" size="sm" />);
      expect(markup).toContain('role="img"');
      expect(markup).toContain('aria-label="QueueFlow logo"');
      expect(markup).toContain('width="28"');
      // Icon variant should not contain wordmark text container or typography spans
      expect(markup).not.toContain('font-bold');
      expect(markup).not.toContain('bg-clip-text');
    });

    it('renders full horizontal variant with QueueFlow wordmark', () => {
      const markup = renderToStaticMarkup(<QueueFlowLogo variant="full" size="sm" />);
      expect(markup).toContain('width="28"');
      expect(markup).toContain('Queue');
      expect(markup).toContain('Flow');
      expect(markup).toContain('text-white');
      expect(markup).toContain('from-cyan-400');
    });

    it('renders stacked variant with centered flex direction', () => {
      const markup = renderToStaticMarkup(<QueueFlowLogo variant="stacked" size="lg" />);
      expect(markup).toContain('flex-col items-center');
      expect(markup).toContain('width="56"');
      expect(markup).toContain('Queue');
      expect(markup).toContain('Flow');
    });

    it('renders optional tagline when showTagline is enabled', () => {
      const markup = renderToStaticMarkup(<QueueFlowLogo variant="full" size="md" showTagline={true} />);
      expect(markup).toContain('Smart Queuing');
    });

    it('supports custom numeric size and custom aria-label', () => {
      const markup = renderToStaticMarkup(
        <QueueFlowLogo variant="full" size={32} aria-label="Custom Brand Label" />
      );
      expect(markup).toContain('width="32"');
      expect(markup).toContain('aria-label="Custom Brand Label"');
    });
  });

  describe('Mobile Shell & Top Header (MobileAppContent)', () => {
    it('renders canonical QueueFlow logo in sticky header with dark midnight styling', () => {
      vi.mocked(NavContext.useNavigation).mockReturnValue({
        activeTab: 'explore',
        activeDetail: null,
        currentRoute: null,
        tabStacks: { explore: [], activity: [], host: [], profile: [] },
        exploreFilters: NavContext.DEFAULT_EXPLORE_FILTERS,
        selectTab: vi.fn(),
        setExploreFilters: vi.fn(),
        resetExploreFilters: vi.fn(),
        openTicketDetail: vi.fn(),
        openAppointmentDetail: vi.fn(),
        pushRoute: vi.fn(),
        popRoute: vi.fn(),
        replaceRoute: vi.fn(),
        returnToTab: vi.fn(),
        goBack: vi.fn(),
        registerModal: vi.fn(() => () => {}),
      });

      const markup = renderToStaticMarkup(<MobileAppContent />);

      // Sticky dark header surface
      expect(markup).toContain('bg-[#131127]/80');
      expect(markup).toContain('backdrop-blur-xl');
      expect(markup).toContain('border-white/5');

      // Canonical logo SVG is rendered at size="md" (40px icon, text-2xl font) matching web header
      expect(markup).toContain('viewBox="0 0 512 512"');
      expect(markup).toContain('width="40"');
      expect(markup).toContain('height="40"');
      expect(markup).toContain('text-2xl');
      expect(markup).toContain('qf-mob-node1');
      expect(markup).toContain('Queue');
      expect(markup).toContain('Flow');

      // Midnight container background & ambient lighting
      expect(markup).toContain('bg-[#0B0A1A]');
      expect(markup).toContain('bg-cyan-500/10');
      expect(markup).toContain('bg-indigo-600/10');

      // Sticky scroll integrity: Root container must NOT use overflow-x-hidden,
      // while dedicated background ambient layer retains overflow-hidden
      expect(markup).not.toContain('overflow-x-hidden');
      expect(markup).toContain('pointer-events-none overflow-hidden');
    });

    it('does NOT render generic "Android Edition", Lucide Layers, or debug session pills', () => {
      vi.mocked(NavContext.useNavigation).mockReturnValue({
        activeTab: 'explore',
        activeDetail: null,
        currentRoute: null,
        tabStacks: { explore: [], activity: [], host: [], profile: [] },
        exploreFilters: NavContext.DEFAULT_EXPLORE_FILTERS,
        selectTab: vi.fn(),
        setExploreFilters: vi.fn(),
        resetExploreFilters: vi.fn(),
        openTicketDetail: vi.fn(),
        openAppointmentDetail: vi.fn(),
        pushRoute: vi.fn(),
        popRoute: vi.fn(),
        replaceRoute: vi.fn(),
        returnToTab: vi.fn(),
        goBack: vi.fn(),
        registerModal: vi.fn(() => () => {}),
      });

      const markup = renderToStaticMarkup(<MobileAppContent />);

      // Prohibited generic/debug header artifacts
      expect(markup).not.toContain('Android Edition');
      expect(markup).not.toContain('Guest Session');
      expect(markup).not.toContain('Member Session');
      expect(markup).not.toContain('Connecting...');
      expect(markup).not.toContain('lucide-layers');
    });

    it('hides header when a full-screen detail view is active', () => {
      vi.mocked(NavContext.useNavigation).mockReturnValue({
        activeTab: 'activity',
        activeDetail: { type: 'ticket', eventId: 'evt-1', ticketId: 'tkt-1', originatingTab: 'activity' },
        currentRoute: { name: 'ticket-detail', eventId: 'evt-1', ticketId: 'tkt-1' },
        tabStacks: { explore: [], activity: [{ name: 'ticket-detail', eventId: 'evt-1', ticketId: 'tkt-1' }], host: [], profile: [] },
        exploreFilters: NavContext.DEFAULT_EXPLORE_FILTERS,
        selectTab: vi.fn(),
        setExploreFilters: vi.fn(),
        resetExploreFilters: vi.fn(),
        openTicketDetail: vi.fn(),
        openAppointmentDetail: vi.fn(),
        pushRoute: vi.fn(),
        popRoute: vi.fn(),
        replaceRoute: vi.fn(),
        returnToTab: vi.fn(),
        goBack: vi.fn(),
        registerModal: vi.fn(() => () => {}),
      });

      const markup = renderToStaticMarkup(<MobileAppContent />);

      // Header and BottomNav hidden
      expect(markup).not.toContain('bg-[#131127]/80');
      expect(markup).not.toContain('Bottom Navigation');
      expect(markup).toContain('ticket-detail-screen');
    });
  });

  describe('Bottom Navigation Brand Alignment (BottomNav)', () => {
    it('applies dark surface tokens bg-[#131127]/90 and border-white/10', () => {
      const markup = renderToStaticMarkup(<BottomNav activeTab="explore" onSelectTab={vi.fn()} />);
      expect(markup).toContain('bg-[#131127]/90');
      expect(markup).toContain('backdrop-blur-xl');
      expect(markup).toContain('border-white/10');
    });

    it('highlights active tab with cyan text and glowing cyan dot indicator', () => {
      const markup = renderToStaticMarkup(<BottomNav activeTab="activity" onSelectTab={vi.fn()} />);

      // Active state styling for My Activity
      expect(markup).toContain('text-cyan-400 font-semibold');
      expect(markup).toContain('shadow-[0_0_6px_rgba(6,182,212,0.8)]');

      // Inactive tabs have slate-400
      expect(markup).toContain('text-slate-400 hover:text-slate-200');
    });
  });
});
