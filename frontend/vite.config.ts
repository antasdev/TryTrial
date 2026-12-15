import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    headers: {
      'Referrer-Policy': 'no-referrer',
    },
    proxy: {
      '/api': {
        target: process.env.VITE_BACKEND_ORIGIN || 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
  preview: {
    headers: {
      'Referrer-Policy': 'no-referrer',
    },
  },
});
