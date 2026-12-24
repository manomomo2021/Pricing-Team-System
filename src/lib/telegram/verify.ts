import { NextRequest } from "next/server";

export function verifyTelegramSecret(req: NextRequest): boolean {
  const expected = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (!expected) return true; // allow local dev when unset; always set in production
  const got = req.headers.get("x-telegram-bot-api-secret-token")?.trim();
  return got === expected;
}

export function verifyBearerSecret(req: NextRequest, envKey: "CRON_SECRET" | "ADMIN_API_SECRET"): boolean {
  const expected = process.env[envKey]?.trim();
  if (!expected) return false;
  const auth = req.headers.get("authorization") ?? "";
  return auth === `Bearer ${expected}` || req.headers.get("x-api-secret") === expected;
}
