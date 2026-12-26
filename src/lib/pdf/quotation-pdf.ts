/**
 * 100% In-Memory Branded A4 PDF Quotation Generator (zero disk writes, Vercel Serverless safe).
 * Uses pdf-lib + @pdf-lib/fontkit + letterhead PNGs from public/templates/.
 */
import fs from "node:fs";
import path from "node:path";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import { PACK_MAP } from "../config";
import type { PackCode } from "@/db/schema";

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const BRAND_GREEN = rgb(0.08, 0.27, 0.19); // #144530
const TEXT_DARK = rgb(0.08, 0.14, 0.11);
const TEXT_MUTED = rgb(0.32, 0.4, 0.36);
const BORDER_SOFT = rgb(0.7, 0.78, 0.74);
const ZEBRA_BG = rgb(0.955, 0.98, 0.965);
const CARD_BG = rgb(0.95, 0.98, 0.96);

export interface QuotePdfRow {
  name: string;
  pack: PackCode;
  priceUsdTon: number;
  cartonQu?: number;
  netWTon?: number;
  mixItems?: Array<{ name: string; pct: number; priceUsdTon: number }>;
}

const ARABIC_RE = /[\u0600-\u06ff]/;

// [isolated, final, initial, medial] — Unicode Arabic Presentation Forms-B
const AR_FORMS: Record<string, [number, number, number?, number?]> = {
  "\u0621": [0xfe80, 0xfe80], // ء
  "\u0622": [0xfe81, 0xfe82], // آ
  "\u0623": [0xfe83, 0xfe84], // أ
  "\u0624": [0xfe85, 0xfe86], // ؤ
  "\u0625": [0xfe87, 0xfe88], // إ
  "\u0626": [0xfe89, 0xfe8a, 0xfe8b, 0xfe8c], // ئ
  "\u0627": [0xfe8d, 0xfe8e], // ا
  "\u0628": [0xfe8f, 0xfe90, 0xfe91, 0xfe92], // ب
  "\u0629": [0xfe93, 0xfe94], // ة
  "\u062a": [0xfe95, 0xfe96, 0xfe97, 0xfe98], // ت
  "\u062b": [0xfe99, 0xfe9a, 0xfe9b, 0xfe9c], // ث
  "\u062c": [0xfe9d, 0xfe9e, 0xfe9f, 0xfea0], // ج
  "\u062d": [0xfea1, 0xfea2, 0xfea3, 0xfea4], // ح
  "\u062e": [0xfea5, 0xfea6, 0xfea7, 0xfea8], // خ
  "\u062f": [0xfea9, 0xfeaa], // د
  "\u0630": [0xfeab, 0xfeac], // ذ
  "\u0631": [0xfead, 0xfeae], // ر
  "\u0632": [0xfeaf, 0xfeb0], // ز
  "\u0633": [0xfeb1, 0xfeb2, 0xfeb3, 0xfeb4], // س
  "\u0634": [0xfeb5, 0xfeb6, 0xfeb7, 0xfeb8], // ش
  "\u0635": [0xfeb9, 0xfeba, 0xfebb, 0xfebc], // ص
  "\u0636": [0xfebd, 0xfebe, 0xfebf, 0xfec0], // ض
  "\u0637": [0xfec1, 0xfec2, 0xfec3, 0xfec4], // ط
  "\u0638": [0xfec5, 0xfec6, 0xfec7, 0xfec8], // ظ
  "\u0639": [0xfec9, 0xfeca, 0xfecb, 0xfecc], // ع
  "\u063a": [0xfecd, 0xfece, 0xfecf, 0xfed0], // غ
  "\u0641": [0xfed1, 0xfed2, 0xfed3, 0xfed4], // ف
  "\u0642": [0xfed5, 0xfed6, 0xfed7, 0xfed8], // ق
  "\u0643": [0xfed9, 0xfeda, 0xfedb, 0xfedc], // ك
  "\u0644": [0xfedd, 0xfede, 0xfedf, 0xfee0], // ل
  "\u0645": [0xfee1, 0xfee2, 0xfee3, 0xfee4], // م
  "\u0646": [0xfee5, 0xfee6, 0xfee7, 0xfee8], // ن
  "\u0647": [0xfee9, 0xfeea, 0xfeeb, 0xfeec], // ه
  "\u0648": [0xfeed, 0xfeee], // و
  "\u0649": [0xfeef, 0xfef0], // ى
  "\u064a": [0xfef1, 0xfef2, 0xfef3, 0xfef4], // ي
};

const LAM_ALEF: Record<string, [number, number]> = {
  "\u0622": [0xfef5, 0xfef6], // لآ
  "\u0623": [0xfef7, 0xfef8], // لأ
  "\u0625": [0xfef9, 0xfefa], // لإ
  "\u0627": [0xfefb, 0xfefc], // لا
};

const connectsLeft = (ch: string) => {
  const f = AR_FORMS[ch];
  return Boolean(f && f[2] !== undefined);
};

const connectsRight = (ch: string) => Boolean(AR_FORMS[ch]);

/** Pure zero-dependency Arabic contextual reshaper + BiDi visual reorder (100% Vercel safe). */
function shapeArabic(text: string): string {
  if (!text || !ARABIC_RE.test(text)) return text;

  // Strip harakat/tatweel
  const clean = text.replace(/[\u064b-\u065f\u0670\u0640]/g, "");
  const chars = [...clean];

  // Step 1: contextual shaping (with lam-alef ligatures)
  const shaped: string[] = [];
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const prev = i > 0 ? chars[i - 1] : "";
    const next = i + 1 < chars.length ? chars[i + 1] : "";

    if (ch === "\u0644" && next in LAM_ALEF) {
      const pair = LAM_ALEF[next];
      const useFinal = connectsLeft(prev);
      shaped.push(String.fromCodePoint(useFinal ? pair[1] : pair[0]));
      i++; // consume alef
      continue;
    }

    const forms = AR_FORMS[ch];
    if (!forms) {
      shaped.push(ch);
      continue;
    }

    const leftConn = prev ? connectsLeft(prev) : false;
    const rightConn = next ? connectsRight(next) : false;

    let cp = forms[0]; // isolated
    if (leftConn && rightConn && forms[3] !== undefined) cp = forms[3]; // medial
    else if (leftConn && !rightConn) cp = forms[1]; // final
    else if (!leftConn && rightConn && forms[2] !== undefined) cp = forms[2]; // initial
    else if (leftConn) cp = forms[1]; // final for right-joining letters
    shaped.push(String.fromCodePoint(cp));
  }

  // Step 2: reverse Arabic/RTL runs while preserving embedded LTR words & numbers
  const isLtrChar = (c: string) => /[A-Za-z0-9]/.test(c);
  const segments: Array<{ isLtr: boolean; text: string }> = [];
  let buf = "";
  let bufLtr: boolean | null = null;
  for (const ch of shaped) {
    const ltr = isLtrChar(ch);
    const neutral = ch === " " || ch === "-" || ch === "_" || ch === "." || ch === "&";
    const kind = neutral ? (bufLtr ?? false) : ltr;
    if (bufLtr === null || kind === bufLtr) {
      buf += ch;
      if (bufLtr === null) bufLtr = kind;
    } else {
      segments.push({ isLtr: bufLtr, text: buf });
      buf = ch;
      bufLtr = kind;
    }
  }
  if (buf) segments.push({ isLtr: bufLtr ?? false, text: buf });

  // Order RTL sentence segments right-to-left, reversing characters inside RTL segments only
  return segments
    .reverse()
    .map((seg) => (seg.isLtr ? seg.text : [...seg.text].reverse().join("")))
    .join("");
}

const _fileCache = new Map<string, Uint8Array | null>();

function readCached(key: string, fullPath: string): Uint8Array | null {
  if (_fileCache.has(key)) return _fileCache.get(key) ?? null;
  try {
    const val = fs.existsSync(fullPath) ? fs.readFileSync(fullPath) : null;
    _fileCache.set(key, val);
    return val;
  } catch {
    _fileCache.set(key, null);
    return null;
  }
}

function loadTemplateBytes(filename: string): Uint8Array | null {
  return readCached(`tpl:${filename}`, path.join(process.cwd(), "public", "templates", filename));
}

function loadArabicFontBytes(): Uint8Array | null {
  const candidates = [
    path.join(process.cwd(), "public", "fonts", "Amiri-Regular.ttf"),
    path.join(process.cwd(), "public", "fonts", "Cairo-Regular.ttf"),
    "C:\\Windows\\Fonts\\arial.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
  ];
  for (const p of candidates) {
    const bytes = readCached(`font:${p}`, p);
    if (bytes) return bytes;
  }
  return null;
}

export async function generateQuotationPdfBuffer(params: {
  customer: string;
  delivery: "FOB" | "EXW" | "CFR" | "CIF";
  rows: QuotePdfRow[];
  dateStr?: string;
}): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(`Price Quotation - ${params.customer}`);

  const fontReg = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const needsArabic =
    ARABIC_RE.test(params.customer) ||
    params.rows.some((r) => ARABIC_RE.test(r.name) || r.mixItems?.some((m) => ARABIC_RE.test(m.name)));
  let fontAr = fontBold;
  if (needsArabic) {
    const arBytes = loadArabicFontBytes();
    if (arBytes) {
      try {
        fontAr = await doc.embedFont(arBytes);
      } catch {
        fontAr = fontBold;
      }
    }
  }

  const embedPngSafe = async (name: string) => {
    const bytes = loadTemplateBytes(name);
    return bytes ? doc.embedPng(bytes) : null;
  };
  const [swooshImg, logoImg, badgesImg, footerImg] = await Promise.all([
    embedPngSafe("lh_2_wm.png"),
    embedPngSafe("lh_1.png"),
    embedPngSafe("lh_0.png"),
    embedPngSafe("lh_3_wm.png"),
  ]);

  const dateStr =
    params.dateStr ??
    new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo" }).format(new Date());
  const deliveryLabel =
    params.delivery === "EXW"
      ? "EX WORK"
      : params.delivery === "CFR"
        ? "CFR"
        : params.delivery === "CIF"
          ? "CIF"
          : "FOB";

  const colX = [34, 62, 228, 274, 322, 366, 422, 479, 551];
  const rowH = 22;
  const bottomLimit = 148;

  const pickFont = (text: string, bold = false) =>
    ARABIC_RE.test(text) ? fontAr : bold ? fontBold : fontReg;

  const drawCentered = (
    page: ReturnType<PDFDocument["addPage"]>,
    text: string,
    x0: number,
    x1: number,
    y: number,
    size: number,
    bold = false,
    color = TEXT_DARK
  ) => {
    const shaped = shapeArabic(text);
    const f = pickFont(text, bold);
    const w = f.widthOfTextAtSize(shaped, size);
    page.drawText(shaped, { x: (x0 + x1) / 2 - w / 2, y, size, font: f, color });
  };

  const drawBase = (page: ReturnType<PDFDocument["addPage"]>) => {
    if (swooshImg) {
      page.drawImage(swooshImg, { x: 0, y: PAGE_H - 759.12, width: PAGE_W, height: 448.08 });
    }
    if (logoImg) {
      page.drawImage(logoImg, { x: 3.96, y: PAGE_H - 105.84, width: 587.52, height: 27.36 });
    }
    if (footerImg) {
      page.drawImage(footerImg, { x: 0, y: 0, width: PAGE_W, height: PAGE_H - 759.12 });
    }
  };

  const drawBadges = (page: ReturnType<PDFDocument["addPage"]>, tableBottomY: number) => {
    if (!badgesImg) return;
    const bh = 38.88;
    const footerTopY = PAGE_H - 759.12;
    let topY = PAGE_H - 442.32;
    if (tableBottomY - 18 < topY) {
      topY = Math.max(tableBottomY - 18, footerTopY + bh + 10);
    }
    page.drawImage(badgesImg, { x: 433.8, y: topY - bh, width: 135.48, height: bh });
  };

  const startPage = () => {
    const page = doc.addPage([PAGE_W, PAGE_H]);
    drawBase(page);
    drawCentered(page, "PRICE QUOTATION", 0, PAGE_W, PAGE_H - 131, 16, true, BRAND_GREEN);
    page.drawLine({
      start: { x: PAGE_W / 2 - 72, y: PAGE_H - 137 },
      end: { x: PAGE_W / 2 + 72, y: PAGE_H - 137 },
      thickness: 1.1,
      color: BRAND_GREEN,
    });

    // Customer / Date info card
    page.drawRectangle({
      x: colX[0],
      y: PAGE_H - 210,
      width: colX[8] - colX[0],
      height: 56,
      color: CARD_BG,
      borderColor: rgb(0.75, 0.84, 0.79),
      borderWidth: 0.7,
    });
    page.drawText("Date:", { x: colX[0] + 18, y: PAGE_H - 173, size: 9.5, font: fontBold, color: BRAND_GREEN });
    page.drawText("Customer:", { x: colX[0] + 18, y: PAGE_H - 196, size: 9.5, font: fontBold, color: BRAND_GREEN });
    page.drawText(dateStr, { x: colX[0] + 95, y: PAGE_H - 173, size: 10.5, font: fontBold, color: TEXT_DARK });
    const custText = shapeArabic(params.customer.trim());
    page.drawText(custText, {
      x: colX[0] + 95,
      y: PAGE_H - 196,
      size: 10.5,
      font: pickFont(params.customer, true),
      color: TEXT_DARK,
    });

    // Delivery pill
    page.drawRectangle({
      x: colX[8] - 110,
      y: PAGE_H - 197,
      width: 94,
      height: 29,
      color: BRAND_GREEN,
    });
    drawCentered(page, deliveryLabel, colX[8] - 110, colX[8] - 16, PAGE_H - 186, 11.5, true, rgb(1, 1, 1));

    // Table header
    const topY = PAGE_H - 236;
    const midY = topY - rowH;
    const botY = topY - 2 * rowH;
    page.drawRectangle({
      x: colX[0],
      y: botY,
      width: colX[8] - colX[0],
      height: 2 * rowH,
      color: BRAND_GREEN,
      borderColor: BRAND_GREEN,
      borderWidth: 0.8,
    });
    const mintLine = rgb(0.55, 0.72, 0.64);
    for (const idx of [1, 2, 5, 6, 7]) {
      page.drawLine({ start: { x: colX[idx], y: botY }, end: { x: colX[idx], y: topY }, thickness: 0.55, color: mintLine });
    }
    for (const idx of [3, 4]) {
      page.drawLine({ start: { x: colX[idx], y: botY }, end: { x: colX[idx], y: midY }, thickness: 0.55, color: mintLine });
    }
    page.drawLine({ start: { x: colX[2], y: midY }, end: { x: colX[5], y: midY }, thickness: 0.55, color: mintLine });

    const white = rgb(1, 1, 1);
    drawCentered(page, "#", colX[0], colX[1], botY + rowH - 3, 9.5, true, white);
    drawCentered(page, "Products", colX[1], colX[2], botY + rowH - 3, 9.8, true, white);
    drawCentered(page, "Carton Des. (Kg)", colX[2], colX[5], midY + 6.5, 9.0, true, white);
    drawCentered(page, "Pac. W.", colX[2], colX[3], botY + 6.5, 8.0, true, white);
    drawCentered(page, "Pac. No.", colX[3], colX[4], botY + 6.5, 8.0, true, white);
    drawCentered(page, "Car. W.", colX[4], colX[5], botY + 6.5, 8.0, true, white);
    drawCentered(page, "Carton Qu.", colX[5], colX[6], botY + rowH - 3, 8.2, true, white);
    drawCentered(page, "Net W. (Ton)", colX[6], colX[7], botY + rowH - 3, 8.2, true, white);
    drawCentered(page, "Price $/Ton", colX[7], colX[8], botY + rowH - 3, 8.2, true, white);

    return { page, y: botY };
  };

  let { page, y } = startPage();

  for (let i = 0; i < params.rows.length; i++) {
    const row = params.rows[i];
    if (y - rowH < bottomLimit) {
      drawBadges(page, y);
      ({ page, y } = startPage());
    }
    const spec = PACK_MAP.get(row.pack) ?? { pacW: 1, pacNo: 10, carW: 10, defaultCartonQu: 100 };
    const cartonQu = row.cartonQu ?? spec.defaultCartonQu;
    const netW = row.netWTon ?? Number(((cartonQu * spec.carW) / 1000).toFixed(3));
    const botY = y - rowH;

    page.drawRectangle({
      x: colX[0],
      y: botY,
      width: colX[8] - colX[0],
      height: rowH,
      color: i % 2 === 1 ? ZEBRA_BG : rgb(1, 1, 1),
      borderColor: BORDER_SOFT,
      borderWidth: 0.6,
    });
    for (let c = 1; c < colX.length - 1; c++) {
      page.drawLine({
        start: { x: colX[c], y: botY },
        end: { x: colX[c], y },
        thickness: 0.6,
        color: BORDER_SOFT,
      });
    }

    drawCentered(page, String(i + 1), colX[0], colX[1], botY + 7.5, 8.8, false, TEXT_MUTED);
    drawCentered(page, row.name, colX[1], colX[2], botY + 7.5, row.name.length <= 28 ? 8.6 : 7.3, true, TEXT_DARK);
    drawCentered(page, spec.pacW.toFixed(3), colX[2], colX[3], botY + 7.5, 8.8, false, TEXT_DARK);
    drawCentered(page, String(spec.pacNo), colX[3], colX[4], botY + 7.5, 8.8, false, TEXT_DARK);
    drawCentered(page, String(spec.carW), colX[4], colX[5], botY + 7.5, 8.8, false, TEXT_DARK);
    drawCentered(page, String(cartonQu), colX[5], colX[6], botY + 7.5, 8.8, false, TEXT_DARK);
    drawCentered(page, netW.toFixed(3), colX[6], colX[7], botY + 7.5, 8.8, false, TEXT_DARK);

    const priceStr = Math.round(row.priceUsdTon).toLocaleString("en-US");
    page.drawText("$", { x: colX[7] + 7, y: botY + 7.5, size: 9.2, font: fontBold, color: BRAND_GREEN });
    const pw = fontBold.widthOfTextAtSize(priceStr, 9.2);
    page.drawText(priceStr, { x: colX[8] - 8 - pw, y: botY + 7.5, size: 9.2, font: fontBold, color: BRAND_GREEN });

    y = botY;
  }

  // Optional blend composition sub-tables
  for (const mr of params.rows) {
    if (!mr.mixItems?.length) continue;
    const mh = 16.5;
    const needed = 26 + mh * (mr.mixItems.length + 1);
    if (y - needed < bottomLimit) {
      drawBadges(page, y);
      page = doc.addPage([PAGE_W, PAGE_H]);
      drawBase(page);
      y = PAGE_H - 135;
    }
    y -= 18;
    const title = `Composition — ${mr.name} (${PACK_MAP.get(mr.pack)?.labelEn ?? mr.pack})`;
    page.drawText(shapeArabic(title), { x: colX[0], y, size: 9.2, font: fontBold, color: BRAND_GREEN });
    y -= 6;
    const mx = [colX[0], colX[0] + 185, colX[0] + 255, colX[0] + 345];
    const hBot = y - mh;
    page.drawRectangle({
      x: mx[0],
      y: hBot,
      width: mx[3] - mx[0],
      height: mh,
      color: rgb(0.92, 0.96, 0.94),
      borderColor: rgb(0.25, 0.35, 0.3),
      borderWidth: 0.75,
    });
    for (const cx of [mx[1], mx[2]]) {
      page.drawLine({ start: { x: cx, y: hBot }, end: { x: cx, y }, thickness: 0.75, color: rgb(0.25, 0.35, 0.3) });
    }
    drawCentered(page, "Ingredient", mx[0], mx[1], hBot + 5, 8.2, true, TEXT_DARK);
    drawCentered(page, "Ratio %", mx[1], mx[2], hBot + 5, 8.2, true, TEXT_DARK);
    drawCentered(page, "Price $/Ton", mx[2], mx[3], hBot + 5, 8.2, true, TEXT_DARK);
    y = hBot;

    for (const ing of mr.mixItems) {
      const rBot = y - mh;
      page.drawRectangle({
        x: mx[0],
        y: rBot,
        width: mx[3] - mx[0],
        height: mh,
        color: rgb(1, 1, 1),
        borderColor: rgb(0.45, 0.5, 0.48),
        borderWidth: 0.6,
      });
      for (const cx of [mx[1], mx[2]]) {
        page.drawLine({ start: { x: cx, y: rBot }, end: { x: cx, y }, thickness: 0.6, color: rgb(0.45, 0.5, 0.48) });
      }
      drawCentered(page, ing.name, mx[0], mx[1], rBot + 5, 8.0, false, TEXT_DARK);
      drawCentered(page, `${ing.pct}%`, mx[1], mx[2], rBot + 5, 8.0, false, TEXT_DARK);
      const ip = Math.round(ing.priceUsdTon).toLocaleString("en-US");
      page.drawText("$", { x: mx[2] + 6, y: rBot + 5, size: 8.0, font: fontReg, color: TEXT_DARK });
      const ipw = fontReg.widthOfTextAtSize(ip, 8.0);
      page.drawText(ip, { x: mx[3] - 7 - ipw, y: rBot + 5, size: 8.0, font: fontReg, color: TEXT_DARK });
      y = rBot;
    }
  }

  drawBadges(page, y);
  const bytes = await doc.save();
  return Buffer.from(bytes);
}
