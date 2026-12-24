/**
 * One-time seed script: imports data/master/master.xlsx (and published prices.json market ranges)
 * into NeonDB PostgreSQL via Drizzle ORM.
 *
 * Usage:
 *   npm run seed
 *   npx tsx scripts/seed-from-excel.ts ../data/master/master.xlsx
 */
import "dotenv/config";
import path from "node:path";
import ExcelJS from "exceljs";
import { eq, and } from "drizzle-orm";
import { getDb, schema } from "../src/db";
import type { MixComponent, PackCode } from "../src/db/schema";

const SHEET_DEFS: Array<{ match: string; pack: PackCode; labelAr: string }> = [
  { match: "400", pack: "400g", labelAr: "400 جرام" },
  { match: "1 كيلو", pack: "1kg", labelAr: "1 كيلو" },
  { match: "2.5 كيلو", pack: "2.5kg", labelAr: "2.5 كيلو" },
  { match: "بالك", pack: "bulk", labelAr: "بالك (10 كجم)" },
];

function slug(text: string): string {
  const s = (text || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06ff]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return s || "item";
}

function unwrapVal(v: ExcelJS.CellValue): unknown {
  if (v && typeof v === "object") {
    if ("result" in v) return v.result;
    if ("text" in v) return v.text;
  }
  return v;
}

function num(v: unknown): number | null {
  const u = unwrapVal(v as ExcelJS.CellValue);
  if (typeof u === "number" && Number.isFinite(u)) return u;
  return null;
}

function isErr(v: unknown): boolean {
  const u = unwrapVal(v as ExcelJS.CellValue);
  return typeof u === "string" && u.startsWith("#");
}

function formulaOf(v: ExcelJS.CellValue): string | null {
  if (v && typeof v === "object" && "formula" in v && typeof v.formula === "string") {
    return v.formula;
  }
  return null;
}

async function main() {
  const inputPath =
    process.argv[2] ?? path.resolve(process.cwd(), "../data/master/master.xlsx");
  console.log(`Reading master workbook: ${inputPath}`);

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(inputPath);

  const ctrlWs = wb.getWorksheet("Control_Panel");
  const fxRate = num(ctrlWs?.getCell("B2").value) ?? 53.5;
  const margin1 = num(ctrlWs?.getCell("B3").value) ?? 0.1;
  const margin2 = num(ctrlWs?.getCell("B4").value) ?? 0.15;
  const version = String(unwrapVal(ctrlWs?.getCell("B7").value ?? null) ?? "V12.0");

  // Detect packaging costs from 'تعبئة و التغليف' sheet (row 5, cols B..E)
  const packSheet = wb.getWorksheet("تعبئة و التغليف");
  const packCostByRef: Record<string, number> = {};
  if (packSheet) {
    for (const col of ["B", "C", "D", "E"]) {
      const val = num(packSheet.getCell(`${col}5`).value);
      if (val !== null) packCostByRef[`${col}5`] = val;
    }
  }

  const db = getDb();

  // Upsert Control Panel
  await db
    .insert(schema.controlPanel)
    .values({
      id: 1,
      fxRate,
      margin1,
      margin2,
      fobExpensesEgp: 2800,
      versionSeq: Number(version.split(".")[1] ?? 0) || 0,
      versionBase: "12",
      currentVersion: version,
      updatedBy: "seed-from-excel",
    })
    .onConflictDoUpdate({
      target: schema.controlPanel.id,
      set: {
        fxRate,
        margin1,
        margin2,
        currentVersion: version,
        updatedBy: "seed-from-excel",
        updatedAt: new Date(),
      },
    });

  // Read & insert all product rows
  let inserted = 0;
  let invalidCount = 0;
  const rowToKey = new Map<string, string>();
  const pendingMixes: Array<{ productKey: string; sheetName: string; rawFormula: string }> = [];

  for (const def of SHEET_DEFS) {
    const ws = wb.worksheets.find(
      (s) => s.name.includes(def.match) && s.name.toUpperCase().includes("FOB")
    );
    if (!ws) {
      throw new Error(`Could not find sheet matching '${def.match}' (${def.pack})`);
    }
    const seen = new Map<string, number>();

    for (let r = 4; r <= ws.rowCount; r++) {
      const enRaw = unwrapVal(ws.getCell(r, 2).value);
      const arRaw = unwrapVal(ws.getCell(r, 3).value);
      const en = String(enRaw ?? "").trim();
      const ar = String(arRaw ?? "").trim();
      if (!en && !ar) continue;

      const baseKey = `${def.pack}|${slug(en || ar)}`;
      const idx = (seen.get(baseKey) ?? 0) + 1;
      seen.set(baseKey, idx);
      const productKey = idx === 1 ? baseKey : `${baseKey}#${idx}`;
      rowToKey.set(`${ws.name}|${r}`, productKey);

      const mfgCell = ws.getCell(r, 4).value;
      const rawCell = ws.getCell(r, 5).value;
      const packCell = ws.getCell(r, 6).value;
      const storCell = ws.getCell(r, 7).value;
      const feeCell = ws.getCell(r, 9).value;

      const rawFormula = formulaOf(rawCell);
      if (rawFormula && rawFormula.includes("/100")) {
        pendingMixes.push({ productKey, sheetName: ws.name, rawFormula });
      }

      const issues: string[] = [];
      let mfgCost = num(mfgCell);
      const rawCost = num(rawCell);
      let packagingCost = num(packCell);
      let storageCost = num(storCell);

      // Resolve simple formula '=3783.62+300' or '=5*500' or packaging sheet ref
      const pf = formulaOf(packCell);
      if (packagingCost === null && pf) {
        const ref = pf.match(/\$?([B-E])\$?5/i);
        if (ref && packCostByRef[`${ref[1].toUpperCase()}5`] !== undefined) {
          packagingCost = packCostByRef[`${ref[1].toUpperCase()}5`];
        }
      }
      const sf = formulaOf(storCell);
      if (storageCost === null && sf && /^\s*=?\s*5\s*\*\s*500\s*$/.test(sf)) {
        storageCost = 2500;
      }

      const feeFormula = formulaOf(feeCell);
      let fobFeeEgpOverride: number | null = null;
      if (feeFormula) {
        const mf = feeFormula.match(/([\d.]+)\s*\//);
        if (mf) fobFeeEgpOverride = Number(mf[1]);
      }

      if (isErr(mfgCell)) issues.push("تكلفة التصنيع: #REF!");
      else if (mfgCost === null && !rawFormula) issues.push("تكلفة التصنيع: فارغة");
      if (isErr(rawCell)) issues.push("سعر الخام: #REF!");
      else if (rawCost === null && !rawFormula) issues.push("سعر الخام: فارغة");
      if (isErr(packCell)) issues.push("تكلفة التعبئة: #REF!");
      else if (packagingCost === null) issues.push("تكلفة التعبئة: فارغة");
      if (isErr(storCell)) issues.push("تكلفة التخزين: #REF!");
      else if (storageCost === null) issues.push("تكلفة التخزين: فارغة");
      if (feeCell === null || feeCell === undefined) issues.push("FOB: فارغة");

      const isValid = issues.length === 0 && !isErr(mfgCell) && !isErr(rawCell);
      if (!isValid) invalidCount++;

      const totalEgp =
        isValid && mfgCost !== null && rawCost !== null && packagingCost !== null && storageCost !== null
          ? mfgCost + rawCost + packagingCost + storageCost
          : null;
      const feeEgp = fobFeeEgpOverride ?? 2800;
      const fobFeeUsd = isValid ? feeEgp / fxRate : null;
      const fobM1 =
        isValid && totalEgp !== null && fobFeeUsd !== null
          ? (totalEgp * (1 + margin1)) / fxRate + fobFeeUsd
          : null;
      const fobM2 =
        isValid && totalEgp !== null && fobFeeUsd !== null
          ? (totalEgp * (1 + margin2)) / fxRate + fobFeeUsd
          : null;
      const exwM1 = fobM1 !== null && fobFeeUsd !== null ? fobM1 - fobFeeUsd : null;
      const exwM2 = fobM2 !== null && fobFeeUsd !== null ? fobM2 - fobFeeUsd : null;

      await db
        .insert(schema.products)
        .values({
          productKey,
          itemNameEn: en,
          itemNameAr: ar,
          pack: def.pack,
          packLabelAr: def.labelAr,
          sheetName: ws.name,
          rowNo: r,
          rawCost,
          mfgCost,
          storageCost,
          packagingCost,
          totalEgp,
          fobFeeEgpOverride,
          fobFeeUsd,
          fobM1,
          fobM2,
          exwM1,
          exwM2,
          isValid,
          issues,
          status: "published",
          versionCode: version,
        })
        .onConflictDoUpdate({
          target: [schema.products.productKey, schema.products.status],
          set: {
            itemNameEn: en,
            itemNameAr: ar,
            rawCost,
            mfgCost,
            storageCost,
            packagingCost,
            totalEgp,
            fobFeeEgpOverride,
            fobFeeUsd,
            fobM1,
            fobM2,
            exwM1,
            exwM2,
            isValid,
            issues,
            versionCode: version,
            updatedAt: new Date(),
          },
        });
      inserted++;
    }
  }

  // Resolve mix formulas to productKey-based JSON
  for (const m of pendingMixes) {
    const matches = [...m.rawFormula.matchAll(/\(([A-Z]+)(\d+)\*([\d.]+)\/100\)/gi)];
    if (matches.length >= 2) {
      const components: MixComponent[] = [];
      for (const [, , rowStr, pctStr] of matches) {
        const key = rowToKey.get(`${m.sheetName}|${rowStr}`);
        if (key) {
          components.push({
            productKey: key,
            itemEn: key.split("|")[1] ?? key,
            pct: Number(pctStr),
          });
        }
      }
      if (components.length >= 2) {
        await db
          .update(schema.products)
          .set({ mixFormula: components, updatedAt: new Date() })
          .where(
            and(
              eq(schema.products.productKey, m.productKey),
              eq(schema.products.status, "published")
            )
          );
      }
    }
  }

  // Seed Market_Input
  const mkWs = wb.getWorksheet("Market_Input");
  let mktCount = 0;
  if (mkWs) {
    for (let r = 2; r <= mkWs.rowCount; r++) {
      const pKey = String(unwrapVal(mkWs.getCell(r, 1).value) ?? "").trim();
      const item = String(unwrapVal(mkWs.getCell(r, 2).value) ?? "").trim();
      const itemAr = String(unwrapVal(mkWs.getCell(r, 3).value) ?? "").trim();
      const pack = String(unwrapVal(mkWs.getCell(r, 4).value) ?? "2.5kg").trim() as PackCode;
      const lo = num(mkWs.getCell(r, 5).value);
      const hi = num(mkWs.getCell(r, 6).value);
      if (!pKey || lo === null || hi === null) continue;
      await db
        .insert(schema.marketInputs)
        .values({
          productKey: pKey,
          item,
          itemAr,
          pack,
          minPrice: Math.min(lo, hi),
          maxPrice: Math.max(lo, hi),
          avgPrice: (lo + hi) / 2,
          source: String(unwrapVal(mkWs.getCell(r, 8).value) ?? ""),
          analyst: String(unwrapVal(mkWs.getCell(r, 10).value) ?? ""),
        })
        .onConflictDoUpdate({
          target: schema.marketInputs.productKey,
          set: {
            minPrice: Math.min(lo, hi),
            maxPrice: Math.max(lo, hi),
            avgPrice: (lo + hi) / 2,
            updatedAt: new Date(),
          },
        });
      mktCount++;
    }
  }

  // Seed initial managers/users from TELEGRAM_USERS env
  const rawUsers = process.env.TELEGRAM_USERS ?? "";
  for (const part of rawUsers.split(",")) {
    const trimmed = part.trim();
    if (!trimmed.includes(":")) continue;
    const [idStr, roleStr] = trimmed.split(":", 2);
    const chatId = Number(idStr.trim());
    if (!Number.isFinite(chatId)) continue;
    await db
      .insert(schema.usersRoles)
      .values({
        chatId,
        role: roleStr.trim().toLowerCase() as schema.UserRole,
        accessStatus: "approved",
      })
      .onConflictDoNothing();
  }

  console.log(`Seeded successfully: ${inserted} products (${invalidCount} flagged invalid), ${mktCount} market entries, version ${version}.`);
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
