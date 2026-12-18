CREATE TABLE "study_readings" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"company_id" uuid NOT NULL,
	"study_id" text NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"method_version" text NOT NULL,
	"reading" text NOT NULL,
	"chain_reason" text,
	"final" boolean NOT NULL,
	"metric" text,
	"unit" text,
	"change" double precision,
	"range_low" double precision,
	"range_high" double precision,
	"bar" double precision,
	"weeks_before" integer NOT NULL,
	"weeks_after" integer NOT NULL,
	"input_hash" text NOT NULL,
	CONSTRAINT "study_readings_reading_check" CHECK ("study_readings"."reading" in ('cleared_bar', 'below_bar', 'cant_tell', 'not_fairly_tested'))
);
--> statement-breakpoint
ALTER TABLE "study_readings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "study_readings" ADD CONSTRAINT "study_readings_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "study_readings" ADD CONSTRAINT "study_readings_study_id_studies_id_fk" FOREIGN KEY ("study_id") REFERENCES "public"."studies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "study_readings_study_idx" ON "study_readings" USING btree ("study_id","recorded_at");--> statement-breakpoint
CREATE POLICY "study_readings_read" ON "study_readings" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("study_readings"."company_id" in (select c.id from public.companies c));--> statement-breakpoint
-- Supabase grants every new table in public to anon and authenticated by default. Members may read their own
-- company's history; only the server's admin connection adds to it, so a stored reading can't be edited.
REVOKE ALL ON public.study_readings FROM anon, authenticated;--> statement-breakpoint
GRANT SELECT ON public.study_readings TO authenticated;--> statement-breakpoint
REVOKE ALL ON SEQUENCE public.study_readings_id_seq FROM anon, authenticated;
