import { and, desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import type { UserRole } from "@/db/schema";
import { PRICING_CONFIG, parseEnvUsers } from "../config";
import { auditPricingChanges, formatAuditSummary } from "./controller";
import { applyPricingChanges } from "./pricing-agent";
import { notifyManagers } from "../telegram/notify";
import type { AuditResult, ControlValues, PricingChange, ProductRecord } from "./types";

export interface WorkflowRunResult {
  ok: boolean;
  version: string;
  decision: "approved" | "held" | "failed";
  applied: string[];
  audit?: AuditResult;
  message: string;
}

export async function getControl(): Promise<ControlValues> {
  const db = getDb();
  const rows = await db.select().from(schema.controlPanel).where(eq(schema.controlPanel.id, 1)).limit(1);
  if (!rows.length) {
    return {
      fxRate: 53.5,
      margin1: 0.1,
      margin2: 0.15,
      fobExpensesEgp: 2800,
      versionSeq: 0,
      versionBase: PRICING_CONFIG.versionBase,
      currentVersion: `V${PRICING_CONFIG.versionBase}.0`,
    };
  }
  const r = rows[0];
  return {
    fxRate: r.fxRate,
    margin1: r.margin1,
    margin2: r.margin2,
    fobExpensesEgp: r.fobExpensesEgp,
    versionSeq: r.versionSeq,
    versionBase: r.versionBase,
    currentVersion: r.currentVersion,
  };
}

export async function getPublishedProducts(): Promise<ProductRecord[]> {
  const db = getDb();
  const [prodRows, mktRows] = await Promise.all([
    db.select().from(schema.products).where(eq(schema.products.status, "published")),
    db.select().from(schema.marketInputs),
  ]);
  const mktByKey = new Map(mktRows.map((m) => [m.productKey, m]));
  return prodRows.map((p) => {
    const m = mktByKey.get(p.productKey);
    return {
      productKey: p.productKey,
      itemNameEn: p.itemNameEn,
      itemNameAr: p.itemNameAr,
      pack: p.pack,
      packLabelAr: p.packLabelAr,
      sheetName: p.sheetName,
      rowNo: p.rowNo,
      rawCost: p.rawCost,
      mfgCost: p.mfgCost,
      storageCost: p.storageCost,
      packagingCost: p.packagingCost,
      totalEgp: p.totalEgp,
      fobFeeEgpOverride: p.fobFeeEgpOverride,
      fobFeeUsd: p.fobFeeUsd,
      fobM1: p.fobM1,
      fobM2: p.fobM2,
      exwM1: p.exwM1,
      exwM2: p.exwM2,
      cfrM1: p.isValid && p.fobM1 !== null ? p.fobM1 + PRICING_CONFIG.incoterms.cfrFeeUsd : null,
      cfrM2: p.isValid && p.fobM2 !== null ? p.fobM2 + PRICING_CONFIG.incoterms.cfrFeeUsd : null,
      cifM1: p.isValid && p.fobM1 !== null ? p.fobM1 + PRICING_CONFIG.incoterms.cifFeeUsd : null,
      cifM2: p.isValid && p.fobM2 !== null ? p.fobM2 + PRICING_CONFIG.incoterms.cifFeeUsd : null,
      mixFormula: p.mixFormula,
      isValid: p.isValid,
      issues: p.issues ?? [],
      mktLow: m?.minPrice ?? null,
      mktHigh: m?.maxPrice ?? null,
      mktSource: m?.source ?? "",
    };
  });
}

export async function getPendingVersion() {
  const db = getDb();
  const rows = await db
    .select()
    .from(schema.pricingVersions)
    .where(eq(schema.pricingVersions.status, "pending"))
    .orderBy(desc(schema.pricingVersions.createdAt))
    .limit(1);
  return rows[0] ?? null;
}

export async function getUserRole(chatId: number): Promise<UserRole | null> {
  const envUsers = parseEnvUsers();
  if (envUsers.has(chatId)) return envUsers.get(chatId)!;
  const db = getDb();
  const rows = await db
    .select({ role: schema.usersRoles.role, accessStatus: schema.usersRoles.accessStatus })
    .from(schema.usersRoles)
    .where(eq(schema.usersRoles.chatId, chatId))
    .limit(1);
  if (!rows.length || rows[0].accessStatus !== "approved") return null;
  return rows[0].role;
}

export async function runChanges(
  changes: PricingChange[],
  requestedBy: string,
  reason = "",
  notify = true
): Promise<WorkflowRunResult> {
  const db = getDb();
  const pending = await getPendingVersion();
  if (pending) {
    return {
      ok: false,
      version: pending.versionCode,
      decision: "failed",
      applied: [],
      message: `يوجد نسخة معلّقة (${pending.versionCode}) تنتظر موافقة المدير (/pending) - اعتمدها أو ارفضها أولاً.`,
    };
  }

  const [ctrl, prev] = await Promise.all([getControl(), getPublishedProducts()]);
  if (!prev.length) {
    return {
      ok: false,
      version: "",
      decision: "failed",
      applied: [],
      message: "قاعدة البيانات فارغة. شغّل npm run seed أولاً.",
    };
  }

  const nextSeq = ctrl.versionSeq + 1;
  const versionCode = `V${ctrl.versionBase}.${nextSeq}`;
  const reasonTxt =
    reason || [...new Set(changes.map((c) => c.reason).filter(Boolean))].join("؛ ") || "تعديل";

  let appliedResult;
  try {
    appliedResult = applyPricingChanges(ctrl, prev, changes);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      version: versionCode,
      decision: "failed",
      applied: [],
      message: `❌ رفض وكيل التسعير التعديل: ${msg}`,
    };
  }

  const { nextCtrl, nextRecords, applied } = appliedResult;
  const audit = auditPricingChanges(prev, nextRecords, {
    agent: requestedBy,
    reason: reasonTxt,
    versionCode,
    margin1: nextCtrl.margin1,
    margin2: nextCtrl.margin2,
  });

  // Always log diff rows
  if (audit.logRows.length > 0) {
    await db.insert(schema.changeLog).values(audit.logRows);
  }

  // Persist version snapshot
  const versionStatus = audit.decision === "approved" ? "published" : "pending";
  await db.insert(schema.pricingVersions).values({
    versionCode,
    status: versionStatus,
    fxRate: nextCtrl.fxRate,
    margin1: nextCtrl.margin1,
    margin2: nextCtrl.margin2,
    fobExpensesEgp: nextCtrl.fobExpensesEgp,
    snapshotJson: nextRecords,
    appliedChanges: applied,
    alertsJson: audit.alerts,
    createdBy: requestedBy,
    reason: reasonTxt,
    decidedBy: audit.decision === "approved" ? requestedBy : null,
    decidedAt: audit.decision === "approved" ? new Date() : null,
  });

  if (audit.decision === "approved") {
    await publishSnapshot(nextCtrl, nextRecords, versionCode, nextSeq, requestedBy);
  } else {
    // Advance seq so next version code never collides
    await db
      .update(schema.controlPanel)
      .set({ versionSeq: nextSeq, updatedAt: new Date() })
      .where(eq(schema.controlPanel.id, 1));
  }

  const message = `${formatAuditSummary(audit, versionCode)}\n\nالتعديلات:\n${applied
    .slice(0, 15)
    .map((a) => `• ${a}`)
    .join("\n")}`;

  if (notify) {
    await notifyManagers(message);
  }

  return { ok: true, version: versionCode, decision: audit.decision, applied, audit, message };
}

async function publishSnapshot(
  ctrl: ControlValues,
  records: ProductRecord[],
  versionCode: string,
  seq: number,
  who: string
) {
  const db = getDb();

  await db
    .update(schema.controlPanel)
    .set({
      fxRate: ctrl.fxRate,
      margin1: ctrl.margin1,
      margin2: ctrl.margin2,
      fobExpensesEgp: ctrl.fobExpensesEgp,
      versionSeq: seq,
      currentVersion: versionCode,
      updatedBy: who,
      updatedAt: new Date(),
    })
    .where(eq(schema.controlPanel.id, 1));

  // Replace published product rows cleanly
  await db.delete(schema.products).where(eq(schema.products.status, "published"));
  if (records.length > 0) {
    await db.insert(schema.products).values(
      records.map((r) => ({
        productKey: r.productKey,
        itemNameEn: r.itemNameEn,
        itemNameAr: r.itemNameAr,
        pack: r.pack,
        packLabelAr: r.packLabelAr,
        sheetName: r.sheetName,
        rowNo: r.rowNo,
        rawCost: r.rawCost,
        mfgCost: r.mfgCost,
        storageCost: r.storageCost,
        packagingCost: r.packagingCost,
        totalEgp: r.totalEgp,
        fobFeeEgpOverride: r.fobFeeEgpOverride,
        fobFeeUsd: r.fobFeeUsd,
        fobM1: r.fobM1,
        fobM2: r.fobM2,
        exwM1: r.exwM1,
        exwM2: r.exwM2,
        mixFormula: r.mixFormula,
        isValid: r.isValid,
        issues: r.issues,
        status: "published" as const,
        versionCode,
      }))
    );
  }

  // Upsert any market updates included in the snapshot
  for (const r of records) {
    if (r.mktLow !== null && r.mktHigh !== null) {
      await db
        .insert(schema.marketInputs)
        .values({
          productKey: r.productKey,
          item: r.itemNameEn,
          itemAr: r.itemNameAr,
          pack: r.pack,
          minPrice: r.mktLow,
          maxPrice: r.mktHigh,
          avgPrice: (r.mktLow + r.mktHigh) / 2,
          source: r.mktSource,
          analyst: who,
        })
        .onConflictDoUpdate({
          target: schema.marketInputs.productKey,
          set: {
            item: r.itemNameEn,
            itemAr: r.itemNameAr,
            minPrice: r.mktLow,
            maxPrice: r.mktHigh,
            avgPrice: (r.mktLow + r.mktHigh) / 2,
            source: r.mktSource,
            analyst: who,
            updatedAt: new Date(),
          },
        });
    }
  }
}

export async function approvePending(by: string): Promise<WorkflowRunResult> {
  const db = getDb();
  const pending = await getPendingVersion();
  if (!pending) {
    return { ok: false, version: "", decision: "failed", applied: [], message: "لا توجد نسخة معلّقة." };
  }
  const ctrl = await getControl();
  const records = pending.snapshotJson as ProductRecord[];
  const seq = Number(pending.versionCode.split(".")[1] ?? ctrl.versionSeq) || ctrl.versionSeq;

  await publishSnapshot(
    {
      ...ctrl,
      fxRate: pending.fxRate,
      margin1: pending.margin1,
      margin2: pending.margin2,
      fobExpensesEgp: pending.fobExpensesEgp,
    },
    records,
    pending.versionCode,
    seq,
    `${by} (approved)`
  );

  await db
    .update(schema.pricingVersions)
    .set({ status: "published", decidedBy: by, decidedAt: new Date() })
    .where(and(eq(schema.pricingVersions.id, pending.id)));

  const message = `✅ تم اعتماد ونشر ${pending.versionCode} بواسطة ${by}`;
  return { ok: true, version: pending.versionCode, decision: "approved", applied: [], message };
}

export async function rejectPending(by: string): Promise<WorkflowRunResult> {
  const db = getDb();
  const pending = await getPendingVersion();
  if (!pending) {
    return { ok: false, version: "", decision: "failed", applied: [], message: "لا توجد نسخة معلّقة." };
  }
  await db
    .update(schema.pricingVersions)
    .set({ status: "rejected", decidedBy: by, decidedAt: new Date() })
    .where(eq(schema.pricingVersions.id, pending.id));
  return {
    ok: true,
    version: pending.versionCode,
    decision: "failed",
    applied: [],
    message: `⛔ تم رفض ${pending.versionCode} بواسطة ${by} - الأسعار المنشورة لم تتغير.`,
  };
}
