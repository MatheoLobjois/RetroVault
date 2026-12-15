/**
 * StorageService - Base de données interne complète (IndexedDB)
 * Stores :
 *  - users : comptes utilisateurs & authentification locale
 *  - catalog_db : base de données jeux / consoles / collectors (locale + cache API)
 *  - user_collections : collection par utilisateur (statut J'ai / Manquant, photo, état)
 */
const DB_NAME = 'RetroVaultInternalDB';
const DB_VERSION = 1;

export const STORES = {
  USERS: 'users',
  CATALOG: 'catalog_db',
  COLLECTIONS: 'user_collections'
};

export class StorageService {
  constructor() {
    this.dbPromise = this.#initDB();
  }

  #initDB() {
    return new Promise((resolve, reject) => {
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
      req.onblocked = () => reject(new Error('Base de données bloquée : ferme les autres onglets RetroVault.'));
      setTimeout(() => reject(new Error('IndexedDB ne répond pas (navigation privée ou stockage bloqué ?)')), 8000);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async #getAll(storeName) {
    const db = await this.dbPromise;
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async #put(storeName, value) {
    const db = await this.dbPromise;
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(value);
      tx.oncomplete = () => resolve(value);
      tx.onerror = () => reject(tx.error);
    });
  }

  async #delete(storeName, key) {
    const db = await this.dbPromise;
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  /* --- Utilisateurs (BD interne) --- */
  getUsers() { return this.#getAll(STORES.USERS); }
  saveUser(user) { return this.#put(STORES.USERS, user); }

  /* --- Base de données catalogue (BD interne) --- */
  getCatalog() { return this.#getAll(STORES.CATALOG); }
  saveCatalogItem(item) { return this.#put(STORES.CATALOG, item); }
  async bulkSaveCatalog(items) {
    const db = await this.dbPromise;
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORES.CATALOG, 'readwrite');
      const store = tx.objectStore(STORES.CATALOG);
      for (const item of items) store.put(item);
      tx.oncomplete = () => resolve(items);
      tx.onerror = () => reject(tx.error);
    });
  }

  /* --- Collection par utilisateur (BD interne) --- */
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

  async getCatalogItem(id) {
    const db = await this.dbPromise;
    return new Promise((resolve, reject) => {
      const req = db.transaction(STORES.CATALOG).objectStore(STORES.CATALOG).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }
}
