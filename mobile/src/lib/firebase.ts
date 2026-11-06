import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import {
  initializeAuth,
  getAuth,
  indexedDBLocalPersistence,
  browserLocalPersistence,
  inMemoryPersistence,
  type Auth,
} from 'firebase/auth';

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
  isConfigured: boolean;
  configError?: string;
}

let clientInstance: FirebaseMobileClient | null = null;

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
      isConfigured: false,
      configError: error,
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

    clientInstance = {
      app,
      auth,
      isConfigured: true,
    };
    return clientInstance;
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : 'Failed to initialize Firebase SDK';
    clientInstance = {
      app: null,
      auth: null,
      isConfigured: false,
      configError: errorMsg,
    };
    return clientInstance;
  }
}

