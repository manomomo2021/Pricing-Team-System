import { type Bot, webhookCallback } from "grammy";
import { NextRequest, NextResponse } from "next/server";
import { buildCustomerBot } from "@/lib/telegram/customer/bot";
import { verifyTelegramSecret } from "@/lib/telegram/verify";

export const runtime = "nodejs";
export const maxDuration = 30; // voice transcription can exceed 10s

let bot: Bot | undefined; // reused across warm invocations

export async function POST(req: NextRequest) {
  if (!verifyTelegramSecret(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) {
    return NextResponse.json({ error: "TELEGRAM_BOT_TOKEN not configured" }, { status: 500 });
  }
  bot ??= buildCustomerBot(token);
  // bot.catch() does not apply to webhooks, so errors are handled here.
  try {
    return await webhookCallback(bot, "std/http", { timeoutMilliseconds: 25_000 })(req);
  } catch (err) {
    console.error("[customer-bot] webhook error:", err);
    return new Response(null, { status: 200 }); // avoid Telegram retrying (duplicate replies)
  }
}
