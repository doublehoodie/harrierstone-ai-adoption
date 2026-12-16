-- Stage 4. Supabase grants every new table in public to anon and authenticated by default, which makes column
-- grants meaningless. Start these tables from nothing and grant only what the app uses; row-level security
-- then decides which rows.
REVOKE ALL ON public.drop_links, public.uploads, public.source_mappings, public.weekly_facts,
  public.connections, public.connection_secrets, public.connection_invites, public.sync_runs FROM anon, authenticated;--> statement-breakpoint
-- The same for the tables from Stages 1 and 2, re-granting exactly what 0001, 0003 and 0005 meant to allow.
REVOKE ALL ON public.companies, public.memberships, public.workspaces, public.studies, public.assistant_usage,
  public.invitations, public.audit_log, public.company_accounts, public.deleted_companies FROM anon, authenticated;--> statement-breakpoint
GRANT SELECT ON public.companies, public.workspaces, public.studies, public.memberships TO anon, authenticated;--> statement-breakpoint
GRANT UPDATE (name) ON public.companies TO authenticated;--> statement-breakpoint
GRANT INSERT, UPDATE ON public.workspaces TO authenticated;--> statement-breakpoint
GRANT INSERT, UPDATE, DELETE ON public.studies TO authenticated;--> statement-breakpoint
GRANT SELECT, INSERT ON public.invitations TO authenticated;--> statement-breakpoint
GRANT UPDATE (revoked_at) ON public.invitations TO authenticated;--> statement-breakpoint
GRANT SELECT ON public.audit_log TO authenticated;--> statement-breakpoint
-- TRUNCATE skips row-level security, and nothing in the app needs it.
REVOKE TRUNCATE ON ALL TABLES IN SCHEMA public FROM anon, authenticated;--> statement-breakpoint

GRANT SELECT ON public.uploads, public.source_mappings, public.weekly_facts TO anon, authenticated;--> statement-breakpoint
GRANT INSERT ON public.uploads TO authenticated;--> statement-breakpoint
GRANT UPDATE (rolled_back_at, rolled_back_by_email) ON public.uploads TO authenticated;--> statement-breakpoint
GRANT INSERT, UPDATE ON public.source_mappings TO authenticated;--> statement-breakpoint
GRANT INSERT ON public.weekly_facts TO authenticated;--> statement-breakpoint

GRANT SELECT (id, company_id, source, label, created_by, created_by_email, created_at, last_used_at, revoked_at, revoked_by_email) ON public.drop_links TO authenticated;--> statement-breakpoint
GRANT INSERT ON public.drop_links TO authenticated;--> statement-breakpoint
GRANT UPDATE (revoked_at, revoked_by_email) ON public.drop_links TO authenticated;--> statement-breakpoint

-- Connections: everyone in the company reads them for the health line. Owners connect, change settings and
-- disconnect. Sync results (status, errors, times) are written only by the server's sync runner.
GRANT SELECT ON public.connections, public.sync_runs TO anon, authenticated;--> statement-breakpoint
GRANT INSERT ON public.connections TO authenticated;--> statement-breakpoint
GRANT UPDATE (settings, next_sync_at, disconnected_at, disconnected_by_email) ON public.connections TO authenticated;--> statement-breakpoint

-- Invite links: never the stored hash.
GRANT SELECT (id, company_id, adapter_id, recipient_name, recipient_email, created_by, created_by_email, created_at, expires_at, used_at, connection_id, revoked_at) ON public.connection_invites TO authenticated;--> statement-breakpoint
GRANT INSERT ON public.connection_invites TO authenticated;--> statement-breakpoint
GRANT UPDATE (revoked_at) ON public.connection_invites TO authenticated;--> statement-breakpoint

-- Disconnecting is final, and deletes the stored key in the same statement.
CREATE OR REPLACE FUNCTION public.on_disconnect() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
begin
  if old.disconnected_at is not null and new.disconnected_at is distinct from old.disconnected_at then
    raise exception 'This connection is already disconnected.' using errcode = '42501';
  end if;
  if old.disconnected_at is null and new.disconnected_at is not null then
    delete from public.connection_secrets where connection_id = new.id;
  end if;
  return new;
end;
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.on_disconnect() FROM PUBLIC;--> statement-breakpoint
CREATE TRIGGER connections_on_disconnect BEFORE UPDATE ON public.connections
  FOR EACH ROW EXECUTE FUNCTION public.on_disconnect();--> statement-breakpoint

-- A used or revoked invite link stays that way.
CREATE OR REPLACE FUNCTION public.keep_invite_closed() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
begin
  if (old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at)
    or (old.used_at is not null and new.used_at is distinct from old.used_at) then
    raise exception 'This link is already used or revoked.' using errcode = '42501';
  end if;
  return new;
end;
$$;--> statement-breakpoint
CREATE TRIGGER connection_invites_keep_closed BEFORE UPDATE ON public.connection_invites
  FOR EACH ROW EXECUTE FUNCTION public.keep_invite_closed();--> statement-breakpoint

-- A synced upload names its connection.
ALTER TABLE public.uploads ADD CONSTRAINT uploads_via_check CHECK (via in ('app', 'drop', 'sync'));
