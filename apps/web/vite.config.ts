import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "~": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  build: {
    rollupOptions: {
      output: {
        // Tesseract resolves trained data by language code inside the worker.
        assetFileNames: (asset) => asset.names.includes("swe.traineddata.gz")
          ? "assets/receipt-ocr/swe.traineddata.gz"
          : "assets/[name]-[hash][extname]",
      },
    },
  },
  server: {
    host: "127.0.0.1",
    strictPort: true,
    proxy: {
      "/api/": process.env.VITE_API_PROXY_TARGET ?? "http://127.0.0.1:3000",
    },
  },
});
