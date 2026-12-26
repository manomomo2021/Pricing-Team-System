import { createHash } from "node:crypto";
import { groupCatalog } from "@/lib/pricing/formatter";
import { getPublishedProducts } from "@/lib/pricing/service";

export type ProductRecord = Awaited<ReturnType<typeof getPublishedProducts>>[number];
export type CatalogItem = ReturnType<typeof groupCatalog>[number];

export const pidOf = (key: string) => createHash("sha1").update(key).digest("hex").slice(0, 10);

export async function loadCatalog() {
  const records = await getPublishedProducts();
  const items = groupCatalog(records);
  const byPid = new Map(items.map((i) => [pidOf(i.key), i] as const));

  const recordsOf = (item: CatalogItem): ProductRecord[] =>
    records.filter((r) => r.itemNameEn.toLowerCase() === item.en.toLowerCase());

  /** Maps a search hit to its catalog entry by name, so button ids always match. */
  const fromRecord = (record: ProductRecord): CatalogItem | undefined =>
    items.find((i) => i.en.toLowerCase() === record.itemNameEn.toLowerCase());

  return { records, items, byPid, recordsOf, fromRecord };
}

export type Catalog = Awaited<ReturnType<typeof loadCatalog>>;
