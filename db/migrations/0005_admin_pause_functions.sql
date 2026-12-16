-- Admin war room: staff-only accounts, and paused companies.

-- No request may read or write a company's commercial record. Row-level security is on with no policies as well.
REVOKE ALL ON public.company_accounts FROM anon, authenticated;--> statement-breakpoint
-- Requests may only ever rename a company: never pause or unpause it, never flip is_sample.
REVOKE UPDATE ON public.companies FROM anon, authenticated;--> statement-breakpoint
GRANT UPDATE (name) ON public.companies TO authenticated;--> statement-breakpoint

-- A paused company has no roles in it, so every function that checks company_role refuses:
-- team changes, invitations, the audit log, deleting the company.
CREATE OR REPLACE FUNCTION public.company_role(p_company uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  select m.role from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = p_company and m.user_id = (select auth.uid()) and not c.is_sample and c.access_paused_at is null
$$;--> statement-breakpoint

-- Accepting an invitation to a paused company is refused too.
CREATE OR REPLACE FUNCTION public.accept_invitation(p_token_hash text) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
declare
  invite public.invitations%rowtype;
  me uuid := (select auth.uid());
  my_email text := public.current_email();
begin
  if me is null then
    raise exception 'Sign in to accept this invitation.' using errcode = '42501';
  end if;
  select * into invite from public.invitations i where i.token_hash = p_token_hash for update;
  if not found or invite.revoked_at is not null or invite.expires_at <= now() then
    raise exception 'This invitation is no longer valid. Ask for a new one.' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.companies c where c.id = invite.company_id and c.access_paused_at is not null) then
    raise exception 'This company''s access to HarrierStone is paused. Ask HarrierStone to restore it.' using errcode = '42501';
  end if;
  if invite.email <> my_email then
    raise exception 'This invitation was sent to a different email address.' using errcode = '42501';
  end if;
  if invite.accepted_at is not null then
    if invite.accepted_by = me then
      return invite.company_id;
    end if;
    raise exception 'This invitation has already been used.' using errcode = 'P0002';
  end if;
  insert into public.memberships (company_id, user_id, role)
  values (invite.company_id, me, invite.role)
  on conflict (company_id, user_id) do update set role = excluded.role;
  update public.invitations set accepted_at = now(), accepted_by = me where id = invite.id;
  insert into public.audit_log (company_id, actor_id, actor_email, action, target, detail)
  values (invite.company_id, me, my_email, 'invite.accepted', my_email, jsonb_build_object('role', invite.role));
  return invite.company_id;
end
$$;--> statement-breakpoint

-- Sign-ins are recorded only in companies the member can use.
CREATE OR REPLACE FUNCTION public.record_sign_in(p_method text) RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
  insert into public.audit_log (company_id, actor_id, actor_email, action, target, detail)
  select m.company_id, m.user_id, public.current_email(), 'auth.sign_in', null, jsonb_build_object('method', left(p_method, 32))
  from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.user_id = (select auth.uid()) and not c.is_sample and c.access_paused_at is null
$$;--> statement-breakpoint

-- The names of the caller's companies that are paused, so the app can say why they are missing.
CREATE FUNCTION public.my_paused_companies() RETURNS TABLE (name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  select c.name from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.user_id = (select auth.uid()) and c.access_paused_at is not null
  order by c.name
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.my_paused_companies() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.my_paused_companies() TO authenticated;
