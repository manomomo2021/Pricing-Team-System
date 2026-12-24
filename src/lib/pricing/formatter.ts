import { PACK_ORDER } from "../config";
import { cleanItemAr, itemIdentity } from "./arabic";
import type { ControlValues, ProductRecord } from "./types";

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

/** Customer-facing LTR-locked <pre> product card (15% price ONLY — never cost/margin/market/FX). */
export function formatCustomerCard(
  records: ProductRecord[],
  pack: string | null,
  delivery: "FOB" | "EXW" | null,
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
    rows.push(`${ltr}${"Pack".padEnd(8)} │ ${pl.padStart(10)}`);
    rows.push(`${ltr}─────────┼───────────`);
    if (delivery !== "EXW") rows.push(`${ltr}${"FOB".padEnd(8)} │ ${(fmtNum(r.fobM2) + " $").padStart(10)}`);
    if (delivery !== "FOB") rows.push(`${ltr}${"EX WORK".padEnd(8)} │ ${(fmtNum(r.exwM2) + " $").padStart(10)}`);
  } else {
    if (delivery === "FOB") {
      rows.push(`${ltr}${"Pack".padEnd(8)} │ ${"FOB $/t".padStart(10)}`);
      rows.push(`${ltr}─────────┼───────────`);
      for (const r of target) {
        rows.push(`${ltr}${packShort(r.pack).padEnd(8)} │ ${(r.isValid ? fmtNum(r.fobM2) : "—").padStart(10)}`);
      }
    } else if (delivery === "EXW") {
      rows.push(`${ltr}${"Pack".padEnd(8)} │ ${"EXW $/t".padStart(10)}`);
      rows.push(`${ltr}─────────┼───────────`);
      for (const r of target) {
        rows.push(`${ltr}${packShort(r.pack).padEnd(8)} │ ${(r.isValid ? fmtNum(r.exwM2) : "—").padStart(10)}`);
      }
    } else {
      rows.push(`${ltr}${"Pack".padEnd(7)} │ ${"FOB $".padStart(8)} │ ${"EXW $".padStart(8)}`);
      rows.push(`${ltr}────────┼──────────┼─────────`);
      for (const r of target) {
        const f = r.isValid ? fmtNum(r.fobM2) : "—";
        const e = r.isValid ? fmtNum(r.exwM2) : "—";
        rows.push(`${ltr}${packShort(r.pack).padEnd(7)} │ ${f.padStart(8)} │ ${e.padStart(8)}`);
      }
    }
  }

  const sub = lang === "en" ? "USD / Ton  ·  Export" : "USD / طن  ·  تصدير مباشر";
  return `${head}\n<blockquote><pre>${escHtml(rows.join("\n"))}</pre></blockquote>\n<i>${sub}</i>`;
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
