import type { Api, InlineKeyboard } from "grammy";

export const adminIds = (): number[] =>
  (process.env.ADMIN_CHAT_IDS ?? process.env.TELEGRAM_TEAM_CHAT_ID ?? "")
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isSafeInteger(n) && n !== 0);

/** Returns true if at least one admin received the message. */
export async function notifyAdmins(api: Api, html: string, keyboard?: InlineKeyboard) {
  const results = await Promise.allSettled(
    adminIds().map((id) =>
      api.sendMessage(id, html, { parse_mode: "HTML", reply_markup: keyboard })
    )
  );
  return results.some((r) => r.status === "fulfilled");
}
