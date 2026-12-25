import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // Published in a subfolder
  server: { port: 5190, strictPort: true },
  build: { target: 'esnext', chunkSizeWarningLimit: 2000 },
});
