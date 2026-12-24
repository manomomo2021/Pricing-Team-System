import { PRICING_CONFIG } from "../config";
import { resolvePack } from "./arabic";
import type { PackCode } from "@/db/schema";
import type { PricingChange, ProductRecord } from "./types";

export interface MarketUpdate {
  item: string;
  pack: PackCode;
  low: number;
  high: number;
  source: string;
  analyst: string;
}

export function parseMarketUpdate(
  item: string,
  pack: string,
  low: string | number,
  high: string | number,
  source = "",
  analyst = ""
): MarketUpdate {
  const code = resolvePack(String(pack));
  if (!code) {
    throw new Error(`عبوة غير مفهومة: '${pack}' (استخدم 400 / 1 / 2.5 / بالك)`);
  }
  const lo = Number(String(low).replace(/,/g, ""));
  const hi = Number(String(high).replace(/,/g, ""));
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
    throw new Error(`أرقام السوق غير صحيحة: ${low} / ${high}`);
  }
  if (lo <= 0 || hi <= 0) {
    throw new Error("أسعار السوق لازم تكون أكبر من صفر");
  }
  if (!item.trim()) {
    throw new Error("اسم الصنف فارغ");
  }
  return {
    item: item.trim(),
    pack: code,
    low: Math.min(lo, hi),
    high: Math.max(lo, hi),
    source: source.trim(),
    analyst: analyst.trim(),
  };
}

export function marketPosition(
  rec: Pick<ProductRecord, "fobM1" | "mktLow" | "mktHigh">,
  tolerancePct = PRICING_CONFIG.market.tolerancePct
): "inside" | "above" | "below" | null {
  if (rec.fobM1 === null || rec.mktLow === null || rec.mktHigh === null) return null;
  const tol = tolerancePct / 100;
  if (rec.fobM1 > rec.mktHigh * (1 + tol)) return "above";
  if (rec.fobM1 < rec.mktLow * (1 - tol)) return "below";
  return "inside";
}

export function marketUpdateToChange(u: MarketUpdate, requestedBy = "Market Agent"): PricingChange {
  return {
    type: "market",
    item: u.item,
    pack: u.pack,
    low: u.low,
    high: u.high,
    source: u.source,
    analyst: u.analyst || requestedBy,
    requestedBy,
    reason: `تحديث سوق (${u.source || "محلل السوق"})`,
  };
}
