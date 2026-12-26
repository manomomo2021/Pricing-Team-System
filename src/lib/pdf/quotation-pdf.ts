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

function shapeArabic(text: string): string {
  if (!text || !ARABIC_RE.test(text)) return text;
  try {
    // Dynamic require so bundling remains clean on Next.js
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const reshaper = require("arabic-reshaper") as { reshape: (s: string) => string };
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const bidiFactory = require("bidi-js") as () => {
      getEmbeddingLevels: (s: string) => { levels: number[] };
      getReorderedIndices: (s: string, levels: { levels: number[] }) => number[];
    };
    const shaped = reshaper.reshape(text);
    const bidi = bidiFactory();
    const levels = bidi.getEmbeddingLevels(shaped);
    const indices = bidi.getReorderedIndices(shaped, levels);
    return indices.map((i) => shaped[i]).join("");
  } catch {
    return text;
  }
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
