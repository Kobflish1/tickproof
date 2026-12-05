import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss()],
  resolve: {
    preserveSymlinks: false
  },
  optimizeDeps: {
    include: ["decimal.js", "@tickproof/quant"]
  },
  build: {
    target: "es2022",
    sourcemap: false,
    outDir: "dist",
    assetsDir: "assets"
  },
  server: {
    host: "127.0.0.1",
    port: 5173
  }
});
