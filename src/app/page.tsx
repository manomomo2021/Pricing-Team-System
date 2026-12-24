import Link from "next/link";

export default function HomePage() {
  return (
    <main className="min-h-screen flex items-center justify-center p-6 bg-gradient-to-br from-[#04130f] via-[#031018] to-[#07221b]">
      <div className="max-w-lg w-full rounded-3xl border border-white/15 bg-white/5 backdrop-blur-xl p-8 text-center shadow-2xl">
        <div className="text-4xl mb-3">🌿</div>
        <h1 className="text-2xl font-extrabold tracking-wide text-emerald-300">
          FARM FREEZ
        </h1>
        <p className="text-sm text-emerald-100/70 mt-1">
          نظام فريق التسعير السحابي — Next.js 15 + NeonDB + Vercel
        </p>

        <div className="mt-6 grid gap-3">
          <Link
            href="/miniapp"
            className="block rounded-2xl bg-emerald-400/20 hover:bg-emerald-400/30 border border-emerald-300/40 py-3 px-4 font-bold text-emerald-100 transition"
          >
            ✨ فتح الكتالوج الزجاجي (Mini App)
          </Link>
          <a
            href="/api/prices/public"
            className="block rounded-2xl bg-white/5 hover:bg-white/10 border border-white/15 py-2.5 px-4 text-sm text-emerald-100/80 transition"
          >
            JSON API للأسعار العامة
          </a>
        </div>
      </div>
    </main>
  );
}
