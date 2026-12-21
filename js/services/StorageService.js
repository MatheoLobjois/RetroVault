/**
 * StorageService - Base de données interne (IndexedDB) avec repli en mémoire si le navigateur la bloque.
 * Stores :
 *  - users : comptes utilisateurs locaux
 *  - catalog_db : jeux / consoles / collectors (locale + cache API)
 *  - user_collections : collection par utilisateur (statut J'ai / Manquant, photo, état)
 * `fallbackReason` est non vide quand les données ne sont PAS conservées (stockage bloqué).
 */
const DB_NAME = 'RetroVaultInternalDB';
const DB_VERSION = 1;
const OPEN_TIMEOUT_MS = 4000;

export const STORES = {
  USERS: 'users',
  CATALOG: 'catalog_db',
  COLLECTIONS: 'user_collections'
};

const KEY_PATH = { users: 'id', catalog_db: 'id', user_collections: 'key' };

export class StorageService {
  constructor() {
    this.memory = null;
    this.fallbackReason = '';
    this.hooks = null; // { saved(entry), deleted(userId, itemId) } : synchro cloud
    this.dbPromise = this.#initDB().catch((err) => {
      this.fallbackReason = err?.message || 'IndexedDB indisponible';
      this.memory = Object.fromEntries(Object.values(STORES).map((s) => [s, new Map()]));
      return null;
    });
  }

  get mode() { return this.memory ? 'memory' : 'indexeddb'; }

  #initDB() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB indisponible dans ce navigateur'));
      const timer = setTimeout(() => reject(new Error('IndexedDB ne répond pas (navigation privée ou stockage du site bloqué ?)')), OPEN_TIMEOUT_MS);
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORES.USERS)) {
          db.createObjectStore(STORES.USERS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORES.CATALOG)) {
          const catStore = db.createObjectStore(STORES.CATALOG, { keyPath: 'id' });
          catStore.createIndex('title', 'title', { unique: false });
          catStore.createIndex('brand', 'brand', { unique: false });
          catStore.createIndex('category', 'category', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORES.COLLECTIONS)) {
          const colStore = db.createObjectStore(STORES.COLLECTIONS, { keyPath: 'key' });
          colStore.createIndex('userId', 'userId', { unique: false });
        }
      };
      req.onblocked = () => { clearTimeout(timer); reject(new Error('Base de données bloquée : ferme les autres onglets RetroVault.')); };
      req.onsuccess = () => { clearTimeout(timer); resolve(req.result); };
      req.onerror = () => { clearTimeout(timer); reject(req.error || new Error('Ouverture IndexedDB refusée')); };
    });
  }

  async #getAll(storeName) {
    const db = await this.dbPromise;
    if (!db) return [...this.memory[storeName].values()];
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async #put(storeName, value) {
    const db = await this.dbPromise;
    if (!db) { this.memory[storeName].set(value[KEY_PATH[storeName]], value); return value; }
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(value);
      tx.oncomplete = () => resolve(value);
      tx.onerror = () => reject(tx.error);
    });
  }

  async #delete(storeName, key) {
    const db = await this.dbPromise;
    if (!db) { this.memory[storeName].delete(key); return; }
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  /* --- Utilisateurs --- */
  getUsers() { return this.#getAll(STORES.USERS); }
  saveUser(user) { return this.#put(STORES.USERS, user); }

  /* --- Catalogue --- */
  getCatalog() { return this.#getAll(STORES.CATALOG); }
  saveCatalogItem(item) { return this.#put(STORES.CATALOG, item); }

  async bulkSaveCatalog(items) {
    const db = await this.dbPromise;
    if (!db) { for (const item of items) this.memory[STORES.CATALOG].set(item.id, item); return items; }
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORES.CATALOG, 'readwrite');
      const store = tx.objectStore(STORES.CATALOG);
      for (const item of items) store.put(item);
      tx.oncomplete = () => resolve(items);
      tx.onerror = () => reject(tx.error);
    });
  }

  async getCatalogItem(id) {
    const db = await this.dbPromise;
    if (!db) return this.memory[STORES.CATALOG].get(id) || null;
    return new Promise((resolve, reject) => {
      const req = db.transaction(STORES.CATALOG).objectStore(STORES.CATALOG).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  /* --- Collection par utilisateur --- */
  async getUserEntries(userId) {
    const all = await this.#getAll(STORES.COLLECTIONS);
    return all.filter((e) => e.userId === userId);
  }

  async saveUserEntry(entry, { silent = false } = {}) {
    const key = entry.key || `${entry.userId}::${entry.itemId}`;
    const saved = await this.#put(STORES.COLLECTIONS, { ...entry, key });
    if (!silent) this.hooks?.saved?.(saved);
    return saved;
  }

  async deleteUserEntry(userId, itemId, { silent = false } = {}) {
    await this.#delete(STORES.COLLECTIONS, `${userId}::${itemId}`);
    if (!silent) this.hooks?.deleted?.(userId, itemId);
  }
}
