-- Migration 0007: Invitation-Based Onboarding & Atomic Tenant Provisioning RPCs
-- Resolves RLS bootstrap cleanly when a newly registered user creates their first business
-- or accepts an organization invitation.

create table if not exists public.business_invitations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete cascade,
  email text not null,
  role_id uuid not null references public.roles(id) on delete restrict,
  token_hash text not null unique,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'revoked', 'expired')),
  invited_by uuid references public.profiles(id) on delete set null,
  expires_at timestamptz not null default (timezone('utc', now()) + interval '7 days'),
  accepted_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_business_invitations_business_email
  on public.business_invitations (business_id, lower(email));

create trigger trg_business_invitations_updated_at
  before update on public.business_invitations
  for each row execute function public.set_updated_at();

alter table public.business_invitations enable row level security;

create policy "business_invitations_select_admin"
  on public.business_invitations for select
  using (public.has_business_admin_role(business_id));

create policy "business_invitations_manage_admin"
  on public.business_invitations for all
  using (public.has_business_admin_role(business_id))
  with check (public.has_business_admin_role(business_id));

-- Atomic tenant creation RPC: creates business + primary branch + sequence + stations + owner membership
create or replace function public.create_business_with_owner(
  p_name text,
  p_legal_name text,
  p_business_type text default 'Cafe & Bakery',
  p_gstin text default null,
  p_branch_name text default 'Main Outlet',
  p_branch_code text default 'MAIN-01',
  p_city text default '',
  p_state text default ''
)
returns table (
  business_id uuid,
  branch_id uuid
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_owner_role_id uuid;
  v_business_id uuid;
  v_branch_id uuid;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if nullif(trim(p_name), '') is null then
    raise exception 'Business name is required';
  end if;

  select id into v_owner_role_id
  from public.roles
  where code = 'owner';

  if v_owner_role_id is null then
    raise exception 'System owner role missing';
  end if;

  insert into public.businesses (
    name, legal_name, gstin, business_type, created_by
  )
  values (
    trim(p_name),
    coalesce(nullif(trim(p_legal_name), ''), trim(p_name)),
    nullif(trim(coalesce(p_gstin, '')), ''),
    coalesce(nullif(trim(p_business_type), ''), 'Cafe & Bakery'),
    v_uid
  )
  returning id into v_business_id;

  insert into public.branches (
    business_id, name, code, city, state, is_primary, is_active
  )
  values (
    v_business_id,
    coalesce(nullif(trim(p_branch_name), ''), 'Main Outlet'),
    upper(coalesce(nullif(trim(p_branch_code), ''), 'MAIN-01')),
    coalesce(trim(p_city), ''),
    coalesce(trim(p_state), ''),
    true,
    true
  )
  returning id into v_branch_id;

  insert into public.branch_order_sequences (branch_id, last_seq)
  values (v_branch_id, 2000)
  on conflict (branch_id) do nothing;

  insert into public.kitchen_stations (business_id, branch_id, name, code, sort_order)
  values
    (v_business_id, v_branch_id, 'Hot Bar', 'HOT', 1),
    (v_business_id, v_branch_id, 'Cold Bar', 'CLD', 2),
    (v_business_id, v_branch_id, 'Grill & Bakery', 'GRL', 3),
    (v_business_id, v_branch_id, 'Pizza Oven', 'PIZ', 4);

  insert into public.business_memberships (business_id, user_id, role_id, status, invited_by)
  values (v_business_id, v_uid, v_owner_role_id, 'active', v_uid);

  insert into public.branch_memberships (business_id, branch_id, user_id, role_id, is_active)
  values (v_business_id, v_branch_id, v_uid, v_owner_role_id, true);

  return query select v_business_id, v_branch_id;
end;
$$;

-- Accept an invitation token securely for the currently authenticated user
create or replace function public.accept_business_invitation(p_token text)
returns table (
  business_id uuid,
  branch_id uuid,
  role_code text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_user_email text;
  v_token_hash text;
  v_inv public.business_invitations%rowtype;
  v_role_code text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if nullif(trim(p_token), '') is null then
    raise exception 'Invitation token is required';
  end if;

  select email into v_user_email
  from public.profiles
  where id = v_uid;

  v_token_hash := encode(digest(trim(p_token), 'sha256'), 'hex');

  select * into v_inv
  from public.business_invitations
  where token_hash = v_token_hash
    and status = 'pending'
    and expires_at > timezone('utc', now())
  for update;

  if not found then
    raise exception 'Invitation is invalid or has expired';
  end if;

  if lower(v_inv.email) <> lower(coalesce(v_user_email, '')) then
    raise exception 'Signed-in email does not match invitation recipient';
  end if;

  select code into v_role_code
  from public.roles
  where id = v_inv.role_id;

  insert into public.business_memberships (business_id, user_id, role_id, status, invited_by)
  values (v_inv.business_id, v_uid, v_inv.role_id, 'active', v_inv.invited_by)
  on conflict (business_id, user_id) do update
    set role_id = excluded.role_id,
        status = 'active';

  if v_inv.branch_id is not null then
    insert into public.branch_memberships (business_id, branch_id, user_id, role_id, is_active)
    values (v_inv.business_id, v_inv.branch_id, v_uid, v_inv.role_id, true)
    on conflict (branch_id, user_id) do update
      set role_id = excluded.role_id,
          is_active = true;
  end if;

  update public.business_invitations
  set status = 'accepted',
      accepted_at = timezone('utc', now())
  where id = v_inv.id;

  return query select v_inv.business_id, v_inv.branch_id, v_role_code;
end;
$$;
