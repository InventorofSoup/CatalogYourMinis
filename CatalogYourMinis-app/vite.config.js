import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build: {
    chunkSizeWarningLimit: 750,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("@firebase/") || id.includes("/firebase/")) return "firebase";
          if (id.includes("react")) return "react";
          return undefined;
        },
      },
    },
  },
});
