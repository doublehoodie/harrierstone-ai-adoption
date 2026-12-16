CREATE TABLE "audit_log" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"actor_id" uuid,
	"actor_email" text,
	"action" text NOT NULL,
	"target" text,
	"detail" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "audit_log" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "deleted_companies" (
	"company_id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"deleted_by" uuid,
	"deleted_by_email" text,
	"deleted_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "deleted_companies" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "invitations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"email" text NOT NULL,
	"role" text NOT NULL,
	"token_hash" text NOT NULL,
	"invited_by" uuid,
	"invited_by_email" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_at" timestamp with time zone,
	"accepted_by" uuid,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "invitations_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "invitations_role_check" CHECK ("invitations"."role" in ('owner', 'study_lead', 'finance_approver', 'viewer')),
	CONSTRAINT "invitations_email_lower" CHECK ("invitations"."email" = lower("invitations"."email"))
);
--> statement-breakpoint
ALTER TABLE "invitations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_log_company_at_idx" ON "audit_log" USING btree ("company_id","at");--> statement-breakpoint
CREATE INDEX "invitations_company_idx" ON "invitations" USING btree ("company_id");--> statement-breakpoint
CREATE POLICY "companies_rename" ON "companies" AS PERMISSIVE FOR UPDATE TO "authenticated" USING (not "companies"."is_sample" and exists (
        select 1 from public.memberships m where m.company_id = "companies"."id" and m.user_id = (select auth.uid()) and m.role = 'owner'
      )) WITH CHECK (not "companies"."is_sample" and exists (
        select 1 from public.memberships m where m.company_id = "companies"."id" and m.user_id = (select auth.uid()) and m.role = 'owner'
      ));--> statement-breakpoint
CREATE POLICY "audit_log_owner_read" ON "audit_log" AS PERMISSIVE FOR SELECT TO "authenticated" USING (exists (
  select 1 from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = "audit_log"."company_id" and m.user_id = (select auth.uid()) and not c.is_sample
    and m.role in ('owner')
));--> statement-breakpoint
CREATE POLICY "invitations_owner_read" ON "invitations" AS PERMISSIVE FOR SELECT TO "authenticated" USING (exists (
  select 1 from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = "invitations"."company_id" and m.user_id = (select auth.uid()) and not c.is_sample
    and m.role in ('owner')
));--> statement-breakpoint
CREATE POLICY "invitations_owner_insert" ON "invitations" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (exists (
  select 1 from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = "invitations"."company_id" and m.user_id = (select auth.uid()) and not c.is_sample
    and m.role in ('owner')
) and "invitations"."invited_by" = (select auth.uid()) and "invitations"."accepted_at" is null);--> statement-breakpoint
CREATE POLICY "invitations_owner_update" ON "invitations" AS PERMISSIVE FOR UPDATE TO "authenticated" USING (exists (
  select 1 from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = "invitations"."company_id" and m.user_id = (select auth.uid()) and not c.is_sample
    and m.role in ('owner')
)) WITH CHECK (exists (
  select 1 from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = "invitations"."company_id" and m.user_id = (select auth.uid()) and not c.is_sample
    and m.role in ('owner')
));--> statement-breakpoint
ALTER POLICY "studies_insert" ON "studies" TO authenticated WITH CHECK (exists (
  select 1 from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = "studies"."company_id" and m.user_id = (select auth.uid()) and not c.is_sample
    and m.role in ('owner', 'study_lead')
));--> statement-breakpoint
ALTER POLICY "studies_update" ON "studies" TO authenticated USING (exists (
  select 1 from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = "studies"."company_id" and m.user_id = (select auth.uid()) and not c.is_sample
    and m.role in ('owner', 'study_lead', 'finance_approver')
)) WITH CHECK (exists (
  select 1 from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = "studies"."company_id" and m.user_id = (select auth.uid()) and not c.is_sample
    and m.role in ('owner', 'study_lead', 'finance_approver')
));--> statement-breakpoint
ALTER POLICY "studies_delete" ON "studies" TO authenticated USING (exists (
  select 1 from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = "studies"."company_id" and m.user_id = (select auth.uid()) and not c.is_sample
    and m.role in ('owner', 'study_lead')
));--> statement-breakpoint
ALTER POLICY "workspaces_insert" ON "workspaces" TO authenticated WITH CHECK (exists (
  select 1 from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = "workspaces"."company_id" and m.user_id = (select auth.uid()) and not c.is_sample
    and m.role in ('owner', 'study_lead', 'finance_approver')
));--> statement-breakpoint
ALTER POLICY "workspaces_update" ON "workspaces" TO authenticated USING (exists (
  select 1 from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = "workspaces"."company_id" and m.user_id = (select auth.uid()) and not c.is_sample
    and m.role in ('owner', 'study_lead', 'finance_approver')
)) WITH CHECK (exists (
  select 1 from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = "workspaces"."company_id" and m.user_id = (select auth.uid()) and not c.is_sample
    and m.role in ('owner', 'study_lead', 'finance_approver')
));