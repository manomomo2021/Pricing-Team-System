import { NextRequest, NextResponse } from "next/server";
import { verifyBearerSecret } from "@/lib/telegram/verify";

export const runtime = "nodejs";

async function setWebhook(token: string, url: string, secret: string) {
  const res = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      url,
      secret_token: secret,
      allowed_updates: ["message", "callback_query"],
      drop_pending_updates: false,
    }),
  });
  return res.json();
}

export async function POST(req: NextRequest) {
  if (!verifyBearerSecret(req, "ADMIN_API_SECRET")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const baseUrl = (process.env.APP_BASE_URL ?? req.nextUrl.origin).replace(/\/$/, "");
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim() ?? "";
  if (!secret) {
    return NextResponse.json({ error: "TELEGRAM_WEBHOOK_SECRET is required" }, { status: 400 });
  }

  const targets = [
    { name: "customer", token: process.env.TELEGRAM_BOT_TOKEN?.trim(), path: "/api/webhooks/customer" },
    { name: "admin", token: process.env.TELEGRAM_ADMIN_BOT_TOKEN?.trim(), path: "/api/webhooks/admin" },
    { name: "quote", token: process.env.TELEGRAM_QUOTE_BOT_TOKEN?.trim(), path: "/api/webhooks/quote" },
  ];

  const results: Record<string, unknown> = {};
  for (const t of targets) {
    if (!t.token) {
      results[t.name] = { skipped: true, reason: "token missing" };
      continue;
    }
    results[t.name] = await setWebhook(t.token, `${baseUrl}${t.path}`, secret);
  }
  return NextResponse.json({ baseUrl, results });
}
