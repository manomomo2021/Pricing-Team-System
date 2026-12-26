import type { MixComponent, PackCode } from "@/db/schema";

export type DeliveryTerm = "FOB" | "EXW" | "CFR" | "CIF";

export interface ControlValues {
  fxRate: number;
  margin1: number;
  margin2: number;
  fobExpensesEgp: number;
  versionSeq: number;
  versionBase: string;
  currentVersion: string;
}

export interface ProductRecord {
  productKey: string;
  itemNameEn: string;
  itemNameAr: string;
  pack: PackCode;
  packLabelAr: string;
  sheetName: string;
  rowNo: number;
  rawCost: number | null;
  mfgCost: number | null;
  storageCost: number | null;
  packagingCost: number | null;
  totalEgp: number | null;
  fobFeeEgpOverride: number | null;
  fobFeeUsd: number | null;
  fobM1: number | null;
  fobM2: number | null;
  exwM1: number | null;
  exwM2: number | null;
  cfrM1?: number | null;
  cfrM2?: number | null;
  cifM1?: number | null;
  cifM2?: number | null;
  mixFormula: MixComponent[] | null;
  isValid: boolean;
  issues: string[];
  mktLow: number | null;
  mktHigh: number | null;
  mktSource: string;
}

export interface ChangeLogEntry {
  versionCode: string;
  agent: string;
  sheetOrPack: string;
  item: string;
  delivery: string;
  oldPrice: number;
  newPrice: number;
  diff: number;
  pctChange: number;
  alertFlag: boolean;
  reason: string;
}

export interface AuditResult {
  logRows: ChangeLogEntry[];
  alerts: string[];
  degraded: string[];
  marketNotes: string[];
  added: string[];
  removed: string[];
  changedPrices: number;
  decision: "approved" | "held";
}

export type CostField = "raw" | "mfg" | "storage";

export type PricingChange =
  | { type: "fx"; rate: number; reason?: string; requestedBy?: string }
  | { type: "margin"; which: 1 | 2; value: number; reason?: string; requestedBy?: string }
  | { type: "fob_fee"; value: number; reason?: string; requestedBy?: string }
  | { type: "packaging_pack"; pack: PackCode; value: number; reason?: string; requestedBy?: string }
  | { type: "cost_set"; item: string; pack: PackCode | "all"; field: CostField; value: number; reason?: string; requestedBy?: string }
  | { type: "cost_pct"; item: string; pack: PackCode | "all"; field: CostField; pct: number; reason?: string; requestedBy?: string }
  | { type: "market"; item: string; pack: PackCode; low: number; high: number; source?: string; analyst?: string; reason?: string; requestedBy?: string }
  | { type: "add_product"; itemEn: string; itemAr: string; pack: PackCode | "all"; raw: number; mfg: number; storage?: number; packagingByPack?: Record<PackCode, number>; reason?: string; requestedBy?: string }
  | { type: "rename_product"; item: string; newEn?: string; newAr?: string; reason?: string; requestedBy?: string }
  | { type: "set_mix"; item: string; pack: PackCode | "all"; components: Array<{ item: string; pct: number }>; reason?: string; requestedBy?: string };

export class ChangeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ChangeError";
  }
}
