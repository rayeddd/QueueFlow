import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  validateAttendeeIntake,
  formatIntakeResponses,
  MAX_TEXT_ANSWER_LENGTH,
  type IntakeQuestion,
} from '../../mobile/src/lib/intake';
import { IntakeQuestionnaire } from '../../mobile/src/components/intake/IntakeQuestionnaire';
import { JoinQueueScreen } from '../../mobile/src/screens/JoinQueueScreen';
import { TicketDetailScreen } from '../../mobile/src/screens/TicketDetailScreen';
import {
  NavigationProvider,
  transitionPushRoute,
  transitionReplaceRoute,
  transitionBack,
  createEmptyTabStacks,
  type NavigationState,
} from '../../mobile/src/context/NavigationContext';
import * as useLiveTicketModule from '../../mobile/src/hooks/useLiveTicket';
import * as useMyTicketsModule from '../../mobile/src/hooks/useMyTickets';
import * as AuthContextModule from '../../mobile/src/context/AuthContext';

vi.mock('../../mobile/src/hooks/useEventRatings', () => ({
  RATING_COMMENT_MAX_LENGTH: 500,
  useEventRatings: vi.fn().mockReturnValue({
    summary: { eventId: 'evt-1', average: 0, count: 0, userRating: null, canRate: false, eligibleTicketId: null },
    reviews: [],
    nextCursor: null,
    loadingSummary: false,
    loadingReviews: false,
    loadingMore: false,
    submitting: false,
    error: null,
    submitError: null,
    refresh: vi.fn(),
    loadMore: vi.fn(),
    submitRating: vi.fn(),
    clearSubmitError: vi.fn(),
  }),
}));

describe('R3: Android Live Queue Joining, Intake & Ticket Continuity', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(AuthContextModule, 'useAuth').mockReturnValue({
      user: { uid: 'anon-uid-1', isAnonymous: true, displayName: null } as never,
      loading: false,
      error: null,
      isAnonymous: true,
      isAuthenticated: false,
      signInAnonymously: vi.fn(),
      ensureAnonymousUser: vi.fn().mockResolvedValue({ uid: 'anon-uid-1', isAnonymous: true }),
      signInWithEmail: vi.fn(),
      registerWithEmail: vi.fn(),
      signOutUser: vi.fn(),
      getIdToken: vi.fn().mockResolvedValue('tok-1'),
      clearError: vi.fn(),
    });
    vi.spyOn(useMyTicketsModule, 'useMyTickets').mockReturnValue({
      activeTickets: [],
      historyTickets: [],
      appointments: [],
      loading: false,
      isRefreshing: false,
      error: null,
      refresh: vi.fn(),
    });
  });

  describe('Intake Validation & Questionnaire', () => {
    const questions: IntakeQuestion[] = [
      { id: 'q_reason', type: 'TEXT', label: 'Reason for visit', required: true },
      { id: 'q_dept', type: 'DROPDOWN', label: 'Department', required: true, options: ['General', 'Billing'] },
      { id: 'q_notes', type: 'TEXT', label: 'Extra notes', required: false },
    ];

    it('rejects missing required fields and invalid dropdown options', () => {
      const res = validateAttendeeIntake(questions, { q_reason: '   ', q_dept: 'Invalid' });
      expect(res.isValid).toBe(false);
      expect(res.errors.q_reason).toContain('required');
      expect(res.errors.q_dept).toContain('valid option');
    });

    it('rejects text answers exceeding MAX_TEXT_ANSWER_LENGTH', () => {
      const tooLong = 'x'.repeat(MAX_TEXT_ANSWER_LENGTH + 1);
      const res = validateAttendeeIntake(questions, {
        q_reason: tooLong,
        q_dept: 'General',
      });
      expect(res.isValid).toBe(false);
      expect(res.errors.q_reason).toContain('500');
    });

    it('formats trimmed valid answers and omits blank optional questions', () => {
      const res = validateAttendeeIntake(questions, {
        q_reason: '  Checkup  ',
        q_dept: 'Billing',
        q_notes: '   ',
      });
      expect(res.isValid).toBe(true);
      expect(res.formattedResponses).toEqual([
        { questionId: 'q_reason', answer: 'Checkup' },
        { questionId: 'q_dept', answer: 'Billing' },
      ]);
      expect(formatIntakeResponses([], {})).toEqual([]);
    });

    it('renders null when event has no intake questions, and renders inputs when present', () => {
      const emptyMarkup = renderToStaticMarkup(
        <IntakeQuestionnaire questions={[]} answers={{}} onChange={vi.fn()} />
      );
      expect(emptyMarkup).toBe('');

      const filledMarkup = renderToStaticMarkup(
        <IntakeQuestionnaire
          questions={questions}
          answers={{ q_reason: 'Checkup' }}
          errors={{ q_dept: 'Department is required.' }}
          onChange={vi.fn()}
        />
      );
      expect(filledMarkup).toContain('data-testid="mobile-intake-questionnaire"');
      expect(filledMarkup).toContain('Reason for visit');
      expect(filledMarkup).toContain('Department');
      expect(filledMarkup).toContain('(Optional)');
      expect(filledMarkup).toContain('Department is required.');
    });
  });

  describe('JoinQueueScreen & Navigation Stack', () => {
    it('renders loading state on initial mount', () => {
      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="explore">
          <JoinQueueScreen eventId="evt-1" originatingTab="explore" />
        </NavigationProvider>
      );
      expect(markup).toContain('data-testid="join-queue-loading"');
      expect(markup).toContain('Join Live Queue');
    });

    it('replaces join-queue with ticket-detail cleanly so Back returns to event-detail', () => {
      let state: NavigationState = {
        activeTab: 'explore',
        activeDetail: null,
        tabStacks: createEmptyTabStacks(),
      };

      state = transitionPushRoute(state, { name: 'event-detail', eventId: 'evt-1' });
      state = transitionPushRoute(state, { name: 'join-queue', eventId: 'evt-1' });
      state = transitionReplaceRoute(state, {
        name: 'ticket-detail',
        eventId: 'evt-1',
        ticketId: 'tkt-99',
      });

      expect(state.tabStacks?.explore).toEqual([
        { name: 'event-detail', eventId: 'evt-1' },
        { name: 'ticket-detail', eventId: 'evt-1', ticketId: 'tkt-99' },
      ]);

      const back = transitionBack(state);
      expect(back.nextState.tabStacks?.explore).toEqual([
        { name: 'event-detail', eventId: 'evt-1' },
      ]);
      expect(back.nextState.activeDetail).toBeNull();
    });
  });

  describe('TicketDetailScreen Est. Wait & Intake Summary', () => {
    it('displays computed Est. Wait in minutes and Intake Summary when available', () => {
      vi.spyOn(useLiveTicketModule, 'useLiveTicket').mockReturnValue({
        ticket: {
          id: 'tkt-1',
          status: 'WAITING',
          queueData: { tokenSequence: 4, displayToken: 'A4' },
          intakeResponses: [
            { questionId: 'q1', questionLabel: 'Reason', type: 'TEXT', answer: 'ID Renewal' },
          ],
        },
        session: {
          id: '2026-11-26',
          status: 'ACTIVE',
          effectiveQueueConfig: { defaultServiceTimeMins: 8 },
        },
        peopleAhead: 2,
        loading: false,
        error: null,
        isLive: true,
        refreshWaitPosition: vi.fn(),
      });

      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="activity">
          <TicketDetailScreen eventId="evt-1" ticketId="tkt-1" originatingTab="activity" />
        </NavigationProvider>
      );

      expect(markup).toContain('data-testid="ticket-estimated-wait"');
      expect(markup).toContain('~16 min');
      expect(markup).toContain('data-testid="ticket-intake-summary"');
      expect(markup).toContain('Intake Summary');
      expect(markup).toContain('Reason');
      expect(markup).toContain('ID Renewal');
    });

    it('renders Unavailable for Est. Wait when service time is missing and omits Intake Summary when empty', () => {
      vi.spyOn(useLiveTicketModule, 'useLiveTicket').mockReturnValue({
        ticket: {
          id: 'tkt-2',
          status: 'WAITING',
          queueData: { tokenSequence: 1, displayToken: 'A1' },
          intakeResponses: [],
        },
        session: null,
        peopleAhead: 0,
        loading: false,
        error: null,
        isLive: true,
        refreshWaitPosition: vi.fn(),
      });

      const markup = renderToStaticMarkup(
        <NavigationProvider initialTab="activity">
          <TicketDetailScreen eventId="evt-1" ticketId="tkt-2" originatingTab="activity" />
        </NavigationProvider>
      );

      expect(markup).toContain('Est. Wait:');
      expect(markup).toContain('Unavailable');
      expect(markup).not.toContain('data-testid="ticket-intake-summary"');
    });
  });
});

