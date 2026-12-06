import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: "build",
    assetsDir: "static",
  },
  server: {
    port: 3000,
    strictPort: true,
    proxy: {
      "/api": "http://localhost:8080",
      "/admin": "http://localhost:8080",
      "/login": "http://localhost:8080",
      "/sign-in": "http://localhost:8080",
      "/redir": "http://localhost:8080",
      "/logout": "http://localhost:8080",
      "/complete": "http://localhost:8080",
      "/ws": { target: "http://localhost:8080", ws: true, changeOrigin: true },
    },
  },
  test: { globals: true, environment: "node" },
});
