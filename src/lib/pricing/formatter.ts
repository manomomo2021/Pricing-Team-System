import { PACK_ORDER, PRICING_CONFIG } from "../config";
import { cleanItemAr, itemIdentity } from "./arabic";
import type { ControlValues, DeliveryTerm, ProductRecord } from "./types";

const EMOJI_RULES: Array<[string, string]> = [
  ["broccoli", "🥦"], ["strawberr", "🍓"], ["carrot", "🥕"], ["corn", "🌽"], ["mango", "🥭"],
  ["eggplant", "🍆"], ["pea", "🫛"], ["pepper", "🫑"], ["capia", "🌶"], ["capsicum", "🫑"],
  ["pomegranate", "🍎"], ["spinach", "🥬"], ["molokhia", "🥬"], ["potato", "🍠"], ["pumpkin", "🎃"],
  ["zucchini", "🥒"], ["okra", "🌿"], ["bean", "🫘"], ["fava", "🫘"], ["falafel", "🧆"],
  ["cauliflower", "🥦"], ["artichoke", "🌿"],
];

export function emojiFor(itemEn: string): string {
  const low = itemEn.toLowerCase();
  return EMOJI_RULES.find(([k]) => low.includes(k))?.[1] ?? "📦";
}

export function categoryOf(itemEn: string): "vegetables" | "fruits" | "specialty" {
  const low = itemEn.toLowerCase();
  if (["strawberr", "mango", "pomegranate"].some((k) => low.includes(k))) return "fruits";
  if (["fava", "baba ghanouj", "falafel"].some((k) => low.includes(k))) return "specialty";
  return "vegetables";
}

export function escHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function fmtNum(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  return v.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function packShort(pack: string): string {
  return ({ "400g": "400 g", "1kg": "1 kg", "2.5kg": "2.5 kg", bulk: "10 kg" } as Record<string, string>)[pack] ?? pack;
}

function termPriceM2(r: ProductRecord, term: DeliveryTerm): number | null {
  if (!r.isValid) return null;
  if (term === "EXW") return r.exwM2;
  if (term === "FOB") return r.fobM2;
  if (term === "CFR") return r.cfrM2 ?? (r.fobM2 !== null ? r.fobM2 + PRICING_CONFIG.incoterms.cfrFeeUsd : null);
  return r.cifM2 ?? (r.fobM2 !== null ? r.fobM2 + PRICING_CONFIG.incoterms.cifFeeUsd : null);
}

function termPriceM1(r: ProductRecord, term: DeliveryTerm): number | null {
  if (!r.isValid) return null;
  if (term === "EXW") return r.exwM1;
  if (term === "FOB") return r.fobM1;
  if (term === "CFR") return r.cfrM1 ?? (r.fobM1 !== null ? r.fobM1 + PRICING_CONFIG.incoterms.cfrFeeUsd : null);
  return r.cifM1 ?? (r.fobM1 !== null ? r.fobM1 + PRICING_CONFIG.incoterms.cifFeeUsd : null);
}

/** Customer-facing LTR-locked <pre> product card (15% price ONLY — never cost/margin/market/FX). */
export function formatCustomerCard(
  records: ProductRecord[],
  pack: string | null,
  delivery: DeliveryTerm | null,
  lang: "ar" | "en" = "ar"
): string {
  const sorted = [...records].sort((a, b) => (PACK_ORDER[a.pack] ?? 9) - (PACK_ORDER[b.pack] ?? 9));
  const target = pack ? sorted.filter((r) => r.pack === pack) : sorted;
  if (!target.length) {
    return lang === "en" ? "⚠️ Pack not available." : "⚠️ غير متوفر بهذا الوزن.";
  }

  const r0 = target[0];
  const em = emojiFor(r0.itemNameEn);
  const arName = escHtml(cleanItemAr(r0.itemNameAr));
  const enName = escHtml(r0.itemNameEn);
  const head =
    lang === "ar" && arName && arName.toLowerCase() !== enName.toLowerCase()
      ? `${em} <b>${arName}</b>  •  <i>${enName}</i>`
      : `${em} <b>${enName}</b>`;

  const ltr = "\u200E";
  const rows: string[] = [];

  if (target.length === 1) {
    const r = target[0];
    const pl = packShort(r.pack);
    if (!r.isValid) {
      return (
        `${head}\n` +
        `<blockquote><pre>${ltr}${escHtml(pl)} │ ${lang === "en" ? "Unavailable" : "غير متاح"}</pre></blockquote>\n` +
        `<i>${lang === "en" ? "USD / Ton · Export" : "USD / طن · تصدير مباشر"}</i>`
      );
    }
    rows.push(`${ltr}${"Term".padEnd(7)} │ ${pl.padStart(11)}`);
    rows.push(`${ltr}────────┼────────────`);
    const terms: Array<[DeliveryTerm, string]> = [
      ["FOB", "FOB"],
      ["EXW", "EX WORK"],
      ["CFR", "CFR"],
      ["CIF", "CIF"],
    ];
    for (const [code, label] of terms) {
      if (delivery && delivery !== code) continue;
      rows.push(`${ltr}${label.padEnd(7)} │ ${(fmtNum(termPriceM2(r, code)) + " $").padStart(11)}`);
    }
    const sub = lang === "en" ? "USD / Ton  ·  Export" : "USD / طن  ·  تصدير مباشر";
    return `${head}\n<blockquote><pre>${escHtml(rows.join("\n"))}</pre></blockquote>\n<i>${sub}</i>`;
  }

  if (delivery) {
    const colLabel = delivery === "EXW" ? "EXW $/t" : `${delivery} $/t`;
    rows.push(`${ltr}${"Pack".padEnd(7)} │ ${colLabel.padStart(10)}`);
    rows.push(`${ltr}────────┼───────────`);
    for (const r of target) {
      rows.push(`${ltr}${packShort(r.pack).padEnd(7)} │ ${(r.isValid ? fmtNum(termPriceM2(r, delivery)) : "—").padStart(10)}`);
    }
    const sub = lang === "en" ? "USD / Ton  ·  Export" : "USD / طن  ·  تصدير مباشر";
    return `${head}\n<blockquote><pre>${escHtml(rows.join("\n"))}</pre></blockquote>\n<i>${sub}</i>`;
  }

  // Mobile-friendly 2x2 grid per pack (max 23 chars/line — zero wrapping on Android/iOS)
  const blocks = target.map((r) => {
    const pl = packShort(r.pack);
    if (!r.isValid) {
      return `📦 <b>${escHtml(pl)}</b>\n<blockquote><pre>${ltr}${lang === "en" ? "Unavailable" : "غير متاح"}</pre></blockquote>`;
    }
    const f = fmtNum(termPriceM2(r, "FOB"), 0).padStart(5);
    const e = fmtNum(termPriceM2(r, "EXW"), 0).padStart(5);
    const r1 = fmtNum(termPriceM2(r, "CFR"), 0).padStart(5);
    const c1 = fmtNum(termPriceM2(r, "CIF"), 0).padStart(5);
    const grid = `${ltr}FOB ${f} │ EXW ${e}\n${ltr}CFR ${r1} │ CIF ${c1}`;
    return `📦 <b>${escHtml(pl)}</b>\n<blockquote><pre>${escHtml(grid)}</pre></blockquote>`;
  });

  const sub = lang === "en" ? "USD / Ton  ·  Export" : "USD / طن  ·  تصدير مباشر";
  return `${head}\n\n${blocks.join("\n")}\n<i>${sub}</i>`;
}

/** Admin internal breakdown table (full cost, margins, market, FX, version). */
export function formatAdminBreakdown(records: ProductRecord[], ctrl: ControlValues): string {
  const sorted = [...records].sort((a, b) => (PACK_ORDER[a.pack] ?? 9) - (PACK_ORDER[b.pack] ?? 9));
  const m1Pct = `${Number((ctrl.margin1 * 100).toFixed(2))}%`;
  const m2Pct = `${Number((ctrl.margin2 * 100).toFixed(2))}%`;
  const ltr = "\u200E";

  return sorted
    .map((r) => {
      const head = `${emojiFor(r.itemNameEn)} <b>${escHtml(r.itemNameAr || r.itemNameEn)}</b>  ·  <i>${escHtml(r.itemNameEn)}</i>`;
      if (!r.isValid) {
        return `${head}\n<blockquote>⚠️ ${escHtml(r.issues.join("، "))}</blockquote>`;
      }
      const usdCost = r.totalEgp !== null && ctrl.fxRate ? r.totalEgp / ctrl.fxRate : null;
      const rows = [
        `${ltr}${"Pack".padEnd(10)} │ ${packShort(r.pack).padStart(11)}`,
        `${ltr}───────────┼────────────`,
        `${ltr}${"Raw EGP".padEnd(10)} │ ${fmtNum(r.rawCost, 0).padStart(11)}`,
        `${ltr}${"Mfg EGP".padEnd(10)} │ ${fmtNum(r.mfgCost, 0).padStart(11)}`,
        `${ltr}${"Pack EGP".padEnd(10)} │ ${fmtNum(r.packagingCost, 0).padStart(11)}`,
        `${ltr}${"Stor EGP".padEnd(10)} │ ${fmtNum(r.storageCost, 0).padStart(11)}`,
        `${ltr}───────────┼────────────`,
        `${ltr}${"Total EGP".padEnd(10)} │ ${fmtNum(r.totalEgp, 0).padStart(11)}`,
        `${ltr}${"Total USD".padEnd(10)} │ ${(fmtNum(usdCost) + " $").padStart(11)}`,
        `${ltr}${"FOB Fee".padEnd(10)} │ ${(fmtNum(r.fobFeeUsd) + " $").padStart(11)}`,
        `${ltr}───────────┼────────────`,
        `${ltr}${("FOB " + m1Pct).padEnd(10)} │ ${(fmtNum(r.fobM1) + " $").padStart(11)}`,
        `${ltr}${("FOB " + m2Pct).padEnd(10)} │ ${(fmtNum(r.fobM2) + " $").padStart(11)}`,
        `${ltr}${("EXW " + m1Pct).padEnd(10)} │ ${(fmtNum(r.exwM1) + " $").padStart(11)}`,
        `${ltr}${("EXW " + m2Pct).padEnd(10)} │ ${(fmtNum(r.exwM2) + " $").padStart(11)}`,
        `${ltr}${("CFR " + m1Pct).padEnd(10)} │ ${(fmtNum(termPriceM1(r, "CFR")) + " $").padStart(11)}`,
        `${ltr}${("CFR " + m2Pct).padEnd(10)} │ ${(fmtNum(termPriceM2(r, "CFR")) + " $").padStart(11)}`,
        `${ltr}${("CIF " + m1Pct).padEnd(10)} │ ${(fmtNum(termPriceM1(r, "CIF")) + " $").padStart(11)}`,
        `${ltr}${("CIF " + m2Pct).padEnd(10)} │ ${(fmtNum(termPriceM2(r, "CIF")) + " $").padStart(11)}`,
      ];
      const mkt = r.mktLow !== null && r.mktHigh !== null ? `${fmtNum(r.mktLow, 0)}–${fmtNum(r.mktHigh, 0)} $` : "—";
      return `${head}\n<blockquote><pre>${escHtml(rows.join("\n"))}</pre></blockquote>\n<i>السوق: ${mkt} · الصرف: ${fmtNum(ctrl.fxRate)} · ${escHtml(ctrl.currentVersion)}</i>`;
    })
    .join("\n\n");
}

export function groupCatalog(records: ProductRecord[]) {
  const map = new Map<
    string,
    { key: string; en: string; ar: string; emoji: string; category: "vegetables" | "fruits" | "specialty"; packs: string[] }
  >();
  for (const r of records) {
    const key = itemIdentity(r);
    if (!map.has(key)) {
      map.set(key, {
        key,
        en: r.itemNameEn,
        ar: cleanItemAr(r.itemNameAr) || r.itemNameEn,
        emoji: emojiFor(r.itemNameEn),
        category: categoryOf(r.itemNameEn),
        packs: [],
      });
    }
    const entry = map.get(key)!;
    if (!entry.packs.includes(r.pack)) entry.packs.push(r.pack);
  }
  const order: Record<string, number> = { "400g": 0, "1kg": 1, "2.5kg": 2, bulk: 3 };
  return [...map.values()].map((it) => ({
    ...it,
    packs: it.packs.sort((a, b) => (order[a] ?? 9) - (order[b] ?? 9)),
  }));
}
