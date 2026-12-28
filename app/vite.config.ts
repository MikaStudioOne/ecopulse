import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './', // hébergeable dans un sous-dossier
  plugins: [react()],
  build: { outDir: 'dist', target: 'es2022' },
  server: { host: '127.0.0.1', port: 5173 },
});
