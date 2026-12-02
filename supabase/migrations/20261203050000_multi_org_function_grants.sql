-- Tighten direct RPC exposure of SECURITY DEFINER helpers introduced or kept
-- for the multi-organization model. Supabase grants new public functions to
-- anon/authenticated by default, so revoking the PUBLIC pseudo-role alone is
-- not sufficient; explicit role grants must be removed as well.

-- Never callable by anonymous clients.
revoke all on function public.accept_organization_invitation(uuid) from public, anon;
revoke all on function public.accept_pending_organization_invitations() from public, anon;
revoke all on function public.check_rate_limit(text, integer, integer) from public, anon;
revoke all on function public.create_audit_log(uuid, text, text, uuid, uuid, uuid, jsonb, jsonb, jsonb) from public, anon;
revoke all on function public.current_user_organization_id() from public, anon;
revoke all on function public.current_user_role() from public, anon;
revoke all on function public.decline_organization_invitation(uuid) from public, anon;
revoke all on function public.handle_new_user() from public, anon;
revoke all on function public.is_org_admin() from public, anon;
revoke all on function public.is_org_admin(uuid) from public, anon;
revoke all on function public.is_org_member(uuid) from public, anon;
revoke all on function public.is_org_member_text(text) from public, anon;
revoke all on function public.is_org_owner(uuid) from public, anon;
revoke all on function public.org_member_role(uuid) from public, anon;
revoke all on function public.provision_organization(text, text, text, text) from public, anon;
revoke all on function public.rls_auto_enable() from public, anon;
revoke all on function public.shares_active_organization_with(uuid) from public, anon;
revoke all on function public.shares_org_with_user(uuid) from public, anon;

-- Internal/service-only functions. Trigger execution does not require a
-- direct RPC grant; service_role remains available for trusted backend code.
revoke all on function public.create_audit_log(uuid, text, text, uuid, uuid, uuid, jsonb, jsonb, jsonb) from authenticated;
revoke all on function public.handle_new_user() from authenticated;
revoke all on function public.rls_auto_enable() from authenticated;
grant execute on function public.create_audit_log(uuid, text, text, uuid, uuid, uuid, jsonb, jsonb, jsonb) to service_role;
grant execute on function public.handle_new_user() to service_role;
grant execute on function public.rls_auto_enable() to service_role;

-- Functions intentionally callable by authenticated users, either because
-- they implement the invitation/product flow or because RLS policy evaluation
-- needs them. They are small authorization predicates and do not bypass their
-- own auth.uid() checks.
grant execute on function public.accept_organization_invitation(uuid) to authenticated;
grant execute on function public.accept_pending_organization_invitations() to authenticated;
grant execute on function public.check_rate_limit(text, integer, integer) to authenticated;
grant execute on function public.current_user_organization_id() to authenticated;
grant execute on function public.current_user_role() to authenticated;
grant execute on function public.decline_organization_invitation(uuid) to authenticated;
grant execute on function public.is_org_admin() to authenticated;
grant execute on function public.is_org_admin(uuid) to authenticated;
grant execute on function public.is_org_member(uuid) to authenticated;
grant execute on function public.is_org_member_text(text) to authenticated;
grant execute on function public.is_org_owner(uuid) to authenticated;
grant execute on function public.org_member_role(uuid) to authenticated;
grant execute on function public.provision_organization(text, text, text, text) to authenticated;
grant execute on function public.shares_active_organization_with(uuid) to authenticated;
grant execute on function public.shares_org_with_user(uuid) to authenticated;

-- Existing trigger helpers flagged by advisors: make their search_path fixed.
create or replace function public.set_workflow_runtime_status_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace function public.set_calendar_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace function public.set_contacts_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
