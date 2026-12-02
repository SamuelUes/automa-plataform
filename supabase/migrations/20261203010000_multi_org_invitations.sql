-- Persistent organization invitations and trusted acceptance RPCs.

create table if not exists public.organization_invitations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  email text not null,
  role public.user_role not null default 'agent',
  department_id uuid,
  invited_by uuid references public.users(id) on delete set null,
  status text not null default 'pending',
  expires_at timestamptz not null default now() + interval '14 days',
  accepted_at timestamptz,
  accepted_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint organization_invitations_status_check
    check (status in ('pending', 'accepted', 'declined', 'revoked', 'expired')),
  constraint organization_invitations_email_format
    check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  constraint organization_invitations_department_same_org
    foreign key (organization_id, department_id)
    references public.departments (organization_id, id)
    on delete no action
);

create unique index if not exists organization_invitations_pending_unique
  on public.organization_invitations (organization_id, email)
  where status = 'pending';

create index if not exists organization_invitations_email_idx
  on public.organization_invitations (email, status);

drop trigger if exists organization_invitations_touch_updated_at on public.organization_invitations;
create trigger organization_invitations_touch_updated_at
before update on public.organization_invitations
for each row execute function public.touch_updated_at();

create or replace function public.accept_pending_organization_invitations()
returns integer
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_user_id uuid := auth.uid();
  v_email text;
  v_invitation record;
  v_count integer := 0;
begin
  if v_user_id is null then
    raise exception 'UNAUTHORIZED';
  end if;

  select lower(email::text) into v_email
  from auth.users
  where id = v_user_id;

  if v_email is null then
    raise exception 'AUTH_USER_EMAIL_NOT_FOUND';
  end if;

  for v_invitation in
    select *
    from public.organization_invitations
    where lower(email) = v_email
      and status = 'pending'
      and expires_at > now()
  loop
    insert into public.organization_members (
      organization_id,
      user_id,
      role,
      department_id,
      is_active,
      invited_by
    )
    values (
      v_invitation.organization_id,
      v_user_id,
      v_invitation.role,
      v_invitation.department_id,
      true,
      v_invitation.invited_by
    )
    on conflict (organization_id, user_id) do update
    set
      role = excluded.role,
      department_id = excluded.department_id,
      is_active = true,
      invited_by = excluded.invited_by,
      updated_at = now();

    update public.organization_invitations
    set
      status = 'accepted',
      accepted_at = now(),
      accepted_by = v_user_id,
      updated_at = now()
    where id = v_invitation.id;

    v_count := v_count + 1;
  end loop;

  update public.organization_invitations
  set status = 'expired', updated_at = now()
  where lower(email) = v_email
    and status = 'pending'
    and expires_at <= now();

  return v_count;
end;
$$;

revoke all on function public.accept_pending_organization_invitations() from public;
grant execute on function public.accept_pending_organization_invitations() to authenticated;

create or replace function public.accept_organization_invitation(p_invitation_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_user_id uuid := auth.uid();
  v_email text;
  v_invitation public.organization_invitations%rowtype;
begin
  if v_user_id is null then
    raise exception 'UNAUTHORIZED';
  end if;

  select lower(email::text) into v_email
  from auth.users
  where id = v_user_id;

  select * into v_invitation
  from public.organization_invitations
  where id = p_invitation_id
  for update;

  if not found or lower(v_invitation.email) <> v_email then
    raise exception 'INVITATION_NOT_FOUND';
  end if;

  if v_invitation.status <> 'pending' or v_invitation.expires_at <= now() then
    raise exception 'INVITATION_NOT_PENDING';
  end if;

  insert into public.organization_members (
    organization_id,
    user_id,
    role,
    department_id,
    is_active,
    invited_by
  )
  values (
    v_invitation.organization_id,
    v_user_id,
    v_invitation.role,
    v_invitation.department_id,
    true,
    v_invitation.invited_by
  )
  on conflict (organization_id, user_id) do update
  set
    role = excluded.role,
    department_id = excluded.department_id,
    is_active = true,
    invited_by = excluded.invited_by,
    updated_at = now();

  update public.organization_invitations
  set status = 'accepted', accepted_at = now(), accepted_by = v_user_id, updated_at = now()
  where id = v_invitation.id;

  return true;
end;
$$;

create or replace function public.decline_organization_invitation(p_invitation_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_user_id uuid := auth.uid();
  v_email text;
begin
  if v_user_id is null then
    raise exception 'UNAUTHORIZED';
  end if;

  select lower(email::text) into v_email
  from auth.users
  where id = v_user_id;

  update public.organization_invitations
  set status = 'declined', updated_at = now()
  where id = p_invitation_id
    and lower(email) = v_email
    and status = 'pending';

  if not found then
    raise exception 'INVITATION_NOT_PENDING';
  end if;

  return true;
end;
$$;

revoke all on function public.accept_organization_invitation(uuid) from public;
revoke all on function public.decline_organization_invitation(uuid) from public;
grant execute on function public.accept_organization_invitation(uuid) to authenticated;
grant execute on function public.decline_organization_invitation(uuid) to authenticated;

-- Do not trust raw_user_meta_data.organization_id. New auth users start as
-- organization-less global identities and gain access through invitations.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.users (
    id,
    email,
    full_name,
    organization_id,
    role,
    department_id,
    is_active,
    settings
  )
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    null,
    'agent',
    null,
    true,
    '{}'::jsonb
  )
  on conflict (id) do nothing;
  return new;
end;
$$;
