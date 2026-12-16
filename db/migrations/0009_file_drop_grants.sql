-- Stage 3b: owners see and manage their company's drop links, but never the stored hash of a link's secret.
-- Receiving a file looks the link up through the admin connection, then saves as the link's maker.
GRANT SELECT (id, company_id, source, label, created_by, created_by_email, created_at, last_used_at, revoked_at, revoked_by_email) ON public.drop_links TO authenticated;--> statement-breakpoint
GRANT INSERT ON public.drop_links TO authenticated;--> statement-breakpoint
GRANT UPDATE (revoked_at, revoked_by_email) ON public.drop_links TO authenticated;--> statement-breakpoint

-- Revoking a link is final.
CREATE OR REPLACE FUNCTION public.keep_revoked() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
begin
  if old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at then
    raise exception 'This drop link is already revoked.' using errcode = '42501';
  end if;
  return new;
end;
$$;--> statement-breakpoint
CREATE TRIGGER drop_links_keep_revoked BEFORE UPDATE ON public.drop_links
  FOR EACH ROW EXECUTE FUNCTION public.keep_revoked();--> statement-breakpoint

-- A fact belongs to a saved upload, never a failed one.
CREATE OR REPLACE FUNCTION public.fact_matches_upload() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
begin
  if not exists (
    select 1 from public.uploads u
    where u.id = new.upload_id and u.company_id = new.company_id and u.source = new.source
      and u.rolled_back_at is null and u.status = 'saved'
  ) then
    raise exception 'A fact must belong to an open upload of the same company and source.' using errcode = '42501';
  end if;
  return new;
end;
$$;
