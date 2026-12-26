import type { MixComponent, PackCode } from "@/db/schema";
import { PACK_MAP, PRICING_CONFIG } from "../config";
import { findItems, normalize, parseQuery, pickItem, resolvePack, slug } from "./arabic";
import { recalculateProducts } from "./engine";
import {
  ChangeError,
  type ControlValues,
  type CostField,
  type PricingChange,
  type ProductRecord,
} from "./types";

const FIELD_AR: Record<CostField, string> = {
  raw: "سعر الخام",
  mfg: "تكلفة التصنيع",
  storage: "تكلفة التخزين",
};

const FIELD_KEY: Record<CostField, "rawCost" | "mfgCost" | "storageCost"> = {
  raw: "rawCost",
  mfg: "mfgCost",
  storage: "storageCost",
};

function resolveTargetRecords(
  text: string,
  pack: PackCode | "all",
  records: ProductRecord[]
): ProductRecord[] {
  // Exact itemNameEn match first (so button selections with parentheses like
  // "Mixed Vegetables (Sweet Peas)" vs "Mixed vegetables (4 varieties)" never collide).
  const exactLow = text.trim().toLowerCase();
  const exactMatches = records.filter((r) => r.itemNameEn.trim().toLowerCase() === exactLow);
  if (exactMatches.length > 0) {
    const filtered =
      pack === "all" ? exactMatches : exactMatches.filter((r) => r.pack === pack);
    if (!filtered.length) {
      throw new ChangeError(`لا توجد عبوة '${pack}' للصنف '${text}'`);
    }
    return filtered;
  }

  const q = parseQuery(text);
  const { chosen, candidates } = pickItem(findItems(q.itemText || text, records));
  if (!chosen) {
    if (!candidates.length) {
      throw new ChangeError(`الصنف '${text}' غير موجود`);
    }
    const names = [...new Set(candidates.map((c) => c.records[0].itemNameAr || c.records[0].itemNameEn))].join(" / ");
    throw new ChangeError(`الصنف '${text}' غير محدد بدقة - المرشحون: ${names}`);
  }
  const filtered =
    pack === "all" ? chosen.records : chosen.records.filter((r) => r.pack === pack);
  if (!filtered.length) {
    throw new ChangeError(`لا توجد عبوة '${pack}' للصنف '${text}'`);
  }
  return filtered;
}

export function applyPricingChanges(
  currentCtrl: ControlValues,
  currentRecords: ProductRecord[],
  changes: PricingChange[]
): {
  nextCtrl: ControlValues;
  nextRecords: ProductRecord[];
  applied: string[];
} {
  const nextCtrl: ControlValues = { ...currentCtrl };
  let working: ProductRecord[] = currentRecords.map((r) => ({
    ...r,
    issues: [...r.issues],
    mixFormula: r.mixFormula ? r.mixFormula.map((c) => ({ ...c })) : null,
  }));
  const applied: string[] = [];

  for (const ch of changes) {
    switch (ch.type) {
      case "fx": {
        if (!(ch.rate > 1 && ch.rate < 500)) {
          throw new ChangeError(`سعر صرف غير منطقي: ${ch.rate}`);
        }
        const old = nextCtrl.fxRate;
        nextCtrl.fxRate = ch.rate;
        applied.push(`سعر الصرف: ${old} → ${ch.rate}`);
        break;
      }

      case "margin": {
        if (!(ch.value >= 0 && ch.value < 1)) {
          throw new ChangeError("الهامش لازم يكون كنسبة بين 0 و 1 (مثلاً 0.12 = 12%)");
        }
        if (ch.which === 1) {
          const old = nextCtrl.margin1;
          nextCtrl.margin1 = ch.value;
          applied.push(`هامش 1: ${old} → ${ch.value}`);
        } else {
          const old = nextCtrl.margin2;
          nextCtrl.margin2 = ch.value;
          applied.push(`هامش 2: ${old} → ${ch.value}`);
        }
        break;
      }

      case "fob_fee": {
        if (!(ch.value >= 0 && ch.value < 100_000)) {
          throw new ChangeError(`قيمة مصاريف FOB غير منطقية: ${ch.value}`);
        }
        const old = nextCtrl.fobExpensesEgp;
        nextCtrl.fobExpensesEgp = ch.value;
        // Clear individual overrides so global update applies cleanly across all rows
        for (const r of working) {
          if (r.fobFeeEgpOverride !== null) r.fobFeeEgpOverride = null;
        }
        applied.push(`مصاريف FOB: ${old} → ${ch.value} جنيه/طن`);
        break;
      }

      case "packaging_pack": {
        if (!(ch.value >= 0 && ch.value < 200_000)) {
          throw new ChangeError(`قيمة تكلفة التعبئة غير منطقية: ${ch.value}`);
        }
        const packDef = PACK_MAP.get(ch.pack);
        if (!packDef) throw new ChangeError(`عبوة غير صالحة: ${ch.pack}`);
        let count = 0;
        let sampleOld: number | null = null;
        for (const r of working) {
          if (r.pack !== ch.pack) continue;
          if (sampleOld === null && r.packagingCost !== null) sampleOld = r.packagingCost;
          r.packagingCost = ch.value;
          r.issues = r.issues.filter((i) => !i.includes("تكلفة التعبئة"));
          count++;
        }
        if (!count) throw new ChangeError(`لا توجد أصناف في عبوة ${packDef.labelAr}`);
        applied.push(`تكلفة التعبئة [${packDef.labelAr}] (${count} صنف): ${sampleOld ?? "—"} → ${ch.value} جنيه/طن`);
        break;
      }

      case "cost_set":
      case "cost_pct": {
        const targets = resolveTargetRecords(ch.item, ch.pack, working);
        const prop = FIELD_KEY[ch.field];
        for (const t of targets) {
          const rec = working.find((r) => r.productKey === t.productKey)!;
          if (rec.issues.some((i) => i.includes(FIELD_AR[ch.field]) && i.includes("#REF"))) {
            throw new ChangeError(`${rec.itemNameEn} (${rec.packLabelAr}): الخلية بها #REF! - أصلحها أولاً`);
          }
          const oldVal = rec[prop];
          if (ch.type === "cost_set") {
            if (ch.value < 0) throw new ChangeError("التكلفة لا يمكن أن تكون سالبة");
            rec[prop] = ch.value;
          } else {
            if (oldVal === null) {
              throw new ChangeError(`${rec.itemNameEn} (${rec.packLabelAr}): ${FIELD_AR[ch.field]} فارغة`);
            }
            rec[prop] = Number((oldVal * (1 + ch.pct / 100)).toFixed(4));
          }
          applied.push(`${rec.itemNameEn} [${rec.packLabelAr}] ${FIELD_AR[ch.field]}: ${oldVal ?? "—"} → ${rec[prop]}`);
        }
        break;
      }

      case "market": {
        const targets = resolveTargetRecords(ch.item, ch.pack, working);
        for (const t of targets) {
          const rec = working.find((r) => r.productKey === t.productKey)!;
          rec.mktLow = Math.min(ch.low, ch.high);
          rec.mktHigh = Math.max(ch.low, ch.high);
          rec.mktSource = ch.source ?? "";
          applied.push(`سوق ${rec.itemNameEn} [${rec.packLabelAr}]: ${rec.mktLow}–${rec.mktHigh}`);
        }
        break;
      }

      case "add_product": {
        const en = ch.itemEn.trim();
        if (!en) throw new ChangeError("اسم الصنف بالإنجليزي مطلوب");
        const ar = ch.itemAr.trim() || en;
        if (ch.raw < 0 || ch.mfg < 0 || (ch.storage ?? 2500) < 0) {
          throw new ChangeError("التكاليف يجب أن تكون أرقاماً موجبة");
        }
        const targetPacks: PackCode[] =
          ch.pack === "all" ? PRICING_CONFIG.packs.map((p) => p.code) : [resolvePack(ch.pack) ?? ch.pack];
        for (const pk of targetPacks) {
          const packDef = PACK_MAP.get(pk)!;
          const existingPack = working.find((r) => r.pack === pk && r.packagingCost !== null);
          const packagingCost = ch.packagingByPack?.[pk] ?? existingPack?.packagingCost ?? 0;
          const productKey = `${pk}|${slug(en)}`;
          if (working.some((r) => r.productKey === productKey)) {
            throw new ChangeError(`الصنف '${en}' موجود بالفعل في عبوة ${packDef.labelAr}`);
          }
          working.push({
            productKey,
            itemNameEn: en,
            itemNameAr: ar,
            pack: pk,
            packLabelAr: packDef.labelAr,
            sheetName: packDef.labelAr,
            rowNo: working.filter((r) => r.pack === pk).length + 4,
            rawCost: ch.raw,
            mfgCost: ch.mfg,
            storageCost: ch.storage ?? 2500,
            packagingCost,
            totalEgp: null,
            fobFeeEgpOverride: null,
            fobFeeUsd: null,
            fobM1: null,
            fobM2: null,
            exwM1: null,
            exwM2: null,
            mixFormula: null,
            isValid: true,
            issues: [],
            mktLow: null,
            mktHigh: null,
            mktSource: "",
          });
          applied.push(`إضافة ${en} [${packDef.labelAr}]: خام ${ch.raw} | تصنيع ${ch.mfg}`);
        }
        break;
      }

      case "rename_product": {
        const targets = resolveTargetRecords(ch.item, "all", working);
        if (!ch.newEn?.trim() && !ch.newAr?.trim()) {
          throw new ChangeError("أدخل الاسم الجديد (بالإنجليزي أو بالعربي)");
        }
        const oldEn = targets[0].itemNameEn;
        for (const t of targets) {
          const rec = working.find((r) => r.productKey === t.productKey)!;
          if (ch.newEn?.trim()) rec.itemNameEn = ch.newEn.trim();
          if (ch.newAr?.trim()) rec.itemNameAr = ch.newAr.trim();
        }
        applied.push(
          `تعديل اسم ${oldEn} → ${ch.newEn?.trim() || oldEn} / ${ch.newAr?.trim() || targets[0].itemNameAr} (${targets.length} عبوة)`
        );
        break;
      }

      case "set_mix": {
        if (ch.components.length < 2) {
          throw new ChangeError("أدخل مكوّنين على الأقل لتكوين خلطة");
        }
        const totalPct = ch.components.reduce((s, c) => s + c.pct, 0);
        if (Math.abs(totalPct - 100) > 0.05) {
          throw new ChangeError(`مجموع النسب لازم يساوي 100% (المجموع الحالي: ${totalPct}%)`);
        }
        const targets = resolveTargetRecords(ch.item, ch.pack, working);
        for (const t of targets) {
          const rec = working.find((r) => r.productKey === t.productKey)!;
          const comps: MixComponent[] = [];
          for (const c of ch.components) {
            const ing = working.find(
              (r) => r.pack === rec.pack && normalize(r.itemNameEn) === normalize(c.item)
            );
            if (!ing) {
              throw new ChangeError(`المكوّن '${c.item}' غير موجود في عبوة ${rec.packLabelAr}`);
            }
            comps.push({ productKey: ing.productKey, itemEn: ing.itemNameEn, pct: c.pct });
          }
          rec.mixFormula = comps;
          if (rec.packagingCost === null) {
            const ref = working.find((r) => r.pack === rec.pack && r.packagingCost !== null);
            if (ref) rec.packagingCost = ref.packagingCost;
          }
          if (rec.storageCost === null) {
            const ref = working.find((r) => r.pack === rec.pack && r.storageCost !== null);
            rec.storageCost = ref?.storageCost ?? 2500;
          }
          // Clear stale missing-FOB/empty-cost flags from uninitialized mix rows
          rec.issues = rec.issues.filter((i) => !i.includes("فارغة") && !i.includes("#REF"));
          applied.push(
            `خلطة ${rec.itemNameEn} [${rec.packLabelAr}]: ${comps.map((c) => `${c.itemEn} ${c.pct}%`).join(" + ")}`
          );
        }
        break;
      }
    }
  }

  working = recalculateProducts(working, nextCtrl);
  return { nextCtrl, nextRecords: working, applied };
}
