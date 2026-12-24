import type { PackCode, UserRole } from "@/db/schema";

export const PRICING_CONFIG = {
  timezone: "Africa/Cairo",
  versionBase: "12",
  incoterms: {
    cfrFeeUsd: 125,
    cifFeeUsd: 130,
  },
  packs: [
    { code: "400g" as PackCode, labelAr: "400 جرام", labelEn: "400 g", shortAr: "400 جم", pacW: 0.4, pacNo: 20, carW: 8, defaultCartonQu: 125 },
    { code: "1kg" as PackCode, labelAr: "1 كيلو", labelEn: "1 kg", shortAr: "1 كيلو", pacW: 1.0, pacNo: 10, carW: 10, defaultCartonQu: 100 },
    { code: "2.5kg" as PackCode, labelAr: "2.5 كيلو", labelEn: "2.5 kg", shortAr: "2.5 كيلو", pacW: 2.5, pacNo: 4, carW: 10, defaultCartonQu: 100 },
    { code: "bulk" as PackCode, labelAr: "بالك (10 كجم)", labelEn: "Bulk", shortAr: "بالك 10ك", pacW: 10.0, pacNo: 1, carW: 10, defaultCartonQu: 100 },
  ],
  fx: {
    provider: "open_er_api",
    rateStep: 0.05,
    safetyMarginEgp: 0.0,
    thresholds: {
      absEgp: 0.5,
      pct: 1.0,
    },
    autoApply: false,
    dailyCheckTime: "10:00",
  },
  controller: {
    alertPct: 5.0,
    holdOnAlert: true,
  },
  market: {
    tolerancePct: 3.0,
  },
  permissions: {
    setfx: ["manager", "pricing"] as UserRole[],
    cost: ["manager", "pricing"] as UserRole[],
    fob: ["manager", "pricing"] as UserRole[],
    margin: ["manager", "pricing"] as UserRole[],
    add_product: ["manager", "pricing"] as UserRole[],
    rename_product: ["manager", "pricing"] as UserRole[],
    set_mix: ["manager", "pricing"] as UserRole[],
    market: ["manager", "pricing", "analyst"] as UserRole[],
    fxcheck: ["manager", "pricing", "fx"] as UserRole[],
    approve: ["manager"] as UserRole[],
    reject: ["manager"] as UserRole[],
    pending: ["manager", "pricing"] as UserRole[],
  },
} as const;

export const PACK_MAP = new Map(PRICING_CONFIG.packs.map((p) => [p.code, p]));
export const PACK_ORDER: Record<PackCode, number> = { "400g": 0, "1kg": 1, "2.5kg": 2, bulk: 3 };

export function parseEnvUsers(raw = process.env.TELEGRAM_USERS ?? ""): Map<number, UserRole> {
  const map = new Map<number, UserRole>();
  for (const part of raw.split(",")) {
    const trimmed = part.trim();
    if (!trimmed.includes(":")) continue;
    const [idStr, roleStr] = trimmed.split(":", 2);
    const id = Number(idStr.trim());
    const role = roleStr.trim().toLowerCase() as UserRole;
    if (Number.isFinite(id) && ["manager", "pricing", "analyst", "fx", "staff"].includes(role)) {
      map.set(id, role);
    }
  }
  return map;
}

export function hasPermission(cmd: keyof typeof PRICING_CONFIG.permissions, role: UserRole | null): boolean {
  if (!role) return false;
  return PRICING_CONFIG.permissions[cmd].includes(role);
}
