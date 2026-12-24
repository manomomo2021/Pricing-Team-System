import type { PackCode } from "@/db/schema";
import type { ProductRecord } from "./types";

const AR_DIGITS: Record<string, string> = {
  "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4",
  "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9",
  "۰": "0", "۱": "1", "۲": "2", "۳": "3", "۴": "4",
  "۵": "5", "۶": "6", "۷": "7", "۸": "8", "۹": "9",
  "٫": ".",
};

const TASHKEEL_RE = /[\u0617-\u061a\u064b-\u0652\u0640]/g;

const NOISE_WORDS = new Set([
  "بكام", "كام", "سعر", "اسعار", "السعر", "الاسعار", "ايه", "ايش", "عايز", "عاوز", "اريد",
  "لو", "سمحت", "من", "فضلك", "الطن", "طن", "دولار", "بالدولار", "عبوه", "عبوة", "كرتونه", "كرتونة",
  "ال", "في", "ب", "of", "price", "prices", "the", "ton", "tons", "tonne", "tonnes", "usd", "dollar", "dollars",
  "how", "much", "is", "are", "what", "whats", "for", "does", "do", "cost", "costs", "per",
  "a", "an", "in", "to", "with", "about", "can", "could", "you", "me", "my", "our", "i", "we",
  "want", "need", "give", "tell", "send", "quote", "quotation", "offer", "rate", "rates",
  "please", "pls", "hello", "hi", "hey", "dear", "thanks", "thank", "available", "have",
  "كجم", "كيلو", "ك", "kg", "kgs", "kilo", "kilos", "kilogram", "kilograms",
  "g", "gr", "gm", "gram", "grams", "جرام", "جم", "غرام",
  "fob", "eob", "exw", "ex", "work", "works", "cfr", "cif", "فوب", "اكس", "ايكس", "وورك", "تصدير", "سي", "اف", "اي", "ار",
  "pack", "packing", "size", "sizes", "weight", "export",
]);

export const PACK_PATTERNS: Array<[PackCode, RegExp]> = [
  ["bulk", /(?<!\w)(?:بالك|بلك|بولك|bulk)(?!\w)/i],
  ["2.5kg", /(?<![\d.])2\s*[.,]\s*5(?!\d)|اتنين\s*ونص|اثنين\s*ونص|اتنين\s*و\s*نص/i],
  ["400g", /(?<![\d.])400(?!\d)|اربع\s*مي?[ةه]|ربع\s*كيلو/i],
  ["1kg", /(?<![\d.])1(?![\d.]\d)\s*(?:كيلو|كجم|ك|kg)?(?!\d)|(?<!\w)كيلو(?:\s*واحد)?(?!\w)|واحد\s*كيلو/i],
];

export const DELIVERY_PATTERNS: Array<["EXW" | "FOB" | "CFR" | "CIF", RegExp]> = [
  ["EXW", /ex\s*-?\s*works?|exw|اكس\s*-?\s*وورك|ايكس\s*-?\s*وورك|اكسورك|من\s*المصنع|ارضيه\s*المصنع/i],
  ["CIF", /(?<!\w)cif(?!\w)|سي\s*اي\s*اف/i],
  ["CFR", /(?<!\w)cfr(?!\w)|(?<!\w)cnf(?!\w)|سي\s*اف\s*ار/i],
  ["FOB", /fob|eob|فوب/i],
];

export function normalize(text: string): string {
  if (!text) return "";
  let t = String(text)
    .replace(/[٠-٩۰-۹٫]/g, (ch) => AR_DIGITS[ch] ?? ch)
    .toLowerCase();
  t = t.replace(TASHKEEL_RE, "");
  t = t.replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/ؤ/g, "و").replace(/ئ/g, "ي");
  t = t.replace(/[^\w\u0600-\u06ff\s./%]/g, " ");
  return t.replace(/\s+/g, " ").trim();
}

export function slug(text: string): string {
  const s = (text || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06ff]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return s || "item";
}

export function itemIdentity(rec: Pick<ProductRecord, "itemNameEn" | "itemNameAr">): string {
  return normalize(rec.itemNameEn) || normalize(rec.itemNameAr);
}

export function resolvePack(text: string): PackCode | null {
  const t = normalize(text);
  if (t === "400g" || t === "1kg" || t === "2.5kg" || t === "bulk") return t;
  for (const [code, pat] of PACK_PATTERNS) {
    if (pat.test(t)) return code;
  }
  return null;
}

export function cleanItemAr(text: string): string {
  if (!text) return "";
  let t = text.replace(/\([^)]*\)/g, "");
  t = t.replace(/\d+\s*%/g, "");
  t = t.replace(/\b(?:400|1000|2\.5|10)\s*(?:جرام|جم|غرام|كيلو|كجم)\b/g, "");
  t = t.split("/")[0] ?? t;
  return t.replace(/\s+/g, " ").trim();
}

function stripAl(tokens: string[]): string[] {
  return tokens.map((t) => (t.startsWith("ال") && t.length > 4 ? t.slice(2) : t));
}

export function nameVariants(rec: Pick<ProductRecord, "itemNameEn" | "itemNameAr">): string[][] {
  const out: string[][] = [];
  const texts = [rec.itemNameEn, ...(rec.itemNameAr || "").split(/[/،]/)];
  for (const raw of texts) {
    const cleaned = (raw || "").replace(/\([^)]*\)/g, " ");
    const n = normalize(cleaned).replace(/[\d.%]+/g, " ");
    const toks = n.split(/\s+/).filter((w) => w && w !== "ك" && w !== "كجم" && w !== "جرام");
    if (toks.length) out.push(toks);
  }
  return out;
}

/** Simple similarity ratio in [0, 1] using longest common subsequence (parity with SequenceMatcher). */
function similarity(a: string, b: string): number {
  if (a === b) return 1;
  if (!a.length || !b.length) return 0;
  const m = a.length;
  const n = b.length;
  const dp: number[] = new Array(n + 1).fill(0);
  let matches = 0;
  // Use simple LCS length approximation matching SequenceMatcher ratio = 2*M/(len(a)+len(b))
  for (let i = 1; i <= m; i++) {
    let prev = 0;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      if (a[i - 1] === b[j - 1]) {
        dp[j] = prev + 1;
      } else {
        dp[j] = Math.max(dp[j], dp[j - 1]);
      }
      prev = temp;
    }
  }
  matches = dp[n];
  return (2 * matches) / (m + n);
}

export function scoreTokens(queryTokens: string[], variant: string[]): number {
  if (!queryTokens.length) return 0;
  const q = queryTokens.join(" ");
  const vTokens = stripAl(variant);
  const v = vTokens.join(" ");
  if (q === v) return 1.0;

  const vSet = new Set(vTokens);
  if (queryTokens.every((qt) => vSet.has(qt))) {
    return Math.max(0.7, 0.92 - 0.04 * (vSet.size - queryTokens.length));
  }
  const ratio = similarity(q, v);
  const hits = queryTokens.filter((qt) => vTokens.some((vt) => similarity(qt, vt) >= 0.84)).length;
  const tokScore = hits === queryTokens.length ? (0.85 * hits) / queryTokens.length : 0;
  return Math.max(ratio * 0.9, tokScore);
}

export interface ParsedQuery {
  itemText: string;
  pack: PackCode | null;
  delivery: "FOB" | "EXW" | "CFR" | "CIF" | null;
  raw: string;
}

export function parseQuery(text: string): ParsedQuery {
  let n = normalize(text);
  let pack: PackCode | null = null;
  for (const [code, pat] of PACK_PATTERNS) {
    const m = n.match(pat);
    if (m && m.index !== undefined) {
      pack = code;
      n = `${n.slice(0, m.index)} ${n.slice(m.index + m[0].length)}`;
      break;
    }
  }
  let delivery: "FOB" | "EXW" | "CFR" | "CIF" | null = null;
  for (const [code, pat] of DELIVERY_PATTERNS) {
    const m = n.match(pat);
    if (m && m.index !== undefined) {
      delivery = code;
      n = `${n.slice(0, m.index)} ${n.slice(m.index + m[0].length)}`;
      break;
    }
  }
  n = n.replace(/[\d.%]+/g, " ");
  const toks = stripAl(n.split(/\s+/).filter((w) => w && !NOISE_WORDS.has(w)));
  return { itemText: toks.join(" "), pack, delivery, raw: text };
}

export interface ItemMatch {
  itemKey: string;
  score: number;
  records: ProductRecord[];
}

export function findItems(queryText: string, records: ProductRecord[], minScore = 0.62): ItemMatch[] {
  const qTokens = queryText.split(/\s+/).filter(Boolean);
  if (!qTokens.length) return [];
  const best = new Map<string, ItemMatch>();

  for (const rec of records) {
    const s = Math.max(0, ...nameVariants(rec).map((v) => scoreTokens(qTokens, v)));
    if (s < minScore) continue;
    const ident = itemIdentity(rec);
    const cur = best.get(ident);
    if (!cur || s > cur.score) {
      best.set(ident, { itemKey: ident, score: s, records: [] });
    }
  }
  for (const rec of records) {
    const ident = itemIdentity(rec);
    const entry = best.get(ident);
    if (entry) entry.records.push(rec);
  }
  return [...best.values()].sort((a, b) => b.score - a.score);
}

export function pickItem(matches: ItemMatch[], gap = 0.07): { chosen: ItemMatch | null; candidates: ItemMatch[] } {
  if (!matches.length) return { chosen: null, candidates: [] };
  const top = matches[0];
  if (matches.length === 1 || top.score - matches[1].score >= gap || top.score >= 0.999) {
    return { chosen: top, candidates: [top] };
  }
  return { chosen: null, candidates: matches.filter((m) => top.score - m.score < gap).slice(0, 6) };
}

export function detectScriptLang(text: string): "ar" | "en" | "other" {
  if (/[\u0600-\u06ff]/.test(text)) return "ar";
  const nonAscii = text.match(/[^\x00-\x7f\u0600-\u06ff]/g);
  if (nonAscii && nonAscii.some((ch) => /\p{L}/u.test(ch))) return "other";
  return "en";
}
