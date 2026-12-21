import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const apiTarget = "http://localhost:4000";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      "/auth": apiTarget,
      "/api": apiTarget,
      "/public": apiTarget,
      "/generation-jobs": apiTarget,
      "/sites": apiTarget,
      "/pages": apiTarget,
      "/published": apiTarget,
    },
  },
});
