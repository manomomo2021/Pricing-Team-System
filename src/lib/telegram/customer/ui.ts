/* eslint-disable @typescript-eslint/no-explicit-any */
import { InlineKeyboard } from "grammy";
import { escHtml } from "@/lib/pricing/formatter";
import { pidOf, type CatalogItem } from "./catalog";
import { ALL_LANG_CODES, tr, type LangCode, type LangStrings } from "./i18n";
import type { Session } from "./state";

export const PAGE_SIZE = 8;
export const DIVIDER = "━━━━━━━━━━━━━━━━━━━━";
const TERMS = ["FOB", "EXW", "CFR", "CIF"] as const;
const TERM_ICON: Record<string, string> = { FOB: "💎", EXW: "🏭", CFR: "🚢", CIF: "🛡️" };

type BtnStyle = "primary" | "success" | "danger";
export const btn = (text: string, data: string, style?: BtnStyle): any =>
  style ? { text, callback_data: data, style } : { text, callback_data: data };

const pairs = <T>(list: T[]): T[][] =>
  Array.from({ length: Math.ceil(list.length / 2) }, (_, i) => list.slice(i * 2, i * 2 + 2));

export const itemName = (item: CatalogItem, lang: LangCode) => (lang === "ar" ? item.ar : item.en);

const itemBtn = (item: CatalogItem, lang: LangCode) =>
  btn(`${item.emoji} ${itemName(item, lang)}`.slice(0, 28), `p:${pidOf(item.key)}:all:both`);

export function packLabel(pk: string, t: LangStrings): string {
  const labels: Record<string, string> = {
    "400g": t.pack400,
    "1kg": t.pack1,
    "2.5kg": t.pack25,
    bulk: t.packBulk,
  };
  return labels[pk] ?? pk;
}

export function welcomeText(lang: LangCode, count: number, version: string, name?: string) {
  const t = tr(lang);
  return [
    "<b>🌿 FARM FREEZ</b>  ·  <i>Export Price Desk</i>",
    `<b>${t.company}</b>`,
    DIVIDER,
    name ? `👋 <b>${escHtml(name)}</b>` : "",
    "<blockquote>" +
      [
        `✨ <b>${t.subtitle}</b>`,
        `📦 <b>${count} ${t.productsWord}</b>  ·  <code>400g · 1kg · 2.5kg · Bulk</code>`,
        `🚢 <b>${t.deliveryWord}:</b> <code>FOB · EXW · CFR · CIF</code>`,
        `🕒 <b>${t.updateWord}:</b> <code>${escHtml(version)}</code>`,
      ].join("\n") +
      "</blockquote>",
    `<i>${t.pickHint}</i>`,
    `<code>${t.example}</code>`,
  ]
    .filter(Boolean)
    .join("\n");
}

export function mainMenu(session: Session, miniAppUrl?: string) {
  const t = tr(session.lang);
  const count = session.quote.length ? ` (${session.quote.length})` : "";
  const rows: any[][] = [
    [btn(t.veg, "cat:vegetables:0", "success"), btn(t.fruit, "cat:fruits:0", "primary")],
    [btn(t.specialty, "cat:specialty:0"), btn(t.allProducts, "cat:all:0")],
    [btn(t.favBtn, "favs"), btn(t.recentBtn, "recent")],
    [btn(`${t.quoteBtn}${count}`, "quote", session.quote.length ? "success" : undefined)],
    [btn(t.helpBtn, "help"), btn(t.langsBtn, "langmenu")],
  ];
  // Mini App catalog button kept hidden per user preference (uncomment to enable).
  void miniAppUrl;
  return InlineKeyboard.from(rows);
}

export function langMenu(current: LangCode) {
  const rows = pairs(ALL_LANG_CODES).map((row) =>
    row.map((code) =>
      btn(
        `${code === current ? "● " : ""}${tr(code).flagName}`,
        `setlang:${code}`,
        code === current ? "success" : undefined
      )
    )
  );
  rows.push([btn(tr(current).home, "home")]);
  return InlineKeyboard.from(rows);
}

export function listMenu(items: CatalogItem[], lang: LangCode, footer: any[][] = []) {
  const rows = pairs(items).map((row) => row.map((i) => itemBtn(i, lang)));
  rows.push(...footer, [btn(tr(lang).home, "home")]);
  return InlineKeyboard.from(rows);
}

export function categoryPager(cat: string, page: number, total: number): any[][] {
  if (total <= 1) return [];
  const nav: any[] = [];
  if (page > 0) nav.push(btn("‹", `cat:${cat}:${page - 1}`));
  nav.push(btn(`${page + 1} / ${total}`, "noop"));
  if (page < total - 1) nav.push(btn("›", `cat:${cat}:${page + 1}`));
  return [nav];
}

export function productMenu(
  item: CatalogItem,
  pk: string,
  del: string,
  session: Session,
  backPage: number
) {
  const t = tr(session.lang);
  const pid = pidOf(item.key);
  const mark = (on: boolean, label: string) => (on ? `● ${label}` : label);

  const rows: any[][] = pairs(item.packs as string[]).map((row) =>
    row.map((p) =>
      btn(mark(pk === p, packLabel(p, t)), `p:${pid}:${p}:${del}`, pk === p ? "primary" : undefined)
    )
  );
  for (const row of pairs([...TERMS])) {
    rows.push(
      row.map((term) =>
        btn(
          `${del === term ? "●" : TERM_ICON[term]} ${term === "EXW" ? "EX WORK" : term}`,
          `p:${pid}:${pk}:${term}`,
          del === term ? "primary" : undefined
        )
      )
    );
  }
  rows.push([
    btn(mark(del === "both", t.allTerms), `p:${pid}:${pk}:both`),
    btn(mark(pk === "all", t.allPacks), `p:${pid}:all:${del}`),
  ]);
  rows.push([
    btn(session.favorites.includes(pid) ? t.favRemove : t.favAdd, `fav:${pid}:${pk}:${del}`),
    btn("📸 صورة المنتج", `img:${pid}`),
  ]);
  rows.push([btn(t.quoteAdd, `qadd:${pid}:${pk}:${del}`, "success")]);
  if (session.quote.length) rows.push([btn(`${t.quoteBtn} (${session.quote.length})`, "quote")]);
  rows.push([btn(t.back, `cat:${item.category}:${backPage}`), btn(t.home, "home")]);
  return InlineKeyboard.from(rows);
}
