import { and, eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { getDb, schema } from "@/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HERO_BOT_NAME = "admin" as const;
const HERO_CHAT_ID = 0;

export interface HeroAdItem {
  id: string;
  mediaId: string;
  type: "image" | "video";
  mimeType: string;
  addedAt: string;
}

interface StoredHeroState {
  items?: HeroAdItem[];
  // Legacy single-item fallback
  mediaId?: string;
  type?: "image" | "video";
  mimeType?: string;
  updatedAt?: string;
}

function normalizeItems(raw: StoredHeroState | null): HeroAdItem[] {
  if (!raw) return [];
  if (Array.isArray(raw.items)) {
    return raw.items.filter((it) => it && it.mediaId && (it.type === "image" || it.type === "video"));
  }
  if (raw.mediaId && (raw.type === "image" || raw.type === "video")) {
    return [
      {
        id: "legacy",
        mediaId: raw.mediaId,
        type: raw.type,
        mimeType: raw.mimeType || (raw.type === "video" ? "video/mp4" : "image/jpeg"),
        addedAt: raw.updatedAt || new Date().toISOString(),
      },
    ];
  }
  return [];
}

/**
 * Multi-item Hero Ad Carousel API (images & videos uploaded via WhatsApp `اعلان جديد`).
 * - GET /api/website/hero-media               -> { active, items: [{ id, type, url, addedAt }] }
 * - GET /api/website/hero-media?raw=1&id=...  -> Streams raw media bytes from Meta (token stays server-side)
 */
export async function GET(req: NextRequest) {
  const db = getDb();
  const rows = await db
    .select({ stateJson: schema.botSessions.stateJson })
    .from(schema.botSessions)
    .where(and(eq(schema.botSessions.botName, HERO_BOT_NAME), eq(schema.botSessions.chatId, HERO_CHAT_ID)))
    .limit(1);

  const items = normalizeItems((rows[0]?.stateJson ?? null) as unknown as StoredHeroState | null);

  if (!req.nextUrl.searchParams.get("raw")) {
    if (!items.length) {
      return NextResponse.json({ active: false, items: [] }, { headers: { "Cache-Control": "no-store" } });
    }
    const pub = items.map((it) => ({
      id: it.id,
      type: it.type,
      addedAt: it.addedAt,
      url: `/api/website/hero-media?raw=1&id=${encodeURIComponent(it.id)}&v=${encodeURIComponent(it.addedAt)}`,
    }));
    return NextResponse.json(
      {
        active: true,
        type: pub[0].type,
        url: pub[0].url,
        items: pub,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  const targetId = req.nextUrl.searchParams.get("id");
  const target = targetId ? items.find((it) => it.id === targetId) : items[0];
  if (!target) {
    return NextResponse.json({ error: "Hero media not found" }, { status: 404 });
  }

  const token = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  if (!token) {
    return NextResponse.json({ error: "WHATSAPP_ACCESS_TOKEN missing" }, { status: 500 });
  }

  const metaRes = await fetch(`https://graph.facebook.com/v21.0/${target.mediaId}`, {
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
  const contentType = info.mime_type || target.mimeType || (target.type === "video" ? "video/mp4" : "image/jpeg");

  return new NextResponse(Buffer.from(buf), {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
    },
  });
}
