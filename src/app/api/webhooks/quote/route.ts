import { Bot, InlineKeyboard, InputFile, webhookCallback } from "grammy";
import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import type { PackCode } from "@/db/schema";
import { generateQuotationPdfBuffer, type QuotePdfRow } from "@/lib/pdf/quotation-pdf";
import { PRICING_CONFIG } from "@/lib/config";
import { findItems, normalize, parseQuery, pickItem } from "@/lib/pricing/arabic";
import { escHtml } from "@/lib/pricing/formatter";
import { getControl, getPublishedProducts, getUserRole } from "@/lib/pricing/service";
import { verifyTelegramSecret } from "@/lib/telegram/verify";
import { transcribeVoiceWithGemini } from "@/lib/telegram/voice";

export const runtime = "nodejs";
export const maxDuration = 10;

const TRIGGER_RE =
  /^\s*(?:عايز\s+|اعمل\s+|اريد\s+|ابعت\s+|محتاج\s+)?(?:قائم[ةه]\s*[اأ]سعار|عرض\s*سعر|price\s*list|new\s*quote|quotation)\s*$/i;

interface QuoteSession {
  customer: string;
  items: Array<{ itemEn: string; pack: PackCode }>;
  skipped: string[];
}

async function getSession(chatId: number): Promise<{ step: string; state: QuoteSession } | null> {
  const db = getDb();
  const rows = await db
    .select()
    .from(schema.botSessions)
    .where(and(eq(schema.botSessions.botName, "quote"), eq(schema.botSessions.chatId, chatId)))
    .limit(1);
  if (!rows.length) return null;
  return { step: rows[0].step, state: rows[0].stateJson as unknown as QuoteSession };
}

async function setSession(chatId: number, step: string, state: QuoteSession) {
  const db = getDb();
  await db
    .insert(schema.botSessions)
    .values({
      botName: "quote",
      chatId,
      step,
      stateJson: state as unknown as Record<string, unknown>,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [schema.botSessions.botName, schema.botSessions.chatId],
      set: { step, stateJson: state as unknown as Record<string, unknown>, updatedAt: new Date() },
    });
}

async function clearSession(chatId: number) {
  const db = getDb();
  await db
    .delete(schema.botSessions)
    .where(and(eq(schema.botSessions.botName, "quote"), eq(schema.botSessions.chatId, chatId)));
}

function buildQuoteBot(token: string) {
  const bot = new Bot(token);

  const cancelKb = () => new InlineKeyboard().text("✕ إلغاء", "qw:cancel");
  const newKb = () => new InlineKeyboard().text("📄 قائمة أسعار جديدة", "qw:start");
  const deliveryKb = () =>
    new InlineKeyboard()
      .text("💎 FOB", "qw:del:FOB")
      .text("🏭 EX WORK", "qw:del:EXW")
      .row()
      .text("🚢 CFR (+$125)", "qw:del:CFR")
      .text("🛡️ CIF (+$130)", "qw:del:CIF")
      .row()
      .text("➕ إضافة منتجات أخرى", "qw:more")
      .text("✕ إلغاء", "qw:cancel");

  bot.command("myid", async (ctx) => {
    await ctx.reply(`🆔 رقمك: <code>${ctx.from?.id}</code>`, { parse_mode: "HTML" });
  });

  bot.command(["start", "help", "new"], async (ctx) => {
    const uid = ctx.from?.id;
    if (!uid || !(await getUserRole(uid))) {
      await ctx.reply("⛔ غير مصرّح لك. ابعت /myid للمدير.");
      return;
    }
    await setSession(uid, "customer", { customer: "", items: [], skipped: [] });
    await ctx.reply("📄 <b>إنشاء قائمة أسعار جديدة (PDF)</b>\n<blockquote>👤 <b>اكتب اسم العميل:</b></blockquote>", {
      parse_mode: "HTML",
      reply_markup: cancelKb(),
    });
  });

  bot.callbackQuery("qw:start", async (ctx) => {
    await ctx.answerCallbackQuery();
    await setSession(ctx.from.id, "customer", { customer: "", items: [], skipped: [] });
    await ctx.editMessageText(
      "📄 <b>إنشاء قائمة أسعار جديدة (PDF)</b>\n<blockquote>👤 <b>اكتب اسم العميل:</b></blockquote>",
      { parse_mode: "HTML", reply_markup: cancelKb() }
    );
  });

  bot.callbackQuery("qw:cancel", async (ctx) => {
    await ctx.answerCallbackQuery();
    await clearSession(ctx.from.id);
    await ctx.editMessageText("تم إلغاء الطلب.", { reply_markup: newKb() });
  });

  bot.callbackQuery("qw:more", async (ctx) => {
    await ctx.answerCallbackQuery();
    const sess = await getSession(ctx.from.id);
    if (!sess) {
      await setSession(ctx.from.id, "customer", { customer: "", items: [], skipped: [] });
      await ctx.editMessageText("👤 <b>اكتب اسم العميل:</b>", { parse_mode: "HTML", reply_markup: cancelKb() });
      return;
    }
    await setSession(ctx.from.id, "products", sess.state);
    await ctx.editMessageText(
      `👤 <b>العميل:</b> ${escHtml(sess.state.customer)}\n<blockquote>📦 <b>ابعت المنتجات الإضافية الآن</b> (كل منتج في سطر مع الوزن):</blockquote>`,
      { parse_mode: "HTML", reply_markup: cancelKb() }
    );
  });

  bot.callbackQuery(/^qw:del:(FOB|EXW|CFR|CIF)$/, async (ctx) => {
    try {
      await ctx.answerCallbackQuery("⏳ جاري تجهيز PDF...");
    } catch {
      // ignore expired callback
    }
    const delivery = ctx.match[1] as "FOB" | "EXW" | "CFR" | "CIF";
    const { cfrFeeUsd, cifFeeUsd } = PRICING_CONFIG.incoterms;
    const priceFor = (r: { fobM2: number | null; exwM2: number | null; cfrM2?: number | null; cifM2?: number | null }) => {
      if (delivery === "EXW") return r.exwM2;
      if (delivery === "CFR") return r.cfrM2 ?? (r.fobM2 !== null ? r.fobM2 + cfrFeeUsd : null);
      if (delivery === "CIF") return r.cifM2 ?? (r.fobM2 !== null ? r.fobM2 + cifFeeUsd : null);
      return r.fobM2;
    };
    const deliveryLabel = delivery === "EXW" ? "EX WORK" : delivery;
    const uid = ctx.from.id;
    const sess = await getSession(uid);
    if (!sess || !sess.state.items.length) {
      await ctx.reply("لا توجد منتجات حالية. ابدأ من جديد:", { reply_markup: newKb() });
      return;
    }
    try {
      const [ctrl, recs] = await Promise.all([getControl(), getPublishedProducts()]);
      const byKey = new Map(recs.map((r) => [r.productKey, r]));
      const rows: QuotePdfRow[] = [];

      for (const item of sess.state.items) {
        const rec = recs.find(
          (r) => normalize(r.itemNameEn) === normalize(item.itemEn) && r.pack === item.pack && r.isValid
        );
        if (!rec) continue;
        const price = priceFor(rec);
        if (price === null) continue;

        let mixItems: QuotePdfRow["mixItems"];
        if (rec.mixFormula?.length) {
          mixItems = rec.mixFormula
            .map((c) => {
              const ing = byKey.get(c.productKey);
              const ip = ing && ing.isValid ? priceFor(ing) : null;
              return ing && ip !== null ? { name: ing.itemNameEn, pct: c.pct, priceUsdTon: ip } : null;
            })
            .filter((x): x is NonNullable<typeof x> => x !== null);
        }

        rows.push({ name: rec.itemNameEn, pack: rec.pack, priceUsdTon: price, mixItems });
      }

      if (!rows.length) {
        await clearSession(uid);
        await ctx.reply("❌ لا توجد أصناف مسعّرة لإصدار العرض.", { reply_markup: newKb() });
        return;
      }

      const pdfBuffer = await generateQuotationPdfBuffer({
        customer: sess.state.customer,
        delivery,
        rows,
      });

      const db = getDb();
      const quoteCode = `Q-${Date.now()}`;
      await db.insert(schema.quotations).values({
        quoteCode,
        customerName: sess.state.customer,
        delivery,
        itemsJson: rows,
        totalUsd: rows.reduce((s, r) => s + r.priceUsdTon, 0),
        versionCode: ctrl.currentVersion,
        createdBy: ctx.from.first_name || String(uid),
      });

      await clearSession(uid);
      const safeName = sess.state.customer.replace(/[^A-Za-z0-9_\-\u0600-\u06ff]+/g, "_").slice(0, 40) || "customer";
      await ctx.replyWithDocument(new InputFile(pdfBuffer, `Quotation_${safeName}.pdf`), {
        caption: `📄 عرض سعر ${deliveryLabel} للعميل: ${sess.state.customer} (${rows.length} صنف)`,
        reply_markup: newKb(),
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error("[quote-pdf] error:", msg);
      await ctx.reply(`❌ تعذّر إنشاء ملف PDF: ${escHtml(msg.slice(0, 200))}`, {
        parse_mode: "HTML",
        reply_markup: newKb(),
      });
    }
  });

  const handleQuoteText = async (
    ctx: { from?: { id: number }; reply: (text: string, opts?: Record<string, unknown>) => Promise<unknown> },
    rawText: string,
    voicePrefix = ""
  ) => {
    const uid = ctx.from?.id;
    if (!uid || !(await getUserRole(uid))) {
      await ctx.reply("⛔ غير مصرّح لك. ابعت /myid للمدير.");
      return;
    }
    const text = rawText.trim();
    if (TRIGGER_RE.test(text)) {
      await setSession(uid, "customer", { customer: "", items: [], skipped: [] });
      await ctx.reply(`${voicePrefix}📄 <b>إنشاء قائمة أسعار جديدة (PDF)</b>\n<blockquote>👤 <b>اكتب أو سجّل اسم العميل:</b></blockquote>`, {
        parse_mode: "HTML",
        reply_markup: cancelKb(),
      });
      return;
    }

    const sess = await getSession(uid);
    if (!sess) {
      await ctx.reply(`${voicePrefix}اكتب <b>قائمة أسعار</b> أو ابعت فويس لبدء عرض سعر PDF جديد.`, {
        parse_mode: "HTML",
        reply_markup: newKb(),
      });
      return;
    }

    if (sess.step === "customer") {
      const customer = text.replace(/^(?:العميل|عميل|شركة|customer)\s*[:\-]?\s*/i, "").trim();
      await setSession(uid, "products", { ...sess.state, customer: customer || text });
      await ctx.reply(
        `${voicePrefix}👤 <b>العميل:</b> ${escHtml(customer || text)}\n<blockquote>📦 <b>ابعت المنتجات الآن</b> (نص أو فويس — كل منتج مع الوزن):\n<code>بروكلي 400 جرام\nفراولة بلاست 1 كيلو</code></blockquote>`,
        { parse_mode: "HTML", reply_markup: cancelKb() }
      );
      return;
    }

    if (sess.step === "products") {
      const recs = await getPublishedProducts();
      const added: Array<{ itemEn: string; pack: PackCode }> = [];
      const skipped: string[] = [];

      for (const ln of text.split(/[\n\r|،,;]+/).map((s) => s.trim()).filter(Boolean)) {
        const q = parseQuery(ln);
        if (!q.itemText) continue;
        const { chosen } = pickItem(findItems(q.itemText, recs));
        if (!chosen) {
          skipped.push(`${ln}: غير موجود`);
          continue;
        }
        const pack: PackCode = q.pack ?? "1kg";
        const target = chosen.records.find((r) => r.pack === pack);
        if (!target || !target.isValid) {
          skipped.push(`${chosen.records[0].itemNameEn} (${pack}): غير متاح`);
          continue;
        }
        added.push({ itemEn: target.itemNameEn, pack: target.pack });
      }

      if (!added.length) {
        await ctx.reply(`${voicePrefix}❓ لم أتعرف على أي منتج متاح. اكتب أو سجّل كل صنف مع الوزن.`, {
          parse_mode: "HTML",
          reply_markup: cancelKb(),
        });
        return;
      }

      const merged: QuoteSession = {
        customer: sess.state.customer,
        items: [...sess.state.items, ...added],
        skipped: [...sess.state.skipped, ...skipped],
      };
      await setSession(uid, "delivery", merged);
      const summary = merged.items.map((i) => `• ${escHtml(i.itemEn)} — ${i.pack}`).join("\n");
      const warn = merged.skipped.length
        ? `\n\n⚠️ <b>لم يُضَف:</b>\n${merged.skipped.map((s) => `• ${escHtml(s)}`).join("\n")}`
        : "";
      await ctx.reply(
        `${voicePrefix}👤 <b>العميل:</b> ${escHtml(merged.customer)}\n<blockquote>${summary}</blockquote>${warn}\n\n🚚 <b>اختر طريقة التسليم:</b>`,
        { parse_mode: "HTML", reply_markup: deliveryKb() }
      );
    }
  };

  bot.on("message:text", async (ctx) => {
    await handleQuoteText(ctx, ctx.message.text);
  });

  bot.on(["message:voice", "message:audio"], async (ctx) => {
    const uid = ctx.from?.id;
    if (!uid || !(await getUserRole(uid))) {
      await ctx.reply("⛔ غير مصرّح لك. ابعت /myid للمدير.");
      return;
    }
    const fileId = ctx.message.voice?.file_id ?? ctx.message.audio?.file_id;
    if (!fileId) return;
    try {
      const heard = await transcribeVoiceWithGemini(
        token,
        fileId,
        "Transcribe this voice message verbatim. If the speaker lists multiple frozen food products with weights, separate each product on its own line (e.g. 'بروكلي 400 جرام\\nفراولة درجه 1 1 كيلو'). Return ONLY the text."
      );
      if (!heard) {
        await ctx.reply("🎙 لم أتمكن من فهم الصوت بوضوح. جرّب التسجيل مرة أخرى أو اكتب نصاً.");
        return;
      }
      await handleQuoteText(ctx, heard, `🎙 <i>«${escHtml(heard)}»</i>\n\n`);
    } catch (e) {
      console.error("[quote-voice] error:", e instanceof Error ? e.message : String(e));
      await ctx.reply("⚠️ تعذّر تحليل الفويس حالياً. جرّب إرسال الطلب نصاً.");
    }
  });

  bot.catch((err) => {
    console.error("[quote-bot] error:", err.error);
  });

  return bot;
}

export async function POST(req: NextRequest) {
  if (!verifyTelegramSecret(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const token = process.env.TELEGRAM_QUOTE_BOT_TOKEN?.trim();
  if (!token) {
    return NextResponse.json({ error: "TELEGRAM_QUOTE_BOT_TOKEN not configured" }, { status: 500 });
  }
  const bot = buildQuoteBot(token);
  const handle = webhookCallback(bot, "std/http");
  return handle(req);
}
