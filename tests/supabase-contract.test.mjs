/* Contrat client : la VRAIE bibliothèque supabase-js (même version que le CDN) parle à un faux serveur PostgREST. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';

globalThis.document = { hidden: false, addEventListener() {}, removeEventListener() {} };
globalThis.window = { addEventListener() {}, removeEventListener() {} };
const { SupabaseCloudService } = await import('../js/services/SupabaseCloudService.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function backend() {
  const db = { entries: new Map(), friendships: [], shares: [], log: [] };
  let clock = 0;
  const json = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
  const cols = (row, select) => Object.fromEntries(select.split(',').map((c) => [c.trim(), row[c.trim()]]));
  const fetchMock = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    const method = (init.method || 'GET').toUpperCase();
    const body = init.body ? JSON.parse(init.body) : null;
    const q = url.searchParams;
    db.log.push(`${method} ${url.pathname}`);
    const path = url.pathname;
    if (path === '/auth/v1/token') {
      const user = { id: 'u1', email: 'moi@x.io', user_metadata: { name: 'Moi' }, aud: 'authenticated', app_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
      return json({ access_token: 'a.b.c', token_type: 'bearer', expires_in: 3600, refresh_token: 'r', user });
    }
    if (path.startsWith('/rest/v1/rpc/')) {
      const name = path.split('/').pop();
      db.log.push(`rpc:${name}:${JSON.stringify(body)}`);
      if (name === 'my_entries_signature') return json([...db.entries.values()].map((r) => `${r.item_id}:${r.updated_at}`).join('|') + `:${db.entries.size}`);
      if (name === 'find_user') return json(body.p_username === 'bob' ? 'u-bob' : null);
      if (name === 'my_friendships') return json([{ friendship_id: 1, status: 'accepted', incoming: false, other_id: 'u-bob', username: 'bob', display_name: 'Bob' }]);
      if (name === 'friend_wishlist') return json([{ item_id: 'x', title: 'Zelda', platform: 'Wii', category: 'game', brand: 'Nintendo', year: 2011, is_collector: false }]);
      if (name === 'my_inbox') return json([]);
      if (name === 'my_unread_count') return json(3);
    }
    if (path === '/rest/v1/entries') {
      const eq = (k) => (q.get(k) || '').replace(/^eq\./, '');
      if (method === 'POST') { // upsert
        assert.equal(q.get('on_conflict'), 'user_id,item_id');
        const r = { ...body, updated_at: `2026-12-17T10:00:${String(++clock).padStart(2, '0')}+00:00` };
        db.entries.set(r.item_id, r);
        return json([cols(r, q.get('select') || 'item_id')], 201);
      }
      if (method === 'DELETE') { db.entries.delete(eq('item_id')); return new Response(null, { status: 204 }); }
      if (method === 'GET') {
        assert.equal(eq('user_id'), 'u1', 'toujours filtré par utilisateur');
        let rows = [...db.entries.values()];
        const inF = q.get('item_id');
        if (inF?.startsWith('in.(')) { const ids = inF.slice(4, -1).split(',').map((x) => x.replace(/^"|"$/g, '')); rows = rows.filter((r) => ids.includes(r.item_id)); }
        const off = Number(q.get('offset') || 0), lim = Number(q.get('limit') || 1000);
        return json(rows.slice(off, off + lim).map((r) => cols(r, q.get('select'))));
      }
    }
    if (path === '/rest/v1/friendships') {
      if (method === 'POST') {
        if (db.friendships.some((f) => f.addressee === body.addressee)) return json({ code: '23505', message: 'duplicate key value violates unique constraint "friendships_pair"' }, 409);
        db.friendships.push(body); return new Response(null, { status: 201 });
      }
      if (method === 'PATCH') { db.friendships.push({ patched: body, where: q.get('id') }); return new Response(null, { status: 204 }); }
      if (method === 'DELETE') { db.friendships.push({ deleted: q.get('id') }); return new Response(null, { status: 204 }); }
    }
    if (path === '/rest/v1/shares') {
      if (method === 'POST') { db.shares.push(body); return new Response(null, { status: 201 }); }
      if (method === 'PATCH') { db.shares.push({ patched: body, where: q.get('id') }); return new Response(null, { status: 204 }); }
    }
    if (path === '/rest/v1/profiles' && method === 'GET') return json([{ username: 'moi', display_name: 'Moi' }]);
    return json({ message: `non géré : ${method} ${path}` }, 404);
  };
  return { db, fetchMock };
}

async function connect() {
  const { db, fetchMock } = backend();
  const s = new SupabaseCloudService();
  s.sb = createClient('https://projet.supabase.co', 'cle-anon-publique', { global: { fetch: fetchMock }, auth: { persistSession: false, autoRefreshToken: false } });
  await s.signIn('moi@x.io', 'motdepasse');
  return { s, db };
}

test('contrat : connexion, push (upsert), relecture par différences, suppression', async () => {
  const { s, db } = await connect();
  assert.equal(s.user.uid, 'u1');
  await s.push({ itemId: 'g1', status: 'missing' }, { id: 'g1', title: 'Pokémon X', image: 'data:image/jpeg;base64,AAA' });
  assert.equal(db.entries.get('g1').user_id, 'u1');
  assert.equal(db.entries.get('g1').catalog_item.image, '');
  assert.ok(s.known.get('g1'), 'horodatage serveur mémorisé');

  // un autre appareil ajoute une ligne ; ce client la récupère seule
  db.entries.set('g2', { user_id: 'u1', item_id: 'g2', entry: { itemId: 'g2', status: 'owned' }, catalog_item: null, updated_at: '2026-12-17T11:00:00+00:00' });
  const batches = [];
  const stop = s.watch((b) => batches.push(b));
  await sleep(1800); stop();
  assert.equal(batches.length, 1);
  assert.equal(batches[0].full, true);
  assert.deepEqual(batches[0].docs.map((d) => d.entry.itemId).sort(), ['g2'], 'g1 est déjà connu : seule la nouveauté est relue');

  await s.remove('g1');
  assert.ok(!db.entries.has('g1'));
});

test('contrat : amis (recherche exacte, demande, doublon, acceptation, retrait)', async () => {
  const { s, db } = await connect();
  await s.sendFriendRequest('@Bob');
  db.friendships.length = 0;
  await s.sendFriendRequest(' Bob ');
  assert.ok(db.log.filter((l) => l.startsWith('rpc:find_user:') && l.includes('"p_username":"bob"')).length === 2, '« @Bob » et « Bob » = pseudo « bob » (arobase, espaces et majuscules ignorés)');
  assert.deepEqual(db.friendships[0], { requester: 'u1', addressee: 'u-bob' });
  await assert.rejects(s.sendFriendRequest('bob'), /déjà/);
  await assert.rejects(s.sendFriendRequest('personne'), /Aucun utilisateur/);
  await s.acceptFriend(5);
  assert.deepEqual(db.friendships.at(-1), { patched: { status: 'accepted' }, where: 'eq.5' });
  await s.removeFriendship(5);
  assert.equal(db.friendships.at(-1).deleted, 'eq.5');
  assert.equal((await s.friendships())[0].username, 'bob');
  assert.equal((await s.friendWishlist('u-bob'))[0].title, 'Zelda');
});

test('contrat : partage de manquants, boîte de réception, profil', async () => {
  const { s, db } = await connect();
  const n = await s.shareMissing('u-bob', Array.from({ length: 600 }, (_, i) => ({ title: `Jeu ${i}`, platform: 'GB', category: 'game', brand: 'Nintendo', year: 1999, isCollector: i === 0, format: i === 0 ? 'complete' : undefined })), 'x'.repeat(500));
  assert.equal(n, 500, 'plafonné à 500 éléments');
  const sent = db.shares[0];
  assert.equal(sent.sender, 'u1'); assert.equal(sent.recipient, 'u-bob');
  assert.equal(sent.message.length, 280);
  assert.deepEqual(sent.items[0], { t: 'Jeu 0', p: 'GB', c: 'game', b: 'Nintendo', y: 1999, col: 1, f: 'complete' });
  assert.equal(sent.items[1].f, '', 'format absent = chaîne vide');
  assert.equal(await s.unreadCount(), 3);
  await s.markRead(9);
  assert.equal(db.shares.at(-1).where, 'eq.9');
  assert.equal((await s.myProfile()).username, 'moi');
});
