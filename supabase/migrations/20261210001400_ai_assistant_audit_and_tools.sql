-- Migration 0014: Phase 10 Controlled AI Business Assistant, Conversations & Tool Audit Logs

-- 1. Persistent user-scoped AI conversation threads per tenant
create table if not exists public.ai_conversations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete set null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null default 'New Business Query',
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_ai_conversations_user_business
  on public.ai_conversations (business_id, user_id, updated_at desc);

create trigger trg_ai_conversations_updated_at
  before update on public.ai_conversations
  for each row execute function public.set_updated_at();

alter table public.ai_conversations enable row level security;

drop policy if exists "ai_conversations_select_own" on public.ai_conversations;
create policy "ai_conversations_select_own"
  on public.ai_conversations for select
  using (user_id = auth.uid() and public.is_business_member(business_id));

drop policy if exists "ai_conversations_insert_own" on public.ai_conversations;
create policy "ai_conversations_insert_own"
  on public.ai_conversations for insert
  with check (user_id = auth.uid() and public.is_business_member(business_id));

drop policy if exists "ai_conversations_update_own" on public.ai_conversations;
create policy "ai_conversations_update_own"
  on public.ai_conversations for update
  using (user_id = auth.uid() and public.is_business_member(business_id))
  with check (user_id = auth.uid() and public.is_business_member(business_id));

drop policy if exists "ai_conversations_delete_own" on public.ai_conversations;
create policy "ai_conversations_delete_own"
  on public.ai_conversations for delete
  using (user_id = auth.uid() and public.is_business_member(business_id));

-- 2. Structured assistant messages & human approval state tracking
create table if not exists public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  conversation_id uuid not null references public.ai_conversations(id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'system')),
  content text not null,
  tool_calls jsonb not null default '[]'::jsonb,
  pending_action jsonb,
  approval_status text not null default 'none'
    check (approval_status in ('none', 'pending', 'approved', 'rejected', 'executed', 'failed')),
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_ai_messages_conversation
  on public.ai_messages (conversation_id, created_at asc);

alter table public.ai_messages enable row level security;

drop policy if exists "ai_messages_select_own_conv" on public.ai_messages;
create policy "ai_messages_select_own_conv"
  on public.ai_messages for select
  using (
    exists (
      select 1 from public.ai_conversations c
      where c.id = ai_messages.conversation_id
        and c.user_id = auth.uid()
        and public.is_business_member(c.business_id)
    )
  );

drop policy if exists "ai_messages_insert_own_conv" on public.ai_messages;
create policy "ai_messages_insert_own_conv"
  on public.ai_messages for insert
  with check (
    exists (
      select 1 from public.ai_conversations c
      where c.id = ai_messages.conversation_id
        and c.business_id = ai_messages.business_id
        and c.user_id = auth.uid()
        and public.is_business_member(c.business_id)
    )
  );

drop policy if exists "ai_messages_update_own_conv" on public.ai_messages;
create policy "ai_messages_update_own_conv"
  on public.ai_messages for update
  using (
    exists (
      select 1 from public.ai_conversations c
      where c.id = ai_messages.conversation_id
        and c.user_id = auth.uid()
        and public.is_business_member(c.business_id)
    )
  );

-- 3. Immutable AI tool execution audit log (server RPC writes only)
create table if not exists public.ai_tool_audit_logs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete set null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  conversation_id uuid references public.ai_conversations(id) on delete set null,
  tool_name text not null,
  required_permission text not null,
  human_approved boolean not null default false,
  status text not null check (status in ('succeeded', 'denied', 'failed')),
  args_summary jsonb not null default '{}'::jsonb,
  result_summary jsonb not null default '{}'::jsonb,
  error_message text,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_ai_tool_audit_logs_business_time
  on public.ai_tool_audit_logs (business_id, created_at desc);

alter table public.ai_tool_audit_logs enable row level security;

drop policy if exists "ai_tool_audit_select_own_or_admin" on public.ai_tool_audit_logs;
create policy "ai_tool_audit_select_own_or_admin"
  on public.ai_tool_audit_logs for select
  using (
    public.is_business_member(business_id)
    and (user_id = auth.uid() or public.has_business_admin_role(business_id))
  );

-- 4. RBAC-checked tool audit logger RPC
create or replace function public.record_ai_tool_audit(
  p_business_id uuid,
  p_branch_id uuid default null,
  p_conversation_id uuid default null,
  p_tool_name text default '',
  p_required_permission text default 'analytics.read',
  p_human_approved boolean default false,
  p_status text default 'succeeded',
  p_args_summary jsonb default '{}'::jsonb,
  p_result_summary jsonb default '{}'::jsonb,
  p_error_message text default null
)
returns public.ai_tool_audit_logs
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.ai_tool_audit_logs%rowtype;
  v_actor text;
  v_clean_args jsonb;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if not public.is_business_member(p_business_id) then
    raise exception 'Permission denied: active business membership required';
  end if;

  if p_status = 'succeeded' and not public.user_has_permission(p_business_id, p_branch_id, p_required_permission) then
    raise exception 'Permission denied: missing % for tool %', p_required_permission, p_tool_name;
  end if;

  v_clean_args := coalesce(p_args_summary, '{}'::jsonb)
    - 'password'
    - 'token'
    - 'secret'
    - 'authorization'
    - 'apikey';

  insert into public.ai_tool_audit_logs (
    business_id,
    branch_id,
    user_id,
    conversation_id,
    tool_name,
    required_permission,
    human_approved,
    status,
    args_summary,
    result_summary,
    error_message
  ) values (
    p_business_id,
    p_branch_id,
    v_uid,
    p_conversation_id,
    coalesce(nullif(trim(p_tool_name), ''), 'unknown_tool'),
    coalesce(nullif(trim(p_required_permission), ''), 'analytics.read'),
    coalesce(p_human_approved, false),
    case when p_status in ('succeeded', 'denied', 'failed') then p_status else 'failed' end,
    v_clean_args,
    coalesce(p_result_summary, '{}'::jsonb),
    p_error_message
  )
  returning * into v_row;

  if coalesce(p_human_approved, false) and p_status = 'succeeded' then
    select coalesce(full_name, email, 'Staff') into v_actor from public.profiles where id = v_uid;
    insert into public.activity_logs (
      business_id, branch_id, actor_user_id, actor_label, category, title, detail, metadata
    ) values (
      p_business_id,
      p_branch_id,
      v_uid,
      coalesce(v_actor, 'Staff'),
      'system',
      format('AI Assistant executed approved action: %s', v_row.tool_name),
      format('Human-approved execution under permission %s', v_row.required_permission),
      jsonb_build_object('audit_id', v_row.id, 'tool_name', v_row.tool_name)
    );
  end if;

  return v_row;
end;
$$;

grant execute on function public.record_ai_tool_audit(uuid, uuid, uuid, text, text, boolean, text, jsonb, jsonb, text) to authenticated;
