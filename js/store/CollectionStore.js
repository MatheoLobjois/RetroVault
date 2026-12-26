import { FORMAT_KEYS } from '../formats.js?v=13';
import { isHardwareTitle, cleanHardwareName } from '../hardware.js?v=13';

/**
 * CollectionStore - Relie la base interne `catalog_db` (seed + cache RAWG.io)
 * et la collection personnelle de chaque utilisateur (`user_collections`).
 */
export class CollectionStore {
  constructor(storage, catalogService, activeUser) {
    this.storage = storage;
    this.catalogService = catalogService;
    this.listeners = new Set();
    this.state = {
      activeUser,
      catalog: [],
      userEntries: [],
      searchSuggestions: [],
      loadingSearch: false,
      activeTab: 'explore',
      filters: {
        search: '',
        status: 'all',    // 'all' | 'owned' | 'missing'
        category: 'all',  // 'all' | 'console' | 'game' | 'collector'
        brand: 'all',
        format: 'all'     // 'all' | 'loose' | 'boxed' | 'complete' | 'none'
      }
    };
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  #notify() {
    for (const fn of this.listeners) fn(this.state);
  }

  getMergedCollection() {
    const catMap = new Map(this.state.catalog.map((c) => [c.id, c]));
    return this.state.userEntries
      .map((entry) => {
        const cat = catMap.get(entry.itemId);
        if (!cat) return null;
        return {
          ...cat,
          ...entry,
          id: cat.id,
          image: entry.image || cat.image || ''
        };
      })
      .filter(Boolean);
  }

  async init() {
    this.state.catalog = await this.catalogService.seedIfEmpty();
    await this.#loadUserData(this.state.activeUser.id);
    this.#notify();
  }

  async #loadUserData(userId) {
    this.state.userEntries = await this.storage.getUserEntries(userId);
    this.state.searchSuggestions = [];
    this.state.loadingSearch = false;
  }

  async reload() {
    this.state.catalog = await this.storage.getCatalog();
    await this.#loadUserData(this.state.activeUser.id);
    this.#notify();
  }

  async switchUser(user) {
    this.state.activeUser = user;
    await this.#loadUserData(user.id);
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

  resetFilters() {
    this.state.filters = { ...this.state.filters, status: 'all', category: 'all', brand: 'all', format: 'all' };
    this.#notify();
  }

  /**
   * Recherche directe :
   * 1. Filtre immédiatement depuis la BD interne `catalog_db`
   * 2. Interroge RAWG.io en direct et ajoute les trouvailles dans `catalog_db`
   */
  async searchCatalogAndApi(query) {
    const q = String(query || '').trim().toLowerCase();
    if (q.length < 2) {
      this.state.searchSuggestions = [];
      this.state.loadingSearch = false;
      this.#notify();
      return;
    }

    const ownedIds = new Set(this.state.userEntries.map((e) => e.itemId));
    const localMatches = this.state.catalog.filter(
      (c) => !ownedIds.has(c.id) && `${c.title} ${c.platform} ${c.brand}`.toLowerCase().includes(q)
    );

    this.state.searchSuggestions = localMatches;
    this.state.loadingSearch = true;
    this.#notify();

    const token = (this.searchToken = (this.searchToken || 0) + 1);
    const apiItems = await this.catalogService.searchExternal(q);
    if (token !== this.searchToken) return; // une recherche plus récente est en cours
    this.state.catalog = await this.storage.getCatalog();

    const combined = [...localMatches];
    const seenIds = new Set(combined.map((i) => i.id));
    for (const item of apiItems) {
      if (!ownedIds.has(item.id) && !seenIds.has(item.id)) {
        seenIds.add(item.id);
        combined.push(item);
      }
    }

    this.state.searchSuggestions = combined;
    this.state.loadingSearch = false;
    this.#notify();
  }

  async addOrSetStatus(catalogItem, status, extra = {}) {
    await this.storage.saveCatalogItem(catalogItem);
    this.state.catalog = await this.storage.getCatalog();

    const entry = {
      userId: this.state.activeUser.id,
      itemId: catalogItem.id,
      status,
      condition: extra.condition || (status === 'owned' ? 'Possédé' : 'Manquant'),
      image: extra.image || '',
      format: FORMAT_KEYS.includes(extra.format) ? extra.format : '',
      priceLoose: extra.priceLoose || '',
      priceBoxed: extra.priceBoxed || '',
      priceComplete: extra.priceComplete || '',
      updatedAt: new Date().toISOString()
    };
    await this.storage.saveUserEntry(entry);
    this.state.userEntries = await this.storage.getUserEntries(this.state.activeUser.id);
    this.state.searchSuggestions = this.state.searchSuggestions.filter((s) => s.id !== catalogItem.id);
    this.#notify();
  }

  /** Change à la main « console » / « jeu » (la fiche est resynchronisée en ligne, donc chez tes amis aussi). */
  async setCategory(itemId, category) {
    if (!['game', 'console'].includes(category)) return;
    const cat = this.state.catalog.find((c) => c.id === itemId);
    const entry = this.state.userEntries.find((e) => e.itemId === itemId);
    if (!cat || !entry || cat.category === category) return;
    await this.storage.saveCatalogItem({ ...cat, category });
    await this.storage.saveUserEntry({ ...entry, updatedAt: new Date().toISOString() }); // déclenche la synchro avec la fiche à jour
    this.state.catalog = await this.storage.getCatalog();
    this.state.userEntries = await this.storage.getUserEntries(this.state.activeUser.id);
    this.#notify();
  }

  /** Reclasse en « console » les éléments déjà importés qui sont clairement du matériel. Renvoie le nombre corrigé. */
  async autoClassify() {
    const merged = this.getMergedCollection();
    const sections = new Map();
    for (const i of merged) {
      const s = sections.get(i.platform || '') || { n: 0, hw: 0 };
      s.n += 1;
      if (isHardwareTitle(i.title)) s.hw += 1;
      sections.set(i.platform || '', s);
    }
    let changed = 0;
    for (const item of merged) {
      if (item.category === 'console') continue;
      const s = sections.get(item.platform || '');
      const hardware = isHardwareTitle(item.title) || /\bconsoles?\b/i.test(item.platform || '') || (s.n >= 3 && s.hw / s.n >= 0.85);
      if (!hardware) continue;
      const cat = this.state.catalog.find((c) => c.id === item.id);
      const entry = this.state.userEntries.find((e) => e.itemId === item.itemId);
      if (!cat || !entry) continue;
      await this.storage.saveCatalogItem({ ...cat, category: 'console', platform: cleanHardwareName(cat.title) || cat.platform });
      await this.storage.saveUserEntry({ ...entry, updatedAt: new Date().toISOString() });
      changed += 1;
    }
    if (changed) {
      this.state.catalog = await this.storage.getCatalog();
      this.state.userEntries = await this.storage.getUserEntries(this.state.activeUser.id);
      this.#notify();
    }
    return changed;
  }

  async setFormat(itemId, format) {
    const current = this.state.userEntries.find((e) => e.itemId === itemId);
    if (!current) return;
    await this.storage.saveUserEntry({ ...current, format: FORMAT_KEYS.includes(format) ? format : '', updatedAt: new Date().toISOString() });
    this.state.userEntries = await this.storage.getUserEntries(this.state.activeUser.id);
    this.#notify();
  }

  async toggleStatus(itemId) {
    const current = this.state.userEntries.find((e) => e.itemId === itemId);
    if (!current) return;
    const nextStatus = current.status === 'owned' ? 'missing' : 'owned';
    await this.storage.saveUserEntry({
      ...current,
      status: nextStatus,
      updatedAt: new Date().toISOString()
    });
    this.state.userEntries = await this.storage.getUserEntries(this.state.activeUser.id);
    this.#notify();
  }

  async removeFromCollection(itemId) {
    await this.storage.deleteUserEntry(this.state.activeUser.id, itemId);
    this.state.userEntries = await this.storage.getUserEntries(this.state.activeUser.id);
    this.#notify();
  }

  async importParsedList(parsedPairs) {
    parsedPairs = parsedPairs.slice(0, 5000); // garde-fou : évite de figer le navigateur
    for (const { catalogItem, entry } of parsedPairs) {
      await this.storage.saveCatalogItem(catalogItem);
      await this.storage.saveUserEntry({
        ...entry,
        userId: this.state.activeUser.id
      });
    }
    this.state.catalog = await this.storage.getCatalog();
    this.state.userEntries = await this.storage.getUserEntries(this.state.activeUser.id);
    this.#notify();
  }
}
