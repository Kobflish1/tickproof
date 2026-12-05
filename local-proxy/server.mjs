#!/usr/bin/env node
/**
 * TickProof Zero-Account Local Edge Proxy (`local-proxy/server.mjs`)
 *
 * Mirrors all 13 Cloudflare Worker routes (including `/actions.json`,
 * Solana Actions v2.2.1 Blinks, Jupiter Swap API v1 guard, Solana RPC decoders,
 * and 4-layer anti-429 caching) with zero Cloudflare login or daemon required.
 *
 * Usage:
 *   cd worker && npm run build && cd ..
 *   node local-proxy/server.mjs
 */

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, "..");

/**
 * Optionally load `projects/coingecko_long_tail_trading/.env` without
 * logging, echoing, or overwriting existing `process.env` variables.
 */
function loadOptionalDotEnv(envPath) {
  if (!fs.existsSync(envPath)) return false;
  const content = fs.readFileSync(envPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    if (!/^[A-Z0-9_]+$/i.test(key)) continue;
    if (process.env[key] !== undefined && process.env[key] !== "") continue;
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
      (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
    ) {
      val = val.slice(1, -1);
    }
    if (val.length > 0) {
      process.env[key] = val;
    }
  }
  return true;
}

/**
 * Lightweight in-memory KV backing store matching Cloudflare KVNamespace `.get`/`.put`
 * so L3 shared KV cache semantics work identically in local judge mode.
 */
function createMemoryKv() {
  const store = new Map();
  return {
    async get(key, type) {
      const entry = store.get(key);
      if (!entry) return null;
      if (entry.expiresAt && Date.now() > entry.expiresAt) {
        store.delete(key);
        return null;
      }
      if (type === "json") {
        try {
          return JSON.parse(entry.value);
        } catch {
          return null;
        }
      }
      return entry.value;
    },
    async put(key, value, options) {
      const ttlSec = options?.expirationTtl;
      const expiresAt = typeof ttlSec === "number" && ttlSec > 0 ? Date.now() + ttlSec * 1000 : 0;
      store.set(key, { value: String(value), expiresAt });
    }
  };
}

const MAX_READ_BYTES = 24 * 1024; // Allow Worker's strict 16 KB guard to return exact HTTP 413

async function readNodeRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let exceeded = false;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total <= MAX_READ_BYTES) {
        chunks.push(chunk);
      } else {
        exceeded = true;
      }
    });
    req.on("end", () => {
      if (exceeded) {
        // Pass >16KB buffer so Worker emits canonical HTTP 413 JSON response
        resolve(new Uint8Array(16 * 1024 + 1));
      } else {
        resolve(Buffer.concat(chunks));
      }
    });
    req.on("error", reject);
  });
}

async function main() {
  loadOptionalDotEnv(path.join(projectRoot, ".env"));
  loadOptionalDotEnv(path.join(projectRoot, "worker", ".dev.vars"));

  const bundlePath = path.join(projectRoot, "worker", "dist", "index.js");
  if (!fs.existsSync(bundlePath)) {
    console.error(
      `[tickproof-local-proxy] Missing built worker bundle at ${bundlePath}. Run: cd worker && npm run build`
    );
    process.exit(1);
  }

  const workerMod = await import(pathToFileURL(bundlePath).href);
  const worker = workerMod.default;
  const verifyAndLoadExternalSnapshot = workerMod.verifyAndLoadExternalSnapshot;

  // Hydrate Slice 1's golden mainnet snapshot fixture if present on disk (verified JCS SHA-256)
  const fixturePath = path.join(projectRoot, "fixtures", "mainnet_golden_snapshot.json");
  let snapshotStatus = "embedded_seed";
  if (typeof verifyAndLoadExternalSnapshot === "function" && fs.existsSync(fixturePath)) {
    try {
      const raw = JSON.parse(fs.readFileSync(fixturePath, "utf8"));
      const info = await verifyAndLoadExternalSnapshot(raw, "fixtures/mainnet_golden_snapshot.json");
      if (info.loaded) {
        snapshotStatus = `${info.label} (${info.pool_count} pools, ${info.captured_at_utc})`;
      } else {
        console.warn(
          `[tickproof-local-proxy] Warning: refused ${fixturePath} (${info.reason || "snapshot_sha256 mismatch"}); using embedded seed snapshot.`
        );
      }
    } catch (err) {
      console.warn(
        `[tickproof-local-proxy] Warning: could not verify/parse ${fixturePath}; using embedded seed snapshot.`
      );
    }
  }

  const env = {
    CACHE_KV: createMemoryKv(),
    COINGECKO_PRO_API_KEY: process.env.COINGECKO_PRO_API_KEY || undefined,
    COINGECKO_DEMO_API_KEY: process.env.COINGECKO_DEMO_API_KEY || undefined,
    JUPITER_API_KEY: process.env.JUPITER_API_KEY || undefined,
    SOLANA_MAINNET_RPC_URL:
      process.env.SOLANA_MAINNET_RPC_URL || "https://api.mainnet-beta.solana.com",
    SOLANA_MAINNET_RPC_FALLBACK_URL: process.env.SOLANA_MAINNET_RPC_FALLBACK_URL || undefined,
    SOLANA_DEVNET_RPC_URL:
      process.env.SOLANA_DEVNET_RPC_URL || "https://solana-devnet.gateway.tatum.io",
    ALLOWED_ORIGIN: process.env.ALLOWED_ORIGIN || "*",
    TICKPROOF_APP_URL: process.env.TICKPROOF_APP_URL || "https://kobflish1.github.io/tickproof/",
    MAX_IP_RPM: process.env.MAX_IP_RPM || undefined,
    DISABLE_UPSTREAM_PACING: process.env.DISABLE_UPSTREAM_PACING || undefined
  };

  const cgTier = env.COINGECKO_PRO_API_KEY
    ? "pro"
    : env.COINGECKO_DEMO_API_KEY
      ? "demo"
      : "public";

  const port = Number.parseInt(process.env.PORT || "8787", 10);
  const host = process.env.HOST || "127.0.0.1";

  const ctx = {
    waitUntil(promise) {
      Promise.resolve(promise).catch(() => {});
    }
  };

  const server = http.createServer(async (req, res) => {
    try {
      const reqHost = req.headers.host || `${host}:${port}`;
      const reqUrl = `http://${reqHost}${req.url || "/"}`;
      const method = (req.method || "GET").toUpperCase();

      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (v === undefined) continue;
        const lk = k.toLowerCase();
        if (lk === "cf-connecting-ip" || lk === "x-forwarded-for" || lk === "x-real-ip") {
          continue;
        }
        if (Array.isArray(v)) {
          for (const item of v) headers.append(k, item);
        } else {
          headers.set(k, v);
        }
      }
      headers.set("X-Forwarded-For", req.socket?.remoteAddress || "127.0.0.1");

      let body = undefined;
      if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS") {
        body = await readNodeRequestBody(req);
      }

      const webReq = new Request(reqUrl, { method, headers, body });
      const webRes = await worker.fetch(webReq, env, ctx);

      const outHeaders = {};
      webRes.headers.forEach((val, key) => {
        outHeaders[key] = val;
      });
      res.writeHead(webRes.status, outHeaders);

      if (method === "HEAD" || !webRes.body) {
        res.end();
        return;
      }
      const arr = new Uint8Array(await webRes.arrayBuffer());
      res.end(arr);
    } catch (err) {
      if (!res.headersSent) {
        res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      }
      res.end(JSON.stringify({ error: "LOCAL_PROXY_ERROR", message: "Internal proxy error" }));
    }
  });

  server.listen(port, host, () => {
    console.log(
      `[tickproof-local-proxy] Listening on http://${host}:${port} | cg_tier=${cgTier} | snapshot=${snapshotStatus}`
    );
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("[tickproof-local-proxy] Fatal startup error:", err?.message || err);
  process.exit(1);
});
