import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.{test,spec}.?(c|m)[jt]s?(x)'],
    alias: {
      '@': path.resolve(__dirname, './src'),
      'server-only': path.resolve(__dirname, './node_modules/server-only/empty.js'),
      '@capacitor/core': path.resolve(__dirname, './mobile/node_modules/@capacitor/core'),
      '@capacitor/push-notifications': path.resolve(__dirname, './mobile/node_modules/@capacitor/push-notifications'),
      'firebase/firestore': path.resolve(__dirname, './node_modules/firebase/firestore'),
    },
  },
});
