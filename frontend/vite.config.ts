import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const API_TARGET = mode === 'production' 
    ? 'http://127.0.0.1:8080'  // для сборки
    : 'http://localhost:8080';  // для dev

  return {
    server: {
      proxy: {
        '/products':   { target: API_TARGET, changeOrigin: true },
        '/categories': { target: API_TARGET, changeOrigin: true },
        '/stock':      { target: API_TARGET, changeOrigin: true },
        '/orders':     { target: API_TARGET, changeOrigin: true },
        '/reports':    { target: API_TARGET, changeOrigin: true },
        '/hubs':       { target: API_TARGET, changeOrigin: true, ws: true },
        '/auth':       { target: API_TARGET, changeOrigin: true },
        '/users':      { target: API_TARGET, changeOrigin: true },
        '/audit':      { target: API_TARGET, changeOrigin: true },
      }
    }
  }
})
