-- Stage 2: roles, invitations and the audit log.
-- Row-level security (0002) decides which rows; these grants decide which columns and operations.

-- Owners rename their company. Only the name: is_sample must never be writable from a request.
GRANT UPDATE (name) ON public.companies TO authenticated;--> statement-breakpoint
-- Owners list and send invitations, and cancel them. Accepting goes through accept_invitation.
GRANT SELECT, INSERT ON public.invitations TO authenticated;--> statement-breakpoint
GRANT UPDATE (revoked_at) ON public.invitations TO authenticated;--> statement-breakpoint
-- Owners read the audit log. Nobody updates or deletes it.
GRANT SELECT ON public.audit_log TO authenticated;--> statement-breakpoint

-- The signed-in user's email, from Supabase Auth.
CREATE FUNCTION public.current_email() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  select lower(u.email) from auth.users u where u.id = (select auth.uid())
$$;--> statement-breakpoint

-- The caller's role in a company, or null. The Sample company never has members.
CREATE FUNCTION public.company_role(p_company uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  select m.role from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = p_company and m.user_id = (select auth.uid()) and not c.is_sample
$$;--> statement-breakpoint

-- A company always keeps at least one owner. There is no upper limit on any role.
-- Skipped when the company itself is being deleted, so the cascade can remove every membership.
CREATE FUNCTION public.keep_an_owner() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
begin
  if old.role <> 'owner' then
    return coalesce(new, old);
  end if;
  if tg_op = 'UPDATE' and new.role = 'owner' then
    return new;
  end if;
  if not exists (select 1 from public.companies c where c.id = old.company_id) then
    return coalesce(new, old);
  end if;
  if not exists (
    select 1 from public.memberships m
    where m.company_id = old.company_id and m.role = 'owner' and m.user_id <> old.user_id
  ) then
    raise exception 'A company needs at least one owner.' using errcode = '23514';
  end if;
  return coalesce(new, old);
end
$$;--> statement-breakpoint

CREATE TRIGGER memberships_keep_an_owner
BEFORE UPDATE OF role OR DELETE ON public.memberships
FOR EACH ROW EXECUTE FUNCTION public.keep_an_owner();--> statement-breakpoint

-- Appends one audit row for a company the caller belongs to. The actor is always the signed-in user.
CREATE FUNCTION public.record_audit(p_company uuid, p_action text, p_target text, p_detail jsonb) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
begin
  if public.company_role(p_company) is null then
    raise exception 'not a member of this company' using errcode = '42501';
  end if;
  if p_action !~ '^[a-z_]+(\.[a-z_]+)+$' or length(p_action) > 64 or length(coalesce(p_target, '')) > 300 then
    raise exception 'invalid audit entry' using errcode = '22023';
  end if;
  insert into public.audit_log (company_id, actor_id, actor_email, action, target, detail)
  values (p_company, (select auth.uid()), public.current_email(), p_action, p_target, coalesce(p_detail, '{}'::jsonb));
end
$$;--> statement-breakpoint

-- One "signed in" row in every company the user belongs to.
CREATE FUNCTION public.record_sign_in(p_method text) RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
  insert into public.audit_log (company_id, actor_id, actor_email, action, target, detail)
  select m.company_id, m.user_id, public.current_email(), 'auth.sign_in', null, jsonb_build_object('method', left(p_method, 32))
  from public.memberships m
  join public.companies c on c.id = m.company_id
  where m.user_id = (select auth.uid()) and not c.is_sample
$$;--> statement-breakpoint

-- Everyone in a company, with their email, for members of that company.
CREATE FUNCTION public.company_members(p_company uuid)
RETURNS TABLE (user_id uuid, email text, role text, joined_at timestamptz, last_sign_in_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  select m.user_id, lower(u.email), m.role, m.created_at, u.last_sign_in_at
  from public.memberships m
  left join auth.users u on u.id = m.user_id
  where m.company_id = p_company and public.company_role(p_company) is not null
  order by lower(u.email)
$$;--> statement-breakpoint

-- Owners change anyone's role, including their own, as long as an owner remains.
CREATE FUNCTION public.set_member_role(p_company uuid, p_user uuid, p_role text) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
declare
  previous text;
begin
  if public.company_role(p_company) is distinct from 'owner' then
    raise exception 'Only an owner can change roles.' using errcode = '42501';
  end if;
  if p_role not in ('owner', 'study_lead', 'finance_approver', 'viewer') then
    raise exception 'Unknown role.' using errcode = '22023';
  end if;
  select m.role into previous from public.memberships m where m.company_id = p_company and m.user_id = p_user;
  if previous is null then
    raise exception 'That person is not in this company.' using errcode = 'P0002';
  end if;
  if previous = p_role then
    return;
  end if;
  update public.memberships set role = p_role where company_id = p_company and user_id = p_user;
  insert into public.audit_log (company_id, actor_id, actor_email, action, target, detail)
  values (p_company, (select auth.uid()), public.current_email(), 'member.role_changed',
          (select lower(u.email) from auth.users u where u.id = p_user),
          jsonb_build_object('from', previous, 'to', p_role));
end
$$;--> statement-breakpoint

-- Owners remove anyone, including themselves, as long as an owner remains.
CREATE FUNCTION public.remove_member(p_company uuid, p_user uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
declare
  removed text;
begin
  if public.company_role(p_company) is distinct from 'owner' then
    raise exception 'Only an owner can remove people.' using errcode = '42501';
  end if;
  delete from public.memberships m where m.company_id = p_company and m.user_id = p_user returning m.role into removed;
  if removed is null then
    raise exception 'That person is not in this company.' using errcode = 'P0002';
  end if;
  insert into public.audit_log (company_id, actor_id, actor_email, action, target, detail)
  values (p_company, (select auth.uid()), public.current_email(), 'member.removed',
          (select lower(u.email) from auth.users u where u.id = p_user),
          jsonb_build_object('role', removed));
end
$$;--> statement-breakpoint

-- Accepts an invitation for the signed-in user, if it was sent to their email and is still open.
-- Someone already in the company takes the invited role. Returns the company ID.
CREATE FUNCTION public.accept_invitation(p_token_hash text) RETURNS uuid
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

-- Deletes a company and everything in it, for an owner who typed its exact name.
-- A record of the deletion stays in deleted_companies.
CREATE FUNCTION public.delete_company(p_company uuid, p_confirm text) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
declare
  company_name text;
begin
  if public.company_role(p_company) is distinct from 'owner' then
    raise exception 'Only an owner can delete the company.' using errcode = '42501';
  end if;
  select c.name into company_name from public.companies c where c.id = p_company and not c.is_sample;
  if company_name is null or btrim(p_confirm) <> btrim(company_name) then
    raise exception 'Type the company name exactly to confirm.' using errcode = '22023';
  end if;
  insert into public.deleted_companies (company_id, name, deleted_by, deleted_by_email)
  values (p_company, company_name, (select auth.uid()), public.current_email());
  delete from public.companies where id = p_company;
end
$$;--> statement-breakpoint

-- What an invitation link is for, so the page can say so before sign-in. The token itself is the secret.
CREATE FUNCTION public.invitation_preview(p_token_hash text)
RETURNS TABLE (company_name text, role text, email text, state text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  select c.name, i.role, i.email,
    case
      when i.revoked_at is not null then 'revoked'
      when i.accepted_at is not null then 'accepted'
      when i.expires_at <= now() then 'expired'
      else 'open'
    end
  from public.invitations i
  join public.companies c on c.id = i.company_id
  where i.token_hash = p_token_hash
$$;--> statement-breakpoint

REVOKE ALL ON FUNCTION public.invitation_preview(text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.invitation_preview(text) TO anon, authenticated;--> statement-breakpoint

REVOKE ALL ON FUNCTION public.current_email(), public.company_role(uuid), public.keep_an_owner(), public.record_audit(uuid, text, text, jsonb), public.record_sign_in(text), public.company_members(uuid), public.set_member_role(uuid, uuid, text), public.remove_member(uuid, uuid), public.accept_invitation(text), public.delete_company(uuid, text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.company_role(uuid), public.record_audit(uuid, text, text, jsonb), public.record_sign_in(text), public.company_members(uuid), public.set_member_role(uuid, uuid, text), public.remove_member(uuid, uuid), public.accept_invitation(text), public.delete_company(uuid, text) TO authenticated;
