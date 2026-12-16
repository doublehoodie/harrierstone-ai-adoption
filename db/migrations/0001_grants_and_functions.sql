-- Table access for the request roles. Row-level security (0000_init) then decides which rows.
-- New tables are not granted automatically on this project, so every grant is listed here.
GRANT USAGE ON SCHEMA public TO anon, authenticated;--> statement-breakpoint
GRANT SELECT ON public.companies, public.workspaces, public.studies TO anon, authenticated;--> statement-breakpoint
-- Visitors need SELECT so the companies policy can check membership. RLS still gives them no rows:
-- the only memberships policy matches the signed-in user's own rows.
GRANT SELECT ON public.memberships TO anon, authenticated;--> statement-breakpoint
GRANT INSERT, UPDATE ON public.workspaces TO authenticated;--> statement-breakpoint
GRANT INSERT, UPDATE, DELETE ON public.studies TO authenticated;--> statement-breakpoint

-- True when the current request may read the company: it is the sample, or the user is a member.
CREATE FUNCTION public.can_read_company(p_company uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  select exists (
    select 1 from public.companies c
    where c.id = p_company
      and (c.is_sample or exists (
        select 1 from public.memberships m where m.company_id = c.id and m.user_id = (select auth.uid())
      ))
  )
$$;--> statement-breakpoint

-- The private calendar feed has no session, so it finds its workspace by token here and nowhere else.
CREATE FUNCTION public.calendar_workspace(p_token text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  select w.settings from public.workspaces w
  where length(p_token) >= 32 and w.calendar_token = p_token
$$;--> statement-breakpoint

-- Assistant tokens spent by one actor in a company the request can read.
CREATE FUNCTION public.assistant_tokens(p_company uuid, p_actor text) RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  select coalesce((
    select u.tokens from public.assistant_usage u
    where u.company_id = p_company and u.actor = p_actor and public.can_read_company(p_company)
  ), 0)
$$;--> statement-breakpoint

-- Adds tokens for one actor and returns the new total. Refused for a company the request cannot read.
CREATE FUNCTION public.add_assistant_tokens(p_company uuid, p_actor text, p_tokens integer) RETURNS bigint
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
declare
  total bigint;
begin
  if not public.can_read_company(p_company) then
    raise exception 'company not readable' using errcode = '42501';
  end if;
  if p_tokens < 0 or p_tokens > 200000 or length(p_actor) = 0 or length(p_actor) > 64 then
    raise exception 'invalid token count or actor' using errcode = '22023';
  end if;
  insert into public.assistant_usage as u (company_id, actor, tokens)
  values (p_company, p_actor, p_tokens)
  on conflict (company_id, actor) do update set tokens = u.tokens + excluded.tokens, updated_at = now()
  returning u.tokens into total;
  return total;
end
$$;--> statement-breakpoint

REVOKE ALL ON FUNCTION public.can_read_company(uuid), public.calendar_workspace(text), public.assistant_tokens(uuid, text), public.add_assistant_tokens(uuid, text, integer) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.can_read_company(uuid), public.calendar_workspace(text), public.assistant_tokens(uuid, text), public.add_assistant_tokens(uuid, text, integer) TO anon, authenticated;
