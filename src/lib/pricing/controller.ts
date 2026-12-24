import { PRICING_CONFIG } from "../config";
import type { AuditResult, ChangeLogEntry, ProductRecord } from "./types";

export function auditPricingChanges(
  prev: ProductRecord[],
  next: ProductRecord[],
  params: {
    agent: string;
    reason: string;
    versionCode: string;
    margin1: number;
    margin2: number;
    alertPct?: number;
    holdOnAlert?: boolean;
  }
): AuditResult {
  const alertPct = params.alertPct ?? PRICING_CONFIG.controller.alertPct;
  const holdOnAlert = params.holdOnAlert ?? PRICING_CONFIG.controller.holdOnAlert;

  const pMap = new Map(prev.map((r) => [r.productKey, r]));
  const nMap = new Map(next.map((r) => [r.productKey, r]));

  const logRows: ChangeLogEntry[] = [];
  const alerts: string[] = [];
  const degraded: string[] = [];
  const marketNotes: string[] = [];
  const added = prev.length
    ? next.filter((n) => !pMap.has(n.productKey)).map((n) => `${n.itemNameEn} [${n.packLabelAr}]`)
    : [];
  const removed = prev
    .filter((p) => !nMap.has(p.productKey))
    .map((p) => `${p.itemNameEn} [${p.packLabelAr}]`);
  let changedPrices = 0;

  const recordLog = (
    oldVal: number | null,
    newVal: number | null,
    rec: ProductRecord,
    delivery: string
  ) => {
    if (oldVal === null || newVal === null || Math.abs(newVal - oldVal) < 1e-9) return;
    const diff = newVal - oldVal;
    const pctChange = oldVal ? (diff / oldVal) * 100 : 0;
    const alertFlag = Math.abs(pctChange) > alertPct;
    const itemLabel = rec.itemNameAr ? `${rec.itemNameEn} (${rec.itemNameAr})` : rec.itemNameEn;

    logRows.push({
      versionCode: params.versionCode,
      agent: params.agent,
      sheetOrPack: rec.packLabelAr,
      item: itemLabel,
      delivery,
      oldPrice: Number(oldVal.toFixed(4)),
      newPrice: Number(newVal.toFixed(4)),
      diff: Number(diff.toFixed(4)),
      pctChange: Number(pctChange.toFixed(4)),
      alertFlag,
      reason: params.reason,
    });

    if (delivery.startsWith("FOB")) changedPrices++;

    if (alertFlag && delivery.startsWith("سعر السوق")) {
      marketNotes.push(`${rec.itemNameEn} [${rec.packLabelAr}] ${pctChange >= 0 ? "+" : ""}${pctChange.toFixed(1)}%`);
    } else if (alertFlag) {
      alerts.push(
        `${rec.itemNameEn} [${rec.packLabelAr}] ${delivery}: ${oldVal.toFixed(2)} → ${newVal.toFixed(2)} (${pctChange >= 0 ? "+" : ""}${pctChange.toFixed(1)}%)`
      );
    }
  };

  const m1Label = `FOB (هامش ${Number((params.margin1 * 100).toFixed(2))}%)`;
  const m2Label = `FOB (هامش ${Number((params.margin2 * 100).toFixed(2))}%)`;

  for (const n of next) {
    const p = pMap.get(n.productKey);
    if (!p) continue;
    if (p.fobM1 !== null && n.fobM1 === null) {
      degraded.push(`${n.itemNameEn} [${n.packLabelAr}]`);
    }
    recordLog(p.fobM1, n.fobM1, n, m1Label);
    recordLog(p.fobM2, n.fobM2, n, m2Label);
    const pAvg = p.mktLow !== null && p.mktHigh !== null ? (p.mktLow + p.mktHigh) / 2 : null;
    const nAvg = n.mktLow !== null && n.mktHigh !== null ? (n.mktLow + n.mktHigh) / 2 : null;
    recordLog(pAvg, nAvg, n, "سعر السوق (متوسط)");
  }

  const hasIssues = alerts.length > 0 || degraded.length > 0;
  return {
    logRows,
    alerts,
    degraded,
    marketNotes,
    added,
    removed,
    changedPrices,
    decision: hasIssues && holdOnAlert ? "held" : "approved",
  };
}

export function formatAuditSummary(audit: AuditResult, versionCode: string): string {
  const lines = [
    `📋 تقرير مراقب الجودة - ${versionCode}`,
    `عدد التغيرات في الأسعار: ${audit.changedPrices}`,
  ];
  if (audit.alerts.length) {
    lines.push(`🚨 تنبيهات أحمر (> حد التغير): ${audit.alerts.length}`);
    for (const a of audit.alerts.slice(0, 12)) lines.push(`  • ${a}`);
    if (audit.alerts.length > 12) lines.push(`  … و${audit.alerts.length - 12} آخرين`);
  }
  if (audit.degraded.length) {
    lines.push(`⚠️ أصناف فقدت سعرها: ${audit.degraded.slice(0, 8).join("، ")}`);
  }
  if (audit.marketNotes.length) {
    lines.push(`📊 تغيرات كبيرة في السوق (للعلم): ${audit.marketNotes.slice(0, 6).join("، ")}`);
  }
  if (audit.added.length) {
    lines.push(`➕ أصناف جديدة: ${audit.added.slice(0, 8).join("، ")}`);
  }
  if (audit.removed.length) {
    lines.push(`➖ أصناف محذوفة: ${audit.removed.slice(0, 8).join("، ")}`);
  }
  lines.push(
    audit.decision === "approved"
      ? "✅ القرار: معتمدة ومنشورة"
      : "⏸ القرار: معلّقة - تحتاج موافقة المدير (/approve أو /reject)"
  );
  return lines.join("\n");
}
