/**
 * CatalogService - Recherche directe et sans configuration préalable pour tous les utilisateurs.
 * Combine :
 *  1. La base interne (`catalog_db`) + catalogue rétro intégré (jeux, consoles, collectors)
 *  2. L'API ouverte RAWG.io (sans étape de génération de clé requise par l'utilisateur)
 *     avec mise en cache automatique dans la BD interne.
 */
// Optionnel : clé gratuite sur https://rawg.io/apidocs (ajoute pochettes de jeux). Laisser vide = Wikidata seul (aucune clé requise).
const RAWG_KEY = '';
const WD_API = 'https://www.wikidata.org/w/api.php';

export const SEED_CATALOG = [
  { id: 'cat-pkmn-red', title: 'Pokémon Version Rouge', category: 'game', brand: 'Nintendo', platform: 'Game Boy', year: 1999, isCollector: false, image: '' },
  { id: 'cat-pkmn-blue', title: 'Pokémon Version Bleue', category: 'game', brand: 'Nintendo', platform: 'Game Boy', year: 1999, isCollector: false, image: '' },
  { id: 'cat-pkmn-yellow', title: 'Pokémon Version Jaune', category: 'game', brand: 'Nintendo', platform: 'Game Boy', year: 2000, isCollector: false, image: '' },
  { id: 'cat-pkmn-emerald', title: 'Pokémon Émeraude', category: 'game', brand: 'Nintendo', platform: 'Game Boy Advance', year: 2005, isCollector: false, image: '' },
  { id: 'cat-zelda-skyward-wii', title: 'The Legend of Zelda: Skyward Sword', category: 'game', brand: 'Nintendo', platform: 'Wii', year: 2011, isCollector: false, image: '' },
  { id: 'cat-zelda-skyward-hd', title: 'The Legend of Zelda: Skyward Sword HD', category: 'game', brand: 'Nintendo', platform: 'Nintendo Switch', year: 2021, isCollector: false, image: '' },
  { id: 'cat-zelda-oot-ce', title: 'The Legend of Zelda: Ocarina of Time Collector Edition', category: 'game', brand: 'Nintendo', platform: 'GameCube', year: 2003, isCollector: true, image: '' },
  { id: 'cat-gb-pikachu', title: 'Game Boy Color Édition Pikachu & Pichu', category: 'console', brand: 'Nintendo', platform: 'Game Boy Color', year: 2000, isCollector: true, image: '' },
  { id: 'cat-n64-pikachu', title: 'Nintendo 64 Édition Pikachu Bleue', category: 'console', brand: 'Nintendo', platform: 'Nintendo 64', year: 2000, isCollector: true, image: '' },
  { id: 'cat-snes-pal', title: 'Super Nintendo (SNES) PAL', category: 'console', brand: 'Nintendo', platform: 'SNES', year: 1992, isCollector: false, image: '' },
  { id: 'cat-md-1', title: 'Sega Mega Drive Model 1', category: 'console', brand: 'Sega', platform: 'Mega Drive', year: 1990, isCollector: false, image: '' },
  { id: 'cat-sonic-2', title: 'Sonic The Hedgehog 2', category: 'game', brand: 'Sega', platform: 'Mega Drive', year: 1992, isCollector: false, image: '' },
  { id: 'cat-dreamcast', title: 'Sega Dreamcast PAL', category: 'console', brand: 'Sega', platform: 'Dreamcast', year: 1999, isCollector: false, image: '' },
  { id: 'cat-atari-2600', title: 'Atari 2600 Woodgrain', category: 'console', brand: 'Atari', platform: 'Atari 2600', year: 1977, isCollector: false, image: '' },
  { id: 'cat-atari-et', title: 'E.T. the Extra-Terrestrial', category: 'game', brand: 'Atari', platform: 'Atari 2600', year: 1982, isCollector: true, image: '' }
];

export class CatalogService {
  constructor(storage) {
    this.storage = storage;
  }

  async seedIfEmpty() {
    const existing = await this.storage.getCatalog();
    if (existing.length === 0) {
      await this.storage.bulkSaveCatalog(SEED_CATALOG);
      return [...SEED_CATALOG];
    }
    return existing;
  }

  static inferBrand(text = '') {
    const p = String(text).toLowerCase();
    if (/sony|playstation|\bpsp\b|\bps[1-5]\b|vita/.test(p)) return 'Sony';
    if (/microsoft|xbox/.test(p)) return 'Microsoft';
    if (/sega|mega drive|genesis|dreamcast|saturn|master system|game gear|sonic/.test(p)) return 'Sega';
    if (/atari|lynx|jaguar/.test(p)) return 'Atari';
    if (/nintendo|game boy|\bsnes\b|\bnes\b|\bwii\b|switch|\bn64\b|\b3?ds\b|gamecube|pokémon|pokemon|zelda|mario|famicom/.test(p)) return 'Nintendo';
    return 'Autre';
  }

  async #fetchJson(url) {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } finally {
      clearTimeout(t);
    }
  }

  #wd(params) {
    const u = new URL(WD_API);
    Object.entries({ format: 'json', origin: '*', ...params }).forEach(([k, v]) => u.searchParams.set(k, v));
    return this.#fetchJson(u.toString());
  }

  /** Jeux ET consoles depuis Wikidata (gratuit, sans clé, CORS ouvert). */
  async searchWikidata(query) {
    const langs = ['fr', 'en'];
    const found = await Promise.all(langs.map((l) =>
      this.#wd({ action: 'wbsearchentities', search: query, language: l, uselang: l, type: 'item', limit: 30 })
        .then((r) => r.search || []).catch(() => [])));
    const picked = new Map();
    for (const hit of found.flat()) {
      if (!picked.has(hit.id) && /video game|jeu vidéo|game console|console de jeu|handheld|console portable|game system/i.test(hit.description || '')) {
        picked.set(hit.id, hit);
      }
    }
    const ids = [...picked.keys()].slice(0, 20);
    if (!ids.length) return [];

    const ents = (await this.#wd({ action: 'wbgetentities', ids: ids.join('|'), props: 'claims|labels', languages: 'fr|en' })).entities || {};
    const claim = (e, p) => e.claims?.[p]?.[0]?.mainsnak?.datavalue?.value;
    const linked = new Set();
    for (const e of Object.values(ents)) {
      for (const p of ['P400', 'P176', 'P123']) {
        const v = claim(e, p);
        if (v?.id) linked.add(v.id);
      }
    }
    let names = {};
    if (linked.size) {
      const l = (await this.#wd({ action: 'wbgetentities', ids: [...linked].slice(0, 50).join('|'), props: 'labels', languages: 'fr|en' })).entities || {};
      names = Object.fromEntries(Object.entries(l).map(([id, e]) => [id, e.labels?.fr?.value || e.labels?.en?.value || '']));
    }

    return ids.map((id) => {
      const e = ents[id];
      if (!e) return null;
      const title = e.labels?.fr?.value || e.labels?.en?.value || picked.get(id).label;
      const isConsole = /console|handheld|game system/i.test(picked.get(id).description || '');
      const date = claim(e, 'P577') || claim(e, 'P571');
      const year = date?.time ? Number(date.time.slice(1, 5)) : null;
      const img = claim(e, 'P18');
      const platform = isConsole ? title : (names[claim(e, 'P400')?.id] || 'Multi-plateforme');
      const maker = names[claim(e, 'P176')?.id] || names[claim(e, 'P123')?.id] || '';
      return {
        id: `wd-${id}`,
        title,
        category: isConsole ? 'console' : 'game',
        brand: CatalogService.inferBrand(`${maker} ${platform} ${title}`),
        platform,
        year: Number.isFinite(year) ? year : null,
        isCollector: /collector|limited|limitée|édition spéciale|special edition|steelbook|anniversar/i.test(title),
        image: typeof img === 'string' ? `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(img)}?width=400` : '',
        source: 'wikidata'
      };
    }).filter(Boolean);
  }

  /** Optionnel : RAWG (jeux uniquement), actif seulement si RAWG_KEY est renseignée. */
  async searchRawg(query) {
    if (!RAWG_KEY) return [];
    const data = await this.#fetchJson(`https://api.rawg.io/api/games?key=${encodeURIComponent(RAWG_KEY)}&search=${encodeURIComponent(query)}&page_size=12`);
    return (data.results || []).map((g) => {
      const platform = g.platforms?.[0]?.platform?.name || 'Multi-plateforme';
      return {
        id: `rawg-${g.id}`, title: g.name, category: 'game',
        brand: CatalogService.inferBrand(`${platform} ${g.name}`), platform,
        year: g.released ? Number(g.released.slice(0, 4)) : null,
        isCollector: /collector|limited|gold|deluxe|special edition/i.test(g.name),
        image: g.background_image || '', source: 'rawg.io'
      };
    });
  }

  /** Recherche externe (ne bloque jamais si une API est en panne) + cache dans catalog_db. */
  async searchExternal(query) {
    const q = String(query || '').trim();
    if (q.length < 2) return [];
    const [wd, rawg] = await Promise.all([this.searchWikidata(q).catch(() => []), this.searchRawg(q).catch(() => [])]);
    const mapped = [...wd, ...rawg];
    if (mapped.length) await this.storage.bulkSaveCatalog(mapped);
    return mapped;
  }
}
