import { Bot, InlineKeyboard, webhookCallback } from "grammy";
import { NextRequest, NextResponse } from "next/server";
import { hasPermission } from "@/lib/config";
import { findItems, parseQuery, pickItem, resolvePack } from "@/lib/pricing/arabic";
import { escHtml, fmtNum, formatAdminBreakdown } from "@/lib/pricing/formatter";
import { evaluateFxMove, fetchOpenErApiUsdEgp, formatFxCheckMessage } from "@/lib/pricing/fx-agent";
import { parseMarketUpdate, marketUpdateToChange } from "@/lib/pricing/market-agent";
import {
  approvePending,
  getControl,
  getPendingVersion,
  getPublishedProducts,
  getUserRole,
  rejectPending,
  runChanges,
} from "@/lib/pricing/service";
import type { CostField, PricingChange } from "@/lib/pricing/types";
import { verifyTelegramSecret } from "@/lib/telegram/verify";

export const runtime = "nodejs";
export const maxDuration = 10;

function buildAdminBot(token: string) {
  const bot = new Bot(token);

  const heldKb = () =>
    new InlineKeyboard()
      .text("✅ اعتماد", "ad:approve")
      .text("❌ رفض", "ad:reject");

  const dashboard = async () => {
    const [ctrl, recs, pending] = await Promise.all([
      getControl(),
      getPublishedProducts(),
      getPendingVersion(),
    ]);
    const bad = recs.filter((r) => !r.isValid).length;
    const pLine = pending
      ? `⏸ <b>نسخة معلّقة:</b> <code>${escHtml(pending.versionCode)}</code>`
      : "✅ لا توجد تعديلات معلّقة";
    return (
      "🛠 <b>FARM FREEZ — لوحة إدارة التسعير</b>\n" +
      "<blockquote>" +
      `📌 <b>النسخة:</b> <code>${escHtml(ctrl.currentVersion)}</code>\n` +
      `💱 <b>سعر الصرف:</b> <code>${fmtNum(ctrl.fxRate)}</code> جنيه/دولار\n` +
      `🚢 <b>مصاريف FOB:</b> <code>${fmtNum(ctrl.fobExpensesEgp, 0)}</code> جنيه/طن\n` +
      `📦 <b>الأصناف:</b> <code>${recs.length}</code> سطر · ⚠️ مشاكل: <code>${bad}</code>\n` +
      `${pLine}</blockquote>\n` +
      "<i>الأوامر: /setfx · /cost · /fob · /margin · /market · /show · /fxcheck · /pending · /approve · /reject</i>"
    );
  };

  bot.command("myid", async (ctx) => {
    await ctx.reply(`🆔 رقمك: <code>${ctx.from?.id}</code>`, { parse_mode: "HTML" });
  });

  bot.command(["start", "help"], async (ctx) => {
    const role = ctx.from ? await getUserRole(ctx.from.id) : null;
    if (!role || !["manager", "pricing", "fx", "analyst"].includes(role)) {
      await ctx.reply("⛔ غير مصرّح لك باستخدام بوت الإدارة. ابعت /myid للمدير.");
      return;
    }
    await ctx.reply(await dashboard(), { parse_mode: "HTML" });
  });

  bot.command("fxcheck", async (ctx) => {
    const role = ctx.from ? await getUserRole(ctx.from.id) : null;
    if (!hasPermission("fxcheck", role)) {
      await ctx.reply("⛔ ليس لديك صلاحية لهذا الأمر.");
      return;
    }
    const ctrl = await getControl();
    const market = await fetchOpenErApiUsdEgp();
    const chk = evaluateFxMove(market, ctrl.fxRate);
    let msg = formatFxCheckMessage(chk);
    if (chk.triggered) msg += `\n👉 للموافقة أرسل: /setfx ${chk.operational}`;
    await ctx.reply(msg);
  });

  bot.command("setfx", async (ctx) => {
    const role = ctx.from ? await getUserRole(ctx.from.id) : null;
    if (!hasPermission("setfx", role)) {
      await ctx.reply("⛔ ليس لديك صلاحية لهذا الأمر.");
      return;
    }
    const rate = Number((ctx.match ?? "").trim().replace(",", "."));
    if (!Number.isFinite(rate)) {
      await ctx.reply("الاستخدام: /setfx 54.25");
      return;
    }
    const by = ctx.from?.first_name || String(ctx.from?.id);
    const res = await runChanges([{ type: "fx", rate, reason: `تحديث يدوي بواسطة ${by}` }], by, "", false);
    await ctx.reply(res.message, res.decision === "held" ? { reply_markup: heldKb() } : undefined);
  });

  bot.command("fob", async (ctx) => {
    const role = ctx.from ? await getUserRole(ctx.from.id) : null;
    if (!hasPermission("fob", role)) {
      await ctx.reply("⛔ ليس لديك صلاحية لهذا الأمر.");
      return;
    }
    const val = Number((ctx.match ?? "").trim().replace(",", "."));
    if (!Number.isFinite(val)) {
      await ctx.reply("الاستخدام: /fob 3000");
      return;
    }
    const by = ctx.from?.first_name || String(ctx.from?.id);
    const res = await runChanges([{ type: "fob_fee", value: val, reason: `تحديث FOB بواسطة ${by}` }], by, "", false);
    await ctx.reply(res.message, res.decision === "held" ? { reply_markup: heldKb() } : undefined);
  });

  bot.command("margin", async (ctx) => {
    const role = ctx.from ? await getUserRole(ctx.from.id) : null;
    if (!hasPermission("margin", role)) {
      await ctx.reply("⛔ ليس لديك صلاحية لهذا الأمر.");
      return;
    }
    const parts = (ctx.match ?? "").trim().split(/\s+/);
    const which = Number(parts[0]) as 1 | 2;
    const pct = Number((parts[1] ?? "").replace("%", "").replace(",", "."));
    if ((which !== 1 && which !== 2) || !Number.isFinite(pct)) {
      await ctx.reply("الاستخدام: /margin 2 16");
      return;
    }
    const by = ctx.from?.first_name || String(ctx.from?.id);
    const res = await runChanges([{ type: "margin", which, value: pct / 100 }], by, "", false);
    await ctx.reply(res.message, res.decision === "held" ? { reply_markup: heldKb() } : undefined);
  });

  bot.command("cost", async (ctx) => {
    const role = ctx.from ? await getUserRole(ctx.from.id) : null;
    if (!hasPermission("cost", role)) {
      await ctx.reply("⛔ ليس لديك صلاحية لهذا الأمر.");
      return;
    }
    const args = (ctx.match ?? "").trim().split(/\s+/);
    if (args.length < 4) {
      await ctx.reply("الاستخدام: /cost بروكلي 2.5 raw 18000  أو  /cost بروكلي 2.5 raw +10%");
      return;
    }
    const valTok = args[args.length - 1].replace(",", "");
    const fieldRaw = args[args.length - 2].toLowerCase();
    const fieldMap: Record<string, CostField> = {
      raw: "raw", خام: "raw", mfg: "mfg", تصنيع: "mfg", storage: "storage", تخزين: "storage",
    };
    const field = fieldMap[fieldRaw];
    const packTok = args[args.length - 3];
    const item = args.slice(0, -3).join(" ");
    if (!field || !item) {
      await ctx.reply("الحقول المسموحة: raw | mfg | storage");
      return;
    }
    const pack = packTok.toLowerCase() === "all" ? "all" : (resolvePack(packTok) ?? "all");
    const by = ctx.from?.first_name || String(ctx.from?.id);
    const ch: PricingChange = valTok.endsWith("%")
      ? { type: "cost_pct", item, pack, field, pct: Number(valTok.slice(0, -1)) }
      : { type: "cost_set", item, pack, field, value: Number(valTok) };
    const res = await runChanges([ch], by, "", false);
    await ctx.reply(res.message, res.decision === "held" ? { reply_markup: heldKb() } : undefined);
  });

  bot.command("market", async (ctx) => {
    const role = ctx.from ? await getUserRole(ctx.from.id) : null;
    if (!hasPermission("market", role)) {
      await ctx.reply("⛔ ليس لديك صلاحية لهذا الأمر.");
      return;
    }
    const args = (ctx.match ?? "").trim().split(/\s+/);
    if (args.length < 4) {
      await ctx.reply("الاستخدام: /market بروكلي 2.5 850 950 [مصدر]");
      return;
    }
    try {
      const pIdx = args.findIndex(
        (tok, i) => i >= 1 && i <= args.length - 3 && resolvePack(tok) !== null
      );
      if (pIdx < 1) throw new Error("تعذّر فهم الوزن");
      const item = args.slice(0, pIdx).join(" ");
      const by = ctx.from?.first_name || String(ctx.from?.id);
      const u = parseMarketUpdate(item, args[pIdx], args[pIdx + 1], args[pIdx + 2], args.slice(pIdx + 3).join(" "), by);
      const res = await runChanges([marketUpdateToChange(u, by)], by, "", false);
      await ctx.reply(res.message);
    } catch (e) {
      await ctx.reply(`❌ ${e instanceof Error ? e.message : String(e)}`);
    }
  });

  bot.command("show", async (ctx) => {
    const role = ctx.from ? await getUserRole(ctx.from.id) : null;
    if (!role || !["manager", "pricing", "fx", "analyst"].includes(role)) {
      await ctx.reply("⛔ غير مصرّح لك.");
      return;
    }
    const query = (ctx.match ?? "").trim();
    if (!query) {
      await ctx.reply("الاستخدام: /show بروكلي 2.5");
      return;
    }
    const [ctrl, recs] = await Promise.all([getControl(), getPublishedProducts()]);
    const q = parseQuery(query);
    const { chosen } = pickItem(findItems(q.itemText || query, recs));
    if (!chosen) {
      await ctx.reply("❓ الصنف غير موجود أو غير محدد بدقة.");
      return;
    }
    const target = q.pack ? chosen.records.filter((r) => r.pack === q.pack) : chosen.records;
    await ctx.reply(formatAdminBreakdown(target, ctrl), { parse_mode: "HTML" });
  });

  bot.command("pending", async (ctx) => {
    const role = ctx.from ? await getUserRole(ctx.from.id) : null;
    if (!hasPermission("pending", role)) {
      await ctx.reply("⛔ ليس لديك صلاحية.");
      return;
    }
    const p = await getPendingVersion();
    if (!p) {
      await ctx.reply("✅ لا توجد نسخة معلّقة.");
      return;
    }
    await ctx.reply(
      `⏸ <b>${escHtml(p.versionCode)}</b> من ${escHtml(p.createdBy)}\nالسبب: ${escHtml(p.reason)}`,
      { parse_mode: "HTML", reply_markup: heldKb() }
    );
  });

  bot.command("approve", async (ctx) => {
    const role = ctx.from ? await getUserRole(ctx.from.id) : null;
    if (!hasPermission("approve", role)) {
      await ctx.reply("⛔ هذا الأمر للمدير فقط.");
      return;
    }
    const res = await approvePending(ctx.from?.first_name || String(ctx.from?.id));
    await ctx.reply(res.message);
  });

  bot.command("reject", async (ctx) => {
    const role = ctx.from ? await getUserRole(ctx.from.id) : null;
    if (!hasPermission("reject", role)) {
      await ctx.reply("⛔ هذا الأمر للمدير فقط.");
      return;
    }
    const res = await rejectPending(ctx.from?.first_name || String(ctx.from?.id));
    await ctx.reply(res.message);
  });

  bot.callbackQuery("ad:approve", async (ctx) => {
    const role = await getUserRole(ctx.from.id);
    if (!hasPermission("approve", role)) {
      await ctx.answerCallbackQuery({ text: "⛔ للمدير فقط", show_alert: true });
      return;
    }
    const res = await approvePending(ctx.from.first_name || String(ctx.from.id));
    await ctx.answerCallbackQuery("✅ تم الاعتماد");
    await ctx.editMessageText(res.message);
  });

  bot.callbackQuery("ad:reject", async (ctx) => {
    const role = await getUserRole(ctx.from.id);
    if (!hasPermission("reject", role)) {
      await ctx.answerCallbackQuery({ text: "⛔ للمدير فقط", show_alert: true });
      return;
    }
    const res = await rejectPending(ctx.from.first_name || String(ctx.from.id));
    await ctx.answerCallbackQuery("❌ تم الرفض");
    await ctx.editMessageText(res.message);
  });

  bot.catch((err) => {
    console.error("[admin-bot] error:", err.error);
  });

  return bot;
}

export async function POST(req: NextRequest) {
  if (!verifyTelegramSecret(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const token = process.env.TELEGRAM_ADMIN_BOT_TOKEN?.trim();
  if (!token) {
    return NextResponse.json({ error: "TELEGRAM_ADMIN_BOT_TOKEN not configured" }, { status: 500 });
  }
  const bot = buildAdminBot(token);
  const handle = webhookCallback(bot, "std/http");
  return handle(req);
}
