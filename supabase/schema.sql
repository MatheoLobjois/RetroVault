-- =====================================================================
-- RetroVault - schéma Supabase v2 (comptes, collections, amis, partage)
-- À exécuter UNE FOIS dans Supabase > SQL Editor > New query > Run.
-- Sécurité : RLS partout, rien pour le rôle anonyme, quotas anti-abus,
-- fonctions SECURITY DEFINER avec search_path vide et droits explicites.
-- =====================================================================

-- ---------- 0. Rien pour les visiteurs non connectés ----------
revoke all on all tables    in schema public from anon;
revoke all on all sequences in schema public from anon;
alter default privileges in schema public revoke all on tables    from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke execute on functions from public, anon;

-- ---------- 1. Profils (pseudo unique = identifiant d'ami) ----------
create table if not exists public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  username     text not null unique check (username ~ '^[a-z0-9_]{3,20}$'),
  display_name text check (char_length(display_name) <= 40),
  created_at   timestamptz not null default now()
);
alter table public.profiles enable row level security;

drop policy if exists "profil: lire le sien" on public.profiles;
create policy "profil: lire le sien" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);
drop policy if exists "profil: modifier le sien" on public.profiles;
create policy "profil: modifier le sien" on public.profiles
  for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

revoke all on public.profiles from authenticated;
grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;

-- Création automatique du profil à l'inscription (pseudo nettoyé, rendu unique)
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare base text; candidate text; n int := 0;
begin
  base := lower(regexp_replace(coalesce(new.raw_user_meta_data->>'username', split_part(new.email, '@', 1)), '[^a-zA-Z0-9_]', '', 'g'));
  if char_length(base) < 3 then base := 'joueur' || substr(replace(new.id::text, '-', ''), 1, 6); end if;
  base := left(base, 16);
  candidate := base;
  while exists (select 1 from public.profiles where username = candidate) loop
    n := n + 1; candidate := base || n::text;
  end loop;
  insert into public.profiles (id, username, display_name)
  values (new.id, candidate, left(coalesce(new.raw_user_meta_data->>'name', candidate), 40));
  return new;
end $$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- 2. Collection de chaque utilisateur ----------
create table if not exists public.entries (
  user_id      uuid not null references auth.users(id) on delete cascade,
  item_id      text not null check (char_length(item_id) <= 200),
  entry        jsonb not null check (octet_length(entry::text) < 500000),
  catalog_item jsonb check (octet_length(catalog_item::text) < 100000),
  updated_at   timestamptz not null default now(),
  primary key (user_id, item_id)
);
alter table public.entries enable row level security;

drop policy if exists "chacun sa collection" on public.entries;
drop policy if exists "entries: select" on public.entries;
drop policy if exists "entries: insert" on public.entries;
drop policy if exists "entries: update" on public.entries;
drop policy if exists "entries: delete" on public.entries;
create policy "entries: select" on public.entries for select to authenticated using ((select auth.uid()) = user_id);
create policy "entries: insert" on public.entries for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "entries: update" on public.entries for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "entries: delete" on public.entries for delete to authenticated using ((select auth.uid()) = user_id);
revoke all on public.entries from authenticated;
grant select, insert, update, delete on public.entries to authenticated;

-- Horodatage serveur (le client ne peut pas tricher) + quota de 5000 éléments par compte
create or replace function public.entries_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := clock_timestamp();
  if tg_op = 'INSERT'
     and not exists (select 1 from public.entries where user_id = new.user_id and item_id = new.item_id)
     and (select count(*) from public.entries where user_id = new.user_id) >= 5000 then
    raise exception 'Limite de 5000 éléments par compte atteinte' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke execute on function public.entries_guard() from public, anon, authenticated;
drop trigger if exists entries_guard on public.entries;
create trigger entries_guard before insert or update on public.entries
  for each row execute function public.entries_guard();

-- Empreinte légère de la collection : permet de savoir si quelque chose a changé sans tout télécharger
create or replace function public.my_entries_signature() returns text
language sql stable set search_path = '' as $$
  select coalesce(md5(string_agg(item_id || ':' || updated_at::text, ',' order by item_id)), '') || ':' || count(*)::text
  from public.entries where user_id = (select auth.uid())
$$;
revoke execute on function public.my_entries_signature() from public, anon;
grant execute on function public.my_entries_signature() to authenticated;

-- ---------- 3. Amis ----------
create table if not exists public.friendships (
  id         bigint generated always as identity primary key,
  requester  uuid not null references public.profiles(id) on delete cascade,
  addressee  uuid not null references public.profiles(id) on delete cascade,
  status     text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  check (requester <> addressee)
);
create unique index if not exists friendships_pair on public.friendships (least(requester, addressee), greatest(requester, addressee));
create index if not exists friendships_addressee on public.friendships (addressee);
create index if not exists friendships_requester on public.friendships (requester);
alter table public.friendships enable row level security;

drop policy if exists "amis: voir les siennes" on public.friendships;
create policy "amis: voir les siennes" on public.friendships for select to authenticated
  using ((select auth.uid()) in (requester, addressee));
drop policy if exists "amis: demander" on public.friendships;
create policy "amis: demander" on public.friendships for insert to authenticated
  with check ((select auth.uid()) = requester and status = 'pending');
drop policy if exists "amis: accepter" on public.friendships;
create policy "amis: accepter" on public.friendships for update to authenticated
  using ((select auth.uid()) = addressee and status = 'pending') with check ((select auth.uid()) = addressee and status = 'accepted');
drop policy if exists "amis: supprimer" on public.friendships;
create policy "amis: supprimer" on public.friendships for delete to authenticated
  using ((select auth.uid()) in (requester, addressee));
revoke all on public.friendships from authenticated;
grant select, insert, delete on public.friendships to authenticated;
grant update (status) on public.friendships to authenticated;   -- impossible de réécrire requester/addressee

create or replace function public.friendships_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.friendships where requester = new.requester) >= 200 then
    raise exception 'Trop de demandes d''amis' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke execute on function public.friendships_guard() from public, anon, authenticated;
drop trigger if exists friendships_guard on public.friendships;
create trigger friendships_guard before insert on public.friendships
  for each row execute function public.friendships_guard();

create or replace function public.is_friend(other uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.friendships f
    where f.status = 'accepted'
      and ((f.requester = (select auth.uid()) and f.addressee = other)
        or (f.addressee = (select auth.uid()) and f.requester = other)))
$$;
revoke execute on function public.is_friend(uuid) from public, anon;
grant execute on function public.is_friend(uuid) to authenticated;

-- Recherche par pseudo EXACT (pas de liste d'utilisateurs consultable)
create or replace function public.find_user(p_username text) returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.profiles where username = lower(trim(p_username)) and id <> (select auth.uid())
$$;
revoke execute on function public.find_user(text) from public, anon;
grant execute on function public.find_user(text) to authenticated;

create or replace function public.my_friendships()
returns table (friendship_id bigint, status text, incoming boolean, other_id uuid, username text, display_name text)
language sql stable security definer set search_path = '' as $$
  select f.id, f.status, (f.addressee = (select auth.uid())), p.id, p.username, p.display_name
  from public.friendships f
  join public.profiles p on p.id = case when f.requester = (select auth.uid()) then f.addressee else f.requester end
  where (select auth.uid()) in (f.requester, f.addressee)
  order by f.status, p.username
$$;
revoke execute on function public.my_friendships() from public, anon;
grant execute on function public.my_friendships() to authenticated;

-- Manquants d'un ami : uniquement titre/plateforme/type, jamais les photos ni les « J'ai »
drop function if exists public.friend_wishlist(uuid);  -- le type de retour a changé (colonne format)
create function public.friend_wishlist(friend uuid)
returns table (item_id text, title text, platform text, category text, brand text, year int, is_collector boolean, format text)
language sql stable security definer set search_path = '' as $$
  select e.item_id,
         left(coalesce(e.catalog_item->>'title', ''), 120),
         left(coalesce(e.catalog_item->>'platform', ''), 60),
         case when e.catalog_item->>'category' = 'console' then 'console' else 'game' end,
         left(coalesce(e.catalog_item->>'brand', 'Autre'), 20),
         case when (e.catalog_item->>'year') ~ '^[0-9]{4}$' then (e.catalog_item->>'year')::int end,
         coalesce((e.catalog_item->>'isCollector')::boolean, false),
         case when e.entry->>'format' in ('loose', 'boxed', 'complete') then e.entry->>'format' end
  from public.entries e
  where e.user_id = friend and e.entry->>'status' = 'missing' and public.is_friend(friend)
  order by 3, 2
  limit 1000
$$;
revoke execute on function public.friend_wishlist(uuid) from public, anon;
grant execute on function public.friend_wishlist(uuid) to authenticated;

-- ---------- 4. Partage direct de manquants entre amis ----------
create table if not exists public.shares (
  id         bigint generated always as identity primary key,
  sender     uuid not null references public.profiles(id) on delete cascade,
  recipient  uuid not null references public.profiles(id) on delete cascade,
  message    text check (char_length(message) <= 280),
  items      jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) <= 500 and octet_length(items::text) < 200000),
  created_at timestamptz not null default now(),
  read_at    timestamptz,
  check (sender <> recipient)
);
create index if not exists shares_recipient on public.shares (recipient, created_at desc);
create index if not exists shares_sender on public.shares (sender, created_at desc);
alter table public.shares enable row level security;

drop policy if exists "partage: voir les siens" on public.shares;
create policy "partage: voir les siens" on public.shares for select to authenticated
  using ((select auth.uid()) in (sender, recipient));
drop policy if exists "partage: envoyer à un ami" on public.shares;
create policy "partage: envoyer à un ami" on public.shares for insert to authenticated
  with check ((select auth.uid()) = sender and public.is_friend(recipient));
drop policy if exists "partage: marquer lu" on public.shares;
create policy "partage: marquer lu" on public.shares for update to authenticated
  using ((select auth.uid()) = recipient) with check ((select auth.uid()) = recipient);
drop policy if exists "partage: supprimer" on public.shares;
create policy "partage: supprimer" on public.shares for delete to authenticated
  using ((select auth.uid()) in (sender, recipient));
revoke all on public.shares from authenticated;
grant select, insert, delete on public.shares to authenticated;
grant update (read_at) on public.shares to authenticated;

create or replace function public.shares_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.shares where sender = new.sender and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'Trop de partages : réessaie plus tard' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke execute on function public.shares_guard() from public, anon, authenticated;
drop trigger if exists shares_guard on public.shares;
create trigger shares_guard before insert on public.shares
  for each row execute function public.shares_guard();

create or replace function public.my_inbox()
returns table (id bigint, sender_username text, sender_name text, message text, items jsonb, created_at timestamptz, read_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select s.id, p.username, p.display_name, s.message, s.items, s.created_at, s.read_at
  from public.shares s join public.profiles p on p.id = s.sender
  where s.recipient = (select auth.uid())
  order by s.created_at desc limit 20
$$;
revoke execute on function public.my_inbox() from public, anon;
grant execute on function public.my_inbox() to authenticated;

create or replace function public.my_unread_count() returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.shares where recipient = (select auth.uid()) and read_at is null
$$;
revoke execute on function public.my_unread_count() from public, anon;
grant execute on function public.my_unread_count() to authenticated;
