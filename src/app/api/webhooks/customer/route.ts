// app/api/telegram/customer/route.ts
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

// ═══════════════════════════════════════════════════════
// 🎨 DESIGN SYSTEM
// ═══════════════════════════════════════════════════════
const STYLE = {
  divider: "━━━━━━━━━━━━━━━━━━━━",
  dividerThin: "┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄",
  bullet: "▸",
  dot: "•",
  check: "✓",
  arrow: "▸",
  star: "✦",
};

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
  searchBtn: string;
  searchHint: string;
  favoritesBtn: string;
  favoritesEmpty: string;
  addFav: string;
  removeFav: string;
  favAdded: string;
  favRemoved: string;
  calcBtn: string;
  calcHint: string;
  compareBtn: string;
  noProductsInCat: string;
  pageOf: string;
  liveStatus: string;
  updated: string;
  quickActions: string;
}

const LANGS: Record<LangCode, LangStrings> = {
  ar: {
    flagName: "🇸🇦 العربية",
    company: "الشركة العربية للدواجن والتبريد والتعبئة",
    subtitle: "أسعار التصدير المباشرة — USD / طن",
    productsWord: "منتج",
    deliveryWord: "التسليم",
    updateWord: "التحديث",
    pickHint: "اختر قسماً أو اكتب اسم الصنف والوزن مباشرة:",
    example: "مثال: بروكلي 2.5 cif",
    veg: "🥦 الخضروات",
    fruit: "🍓 الفواكه",
    specialty: "🧆 مأكولات شرقية",
    allProducts: "◈ كل المنتجات",
    langsBtn: "🌐 اللغات",
    catalogBtn: "📱 الكتالوج التفاعلي",
    allTerms: "◈ كل الشروط",
    allPacks: "📦 كل الأوزان",
    back: "‹ رجوع",
    home: "⌂ الرئيسية",
    chooseItem: "اختر الصنف لعرض الأسعار:",
    chooseLang: "اختر لغتك المفضلة:",
    langSaved: "✅ تم تغيير اللغة إلى العربية",
    notFound: "❓ لم يتم العثور على الصنف:",
    whichItem: "🤔 تقصد أنهي صنف؟",
    unavailable: "⚠️ المنتج غير متاح حالياً.",
    pack400: "400 جم",
    pack1: "1 كيلو",
    pack25: "2.5 كيلو",
    packBulk: "بالك 10ك",
    searchBtn: "🔍 بحث سريع",
    searchHint: "اكتب كلمة للبحث...",
    favoritesBtn: "⭐ المفضلة",
    favoritesEmpty: "📭 لا توجد منتجات في المفضلة",
    addFav: "⭐ أضف للمفضلة",
    removeFav: "💔 إزالة من المفضلة",
    favAdded: "⭐ تمت الإضافة للمفضلة",
    favRemoved: "💔 تمت الإزالة من المفضلة",
    calcBtn: "🧮 حاسبة الكمية",
    calcHint: "أدخل الوزن بالطن:",
    compareBtn: "⚖️ مقارنة الشروط",
    noProductsInCat: "📭 لا توجد منتجات في هذا القسم",
    pageOf: "صفحة",
    liveStatus: "🟢 متاح",
    updated: "🕒 محدّث",
    quickActions: "⚡ إجراءات سريعة",
  },
  en: {
    flagName: "🇬🇧 English",
    company: "Arabian Company for Poultry, Cooling & Packing",
    subtitle: "Direct Export Prices — USD / Ton",
    productsWord: "Products",
    deliveryWord: "Terms",
    updateWord: "Version",
    pickHint: "Browse a category or type any item & pack:",
    example: "Example: broccoli 2.5 cif",
    veg: "🥦 Vegetables",
    fruit: "🍓 Fruits",
    specialty: "🧆 Specialty",
    allProducts: "◈ All Products",
    langsBtn: "🌐 Languages",
    catalogBtn: "📱 Live Catalog",
    allTerms: "◈ All Terms",
    allPacks: "📦 All Packs",
    back: "‹ Back",
    home: "⌂ Home",
    chooseItem: "Select a product for pricing:",
    chooseLang: "Choose your language:",
    langSaved: "✅ Language switched to English",
    notFound: "❓ Product not found:",
    whichItem: "🤔 Which product do you mean?",
    unavailable: "⚠️ Product unavailable.",
    pack400: "400 g",
    pack1: "1 kg",
    pack25: "2.5 kg",
    packBulk: "Bulk 10kg",
    searchBtn: "🔍 Quick Search",
    searchHint: "Type to search...",
    favoritesBtn: "⭐ Favorites",
    favoritesEmpty: "📭 No favorites yet",
    addFav: "⭐ Add to Favorites",
    removeFav: "💔 Remove from Favorites",
    favAdded: "⭐ Added to favorites",
    favRemoved: "💔 Removed from favorites",
    calcBtn: "🧮 Quantity Calculator",
    calcHint: "Enter weight in tons:",
    compareBtn: "⚖️ Compare Terms",
    noProductsInCat: "📭 No products in this category",
    pageOf: "Page",
    liveStatus: "🟢 Live",
    updated: "🕒 Updated",
    quickActions: "⚡ Quick Actions",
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
    allTerms: "◈ Tous",
    allPacks: "📦 Tous formats",
    back: "‹ Retour",
    home: "⌂ Accueil",
    chooseItem: "Choisissez un produit :",
    chooseLang: "Choisissez votre langue :",
    langSaved: "✅ Langue définie : Français",
    notFound: "❓ Produit introuvable :",
    whichItem: "🤔 Quel produit ?",
    unavailable: "⚠️ Produit indisponible.",
    pack400: "400 g",
    pack1: "1 kg",
    pack25: "2.5 kg",
    packBulk: "Vrac 10kg",
    searchBtn: "🔍 Recherche",
    searchHint: "Tapez pour rechercher...",
    favoritesBtn: "⭐ Favoris",
    favoritesEmpty: "📭 Aucun favori",
    addFav: "⭐ Ajouter aux favoris",
    removeFav: "💔 Retirer des favoris",
    favAdded: "⭐ Ajouté aux favoris",
    favRemoved: "💔 Retiré des favoris",
    calcBtn: "🧮 Calculateur",
    calcHint: "Entrez le poids en tonnes :",
    compareBtn: "⚖️ Comparer les termes",
    noProductsInCat: "📭 Aucun produit dans cette catégorie",
    pageOf: "Page",
    liveStatus: "🟢 Disponible",
    updated: "🕒 Mis à jour",
    quickActions: "⚡ Actions rapides",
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
    allTerms: "◈ Todos",
    allPacks: "📦 Todos",
    back: "‹ Atrás",
    home: "⌂ Inicio",
    chooseItem: "Selecciona un producto:",
    chooseLang: "Elige tu idioma:",
    langSaved: "✅ Idioma cambiado a Español",
    notFound: "❓ Producto no encontrado:",
    whichItem: "🤔 ¿Qué producto buscas?",
    unavailable: "⚠️ Producto no disponible.",
    pack400: "400 g",
    pack1: "1 kg",
    pack25: "2.5 kg",
    packBulk: "Granel 10kg",
    searchBtn: "🔍 Búsqueda",
    searchHint: "Escribe para buscar...",
    favoritesBtn: "⭐ Favoritos",
    favoritesEmpty: "📭 Sin favoritos",
    addFav: "⭐ Añadir a favoritos",
    removeFav: "💔 Quitar de favoritos",
    favAdded: "⭐ Añadido a favoritos",
    favRemoved: "💔 Eliminado de favoritos",
    calcBtn: "🧮 Calculadora",
    calcHint: "Introduce el peso en toneladas:",
    compareBtn: "⚖️ Comparar términos",
    noProductsInCat: "📭 Sin productos en esta categoría",
    pageOf: "Página",
    liveStatus: "🟢 Disponible",
    updated: "🕒 Actualizado",
    quickActions: "⚡ Acciones rápidas",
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
    allTerms: "◈ Alle",
    allPacks: "📦 Alle Größen",
    back: "‹ Zurück",
    home: "⌂ Start",
    chooseItem: "Produkt wählen:",
    chooseLang: "Sprache wählen:",
    langSaved: "✅ Sprache: Deutsch",
    notFound: "❓ Produkt nicht gefunden:",
    whichItem: "🤔 Welches Produkt?",
    unavailable: "⚠️ Produkt nicht verfügbar.",
    pack400: "400 g",
    pack1: "1 kg",
    pack25: "2.5 kg",
    packBulk: "Bulk 10kg",
    searchBtn: "🔍 Suche",
    searchHint: "Tippen zum Suchen...",
    favoritesBtn: "⭐ Favoriten",
    favoritesEmpty: "📭 Keine Favoriten",
    addFav: "⭐ Zu Favoriten hinzufügen",
    removeFav: "💔 Aus Favoriten entfernen",
    favAdded: "⭐ Hinzugefügt",
    favRemoved: "💔 Entfernt",
    calcBtn: "🧮 Rechner",
    calcHint: "Gewicht in Tonnen:",
    compareBtn: "⚖️ Bedingungen vergleichen",
    noProductsInCat: "📭 Keine Produkte in dieser Kategorie",
    pageOf: "Seite",
    liveStatus: "🟢 Verfügbar",
    updated: "🕒 Aktualisiert",
    quickActions: "⚡ Schnellaktionen",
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
    allTerms: "◈ Tutti",
    allPacks: "📦 Tutti",
    back: "‹ Indietro",
    home: "⌂ Home",
    chooseItem: "Scegli un prodotto:",
    chooseLang: "Scegli la lingua:",
    langSaved: "✅ Lingua: Italiano",
    notFound: "❓ Prodotto non trovato:",
    whichItem: "🤔 Quale prodotto?",
    unavailable: "⚠️ Prodotto non disponibile.",
    pack400: "400 g",
    pack1: "1 kg",
    pack25: "2.5 kg",
    packBulk: "Bulk 10kg",
    searchBtn: "🔍 Ricerca",
    searchHint: "Scrivi per cercare...",
    favoritesBtn: "⭐ Preferiti",
    favoritesEmpty: "📭 Nessun preferito",
    addFav: "⭐ Aggiungi ai preferiti",
    removeFav: "💔 Rimuovi dai preferiti",
    favAdded: "⭐ Aggiunto",
    favRemoved: "💔 Rimosso",
    calcBtn: "🧮 Calcolatrice",
    calcHint: "Inserisci il peso in tonnellate:",
    compareBtn: "⚖️ Confronta termini",
    noProductsInCat: "📭 Nessun prodotto in questa categoria",
    pageOf: "Pagina",
    liveStatus: "🟢 Disponibile",
    updated: "🕒 Aggiornato",
    quickActions: "⚡ Azioni rapide",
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
    allProducts: "◈ Все",
    langsBtn: "🌐 Языки",
    catalogBtn: "📱 Каталог",
    allTerms: "◈ Все",
    allPacks: "📦 Все веса",
    back: "‹ Назад",
    home: "⌂ Главная",
    chooseItem: "Выберите товар:",
    chooseLang: "Выберите язык:",
    langSaved: "✅ Язык: Русский",
    notFound: "❓ Товар не найден:",
    whichItem: "🤔 Какой товар?",
    unavailable: "⚠️ Товар недоступен.",
    pack400: "400 г",
    pack1: "1 кг",
    pack25: "2.5 кг",
    packBulk: "Балк 10кг",
    searchBtn: "🔍 Поиск",
    searchHint: "Введите для поиска...",
    favoritesBtn: "⭐ Избранное",
    favoritesEmpty: "📭 Нет избранного",
    addFav: "⭐ В избранное",
    removeFav: "💔 Убрать из избранного",
    favAdded: "⭐ Добавлено",
    favRemoved: "💔 Удалено",
    calcBtn: "🧮 Калькулятор",
    calcHint: "Введите вес в тоннах:",
    compareBtn: "⚖️ Сравнить условия",
    noProductsInCat: "📭 Нет товаров в категории",
    pageOf: "Стр.",
    liveStatus: "🟢 Доступно",
    updated: "🕒 Обновлено",
    quickActions: "⚡ Быстрые действия",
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
    allTerms: "◈ Tümü",
    allPacks: "📦 Tüm Boyutlar",
    back: "‹ Geri",
    home: "⌂ Ana Menü",
    chooseItem: "Ürün seçin:",
    chooseLang: "Dilinizi seçin:",
    langSaved: "✅ Dil: Türkçe",
    notFound: "❓ Ürün bulunamadı:",
    whichItem: "🤔 Hangi ürün?",
    unavailable: "⚠️ Ürün mevcut değil.",
    pack400: "400 g",
    pack1: "1 kg",
    pack25: "2.5 kg",
    packBulk: "Bulk 10kg",
    searchBtn: "🔍 Arama",
    searchHint: "Aramak için yazın...",
    favoritesBtn: "⭐ Favoriler",
    favoritesEmpty: "📭 Favori yok",
    addFav: "⭐ Favorilere ekle",
    removeFav: "💔 Favorilerden çıkar",
    favAdded: "⭐ Eklendi",
    favRemoved: "💔 Çıkarıldı",
    calcBtn: "🧮 Hesaplayıcı",
    calcHint: "Ton cinsinden ağırlık:",
    compareBtn: "⚖️ Şartları karşılaştır",
    noProductsInCat: "📭 Bu kategoride ürün yok",
    pageOf: "Sayfa",
    liveStatus: "🟢 Mevcut",
    updated: "🕒 Güncellendi",
    quickActions: "⚡ Hızlı İşlemler",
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
    allProducts: "◈ 全部",
    langsBtn: "🌐 语言",
    catalogBtn: "📱 目录",
    allTerms: "◈ 全部",
    allPacks: "📦 全部规格",
    back: "‹ 返回",
    home: "⌂ 首页",
    chooseItem: "请选择产品：",
    chooseLang: "请选择语言：",
    langSaved: "✅ 语言已切换为中文",
    notFound: "❓ 未找到产品：",
    whichItem: "🤔 您是指哪个产品？",
    unavailable: "⚠️ 产品暂不可用。",
    pack400: "400 克",
    pack1: "1 公斤",
    pack25: "2.5 公斤",
    packBulk: "10公斤散装",
    searchBtn: "🔍 搜索",
    searchHint: "输入搜索内容...",
    favoritesBtn: "⭐ 收藏",
    favoritesEmpty: "📭 没有收藏",
    addFav: "⭐ 加入收藏",
    removeFav: "💔 取消收藏",
    favAdded: "⭐ 已收藏",
    favRemoved: "💔 已取消",
    calcBtn: "🧮 计算器",
    calcHint: "输入吨数：",
    compareBtn: "⚖️ 比较条款",
    noProductsInCat: "📭 此分类无产品",
    pageOf: "页",
    liveStatus: "🟢 可用",
    updated: "🕒 已更新",
    quickActions: "⚡ 快捷操作",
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
    allTerms: "◈ Todos",
    allPacks: "📦 Todos",
    back: "‹ Voltar",
    home: "⌂ Início",
    chooseItem: "Selecione um produto:",
    chooseLang: "Escolha seu idioma:",
    langSaved: "✅ Idioma: Português",
    notFound: "❓ Produto não encontrado:",
    whichItem: "🤔 Qual produto?",
    unavailable: "⚠️ Produto indisponível.",
    pack400: "400 g",
    pack1: "1 kg",
    pack25: "2.5 kg",
    packBulk: "Granel 10kg",
    searchBtn: "🔍 Busca",
    searchHint: "Digite para buscar...",
    favoritesBtn: "⭐ Favoritos",
    favoritesEmpty: "📭 Sem favoritos",
    addFav: "⭐ Adicionar aos favoritos",
    removeFav: "💔 Remover dos favoritos",
    favAdded: "⭐ Adicionado",
    favRemoved: "💔 Removido",
    calcBtn: "🧮 Calculadora",
    calcHint: "Digite o peso em toneladas:",
    compareBtn: "⚖️ Comparar termos",
    noProductsInCat: "📭 Sem produtos nesta categoria",
    pageOf: "Página",
    liveStatus: "🟢 Disponível",
    updated: "🕒 Atualizado",
    quickActions: "⚡ Ações rápidas",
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

// ═══════════════════════════════════════════════════════
// 💾 SESSION & PERSISTENCE
// ═══════════════════════════════════════════════════════
interface SessionState {
  lang: LangCode;
  favorites?: string[];
  step?: string;
  [key: string]: unknown;
}

async function getSession(chatId: number): Promise<SessionState> {
  try {
    const db = getDb();
    const rows = await db
      .select({ stateJson: schema.botSessions.stateJson })
      .from(schema.botSessions)
      .where(and(eq(schema.botSessions.botName, "customer"), eq(schema.botSessions.chatId, chatId)))
      .limit(1);
    const st = (rows[0]?.stateJson ?? {}) as SessionState;
    const code = (st.lang as LangCode) ?? "ar";
    return {
      ...st,
      lang: code in LANGS ? code : "ar",
      favorites: Array.isArray(st.favorites) ? st.favorites : [],
    };
  } catch {
    return { lang: "ar", favorites: [] };
  }
}

async function saveSession(chatId: number, patch: Partial<SessionState>) {
  const db = getDb();
  const cur = await getSession(chatId);
  const merged = { ...cur, ...patch };
  await db
    .insert(schema.botSessions)
    .values({
      botName: "customer",
      chatId,
      step: merged.step ?? "idle",
      stateJson: merged,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [schema.botSessions.botName, schema.botSessions.chatId],
      set: { step: merged.step ?? "idle", stateJson: merged, updatedAt: new Date() },
    });
}

async function getUserLang(chatId: number): Promise<LangCode> {
  return (await getSession(chatId)).lang;
}

async function setUserLang(chatId: number, lang: LangCode) {
  await saveSession(chatId, { lang, step: "lang" });
}

async function toggleFavorite(chatId: number, pid: string): Promise<{ added: boolean }> {
  const cur = await getSession(chatId);
  const favs = cur.favorites ?? [];
  const idx = favs.indexOf(pid);
  let next: string[];
  let added: boolean;
  if (idx >= 0) {
    next = favs.filter((f) => f !== pid);
    added = false;
  } else {
    next = [...favs, pid].slice(-30);
    added = true;
  }
  await saveSession(chatId, { favorites: next });
  return { added };
}

// ═══════════════════════════════════════════════════════
// 🛡️ RATE LIMITING
// ═══════════════════════════════════════════════════════
const rateLimitMap = new Map<number, { count: number; reset: number }>();
function isRateLimited(chatId: number): boolean {
  const now = Date.now();
  const entry = rateLimitMap.get(chatId);
  if (!entry || now > entry.reset) {
    rateLimitMap.set(chatId, { count: 1, reset: now + 10_000 });
    return false;
  }
  entry.count++;
  return entry.count > 15;
}

// ═══════════════════════════════════════════════════════
// 🎯 HELPERS
// ═══════════════════════════════════════════════════════
async function safeAnswer(ctx: Context, text?: string, showAlert = false) {
  try {
    await ctx.answerCallbackQuery(text ? { text, show_alert: showAlert } : undefined);
  } catch {
    // expired
  }
}

async function safeEdit(ctx: Context, text: string, replyMarkup: InlineKeyboard) {
  try {
    await ctx.editMessageText(text, { parse_mode: "HTML", reply_markup: replyMarkup });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes("message is not modified")) return;
    try {
      await ctx.reply(text, { parse_mode: "HTML", reply_markup: replyMarkup });
    } catch {
      // unreachable
    }
  }
}

// ═══════════════════════════════════════════════════════
// 🎨 PROFESSIONAL BOT BUILDER
// ═══════════════════════════════════════════════════════
function buildCustomerBot(token: string) {
  const bot = new Bot(token);
  const miniAppUrl =
    (process.env.APP_BASE_URL || "https://pricing-team-system.vercel.app").replace(/\/$/, "") +
    "/miniapp";

  // ═══════════════════════════════════════════════════════
  // 🏠 MAIN MENU — Professional Layout
  // ═══════════════════════════════════════════════════════
  const mainMenuKb = (lang: LangCode, favCount = 0) => {
    const t = LANGS[lang];
    return InlineKeyboard.from([
      [
        cbBtn(t.veg, "cat:vegetables:0", "success"),
        cbBtn(t.fruit, "cat:fruits:0", "primary"),
      ],
      [
        cbBtn(t.specialty, "cat:specialty:0"),
        cbBtn(t.allProducts, "cat:all:0", "success"),
      ],
      [
        cbBtn(`${t.favoritesBtn}${favCount > 0 ? ` (${favCount})` : ""}`, "favorites"),
        cbBtn(t.langsBtn, "langmenu", "primary"),
      ],
      [webBtn(t.catalogBtn, miniAppUrl, "primary")],
    ]);
  };

  const langMenuKb = (current: LangCode) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rows: any[][] = [];
    for (let i = 0; i < ALL_LANG_CODES.length; i += 2) {
      const a = ALL_LANG_CODES[i];
      const b = ALL_LANG_CODES[i + 1];
      const row = [
        cbBtn(
          `${current === a ? "● " : ""}${LANGS[a].flagName}`,
          `setlang:${a}`,
          current === a ? "success" : undefined
        ),
      ];
      if (b) {
        row.push(
          cbBtn(
            `${current === b ? "● " : ""}${LANGS[b].flagName}`,
            `setlang:${b}`,
            current === b ? "success" : undefined
          )
        );
      }
      rows.push(row);
    }
    rows.push([cbBtn(LANGS[current].home, "home")]);
    return InlineKeyboard.from(rows);
  };

  // ═══════════════════════════════════════════════════════
  // ✨ WELCOME SCREEN — Creative Design
  // ═══════════════════════════════════════════════════════
  const welcomeText = async (lang: LangCode) => {
    const t = LANGS[lang];
    const [ctrl, recs] = await Promise.all([getControl(), getPublishedProducts()]);
    const catalog = groupCatalog(recs);
    const uniqueCount = catalog.length;
    const vegCount = catalog.filter((c) => c.category === "vegetables").length;
    const fruitCount = catalog.filter((c) => c.category === "fruits").length;
    const specCount = catalog.filter((c) => c.category === "specialty").length;

    return (
      `╔══════════════════════════════╗\n` +
      `║  🌿 <b>FARM FREEZ</b> · Export Desk  ║\n` +
      `╚══════════════════════════════╝\n\n` +
      `<b>${t.company}</b>\n` +
      `${STYLE.divider}\n` +
      `<blockquote>` +
      `✨ <b>${t.subtitle}</b>\n\n` +
      `📦 <b>${uniqueCount}</b> ${t.productsWord}\n` +
      `🥦 ${vegCount}  ·  🍓 ${fruitCount}  ·  🧆 ${specCount}\n\n` +
      `🚢 <b>${t.deliveryWord}:</b> <code>FOB</code> · <code>EXW</code> · <code>CFR</code> · <code>CIF</code>\n` +
      `📏 <b>Packs:</b> <code>400g · 1kg · 2.5kg · 10kg</code>\n` +
      `${t.updated}: <code>${escHtml(ctrl.currentVersion)}</code>\n` +
      `🟢 <b>${t.liveStatus}</b>` +
      `</blockquote>\n` +
      `${STYLE.dividerThin}\n` +
      `💡 <i>${t.pickHint}</i>\n` +
      `<code>${t.example}</code>`
    );
  };

  // ═══════════════════════════════════════════════════════
  // 🔍 SEARCH UI
  // ═══════════════════════════════════════════════════════
  const searchMenuKb = (lang: LangCode) => {
    const t = LANGS[lang];
    return InlineKeyboard.from([
      [cbBtn(t.home, "home")],
    ]);
  };

  // ═══════════════════════════════════════════════════════
  // 📋 COMMANDS
  // ═══════════════════════════════════════════════════════
  bot.command("myid", async (ctx) => {
    await ctx.reply(`🆔 <code>${ctx.from?.id}</code>`, { parse_mode: "HTML" });
  });

  bot.command("search", async (ctx) => {
    const uid = ctx.from?.id;
    if (!uid || !(await getUserRole(uid))) return;
    const lang = await getUserLang(uid);
    const t = LANGS[lang];
    await saveSession(uid, { step: "search" });
    await ctx.reply(`🔍 <b>${t.searchBtn}</b>\n<blockquote>${t.searchHint}</blockquote>`, {
      parse_mode: "HTML",
      reply_markup: searchMenuKb(lang),
    });
  });

  bot.command("favorites", async (ctx) => {
    const uid = ctx.from?.id;
    if (!uid || !(await getUserRole(uid))) return;
    await showFavorites(ctx, uid);
  });

  bot.command(["start", "help", "products"], async (ctx) => {
    const uid = ctx.from?.id;
    if (!uid || !(await getUserRole(uid))) {
      await ctx.reply(
        `🔒 <b>FARM FREEZ — Private Bot</b>\n` +
          `${STYLE.divider}\n` +
          `<blockquote>Tap below to request access:</blockquote>`,
        {
          parse_mode: "HTML",
          reply_markup: new InlineKeyboard().text("📩 Request Access / طلب انضمام", "reqaccess"),
        }
      );
      return;
    }
    const session = await getSession(uid);
    await ctx.reply(await welcomeText(session.lang), {
      parse_mode: "HTML",
      reply_markup: mainMenuKb(session.lang, session.favorites?.length ?? 0),
    });
  });

  // ═══════════════════════════════════════════════════════
  // 🔐 ACCESS REQUEST
  // ═══════════════════════════════════════════════════════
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
      `⏳ <b>تم إرسال طلبك للإدارة</b>\n` +
        `${STYLE.divider}\n` +
        `<blockquote>Request sent. You will be notified once approved.</blockquote>`,
      new InlineKeyboard()
    );
  });

  // ═══════════════════════════════════════════════════════
  // 🏠 HOME
  // ═══════════════════════════════════════════════════════
  bot.callbackQuery("home", async (ctx) => {
    await safeAnswer(ctx);
    const session = await getSession(ctx.from.id);
    await safeEdit(
      ctx,
      await welcomeText(session.lang),
      mainMenuKb(session.lang, session.favorites?.length ?? 0)
    );
  });

  // ═══════════════════════════════════════════════════════
  // 🌐 LANGUAGE MENU
  // ═══════════════════════════════════════════════════════
  bot.callbackQuery("langmenu", async (ctx) => {
    await safeAnswer(ctx);
    const lang = await getUserLang(ctx.from.id);
    await safeEdit(
      ctx,
      `🌐 <b>${LANGS[lang].chooseLang}</b>\n${STYLE.divider}\n<blockquote>Choose your language / اختر لغتك</blockquote>`,
      langMenuKb(lang)
    );
  });

  bot.callbackQuery(/^setlang:([a-z]{2})$/, async (ctx) => {
    const code = ctx.match[1] as LangCode;
    const lang: LangCode = code in LANGS ? code : "ar";
    await setUserLang(ctx.from.id, lang);
    await safeAnswer(ctx, LANGS[lang].langSaved);
    const session = await getSession(ctx.from.id);
    await safeEdit(
      ctx,
      await welcomeText(lang),
      mainMenuKb(lang, session.favorites?.length ?? 0)
    );
  });

  // ═══════════════════════════════════════════════════════
  // 🗂️ CATEGORY VIEW
  // ═══════════════════════════════════════════════════════
  bot.callbackQuery(/^cat:([^:]+):(\d+)$/, async (ctx) => {
    const uid = ctx.from.id;
    if (!(await getUserRole(uid))) {
      await safeAnswer(ctx, "🔒 Private bot", true);
      return;
    }
    await safeAnswer(ctx);
    const session = await getSession(uid);
    const lang = session.lang;
    const t = LANGS[lang];
    const cat = ctx.match[1];
    const page = Number(ctx.match[2]);

    const records = await getPublishedProducts();
    const all = groupCatalog(records);
    const filtered = cat === "all" ? all : all.filter((i) => i.category === cat);

    if (filtered.length === 0) {
      await safeEdit(
        ctx,
        `<b>${catTitles(cat, t)}</b>\n${STYLE.divider}\n<blockquote>${t.noProductsInCat}</blockquote>`,
        InlineKeyboard.from([[cbBtn(t.home, "home")]])
      );
      return;
    }

    const total = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    const safePage = Math.max(0, Math.min(page, total - 1));
    const chunk = filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rows: any[][] = [];
    for (let i = 0; i < chunk.length; i += 2) {
      const a = chunk[i];
      const nameA = lang === "ar" ? a.ar : a.en;
      const favA = session.favorites?.includes(pidOf(a.key)) ? "⭐ " : "";
      const r = [cbBtn(`${favA}${a.emoji} ${nameA}`.slice(0, 24), `p:${pidOf(a.key)}:all:both`)];
      if (chunk[i + 1]) {
        const b = chunk[i + 1];
        const nameB = lang === "ar" ? b.ar : b.en;
        const favB = session.favorites?.includes(pidOf(b.key)) ? "⭐ " : "";
        r.push(cbBtn(`${favB}${b.emoji} ${nameB}`.slice(0, 24), `p:${pidOf(b.key)}:all:both`));
      }
      rows.push(r);
    }

    // Navigation row
    if (total > 1) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const nav: any[] = [];
      if (safePage > 0) nav.push(cbBtn("‹‹", `cat:${cat}:0`), cbBtn("‹", `cat:${cat}:${safePage - 1}`));
      nav.push(cbBtn(`${safePage + 1} / ${total}`, "noop"));
      if (safePage < total - 1) nav.push(cbBtn("›", `cat:${cat}:${safePage + 1}`), cbBtn("››", `cat:${cat}:${total - 1}`));
      rows.push(nav);
    }

    // Quick actions
    rows.push([
      cbBtn(t.searchBtn, "search", "primary"),
      cbBtn(t.favoritesBtn, "favorites"),
    ]);
    rows.push([cbBtn(t.langsBtn, "langmenu"), cbBtn(t.home, "home")]);

    await safeEdit(
      ctx,
      `<b>${catTitles(cat, t)}</b>\n` +
        `${STYLE.dividerThin}\n` +
        `<code>${filtered.length} ${t.productsWord}</code>  ·  <code>${t.pageOf} ${safePage + 1}/${total}</code>\n` +
        `${STYLE.dividerThin}\n` +
        `<blockquote><i>${t.chooseItem}</i></blockquote>`,
      InlineKeyboard.from(rows)
    );
  });

  // ═══════════════════════════════════════════════════════
  // 📦 PRODUCT CARD — Enhanced
  // ═══════════════════════════════════════════════════════
  bot.callbackQuery(/^p:([^:]+):([^:]+):([^:]+)$/, async (ctx) => {
    const uid = ctx.from.id;
    if (!(await getUserRole(uid))) {
      await safeAnswer(ctx, "🔒 Private bot", true);
      return;
    }
    await safeAnswer(ctx);
    const session = await getSession(uid);
    const lang = session.lang;
    const t = LANGS[lang];
    const [, pid, pk, delCode] = ctx.match;

    const records = await getPublishedProducts();
    const catalog = groupCatalog(records);
    const item = catalog.find((c) => pidOf(c.key) === pid);

    if (!item) {
      await safeEdit(ctx, t.unavailable, mainMenuKb(lang, session.favorites?.length ?? 0));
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

    const isFav = session.favorites?.includes(pid) ?? false;

    // Pack row
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rows: any[][] = [];
    for (let i = 0; i < item.packs.length; i += 2) {
      const p1 = item.packs[i];
      const r = [
        cbBtn(
          `${pk === p1 ? "● " : ""}${packLabel(p1, t)}`,
          `p:${pid}:${p1}:${delCode}`,
          pk === p1 ? "primary" : undefined
        ),
      ];
      if (item.packs[i + 1]) {
        const p2 = item.packs[i + 1];
        r.push(
          cbBtn(
            `${pk === p2 ? "● " : ""}${packLabel(p2, t)}`,
            `p:${pid}:${p2}:${delCode}`,
            pk === p2 ? "primary" : undefined
          )
        );
      }
      rows.push(r);
    }

    // Delivery terms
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

    // Action row: favorite + calculator + compare
    rows.push([
      cbBtn(isFav ? t.removeFav : t.addFav, `fav:${pid}`, isFav ? "danger" : undefined),
      cbBtn(t.calcBtn, `calc:${pid}`),
    ]);

    // Navigation
    rows.push([
      cbBtn(t.back, `cat:${item.category}:0`),
      cbBtn(t.home, "home"),
    ]);

    await safeEdit(ctx, card, InlineKeyboard.from(rows));
  });

  // ═══════════════════════════════════════════════════════
  // ⭐ FAVORITES
  // ═══════════════════════════════════════════════════════
  async function showFavorites(ctx: Context, uid: number) {
    const session = await getSession(uid);
    const lang = session.lang;
    const t = LANGS[lang];
    const favs = session.favorites ?? [];

    if (favs.length === 0) {
      const msg = `${t.favoritesBtn}\n${STYLE.divider}\n<blockquote>${t.favoritesEmpty}</blockquote>`;
      if (ctx.callbackQuery) {
        await safeEdit(ctx, msg, mainMenuKb(lang));
      } else {
        await ctx.reply(msg, { parse_mode: "HTML", reply_markup: mainMenuKb(lang) });
      }
      return;
    }

    const records = await getPublishedProducts();
    const catalog = groupCatalog(records);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rows: any[][] = [];
    for (const pid of favs) {
      const item = catalog.find((c) => pidOf(c.key) === pid);
      if (!item) continue;
      const name = lang === "ar" ? item.ar : item.en;
      rows.push([cbBtn(`⭐ ${item.emoji} ${name}`.slice(0, 30), `p:${pid}:all:both`)]);
    }
    rows.push([cbBtn(t.home, "home")]);

    const msg =
      `${t.favoritesBtn}  ·  <code>${favs.length}</code>\n` +
      `${STYLE.dividerThin}\n` +
      `<blockquote>${t.chooseItem}</blockquote>`;

    const kb = InlineKeyboard.from(rows);
    if (ctx.callbackQuery) {
      await safeEdit(ctx, msg, kb);
    } else {
      await ctx.reply(msg, { parse_mode: "HTML", reply_markup: kb });
    }
  }

  bot.callbackQuery("favorites", async (ctx) => {
    const uid = ctx.from.id;
    if (!(await getUserRole(uid))) {
      await safeAnswer(ctx, "🔒 Private bot", true);
      return;
    }
    await safeAnswer(ctx);
    await showFavorites(ctx, uid);
  });

  bot.callbackQuery(/^fav:([^:]+)$/, async (ctx) => {
    const uid = ctx.from.id;
    if (!(await getUserRole(uid))) {
      await safeAnswer(ctx, "🔒 Private bot", true);
      return;
    }
    const pid = ctx.match[1];
    const lang = await getUserLang(uid);
    const t = LANGS[lang];
    const { added } = await toggleFavorite(uid, pid);
    await safeAnswer(ctx, added ? t.favAdded : t.favRemoved);
    // Refresh the product card by re-triggering
    await ctx.callbackQuery?.message;
    // Re-render current product card
    const records = await getPublishedProducts();
    const catalog = groupCatalog(records);
    const item = catalog.find((c) => pidOf(c.key) === pid);
    if (!item) return;
    // Simulate refresh by calling p handler logic manually
    const session = await getSession(uid);
    const itemRecs = records.filter((r) => r.itemNameEn.toLowerCase() === item.en.toLowerCase());
    const card = formatCustomerCard(itemRecs, null, null, lang === "ar" ? "ar" : "en");
    const isFav = session.favorites?.includes(pid) ?? false;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rows: any[][] = [];
    for (let i = 0; i < item.packs.length; i += 2) {
      const p1 = item.packs[i];
      const r = [cbBtn(packLabel(p1, t), `p:${pid}:${p1}:all`)];
      if (item.packs[i + 1]) {
        const p2 = item.packs[i + 1];
        r.push(cbBtn(packLabel(p2, t), `p:${pid}:${p2}:all`));
      }
      rows.push(r);
    }
    rows.push([
      cbBtn("💎 FOB", `p:${pid}:all:FOB`),
      cbBtn("🏭 EX WORK", `p:${pid}:all:EXW`),
    ]);
    rows.push([
      cbBtn("🚢 CFR", `p:${pid}:all:CFR`),
      cbBtn("🛡️ CIF", `p:${pid}:all:CIF`),
    ]);
    rows.push([
      cbBtn(`${t.allTerms}`, `p:${pid}:all:both`, "success"),
      cbBtn(`${t.allPacks}`, `p:${pid}:all:both`),
    ]);
    rows.push([
      cbBtn(isFav ? t.removeFav : t.addFav, `fav:${pid}`, isFav ? "danger" : undefined),
      cbBtn(t.calcBtn, `calc:${pid}`),
    ]);
    rows.push([cbBtn(t.back, `cat:${item.category}:0`), cbBtn(t.home, "home")]);

    await safeEdit(ctx, card, InlineKeyboard.from(rows));
  });

  // ═══════════════════════════════════════════════════════
  // 🧮 CALCULATOR
  // ═══════════════════════════════════════════════════════
  bot.callbackQuery(/^calc:([^:]+)$/, async (ctx) => {
    const uid = ctx.from.id;
    if (!(await getUserRole(uid))) {
      await safeAnswer(ctx, "🔒 Private bot", true);
      return;
    }
    const pid = ctx.match[1];
    await safeAnswer(ctx);
    const lang = await getUserLang(uid);
    const t = LANGS[lang];
    await saveSession(uid, { step: `calc:${pid}` });
    await safeEdit(
      ctx,
      `🧮 <b>${t.calcBtn}</b>\n${STYLE.divider}\n<blockquote>${t.calcHint}\n<code>Example: 5</code> (tons)</blockquote>`,
      InlineKeyboard.from([[cbBtn(t.back, "home")]])
    );
  });

  // ═══════════════════════════════════════════════════════
  // 🚫 NOOP
  // ═══════════════════════════════════════════════════════
  bot.callbackQuery("noop", async (ctx) => {
    await safeAnswer(ctx);
  });

  // ═══════════════════════════════════════════════════════
  // 💬 TEXT MESSAGE HANDLER
  // ═══════════════════════════════════════════════════════
  const handlePriceQuery = async (ctx: Context, rawText: string, voicePrefix = "") => {
    const uid = ctx.from?.id;
    if (!uid || !(await getUserRole(uid))) {
      await ctx.reply("🔒 Private bot. Send /start to request access.");
      return;
    }
    if (isRateLimited(uid)) {
      await ctx.reply("⏳ Too many requests. Please wait a moment.");
      return;
    }

    const session = await getSession(uid);
    const lang = session.lang;
    const t = LANGS[lang];

    // Handle calculator step
    if (session.step?.startsWith("calc:")) {
      const pid = session.step.split(":")[1];
      const tons = parseFloat(rawText.replace(",", "."));
      if (isNaN(tons) || tons <= 0 || tons > 10000) {
        await ctx.reply("❌ Invalid number. Try again (e.g., 5)", { parse_mode: "HTML" });
        return;
      }
      const records = await getPublishedProducts();
      const catalog = groupCatalog(records);
      const item = catalog.find((c) => pidOf(c.key) === pid);
      if (!item) {
        await saveSession(uid, { step: "idle" });
        await ctx.reply(t.unavailable);
        return;
      }
      const itemRecs = records.filter((r) => r.itemNameEn.toLowerCase() === item.en.toLowerCase());
      const name = lang === "ar" ? item.ar : item.en;

      // Build price lines per delivery term (using preferred valid pack: 1kg -> 2.5kg -> first valid)
      const lines: string[] = [];
      const validRecs = itemRecs.filter((r) => r.isValid);
      const rec =
        validRecs.find((r) => r.pack === "1kg") ??
        validRecs.find((r) => r.pack === "2.5kg") ??
        validRecs[0];
      if (rec) {
        const termPrices: Array<[string, number | null]> = [
          ["FOB", rec.fobM2],
          ["EXW", rec.exwM2],
          ["CFR", rec.cfrM2 ?? (rec.fobM2 !== null ? rec.fobM2 + 125 : null)],
          ["CIF", rec.cifM2 ?? (rec.fobM2 !== null ? rec.fobM2 + 130 : null)],
        ];
        for (const [term, rawPrice] of termPrices) {
          if (rawPrice !== null && Number.isFinite(rawPrice) && rawPrice > 0) {
            const total = rawPrice * tons;
            lines.push(
              `▸ <b>${term}:</b> <code>$${rawPrice.toFixed(2)}</code> × <code>${tons}t</code> = <b>$${total.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</b>`
            );
          }
        }
      }

      const reply =
        `${item.emoji} <b>${escHtml(name)}</b>\n` +
        `${STYLE.divider}\n` +
        `<blockquote>🧮 <b>${t.calcBtn}</b> — <code>${tons} tons</code>\n\n` +
        (lines.length ? lines.join("\n") : `<i>${t.unavailable}</i>`) +
        `</blockquote>`;

      await saveSession(uid, { step: "idle" });
      await ctx.reply(reply, {
        parse_mode: "HTML",
        reply_markup: InlineKeyboard.from([
          [
            cbBtn(t.calcBtn, `calc:${pid}`, "primary"),
            cbBtn(t.back, `p:${pid}:all:both`),
          ],
          [cbBtn(t.home, "home")],
        ]),
      });
      return;
    }

    // Handle search step
    if (session.step === "search") {
      await saveSession(uid, { step: "idle" });
      // Falls through to normal price query
    }

    const q = parseQuery(rawText);
    if (!q.itemText) {
      await ctx.reply(`${voicePrefix}${t.pickHint}\n<code>${t.example}</code>`, {
        parse_mode: "HTML",
        reply_markup: mainMenuKb(lang, session.favorites?.length ?? 0),
      });
      return;
    }

    const records = await getPublishedProducts();
    const { chosen, candidates } = pickItem(findItems(q.itemText, records));

    if (!chosen) {
      if (!candidates.length) {
        await ctx.reply(
          `${voicePrefix}${t.notFound} <code>${escHtml(q.itemText)}</code>\n${STYLE.dividerThin}\n<blockquote>💡 Try: <code>${t.example}</code></blockquote>`,
          {
            parse_mode: "HTML",
            reply_markup: mainMenuKb(lang, session.favorites?.length ?? 0),
          }
        );
        return;
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const rows: any[][] = candidates.slice(0, 6).map((c) => {
        const label =
          lang === "ar"
            ? c.records[0].itemNameAr || c.records[0].itemNameEn
            : c.records[0].itemNameEn;
        return [cbBtn(label.slice(0, 28), `p:${pidOf(c.itemKey)}:all:both`)];
      });
      rows.push([cbBtn(t.home, "home")]);
      await ctx.reply(`${voicePrefix}🤔 <b>${t.whichItem}</b>`, {
        parse_mode: "HTML",
        reply_markup: InlineKeyboard.from(rows),
      });
      return;
    }

    const card = formatCustomerCard(
      chosen.records,
      q.pack,
      q.delivery,
      lang === "ar" ? "ar" : "en"
    );
    const pid = pidOf(chosen.itemKey);
    const pk = q.pack ?? "all";
    const del = q.delivery ?? "both";
    const isFav = session.favorites?.includes(pid) ?? false;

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
        cbBtn(isFav ? t.removeFav : t.addFav, `fav:${pid}`, isFav ? "danger" : undefined),
      ],
      [
        cbBtn(t.calcBtn, `calc:${pid}`),
        cbBtn(t.home, "home"),
      ],
    ]);

    await ctx.reply(`${voicePrefix}${card}`, { parse_mode: "HTML", reply_markup: kb });
  };

  bot.on("message:text", async (ctx) => {
    await handlePriceQuery(ctx, ctx.message.text);
  });

  // ═══════════════════════════════════════════════════════
  // 🎙️ VOICE HANDLER
  // ═══════════════════════════════════════════════════════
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
        await ctx.reply(
          "🎙 لم أتمكن من سماع الصوت بوضوح، جرّب التسجيل مرة أخرى أو اكتب الطلب نصاً."
        );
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

// ═══════════════════════════════════════════════════════
// 🏷️ CATEGORY TITLES
// ═══════════════════════════════════════════════════════
function catTitles(cat: string, t: LangStrings): string {
  const map: Record<string, string> = {
    all: t.allProducts,
    vegetables: t.veg,
    fruits: t.fruit,
    specialty: t.specialty,
  };
  return map[cat] ?? t.allProducts;
}

// ═══════════════════════════════════════════════════════
// 🌐 WEBHOOK ENTRY POINT
// ═══════════════════════════════════════════════════════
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