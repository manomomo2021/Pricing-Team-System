/** Maps each FARM FREEZ product name to its optimized public JPEG under /public/products/. */
const IMAGE_RULES: Array<[RegExp, string]> = [
  [/artichoke/i, "artichoke.jpg"],
  [/broccoli/i, "broccoli.jpg"],
  [/cauliflower/i, "cauliflower.jpg"],
  [/colocasia|taro/i, "colocasia.jpg"],
  [/cut\s*green\s*beans?|green\s*beans?/i, "cut-green-beans.jpg"],
  [/apricot/i, "apricots.jpg"],
  [/garlic/i, "garlic.jpg"],
  [/green\s*broad\s*beans?/i, "green-broad-beans.jpg"],
  [/double\s*fava|fava\s*beans?|broad\s*beans?/i, "broad-beans.jpg"],
  [/peas?\s*&?\s*(?:and\s*)?carrots?/i, "peas-and-carrots.jpg"],
  [/mixed\s*vegetables?|mix\s*vegetables?/i, "mixed-vegetables.jpg"],
  [/sweet\s*peas?|dried\s*peas?|green\s*peas?/i, "sweet-peas.jpg"],
  [/mango/i, "mango.jpg"],
  [/molokhia\s*leaves?/i, "molokhia-leaves.jpg"],
  [/molokhia|molokhoia/i, "minced-molokhia.jpg"],
  [/strawberr/i, "strawberry.jpg?v=2"],
  [/mixed\s*berries?|blackberr|blueberr|raspberr/i, "mixed-berries.jpg"],
  [/okra\s*extra/i, "okra-extra.jpg"],
  [/okra\s*fine/i, "okra-fine.jpg"],
  [/okra\s*zero/i, "okra-zero.jpg"],
  [/okra/i, "okra-one.jpg"],
  [/onion/i, "onion.jpg"],
  [/pomegranate/i, "pomegranate.jpg"],
  [/spinach|spanich/i, "spinach.jpg"],
  [/sweet\s*corn|corn/i, "sweet-corn.jpg"],
];

export function productImagePath(itemNameEn: string): string | null {
  const name = (itemNameEn || "").trim();
  if (!name) return null;
  for (const [re, file] of IMAGE_RULES) {
    if (re.test(name)) return `/products/${file}`;
  }
  return null;
}

export function productImageUrl(itemNameEn: string): string | null {
  const rel = productImagePath(itemNameEn);
  if (!rel) return null;
  const base = (process.env.APP_BASE_URL || "https://pricing-team-system.vercel.app").replace(/\/$/, "");
  return `${base}${rel}`;
}
