import { defineConfig, configDefaults } from 'vitest/config';
import path from 'path';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.{test,spec}.?(c|m)[jt]s?(x)'],
    exclude: [
      ...configDefaults.exclude,
      ...(process.env.FIRESTORE_EMULATOR_HOST ? [] : ['tests/**/*.emulator.test.*']),
    ],
    alias: {
      '@': path.resolve(__dirname, './src'),
      'server-only': path.resolve(__dirname, './node_modules/server-only/empty.js'),
      react: path.resolve(__dirname, './node_modules/react'),
      'react-dom': path.resolve(__dirname, './node_modules/react-dom'),
      'lucide-react': path.resolve(__dirname, './node_modules/lucide-react'),
      '@capacitor/core': path.resolve(__dirname, './mobile/node_modules/@capacitor/core'),
      '@capacitor/app': path.resolve(__dirname, './mobile/node_modules/@capacitor/app'),
      '@capacitor/push-notifications': path.resolve(__dirname, './mobile/node_modules/@capacitor/push-notifications'),
      'firebase/app': path.resolve(__dirname, './node_modules/firebase/app'),
      'firebase/auth': path.resolve(__dirname, './node_modules/firebase/auth'),
      'firebase/firestore': path.resolve(__dirname, './node_modules/firebase/firestore'),
    },
  },
});
