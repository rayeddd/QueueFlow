import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';
import { validateApiUrl } from './src/lib/validate-api-url';

// https://vitejs.dev/config/
export default defineConfig(({ mode, command }) => {
  // Load environment variables for the current mode
  const env = loadEnv(mode, process.cwd(), '');
  const isProduction = mode === 'production' || (command === 'build' && mode !== 'development');

  if (isProduction) {
    const result = validateApiUrl(env.VITE_API_BASE_URL, true);
    if (!result.valid) {
      throw new Error(`\n[QueueFlow Mobile Build Error]\n❌ ${result.error}\n`);
    }
  }

  return {
    plugins: [
      react(),
      tailwindcss(),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    server: {
      port: 5173,
      host: true,
    },
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      sourcemap: true,
    },
  };
});

