import { and, eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { getDb, schema } from "@/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HERO_BOT_NAME = "admin" as const;
const HERO_CHAT_ID = 0;

interface HeroMediaRecord {
  mediaId: string;
  type: "image" | "video";
  mimeType: string;
  updatedAt: string;
}

/**
 * Serves the live Hero Ad (image or video) uploaded via WhatsApp by admin (`اعلان جديد`).
 * - GET /api/website/hero-media        -> JSON metadata { active, type, url, updatedAt }
 * - GET /api/website/hero-media?raw=1  -> Streams raw bytes from Meta Media API (token stays server-side)
 */
export async function GET(req: NextRequest) {
  const db = getDb();
  const rows = await db
    .select({ stateJson: schema.botSessions.stateJson })
    .from(schema.botSessions)
    .where(and(eq(schema.botSessions.botName, HERO_BOT_NAME), eq(schema.botSessions.chatId, HERO_CHAT_ID)))
    .limit(1);

  const meta = (rows[0]?.stateJson ?? null) as unknown as HeroMediaRecord | null;
  const active = Boolean(meta?.mediaId && (meta.type === "image" || meta.type === "video"));

  if (!req.nextUrl.searchParams.get("raw")) {
    return NextResponse.json(
      active && meta
        ? {
            active: true,
            type: meta.type,
            updatedAt: meta.updatedAt,
            url: `/api/website/hero-media?raw=1&v=${encodeURIComponent(meta.updatedAt)}`,
          }
        : { active: false },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  if (!active || !meta) {
    return NextResponse.json({ error: "No active hero media" }, { status: 404 });
  }

  const token = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  if (!token) {
    return NextResponse.json({ error: "WHATSAPP_ACCESS_TOKEN missing" }, { status: 500 });
  }

  const metaRes = await fetch(`https://graph.facebook.com/v21.0/${meta.mediaId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!metaRes.ok) {
    return NextResponse.json({ error: "Meta media lookup failed" }, { status: 502 });
  }
  const info = (await metaRes.json()) as { url?: string; mime_type?: string };
  if (!info.url) {
    return NextResponse.json({ error: "Meta media URL missing" }, { status: 502 });
  }

  const mediaRes = await fetch(info.url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!mediaRes.ok) {
    return NextResponse.json({ error: "Meta media download failed" }, { status: 502 });
  }

  const buf = await mediaRes.arrayBuffer();
  const contentType = info.mime_type || meta.mimeType || (meta.type === "video" ? "video/mp4" : "image/jpeg");

  return new NextResponse(Buffer.from(buf), {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
    },
  });
}
