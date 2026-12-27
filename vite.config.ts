import path from "path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  server: {
    proxy: {
      // Dev only: VITE_SHOP_API_URL=/shop-api reaches the storefront API (backend/, port 5001)
      // through Vite, so the browser stays same-origin whatever host the preview runs on.
      // Origin is stripped because the API's CORS allow-list only knows real storefront origins.
      "/shop-api": {
        target: `http://127.0.0.1:${process.env.SHOP_API_PORT || 5001}`,
        changeOrigin: true,
        rewrite: (requestPath) => requestPath.replace(/^\/shop-api/, ""),
        configure: (proxy) => {
          proxy.on("proxyReq", (proxyReq) => {
            proxyReq.removeHeader("origin");
          });
        },
      },
    },
  },
  optimizeDeps: {
    exclude: [
      "same-runtime/dist/jsx-dev-runtime",
      "same-runtime/dist/jsx-runtime",
    ],
  },
});
