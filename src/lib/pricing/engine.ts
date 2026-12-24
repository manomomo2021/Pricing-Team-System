import { PRICING_CONFIG } from "../config";
import type { ControlValues, ProductRecord } from "./types";

/**
 * Pure TypeScript pricing calculation engine (replaces LibreOffice / Excel COM).
 *
 * Formulas (exact parity with master.xlsx):
 *   If mixFormula is set:
 *     mfgCost = sum(ing.mfgCost * pct / 100)
 *     rawCost = sum(ing.rawCost * pct / 100)
 *   totalEgp  = mfgCost + rawCost + packagingCost + storageCost
 *   fobFeeUsd = (fobFeeEgpOverride ?? ctrl.fobExpensesEgp) / ctrl.fxRate
 *   fobM1     = (totalEgp * (1 + ctrl.margin1)) / ctrl.fxRate + fobFeeUsd
 *   fobM2     = (totalEgp * (1 + ctrl.margin2)) / ctrl.fxRate + fobFeeUsd
 *   exwM1     = fobM1 - fobFeeUsd
 *   exwM2     = fobM2 - fobFeeUsd
 *
 * Safety invariant: any missing/invalid cost component sets isValid=false and
 * clears fobM1/fobM2/exwM1/exwM2 to null so misleading FOB-only prices are NEVER displayed.
 */
export function recalculateProducts(
  inputRecords: ProductRecord[],
  ctrl: Pick<ControlValues, "fxRate" | "margin1" | "margin2" | "fobExpensesEgp">
): ProductRecord[] {
  const byKey = new Map<string, ProductRecord>(inputRecords.map((r) => [r.productKey, { ...r }]));

  // Pass 1: resolve non-mix base products
  const computeBase = (rec: ProductRecord): ProductRecord => {
    const issues: string[] = [];
    if (rec.mfgCost === null || !Number.isFinite(rec.mfgCost)) issues.push("تكلفة التصنيع: فارغة");
    if (rec.rawCost === null || !Number.isFinite(rec.rawCost)) issues.push("سعر الخام: فارغة");
    if (rec.packagingCost === null || !Number.isFinite(rec.packagingCost)) issues.push("تكلفة التعبئة: فارغة");
    if (rec.storageCost === null || !Number.isFinite(rec.storageCost)) issues.push("تكلفة التخزين: فارغة");
    if (!Number.isFinite(ctrl.fxRate) || ctrl.fxRate <= 0) issues.push("سعر الصرف غير صالح");
    // Preserve explicit FOB-missing issue from original workbook (e.g. Strawberry Grade 1 2.5kg)
    const missingFob = rec.issues.some((i) => i.startsWith("FOB:") && i.includes("فارغة"));
    if (missingFob) issues.push("FOB: فارغة");

    if (issues.length > 0) {
      return {
        ...rec,
        totalEgp: null,
        fobFeeUsd: null,
        fobM1: null,
        fobM2: null,
        exwM1: null,
        exwM2: null,
        cfrM1: null,
        cfrM2: null,
        cifM1: null,
        cifM2: null,
        isValid: false,
        issues,
      };
    }

    const totalEgp =
      (rec.mfgCost as number) +
      (rec.rawCost as number) +
      (rec.packagingCost as number) +
      (rec.storageCost as number);
    const feeEgp = rec.fobFeeEgpOverride ?? ctrl.fobExpensesEgp;
    const fobFeeUsd = feeEgp / ctrl.fxRate;
    const fobM1 = (totalEgp * (1 + ctrl.margin1)) / ctrl.fxRate + fobFeeUsd;
    const fobM2 = (totalEgp * (1 + ctrl.margin2)) / ctrl.fxRate + fobFeeUsd;
    const { cfrFeeUsd, cifFeeUsd } = PRICING_CONFIG.incoterms;
    return {
      ...rec,
      totalEgp,
      fobFeeUsd,
      fobM1,
      fobM2,
      exwM1: fobM1 - fobFeeUsd,
      exwM2: fobM2 - fobFeeUsd,
      cfrM1: fobM1 + cfrFeeUsd,
      cfrM2: fobM2 + cfrFeeUsd,
      cifM1: fobM1 + cifFeeUsd,
      cifM2: fobM2 + cifFeeUsd,
      isValid: true,
      issues: [],
    };
  };

  for (const [k, r] of byKey) {
    if (!r.mixFormula || r.mixFormula.length === 0) {
      byKey.set(k, computeBase(r));
    }
  }

  // Pass 2: resolve weighted-blend products (mixFormula)
  for (const [k, r] of byKey) {
    if (!r.mixFormula || r.mixFormula.length === 0) continue;
    let mfgSum = 0;
    let rawSum = 0;
    const mixIssues: string[] = [];

    for (const comp of r.mixFormula) {
      const ing = byKey.get(comp.productKey);
      if (!ing || ing.mfgCost === null || ing.rawCost === null) {
        mixIssues.push(`مكوّن غير صالح: ${comp.itemEn}`);
        continue;
      }
      mfgSum += (ing.mfgCost * comp.pct) / 100;
      rawSum += (ing.rawCost * comp.pct) / 100;
    }

    if (mixIssues.length > 0) {
      byKey.set(k, {
        ...r,
        mfgCost: null,
        rawCost: null,
        totalEgp: null,
        fobFeeUsd: null,
        fobM1: null,
        fobM2: null,
        exwM1: null,
        exwM2: null,
        cfrM1: null,
        cfrM2: null,
        cifM1: null,
        cifM2: null,
        isValid: false,
        issues: mixIssues,
      });
    } else {
      byKey.set(
        k,
        computeBase({
          ...r,
          mfgCost: mfgSum,
          rawCost: rawSum,
          issues: r.issues.filter((i) => !i.includes("#REF")),
        })
      );
    }
  }

  return inputRecords.map((orig) => byKey.get(orig.productKey) ?? orig);
}
