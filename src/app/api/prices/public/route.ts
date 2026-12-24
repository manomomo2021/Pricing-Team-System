import { NextResponse } from "next/server";
import { groupCatalog } from "@/lib/pricing/formatter";
import { getControl, getPublishedProducts } from "@/lib/pricing/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Public read-only endpoint: exposes ONLY item names, packs, and 15% FOB/EX WORK prices. */
export async function GET() {
  const [ctrl, recs] = await Promise.all([getControl(), getPublishedProducts()]);
  const catalog = groupCatalog(recs);

  const products = catalog.map((it) => {
    const packs: Record<string, { FOB: number | null; EXW: number | null }> = {};
    for (const r of recs) {
      if (r.itemNameEn.toLowerCase() !== it.en.toLowerCase()) continue;
      if (!r.isValid) continue;
      packs[r.pack] = {
        FOB: r.fobM2 !== null ? Number(r.fobM2.toFixed(2)) : null,
        EXW: r.exwM2 !== null ? Number(r.exwM2.toFixed(2)) : null,
      };
    }
    return {
      id: it.key,
      en: it.en,
      ar: it.ar,
      emoji: it.emoji,
      category: it.category,
      packs,
    };
  });

  return NextResponse.json(
    {
      brand: "FARM FREEZ",
      version: ctrl.currentVersion,
      products,
    },
    {
      headers: {
        "Cache-Control": "s-maxage=60, stale-while-revalidate=120",
      },
    }
  );
}
