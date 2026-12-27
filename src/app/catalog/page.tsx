"use client";

import { useMemo, useState } from "react";

interface CatalogItem {
  id: string;
  en: string;
  ar: string;
  cat: "vegetables" | "fruits";
  image: string;
  packs: string[];
}

const ITEMS: CatalogItem[] = [
  // Vegetables
  { id: "artichoke", en: "Artichoke Bottoms & Hearts", ar: "خرشوف (قواعد وقلوب)", cat: "vegetables", image: "/products/artichoke.jpg", packs: ["400g", "1kg", "2.5kg", "10kg"] },
  { id: "broccoli", en: "Broccoli", ar: "بروكلي", cat: "vegetables", image: "/products/broccoli.jpg", packs: ["400g", "1kg", "2.5kg", "10kg"] },
  { id: "cauliflower", en: "Cauliflower", ar: "قرنبيط", cat: "vegetables", image: "/products/cauliflower.jpg", packs: ["400g", "1kg", "2.5kg", "10kg"] },
  { id: "okra-extra", en: "Okra Extra", ar: "بامية إكسترا", cat: "vegetables", image: "/products/okra-extra.jpg", packs: ["400g", "1kg", "2.5kg", "10kg"] },
  { id: "okra-zero", en: "Okra Zero", ar: "بامية زيرو", cat: "vegetables", image: "/products/okra-zero.jpg", packs: ["400g", "1kg", "2.5kg", "10kg"] },
  { id: "okra-fine", en: "Okra Fine", ar: "بامية فاين", cat: "vegetables", image: "/products/okra-fine.jpg", packs: ["400g", "1kg", "2.5kg", "10kg"] },
  { id: "okra-one", en: "Okra One", ar: "بامية وان", cat: "vegetables", image: "/products/okra-one.jpg", packs: ["400g", "1kg", "2.5kg", "10kg"] },
  { id: "cut-green-beans", en: "Cut Green Beans", ar: "فاصوليا خضراء مقطعة", cat: "vegetables", image: "/products/cut-green-beans.jpg", packs: ["400g", "1kg", "2.5kg", "10kg"] },
  { id: "sweet-peas", en: "Green Sweet Peas", ar: "بسلة خضراء حلوة", cat: "vegetables", image: "/products/sweet-peas.jpg", packs: ["400g", "1kg", "2.5kg", "10kg"] },
  { id: "peas-and-carrots", en: "Peas & Carrots", ar: "بسلة وجزر", cat: "vegetables", image: "/products/peas-and-carrots.jpg", packs: ["400g", "1kg", "2.5kg", "10kg"] },
  { id: "mixed-vegetables", en: "Mixed Vegetables", ar: "خضار مشكل", cat: "vegetables", image: "/products/mixed-vegetables.jpg", packs: ["400g", "1kg", "2.5kg", "10kg"] },
  { id: "sweet-corn", en: "Sweet Corn", ar: "ذرة حلوة", cat: "vegetables", image: "/products/sweet-corn.jpg", packs: ["400g", "1kg", "2.5kg", "10kg"] },
  { id: "spinach", en: "Spinach", ar: "سبانخ", cat: "vegetables", image: "/products/spinach.jpg", packs: ["400g", "1kg", "2.5kg", "10kg"] },
  { id: "minced-molokhia", en: "Minced Molokhia", ar: "ملوخية مفرومة", cat: "vegetables", image: "/products/minced-molokhia.jpg", packs: ["400g", "1kg", "2.5kg", "10kg"] },
  { id: "molokhia-leaves", en: "Molokhia Leaves", ar: "أوراق ملوخية", cat: "vegetables", image: "/products/molokhia-leaves.jpg", packs: ["400g", "1kg", "2.5kg", "10kg"] },
  { id: "broad-beans", en: "Broad Beans (Fava)", ar: "فول عريض (فول حب)", cat: "vegetables", image: "/products/broad-beans.jpg", packs: ["400g", "1kg", "2.5kg", "10kg"] },
  { id: "green-broad-beans", en: "Green Broad Beans", ar: "فول أخضر", cat: "vegetables", image: "/products/green-broad-beans.jpg", packs: ["400g", "1kg", "2.5kg", "10kg"] },
  { id: "colocasia", en: "Colocasia (Taro)", ar: "قلقاس", cat: "vegetables", image: "/products/colocasia.jpg", packs: ["400g", "1kg", "2.5kg", "10kg"] },
  { id: "garlic", en: "Frozen Garlic", ar: "ثوم مجمد", cat: "vegetables", image: "/products/garlic.jpg", packs: ["400g", "1kg", "2.5kg", "10kg"] },
  { id: "onion", en: "Frozen Onion", ar: "بصل مجمد", cat: "vegetables", image: "/products/onion.jpg", packs: ["400g", "1kg", "2.5kg", "10kg"] },

  // Fruits
  { id: "strawberry", en: "IQF Strawberry", ar: "فراولة مجمدة (IQF)", cat: "fruits", image: "/products/strawberry.jpg?v=2", packs: ["400g", "1kg", "2.5kg", "10kg"] },
  { id: "mango", en: "Frozen Mango", ar: "مانجو مجمدة", cat: "fruits", image: "/products/mango.jpg", packs: ["400g", "1kg", "2.5kg", "10kg"] },
  { id: "pomegranate", en: "Pomegranate Arils", ar: "رمان فرط", cat: "fruits", image: "/products/pomegranate.jpg", packs: ["400g", "1kg", "2.5kg", "10kg"] },
  { id: "apricots", en: "Frozen Apricots", ar: "مشمش مجمد", cat: "fruits", image: "/products/apricots.jpg", packs: ["400g", "1kg", "2.5kg", "10kg"] },
  { id: "mixed-berries", en: "Mixed Berries", ar: "توت مشكل", cat: "fruits", image: "/products/mixed-berries.jpg", packs: ["400g", "1kg", "2.5kg", "10kg"] },
];

export default function CatalogPage() {
  const [lang, setLang] = useState<"ar" | "en">("en");
  const [cat, setCat] = useState<"all" | "vegetables" | "fruits">("all");
  const [query, setQuery] = useState("");

  const isAr = lang === "ar";
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ITEMS.filter((it) => {
      if (cat !== "all" && it.cat !== cat) return false;
      if (!q) return true;
      return it.en.toLowerCase().includes(q) || it.ar.toLowerCase().includes(q);
    });
  }, [cat, query]);

  return (
    <div dir={isAr ? "rtl" : "ltr"} className="min-h-screen bg-[#f5f8f6] text-[#10261d]">
      {/* Hero / Cover Header */}
      <header className="bg-gradient-to-br from-[#0e3525] via-[#144530] to-[#1d5e43] text-white print:bg-[#144530]">
        <div className="max-w-6xl mx-auto px-5 py-8 md:py-12">
          <div className="flex flex-wrap items-center justify-between gap-4 mb-8 print:hidden">
            <div className="bg-white rounded-xl px-4 py-2 shadow-sm">
              <img src="/products/logo.jpg" alt="FARM FREEZ" className="h-8 md:h-9 w-auto object-contain" />
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setLang(isAr ? "en" : "ar")}
                className="rounded-xl border border-white/25 bg-white/10 hover:bg-white/20 px-3.5 py-2 text-xs font-bold transition"
              >
                {isAr ? "English" : "العربية"}
              </button>
              <button
                onClick={() => window.print()}
                className="rounded-xl bg-white text-[#144530] hover:bg-emerald-50 px-4 py-2 text-xs font-extrabold shadow transition"
              >
                {isAr ? "🖨 طباعة / PDF" : "🖨 Print / PDF"}
              </button>
            </div>
          </div>

          <div className="hidden print:flex items-center justify-between mb-6 pb-4 border-b border-white/20">
            <div className="bg-white rounded-lg px-3 py-1.5">
              <img src="/products/logo.jpg" alt="FARM FREEZ" className="h-8 w-auto" />
            </div>
            <div className="text-xs opacity-90">IQF Export Product Catalog</div>
          </div>

          <div className="max-w-2xl">
            <p className="text-xs uppercase tracking-[0.2em] text-emerald-200 font-bold mb-2">
              {isAr ? "الشركة العربية للدواجن والتبريد والتعبئة" : "Arabian Company for Poultry, Cooling & Packing"}
            </p>
            <h1 className="text-3xl md:text-5xl font-black tracking-tight mb-3">
              {isAr ? "كتالوج منتجات التصدير IQF" : "IQF Export Product Catalog"}
            </h1>
            <p className="text-sm md:text-base text-emerald-100/90 leading-relaxed">
              {isAr
                ? "خضروات وفواكه مصرية مجمدة بتقنية التجميد السريع الفردي (IQF) بأعلى معايير الجودة العالمية للتصدير."
                : "Premium Egyptian frozen vegetables & fruits individually quick frozen (IQF) to international export standards."}
            </p>
          </div>

          {/* Packaging summary strip */}
          <div className="mt-8 grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { pack: "400 g", desc: isAr ? "20 كيس × 400 جم = 8 كجم" : "20 × 400g = 8 kg / ctn" },
              { pack: "1 kg", desc: isAr ? "10 كيس × 1 كجم = 10 كجم" : "10 × 1kg = 10 kg / ctn" },
              { pack: "2.5 kg", desc: isAr ? "4 كيس × 2.5 كجم = 10 كجم" : "4 × 2.5kg = 10 kg / ctn" },
              { pack: "Bulk 10 kg", desc: isAr ? "كرتونة بالك 10 كجم" : "10 kg bulk carton" },
            ].map((s) => (
              <div key={s.pack} className="rounded-xl bg-white/10 border border-white/15 backdrop-blur px-3.5 py-2.5">
                <div className="font-extrabold text-sm text-white">{s.pack}</div>
                <div className="text-[11px] text-emerald-100/85 mt-0.5">{s.desc}</div>
              </div>
            ))}
          </div>
        </div>
      </header>

      {/* Filters (hidden in print) */}
      <div className="max-w-6xl mx-auto px-5 py-6 print:hidden">
        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
          <div className="flex gap-2">
            {(
              [
                ["all", isAr ? `الكل (${ITEMS.length})` : `All (${ITEMS.length})`],
                ["vegetables", isAr ? "🥦 خضروات" : "🥦 Vegetables"],
                ["fruits", isAr ? "🍓 فواكه" : "🍓 Fruits"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                onClick={() => setCat(id)}
                className={`rounded-full px-4 py-2 text-xs font-bold border transition ${
                  cat === id
                    ? "bg-[#144530] text-white border-[#144530]"
                    : "bg-white text-[#144530] border-[#144530]/20 hover:border-[#144530]/50"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={isAr ? "ابحث عن منتج..." : "Search products..."}
            className="rounded-xl border border-[#144530]/20 bg-white px-4 py-2 text-sm outline-none focus:border-[#144530] sm:w-64"
          />
        </div>
      </div>

      {/* Product Grid */}
      <main className="max-w-6xl mx-auto px-5 pb-12">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 print:grid-cols-3 print:gap-3">
          {filtered.map((item) => (
            <article
              key={item.id}
              className="group rounded-2xl bg-white border border-emerald-900/10 overflow-hidden shadow-sm hover:shadow-md transition break-inside-avoid"
            >
              <div className="aspect-square bg-white p-3 grid place-items-center overflow-hidden">
                <img
                  src={item.image}
                  alt={item.en}
                  loading="lazy"
                  className="w-full h-full object-contain group-hover:scale-105 transition duration-300"
                />
              </div>
              <div className="px-3.5 pb-3.5 pt-2 border-t border-emerald-900/5">
                <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-700/80 mb-0.5">
                  {item.cat === "vegetables" ? (isAr ? "خضروات IQF" : "IQF Vegetable") : (isAr ? "فواكه IQF" : "IQF Fruit")}
                </div>
                <h2 className="font-extrabold text-sm text-[#10261d] leading-snug">
                  {isAr ? item.ar : item.en}
                </h2>
                <p className="text-[11px] text-[#4b6359] mt-0.5">
                  {isAr ? item.en : item.ar}
                </p>
                <div className="flex flex-wrap gap-1 mt-2.5">
                  {item.packs.map((pk) => (
                    <span
                      key={pk}
                      className="rounded-md bg-emerald-50 border border-emerald-200/70 px-1.5 py-0.5 text-[10px] font-bold text-[#144530]"
                    >
                      {pk}
                    </span>
                  ))}
                </div>
              </div>
            </article>
          ))}
        </div>
      </main>

      {/* Contact / Footer */}
      <footer className="bg-[#144530] text-white py-8 px-5 print:py-5">
        <div className="max-w-6xl mx-auto flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div>
            <div className="font-black text-lg tracking-wide">FARM FREEZ</div>
            <div className="text-xs text-emerald-100/85 mt-1">
              Arabian Company for Poultry, Cooling & Packing · Cairo, Egypt
            </div>
            <div className="text-xs text-emerald-200/80 mt-0.5">
              FOB · EX WORK · CFR · CIF  |  Export@farmfreez.com
            </div>
          </div>
          <div className="flex flex-wrap gap-2 print:hidden">
            <a
              href="https://wa.me/201120309075?text=مرحبا"
              target="_blank"
              rel="noreferrer"
              className="rounded-xl bg-emerald-400 text-[#0c2b1e] px-4 py-2.5 text-xs font-extrabold hover:bg-emerald-300 transition"
            >
              {isAr ? "💬 اطلب عرض سعر على واتساب" : "💬 Request Quote on WhatsApp"}
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
