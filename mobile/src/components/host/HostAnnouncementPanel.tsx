import { useState, useEffect, useRef, type FC, type FormEvent } from 'react';
import {
  Megaphone,
  Send,
  ThumbsUp,
  ThumbsDown,
  Loader2,
  AlertTriangle,
  CheckCircle2,
} from 'lucide-react';
import { trpc } from '../../lib/api';
import { getMobileFirestore } from '../../lib/firebase';
import {
  subscribeToHostAnnouncements,
  type HostAnnouncementSnapshot,
} from '../../lib/host-queue-subscriptions';

export const MAX_ANNOUNCEMENT_LENGTH = 1000;

export interface HostAnnouncementPanelProps {
  eventId: string;
}

export function validateAnnouncementContent(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return 'Announcement content cannot be empty.';
  }
  if (trimmed.length > MAX_ANNOUNCEMENT_LENGTH) {
    return `Announcement content cannot exceed ${MAX_ANNOUNCEMENT_LENGTH} characters.`;
  }
  return null;
}

export const HostAnnouncementPanel: FC<HostAnnouncementPanelProps> = ({ eventId }) => {
  const [content, setContent] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [recent, setRecent] = useState<HostAnnouncementSnapshot[]>([]);

  const submittingRef = useRef(false);

  useEffect(() => {
    const firestore = getMobileFirestore();
    if (!firestore || !eventId) return;

    const unsub = subscribeToHostAnnouncements(firestore, eventId, {
      onUpdate: (items) => setRecent(items),
    });

    return () => {
      unsub();
    };
  }, [eventId]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || submitting) return;

    const validationError = validateAnnouncementContent(content);
    if (validationError) {
      setError(validationError);
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setError(null);
    setSuccess(null);

    try {
      const created = await trpc.announcements.post.mutate({
        eventId,
        content: content.trim(),
      });
      setContent('');
      setSuccess('Announcement broadcast to attendees!');
      setRecent((prev) => {
        if (prev.some((a) => a.id === created.id)) return prev;
        return [
          {
            id: created.id,
            content: created.content,
            metrics: created.metrics,
            createdAt: created.createdAt || new Date().toISOString(),
          },
          ...prev,
        ].slice(0, 5);
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to publish announcement.');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const charsRemaining = MAX_ANNOUNCEMENT_LENGTH - content.length;

  return (
    <section
      className="p-4 rounded-2xl bg-[#131127] border border-white/10 space-y-3.5 shadow-xl"
      data-testid="host-announcement-panel"
    >
      <div className="flex items-center gap-2">
        <Megaphone className="w-4 h-4 text-amber-400" />
        <h3 className="text-sm font-bold text-white">Broadcast Announcement</h3>
      </div>

      <form onSubmit={handleSubmit} className="space-y-2.5" noValidate>
        <textarea
          value={content}
          onChange={(e) => {
            setContent(e.target.value);
            if (error) setError(null);
          }}
          disabled={submitting}
          maxLength={MAX_ANNOUNCEMENT_LENGTH}
          rows={3}
          placeholder="Share wait-time updates, room changes, or instructions..."
          data-testid="host-announcement-input"
          className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0A1A] border border-white/10 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-400 resize-none"
        />

        {error && (
          <div
            role="alert"
            data-testid="host-announcement-error"
            className="p-2.5 rounded-xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200 flex items-center gap-1.5"
          >
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {success && (
          <div
            data-testid="host-announcement-success"
            className="p-2.5 rounded-xl bg-emerald-950/40 border border-emerald-500/40 text-xs text-emerald-200 flex items-center gap-1.5"
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{success}</span>
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-slate-400" data-testid="host-announcement-counter">
            {charsRemaining} characters left
          </span>
          <button
            type="submit"
            disabled={submitting || !content.trim()}
            data-testid="publish-announcement-btn"
            className="min-h-[44px] px-4 py-2 rounded-xl bg-gradient-to-r from-amber-600 to-orange-600 disabled:opacity-45 text-white text-xs font-semibold flex items-center gap-1.5"
          >
            {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            <span>{submitting ? 'Broadcasting...' : 'Broadcast'}</span>
          </button>
        </div>
      </form>

      {recent.length > 0 && (
        <div className="pt-2.5 border-t border-white/10 space-y-2" data-testid="host-recent-announcements">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block">
            Recent Broadcasts
          </span>
          {recent.map((item) => (
            <div
              key={item.id}
              data-testid={`host-announcement-item-${item.id}`}
              className="p-3 rounded-xl bg-[#0B0A1A]/70 border border-white/10 space-y-1.5 text-xs"
            >
              <p className="text-slate-200">{item.content}</p>
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>
                  {new Date(item.createdAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
                <div className="flex items-center gap-3">
                  <span className="inline-flex items-center gap-1 text-cyan-300">
                    <ThumbsUp className="w-3 h-3" />
                    <span>{item.metrics.likeCount}</span>
                  </span>
                  <span className="inline-flex items-center gap-1 text-rose-300">
                    <ThumbsDown className="w-3 h-3" />
                    <span>{item.metrics.dislikeCount}</span>
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};

