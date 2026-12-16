import { sql, type AnyColumn } from "drizzle-orm"
import { bigint, boolean, check, index, jsonb, pgPolicy, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core"
import { anonRole, authenticatedRole } from "drizzle-orm/supabase"

/**
 * Every table carries a company ID, and row-level security decides what a request can see.
 * A request reads a company if it is a member, or if the company is the Sample company.
 * It writes only to companies it is a member of, and never to the Sample company.
 * Only the admin connection (seed and sample reset) bypasses these rules.
 */

/** Fixed ID, so code and seed agree on which company is the sample. */
export const SAMPLE_COMPANY_ID = "00000000-0000-4000-8000-000000000001"
export const SAMPLE_COMPANY_NAME = "Sample company"

const uid = sql`(select auth.uid())`

/*
 * The column is passed as a table column so it renders qualified ("studies"."company_id").
 * Unqualified, company_id inside the subquery would bind to memberships.company_id and always match.
 */

/** Visible companies: the sample, plus any the signed-in user belongs to. Used by every child table. */
const visibleCompany = (column: AnyColumn) => sql`${column} in (select c.id from public.companies c)`

/** Writable companies: ones the user belongs to, excluding the sample. */
const writableCompany = (column: AnyColumn) => sql`exists (
  select 1 from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = ${column} and m.user_id = ${uid} and not c.is_sample
)`

export const companies = pgTable(
  "companies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    isSample: boolean("is_sample").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    pgPolicy("companies_read", {
      for: "select",
      to: [anonRole, authenticatedRole],
      using: sql`${table.isSample} or exists (
        select 1 from public.memberships m where m.company_id = ${table.id} and m.user_id = ${uid}
      )`,
    }),
  ],
).enableRLS()

export const memberships = pgTable(
  "memberships",
  {
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull(),
    role: text("role").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.companyId, table.userId] }),
    index("memberships_user_idx").on(table.userId),
    check("memberships_role_check", sql`${table.role} in ('owner', 'study_lead', 'finance_approver', 'viewer')`),
    pgPolicy("memberships_read_own", { for: "select", to: authenticatedRole, using: sql`${table.userId} = ${uid}` }),
  ],
).enableRLS()

export const workspaces = pgTable(
  "workspaces",
  {
    companyId: uuid("company_id")
      .primaryKey()
      .references(() => companies.id, { onDelete: "cascade" }),
    /** The workspace settings, portfolio and templates, as the app's Workspace object. */
    settings: jsonb("settings").notNull(),
    /** Private calendar feed token. Its own column so a feed can be found without a session. */
    calendarToken: text("calendar_token").unique(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    pgPolicy("workspaces_read", { for: "select", to: [anonRole, authenticatedRole], using: visibleCompany(table.companyId) }),
    pgPolicy("workspaces_insert", { for: "insert", to: authenticatedRole, withCheck: writableCompany(table.companyId) }),
    pgPolicy("workspaces_update", {
      for: "update",
      to: authenticatedRole,
      using: writableCompany(table.companyId),
      withCheck: writableCompany(table.companyId),
    }),
  ],
).enableRLS()

export const studies = pgTable(
  "studies",
  {
    id: text("id").primaryKey(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    tool: text("tool").notNull(),
    /** The whole study as the app's Study object. Measurement rows move to their own table in Stage 3. */
    doc: jsonb("doc").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("studies_company_idx").on(table.companyId),
    pgPolicy("studies_read", { for: "select", to: [anonRole, authenticatedRole], using: visibleCompany(table.companyId) }),
    pgPolicy("studies_insert", { for: "insert", to: authenticatedRole, withCheck: writableCompany(table.companyId) }),
    pgPolicy("studies_update", {
      for: "update",
      to: authenticatedRole,
      using: writableCompany(table.companyId),
      withCheck: writableCompany(table.companyId),
    }),
    pgPolicy("studies_delete", { for: "delete", to: authenticatedRole, using: writableCompany(table.companyId) }),
  ],
).enableRLS()

/**
 * Assistant tokens spent, per company and per actor (a guest visit, or the company itself).
 * No policies: requests reach it only through the add_assistant_tokens and assistant_tokens functions,
 * so a guest's spend can be counted while the Sample company stays read-only.
 */
export const assistantUsage = pgTable(
  "assistant_usage",
  {
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    actor: text("actor").notNull(),
    tokens: bigint("tokens", { mode: "number" }).notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.companyId, table.actor] })],
).enableRLS()
