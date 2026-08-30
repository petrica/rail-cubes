import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { port: 5175 },
  build: {
    rollupOptions: {
      output: {
        // three.js is most of the bundle and changes far less often than the
        // app does. Splitting it means shipping a new version of the app does
        // not invalidate it for anyone who has already visited.
        manualChunks: {
          three: ['three'],
          react: ['react', 'react-dom'],
        },
      },
    },
  },
});
