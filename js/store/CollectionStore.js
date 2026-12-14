/**
 * CollectionStore - Relie la base interne `catalog_db` (alimentée par seed + API RAWG)
 * et la collection de chaque utilisateur `user_collections`.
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
      apiResults: [],
      loadingApi: false,
      apiError: '',
      sharedWishlist: null,
      activeTab: 'explore',
      filters: {
        search: '',
        status: 'all',    // 'all' | 'owned' | 'missing'
        category: 'all',  // 'all' | 'console' | 'game' | 'collector'
        brand: 'all'
      },
      settings: { rawgKey: '' }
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

  async init(sharedWishlist = null) {
    this.state.catalog = await this.catalogService.seedIfEmpty();
    await this.#loadUserData(this.state.activeUser.id);
    this.state.sharedWishlist = sharedWishlist;
    this.#notify();
  }

  async #loadUserData(userId) {
    this.state.userEntries = await this.storage.getUserEntries(userId);
    this.state.settings = await this.storage.getUserSettings(userId);
    this.state.apiResults = [];
    this.state.apiError = '';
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

  clearSharedWishlist() {
    this.state.sharedWishlist = null;
    history.replaceState(null, '', window.location.pathname);
    this.#notify();
  }

  async searchGamesApi(query) {
    const q = String(query || '').trim();
    if (q.length < 2) {
      this.state.apiResults = [];
      this.state.apiError = '';
      this.#notify();
      return;
    }

    const apiKey = this.state.settings.rawgKey;
    if (!apiKey) {
      this.state.apiResults = [];
      this.state.apiError = 'Ajoute une clé API RAWG.io dans Sauvegarde pour interroger l'API en ligne.';
      this.#notify();
      return;
    }

    this.state.loadingApi = true;
    this.state.apiError = '';
    this.#notify();

    try {
      const apiItems = await this.catalogService.searchApiAndCache(q, apiKey);
      this.state.catalog = await this.storage.getCatalog();
      this.state.apiResults = apiItems;
      this.state.loadingApi = false;
    } catch (err) {
      this.state.apiError = err.message || 'Erreur API';
      this.state.loadingApi = false;
    }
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
      priceLoose: extra.priceLoose || '',
      priceComplete: extra.priceComplete || '',
      updatedAt: new Date().toISOString()
    };
    await this.storage.saveUserEntry(entry);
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

  async saveSettings(newSettings) {
    await this.storage.saveUserSettings(this.state.activeUser.id, newSettings);
    this.state.settings = await this.storage.getUserSettings(this.state.activeUser.id);
    this.#notify();
  }
}
