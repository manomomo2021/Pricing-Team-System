import { createHmac, timingSafeEqual } from "node:crypto";

const GRAPH_VERSION = "v21.0";

export function verifyWhatsAppSignature(rawBody: string, signatureHeader: string | null): boolean {
  const appSecret = process.env.WHATSAPP_APP_SECRET?.trim();
  if (!appSecret) return true; // optional until configured in Meta App settings
  if (!signatureHeader || !signatureHeader.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody).digest("hex");
  const got = signatureHeader.slice("sha256=".length).trim();
  if (expected.length !== got.length) return false;
  return timingSafeEqual(Buffer.from(expected, "utf8"), Buffer.from(got, "utf8"));
}

async function sendGraphPayload(payload: Record<string, unknown>) {
  const token = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  if (!token || !phoneNumberId) {
    throw new Error("WHATSAPP_ACCESS_TOKEN or WHATSAPP_PHONE_NUMBER_ID not configured");
  }
  const url = `https://graph.facebook.com/${GRAPH_VERSION}/${phoneNumberId}/messages`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      ...payload,
    }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    console.error("[whatsapp] Graph API error:", res.status, errText.slice(0, 300));
  }
  return res.ok;
}

export async function sendWhatsAppText(to: string, body: string) {
  return sendGraphPayload({
    to,
    type: "text",
    text: { preview_url: false, body: body.slice(0, 4096) },
  });
}

export async function sendWhatsAppImage(to: string, imageUrl: string, caption?: string) {
  return sendGraphPayload({
    to,
    type: "image",
    image: {
      link: imageUrl,
      ...(caption ? { caption: caption.slice(0, 1024) } : {}),
    },
  });
}

export async function sendWhatsAppButtons(
  to: string,
  bodyText: string,
  buttons: Array<{ id: string; title: string }>,
  headerText?: string,
  footerText?: string
) {
  const trimmed = buttons.slice(0, 3).map((b) => ({
    type: "reply",
    reply: { id: b.id.slice(0, 256), title: b.title.slice(0, 20) },
  }));
  const interactive: Record<string, unknown> = {
    type: "button",
    body: { text: bodyText.slice(0, 1024) },
    action: { buttons: trimmed },
  };
  if (headerText) interactive.header = { type: "text", text: headerText.slice(0, 60) };
  if (footerText) interactive.footer = { text: footerText.slice(0, 60) };
  return sendGraphPayload({ to, type: "interactive", interactive });
}

export interface WhatsAppListSection {
  title: string;
  rows: Array<{ id: string; title: string; description?: string }>;
}

export async function sendWhatsAppList(
  to: string,
  bodyText: string,
  buttonLabel: string,
  sections: WhatsAppListSection[],
  headerText?: string,
  footerText?: string
) {
  const cleanSections = sections
    .map((sec) => ({
      title: sec.title.slice(0, 24),
      rows: sec.rows.slice(0, 10).map((r) => ({
        id: r.id.slice(0, 200),
        title: r.title.slice(0, 24),
        ...(r.description ? { description: r.description.slice(0, 72) } : {}),
      })),
    }))
    .filter((s) => s.rows.length > 0);

  const interactive: Record<string, unknown> = {
    type: "list",
    body: { text: bodyText.slice(0, 1024) },
    action: { button: buttonLabel.slice(0, 20), sections: cleanSections },
  };
  if (headerText) interactive.header = { type: "text", text: headerText.slice(0, 60) };
  if (footerText) interactive.footer = { text: footerText.slice(0, 60) };
  return sendGraphPayload({ to, type: "interactive", interactive });
}

export async function downloadWhatsAppMediaBase64(
  mediaId: string
): Promise<{ base64: string; mimeType: string }> {
  const token = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  if (!token) throw new Error("WHATSAPP_ACCESS_TOKEN not configured");

  const metaRes = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${mediaId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!metaRes.ok) throw new Error(`Media meta failed: HTTP ${metaRes.status}`);
  const meta = (await metaRes.json()) as { url?: string; mime_type?: string };
  if (!meta.url) throw new Error("Meta did not return media url");

  const fileRes = await fetch(meta.url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!fileRes.ok) throw new Error(`Media download failed: HTTP ${fileRes.status}`);
  const buf = Buffer.from(await fileRes.arrayBuffer());
  const mimeType = (meta.mime_type || "audio/ogg").split(";")[0].trim();
  return { base64: buf.toString("base64"), mimeType };
}

/** Upload an in-memory PDF Buffer to Meta WhatsApp Cloud API and send it as a document message. */
export async function sendWhatsAppDocument(
  to: string,
  buffer: Buffer,
  filename: string,
  caption?: string
): Promise<boolean> {
  const token = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  if (!token || !phoneNumberId) {
    throw new Error("WHATSAPP_ACCESS_TOKEN or WHATSAPP_PHONE_NUMBER_ID not configured");
  }

  // Step 1: Upload media (zero disk writes)
  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("file", new Blob([new Uint8Array(buffer)], { type: "application/pdf" }), filename);

  const upRes = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${phoneNumberId}/media`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  if (!upRes.ok) {
    const errText = await upRes.text().catch(() => "");
    console.error("[whatsapp] Media upload error:", upRes.status, errText.slice(0, 300));
    return false;
  }
  const upData = (await upRes.json()) as { id?: string };
  if (!upData.id) {
    console.error("[whatsapp] Media upload returned no id");
    return false;
  }

  // Step 2: Send document referencing uploaded media id
  return sendGraphPayload({
    to,
    type: "document",
    document: {
      id: upData.id,
      filename,
      ...(caption ? { caption: caption.slice(0, 1024) } : {}),
    },
  });
}
