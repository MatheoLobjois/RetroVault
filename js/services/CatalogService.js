/**
 * CatalogService - Recherche directe et sans configuration préalable pour tous les utilisateurs.
 * Combine :
 *  1. La base interne (`catalog_db`) + catalogue rétro intégré (jeux, consoles, collectors)
 *  2. L'API ouverte RAWG.io (sans étape de génération de clé requise par l'utilisateur)
 *     avec mise en cache automatique dans la BD interne.
 */
const DEFAULT_RAWG_KEY = '56509a2b20c640678e4e593261b1222c';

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
    if (p.includes('nintendo') || p.includes('game boy') || p.includes('snes') || p.includes('nes') || p.includes('wii') || p.includes('switch') || p.includes('ds') || p.includes('gamecube') || p.includes('pokémon') || p.includes('zelda') || p.includes('mario')) return 'Nintendo';
    if (p.includes('sega') || p.includes('mega drive') || p.includes('genesis') || p.includes('dreamcast') || p.includes('saturn') || p.includes('master system') || p.includes('sonic')) return 'Sega';
    if (p.includes('atari') || p.includes('lynx')) return 'Atari';
    if (p.includes('playstation') || p.includes('psp') || p.includes('ps1') || p.includes('ps2') || p.includes('sony')) return 'Sony';
    if (p.includes('xbox') || p.includes('microsoft')) return 'Microsoft';
    return 'Autre';
  }

  /**
   * Recherche directe sur RAWG.io et mise en cache dans la BD interne (`catalog_db`).
   * Ne bloque jamais l'utilisateur si l'API externe est indisponible.
   */
  async searchRawgDirect(query) {
    const cleanQuery = String(query || '').trim();
    if (cleanQuery.length < 2) return [];

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);

    try {
      const url = `https://api.rawg.io/api/games?key=${encodeURIComponent(DEFAULT_RAWG_KEY)}&search=${encodeURIComponent(cleanQuery)}&page_size=12`;
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timeoutId);
      if (!res.ok) return [];

      const data = await res.json();
      const mapped = (data.results || []).map((g) => {
        const platform = g.platforms?.[0]?.platform?.name || 'Multi-plateforme';
        return {
          id: `rawg-${g.id}`,
          title: g.name,
          category: 'game',
          brand: CatalogService.inferBrand(`${platform} ${g.name}`),
          platform,
          year: g.released ? Number(g.released.slice(0, 4)) : null,
          isCollector: /collector|special|limited|gold|deluxe|edition/i.test(g.name),
          image: g.background_image || '',
          source: 'rawg.io'
        };
      });

      if (mapped.length > 0) {
        await this.storage.bulkSaveCatalog(mapped);
      }
      return mapped;
    } catch {
      clearTimeout(timeoutId);
      return [];
    }
  }
}
