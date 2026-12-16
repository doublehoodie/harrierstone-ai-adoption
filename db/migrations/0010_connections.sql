CREATE TABLE "connection_invites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"adapter_id" text NOT NULL,
	"recipient_name" text NOT NULL,
	"recipient_email" text NOT NULL,
	"token_hash" text NOT NULL,
	"created_by" uuid NOT NULL,
	"created_by_email" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"connection_id" uuid,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "connection_invites_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "connection_invites" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "connection_secrets" (
	"connection_id" uuid PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"ciphertext" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "connection_secrets" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "connections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"adapter_id" text NOT NULL,
	"label" text NOT NULL,
	"key_hint" text,
	"settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"discovered" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"connected_by" uuid NOT NULL,
	"connected_by_email" text,
	"connected_via" text DEFAULT 'app' NOT NULL,
	"connected_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_synced_at" timestamp with time zone,
	"last_attempt_at" timestamp with time zone,
	"last_error" text,
	"failures" integer DEFAULT 0 NOT NULL,
	"next_sync_at" timestamp with time zone DEFAULT now() NOT NULL,
	"synced_through" date,
	"disconnected_at" timestamp with time zone,
	"disconnected_by_email" text,
	CONSTRAINT "connections_status_check" CHECK ("connections"."status" in ('active', 'failing')),
	CONSTRAINT "connections_via_check" CHECK ("connections"."connected_via" in ('app', 'link'))
);
--> statement-breakpoint
ALTER TABLE "connections" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "sync_runs" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"connection_id" uuid NOT NULL,
	"trigger" text NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"weeks_from" date,
	"weeks_to" date,
	"values_saved" integer DEFAULT 0 NOT NULL,
	"error" text,
	"notes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	CONSTRAINT "sync_runs_status_check" CHECK ("sync_runs"."status" in ('running', 'saved', 'failed')),
	CONSTRAINT "sync_runs_trigger_check" CHECK ("sync_runs"."trigger" in ('schedule', 'manual', 'connect', 'settings'))
);
--> statement-breakpoint
ALTER TABLE "sync_runs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "uploads" ADD COLUMN "connection_id" uuid;--> statement-breakpoint
ALTER TABLE "connection_invites" ADD CONSTRAINT "connection_invites_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connection_invites" ADD CONSTRAINT "connection_invites_connection_id_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connections"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connection_secrets" ADD CONSTRAINT "connection_secrets_connection_id_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connection_secrets" ADD CONSTRAINT "connection_secrets_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connections" ADD CONSTRAINT "connections_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_runs" ADD CONSTRAINT "sync_runs_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_runs" ADD CONSTRAINT "sync_runs_connection_id_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "connection_invites_company_idx" ON "connection_invites" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "connections_company_idx" ON "connections" USING btree ("company_id");--> statement-breakpoint
CREATE UNIQUE INDEX "connections_one_live" ON "connections" USING btree ("company_id","adapter_id") WHERE "connections"."disconnected_at" is null;--> statement-breakpoint
CREATE INDEX "sync_runs_connection_idx" ON "sync_runs" USING btree ("connection_id","started_at");--> statement-breakpoint
ALTER TABLE "uploads" ADD CONSTRAINT "uploads_connection_id_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connections"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "connection_invites_read" ON "connection_invites" AS PERMISSIVE FOR SELECT TO "authenticated" USING (exists (
  select 1 from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = "connection_invites"."company_id" and m.user_id = (select auth.uid()) and not c.is_sample
    and m.role in ('owner', 'study_lead')
));--> statement-breakpoint
CREATE POLICY "connection_invites_insert" ON "connection_invites" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (exists (
  select 1 from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = "connection_invites"."company_id" and m.user_id = (select auth.uid()) and not c.is_sample
    and m.role in ('owner', 'study_lead')
) and "connection_invites"."created_by" = (select auth.uid()) and "connection_invites"."used_at" is null and "connection_invites"."revoked_at" is null);--> statement-breakpoint
CREATE POLICY "connection_invites_update" ON "connection_invites" AS PERMISSIVE FOR UPDATE TO "authenticated" USING (exists (
  select 1 from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = "connection_invites"."company_id" and m.user_id = (select auth.uid()) and not c.is_sample
    and m.role in ('owner', 'study_lead')
)) WITH CHECK (exists (
  select 1 from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = "connection_invites"."company_id" and m.user_id = (select auth.uid()) and not c.is_sample
    and m.role in ('owner', 'study_lead')
));--> statement-breakpoint
CREATE POLICY "connections_read" ON "connections" AS PERMISSIVE FOR SELECT TO "anon", "authenticated" USING ("connections"."company_id" in (select c.id from public.companies c));--> statement-breakpoint
CREATE POLICY "connections_owner_insert" ON "connections" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (exists (
  select 1 from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = "connections"."company_id" and m.user_id = (select auth.uid()) and not c.is_sample
    and m.role in ('owner')
) and "connections"."connected_by" = (select auth.uid()) and "connections"."disconnected_at" is null);--> statement-breakpoint
CREATE POLICY "connections_owner_update" ON "connections" AS PERMISSIVE FOR UPDATE TO "authenticated" USING (exists (
  select 1 from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = "connections"."company_id" and m.user_id = (select auth.uid()) and not c.is_sample
    and m.role in ('owner')
)) WITH CHECK (exists (
  select 1 from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = "connections"."company_id" and m.user_id = (select auth.uid()) and not c.is_sample
    and m.role in ('owner')
));--> statement-breakpoint
CREATE POLICY "sync_runs_read" ON "sync_runs" AS PERMISSIVE FOR SELECT TO "anon", "authenticated" USING ("sync_runs"."company_id" in (select c.id from public.companies c));