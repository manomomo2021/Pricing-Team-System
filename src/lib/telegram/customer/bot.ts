import { Bot, type Context, InlineKeyboard } from "grammy";
import { getDb, schema } from "@/db";
import type { PackCode } from "@/db/schema";
import { findItems, parseQuery, pickItem } from "@/lib/pricing/arabic";
import { escHtml, formatCustomerCard } from "@/lib/pricing/formatter";
import { productImageUrl } from "@/lib/pricing/images";
import { getControl, getUserRole } from "@/lib/pricing/service";
import { transcribeVoiceWithGemini } from "@/lib/telegram/voice";
import { adminIds, notifyAdmins } from "./admin";
import { loadCatalog, pidOf, type Catalog, type CatalogItem } from "./catalog";
import { isLang, tr } from "./i18n";
import { LIMITS, loadSession, saveSession, type Session } from "./state";
import * as ui from "./ui";

const MAX_QUERIES = 5;
type Term = "FOB" | "EXW" | "CFR" | "CIF";
const asTerm = (v: string): Term | null =>
  ["FOB", "EXW", "CFR", "CIF"].includes(v) ? (v as Term) : null;

const miniAppUrl = () =>
  (process.env.APP_BASE_URL || "https://pricing-team-system.vercel.app").replace(/\/$/, "") +
  "/miniapp";

const fullName = (u: { first_name: string; last_name?: string }) =>
  [u.first_name, u.last_name].filter(Boolean).join(" ");

const userTag = (u: { id: number; first_name: string; last_name?: string; username?: string }) =>
  `<a href="tg://user?id=${u.id}">${escHtml(fullName(u))}</a>` +
  (u.username ? ` @${escHtml(u.username)}` : "") +
  `\n🆔 <code>${u.id}</code>`;

async function safeAnswer(ctx: Context, text?: string, showAlert = false) {
  try {
    await ctx.answerCallbackQuery(text ? { text, show_alert: showAlert } : undefined);
  } catch {
    // expired callback
  }
}

/** Edits the current message for button taps, sends a new one for commands. */
async function show(ctx: Context, text: string, keyboard: InlineKeyboard) {
  const options = { parse_mode: "HTML" as const, reply_markup: keyboard };
  if (ctx.callbackQuery) {
    try {
      await ctx.editMessageText(text, options);
      return;
    } catch (err) {
      if (String(err).toLowerCase().includes("message is not modified")) return;
    }
  }
  await ctx.reply(text, options);
}

const card = (catalog: Catalog, item: CatalogItem, pk: string, del: string, session: Session) =>
  formatCustomerCard(
    catalog.recordsOf(item),
    pk === "all" ? null : (pk as PackCode),
    asTerm(del),
    session.lang === "ar" ? "ar" : "en"
  );

const backPageOf = (catalog: Catalog, item: CatalogItem) => {
  const index = catalog.items.filter((i) => i.category === item.category).indexOf(item);
  return Math.max(0, Math.floor(index / ui.PAGE_SIZE));
};

const remember = (session: Session, pid: string) => {
  session.recent = [pid, ...session.recent.filter((p) => p !== pid)].slice(0, LIMITS.recent);
};

/* ───────────── screens ───────────── */

async function showHome(ctx: Context, session?: Session) {
  const s = session ?? (await loadSession(ctx.from!.id));
  const [control, catalog] = await Promise.all([getControl(), loadCatalog()]);
  await show(
    ctx,
    ui.welcomeText(s.lang, catalog.items.length, String(control.currentVersion), ctx.from?.first_name),
    ui.mainMenu(s, ctx.chat?.type === "private" ? miniAppUrl() : undefined)
  );
}

async function showLocked(ctx: Context) {
  await ctx.reply(
    "🔒 <b>FARM FREEZ — Private Bot</b>\n<blockquote>Tap below to request access:</blockquote>",
    {
      parse_mode: "HTML",
      reply_markup: new InlineKeyboard().text("📩 Request Access / طلب انضمام", "reqaccess"),
    }
  );
}

async function showSaved(ctx: Context, kind: "favorites" | "recent") {
  const session = await loadSession(ctx.from!.id);
  const t = tr(session.lang);
  const catalog = await loadCatalog();
  const items = session[kind]
    .map((pid) => catalog.byPid.get(pid))
    .filter((i): i is CatalogItem => Boolean(i));
  const title = kind === "favorites" ? t.favBtn : t.recentBtn;
  const empty = kind === "favorites" ? t.favEmpty : t.recentEmpty;
  await show(
    ctx,
    `<b>${title}</b>\n${ui.DIVIDER}${items.length ? "" : `\n<i>${empty}</i>`}`,
    ui.listMenu(items, session.lang)
  );
}

async function showQuote(ctx: Context, session?: Session) {
  const s = session ?? (await loadSession(ctx.from!.id));
  const t = tr(s.lang);
  const catalog = await loadCatalog();
  const lines: string[] = [];
  const keyboard = new InlineKeyboard();

  for (const line of s.quote) {
    const item = catalog.byPid.get(line.pid);
    const name = item ? `${item.emoji} ${ui.itemName(item, s.lang)}` : t.unavailable;
    const pack = line.pk === "all" ? t.allPacks : ui.packLabel(line.pk, t);
    const term = asTerm(line.del) ?? "FOB · EXW · CFR · CIF";
    lines.push(`${lines.length + 1}. <b>${escHtml(name)}</b>\n     ${pack}  ·  <code>${term}</code>`);
    keyboard
      .add(ui.btn(`✖️ ${lines.length}. ${name}`.slice(0, 30), `qdel:${line.pid}:${line.pk}:${line.del}`))
      .row();
  }
  if (lines.length) {
    keyboard.add(ui.btn(t.showPrices, "qprices", "primary")).row();
    keyboard.add(ui.btn(t.sendQuote, "qsend", "success")).row();
    keyboard.add(ui.btn(t.clearBtn, "qclear", "danger")).row();
  }
  keyboard.add(ui.btn(t.home, "home"));

  await show(
    ctx,
    `<b>${t.quoteBtn}</b>\n${ui.DIVIDER}\n${lines.join("\n") || `<i>${t.quoteEmpty}</i>`}`,
    keyboard
  );
}

async function showHelp(ctx: Context) {
  const session = await loadSession(ctx.from!.id);
  const t = tr(session.lang);
  await show(
    ctx,
    `<b>${t.helpBtn}</b>\n${ui.DIVIDER}\n<blockquote>${t.help}</blockquote>`,
    new InlineKeyboard().add(ui.btn(t.home, "home"))
  );
}

async function showLangMenu(ctx: Context) {
  const { lang } = await loadSession(ctx.from!.id);
  await show(
    ctx,
    `🌐 <b>${tr(lang).chooseLang}</b>\n<blockquote>Choose your language / اختر لغتك</blockquote>`,
    ui.langMenu(lang)
  );
}

/* ───────────── search ───────────── */

async function handleSearch(ctx: Context, rawText: string, prefix = "") {
  const session = await loadSession(ctx.from!.id);
  const t = tr(session.lang);
  const home = new InlineKeyboard().add(ui.btn(t.home, "home"));
  // One item per line; a comma between digits ("2,5") is a decimal, not a separator.
  const queries = rawText
    .split(/[\n،؛;+]|,(?!\d)/)
    .map((q) => q.trim())
    .filter(Boolean)
    .slice(0, MAX_QUERIES);

  await ctx.replyWithChatAction("typing").catch(() => {});
  const catalog = await loadCatalog();
  const { records } = catalog;
  if (prefix) await ctx.reply(prefix, { parse_mode: "HTML" });

  let viewed = false;
  for (const raw of queries.length ? queries : [""]) {
    const q = parseQuery(raw);
    if (!q.itemText) {
      await ctx.reply(`${t.pickHint}\n<code>${t.example}</code>`, {
        parse_mode: "HTML",
        reply_markup: home,
      });
      continue;
    }
    const { chosen, candidates } = pickItem(findItems(q.itemText, records));
    const item = chosen ? catalog.fromRecord(chosen.records[0]) : undefined;

    if (item) {
      const pk = q.pack ?? "all";
      const del = q.delivery ?? "both";
      remember(session, pidOf(item.key));
      viewed = true;
      await ctx.reply(card(catalog, item, pk, del, session), {
        parse_mode: "HTML",
        reply_markup: ui.productMenu(item, pk, del, session, backPageOf(catalog, item)),
      });
      continue;
    }

    const options = candidates
      .slice(0, 6)
      .map((c) => catalog.fromRecord(c.records[0]))
      .filter((i): i is CatalogItem => Boolean(i));
    await ctx.reply(
      options.length
        ? `<b>${t.whichItem}</b> <code>${escHtml(q.itemText)}</code>`
        : `${t.notFound} <code>${escHtml(q.itemText)}</code>`,
      { parse_mode: "HTML", reply_markup: ui.listMenu(options, session.lang) }
    );
  }
  if (viewed) await saveSession(ctx.from!.id, session);
}

/* ───────────── bot ───────────── */

export function buildCustomerBot(token: string) {
  const bot = new Bot(token);

  // Single access gate: everything except /start, /myid and the join request needs a role.
  bot.use(async (ctx, next) => {
    if (!ctx.from) return;
    const open =
      ctx.callbackQuery?.data === "reqaccess" ||
      /^\/(start|myid)(@\w+)?(\s|$)/.test(ctx.message?.text ?? "");
    if (open || (await getUserRole(ctx.from.id))) return next();
    if (ctx.callbackQuery) await safeAnswer(ctx, "🔒 Private bot", true);
    else await showLocked(ctx);
  });

  bot.command("myid", (ctx) =>
    ctx.reply(`🆔 <code>${ctx.from?.id}</code>`, { parse_mode: "HTML" })
  );
  bot.command(["start", "products"], async (ctx) => {
    if (!(await getUserRole(ctx.from!.id))) return showLocked(ctx);
    await showHome(ctx);
  });
  bot.command("help", showHelp);
  bot.command("favorites", (ctx) => showSaved(ctx, "favorites"));
  bot.command("quote", (ctx) => showQuote(ctx));
  bot.command("lang", showLangMenu);

  // Run once after deploy to publish the command list.
  bot.command("setup", async (ctx) => {
    if (!adminIds().includes(ctx.from!.id)) return;
    await ctx.api.setMyCommands([
      { command: "start", description: "🏠 الرئيسية / Home" },
      { command: "favorites", description: "⭐ المفضلة / Favorites" },
      { command: "quote", description: "🧾 عرض السعر / Quote" },
      { command: "lang", description: "🌐 اللغة / Language" },
      { command: "help", description: "❓ المساعدة / Help" },
    ]);
    await ctx.reply("✅ Commands updated");
  });

  bot.callbackQuery("reqaccess", async (ctx) => {
    await safeAnswer(ctx, "📩 Request sent");
    const u = ctx.from;
    const inserted = await getDb()
      .insert(schema.usersRoles)
      .values({
        chatId: u.id,
        fullName: fullName(u),
        username: u.username ?? "",
        role: "staff",
        accessStatus: "pending",
      })
      .onConflictDoNothing()
      .returning();
    // Notify only on the first request, so repeated taps do not spam admins.
    if (inserted.length) {
      await notifyAdmins(ctx.api, `📩 <b>طلب انضمام جديد</b>\n${userTag(u)}`);
    }
    await show(
      ctx,
      "⏳ <b>تم إرسال طلبك للإدارة</b>\n<blockquote>Request sent. You will be notified once approved.</blockquote>",
      new InlineKeyboard()
    );
  });

  bot.callbackQuery("home", async (ctx) => {
    await safeAnswer(ctx);
    await showHome(ctx);
  });
  bot.callbackQuery("help", async (ctx) => {
    await safeAnswer(ctx);
    await showHelp(ctx);
  });
  bot.callbackQuery("favs", async (ctx) => {
    await safeAnswer(ctx);
    await showSaved(ctx, "favorites");
  });
  bot.callbackQuery("recent", async (ctx) => {
    await safeAnswer(ctx);
    await showSaved(ctx, "recent");
  });
  bot.callbackQuery("quote", async (ctx) => {
    await safeAnswer(ctx);
    await showQuote(ctx);
  });
  bot.callbackQuery("langmenu", async (ctx) => {
    await safeAnswer(ctx);
    await showLangMenu(ctx);
  });
  bot.callbackQuery("noop", (ctx) => safeAnswer(ctx));

  bot.callbackQuery(/^setlang:([a-z]{2})$/, async (ctx) => {
    const code = ctx.match[1];
    const session = await loadSession(ctx.from.id);
    session.lang = isLang(code) ? code : "ar";
    await saveSession(ctx.from.id, session);
    await safeAnswer(ctx, tr(session.lang).langSaved);
    await showHome(ctx, session);
  });

  bot.callbackQuery(/^cat:([^:]+):(\d+)$/, async (ctx) => {
    await safeAnswer(ctx);
    const session = await loadSession(ctx.from.id);
    const t = tr(session.lang);
    const cat = String(ctx.match[1]);
    const catalog = await loadCatalog();
    const list = cat === "all" ? catalog.items : catalog.items.filter((i) => i.category === cat);
    const total = Math.max(1, Math.ceil(list.length / ui.PAGE_SIZE));
    const page = Math.max(0, Math.min(Number(ctx.match[2]), total - 1));
    const titles: Record<string, string> = {
      all: t.allProducts,
      vegetables: t.veg,
      fruits: t.fruit,
      specialty: t.specialty,
    };
    await show(
      ctx,
      `<b>${titles[cat] ?? t.allProducts}</b>  ·  <code>${list.length} ${t.productsWord}</code>\n` +
        `${ui.DIVIDER}\n<i>${t.chooseItem}</i>`,
      ui.listMenu(
        list.slice(page * ui.PAGE_SIZE, (page + 1) * ui.PAGE_SIZE),
        session.lang,
        ui.categoryPager(cat, page, total)
      )
    );
  });

  bot.callbackQuery(/^img:([^:]+)$/, async (ctx) => {
    const pid = ctx.match[1];
    const catalog = await loadCatalog();
    const item = catalog.byPid.get(pid);
    if (!item) return safeAnswer(ctx, "⚠️ Product not found", true);
    const imgUrl = productImageUrl(item.en);
    if (!imgUrl) return safeAnswer(ctx, "📷 لا توجد صورة مضافة لهذا الصنف بعد", true);
    await safeAnswer(ctx, "📸 جاري إرسال الصورة...");
    await ctx.replyWithPhoto(imgUrl, {
      caption: `${item.emoji} <b>${escHtml(item.ar)}</b>  ·  <i>${escHtml(item.en)}</i>`,
      parse_mode: "HTML",
    });
  });

  // Product card, favorite toggle and "add to quote" share one handler.
  bot.callbackQuery(/^(p|fav|qadd):([^:]+):([^:]+):([^:]+)$/, async (ctx) => {
    const [, action, pid, pk, del] = ctx.match as RegExpMatchArray;
    const session = await loadSession(ctx.from.id);
    const t = tr(session.lang);
    const catalog = await loadCatalog();
    const item = catalog.byPid.get(pid);
    if (!item) {
      await safeAnswer(ctx, t.unavailable, true);
      return showHome(ctx, session);
    }

    let toast: string | undefined;
    if (action === "fav") {
      if (session.favorites.includes(pid)) {
        session.favorites = session.favorites.filter((p) => p !== pid);
        toast = t.removed;
      } else if (session.favorites.length >= LIMITS.favorites) {
        toast = t.full;
      } else {
        session.favorites.push(pid);
        toast = t.added;
      }
    } else if (action === "qadd") {
      const exists = session.quote.some((l) => l.pid === pid && l.pk === pk && l.del === del);
      if (!exists && session.quote.length >= LIMITS.quote) toast = t.full;
      else {
        if (!exists) session.quote.push({ pid, pk, del });
        toast = t.added;
      }
    }

    await safeAnswer(ctx, toast);
    remember(session, pid);
    await saveSession(ctx.from.id, session);
    await show(
      ctx,
      card(catalog, item, pk, del, session),
      ui.productMenu(item, pk, del, session, backPageOf(catalog, item))
    );
  });

  bot.callbackQuery(/^qdel:([^:]+):([^:]+):([^:]+)$/, async (ctx) => {
    const [, pid, pk, del] = ctx.match as RegExpMatchArray;
    const session = await loadSession(ctx.from.id);
    session.quote = session.quote.filter((l) => !(l.pid === pid && l.pk === pk && l.del === del));
    await saveSession(ctx.from.id, session);
    await safeAnswer(ctx, tr(session.lang).removed);
    await showQuote(ctx, session);
  });

  bot.callbackQuery("qclear", async (ctx) => {
    const session = await loadSession(ctx.from.id);
    session.quote = [];
    await saveSession(ctx.from.id, session);
    await safeAnswer(ctx, tr(session.lang).removed);
    await showQuote(ctx, session);
  });

  bot.callbackQuery("qprices", async (ctx) => {
    await safeAnswer(ctx);
    const session = await loadSession(ctx.from.id);
    const catalog = await loadCatalog();
    for (const line of session.quote) {
      const item = catalog.byPid.get(line.pid);
      if (item) {
        await ctx.reply(card(catalog, item, line.pk, line.del, session), { parse_mode: "HTML" });
      }
    }
  });

  bot.callbackQuery("qsend", async (ctx) => {
    const session = await loadSession(ctx.from.id);
    const t = tr(session.lang);
    if (!session.quote.length) return safeAnswer(ctx, t.quoteEmpty, true);

    const [control, catalog] = await Promise.all([getControl(), loadCatalog()]);
    const lines = session.quote.map((l, i) => {
      const item = catalog.byPid.get(l.pid);
      const name = item ? `${item.emoji} ${item.ar} / ${item.en}` : l.pid;
      return `${i + 1}. ${escHtml(name)}  ·  <code>${l.pk}</code>  ·  <code>${asTerm(l.del) ?? "ALL"}</code>`;
    });
    const sent = await notifyAdmins(
      ctx.api,
      `🧾 <b>طلب عرض سعر</b>\n${userTag(ctx.from)}\n` +
        `🕒 <code>${escHtml(String(control.currentVersion))}</code>\n${ui.DIVIDER}\n${lines.join("\n")}`
    );
    if (!sent) return safeAnswer(ctx, t.quoteFail, true);

    session.quote = [];
    await saveSession(ctx.from.id, session);
    await safeAnswer(ctx, t.quoteSent, true);
    await showHome(ctx, session);
  });

  bot.on("message:text", (ctx) => handleSearch(ctx, ctx.message.text));

  bot.on(["message:voice", "message:audio"], async (ctx) => {
    const fileId = ctx.message.voice?.file_id ?? ctx.message.audio?.file_id;
    if (!fileId) return;
    try {
      await ctx.replyWithChatAction("typing").catch(() => {});
      const heard = await transcribeVoiceWithGemini(token, fileId);
      if (!heard) {
        await ctx.reply("🎙 لم أتمكن من سماع الصوت بوضوح، جرّب التسجيل مرة أخرى أو اكتب الطلب نصاً.");
        return;
      }
      await handleSearch(ctx, heard, `🎙 <i>«${escHtml(heard)}»</i>`);
    } catch (e) {
      console.error("[customer-voice] error:", e instanceof Error ? e.message : String(e));
      await ctx.reply("⚠️ تعذّر تحليل الرسالة الصوتية حالياً. اكتب اسم الصنف والوزن نصاً.");
    }
  });


  return bot;
}
