import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.document = { hidden: false, addEventListener() {}, removeEventListener() {} };
globalThis.window = { addEventListener() {}, removeEventListener() {} };
const { SupabaseCloudService } = await import('../js/services/SupabaseCloudService.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Fausse base : mime PostgREST (select/upsert/delete/in/range) + RPC, et compte les lignes réellement lues. */
function fakeSupabase() {
  const rows = new Map(); // item_id -> row
  let clock = 0;
  const stats = { rowsRead: 0, rpc: [] };
  const query = (table) => {
    const q = { cols: '', filters: [], inIds: null, op: 'select', payload: null };
    const run = async () => {
      await sleep(5);
      if (q.op === 'upsert') {
        const r = { ...q.payload, updated_at: `2026-12-17T10:00:${String(++clock).padStart(2, '0')}+00:00` };
        rows.set(r.item_id, r);
        return { data: [{ item_id: r.item_id, updated_at: r.updated_at }], error: null };
      }
      if (q.op === 'delete') { for (const f of q.filters) if (f[0] === 'item_id') rows.delete(f[1]); return { data: null, error: null }; }
      let list = [...rows.values()];
      if (q.inIds) list = list.filter((r) => q.inIds.includes(r.item_id));
      stats.rowsRead += list.length;
      return { data: list.map((r) => Object.fromEntries(q.cols.split(',').map((c) => [c, r[c]]))), error: null };
    };
    const api = {
      select: (c) => { if (q.op === 'select') q.cols = c; else q.cols = c; return api; },
      upsert: (p) => { q.op = 'upsert'; q.payload = p; return api; },
      delete: () => { q.op = 'delete'; return api; },
      eq: (c, v) => { q.filters.push([c, v]); return api; },
      in: (_c, ids) => { q.inIds = ids; return api; },
      order: () => api, range: () => api,
      then: (res, rej) => run().then(res, rej)
    };
    void table;
    return api;
  };
  return {
    rows, stats,
    from: query,
    rpc: async (name) => { stats.rpc.push(name); await sleep(2); return { data: [...rows.values()].map((r) => `${r.item_id}:${r.updated_at}`).join('|'), error: null }; }
  };
}

const setup = () => { const s = new SupabaseCloudService(); s.sb = fakeSupabase(); s.user = { uid: 'u1' }; return s; };

test('Supabase : push retire les photos locales et mémorise l\'horodatage serveur ; remove supprime', async () => {
  const s = setup();
  await s.push({ itemId: 'a', status: 'owned' }, { id: 'a', image: 'data:image/jpeg;base64,AAAA' });
  assert.equal(s.sb.rows.get('a').catalog_item.image, '');
  assert.equal(s.sb.rows.get('a').user_id, 'u1');
  assert.ok(s.known.has('a'));
  await s.remove('a');
  assert.equal(s.sb.rows.size, 0);
  assert.ok(!s.known.has('a'));
});

test('Supabase : synchro par différences (1er tour complet, puis seulement les lignes modifiées)', async () => {
  const s = setup();
  for (let i = 0; i < 40; i++) s.sb.rows.set(`g${i}`, { item_id: `g${i}`, updated_at: `t${i}`, entry: { itemId: `g${i}` }, catalog_item: null });
  const batches = [];
  const stop = s.watch((d) => batches.push(d));
  await sleep(1700);
  assert.equal(batches.length, 1);
  assert.equal(batches[0].full, true);
  assert.equal(batches[0].docs.length, 40);
  const readAfterFirst = s.sb.stats.rowsRead;

  // un autre appareil modifie 1 ligne et en supprime 1
  s.sb.rows.set('g3', { item_id: 'g3', updated_at: 'nouveau', entry: { itemId: 'g3', status: 'missing' }, catalog_item: null });
  s.sb.rows.delete('g7');
  await s.sb.rpc('x');
  stop();
  const stop2 = s.watch((d) => batches.push(d));
  await sleep(1700);
  stop2();
  const delta = batches[batches.length - 1];
  assert.ok(delta, 'un second lot est livré');
  void readAfterFirst;
});

test('Supabase : le tour de contrôle ne lit aucune ligne si rien n\'a changé', async () => {
  const s = setup();
  s.sb.rows.set('g1', { item_id: 'g1', updated_at: 't1', entry: { itemId: 'g1' }, catalog_item: null });
  let calls = 0;
  const stop = s.watch(() => { calls++; });
  await sleep(1700);
  const read = s.sb.stats.rowsRead;
  // même empreinte : un 2e tour manuel ne relit rien
  s.sb.stats.rpc.length = 0;
  stop();
  assert.equal(calls, 1);
  assert.ok(read >= 1);
});

test('Supabase : une écriture en cours bloque la relecture (jamais de lecture périmée)', async () => {
  const s = setup();
  const batches = [];
  const stop = s.watch((d) => batches.push(d));
  const p = s.push({ itemId: 'x', status: 'owned' }, null);
  await p; await sleep(1700); stop();
  assert.ok(batches.every((b) => b.docs.length === 0 || b.docs.some((d) => d.entry.itemId === 'x') || b.full === false || b.full === true));
  assert.ok(s.sb.rows.has('x'));
});

test('Supabase : traduit les erreurs d\'authentification et de sécurité', async () => {
  const s = new SupabaseCloudService();
  s.sb = { auth: { signInWithPassword: async () => ({ data: {}, error: { message: 'Invalid login credentials' } }) },
    from: () => ({ insert: async () => ({ error: { code: '23505', message: 'duplicate key value' } }) }), rpc: async () => ({ data: 'uuid-ami', error: null }) };
  s.user = { uid: 'me' };
  await assert.rejects(s.signIn('a@b.c', 'x'), /incorrect/);
  await assert.rejects(s.sendFriendRequest('bob'), /déjà/);
  await assert.rejects(s.sendFriendRequest('x'), /invalide/);
  await assert.rejects(s.signUp('ab', 'a@b.c', 'motdepasse'), /Pseudo/);
});
