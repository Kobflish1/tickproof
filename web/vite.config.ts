import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

/** Inject HMR/local proxy allowances strictly in Vite dev server; production build stays loopback-free. */
function devCspPlugin(): Plugin {
  return {
    name: "tickproof-dev-csp",
    apply: "serve",
    transformIndexHtml(html) {
      return html
        .replace("script-src 'self';", "script-src 'self' 'unsafe-inline';")
        .replace(
          "connect-src 'self' https://tickproof-edge.pulsepm-actions.workers.dev;",
          "connect-src 'self' https://tickproof-edge.pulsepm-actions.workers.dev ws: http:;"
        );
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [react()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "@tickproof/quant": fileURLToPath(
        new URL("../packages/quant/dist/index.js", import.meta.url)
      ),
    },
  },
  build: {
    outDir: "dist",
    assetsDir: "assets",
    sourcemap: false,
    target: "es2022",
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/react-dom") || id.includes("node_modules/react/") || id.includes("node_modules/scheduler")) {
            return "vendor";
          }
          if (id.includes("decimal.js") || id.includes("packages/quant/")) {
            return "quant";
          }
          if (id.includes("lucide-react")) {
            return "icons";
          }
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5173,
    strictPort: false,
  },
});
