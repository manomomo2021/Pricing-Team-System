import { parseEnvUsers } from "../config";

export async function sendTelegramMessage(
  token: string,
  chatId: number | string,
  text: string,
  parseMode?: "HTML"
): Promise<boolean> {
  if (!token) return false;
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        ...(parseMode ? { parse_mode: parseMode } : {}),
      }),
      signal: AbortSignal.timeout(8_000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function notifyManagers(text: string): Promise<boolean> {
  const token = (process.env.TELEGRAM_ADMIN_BOT_TOKEN || process.env.TELEGRAM_BOT_TOKEN || "").trim();
  if (!token) return false;
  const teamChat = process.env.TELEGRAM_TEAM_CHAT_ID?.trim();
  const targets: Array<number | string> = [];
  if (teamChat && /^-?\d+$/.test(teamChat)) {
    targets.push(Number(teamChat));
  } else {
    for (const [uid, role] of parseEnvUsers()) {
      if (role === "manager") targets.push(uid);
    }
  }
  const results = await Promise.all(targets.map((chat) => sendTelegramMessage(token, chat, text)));
  return results.some(Boolean);
}
