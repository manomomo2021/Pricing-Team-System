import { Bot, type Context, InlineKeyboard, webhookCallback } from "grammy";
import { NextRequest, NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { getDb, schema } from "@/db";
import type { PackCode } from "@/db/schema";
import { PRICING_CONFIG } from "@/lib/config";
import { findItems, parseQuery, pickItem } from "@/lib/pricing/arabic";
import { escHtml, fmtNum, formatCustomerCard, groupCatalog } from "@/lib/pricing/formatter";
import { getControl, getPublishedProducts, getUserRole } from "@/lib/pricing/service";
import { verifyTelegramSecret } from "@/lib/telegram/verify";

export const runtime = "nodejs";
export const maxDuration = 10;

const PAGE_SIZE = 8;
const SHEET_SIZE = 6;
const PACK_AR: Record<string, string> = {
  "400g": "400 جم",
  "1kg": "1 كيلو",
  "2.5kg": "2.5 كيلو",
  bulk: "بالك 10ك",
};

const pidOf = (key: string) => createHash("sha1").update(key).digest("hex").slice(0, 10);

type BtnStyle = "primary" | "success" | "danger";
// Telegram Bot API colored inline button helper (TS-safe for strict Vercel builds)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const cbBtn = (text: string, data: string, style?: BtnStyle): any =>
  style ? { text, callback_data: data, style } : { text, callback_data: data };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const webBtn = (text: string, url: string, style?: BtnStyle): any =>
  style ? { text, web_app: { url }, style } : { text, web_app: { url } };

async function safeAnswer(ctx: Context, text?: string, showAlert = false) {
  try {
    await ctx.answerCallbackQuery(text ? { text, show_alert: showAlert } : undefined);
  } catch {
    // Ignore expired/already-answered callback queries
  }
}

async function safeEdit(ctx: Context, text: string, replyMarkup: InlineKeyboard) {
  try {
    await ctx.editMessageText(text, {
      parse_mode: "HTML",
      reply_markup: replyMarkup,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes("message is not modified")) return;
    try {
      await ctx.reply(text, { parse_mode: "HTML", reply_markup: replyMarkup });
    } catch {
      // Ignore if chat is unavailable
    }
  }
}

function buildCustomerBot(token: string) {
  const bot = new Bot(token);
  const miniAppUrl = (
    process.env.APP_BASE_URL || "https://pricing-team-system.vercel.app"
  ).replace(/\/$/, "") + "/miniapp";

  const mainMenuKb = () =>
    InlineKeyboard.from([
      [cbBtn("🥦 الخضروات", "cat:vegetables:0", "success"), cbBtn("🍓 الفواكه", "cat:fruits:0", "primary")],
      [cbBtn("🧆 مأكولات شرقية", "cat:specialty:0"), cbBtn("◈ كل المنتجات", "cat:all:0", "success")],
      [cbBtn("⚡️ القائمة السريعة", "sheet:all:0", "primary"), webBtn("📱 الكتالوج التفاعلي", miniAppUrl, "primary")],
    ]);

  const welcomeText = async () => {
    const [ctrl, recs] = await Promise.all([getControl(), getPublishedProducts()]);
    const uniqueCount = groupCatalog(recs).length;
    return (
      "<b>🌿 FARM FREEZ</b>  ·  <i>Export Price Desk</i>\n" +
      "<b>الشركة العربية للدواجن والتبريد والتعبئة</b>\n" +
      "━━━━━━━━━━━━━━━━━━━━\n" +
      "<blockquote>" +
      "✨ <b>أسعار التصدير المباشرة — USD / طن</b>\n" +
      `📦 <b>${uniqueCount} منتج</b>  ·  <code>400g · 1kg · 2.5kg · Bulk</code>\n` +
      "🚢 <b>التسليم:</b> <code>FOB</code> · <code>EXW</code> · <code>CFR</code> · <code>CIF</code>\n" +
      `🕒 <b>التحديث:</b> <code>${escHtml(ctrl.currentVersion)}</code>` +
      "</blockquote>\n" +
      "<i>اختر قسماً بالأسفل، أو اكتب اسم الصنف والوزن مباشرة:</i>\n" +
      "<code>مثال: بروكلي 2.5 cif</code>"
    );
  };

  const renderQuickSheet = async (cat: string, page: number) => {
    const records = await getPublishedProducts();
    const all = groupCatalog(records);
    const filtered = cat === "all" ? all : all.filter((i) => i.category === cat);
    const total = Math.max(1, Math.ceil(filtered.length / SHEET_SIZE));
    const safePage = Math.max(0, Math.min(page, total - 1));
    const chunk = filtered.slice(safePage * SHEET_SIZE, (safePage + 1) * SHEET_SIZE);
    const { cfrFeeUsd, cifFeeUsd } = PRICING_CONFIG.incoterms;

    const lines: string[] = [];
    for (const it of chunk) {
      const itemRecs = records.filter(
        (r) => r.itemNameEn.toLowerCase() === it.en.toLowerCase() && r.isValid
      );
      if (!itemRecs.length) continue;
      const pref =
        itemRecs.find((r) => r.pack === "1kg") ??
        itemRecs.find((r) => r.pack === "2.5kg") ??
        itemRecs[0];
      const fob = pref.fobM2;
      const exw = pref.exwM2;
      const cfr = pref.cfrM2 ?? (fob !== null ? fob + cfrFeeUsd : null);
      const cif = pref.cifM2 ?? (fob !== null ? fob + cifFeeUsd : null);
      lines.push(
        `${it.emoji} <b>${escHtml(it.ar)}</b> <i>(${escHtml(PACK_AR[pref.pack] ?? pref.pack)})</i>\n` +
          `<blockquote><pre>\u200EFOB ${fmtNum(fob, 0).padStart(5)} │ EXW ${fmtNum(exw, 0).padStart(5)}\n` +
          `\u200ECFR ${fmtNum(cfr, 0).padStart(5)} │ CIF ${fmtNum(cif, 0).padStart(5)}</pre></blockquote>`
      );
    }

    const kb = new InlineKeyboard()
      .text(cat === "all" ? "● الكل" : "الكل", "sheet:all:0")
      .text(cat === "vegetables" ? "● خضار" : "خضار", "sheet:vegetables:0")
      .text(cat === "fruits" ? "● فاكهة" : "فاكهة", "sheet:fruits:0")
      .row();
    if (total > 1) {
      if (safePage > 0) kb.text("‹", `sheet:${cat}:${safePage - 1}`);
      kb.text(`${safePage + 1} / ${total}`, "noop");
      if (safePage < total - 1) kb.text("›", `sheet:${cat}:${safePage + 1}`);
      kb.row();
    }
    kb.text("📋 الأزرار", `cat:${cat}:0`).text("⌂ الرئيسية", "home");

    const text =
      `⚡️ <b>القائمة السريعة لأسعار التصدير</b>  ·  <code>${safePage + 1}/${total}</code>\n` +
      `<i>USD / طن · FOB / EXW / CFR / CIF</i>\n\n` +
      (lines.length ? lines.join("\n") : "<i>لا توجد أصناف مسعّرة حالياً.</i>");
    return { text, kb };
  };

  bot.command("myid", async (ctx) => {
    await ctx.reply(`🆔 رقمك: <code>${ctx.from?.id}</code>`, { parse_mode: "HTML" });
  });

  bot.command(["start", "help"], async (ctx) => {
    const uid = ctx.from?.id;
    if (!uid || !(await getUserRole(uid))) {
      await ctx.reply(
        "🔒 <b>FARM FREEZ — بوت خاص</b>\n<blockquote>اضغط الزر بالأسفل لإرسال طلب انضمام:</blockquote>",
        {
          parse_mode: "HTML",
          reply_markup: new InlineKeyboard().text("📩 إرسال طلب انضمام", "reqaccess"),
        }
      );
      return;
    }
    await ctx.reply(await welcomeText(), { parse_mode: "HTML", reply_markup: mainMenuKb() });
  });

  bot.command("products", async (ctx) => {
    const uid = ctx.from?.id;
    if (!uid || !(await getUserRole(uid))) {
      await ctx.reply("🔒 البوت خاص. أرسل /start لطلب الانضمام.");
      return;
    }
    await ctx.reply(await welcomeText(), { parse_mode: "HTML", reply_markup: mainMenuKb() });
  });

  bot.command("quick", async (ctx) => {
    const uid = ctx.from?.id;
    if (!uid || !(await getUserRole(uid))) {
      await ctx.reply("🔒 البوت خاص. أرسل /start لطلب الانضمام.");
      return;
    }
    const { text, kb } = await renderQuickSheet("all", 0);
    await ctx.reply(text, { parse_mode: "HTML", reply_markup: kb });
  });

  bot.callbackQuery("reqaccess", async (ctx) => {
    await safeAnswer(ctx, "📩 تم إرسال الطلب");
    const u = ctx.from;
    const db = getDb();
    await db
      .insert(schema.usersRoles)
      .values({
        chatId: u.id,
        fullName: [u.first_name, u.last_name].filter(Boolean).join(" "),
        username: u.username ?? "",
        role: "staff",
        accessStatus: "pending",
      })
      .onConflictDoNothing();
    await safeEdit(
      ctx,
      "⏳ <b>تم إرسال طلبك للإدارة</b>\n<blockquote>سيصلك إشعار فور الموافقة.</blockquote>",
      new InlineKeyboard()
    );
  });

  bot.callbackQuery("home", async (ctx) => {
    await safeAnswer(ctx);
    await safeEdit(ctx, await welcomeText(), mainMenuKb());
  });

  bot.callbackQuery(/^sheet:([^:]+):(\d+)$/, async (ctx) => {
    const uid = ctx.from.id;
    if (!(await getUserRole(uid))) {
      await safeAnswer(ctx, "🔒 البوت خاص", true);
      return;
    }
    await safeAnswer(ctx);
    const { text, kb } = await renderQuickSheet(ctx.match[1], Number(ctx.match[2]));
    await safeEdit(ctx, text, kb);
  });

  bot.callbackQuery(/^cat:([^:]+):(\d+)$/, async (ctx) => {
    const uid = ctx.from.id;
    if (!(await getUserRole(uid))) {
      await safeAnswer(ctx, "🔒 البوت خاص", true);
      return;
    }
    await safeAnswer(ctx);
    const cat = ctx.match[1];
    const page = Number(ctx.match[2]);
    const records = await getPublishedProducts();
    const all = groupCatalog(records);
    const filtered = cat === "all" ? all : all.filter((i) => i.category === cat);
    const total = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    const safePage = Math.max(0, Math.min(page, total - 1));
    const chunk = filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

    const catTitles: Record<string, string> = {
      all: "◈ كل المنتجات",
      vegetables: "🥦 الخضروات",
      fruits: "🍓 الفواكه",
      specialty: "🧆 مأكولات شرقية",
    };

    const kb = new InlineKeyboard();
    for (let i = 0; i < chunk.length; i += 2) {
      const a = chunk[i];
      kb.text(`${a.emoji} ${a.ar}`.slice(0, 22), `p:${pidOf(a.key)}:all:both`);
      if (chunk[i + 1]) {
        const b = chunk[i + 1];
        kb.text(`${b.emoji} ${b.ar}`.slice(0, 22), `p:${pidOf(b.key)}:all:both`);
      }
      kb.row();
    }
    if (total > 1) {
      if (safePage > 0) kb.text("‹", `cat:${cat}:${safePage - 1}`);
      kb.text(`${safePage + 1} / ${total}`, "noop");
      if (safePage < total - 1) kb.text("›", `cat:${cat}:${safePage + 1}`);
      kb.row();
    }
    kb.text("⚡️ القائمة السريعة", `sheet:${cat}:0`).text("⌂ الرئيسية", "home");

    await safeEdit(
      ctx,
      `<b>${catTitles[cat] ?? "الأصناف"}</b>  ·  <code>${filtered.length} صنف</code>\n<blockquote><i>اختر الصنف لعرض أسعار FOB / EXW / CFR / CIF:</i></blockquote>`,
      kb
    );
  });

  bot.callbackQuery(/^p:([^:]+):([^:]+):([^:]+)$/, async (ctx) => {
    const uid = ctx.from.id;
    if (!(await getUserRole(uid))) {
      await safeAnswer(ctx, "🔒 البوت خاص", true);
      return;
    }
    await safeAnswer(ctx);
    const [, pid, pk, delCode] = ctx.match;
    const records = await getPublishedProducts();
    const catalog = groupCatalog(records);
    const item = catalog.find((c) => pidOf(c.key) === pid);
    if (!item) {
      await safeEdit(ctx, "⚠️ المنتج غير متاح حالياً.", mainMenuKb());
      return;
    }
    const itemRecs = records.filter((r) => r.itemNameEn.toLowerCase() === item.en.toLowerCase());
    const validDel = ["FOB", "EXW", "CFR", "CIF"].includes(delCode)
      ? (delCode as "FOB" | "EXW" | "CFR" | "CIF")
      : null;
    const card = formatCustomerCard(
      itemRecs,
      pk === "all" ? null : (pk as PackCode),
      validDel,
      "ar"
    );

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rows: any[][] = [];
    for (let i = 0; i < item.packs.length; i += 2) {
      const p1 = item.packs[i];
      const r = [cbBtn(`${pk === p1 ? "● " : ""}${PACK_AR[p1] ?? p1}`, `p:${pid}:${p1}:${delCode}`, pk === p1 ? "primary" : undefined)];
      if (item.packs[i + 1]) {
        const p2 = item.packs[i + 1];
        r.push(cbBtn(`${pk === p2 ? "● " : ""}${PACK_AR[p2] ?? p2}`, `p:${pid}:${p2}:${delCode}`, pk === p2 ? "primary" : undefined));
      }
      rows.push(r);
    }
    rows.push([
      cbBtn(`${delCode === "FOB" ? "● " : "💎 "}FOB`, `p:${pid}:${pk}:FOB`, delCode === "FOB" ? "primary" : undefined),
      cbBtn(`${delCode === "EXW" ? "● " : "🏭 "}EX WORK`, `p:${pid}:${pk}:EXW`, delCode === "EXW" ? "primary" : undefined),
    ]);
    rows.push([
      cbBtn(`${delCode === "CFR" ? "● " : "🚢 "}CFR`, `p:${pid}:${pk}:CFR`, delCode === "CFR" ? "primary" : undefined),
      cbBtn(`${delCode === "CIF" ? "● " : "🛡️ "}CIF`, `p:${pid}:${pk}:CIF`, delCode === "CIF" ? "primary" : undefined),
    ]);
    rows.push([
      cbBtn(`${delCode === "both" ? "● " : ""}◈ الكل (4 أسعار)`, `p:${pid}:${pk}:both`, delCode === "both" ? "success" : undefined),
      cbBtn(`${pk === "all" ? "● " : ""}📦 كل الأوزان`, `p:${pid}:all:${delCode}`, pk === "all" ? "primary" : undefined),
    ]);
    rows.push([
      cbBtn("‹ رجوع", `cat:${item.category}:0`),
      cbBtn("⌂ الرئيسية", "home"),
    ]);

    await safeEdit(ctx, card, InlineKeyboard.from(rows));
  });

  bot.callbackQuery("noop", async (ctx) => {
    await safeAnswer(ctx);
  });

  bot.on("message:text", async (ctx) => {
    const uid = ctx.from.id;
    if (!(await getUserRole(uid))) {
      await ctx.reply("🔒 البوت خاص. أرسل /start لطلب الانضمام.");
      return;
    }
    const q = parseQuery(ctx.message.text);
    if (!q.itemText) {
      await ctx.reply(
        "اكتب اسم الصنف والوزن، مثال: <code>بروكلي 2.5 cif</code>\nأو اضغط الأزرار:",
        { parse_mode: "HTML", reply_markup: mainMenuKb() }
      );
      return;
    }
    const records = await getPublishedProducts();
    const { chosen, candidates } = pickItem(findItems(q.itemText, records));
    if (!chosen) {
      if (!candidates.length) {
        await ctx.reply(`❓ مش لاقي صنف '${escHtml(q.itemText)}'.`, {
          parse_mode: "HTML",
          reply_markup: mainMenuKb(),
        });
        return;
      }
      const kb = new InlineKeyboard();
      for (const c of candidates.slice(0, 6)) {
        const label = c.records[0].itemNameAr || c.records[0].itemNameEn;
        kb.text(label.slice(0, 26), `p:${pidOf(c.itemKey)}:all:both`).row();
      }
      kb.text("⌂ الرئيسية", "home");
      await ctx.reply("🤔 <b>تقصد أنهي صنف؟ اضغط للاختيار:</b>", {
        parse_mode: "HTML",
        reply_markup: kb,
      });
      return;
    }
    const card = formatCustomerCard(chosen.records, q.pack, q.delivery, "ar");
    const pid = pidOf(chosen.itemKey);
    const pk = q.pack ?? "all";
    const del = q.delivery ?? "both";
    const kb = new InlineKeyboard()
      .text(`${del === "FOB" ? "● " : "💎 "}FOB`, `p:${pid}:${pk}:FOB`)
      .text(`${del === "EXW" ? "● " : "🏭 "}EX WORK`, `p:${pid}:${pk}:EXW`)
      .row()
      .text(`${del === "CFR" ? "● " : "🚢 "}CFR`, `p:${pid}:${pk}:CFR`)
      .text(`${del === "CIF" ? "● " : "🛡️ "}CIF`, `p:${pid}:${pk}:CIF`)
      .row()
      .text("◈ الكل (4 أسعار)", `p:${pid}:${pk}:both`)
      .text("⌂ الرئيسية", "home");

    await ctx.reply(card, { parse_mode: "HTML", reply_markup: kb });
  });

  bot.catch((err) => {
    console.error("[customer-bot] error:", err.error);
  });

  return bot;
}

export async function POST(req: NextRequest) {
  if (!verifyTelegramSecret(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) {
    return NextResponse.json({ error: "TELEGRAM_BOT_TOKEN not configured" }, { status: 500 });
  }
  const bot = buildCustomerBot(token);
  const handle = webhookCallback(bot, "std/http");
  return handle(req);
}
