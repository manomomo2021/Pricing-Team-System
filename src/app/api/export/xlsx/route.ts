import { desc } from "drizzle-orm";
import ExcelJS from "exceljs";
import { NextRequest, NextResponse } from "next/server";
import { getDb, schema } from "@/db";
import { getControl, getPublishedProducts } from "@/lib/pricing/service";
import { verifyBearerSecret } from "@/lib/telegram/verify";

export const runtime = "nodejs";
export const maxDuration = 10;

export async function GET(req: NextRequest) {
  if (!verifyBearerSecret(req, "ADMIN_API_SECRET")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = getDb();
  const [ctrl, recs, logs] = await Promise.all([
    getControl(),
    getPublishedProducts(),
    db.select().from(schema.changeLog).orderBy(desc(schema.changeLog.timestamp)).limit(500),
  ]);

  const wb = new ExcelJS.Workbook();
  wb.creator = "FARM FREEZ Pricing Team";

  // Control_Panel sheet
  const cp = wb.addWorksheet("Control_Panel", { views: [{ rightToLeft: true }] });
  cp.addRow(["لوحة التحكم الرئيسية - Control Panel"]);
  cp.addRow(["سعر الصرف (جنيه/دولار)", ctrl.fxRate]);
  cp.addRow(["هامش الربح 1", ctrl.margin1]);
  cp.addRow(["هامش الربح 2", ctrl.margin2]);
  cp.addRow(["مصاريف FOB (جنيه/طن)", ctrl.fobExpensesEgp]);
  cp.addRow(["النسخة الحالية", ctrl.currentVersion]);

  // Master_Lookup sheet
  const ml = wb.addWorksheet("Master_Lookup", { views: [{ rightToLeft: true }] });
  ml.addRow([
    "المفتاح", "Item", "الصنف", "العبوة", "الحالة",
    "الخام (EGP)", "التصنيع (EGP)", "التعبئة (EGP)", "التخزين (EGP)", "الإجمالي (EGP)",
    "مصاريف FOB ($)", "FOB 10%", "FOB 15%", "EXW 10%", "EXW 15%",
    "CFR 10%", "CFR 15%", "CIF 10%", "CIF 15%",
    "سوق من", "سوق إلى", "النسخة",
  ]);
  ml.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ml.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF144530" } };

  for (const r of recs) {
    ml.addRow([
      r.productKey, r.itemNameEn, r.itemNameAr, r.packLabelAr, r.isValid ? "OK" : "⚠ غير متاح",
      r.rawCost, r.mfgCost, r.packagingCost, r.storageCost, r.totalEgp,
      r.fobFeeUsd, r.fobM1, r.fobM2, r.exwM1, r.exwM2,
      r.cfrM1 ?? null, r.cfrM2 ?? null, r.cifM1 ?? null, r.cifM2 ?? null,
      r.mktLow, r.mktHigh, ctrl.currentVersion,
    ]);
  }

  // Change_Log sheet
  const cl = wb.addWorksheet("Change_Log", { views: [{ rightToLeft: true }] });
  cl.addRow(["التاريخ", "الوكيل", "النسخة", "العبوة", "الصنف", "التسليم", "القديم", "الجديد", "الفرق", "النسبة %", "تنبيه", "السبب"]);
  cl.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  cl.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF144530" } };

  for (const l of logs) {
    cl.addRow([
      l.timestamp.toISOString(), l.agent, l.versionCode, l.sheetOrPack, l.item, l.delivery,
      l.oldPrice, l.newPrice, l.diff, l.pctChange / 100, l.alertFlag ? "ALERT" : "", l.reason,
    ]);
  }

  const buffer = await wb.xlsx.writeBuffer();
  return new NextResponse(Buffer.from(buffer), {
    status: 200,
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="FarmFreez_Pricing_${ctrl.currentVersion}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
