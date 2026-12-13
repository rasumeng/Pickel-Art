import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const studio = `http://127.0.0.1:${process.env.PORT ?? 4321}`;

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // Allow access through Tailscale Serve (https://<pc>.<tailnet>.ts.net).
    allowedHosts: [".ts.net", "localhost"],
    proxy: {
      "/api": studio,
      "/ws": { target: studio, ws: true },
    },
  },
  build: {
    target: "safari16",
  },
});
