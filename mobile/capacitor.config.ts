import type { CapacitorConfig } from '@capacitor/cli';

/**
 * QueueFlow Capacitor Configuration (Android Only)
 *
 * Permanent Application ID: com.queueflow.app
 * Application Name: QueueFlow
 * Web Directory: dist (Production assets are bundled natively into the APK/AAB)
 *
 * Android Scheme: Enforces 'https' for secure localhost origin in WebView.
 * Production builds NEVER use a remote server.url.
 * For local development live reload, CAPACITOR_DEV_SERVER_URL may optionally be supplied.
 */
const devServerUrl = process.env.CAPACITOR_DEV_SERVER_URL;

const config: CapacitorConfig = {
  appId: 'com.queueflow.app',
  appName: 'QueueFlow',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    cleartext: false,
    ...(devServerUrl ? { url: devServerUrl, cleartext: true } : {}),
  },
  plugins: {
    PushNotifications: {
      presentationOptions: ['badge', 'sound', 'alert'],
    },
  },
};

export default config;

