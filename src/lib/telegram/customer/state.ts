import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { isLang, type LangCode } from "./i18n";

export const LIMITS = { favorites: 12, recent: 6, quote: 10 } as const;

export type QuoteLine = { pid: string; pk: string; del: string };

export type Session = {
  lang: LangCode;
  favorites: string[];
  recent: string[];
  quote: QuoteLine[];
};

export async function loadSession(chatId: number): Promise<Session> {
  let raw: Partial<Session> = {};
  try {
    const rows = await getDb()
      .select({ stateJson: schema.botSessions.stateJson })
      .from(schema.botSessions)
      .where(and(eq(schema.botSessions.botName, "customer"), eq(schema.botSessions.chatId, chatId)))
      .limit(1);
    raw = (rows[0]?.stateJson ?? {}) as Partial<Session>;
  } catch (err) {
    console.error("[customer-bot] loadSession:", err);
    // Rethrow: saving a blank session over a real one would erase favorites.
    throw err;
  }
  return {
    lang: isLang(raw.lang) ? raw.lang : "ar",
    favorites: Array.isArray(raw.favorites) ? raw.favorites : [],
    recent: Array.isArray(raw.recent) ? raw.recent : [],
    quote: Array.isArray(raw.quote) ? raw.quote : [],
  };
}

export async function saveSession(chatId: number, session: Session): Promise<void> {
  const data = { step: "lang", stateJson: session, updatedAt: new Date() };
  await getDb()
    .insert(schema.botSessions)
    .values({ botName: "customer", chatId, ...data })
    .onConflictDoUpdate({
      target: [schema.botSessions.botName, schema.botSessions.chatId],
      set: data,
    });
}
