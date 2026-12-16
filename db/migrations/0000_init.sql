CREATE TABLE "assistant_usage" (
	"company_id" uuid NOT NULL,
	"actor" text NOT NULL,
	"tokens" bigint DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "assistant_usage_company_id_actor_pk" PRIMARY KEY("company_id","actor")
);
--> statement-breakpoint
ALTER TABLE "assistant_usage" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "companies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"is_sample" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "companies" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "memberships" (
	"company_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "memberships_company_id_user_id_pk" PRIMARY KEY("company_id","user_id"),
	CONSTRAINT "memberships_role_check" CHECK ("memberships"."role" in ('owner', 'study_lead', 'finance_approver', 'viewer'))
);
--> statement-breakpoint
ALTER TABLE "memberships" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "studies" (
	"id" text PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"name" text NOT NULL,
	"tool" text NOT NULL,
	"doc" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "studies" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "workspaces" (
	"company_id" uuid PRIMARY KEY NOT NULL,
	"settings" jsonb NOT NULL,
	"calendar_token" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspaces_calendar_token_unique" UNIQUE("calendar_token")
);
--> statement-breakpoint
ALTER TABLE "workspaces" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "assistant_usage" ADD CONSTRAINT "assistant_usage_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "studies" ADD CONSTRAINT "studies_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "memberships_user_idx" ON "memberships" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "studies_company_idx" ON "studies" USING btree ("company_id");--> statement-breakpoint
CREATE POLICY "companies_read" ON "companies" AS PERMISSIVE FOR SELECT TO "anon", "authenticated" USING ("companies"."is_sample" or exists (
        select 1 from public.memberships m where m.company_id = "companies"."id" and m.user_id = (select auth.uid())
      ));--> statement-breakpoint
CREATE POLICY "memberships_read_own" ON "memberships" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("memberships"."user_id" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "studies_read" ON "studies" AS PERMISSIVE FOR SELECT TO "anon", "authenticated" USING ("studies"."company_id" in (select c.id from public.companies c));--> statement-breakpoint
CREATE POLICY "studies_insert" ON "studies" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (exists (
  select 1 from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = "studies"."company_id" and m.user_id = (select auth.uid()) and not c.is_sample
));--> statement-breakpoint
CREATE POLICY "studies_update" ON "studies" AS PERMISSIVE FOR UPDATE TO "authenticated" USING (exists (
  select 1 from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = "studies"."company_id" and m.user_id = (select auth.uid()) and not c.is_sample
)) WITH CHECK (exists (
  select 1 from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = "studies"."company_id" and m.user_id = (select auth.uid()) and not c.is_sample
));--> statement-breakpoint
CREATE POLICY "studies_delete" ON "studies" AS PERMISSIVE FOR DELETE TO "authenticated" USING (exists (
  select 1 from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = "studies"."company_id" and m.user_id = (select auth.uid()) and not c.is_sample
));--> statement-breakpoint
CREATE POLICY "workspaces_read" ON "workspaces" AS PERMISSIVE FOR SELECT TO "anon", "authenticated" USING ("workspaces"."company_id" in (select c.id from public.companies c));--> statement-breakpoint
CREATE POLICY "workspaces_insert" ON "workspaces" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (exists (
  select 1 from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = "workspaces"."company_id" and m.user_id = (select auth.uid()) and not c.is_sample
));--> statement-breakpoint
CREATE POLICY "workspaces_update" ON "workspaces" AS PERMISSIVE FOR UPDATE TO "authenticated" USING (exists (
  select 1 from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = "workspaces"."company_id" and m.user_id = (select auth.uid()) and not c.is_sample
)) WITH CHECK (exists (
  select 1 from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = "workspaces"."company_id" and m.user_id = (select auth.uid()) and not c.is_sample
));