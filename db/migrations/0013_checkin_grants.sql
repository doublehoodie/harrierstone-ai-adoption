-- Stage 6a. Supabase grants every new table in public to anon and authenticated by default. The check-in tables
-- hold email addresses and answers, so no request role gets anything: only the server's admin connection reads
-- or writes them, after the app has checked the member's role.
REVOKE ALL ON public.checkin_recipients, public.checkin_waves, public.checkin_invites, public.checkin_answers FROM anon, authenticated;--> statement-breakpoint

-- A closed check-in wave saves its group totals as an upload, like a sync does.
ALTER TABLE public.uploads DROP CONSTRAINT uploads_via_check;--> statement-breakpoint
ALTER TABLE public.uploads ADD CONSTRAINT uploads_via_check CHECK (via in ('app', 'drop', 'sync', 'checkin'));--> statement-breakpoint

-- A link answers once: answered_on is set once and never cleared.
CREATE OR REPLACE FUNCTION public.keep_checkin_answered() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
begin
  if old.answered_on is not null and new.answered_on is distinct from old.answered_on then
    raise exception 'This check-in link is already used.' using errcode = '42501';
  end if;
  return new;
end;
$$;--> statement-breakpoint
CREATE TRIGGER checkin_invites_keep_answered BEFORE UPDATE ON public.checkin_invites
  FOR EACH ROW EXECUTE FUNCTION public.keep_checkin_answered();
