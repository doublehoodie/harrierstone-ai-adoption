CREATE TABLE "checkin_answers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"wave_id" uuid NOT NULL,
	"team_id" text NOT NULL,
	"arm" text NOT NULL,
	"question" integer NOT NULL,
	"value" integer NOT NULL,
	CONSTRAINT "checkin_answers_question_check" CHECK ("checkin_answers"."question" between 1 and 8),
	CONSTRAINT "checkin_answers_value_check" CHECK ("checkin_answers"."value" between 1 and 5)
);
--> statement-breakpoint
ALTER TABLE "checkin_answers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "checkin_invites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"wave_id" uuid NOT NULL,
	"recipient_id" uuid,
	"team_id" text NOT NULL,
	"arm" text NOT NULL,
	"token_hash" text NOT NULL,
	"token_sealed" text,
	"emailed_at" timestamp with time zone,
	"answered_on" date,
	CONSTRAINT "checkin_invites_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "checkin_invites_arm_check" CHECK ("checkin_invites"."arm" in ('treatment', 'control'))
);
--> statement-breakpoint
ALTER TABLE "checkin_invites" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "checkin_recipients" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"study_id" text NOT NULL,
	"team_id" text NOT NULL,
	"email_sealed" text NOT NULL,
	"email_hash" text NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	"added_by" uuid NOT NULL,
	"added_by_email" text,
	"opted_out_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "checkin_recipients" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "checkin_waves" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"study_id" text NOT NULL,
	"slot" text NOT NULL,
	"kind" text NOT NULL,
	"week" date NOT NULL,
	"tool" text DEFAULT '' NOT NULL,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closes_at" timestamp with time zone NOT NULL,
	"remind_on" date,
	"reminded_at" timestamp with time zone,
	"results_saved_at" timestamp with time zone,
	"upload_id" uuid,
	"sent_by" uuid NOT NULL,
	"sent_by_email" text,
	CONSTRAINT "checkin_waves_slot_check" CHECK ("checkin_waves"."slot" in ('baseline', 'mid', 'final')),
	CONSTRAINT "checkin_waves_kind_check" CHECK ("checkin_waves"."kind" in ('baseline', 'followup'))
);
--> statement-breakpoint
ALTER TABLE "checkin_waves" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "checkin_answers" ADD CONSTRAINT "checkin_answers_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkin_answers" ADD CONSTRAINT "checkin_answers_wave_id_checkin_waves_id_fk" FOREIGN KEY ("wave_id") REFERENCES "public"."checkin_waves"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkin_invites" ADD CONSTRAINT "checkin_invites_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkin_invites" ADD CONSTRAINT "checkin_invites_wave_id_checkin_waves_id_fk" FOREIGN KEY ("wave_id") REFERENCES "public"."checkin_waves"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkin_invites" ADD CONSTRAINT "checkin_invites_recipient_id_checkin_recipients_id_fk" FOREIGN KEY ("recipient_id") REFERENCES "public"."checkin_recipients"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkin_recipients" ADD CONSTRAINT "checkin_recipients_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkin_recipients" ADD CONSTRAINT "checkin_recipients_study_id_studies_id_fk" FOREIGN KEY ("study_id") REFERENCES "public"."studies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkin_waves" ADD CONSTRAINT "checkin_waves_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkin_waves" ADD CONSTRAINT "checkin_waves_study_id_studies_id_fk" FOREIGN KEY ("study_id") REFERENCES "public"."studies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkin_waves" ADD CONSTRAINT "checkin_waves_upload_id_uploads_id_fk" FOREIGN KEY ("upload_id") REFERENCES "public"."uploads"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "checkin_answers_wave_idx" ON "checkin_answers" USING btree ("wave_id");--> statement-breakpoint
CREATE INDEX "checkin_invites_wave_idx" ON "checkin_invites" USING btree ("wave_id");--> statement-breakpoint
CREATE UNIQUE INDEX "checkin_recipients_one_person" ON "checkin_recipients" USING btree ("study_id","email_hash");--> statement-breakpoint
CREATE INDEX "checkin_recipients_company_idx" ON "checkin_recipients" USING btree ("company_id");--> statement-breakpoint
CREATE UNIQUE INDEX "checkin_waves_one_slot" ON "checkin_waves" USING btree ("study_id","slot");--> statement-breakpoint
CREATE INDEX "checkin_waves_company_idx" ON "checkin_waves" USING btree ("company_id");