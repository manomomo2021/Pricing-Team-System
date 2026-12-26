import { Bot, type Context, InlineKeyboard, webhookCallback } from "grammy";
import { and, eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { getDb, schema } from "@/db";
import type { PackCode } from "@/db/schema";
import { findItems, parseQuery, pickItem } from "@/lib/pricing/arabic";
import { escHtml, formatCustomerCard, groupCatalog } from "@/lib/pricing/formatter";
import { getControl, getPublishedProducts, getUserRole } from "@/lib/pricing/service";
import { verifyTelegramSecret } from "@/lib/telegram/verify";
import { transcribeVoiceWithGemini } from "@/lib/telegram/voice";

export const runtime = "nodejs";
export const maxDuration = 10;

const PAGE_SIZE = 8;
type LangCode = "ar" | "en" | "fr" | "es" | "de" | "it" | "ru" | "tr" | "zh" | "pt";

interface LangStrings {
  flagName: string;
  company: string;
  subtitle: string;
  productsWord: string;
  deliveryWord: string;
  updateWord: string;
  pickHint: string;
  example: string;
  veg: string;
  fruit: string;
  specialty: string;
  allProducts: string;
  langsBtn: string;
  catalogBtn: string;
  allTerms: string;
  allPacks: string;
  back: string;
  home: string;
  chooseItem: string;
  chooseLang: string;
  langSaved: string;
  notFound: string;
  whichItem: string;
  unavailable: string;
  pack400: string;
  pack1: string;
  pack25: string;
  packBulk: string;
}

const LANGS: Record<LangCode, LangStrings> = {
  ar: {
    flagName: "🇸🇦 العربية",
    company: "الشركة العربية للدواجن والتبريد والتعبئة",
    subtitle: "أسعار التصدير المباشرة — USD / طن",
    productsWord: "منتج",
    deliveryWord: "التسليم",
    updateWord: "التحديث",
    pickHint: "اختر قسماً بالأسفل، أو اكتب اسم الصنف والوزن مباشرة:",
    example: "مثال: بروكلي 2.5 cif",
    veg: "🥦 الخضروات",
    fruit: "🍓 الفواكه",
    specialty: "🧆 مأكولات شرقية",
    allProducts: "◈ كل المنتجات",
    langsBtn: "🌐 اللغات",
    catalogBtn: "📱 الكتالوج التفاعلي",
    allTerms: "◈ الكل (4 أسعار)",
    allPacks: "📦 كل الأوزان",
    back: "‹ رجوع",
    home: "⌂ الرئيسية",
    chooseItem: "اختر الصنف لعرض أسعار FOB / EXW / CFR / CIF:",
    chooseLang: "اختر لغتك المفضلة:",
    langSaved: "✅ تم تغيير اللغة إلى العربية",
    notFound: "❓ لم يتم العثور على الصنف:",
    whichItem: "🤔 تقصد أنهي صنف؟ اضغط للاختيار:",
    unavailable: "⚠️ المنتج غير متاح حالياً.",
    pack400: "400 جم", pack1: "1 كيلو", pack25: "2.5 كيلو", packBulk: "بالك 10ك",
  },
  en: {
    flagName: "🇬🇧 English",
    company: "Arabian Company for Poultry, Cooling & Packing",
    subtitle: "Direct Export Prices — USD / Ton",
    productsWord: "Products",
    deliveryWord: "Terms",
    updateWord: "Version",
    pickHint: "Browse a category below or type any item & pack:",
    example: "Example: broccoli 2.5 cif",
    veg: "🥦 Vegetables",
    fruit: "🍓 Fruits",
    specialty: "🧆 Specialty",
    allProducts: "◈ All Products",
    langsBtn: "🌐 Languages",
    catalogBtn: "📱 Live Catalog",
    allTerms: "◈ All 4 Terms",
    allPacks: "📦 All Packs",
    back: "‹ Back",
    home: "⌂ Home",
    chooseItem: "Select a product for FOB / EXW / CFR / CIF:",
    chooseLang: "Choose your language:",
    langSaved: "✅ Language switched to English",
    notFound: "❓ Product not found:",
    whichItem: "🤔 Which product do you mean?",
    unavailable: "⚠️ Product unavailable.",
    pack400: "400 g", pack1: "1 kg", pack25: "2.5 kg", packBulk: "Bulk 10kg",
  },
  fr: {
    flagName: "🇫🇷 Français",
    company: "Arabian Company for Poultry, Cooling & Packing",
    subtitle: "Prix Export Directs — USD / Tonne",
    productsWord: "Produits",
    deliveryWord: "Incoterms",
    updateWord: "Version",
    pickHint: "Choisissez une catégorie ou tapez un produit :",
    example: "Exemple : broccoli 2.5 cif",
    veg: "🥦 Légumes",
    fruit: "🍓 Fruits",
    specialty: "🧆 Spécialités",
    allProducts: "◈ Tous",
    langsBtn: "🌐 Langues",
    catalogBtn: "📱 Catalogue",
    allTerms: "◈ Tous (4)",
    allPacks: "📦 Tous formats",
    back: "‹ Retour",
    home: "⌂ Accueil",
    chooseItem: "Choisissez un produit (FOB / EXW / CFR / CIF) :",
    chooseLang: "Choisissez votre langue :",
    langSaved: "✅ Langue définie : Français",
    notFound: "❓ Produit introuvable :",
    whichItem: "🤔 Quel produit souhaitez-vous ?",
    unavailable: "⚠️ Produit indisponible.",
    pack400: "400 g", pack1: "1 kg", pack25: "2.5 kg", packBulk: "Vrac 10kg",
  },
  es: {
    flagName: "🇪🇸 Español",
    company: "Arabian Company for Poultry, Cooling & Packing",
    subtitle: "Precios de Exportación — USD / Ton",
    productsWord: "Productos",
    deliveryWord: "Entrega",
    updateWord: "Versión",
    pickHint: "Elige una categoría o escribe un producto:",
    example: "Ejemplo: broccoli 2.5 cif",
    veg: "🥦 Verduras",
    fruit: "🍓 Frutas",
    specialty: "🧆 Especialidades",
    allProducts: "◈ Todos",
    langsBtn: "🌐 Idiomas",
    catalogBtn: "📱 Catálogo",
    allTerms: "◈ Todos (4)",
    allPacks: "📦 Todos",
    back: "‹ Atrás",
    home: "⌂ Inicio",
    chooseItem: "Selecciona un producto (FOB / EXW / CFR / CIF):",
    chooseLang: "Elige tu idioma:",
    langSaved: "✅ Idioma cambiado a Español",
    notFound: "❓ Producto no encontrado:",
    whichItem: "🤔 ¿Qué producto buscas?",
    unavailable: "⚠️ Producto no disponible.",
    pack400: "400 g", pack1: "1 kg", pack25: "2.5 kg", packBulk: "Granel 10kg",
  },
  de: {
    flagName: "🇩🇪 Deutsch",
    company: "Arabian Company for Poultry, Cooling & Packing",
    subtitle: "Direkte Exportpreise — USD / Tonne",
    productsWord: "Produkte",
    deliveryWord: "Lieferung",
    updateWord: "Version",
    pickHint: "Wählen Sie eine Kategorie oder tippen Sie ein Produkt:",
    example: "Beispiel: broccoli 2.5 cif",
    veg: "🥦 Gemüse",
    fruit: "🍓 Obst",
    specialty: "🧆 Spezialitäten",
    allProducts: "◈ Alle",
    langsBtn: "🌐 Sprachen",
    catalogBtn: "📱 Katalog",
    allTerms: "◈ Alle 4",
    allPacks: "📦 Alle Größen",
    back: "‹ Zurück",
    home: "⌂ Start",
    chooseItem: "Produkt wählen (FOB / EXW / CFR / CIF):",
    chooseLang: "Sprache wählen:",
    langSaved: "✅ Sprache: Deutsch",
    notFound: "❓ Produkt nicht gefunden:",
    whichItem: "🤔 Welches Produkt meinen Sie?",
    unavailable: "⚠️ Produkt nicht verfügbar.",
    pack400: "400 g", pack1: "1 kg", pack25: "2.5 kg", packBulk: "Bulk 10kg",
  },
  it: {
    flagName: "🇮🇹 Italiano",
    company: "Arabian Company for Poultry, Cooling & Packing",
    subtitle: "Prezzi Export Diretti — USD / Ton",
    productsWord: "Prodotti",
    deliveryWord: "Termini",
    updateWord: "Versione",
    pickHint: "Scegli una categoria o scrivi un prodotto:",
    example: "Esempio: broccoli 2.5 cif",
    veg: "🥦 Verdure",
    fruit: "🍓 Frutta",
    specialty: "🧆 Specialità",
    allProducts: "◈ Tutti",
    langsBtn: "🌐 Lingue",
    catalogBtn: "📱 Catalogo",
    allTerms: "◈ Tutti (4)",
    allPacks: "📦 Tutti i pesi",
    back: "‹ Indietro",
    home: "⌂ Home",
    chooseItem: "Scegli un prodotto (FOB / EXW / CFR / CIF):",
    chooseLang: "Scegli la lingua:",
    langSaved: "✅ Lingua: Italiano",
    notFound: "❓ Prodotto non trovato:",
    whichItem: "🤔 Quale prodotto intendi?",
    unavailable: "⚠️ Prodotto non disponibile.",
    pack400: "400 g", pack1: "1 kg", pack25: "2.5 kg", packBulk: "Bulk 10kg",
  },
  ru: {
    flagName: "🇷🇺 Русский",
    company: "Arabian Company for Poultry, Cooling & Packing",
    subtitle: "Прямые экспортные цены — USD / тонна",
    productsWord: "Товаров",
    deliveryWord: "Условия",
    updateWord: "Версия",
    pickHint: "Выберите категорию или напишите товар:",
    example: "Пример: broccoli 2.5 cif",
    veg: "🥦 Овощи",
    fruit: "🍓 Фрукты",
    specialty: "🧆 Специалитеты",
    allProducts: "◈ Все товары",
    langsBtn: "🌐 Языки",
    catalogBtn: "📱 Каталог",
    allTerms: "◈ Все 4 цены",
    allPacks: "📦 Все веса",
    back: "‹ Назад",
    home: "⌂ Главная",
    chooseItem: "Выберите товар (FOB / EXW / CFR / CIF):",
    chooseLang: "Выберите язык:",
    langSaved: "✅ Язык: Русский",
    notFound: "❓ Товар не найден:",
    whichItem: "🤔 Какой товар вы имеете в виду?",
    unavailable: "⚠️ Товар недоступен.",
    pack400: "400 г", pack1: "1 кг", pack25: "2.5 кг", packBulk: "Балк 10кг",
  },
  tr: {
    flagName: "🇹🇷 Türkçe",
    company: "Arabian Company for Poultry, Cooling & Packing",
    subtitle: "Doğrudan İhracat Fiyatları — USD / Ton",
    productsWord: "Ürün",
    deliveryWord: "Teslim",
    updateWord: "Sürüm",
    pickHint: "Kategori seçin veya ürün adını yazın:",
    example: "Örnek: broccoli 2.5 cif",
    veg: "🥦 Sebzeler",
    fruit: "🍓 Meyveler",
    specialty: "🧆 Özel Ürünler",
    allProducts: "◈ Tümü",
    langsBtn: "🌐 Diller",
    catalogBtn: "📱 Katalog",
    allTerms: "◈ Tümü (4)",
    allPacks: "📦 Tüm Boyutlar",
    back: "‹ Geri",
    home: "⌂ Ana Menü",
    chooseItem: "Ürün seçin (FOB / EXW / CFR / CIF):",
    chooseLang: "Dilinizi seçin:",
    langSaved: "✅ Dil: Türkçe",
    notFound: "❓ Ürün bulunamadı:",
    whichItem: "🤔 Hangi ürünü kastediyorsunuz?",
    unavailable: "⚠️ Ürün mevcut değil.",
    pack400: "400 g", pack1: "1 kg", pack25: "2.5 kg", packBulk: "Bulk 10kg",
  },
  zh: {
    flagName: "🇨🇳 中文",
    company: "Arabian Company for Poultry, Cooling & Packing",
    subtitle: "直接出口价格 — USD / 吨",
    productsWord: "产品",
    deliveryWord: "条款",
    updateWord: "版本",
    pickHint: "请选择分类或直接输入产品名称和规格：",
    example: "示例：broccoli 2.5 cif",
    veg: "🥦 蔬菜",
    fruit: "🍓 水果",
    specialty: "🧆 特色产品",
    allProducts: "◈ 全部产品",
    langsBtn: "🌐 语言",
    catalogBtn: "📱 在线目录",
    allTerms: "◈ 全部4项",
    allPacks: "📦 全部规格",
    back: "‹ 返回",
    home: "⌂ 首页",
    chooseItem: "选择产品查看 FOB / EXW / CFR / CIF：",
    chooseLang: "请选择语言：",
    langSaved: "✅ 语言已切换为中文",
    notFound: "❓ 未找到产品：",
    whichItem: "🤔 您是指哪个产品？",
    unavailable: "⚠️ 产品暂不可用。",
    pack400: "400 克", pack1: "1 公斤", pack25: "2.5 公斤", packBulk: "10公斤散装",
  },
  pt: {
    flagName: "🇵🇹 Português",
    company: "Arabian Company for Poultry, Cooling & Packing",
    subtitle: "Preços Diretos de Exportação — USD / Ton",
    productsWord: "Produtos",
    deliveryWord: "Termos",
    updateWord: "Versão",
    pickHint: "Escolha uma categoria ou digite um produto:",
    example: "Exemplo: broccoli 2.5 cif",
    veg: "🥦 Legumes",
    fruit: "🍓 Frutas",
    specialty: "🧆 Especialidades",
    allProducts: "◈ Todos",
    langsBtn: "🌐 Idiomas",
    catalogBtn: "📱 Catálogo",
    allTerms: "◈ Todos (4)",
    allPacks: "📦 Todos",
    back: "‹ Voltar",
    home: "⌂ Início",
    chooseItem: "Selecione um produto (FOB / EXW / CFR / CIF):",
    chooseLang: "Escolha seu idioma:",
    langSaved: "✅ Idioma: Português",
    notFound: "❓ Produto não encontrado:",
    whichItem: "🤔 Qual produto você quer?",
    unavailable: "⚠️ Produto indisponível.",
    pack400: "400 g", pack1: "1 kg", pack25: "2.5 kg", packBulk: "Granel 10kg",
  },
};

const ALL_LANG_CODES = Object.keys(LANGS) as LangCode[];

const pidOf = (key: string) => createHash("sha1").update(key).digest("hex").slice(0, 10);

type BtnStyle = "primary" | "success" | "danger";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const cbBtn = (text: string, data: string, style?: BtnStyle): any =>
  style ? { text, callback_data: data, style } : { text, callback_data: data };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const webBtn = (text: string, url: string, style?: BtnStyle): any =>
  style ? { text, web_app: { url }, style } : { text, web_app: { url } };

function packLabel(pk: string, t: LangStrings): string {
  if (pk === "400g") return t.pack400;
  if (pk === "1kg") return t.pack1;
  if (pk === "2.5kg") return t.pack25;
  if (pk === "bulk") return t.packBulk;
  return pk;
}

async function getUserLang(chatId: number): Promise<LangCode> {
  try {
    const db = getDb();
    const rows = await db
      .select({ stateJson: schema.botSessions.stateJson })
      .from(schema.botSessions)
      .where(and(eq(schema.botSessions.botName, "customer"), eq(schema.botSessions.chatId, chatId)))
      .limit(1);
    const code = (rows[0]?.stateJson?.lang as string | undefined) ?? "ar";
    return code in LANGS ? (code as LangCode) : "ar";
  } catch {
    return "ar";
  }
}

async function setUserLang(chatId: number, lang: LangCode) {
  const db = getDb();
  await db
    .insert(schema.botSessions)
    .values({
      botName: "customer",
      chatId,
      step: "lang",
      stateJson: { lang },
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [schema.botSessions.botName, schema.botSessions.chatId],
      set: { step: "lang", stateJson: { lang }, updatedAt: new Date() },
    });
}

async function safeAnswer(ctx: Context, text?: string, showAlert = false) {
  try {
    await ctx.answerCallbackQuery(text ? { text, show_alert: showAlert } : undefined);
  } catch {
    // Ignore expired callbacks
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
      // Ignore unreachable chat
    }
  }
}

function buildCustomerBot(token: string) {
  const bot = new Bot(token);
  const miniAppUrl =
    (process.env.APP_BASE_URL || "https://pricing-team-system.vercel.app").replace(/\/$/, "") +
    "/miniapp";

  const mainMenuKb = (lang: LangCode) => {
    const t = LANGS[lang];
    return InlineKeyboard.from([
      [cbBtn(t.veg, "cat:vegetables:0", "success"), cbBtn(t.fruit, "cat:fruits:0", "primary")],
      [cbBtn(t.specialty, "cat:specialty:0"), cbBtn(t.allProducts, "cat:all:0", "success")],
      [cbBtn(t.langsBtn, "langmenu", "primary"), webBtn(t.catalogBtn, miniAppUrl, "primary")],
    ]);
  };

  const langMenuKb = (current: LangCode) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rows: any[][] = [];
    for (let i = 0; i < ALL_LANG_CODES.length; i += 2) {
      const a = ALL_LANG_CODES[i];
      const b = ALL_LANG_CODES[i + 1];
      const row = [
        cbBtn(`${current === a ? "● " : ""}${LANGS[a].flagName}`, `setlang:${a}`, current === a ? "success" : undefined),
      ];
      if (b) {
        row.push(
          cbBtn(`${current === b ? "● " : ""}${LANGS[b].flagName}`, `setlang:${b}`, current === b ? "success" : undefined)
        );
      }
      rows.push(row);
    }
    rows.push([cbBtn(LANGS[current].home, "home")]);
    return InlineKeyboard.from(rows);
  };

  const welcomeText = async (lang: LangCode) => {
    const t = LANGS[lang];
    const [ctrl, recs] = await Promise.all([getControl(), getPublishedProducts()]);
    const uniqueCount = groupCatalog(recs).length;
    return (
      "<b>🌿 FARM FREEZ</b>  ·  <i>Export Price Desk</i>\n" +
      `<b>${t.company}</b>\n` +
      "━━━━━━━━━━━━━━━━━━━━\n" +
      "<blockquote>" +
      `✨ <b>${t.subtitle}</b>\n` +
      `📦 <b>${uniqueCount} ${t.productsWord}</b>  ·  <code>400g · 1kg · 2.5kg · Bulk</code>\n` +
      `🚢 <b>${t.deliveryWord}:</b> <code>FOB</code> · <code>EXW</code> · <code>CFR</code> · <code>CIF</code>\n` +
      `🕒 <b>${t.updateWord}:</b> <code>${escHtml(ctrl.currentVersion)}</code>` +
      "</blockquote>\n" +
      `<i>${t.pickHint}</i>\n` +
      `<code>${t.example}</code>`
    );
  };

  bot.command("myid", async (ctx) => {
    await ctx.reply(`🆔 <code>${ctx.from?.id}</code>`, { parse_mode: "HTML" });
  });

  bot.command(["start", "help", "products"], async (ctx) => {
    const uid = ctx.from?.id;
    if (!uid || !(await getUserRole(uid))) {
      await ctx.reply(
        "🔒 <b>FARM FREEZ — Private Bot</b>\n<blockquote>Tap below to request access:</blockquote>",
        {
          parse_mode: "HTML",
          reply_markup: new InlineKeyboard().text("📩 Request Access / طلب انضمام", "reqaccess"),
        }
      );
      return;
    }
    const lang = await getUserLang(uid);
    await ctx.reply(await welcomeText(lang), { parse_mode: "HTML", reply_markup: mainMenuKb(lang) });
  });

  bot.callbackQuery("reqaccess", async (ctx) => {
    await safeAnswer(ctx, "📩 Request sent");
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
      "⏳ <b>تم إرسال طلبك للإدارة</b>\n<blockquote>Request sent. You will be notified once approved.</blockquote>",
      new InlineKeyboard()
    );
  });

  bot.callbackQuery("home", async (ctx) => {
    await safeAnswer(ctx);
    const lang = await getUserLang(ctx.from.id);
    await safeEdit(ctx, await welcomeText(lang), mainMenuKb(lang));
  });

  bot.callbackQuery("langmenu", async (ctx) => {
    await safeAnswer(ctx);
    const lang = await getUserLang(ctx.from.id);
    await safeEdit(
      ctx,
      `🌐 <b>${LANGS[lang].chooseLang}</b>\n<blockquote>Choose your preferred language / اختر لغتك</blockquote>`,
      langMenuKb(lang)
    );
  });

  bot.callbackQuery(/^setlang:([a-z]{2})$/, async (ctx) => {
    const code = ctx.match[1] as LangCode;
    const lang: LangCode = code in LANGS ? code : "ar";
    await setUserLang(ctx.from.id, lang);
    await safeAnswer(ctx, LANGS[lang].langSaved);
    await safeEdit(ctx, await welcomeText(lang), mainMenuKb(lang));
  });

  bot.callbackQuery(/^cat:([^:]+):(\d+)$/, async (ctx) => {
    const uid = ctx.from.id;
    if (!(await getUserRole(uid))) {
      await safeAnswer(ctx, "🔒 Private bot", true);
      return;
    }
    await safeAnswer(ctx);
    const lang = await getUserLang(uid);
    const t = LANGS[lang];
    const cat = ctx.match[1];
    const page = Number(ctx.match[2]);
    const records = await getPublishedProducts();
    const all = groupCatalog(records);
    const filtered = cat === "all" ? all : all.filter((i) => i.category === cat);
    const total = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    const safePage = Math.max(0, Math.min(page, total - 1));
    const chunk = filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

    const catTitles: Record<string, string> = {
      all: t.allProducts,
      vegetables: t.veg,
      fruits: t.fruit,
      specialty: t.specialty,
    };

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rows: any[][] = [];
    for (let i = 0; i < chunk.length; i += 2) {
      const a = chunk[i];
      const nameA = lang === "ar" ? a.ar : a.en;
      const r = [cbBtn(`${a.emoji} ${nameA}`.slice(0, 22), `p:${pidOf(a.key)}:all:both`)];
      if (chunk[i + 1]) {
        const b = chunk[i + 1];
        const nameB = lang === "ar" ? b.ar : b.en;
        r.push(cbBtn(`${b.emoji} ${nameB}`.slice(0, 22), `p:${pidOf(b.key)}:all:both`));
      }
      rows.push(r);
    }
    if (total > 1) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const nav: any[] = [];
      if (safePage > 0) nav.push(cbBtn("‹", `cat:${cat}:${safePage - 1}`));
      nav.push(cbBtn(`${safePage + 1} / ${total}`, "noop"));
      if (safePage < total - 1) nav.push(cbBtn("›", `cat:${cat}:${safePage + 1}`));
      rows.push(nav);
    }
    rows.push([cbBtn(t.langsBtn, "langmenu"), cbBtn(t.home, "home")]);

    await safeEdit(
      ctx,
      `<b>${catTitles[cat] ?? t.allProducts}</b>  ·  <code>${filtered.length} ${t.productsWord}</code>\n<blockquote><i>${t.chooseItem}</i></blockquote>`,
      InlineKeyboard.from(rows)
    );
  });

  bot.callbackQuery(/^p:([^:]+):([^:]+):([^:]+)$/, async (ctx) => {
    const uid = ctx.from.id;
    if (!(await getUserRole(uid))) {
      await safeAnswer(ctx, "🔒 Private bot", true);
      return;
    }
    await safeAnswer(ctx);
    const lang = await getUserLang(uid);
    const t = LANGS[lang];
    const [, pid, pk, delCode] = ctx.match;
    const records = await getPublishedProducts();
    const catalog = groupCatalog(records);
    const item = catalog.find((c) => pidOf(c.key) === pid);
    if (!item) {
      await safeEdit(ctx, t.unavailable, mainMenuKb(lang));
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
      lang === "ar" ? "ar" : "en"
    );

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rows: any[][] = [];
    for (let i = 0; i < item.packs.length; i += 2) {
      const p1 = item.packs[i];
      const r = [
        cbBtn(`${pk === p1 ? "● " : ""}${packLabel(p1, t)}`, `p:${pid}:${p1}:${delCode}`, pk === p1 ? "primary" : undefined),
      ];
      if (item.packs[i + 1]) {
        const p2 = item.packs[i + 1];
        r.push(
          cbBtn(`${pk === p2 ? "● " : ""}${packLabel(p2, t)}`, `p:${pid}:${p2}:${delCode}`, pk === p2 ? "primary" : undefined)
        );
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
      cbBtn(`${delCode === "both" ? "● " : ""}${t.allTerms}`, `p:${pid}:${pk}:both`, delCode === "both" ? "success" : undefined),
      cbBtn(`${pk === "all" ? "● " : ""}${t.allPacks}`, `p:${pid}:all:${delCode}`, pk === "all" ? "primary" : undefined),
    ]);
    rows.push([cbBtn(t.back, `cat:${item.category}:0`), cbBtn(t.home, "home")]);

    await safeEdit(ctx, card, InlineKeyboard.from(rows));
  });

  bot.callbackQuery("noop", async (ctx) => {
    await safeAnswer(ctx);
  });

  const handlePriceQuery = async (ctx: Context, rawText: string, voicePrefix = "") => {
    const uid = ctx.from?.id;
    if (!uid || !(await getUserRole(uid))) {
      await ctx.reply("🔒 Private bot. Send /start to request access.");
      return;
    }
    const lang = await getUserLang(uid);
    const t = LANGS[lang];
    const q = parseQuery(rawText);
    if (!q.itemText) {
      await ctx.reply(`${voicePrefix}${t.pickHint}\n<code>${t.example}</code>`, {
        parse_mode: "HTML",
        reply_markup: mainMenuKb(lang),
      });
      return;
    }
    const records = await getPublishedProducts();
    const { chosen, candidates } = pickItem(findItems(q.itemText, records));
    if (!chosen) {
      if (!candidates.length) {
        await ctx.reply(`${voicePrefix}${t.notFound} <code>${escHtml(q.itemText)}</code>`, {
          parse_mode: "HTML",
          reply_markup: mainMenuKb(lang),
        });
        return;
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const rows: any[][] = candidates.slice(0, 6).map((c) => {
        const label = lang === "ar" ? (c.records[0].itemNameAr || c.records[0].itemNameEn) : c.records[0].itemNameEn;
        return [cbBtn(label.slice(0, 26), `p:${pidOf(c.itemKey)}:all:both`)];
      });
      rows.push([cbBtn(t.home, "home")]);
      await ctx.reply(`${voicePrefix}<b>${t.whichItem}</b>`, {
        parse_mode: "HTML",
        reply_markup: InlineKeyboard.from(rows),
      });
      return;
    }
    const card = formatCustomerCard(chosen.records, q.pack, q.delivery, lang === "ar" ? "ar" : "en");
    const pid = pidOf(chosen.itemKey);
    const pk = q.pack ?? "all";
    const del = q.delivery ?? "both";
    const kb = InlineKeyboard.from([
      [
        cbBtn(`${del === "FOB" ? "● " : "💎 "}FOB`, `p:${pid}:${pk}:FOB`, del === "FOB" ? "primary" : undefined),
        cbBtn(`${del === "EXW" ? "● " : "🏭 "}EX WORK`, `p:${pid}:${pk}:EXW`, del === "EXW" ? "primary" : undefined),
      ],
      [
        cbBtn(`${del === "CFR" ? "● " : "🚢 "}CFR`, `p:${pid}:${pk}:CFR`, del === "CFR" ? "primary" : undefined),
        cbBtn(`${del === "CIF" ? "● " : "🛡️ "}CIF`, `p:${pid}:${pk}:CIF`, del === "CIF" ? "primary" : undefined),
      ],
      [
        cbBtn(t.allTerms, `p:${pid}:${pk}:both`, del === "both" ? "success" : undefined),
        cbBtn(t.home, "home"),
      ],
    ]);

    await ctx.reply(`${voicePrefix}${card}`, { parse_mode: "HTML", reply_markup: kb });
  };

  bot.on("message:text", async (ctx) => {
    await handlePriceQuery(ctx, ctx.message.text);
  });

  bot.on(["message:voice", "message:audio"], async (ctx) => {
    const uid = ctx.from?.id;
    if (!uid || !(await getUserRole(uid))) {
      await ctx.reply("🔒 Private bot. Send /start to request access.");
      return;
    }
    const fileId = ctx.message.voice?.file_id ?? ctx.message.audio?.file_id;
    if (!fileId) return;
    try {
      const heard = await transcribeVoiceWithGemini(token, fileId);
      if (!heard) {
        await ctx.reply("🎙 لم أتمكن من سماع الصوت بوضوح، جرّب التسجيل مرة أخرى أو اكتب الطلب نصاً.");
        return;
      }
      await handlePriceQuery(ctx, heard, `🎙 <i>«${escHtml(heard)}»</i>\n\n`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error("[customer-voice] error:", msg);
      await ctx.reply("⚠️ تعذّر تحليل الرسالة الصوتية حالياً. اكتب اسم الصنف والوزن نصاً.");
    }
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
