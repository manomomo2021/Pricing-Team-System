import { PRICING_CONFIG } from "../config";
import type { PricingChange } from "./types";

export interface FXCheckResult {
  market: number;
  operational: number;
  current: number;
  delta: number;
  deltaPct: number;
  triggered: boolean;
  provider: string;
}

export function operationalFxRate(
  market: number,
  step = PRICING_CONFIG.fx.rateStep,
  safetyMarginEgp = PRICING_CONFIG.fx.safetyMarginEgp
): number {
  const raw = market + safetyMarginEgp;
  return Number((Math.round(raw / step) * step).toFixed(4));
}

export async function fetchOpenErApiUsdEgp(): Promise<number> {
  const res = await fetch("https://open.er-api.com/v6/latest/USD", {
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} from open.er-api.com`);
  }
  const data = (await res.json()) as { result?: string; rates?: Record<string, number> };
  if (data.result !== "success" || typeof data.rates?.EGP !== "number") {
    throw new Error("رد غير متوقع من open.er-api.com");
  }
  return data.rates.EGP;
}

export function evaluateFxMove(
  market: number,
  current: number,
  cfg = PRICING_CONFIG.fx
): FXCheckResult {
  const operational = operationalFxRate(market, cfg.rateStep, cfg.safetyMarginEgp);
  const delta = Number((operational - current).toFixed(4));
  const deltaPct = current ? (delta / current) * 100 : 0;
  const triggered =
    Math.abs(delta) >= cfg.thresholds.absEgp - 1e-9 ||
    Math.abs(deltaPct) >= cfg.thresholds.pct - 1e-9;

  return {
    market,
    operational,
    current,
    delta,
    deltaPct,
    triggered,
    provider: cfg.provider,
  };
}

export function formatFxCheckMessage(chk: FXCheckResult): string {
  const arrow = chk.delta > 0 ? "🔺" : chk.delta < 0 ? "🔻" : "➖";
  return [
    "💱 فحص سعر الدولار",
    `سعر السوق (${chk.provider}): ${chk.market.toFixed(2)}`,
    `السعر التشغيلي المقترح: ${chk.operational.toFixed(2)}`,
    `المعتمد حالياً: ${chk.current.toFixed(2)}`,
    `${arrow} التغير: ${chk.delta >= 0 ? "+" : ""}${chk.delta.toFixed(2)} جنيه (${chk.deltaPct >= 0 ? "+" : ""}${chk.deltaPct.toFixed(2)}%)`,
    chk.triggered ? "⚠️ تجاوز حد التنبيه" : "✅ داخل الحد المسموح - لا تحديث",
  ].join("\n");
}

export function fxCheckToChange(chk: FXCheckResult): PricingChange {
  return {
    type: "fx",
    rate: chk.operational,
    requestedBy: "FX Agent",
    reason: `تحرك الدولار ${chk.delta >= 0 ? "+" : ""}${chk.delta.toFixed(2)} جنيه (${chk.deltaPct >= 0 ? "+" : ""}${chk.deltaPct.toFixed(2)}%)`,
  };
}
