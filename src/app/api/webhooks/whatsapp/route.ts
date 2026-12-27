import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { createHash } from "node:crypto";
import { getDb, schema } from "@/db";
import { PACK_ORDER, PRICING_CONFIG } from "@/lib/config";
import { cleanItemAr, findItems, parseQuery, pickItem } from "@/lib/pricing/arabic";
import { emojiFor, fmtNum, groupCatalog } from "@/lib/pricing/formatter";
import { getControl, getPublishedProducts } from "@/lib/pricing/service";
import type { DeliveryTerm, ProductRecord } from "@/lib/pricing/types";
import { transcribeAudioBase64WithGemini } from "@/lib/telegram/voice";
import {
  downloadWhatsAppMediaBase64,
  sendWhatsAppButtons,
  sendWhatsAppList,
  sendWhatsAppText,
  verifyWhatsAppSignature,
} from "@/lib/whatsapp/client";

export const runtime = "nodejs";
export const maxDuration = 30;

const PAGE_SIZE = 7; // Leave room in 10-row WhatsApp list for Next / Home items
const MAX_QUERIES = 4;

const GREETING_RE =
  /^\s*(?:hi|hello|hey|start|menu|help|list|prices?|مرحبا|اهلا|أهلا|السلام\s*عليكم|ابدأ|القائمة|القائمه|اسعار|الاسعار|الاصناف|الأصناف|مساعدة|مساعده)\s*[!?.؟]*\s*$/i;

const PACK_LABEL: Record<string, string> = {
  "400g": "400 جم",
  "1kg": "1 كيلو",
  "2.5kg": "2.5 كيلو",
  bulk: "بالك 10 كجم",
};

const pidOf = (key: string) => createHash("sha1").update(key).digest("hex").slice(0, 10);

// Admin WhatsApp numbers who receive & approve/reject join requests (never blocked themselves).
function waAdminPhones(): string[] {
  const raw = process.env.WHATSAPP_ADMIN_PHONES?.trim() || "201124322424";
  return raw
    .split(",")
    .map((s) => s.replace(/\D/g, ""))
    .filter(Boolean);
}

const toNumericId = (phone: string): number | null => {
  const digits = phone.replace(/\D/g, "");
  const n = Number(digits);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};

async function checkOrRequestAccess(phone: string, profileName: string): Promise<boolean> {
  const admins = waAdminPhones();
  const cleanPhone = phone.replace(/\D/g, "");
  if (admins.includes(cleanPhone)) return true;

  const numId = toNumericId(cleanPhone);
  if (!numId) return false;

  const db = getDb();
  const existing = await db
    .select({ accessStatus: schema.usersRoles.accessStatus })
    .from(schema.usersRoles)
    .where(eq(schema.usersRoles.chatId, numId))
    .limit(1);

  if (existing.length > 0) {
    const st = existing[0].accessStatus;
    if (st === "approved") return true;
    if (st === "rejected") {
      await sendWhatsAppText(
        cleanPhone,
        "⛔ عذراً، غير مصرّح لك باستخدام هذا البوت حالياً."
      );
      return false;
    }
    // Still pending
    await sendWhatsAppText(
      cleanPhone,
      "⏳ *طلب انضمامك قيد المراجعة*\nسيصلك إشعار على واتساب فور موافقة الإدارة."
    );
    return false;
  }

  // First time: insert as pending & notify WhatsApp admins with Approve / Reject buttons
  await db
    .insert(schema.usersRoles)
    .values({
      chatId: numId,
      fullName: profileName || `WA +${cleanPhone}`,
      username: `wa:+${cleanPhone}`,
      role: "staff",
      accessStatus: "pending",
    })
    .onConflictDoNothing();

  await sendWhatsAppText(
    cleanPhone,
    "🔒 *FARM FREEZ — بوابة العملاء الخاصة*\n\n" +
      "تم استلام طلب انضمامك بنجاح ✅\n" +
      "سيتم تفعيل حسابك فور موافقة الإدارة وسنبلغك مباشرةً."
  );

  for (const adminPhone of admins) {
    await sendWhatsAppButtons(
      adminPhone,
      `📩 *طلب انضمام جديد على واتساب*\n\n` +
        `👤 الاسم: *${profileName || "غير معروف"}*\n` +
        `📱 الرقم: *+${cleanPhone}*\n\n` +
        `هل تريد الموافقة على دخوله لبوت الأسعار؟`,
      [
        { id: `wa_approve:${cleanPhone}`, title: "✅ موافقة" },
        { id: `wa_reject:${cleanPhone}`, title: "❌ رفض" },
      ],
      "🔒 طلب صلاحية جديد"
    );
  }
  return false;
}

async function handleAdminDecision(adminPhone: string, action: "approve" | "reject", targetPhone: string) {
  const admins = waAdminPhones();
  const cleanAdmin = adminPhone.replace(/\D/g, "");
  if (!admins.includes(cleanAdmin)) {
    await sendWhatsAppText(cleanAdmin, "⛔ هذا الإجراء للمدير فقط.");
    return;
  }
  const cleanTarget = targetPhone.replace(/\D/g, "");
  const numId = toNumericId(cleanTarget);
  if (!numId) return;

  const db = getDb();
  const newStatus = action === "approve" ? "approved" : "rejected";
  await db
    .update(schema.usersRoles)
    .set({ accessStatus: newStatus, updatedAt: new Date() })
    .where(eq(schema.usersRoles.chatId, numId));

  if (action === "approve") {
    await sendWhatsAppText(cleanAdmin, `✅ تمت الموافقة على دخول *+${cleanTarget}* بنجاح.`);
    await sendWhatsAppText(
      cleanTarget,
      "🎉 *تم قبول طلب انضمامك إلى FARM FREEZ!*\nيمكنك الآن تصفّح الأسعار في أي وقت."
    );
    await sendHome(cleanTarget);
  } else {
    await sendWhatsAppText(cleanAdmin, `❌ تم رفض طلب *+${cleanTarget}*.`);
    await sendWhatsAppText(
      cleanTarget,
      "عذراً، لم يتم قبول طلب الانضمام في الوقت الحالي."
    );
  }
}

function termPrice(r: ProductRecord, term: DeliveryTerm): number | null {
  if (!r.isValid) return null;
  if (term === "EXW") return r.exwM2;
  if (term === "CFR") return r.cfrM2 ?? (r.fobM2 !== null ? r.fobM2 + PRICING_CONFIG.incoterms.cfrFeeUsd : null);
  if (term === "CIF") return r.cifM2 ?? (r.fobM2 !== null ? r.fobM2 + PRICING_CONFIG.incoterms.cifFeeUsd : null);
  return r.fobM2;
}

/** Executive WhatsApp product card (15% export prices ONLY — zero cost/margin/market/FX). */
function formatProductCard(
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
  const head =
    ar && ar.toLowerCase() !== r0.itemNameEn.toLowerCase()
      ? `${em} *${ar}*\n_${r0.itemNameEn}_`
      : `${em} *${r0.itemNameEn}*`;

  const blocks = target.map((r) => {
    const pl = PACK_LABEL[r.pack] ?? r.pack;
    if (!r.isValid) return `📦 *${pl}*\nغير متاح حالياً`;
    if (delivery) {
      const lbl = delivery === "EXW" ? "EX WORK" : delivery;
      return `📦 *${pl}*\n\`\`\`\u200E${lbl.padEnd(7)} $${fmtNum(termPrice(r, delivery)).padStart(9)}\`\`\``;
    }
    const f = `$${fmtNum(termPrice(r, "FOB"), 0)}`.padStart(6);
    const e = `$${fmtNum(termPrice(r, "EXW"), 0)}`.padStart(6);
    const r1 = `$${fmtNum(termPrice(r, "CFR"), 0)}`.padStart(6);
    const c1 = `$${fmtNum(termPrice(r, "CIF"), 0)}`.padStart(6);
    return (
      `📦 *${pl}*\n` +
      `\`\`\`\u200EFOB ${f} │ EXW ${e}\n` +
      `\u200ECFR ${r1} │ CIF ${c1}\`\`\``
    );
  });

  return `${head}\n━━━━━━━━━━━━━━━━\n${blocks.join("\n\n")}\n━━━━━━━━━━━━━━━━\n_الأسعار بالدولار للطن · تصدير مباشر_`;
}

async function sendHome(to: string) {
  const [ctrl, recs] = await Promise.all([getControl(), getPublishedProducts()]);
  const count = groupCatalog(recs).length;
  await sendWhatsAppButtons(
    to,
    `\u200Fالشركة العربية للدواجن والتبريد والتعبئة\n` +
      `━━━━━━━━━━━━━━━━\n` +
      `\u200F📦 المنتجات المتاحة: *${count} صنف*\n` +
      `\u200F⚖️ العبوات: 400g · 1kg · 2.5kg · 10kg\n` +
      `\u200F🚢 التسليم: FOB · EXW · CFR · CIF\n` +
      `\u200F🕒 آخر تحديث: *${ctrl.currentVersion}*\n` +
      `━━━━━━━━━━━━━━━━\n` +
      `\u200Fاختر قسماً، أو اكتب / أرسل فويس:\n` +
      `\u200F_مثال: بروكلي 2.5 كيلو_`,
    [
      { id: "cat:vegetables:0", title: "🥦 الخضروات" },
      { id: "cat:fruits:0", title: "🍓 الفواكه" },
      { id: "menu:cats", title: "📋 كل الأقسام" },
    ],
    "FARM FREEZ · Export Price Desk",
    "الأسعار بالدولار للطن · Arabian Company"
  );
}

async function sendCategoryPicker(to: string) {
  const recs = await getPublishedProducts();
  const catalog = groupCatalog(recs);
  const vegCount = catalog.filter((i) => i.category === "vegetables").length;
  const frtCount = catalog.filter((i) => i.category === "fruits").length;
  const spcCount = catalog.filter((i) => i.category === "specialty").length;

  await sendWhatsAppList(
    to,
    "اختر القسم الذي تريد تصفّحه، أو اكتب اسم أي منتج والوزن مباشرة:",
    "📂 فتح الأقسام",
    [
      {
        title: "أقسام FARM FREEZ",
        rows: [
          { id: "cat:vegetables:0", title: "🥦 الخضروات", description: `${vegCount} منتج متاح` },
          { id: "cat:fruits:0", title: "🍓 الفواكه", description: `${frtCount} منتج متاح` },
          { id: "cat:specialty:0", title: "🧆 مأكولات شرقية", description: `${spcCount} منتج متاح` },
          { id: "cat:all:0", title: "◈ كل المنتجات", description: `${catalog.length} منتج (عرض الكل)` },
        ],
      },
      {
        title: "مساعدة سريعة",
        rows: [
          { id: "menu:help", title: "❓ طريقة الاستخدام", description: "أمثلة البحث النصي والصوتي" },
          { id: "menu:home", title: "🏠 القائمة الرئيسية", description: "العودة للشاشة الأولى" },
        ],
      },
    ],
    "📋 أقسام المنتجات",
    "FARM FREEZ · Export Prices"
  );
}

async function sendCategoryList(to: string, cat: string, page: number) {
  const recs = await getPublishedProducts();
  const all = groupCatalog(recs);
  const list = cat === "all" ? all : all.filter((i) => i.category === cat);
  const totalPages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  const safePage = Math.max(0, Math.min(page, totalPages - 1));
  const chunk = list.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  const titles: Record<string, string> = {
    vegetables: "🥦 الخضروات",
    fruits: "🍓 الفواكه",
    specialty: "🧆 مأكولات شرقية",
    all: "◈ كل المنتجات",
  };

  const productRows = chunk.map((it) => {
    const sample =
      recs.find((r) => r.itemNameEn.toLowerCase() === it.en.toLowerCase() && r.pack === "1kg" && r.isValid) ??
      recs.find((r) => r.itemNameEn.toLowerCase() === it.en.toLowerCase() && r.isValid);
    const desc = sample
      ? `${it.en} · FOB $${fmtNum(sample.fobM2, 0)} | EXW $${fmtNum(sample.exwM2, 0)}`
      : it.en;
    return {
      id: `p:${pidOf(it.key)}:all:both`,
      title: `${it.emoji} ${it.ar}`.slice(0, 24),
      description: desc.slice(0, 72),
    };
  });

  const navRows: Array<{ id: string; title: string; description?: string }> = [];
  if (safePage + 1 < totalPages) {
    navRows.push({
      id: `cat:${cat}:${safePage + 1}`,
      title: "➡️ الصفحة التالية",
      description: `صفحة ${safePage + 2} من ${totalPages}`,
    });
  }
  if (safePage > 0) {
    navRows.push({
      id: `cat:${cat}:${safePage - 1}`,
      title: "⬅️ الصفحة السابقة",
      description: `صفحة ${safePage} من ${totalPages}`,
    });
  }
  navRows.push({ id: "menu:home", title: "🏠 الرئيسية", description: "العودة للقائمة الأولى" });

  await sendWhatsAppList(
    to,
    `اختر أي منتج لعرض أسعاره الكاملة (*FOB · EXW · CFR · CIF*)\nصفحة *${safePage + 1}* من *${totalPages}* · إجمالي *${list.length}* منتج`,
    "📦 اختر منتجاً",
    [
      { title: titles[cat] ?? "المنتجات", rows: productRows },
      { title: "التنقل", rows: navRows },
    ],
    titles[cat] ?? "📋 المنتجات",
    "USD / طن · تصدير مباشر"
  );
}

async function sendProductCard(
  to: string,
  records: ProductRecord[],
  pid: string,
  pack: string | null,
  delivery: DeliveryTerm | null,
  prefix = ""
) {
  const card = `${prefix}${formatProductCard(records, pack, delivery)}`;
  const pk = pack ?? "all";
  const buttons =
    delivery === "FOB" || delivery === "EXW"
      ? [
          { id: `p:${pid}:${pk}:both`, title: "📊 كل الأسعار" },
          { id: `p:${pid}:${pk}:CIF`, title: "🛡️ CIF" },
          { id: "menu:cats", title: "📋 الأقسام" },
        ]
      : delivery === "CFR" || delivery === "CIF"
        ? [
            { id: `p:${pid}:${pk}:both`, title: "📊 كل الأسعار" },
            { id: `p:${pid}:${pk}:FOB`, title: "💎 FOB" },
            { id: "menu:cats", title: "📋 الأقسام" },
          ]
        : [
            { id: `p:${pid}:${pk}:FOB`, title: "💎 FOB" },
            { id: `p:${pid}:${pk}:CIF`, title: "🛡️ CIF" },
            { id: "menu:cats", title: "📋 الأقسام" },
          ];
  await sendWhatsAppButtons(to, card, buttons, undefined, "FARM FREEZ · Arabian Company");
}

async function handleIncoming(to: string, rawText: string, prefix = "", profileName = "") {
  const text = rawText.trim();
  if (!text) return;

  // Admin approve / reject button handlers (checked before access gate)
  const approveMatch = text.match(/^wa_approve:(\d+)$/);
  if (approveMatch) {
    await handleAdminDecision(to, "approve", approveMatch[1]);
    return;
  }
  const rejectMatch = text.match(/^wa_reject:(\d+)$/);
  if (rejectMatch) {
    await handleAdminDecision(to, "reject", rejectMatch[1]);
    return;
  }

  // Closed-bot approval gate: require manager approval for non-admin numbers
  if (!(await checkOrRequestAccess(to, profileName))) {
    return;
  }

  if (text === "menu:home" || GREETING_RE.test(text)) {
    await sendHome(to);
    return;
  }
  if (text === "menu:cats") {
    await sendCategoryPicker(to);
    return;
  }
  if (text === "menu:help") {
    await sendWhatsAppButtons(
      to,
      `📖 *طريقة البحث السريع:*\n\n` +
        `• اكتب اسم المنتج فقط لعرض كل الأوزان والأسعار:\n  _بروكلي_\n` +
        `• أو مع الوزن وشرط التسليم:\n  _بروكلي 2.5 cif_\n  _فراولة 400 fob_\n  _broccoli 1kg exw_\n` +
        `• يمكنك إرسال عدة أصناف في رسالة واحدة (كل صنف في سطر).\n` +
        `• 🎙 ويمكنك إرسال *رسالة صوتية* باسم المنتج والوزن مباشرة!`,
      [
        { id: "cat:vegetables:0", title: "🥦 الخضروات" },
        { id: "cat:fruits:0", title: "🍓 الفواكه" },
        { id: "menu:home", title: "🏠 الرئيسية" },
      ],
      "❓ مساعدة FARM FREEZ"
    );
    return;
  }

  // Category list pagination
  const catMatch = text.match(/^cat:([^:]+)(?::(\d+))?$/);
  if (catMatch) {
    await sendCategoryList(to, catMatch[1], Number(catMatch[2] ?? 0));
    return;
  }

  // Direct product button tap: p:<pid>:<pack>:<del>
  const prodMatch = text.match(/^p:([^:]+):([^:]+):([^:]+)$/);
  if (prodMatch) {
    const [, pid, pk, delCode] = prodMatch;
    const recs = await getPublishedProducts();
    const item = groupCatalog(recs).find((c) => pidOf(c.key) === pid);
    if (!item) {
      await sendWhatsAppText(to, "⚠️ المنتج غير متاح حالياً.");
      return;
    }
    const itemRecs = recs.filter((r) => r.itemNameEn.toLowerCase() === item.en.toLowerCase());
    const validDel = ["FOB", "EXW", "CFR", "CIF"].includes(delCode) ? (delCode as DeliveryTerm) : null;
    await sendProductCard(to, itemRecs, pid, pk === "all" ? null : pk, validDel, prefix);
    return;
  }

  // Multi-item natural language search (one per line or comma/Arabic comma)
  const queries = text
    .split(/[\n،؛;+]|,(?!\d)/)
    .map((q) => q.trim())
    .filter(Boolean)
    .slice(0, MAX_QUERIES);

  const records = await getPublishedProducts();
  let matchedAny = false;
  for (const raw of queries) {
    const q = parseQuery(raw);
    if (!q.itemText) continue;
    const { chosen, candidates } = pickItem(findItems(q.itemText, records));
    if (chosen) {
      matchedAny = true;
      const pid = pidOf(chosen.itemKey);
      await sendProductCard(
        to,
        chosen.records,
        pid,
        q.pack,
        q.delivery,
        queries.length === 1 ? prefix : ""
      );
      continue;
    }
    if (candidates.length > 0) {
      matchedAny = true;
      await sendWhatsAppList(
        to,
        `${prefix}تقصد أي منتج من القائمة؟`,
        "🔍 اختر الصنف",
        [
          {
            title: "نتائج مطابقة",
            rows: candidates.slice(0, 8).map((c) => ({
              id: `p:${pidOf(c.itemKey)}:all:both`,
              title: `${emojiFor(c.records[0].itemNameEn)} ${cleanItemAr(c.records[0].itemNameAr) || c.records[0].itemNameEn}`.slice(0, 24),
              description: c.records[0].itemNameEn.slice(0, 72),
            })),
          },
        ]
      );
    }
  }

  if (!matchedAny) {
    await sendWhatsAppButtons(
      to,
      `${prefix}❓ لم أتعرف على المنتج المطلوب.\nاكتب مثلاً: *بروكلي 2.5 cif* أو تصفّح الأقسام بالأسفل:`,
      [
        { id: "menu:cats", title: "📋 كل الأقسام" },
        { id: "menu:help", title: "❓ طريقة البحث" },
        { id: "menu:home", title: "🏠 الرئيسية" },
      ]
    );
  }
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
        contacts?: Array<{
          wa_id?: string;
          profile?: { name?: string };
        }>;
        messages?: Array<{
          from?: string;
          type?: string;
          text?: { body?: string };
          audio?: { id?: string };
          interactive?: {
            type?: string;
            button_reply?: { id?: string; title?: string };
            list_reply?: { id?: string; title?: string };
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
        const contactNames = new Map<string, string>();
        for (const c of change.value?.contacts ?? []) {
          if (c.wa_id && c.profile?.name) {
            contactNames.set(c.wa_id.replace(/\D/g, ""), c.profile.name);
          }
        }
        for (const msg of change.value?.messages ?? []) {
          const from = msg.from;
          if (!from) continue;
          const profileName = contactNames.get(from.replace(/\D/g, "")) ?? "";

          if (msg.type === "audio" && msg.audio?.id) {
            try {
              const allowed = await checkOrRequestAccess(from, profileName);
              if (!allowed) continue;
              const { base64, mimeType } = await downloadWhatsAppMediaBase64(msg.audio.id);
              const heard = await transcribeAudioBase64WithGemini(base64, mimeType);
              if (heard) {
                console.log("[whatsapp-webhook] voice:", { from, heard: heard.slice(0, 80) });
                await handleIncoming(from, heard, `🎙 _«${heard}»_\n\n`, profileName);
              } else {
                await sendWhatsAppText(from, "🎙 لم أتمكن من سماع الصوت بوضوح، جرّب مرة أخرى أو اكتب اسم الصنف نصاً.");
              }
            } catch (err) {
              console.error("[whatsapp-voice] error:", err);
              await sendWhatsAppText(from, "⚠️ تعذّر تحليل الرسالة الصوتية حالياً. اكتب اسم الصنف والوزن نصاً.");
            }
            continue;
          }

          const text =
            msg.type === "text"
              ? msg.text?.body ?? ""
              : msg.type === "interactive"
                ? msg.interactive?.list_reply?.id ??
                  msg.interactive?.button_reply?.id ??
                  msg.interactive?.list_reply?.title ??
                  msg.interactive?.button_reply?.title ??
                  ""
                : "";

          if (text) {
            console.log("[whatsapp-webhook] incoming:", { from, type: msg.type, text: text.slice(0, 80) });
            await handleIncoming(from, text, "", profileName);
          }
        }
      }
    }
  } catch (err) {
    console.error("[whatsapp-webhook] error:", err);
  }

  return NextResponse.json({ ok: true });
}
