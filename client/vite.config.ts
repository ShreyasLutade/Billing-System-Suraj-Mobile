import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

/** In dev, /shop/* opens the customer website (production: server/src/index.ts). */
const shopPage: Plugin = {
  name: "shop-page",
  configureServer(server) {
    server.middlewares.use((request, _res, next) => {
      const req = request as { url?: string };
      if (/^\/shop(\/[^.]*)?(\?.*)?$/.test(req.url || "")) req.url = "/shop.html";
      next();
    });
  },
};

export default defineConfig({
  plugins: [react(), shopPage],
  build: {
    // Two apps: the billing app, and the customer website with its own small bundle.
    rollupOptions: { input: { main: "index.html", shop: "shop.html" } },
  },
  optimizeDeps: {
    // Lazy import("barcode-detector/pure") needs a fresh prebundle after install.
    include: ["barcode-detector", "barcode-detector/pure"],
  },
  server: {
    port: 5173,
    host: true,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:4000",
        changeOrigin: true,
      },
    },
  },
});
