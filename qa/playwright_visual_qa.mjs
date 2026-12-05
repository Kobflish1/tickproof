#!/usr/bin/env node
/**
 * TickProof Dual-Viewport Playwright Visual QA & Interactive Audit
 *
 * Desktop: 1440x900 @ deviceScaleFactor 2
 * Mobile:  390x844  @ deviceScaleFactor 2
 *
 * Usage:
 *   node qa/playwright_visual_qa.mjs
 *   node qa/playwright_visual_qa.mjs --url https://kobflish1.github.io/tickproof/ --smoke-only
 */

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const DEFAULT_DIST_DIR = path.join(ROOT_DIR, "web", "dist");
const DEFAULT_OUT_DIR = path.join(ROOT_DIR, "docs", "screenshots");
const DEFAULT_REPORT_PATH = path.join(__dirname, "qa_report.json");
const MACOS_CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

function resolveChromiumExecutablePath() {
  const candidates = [
    process.env.CHROME_PATH,
    MACOS_CHROME_PATH,
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser"
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  for (const bin of ["google-chrome", "chromium", "chromium-browser"]) {
    try {
      const resolved = execFileSync("which", [bin], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"]
      }).trim();
      if (resolved && fs.existsSync(resolved)) {
        return resolved;
      }
    } catch {
      // Try next binary name
    }
  }
  // Fall back to Playwright's default browser resolution
  return undefined;
}

const SPYX_10BPS = "6truu3rZuiB9rKQg4VYC3Dt3QwV7DgwGqXrYUcrvnDDE";
const MONERO_SPOOF = "EmcrVz9WW3pWc6Zty1QMQ76RCjHnSdNpj54Muv6NMvNp";
const FORBIDDEN_DIRECT_HOSTS = [
  "127.0.0.1:8787",
  "api.coingecko.com",
  "pro-api.coingecko.com",
  "api.geckoterminal.com",
  "quote-api.jup.ag",
  "api.jup.ag",
  "lite-api.jup.ag"
];

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".json": "application/json; charset=utf-8",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8"
};

function parseArgs(argv) {
  const opts = {
    url: null,
    smokeOnly: false,
    outDir: DEFAULT_OUT_DIR,
    distDir: DEFAULT_DIST_DIR,
    reportPath: DEFAULT_REPORT_PATH
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--url" && argv[i + 1]) {
      opts.url = argv[i + 1];
      i += 1;
    } else if (arg === "--smoke-only") {
      opts.smokeOnly = true;
    } else if (arg === "--out-dir" && argv[i + 1]) {
      opts.outDir = path.resolve(argv[i + 1]);
      i += 1;
    } else if (arg === "--dist-dir" && argv[i + 1]) {
      opts.distDir = path.resolve(argv[i + 1]);
      i += 1;
    } else if (arg === "--report" && argv[i + 1]) {
      opts.reportPath = path.resolve(argv[i + 1]);
      i += 1;
    }
  }
  return opts;
}

function startStaticServer(distDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const rawUrl = req.url || "/";
      const cleanPath = decodeURIComponent(rawUrl.split("?")[0]);
      let filePath = path.join(distDir, cleanPath === "/" ? "index.html" : cleanPath);
      if (!filePath.startsWith(distDir)) {
        res.writeHead(403);
        res.end("Forbidden");
        return;
      }
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(distDir, "index.html");
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, {
        "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
        "Cache-Control": "no-store"
      });
      fs.createReadStream(filePath).pipe(res);
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({
        server,
        url: `http://127.0.0.1:${addr.port}/`
      });
    });
  });
}

async function waitForTabSettled(page, tabId) {
  await page
    .waitForFunction(
      (id) => {
        const text = document.body.innerText || "";
        const hasWideSvg = [...document.querySelectorAll("main svg")].some((s) => {
          const r = s.getBoundingClientRect();
          return r.width >= 200 && r.height >= 80;
        });
        if (id === "range") {
          return text.includes("SPYx") && text.includes("9.324522") && hasWideSvg;
        }
        if (id === "compare") {
          return (
            !text.includes("Loading live Solana Mainnet") &&
            text.includes("3-Level Yield Trap") &&
            hasWideSvg
          );
        }
        if (id === "rwa") {
          return (
            text.includes("NVDAx (m=") &&
            text.includes("SPYx (m=") &&
            text.includes("QQQx (m=") &&
            text.includes("CRCLx (m=") &&
            text.includes("TSLAx (m=") &&
            /NYSE:\s*(OPEN|PRE_MARKET|AFTER_HOURS|WEEKEND_CLOSED)\b/.test(text) &&
            !text.includes("N_daily = 0") &&
            hasWideSvg
          );
        }
        if (id === "firewall") {
          return text.includes("MONERO") && !/Loading [A-Za-z0-9/]+/.test(text);
        }
        return true;
      },
      tabId,
      { timeout: 25000 }
    )
    .catch(() => {});
  try {
    await page.waitForLoadState("networkidle", { timeout: 12000 });
  } catch {
    // Allow minor trailing requests to complete cleanly
  }
  await page.evaluate(async () => {
    if (document.fonts && document.fonts.ready) {
      await document.fonts.ready;
    }
  });
  await page.waitForTimeout(500);
}

async function auditCurrentDom(page, label, isMobile) {
  return page.evaluate(
    ({ tabLabel, mobile }) => {
      function parseRgba(str) {
        if (!str || str === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
        const m = str.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,/\s]+([\d.]+))?\s*\)/i);
        if (!m) return null;
        return {
          r: Number(m[1]),
          g: Number(m[2]),
          b: Number(m[3]),
          a: m[4] !== undefined ? Number(m[4]) : 1
        };
      }

      function parseGradientFallback(bgImage) {
        if (!bgImage || bgImage === "none" || !bgImage.includes("gradient")) return null;
        const matches = [...bgImage.matchAll(/rgba?\([^)]+\)/gi)];
        if (matches.length === 0) return null;
        const parsed = matches.map((x) => parseRgba(x[0])).filter(Boolean);
        if (parsed.length === 0) return null;
        // Blend representative first & middle stop
        const sum = parsed.reduce(
          (acc, c) => ({ r: acc.r + c.r, g: acc.g + c.g, b: acc.b + c.b, a: acc.a + c.a }),
          { r: 0, g: 0, b: 0, a: 0 }
        );
        return {
          r: sum.r / parsed.length,
          g: sum.g / parsed.length,
          b: sum.b / parsed.length,
          a: sum.a / parsed.length
        };
      }

      function compositeOver(fg, bg) {
        const a = fg.a + bg.a * (1 - fg.a);
        if (a <= 0) return { r: 11, g: 15, b: 23, a: 1 };
        return {
          r: (fg.r * fg.a + bg.r * bg.a * (1 - fg.a)) / a,
          g: (fg.g * fg.a + bg.g * bg.a * (1 - fg.a)) / a,
          b: (fg.b * fg.a + bg.b * bg.a * (1 - fg.a)) / a,
          a
        };
      }

      function relLuminance({ r, g, b }) {
        const toLin = (v) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
        };
        return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
      }

      function contrastRatio(c1, c2) {
        const l1 = relLuminance(c1);
        const l2 = relLuminance(c2);
        const lighter = Math.max(l1, l2);
        const darker = Math.min(l1, l2);
        return (lighter + 0.05) / (darker + 0.05);
      }

      function effectiveBg(el) {
        const layers = [];
        let cur = el;
        while (cur && cur.nodeType === 1) {
          const cs = getComputedStyle(cur);
          const bgc = parseRgba(cs.backgroundColor);
          const grad = parseGradientFallback(cs.backgroundImage);
          const op = parseFloat(cs.opacity || "1");
          if (grad && grad.a > 0.01) {
            layers.push({ r: grad.r, g: grad.g, b: grad.b, a: grad.a * op });
          }
          if (bgc && bgc.a > 0.01) {
            layers.push({ r: bgc.r, g: bgc.g, b: bgc.b, a: bgc.a * op });
          }
          cur = cur.parentElement;
        }
        // Start from terminal base canvas #0B0F17
        let acc = { r: 11, g: 15, b: 23, a: 1 };
        for (let i = layers.length - 1; i >= 0; i -= 1) {
          acc = compositeOver(layers[i], acc);
        }
        return acc;
      }

      function isInsideDisabled(el) {
        let cur = el;
        while (cur && cur.nodeType === 1) {
          if (cur.hasAttribute("disabled") || cur.getAttribute("aria-disabled") === "true") {
            return true;
          }
          cur = cur.parentElement;
        }
        return false;
      }

      function isVisibleEl(el) {
        if (!el || el.nodeType !== 1) return false;
        const tag = el.tagName.toUpperCase();
        if (["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "OPTION"].includes(tag)) return false;
        const cs = getComputedStyle(el);
        if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) <= 0.01) {
          return false;
        }
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0.5 || rect.height <= 0.5) return false;
        if (cs.clip === "rect(0px, 0px, 0px, 0px)" && rect.width <= 1 && rect.height <= 1) {
          return false;
        }
        return true;
      }

      const scrollWidth = document.documentElement.scrollWidth;
      const innerWidth = window.innerWidth;
      const overflowPx = Math.max(0, scrollWidth - innerWidth);

      // Visible nav tabs
      const allTabs = [...document.querySelectorAll('header nav button[role="tab"]')].filter(isVisibleEl);
      const navTabLabels = allTabs.map((b) => (b.textContent || "").trim());

      // Check for offending composite /100 score strings (e.g., "87/100") and internal spec codenames
      const bodyText = document.body.innerText || "";
      const compositeScoreMatches = bodyText.match(/\b\d{1,3}\s*\/\s*100\b/g) || [];
      const internalCodenameMatches =
        bodyText.match(/\b(BR-\d{2}|CP-\d{2}|G0\d|Dossier)\b/g) || [];

      // Attribution footer links
      const footerLinks = [...document.querySelectorAll("footer a")].map((a) => ({
        text: (a.textContent || "").trim(),
        href: a.getAttribute("href") || "",
        visible: isVisibleEl(a)
      }));
      const hasCgAttribution = footerLinks.some(
        (l) => l.visible && /coingecko\.com\/en\/api/i.test(l.href) && /powered by coingecko api/i.test(l.text)
      );
      const hasGtAttribution = footerLinks.some(
        (l) =>
          l.visible &&
          /geckoterminal\.com/i.test(l.href) &&
          /on-chain data provided by geckoterminal/i.test(l.text)
      );

      // Chart SVGs (non-icon large SVGs)
      const chartSvgs = [...document.querySelectorAll("main svg")]
        .map((svg) => {
          const r = svg.getBoundingClientRect();
          return {
            width: Math.round(r.width),
            height: Math.round(r.height),
            ariaLabel: svg.getAttribute("aria-label") || ""
          };
        })
        .filter((s) => s.width >= 100 || s.height >= 100);

      // Walk visible text nodes for font size & WCAG AA contrast
      let minHtmlFontPx = Infinity;
      let minHtmlFontSample = "";
      let minSvgFontPx = Infinity;
      let minSvgFontSample = "";
      const sub12Html = [];
      const sub12Svg = [];
      const contrastFailures = [];
      let contrastCheckedCount = 0;
      let minContrastRatio = Infinity;
      let minContrastSample = null;

      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        const raw = (node.nodeValue || "").trim();
        if (!raw) continue;
        // Skip pure punctuation separators like "•" or "·"
        if (/^[•·|/—–-]+$/.test(raw)) continue;

        const parent = node.parentElement;
        if (!parent || !isVisibleEl(parent)) continue;

        const isSvgText = parent.namespaceURI === "http://www.w3.org/2000/svg";
        const cs = getComputedStyle(parent);
        const fontSize = parseFloat(cs.fontSize || "0");
        const fontWeight = parseInt(cs.fontWeight || "400", 10);

        if (isSvgText) {
          if (fontSize < minSvgFontPx) {
            minSvgFontPx = fontSize;
            minSvgFontSample = raw.slice(0, 40);
          }
          if (fontSize < 11.95 && sub12Svg.length < 15) {
            sub12Svg.push({ text: raw.slice(0, 40), fontSize: Number(fontSize.toFixed(2)) });
          }
          // Check SVG fill contrast
          const fill = parseRgba(cs.fill);
          if (fill && fill.a > 0.1) {
            const bg = effectiveBg(parent);
            const fg = compositeOver({ ...fill, a: fill.a * parseFloat(cs.opacity || "1") }, bg);
            const ratio = contrastRatio(fg, bg);
            contrastCheckedCount += 1;
            const threshold = fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700) ? 3.0 : 4.5;
            if (ratio < minContrastRatio) {
              minContrastRatio = ratio;
              minContrastSample = {
                text: raw.slice(0, 40),
                ratio: Number(ratio.toFixed(2)),
                fg: cs.fill,
                fontSize,
                isSvg: true
              };
            }
            if (ratio < threshold && contrastFailures.length < 25) {
              contrastFailures.push({
                text: raw.slice(0, 40),
                ratio: Number(ratio.toFixed(2)),
                required: threshold,
                fg: cs.fill,
                bg: `rgb(${Math.round(bg.r)},${Math.round(bg.g)},${Math.round(bg.b)})`,
                fontSize: Number(fontSize.toFixed(1)),
                isSvg: true
              });
            }
          }
          continue;
        }

        if (fontSize < minHtmlFontPx) {
          minHtmlFontPx = fontSize;
          minHtmlFontSample = raw.slice(0, 40);
        }
        if (fontSize < 11.95 && sub12Html.length < 15) {
          sub12Html.push({ text: raw.slice(0, 40), fontSize: Number(fontSize.toFixed(2)) });
        }

        if (isInsideDisabled(parent)) continue;

        const fgRaw = parseRgba(cs.color);
        if (!fgRaw) continue;
        let opacityAcc = 1;
        let cur = parent;
        while (cur && cur.nodeType === 1) {
          opacityAcc *= parseFloat(getComputedStyle(cur).opacity || "1");
          cur = cur.parentElement;
        }
        const bg = effectiveBg(parent);
        const fg = compositeOver({ ...fgRaw, a: fgRaw.a * opacityAcc }, bg);
        const ratio = contrastRatio(fg, bg);
        contrastCheckedCount += 1;
        const isLarge = fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700);
        const threshold = isLarge ? 3.0 : 4.5;

        if (ratio < minContrastRatio) {
          minContrastRatio = ratio;
          minContrastSample = {
            text: raw.slice(0, 40),
            ratio: Number(ratio.toFixed(2)),
            fg: cs.color,
            bg: `rgb(${Math.round(bg.r)},${Math.round(bg.g)},${Math.round(bg.b)})`,
            fontSize: Number(fontSize.toFixed(1)),
            isSvg: false
          };
        }
        if (ratio < threshold && contrastFailures.length < 25) {
          contrastFailures.push({
            text: raw.slice(0, 40),
            ratio: Number(ratio.toFixed(2)),
            required: threshold,
            fg: cs.color,
            bg: `rgb(${Math.round(bg.r)},${Math.round(bg.g)},${Math.round(bg.b)})`,
            fontSize: Number(fontSize.toFixed(1)),
            tag: parent.tagName.toLowerCase(),
            isSvg: false
          });
        }
      }

      // Check wide table/element culprits if overflowing
      const overflowCulprits = [];
      if (overflowPx > 0) {
        for (const el of document.querySelectorAll("*")) {
          const r = el.getBoundingClientRect();
          if (r.right > innerWidth + 1 && r.width > 0 && r.height > 0) {
            overflowCulprits.push({
              tag: el.tagName.toLowerCase(),
              cls: (el.className || "").toString().slice(0, 80),
              right: Math.round(r.right),
              width: Math.round(r.width)
            });
            if (overflowCulprits.length >= 10) break;
          }
        }
      }

      return {
        label: tabLabel,
        mobile,
        viewport: { innerWidth, innerHeight: window.innerHeight, scrollWidth },
        overflowPx,
        overflowCulprits,
        navTabCount: navTabLabels.length,
        navTabLabels,
        compositeScoreMatches,
        internalCodenameMatches,
        hasCgAttribution,
        hasGtAttribution,
        chartSvgCount: chartSvgs.length,
        chartSvgs,
        minHtmlFontPx: minHtmlFontPx === Infinity ? null : Number(minHtmlFontPx.toFixed(2)),
        minHtmlFontSample,
        minSvgFontPx: minSvgFontPx === Infinity ? null : Number(minSvgFontPx.toFixed(2)),
        minSvgFontSample,
        sub12Html,
        sub12Svg,
        contrastCheckedCount,
        minContrastRatio: minContrastRatio === Infinity ? null : Number(minContrastRatio.toFixed(2)),
        minContrastSample,
        contrastFailureCount: contrastFailures.length,
        contrastFailures
      };
    },
    { tabLabel: label, mobile: isMobile }
  );
}

async function run() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.smokeOnly) {
    fs.mkdirSync(opts.outDir, { recursive: true });
  }

  let serverHandle = null;
  let baseUrl = opts.url;
  if (!baseUrl) {
    if (!fs.existsSync(path.join(opts.distDir, "index.html"))) {
      throw new Error(`Missing production build at ${opts.distDir}/index.html`);
    }
    serverHandle = await startStaticServer(opts.distDir);
    baseUrl = serverHandle.url;
  }
  if (!baseUrl.endsWith("/")) baseUrl += "/";

  const executablePath = resolveChromiumExecutablePath();
  const browser = await chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"]
  });

  const consoleErrors = [];
  const pageErrors = [];
  const unexpectedHttpErrors = [];
  const expectedVetoResponses = [];
  const failedRequests = [];
  const forbiddenHostHits = [];
  const apiHostsSeen = new Set();
  const screenshotsWritten = [];

  let expectMoneroVeto = false;

  const attachListeners = (page, contextTag) => {
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        const txt = msg.text();
        // Browser logs "Failed to load resource: the server responded with a status of 400 ()" on intentional veto test
        if (expectMoneroVeto && txt.includes("400")) {
          return;
        }
        consoleErrors.push({ context: contextTag, text: txt });
      }
    });
    page.on("pageerror", (err) => {
      pageErrors.push({ context: contextTag, message: String(err) });
    });
    page.on("request", (req) => {
      const u = req.url();
      for (const bad of FORBIDDEN_DIRECT_HOSTS) {
        if (u.includes(bad)) {
          forbiddenHostHits.push({ context: contextTag, url: u, host: bad });
        }
      }
      if (u.includes("/api/") || u.includes("/actions.json")) {
        try {
          apiHostsSeen.add(new URL(u).origin);
        } catch {}
      }
    });
    page.on("response", (res) => {
      const status = res.status();
      const u = res.url();
      if (status >= 400) {
        const isIntentionalMoneroVeto =
          expectMoneroVeto &&
          status === 400 &&
          u.includes("/api/v1/jupiter/quote") &&
          u.includes(MONERO_SPOOF);
        if (isIntentionalMoneroVeto) {
          expectedVetoResponses.push({ url: u, status });
        } else {
          unexpectedHttpErrors.push({ context: contextTag, url: u, status });
        }
      }
    });
    page.on("requestfailed", (req) => {
      const errText = req.failure()?.errorText || "unknown";
      if (errText === "net::ERR_ABORTED") return;
      failedRequests.push({ context: contextTag, url: req.url(), error: errText });
    });
  };

  const desktopAudits = [];
  const mobileAudits = [];
  const interactive = {};

  try {
    // =========================================================
    // 1. DESKTOP 1440x900 @ 2x
    // =========================================================
    const dCtx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 2
    });
    const dPage = await dCtx.newPage();
    attachListeners(dPage, "desktop");

    await dPage.goto(`${baseUrl}#range`, { waitUntil: "domcontentloaded", timeout: 25000 });
    await waitForTabSettled(dPage, "range");
    desktopAudits.push(await auditCurrentDom(dPage, "range", false));
    if (!opts.smokeOnly) {
      const p = path.join(opts.outDir, "01_range_lvr_desktop.png");
      await dPage.screenshot({ path: p, fullPage: false });
      screenshotsWritten.push(p);
    }

    // Tab 2: #compare
    await dPage.locator('header nav[aria-label="Primary terminal views"] button[role="tab"]').nth(1).click();
    await waitForTabSettled(dPage, "compare");
    desktopAudits.push(await auditCurrentDom(dPage, "compare", false));
    if (!opts.smokeOnly) {
      const p = path.join(opts.outDir, "02_cross_pool_compare_desktop.png");
      await dPage.screenshot({ path: p, fullPage: false });
      screenshotsWritten.push(p);
    }

    // Open ReceiptDrawer from #compare via Attest Comparison Receipt button and verify live Blink Memo TX build
    const compareReceiptBtn = dPage.getByRole("button", { name: /Attest Comparison Receipt/i });
    if (await compareReceiptBtn.isVisible().catch(() => false)) {
      await compareReceiptBtn.click();
    } else {
      await dPage.getByRole("button", { name: /Receipt/i }).first().click();
    }
    await dPage.waitForSelector('aside[aria-label], [role="dialog"]', { timeout: 6000 }).catch(() => {});
    await dPage.waitForFunction(
      () => (document.body.innerText || "").includes("86 / 86 B"),
      null,
      { timeout: 10000 }
    );
    const buildTxBtn = dPage.getByRole("button", { name: /Build Unsigned Blink Memo TX/i });
    await buildTxBtn.click();
    await dPage.waitForFunction(
      () => (document.body.innerText || "").includes("Unsigned TX Ready"),
      null,
      { timeout: 15000 }
    );
    await dPage.waitForTimeout(350);

    const drawerCheck = await dPage.evaluate(() => {
      const aside = document.querySelector("aside");
      const text = aside ? aside.innerText : document.body.innerText;
      const shaMatch = text.match(/\b[a-f0-9]{64}\b/i);
      const has86B = text.includes("86 / 86 B");
      const hasJcs = /canonical jcs json/i.test(text);
      const hasUnsignedTx = text.includes("Unsigned TX Ready");
      const hasMemoPrefix = text.includes("TICKPROOF:v1:");
      const hasMemoHashMatch = text.includes("Memo SHA-256 matches JCS receipt");
      const hasViewReceiptScope = text.includes("scope: view_receipt");
      // Ensure SHA-256, Unsigned TX Ready, and matched receipt pill are cleanly framed
      const scroller = aside ? aside.querySelector(".overflow-y-auto") : null;
      if (scroller) scroller.scrollTop = 105;
      return {
        hasSha256: Boolean(shaMatch),
        sha256Sample: shaMatch ? shaMatch[0] : null,
        has86B,
        hasJcs,
        hasUnsignedTx,
        hasMemoPrefix,
        hasMemoHashMatch,
        hasViewReceiptScope
      };
    });
    interactive.receiptDrawerAndBlinkTx = drawerCheck;

    if (!opts.smokeOnly) {
      const p = path.join(opts.outDir, "05_receipt_drawer_desktop.png");
      await dPage.screenshot({ path: p, fullPage: false });
      screenshotsWritten.push(p);
    }
    await dPage.keyboard.press("Escape");
    await dPage.waitForTimeout(250);

    // Tab 3: #rwa
    await dPage.locator('header nav[aria-label="Primary terminal views"] button[role="tab"]').nth(2).click();
    await waitForTabSettled(dPage, "rwa");
    // Bounded explicit wait so the NYSE session header pill from /api/v1/rwa/markets renders before capture
    const nysePillLocator = dPage
      .locator("main span.tp-badge")
      .filter({ hasText: /NYSE:\s*(OPEN|PRE_MARKET|AFTER_HOURS|WEEKEND_CLOSED)\s*\(/ })
      .first();
    await nysePillLocator.waitFor({ state: "visible", timeout: 10000 }).catch(() => {});
    interactive.rwaNysePill = {
      visible: await nysePillLocator.isVisible().catch(() => false),
      text: ((await nysePillLocator.textContent().catch(() => null)) || "").replace(/\s+/g, " ").trim() || null
    };
    desktopAudits.push(await auditCurrentDom(dPage, "rwa", false));
    if (!opts.smokeOnly) {
      const p = path.join(opts.outDir, "03_rwa_basis_hedge_desktop.png");
      await dPage.screenshot({ path: p, fullPage: false });
      screenshotsWritten.push(p);
    }

    // Tab 4: #firewall
    await dPage.locator('header nav[aria-label="Primary terminal views"] button[role="tab"]').nth(3).click();
    await waitForTabSettled(dPage, "firewall");
    desktopAudits.push(await auditCurrentDom(dPage, "firewall", false));
    if (!opts.smokeOnly) {
      const p = path.join(opts.outDir, "04_hygiene_firewall_desktop.png");
      await dPage.screenshot({ path: p, fullPage: false });
      screenshotsWritten.push(p);
    }

    // Verify Pass-2 Firewall DOM invariants: MONERO/SOL first row, $217.31 -> $434.63, ConfidentialTransferMint (TLV 4)
    interactive.firewallInvariants = await dPage.evaluate(() => {
      const body = document.body.innerText || "";
      const firstRow = document.querySelector("table tbody tr");
      const firstRowRect = firstRow ? firstRow.getBoundingClientRect() : null;
      const firstRowText = (firstRow?.textContent || "").replace(/\s+/g, " ").trim();
      const anchorMatch = body.match(/\$([\d,]+\.\d{2})\s+SOL\s+\(1×\)\s*→\s*\$([\d,]+\.\d{2})\s+\(2× anchor\)/);
      const anchorSingle = anchorMatch ? Number(anchorMatch[1].replace(/,/g, "")) : NaN;
      const anchorDouble = anchorMatch ? Number(anchorMatch[2].replace(/,/g, "")) : NaN;
      return {
        moneroIsFirstRow: firstRowText.includes("MONERO") && firstRowText.includes("QUARANTINED"),
        firstRowTopPx: firstRowRect ? Math.round(firstRowRect.top) : null,
        hasMoneroAnchorPair:
          Number.isFinite(anchorSingle) &&
          Number.isFinite(anchorDouble) &&
          anchorSingle > 0 &&
          Math.abs(anchorDouble - 2 * anchorSingle) <= 0.02,
        moneroAnchorPairText: anchorMatch ? anchorMatch[0] : null,
        hasConfidentialTransferMint: body.includes("ConfidentialTransferMint")
      };
    });

    // Interactive check: Synthetic SPYx TLV 26 Pause toggle
    const pauseSwitch = dPage.locator('button[role="switch"]');
    await pauseSwitch.click();
    await dPage.waitForTimeout(250);
    const pauseStateOn = await dPage.evaluate(() => {
      const sw = document.querySelector('button[role="switch"]');
      const txt = document.body.innerText || "";
      return {
        ariaChecked: sw?.getAttribute("aria-checked"),
        hasPausedBadge: txt.includes("PAUSED_MINT_HALT") || txt.includes("Paused Halt"),
        hasSimulatedLabel: txt.includes("Simulated TLV 26")
      };
    });
    await pauseSwitch.click();
    await dPage.waitForTimeout(200);
    const pauseStateOff = await pauseSwitch.getAttribute("aria-checked");
    interactive.spyxTlv26PauseToggle = { ...pauseStateOn, restoredAriaChecked: pauseStateOff };

    // Interactive check: Pre-Trade Quote Guard on MONERO/SOL (expect HTTP 400 fail-closed veto)
    await dPage.selectOption("#jup-pool", MONERO_SPOOF);
    await dPage.waitForTimeout(150);
    expectMoneroVeto = true;
    await dPage.getByRole("button", { name: /Run Pre-Trade Quote Guard/i }).click();
    await dPage.waitForFunction(
      () => (document.body.innerText || "").includes("EXECUTION BLOCKED"),
      null,
      { timeout: 15000 }
    );
    await dPage.waitForTimeout(200);
    expectMoneroVeto = false;
    const moneroVetoText = await dPage.locator('[role="alert"]').first().innerText();
    interactive.moneroQuoteVeto = {
      blocked: moneroVetoText.includes("EXECUTION BLOCKED") && moneroVetoText.includes("400"),
      http400Count: expectedVetoResponses.length,
      alertText: moneroVetoText.replace(/\s+/g, " ").slice(0, 180)
    };

    // Interactive check: Pre-Trade Quote Guard on SPYx/USDC (10 bps)
    await dPage.selectOption("#jup-pool", SPYX_10BPS);
    await dPage.waitForTimeout(150);
    const [spyxResp] = await Promise.all([
      dPage.waitForResponse((r) => r.url().includes("/api/v1/jupiter/quote") && r.url().includes(SPYX_10BPS), {
        timeout: 15000
      }),
      dPage.getByRole("button", { name: /Run Pre-Trade Quote Guard/i }).click()
    ]);
    const spyxStatus = spyxResp.status();
    let spyxBody = null;
    try {
      spyxBody = await spyxResp.json();
    } catch {}
    await dPage.waitForTimeout(300);
    const spyxUiVerified = await dPage.evaluate(() =>
      (document.body.innerText || "").includes("Quote Verified")
    );
    interactive.spyxQuoteGuard = {
      httpStatus: spyxStatus,
      uiVerified: spyxUiVerified,
      apiHost: spyxBody?.api_host ?? null,
      priceImpactBps: spyxBody?.price_impact_bps ?? null,
      inAmount: spyxBody?.quote?.inAmount ?? null,
      outAmount: spyxBody?.quote?.outAmount ?? null,
      note: spyxStatus === 200 ? "OK" : spyxBody?.message ?? "non-200"
    };

    await dCtx.close();

    // =========================================================
    // 2. MOBILE 390x844 @ 2x
    // =========================================================
    const mCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true
    });
    const mPage = await mCtx.newPage();
    attachListeners(mPage, "mobile");

    await mPage.goto(`${baseUrl}#range`, { waitUntil: "domcontentloaded", timeout: 25000 });
    await waitForTabSettled(mPage, "range");
    mobileAudits.push(await auditCurrentDom(mPage, "range", true));

    const mobileTabs = mPage.locator('header nav[aria-label="Mobile terminal views"] button[role="tab"]');

    await mobileTabs.nth(1).click();
    await waitForTabSettled(mPage, "compare");
    mobileAudits.push(await auditCurrentDom(mPage, "compare", true));
    if (!opts.smokeOnly) {
      const p = path.join(opts.outDir, "06_mobile_390_compare.png");
      await mPage.screenshot({ path: p, fullPage: false });
      screenshotsWritten.push(p);
    }

    await mobileTabs.nth(2).click();
    await waitForTabSettled(mPage, "rwa");
    mobileAudits.push(await auditCurrentDom(mPage, "rwa", true));

    await mobileTabs.nth(3).click();
    await waitForTabSettled(mPage, "firewall");
    mobileAudits.push(await auditCurrentDom(mPage, "firewall", true));

    await mCtx.close();
  } finally {
    await browser.close();
    if (serverHandle) {
      await new Promise((r) => serverHandle.server.close(r));
    }
  }

  const allAudits = [...desktopAudits, ...mobileAudits];
  const maxDesktopOverflowPx = Math.max(0, ...desktopAudits.map((a) => a.overflowPx));
  const maxMobileOverflowPx = Math.max(0, ...mobileAudits.map((a) => a.overflowPx));
  const minHtmlFontPx = Math.min(
    ...allAudits.map((a) => (a.minHtmlFontPx === null ? Infinity : a.minHtmlFontPx))
  );
  const svgFonts = allAudits.map((a) => a.minSvgFontPx).filter((v) => v !== null);
  const minSvgFontPx = svgFonts.length > 0 ? Math.min(...svgFonts) : null;
  const totalContrastFailures = allAudits.reduce((sum, a) => sum + a.contrastFailureCount, 0);
  const minContrastRatio = Math.min(
    ...allAudits.map((a) => (a.minContrastRatio === null ? Infinity : a.minContrastRatio))
  );

  const failures = [];
  if (consoleErrors.length > 0) failures.push(`consoleErrors=${consoleErrors.length}`);
  if (pageErrors.length > 0) failures.push(`pageErrors=${pageErrors.length}`);
  if (unexpectedHttpErrors.length > 0) failures.push(`unexpectedHttpErrors=${unexpectedHttpErrors.length}`);
  if (failedRequests.length > 0) failures.push(`failedRequests=${failedRequests.length}`);
  if (forbiddenHostHits.length > 0) failures.push(`forbiddenHostHits=${forbiddenHostHits.length}`);
  if (maxDesktopOverflowPx > 0) failures.push(`maxDesktopOverflowPx=${maxDesktopOverflowPx}`);
  if (maxMobileOverflowPx > 0) failures.push(`maxMobileOverflowPx=${maxMobileOverflowPx}`);
  if (minHtmlFontPx < 11.95) failures.push(`minHtmlFontPx=${minHtmlFontPx}`);
  if (minSvgFontPx !== null && minSvgFontPx < 11.95) failures.push(`minSvgFontPx=${minSvgFontPx}`);
  if (totalContrastFailures > 0) failures.push(`totalContrastFailures=${totalContrastFailures}`);

  for (const a of allAudits) {
    if (a.navTabCount !== 4) failures.push(`${a.label}(mobile=${a.mobile}) navTabCount=${a.navTabCount}`);
    if (a.compositeScoreMatches.length > 0) {
      failures.push(`${a.label} compositeScoreMatches=${a.compositeScoreMatches.join(",")}`);
    }
    if ((a.internalCodenameMatches || []).length > 0) {
      failures.push(`${a.label} internalCodenameMatches=${a.internalCodenameMatches.join(",")}`);
    }
    if (!a.hasCgAttribution) failures.push(`${a.label}(mobile=${a.mobile}) missing CoinGecko attribution`);
    if (!a.hasGtAttribution) failures.push(`${a.label}(mobile=${a.mobile}) missing GeckoTerminal attribution`);
  }
  for (const a of desktopAudits) {
    if (["range", "compare", "rwa"].includes(a.label)) {
      const wideCharts = a.chartSvgs.filter((s) => s.width >= 200 && s.height >= 80);
      if (wideCharts.length === 0) {
        failures.push(`desktop ${a.label} has 0 chart SVGs >=200px wide`);
      }
    }
  }
  if (
    !interactive.receiptDrawerAndBlinkTx?.has86B ||
    !interactive.receiptDrawerAndBlinkTx?.hasJcs ||
    !interactive.receiptDrawerAndBlinkTx?.hasSha256 ||
    !interactive.receiptDrawerAndBlinkTx?.hasUnsignedTx ||
    !interactive.receiptDrawerAndBlinkTx?.hasMemoHashMatch ||
    !interactive.receiptDrawerAndBlinkTx?.hasViewReceiptScope
  ) {
    failures.push("receiptDrawerAndBlinkTx check failed");
  }
  if (
    !interactive.firewallInvariants?.moneroIsFirstRow ||
    !interactive.firewallInvariants?.hasMoneroAnchorPair ||
    !interactive.firewallInvariants?.hasConfidentialTransferMint
  ) {
    failures.push("firewallInvariants check failed");
  }
  if (
    interactive.spyxTlv26PauseToggle?.ariaChecked !== "true" ||
    !interactive.spyxTlv26PauseToggle?.hasPausedBadge ||
    interactive.spyxTlv26PauseToggle?.restoredAriaChecked !== "false"
  ) {
    failures.push("spyxTlv26PauseToggle check failed");
  }
  if (!interactive.moneroQuoteVeto?.blocked) {
    failures.push("moneroQuoteVeto fail-closed check failed");
  }
  if (interactive.spyxQuoteGuard?.httpStatus !== 200 || !interactive.spyxQuoteGuard?.uiVerified) {
    failures.push(`spyxQuoteGuard status=${interactive.spyxQuoteGuard?.httpStatus}`);
  }

  const report = {
    timestamp_utc: new Date().toISOString(),
    target_url: opts.url || "local:web/dist",
    smoke_only: opts.smokeOnly,
    passed: failures.length === 0,
    failures,
    summary: {
      consoleErrors: consoleErrors.length,
      pageErrors: pageErrors.length,
      unexpectedHttpErrors: unexpectedHttpErrors.length,
      expectedVetoHttp400: expectedVetoResponses.length,
      failedRequests: failedRequests.length,
      forbiddenHostHits: forbiddenHostHits.length,
      apiHostsSeen: [...apiHostsSeen],
      maxDesktopOverflowPx,
      maxMobileOverflowPx,
      minHtmlFontPx,
      minSvgFontPx,
      minContrastRatio,
      totalContrastFailures
    },
    interactive,
    screenshotsWritten,
    consoleErrors,
    pageErrors,
    unexpectedHttpErrors,
    expectedVetoResponses,
    failedRequests,
    forbiddenHostHits,
    desktopAudits,
    mobileAudits
  };

  fs.writeFileSync(opts.reportPath, JSON.stringify(report, null, 2) + "\n", "utf8");

  console.log(JSON.stringify({
    passed: report.passed,
    failures: report.failures,
    summary: report.summary,
    interactive: report.interactive,
    screenshotsWritten: report.screenshotsWritten,
    consoleErrors: report.consoleErrors,
    unexpectedHttpErrors: report.unexpectedHttpErrors,
    desktopAuditDigest: desktopAudits.map((a) => ({
      tab: a.label,
      overflowPx: a.overflowPx,
      navTabCount: a.navTabCount,
      chartSvgCount: a.chartSvgCount,
      minHtmlFontPx: a.minHtmlFontPx,
      minSvgFontPx: a.minSvgFontPx,
      sub12SvgCount: a.sub12Svg.length,
      sub12HtmlCount: a.sub12Html.length,
      minContrastRatio: a.minContrastRatio,
      contrastFailureCount: a.contrastFailureCount,
      firstContrastFailures: a.contrastFailures.slice(0, 5),
      hasCg: a.hasCgAttribution,
      hasGt: a.hasGtAttribution
    })),
    mobileAuditDigest: mobileAudits.map((a) => ({
      tab: a.label,
      overflowPx: a.overflowPx,
      overflowCulprits: a.overflowCulprits.slice(0, 3),
      navTabCount: a.navTabCount,
      minHtmlFontPx: a.minHtmlFontPx,
      minSvgFontPx: a.minSvgFontPx,
      minContrastRatio: a.minContrastRatio,
      contrastFailureCount: a.contrastFailureCount
    }))
  }, null, 2));

  process.exit(report.passed ? 0 : 1);
}

run().catch((err) => {
  console.error("QA fatal error:", err);
  process.exit(1);
});
