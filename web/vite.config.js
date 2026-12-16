import { defineConfig } from 'vite';

export default defineConfig({
  // React 19 without classic-transform imports: use the automatic JSX runtime.
  esbuild: { jsx: 'automatic' },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:8080',
      '/v1': 'http://localhost:8080',
    },
  },
});