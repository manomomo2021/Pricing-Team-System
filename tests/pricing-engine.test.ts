import { describe, expect, it } from "vitest";
import { findItems, parseQuery, pickItem } from "@/lib/pricing/arabic";
import { auditPricingChanges } from "@/lib/pricing/controller";
import { recalculateProducts } from "@/lib/pricing/engine";
import { formatCustomerCard } from "@/lib/pricing/formatter";
import { evaluateFxMove, operationalFxRate } from "@/lib/pricing/fx-agent";
import { marketPosition, parseMarketUpdate } from "@/lib/pricing/market-agent";
import { applyPricingChanges } from "@/lib/pricing/pricing-agent";
import { ChangeError, type ControlValues, type ProductRecord } from "@/lib/pricing/types";

const BASE_CTRL: ControlValues = {
  fxRate: 53.5,
  margin1: 0.1,
  margin2: 0.15,
  fobExpensesEgp: 2800,
  versionSeq: 0,
  versionBase: "12",
  currentVersion: "V12.0",
};

function makeSampleProducts(): ProductRecord[] {
  const base: ProductRecord[] = [
    {
      productKey: "2.5kg|broccoli",
      itemNameEn: "Broccoli",
      itemNameAr: "بروكلي",
      pack: "2.5kg",
      packLabelAr: "2.5 كيلو",
      sheetName: "2.5 كيلو FOB",
      rowNo: 19,
      rawCost: 16160,
      mfgCost: 7769,
      storageCost: 2500,
      packagingCost: 5351.85,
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
      mktLow: 850,
      mktHigh: 950,
      mktSource: "original",
    },
    {
      productKey: "2.5kg|sweet-peas",
      itemNameEn: "Sweet Peas",
      itemNameAr: "بسلة حلوة",
      pack: "2.5kg",
      packLabelAr: "2.5 كيلو",
      sheetName: "2.5 كيلو FOB",
      rowNo: 22,
      rawCost: 35000,
      mfgCost: 5000,
      storageCost: 2500,
      packagingCost: 5351.85,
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
    },
    {
      productKey: "2.5kg|carrots",
      itemNameEn: "carrots",
      itemNameAr: "جزر",
      pack: "2.5kg",
      packLabelAr: "2.5 كيلو",
      sheetName: "2.5 كيلو FOB",
      rowNo: 32,
      rawCost: 9600,
      mfgCost: 5500,
      storageCost: 2500,
      packagingCost: 5351.85,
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
    },
    {
      productKey: "2.5kg|fava-beans",
      itemNameEn: "Fava Beans",
      itemNameAr: "فول حب",
      pack: "2.5kg",
      packLabelAr: "2.5 كيلو",
      sheetName: "2.5 كيلو FOB",
      rowNo: 17,
      rawCost: 45000,
      mfgCost: 4769,
      storageCost: 2500,
      packagingCost: 5351.85,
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
    },
    {
      productKey: "2.5kg|double-fava-beans",
      itemNameEn: "Double Fava Beans",
      itemNameAr: "فول مدمس",
      pack: "2.5kg",
      packLabelAr: "2.5 كيلو",
      sheetName: "2.5 كيلو FOB",
      rowNo: 16,
      rawCost: null,
      mfgCost: null,
      storageCost: null,
      packagingCost: null,
      totalEgp: null,
      fobFeeEgpOverride: null,
      fobFeeUsd: null,
      fobM1: null,
      fobM2: null,
      exwM1: null,
      exwM2: null,
      mixFormula: null,
      isValid: false,
      issues: ["تكلفة التصنيع: فارغة"],
      mktLow: null,
      mktHigh: null,
      mktSource: "",
    },
    {
      productKey: "2.5kg|sweet-peas-carrot",
      itemNameEn: "Sweet Peas & Carrot",
      itemNameAr: "بسلة حلوة 40% وجزر 60%",
      pack: "2.5kg",
      packLabelAr: "2.5 كيلو",
      sheetName: "2.5 كيلو FOB",
      rowNo: 18,
      rawCost: null,
      mfgCost: null,
      storageCost: 2500,
      packagingCost: 5351.85,
      totalEgp: null,
      fobFeeEgpOverride: null,
      fobFeeUsd: null,
      fobM1: null,
      fobM2: null,
      exwM1: null,
      exwM2: null,
      mixFormula: null,
      isValid: false,
      issues: ["تكلفة التصنيع: #REF!"],
      mktLow: null,
      mktHigh: null,
      mktSource: "",
    },
  ];
  return recalculateProducts(base, BASE_CTRL);
}

describe("Pricing Engine parity", () => {
  it("calculates Broccoli 2.5kg FOB/EXW accurately matching Excel", () => {
    const recs = makeSampleProducts();
    const b = recs.find((r) => r.productKey === "2.5kg|broccoli")!;
    expect(b.isValid).toBe(true);
    expect(b.totalEgp).toBeCloseTo(31780.85, 2);
    expect(b.fobFeeUsd).toBeCloseTo(2800 / 53.5, 4);
    expect(b.fobM1).toBeCloseTo(705.78, 1);
    expect(b.fobM2).toBeCloseTo(735.49, 1);
    expect(b.exwM1).toBeCloseTo(b.fobM1! - b.fobFeeUsd!, 4);
    expect(b.exwM2).toBeCloseTo(b.fobM2! - b.fobFeeUsd!, 4);
    expect(b.cfrM1).toBeCloseTo(b.fobM1! + 125, 4);
    expect(b.cfrM2).toBeCloseTo(b.fobM2! + 125, 4);
    expect(b.cifM1).toBeCloseTo(b.fobM1! + 130, 4);
    expect(b.cifM2).toBeCloseTo(b.fobM2! + 130, 4);
  });

  it("never exposes misleading FOB-only prices for invalid/missing rows", () => {
    const recs = makeSampleProducts();
    const bad = recs.find((r) => r.productKey === "2.5kg|double-fava-beans")!;
    expect(bad.isValid).toBe(false);
    expect(bad.fobM1).toBeNull();
    expect(bad.fobM2).toBeNull();
    const card = formatCustomerCard([bad], "2.5kg", null, "ar");
    expect(card).toContain("غير متاح");
  });

  it("computes weighted blend products automatically (40% peas + 60% carrots)", () => {
    const recs = makeSampleProducts();
    const { nextRecords } = applyPricingChanges(BASE_CTRL, recs, [
      {
        type: "set_mix",
        item: "Sweet Peas & Carrot",
        pack: "2.5kg",
        components: [
          { item: "Sweet Peas", pct: 40 },
          { item: "carrots", pct: 60 },
        ],
      },
    ]);
    const mix = nextRecords.find((r) => r.productKey === "2.5kg|sweet-peas-carrot")!;
    expect(mix.isValid).toBe(true);
    expect(mix.mfgCost).toBeCloseTo(0.4 * 5000 + 0.6 * 5500, 2);
    expect(mix.rawCost).toBeCloseTo(0.4 * 35000 + 0.6 * 9600, 2);
  });
});

describe("Arabic matcher & ambiguity protection", () => {
  it.each([
    "بروكلي 2.5 بكام؟",
    "broccoli 2.5",
    "سعر البروكلي ٢.٥ كجم",
    "بروكلى اتنين ونص",
    "How much does 2.5 kg of broccoli cost?",
  ])("matches broccoli 2.5kg from '%s'", (query) => {
    const recs = makeSampleProducts();
    const q = parseQuery(query);
    expect(q.pack).toBe("2.5kg");
    const { chosen } = pickItem(findItems(q.itemText, recs));
    expect(chosen?.records[0].itemNameEn).toBe("Broccoli");
  });

  it("detects FOB, EX WORK, CFR, and CIF delivery terms", () => {
    expect(parseQuery("بروكلي 2.5 ex work").delivery).toBe("EXW");
    expect(parseQuery("بروكلي 2.5 fob").delivery).toBe("FOB");
    expect(parseQuery("بروكلي 2.5 cfr").delivery).toBe("CFR");
    expect(parseQuery("بروكلي 2.5 cif").delivery).toBe("CIF");
    expect(parseQuery("بروكلي 2.5 سي اف ار").delivery).toBe("CFR");
    expect(parseQuery("بروكلي 2.5 سي اي اف").delivery).toBe("CIF");
  });

  it("refuses ambiguous edits instead of guessing", () => {
    const recs = makeSampleProducts();
    expect(() =>
      applyPricingChanges(BASE_CTRL, recs, [
        { type: "cost_pct", item: "فول", pack: "all", field: "raw", pct: 3 },
      ])
    ).toThrow(ChangeError);
  });

  it("refuses invalid FX rates", () => {
    const recs = makeSampleProducts();
    expect(() =>
      applyPricingChanges(BASE_CTRL, recs, [{ type: "fx", rate: 5000 }])
    ).toThrow(ChangeError);
  });
});

describe("Controller diff & hold rules", () => {
  it("auto-approves small FX move (< ±5% price change)", () => {
    const prev = makeSampleProducts();
    const { nextCtrl, nextRecords } = applyPricingChanges(BASE_CTRL, prev, [
      { type: "fx", rate: 54.0 },
    ]);
    const audit = auditPricingChanges(prev, nextRecords, {
      agent: "tester",
      reason: "test",
      versionCode: "V12.1",
      margin1: nextCtrl.margin1,
      margin2: nextCtrl.margin2,
    });
    expect(audit.decision).toBe("approved");
    expect(audit.changedPrices).toBeGreaterThan(0);
    expect(audit.alerts).toHaveLength(0);
  });

  it("holds large FX jump (> ±5% price change)", () => {
    const prev = makeSampleProducts();
    const { nextCtrl, nextRecords } = applyPricingChanges(BASE_CTRL, prev, [
      { type: "fx", rate: 60.0 },
    ]);
    const audit = auditPricingChanges(prev, nextRecords, {
      agent: "tester",
      reason: "jump",
      versionCode: "V12.1",
      margin1: nextCtrl.margin1,
      margin2: nextCtrl.margin2,
    });
    expect(audit.decision).toBe("held");
    expect(audit.alerts.length).toBeGreaterThan(0);
  });

  it("does NOT hold on large market price updates", () => {
    const prev = makeSampleProducts();
    const { nextCtrl, nextRecords } = applyPricingChanges(BASE_CTRL, prev, [
      { type: "market", item: "Broccoli", pack: "2.5kg", low: 1100, high: 1200, source: "test" },
    ]);
    const audit = auditPricingChanges(prev, nextRecords, {
      agent: "analyst",
      reason: "market",
      versionCode: "V12.1",
      margin1: nextCtrl.margin1,
      margin2: nextCtrl.margin2,
    });
    expect(audit.decision).toBe("approved");
    expect(audit.marketNotes.length).toBe(1);
  });
});

describe("FX & Market agents", () => {
  it("rounds operational FX rate to nearest 0.05 and evaluates thresholds", () => {
    expect(operationalFxRate(53.62)).toBeCloseTo(53.6, 4);
    expect(evaluateFxMove(53.62, 53.5).triggered).toBe(false);
    expect(evaluateFxMove(54.02, 53.5).triggered).toBe(true);
  });

  it("parses market range and checks position with 3% tolerance", () => {
    const u = parseMarketUpdate("بروكلي", "2.5", "950", "850", "تاجر", "sara");
    expect(u.low).toBe(850);
    expect(u.high).toBe(950);
    const b = makeSampleProducts().find((r) => r.productKey === "2.5kg|broccoli")!;
    expect(marketPosition(b)).toBe("below");
  });
});
