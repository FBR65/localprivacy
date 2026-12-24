import { defineConfig } from 'vite';

export default defineConfig({
  server: { port: 5199, strictPort: true },
  // Der Spike misst nur; keine CSP, keine Daten-Mounts.
});
