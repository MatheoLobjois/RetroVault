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
    if (/sega|mega drive|genesis|dreamcast|saturn|master system|game gear|\bsonic\b/.test(p)) return 'Sega';
    if (/atari|lynx|jaguar/.test(p)) return 'Atari';
    if (/nintendo|game boy|\bsnes\b|\bnes\b|\bwii\b|switch|\bn64\b|\b3?ds\b|gamecube|pokémon|pokemon|zelda|mario|famicom|ique player|panasonic q|virtual boy|wii u|dsi/.test(p)) return 'Nintendo';
    return 'Autre';
  }

  /**
   * Sépare un titre « paire » en deux jeux : « Pokémon X et Y » -> « Pokémon X » + « Pokémon Y ».
   * Ne coupe que si la description Wikidata est au pluriel (« jeux vidéo ») ou si les deux variantes sont des mots courts.
   */
  static splitPair(item, desc = '') {
    const m = item.title.match(/^(.+?)\s+(?:et|and|&|\/)\s+(.+)$/i);
    if (!m) return [item];
    const left = m[1].trim().split(/\s+/);
    const right = m[2].trim().split(/\s+/);
    const k = right.length;
    if (k > 3 || left.length <= k) return [item];
    const first = left.slice(-k).join(' ');
    const second = right.join(' ');
    const prefix = left.slice(0, -k).join(' ');
    if (/^\d+$/.test(first) || /^\d+$/.test(second)) return [item]; // « Sonic 3 & Knuckles »
    const plural = /video games|jeux vidéo|pair of|paire de|duo/i.test(desc);
    const short = k === 1 && first.length <= 12 && second.length <= 12;
    if (!plural && !short) return [item];
    return [[first, 'a'], [second, 'b']].map(([name, s]) => ({ ...item, id: `${item.id}-${s}`, title: `${prefix} ${name}`.trim() }));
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

  /** Jeux ET consoles depuis Wikidata (gratuit, sans clé, CORS ouvert). Recherche plein texte + préfixe. */
  async searchWikidata(query) {
    const safe = (p) => p.catch(() => null);
    const full = (extra) => safe(this.#wd({ action: 'query', list: 'search', srsearch: `${query} ${extra}`.trim(), srlimit: 15, srnamespace: 0 }));
    const prefix = (l) => safe(this.#wd({ action: 'wbsearchentities', search: query, language: l, uselang: l, type: 'item', limit: 15 }));
    const [a, b, c, d, e] = await Promise.all([full('video game'), full('jeu vidéo'), full('console'), prefix('fr'), prefix('en')]);

    const ids = [];
    const add = (id) => { if (/^Q\d+$/.test(id) && !ids.includes(id)) ids.push(id); };
    for (const r of [a, b, c]) (r?.query?.search || []).forEach((x) => add(x.title));
    for (const r of [d, e]) (r?.search || []).forEach((x) => add(x.id));
    if (!ids.length) return [];

    const ents = (await this.#wd({ action: 'wbgetentities', ids: ids.slice(0, 50).join('|'), props: 'claims|labels|descriptions', languages: 'fr|en' })).entities || {};
    const desc = (en) => `${en.descriptions?.fr?.value || ''} ${en.descriptions?.en?.value || ''}`;
    const GAMEISH = /video game|jeu vidéo|game console|console de jeu|handheld|console portable|game system/i;
    const CONSOLE = /(video game|game) (console|system)|console de jeux?|console portable|handheld/i;
    const picked = ids.filter((id) => ents[id] && GAMEISH.test(desc(ents[id]))).slice(0, 20);
    if (!picked.length) return [];

    const claim = (en, p) => en.claims?.[p]?.[0]?.mainsnak?.datavalue?.value;
    const linked = new Set();
    for (const id of picked) {
      for (const p of ['P400', 'P176', 'P123']) {
        const v = claim(ents[id], p);
        if (v?.id) linked.add(v.id);
      }
    }
    let names = {};
    if (linked.size) {
      const l = (await this.#wd({ action: 'wbgetentities', ids: [...linked].slice(0, 50).join('|'), props: 'labels', languages: 'fr|en' }).catch(() => ({}))).entities || {};
      names = Object.fromEntries(Object.entries(l).map(([id, en]) => [id, en.labels?.fr?.value || en.labels?.en?.value || '']));
    }

    return picked.flatMap((id) => {
      const en = ents[id];
      const title = en.labels?.fr?.value || en.labels?.en?.value || id;
      const isConsole = CONSOLE.test(desc(en));
      const date = claim(en, 'P577') || claim(en, 'P571');
      const year = date?.time ? Number(date.time.slice(1, 5)) : null;
      const img = claim(en, 'P18');
      const platform = isConsole ? title : (names[claim(en, 'P400')?.id] || 'Multi-plateforme');
      const maker = names[claim(en, 'P176')?.id] || names[claim(en, 'P123')?.id] || '';
      const item = {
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
      return isConsole ? [item] : CatalogService.splitPair(item, desc(en));
    });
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
