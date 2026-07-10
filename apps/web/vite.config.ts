import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Allow any host to reach the Vite dev/preview server (it runs behind a trusted
// reverse proxy / tunnel). `true` disables the host check so changing domains
// never triggers the "host not allowed" error again.
const allowedHosts = true;

export default defineConfig({
  plugins: [react()],
  // Two pages: the main web app, and a standalone avatar page for the Flutter
  // WebView (served at /avatar-embed.html).
  build: {
    rollupOptions: {
      input: {
        main: "index.html",
        embed: "avatar-embed.html",
      },
    },
  },
  server: {
    port: 8017,
    allowedHosts,
    // Local dev only: proxy API + WebSocket to the FastAPI backend.
    proxy: {
      "/api": "http://localhost:8016",
      "/ws": { target: "ws://localhost:8016", ws: true },
    },
  },
  preview: {
    port: 8017,
    allowedHosts,
  },
});
