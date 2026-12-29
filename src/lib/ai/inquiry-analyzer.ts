/**
 * Gemini-powered B2B export inquiry analyzer (100% in-memory, zero disk writes).
 *
 * Reads natural-language buyer inquiries in Arabic (including Egyptian dialect),
 * English, or mixed languages and maps every requested item strictly to our live
 * catalog — NEVER invents or hallucinates prices. All prices are computed
 * deterministically from NeonDB afterwards.
 */

export type InquiryPack = "350g" | "400g" | "1kg" | "2.5kg" | "20kg";
export type InquiryDelivery = "FOB" | "EXW" | "CFR" | "CIF";

export interface AnalyzedInquiryItem {
  requested: string;
  matchedEn: string | null;
}

export interface AnalyzedInquiry {
  pack: InquiryPack | null;
  delivery: InquiryDelivery | null;
  items: AnalyzedInquiryItem[];
  specsNote: string;
  asksAboutPack: boolean;
}

const INQUIRY_HINT_RE =
  /(?:محتاج|عايز|اريد|أريد|ابعت|اسعار|أسعار|سعر\s*الطن|تصدير|مواصفات|متوفر|المتوفر|هل\s*ممكن|ممكن|عروض|عرض\s*سعر|quotation|quote|price\s*list|prices?|available|export|specs?|specification|mm|مم|مكعبات)/i;

/** Returns true when a message looks like a natural-language buyer inquiry paragraph rather than a short single lookup. */
export function looksLikeNaturalInquiry(text: string): boolean {
  const t = text.trim();
  if (t.length < 32) return false;
  const wordCount = t.split(/\s+/).length;
  const hasHint = INQUIRY_HINT_RE.test(t);
  const commaCount = (t.match(/[،,;]/g) || []).length;
  return (wordCount >= 7 && hasHint) || commaCount >= 3 || (t.includes("؟") && wordCount >= 6);
}

export async function analyzeInquiryWithGemini(
  message: string,
  catalog: Array<{ itemNameEn: string; itemNameAr: string }>
): Promise<AnalyzedInquiry | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;

  const model = process.env.GEMINI_MODEL?.trim() || "gemini-2.0-flash";
  const catalogList = catalog
    .map((c) => `- ${c.itemNameEn}${c.itemNameAr ? ` (${c.itemNameAr})` : ""}`)
    .join("\n");

  const prompt = `You are an expert Egyptian IQF frozen fruits & vegetables export sales assistant.
Analyze the buyer message below and match EVERY requested product strictly against our official catalog list.

OFFICIAL CATALOG (use the EXACT English name in "matchedEn", or null if NOT in catalog):
${catalogList}

STRICT MATCHING RULES:
1. Extract EVERY distinct product the buyer asked for into "items".
2. Only set "matchedEn" when the product genuinely exists in our OFFICIAL CATALOG above.
   - Example matches: "جزر" -> "carrots", "بسلة" -> "Sweet Peas", "بصل" -> "Onion", "فاصوليا خضراء" -> "Cut Green Beans".
   - Example NON-matches (MUST be null!): "بطاطس" (potatoes), "فلفل أحمر" (red bell pepper), "فلفل أخضر/حلو" (green pepper), "جذر كرفس" (celeriac), "جذر بقدونس" (parsley root), "باستيناك" (parsnip), or any item not genuinely in the catalog list!
   - Do NOT substitute a blend/mix for a single vegetable, and do NOT force a weak match.
3. For "pack": return one of "350g", "400g", "1kg", "2.5kg", "20kg", or null.
   - Any mention of "شكاير / شكارة / جوال / أجوال / جول / شوال / 20 كجم / 20 كيلو / 20kg / sacks" MUST map to "20kg".
   - Any mention of "350 / 350 جم / 350 جرام" maps to "350g".
4. For "delivery": return one of "FOB", "EXW", "CFR", "CIF", or null. ("FOB إسكندرية" -> "FOB", "EX WORK" -> "EXW").
5. "specsNote": concise Arabic summary of any size/cut/grade specifications mentioned (or "" if none).
6. "asksAboutPack": true if the buyer asked whether a specific packing (e.g. 20kg sacks) is possible.

Return ONLY valid JSON with this exact schema:
{
  "pack": "20kg" | "2.5kg" | "1kg" | "400g" | "350g" | null,
  "delivery": "FOB" | "EXW" | "CFR" | "CIF" | null,
  "items": [{ "requested": "string", "matchedEn": "exact catalog itemNameEn or null" }],
  "specsNote": "string",
  "asksAboutPack": true | false
}

BUYER MESSAGE:
${message}`;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.1,
          maxOutputTokens: 1024,
          responseMimeType: "application/json",
        },
      }),
    });
    if (!res.ok) {
      console.error("[inquiry-analyzer] Gemini HTTP", res.status);
      return null;
    }
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? "";
    if (!rawText) return null;

    const jsonText = rawText.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
    const parsed = JSON.parse(jsonText) as Partial<AnalyzedInquiry>;
    if (!Array.isArray(parsed.items) || parsed.items.length === 0) return null;

    const validEn = new Set(catalog.map((c) => c.itemNameEn.toLowerCase()));
    const validPacks = new Set(["350g", "400g", "1kg", "2.5kg", "20kg"]);
    const validDel = new Set(["FOB", "EXW", "CFR", "CIF"]);

    const items: AnalyzedInquiryItem[] = [];
    for (const it of parsed.items) {
      const requested = String(it?.requested ?? "").trim();
      if (!requested) continue;
      let matchedEn: string | null =
        typeof it?.matchedEn === "string" && it.matchedEn.trim() ? it.matchedEn.trim() : null;
      if (matchedEn && !validEn.has(matchedEn.toLowerCase())) {
        // Fallback exact case-insensitive canonicalization
        const canon = catalog.find(
          (c) => c.itemNameEn.toLowerCase() === matchedEn!.toLowerCase()
        );
        matchedEn = canon ? canon.itemNameEn : null;
      } else if (matchedEn) {
        const canon = catalog.find(
          (c) => c.itemNameEn.toLowerCase() === matchedEn!.toLowerCase()
        );
        matchedEn = canon ? canon.itemNameEn : null;
      }
      items.push({ requested, matchedEn });
    }

    if (!items.length) return null;
    return {
      pack: parsed.pack && validPacks.has(parsed.pack) ? (parsed.pack as InquiryPack) : null,
      delivery:
        parsed.delivery && validDel.has(parsed.delivery)
          ? (parsed.delivery as InquiryDelivery)
          : null,
      items,
      specsNote: typeof parsed.specsNote === "string" ? parsed.specsNote.trim() : "",
      asksAboutPack: Boolean(parsed.asksAboutPack),
    };
  } catch (err) {
    console.error("[inquiry-analyzer] error:", err);
    return null;
  }
}
