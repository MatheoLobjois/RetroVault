/**
 * SupabaseCloudService - Comptes e-mail, collection dans Postgres, amis et partage de manquants.
 * Même interface que CloudService (Firebase) pour la synchro : init, signUp, signIn, signOut, push, remove, watch.
 * Schéma et règles de sécurité : supabase/schema.sql (Row Level Security sur toutes les tables).
 *
 * Conçu pour beaucoup d'utilisateurs simultanés : la synchro ne télécharge jamais toute la collection à chaque tour.
 * Un tour = 1 appel RPC minuscule (empreinte). Si l'empreinte change, on ne relit que les lignes modifiées.
 */
import { SUPABASE_CONFIG } from '../config.js?v=13';
import { SYMBOLS, MAX_LENGTH } from '../passwordPolicy.js?v=13';

const SB_URL = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1/+esm';
const POLL_MS = 20000;
const JITTER_MS = 5000; // évite que tous les clients interrogent au même instant
const PAGE = 1000;
const CHUNK = 50;

const FR = [
  [/invalid login credentials/i, 'E-mail ou mot de passe incorrect.'],
  [/already registered|already been registered/i, 'Cet e-mail a déjà un compte.'],
  [/valid email|invalid format|unable to validate email/i, 'E-mail invalide.'],
  [/email not confirmed/i, 'E-mail non confirmé : clique sur le lien reçu par mail.'],
  [/rate limit|too many/i, 'Trop de tentatives, réessaie dans quelques minutes.'],
  [/duplicate key|23505/i, 'Demande déjà en cours, ou vous êtes déjà amis.'],
  [/row-level security|violates row-level|permission denied/i, 'Action non autorisée (êtes-vous bien amis ?).'],
  [/failed to fetch|network/i, 'Réseau indisponible.']
];

/** Traduit une erreur Supabase en message clair ; les erreurs inconnues restent lisibles (texte d'origine). */
function frMessage(e) {
  const raw = String(e?.message || '');
  let m;
  if (/at least one character of each/i.test(raw)) return `Mot de passe refusé : il faut une minuscule, une majuscule, un chiffre et un symbole parmi ${SYMBOLS.split('').join(' ')} (les accents, € et § ne comptent pas comme symboles).`;
  if ((m = raw.match(/at least (\d+) characters/i))) return `Mot de passe trop court : ${m[1]} caractères minimum.`;
  if (/password/i.test(raw) && /longer than|at most|too long|72/i.test(raw)) return `Mot de passe trop long : ${MAX_LENGTH} caractères maximum.`;
  if (/known to be weak|pwned|leaked|compromised/i.test(raw)) return 'Ce mot de passe figure dans une fuite de données connue : choisis-en un autre.';
  if (/different from the old password/i.test(raw)) return "Le nouveau mot de passe doit être différent de l'ancien.";
  const hit = FR.find(([re]) => re.test(`${raw} ${e?.code || ''}`));
  return hit ? hit[1] : (raw || 'Erreur inconnue');
}
const frErr = (e) => new Error(frMessage(e));

/** Garde uniquement https://xxxx.supabase.co : un « /rest/v1/ » ou un « / » final collé par erreur est retiré. */
export function normalizeSupabaseUrl(url) {
  try { return new URL(String(url || '').trim()).origin; } catch { return ''; }
}

export class SupabaseCloudService {
  constructor() {
    this.baseUrl = normalizeSupabaseUrl(SUPABASE_CONFIG.url);
    if (SUPABASE_CONFIG.url && this.baseUrl && this.baseUrl !== String(SUPABASE_CONFIG.url).trim()) {
      console.warn(`SUPABASE_CONFIG.url corrigée : ${this.baseUrl} (garde seulement l'adresse du projet, sans /rest/v1/)`);
    }
    this.enabled = Boolean(this.baseUrl && SUPABASE_CONFIG.anonKey);
    this.supportsSocial = true;
    this.user = null;
    this.pending = 0;  // écritures en cours
    this.version = 0;  // change à chaque écriture (évite d'appliquer une lecture périmée)
    this.known = new Map(); // item_id -> updated_at (côté serveur) déjà synchronisés
  }

  static #map(u) { return u ? { uid: u.id, email: u.email, displayName: u.user_metadata?.name || '' } : null; }

  async init() {
    if (!this.enabled) return;
    const { createClient } = await import(SB_URL);
    this.sb = createClient(this.baseUrl, SUPABASE_CONFIG.anonKey);
    const { data } = await this.sb.auth.getSession();
    this.user = SupabaseCloudService.#map(data.session?.user);
  }

  async signUp(name, email, password) {
    const username = String(name).toLowerCase().replace(/[^a-z0-9_]/g, '');
    if (username.length < 3 || username.length > 20) throw new Error('Pseudo : 3 à 20 caractères (lettres, chiffres, _).');
    const { data, error } = await this.sb.auth.signUp({ email, password, options: { data: { name: String(name).slice(0, 40), username } } });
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
    this.known.clear();
  }

  /* ---------- Collection ---------- */
  async #write(fn) {
    this.pending++; this.version++;
    try {
      const res = await fn();
      if (res.error) throw frErr(res.error);
      return res.data;
    } finally { this.pending--; this.version++; }
  }

  async push(entry, catalogItem) {
    const item = catalogItem && { ...catalogItem, image: String(catalogItem.image || '').startsWith('data:') ? '' : catalogItem.image };
    const row = JSON.parse(JSON.stringify({ user_id: this.user.uid, item_id: entry.itemId, entry, catalog_item: item || null }));
    const data = await this.#write(() => this.sb.from('entries').upsert(row, { onConflict: 'user_id,item_id' }).select('item_id,updated_at'));
    if (data?.[0]) this.known.set(data[0].item_id, data[0].updated_at); // c'est notre propre écriture : pas besoin de la relire
  }

  async remove(itemId) {
    await this.#write(() => this.sb.from('entries').delete().eq('user_id', this.user.uid).eq('item_id', itemId));
    this.known.delete(itemId);
  }

  async #fetchIndex() {
    const rows = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await this.sb.from('entries').select('item_id,updated_at')
        .eq('user_id', this.user.uid).order('item_id').range(from, from + PAGE - 1);
      if (error) throw frErr(error);
      rows.push(...data);
      if (data.length < PAGE) break;
    }
    return rows;
  }

  async #fetchRows(ids) {
    const out = [];
    for (let i = 0; i < ids.length; i += CHUNK) {
      const { data, error } = await this.sb.from('entries').select('entry,catalog_item')
        .eq('user_id', this.user.uid).in('item_id', ids.slice(i, i + CHUNK));
      if (error) throw frErr(error);
      out.push(...data.map((r) => ({ entry: r.entry, catalogItem: r.catalog_item })));
    }
    return out;
  }

  /**
   * Synchro par différences : cb({ docs, removed, full }).
   * full = true au premier tour (docs = toute la collection), sinon docs = lignes modifiées, removed = ids supprimés.
   */
  watch(cb, onError) {
    let stopped = false;
    let lastSig = null;
    let timer = null;
    const tick = async () => {
      if (stopped || this.pending > 0 || (typeof document !== 'undefined' && document.hidden)) return;
      const v = this.version;
      try {
        const { data: sig, error } = await this.sb.rpc('my_entries_signature');
        if (error) throw frErr(error);
        if (stopped || this.pending > 0 || v !== this.version || sig === lastSig) return;
        const list = await this.#fetchIndex();
        const present = new Set(list.map((r) => r.item_id));
        const changed = list.filter((r) => this.known.get(r.item_id) !== r.updated_at).map((r) => r.item_id);
        const removed = [...this.known.keys()].filter((id) => !present.has(id));
        const docs = await this.#fetchRows(changed);
        if (stopped || this.pending > 0 || v !== this.version) return; // lecture périmée : on recommencera
        for (const r of list) this.known.set(r.item_id, r.updated_at);
        for (const id of removed) this.known.delete(id);
        const first = lastSig === null;
        lastSig = sig;
        cb({ docs, removed, full: first });
      } catch (e) { onError?.(e); }
    };
    const loop = () => {
      timer = setTimeout(async () => { await tick(); if (!stopped) loop(); }, POLL_MS + Math.random() * JITTER_MS);
    };
    const onVisible = () => { if (!document.hidden) tick(); };
    setTimeout(tick, Math.random() * 1500);
    loop();
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible);
    if (typeof window !== 'undefined') window.addEventListener('focus', tick);
    return () => {
      stopped = true; clearTimeout(timer);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible);
      if (typeof window !== 'undefined') window.removeEventListener('focus', tick);
    };
  }

  /* ---------- Amis et partage ---------- */
  async #rpc(name, args) {
    const { data, error } = await this.sb.rpc(name, args);
    if (error) throw frErr(error);
    return data;
  }

  async myProfile() {
    const { data, error } = await this.sb.from('profiles').select('username,display_name').eq('id', this.user.uid).maybeSingle();
    if (error) throw frErr(error);
    return data;
  }

  friendships() { return this.#rpc('my_friendships'); }

  async sendFriendRequest(username) {
    const clean = String(username || '').trim().replace(/^@+/, '').replace(/\s+/g, '').toLowerCase(); // « @Bob » = « bob »
    if (!/^[a-z0-9_]{3,20}$/.test(clean)) throw new Error('Pseudo invalide (3 à 20 caractères : lettres, chiffres, _).');
    const id = await this.#rpc('find_user', { p_username: clean });
    if (!id) throw new Error('Aucun utilisateur avec ce pseudo.');
    const { error } = await this.sb.from('friendships').insert({ requester: this.user.uid, addressee: id });
    if (error) throw frErr(error);
  }

  async acceptFriend(friendshipId) {
    const { error } = await this.sb.from('friendships').update({ status: 'accepted' }).eq('id', friendshipId);
    if (error) throw frErr(error);
  }

  async removeFriendship(friendshipId) {
    const { error } = await this.sb.from('friendships').delete().eq('id', friendshipId);
    if (error) throw frErr(error);
  }

  friendWishlist(friendId) { return this.#rpc('friend_wishlist', { friend: friendId }); }

  async shareMissing(recipientId, items, message = '') {
    const clean = items.slice(0, 500).map((i) => ({ t: i.title, p: i.platform, c: i.category, b: i.brand, y: i.year ?? null, col: i.isCollector ? 1 : 0, f: i.format || '' }));
    const { error } = await this.sb.from('shares').insert({
      sender: this.user.uid, recipient: recipientId, message: String(message || '').slice(0, 280) || null, items: clean
    });
    if (error) throw frErr(error);
    return clean.length;
  }

  inbox() { return this.#rpc('my_inbox'); }
  unreadCount() { return this.#rpc('my_unread_count'); }

  async markRead(shareId) {
    const { error } = await this.sb.from('shares').update({ read_at: new Date().toISOString() }).eq('id', shareId);
    if (error) throw frErr(error);
  }
}
