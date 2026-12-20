import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// `npm run dev` serves the UI on :5173 and forwards the API to the dev server on :8000
// (server/dev.sh). `npm run build` writes web/dist, which that server also serves.
export default defineConfig({
  plugins: [react()],
  // three.js alone is ~1 MB; it is a LAN app, so one bundle is fine.
  build: { chunkSizeWarningLimit: 2000 },
  server: {
    host: true,
    port: 5173,
    proxy: {
      "/api": { target: "http://localhost:8000", ws: true },
      "/home-files": "http://localhost:8000",
    },
  },
});
