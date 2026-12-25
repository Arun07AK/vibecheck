import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3001',
        changeOrigin: true,
        // The API refuses other origins. Vite moves to another port when 5173 is taken, so calls from
        // the page this server itself delivered are passed on without an Origin header.
        configure: (proxy) => proxy.on('proxyReq', (proxyReq, req) => {
          if (req.headers.origin === `http://${req.headers.host}`) proxyReq.removeHeader('origin');
        }),
      },
    }
  }
});
