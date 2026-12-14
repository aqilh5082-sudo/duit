-- ============================================================
-- Duit — Supabase schema (team edition)
--
-- Run this once in your Supabase project:
--   Dashboard -> SQL Editor -> New query -> paste -> Run
--
-- Safe to re-run: it creates teams (spaces), keeps every
-- account's existing records and moves each account into a
-- personal team it owns.
-- ============================================================

create extension if not exists "pgcrypto";

-- ---------- profiles (display names for team members) ----------

create table if not exists public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  email        text,
  display_name text check (char_length(display_name) between 1 and 40),
  created_at   timestamptz not null default now()
);

-- ---------- teams (called "spaces" in the database) ----------

create table if not exists public.spaces (
  id          uuid primary key default gen_random_uuid(),
  name        text not null default 'My money' check (char_length(name) between 1 and 40),
  owner_id    uuid not null references auth.users (id) on delete cascade,
  invite_code text not null unique default encode(gen_random_bytes(6), 'hex'),
  view_code   text not null unique default lower(substr(encode(gen_random_bytes(8), 'hex'), 1, 12)),
  created_at  timestamptz not null default now()
);

-- Existing projects: add a separate public view code, backfill it, then lock it down.
-- The view code is NOT the invite code: a public viewer can never join or edit the team.
alter table public.spaces add column if not exists view_code text;
update public.spaces
   set view_code = lower(substr(encode(gen_random_bytes(8), 'hex'), 1, 12))
 where view_code is null or view_code = '';
alter table public.spaces alter column view_code set default lower(substr(encode(gen_random_bytes(8), 'hex'), 1, 12));
alter table public.spaces alter column view_code set not null;
create unique index if not exists spaces_view_code_idx on public.spaces (view_code);

create table if not exists public.space_members (
  space_id  uuid not null references public.spaces (id) on delete cascade,
  user_id   uuid not null references auth.users (id) on delete cascade,
  role      text not null default 'member' check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  primary key (space_id, user_id)
);

create index if not exists space_members_user_idx on public.space_members (user_id);

-- ---------- existing tables gain a team ----------

alter table public.categories   add column if not exists space_id uuid references public.spaces (id) on delete cascade;
alter table public.transactions add column if not exists space_id uuid references public.spaces (id) on delete cascade;
alter table public.categories   add column if not exists created_by uuid references auth.users (id) on delete set null;
alter table public.transactions add column if not exists created_by uuid references auth.users (id) on delete set null;

alter table public.categories   alter column user_id set default auth.uid();
alter table public.transactions alter column user_id set default auth.uid();
alter table public.categories   alter column created_by set default auth.uid();
alter table public.transactions alter column created_by set default auth.uid();

-- ---------- move existing accounts and records into teams ----------

do $$
declare u record; sp uuid;
begin
  for u in select id, email from auth.users loop
    insert into public.profiles (id, email, display_name)
    values (
      u.id,
      u.email,
      nullif(initcap(replace(split_part(coalesce(u.email, ''), '@', 1), '.', ' ')), '')
    )
    on conflict (id) do nothing;

    if not exists (select 1 from public.space_members where user_id = u.id) then
      insert into public.spaces (name, owner_id) values ('My money', u.id) returning id into sp;
      insert into public.space_members (space_id, user_id, role) values (sp, u.id, 'owner');
    else
      select space_id into sp from public.space_members
      where user_id = u.id order by joined_at limit 1;
    end if;

    update public.categories   set space_id = sp where user_id = u.id and space_id is null;
    update public.transactions set space_id = sp where user_id = u.id and space_id is null;
    update public.categories   set created_by = u.id where user_id = u.id and created_by is null;
    update public.transactions set created_by = u.id where user_id = u.id and created_by is null;
  end loop;

  -- anything that still has no team can't be used, so clean it up
  delete from public.categories where space_id is null;
  delete from public.transactions where space_id is null;
end $$;

alter table public.categories   alter column space_id set not null;
alter table public.transactions alter column space_id set not null;

create index if not exists categories_space_idx on public.categories (space_id);
create index if not exists transactions_space_date_idx on public.transactions (space_id, occurred_on desc);

-- ---------- helpers ----------

create or replace function public.is_space_member(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.space_members
    where space_id = target and user_id = auth.uid()
  );
$$;

revoke all on function public.is_space_member(uuid) from public;
grant execute on function public.is_space_member(uuid) to authenticated;

-- create a team (you become its owner)
create or replace function public.create_space(p_name text default 'My money')
returns public.spaces
language plpgsql
security definer
set search_path = public
as $$
declare s public.spaces; me uuid := auth.uid();
begin
  if me is null then raise exception 'Please sign in first.'; end if;
  insert into public.spaces (name, owner_id)
  values (coalesce(nullif(trim(p_name), ''), 'My money'), me)
  returning * into s;
  insert into public.space_members (space_id, user_id, role) values (s.id, me, 'owner');
  return s;
end $$;

-- join a team with its invite code
create or replace function public.join_space(p_code text)
returns public.spaces
language plpgsql
security definer
set search_path = public
as $$
declare s public.spaces; me uuid := auth.uid();
begin
  if me is null then raise exception 'Please sign in first.'; end if;
  select * into s from public.spaces where invite_code = lower(trim(p_code));
  if not found then raise exception 'That invite code does not match any team.'; end if;
  insert into public.space_members (space_id, user_id, role)
  values (s.id, me, 'member')
  on conflict (space_id, user_id) do nothing;
  return s;
end $$;

-- leave a team (the owner cannot leave their own team)
create or replace function public.leave_space(p_space uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare me uuid := auth.uid(); owner uuid;
begin
  if me is null then raise exception 'Please sign in first.'; end if;
  select owner_id into owner from public.spaces where id = p_space;
  if owner is null then raise exception 'Team not found.'; end if;
  if owner = me then raise exception 'The team owner cannot leave. Delete the team instead.'; end if;
  delete from public.space_members where space_id = p_space and user_id = me;
end $$;

-- read-only public view of a team by its public view code (no sign-in needed)
-- returns only what is safe to show publicly: space name, categories,
-- transactions and display names (no emails exposed).
-- The invite code is deliberately NOT accepted here: it grants edit access.
create or replace function public.get_shared_space(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  s public.spaces;
  result jsonb;
begin
  select * into s from public.spaces where view_code = lower(trim(p_code));
  if not found then raise exception 'That invite code does not match any team.'; end if;

  result := jsonb_build_object(
    'space', jsonb_build_object('id', s.id, 'name', s.name),
    'members', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'user_id', m.user_id,
        'display_name', coalesce(p.display_name, nullif(split_part(coalesce(p.email, ''), '@', 1), ''), 'Member'),
        'role', m.role
      ) order by m.joined_at), '[]'::jsonb)
      from public.space_members m
      left join public.profiles p on p.id = m.user_id
      where m.space_id = s.id
    ),
    'categories', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', c.id,
        'name', c.name,
        'kind', c.kind,
        'color', c.color,
        'created_at', c.created_at
      ) order by c.created_at), '[]'::jsonb)
      from public.categories c
      where c.space_id = s.id
    ),
    'transactions', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', t.id,
        'amount', t.amount,
        'kind', t.kind,
        'category_id', t.category_id,
        'note', t.note,
        'occurred_on', t.occurred_on,
        'created_at', t.created_at,
        'created_by', t.created_by
      ) order by t.occurred_on desc, t.created_at desc), '[]'::jsonb)
      from public.transactions t
      where t.space_id = s.id
    )
  );

  return result;
end $$;

-- rotate the public view link (owner only); old links stop working immediately
create or replace function public.rotate_view_code(p_space uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare new_code text; me uuid := auth.uid();
begin
  if me is null then raise exception 'Please sign in first.'; end if;
  if not exists (select 1 from public.spaces where id = p_space and owner_id = me) then
    raise exception 'Only the team owner can change the view link.';
  end if;
  new_code := lower(substr(encode(gen_random_bytes(8), 'hex'), 1, 12));
  update public.spaces set view_code = new_code where id = p_space and owner_id = me;
  return new_code;
end $$;

revoke all on function public.create_space(text) from public;
revoke all on function public.join_space(text) from public;
revoke all on function public.leave_space(uuid) from public;
revoke all on function public.get_shared_space(text) from public;
revoke all on function public.rotate_view_code(uuid) from public;
grant execute on function public.create_space(text) to authenticated;
grant execute on function public.join_space(text) to authenticated;
grant execute on function public.leave_space(uuid) to authenticated;
grant execute on function public.get_shared_space(text) to anon;
grant execute on function public.get_shared_space(text) to authenticated;
grant execute on function public.rotate_view_code(uuid) to authenticated;

-- ---------- new accounts start with a personal space ----------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare sp uuid;
begin
  insert into public.profiles (id, email, display_name)
  values (
    new.id,
    new.email,
    nullif(initcap(replace(split_part(coalesce(new.email, ''), '@', 1), '.', ' ')), '')
  )
  on conflict (id) do nothing;

  if not exists (select 1 from public.space_members where user_id = new.id) then
    insert into public.spaces (name, owner_id) values ('My money', new.id) returning id into sp;
    insert into public.space_members (space_id, user_id, role) values (sp, new.id, 'owner');
  end if;
  return new;
end $$;

revoke all on function public.handle_new_user() from public;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- row-level security ----------

alter table public.profiles      enable row level security;
alter table public.spaces        enable row level security;
alter table public.space_members enable row level security;
alter table public.categories    enable row level security;
alter table public.transactions  enable row level security;

-- profiles: yourself, plus anyone who shares a team with you
drop policy if exists "profiles_select" on public.profiles;
create policy "profiles_select" on public.profiles
  for select using (
    id = auth.uid()
    or exists (
      select 1
      from public.space_members me
      join public.space_members them on them.space_id = me.space_id
      where me.user_id = auth.uid() and them.user_id = profiles.id
    )
  );

drop policy if exists "profiles_insert_self" on public.profiles;
create policy "profiles_insert_self" on public.profiles
  for insert with check (id = auth.uid());

drop policy if exists "profiles_update_self" on public.profiles;
create policy "profiles_update_self" on public.profiles
  for update using (id = auth.uid()) with check (id = auth.uid());

-- teams
drop policy if exists "spaces_select_member" on public.spaces;
create policy "spaces_select_member" on public.spaces
  for select using (public.is_space_member(id) or owner_id = auth.uid());

drop policy if exists "spaces_insert_owner" on public.spaces;
create policy "spaces_insert_owner" on public.spaces
  for insert with check (owner_id = auth.uid());

drop policy if exists "spaces_update_owner" on public.spaces;
create policy "spaces_update_owner" on public.spaces
  for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists "spaces_delete_owner" on public.spaces;
create policy "spaces_delete_owner" on public.spaces
  for delete using (owner_id = auth.uid());

-- members: visible to the team; the owner can remove people
drop policy if exists "space_members_select" on public.space_members;
create policy "space_members_select" on public.space_members
  for select using (user_id = auth.uid() or public.is_space_member(space_id));

drop policy if exists "space_members_delete_owner" on public.space_members;
create policy "space_members_delete_owner" on public.space_members
  for delete using (
    user_id <> auth.uid()
    and exists (select 1 from public.spaces s where s.id = space_id and s.owner_id = auth.uid())
  );

-- categories and transactions: everyone in the team shares them
drop policy if exists "categories_select_own" on public.categories;
drop policy if exists "categories_insert_own" on public.categories;
drop policy if exists "categories_update_own" on public.categories;
drop policy if exists "categories_delete_own" on public.categories;
drop policy if exists "categories_select_space" on public.categories;
drop policy if exists "categories_insert_space" on public.categories;
drop policy if exists "categories_update_space" on public.categories;
drop policy if exists "categories_delete_space" on public.categories;

create policy "categories_select_space" on public.categories
  for select using (public.is_space_member(space_id));

create policy "categories_insert_space" on public.categories
  for insert with check (public.is_space_member(space_id));

create policy "categories_update_space" on public.categories
  for update using (public.is_space_member(space_id))
  with check (public.is_space_member(space_id));

create policy "categories_delete_space" on public.categories
  for delete using (public.is_space_member(space_id));

drop policy if exists "transactions_select_own" on public.transactions;
drop policy if exists "transactions_insert_own" on public.transactions;
drop policy if exists "transactions_update_own" on public.transactions;
drop policy if exists "transactions_delete_own" on public.transactions;
drop policy if exists "transactions_select_space" on public.transactions;
drop policy if exists "transactions_insert_space" on public.transactions;
drop policy if exists "transactions_update_space" on public.transactions;
drop policy if exists "transactions_delete_space" on public.transactions;

create policy "transactions_select_space" on public.transactions
  for select using (public.is_space_member(space_id));

create policy "transactions_insert_space" on public.transactions
  for insert with check (public.is_space_member(space_id));

create policy "transactions_update_space" on public.transactions
  for update using (public.is_space_member(space_id))
  with check (public.is_space_member(space_id));

create policy "transactions_delete_space" on public.transactions
  for delete using (public.is_space_member(space_id));

-- ---------- a transaction's category must belong to the same team ----------

create or replace function public.check_transaction_category()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.category_id is not null then
    if not exists (
      select 1 from public.categories
      where id = new.category_id and space_id = new.space_id
    ) then
      raise exception 'That category belongs to another team';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists transactions_check_category on public.transactions;
create trigger transactions_check_category
  before insert or update of category_id, space_id on public.transactions
  for each row execute function public.check_transaction_category();

-- ---------- table permissions for signed-in users ----------

grant usage on schema public to authenticated;
grant usage on schema public to anon;
grant select, insert, update on public.profiles to authenticated;
grant select, insert, update, delete on public.spaces to authenticated;
grant select, delete on public.space_members to authenticated;
grant select, insert, update, delete on public.categories to authenticated;
grant select, insert, update, delete on public.transactions to authenticated;

-- ---------- live updates so team members see new entries instantly ----------

do $$
begin
  begin
    alter publication supabase_realtime add table public.transactions;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.categories;
  exception when duplicate_object then null;
  end;
end $$;
