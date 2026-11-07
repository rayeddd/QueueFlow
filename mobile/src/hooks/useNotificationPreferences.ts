import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  trpc,
  type NotificationCategories,
} from '../lib/api';

export type NotificationCategoryPreferences = NotificationCategories;

export const DEFAULT_NOTIFICATION_CATEGORIES: Readonly<NotificationCategoryPreferences> = Object.freeze({
  queueProximity: true,
  announcements: true,
  appointmentReminders: true,
});

export interface UseNotificationPreferencesOptions {
  token?: string;
}

export interface UseNotificationPreferencesResult {
  categories: NotificationCategoryPreferences;
  loading: boolean;
  error: string | null;
  isUpdating: boolean;
  updateCategory: (category: keyof NotificationCategoryPreferences, enabled: boolean) => Promise<boolean>;
  refresh: () => Promise<void>;
}

/**
 * Formats notification preference mutation errors into safe, human-friendly user messages.
 * Never leaks raw backend, Firebase, tRPC, stack, or infrastructure error messages in the UI.
 */
export function formatNotificationPreferenceError(err: unknown): string {
  if (!err || !(err instanceof Error)) {
    return 'Unable to update notification preferences. Please try again.';
  }

  const lower = (err.message || '').toLowerCase();

  if (
    lower.includes('not authorized') ||
    lower.includes('unauthorized') ||
    lower.includes('forbidden') ||
    lower.includes('unauthenticated') ||
    lower.includes('permission')
  ) {
    return 'You are not authorized to update notification preferences.';
  }

  if (
    lower.includes('network') ||
    lower.includes('failed to fetch') ||
    lower.includes('fetch failed') ||
    lower.includes('timeout') ||
    lower.includes('connection')
  ) {
    return 'Network connection error. Please verify your connection and try again.';
  }

  return 'Unable to update notification preferences. Please try again later.';
}

/**
 * Formats notification preference query/fetch errors into safe, human-friendly user messages.
 */
export function formatNotificationPreferenceFetchError(err: unknown): string {
  if (!err || !(err instanceof Error)) {
    return 'Unable to load notification preferences. Please try again.';
  }

  const lower = (err.message || '').toLowerCase();

  if (
    lower.includes('not authorized') ||
    lower.includes('unauthorized') ||
    lower.includes('forbidden') ||
    lower.includes('unauthenticated') ||
    lower.includes('permission')
  ) {
    return 'You are not authorized to access notification preferences.';
  }

  if (
    lower.includes('network') ||
    lower.includes('failed to fetch') ||
    lower.includes('fetch failed') ||
    lower.includes('timeout') ||
    lower.includes('connection')
  ) {
    return 'Network connection error. Please check your connection and retry.';
  }

  return 'Unable to load notification preferences. Please try again later.';
}

/**
 * Reusable data hook for fetching, toggling, and synchronizing attendee notification preferences.
 *
 * Guarantees:
 * - Remote preference synchronization via tRPC `notifications.getPreferences` and `notifications.updatePreferences`.
 * - Defaults to enabled for all categories when unconfigured on the server.
 * - Out-of-order write prevention via sequential mutation queuing for rapid toggles.
 * - Atomic rollback to last confirmed server state upon mutation failure.
 * - Stale response protection via request ID and UID checking.
 * - StrictMode / concurrent fetch deduplication.
 * - Immediate state clearing and isolation on user account switch or sign-out.
 *
 * Note: The `appointmentReminders` preference is persisted and respected by the backend,
 * but scheduled appointment reminder notification dispatch is a future backend enhancement.
 */
export function useNotificationPreferences(
  options?: UseNotificationPreferencesOptions
): UseNotificationPreferencesResult {
  const { user, loading: authLoading } = useAuth();

  const [categories, setCategories] = useState<NotificationCategoryPreferences>({
    ...DEFAULT_NOTIFICATION_CATEGORIES,
  });
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [isUpdating, setIsUpdating] = useState<boolean>(false);

  const mountedRef = useRef<boolean>(true);
  const requestIdRef = useRef<number>(0);
  const activeUidRef = useRef<string | null>(null);
  const inFlightPromiseRef = useRef<Promise<{ categories: NotificationCategories }> | null>(null);

  // Tracks authoritative server-confirmed preferences for rollback
  const confirmedCategoriesRef = useRef<NotificationCategoryPreferences>({
    ...DEFAULT_NOTIFICATION_CATEGORIES,
  });

  // Tracks latest intended preferences across rapid sequential toggles
  const pendingCategoriesRef = useRef<NotificationCategoryPreferences>({
    ...DEFAULT_NOTIFICATION_CATEGORIES,
  });

  // Tracks active in-flight mutation count
  const activeMutationsCountRef = useRef<number>(0);

  // Sequential mutation chain to prevent race conditions from rapid toggles
  const mutationQueueRef = useRef<Promise<boolean>>(Promise.resolve(true));

  // Flag indicating if a previous mutation in the queue failed, aborting subsequent queued items
  const queueHasFailureRef = useRef<boolean>(false);

  // Keep device token ref in sync without breaking callback stability
  const tokenRef = useRef<string | undefined>(options?.token);
  useEffect(() => {
    tokenRef.current = options?.token;
  }, [options?.token]);

  // Track component mount status
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const fetchPreferences = useCallback(
    async (isManualRefresh = false): Promise<void> => {
      const currentUid = user?.uid;

      if (!currentUid) {
        if (mountedRef.current) {
          setCategories({ ...DEFAULT_NOTIFICATION_CATEGORIES });
          confirmedCategoriesRef.current = { ...DEFAULT_NOTIFICATION_CATEGORIES };
          pendingCategoriesRef.current = { ...DEFAULT_NOTIFICATION_CATEGORIES };
          setLoading(false);
          setError(null);
        }
        return;
      }

      if (!isManualRefresh && !activeUidRef.current) {
        setLoading(true);
      }
      setError(null);

      const requestId = ++requestIdRef.current;

      try {
        let fetchPromise = inFlightPromiseRef.current;
        if (!fetchPromise) {
          const queryInput = tokenRef.current ? { token: tokenRef.current } : undefined;
          fetchPromise = trpc.notifications.getPreferences.query(queryInput);
          inFlightPromiseRef.current = fetchPromise;
        }

        const data = await fetchPromise;

        // Discard stale response if a newer request was dispatched, user switched, or component unmounted
        if (
          !mountedRef.current ||
          requestId !== requestIdRef.current ||
          user?.uid !== currentUid
        ) {
          return;
        }

        const resolvedCategories: NotificationCategoryPreferences = {
          queueProximity: data?.categories?.queueProximity !== false,
          announcements: data?.categories?.announcements !== false,
          appointmentReminders: data?.categories?.appointmentReminders !== false,
        };

        confirmedCategoriesRef.current = resolvedCategories;
        pendingCategoriesRef.current = resolvedCategories;
        setCategories(resolvedCategories);
        setError(null);
      } catch (err: unknown) {
        if (
          !mountedRef.current ||
          requestId !== requestIdRef.current ||
          user?.uid !== currentUid
        ) {
          return;
        }

        const friendlyMsg = formatNotificationPreferenceFetchError(err);
        setError(friendlyMsg);
      } finally {
        inFlightPromiseRef.current = null;
        if (
          mountedRef.current &&
          requestId === requestIdRef.current &&
          user?.uid === currentUid
        ) {
          setLoading(false);
        }
      }
    },
    [user?.uid]
  );

  // Sync with auth state and handle UID transitions
  useEffect(() => {
    if (authLoading) return;

    const currentUid = user?.uid ?? null;

    if (currentUid !== activeUidRef.current) {
      // User switched or signed out: clear data immediately to prevent cross-account leakage
      activeUidRef.current = currentUid;
      confirmedCategoriesRef.current = { ...DEFAULT_NOTIFICATION_CATEGORIES };
      pendingCategoriesRef.current = { ...DEFAULT_NOTIFICATION_CATEGORIES };
      setCategories({ ...DEFAULT_NOTIFICATION_CATEGORIES });
      setError(null);
      setIsUpdating(false);
      activeMutationsCountRef.current = 0;
      queueHasFailureRef.current = false;
      mutationQueueRef.current = Promise.resolve(true);

      if (currentUid) {
        fetchPreferences(false);
      } else {
        setLoading(false);
      }
    } else if (currentUid && loading && !error) {
      // Initial fetch for current user
      fetchPreferences(false);
    }
  }, [user?.uid, authLoading, fetchPreferences, loading, error]);

  const updateCategory = useCallback(
    async (category: keyof NotificationCategoryPreferences, enabled: boolean): Promise<boolean> => {
      const targetUid = user?.uid;
      if (!targetUid) {
        setError('You must be signed in to manage notification preferences.');
        return false;
      }

      // Compute intended categories incorporating all pending rapid toggles
      const nextCategories: NotificationCategoryPreferences = {
        ...pendingCategoriesRef.current,
        [category]: enabled,
      };
      pendingCategoriesRef.current = nextCategories;

      // Optimistically update local UI state
      setCategories(nextCategories);
      setError(null);
      setIsUpdating(true);
      activeMutationsCountRef.current += 1;

      // Chain onto sequential mutation queue
      const mutationPromise = mutationQueueRef.current
        .catch(() => {
          // Allow queue to continue even if a previous mutation threw
        })
        .then(async (): Promise<boolean> => {
          if (!mountedRef.current || user?.uid !== targetUid) {
            return false;
          }

          // If a prior mutation in this rapid batch failed, abort subsequent mutations to avoid stale overwrites
          if (queueHasFailureRef.current) {
            if (mountedRef.current && user?.uid === targetUid) {
              setCategories({ ...confirmedCategoriesRef.current });
              pendingCategoriesRef.current = { ...confirmedCategoriesRef.current };
            }
            return false;
          }

          try {
            const input: { token?: string; categories: NotificationCategories } = {
              categories: nextCategories,
            };
            if (tokenRef.current) {
              input.token = tokenRef.current;
            }

            const response = await trpc.notifications.updatePreferences.mutate(input);

            if (!mountedRef.current || user?.uid !== targetUid) {
              return false;
            }

            const confirmed: NotificationCategoryPreferences = {
              queueProximity: response.categories.queueProximity !== false,
              announcements: response.categories.announcements !== false,
              appointmentReminders: response.categories.appointmentReminders !== false,
            };

            confirmedCategoriesRef.current = confirmed;

            // If no other mutations were queued after this one, set state to confirmed
            if (pendingCategoriesRef.current === nextCategories) {
              setCategories(confirmed);
            }
            return true;
          } catch (err: unknown) {
            if (!mountedRef.current || user?.uid !== targetUid) {
              return false;
            }

            // Flag failure so any trailing queued mutations abort and don't overwrite with stale data
            queueHasFailureRef.current = true;

            // Roll back to last confirmed preferences
            pendingCategoriesRef.current = { ...confirmedCategoriesRef.current };
            setCategories({ ...confirmedCategoriesRef.current });

            const friendlyMsg = formatNotificationPreferenceError(err);
            setError(friendlyMsg);
            return false;
          } finally {
            if (mountedRef.current && user?.uid === targetUid) {
              activeMutationsCountRef.current = Math.max(0, activeMutationsCountRef.current - 1);
              if (activeMutationsCountRef.current === 0) {
                setIsUpdating(false);
                queueHasFailureRef.current = false;
              }
            }
          }
        });

      mutationQueueRef.current = mutationPromise;
      return mutationPromise;
    },
    [user?.uid]
  );

  const refresh = useCallback(async (): Promise<void> => {
    await fetchPreferences(true);
  }, [fetchPreferences]);

  return {
    categories,
    loading: authLoading || loading,
    error,
    isUpdating,
    updateCategory,
    refresh,
  };
}

