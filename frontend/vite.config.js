import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development, Vite forwards /api (and later /ws) to the Express backend,
// so the browser only talks to one origin and no CORS setup is needed.
// Set BACKEND_URL when the backend is not on localhost:4000 (e.g. inside Docker).
const backendUrl = process.env.BACKEND_URL || 'http://localhost:4000';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': { target: backendUrl, changeOrigin: true },
      '/ws': { target: backendUrl.replace(/^http/, 'ws'), ws: true },
    },
  },
});
