import { NextRequest, NextResponse } from "next/server";
import { PACK_ORDER, PRICING_CONFIG } from "@/lib/config";
import { cleanItemAr, findItems, parseQuery, pickItem } from "@/lib/pricing/arabic";
import { emojiFor, fmtNum, groupCatalog } from "@/lib/pricing/formatter";
import { getControl, getPublishedProducts } from "@/lib/pricing/service";
import type { DeliveryTerm, ProductRecord } from "@/lib/pricing/types";
import {
  sendWhatsAppButtons,
  sendWhatsAppText,
  verifyWhatsAppSignature,
} from "@/lib/whatsapp/client";

export const runtime = "nodejs";
export const maxDuration = 20;

const GREETING_RE =
  /^\s*(?:hi|hello|hey|start|menu|help|list|prices?|مرحبا|اهلا|أهلا|السلام\s*عليكم|ابدأ|القائمة|اسعار|الاسعار|مساعدة)\s*[!?.؟]*\s*$/i;

const PACK_LABEL: Record<string, string> = {
  "400g": "400 g",
  "1kg": "1 kg",
  "2.5kg": "2.5 kg",
  bulk: "Bulk 10kg",
};

function termPrice(r: ProductRecord, term: DeliveryTerm): number | null {
  if (!r.isValid) return null;
  if (term === "EXW") return r.exwM2;
  if (term === "CFR") return r.cfrM2 ?? (r.fobM2 !== null ? r.fobM2 + PRICING_CONFIG.incoterms.cfrFeeUsd : null);
  if (term === "CIF") return r.cifM2 ?? (r.fobM2 !== null ? r.fobM2 + PRICING_CONFIG.incoterms.cifFeeUsd : null);
  return r.fobM2;
}

/** WhatsApp-formatted customer card (strictly 15% export prices only — zero cost/margin/market/FX). */
function formatWhatsAppCard(
  records: ProductRecord[],
  pack: string | null,
  delivery: DeliveryTerm | null
): string {
  const sorted = [...records].sort((a, b) => (PACK_ORDER[a.pack] ?? 9) - (PACK_ORDER[b.pack] ?? 9));
  const target = pack ? sorted.filter((r) => r.pack === pack) : sorted;
  if (!target.length) return "⚠️ الوزن المطلوب غير متاح حالياً.";

  const r0 = target[0];
  const em = emojiFor(r0.itemNameEn);
  const ar = cleanItemAr(r0.itemNameAr);
  const header = ar && ar.toLowerCase() !== r0.itemNameEn.toLowerCase()
    ? `${em} *${ar}*\n_${r0.itemNameEn}_`
    : `${em} *${r0.itemNameEn}*`;

  const blocks = target.map((r) => {
    const pl = PACK_LABEL[r.pack] ?? r.pack;
    if (!r.isValid) return `📦 *${pl}*\nغير متاح حالياً`;
    if (delivery) {
      const lbl = delivery === "EXW" ? "EX WORK" : delivery;
      return `📦 *${pl}*\n${lbl}: *$${fmtNum(termPrice(r, delivery))}* / ton`;
    }
    return (
      `📦 *${pl}*\n` +
      `• FOB: $${fmtNum(termPrice(r, "FOB"), 0)}  |  EXW: $${fmtNum(termPrice(r, "EXW"), 0)}\n` +
      `• CFR: $${fmtNum(termPrice(r, "CFR"), 0)}  |  CIF: $${fmtNum(termPrice(r, "CIF"), 0)}`
    );
  });

  return `${header}\n\n${blocks.join("\n\n")}\n\n_USD / Ton · Export Prices (FARM FREEZ)_`;
}

async function handleIncomingText(from: string, rawText: string) {
  const text = rawText.trim();
  if (!text) return;

  if (GREETING_RE.test(text)) {
    const [ctrl, recs] = await Promise.all([getControl(), getPublishedProducts()]);
    const count = groupCatalog(recs).length;
    await sendWhatsAppButtons(
      from,
      `🌿 *FARM FREEZ — Export Price Desk*\n` +
        `الشركة العربية للدواجن والتبريد والتعبئة\n\n` +
        `✨ أسعار التصدير المباشرة للطن *(USD / طن)*\n` +
        `📦 *${count} منتج*  ·  FOB · EXW · CFR · CIF\n` +
        `🕒 التحديث: ${ctrl.currentVersion}\n\n` +
        `اكتب اسم أي منتج والوزن، مثال:\n` +
        `• بروكلي 2.5 cif\n` +
        `• broccoli 1kg fob\n` +
        `• فراولة 400`,
      [
        { id: "cat:vegetables", title: "🥦 الخضروات" },
        { id: "cat:fruits", title: "🍓 الفواكه" },
        { id: "cat:all", title: "📋 كل المنتجات" },
      ]
    );
    return;
  }

  // Handle button callbacks
  if (text.startsWith("cat:")) {
    const cat = text.slice(4);
    const recs = await getPublishedProducts();
    const all = groupCatalog(recs);
    const list = cat === "all" ? all : all.filter((i) => i.category === cat);
    const lines = list.map((it) => `${it.emoji} ${it.ar} — _${it.en}_`).join("\n");
    const title =
      cat === "vegetables"
        ? "🥦 *الخضروات*"
        : cat === "fruits"
          ? "🍓 *الفواكه*"
          : "📋 *كل المنتجات المتاحة*";
    await sendWhatsAppText(
      from,
      `${title} (${list.length})\n\n${lines}\n\n_اكتب اسم أي منتج لعرض أسعاره (FOB / EXW / CFR / CIF)_`
    );
    return;
  }

  // Natural language product search
  const q = parseQuery(text);
  if (!q.itemText) {
    await sendWhatsAppText(
      from,
      "اكتب اسم الصنف والوزن، مثال:\n• *بروكلي 2.5 cif*\n• *broccoli 1kg fob*\nأو أرسل *القائمة* لعرض كل الأصناف."
    );
    return;
  }

  const records = await getPublishedProducts();
  const { chosen, candidates } = pickItem(findItems(q.itemText, records));
  if (!chosen) {
    if (!candidates.length) {
      await sendWhatsAppText(
        from,
        `❓ لم أجد منتج باسم *${q.itemText}*.\nأرسل *القائمة* لعرض كل الأصناف المتاحة.`
      );
      return;
    }
    const opts = candidates
      .slice(0, 6)
      .map((c) => `• ${c.records[0].itemNameAr || c.records[0].itemNameEn} — _${c.records[0].itemNameEn}_`)
      .join("\n");
    await sendWhatsAppText(from, `🤔 *تقصد أي منتج؟*\n\n${opts}\n\n_اكتب الاسم بدقة أكثر لعرض السعر._`);
    return;
  }

  const card = formatWhatsAppCard(chosen.records, q.pack, q.delivery);
  await sendWhatsAppText(from, card);
}

/** Meta WhatsApp Cloud API Webhook Verification (GET). */
export async function GET(req: NextRequest) {
  const mode = req.nextUrl.searchParams.get("hub.mode");
  const token = req.nextUrl.searchParams.get("hub.verify_token");
  const challenge = req.nextUrl.searchParams.get("hub.challenge");
  const expected = process.env.WHATSAPP_VERIFY_TOKEN?.trim();

  if (mode === "subscribe" && expected && token === expected && challenge) {
    return new NextResponse(challenge, { status: 200 });
  }
  return NextResponse.json({ error: "Forbidden" }, { status: 403 });
}

interface WhatsAppWebhookPayload {
  entry?: Array<{
    changes?: Array<{
      value?: {
        messages?: Array<{
          from?: string;
          type?: string;
          text?: { body?: string };
          interactive?: {
            type?: string;
            button_reply?: { id?: string; title?: string };
          };
        }>;
      };
    }>;
  }>;
}

/** Meta WhatsApp Cloud API Incoming Messages (POST). */
export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  if (!verifyWhatsAppSignature(rawBody, req.headers.get("x-hub-signature-256"))) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  try {
    const body = JSON.parse(rawBody) as WhatsAppWebhookPayload;
    for (const entry of body.entry ?? []) {
      for (const change of entry.changes ?? []) {
        for (const msg of change.value?.messages ?? []) {
          const from = msg.from;
          if (!from) continue;
          const text =
            msg.type === "text"
              ? msg.text?.body ?? ""
              : msg.type === "interactive"
                ? msg.interactive?.button_reply?.id ?? msg.interactive?.button_reply?.title ?? ""
                : "";
          if (text) {
            console.log("[whatsapp-webhook] incoming:", { from, type: msg.type, text: text.slice(0, 80) });
            await handleIncomingText(from, text);
          }
        }
      }
    }
  } catch (err) {
    console.error("[whatsapp-webhook] error:", err);
  }

  // Always return 200 fast so Meta never retries duplicate messages
  return NextResponse.json({ ok: true });
}
