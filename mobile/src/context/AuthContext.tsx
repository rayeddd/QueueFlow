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
import { trpc, type VerificationStatusResult } from '../lib/api';
import {
  unregisterPushNotifications,
  restorePushRegistrationIfGranted,
} from '../lib/notifications';
import { createAuthBridge, registerAuthBridge, cleanupAuthBridge } from './authBridge';

export interface RegisterResult {
  user: FirebaseUser;
  linked: boolean;
  displayNameWarning?: string;
}

export interface AuthContextValue {
  user: FirebaseUser | null;
  loading: boolean;
  error: string | null;
  isAnonymous: boolean;
  isAuthenticated: boolean;
  emailVerified?: boolean;
  phoneVerified?: boolean;
  verifiedPhoneNumber?: string | null;
  verificationStatus?: VerificationStatusResult | null;
  setVerificationStatus?: (status: VerificationStatusResult | null) => void;
  reloadUser?: () => Promise<FirebaseUser | null>;
  refreshVerificationStatus?: (options?: {
    reloadAuth?: boolean;
  }) => Promise<VerificationStatusResult | null>;
  signInAnonymously: () => Promise<FirebaseUser>;
  ensureAnonymousUser: () => Promise<FirebaseUser>;
  signInWithEmail: (email: string, password: string) => Promise<FirebaseUser>;
  registerWithEmail: (
    email: string,
    password: string,
    displayName?: string
  ) => Promise<RegisterResult>;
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
    case 'auth/credential-already-in-use':
      return 'This phone number is already linked to another account. Please use a different number.';
    case 'auth/provider-already-linked':
      return 'A phone number is already verified on this account.';
    case 'auth/invalid-phone-number':
      return 'Please enter a valid phone number in international E.164 format (e.g. +15551234567).';
    case 'auth/missing-phone-number':
      return 'Phone number is required.';
    case 'auth/invalid-verification-code':
      return 'Invalid verification code. Please check the 6-digit code and try again.';
    case 'auth/code-expired':
    case 'auth/session-expired':
      return 'Verification session expired. Please request a new SMS code.';
    case 'auth/captcha-check-failed':
      return 'reCAPTCHA verification failed. Please retry or complete verification on the web if WebView verification is blocked.';
    case 'auth/unauthorized-domain':
      return 'Phone verification is not authorized for this app origin in Firebase Auth settings. Verify localhost in Firebase Console or verify your phone on the web.';
    case 'auth/quota-exceeded':
      return 'SMS verification quota exceeded. Please try again later.';
    case 'auth/requires-recent-login':
      return 'For security, please sign out and sign in again before linking a phone number.';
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
  const [verificationStatus, setVerificationStatus] =
    useState<VerificationStatusResult | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const clearError = useCallback(() => setError(null), []);

  // Initialize and track Firebase Auth state
  useEffect(() => {
    let isMounted = true;
    let authObserverCompleted = false;
    const { auth, isConfigured, configError } = getMobileFirebaseClient();

    if (!isConfigured || !auth) {
      if (isMounted) {
        setError(configError || 'Firebase configuration missing.');
        setLoading(false);
      }
      return;
    }

    // Direct Firebase Auth runtime bridge for development/testing harnesses
    const bridgeInstance = createAuthBridge(
      () => isMounted,
      () => authObserverCompleted,
      () => auth.currentUser?.uid ?? null
    );

    if (import.meta.env.DEV && typeof window !== 'undefined') {
      registerAuthBridge(window, bridgeInstance);
    }

    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      if (!isMounted) return;

      if (currentUser) {
        authObserverCompleted = true;
        setUser(currentUser);
        setLoading(false);
      } else {
        // Auto-provision anonymous session on fresh cold start
        try {
          const cred = await firebaseSignInAnonymously(auth);
          if (isMounted) {
            authObserverCompleted = true;
            setUser(cred.user);
            setLoading(false);
          }
        } catch (anonErr) {
          console.error('[QueueFlow Mobile] Failed to auto-provision anonymous user:', anonErr);
          if (isMounted) {
            authObserverCompleted = true;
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
      if (import.meta.env.DEV && typeof window !== 'undefined') {
        cleanupAuthBridge(window, bridgeInstance);
      }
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

    const prevUid = auth.currentUser?.uid ?? null;
    if (prevUid) {
      try {
        const cleanupRes = await unregisterPushNotifications({
          expectedUid: prevUid,
          preserveOptIn: true,
        });
        if (!cleanupRes.success) {
          console.warn('[QueueFlow Mobile] Failed to clean up push notifications before account switch:', cleanupRes.error);
        }
      } catch (pushErr) {
        console.warn('[QueueFlow Mobile] Failed to clean up push notifications before account switch:', pushErr);
      }
    }

    try {
      const cred = await signInWithEmailAndPassword(auth, trimmedEmail, password);
      setUser(cred.user);
      return cred.user;
    } catch (err) {
      if (prevUid && auth.currentUser?.uid === prevUid) {
        void restorePushRegistrationIfGranted({ expectedUid: prevUid });
      }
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
    ): Promise<RegisterResult> => {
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
        let linkResult;
        try {
          linkResult = await linkWithCredential(currentUser, credential);
        } catch (err) {
          const msg = formatAuthError(err);
          setError(msg);
          throw new Error(msg);
        }

        const linkedUser = linkResult.user;
        setUser(linkedUser);

        let displayNameWarning: string | undefined;
        if (displayName && displayName.trim()) {
          try {
            await updateProfile(linkedUser, { displayName: displayName.trim() });
          } catch (profileErr) {
            console.warn('[QueueFlow Mobile] Profile display name update failed after linking:', profileErr);
            displayNameWarning = 'Account saved, but your display name could not be updated right now.';
          }
        }

        return { user: linkedUser, linked: true, displayNameWarning };
      }

      // Fresh registration if no active anonymous session; clean up any prior non-anonymous UID first
      const prevNonAnonUid = currentUser && !currentUser.isAnonymous ? currentUser.uid : null;
      if (prevNonAnonUid) {
        try {
          const cleanupRes = await unregisterPushNotifications({
            expectedUid: prevNonAnonUid,
            preserveOptIn: true,
          });
          if (!cleanupRes.success) {
            console.warn(
              '[QueueFlow Mobile] Failed to clean up push notifications before registration:',
              cleanupRes.error
            );
          }
        } catch (pushErr) {
          console.warn('[QueueFlow Mobile] Failed to clean up push notifications before registration:', pushErr);
        }
      }

      let cred;
      try {
        cred = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
      } catch (err) {
        if (prevNonAnonUid && auth.currentUser?.uid === prevNonAnonUid) {
          void restorePushRegistrationIfGranted({ expectedUid: prevNonAnonUid });
        }
        const msg = formatAuthError(err);
        setError(msg);
        throw new Error(msg);
      }

      const newUser = cred.user;
      setUser(newUser);

      let displayNameWarning: string | undefined;
      if (displayName && displayName.trim()) {
        try {
          await updateProfile(newUser, { displayName: displayName.trim() });
        } catch (profileErr) {
          console.warn('[QueueFlow Mobile] Profile display name update failed after registration:', profileErr);
          displayNameWarning = 'Account created, but your display name could not be updated right now.';
        }
      }

      return { user: newUser, linked: false, displayNameWarning };
    },
    []
  );

  const signOutUser = useCallback(async (): Promise<void> => {
    setError(null);
    const { auth, isConfigured, configError } = getMobileFirebaseClient();
    if (!isConfigured || !auth) throw new Error(configError || 'Firebase not configured');

    try {
      try {
        const currentUid = auth.currentUser?.uid;
        const unregRes = await unregisterPushNotifications({ expectedUid: currentUid });
        if (!unregRes.success) {
          console.warn('[QueueFlow Mobile] Failed to clean up push notifications on sign-out:', unregRes.error);
        }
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

  // Clear stale verification cache on sign-out, guest transition, or account switch
  useEffect(() => {
    setVerificationStatus(null);
  }, [user?.uid, user?.isAnonymous]);

  const reloadUser = useCallback(async (): Promise<FirebaseUser | null> => {
    const { auth } = getMobileFirebaseClient();
    const currentUser = auth?.currentUser;
    if (!currentUser) return null;

    if (typeof currentUser.reload === 'function') {
      await currentUser.reload();
    }

    const refreshedUser = auth.currentUser ?? currentUser;
    if (typeof refreshedUser.getIdToken === 'function') {
      try {
        await refreshedUser.getIdToken(true);
      } catch (tokenErr) {
        console.warn('[QueueFlow Mobile] Failed to force-refresh ID token after reload:', tokenErr);
      }
    }

    // Clone with prototype preserved so React triggers re-renders on updated flags
    const proto = Object.getPrototypeOf(refreshedUser) as object | null;
    const userClone = Object.assign(proto ? Object.create(proto) : {}, refreshedUser) as FirebaseUser;
    setUser(userClone);
    return userClone;
  }, []);

  const refreshVerificationStatus = useCallback(
    async (options?: { reloadAuth?: boolean }): Promise<VerificationStatusResult | null> => {
      const { auth } = getMobileFirebaseClient();
      const currentUser = auth?.currentUser;
      if (!currentUser || currentUser.isAnonymous) {
        setVerificationStatus(null);
        return null;
      }

      const expectedUid = currentUser.uid;
      if (options?.reloadAuth) {
        try {
          await reloadUser();
        } catch {
          // Backend getVerificationStatus checks Firebase Admin directly
        }
      }

      const status = await trpc.users.getVerificationStatus.query();
      if ((auth?.currentUser?.uid ?? null) === expectedUid) {
        setVerificationStatus(status);
      }
      return status;
    },
    [reloadUser]
  );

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

  const emailVerified = Boolean(
    verificationStatus?.emailVerified ?? user?.emailVerified ?? false
  );
  const verifiedPhoneNumber =
    verificationStatus?.phoneNumber ?? user?.phoneNumber ?? null;
  const phoneVerified = Boolean(
    verificationStatus?.phoneVerified ??
      (verifiedPhoneNumber && verifiedPhoneNumber.trim().length > 0)
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      error,
      isAnonymous: Boolean(user?.isAnonymous),
      isAuthenticated: Boolean(user && !user.isAnonymous),
      emailVerified,
      phoneVerified,
      verifiedPhoneNumber,
      verificationStatus,
      setVerificationStatus,
      reloadUser,
      refreshVerificationStatus,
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
      emailVerified,
      phoneVerified,
      verifiedPhoneNumber,
      verificationStatus,
      reloadUser,
      refreshVerificationStatus,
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

