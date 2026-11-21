import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// https://vite.dev/config/
export default defineConfig({
  // The preview is served from the sandbox's public *.vercel.run domain.
  server: { host: "0.0.0.0", allowedHosts: true },
  plugins: [react(), tailwindcss()],
});
