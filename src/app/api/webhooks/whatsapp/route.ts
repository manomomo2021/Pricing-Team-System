import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { createHash } from "node:crypto";
import { getDb, schema } from "@/db";
import type { PackCode } from "@/db/schema";
import { PACK_ORDER, PRICING_CONFIG } from "@/lib/config";
import { generateQuotationPdfBuffer, type QuotePdfRow } from "@/lib/pdf/quotation-pdf";
import { cleanItemAr, findItems, normalize, parseQuery, pickItem } from "@/lib/pricing/arabic";
import { emojiFor, fmtNum, groupCatalog } from "@/lib/pricing/formatter";
import { productImageUrl } from "@/lib/pricing/images";
import { getControl, getPublishedProducts } from "@/lib/pricing/service";
import type { DeliveryTerm, ProductRecord } from "@/lib/pricing/types";
import { analyzeInquiryWithGemini, looksLikeNaturalInquiry } from "@/lib/ai/inquiry-analyzer";
import { transcribeAudioBase64WithGemini } from "@/lib/telegram/voice";
import {
  downloadWhatsAppMediaBase64,
  sendWhatsAppButtons,
  sendWhatsAppDocument,
  sendWhatsAppImage,
  sendWhatsAppList,
  sendWhatsAppText,
  verifyWhatsAppSignature,
} from "@/lib/whatsapp/client";

export const runtime = "nodejs";
export const maxDuration = 30;

const PAGE_SIZE = 7; // Leave room in 10-row WhatsApp list for Next / Home items
const MAX_QUERIES = 4;

const GREETING_RE =
  /^\s*(?:hi|hello|hey|start|menu|help|list|prices?|مرحبا|اهلا|أهلا|السلام\s*عليكم|ابدأ|القائمة|القائمه|اسعار|الاسعار|الاصناف|الأصناف|مساعدة|مساعده)\s*[!?.؟]*\s*$/i;

type VirtualPack = PackCode | "350g" | "20kg";

const SACK_PACKAGING_EGP = 2300; // 20kg sack / 50 sacks per ton

const PACK_LABEL: Record<string, string> = {
  "350g": "350 جم (كرتونة 20 كيس = 7 كجم)",
  "400g": "400 جم",
  "1kg": "1 كيلو",
  "2.5kg": "2.5 كيلو",
  "20kg": "جوال 20 كجم (50 جوال / طن)",
  bulk: "بالك 10 كجم",
};

const PACK_350_RE = /(?<![\d.])350(?:\s*(?:جم|جرام|غرام|غ|g|gm|gr))?(?!\d)|تلتماي?[ةه]\s*و?\s*خمسين|ثلاثمائ?[ةه]\s*و?\s*خمسين/i;
const PACK_20KG_RE =
  /(?:^|[\s,،])(?:أ?جوال|جول|أ?جوله|جوله|شكار[ةه]|شكاير|شوال|شوالات|sacks?|bags?\s*20|20\s*(?:كيلو|كجم|ك|kg))(?=$|[\s,،])/i;

function parseVirtualQuery(rawText: string): {
  itemText: string;
  pack: VirtualPack | null;
  delivery: DeliveryTerm | null;
} {
  const norm = toEnglishDigits(rawText);
  let vpack: VirtualPack | null = null;
  let cleaned = norm;
  if (PACK_20KG_RE.test(cleaned)) {
    vpack = "20kg";
    cleaned = cleaned.replace(new RegExp(PACK_20KG_RE.source, "gi"), " ");
  } else if (PACK_350_RE.test(cleaned)) {
    vpack = "350g";
    cleaned = cleaned.replace(new RegExp(PACK_350_RE.source, "gi"), " ");
  }
  const q = parseQuery(cleaned);
  return {
    itemText: q.itemText,
    pack: vpack ?? q.pack,
    delivery: q.delivery,
  };
}

function calcSackPriceUsd(
  baseRec: ProductRecord,
  delivery: DeliveryTerm,
  ctrl: Awaited<ReturnType<typeof getControl>>
): number | null {
  if (!baseRec.isValid || !Number.isFinite(ctrl.fxRate) || ctrl.fxRate <= 0) return null;
  const baseTotal =
    baseRec.totalEgp ??
    ((baseRec.rawCost ?? 0) +
      (baseRec.mfgCost ?? 0) +
      (baseRec.storageCost ?? 0) +
      (baseRec.packagingCost ?? 0));
  const oldPkg = baseRec.packagingCost ?? 0;
  const newTotalEgp = baseTotal - oldPkg + SACK_PACKAGING_EGP;
  const feeEgp = baseRec.fobFeeEgpOverride ?? ctrl.fobExpensesEgp;
  const fobFeeUsd = feeEgp / ctrl.fxRate;
  const fobM2 = (newTotalEgp * (1 + ctrl.margin2)) / ctrl.fxRate + fobFeeUsd;
  const { cfrFeeUsd, cifFeeUsd } = PRICING_CONFIG.incoterms;
  const val =
    delivery === "EXW"
      ? fobM2 - fobFeeUsd
      : delivery === "CFR"
        ? fobM2 + cfrFeeUsd
        : delivery === "CIF"
          ? fobM2 + cifFeeUsd
          : fobM2;
  return Math.round(val * 100) / 100;
}

function findBaseRecForVirtualPack(
  records: ProductRecord[],
  vpack: VirtualPack
): ProductRecord | undefined {
  if (vpack === "350g") {
    return records.find((r) => r.pack === "400g" && r.isValid);
  }
  if (vpack === "20kg") {
    return (
      records.find((r) => r.pack === "1kg" && r.isValid) ??
      records.find((r) => r.pack === "2.5kg" && r.isValid) ??
      records.find((r) => r.pack === "400g" && r.isValid)
    );
  }
  return records.find((r) => r.pack === vpack && r.isValid);
}

function resolveVirtualPriceUsd(
  baseRec: ProductRecord | undefined,
  vpack: VirtualPack,
  delivery: DeliveryTerm,
  ctrl: Awaited<ReturnType<typeof getControl>>
): number | null {
  if (!baseRec || !baseRec.isValid) return null;
  if (vpack === "20kg") return calcSackPriceUsd(baseRec, delivery, ctrl);
  return termPrice(baseRec, delivery);
}

const pidOf = (key: string) => createHash("sha1").update(key).digest("hex").slice(0, 10);

// Admin WhatsApp numbers who receive & approve/reject join requests (never blocked themselves).
function waAdminPhones(): string[] {
  const raw = process.env.WHATSAPP_ADMIN_PHONES?.trim() || "201124322424";
  return raw
    .split(",")
    .map((s) => s.replace(/\D/g, ""))
    .filter(Boolean);
}

const toNumericId = (phone: string): number | null => {
  const digits = phone.replace(/\D/g, "");
  const n = Number(digits);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};

/* ───────────── Admin-Only Website Hero Ad Carousel Manager (multi image / video) ───────────── */

const HERO_AD_BOT = "admin" as const;
const HERO_AD_KEY = 0; // singleton row in bot_sessions storing active hero media list
const HERO_AD_TRIGGER_RE = /^\s*[اإآ]علان\s+جديد\s*$/;

interface HeroAdItem {
  id: string;
  mediaId: string;
  type: "image" | "video";
  mimeType: string;
  addedAt: string;
}

async function isWaitingHeroAd(phone: string): Promise<boolean> {
  const numId = toNumericId(phone);
  if (!numId) return false;
  const rows = await getDb()
    .select({ step: schema.botSessions.step })
    .from(schema.botSessions)
    .where(and(eq(schema.botSessions.botName, HERO_AD_BOT), eq(schema.botSessions.chatId, numId)))
    .limit(1);
  return rows[0]?.step === "await_hero_ad";
}

async function setWaitingHeroAd(phone: string, waiting: boolean) {
  const numId = toNumericId(phone);
  if (!numId) return;
  if (!waiting) {
    await getDb()
      .delete(schema.botSessions)
      .where(and(eq(schema.botSessions.botName, HERO_AD_BOT), eq(schema.botSessions.chatId, numId)));
    return;
  }
  await getDb()
    .insert(schema.botSessions)
    .values({
      botName: HERO_AD_BOT,
      chatId: numId,
      step: "await_hero_ad",
      stateJson: { updatedAt: new Date().toISOString() },
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [schema.botSessions.botName, schema.botSessions.chatId],
      set: { step: "await_hero_ad", updatedAt: new Date() },
    });
}

async function getHeroItems(): Promise<HeroAdItem[]> {
  const rows = await getDb()
    .select({ stateJson: schema.botSessions.stateJson })
    .from(schema.botSessions)
    .where(and(eq(schema.botSessions.botName, HERO_AD_BOT), eq(schema.botSessions.chatId, HERO_AD_KEY)))
    .limit(1);
  const raw = (rows[0]?.stateJson ?? null) as {
    items?: HeroAdItem[];
    mediaId?: string;
    type?: "image" | "video";
    mimeType?: string;
    updatedAt?: string;
  } | null;
  if (!raw) return [];
  if (Array.isArray(raw.items)) return raw.items;
  if (raw.mediaId && (raw.type === "image" || raw.type === "video")) {
    return [
      {
        id: "legacy",
        mediaId: raw.mediaId,
        type: raw.type,
        mimeType: raw.mimeType || (raw.type === "video" ? "video/mp4" : "image/jpeg"),
        addedAt: raw.updatedAt || new Date().toISOString(),
      },
    ];
  }
  return [];
}

async function saveHeroItems(items: HeroAdItem[]) {
  if (!items.length) {
    await getDb()
      .delete(schema.botSessions)
      .where(and(eq(schema.botSessions.botName, HERO_AD_BOT), eq(schema.botSessions.chatId, HERO_AD_KEY)));
    return;
  }
  await getDb()
    .insert(schema.botSessions)
    .values({
      botName: HERO_AD_BOT,
      chatId: HERO_AD_KEY,
      step: "hero_ad",
      stateJson: { items, updatedAt: new Date().toISOString() },
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [schema.botSessions.botName, schema.botSessions.chatId],
      set: {
        step: "hero_ad",
        stateJson: { items, updatedAt: new Date().toISOString() },
        updatedAt: new Date(),
      },
    });
}

async function addHeroMedia(mediaId: string, type: "image" | "video", mimeType: string): Promise<number> {
  const items = await getHeroItems();
  const id = `ad_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
  const next: HeroAdItem[] = [
    ...items.slice(-9), // max 10 ads in carousel
    { id, mediaId, type, mimeType, addedAt: new Date().toISOString() },
  ];
  await saveHeroItems(next);
  return next.length;
}

async function removeHeroMediaById(id: string): Promise<number> {
  const items = await getHeroItems();
  const next = items.filter((it) => it.id !== id);
  await saveHeroItems(next);
  return next.length;
}

async function clearHeroMedia() {
  await saveHeroItems([]);
}

async function sendHeroAdDashboard(phone: string) {
  const items = await getHeroItems();
  const imgCount = items.filter((i) => i.type === "image").length;
  const vidCount = items.filter((i) => i.type === "video").length;
  const statusLine = items.length
    ? `الإعلانات النشطة الآن: *${items.length}* (${imgCount} صورة · ${vidCount} فيديو)`
    : "لا توجد إعلانات مضافة — الموقع يعرض *الصورة الافتراضية*.";
  await sendWhatsAppButtons(
    phone,
    `📢 *إدارة إعلانات الواجهة الرئيسية*\n\n` +
      `${statusLine}\n\n` +
      `اختر إجراءً بالأسفل:`,
    [
      { id: "wa_ad:add", title: "➕ إضافة صور/فيديو" },
      { id: "wa_ad:list", title: "🗑️ حذف إعلان" },
      { id: "wa_ad:done", title: "✓ إغلاق" },
    ],
    "🖼️ سلايدر إعلان الموقع",
    "FARM FREEZ · Private Admin Mode"
  );
}

/* ───────────── Admin-Only PDF Quotation Wizard (password-protected) ───────────── */

const quotePassword = () => (process.env.WHATSAPP_QUOTE_PASSWORD?.trim() || "pdf2026");

interface WaQuoteMixComp {
  productKey: string;
  itemEn: string;
  pct: number;
}

interface WaQuoteItem {
  itemEn: string;
  pack: VirtualPack;
  customMixPcts?: number[];
  customMixComponents?: WaQuoteMixComp[];
}

interface WaQuoteSession {
  customer: string;
  items: WaQuoteItem[];
  skipped: string[];
  editingItemIdx?: number;
}

const toEnglishDigits = (s: string) =>
  s.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));

/**
 * Parses a custom blend line such as:
 *   "بسلة جاف 60 و جزر 40 400 جرام"
 *   "بسلة جاف 60% + جزر 40%"
 *   "Dry Peas 60 + Carrots 40 1kg"
 * Returns null if the line doesn't look like a multi-ingredient percentage spec.
 */
function parseCustomMixComponents(
  rawLine: string,
  recs: Awaited<ReturnType<typeof getPublishedProducts>>,
  fallbackPack: VirtualPack = "1kg"
): { components: WaQuoteMixComp[]; pack: VirtualPack; total: number; missing: string[] } | null {
  const norm = toEnglishDigits(rawLine)
    .replace(/٪/g, "%")
    .trim();

  // Extract explicit trailing/embedded pack size first so "400 جرام" / "350 جرام" / "جوال" isn't confused with a percentage
  let pack: VirtualPack = fallbackPack;
  let cleaned = norm;
  if (PACK_20KG_RE.test(cleaned)) {
    pack = "20kg";
    cleaned = cleaned.replace(new RegExp(PACK_20KG_RE.source, "gi"), " ").trim();
  } else {
    const packRe = /(?:^|[\s,])((?:350|400)\s*(?:جم|جرام|غرام|غ|g|gm|gr)|2\.5\s*(?:كيلو|كجم|ك|kg)?|1\s*(?:كيلو|كجم|ك|kg))(?=$|[\s,])/i;
    const pm = cleaned.match(packRe);
    if (pm) {
      const pq = parseVirtualQuery(pm[1]);
      if (pq.pack) pack = pq.pack;
      cleaned = cleaned.replace(pm[0], " ").trim();
    }
  }

  // Must contain at least 2 "<text> <number>" pairs
  const pairRe = /([^\d+%+,،/\n]+?)\s+(\d+(?:\.\d+)?)\s*%?/g;
  const pairs: Array<{ name: string; pct: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = pairRe.exec(cleaned)) !== null) {
    const name = m[1]
      .replace(/^[\s+،,/|&\-–—]+/, "")
      .replace(/^(?:و|with|and|ب?ال?خلط[ةه]|ب?ـ?خلط[ةه]|ب?خليط|ميكس|mix)\s+/i, "")
      .replace(/[\s+،,/|&\-–—]+$/, "")
      .trim();
    const pct = Number(m[2]);
    if (name && Number.isFinite(pct) && pct > 0) {
      pairs.push({ name, pct });
    }
  }
  if (pairs.length < 2) return null;

  const components: WaQuoteMixComp[] = [];
  const missing: string[] = [];
  for (const pr of pairs) {
    const { chosen } = pickItem(findItems(pr.name, recs));
    if (!chosen) {
      missing.push(pr.name);
      continue;
    }
    const target = findBaseRecForVirtualPack(chosen.records, pack);
    if (!target) {
      missing.push(`${chosen.records[0].itemNameEn} (${pack})`);
      continue;
    }
    components.push({ productKey: target.productKey, itemEn: target.itemNameEn, pct: pr.pct });
  }
  const total = Math.round(pairs.reduce((s, p) => s + p.pct, 0) * 100) / 100;
  return { components, pack, total, missing };
}

function resolveMixInfo(
  item: WaQuoteItem,
  recs: Awaited<ReturnType<typeof getPublishedProducts>>
): Array<{ name: string; pct: number; productKey: string }> | null {
  if (item.customMixComponents?.length) {
    return item.customMixComponents.map((c) => ({
      name: c.itemEn,
      pct: c.pct,
      productKey: c.productKey,
    }));
  }
  const byKey = new Map(recs.map((r) => [r.productKey, r]));
  const lookupPack: PackCode = item.pack === "350g" ? "400g" : item.pack === "20kg" ? "1kg" : item.pack;
  const rec = recs.find(
    (r) => normalize(r.itemNameEn) === normalize(item.itemEn) && r.pack === lookupPack && r.isValid
  ) ?? recs.find((r) => normalize(r.itemNameEn) === normalize(item.itemEn) && r.isValid);
  if (!rec?.mixFormula?.length) return null;
  const hasCustom =
    Array.isArray(item.customMixPcts) && item.customMixPcts.length === rec.mixFormula.length;
  return rec.mixFormula.map((c, idx) => ({
    name: byKey.get(c.productKey)?.itemNameEn ?? c.productKey,
    pct: hasCustom ? item.customMixPcts![idx] : c.pct,
    productKey: c.productKey,
  }));
}

async function promptMixPercentages(to: string, sess: WaQuoteSession, itemIdx: number) {
  const recs = await getPublishedProducts();
  const item = sess.items[itemIdx];
  const mix = item ? resolveMixInfo(item, recs) : null;
  if (!item || !mix?.length) {
    await setWaQuoteSession(to, "delivery", { ...sess, editingItemIdx: undefined });
    await sendQuoteDeliveryDrawer(to, { ...sess, editingItemIdx: undefined });
    return;
  }
  await setWaQuoteSession(to, "mix_pct", { ...sess, editingItemIdx: itemIdx });
  const lines = mix.map((m, i) => `${i + 1}. ${m.name} — *${m.pct}%*`).join("\n");
  const example =
    mix.length === 2
      ? "50 50"
      : mix.length === 3
        ? "40 40 20"
        : mix.map(() => Math.round(100 / mix.length)).join(" ");
  await sendWhatsAppButtons(
    to,
    `🧪 *تعديل الخلطة:*\n${item.itemEn} (${PACK_LABEL[item.pack] ?? item.pack})\n\n` +
      `المكوّنات الحالية:\n${lines}\n\n` +
      `✍️ *أرسل النسب الجديدة فقط* (مجموعها *100%*):\n` +
      `_مثال:_ \`${example}\`\n\n` +
      `🔄 *أو غيّر الأصناف والنسب معاً:*\n` +
      `_مثال:_ \`بسلة جاف 60 و جزر 40\``,
    [
      { id: "wq:back_del", title: "↩ رجوع للتسليم" },
      { id: "wq:cancel", title: "✕ إلغاء" },
    ]
  );
}

async function getWaQuoteSession(phone: string): Promise<{ step: string; state: WaQuoteSession } | null> {
  const numId = toNumericId(phone);
  if (!numId) return null;
  const rows = await getDb()
    .select()
    .from(schema.botSessions)
    .where(and(eq(schema.botSessions.botName, "quote"), eq(schema.botSessions.chatId, numId)))
    .limit(1);
  if (!rows.length) return null;
  return { step: rows[0].step, state: rows[0].stateJson as unknown as WaQuoteSession };
}

async function setWaQuoteSession(phone: string, step: string, state: WaQuoteSession) {
  const numId = toNumericId(phone);
  if (!numId) return;
  await getDb()
    .insert(schema.botSessions)
    .values({
      botName: "quote",
      chatId: numId,
      step,
      stateJson: state as unknown as Record<string, unknown>,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [schema.botSessions.botName, schema.botSessions.chatId],
      set: { step, stateJson: state as unknown as Record<string, unknown>, updatedAt: new Date() },
    });
}

async function clearWaQuoteSession(phone: string) {
  const numId = toNumericId(phone);
  if (!numId) return;
  await getDb()
    .delete(schema.botSessions)
    .where(and(eq(schema.botSessions.botName, "quote"), eq(schema.botSessions.chatId, numId)));
}

async function sendQuoteDeliveryDrawer(to: string, merged: WaQuoteSession) {
  const recs = await getPublishedProducts();
  let hasMix = false;
  const summary = merged.items
    .map((i) => {
      const mix = resolveMixInfo(i, recs);
      if (mix?.length) {
        hasMix = true;
        const pctTag = mix.map((m) => `${m.name} ${m.pct}%`).join(" + ");
        const edited = i.customMixPcts?.length ? " _(معدّلة)_" : "";
        return `• ${i.itemEn} — ${PACK_LABEL[i.pack] ?? i.pack}\n   🧪 ${pctTag}${edited}`;
      }
      return `• ${i.itemEn} — ${PACK_LABEL[i.pack] ?? i.pack}`;
    })
    .join("\n");
  const warn = merged.skipped.length
    ? `\n\n⚠️ *لم يُضَف:*\n${merged.skipped.map((s) => `• ${s}`).join("\n")}`
    : "";
  const optionRows: Array<{ id: string; title: string; description: string }> = [];
  if (hasMix) {
    optionRows.push({
      id: "wq:mix",
      title: "🧪 تعديل نسب الخلطة",
      description: "تحديد نسبة كل صنف (بسلة وجزر / مشكل)",
    });
  }
  optionRows.push(
    { id: "wq:more", title: "➕ إضافة منتجات أخرى", description: "أضف أصناف إضافية لنفس العرض" },
    { id: "wq:cancel", title: "✕ إلغاء", description: "إلغاء عرض السعر الحالي" }
  );
  const mixHint = hasMix
    ? `\n\n💡 _لتعديل النسب: اكتبها مباشرة هنا (مثال: 60 40) أو اختر *تعديل نسب الخلطة* من القائمة._`
    : "";
  await sendWhatsAppList(
    to,
    `👤 *العميل:* ${merged.customer}\n\n${summary}${warn}${mixHint}\n\nاختر طريقة التسليم لإصدار ملف الـ PDF:`,
    "🚚 طريقة التسليم",
    [
      {
        title: "إصدار عرض السعر PDF",
        rows: [
          { id: "wq:del:FOB", title: "💎 FOB", description: "تسليم ميناء التصدير" },
          { id: "wq:del:EXW", title: "🏭 EX WORK", description: "تسليم أرض المصنع" },
          { id: "wq:del:CFR", title: "🚢 CFR (+$125)", description: "شامل النولون البحري" },
          { id: "wq:del:CIF", title: "🛡️ CIF (+$130)", description: "شامل النولون والتأمين" },
        ],
      },
      {
        title: "خيارات",
        rows: optionRows,
      },
    ],
    "📄 عرض سعر PDF جاهز",
    "FARM FREEZ · Private Admin Mode"
  );
}

/** Handles password trigger & multi-step PDF wizard exclusively for admin phones. Returns true if consumed. */
async function handleAdminQuoteFlow(to: string, text: string, prefix = ""): Promise<boolean> {
  const cleanPhone = to.replace(/\D/g, "");
  if (!waAdminPhones().includes(cleanPhone)) return false;

  const trimmed = text.trim();
  const pw = quotePassword();

  // Website Hero Ad trigger ("اعلان جديد") — admin phone ONLY
  if (HERO_AD_TRIGGER_RE.test(trimmed)) {
    await sendHeroAdDashboard(cleanPhone);
    return true;
  }

  if (trimmed === "wa_ad:add") {
    await setWaitingHeroAd(cleanPhone, true);
    await sendWhatsAppButtons(
      cleanPhone,
      `➕ *وضع رفع الإعلانات مفعّل!*\n\n` +
        `ابعت الآن *صورة* أو *فيديو* (أو أكثر من واحد ورا بعض) وهيضافوا فوراً في سلايدر الواجهة الرئيسية.\n` +
        `لما تخلص اضغط *✓ تم*.`,
      [
        { id: "wa_ad:done", title: "✓ تم الانتهاء" },
        { id: "wa_ad:list", title: "🗑️ حذف إعلان" },
      ]
    );
    return true;
  }

  if (trimmed === "wa_ad:list") {
    const items = await getHeroItems();
    if (!items.length) {
      await sendWhatsAppText(cleanPhone, "لا توجد إعلانات حالياً للحذف (الموقع يعرض الصورة الافتراضية).");
      return true;
    }
    const rows = items.slice(0, 8).map((it, idx) => ({
      id: `wa_ad:del:${it.id}`,
      title: `🗑️ إعلان #${idx + 1} (${it.type === "video" ? "فيديو" : "صورة"})`,
      description: `أُضيف: ${it.addedAt.slice(0, 16).replace("T", " ")}`,
    }));
    await sendWhatsAppList(
      cleanPhone,
      `اختر الإعلان الذي تريد حذفه فقط، أو احذف الكل للرجوع للصورة الافتراضية:`,
      "🗑️ اختر للحذف",
      [
        { title: "الإعلانات النشطة", rows },
        {
          title: "خيارات سريعة",
          rows: [
            { id: "wa_ad:reset", title: "↺ حذف الكل (الافتراضي)", description: "العودة لصورة البروكلي الأصلية" },
            { id: "wa_ad:done", title: "✓ إغلاق", description: "العودة للوضع العادي" },
          ],
        },
      ],
      "🗑️ إدارة وحذف الإعلانات"
    );
    return true;
  }

  if (trimmed.startsWith("wa_ad:del:")) {
    const targetId = trimmed.slice("wa_ad:del:".length);
    const remaining = await removeHeroMediaById(targetId);
    await sendWhatsAppButtons(
      cleanPhone,
      `✅ *تم حذف الإعلان بنجاح!*\nالمتبقي الآن: *${remaining}* إعلان.\nhttps://pricing-team-system.vercel.app/website/index.html`,
      [
        { id: "wa_ad:list", title: "🗑️ حذف آخر" },
        { id: "wa_ad:add", title: "➕ إضافة إعلان" },
        { id: "wa_ad:done", title: "✓ إغلاق" },
      ]
    );
    return true;
  }

  if (trimmed === "wa_ad:done" || trimmed === "wa_ad:cancel") {
    await setWaitingHeroAd(cleanPhone, false);
    const count = (await getHeroItems()).length;
    await sendWhatsAppText(
      cleanPhone,
      `✅ *تم الحفظ وإغلاق وضع الإعلانات.* (${count} إعلان نشط)\nhttps://pricing-team-system.vercel.app/website/index.html`
    );
    return true;
  }

  if (trimmed === "wa_ad:reset") {
    await Promise.all([clearHeroMedia(), setWaitingHeroAd(cleanPhone, false)]);
    await sendWhatsAppText(
      cleanPhone,
      "↺ *تم حذف جميع الإعلانات والرجوع للصورة الافتراضية!*\nhttps://pricing-team-system.vercel.app/website/index.html"
    );
    return true;
  }

  // Password trigger opens a fresh PDF quotation wizard
  if (trimmed === pw) {
    await setWaQuoteSession(cleanPhone, "customer", { customer: "", items: [], skipped: [] });
    await sendWhatsAppButtons(
      cleanPhone,
      `📄 *إنشاء قائمة أسعار جديدة (PDF)*\n\n` +
        `👤 *اكتب اسم العميل* (أو أرسل فويس):`,
      [{ id: "wq:cancel", title: "✕ إلغاء" }],
      "🔒 وضع الإدارة — PDF",
      "FARM FREEZ · Quotation Builder"
    );
    return true;
  }

  // Cancel / more / delivery buttons
  if (trimmed === "wq:cancel" || trimmed === "إلغاء" || trimmed.toLowerCase() === "cancel") {
    const sess = await getWaQuoteSession(cleanPhone);
    if (!sess) return false;
    await clearWaQuoteSession(cleanPhone);
    await sendWhatsAppText(cleanPhone, "تم إلغاء عرض السعر. ✅");
    return true;
  }

  if (trimmed === "wq:more") {
    const sess = await getWaQuoteSession(cleanPhone);
    if (!sess) return false;
    await setWaQuoteSession(cleanPhone, "products", sess.state);
    await sendWhatsAppButtons(
      cleanPhone,
      `👤 *العميل:* ${sess.state.customer}\n\n📦 *ابعت المنتجات الإضافية الآن* (كل منتج في سطر مع الوزن — نص أو فويس):`,
      [{ id: "wq:cancel", title: "✕ إلغاء" }]
    );
    return true;
  }

  if (trimmed === "wq:back_del") {
    const sess = await getWaQuoteSession(cleanPhone);
    if (!sess) return false;
    const nextState: WaQuoteSession = { ...sess.state, editingItemIdx: undefined };
    await setWaQuoteSession(cleanPhone, "delivery", nextState);
    await sendQuoteDeliveryDrawer(cleanPhone, nextState);
    return true;
  }

  if (trimmed === "wq:mix") {
    const sess = await getWaQuoteSession(cleanPhone);
    if (!sess) return false;
    const recs = await getPublishedProducts();
    const mixEntries = sess.state.items
      .map((item, idx) => ({ item, idx, mix: resolveMixInfo(item, recs) }))
      .filter((x) => x.mix && x.mix.length > 0);
    if (!mixEntries.length) {
      await sendQuoteDeliveryDrawer(cleanPhone, sess.state);
      return true;
    }
    if (mixEntries.length === 1) {
      await promptMixPercentages(cleanPhone, sess.state, mixEntries[0].idx);
      return true;
    }
    await sendWhatsAppList(
      cleanPhone,
      "🧪 *اختر الخلطة التي تريد تعديل نسب مكوناتها:*",
      "اختيار الخلطة",
      [
        {
          title: "أصناف الخلطات في العرض",
          rows: mixEntries.slice(0, 10).map((x) => ({
            id: `wq:mix_pick:${x.idx}`,
            title: `${x.item.itemEn}`.slice(0, 24),
            description: x.mix!.map((m) => `${m.name} ${m.pct}%`).join(" + ").slice(0, 72),
          })),
        },
      ],
      "🧪 تعديل نسب الخلطات",
      "FARM FREEZ · Private Admin Mode"
    );
    return true;
  }

  const mixPickMatch = trimmed.match(/^wq:mix_pick:(\d+)$/);
  if (mixPickMatch) {
    const sess = await getWaQuoteSession(cleanPhone);
    if (!sess) return false;
    await promptMixPercentages(cleanPhone, sess.state, Number(mixPickMatch[1]));
    return true;
  }

  const delMatch = trimmed.match(/^wq:del:(FOB|EXW|CFR|CIF)$/);
  if (delMatch) {
    const delivery = delMatch[1] as DeliveryTerm;
    const sess = await getWaQuoteSession(cleanPhone);
    if (!sess || !sess.state.items.length) {
      await sendWhatsAppText(cleanPhone, "لا توجد منتجات حالية. أرسل كلمة السر للبدء من جديد.");
      return true;
    }
    try {
      await sendWhatsAppText(cleanPhone, "⏳ جاري تجهيز وإرسال ملف الـ PDF...");
      const [ctrl, recs] = await Promise.all([getControl(), getPublishedProducts()]);
      const byKey = new Map(recs.map((r) => [r.productKey, r]));
      const rows: QuotePdfRow[] = [];

      for (const item of sess.state.items) {
        if (item.customMixComponents?.length) {
          const mixItems = item.customMixComponents
            .map((c) => {
              const ing = byKey.get(c.productKey);
              const ip = resolveVirtualPriceUsd(ing, item.pack, delivery, ctrl);
              return ing && ip !== null ? { name: c.itemEn, pct: c.pct, priceUsdTon: ip } : null;
            })
            .filter((x): x is NonNullable<typeof x> => x !== null);
          if (!mixItems.length) continue;
          const weighted = mixItems.reduce((s, m) => s + (m.priceUsdTon * m.pct) / 100, 0);
          rows.push({
            name: item.itemEn,
            pack: item.pack === "20kg" ? ("20kg Sack" as PackCode) : (item.pack as PackCode),
            priceUsdTon: Math.round(weighted * 100) / 100,
            mixItems,
          });
          continue;
        }
        const itemRecords = recs.filter((r) => normalize(r.itemNameEn) === normalize(item.itemEn) && r.isValid);
        const rec = findBaseRecForVirtualPack(itemRecords, item.pack);
        if (!rec) continue;
        let price = resolveVirtualPriceUsd(rec, item.pack, delivery, ctrl);
        if (price === null) continue;

        let mixItems: QuotePdfRow["mixItems"];
        if (rec.mixFormula?.length) {
          const hasCustom =
            Array.isArray(item.customMixPcts) && item.customMixPcts.length === rec.mixFormula.length;
          mixItems = rec.mixFormula
            .map((c, idx) => {
              const ing = byKey.get(c.productKey);
              const ip = resolveVirtualPriceUsd(ing, item.pack, delivery, ctrl);
              const pct = hasCustom ? item.customMixPcts![idx] : c.pct;
              return ing && ip !== null ? { name: ing.itemNameEn, pct, priceUsdTon: ip } : null;
            })
            .filter((x): x is NonNullable<typeof x> => x !== null);
          if (hasCustom && mixItems.length === rec.mixFormula.length) {
            const weighted = mixItems.reduce((s, m) => s + (m.priceUsdTon * m.pct) / 100, 0);
            if (weighted > 0) price = Math.round(weighted * 100) / 100;
          }
        }
        rows.push({
          name: rec.itemNameEn,
          pack: item.pack === "20kg" ? ("20kg Sack" as PackCode) : (item.pack as PackCode),
          priceUsdTon: price,
          mixItems,
        });
      }

      if (!rows.length) {
        await clearWaQuoteSession(cleanPhone);
        await sendWhatsAppText(cleanPhone, "❌ لا توجد أصناف مسعّرة لإصدار العرض.");
        return true;
      }

      const pdfBuffer = await generateQuotationPdfBuffer({
        customer: sess.state.customer,
        delivery,
        rows,
      });
      const safeName =
        sess.state.customer.replace(/[^A-Za-z0-9_\-\u0600-\u06ff]+/g, "_").slice(0, 40) || "customer";
      const deliveryLabel = delivery === "EXW" ? "EX WORK" : delivery;
      const sent = await sendWhatsAppDocument(
        cleanPhone,
        pdfBuffer,
        `Quotation_${safeName}.pdf`,
        `📄 عرض سعر ${deliveryLabel} — العميل: ${sess.state.customer} (${rows.length} صنف)`
      );
      await Promise.all([
        clearWaQuoteSession(cleanPhone),
        getDb().insert(schema.quotations).values({
          quoteCode: `Q-WA-${Date.now()}`,
          customerName: sess.state.customer,
          delivery,
          itemsJson: rows,
          totalUsd: rows.reduce((s, r) => s + r.priceUsdTon, 0),
          versionCode: ctrl.currentVersion,
          createdBy: `WA:+${cleanPhone}`,
        }),
      ]);
      if (!sent) {
        await sendWhatsAppText(cleanPhone, "⚠️ تعذّر رفع ملف PDF إلى واتساب حالياً.");
      }
    } catch (err) {
      console.error("[wa-quote-pdf] error:", err);
      await sendWhatsAppText(cleanPhone, "❌ حدث خطأ أثناء إنشاء ملف PDF.");
    }
    return true;
  }

  // Active multi-step wizard text / voice input
  const sess = await getWaQuoteSession(cleanPhone);
  if (!sess) return false;

  if (sess.step === "customer") {
    const customer = trimmed.replace(/^(?:العميل|عميل|شركة|customer)\s*[:\-]?\s*/i, "").trim() || trimmed;
    await setWaQuoteSession(cleanPhone, "products", { ...sess.state, customer });
    await sendWhatsAppButtons(
      cleanPhone,
      `${prefix}👤 *العميل:* ${customer}\n\n` +
        `📦 *ابعت المنتجات الآن* (كل منتج في سطر مع الوزن — نص أو فويس):\n` +
        `_مثال:_\nبروكلي 400 جرام\nفراولة درجة 1 1 كيلو`,
      [{ id: "wq:cancel", title: "✕ إلغاء" }]
    );
    return true;
  }

  if (sess.step === "products") {
    const recs = await getPublishedProducts();
    const added: WaQuoteItem[] = [];
    const skipped: string[] = [];

    // AI Smart Buyer Inquiry Reader: if admin pastes a real buyer paragraph inside pdf2026
    if (looksLikeNaturalInquiry(trimmed)) {
      const uniqueCatalog = Array.from(
        new Map(
          recs
            .filter((r) => r.isValid)
            .map((r) => [r.itemNameEn.toLowerCase(), { itemNameEn: r.itemNameEn, itemNameAr: r.itemNameAr }])
        ).values()
      );
      const analyzed = await analyzeInquiryWithGemini(trimmed, uniqueCatalog);
      if (analyzed?.items.length) {
        const pack: VirtualPack = analyzed.pack ?? "1kg";
        const seen = new Set<string>();
        for (const it of analyzed.items) {
          if (!it.matchedEn) {
            skipped.push(`${it.requested}: غير متوفر حالياً`);
            continue;
          }
          const key = it.matchedEn.toLowerCase();
          if (seen.has(key)) continue;
          seen.add(key);
          const itemRecs = recs.filter((r) => normalize(r.itemNameEn) === normalize(it.matchedEn!) && r.isValid);
          const target = findBaseRecForVirtualPack(itemRecs, pack);
          if (!target) {
            skipped.push(`${it.matchedEn} (${pack}): غير متاح`);
            continue;
          }
          added.push({ itemEn: target.itemNameEn, pack });
        }
        if (added.length) {
          const merged: WaQuoteSession = {
            customer: sess.state.customer,
            items: [...sess.state.items, ...added],
            skipped: [...sess.state.skipped, ...skipped],
          };
          await setWaQuoteSession(cleanPhone, "delivery", merged);
          await sendQuoteDeliveryDrawer(cleanPhone, merged);
          return true;
        }
      }
    }

    for (const ln of trimmed.split(/[\n\r|،,;]+/).map((s) => s.trim()).filter(Boolean)) {
      // Support inline custom blends like: "بسلة جاف 60 و جزر 40 400 جرام"
      const customMix = parseCustomMixComponents(ln, recs, "1kg");
      if (customMix) {
        if (customMix.missing.length) {
          skipped.push(`${ln}: غير موجود (${customMix.missing.join("، ")})`);
          continue;
        }
        if (Math.abs(customMix.total - 100) > 0.1) {
          skipped.push(`${ln}: مجموع النسب ${customMix.total}% (لازم 100%)`);
          continue;
        }
        const label = customMix.components.map((c) => c.itemEn).join(" & ");
        added.push({
          itemEn: `Custom Mix (${label})`,
          pack: customMix.pack,
          customMixComponents: customMix.components,
        });
        continue;
      }

      const q = parseVirtualQuery(ln);
      if (!q.itemText) continue;
      const { chosen } = pickItem(findItems(q.itemText, recs));
      if (!chosen) {
        skipped.push(`${ln}: غير موجود`);
        continue;
      }
      const pack: VirtualPack = q.pack ?? "1kg";
      const target = findBaseRecForVirtualPack(chosen.records, pack);
      if (!target || !target.isValid) {
        skipped.push(`${chosen.records[0].itemNameEn} (${pack}): غير متاح`);
        continue;
      }
      added.push({ itemEn: target.itemNameEn, pack });
    }

    if (!added.length) {
      await sendWhatsAppButtons(
        cleanPhone,
        `${prefix}❓ لم أتعرف على أي منتج متاح. اكتب أو سجّل كل صنف مع الوزن.`,
        [{ id: "wq:cancel", title: "✕ إلغاء" }]
      );
      return true;
    }

    const merged: WaQuoteSession = {
      customer: sess.state.customer,
      items: [...sess.state.items, ...added],
      skipped: [...sess.state.skipped, ...skipped],
    };
    await setWaQuoteSession(cleanPhone, "delivery", merged);
    await sendQuoteDeliveryDrawer(cleanPhone, merged);
    return true;
  }

  if (sess.step === "delivery") {
    const recs = await getPublishedProducts();
    const mixEntries = sess.state.items
      .map((item, idx) => ({ item, idx, mix: resolveMixInfo(item, recs) }))
      .filter((x) => x.mix && x.mix.length > 0);

    // Typed Arabic/English trigger to edit mix ratios (e.g. "تعديل نسبة خلطة", "تعديل نسب الخلطة", "mix")
    const isMixTrigger = /^(?:تعديل\s*(?:نسب[ةه]?\s*)?(?:ال)?خلط[ةه]?|تعديل\s*النسب|نسب[ةه]?\s*(?:ال)?خلط[ةه]?|mix|blend)$/i.test(trimmed);
    if (isMixTrigger && mixEntries.length) {
      if (mixEntries.length === 1) {
        await promptMixPercentages(cleanPhone, sess.state, mixEntries[0].idx);
        return true;
      }
      await sendWhatsAppList(
        cleanPhone,
        "🧪 *اختر الخلطة التي تريد تعديل نسب مكوناتها:*",
        "اختيار الخلطة",
        [
          {
            title: "أصناف الخلطات في العرض",
            rows: mixEntries.slice(0, 10).map((x) => ({
              id: `wq:mix_pick:${x.idx}`,
              title: `${x.item.itemEn}`.slice(0, 24),
              description: x.mix!.map((m) => `${m.name} ${m.pct}%`).join(" + ").slice(0, 72),
            })),
          },
        ],
        "🧪 تعديل نسب الخلطات",
        "FARM FREEZ · Private Admin Mode"
      );
      return true;
    }

    // Support swapping actual blend ingredients directly (e.g. "بسلة جاف 60 و جزر 40 400 جرام")
    if (mixEntries.length === 1) {
      const targetEntry = mixEntries[0];
      const customMix = parseCustomMixComponents(trimmed, recs, targetEntry.item.pack);
      if (customMix) {
        if (customMix.missing.length) {
          await sendWhatsAppButtons(
            cleanPhone,
            `${prefix}⚠️ لم أجد الأصناف التالية بالوزن المطلوب: *${customMix.missing.join("، ")}*`,
            [
              { id: "wq:back_del", title: "↩ رجوع للتسليم" },
              { id: "wq:cancel", title: "✕ إلغاء" },
            ]
          );
          return true;
        }
        if (Math.abs(customMix.total - 100) > 0.1) {
          await sendWhatsAppButtons(
            cleanPhone,
            `${prefix}⚠️ مجموع النسب حالياً *${customMix.total}%* — لازم يكون *100%* بالضبط.`,
            [
              { id: "wq:back_del", title: "↩ رجوع للتسليم" },
              { id: "wq:cancel", title: "✕ إلغاء" },
            ]
          );
          return true;
        }
        const label = customMix.components.map((c) => c.itemEn).join(" & ");
        const updatedItems = sess.state.items.map((it, i) =>
          i === targetEntry.idx
            ? {
                itemEn: `Custom Mix (${label})`,
                pack: customMix.pack,
                customMixComponents: customMix.components,
              }
            : it
        );
        const nextState: WaQuoteSession = {
          ...sess.state,
          items: updatedItems,
          editingItemIdx: undefined,
        };
        await setWaQuoteSession(cleanPhone, "delivery", nextState);
        await sendWhatsAppText(
          cleanPhone,
          `✅ *تم تحديث أصناف ونسب الخلطة (${PACK_LABEL[customMix.pack] ?? customMix.pack}):*\n` +
            customMix.components.map((c) => `• ${c.itemEn}: *${c.pct}%*`).join("\n")
        );
        await sendQuoteDeliveryDrawer(cleanPhone, nextState);
        return true;
      }
    }

    // Direct numeric percentage input while in delivery step (e.g. "60 40", "50/50", "40-30-30", "٦٠ ٤٠")
    const looksLikePcts = /^[\d٠-٩\s.,/+\-%–—]+$/.test(trimmed);
    if (looksLikePcts && mixEntries.length === 1) {
      const targetEntry = mixEntries[0];
      const mix = targetEntry.mix!;
      const nums = toEnglishDigits(trimmed)
        .match(/\d+(?:\.\d+)?/g)
        ?.map(Number) ?? [];
      if (nums.length === mix.length) {
        const total = nums.reduce((s, n) => s + n, 0);
        if (nums.every((n) => n >= 0) && Math.abs(total - 100) <= 0.1) {
          const updatedItems = sess.state.items.map((it, i) =>
            i === targetEntry.idx ? { ...it, customMixPcts: nums } : it
          );
          const nextState: WaQuoteSession = {
            ...sess.state,
            items: updatedItems,
            editingItemIdx: undefined,
          };
          await setWaQuoteSession(cleanPhone, "delivery", nextState);
          await sendWhatsAppText(
            cleanPhone,
            `✅ *تم تحديث نسب ${targetEntry.item.itemEn}:*\n` +
              mix.map((m, i) => `• ${m.name}: *${nums[i]}%*`).join("\n") +
              `\n\nسيتم حساب سعر الطن وجدول الخلطة في الـ PDF بهذه النسب.`
          );
          await sendQuoteDeliveryDrawer(cleanPhone, nextState);
          return true;
        }
        await sendWhatsAppButtons(
          cleanPhone,
          `${prefix}⚠️ مجموع النسب حالياً *${Math.round(total * 100) / 100}%* — لازم يكون المجموع *100%* بالضبط.\nحاول مرة أخرى:`,
          [
            { id: "wq:back_del", title: "↩ رجوع للتسليم" },
            { id: "wq:cancel", title: "✕ إلغاء" },
          ]
        );
        return true;
      }
      if (nums.length >= 2) {
        await promptMixPercentages(cleanPhone, sess.state, targetEntry.idx);
        return true;
      }
    }
  }

  if (sess.step === "mix_pct") {
    const idx = sess.state.editingItemIdx;
    const recs = await getPublishedProducts();
    const item = idx !== undefined ? sess.state.items[idx] : undefined;
    const mix = item ? resolveMixInfo(item, recs) : null;
    if (idx === undefined || !item || !mix?.length) {
      const nextState: WaQuoteSession = { ...sess.state, editingItemIdx: undefined };
      await setWaQuoteSession(cleanPhone, "delivery", nextState);
      await sendQuoteDeliveryDrawer(cleanPhone, nextState);
      return true;
    }

    // Allow swapping actual ingredient products & percentages together
    const customMix = parseCustomMixComponents(trimmed, recs, item.pack);
    if (customMix) {
      if (customMix.missing.length) {
        await sendWhatsAppButtons(
          cleanPhone,
          `${prefix}⚠️ لم أجد الأصناف التالية بالوزن المطلوب: *${customMix.missing.join("، ")}*`,
          [
            { id: "wq:back_del", title: "↩ رجوع للتسليم" },
            { id: "wq:cancel", title: "✕ إلغاء" },
          ]
        );
        return true;
      }
      if (Math.abs(customMix.total - 100) > 0.1) {
        await sendWhatsAppButtons(
          cleanPhone,
          `${prefix}⚠️ مجموع النسب حالياً *${customMix.total}%* — لازم يكون *100%* بالضبط.`,
          [
            { id: "wq:back_del", title: "↩ رجوع للتسليم" },
            { id: "wq:cancel", title: "✕ إلغاء" },
          ]
        );
        return true;
      }
      const label = customMix.components.map((c) => c.itemEn).join(" & ");
      const updatedItems = sess.state.items.map((it, i) =>
        i === idx
          ? {
              itemEn: `Custom Mix (${label})`,
              pack: customMix.pack,
              customMixComponents: customMix.components,
            }
          : it
      );
      const nextState: WaQuoteSession = {
        ...sess.state,
        items: updatedItems,
        editingItemIdx: undefined,
      };
      await setWaQuoteSession(cleanPhone, "delivery", nextState);
      await sendWhatsAppText(
        cleanPhone,
        `✅ *تم تحديث أصناف ونسب الخلطة (${PACK_LABEL[customMix.pack] ?? customMix.pack}):*\n` +
          customMix.components.map((c) => `• ${c.itemEn}: *${c.pct}%*`).join("\n")
      );
      await sendQuoteDeliveryDrawer(cleanPhone, nextState);
      return true;
    }

    const nums = toEnglishDigits(trimmed)
      .match(/\d+(?:\.\d+)?/g)
      ?.map(Number) ?? [];

    if (nums.length !== mix.length) {
      await sendWhatsAppButtons(
        cleanPhone,
        `${prefix}⚠️ يجب إدخال *${mix.length} أرقام* بالترتيب التالي:\n` +
          mix.map((m, i) => `${i + 1}. ${m.name}`).join("\n") +
          `\n\n_مثال:_ \`${mix.length === 2 ? "60 40" : mix.length === 3 ? "50 30 20" : "25 25 25 25"}\``,
        [
          { id: "wq:back_del", title: "↩ رجوع للتسليم" },
          { id: "wq:cancel", title: "✕ إلغاء" },
        ]
      );
      return true;
    }

    const total = nums.reduce((s, n) => s + n, 0);
    if (nums.some((n) => n < 0) || Math.abs(total - 100) > 0.1) {
      await sendWhatsAppButtons(
        cleanPhone,
        `${prefix}⚠️ مجموع النسب حالياً *${Math.round(total * 100) / 100}%* — لازم يكون المجموع *100%* بالضبط.\nحاول مرة أخرى:`,
        [
          { id: "wq:back_del", title: "↩ رجوع للتسليم" },
          { id: "wq:cancel", title: "✕ إلغاء" },
        ]
      );
      return true;
    }

    const updatedItems = sess.state.items.map((it, i) =>
      i === idx ? { ...it, customMixPcts: nums } : it
    );
    const nextState: WaQuoteSession = {
      ...sess.state,
      items: updatedItems,
      editingItemIdx: undefined,
    };
    await setWaQuoteSession(cleanPhone, "delivery", nextState);
    await sendWhatsAppText(
      cleanPhone,
      `✅ *تم تحديث نسب ${item.itemEn}:*\n` +
        mix.map((m, i) => `• ${m.name}: *${nums[i]}%*`).join("\n") +
        `\n\nسيتم حساب سعر الطن وجدول الخلطة في الـ PDF بهذه النسب.`
    );
    await sendQuoteDeliveryDrawer(cleanPhone, nextState);
    return true;
  }

  return false;
}

async function checkOrRequestAccess(phone: string, profileName: string): Promise<boolean> {
  const admins = waAdminPhones();
  const cleanPhone = phone.replace(/\D/g, "");
  if (admins.includes(cleanPhone)) return true;

  const numId = toNumericId(cleanPhone);
  if (!numId) return false;

  const db = getDb();
  const existing = await db
    .select({ accessStatus: schema.usersRoles.accessStatus })
    .from(schema.usersRoles)
    .where(eq(schema.usersRoles.chatId, numId))
    .limit(1);

  if (existing.length > 0) {
    const st = existing[0].accessStatus;
    if (st === "approved") return true;
    if (st === "rejected") {
      await sendWhatsAppText(
        cleanPhone,
        "⛔ عذراً، غير مصرّح لك باستخدام هذا البوت حالياً."
      );
      return false;
    }
    // Still pending
    await sendWhatsAppText(
      cleanPhone,
      "⏳ *طلب انضمامك قيد المراجعة*\nسيصلك إشعار على واتساب فور موافقة الإدارة."
    );
    return false;
  }

  // First time: insert as pending & notify WhatsApp admins with Approve / Reject buttons
  await db
    .insert(schema.usersRoles)
    .values({
      chatId: numId,
      fullName: profileName || `WA +${cleanPhone}`,
      username: `wa:+${cleanPhone}`,
      role: "staff",
      accessStatus: "pending",
    })
    .onConflictDoNothing();

  await sendWhatsAppText(
    cleanPhone,
    "🔒 *FARM FREEZ — بوابة العملاء الخاصة*\n\n" +
      "تم استلام طلب انضمامك بنجاح ✅\n" +
      "سيتم تفعيل حسابك فور موافقة الإدارة وسنبلغك مباشرةً."
  );

  for (const adminPhone of admins) {
    await sendWhatsAppButtons(
      adminPhone,
      `📩 *طلب انضمام جديد على واتساب*\n\n` +
        `👤 الاسم: *${profileName || "غير معروف"}*\n` +
        `📱 الرقم: *+${cleanPhone}*\n\n` +
        `هل تريد الموافقة على دخوله لبوت الأسعار؟`,
      [
        { id: `wa_approve:${cleanPhone}`, title: "✅ موافقة" },
        { id: `wa_reject:${cleanPhone}`, title: "❌ رفض" },
      ],
      "🔒 طلب صلاحية جديد"
    );
  }
  return false;
}

async function handleAdminDecision(adminPhone: string, action: "approve" | "reject", targetPhone: string) {
  const admins = waAdminPhones();
  const cleanAdmin = adminPhone.replace(/\D/g, "");
  if (!admins.includes(cleanAdmin)) {
    await sendWhatsAppText(cleanAdmin, "⛔ هذا الإجراء للمدير فقط.");
    return;
  }
  const cleanTarget = targetPhone.replace(/\D/g, "");
  const numId = toNumericId(cleanTarget);
  if (!numId) return;

  const db = getDb();
  const newStatus = action === "approve" ? "approved" : "rejected";
  await db
    .update(schema.usersRoles)
    .set({ accessStatus: newStatus, updatedAt: new Date() })
    .where(eq(schema.usersRoles.chatId, numId));

  if (action === "approve") {
    await sendWhatsAppText(cleanAdmin, `✅ تمت الموافقة على دخول *+${cleanTarget}* بنجاح.`);
    await sendWhatsAppText(
      cleanTarget,
      "🎉 *تم قبول طلب انضمامك إلى FARM FREEZ!*\nيمكنك الآن تصفّح الأسعار في أي وقت."
    );
    await sendHome(cleanTarget);
  } else {
    await sendWhatsAppText(cleanAdmin, `❌ تم رفض طلب *+${cleanTarget}*.`);
    await sendWhatsAppText(
      cleanTarget,
      "عذراً، لم يتم قبول طلب الانضمام في الوقت الحالي."
    );
  }
}

function termPrice(r: ProductRecord, term: DeliveryTerm): number | null {
  if (!r.isValid) return null;
  if (term === "EXW") return r.exwM2;
  if (term === "CFR") return r.cfrM2 ?? (r.fobM2 !== null ? r.fobM2 + PRICING_CONFIG.incoterms.cfrFeeUsd : null);
  if (term === "CIF") return r.cifM2 ?? (r.fobM2 !== null ? r.fobM2 + PRICING_CONFIG.incoterms.cifFeeUsd : null);
  return r.fobM2;
}

/** Executive WhatsApp product card (15% export prices ONLY — zero cost/margin/market/FX). */
function formatProductCard(
  records: ProductRecord[],
  pack: string | null,
  delivery: DeliveryTerm | null
): string {
  const sorted = [...records].sort((a, b) => (PACK_ORDER[a.pack] ?? 9) - (PACK_ORDER[b.pack] ?? 9));
  const target = pack ? sorted.filter((r) => r.pack === pack) : sorted;
  if (!target.length) return "⚠️ الوزن المطلوب غير متاح حالياً.";

  const r0 = target[0];
  const em = emojiFor(r0.itemNameEn);
  const ar = cleanItemAr(r0.itemNameAr);
  const head =
    ar && ar.toLowerCase() !== r0.itemNameEn.toLowerCase()
      ? `${em} *${ar}*\n_${r0.itemNameEn}_`
      : `${em} *${r0.itemNameEn}*`;

  const blocks = target.map((r) => {
    const pl = PACK_LABEL[r.pack] ?? r.pack;
    if (!r.isValid) return `📦 *${pl}*\nغير متاح حالياً`;
    if (delivery) {
      const lbl = delivery === "EXW" ? "EX WORK" : delivery;
      return `📦 *${pl}*\n\`\`\`\u200E${lbl.padEnd(7)} $${fmtNum(termPrice(r, delivery)).padStart(9)}\`\`\``;
    }
    const f = `$${fmtNum(termPrice(r, "FOB"), 0)}`.padStart(6);
    const e = `$${fmtNum(termPrice(r, "EXW"), 0)}`.padStart(6);
    const r1 = `$${fmtNum(termPrice(r, "CFR"), 0)}`.padStart(6);
    const c1 = `$${fmtNum(termPrice(r, "CIF"), 0)}`.padStart(6);
    return (
      `📦 *${pl}*\n` +
      `\`\`\`\u200EFOB ${f} │ EXW ${e}\n` +
      `\u200ECFR ${r1} │ CIF ${c1}\`\`\``
    );
  });

  return `${head}\n━━━━━━━━━━━━━━━━\n${blocks.join("\n\n")}\n━━━━━━━━━━━━━━━━\n_الأسعار بالدولار للطن · تصدير مباشر_`;
}

async function sendHome(to: string) {
  const [ctrl, recs] = await Promise.all([getControl(), getPublishedProducts()]);
  const count = groupCatalog(recs).length;
  await sendWhatsAppButtons(
    to,
    `\u200Fالشركة العربية للدواجن والتبريد والتعبئة\n` +
      `━━━━━━━━━━━━━━━━\n` +
      `\u200F📦 المنتجات المتاحة: *${count} صنف*\n` +
      `\u200F⚖️ العبوات: 400g · 1kg · 2.5kg · 10kg\n` +
      `\u200F🚢 التسليم: FOB · EXW · CFR · CIF\n` +
      `\u200F🕒 آخر تحديث: *${ctrl.currentVersion}*\n` +
      `━━━━━━━━━━━━━━━━\n` +
      `\u200Fاختر قسماً، أو اكتب / أرسل فويس:\n` +
      `\u200F_مثال: بروكلي 2.5 كيلو_`,
    [
      { id: "cat:vegetables:0", title: "🥦 الخضروات" },
      { id: "cat:fruits:0", title: "🍓 الفواكه" },
      { id: "menu:cats", title: "📋 كل الأقسام" },
    ],
    "FARM FREEZ · Export Price Desk",
    "الأسعار بالدولار للطن · Arabian Company"
  );
}

async function sendCategoryPicker(to: string) {
  const recs = await getPublishedProducts();
  const catalog = groupCatalog(recs);
  const vegCount = catalog.filter((i) => i.category === "vegetables").length;
  const frtCount = catalog.filter((i) => i.category === "fruits").length;
  const spcCount = catalog.filter((i) => i.category === "specialty").length;

  await sendWhatsAppList(
    to,
    "اختر القسم الذي تريد تصفّحه، أو اكتب اسم أي منتج والوزن مباشرة:",
    "📂 فتح الأقسام",
    [
      {
        title: "أقسام FARM FREEZ",
        rows: [
          { id: "cat:vegetables:0", title: "🥦 الخضروات", description: `${vegCount} منتج متاح` },
          { id: "cat:fruits:0", title: "🍓 الفواكه", description: `${frtCount} منتج متاح` },
          { id: "cat:specialty:0", title: "🧆 مأكولات شرقية", description: `${spcCount} منتج متاح` },
          { id: "cat:all:0", title: "◈ كل المنتجات", description: `${catalog.length} منتج (عرض الكل)` },
        ],
      },
      {
        title: "مساعدة سريعة",
        rows: [
          { id: "menu:help", title: "❓ طريقة الاستخدام", description: "أمثلة البحث النصي والصوتي" },
          { id: "menu:home", title: "🏠 القائمة الرئيسية", description: "العودة للشاشة الأولى" },
        ],
      },
    ],
    "📋 أقسام المنتجات",
    "FARM FREEZ · Export Prices"
  );
}

async function sendCategoryList(to: string, cat: string, page: number) {
  const recs = await getPublishedProducts();
  const all = groupCatalog(recs);
  const list = cat === "all" ? all : all.filter((i) => i.category === cat);
  const totalPages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  const safePage = Math.max(0, Math.min(page, totalPages - 1));
  const chunk = list.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  const titles: Record<string, string> = {
    vegetables: "🥦 الخضروات",
    fruits: "🍓 الفواكه",
    specialty: "🧆 مأكولات شرقية",
    all: "◈ كل المنتجات",
  };

  const productRows = chunk.map((it) => {
    const sample =
      recs.find((r) => r.itemNameEn.toLowerCase() === it.en.toLowerCase() && r.pack === "1kg" && r.isValid) ??
      recs.find((r) => r.itemNameEn.toLowerCase() === it.en.toLowerCase() && r.isValid);
    const desc = sample
      ? `${it.en} · FOB $${fmtNum(sample.fobM2, 0)} | EXW $${fmtNum(sample.exwM2, 0)}`
      : it.en;
    return {
      id: `p:${pidOf(it.key)}:all:both`,
      title: `${it.emoji} ${it.ar}`.slice(0, 24),
      description: desc.slice(0, 72),
    };
  });

  const navRows: Array<{ id: string; title: string; description?: string }> = [];
  if (safePage + 1 < totalPages) {
    navRows.push({
      id: `cat:${cat}:${safePage + 1}`,
      title: "➡️ الصفحة التالية",
      description: `صفحة ${safePage + 2} من ${totalPages}`,
    });
  }
  if (safePage > 0) {
    navRows.push({
      id: `cat:${cat}:${safePage - 1}`,
      title: "⬅️ الصفحة السابقة",
      description: `صفحة ${safePage} من ${totalPages}`,
    });
  }
  navRows.push({ id: "menu:home", title: "🏠 الرئيسية", description: "العودة للقائمة الأولى" });

  await sendWhatsAppList(
    to,
    `اختر أي منتج لعرض أسعاره الكاملة (*FOB · EXW · CFR · CIF*)\nصفحة *${safePage + 1}* من *${totalPages}* · إجمالي *${list.length}* منتج`,
    "📦 اختر منتجاً",
    [
      { title: titles[cat] ?? "المنتجات", rows: productRows },
      { title: "التنقل", rows: navRows },
    ],
    titles[cat] ?? "📋 المنتجات",
    "USD / طن · تصدير مباشر"
  );
}

async function sendProductCard(
  to: string,
  records: ProductRecord[],
  pid: string,
  pack: string | null,
  delivery: DeliveryTerm | null,
  prefix = "",
  withImage = true
) {
  if (withImage && records.length > 0) {
    const imgUrl = productImageUrl(records[0].itemNameEn);
    if (imgUrl) {
      const ar = cleanItemAr(records[0].itemNameAr);
      const caption = ar ? `${emojiFor(records[0].itemNameEn)} *${ar}* — _${records[0].itemNameEn}_` : records[0].itemNameEn;
      await sendWhatsAppImage(to, imgUrl, caption).catch(() => {});
    }
  }
  const card = `${prefix}${formatProductCard(records, pack, delivery)}`;
  const pk = pack ?? "all";
  const buttons =
    delivery === "FOB" || delivery === "EXW"
      ? [
          { id: `p:${pid}:${pk}:both`, title: "📊 كل الأسعار" },
          { id: `p:${pid}:${pk}:CIF`, title: "🛡️ CIF" },
          { id: "menu:cats", title: "📋 الأقسام" },
        ]
      : delivery === "CFR" || delivery === "CIF"
        ? [
            { id: `p:${pid}:${pk}:both`, title: "📊 كل الأسعار" },
            { id: `p:${pid}:${pk}:FOB`, title: "💎 FOB" },
            { id: "menu:cats", title: "📋 الأقسام" },
          ]
        : [
            { id: `p:${pid}:${pk}:FOB`, title: "💎 FOB" },
            { id: `p:${pid}:${pk}:CIF`, title: "🛡️ CIF" },
            { id: "menu:cats", title: "📋 الأقسام" },
          ];
  await sendWhatsAppButtons(to, card, buttons, undefined, "FARM FREEZ · Arabian Company");
}

async function handleIncoming(to: string, rawText: string, prefix = "", profileName = "") {
  const text = rawText.trim();
  if (!text) return;

  // Admin approve / reject button handlers (checked before access gate)
  const approveMatch = text.match(/^wa_approve:(\d+)$/);
  if (approveMatch) {
    await handleAdminDecision(to, "approve", approveMatch[1]);
    return;
  }
  const rejectMatch = text.match(/^wa_reject:(\d+)$/);
  if (rejectMatch) {
    await handleAdminDecision(to, "reject", rejectMatch[1]);
    return;
  }

  // Closed-bot approval gate: require manager approval for non-admin numbers
  if (!(await checkOrRequestAccess(to, profileName))) {
    return;
  }

  // Secret password-locked PDF Quotation wizard (admin phone ONLY)
  if (await handleAdminQuoteFlow(to, text, prefix)) {
    return;
  }

  if (text === "menu:home" || GREETING_RE.test(text)) {
    await sendHome(to);
    return;
  }
  if (text === "menu:cats") {
    await sendCategoryPicker(to);
    return;
  }
  if (text === "menu:help") {
    await sendWhatsAppButtons(
      to,
      `📖 *طريقة البحث السريع:*\n\n` +
        `• اكتب اسم المنتج فقط لعرض كل الأوزان والأسعار:\n  _بروكلي_\n` +
        `• أو مع الوزن وشرط التسليم:\n  _بروكلي 2.5 cif_\n  _فراولة 400 fob_\n  _broccoli 1kg exw_\n` +
        `• يمكنك إرسال عدة أصناف في رسالة واحدة (كل صنف في سطر).\n` +
        `• 🎙 ويمكنك إرسال *رسالة صوتية* باسم المنتج والوزن مباشرة!`,
      [
        { id: "cat:vegetables:0", title: "🥦 الخضروات" },
        { id: "cat:fruits:0", title: "🍓 الفواكه" },
        { id: "menu:home", title: "🏠 الرئيسية" },
      ],
      "❓ مساعدة FARM FREEZ"
    );
    return;
  }

  // Category list pagination
  const catMatch = text.match(/^cat:([^:]+)(?::(\d+))?$/);
  if (catMatch) {
    await sendCategoryList(to, catMatch[1], Number(catMatch[2] ?? 0));
    return;
  }

  // Direct product button tap: p:<pid>:<pack>:<del>
  const prodMatch = text.match(/^p:([^:]+):([^:]+):([^:]+)$/);
  if (prodMatch) {
    const [, pid, pk, delCode] = prodMatch;
    const recs = await getPublishedProducts();
    const item = groupCatalog(recs).find((c) => pidOf(c.key) === pid);
    if (!item) {
      await sendWhatsAppText(to, "⚠️ المنتج غير متاح حالياً.");
      return;
    }
    const itemRecs = recs.filter((r) => r.itemNameEn.toLowerCase() === item.en.toLowerCase());
    const validDel = ["FOB", "EXW", "CFR", "CIF"].includes(delCode) ? (delCode as DeliveryTerm) : null;
    await sendProductCard(to, itemRecs, pid, pk === "all" ? null : pk, validDel, prefix, !validDel);
    return;
  }

  // Multi-item natural language search (one per line or comma/Arabic comma)
  const queries = text
    .split(/[\n،؛;+]|,(?!\d)/)
    .map((q) => q.trim())
    .filter(Boolean)
    .slice(0, MAX_QUERIES);

  const records = await getPublishedProducts();

  // AI Smart Export Inquiry Analyzer: reads real buyer messages naturally & answers strictly from live NeonDB prices
  if (looksLikeNaturalInquiry(text)) {
    const uniqueCatalog = Array.from(
      new Map(
        records
          .filter((r) => r.isValid)
          .map((r) => [r.itemNameEn.toLowerCase(), { itemNameEn: r.itemNameEn, itemNameAr: r.itemNameAr }])
      ).values()
    );
    const analyzed = await analyzeInquiryWithGemini(text, uniqueCatalog);
    if (analyzed?.items.length) {
      const ctrl = await getControl();
      const pack: VirtualPack = analyzed.pack ?? "1kg";
      const delivery: DeliveryTerm = analyzed.delivery ?? "FOB";
      const deliveryLbl = delivery === "EXW" ? "EX WORK" : delivery;
      const packLbl = PACK_LABEL[pack] ?? pack;

      const availableLines: string[] = [];
      const unavailableList: string[] = [];
      const seenMatched = new Set<string>();

      for (const it of analyzed.items) {
        if (!it.matchedEn) {
          unavailableList.push(it.requested);
          continue;
        }
        const k = it.matchedEn.toLowerCase();
        if (seenMatched.has(k)) continue;
        seenMatched.add(k);

        const itemRecs = records.filter(
          (r) => normalize(r.itemNameEn) === normalize(it.matchedEn!) && r.isValid
        );
        const baseRec = findBaseRecForVirtualPack(itemRecs, pack);
        const price = resolveVirtualPriceUsd(baseRec, pack, delivery, ctrl);
        if (!baseRec || price === null) {
          unavailableList.push(`${it.requested} (${it.matchedEn})`);
          continue;
        }
        const ar = cleanItemAr(baseRec.itemNameAr) || it.requested;
        availableLines.push(
          `• ${emojiFor(baseRec.itemNameEn)} *${ar}* (${baseRec.itemNameEn}): *$${fmtNum(price)}* / طن`
        );
      }

      const sections: string[] = [
        `${prefix}🧠 *تحليل طلب التصدير — ${deliveryLbl}*`,
        `📦 *العبوة:* ${packLbl}`,
      ];
      if (availableLines.length) {
        sections.push(
          `\n✅ *الأصناف المتوفرة فعلاً وأسعارها (${deliveryLbl}):*\n${availableLines.join("\n")}`
        );
      } else {
        sections.push("\n✅ *الأصناف المتوفرة فعلاً:* لا يوجد حالياً ضمن القائمة المطلوبة.");
      }
      if (unavailableList.length) {
        sections.push(
          `\n❌ *غير متوفر حالياً في الكتالوج:*\n${unavailableList.map((u) => `• ${u}`).join("\n")}`
        );
      }
      if (analyzed.asksAboutPack) {
        if (pack === "20kg") {
          sections.push(
            "\n📦 *بخصوص شكاير 20 كجم:* نعم متاح التعبئة في شكاير/أجوال 20 كجم (50 شيكارة للطن) وتم احتساب السعر أعلاه بتكلفة تعبئة الشكارة."
          );
        } else if (pack === "350g") {
          sections.push(
            "\n📦 *بخصوص عبوة 350 جم:* نعم متاح (الكرتونة 20 كيس = 7 كجم) بنفس تكلفة عبوة 400 جم."
          );
        }
      }
      if (analyzed.specsNote) {
        sections.push(`\n📝 *المواصفات المذكورة:* ${analyzed.specsNote}`);
      }

      await sendWhatsAppButtons(
        to,
        sections.join("\n").slice(0, 1020),
        [
          { id: "menu:cats", title: "📋 كل الأقسام" },
          { id: "menu:home", title: "🏠 الرئيسية" },
        ]
      );
      return;
    }
  }

  let matchedAny = false;
  for (const raw of queries) {
    const q = parseVirtualQuery(raw);
    if (!q.itemText) continue;
    const { chosen, candidates } = pickItem(findItems(q.itemText, records));
    if (chosen) {
      matchedAny = true;
      const pid = pidOf(chosen.itemKey);
      if (q.pack === "350g" || q.pack === "20kg") {
        const ctrl = await getControl();
        const baseRec = findBaseRecForVirtualPack(chosen.records, q.pack);
        if (baseRec) {
          const ar = cleanItemAr(baseRec.itemNameAr) || baseRec.itemNameEn;
          const packTitle =
            q.pack === "350g"
              ? "📦 350 جم — الكرتونة 20 كيس = 7 كجم"
              : "🥔 جوال 20 كجم — الطن 50 جوال";
          const terms: DeliveryTerm[] = q.delivery ? [q.delivery] : ["FOB", "EXW", "CFR", "CIF"];
          const priceLines = terms
            .map((t) => {
              const v = resolveVirtualPriceUsd(baseRec, q.pack!, t, ctrl);
              const lbl = t === "EXW" ? "EX WORK" : t;
              return v !== null ? `• *${lbl}:* $${fmtNum(v)} / طن` : null;
            })
            .filter(Boolean)
            .join("\n");
          await sendWhatsAppText(
            to,
            `${queries.length === 1 ? prefix : ""}${emojiFor(baseRec.itemNameEn)} *${ar}*\n` +
              `${baseRec.itemNameEn}\n${packTitle}\n\n${priceLines}`
          );
          continue;
        }
      }
      await sendProductCard(
        to,
        chosen.records,
        pid,
        q.pack === "350g" || q.pack === "20kg" ? null : q.pack,
        q.delivery,
        queries.length === 1 ? prefix : ""
      );
      continue;
    }
    if (candidates.length > 0) {
      matchedAny = true;
      await sendWhatsAppList(
        to,
        `${prefix}تقصد أي منتج من القائمة؟`,
        "🔍 اختر الصنف",
        [
          {
            title: "نتائج مطابقة",
            rows: candidates.slice(0, 8).map((c) => ({
              id: `p:${pidOf(c.itemKey)}:all:both`,
              title: `${emojiFor(c.records[0].itemNameEn)} ${cleanItemAr(c.records[0].itemNameAr) || c.records[0].itemNameEn}`.slice(0, 24),
              description: c.records[0].itemNameEn.slice(0, 72),
            })),
          },
        ]
      );
    }
  }

  if (!matchedAny) {
    await sendWhatsAppButtons(
      to,
      `${prefix}❓ لم أتعرف على المنتج المطلوب.\nاكتب مثلاً: *بروكلي 2.5 cif* أو تصفّح الأقسام بالأسفل:`,
      [
        { id: "menu:cats", title: "📋 كل الأقسام" },
        { id: "menu:help", title: "❓ طريقة البحث" },
        { id: "menu:home", title: "🏠 الرئيسية" },
      ]
    );
  }
}

/** Meta WhatsApp Cloud API Webhook Verification (GET). */
export async function GET(req: NextRequest) {
  const mode = req.nextUrl.searchParams.get("hub.mode");
  const token = req.nextUrl.searchParams.get("hub.verify_token");
  const challenge = req.nextUrl.searchParams.get("hub.challenge");
  const expected = process.env.WHATSAPP_VERIFY_TOKEN?.trim();

  if (mode === "subscribe" && expected && token === expected && challenge) {
    return new NextResponse(challenge, { status: 200 });
  }
  return NextResponse.json({ error: "Forbidden" }, { status: 403 });
}

interface WhatsAppWebhookPayload {
  entry?: Array<{
    changes?: Array<{
      value?: {
        contacts?: Array<{
          wa_id?: string;
          profile?: { name?: string };
        }>;
        messages?: Array<{
          from?: string;
          type?: string;
          text?: { body?: string };
          audio?: { id?: string };
          image?: { id?: string; mime_type?: string };
          video?: { id?: string; mime_type?: string };
          interactive?: {
            type?: string;
            button_reply?: { id?: string; title?: string };
            list_reply?: { id?: string; title?: string };
          };
        }>;
      };
    }>;
  }>;
}

/** Meta WhatsApp Cloud API Incoming Messages (POST). */
export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  if (!verifyWhatsAppSignature(rawBody, req.headers.get("x-hub-signature-256"))) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  try {
    const body = JSON.parse(rawBody) as WhatsAppWebhookPayload;
    for (const entry of body.entry ?? []) {
      for (const change of entry.changes ?? []) {
        const contactNames = new Map<string, string>();
        for (const c of change.value?.contacts ?? []) {
          if (c.wa_id && c.profile?.name) {
            contactNames.set(c.wa_id.replace(/\D/g, ""), c.profile.name);
          }
        }
        for (const msg of change.value?.messages ?? []) {
          const from = msg.from;
          if (!from) continue;
          const profileName = contactNames.get(from.replace(/\D/g, "")) ?? "";
          const cleanFrom = from.replace(/\D/g, "");

          // Admin-only Hero Ad media upload (photo or video) when waiting after "اعلان جديد"
          if (
            waAdminPhones().includes(cleanFrom) &&
            ((msg.type === "image" && msg.image?.id) || (msg.type === "video" && msg.video?.id)) &&
            (await isWaitingHeroAd(cleanFrom))
          ) {
            const mediaType = msg.type === "video" ? "video" : "image";
            const mediaId = (mediaType === "video" ? msg.video?.id : msg.image?.id) ?? "";
            const mimeType =
              (mediaType === "video" ? msg.video?.mime_type : msg.image?.mime_type) ??
              (mediaType === "video" ? "video/mp4" : "image/jpeg");
            const total = await addHeroMedia(mediaId, mediaType, mimeType);
            await sendWhatsAppButtons(
              cleanFrom,
              `✅ *تمت إضافة الإعلان رقم #${total}!* (${mediaType === "video" ? "فيديو 🎬" : "صورة 🖼️"})\n\n` +
                `ابعت *صورة أو فيديو آخر* لإضافته للسلايدر، أو اضغط *✓ تم*.\nhttps://pricing-team-system.vercel.app/website/index.html`,
              [
                { id: "wa_ad:done", title: "✓ تم الانتهاء" },
                { id: "wa_ad:list", title: "🗑️ حذف إعلان" },
              ]
            );
            continue;
          }

          if (msg.type === "audio" && msg.audio?.id) {
            try {
              const allowed = await checkOrRequestAccess(from, profileName);
              if (!allowed) continue;
              const { base64, mimeType } = await downloadWhatsAppMediaBase64(msg.audio.id);
              const heard = await transcribeAudioBase64WithGemini(base64, mimeType);
              if (heard) {
                console.log("[whatsapp-webhook] voice:", { from, heard: heard.slice(0, 80) });
                await handleIncoming(from, heard, `🎙 _«${heard}»_\n\n`, profileName);
              } else {
                await sendWhatsAppText(from, "🎙 لم أتمكن من سماع الصوت بوضوح، جرّب مرة أخرى أو اكتب اسم الصنف نصاً.");
              }
            } catch (err) {
              console.error("[whatsapp-voice] error:", err);
              await sendWhatsAppText(from, "⚠️ تعذّر تحليل الرسالة الصوتية حالياً. اكتب اسم الصنف والوزن نصاً.");
            }
            continue;
          }

          const text =
            msg.type === "text"
              ? msg.text?.body ?? ""
              : msg.type === "interactive"
                ? msg.interactive?.list_reply?.id ??
                  msg.interactive?.button_reply?.id ??
                  msg.interactive?.list_reply?.title ??
                  msg.interactive?.button_reply?.title ??
                  ""
                : "";

          if (text) {
            console.log("[whatsapp-webhook] incoming:", { from, type: msg.type, text: text.slice(0, 80) });
            await handleIncoming(from, text, "", profileName);
          }
        }
      }
    }
  } catch (err) {
    console.error("[whatsapp-webhook] error:", err);
  }

  return NextResponse.json({ ok: true });
}
