"use client";

import React, { createContext, useContext, useEffect, useState, useMemo, useCallback } from "react";
import {
  onAuthStateChanged,
  signInAnonymously,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  updateProfile,
  linkWithCredential,
  EmailAuthProvider,
  sendEmailVerification,
  type User as FirebaseUser,
} from "firebase/auth";
import { getFirebaseClient } from "@/lib/firebase/client";

export interface AuthContextValue {
  user: FirebaseUser | null;
  loading: boolean;
  error: string | null;
  isAnonymous: boolean;
  isAuthenticated: boolean;
  emailVerified: boolean;
  signInWithEmail: (email: string, password: string) => Promise<FirebaseUser>;
  registerWithEmail: (
    email: string,
    password: string,
    displayName?: string
  ) => Promise<{ user: FirebaseUser; linked: boolean }>;
  signOutUser: () => Promise<void>;
  sendVerificationEmail: () => Promise<void>;
  reloadUser?: () => Promise<FirebaseUser | null>;
  clearError: () => void;
  ensureAnonymousUser: () => Promise<FirebaseUser>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * Maps raw Firebase Auth errors into clear, friendly error messages.
 */
export function formatAuthError(err: unknown): string {
  if (!err || typeof err !== "object") {
    return "An unexpected authentication error occurred. Please try again.";
  }

  const code = "code" in err && typeof (err as { code: unknown }).code === "string"
    ? (err as { code: string }).code
    : "";

  switch (code) {
    case "auth/invalid-email":
      return "Please enter a valid email address.";
    case "auth/user-not-found":
    case "auth/wrong-password":
    case "auth/invalid-credential":
      return "Invalid email or password. Please verify your credentials.";
    case "auth/email-already-in-use":
    case "auth/credential-already-in-use":
      return "This email is already in use by an existing account. Please sign in instead.";
    case "auth/weak-password":
      return "Password must be at least 6 characters long.";
    case "auth/requires-recent-login":
      return "For security, please sign in again before performing this action.";
    case "auth/user-disabled":
      return "This account has been disabled. Please contact support.";
    case "auth/too-many-requests":
      return "Too many failed attempts. Please wait a moment and try again.";
    case "auth/network-request-failed":
      return "Network connection issue. Please check your internet connection.";
    default:
      if ("message" in err && typeof (err as { message: unknown }).message === "string") {
        return (err as { message: string }).message;
      }
      return "Authentication failed. Please try again.";
  }
}

/**
 * Synchronizes user state on Firebase Auth state transitions.
 * When currentUser is null, auto-provisions an anonymous guest session.
 */
export async function syncAuthState(
  currentUser: FirebaseUser | null,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  auth: any,
  onUser: (u: FirebaseUser | null) => void,
  onLoading: (l: boolean) => void,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  signInAnonFn: (auth: any) => Promise<{ user: FirebaseUser }> = signInAnonymously
): Promise<FirebaseUser | null> {
  if (currentUser) {
    onUser(currentUser);
    onLoading(false);
    return currentUser;
  }

  try {
    const cred = await signInAnonFn(auth);
    onUser(cred.user);
    onLoading(false);
    return cred.user;
  } catch (anonErr) {
    console.error("Failed to initialize anonymous session:", anonErr);
    onUser(null);
    onLoading(false);
    return null;
  }
}

export function AuthProvider({
  children,
  initialUser,
}: {
  children: React.ReactNode;
  initialUser?: FirebaseUser | null;
}) {
  const [user, setUser] = useState<FirebaseUser | null>(() => {
    if (initialUser !== undefined) return initialUser;
    try {
      return getFirebaseClient().auth.currentUser;
    } catch {
      return null;
    }
  });
  const [loading, setLoading] = useState<boolean>(() => {
    if (initialUser !== undefined) return false;
    try {
      return !getFirebaseClient().auth.currentUser;
    } catch {
      return false;
    }
  });
  const [error, setError] = useState<string | null>(null);

  // Initialize and track Firebase Auth session
  useEffect(() => {
    let isMounted = true;

    try {
      const { auth } = getFirebaseClient();
      const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
        if (!isMounted) return;
        await syncAuthState(
          currentUser,
          auth,
          (u) => {
            if (isMounted) setUser(u);
          },
          (l) => {
            if (isMounted) setLoading(l);
          }
        );
      });

      return () => {
        isMounted = false;
        unsubscribe();
      };
    } catch (clientErr) {
      // In SSR or unconfigured environments, fail gracefully
      console.warn("Firebase Auth client initialization skipped or unavailable:", clientErr);
      queueMicrotask(() => {
        if (isMounted) {
          setLoading(false);
        }
      });
    }
  }, []);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  const ensureAnonymousUser = useCallback(async (): Promise<FirebaseUser> => {
    const { auth } = getFirebaseClient();
    if (auth.currentUser) {
      return auth.currentUser;
    }
    const cred = await signInAnonymously(auth);
    setUser(cred.user);
    return cred.user;
  }, []);

  const signInWithEmail = useCallback(
    async (email: string, password: string): Promise<FirebaseUser> => {
      setError(null);

      const trimmedEmail = email.trim();
      if (!trimmedEmail) {
        const msg = "Please enter your email address.";
        setError(msg);
        throw new Error(msg);
      }
      if (!password) {
        const msg = "Please enter your password.";
        setError(msg);
        throw new Error(msg);
      }

      try {
        const { auth } = getFirebaseClient();
        const cred = await signInWithEmailAndPassword(auth, trimmedEmail, password);
        setUser(cred.user);
        return cred.user;
      } catch (err: unknown) {
        const friendlyMsg = formatAuthError(err);
        setError(friendlyMsg);
        throw new Error(friendlyMsg);
      }
    },
    []
  );

  const registerWithEmail = useCallback(
    async (
      email: string,
      password: string,
      displayName?: string
    ): Promise<{ user: FirebaseUser; linked: boolean }> => {
      setError(null);

      const trimmedEmail = email.trim();
      if (!trimmedEmail) {
        const msg = "Please enter your email address.";
        setError(msg);
        throw new Error(msg);
      }
      if (!password || password.length < 6) {
        const msg = "Password must be at least 6 characters long.";
        setError(msg);
        throw new Error(msg);
      }

      const { auth } = getFirebaseClient();
      const currentUser = auth.currentUser;

      // PATH A: Anonymous user conversion (Account Linking)
      // When the user is currently anonymous, we link their email credential
      // to the existing Firebase UID. This preserves all created events, tickets,
      // and ownership history without duplicate records or lost permissions.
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
        } catch (err: unknown) {
          // SAFE COLLISION HANDLING:
          // If the email is already in use by another account, linkWithCredential fails.
          // We DO NOT silently discard or delete the current guest session.
          // We preserve the guest session and report a clear collision error so the user
          // can choose to sign in to that account or use a different email to save this session.
          const friendlyMsg = formatAuthError(err);
          setError(friendlyMsg);
          throw new Error(friendlyMsg);
        }
      }

      // PATH B: Fresh account registration (No prior anonymous user or already registered)
      try {
        const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
        const newUser = cred.user;

        if (displayName && displayName.trim()) {
          await updateProfile(newUser, { displayName: displayName.trim() });
        }

        setUser(newUser);
        return { user: newUser, linked: false };
      } catch (err: unknown) {
        const friendlyMsg = formatAuthError(err);
        setError(friendlyMsg);
        throw new Error(friendlyMsg);
      }
    },
    []
  );

  const signOutUser = useCallback(async (): Promise<void> => {
    setError(null);
    try {
      const { auth } = getFirebaseClient();
      await signOut(auth);
      // Immediately provision a fresh anonymous guest session so guest operations
      // remain clean and isolated from the signed-out account.
      try {
        const cred = await signInAnonymously(auth);
        setUser(cred.user);
      } catch {
        setUser(null);
      }
    } catch (err: unknown) {
      const friendlyMsg = formatAuthError(err);
      setError(friendlyMsg);
      throw new Error(friendlyMsg);
    }
  }, []);

  const sendVerificationEmail = useCallback(async (): Promise<void> => {
    setError(null);
    const { auth } = getFirebaseClient();
    const currentUser = auth.currentUser;

    if (!currentUser || currentUser.isAnonymous) {
      throw new Error("Cannot send verification email to a guest session.");
    }

    if (currentUser.emailVerified) {
      return;
    }

    try {
      await sendEmailVerification(currentUser);
    } catch (err: unknown) {
      const friendlyMsg = formatAuthError(err);
      setError(friendlyMsg);
      throw new Error(friendlyMsg);
    }
  }, []);

  const reloadUser = useCallback(async (): Promise<FirebaseUser | null> => {
    setError(null);
    try {
      const { auth } = getFirebaseClient();
      const currentUser = auth.currentUser;
      if (!currentUser) return null;

      await currentUser.reload();
      const refreshedUser = auth.currentUser;

      if (refreshedUser) {
        // Clone with prototype preserved so that React triggers state updates
        // while preserving all Firebase User prototype methods (e.g. getIdToken, reload)
        const userClone = Object.assign(
          Object.create(Object.getPrototypeOf(refreshedUser)),
          refreshedUser
        );
        setUser(userClone);
        return userClone;
      } else {
        setUser(null);
        return null;
      }
    } catch (err: unknown) {
      const friendlyMsg = formatAuthError(err);
      setError(friendlyMsg);
      throw new Error(friendlyMsg);
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      error,
      isAnonymous: Boolean(user?.isAnonymous),
      isAuthenticated: Boolean(user && !user.isAnonymous),
      emailVerified: Boolean(user?.emailVerified),
      signInWithEmail,
      registerWithEmail,
      signOutUser,
      sendVerificationEmail,
      reloadUser,
      clearError,
      ensureAnonymousUser,
    }),
    [
      user,
      loading,
      error,
      signInWithEmail,
      registerWithEmail,
      signOutUser,
      sendVerificationEmail,
      reloadUser,
      clearError,
      ensureAnonymousUser,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
