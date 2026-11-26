import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import {
  initializeAuth,
  getAuth,
  indexedDBLocalPersistence,
  browserLocalPersistence,
  inMemoryPersistence,
  type Auth,
} from 'firebase/auth';
import {
  initializeFirestore,
  getFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import { getStorage, type FirebaseStorage } from 'firebase/storage';

export interface FirebaseMobileConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
}

export interface FirebaseMobileClient {
  app: FirebaseApp | null;
  auth: Auth | null;
  firestore: Firestore | null;
  storage?: FirebaseStorage | null;
  isConfigured: boolean;
  configError?: string;
  isPersistenceEnabled?: boolean;
}

let clientInstance: FirebaseMobileClient | null = null;

export function _resetMobileFirebaseClientForTesting(): void {
  clientInstance = null;
}

export function getMobileFirebaseConfig(): { config: FirebaseMobileConfig | null; error?: string } {
  const env = import.meta.env;

  const config: FirebaseMobileConfig = {
    apiKey: env.VITE_FIREBASE_API_KEY || '',
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || '',
    projectId: env.VITE_FIREBASE_PROJECT_ID || '',
    storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || '',
    messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
    appId: env.VITE_FIREBASE_APP_ID || '',
  };

  const missingKeys = Object.entries(config)
    .filter(([_, v]) => !v || v.trim() === '')
    .map(([k]) => `VITE_FIREBASE_${k.replace(/[A-Z]/g, (letter) => `_${letter}`).toUpperCase()}`);

  if (missingKeys.length > 0) {
    return {
      config: null,
      error: `Missing Firebase client configuration: ${missingKeys.join(', ')}`,
    };
  }

  return { config };
}

export function getMobileFirebaseClient(): FirebaseMobileClient {
  if (clientInstance) return clientInstance;

  const { config, error } = getMobileFirebaseConfig();

  if (!config) {
    clientInstance = {
      app: null,
      auth: null,
      firestore: null,
      storage: null,
      isConfigured: false,
      configError: error,
      isPersistenceEnabled: false,
    };
    return clientInstance;
  }

  try {
    const app = getApps().length > 0 ? getApp() : initializeApp(config);

    let auth: Auth;
    try {
      auth = initializeAuth(app, {
        persistence: [indexedDBLocalPersistence, browserLocalPersistence, inMemoryPersistence],
      });
    } catch {
      auth = getAuth(app);
    }

    let firestore: Firestore;
    let isPersistenceEnabled = false;
    try {
      firestore = initializeFirestore(app, {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      });
      isPersistenceEnabled = true;
    } catch (fsInitErr) {
      // If Firestore has already been initialized (e.g. HMR or existing instance) or persistent cache is unsupported
      try {
        firestore = getFirestore(app);
      } catch (fallbackErr) {
        console.warn('[QueueFlow Mobile] Firestore fallback initialization error:', fallbackErr, fsInitErr);
        throw fallbackErr;
      }
    }

    const storage = getStorage(app);

    clientInstance = {
      app,
      auth,
      firestore,
      storage,
      isConfigured: true,
      isPersistenceEnabled,
    };
    return clientInstance;
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : 'Failed to initialize Firebase SDK';
    clientInstance = {
      app: null,
      auth: null,
      firestore: null,
      storage: null,
      isConfigured: false,
      configError: errorMsg,
      isPersistenceEnabled: false,
    };
    return clientInstance;
  }
}

export function getMobileFirestore(): Firestore | null {
  const { firestore, isConfigured } = getMobileFirebaseClient();
  if (!isConfigured || !firestore) return null;
  return firestore;
}

export function getMobileStorage(): FirebaseStorage | null {
  const { storage, isConfigured } = getMobileFirebaseClient();
  if (!isConfigured || !storage) return null;
  return storage;
}

