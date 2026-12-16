CREATE TABLE "company_accounts" (
	"company_id" uuid PRIMARY KEY NOT NULL,
	"plan" text DEFAULT 'trial' NOT NULL,
	"contract_start" date,
	"contract_end" date,
	"annual_value" numeric(12, 2),
	"invoice_ref" text,
	"notes" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by_email" text,
	CONSTRAINT "company_accounts_plan_check" CHECK ("company_accounts"."plan" in ('trial', 'pilot', 'paid', 'ended'))
);
--> statement-breakpoint
ALTER TABLE "company_accounts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "access_paused_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "company_accounts" ADD CONSTRAINT "company_accounts_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER POLICY "companies_read" ON "companies" TO anon,authenticated USING ("companies"."is_sample" or ("companies"."access_paused_at" is null and exists (
        select 1 from public.memberships m where m.company_id = "companies"."id" and m.user_id = (select auth.uid())
      )));