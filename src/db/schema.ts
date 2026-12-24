import {
  pgTable,
  serial,
  text,
  doublePrecision,
  boolean,
  integer,
  timestamp,
  jsonb,
  bigint,
  primaryKey,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export type PackCode = "400g" | "1kg" | "2.5kg" | "bulk";
export type UserRole = "manager" | "pricing" | "analyst" | "fx" | "staff";
export type ProductStatus = "published" | "pending";
export type VersionStatus = "published" | "pending" | "rejected";
export type MemberStatus = "pending" | "approved" | "rejected";

export interface MixComponent {
  productKey: string;
  itemEn: string;
  pct: number;
}

/** Single-row control panel (replaces Control_Panel sheet + FX/margin globals). */
export const controlPanel = pgTable("control_panel", {
  id: integer("id").primaryKey().default(1),
  fxRate: doublePrecision("fx_rate").notNull().default(53.5),
  margin1: doublePrecision("margin_1").notNull().default(0.1),
  margin2: doublePrecision("margin_2").notNull().default(0.15),
  fobExpensesEgp: doublePrecision("fob_expenses_egp").notNull().default(2800),
  versionSeq: integer("version_seq").notNull().default(0),
  versionBase: text("version_base").notNull().default("12"),
  currentVersion: text("current_version").notNull().default("V12.0"),
  lastFxCheckAt: timestamp("last_fx_check_at", { withTimezone: true }),
  updatedBy: text("updated_by").notNull().default("setup"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Master product pricing lines (replaces 4 Excel price sheets + prices.json). */
export const products = pgTable(
  "products",
  {
    id: serial("id").primaryKey(),
    productKey: text("product_key").notNull(), // e.g. "2.5kg|broccoli"
    itemNameEn: text("item_name_en").notNull(),
    itemNameAr: text("item_name_ar").notNull().default(""),
    pack: text("pack").$type<PackCode>().notNull(),
    packLabelAr: text("pack_label_ar").notNull(),
    sheetName: text("sheet_name").notNull(),
    rowNo: integer("row_no").notNull().default(0),
    rawCost: doublePrecision("raw_cost"),
    mfgCost: doublePrecision("mfg_cost"),
    storageCost: doublePrecision("storage_cost"),
    packagingCost: doublePrecision("packaging_cost"),
    totalEgp: doublePrecision("total_egp"),
    fobFeeEgpOverride: doublePrecision("fob_fee_egp_override"), // null => use control_panel.fob_expenses_egp
    fobFeeUsd: doublePrecision("fob_fee_usd"),
    fobM1: doublePrecision("fob_m1"),
    fobM2: doublePrecision("fob_m2"),
    exwM1: doublePrecision("exw_m1"),
    exwM2: doublePrecision("exw_m2"),
    mixFormula: jsonb("mix_formula").$type<MixComponent[] | null>(),
    isValid: boolean("is_valid").notNull().default(true),
    issues: jsonb("issues").$type<string[]>().notNull().default([]),
    status: text("status").$type<ProductStatus>().notNull().default("published"),
    versionCode: text("version_code").notNull().default("V12.0"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("products_key_status_idx").on(t.productKey, t.status)]
);

/** Version snapshots & pending manager approvals (replaces data/versions/ & state.json pending). */
export const pricingVersions = pgTable("pricing_versions", {
  id: serial("id").primaryKey(),
  versionCode: text("version_code").notNull().unique(),
  status: text("status").$type<VersionStatus>().notNull(),
  fxRate: doublePrecision("fx_rate").notNull(),
  margin1: doublePrecision("margin_1").notNull(),
  margin2: doublePrecision("margin_2").notNull(),
  fobExpensesEgp: doublePrecision("fob_expenses_egp").notNull(),
  snapshotJson: jsonb("snapshot_json").notNull(),
  appliedChanges: jsonb("applied_changes").$type<string[]>().notNull().default([]),
  alertsJson: jsonb("alerts_json").$type<string[]>().notNull().default([]),
  createdBy: text("created_by").notNull(),
  reason: text("reason").notNull().default(""),
  decidedBy: text("decided_by"),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Immutable audit trail (replaces Change_Log sheet). */
export const changeLog = pgTable("change_log", {
  id: serial("id").primaryKey(),
  versionCode: text("version_code").notNull(),
  agent: text("agent").notNull(),
  sheetOrPack: text("sheet_or_pack").notNull(),
  item: text("item").notNull(),
  delivery: text("delivery").notNull(),
  oldPrice: doublePrecision("old_price").notNull(),
  newPrice: doublePrecision("new_price").notNull(),
  diff: doublePrecision("diff").notNull(),
  pctChange: doublePrecision("pct_change").notNull(),
  alertFlag: boolean("alert_flag").notNull().default(false),
  reason: text("reason").notNull().default(""),
  timestamp: timestamp("timestamp", { withTimezone: true }).notNull().defaultNow(),
});

/** Market intelligence price ranges (replaces Market_Input sheet). */
export const marketInputs = pgTable(
  "market_inputs",
  {
    id: serial("id").primaryKey(),
    productKey: text("product_key").notNull(),
    item: text("item").notNull(),
    itemAr: text("item_ar").notNull().default(""),
    pack: text("pack").$type<PackCode>().notNull(),
    minPrice: doublePrecision("min_price").notNull(),
    maxPrice: doublePrecision("max_price").notNull(),
    avgPrice: doublePrecision("avg_price").notNull(),
    source: text("source").notNull().default(""),
    analyst: text("analyst").notNull().default(""),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("market_inputs_product_key_idx").on(t.productKey)]
);

/** Generated PDF/Excel quotations history. */
export const quotations = pgTable("quotations", {
  id: serial("id").primaryKey(),
  quoteCode: text("quote_code").notNull().unique(),
  customerName: text("customer_name").notNull(),
  delivery: text("delivery").$type<"FOB" | "EXW" | "CFR" | "CIF">().notNull().default("FOB"),
  itemsJson: jsonb("items_json").notNull(),
  totalUsd: doublePrecision("total_usd").notNull().default(0),
  versionCode: text("version_code").notNull().default(""),
  createdBy: text("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Telegram user roles & closed-bot approval state (replaces TELEGRAM_USERS + BotStore members). */
export const usersRoles = pgTable("users_roles", {
  chatId: bigint("chat_id", { mode: "number" }).primaryKey(),
  fullName: text("full_name").notNull().default(""),
  username: text("username").notNull().default(""),
  role: text("role").$type<UserRole>().notNull().default("staff"),
  accessStatus: text("access_status").$type<MemberStatus>().notNull().default("pending"),
  lang: text("lang").$type<"ar" | "en">().notNull().default("ar"),
  preferredBasis: text("preferred_basis").$type<"FOB" | "EXW" | "CFR" | "CIF">().notNull().default("FOB"),
  requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Persistent multi-step bot conversation state (replaces in-memory `sessions` dicts). */
export const botSessions = pgTable(
  "bot_sessions",
  {
    botName: text("bot_name").$type<"customer" | "admin" | "quote">().notNull(),
    chatId: bigint("chat_id", { mode: "number" }).notNull(),
    step: text("step").notNull().default(""),
    stateJson: jsonb("state_json").$type<Record<string, unknown>>().notNull().default({}),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.botName, t.chatId] })]
);

/** Customer quotation cart items (replaces SQLite `cart` table). */
export const cartItems = pgTable(
  "cart_items",
  {
    chatId: bigint("chat_id", { mode: "number" }).notNull(),
    productId: text("product_id").notNull(),
    pack: text("pack").$type<PackCode>().notNull(),
    tons: doublePrecision("tons").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.chatId, t.productId, t.pack] })]
);

/** Customer price-change watchlist (replaces SQLite `watch` table). */
export const watchList = pgTable(
  "watch_list",
  {
    chatId: bigint("chat_id", { mode: "number" }).notNull(),
    productId: text("product_id").notNull(),
    seenJson: jsonb("seen_json").$type<Record<string, { FOB: number | null; EXW: number | null }>>().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.chatId, t.productId] })]
);
