import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useMemo,
} from 'react';
import {
  onAuthStateChanged,
  signInAnonymously as firebaseSignInAnonymously,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut as firebaseSignOut,
  updateProfile,
  linkWithCredential,
  EmailAuthProvider,
  type User as FirebaseUser,
} from 'firebase/auth';
import { getMobileFirebaseClient } from '../lib/firebase';
import { unregisterPushNotifications } from '../lib/notifications';

export interface AuthContextValue {
  user: FirebaseUser | null;
  loading: boolean;
  error: string | null;
  isAnonymous: boolean;
  isAuthenticated: boolean;
  signInAnonymously: () => Promise<FirebaseUser>;
  ensureAnonymousUser: () => Promise<FirebaseUser>;
  signInWithEmail: (email: string, password: string) => Promise<FirebaseUser>;
  registerWithEmail: (
    email: string,
    password: string,
    displayName?: string
  ) => Promise<{ user: FirebaseUser; linked: boolean }>;
  signOutUser: () => Promise<void>;
  getIdToken: (forceRefresh?: boolean) => Promise<string | null>;
  clearError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function formatAuthError(err: unknown): string {
  if (!err || typeof err !== 'object') {
    return 'An unexpected authentication error occurred.';
  }

  const code =
    'code' in err && typeof (err as { code: unknown }).code === 'string'
      ? (err as { code: string }).code
      : '';

  switch (code) {
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Invalid email or password.';
    case 'auth/email-already-in-use':
      return 'This email is already in use by an existing account.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Please wait a moment and try again.';
    case 'auth/network-request-failed':
      return 'Network connection issue. Please check your internet connection.';
    default:
      if ('message' in err && typeof (err as { message: unknown }).message === 'string') {
        return (err as { message: string }).message;
      }
      return 'Authentication failed. Please try again.';
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const clearError = useCallback(() => setError(null), []);

  // Initialize and track Firebase Auth state
  useEffect(() => {
    let isMounted = true;
    const { auth, isConfigured, configError } = getMobileFirebaseClient();

    if (!isConfigured || !auth) {
      if (isMounted) {
        setError(configError || 'Firebase configuration missing.');
        setLoading(false);
      }
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      if (!isMounted) return;

      if (currentUser) {
        setUser(currentUser);
        setLoading(false);
      } else {
        // Auto-provision anonymous session on fresh cold start
        try {
          const cred = await firebaseSignInAnonymously(auth);
          if (isMounted) {
            setUser(cred.user);
            setLoading(false);
          }
        } catch (anonErr) {
          console.error('[QueueFlow Mobile] Failed to auto-provision anonymous user:', anonErr);
          if (isMounted) {
            setUser(null);
            setError(formatAuthError(anonErr));
            setLoading(false);
          }
        }
      }
    });

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, []);

  const ensureAnonymousUser = useCallback(async (): Promise<FirebaseUser> => {
    setError(null);
    const { auth, isConfigured, configError } = getMobileFirebaseClient();
    if (!isConfigured || !auth) {
      throw new Error(configError || 'Firebase not configured');
    }

    if (auth.currentUser) {
      return auth.currentUser;
    }

    try {
      const cred = await firebaseSignInAnonymously(auth);
      setUser(cred.user);
      return cred.user;
    } catch (err) {
      const msg = formatAuthError(err);
      setError(msg);
      throw new Error(msg);
    }
  }, []);

  const signInAnonymously = useCallback(async (): Promise<FirebaseUser> => {
    return ensureAnonymousUser();
  }, [ensureAnonymousUser]);

  const signInWithEmail = useCallback(async (email: string, password: string): Promise<FirebaseUser> => {
    setError(null);
    const { auth, isConfigured, configError } = getMobileFirebaseClient();
    if (!isConfigured || !auth) throw new Error(configError || 'Firebase not configured');

    const trimmedEmail = email.trim();
    if (!trimmedEmail) throw new Error('Please enter your email.');
    if (!password) throw new Error('Please enter your password.');

    try {
      const cred = await signInWithEmailAndPassword(auth, trimmedEmail, password);
      setUser(cred.user);
      return cred.user;
    } catch (err) {
      const msg = formatAuthError(err);
      setError(msg);
      throw new Error(msg);
    }
  }, []);

  const registerWithEmail = useCallback(
    async (
      email: string,
      password: string,
      displayName?: string
    ): Promise<{ user: FirebaseUser; linked: boolean }> => {
      setError(null);
      const { auth, isConfigured, configError } = getMobileFirebaseClient();
      if (!isConfigured || !auth) throw new Error(configError || 'Firebase not configured');

      const trimmedEmail = email.trim();
      if (!trimmedEmail) throw new Error('Please enter your email.');
      if (!password || password.length < 6) throw new Error('Password must be at least 6 characters.');

      const currentUser = auth.currentUser;

      // Identity Preservation: If currently anonymous, link credentials to retain the same UID
      if (currentUser && currentUser.isAnonymous) {
        const credential = EmailAuthProvider.credential(trimmedEmail, password);
        try {
          const linkResult = await linkWithCredential(currentUser, credential);
          const linkedUser = linkResult.user;

          if (displayName && displayName.trim()) {
            await updateProfile(linkedUser, { displayName: displayName.trim() });
          }

          setUser(linkedUser);
          return { user: linkedUser, linked: true };
        } catch (err) {
          const msg = formatAuthError(err);
          setError(msg);
          throw new Error(msg);
        }
      }

      // Fresh registration if no active anonymous session
      try {
        const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
        const newUser = cred.user;

        if (displayName && displayName.trim()) {
          await updateProfile(newUser, { displayName: displayName.trim() });
        }

        setUser(newUser);
        return { user: newUser, linked: false };
      } catch (err) {
        const msg = formatAuthError(err);
        setError(msg);
        throw new Error(msg);
      }
    },
    []
  );

  const signOutUser = useCallback(async (): Promise<void> => {
    setError(null);
    const { auth, isConfigured, configError } = getMobileFirebaseClient();
    if (!isConfigured || !auth) throw new Error(configError || 'Firebase not configured');

    try {
      try {
        await unregisterPushNotifications();
      } catch (pushErr) {
        console.warn('[QueueFlow Mobile] Failed to clean up push notifications on sign-out:', pushErr);
      }
      await firebaseSignOut(auth);
      // Automatically provision a fresh guest session on sign-out
      try {
        const cred = await firebaseSignInAnonymously(auth);
        setUser(cred.user);
      } catch {
        setUser(null);
      }
    } catch (err) {
      const msg = formatAuthError(err);
      setError(msg);
      throw new Error(msg);
    }
  }, []);

  const getIdToken = useCallback(async (forceRefresh = false): Promise<string | null> => {
    const { auth } = getMobileFirebaseClient();
    if (!auth?.currentUser) return null;
    try {
      return await auth.currentUser.getIdToken(forceRefresh);
    } catch (err) {
      console.warn('[QueueFlow Mobile] getIdToken failed:', err);
      return null;
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      error,
      isAnonymous: Boolean(user?.isAnonymous),
      isAuthenticated: Boolean(user && !user.isAnonymous),
      signInAnonymously,
      ensureAnonymousUser,
      signInWithEmail,
      registerWithEmail,
      signOutUser,
      getIdToken,
      clearError,
    }),
    [
      user,
      loading,
      error,
      signInAnonymously,
      ensureAnonymousUser,
      signInWithEmail,
      registerWithEmail,
      signOutUser,
      getIdToken,
      clearError,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

