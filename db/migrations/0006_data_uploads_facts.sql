CREATE TABLE "source_mappings" (
	"company_id" uuid NOT NULL,
	"source" text NOT NULL,
	"mapping" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "source_mappings_company_id_source_pk" PRIMARY KEY("company_id","source"),
	CONSTRAINT "source_mappings_source_check" CHECK ("source_mappings"."source" in ('usage', 'outcomes', 'spend', 'roster', 'checkins'))
);
--> statement-breakpoint
ALTER TABLE "source_mappings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "uploads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"source" text NOT NULL,
	"file_name" text NOT NULL,
	"storage_path" text,
	"via" text DEFAULT 'app' NOT NULL,
	"rows_read" bigint DEFAULT 0 NOT NULL,
	"facts_saved" bigint DEFAULT 0 NOT NULL,
	"mapping" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"warnings" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"detail" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"uploaded_by" uuid,
	"uploaded_by_email" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"rolled_back_at" timestamp with time zone,
	"rolled_back_by_email" text,
	CONSTRAINT "uploads_source_check" CHECK ("uploads"."source" in ('usage', 'outcomes', 'spend', 'roster', 'checkins'))
);
--> statement-breakpoint
ALTER TABLE "uploads" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "weekly_facts" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"upload_id" uuid NOT NULL,
	"week" date NOT NULL,
	"team" text NOT NULL,
	"metric" text NOT NULL,
	"tool" text DEFAULT '' NOT NULL,
	"value" numeric NOT NULL,
	"n" bigint,
	"source" text NOT NULL,
	CONSTRAINT "weekly_facts_source_check" CHECK ("weekly_facts"."source" in ('usage', 'outcomes', 'spend', 'roster', 'checkins')),
	CONSTRAINT "weekly_facts_monday" CHECK (extract(isodow from "weekly_facts"."week") = 1)
);
--> statement-breakpoint
ALTER TABLE "weekly_facts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "source_mappings" ADD CONSTRAINT "source_mappings_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uploads" ADD CONSTRAINT "uploads_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "weekly_facts" ADD CONSTRAINT "weekly_facts_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "weekly_facts" ADD CONSTRAINT "weekly_facts_upload_id_uploads_id_fk" FOREIGN KEY ("upload_id") REFERENCES "public"."uploads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "uploads_company_idx" ON "uploads" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "weekly_facts_company_week_idx" ON "weekly_facts" USING btree ("company_id","week");--> statement-breakpoint
CREATE INDEX "weekly_facts_upload_idx" ON "weekly_facts" USING btree ("upload_id");--> statement-breakpoint
CREATE POLICY "source_mappings_read" ON "source_mappings" AS PERMISSIVE FOR SELECT TO "anon", "authenticated" USING ("source_mappings"."company_id" in (select c.id from public.companies c));--> statement-breakpoint
CREATE POLICY "source_mappings_insert" ON "source_mappings" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (exists (
  select 1 from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = "source_mappings"."company_id" and m.user_id = (select auth.uid()) and not c.is_sample
    and m.role in ('owner', 'study_lead', 'finance_approver')
));--> statement-breakpoint
CREATE POLICY "source_mappings_update" ON "source_mappings" AS PERMISSIVE FOR UPDATE TO "authenticated" USING (exists (
  select 1 from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = "source_mappings"."company_id" and m.user_id = (select auth.uid()) and not c.is_sample
    and m.role in ('owner', 'study_lead', 'finance_approver')
)) WITH CHECK (exists (
  select 1 from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = "source_mappings"."company_id" and m.user_id = (select auth.uid()) and not c.is_sample
    and m.role in ('owner', 'study_lead', 'finance_approver')
));--> statement-breakpoint
CREATE POLICY "uploads_read" ON "uploads" AS PERMISSIVE FOR SELECT TO "anon", "authenticated" USING ("uploads"."company_id" in (select c.id from public.companies c));--> statement-breakpoint
CREATE POLICY "uploads_insert" ON "uploads" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (exists (
  select 1 from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = "uploads"."company_id" and m.user_id = (select auth.uid()) and not c.is_sample
    and m.role in ('owner', 'study_lead', 'finance_approver')
) and "uploads"."uploaded_by" = (select auth.uid()) and "uploads"."rolled_back_at" is null);--> statement-breakpoint
CREATE POLICY "uploads_update" ON "uploads" AS PERMISSIVE FOR UPDATE TO "authenticated" USING (exists (
  select 1 from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = "uploads"."company_id" and m.user_id = (select auth.uid()) and not c.is_sample
    and m.role in ('owner', 'study_lead', 'finance_approver')
)) WITH CHECK (exists (
  select 1 from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = "uploads"."company_id" and m.user_id = (select auth.uid()) and not c.is_sample
    and m.role in ('owner', 'study_lead', 'finance_approver')
));--> statement-breakpoint
CREATE POLICY "weekly_facts_read" ON "weekly_facts" AS PERMISSIVE FOR SELECT TO "anon", "authenticated" USING ("weekly_facts"."company_id" in (select c.id from public.companies c));--> statement-breakpoint
CREATE POLICY "weekly_facts_insert" ON "weekly_facts" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (exists (
  select 1 from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = "weekly_facts"."company_id" and m.user_id = (select auth.uid()) and not c.is_sample
    and m.role in ('owner', 'study_lead', 'finance_approver')
));