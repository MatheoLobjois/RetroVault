/**
 * SupabaseCloudService - Comptes e-mail + collection stockée dans une base Postgres (Supabase).
 * Même interface que CloudService (Firebase) : init, signUp, signIn, signOut, push, remove, watch.
 * Table public.entries(user_id, item_id, entry jsonb, catalog_item jsonb) protégée par Row Level Security.
 */
import { SUPABASE_CONFIG } from '../config.js?v=4';

const SB_URL = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';
const POLL_MS = 15000;
const FR = [
  [/invalid login credentials/i, 'E-mail ou mot de passe incorrect.'],
  [/already registered/i, 'Cet e-mail a déjà un compte.'],
  [/at least \d+ characters|weak/i, 'Mot de passe trop court (6 caractères min.).'],
  [/valid email|invalid format/i, 'E-mail invalide.'],
  [/email not confirmed/i, "E-mail non confirmé : clique sur le lien reçu par mail."],
  [/rate limit/i, 'Trop de tentatives, réessaie dans quelques minutes.'],
  [/failed to fetch|network/i, 'Réseau indisponible.']
];
const frErr = (e) => new Error((FR.find(([re]) => re.test(e?.message || '')) || [])[1] || e?.message || 'Erreur inconnue');

export class SupabaseCloudService {
  constructor() {
    this.enabled = Boolean(SUPABASE_CONFIG.url && SUPABASE_CONFIG.anonKey);
    this.user = null;
    this.pending = 0;  // écritures en cours
    this.version = 0;  // change à chaque écriture (évite d'appliquer une lecture périmée)
  }

  static #map(u) { return u ? { uid: u.id, email: u.email, displayName: u.user_metadata?.name || '' } : null; }

  async init() {
    if (!this.enabled) return;
    const { createClient } = await import(SB_URL);
    this.sb = createClient(SUPABASE_CONFIG.url, SUPABASE_CONFIG.anonKey);
    const { data } = await this.sb.auth.getSession();
    this.user = SupabaseCloudService.#map(data.session?.user);
  }

  async signUp(name, email, password) {
    const { data, error } = await this.sb.auth.signUp({ email, password, options: { data: { name } } });
    if (error) throw frErr(error);
    if (!data.session) throw new Error('Compte créé ! Confirme ton e-mail (lien reçu), puis connecte-toi.');
    this.user = SupabaseCloudService.#map(data.user);
    return this.user;
  }

  async signIn(email, password) {
    const { data, error } = await this.sb.auth.signInWithPassword({ email, password });
    if (error) throw frErr(error);
    this.user = SupabaseCloudService.#map(data.user);
    return this.user;
  }

  async signOut() {
    await this.sb.auth.signOut();
    this.user = null;
  }

  async #write(fn) {
    this.pending++; this.version++;
    try {
      const { error } = await fn();
      if (error) throw frErr(error);
    } finally { this.pending--; this.version++; }
  }

  push(entry, catalogItem) {
    const item = catalogItem && { ...catalogItem, image: String(catalogItem.image || '').startsWith('data:') ? '' : catalogItem.image };
    const row = JSON.parse(JSON.stringify({
      user_id: this.user.uid, item_id: entry.itemId, entry, catalog_item: item || null, updated_at: new Date().toISOString()
    }));
    return this.#write(() => this.sb.from('entries').upsert(row, { onConflict: 'user_id,item_id' }));
  }

  remove(itemId) {
    return this.#write(() => this.sb.from('entries').delete().eq('user_id', this.user.uid).eq('item_id', itemId));
  }

  async #fetchAll() {
    const rows = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await this.sb.from('entries').select('entry,catalog_item')
        .eq('user_id', this.user.uid).order('item_id').range(from, from + 999);
      if (error) throw frErr(error);
      rows.push(...data);
      if (data.length < 1000) break;
    }
    return rows.map((r) => ({ entry: r.entry, catalogItem: r.catalog_item }));
  }

  /** Synchro quasi temps réel : relecture toutes les 15 s + au retour sur l'onglet. cb(docs) seulement si ça a changé. */
  watch(cb, onError) {
    let stopped = false;
    let last = null;
    const tick = async () => {
      if (stopped || this.pending > 0) return;
      const v = this.version;
      try {
        const docs = await this.#fetchAll();
        if (stopped || this.pending > 0 || v !== this.version) return; // lecture périmée
        const sig = JSON.stringify(docs.map((d) => [d.entry.itemId, d.entry.status, d.entry.updatedAt]));
        if (sig !== last) { last = sig; cb(docs); }
      } catch (e) { onError?.(e); }
    };
    const onVisible = () => { if (!document.hidden) tick(); };
    tick();
    const timer = setInterval(tick, POLL_MS);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', tick);
    return () => {
      stopped = true; clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', tick);
    };
  }
}
