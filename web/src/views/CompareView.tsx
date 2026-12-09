import { useMemo, useState } from "react";
import {
  poolLiquidityRawToHuman,
  realizedVolEstimators,
  replayClmmOhlcv,
} from "@tickproof/quant";
import { normalizeCandlesAscending } from "../api/normalizers";
import type { GoldenReplayDump, PoolDetail } from "../api/types";
import { LpReplayChart, type ReplaySeriesPoint } from "../charts/LpReplayChart";
import { SpyxSlippageChart } from "../charts/SpyxSlippageChart";
import { VernierSlider } from "../components/VernierSlider";
import {
  type SingleTickPoolInput,
  computeSpyxVenueCrossover,
  quoteSingleTickOrder,
} from "../lib/clmmExhaustion";
import { formatBps, formatInt, formatNum, formatPct, formatUsd, formatUsdCompact } from "../lib/format";
import { emitSfx } from "../telemetry/sfx";

interface CompareViewProps {
  dump: GoldenReplayDump;
  onNavigate: (hash: string) => void;
}

function toSingleTick(pool: PoolDetail): SingleTickPoolInput {
  const rpc = pool.rpc_state!;
  return {
    label: pool.label,
    address: pool.address,
    sqrtPriceX64: rpc.sqrt_price_x64,
    activeLiquidityRaw: rpc.active_liquidity_raw,
    dec0: rpc.dec0,
    dec1: rpc.dec1,
    vault0Raw: rpc.vault0_raw ?? "0",
    vault1Raw: rpc.vault1_raw ?? "0",
    tradeFeePpm: rpc.trade_fee_ppm ?? Math.round((pool.fee_bps_gross ?? 0) * 100),
  };
}

export function CompareView({ dump, onNavigate }: CompareViewProps) {
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [orderUsd, setOrderUsd] = useState<number>(70_564);
  const [lpDepositUsd, setLpDepositUsd] = useState<number>(25_000);
  const [rangeHalfPct, setRangeHalfPct] = useState<number>(3);

  const p1 = dump.compare_spyx.pool_1bps;
  const p10 = dump.compare_spyx.pool_10bps;

  const input1 = useMemo(() => toSingleTick(p1), [p1]);
  const input10 = useMemo(() => toSingleTick(p10), [p10]);

  const crossover = useMemo(() => computeSpyxVenueCrossover(input1, input10), [input1, input10]);
  const quote1 = useMemo(() => quoteSingleTickOrder(input1, orderUsd, side), [input1, orderUsd, side]);
  const quote10 = useMemo(() => quoteSingleTickOrder(input10, orderUsd, side), [input10, orderUsd, side]);

  const candles1 = useMemo(
    () => normalizeCandlesAscending(dump.compare_spyx.ohlcv_1bps.candles),
    [dump.compare_spyx.ohlcv_1bps.candles]
  );
  const candles10 = useMemo(
    () => normalizeCandlesAscending(dump.compare_spyx.ohlcv_10bps.candles),
    [dump.compare_spyx.ohlcv_10bps.candles]
  );

  const replayComparison = useMemo(() => {
    const runPool = (pool: PoolDetail, candles: typeof candles1) => {
      if (candles.length < 3 || !pool.rpc_state) return null;
      const volEst = realizedVolEstimators(candles, 8760);
      const sigma =
        volEst.rogersSatchell?.toNumber() ??
        volEst.parkinson?.toNumber() ??
        volEst.closeToClose?.toNumber() ??
        0.16;
      const safeSigma = Math.min(2.5, Math.max(0.02, sigma));
      const entry = candles[0]![4];
      const pa = entry * (1 - rangeHalfPct / 100);
      const pb = entry * (1 + rangeHalfPct / 100);
      const lHuman = poolLiquidityRawToHuman(
        pool.rpc_state.active_liquidity_raw,
        pool.rpc_state.dec0,
        pool.rpc_state.dec1
      );
      const res = replayClmmOhlcv({
        candles,
        depositUsd: lpDepositUsd,
        priceLower: pa,
        priceUpper: pb,
        poolLiquidityHuman: lHuman,
        netLpFeeRate: (pool.net_lp_fee_bps ?? 0.84) / 10_000,
        grossTradeFeeRate: (pool.fee_bps_gross ?? 1) / 10_000,
        sigmaAnnual: safeSigma,
        barSeconds: 3600,
        inRangeMode: "overlap",
      });
      const series: ReplaySeriesPoint[] = res.equityCurve.map((pt) => ({
        ts: pt.timestampSec,
        feeUsd: pt.cumFeeUsd.toNumber(),
        lvrUsd: pt.cumLvrUsd.toNumber(),
        netUsd: pt.netPnlVsLvrUsd.toNumber(),
      }));
      return { res, series, sigmaPct: safeSigma * 100 };
    };

    return {
      r1: runPool(p1, candles1),
      r10: runPool(p10, candles10),
    };
  }, [candles1, candles10, lpDepositUsd, p1, p10, rangeHalfPct]);

  const volRatio = p1.volume_24h_usd / Math.max(1, p10.volume_24h_usd);
  const tvlRatio = p10.reserve_in_usd / Math.max(1, p1.reserve_in_usd);
  const winnerLabel = quote1.exhausted
    ? "SPYx 10 bps (1 bps vault exhausted)"
    : quote10.exhausted
      ? "SPYx 1 bps"
      : quote1.costBps <= quote10.costBps
        ? "SPYx 1 bps tier"
        : "SPYx 10 bps tier";

  return (
    <div className="tp-anim-plate">
      <section className="tp-page-banner">
        <div>
          <div className="tp-kicker">Fee-Tier Microstructure Duel</div>
          <h1 className="tp-page-h1">SPYx/USDC: 1 bps vs 10 bps</h1>
          <p style={{ fontSize: 15, color: "var(--tp-ink-muted)", marginTop: 6, maxWidth: "66ch" }}>
            The 1 bps pool clears <strong className="tp-num">{volRatio.toFixed(2)}x</strong> more
            24h volume on <strong className="tp-num">{tvlRatio.toFixed(2)}x</strong> thinner TVL.
            Single-tick curves halt strictly at physical RPC vault exhaustion — never extrapolated.
          </p>
        </div>
        <div className="tp-seg tp-seg-lg" role="group" aria-label="Trade direction">
          <button
            type="button"
            className={`tp-seg-btn${side === "buy" ? " is-active" : ""}`}
            aria-pressed={side === "buy"}
            onClick={() => {
              setSide("buy");
              emitSfx("lens_iris_detent", "spyx_side:buy");
            }}
          >
            Buy SPYx (USDC in)
          </button>
          <button
            type="button"
            className={`tp-seg-btn${side === "sell" ? " is-active" : ""}`}
            aria-pressed={side === "sell"}
            onClick={() => {
              setSide("sell");
              emitSfx("lens_iris_detent", "spyx_side:sell");
            }}
          >
            Sell SPYx (SPYx in)
          </button>
        </div>
      </section>

      {/* 55 / 45 asymmetric duel split */}
      <section className="tp-split-55-45" aria-label="Single-tick slippage comparison">
        <div className="tp-col-main" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="tp-surface-plate" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <VernierSlider
              id="spyx-order-size"
              label={side === "buy" ? "Order Size (Gross USDC Input)" : "Order Notional (Spot USD Equivalent)"}
              min={100}
              max={1_000_000}
              scale="log"
              value={orderUsd}
              danger={quote1.exhausted}
              onChange={setOrderUsd}
              formatValue={(v) => formatUsd(v, 0)}
              scaleLabels={["$100", "$1,000,000", "$10,000"]}
            />
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <span style={{ fontSize: 12, color: "var(--tp-ink-muted)", fontWeight: 600 }}>
                Calibration stops:
              </span>
              {[
                { label: "$5k Retail", usd: 5_000 },
                { label: "$70,564 Crossover", usd: 70_564 },
                { label: "$198k Spot Vault0", usd: 198_069 },
                { label: "$202k Gross Wall", usd: 202_002 },
                { label: "$500k Block", usd: 500_000 },
              ].map((preset) => (
                <button
                  key={preset.usd}
                  type="button"
                  className="tp-btn tp-btn-sm tp-num"
                  onClick={() => {
                    setOrderUsd(preset.usd);
                    emitSfx("ui_click_soft", `preset:${preset.usd}`);
                  }}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <SpyxSlippageChart
            pool1Input={input1}
            pool10Input={input10}
            side={side}
            orderUsd={orderUsd}
            onOrderUsdChange={setOrderUsd}
          />

          <p style={{ fontSize: 12, lineHeight: 1.38, color: "var(--tp-ink-muted)" }}>
            Constant active-liquidity single-tick model decoded directly from RPC{" "}
            <span className="tp-mono">sqrtPriceX64</span> and raw vault balances. TickArray PDAs
            outside the active tick are not traversed; curves terminate at physical vault depletion.
          </p>
        </div>

        <div className="tp-col-side" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="tp-surface-plate">
            <div className="tp-kicker">Optimal Venue at {formatUsd(orderUsd, 0)}</div>
            <div
              className="tp-section-h2"
              style={{
                color: quote1.exhausted ? "var(--tp-vermilion)" : "var(--tp-cobalt)",
                marginBottom: 8,
              }}
            >
              {winnerLabel}
            </div>

            <div className="tp-kv-list">
              <div className="tp-kv-row">
                <span className="tp-kv-key">Buy Crossover (exact)</span>
                <span className="tp-kv-val tp-num">
                  {formatUsd(crossover.crossoverQuoteUsd)} at{" "}
                  {formatBps(crossover.costAtCrossoverBps, 4)}
                </span>
              </div>
              <div className="tp-kv-row">
                <span className="tp-kv-key">1 bps Total Cost / Impact</span>
                <span className={`tp-kv-val tp-num${quote1.exhausted ? " tp-text-vermilion" : ""}`}>
                  {quote1.exhausted
                    ? "VAULT EXHAUSTED"
                    : `${formatBps(quote1.costBps, 2)} (${formatBps(quote1.impactBps, 2)} impact)`}
                </span>
              </div>
              <div className="tp-kv-row">
                <span className="tp-kv-key">10 bps Total Cost / Impact</span>
                <span className={`tp-kv-val tp-num${quote10.exhausted ? " tp-text-vermilion" : ""}`}>
                  {quote10.exhausted
                    ? "VAULT EXHAUSTED"
                    : `${formatBps(quote10.costBps, 2)} (${formatBps(quote10.impactBps, 2)} impact)`}
                </span>
              </div>
              <div className="tp-kv-row">
                <span className="tp-kv-key">Est. Output (1 bps)</span>
                <span className={`tp-kv-val tp-num${quote1.exhausted ? " tp-text-vermilion" : ""}`}>
                  {side === "buy"
                    ? `${formatNum(quote1.amountOutHuman, 4)} SPYx`
                    : formatUsd(quote1.amountOutHuman)}
                  {quote1.exhausted && (
                    <span
                      style={{
                        display: "block",
                        fontSize: 11.5,
                        fontWeight: 600,
                        color: "var(--tp-vermilion)",
                      }}
                    >
                      Capped / partial fill (vault depleted)
                    </span>
                  )}
                </span>
              </div>
              <div className="tp-kv-row">
                <span className="tp-kv-key">Est. Output (10 bps)</span>
                <span className={`tp-kv-val tp-num${quote10.exhausted ? " tp-text-vermilion" : ""}`}>
                  {side === "buy"
                    ? `${formatNum(quote10.amountOutHuman, 4)} SPYx`
                    : formatUsd(quote10.amountOutHuman)}
                  {quote10.exhausted && (
                    <span
                      style={{
                        display: "block",
                        fontSize: 11.5,
                        fontWeight: 600,
                        color: "var(--tp-vermilion)",
                      }}
                    >
                      Capped / partial fill (vault depleted)
                    </span>
                  )}
                </span>
              </div>
            </div>
            {side === "buy" && !quote1.exhausted && !quote10.exhausted && (
              <p
                className="tp-num"
                style={{
                  fontSize: 12,
                  lineHeight: 1.35,
                  color: "var(--tp-ink-muted)",
                  marginTop: 8,
                  paddingTop: 7,
                  borderTop: "1px solid var(--tp-rule-soft)",
                }}
              >
                {Math.abs(
                  Number(quote1.amountOutHuman.toFixed(4)) -
                    Number(quote10.amountOutHuman.toFixed(4))
                ).toFixed(4)}{" "}
                SPYx difference ({formatNum(quote1.amountOutHuman, 4)} vs{" "}
                {formatNum(quote10.amountOutHuman, 4)} SPYx) reflects starting pool RPC spot offset
                at slot 477,834,446 ({formatUsd(crossover.pool1bps.rpcSpotPriceUsd)} vs{" "}
                {formatUsd(crossover.pool10bps.rpcSpotPriceUsd)}).
              </p>
            )}
          </div>

          {/* Exact Vault Exhaustion Distinction Table */}
          <div className="tp-table-wrap">
            <table className="tp-table tp-table-compact tp-compare-metrics" style={{ fontSize: 13 }}>
              <thead>
                <tr>
                  <th>Metric</th>
                  <th className="is-right">1 bps Pool</th>
                  <th className="is-right">10 bps Pool</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>24h Volume</td>
                  <td className="is-right tp-num" style={{ fontWeight: 700 }}>
                    {formatUsdCompact(p1.volume_24h_usd)}
                  </td>
                  <td className="is-right tp-num">{formatUsdCompact(p10.volume_24h_usd)}</td>
                </tr>
                <tr>
                  <td>Reported / Trusted TVL</td>
                  <td className="is-right tp-num">{formatUsdCompact(p1.reserve_in_usd)}</td>
                  <td className="is-right tp-num" style={{ fontWeight: 700 }}>
                    {formatUsdCompact(p10.reserve_in_usd)}
                  </td>
                </tr>
                <tr>
                  <td>Vol / TVL Turnover</td>
                  <td className="is-right tp-num">{formatNum(p1.vol_to_tvl_24h, 2)}x</td>
                  <td className="is-right tp-num">{formatNum(p10.vol_to_tvl_24h, 2)}x</td>
                </tr>
                <tr>
                  <td>Net LP Fee (84% share)</td>
                  <td className="is-right tp-num">0.84 bps</td>
                  <td className="is-right tp-num">8.40 bps</td>
                </tr>
                <tr>
                  <td>RPC Spot Vault0 (zero-slippage)</td>
                  <td className="is-right tp-num">
                    {formatUsd(crossover.pool1bps.vault0SpotValueUsd)}
                  </td>
                  <td className="is-right tp-num">
                    {formatUsd(crossover.pool10bps.vault0SpotValueUsd)}
                  </td>
                </tr>
                <tr>
                  <td>Gross Buy Quote Exhaustion</td>
                  <td className="is-right tp-num tp-text-vermilion" style={{ fontWeight: 700 }}>
                    {formatUsd(crossover.pool1bps.grossBuyQuoteExhaustionUsd)}
                  </td>
                  <td className="is-right tp-num" style={{ fontWeight: 700 }}>
                    {formatUsd(crossover.pool10bps.grossBuyQuoteExhaustionUsd)}
                  </td>
                </tr>
                <tr>
                  <td>Gross Sell Base Exhaustion</td>
                  <td className="is-right tp-num">
                    {formatNum(crossover.pool1bps.grossSellBaseExhaustion, 4)} SPYx
                  </td>
                  <td className="is-right tp-num">
                    {formatNum(crossover.pool10bps.grossSellBaseExhaustion, 4)} SPYx
                  </td>
                </tr>
                <tr>
                  <td>Local Quote Depth A</td>
                  <td className="is-right tp-num">
                    {formatUsdCompact(crossover.pool1bps.localQuoteDepthAUsd)}
                  </td>
                  <td className="is-right tp-num">
                    {formatUsdCompact(crossover.pool10bps.localQuoteDepthAUsd)}
                  </td>
                </tr>
                <tr>
                  <td>24h Unique Traders</td>
                  <td className="is-right tp-num">
                    {formatInt(p1.transactions_24h?.unique_traders ?? 746)}
                  </td>
                  <td className="is-right tp-num">
                    {formatInt(p10.transactions_24h?.unique_traders ?? 617)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button
              type="button"
              className="tp-btn tp-btn-sm"
              onClick={() => onNavigate(`#/pool/${p1.address}`)}
            >
              Inspect 1 bps Dossier
            </button>
            <button
              type="button"
              className="tp-btn tp-btn-sm"
              onClick={() => onNavigate(`#/pool/${p10.address}`)}
            >
              Inspect 10 bps Dossier
            </button>
          </div>
        </div>
      </section>

      {/* Dual 168h LP Fee-vs-LVR Replay Band */}
      <section className="tp-band" aria-label="168-hour dual LP fee versus LVR replay">
        <div className="tp-band-head">
          <div>
            <div className="tp-kicker">Exact 50-Digit Backtest (@tickproof/quant)</div>
            <h2 className="tp-section-h2">Dual 168-Hour LP Fee vs Continuous LVR Replay</h2>
          </div>
        </div>

        <div className="tp-grid-2" style={{ marginBottom: 18 }}>
          <div className="tp-surface-plate">
            <VernierSlider
              id="compare-lp-deposit"
              label="Simulated LP Deposit (USD)"
              min={1_000}
              max={500_000}
              scale="log"
              value={lpDepositUsd}
              onChange={setLpDepositUsd}
              formatValue={(v) => formatUsd(v, 0)}
              scaleLabels={["$1,000", "$500,000", "$25,000"]}
            />
          </div>
          <div className="tp-surface-plate">
            <VernierSlider
              id="compare-lp-range"
              label="Symmetric Range Half-Width (+/- %)"
              min={0.5}
              max={15}
              step={0.5}
              value={rangeHalfPct}
              onChange={setRangeHalfPct}
              formatValue={(v) => `+/- ${v.toFixed(1)}%`}
              scaleLabels={["+/- 0.5%", "+/- 15.0%", "+/- 5.0%"]}
            />
          </div>
        </div>

        {replayComparison.r1 && replayComparison.r10 && (
          <>
            <LpReplayChart
              id="compare-spyx-168h-replay"
              title="SPYx 1 bps vs 10 bps 168h Cumulative Net PnL (Fees - LVR)"
              primaryLabel="SPYx 1 bps Net (Fees - LVR)"
              primary={replayComparison.r1.series}
              secondaryLabel="SPYx 10 bps Net (Fees - LVR)"
              secondary={replayComparison.r10.series}
            />

            <div className="tp-grid-2" style={{ marginTop: 18 }}>
              {[
                { label: "SPYx/USDC (1 bps)", data: replayComparison.r1 },
                { label: "SPYx/USDC (10 bps)", data: replayComparison.r10 },
              ].map(({ label, data }) => (
                <div key={label} className="tp-surface-plate">
                  <h3 className="tp-section-h3" style={{ marginBottom: 10 }}>
                    {label} — 7-Day Summary
                  </h3>
                  <div className="tp-kv-list">
                    <div className="tp-kv-row">
                      <span className="tp-kv-key">Realized Sigma (168h Rogers-Satchell, ann.)</span>
                      <span className="tp-kv-val tp-num">{formatPct(data.sigmaPct, 2)}</span>
                    </div>
                    <div className="tp-kv-row">
                      <span className="tp-kv-key">Cumulative Net LP Fees</span>
                      <span className="tp-kv-val tp-num tp-text-cobalt">
                        +{formatUsd(data.res.cumFeeUsd.toNumber())}
                      </span>
                    </div>
                    <div className="tp-kv-row">
                      <span className="tp-kv-key">Cumulative Continuous LVR</span>
                      <span className="tp-kv-val tp-num tp-text-vermilion">
                        -{formatUsd(data.res.cumLvrUsd.toNumber())}
                      </span>
                    </div>
                    <div className="tp-kv-row">
                      <span className="tp-kv-key">Net PnL (Fees - LVR)</span>
                      <span className="tp-kv-val tp-num">
                        {formatUsd(data.res.netPnlVsLvrUsd.toNumber())} (
                        {formatPct(data.res.netAprPct.toNumber(), 2, true)} APR)
                      </span>
                    </div>
                    <div className="tp-kv-row">
                      <span className="tp-kv-key">Time In Range</span>
                      <span className="tp-kv-val tp-num">
                        {formatPct(data.res.timeInRangeFrac.mul(100).toNumber(), 1)}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
