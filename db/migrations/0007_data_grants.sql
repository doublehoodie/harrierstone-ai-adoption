-- Stage 3: grants for uploads, column mappings and weekly facts. Row-level security (0006) decides which rows.
GRANT SELECT ON public.uploads, public.source_mappings, public.weekly_facts TO anon, authenticated;--> statement-breakpoint
GRANT INSERT ON public.uploads TO authenticated;--> statement-breakpoint
GRANT UPDATE (rolled_back_at, rolled_back_by_email) ON public.uploads TO authenticated;--> statement-breakpoint
GRANT INSERT, UPDATE ON public.source_mappings TO authenticated;--> statement-breakpoint
GRANT INSERT ON public.weekly_facts TO authenticated;--> statement-breakpoint
GRANT USAGE ON SEQUENCE public.weekly_facts_id_seq TO authenticated;--> statement-breakpoint

-- A fact must belong to an upload of the same company and source that has not been rolled back.
CREATE OR REPLACE FUNCTION public.fact_matches_upload() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
begin
  if not exists (
    select 1 from public.uploads u
    where u.id = new.upload_id and u.company_id = new.company_id and u.source = new.source and u.rolled_back_at is null
  ) then
    raise exception 'A fact must belong to an open upload of the same company and source.' using errcode = '42501';
  end if;
  return new;
end;
$$;--> statement-breakpoint
CREATE TRIGGER weekly_facts_match_upload BEFORE INSERT ON public.weekly_facts
  FOR EACH ROW EXECUTE FUNCTION public.fact_matches_upload();--> statement-breakpoint

-- A roll back is final: once set, rolled_back_at cannot be cleared or moved.
CREATE OR REPLACE FUNCTION public.keep_roll_back() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
begin
  if old.rolled_back_at is not null and new.rolled_back_at is distinct from old.rolled_back_at then
    raise exception 'This upload is already rolled back.' using errcode = '42501';
  end if;
  return new;
end;
$$;--> statement-breakpoint
CREATE TRIGGER uploads_keep_roll_back BEFORE UPDATE ON public.uploads
  FOR EACH ROW EXECUTE FUNCTION public.keep_roll_back();
