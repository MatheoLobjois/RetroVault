/**
 * StorageService - Persistance locale multi-utilisateur via IndexedDB
 * Chaque utilisateur a son propre store isolé (`items_<userId>`).
 */
const DB_NAME = 'RetroVaultDB';
const DB_VERSION = 2;

export class StorageService {
  constructor(userId = 'user-default') {
    this.userId = userId;
    this.dbPromise = this.#initDB();
  }

  setUserId(userId) {
    this.userId = userId;
  }

  #storeName() {
    return `items_${this.userId}`;
  }

  #initDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains('items_user-default')) {
          db.createObjectStore('items_user-default', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(this.#storeName())) {
          db.createObjectStore(this.#storeName(), { keyPath: 'id' });
        }
      };
      req.onsuccess = async () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(this.#storeName())) {
          db.close();
          const nextVer = db.version + 1;
          const upReq = indexedDB.open(DB_NAME, nextVer);
          upReq.onupgradeneeded = (ev) => {
            const upDb = ev.target.result;
            if (!upDb.objectStoreNames.contains(this.#storeName())) {
              upDb.createObjectStore(this.#storeName(), { keyPath: 'id' });
            }
          };
          upReq.onsuccess = () => resolve(upReq.result);
          upReq.onerror = () => reject(upReq.error);
          return;
        }
        resolve(db);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async getAllItems() {
    const db = await this.dbPromise;
    return new Promise((resolve, reject) => {
      const tx = db.transaction(this.#storeName(), 'readonly');
      const req = tx.objectStore(this.#storeName()).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async saveItem(item) {
    const db = await this.dbPromise;
    return new Promise((resolve, reject) => {
      const tx = db.transaction(this.#storeName(), 'readwrite');
      tx.objectStore(this.#storeName()).put(item);
      tx.oncomplete = () => resolve(item);
      tx.onerror = () => reject(tx.error);
    });
  }

  async deleteItem(id) {
    const db = await this.dbPromise;
    return new Promise((resolve, reject) => {
      const tx = db.transaction(this.#storeName(), 'readwrite');
      tx.objectStore(this.#storeName()).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async replaceAllItems(items) {
    const db = await this.dbPromise;
    return new Promise((resolve, reject) => {
      const tx = db.transaction(this.#storeName(), 'readwrite');
      const store = tx.objectStore(this.#storeName());
      store.clear();
      for (const item of items) {
        store.put(item);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  #settingsKey() {
    return `retrovault_settings_${this.userId}`;
  }

  getSettings() {
    try {
      return JSON.parse(localStorage.getItem(this.#settingsKey())) || { rawgKey: '' };
    } catch {
      return { rawgKey: '' };
    }
  }

  saveSettings(settings) {
    localStorage.setItem(this.#settingsKey(), JSON.stringify(settings));
  }
}
