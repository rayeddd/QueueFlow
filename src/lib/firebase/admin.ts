import "server-only";
import { App, cert, getApp, getApps, initializeApp } from "firebase-admin/app";
import { Auth, getAuth } from "firebase-admin/auth";
import { Firestore, getFirestore } from "firebase-admin/firestore";
import { Messaging, getMessaging } from "firebase-admin/messaging";

export interface FirebaseAdmin {
  adminApp: App;
  adminAuth: Auth;
  adminFirestore: Firestore;
  adminMessaging: Messaging;
}

let adminInstance: FirebaseAdmin | null = null;

export function getFirebaseAdmin(): FirebaseAdmin {
  if (adminInstance) return adminInstance;

  const projectId = process.env.FIREBASE_ADMIN_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_ADMIN_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_ADMIN_PRIVATE_KEY;

  if (!projectId || !clientEmail || !privateKey) {
    throw new Error("Firebase Admin configuration is incomplete or missing. Ensure FIREBASE_ADMIN_* environment variables are set.");
  }

  const formattedPrivateKey = privateKey.replace(/\\n/g, "\n");

  const adminConfig = {
    projectId,
    clientEmail,
    privateKey: formattedPrivateKey,
  };

  const adminApp = getApps().length > 0 ? getApp() : initializeApp({
    credential: cert(adminConfig),
    projectId,
  });

  const adminAuth = getAuth(adminApp);
  const adminFirestore = getFirestore(adminApp);
  const adminMessaging = getMessaging(adminApp);

  adminInstance = { adminApp, adminAuth, adminFirestore, adminMessaging };
  return adminInstance;
}
