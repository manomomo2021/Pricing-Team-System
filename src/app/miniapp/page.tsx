"use client";

import { useEffect, useMemo, useState } from "react";

interface PublicProduct {
  id: string;
  en: string;
  ar: string;
  emoji: string;
  category: "vegetables" | "fruits" | "specialty";
  image?: string | null;
  packs: Record<string, { FOB: number | null; EXW: number | null; CFR: number | null; CIF: number | null }>;
}

const PACK_AR: Record<string, string> = { "400g": "400 جم", "1kg": "1 كيلو", "2.5kg": "2.5 كيلو", bulk: "بالك 10ك" };
const PACK_EN: Record<string, string> = { "400g": "400 g", "1kg": "1 kg", "2.5kg": "2.5 kg", bulk: "Bulk 10kg" };

export default function MiniAppPage() {
  const [products, setProducts] = useState<PublicProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [lang, setLang] = useState<"ar" | "en">("ar");
  const [basis, setBasis] = useState<"FOB" | "EXW" | "CFR" | "CIF">("FOB");
  const [cat, setCat] = useState<"all" | "vegetables" | "fruits" | "specialty">("all");
  const [query, setQuery] = useState("");
  const [selectedPack, setSelectedPack] = useState<Record<string, string>>({});
  const [toast, setToast] = useState("");

  useEffect(() => {
    fetch("/api/prices/public")
      .then((r) => r.json())
      .then((d) => setProducts(d.products ?? []))
      .finally(() => setLoading(false));
  }, []);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(""), 1600);
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return products.filter((p) => {
      if (cat !== "all" && p.category !== cat) return false;
      if (!q) return true;
      return p.en.toLowerCase().includes(q) || p.ar.toLowerCase().includes(q);
    });
  }, [products, cat, query]);

  const packOf = (p: PublicProduct) => {
    const keys = Object.keys(p.packs);
    return selectedPack[p.id] ?? (keys.includes("1kg") ? "1kg" : keys.includes("2.5kg") ? "2.5kg" : keys[0] ?? "");
  };

  const fmt = (n: number | null | undefined) =>
    n == null ? "—" : n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const isAr = lang === "ar";
  const labels = isAr ? PACK_AR : PACK_EN;

  return (
    <div dir={isAr ? "rtl" : "ltr"} className="min-h-screen bg-gradient-to-br from-[#04130f] via-[#031018] to-[#07221b] text-[#f3faf7] p-4 pb-16">
      {toast && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 rounded-full bg-emerald-950/90 border border-emerald-400/50 px-4 py-2 text-xs font-bold shadow-lg">
          {toast}
        </div>
      )}

      <div className="max-w-lg mx-auto space-y-3">
        <header className="rounded-3xl border border-white/15 bg-white/5 backdrop-blur-xl p-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-emerald-400/20 border border-emerald-300/40 grid place-items-center text-xl">
              🌿
            </div>
            <div>
              <h1 className="font-extrabold text-lg leading-tight">FARM FREEZ</h1>
              <p className="text-[11px] text-emerald-100/65">
                {isAr ? "مكتب أسعار التصدير الرسمي · USD / طن" : "Official Export Price Desk · USD / Ton"}
              </p>
            </div>
          </div>
          <button
            onClick={() => setLang(isAr ? "en" : "ar")}
            className="rounded-xl border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-bold"
          >
            {isAr ? "EN" : "AR"}
          </button>
        </header>

        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={isAr ? "ابحث عن أي منتج..." : "Search any product..."}
          className="w-full rounded-2xl border border-white/15 bg-white/5 backdrop-blur-xl px-4 py-3 text-sm outline-none focus:border-emerald-400/50"
        />

        <div className="grid grid-cols-4 gap-1 rounded-2xl border border-white/15 bg-white/5 p-1">
          {(["FOB", "EXW", "CFR", "CIF"] as const).map((b) => (
            <button
              key={b}
              onClick={() => setBasis(b)}
              className={`rounded-xl py-2 text-[11px] font-bold transition ${
                basis === b
                  ? "bg-emerald-400/25 border border-emerald-300/50 text-white"
                  : "text-emerald-100/60"
              }`}
            >
              {b === "EXW" ? "🏭 EXW" : b === "FOB" ? "💎 FOB" : b === "CFR" ? "🚢 CFR" : "🛡️ CIF"}
            </button>
          ))}
        </div>

        <div className="flex gap-2 overflow-x-auto pb-1">
          {(
            [
              ["all", isAr ? "الكل" : "All"],
              ["vegetables", isAr ? "🥦 خضروات" : "🥦 Vegetables"],
              ["fruits", isAr ? "🍓 فواكه" : "🍓 Fruits"],
              ["specialty", isAr ? "🧆 شرقية" : "🧆 Specialty"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setCat(id)}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold border transition ${
                cat === id
                  ? "bg-emerald-400 text-[#03150f] border-transparent"
                  : "bg-white/5 text-emerald-100/70 border-white/15"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="text-center py-12 text-sm text-emerald-100/60">
            {isAr ? "جاري تحميل الأسعار..." : "Loading prices..."}
          </div>
        ) : (
          <div className="grid gap-3">
            {filtered.map((p) => {
              const pk = packOf(p);
              const price = pk ? p.packs[pk]?.[basis] : null;
              return (
                <article
                  key={p.id}
                  className="rounded-2xl border border-white/15 bg-white/5 backdrop-blur-xl p-3.5"
                >
                  <div className="flex items-start justify-between gap-2 mb-2.5">
                    <div className="flex items-center gap-2.5">
                      <div className="w-12 h-12 rounded-xl bg-white/10 grid place-items-center text-xl overflow-hidden shrink-0">
                        {p.image ? (
                          <img src={p.image} alt={p.en} className="w-full h-full object-cover" loading="lazy" />
                        ) : (
                          p.emoji
                        )}
                      </div>
                      <div>
                        <div className="font-bold text-sm">{isAr ? p.ar : p.en}</div>
                        <div className="text-[11px] text-emerald-100/60">{isAr ? p.en : p.ar}</div>
                      </div>
                    </div>
                    <div className={isAr ? "text-left" : "text-right"}>
                      <div className="font-extrabold text-lg text-emerald-300 tabular-nums">
                        {price != null ? `$${fmt(price)}` : isAr ? "غير متاح" : "N/A"}
                      </div>
                      <div className="text-[10px] text-emerald-100/60">
                        {basis === "EXW" ? "EX WORK" : basis} {price != null ? (isAr ? "/ طن" : "/ ton") : ""}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5 mb-2.5">
                    {Object.keys(p.packs).map((k) => (
                      <button
                        key={k}
                        onClick={() => setSelectedPack((s) => ({ ...s, [p.id]: k }))}
                        className={`rounded-full px-2.5 py-1 text-[11px] font-bold border ${
                          k === pk
                            ? "bg-sky-400/25 border-sky-300/60 text-white"
                            : "bg-white/5 border-white/10 text-emerald-100/65"
                        }`}
                      >
                        {labels[k] ?? k}
                      </button>
                    ))}
                  </div>

                  <button
                    onClick={() => {
                      const txt = `${p.en} (${pk}) — ${basis === "EXW" ? "EX WORK" : basis}: ${price != null ? `$${fmt(price)}/ton` : "N/A"}`;
                      navigator.clipboard?.writeText(txt).catch(() => {});
                      showToast(isAr ? "✅ تم نسخ السعر" : "✅ Price copied");
                    }}
                    className="w-full rounded-xl border border-white/15 bg-white/10 hover:bg-white/15 py-2 text-xs font-bold transition"
                  >
                    {isAr ? "📋 نسخ السعر" : "📋 Copy Price"}
                  </button>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
