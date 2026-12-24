import { Bot, InlineKeyboard, webhookCallback } from "grammy";
import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import type { PackCode } from "@/db/schema";
import { findItems, parseQuery, pickItem } from "@/lib/pricing/arabic";
import { escHtml, formatCustomerCard, groupCatalog } from "@/lib/pricing/formatter";
import { getPublishedProducts, getUserRole } from "@/lib/pricing/service";
import { verifyTelegramSecret } from "@/lib/telegram/verify";
import { createHash } from "node:crypto";

export const runtime = "nodejs";
export const maxDuration = 10;

const PAGE_SIZE = 8;
const pidOf = (key: string) => createHash("sha1").update(key).digest("hex").slice(0, 10);

function buildCustomerBot(token: string) {
  const bot = new Bot(token);

  const mainMenuKb = () =>
    new InlineKeyboard()
      .text("🥦 الخضروات", "cat:vegetables:0")
      .text("🍓 الفواكه", "cat:fruits:0")
      .row()
      .text("🧆 شرقية", "cat:specialty:0")
      .text("◈ كل المنتجات", "cat:all:0");

  const welcomeText = () =>
    "🌿 <b>FARM FREEZ</b>  ·  <i>Export Price Desk</i>\n" +
    "<blockquote>الشركة العربية للدواجن والتبريد والتعبئة\n" +
    "أسعار التصدير المباشرة للطن — <b>USD / طن</b></blockquote>\n" +
    "<i>تصفّح الأقسام بالأسفل أو اكتب اسم أي صنف والوزن:</i>";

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
    await ctx.reply(welcomeText(), { parse_mode: "HTML", reply_markup: mainMenuKb() });
  });

  bot.callbackQuery("reqaccess", async (ctx) => {
    await ctx.answerCallbackQuery("📩 تم إرسال الطلب");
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
    await ctx.editMessageText(
      "⏳ <b>تم إرسال طلبك للإدارة</b>\n<blockquote>سيصلك إشعار فور الموافقة.</blockquote>",
      { parse_mode: "HTML" }
    );
  });

  bot.callbackQuery("home", async (ctx) => {
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(welcomeText(), { parse_mode: "HTML", reply_markup: mainMenuKb() });
  });

  bot.callbackQuery(/^cat:([^:]+):(\d+)$/, async (ctx) => {
    const uid = ctx.from.id;
    if (!(await getUserRole(uid))) {
      await ctx.answerCallbackQuery({ text: "🔒 البوت خاص", show_alert: true });
      return;
    }
    await ctx.answerCallbackQuery();
    const cat = ctx.match[1];
    const page = Number(ctx.match[2]);
    const records = await getPublishedProducts();
    const all = groupCatalog(records);
    const filtered = cat === "all" ? all : all.filter((i) => i.category === cat);
    const total = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    const safePage = Math.max(0, Math.min(page, total - 1));
    const chunk = filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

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
    kb.text("⌂ الرئيسية", "home");

    await ctx.editMessageText(`<b>الأصناف (${filtered.length})</b>\n<blockquote>اختر الصنف:</blockquote>`, {
      parse_mode: "HTML",
      reply_markup: kb,
    });
  });

  bot.callbackQuery(/^p:([^:]+):([^:]+):([^:]+)$/, async (ctx) => {
    const uid = ctx.from.id;
    if (!(await getUserRole(uid))) {
      await ctx.answerCallbackQuery({ text: "🔒 البوت خاص", show_alert: true });
      return;
    }
    await ctx.answerCallbackQuery();
    const [, pid, pk, delCode] = ctx.match;
    const records = await getPublishedProducts();
    const catalog = groupCatalog(records);
    const item = catalog.find((c) => pidOf(c.key) === pid);
    if (!item) {
      await ctx.editMessageText("⚠️ المنتج غير متاح.", { reply_markup: mainMenuKb() });
      return;
    }
    const itemRecs = records.filter((r) => r.itemNameEn.toLowerCase() === item.en.toLowerCase());
    const card = formatCustomerCard(
      itemRecs,
      pk === "all" ? null : (pk as PackCode),
      delCode === "both" ? null : (delCode as "FOB" | "EXW" | "CFR" | "CIF"),
      "ar"
    );
    const kb = new InlineKeyboard();
    for (let i = 0; i < item.packs.length; i += 2) {
      const p1 = item.packs[i];
      kb.text(`${pk === p1 ? "● " : ""}${p1}`, `p:${pid}:${p1}:${delCode}`);
      if (item.packs[i + 1]) {
        const p2 = item.packs[i + 1];
        kb.text(`${pk === p2 ? "● " : ""}${p2}`, `p:${pid}:${p2}:${delCode}`);
      }
      kb.row();
    }
    kb.text(`${delCode === "FOB" ? "● " : ""}FOB`, `p:${pid}:${pk}:FOB`)
      .text(`${delCode === "EXW" ? "● " : ""}EX WORK`, `p:${pid}:${pk}:EXW`)
      .row()
      .text(`${delCode === "CFR" ? "● " : ""}CFR`, `p:${pid}:${pk}:CFR`)
      .text(`${delCode === "CIF" ? "● " : ""}CIF`, `p:${pid}:${pk}:CIF`)
      .row()
      .text(`${delCode === "both" ? "● " : ""}الكل (4 أسعار)`, `p:${pid}:${pk}:both`)
      .row()
      .text(`${pk === "all" ? "● " : ""}◈ كل الأوزان`, `p:${pid}:all:${delCode}`)
      .row()
      .text("‹ رجوع", `cat:${item.category}:0`)
      .text("⌂ الرئيسية", "home");

    await ctx.editMessageText(card, { parse_mode: "HTML", reply_markup: kb });
  });

  bot.callbackQuery("noop", async (ctx) => {
    await ctx.answerCallbackQuery();
  });

  bot.on("message:text", async (ctx) => {
    const uid = ctx.from.id;
    if (!(await getUserRole(uid))) {
      await ctx.reply("🔒 البوت خاص. أرسل /start لطلب الانضمام.");
      return;
    }
    const q = parseQuery(ctx.message.text);
    if (!q.itemText) {
      await ctx.reply("اكتب اسم الصنف والوزن، مثال: <code>بروكلي 2.5</code>", { parse_mode: "HTML" });
      return;
    }
    const records = await getPublishedProducts();
    const { chosen, candidates } = pickItem(findItems(q.itemText, records));
    if (!chosen) {
      if (!candidates.length) {
        await ctx.reply(`❓ مش لاقي صنف '${escHtml(q.itemText)}'.`, { parse_mode: "HTML" });
        return;
      }
      const opts = candidates
        .map((c) => `• ${escHtml(c.records[0].itemNameAr || c.records[0].itemNameEn)}`)
        .join("\n");
      await ctx.reply(`🤔 <b>تقصد أنهي صنف؟</b>\n${opts}`, { parse_mode: "HTML" });
      return;
    }
    const card = formatCustomerCard(chosen.records, q.pack, q.delivery, "ar");
    await ctx.reply(card, {
      parse_mode: "HTML",
      reply_markup: new InlineKeyboard().text("◈ كل المنتجات", "cat:all:0").text("⌂ الرئيسية", "home"),
    });
  });

  bot.catch((err) => {
    console.error("[customer-bot] error:", err.error);
  });

  // Unused imports kept ready for member cart/watch extensions
  void and;
  void eq;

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
