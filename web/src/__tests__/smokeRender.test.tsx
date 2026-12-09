import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { App } from "../App";
import type { GoldenReplayDump, GoldenSnapshotFixture } from "../api/types";
import { FLAGSHIP_ADDRESSES } from "../lib/constants";
import { parseHashRoute } from "../lib/router";

const dump = JSON.parse(
  readFileSync(path.resolve(__dirname, "../../public/data/golden_replay_dump.json"), "utf8")
) as GoldenReplayDump;

const fixture = JSON.parse(
  readFileSync(path.resolve(__dirname, "../../public/snapshots/mainnet_golden_snapshot.json"), "utf8")
) as GoldenSnapshotFixture;

function renderRoute(hash: string): string {
  return renderToStaticMarkup(
    <App initialDump={dump} initialFixture={fixture} initialMode="SNAPSHOT_REPLAY" initialHash={hash} />
  );
}

function countHeaderControls(html: string): number {
  const m = /<header\b[^>]*>([\s\S]*?)<\/header>/i.exec(html);
  if (!m) return -1;
  const inner = m[1]!;
  const anchors = (inner.match(/<a\b/gi) ?? []).length;
  const buttons = (inner.match(/<button\b/gi) ?? []).length;
  const roleBtns = (inner.match(/role="button"/gi) ?? []).length;
  const pills = (inner.match(/class="[^"]*\b(pill|badge)\b/gi) ?? []).length;
  const dataPills = (inner.match(/data-pill=/gi) ?? []).length;
  return anchors + buttons + roleBtns + pills + dataPills;
}

function assertChromeAndCopyHygiene(html: string, routeLabel: string) {
  expect(countHeaderControls(html), `${routeLabel} header control cap`).toBeLessThanOrEqual(5);
  expect(countHeaderControls(html), `${routeLabel} header controls present`).toBe(5);
  expect(html, `${routeLabel} no raw <select>`).not.toMatch(/<select[\s>]/i);
  expect(html, `${routeLabel} no raw range input`).not.toMatch(/type="range"/i);
  expect(html, `${routeLabel} no middot character`).not.toContain("\u00B7");
  expect(html, `${routeLabel} no Tag 14 jargon`).not.toMatch(/\bTag\s+14\b/i);
  expect(html, `${routeLabel} no O(1) jargon`).not.toContain("O(1)");
  expect(html, `${routeLabel} CoinGecko attribution`).toContain("CoinGecko API");
}

describe("Hash Router & Full 6-View SSR Smoke Suite", () => {
  it("parses primary routes and legacy aliases (#/rwa, #/derivatives)", () => {
    expect(parseHashRoute("#/").name).toBe("assay");
    expect(parseHashRoute("#/compare").name).toBe("compare");
    expect(parseHashRoute(`#/pool/${FLAGSHIP_ADDRESSES.nvdax10bps}`).poolAddress).toBe(
      FLAGSHIP_ADDRESSES.nvdax10bps
    );
    expect(parseHashRoute("#/xstocks").name).toBe("xstocks");
    expect(parseHashRoute("#/rwa").name).toBe("xstocks");
    expect(parseHashRoute("#/carry").name).toBe("carry");
    expect(parseHashRoute("#/derivatives").name).toBe("carry");
    expect(parseHashRoute("#/verify").name).toBe("verify");
  });

  it("renders #/ Assay Overview with headline counterweight, 9 pools & nice chart meta", () => {
    const html = renderRoute("#/");
    assertChromeAndCopyHygiene(html, "#/");
    expect(html).toContain("Proof before every price.");
    expect(html).toContain("$1,776,460,783.52");
    expect(html).toContain("$434.63");
    expect(html).toContain("$217.31");
    expect(html).toContain("4,087,317");
    expect(html).toContain("254/254 verified tests (210 core + 44 web)");
    expect(html).not.toContain("(Spoof Demo)");
    expect(html).toContain("data-craft-chart-meta=");
    expect(html).toContain("hero-tvl-counterweight");
  });

  it("renders #/compare SPYx Fee-Tier Duel with crossover and vault exhaustion walls", () => {
    const html = renderRoute("#/compare");
    assertChromeAndCopyHygiene(html, "#/compare");
    expect(html).toContain("$70,564.03");
    expect(html).toContain("69.5313 bps");
    expect(html).toContain("0.0864 SPYx");
    expect(html).toContain("sqrt scale");
    expect(html).toContain("$198,068.99");
    expect(html).toContain("$202,002.17");
    expect(html).toContain("$954,894.46");
    expect(html).toContain("$1,040,330.26");
    expect(html).toContain("data-custom-slider=\"true\"");
    expect(html).toContain("compare-spyx-slippage");
    expect(html).toContain("compare-spyx-168h-replay");
  });

  it("renders #/pool/:addr for SPYx, MONERO spoof, and Meteora DLMM cleanly", () => {
    const spyxHtml = renderRoute(`#/pool/${FLAGSHIP_ADDRESSES.spyx10bps}`);
    assertChromeAndCopyHygiene(spyxHtml, "#/pool/spyx");
    expect(spyxHtml).toContain("data-modal-trigger=\"blink-drawer\"");
    expect(spyxHtml).toContain("protocol-rpc-bytemap");
    expect(spyxHtml).toContain("1,544 B");

    const moneroHtml = renderRoute(`#/pool/${FLAGSHIP_ADDRESSES.moneroSpoof}`);
    assertChromeAndCopyHygiene(moneroHtml, "#/pool/monero");
    expect(moneroHtml).not.toContain("(Spoof Demo)");
    expect(moneroHtml).toContain("Quarantined — Mainnet");
    expect(moneroHtml).toContain("$217.31");
    expect(moneroHtml).toContain("HYGIENE_VETO");
    expect(moneroHtml).toContain("$479,009.54");

    const meteoraHtml = renderRoute(`#/pool/${FLAGSHIP_ADDRESSES.meteoraSolUsdc}`);
    assertChromeAndCopyHygiene(meteoraHtml, "#/pool/meteora");
    expect(meteoraHtml).toContain("Elapsed Seconds Since Last Swap");
    expect(meteoraHtml).toContain("904 B");
  });

  it("renders #/xstocks with Weekend Closed 65.5h, NVDAx flip, and Reality Protocol split", () => {
    const html = renderRoute("#/xstocks");
    assertChromeAndCopyHygiene(html, "#/xstocks");
    expect(html).toContain("Weekend Closed");
    expect(html).not.toContain(">WEEKEND_CLOSED<");
    expect(html).toContain("Multiplicative scaling:");
    expect(html).toContain("+120.30 → +45.22 bps");
    expect(html).toContain("65.5 hours");
    expect(html).toContain("Reality Protocol");
    expect(html).toContain("Securitize");
    expect(html).toContain("Double-Count Bug Calculator");
    expect(html).toContain("xstocks-basis-waterfall");
    expect(html).toContain("+50.2");
    expect(html).toContain("-28.2 bps");
    expect(html).toContain("Unadjusted (m = 1.000)");
    expect(html).toContain("rwa-cross-venue-dispersion");
  });

  it("renders #/carry with Whalley-Wilmott lab, OpticalSelect, and funding APR/APY chart", () => {
    const html = renderRoute("#/carry");
    assertChromeAndCopyHygiene(html, "#/carry");
    expect(html).toContain("Delta-Hedge Carry Calculator");
    expect(html).toContain("data-custom-select=\"true\"");
    expect(html).toContain("carry-funding-apr-apy");
    expect(html).toContain("6.16%");
  });

  it("renders #/verify with 13-route matrix, ATA rent lamports, and 22 provenance sources", () => {
    const html = renderRoute("#/verify");
    assertChromeAndCopyHygiene(html, "#/verify");
    expect(html).toContain("1,488,440 lamports");
    expect(html).toContain("1,539,240 lamports");
    expect(html).toContain("+50,800 lamports");
    expect(html).toContain("22 Recorded Endpoints");
    expect(html).toContain("Forbidden (400)");
    expect(html).toContain("Offline Snapshot SHA-256 Verifier");
    expect(html).toContain("Pool Verification Memo SHA-256");
    expect(html).toContain("254/254 verified tests (210 core + 44 web)");
  });

  it("verifies every emitted data-craft-chart-meta JSON marks is_nice_y_ticks === true", () => {
    const routes = [
      "#/",
      "#/compare",
      `#/pool/${FLAGSHIP_ADDRESSES.spyx10bps}`,
      "#/xstocks",
      "#/carry",
    ];
    let chartCount = 0;
    for (const r of routes) {
      const html = renderRoute(r);
      const matches = html.matchAll(/data-craft-chart-meta="([^"]+)"/g);
      for (const m of matches) {
        const decoded = m[1]!.replace(/&quot;/g, '"').replace(/&amp;/g, "&");
        const parsed = JSON.parse(decoded) as { is_nice_y_ticks: boolean; y_ticks: number[] };
        expect(parsed.is_nice_y_ticks).toBe(true);
        expect(parsed.y_ticks.length).toBeGreaterThanOrEqual(2);
        chartCount++;
      }
    }
    expect(chartCount).toBeGreaterThanOrEqual(8);
  });
});
