-- Tests de sécurité de schema.sql : on joue plusieurs utilisateurs avec les vrais rôles Postgres.
create schema if not exists t;
grant usage on schema t to anon, authenticated;
create or replace function t.ok(c boolean, msg text) returns void language plpgsql as
  $$ begin if c is not true then raise exception 'ECHEC : %', msg; end if; raise notice 'OK   %', msg; end $$;
create or replace function t.n(q text) returns int language plpgsql as
  $$ declare r int; begin execute 'select count(*) from (' || q || ') s' into r; return r; end $$;
create or replace function t.fails(q text) returns boolean language plpgsql as
  $$ begin execute q; return false; exception when others then return true; end $$;
grant execute on all functions in schema t to anon, authenticated;

do $$
declare
  a uuid := '00000000-0000-0000-0000-00000000000a';
  b uuid := '00000000-0000-0000-0000-00000000000b';
  c uuid := '00000000-0000-0000-0000-00000000000c';
  d uuid := '00000000-0000-0000-0000-00000000000d';
  sig1 text; sig2 text; fid bigint; found uuid;
begin
  -- ===== inscription : profils créés par le trigger =====
  insert into auth.users(id, email, raw_user_meta_data) values
    (a, 'a@x.io', '{"username":"Alice!!"}'),
    (b, 'b@x.io', '{"username":"bob"}'),
    (c, 'c@x.io', '{"username":"carol"}'),
    (d, 'd@x.io', '{"username":"bob"}');
  perform t.ok((select username from public.profiles where id = a) = 'alice', 'pseudo nettoyé (Alice!! -> alice)');
  perform t.ok((select username from public.profiles where id = d) = 'bob1', 'pseudo en double rendu unique (bob -> bob1)');
  perform t.ok(t.fails($q$ insert into public.profiles(id, username) values (gen_random_uuid(), 'x y') $q$), 'pseudo invalide refusé par contrainte');

  -- ===== visiteur non connecté : aucun accès =====
  execute 'set local role anon';
  perform t.ok(t.fails('select * from public.entries'), 'anon : entries inaccessible');
  perform t.ok(t.fails('select * from public.profiles'), 'anon : profiles inaccessible');
  perform t.ok(t.fails('select * from public.friendships'), 'anon : friendships inaccessible');
  perform t.ok(t.fails('select * from public.shares'), 'anon : shares inaccessible');
  perform t.ok(t.fails('select public.find_user(''bob'')'), 'anon : find_user interdit');
  perform t.ok(t.fails('select * from public.my_inbox()'), 'anon : my_inbox interdit');
  execute 'reset role';

  -- ===== isolation des collections =====
  perform set_config('request.jwt.claim.sub', a::text, true); execute 'set local role authenticated';
  insert into public.entries(user_id, item_id, entry, catalog_item, updated_at) values
    (a, 'g1', '{"status":"missing","format":"complete","image":"data:image/jpeg;base64,SECRET"}', '{"title":"Pokémon X","platform":"Nintendo 3DS","category":"game","brand":"Nintendo","year":2013,"isCollector":false}', '2000-01-01'),
    (a, 'g2', '{"status":"owned"}', '{"title":"Tetris","platform":"Game Boy","category":"game"}', now()),
    (a, 'c1', '{"status":"missing","format":"<script>"}', '{"title":"Game Boy Color","platform":"Game Boy Color","category":"console","brand":"Nintendo","year":"1998","isCollector":true}', now());
  perform t.ok((select updated_at from public.entries where item_id = 'g1') > now() - interval '1 minute', 'horodatage imposé par le serveur (updated_at falsifié ignoré)');
  perform t.ok(t.n('select 1 from public.entries') = 3, 'Alice voit ses 3 éléments');
  sig1 := public.my_entries_signature();

  perform set_config('request.jwt.claim.sub', b::text, true);
  perform t.ok(t.n('select 1 from public.entries') = 0, 'Bob ne voit aucun élément d''Alice');
  perform t.ok(t.fails($q$ insert into public.entries(user_id,item_id,entry) values ('00000000-0000-0000-0000-00000000000a','h','{}') $q$), 'Bob ne peut pas écrire dans la collection d''Alice');
  update public.entries set entry = '{"status":"owned"}' where user_id = a;
  perform t.ok((select count(*) from public.entries) = 0, 'Bob ne peut pas modifier celle d''Alice (0 ligne touchée)');
  delete from public.entries where user_id = a;
  perform set_config('request.jwt.claim.sub', a::text, true);
  perform t.ok(t.n('select 1 from public.entries') = 3, 'rien n''a été supprimé par Bob');

  update public.entries set entry = '{"status":"owned"}' where item_id = 'g1';
  sig2 := public.my_entries_signature();
  perform t.ok(sig1 is distinct from sig2, 'l''empreinte de collection change après une modification');
  update public.entries set entry = '{"status":"missing","format":"complete","image":"data:image/jpeg;base64,SECRET"}' where item_id = 'g1';

  -- ===== amis : demande, acceptation, visibilité =====
  found := public.find_user('BOB');
  perform t.ok(found = b, 'find_user trouve un pseudo exact (insensible à la casse)');
  perform t.ok(public.find_user('alice') is null, 'find_user ne renvoie pas soi-même');
  perform t.ok(public.find_user('inconnu') is null, 'find_user : inconnu => null');
  perform t.ok(t.n('select 1 from public.friend_wishlist(''' || b || ''')') = 0, 'sans amitié : pas d''accès à la liste de Bob');
  insert into public.friendships(requester, addressee) values (a, b);
  perform t.ok(t.n('select 1 from public.friend_wishlist(''' || b || ''')') = 0, 'demande en attente : toujours pas d''accès');
  perform t.ok(t.fails(format('insert into public.friendships(requester, addressee) values (%L, %L)', a, b)), 'doublon de demande refusé');
  update public.friendships set status = 'accepted';
  perform t.ok((select status from public.friendships) = 'pending', 'le demandeur ne peut pas s''auto-accepter');
  perform t.ok(t.fails(format('insert into public.friendships(requester, addressee, status) values (%L, %L, ''accepted'')', a, c)), 'impossible de créer une amitié déjà acceptée');

  perform set_config('request.jwt.claim.sub', b::text, true);
  perform t.ok(t.fails(format('insert into public.friendships(requester, addressee) values (%L, %L)', b, a)), 'demande inverse refusée (déjà en cours)');
  perform t.ok((select count(*) from public.my_friendships() where incoming and username = 'alice') = 1, 'Bob voit la demande entrante d''Alice');
  perform t.ok(t.fails('update public.friendships set requester = ''' || c || ''''), 'impossible de réécrire le demandeur (droit de colonne)');
  select id into fid from public.friendships limit 1;
  update public.friendships set status = 'accepted' where id = fid;
  perform t.ok((select status from public.friendships where id = fid) = 'accepted', 'Bob accepte la demande');

  insert into public.entries(user_id, item_id, entry, catalog_item) values (b, 'b1', '{"status":"missing"}', '{"title":"Zelda","platform":"Wii","category":"game"}');
  perform set_config('request.jwt.claim.sub', a::text, true);
  perform t.ok(t.n('select 1 from public.friend_wishlist(''' || b || ''')') = 1, 'amis : Alice voit le manquant de Bob');
  perform set_config('request.jwt.claim.sub', b::text, true);
  perform t.ok(t.n('select 1 from public.friend_wishlist(''' || a || ''')') = 2, 'amis : Bob voit les 2 manquants d''Alice (pas le « J''ai »)');
  perform t.ok((select count(*) from public.friend_wishlist(a) where title = 'Tetris') = 0, 'les éléments possédés restent privés');
  perform t.ok((select year from public.friend_wishlist(a) where item_id = 'c1') = 1998, 'année numérique en chaîne gérée');
  perform t.ok(to_jsonb((select f from public.friend_wishlist(a) f limit 1))::text not like '%SECRET%', 'aucune photo n''est exposée aux amis');
  perform t.ok((select format from public.friend_wishlist(a) where item_id = 'g1') = 'complete', 'le format recherché (Complet) est visible par l''ami');
  perform t.ok((select format from public.friend_wishlist(a) where item_id = 'c1') is null, 'un format invalide n''est jamais relayé tel quel (anti-injection)');

  perform set_config('request.jwt.claim.sub', c::text, true);
  perform t.ok(t.n('select 1 from public.friend_wishlist(''' || a || ''')') = 0, 'un non-ami ne voit rien');
  perform t.ok(t.n('select 1 from public.friendships') = 0, 'Carol ne voit pas les amitiés des autres');
  perform t.ok(t.fails(format('insert into public.friendships(requester, addressee) values (%L, %L)', a, c)), 'Carol ne peut pas forger une demande au nom d''Alice');

  -- ===== partage direct =====
  perform set_config('request.jwt.claim.sub', a::text, true);
  insert into public.shares(sender, recipient, message, items) values (a, b, 'Cherche ces jeux !', '[{"t":"Pokémon X","p":"3DS"}]');
  perform t.ok(t.fails(format('insert into public.shares(sender, recipient, items) values (%L, %L, ''[]'')', a, c)), 'partage vers un non-ami refusé');
  perform t.ok(t.fails(format('insert into public.shares(sender, recipient, items) values (%L, %L, ''[]'')', b, a)), 'impossible d''envoyer au nom d''un autre');
  perform t.ok(t.fails(format('insert into public.shares(sender, recipient, items) values (%L, %L, ''{"a":1}'')', a, b)), 'items doit être un tableau');
  perform set_config('request.jwt.claim.sub', b::text, true);
  perform t.ok(public.my_unread_count() = 1, 'Bob a 1 message non lu');
  perform t.ok((select sender_username from public.my_inbox() limit 1) = 'alice', 'la boîte de Bob affiche l''expéditeur');
  perform t.ok(t.fails('update public.shares set items = ''[]'''), 'le destinataire ne peut pas modifier le contenu');
  update public.shares set read_at = now();
  perform t.ok(public.my_unread_count() = 0, 'Bob marque comme lu');
  perform set_config('request.jwt.claim.sub', c::text, true);
  perform t.ok(t.n('select 1 from public.shares') = 0 and t.n('select 1 from public.my_inbox()') = 0, 'Carol ne lit pas les messages des autres');
  perform set_config('request.jwt.claim.sub', a::text, true);
  perform t.ok((select count(*) from public.shares) = 1, 'l''expéditeur voit ce qu''il a envoyé');
  for i in 1..29 loop insert into public.shares(sender, recipient, items) values (a, b, '[]'); end loop;
  perform t.ok(t.fails(format('insert into public.shares(sender, recipient, items) values (%L, %L, ''[]'')', a, b)), 'anti-spam : max 30 partages par heure');

  -- ===== quota de 5000 éléments =====
  perform set_config('request.jwt.claim.sub', d::text, true);
  insert into public.entries(user_id, item_id, entry) select d, 'g' || i, '{"status":"owned"}' from generate_series(1, 5000) i;
  perform t.ok(t.fails(format('insert into public.entries(user_id, item_id, entry) values (%L, ''trop'', ''{}'')', d)), 'quota : le 5001e élément est refusé');
  perform t.ok(not t.fails(format('insert into public.entries(user_id, item_id, entry) values (%L, ''g1'', ''{"status":"missing"}'') on conflict (user_id, item_id) do update set entry = excluded.entry', d)), 'quota : modifier un élément existant reste possible');
  perform t.ok(t.fails(format('insert into public.entries(user_id, item_id, entry) values (%L, ''x'', %L)', d, repeat('a', 600000))), 'taille max d''un élément');

  -- ===== suppression de compte : tout disparaît =====
  execute 'reset role';
  delete from auth.users where id = a;
  perform t.ok((select count(*) from public.entries where user_id = a) = 0 and (select count(*) from public.profiles where id = a) = 0
               and (select count(*) from public.friendships where a in (requester, addressee)) = 0, 'suppression de compte : données effacées en cascade');
end $$;
