CREATE TABLE "drop_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"source" text NOT NULL,
	"label" text NOT NULL,
	"token_hash" text NOT NULL,
	"created_by" uuid NOT NULL,
	"created_by_email" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"revoked_by_email" text,
	CONSTRAINT "drop_links_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "drop_links_source_check" CHECK ("drop_links"."source" in ('usage', 'outcomes', 'spend', 'roster', 'checkins'))
);
--> statement-breakpoint
ALTER TABLE "drop_links" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "uploads" ADD COLUMN "status" text DEFAULT 'saved' NOT NULL;--> statement-breakpoint
ALTER TABLE "uploads" ADD COLUMN "errors" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "uploads" ADD COLUMN "drop_link_id" uuid;--> statement-breakpoint
ALTER TABLE "uploads" ADD COLUMN "original_deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "drop_links" ADD CONSTRAINT "drop_links_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "drop_links_company_idx" ON "drop_links" USING btree ("company_id");--> statement-breakpoint
ALTER TABLE "uploads" ADD CONSTRAINT "uploads_drop_link_id_drop_links_id_fk" FOREIGN KEY ("drop_link_id") REFERENCES "public"."drop_links"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "uploads_drop_link_idx" ON "uploads" USING btree ("drop_link_id","created_at");--> statement-breakpoint
ALTER TABLE "uploads" ADD CONSTRAINT "uploads_status_check" CHECK ("uploads"."status" in ('saved', 'failed'));--> statement-breakpoint
CREATE POLICY "drop_links_owner_read" ON "drop_links" AS PERMISSIVE FOR SELECT TO "authenticated" USING (exists (
  select 1 from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = "drop_links"."company_id" and m.user_id = (select auth.uid()) and not c.is_sample
    and m.role in ('owner')
));--> statement-breakpoint
CREATE POLICY "drop_links_owner_insert" ON "drop_links" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (exists (
  select 1 from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = "drop_links"."company_id" and m.user_id = (select auth.uid()) and not c.is_sample
    and m.role in ('owner')
) and "drop_links"."created_by" = (select auth.uid()) and "drop_links"."revoked_at" is null);--> statement-breakpoint
CREATE POLICY "drop_links_owner_update" ON "drop_links" AS PERMISSIVE FOR UPDATE TO "authenticated" USING (exists (
  select 1 from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = "drop_links"."company_id" and m.user_id = (select auth.uid()) and not c.is_sample
    and m.role in ('owner')
)) WITH CHECK (exists (
  select 1 from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = "drop_links"."company_id" and m.user_id = (select auth.uid()) and not c.is_sample
    and m.role in ('owner')
));