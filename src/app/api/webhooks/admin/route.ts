import { Bot, type Context, InlineKeyboard, InputFile, webhookCallback } from "grammy";
import { and, desc, eq } from "drizzle-orm";
import ExcelJS from "exceljs";
import { NextRequest, NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { getDb, schema } from "@/db";
import type { PackCode, UserRole } from "@/db/schema";
import { hasPermission } from "@/lib/config";
import { findItems, parseQuery, pickItem, resolvePack } from "@/lib/pricing/arabic";
import { escHtml, fmtNum, formatAdminBreakdown, groupCatalog } from "@/lib/pricing/formatter";
import { evaluateFxMove, fetchOpenErApiUsdEgp, formatFxCheckMessage } from "@/lib/pricing/fx-agent";
import { marketUpdateToChange, parseMarketUpdate } from "@/lib/pricing/market-agent";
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

const PAGE_SIZE = 8;
const PACK_AR: Record<string, string> = {
  "400g": "400 جم",
  "1kg": "1 كيلو",
  "2.5kg": "2.5 كيلو",
  bulk: "بالك 10ك",
};
const FIELD_AR: Record<CostField, string> = {
  raw: "سعر الخام",
  mfg: "تكلفة التصنيع",
  storage: "تكلفة التخزين",
};

const pidOf = (key: string) => createHash("sha1").update(key).digest("hex").slice(0, 10);

interface AdminSession {
  mode: string;
  itemEn?: string;
  itemAr?: string;
  pack?: PackCode | "all";
  field?: CostField;
  which?: 1 | 2;
  raw?: number;
  mfg?: number;
  storage?: number;
}

async function getSession(chatId: number): Promise<AdminSession | null> {
  const db = getDb();
  const rows = await db
    .select()
    .from(schema.botSessions)
    .where(and(eq(schema.botSessions.botName, "admin"), eq(schema.botSessions.chatId, chatId)))
    .limit(1);
  if (!rows.length) return null;
  return rows[0].stateJson as unknown as AdminSession;
}

async function setSession(chatId: number, state: AdminSession) {
  const db = getDb();
  await db
    .insert(schema.botSessions)
    .values({
      botName: "admin",
      chatId,
      step: state.mode,
      stateJson: state as unknown as Record<string, unknown>,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [schema.botSessions.botName, schema.botSessions.chatId],
      set: {
        step: state.mode,
        stateJson: state as unknown as Record<string, unknown>,
        updatedAt: new Date(),
      },
    });
}

async function clearSession(chatId: number) {
  const db = getDb();
  await db
    .delete(schema.botSessions)
    .where(and(eq(schema.botSessions.botName, "admin"), eq(schema.botSessions.chatId, chatId)));
}

async function safeAnswer(ctx: Context, text?: string, showAlert = false) {
  try {
    await ctx.answerCallbackQuery(text ? { text, show_alert: showAlert } : undefined);
  } catch {
    // Ignore expired callbacks
  }
}

async function safeEdit(ctx: Context, text: string, replyMarkup?: InlineKeyboard) {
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
      // Ignore unreachable chat
    }
  }
}

function isAdminRole(role: UserRole | null): boolean {
  return Boolean(role && ["manager", "pricing", "fx", "analyst"].includes(role));
}

async function buildExcelBuffer(): Promise<{ buffer: Buffer; filename: string }> {
  const db = getDb();
  const [ctrl, recs, logs] = await Promise.all([
    getControl(),
    getPublishedProducts(),
    db.select().from(schema.changeLog).orderBy(desc(schema.changeLog.timestamp)).limit(300),
  ]);

  const wb = new ExcelJS.Workbook();
  wb.creator = "FARM FREEZ Pricing Team";

  const cp = wb.addWorksheet("Control_Panel", { views: [{ rightToLeft: true }] });
  cp.addRow(["لوحة التحكم الرئيسية - Control Panel"]);
  cp.addRow(["سعر الصرف (جنيه/دولار)", ctrl.fxRate]);
  cp.addRow(["هامش الربح 1", ctrl.margin1]);
  cp.addRow(["هامش الربح 2", ctrl.margin2]);
  cp.addRow(["مصاريف FOB (جنيه/طن)", ctrl.fobExpensesEgp]);
  cp.addRow(["النسخة الحالية", ctrl.currentVersion]);

  const ml = wb.addWorksheet("Master_Lookup", { views: [{ rightToLeft: true }] });
  ml.addRow([
    "المفتاح", "Item", "الصنف", "العبوة", "الحالة",
    "الخام (EGP)", "التصنيع (EGP)", "التعبئة (EGP)", "التخزين (EGP)", "الإجمالي (EGP)",
    "مصاريف FOB ($)", "FOB 10%", "FOB 15%", "EXW 10%", "EXW 15%",
    "CFR 10%", "CFR 15%", "CIF 10%", "CIF 15%",
    "سوق من", "سوق إلى", "النسخة",
  ]);
  ml.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ml.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF144530" } };

  for (const r of recs) {
    ml.addRow([
      r.productKey, r.itemNameEn, r.itemNameAr, r.packLabelAr, r.isValid ? "OK" : "⚠ غير متاح",
      r.rawCost, r.mfgCost, r.packagingCost, r.storageCost, r.totalEgp,
      r.fobFeeUsd, r.fobM1, r.fobM2, r.exwM1, r.exwM2,
      r.cfrM1 ?? null, r.cfrM2 ?? null, r.cifM1 ?? null, r.cifM2 ?? null,
      r.mktLow, r.mktHigh, ctrl.currentVersion,
    ]);
  }

  const cl = wb.addWorksheet("Change_Log", { views: [{ rightToLeft: true }] });
  cl.addRow(["التاريخ", "الوكيل", "النسخة", "العبوة", "الصنف", "التسليم", "القديم", "الجديد", "الفرق", "النسبة %", "تنبيه", "السبب"]);
  cl.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  cl.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF144530" } };
  for (const l of logs) {
    cl.addRow([
      l.timestamp.toISOString(), l.agent, l.versionCode, l.sheetOrPack, l.item, l.delivery,
      l.oldPrice, l.newPrice, l.diff, l.pctChange / 100, l.alertFlag ? "ALERT" : "", l.reason,
    ]);
  }

  const arr = await wb.xlsx.writeBuffer();
  return {
    buffer: Buffer.from(arr),
    filename: `FarmFreez_Pricing_${ctrl.currentVersion}.xlsx`,
  };
}

function buildAdminBot(token: string) {
  const bot = new Bot(token);

  const backKb = () => new InlineKeyboard().text("‹ رجوع للوحة التحكم", "aw:home");

  const heldKb = () =>
    new InlineKeyboard()
      .text("✅ اعتماد ونشر", "ad:approve")
      .text("❌ رفض", "ad:reject")
      .row()
      .text("‹ رجوع للوحة التحكم", "aw:home");

  const dashboardKb = () =>
    new InlineKeyboard()
      .text("💱 سعر الصرف", "aw:fx")
      .text("🚢 مصاريف FOB", "aw:fob")
      .row()
      .text("🌾 تعديل الخام", "aw:pick:raw:0")
      .text("🏭 التصنيع", "aw:pick:mfg:0")
      .row()
      .text("❄️ التخزين", "aw:pick:storage:0")
      .text("📦 التعبئة", "aw:pkg")
      .row()
      .text("📈 الهوامش", "aw:margin")
      .text("🔎 تفصيل صنف", "aw:pick:show:0")
      .row()
      .text("⏸ المعلّقات", "aw:pending")
      .text("⚠️ المشاكل", "aw:issues")
      .row()
      .text("📝 التعديلات", "aw:log")
      .text("✏️ تعديل اسم صنف", "aw:pick:rename:0")
      .row()
      .text("🥗 نسب الخلطات", "aw:pick:mix:0")
      .text("🔍 فحص الدولار", "aw:fxcheck")
      .row()
      .text("📥 تنزيل Excel", "aw:excel")
      .text("➕ إضافة منتج جديد", "aw:add");

  const dashboardText = async () => {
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
      "<i>اختر إجراءً من الأزرار بالأسفل أو اكتب طلبك مباشرة:</i>"
    );
  };

  const renderProductPicker = async (action: string, page: number) => {
    const recs = await getPublishedProducts();
    const items = groupCatalog(recs);
    const total = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
    const safePage = Math.max(0, Math.min(page, total - 1));
    const chunk = items.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

    const titles: Record<string, string> = {
      raw: "🌾 <b>تعديل سعر الخام</b>",
      mfg: "🏭 <b>تعديل تكلفة التصنيع</b>",
      storage: "❄️ <b>تعديل تكلفة التخزين</b>",
      show: "🔎 <b>تفصيل صنف (تكلفة + أسعار)</b>",
      rename: "✏️ <b>تعديل اسم صنف</b>",
      mix: "🥗 <b>تعديل نسب الخلطات</b>",
    };

    const kb = new InlineKeyboard();
    for (let i = 0; i < chunk.length; i += 2) {
      const a = chunk[i];
      kb.text(`${a.emoji} ${a.ar}`.slice(0, 22), `aw:item:${action}:${pidOf(a.key)}`);
      if (chunk[i + 1]) {
        const b = chunk[i + 1];
        kb.text(`${b.emoji} ${b.ar}`.slice(0, 22), `aw:item:${action}:${pidOf(b.key)}`);
      }
      kb.row();
    }
    if (total > 1) {
      if (safePage > 0) kb.text("‹", `aw:pick:${action}:${safePage - 1}`);
      kb.text(`${safePage + 1} / ${total}`, "aw:noop");
      if (safePage < total - 1) kb.text("›", `aw:pick:${action}:${safePage + 1}`);
      kb.row();
    }
    kb.text("‹ رجوع للوحة التحكم", "aw:home");

    const text = `${titles[action] ?? "اختر صنفاً"}\n<blockquote><i>اختر الصنف المطلوب (صفحة ${safePage + 1} من ${total}):</i></blockquote>`;
    return { text, kb };
  };

  // ---------------- Commands ----------------
  bot.command("myid", async (ctx) => {
    await ctx.reply(`🆔 رقمك: <code>${ctx.from?.id}</code>`, { parse_mode: "HTML" });
  });

  bot.command(["start", "help"], async (ctx) => {
    const uid = ctx.from?.id;
    const role = uid ? await getUserRole(uid) : null;
    if (!uid || !isAdminRole(role)) {
      await ctx.reply("⛔ غير مصرّح لك باستخدام بوت الإدارة. ابعت /myid للمدير.");
      return;
    }
    await clearSession(uid);
    await ctx.reply(await dashboardText(), { parse_mode: "HTML", reply_markup: dashboardKb() });
  });

  bot.command("cancel", async (ctx) => {
    if (ctx.from) await clearSession(ctx.from.id);
    await ctx.reply("تم الإلغاء.", { reply_markup: backKb() });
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
    const kb = new InlineKeyboard();
    if (chk.triggered) kb.text(`✅ اعتماد ${chk.operational}`, `aw:applyfx:${chk.operational}`).row();
    kb.text("‹ رجوع للوحة التحكم", "aw:home");
    await ctx.reply(formatFxCheckMessage(chk), { reply_markup: kb });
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
    await ctx.reply(res.message, { reply_markup: res.decision === "held" ? heldKb() : backKb() });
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
    await ctx.reply(res.message, { reply_markup: res.decision === "held" ? heldKb() : backKb() });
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
    await ctx.reply(res.message, { reply_markup: res.decision === "held" ? heldKb() : backKb() });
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
    await ctx.reply(res.message, { reply_markup: res.decision === "held" ? heldKb() : backKb() });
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
      await ctx.reply(res.message, { reply_markup: backKb() });
    } catch (e) {
      await ctx.reply(`❌ ${e instanceof Error ? e.message : String(e)}`, { reply_markup: backKb() });
    }
  });

  bot.command("show", async (ctx) => {
    const role = ctx.from ? await getUserRole(ctx.from.id) : null;
    if (!isAdminRole(role)) {
      await ctx.reply("⛔ غير مصرّح لك.");
      return;
    }
    const query = (ctx.match ?? "").trim();
    if (!query) {
      const { text, kb } = await renderProductPicker("show", 0);
      await ctx.reply(text, { parse_mode: "HTML", reply_markup: kb });
      return;
    }
    const [ctrl, recs] = await Promise.all([getControl(), getPublishedProducts()]);
    const q = parseQuery(query);
    const { chosen } = pickItem(findItems(q.itemText || query, recs));
    if (!chosen) {
      await ctx.reply("❓ الصنف غير موجود أو غير محدد بدقة.", { reply_markup: backKb() });
      return;
    }
    const target = q.pack ? chosen.records.filter((r) => r.pack === q.pack) : chosen.records;
    await ctx.reply(formatAdminBreakdown(target, ctrl), { parse_mode: "HTML", reply_markup: backKb() });
  });

  bot.command("pending", async (ctx) => {
    const role = ctx.from ? await getUserRole(ctx.from.id) : null;
    if (!hasPermission("pending", role)) {
      await ctx.reply("⛔ ليس لديك صلاحية.");
      return;
    }
    const p = await getPendingVersion();
    if (!p) {
      await ctx.reply("✅ لا توجد نسخة معلّقة.", { reply_markup: backKb() });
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
    await ctx.reply(res.message, { reply_markup: backKb() });
  });

  bot.command("reject", async (ctx) => {
    const role = ctx.from ? await getUserRole(ctx.from.id) : null;
    if (!hasPermission("reject", role)) {
      await ctx.reply("⛔ هذا الأمر للمدير فقط.");
      return;
    }
    const res = await rejectPending(ctx.from?.first_name || String(ctx.from?.id));
    await ctx.reply(res.message, { reply_markup: backKb() });
  });

  // ---------------- Interactive Dashboard Callbacks ----------------
  bot.callbackQuery("aw:noop", async (ctx) => safeAnswer(ctx));

  bot.callbackQuery("aw:home", async (ctx) => {
    await safeAnswer(ctx);
    const uid = ctx.from.id;
    if (!isAdminRole(await getUserRole(uid))) return;
    await clearSession(uid);
    await safeEdit(ctx, await dashboardText(), dashboardKb());
  });

  bot.callbackQuery("aw:fx", async (ctx) => {
    const uid = ctx.from.id;
    if (!hasPermission("setfx", await getUserRole(uid))) {
      await safeAnswer(ctx, "⛔ ليس لديك صلاحية", true);
      return;
    }
    await safeAnswer(ctx);
    const ctrl = await getControl();
    await setSession(uid, { mode: "fx" });
    await safeEdit(
      ctx,
      `💱 <b>تعديل سعر الصرف</b>\n<blockquote>السعر الحالي: <code>${fmtNum(ctrl.fxRate)}</code> جنيه/دولار\n\nاكتب سعر الصرف الجديد الآن (مثال: <code>54.25</code>):</blockquote>`,
      backKb()
    );
  });

  bot.callbackQuery("aw:fob", async (ctx) => {
    const uid = ctx.from.id;
    if (!hasPermission("fob", await getUserRole(uid))) {
      await safeAnswer(ctx, "⛔ ليس لديك صلاحية", true);
      return;
    }
    await safeAnswer(ctx);
    const ctrl = await getControl();
    await setSession(uid, { mode: "fob" });
    await safeEdit(
      ctx,
      `🚢 <b>تعديل مصاريف FOB</b>\n<blockquote>القيمة الحالية: <code>${fmtNum(ctrl.fobExpensesEgp, 0)}</code> جنيه/طن\n\nاكتب مصاريف FOB الجديدة بالجنيه/طن (مثال: <code>2800</code>):</blockquote>`,
      backKb()
    );
  });

  bot.callbackQuery("aw:pkg", async (ctx) => {
    const uid = ctx.from.id;
    if (!hasPermission("cost", await getUserRole(uid))) {
      await safeAnswer(ctx, "⛔ ليس لديك صلاحية", true);
      return;
    }
    await safeAnswer(ctx);
    const kb = new InlineKeyboard()
      .text("400 جم", "aw:pkg:400g")
      .text("1 كيلو", "aw:pkg:1kg")
      .row()
      .text("2.5 كيلو", "aw:pkg:2.5kg")
      .text("بالك 10ك", "aw:pkg:bulk")
      .row()
      .text("‹ رجوع للوحة التحكم", "aw:home");
    await safeEdit(
      ctx,
      "📦 <b>تحديث تكلفة التعبئة (لكل الأصناف)</b>\n<blockquote>اختر العبوة التي تريد تحديث تكلفة تعبئتها لجميع الأصناف:</blockquote>",
      kb
    );
  });

  bot.callbackQuery(/^aw:pkg:(400g|1kg|2\.5kg|bulk)$/, async (ctx) => {
    const uid = ctx.from.id;
    if (!hasPermission("cost", await getUserRole(uid))) {
      await safeAnswer(ctx, "⛔ ليس لديك صلاحية", true);
      return;
    }
    await safeAnswer(ctx);
    const pack = ctx.match[1] as PackCode;
    const recs = await getPublishedProducts();
    const sample = recs.find((r) => r.pack === pack && r.packagingCost !== null);
    await setSession(uid, { mode: "pkg_pack", pack });
    await safeEdit(
      ctx,
      `📦 <b>تكلفة التعبئة — ${PACK_AR[pack]}</b>\n` +
        `<blockquote>القيمة الحالية: <code>${fmtNum(sample?.packagingCost ?? null, 2)}</code> جنيه/طن\n\n` +
        "اكتب تكلفة التعبئة الجديدة بالجنيه/طن (مثال: <code>5600</code>):\n" +
        "<i>سيتم تطبيقها على جميع أصناف هذه العبوة وإعادة حساب كل الأسعار تلقائياً.</i></blockquote>",
      backKb()
    );
  });

  bot.callbackQuery("aw:margin", async (ctx) => {
    const uid = ctx.from.id;
    if (!hasPermission("margin", await getUserRole(uid))) {
      await safeAnswer(ctx, "⛔ ليس لديك صلاحية", true);
      return;
    }
    await safeAnswer(ctx);
    const ctrl = await getControl();
    const kb = new InlineKeyboard()
      .text(`هامش 1 (${Number((ctrl.margin1 * 100).toFixed(2))}%)`, "aw:margin:1")
      .text(`هامش 2 (${Number((ctrl.margin2 * 100).toFixed(2))}%)`, "aw:margin:2")
      .row()
      .text("‹ رجوع للوحة التحكم", "aw:home");
    await safeEdit(ctx, "📈 <b>تعديل هوامش الربح</b>\n<blockquote>اختر الهامش الذي تريد تعديله:</blockquote>", kb);
  });

  bot.callbackQuery(/^aw:margin:(1|2)$/, async (ctx) => {
    const uid = ctx.from.id;
    if (!hasPermission("margin", await getUserRole(uid))) {
      await safeAnswer(ctx, "⛔ ليس لديك صلاحية", true);
      return;
    }
    await safeAnswer(ctx);
    const which = Number(ctx.match[1]) as 1 | 2;
    await setSession(uid, { mode: "margin", which });
    await safeEdit(
      ctx,
      `📈 <b>تعديل هامش ${which}</b>\n<blockquote>اكتب النسبة المئوية الجديدة الآن (مثال: <code>15</code> أو <code>12.5</code>):</blockquote>`,
      backKb()
    );
  });

  bot.callbackQuery(/^aw:pick:([^:]+):(\d+)$/, async (ctx) => {
    const uid = ctx.from.id;
    const role = await getUserRole(uid);
    if (!isAdminRole(role)) {
      await safeAnswer(ctx, "⛔ غير مصرّح لك", true);
      return;
    }
    await safeAnswer(ctx);
    const { text, kb } = await renderProductPicker(ctx.match[1], Number(ctx.match[2]));
    await safeEdit(ctx, text, kb);
  });

  bot.callbackQuery(/^aw:item:([^:]+):([^:]+)$/, async (ctx) => {
    const uid = ctx.from.id;
    const role = await getUserRole(uid);
    if (!isAdminRole(role)) {
      await safeAnswer(ctx, "⛔ غير مصرّح لك", true);
      return;
    }
    await safeAnswer(ctx);
    const [, action, pid] = ctx.match;
    const [ctrl, recs] = await Promise.all([getControl(), getPublishedProducts()]);
    const catalog = groupCatalog(recs);
    const item = catalog.find((c) => pidOf(c.key) === pid);
    if (!item) {
      await safeEdit(ctx, "⚠️ الصنف غير موجود.", backKb());
      return;
    }

    if (action === "show") {
      const target = recs.filter((r) => r.itemNameEn.toLowerCase() === item.en.toLowerCase());
      const kb = new InlineKeyboard()
        .text("🌾 تعديل الخام", `aw:item:raw:${pid}`)
        .text("🏭 التصنيع", `aw:item:mfg:${pid}`)
        .row()
        .text("❄️ التخزين", `aw:item:storage:${pid}`)
        .text("✏️ تعديل الاسم", `aw:item:rename:${pid}`)
        .row()
        .text("🥗 نسب الخلطة", `aw:item:mix:${pid}`)
        .row()
        .text("‹ رجوع", "aw:pick:show:0")
        .text("⌂ اللوحة", "aw:home");
      await safeEdit(ctx, formatAdminBreakdown(target, ctrl), kb);
      return;
    }

    if (action === "rename") {
      if (!hasPermission("rename_product", role)) {
        await safeAnswer(ctx, "⛔ ليس لديك صلاحية", true);
        return;
      }
      await setSession(uid, { mode: "rename", itemEn: item.en, itemAr: item.ar });
      await safeEdit(
        ctx,
        `✏️ <b>تعديل اسم الصنف</b>\n<blockquote>الحالي: <b>${escHtml(item.ar)}</b> · <i>${escHtml(item.en)}</i>\n\n` +
          "اكتب الاسم الجديد:\n" +
          "• بالعربي فقط (مثال: <code>فراولة درجة أولى</code>)\n" +
          "• أو إنجليزي | عربي (مثال: <code>Strawberry Grade 1 | فراولة درجة 1</code>)</blockquote>",
        backKb()
      );
      return;
    }

    // For raw / mfg / storage / mix -> choose pack first
    const kb = new InlineKeyboard();
    for (let i = 0; i < item.packs.length; i += 2) {
      const p1 = item.packs[i];
      kb.text(PACK_AR[p1] ?? p1, `aw:pack:${action}:${pid}:${p1}`);
      if (item.packs[i + 1]) {
        const p2 = item.packs[i + 1];
        kb.text(PACK_AR[p2] ?? p2, `aw:pack:${action}:${pid}:${p2}`);
      }
      kb.row();
    }
    kb.text("◈ كل الأوزان", `aw:pack:${action}:${pid}:all`)
      .row()
      .text("‹ رجوع", `aw:pick:${action}:0`)
      .text("⌂ اللوحة", "aw:home");

    const title = action === "mix" ? "🥗 نسب الخلطة" : `تعديل ${FIELD_AR[action as CostField] ?? action}`;
    await safeEdit(
      ctx,
      `<b>${title}: ${escHtml(item.ar)}</b>\n<blockquote>اختر الوزن المطلوب:</blockquote>`,
      kb
    );
  });

  bot.callbackQuery(/^aw:pack:([^:]+):([^:]+):([^:]+)$/, async (ctx) => {
    const uid = ctx.from.id;
    const role = await getUserRole(uid);
    if (!hasPermission("cost", role)) {
      await safeAnswer(ctx, "⛔ ليس لديك صلاحية", true);
      return;
    }
    await safeAnswer(ctx);
    const [, action, pid, pk] = ctx.match;
    const recs = await getPublishedProducts();
    const item = groupCatalog(recs).find((c) => pidOf(c.key) === pid);
    if (!item) {
      await safeEdit(ctx, "⚠️ الصنف غير موجود.", backKb());
      return;
    }
    const packLabel = pk === "all" ? "◈ كل الأوزان" : (PACK_AR[pk] ?? pk);

    if (action === "mix") {
      await setSession(uid, { mode: "mix", itemEn: item.en, itemAr: item.ar, pack: pk as PackCode | "all" });
      await safeEdit(
        ctx,
        `🥗 <b>خلطة: ${escHtml(item.ar)}</b> (${packLabel})\n` +
          "<blockquote>ابعت المكوّنات والنسب (كل مكوّن في سطر، المجموع <b>100%</b>):\n\n" +
          "<code>بسلة حلوة 40%\nجزر 60%</code>\n\n" +
          "أو مثال لـ 4 أصناف:\n" +
          "<code>بسلة حلوة 25\nجزر 40\nذرة حلوة 20\nفاصوليا خضراء 15</code></blockquote>",
        backKb()
      );
      return;
    }

    const field = action as CostField;
    const sample = recs.find(
      (r) => r.itemNameEn.toLowerCase() === item.en.toLowerCase() && (pk === "all" || r.pack === pk)
    );
    const curVal =
      sample && field === "raw"
        ? sample.rawCost
        : sample && field === "mfg"
          ? sample.mfgCost
          : sample?.storageCost ?? null;

    await setSession(uid, { mode: "cost", itemEn: item.en, itemAr: item.ar, pack: pk as PackCode | "all", field });
    await safeEdit(
      ctx,
      `<b>${FIELD_AR[field]}: ${escHtml(item.ar)}</b> (${packLabel})\n` +
        `<blockquote>القيمة الحالية: <code>${fmtNum(curVal, 0)}</code> جنيه/طن\n\n` +
        "اكتب السعر الجديد بالجنيه/طن (مثال: <code>16500</code>)\n" +
        "أو نسبة تعديل (مثال: <code>+5%</code> أو <code>-3%</code>):</blockquote>",
      backKb()
    );
  });

  bot.callbackQuery("aw:add", async (ctx) => {
    const uid = ctx.from.id;
    if (!hasPermission("add_product", await getUserRole(uid))) {
      await safeAnswer(ctx, "⛔ ليس لديك صلاحية", true);
      return;
    }
    await safeAnswer(ctx);
    await setSession(uid, { mode: "add_en" });
    await safeEdit(
      ctx,
      "➕ <b>إضافة منتج جديد</b> (خطوة 1 من 5)\n<blockquote>اكتب <b>اسم المنتج بالإنجليزي</b>:\nمثال: <code>Green Peas Extra</code></blockquote>",
      backKb()
    );
  });

  bot.callbackQuery("aw:pending", async (ctx) => {
    const role = await getUserRole(ctx.from.id);
    if (!hasPermission("pending", role)) {
      await safeAnswer(ctx, "⛔ ليس لديك صلاحية", true);
      return;
    }
    await safeAnswer(ctx);
    const p = await getPendingVersion();
    if (!p) {
      await safeEdit(ctx, "✅ لا توجد تعديلات معلّقة حالياً.", backKb());
      return;
    }
    const alerts = (p.alertsJson ?? []).slice(0, 8).map((a) => `• ${escHtml(a)}`).join("\n");
    await safeEdit(
      ctx,
      `⏸ <b>نسخة معلّقة: ${escHtml(p.versionCode)}</b>\n` +
        `<blockquote>بواسطة: ${escHtml(p.createdBy)}\nالسبب: ${escHtml(p.reason)}${alerts ? `\n\n${alerts}` : ""}</blockquote>`,
      heldKb()
    );
  });

  bot.callbackQuery("aw:issues", async (ctx) => {
    if (!isAdminRole(await getUserRole(ctx.from.id))) {
      await safeAnswer(ctx, "⛔ غير مصرّح لك", true);
      return;
    }
    await safeAnswer(ctx);
    const recs = await getPublishedProducts();
    const bad = recs.filter((r) => !r.isValid);
    if (!bad.length) {
      await safeEdit(ctx, "✅ كل الأصناف صالحة ولا توجد مشاكل بيانات!", backKb());
      return;
    }
    const lines = bad
      .slice(0, 20)
      .map((r) => `• <b>${escHtml(r.itemNameEn)}</b> [${escHtml(r.packLabelAr)}]: ${escHtml(r.issues.join("، "))}`);
    await safeEdit(
      ctx,
      `⚠️ <b>أصناف بها مشاكل بيانات (${bad.length})</b>\n<blockquote>${lines.join("\n")}</blockquote>`,
      backKb()
    );
  });

  bot.callbackQuery("aw:log", async (ctx) => {
    if (!isAdminRole(await getUserRole(ctx.from.id))) {
      await safeAnswer(ctx, "⛔ غير مصرّح لك", true);
      return;
    }
    await safeAnswer(ctx);
    const db = getDb();
    const logs = await db
      .select()
      .from(schema.changeLog)
      .orderBy(desc(schema.changeLog.timestamp))
      .limit(10);
    if (!logs.length) {
      await safeEdit(ctx, "📝 لا توجد تعديلات مسجّلة بعد.", backKb());
      return;
    }
    const lines = logs.map(
      (l) =>
        `• <code>${escHtml(l.versionCode)}</code> <b>${escHtml(l.item)}</b> [${escHtml(l.sheetOrPack)}]\n` +
        `  ${fmtNum(l.oldPrice)} → ${fmtNum(l.newPrice)} (${l.pctChange >= 0 ? "+" : ""}${l.pctChange.toFixed(1)}%)`
    );
    await safeEdit(
      ctx,
      `📝 <b>آخر ${logs.length} تعديلات</b>\n<blockquote>${lines.join("\n")}</blockquote>`,
      backKb()
    );
  });

  bot.callbackQuery("aw:fxcheck", async (ctx) => {
    if (!hasPermission("fxcheck", await getUserRole(ctx.from.id))) {
      await safeAnswer(ctx, "⛔ ليس لديك صلاحية", true);
      return;
    }
    await safeAnswer(ctx, "🔍 جاري فحص سعر الدولار...");
    const ctrl = await getControl();
    const market = await fetchOpenErApiUsdEgp();
    const chk = evaluateFxMove(market, ctrl.fxRate);
    const kb = new InlineKeyboard();
    if (chk.triggered) kb.text(`✅ اعتماد ${chk.operational}`, `aw:applyfx:${chk.operational}`).row();
    kb.text("‹ رجوع للوحة التحكم", "aw:home");
    await safeEdit(ctx, escHtml(formatFxCheckMessage(chk)), kb);
  });

  bot.callbackQuery(/^aw:applyfx:([\d.]+)$/, async (ctx) => {
    const uid = ctx.from.id;
    if (!hasPermission("setfx", await getUserRole(uid))) {
      await safeAnswer(ctx, "⛔ ليس لديك صلاحية", true);
      return;
    }
    const rate = Number(ctx.match[1]);
    await safeAnswer(ctx, "⏳ جاري التطبيق...");
    const by = ctx.from.first_name || String(uid);
    const res = await runChanges([{ type: "fx", rate, reason: `اعتماد فحص الدولار (${by})` }], by, "", false);
    await safeEdit(ctx, escHtml(res.message), res.decision === "held" ? heldKb() : backKb());
  });

  bot.callbackQuery("aw:excel", async (ctx) => {
    if (!isAdminRole(await getUserRole(ctx.from.id))) {
      await safeAnswer(ctx, "⛔ غير مصرّح لك", true);
      return;
    }
    await safeAnswer(ctx, "⏳ جاري تجهيز ملف Excel...");
    const { buffer, filename } = await buildExcelBuffer();
    await ctx.replyWithDocument(new InputFile(buffer, filename), {
      caption: `📥 ${filename}`,
      reply_markup: backKb(),
    });
  });

  bot.callbackQuery("ad:approve", async (ctx) => {
    const role = await getUserRole(ctx.from.id);
    if (!hasPermission("approve", role)) {
      await safeAnswer(ctx, "⛔ للمدير فقط", true);
      return;
    }
    const res = await approvePending(ctx.from.first_name || String(ctx.from.id));
    await safeAnswer(ctx, "✅ تم الاعتماد");
    await safeEdit(ctx, escHtml(res.message), backKb());
  });

  bot.callbackQuery("ad:reject", async (ctx) => {
    const role = await getUserRole(ctx.from.id);
    if (!hasPermission("reject", role)) {
      await safeAnswer(ctx, "⛔ للمدير فقط", true);
      return;
    }
    const res = await rejectPending(ctx.from.first_name || String(ctx.from.id));
    await safeAnswer(ctx, "❌ تم الرفض");
    await safeEdit(ctx, escHtml(res.message), backKb());
  });

  // ---------------- Guided Wizard Text Handler ----------------
  bot.on("message:text", async (ctx) => {
    const uid = ctx.from.id;
    const role = await getUserRole(uid);
    if (!isAdminRole(role)) {
      await ctx.reply("⛔ غير مصرّح لك باستخدام بوت الإدارة. ابعت /myid للمدير.");
      return;
    }
    const text = ctx.message.text.trim();
    const sess = await getSession(uid);
    const by = ctx.from.first_name || String(uid);

    if (!sess) {
      await ctx.reply(await dashboardText(), { parse_mode: "HTML", reply_markup: dashboardKb() });
      return;
    }

    if (sess.mode === "fx") {
      const rate = Number(text.replace(",", "."));
      if (!Number.isFinite(rate)) {
        await ctx.reply("اكتب رقم صحيح (مثال: <code>54.25</code>):", { parse_mode: "HTML", reply_markup: backKb() });
        return;
      }
      await clearSession(uid);
      const res = await runChanges([{ type: "fx", rate, reason: `تحديث يدوي (${by})` }], by, "", false);
      await ctx.reply(escHtml(res.message), {
        parse_mode: "HTML",
        reply_markup: res.decision === "held" ? heldKb() : backKb(),
      });
      return;
    }

    if (sess.mode === "fob") {
      const value = Number(text.replace(/,/g, ""));
      if (!Number.isFinite(value)) {
        await ctx.reply("اكتب رقم صحيح (مثال: <code>2800</code>):", { parse_mode: "HTML", reply_markup: backKb() });
        return;
      }
      await clearSession(uid);
      const res = await runChanges([{ type: "fob_fee", value, reason: `تحديث FOB (${by})` }], by, "", false);
      await ctx.reply(escHtml(res.message), {
        parse_mode: "HTML",
        reply_markup: res.decision === "held" ? heldKb() : backKb(),
      });
      return;
    }

    if (sess.mode === "pkg_pack" && sess.pack && sess.pack !== "all") {
      const value = Number(text.replace(/,/g, ""));
      if (!Number.isFinite(value) || value < 0) {
        await ctx.reply("اكتب رقم صحيح (مثال: <code>5600</code>):", { parse_mode: "HTML", reply_markup: backKb() });
        return;
      }
      await clearSession(uid);
      const res = await runChanges(
        [{ type: "packaging_pack", pack: sess.pack, value, reason: `تحديث تكلفة التعبئة ${PACK_AR[sess.pack]} إلى ${value} (${by})` }],
        by,
        "",
        false
      );
      await ctx.reply(escHtml(res.message), {
        parse_mode: "HTML",
        reply_markup: res.decision === "held" ? heldKb() : backKb(),
      });
      return;
    }

    if (sess.mode === "margin" && sess.which) {
      const pct = Number(text.replace("%", "").replace(",", "."));
      if (!Number.isFinite(pct) || pct < 0 || pct >= 100) {
        await ctx.reply("اكتب نسبة صحيحة بين 0 و 100 (مثال: <code>15</code>):", { parse_mode: "HTML", reply_markup: backKb() });
        return;
      }
      await clearSession(uid);
      const res = await runChanges([{ type: "margin", which: sess.which, value: pct / 100 }], by, "", false);
      await ctx.reply(escHtml(res.message), {
        parse_mode: "HTML",
        reply_markup: res.decision === "held" ? heldKb() : backKb(),
      });
      return;
    }

    if (sess.mode === "cost" && sess.itemEn && sess.field) {
      const clean = text.replace(/,/g, "").trim();
      const ch: PricingChange = clean.endsWith("%")
        ? { type: "cost_pct", item: sess.itemEn, pack: sess.pack ?? "all", field: sess.field, pct: Number(clean.slice(0, -1)) }
        : { type: "cost_set", item: sess.itemEn, pack: sess.pack ?? "all", field: sess.field, value: Number(clean) };
      if (!Number.isFinite(ch.type === "cost_pct" ? ch.pct : ch.value)) {
        await ctx.reply("اكتب رقم صحيح (مثال: <code>16500</code> أو <code>+5%</code>):", { parse_mode: "HTML", reply_markup: backKb() });
        return;
      }
      await clearSession(uid);
      const res = await runChanges([ch], by, "", false);
      await ctx.reply(escHtml(res.message), {
        parse_mode: "HTML",
        reply_markup: res.decision === "held" ? heldKb() : backKb(),
      });
      return;
    }

    if (sess.mode === "rename" && sess.itemEn) {
      let newEn: string | undefined;
      let newAr: string | undefined;
      if (text.includes("|")) {
        const [a, b] = text.split("|", 2).map((s) => s.trim());
        newEn = a || undefined;
        newAr = b || undefined;
      } else if (/[\u0600-\u06ff]/.test(text)) {
        newAr = text;
      } else {
        newEn = text;
      }
      await clearSession(uid);
      const res = await runChanges([{ type: "rename_product", item: sess.itemEn, newEn, newAr }], by, "", false);
      await ctx.reply(escHtml(res.message), { parse_mode: "HTML", reply_markup: backKb() });
      return;
    }

    if (sess.mode === "mix" && sess.itemEn) {
      const recs = await getPublishedProducts();
      const components: Array<{ item: string; pct: number }> = [];
      const errors: string[] = [];

      for (const ln of text.split(/[\n\r,;]+/).map((s) => s.trim()).filter(Boolean)) {
        const m = ln.match(/^(.+?)\s+(\d+(?:\.\d+)?)\s*%?$/);
        if (!m) {
          errors.push(`تعذّر فهم السطر: ${ln}`);
          continue;
        }
        const namePart = m[1].trim();
        const pct = Number(m[2]);
        const { chosen } = pickItem(findItems(namePart, recs));
        if (!chosen) {
          errors.push(`الصنف غير موجود: ${namePart}`);
          continue;
        }
        components.push({ item: chosen.records[0].itemNameEn, pct });
      }

      if (errors.length || components.length < 2) {
        await ctx.reply(
          `❌ ${errors.length ? errors.join("\n") : "أدخل مكوّنين على الأقل"}\n\nجرّب:\n<code>بسلة حلوة 40%\nجزر 60%</code>`,
          { parse_mode: "HTML", reply_markup: backKb() }
        );
        return;
      }

      const sum = components.reduce((s, c) => s + c.pct, 0);
      if (Math.abs(sum - 100) > 0.05) {
        await ctx.reply(
          `❌ مجموع النسب = <b>${sum}%</b> (يجب أن يساوي <b>100%</b>). أعد إرسال القائمة:`,
          { parse_mode: "HTML", reply_markup: backKb() }
        );
        return;
      }

      await clearSession(uid);
      const res = await runChanges(
        [{ type: "set_mix", item: sess.itemEn, pack: sess.pack ?? "all", components }],
        by,
        `خلطة بواسطة ${by}`,
        false
      );
      await ctx.reply(escHtml(res.message), {
        parse_mode: "HTML",
        reply_markup: res.decision === "held" ? heldKb() : backKb(),
      });
      return;
    }

    // Add product wizard (5 steps)
    if (sess.mode === "add_en") {
      await setSession(uid, { mode: "add_ar", itemEn: text });
      await ctx.reply(
        `➕ <b>إضافة منتج جديد</b> (خطوة 2 من 5)\n<blockquote>الاسم الإنجليزي: <code>${escHtml(text)}</code>\n\nاكتب <b>الاسم بالعربي</b>:</blockquote>`,
        { parse_mode: "HTML", reply_markup: backKb() }
      );
      return;
    }
    if (sess.mode === "add_ar") {
      await setSession(uid, { ...sess, mode: "add_raw", itemAr: text });
      await ctx.reply(
        `➕ <b>إضافة منتج جديد</b> (خطوة 3 من 5)\n<blockquote>الاسم: <b>${escHtml(text)}</b>\n\nاكتب <b>سعر الخام</b> (جنيه/طن):</blockquote>`,
        { parse_mode: "HTML", reply_markup: backKb() }
      );
      return;
    }
    if (sess.mode === "add_raw") {
      const raw = Number(text.replace(/,/g, ""));
      if (!Number.isFinite(raw) || raw < 0) {
        await ctx.reply("اكتب رقم صحيح لسعر الخام:", { reply_markup: backKb() });
        return;
      }
      await setSession(uid, { ...sess, mode: "add_mfg", raw });
      await ctx.reply(
        `➕ <b>إضافة منتج جديد</b> (خطوة 4 من 5)\n<blockquote>الخام: <code>${fmtNum(raw, 0)}</code>\n\nاكتب <b>تكلفة التصنيع</b> (جنيه/طن):</blockquote>`,
        { parse_mode: "HTML", reply_markup: backKb() }
      );
      return;
    }
    if (sess.mode === "add_mfg") {
      const mfg = Number(text.replace(/,/g, ""));
      if (!Number.isFinite(mfg) || mfg < 0) {
        await ctx.reply("اكتب رقم صحيح لتكلفة التصنيع:", { reply_markup: backKb() });
        return;
      }
      await setSession(uid, { ...sess, mode: "add_storage", mfg });
      await ctx.reply(
        `➕ <b>إضافة منتج جديد</b> (خطوة 5 من 5)\n<blockquote>التصنيع: <code>${fmtNum(mfg, 0)}</code>\n\nاكتب <b>تكلفة التخزين</b> (جنيه/طن) أو أرسل <code>2500</code>:</blockquote>`,
        { parse_mode: "HTML", reply_markup: backKb() }
      );
      return;
    }
    if (sess.mode === "add_storage") {
      const storage = Number(text.replace(/,/g, ""));
      if (!Number.isFinite(storage) || storage < 0) {
        await ctx.reply("اكتب رقم صحيح لتكلفة التخزين:", { reply_markup: backKb() });
        return;
      }
      await clearSession(uid);
      const res = await runChanges(
        [
          {
            type: "add_product",
            itemEn: sess.itemEn ?? "",
            itemAr: sess.itemAr ?? "",
            pack: "all",
            raw: sess.raw ?? 0,
            mfg: sess.mfg ?? 0,
            storage,
          },
        ],
        by,
        `إضافة منتج جديد (${by})`,
        false
      );
      await ctx.reply(escHtml(res.message), { parse_mode: "HTML", reply_markup: backKb() });
      return;
    }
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
