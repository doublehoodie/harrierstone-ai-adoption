import { sql, type AnyColumn } from "drizzle-orm"
import { bigint, bigserial, boolean, check, date, doublePrecision, index, integer, jsonb, numeric, pgPolicy, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core"
import { anonRole, authenticatedRole } from "drizzle-orm/supabase"

/**
 * Every table carries a company ID, and row-level security decides what a request can see.
 * A request reads a company if it is a member, or if the company is the Sample company.
 * It writes only to companies it is a member of, with a role allowed to make that change, and never to the Sample company.
 * Only the admin connection (seed, sample reset, creating client companies) bypasses these rules.
 */

/** Roles a member can hold. Any number of people can hold any role; a company always keeps at least one owner. */
export const ROLES = ["owner", "study_lead", "finance_approver", "viewer"] as const
export type Role = (typeof ROLES)[number]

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

/** Writable companies: ones the user belongs to with one of these roles, excluding the sample. */
const writableCompany = (column: AnyColumn, roles: readonly Role[]) => sql`exists (
  select 1 from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = ${column} and m.user_id = ${uid} and not c.is_sample
    and m.role in (${sql.raw(roles.map((role) => `'${role}'`).join(", "))})
)`

const STUDY_WRITERS = ["owner", "study_lead"] as const
/** Finance approvers record value-rate approvals on a study, and edit tool costs in the workspace. */
const STUDY_UPDATERS = ["owner", "study_lead", "finance_approver"] as const
const WORKSPACE_WRITERS = ["owner", "study_lead", "finance_approver"] as const
const OWNERS = ["owner"] as const

export const companies = pgTable(
  "companies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    isSample: boolean("is_sample").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /**
     * Set by HarrierStone staff to pause a company's access. A paused company is invisible to its members,
     * and every other table's policies go through this one, so nothing in it can be read or changed.
     * Requests can never write this column (only name is granted).
     */
    accessPausedAt: timestamp("access_paused_at", { withTimezone: true }),
  },
  (table) => [
    pgPolicy("companies_read", {
      for: "select",
      to: [anonRole, authenticatedRole],
      using: sql`${table.isSample} or (${table.accessPausedAt} is null and exists (
        select 1 from public.memberships m where m.company_id = ${table.id} and m.user_id = ${uid}
      ))`,
    }),
    /* Checks this row's own is_sample: a policy on companies that queries companies would recurse. */
    pgPolicy("companies_rename", {
      for: "update",
      to: authenticatedRole,
      using: sql`not ${table.isSample} and exists (
        select 1 from public.memberships m where m.company_id = ${table.id} and m.user_id = ${uid} and m.role = 'owner'
      )`,
      withCheck: sql`not ${table.isSample} and exists (
        select 1 from public.memberships m where m.company_id = ${table.id} and m.user_id = ${uid} and m.role = 'owner'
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
    /* Other members' rows are read through the company_members function, which avoids a policy that queries its own table. */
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
    pgPolicy("workspaces_insert", { for: "insert", to: authenticatedRole, withCheck: writableCompany(table.companyId, WORKSPACE_WRITERS) }),
    pgPolicy("workspaces_update", {
      for: "update",
      to: authenticatedRole,
      using: writableCompany(table.companyId, WORKSPACE_WRITERS),
      withCheck: writableCompany(table.companyId, WORKSPACE_WRITERS),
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
    pgPolicy("studies_insert", { for: "insert", to: authenticatedRole, withCheck: writableCompany(table.companyId, STUDY_WRITERS) }),
    pgPolicy("studies_update", {
      for: "update",
      to: authenticatedRole,
      using: writableCompany(table.companyId, STUDY_UPDATERS),
      withCheck: writableCompany(table.companyId, STUDY_UPDATERS),
    }),
    pgPolicy("studies_delete", { for: "delete", to: authenticatedRole, using: writableCompany(table.companyId, STUDY_WRITERS) }),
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

/**
 * An invitation to join a company with a role. The link carries a random token; only its SHA-256 hash is stored.
 * Owners create, list and cancel invitations. Accepting goes through the accept_invitation function,
 * which checks the signed-in email matches.
 */
export const invitations = pgTable(
  "invitations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: text("role").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    invitedBy: uuid("invited_by"),
    invitedByEmail: text("invited_by_email"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    acceptedBy: uuid("accepted_by"),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (table) => [
    index("invitations_company_idx").on(table.companyId),
    check("invitations_role_check", sql`${table.role} in ('owner', 'study_lead', 'finance_approver', 'viewer')`),
    check("invitations_email_lower", sql`${table.email} = lower(${table.email})`),
    pgPolicy("invitations_owner_read", { for: "select", to: authenticatedRole, using: writableCompany(table.companyId, OWNERS) }),
    pgPolicy("invitations_owner_insert", {
      for: "insert",
      to: authenticatedRole,
      withCheck: sql`${writableCompany(table.companyId, OWNERS)} and ${table.invitedBy} = ${uid} and ${table.acceptedAt} is null`,
    }),
    pgPolicy("invitations_owner_update", {
      for: "update",
      to: authenticatedRole,
      using: writableCompany(table.companyId, OWNERS),
      withCheck: writableCompany(table.companyId, OWNERS),
    }),
  ],
).enableRLS()

/**
 * Who did what, when. Append-only: rows are written only by the record_audit and record_sign_in functions
 * (or the admin connection), and nobody can change or delete them except by deleting the whole company.
 * Owners read their company's rows.
 */
export const auditLog = pgTable(
  "audit_log",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    actorId: uuid("actor_id"),
    actorEmail: text("actor_email"),
    action: text("action").notNull(),
    target: text("target"),
    detail: jsonb("detail").notNull().default(sql`'{}'::jsonb`),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("audit_log_company_at_idx").on(table.companyId, table.at),
    pgPolicy("audit_log_owner_read", { for: "select", to: authenticatedRole, using: writableCompany(table.companyId, OWNERS) }),
  ],
).enableRLS()

/** Plans a company can be on. Billing is outside the app for version 1, so staff set these by hand. */
export const PLANS = ["trial", "pilot", "paid", "ended"] as const
export type Plan = (typeof PLANS)[number]

/**
 * HarrierStone's commercial record for a client company: plan, contract and internal notes.
 * Staff only. Row-level security is on with no policies and requests have no grants, so no client can read it.
 */
export const companyAccounts = pgTable(
  "company_accounts",
  {
    companyId: uuid("company_id")
      .primaryKey()
      .references(() => companies.id, { onDelete: "cascade" }),
    plan: text("plan").notNull().default("trial"),
    contractStart: date("contract_start"),
    contractEnd: date("contract_end"),
    /** Contract value in US dollars per year. */
    annualValue: numeric("annual_value", { precision: 12, scale: 2 }),
    invoiceRef: text("invoice_ref"),
    notes: text("notes"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    updatedByEmail: text("updated_by_email"),
  },
  (table) => [check("company_accounts_plan_check", sql`${table.plan} in ('trial', 'pilot', 'paid', 'ended')`)],
).enableRLS()

/** A record that a company and all its data were deleted, kept after the company is gone. No policies: admin only. */
export const deletedCompanies = pgTable("deleted_companies", {
  companyId: uuid("company_id").primaryKey(),
  name: text("name").notNull(),
  deletedBy: uuid("deleted_by"),
  deletedByEmail: text("deleted_by_email"),
  deletedAt: timestamp("deleted_at", { withTimezone: true }).notNull().defaultNow(),
}).enableRLS()

/** Kinds of file a company can upload. Each has its own template, column mapping and checks. */
export const SOURCES = ["usage", "outcomes", "spend", "roster", "checkins"] as const
export type Source = (typeof SOURCES)[number]

const DATA_WRITERS = ["owner", "study_lead", "finance_approver"] as const
const sourceCheck = (column: AnyColumn) => sql`${column} in ('usage', 'outcomes', 'spend', 'roster', 'checkins')`

/**
 * A private address a company's own system sends files to on a schedule, one kind of file per link.
 * Only the SHA-256 hash of the link's secret is stored. Owners make and revoke links. A received file is
 * checked and saved as the person who made the link, so it stops working if that person loses their role.
 */
export const dropLinks = pgTable(
  "drop_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    source: text("source").notNull(),
    label: text("label").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    createdBy: uuid("created_by").notNull(),
    createdByEmail: text("created_by_email"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedByEmail: text("revoked_by_email"),
  },
  (table) => [
    index("drop_links_company_idx").on(table.companyId),
    check("drop_links_source_check", sql`${table.source} in ('usage', 'outcomes', 'spend', 'roster', 'checkins')`),
    pgPolicy("drop_links_owner_read", { for: "select", to: authenticatedRole, using: writableCompany(table.companyId, OWNERS) }),
    pgPolicy("drop_links_owner_insert", {
      for: "insert",
      to: authenticatedRole,
      withCheck: sql`${writableCompany(table.companyId, OWNERS)} and ${table.createdBy} = ${uid} and ${table.revokedAt} is null`,
    }),
    pgPolicy("drop_links_owner_update", {
      for: "update",
      to: authenticatedRole,
      using: writableCompany(table.companyId, OWNERS),
      withCheck: writableCompany(table.companyId, OWNERS),
    }),
  ],
).enableRLS()

/**
 * A live connection from a company to one system, such as its OpenAI organization. The key itself sits
 * encrypted in connection_secrets, which only the server's admin connection reads. Syncs save as the person
 * who connected (connected_by), under row-level security, so a sync stops if that person loses their role.
 * Everyone in the company reads the row for the health line; owners connect, change settings and disconnect.
 */
export const connections = pgTable(
  "connections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    adapterId: text("adapter_id").notNull(),
    /** The account as the system names it, such as the OpenAI organization's name. */
    label: text("label").notNull(),
    /** The last four characters of the key, to tell keys apart. */
    keyHint: text("key_hint"),
    /** Adapter settings: the tool name facts are saved under, and which team each project belongs to. */
    settings: jsonb("settings").notNull().default(sql`'{}'::jsonb`),
    /** What the system offered when it was connected, such as its projects. */
    discovered: jsonb("discovered").notNull().default(sql`'{}'::jsonb`),
    /** active, or failing after three syncs in a row failed. */
    status: text("status").notNull().default("active"),
    connectedBy: uuid("connected_by").notNull(),
    connectedByEmail: text("connected_by_email"),
    /** app, or link: finished by someone an invite link was sent to. */
    connectedVia: text("connected_via").notNull().default("app"),
    connectedAt: timestamp("connected_at", { withTimezone: true }).notNull().defaultNow(),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }),
    lastError: text("last_error"),
    failures: integer("failures").notNull().default(0),
    nextSyncAt: timestamp("next_sync_at", { withTimezone: true }).notNull().defaultNow(),
    /** The Monday of the last week a sync covered. The next sync starts a week before it. */
    syncedThrough: date("synced_through"),
    disconnectedAt: timestamp("disconnected_at", { withTimezone: true }),
    disconnectedByEmail: text("disconnected_by_email"),
  },
  (table) => [
    index("connections_company_idx").on(table.companyId),
    uniqueIndex("connections_one_live").on(table.companyId, table.adapterId).where(sql`${table.disconnectedAt} is null`),
    check("connections_status_check", sql`${table.status} in ('active', 'failing')`),
    check("connections_via_check", sql`${table.connectedVia} in ('app', 'link')`),
    pgPolicy("connections_read", { for: "select", to: [anonRole, authenticatedRole], using: visibleCompany(table.companyId) }),
    pgPolicy("connections_owner_insert", {
      for: "insert",
      to: authenticatedRole,
      withCheck: sql`${writableCompany(table.companyId, OWNERS)} and ${table.connectedBy} = ${uid} and ${table.disconnectedAt} is null`,
    }),
    pgPolicy("connections_owner_update", {
      for: "update",
      to: authenticatedRole,
      using: writableCompany(table.companyId, OWNERS),
      withCheck: writableCompany(table.companyId, OWNERS),
    }),
  ],
).enableRLS()

/**
 * A connection's key or tokens, encrypted in the app (AES-256-GCM) with a key kept outside the database.
 * No policy and no grant: only the server's admin connection reads or writes it. Disconnecting deletes the row.
 */
export const connectionSecrets = pgTable("connection_secrets", {
  connectionId: uuid("connection_id")
    .primaryKey()
    .references(() => connections.id, { onDelete: "cascade" }),
  companyId: uuid("company_id")
    .notNull()
    .references(() => companies.id, { onDelete: "cascade" }),
  ciphertext: text("ciphertext").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}).enableRLS()

/**
 * A single-use link for someone outside HarrierStone, such as the company's IT admin, to connect one system.
 * Only the SHA-256 hash of the link's secret is stored. The connection runs as the person who made the link.
 */
export const connectionInvites = pgTable(
  "connection_invites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    adapterId: text("adapter_id").notNull(),
    recipientName: text("recipient_name").notNull(),
    recipientEmail: text("recipient_email").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    createdBy: uuid("created_by").notNull(),
    createdByEmail: text("created_by_email"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    connectionId: uuid("connection_id").references(() => connections.id, { onDelete: "set null" }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (table) => [
    index("connection_invites_company_idx").on(table.companyId),
    pgPolicy("connection_invites_read", { for: "select", to: authenticatedRole, using: writableCompany(table.companyId, STUDY_WRITERS) }),
    pgPolicy("connection_invites_insert", {
      for: "insert",
      to: authenticatedRole,
      withCheck: sql`${writableCompany(table.companyId, STUDY_WRITERS)} and ${table.createdBy} = ${uid} and ${table.usedAt} is null and ${table.revokedAt} is null`,
    }),
    pgPolicy("connection_invites_update", {
      for: "update",
      to: authenticatedRole,
      using: writableCompany(table.companyId, STUDY_WRITERS),
      withCheck: writableCompany(table.companyId, STUDY_WRITERS),
    }),
  ],
).enableRLS()

/** One sync of a connection: when, which weeks, how many values, or the error. Written only by the server's sync runner. */
export const syncRuns = pgTable(
  "sync_runs",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => connections.id, { onDelete: "cascade" }),
    /** schedule, manual (Sync now), connect or settings. */
    trigger: text("trigger").notNull(),
    status: text("status").notNull().default("running"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    weeksFrom: date("weeks_from"),
    weeksTo: date("weeks_to"),
    valuesSaved: integer("values_saved").notNull().default(0),
    error: text("error"),
    notes: jsonb("notes").notNull().default(sql`'[]'::jsonb`),
  },
  (table) => [
    index("sync_runs_connection_idx").on(table.connectionId, table.startedAt),
    check("sync_runs_status_check", sql`${table.status} in ('running', 'saved', 'failed')`),
    check("sync_runs_trigger_check", sql`${table.trigger} in ('schedule', 'manual', 'connect', 'settings')`),
    pgPolicy("sync_runs_read", { for: "select", to: [anonRole, authenticatedRole], using: visibleCompany(table.companyId) }),
  ],
).enableRLS()

/**
 * One uploaded file. The original sits in the private uploads bucket at storage_path, unless it held
 * person-level rows, which are rolled up to teams and not kept. Rolling back sets rolled_back_at; nothing is deleted.
 */
export const uploads = pgTable(
  "uploads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    source: text("source").notNull(),
    fileName: text("file_name").notNull(),
    storagePath: text("storage_path"),
    /** How it arrived: the Data page (app), a file drop (drop), or a connection's sync (sync). */
    via: text("via").notNull().default("app"),
    rowsRead: bigint("rows_read", { mode: "number" }).notNull().default(0),
    factsSaved: bigint("facts_saved", { mode: "number" }).notNull().default(0),
    mapping: jsonb("mapping").notNull().default(sql`'{}'::jsonb`),
    warnings: jsonb("warnings").notNull().default(sql`'[]'::jsonb`),
    /** Source-specific extras, such as the roster this upload replaced. */
    detail: jsonb("detail").notNull().default(sql`'{}'::jsonb`),
    uploadedBy: uuid("uploaded_by"),
    uploadedByEmail: text("uploaded_by_email"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    rolledBackAt: timestamp("rolled_back_at", { withTimezone: true }),
    rolledBackByEmail: text("rolled_back_by_email"),
    /** saved, or failed: a file drop whose checks found errors. A failed upload saves no values. */
    status: text("status").notNull().default("saved"),
    /** Row errors of a failed upload: { row, message }. */
    errors: jsonb("errors").notNull().default(sql`'[]'::jsonb`),
    dropLinkId: uuid("drop_link_id").references(() => dropLinks.id, { onDelete: "set null" }),
    /** The connection whose sync saved it. */
    connectionId: uuid("connection_id").references(() => connections.id, { onDelete: "set null" }),
    /** Set when the daily job deleted the original file after 90 days. The values stay. */
    originalDeletedAt: timestamp("original_deleted_at", { withTimezone: true }),
  },
  (table) => [
    index("uploads_company_idx").on(table.companyId, table.createdAt),
    check("uploads_source_check", sourceCheck(table.source)),
    check("uploads_status_check", sql`${table.status} in ('saved', 'failed')`),
    index("uploads_drop_link_idx").on(table.dropLinkId, table.createdAt),
    pgPolicy("uploads_read", { for: "select", to: [anonRole, authenticatedRole], using: visibleCompany(table.companyId) }),
    pgPolicy("uploads_insert", {
      for: "insert",
      to: authenticatedRole,
      withCheck: sql`${writableCompany(table.companyId, DATA_WRITERS)} and ${table.uploadedBy} = ${uid} and ${table.rolledBackAt} is null`,
    }),
    pgPolicy("uploads_update", {
      for: "update",
      to: authenticatedRole,
      using: writableCompany(table.companyId, DATA_WRITERS),
      withCheck: writableCompany(table.companyId, DATA_WRITERS),
    }),
  ],
).enableRLS()

/** The column mapping a company last used for a source, so the next file of the same export maps itself. */
export const sourceMappings = pgTable(
  "source_mappings",
  {
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    source: text("source").notNull(),
    mapping: jsonb("mapping").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.companyId, table.source] }),
    check("source_mappings_source_check", sourceCheck(table.source)),
    pgPolicy("source_mappings_read", { for: "select", to: [anonRole, authenticatedRole], using: visibleCompany(table.companyId) }),
    pgPolicy("source_mappings_insert", { for: "insert", to: authenticatedRole, withCheck: writableCompany(table.companyId, DATA_WRITERS) }),
    pgPolicy("source_mappings_update", {
      for: "update",
      to: authenticatedRole,
      using: writableCompany(table.companyId, DATA_WRITERS),
      withCheck: writableCompany(table.companyId, DATA_WRITERS),
    }),
  ],
).enableRLS()

/**
 * Every measurement in one shape: company, week, team, metric, value, source.
 * Team totals only; nothing below the team is stored. When two uploads hold the same week, team, metric and tool,
 * the newer one that is not rolled back wins (see current_facts in the migrations).
 * Team is '' for company-wide rows, and tool is '' when the row is not about one tool.
 */
export const weeklyFacts = pgTable(
  "weekly_facts",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    uploadId: uuid("upload_id")
      .notNull()
      .references(() => uploads.id, { onDelete: "cascade" }),
    week: date("week").notNull(),
    team: text("team").notNull(),
    metric: text("metric").notNull(),
    tool: text("tool").notNull().default(""),
    value: numeric("value", { mode: "number" }).notNull(),
    n: bigint("n", { mode: "number" }),
    source: text("source").notNull(),
  },
  (table) => [
    index("weekly_facts_company_week_idx").on(table.companyId, table.week),
    index("weekly_facts_upload_idx").on(table.uploadId),
    check("weekly_facts_source_check", sourceCheck(table.source)),
    check("weekly_facts_monday", sql`extract(isodow from ${table.week}) = 1`),
    pgPolicy("weekly_facts_read", { for: "select", to: [anonRole, authenticatedRole], using: visibleCompany(table.companyId) }),
    pgPolicy("weekly_facts_insert", { for: "insert", to: authenticatedRole, withCheck: writableCompany(table.companyId, DATA_WRITERS) }),
  ],
).enableRLS()

/**
 * What a study's reading was, and when. A row is added only when the published result or the method version changes,
 * so the rows are the study's history. Members can read them. Only the server's admin connection adds them, and
 * the migration takes every other right away.
 */
export const studyReadings = pgTable(
  "study_readings",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    studyId: text("study_id")
      .notNull()
      .references(() => studies.id, { onDelete: "cascade" }),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
    methodVersion: text("method_version").notNull(),
    reading: text("reading").notNull(),
    /** Where the chain broke, or null when there is no reading to explain. */
    chainReason: text("chain_reason"),
    /** False while the planned weeks were still coming in. */
    final: boolean("final").notNull(),
    metric: text("metric"),
    unit: text("unit"),
    change: doublePrecision("change"),
    rangeLow: doublePrecision("range_low"),
    rangeHigh: doublePrecision("range_high"),
    bar: doublePrecision("bar"),
    weeksBefore: integer("weeks_before").notNull(),
    weeksAfter: integer("weeks_after").notNull(),
    /** SHA-256 of the data and settings the result was worked out from. */
    inputHash: text("input_hash").notNull(),
  },
  (table) => [
    index("study_readings_study_idx").on(table.studyId, table.recordedAt),
    check("study_readings_reading_check", sql`${table.reading} in ('cleared_bar', 'below_bar', 'cant_tell', 'not_fairly_tested')`),
    pgPolicy("study_readings_read", { for: "select", to: authenticatedRole, using: visibleCompany(table.companyId) }),
  ],
).enableRLS()

/*
 * Stage 6a: email check-ins. No policy and no grant on any of these: only the server's admin connection
 * reads or writes them, after the app has checked the member's role. Email addresses are sealed with the
 * connector key, and answers carry a group, never a person.
 */

/** One person on a study's check-in list. Deleted 30 days after the study's last wave closes. */
export const checkinRecipients = pgTable(
  "checkin_recipients",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    studyId: text("study_id")
      .notNull()
      .references(() => studies.id, { onDelete: "cascade" }),
    teamId: text("team_id").notNull(),
    /** The address, sealed. */
    emailSealed: text("email_sealed").notNull(),
    /** A keyed hash of the address, to keep one row per person and to honor a stop request on a new list. */
    emailHash: text("email_hash").notNull(),
    addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
    /** Who uploaded the list. Scheduled waves are recorded as sent by them. */
    addedBy: uuid("added_by").notNull(),
    addedByEmail: text("added_by_email"),
    optedOutAt: timestamp("opted_out_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("checkin_recipients_one_person").on(table.studyId, table.emailHash),
    index("checkin_recipients_company_idx").on(table.companyId),
  ],
).enableRLS()

/** One send of a study's check-in: the baseline, an optional mid-point, or the follow-up. */
export const checkinWaves = pgTable(
  "checkin_waves",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    studyId: text("study_id")
      .notNull()
      .references(() => studies.id, { onDelete: "cascade" }),
    slot: text("slot").notNull(),
    kind: text("kind").notNull(),
    /** Monday of the send week. Results are filed under it. */
    week: date("week").notNull(),
    tool: text("tool").notNull().default(""),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
    closesAt: timestamp("closes_at", { withTimezone: true }).notNull(),
    remindOn: date("remind_on"),
    remindedAt: timestamp("reminded_at", { withTimezone: true }),
    /** Set when the closed wave's group totals are saved as facts. */
    resultsSavedAt: timestamp("results_saved_at", { withTimezone: true }),
    uploadId: uuid("upload_id").references(() => uploads.id, { onDelete: "set null" }),
    sentBy: uuid("sent_by").notNull(),
    sentByEmail: text("sent_by_email"),
  },
  (table) => [
    uniqueIndex("checkin_waves_one_slot").on(table.studyId, table.slot),
    index("checkin_waves_company_idx").on(table.companyId),
    check("checkin_waves_slot_check", sql`${table.slot} in ('baseline', 'mid', 'final')`),
    check("checkin_waves_kind_check", sql`${table.kind} in ('baseline', 'followup')`),
  ],
).enableRLS()

/**
 * One person's link for one wave. Only the hash of the link's secret is stored. It records that a reply came
 * in, on which day, so reminders skip that person; the answers themselves are stored apart, with no link back.
 */
export const checkinInvites = pgTable(
  "checkin_invites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    waveId: uuid("wave_id")
      .notNull()
      .references(() => checkinWaves.id, { onDelete: "cascade" }),
    recipientId: uuid("recipient_id").references(() => checkinRecipients.id, { onDelete: "set null" }),
    teamId: text("team_id").notNull(),
    arm: text("arm").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    /** The link's secret, sealed, so a reminder can send the same link. Deleted with the wave's recipients. */
    tokenSealed: text("token_sealed"),
    emailedAt: timestamp("emailed_at", { withTimezone: true }),
    answeredOn: date("answered_on"),
  },
  (table) => [
    index("checkin_invites_wave_idx").on(table.waveId),
    check("checkin_invites_arm_check", sql`${table.arm} in ('treatment', 'control')`),
  ],
).enableRLS()

/** One answer to one question. A random ID and no time, so answers can't be lined up with the reply order. */
export const checkinAnswers = pgTable(
  "checkin_answers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    waveId: uuid("wave_id")
      .notNull()
      .references(() => checkinWaves.id, { onDelete: "cascade" }),
    teamId: text("team_id").notNull(),
    arm: text("arm").notNull(),
    question: integer("question").notNull(),
    value: integer("value").notNull(),
  },
  (table) => [
    index("checkin_answers_wave_idx").on(table.waveId),
    check("checkin_answers_question_check", sql`${table.question} between 1 and 8`),
    check("checkin_answers_value_check", sql`${table.value} between 1 and 5`),
  ],
).enableRLS()
