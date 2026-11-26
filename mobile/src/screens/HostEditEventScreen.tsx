import { useState, useEffect, useCallback, type FC } from 'react';
import { ArrowLeft, Loader2, AlertTriangle, RefreshCw, ShieldAlert } from 'lucide-react';
import { useNavigation } from '../context/NavigationContext';
import { HostEventForm } from '../components/host/HostEventForm';
import { trpc, type HostEditableEvent, type UpdateEventInput } from '../lib/api';

export interface HostEditEventScreenProps {
  eventId: string;
}

export function formatHostEditError(err: unknown): { isForbidden: boolean; message: string } {
  if (!err || !(err instanceof Error)) {
    return { isForbidden: false, message: 'Unable to load event for editing.' };
  }
  const msg = err.message || '';
  const lower = msg.toLowerCase();
  if (lower.includes('not authorized') || lower.includes('forbidden') || lower.includes('permission')) {
    return {
      isForbidden: true,
      message: 'You are not authorized to edit this event. Only the event owner can manage it.',
    };
  }
  if (lower.includes('not found')) {
    return { isForbidden: false, message: 'This event could not be found.' };
  }
  return { isForbidden: false, message: msg || 'Unable to load event for editing.' };
}

export const HostEditEventScreen: FC<HostEditEventScreenProps> = ({ eventId }) => {
  const { goBack, replaceRoute } = useNavigation();
  const [event, setEvent] = useState<HostEditableEvent | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<{ isForbidden: boolean; message: string } | null>(null);

  const loadEvent = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await trpc.events.getForEdit.query({ eventId });
      setEvent(data);
    } catch (err: unknown) {
      setEvent(null);
      setLoadError(formatHostEditError(err));
    } finally {
      setLoading(false);
    }
  }, [eventId]);

  useEffect(() => {
    void loadEvent();
  }, [loadEvent]);

  const handleUpdate = async (input: UpdateEventInput) => {
    await trpc.events.update.mutate(input);
    replaceRoute({ name: 'host-dashboard', eventId });
  };

  const headerBar = (
    <div className="flex items-center space-x-3 -mx-1">
      <button
        type="button"
        onClick={goBack}
        aria-label="Go back"
        className="flex items-center space-x-1.5 px-3 py-2 rounded-xl bg-slate-900 border border-white/10 text-slate-300 hover:text-white hover:bg-slate-800 transition-colors min-h-[48px] focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 shrink-0"
      >
        <ArrowLeft className="w-5 h-5 text-cyan-400" />
        <span className="text-xs font-semibold">Back</span>
      </button>
      <div className="min-w-0">
        <h1 className="text-base font-bold text-white truncate">
          {event ? `Edit: ${event.title}` : 'Edit Event'}
        </h1>
        <span className="text-[11px] text-slate-400">From Host Hub</span>
      </div>
    </div>
  );

  if (loading) {
    return (
      <div className="space-y-5 pb-8" data-testid="host-edit-loading">
        {headerBar}
        <div className="p-6 rounded-2xl bg-[#131127] border border-white/10 flex items-center gap-2 text-xs text-slate-300">
          <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
          <span>Loading event configuration...</span>
        </div>
      </div>
    );
  }

  if (loadError || !event) {
    return (
      <div className="space-y-5 pb-8">
        {headerBar}
        <div
          className="p-6 rounded-2xl bg-[#131127] border border-rose-500/30 text-center space-y-3"
          role="alert"
          data-testid={loadError?.isForbidden ? 'host-edit-forbidden' : 'host-edit-error'}
        >
          {loadError?.isForbidden ? (
            <ShieldAlert className="w-8 h-8 text-rose-400 mx-auto" />
          ) : (
            <AlertTriangle className="w-8 h-8 text-amber-400 mx-auto" />
          )}
          <p className="text-xs text-slate-300 leading-relaxed">
            {loadError?.message || 'Unable to load event for editing.'}
          </p>
          {!loadError?.isForbidden && (
            <button
              type="button"
              onClick={() => void loadEvent()}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold inline-flex items-center gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Retry</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-8">
      {headerBar}
      <HostEventForm
        mode="edit"
        initialEvent={event}
        onSubmitUpdate={handleUpdate}
        submitLabel="Save Changes"
      />
    </div>
  );
};

