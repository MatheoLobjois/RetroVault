/**
 * CollectionStore - État réactif centralisé par utilisateur
 */
import { STARTER_CATALOG } from '../services/CatalogService.js';

export class CollectionStore {
  constructor(storageService, activeUser) {
    this.storage = storageService;
    this.listeners = new Set();
    this.state = {
      activeUser,
      items: [],
      onlineResults: [],
      sharedWishlist: null,
      activeTab: 'explore', // 'explore' | 'backup'
      filters: {
        search: '',
        status: 'all',    // 'all' | 'owned' | 'missing'
        category: 'all',  // 'all' | 'console' | 'game' | 'collector'
        brand: 'all'
      },
      settings: this.storage.getSettings(),
      loadingOnline: false
    };
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  #notify() {
    for (const fn of this.listeners) fn(this.state);
  }

  async switchUser(user, sharedWishlist = null) {
    this.state.activeUser = user;
    this.storage.setUserId(user.id);
    this.state.settings = this.storage.getSettings();
    this.state.onlineResults = [];
    this.state.filters = { ...this.state.filters, search: '' };
    await this.init(sharedWishlist);
  }

  async init(sharedWishlist = null) {
    let items = await this.storage.getAllItems();
    if (items.length === 0) {
      for (const seed of STARTER_CATALOG) {
        await this.storage.saveItem(seed);
      }
      items = [...STARTER_CATALOG];
    }
    this.state.items = items;
    this.state.sharedWishlist = sharedWishlist;
    this.#notify();
  }

  setTab(tab) {
    this.state.activeTab = tab;
    this.#notify();
  }

  setFilter(key, value) {
    this.state.filters = { ...this.state.filters, [key]: value };
    this.#notify();
  }

  setOnlineResults(results, loading = false) {
    this.state.onlineResults = results;
    this.state.loadingOnline = loading;
    this.#notify();
  }

  clearSharedWishlist() {
    this.state.sharedWishlist = null;
    history.replaceState(null, '', window.location.pathname);
    this.#notify();
  }

  async upsertItem(item) {
    const idx = this.state.items.findIndex((i) => i.id === item.id);
    if (idx >= 0) {
      this.state.items[idx] = item;
    } else {
      this.state.items.unshift(item);
    }
    await this.storage.saveItem(item);
    this.#notify();
  }

  async mergeParsedItems(parsedItems) {
    for (const incoming of parsedItems) {
      const existingIdx = this.state.items.findIndex(
        (existing) =>
          existing.title.toLowerCase() === incoming.title.toLowerCase() &&
          (existing.platform || '').toLowerCase() === (incoming.platform || '').toLowerCase()
      );
      if (existingIdx >= 0) {
        this.state.items[existingIdx] = {
          ...this.state.items[existingIdx],
          status: incoming.status,
          region: incoming.region || this.state.items[existingIdx].region,
          priceLoose: incoming.priceLoose || this.state.items[existingIdx].priceLoose,
          priceComplete: incoming.priceComplete || this.state.items[existingIdx].priceComplete,
          isCollector: incoming.isCollector || this.state.items[existingIdx].isCollector
        };
      } else {
        this.state.items.push(incoming);
      }
    }
    await this.storage.replaceAllItems(this.state.items);
    this.#notify();
  }

  async toggleStatus(id) {
    const item = this.state.items.find((i) => i.id === id);
    if (!item) return;
    const updated = { ...item, status: item.status === 'owned' ? 'missing' : 'owned' };
    await this.upsertItem(updated);
  }

  async removeItem(id) {
    this.state.items = this.state.items.filter((i) => i.id !== id);
    await this.storage.deleteItem(id);
    this.#notify();
  }

  async importItems(items) {
    await this.storage.replaceAllItems(items);
    this.state.items = items;
    this.#notify();
  }

  updateSettings(newSettings) {
    this.state.settings = { ...this.state.settings, ...newSettings };
    this.storage.saveSettings(this.state.settings);
    this.#notify();
  }
}
