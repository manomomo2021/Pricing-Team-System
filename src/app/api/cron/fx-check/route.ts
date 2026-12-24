import { eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { getDb, schema } from "@/db";
import { evaluateFxMove, fetchOpenErApiUsdEgp, formatFxCheckMessage } from "@/lib/pricing/fx-agent";
import { getControl } from "@/lib/pricing/service";
import { notifyManagers } from "@/lib/telegram/notify";
import { verifyBearerSecret } from "@/lib/telegram/verify";

export const runtime = "nodejs";
export const maxDuration = 10;

export async function GET(req: NextRequest) {
  if (!verifyBearerSecret(req, "CRON_SECRET")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const ctrl = await getControl();
  const market = await fetchOpenErApiUsdEgp();
  const chk = evaluateFxMove(market, ctrl.fxRate);

  const db = getDb();
  await db
    .update(schema.controlPanel)
    .set({ lastFxCheckAt: new Date() })
    .where(eq(schema.controlPanel.id, 1));

  let message = formatFxCheckMessage(chk);
  if (chk.triggered) {
    message += `\n👉 للموافقة أرسل لبوت الإدارة: /setfx ${chk.operational}`;
    await notifyManagers(message);
  }

  return NextResponse.json({ ok: true, check: chk, notified: chk.triggered });
}
