import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// `base: './'` makes the build work from any folder or static host (Vercel, S3, a USB stick,
// or opened locally as the offline backup). Dev and preview bind to localhost only.
export default defineConfig({
  base: './',
  plugins: [react()],
  server: { host: '127.0.0.1', port: 5190 },
  preview: { host: '127.0.0.1', port: 5191 },
  build: { outDir: 'dist', sourcemap: false },
});
