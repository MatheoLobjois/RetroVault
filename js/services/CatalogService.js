/**
 * CatalogService - Catalogue rétro intégré (Nintendo, Sega, Atari, Pokémon, Collectors)
 * + Connecteur API ouverte RAWG.io pour rechercher des milliers de jeux/consoles.
 */
export const STARTER_CATALOG = [
  { id: 'pkmn-red', title: 'Pokémon Version Rouge', category: 'game', brand: 'Nintendo', platform: 'Game Boy', year: 1999, isCollector: false, status: 'owned', condition: 'Boîte + Notice' },
  { id: 'pkmn-blue', title: 'Pokémon Version Bleue', category: 'game', brand: 'Nintendo', platform: 'Game Boy', year: 1999, isCollector: false, status: 'missing', condition: 'Recherché CIB' },
  { id: 'pkmn-yellow', title: 'Pokémon Version Jaune', category: 'game', brand: 'Nintendo', platform: 'Game Boy', year: 2000, isCollector: false, status: 'owned', condition: 'Loose' },
  { id: 'pkmn-crystal', title: 'Pokémon Version Cristal', category: 'game', brand: 'Nintendo', platform: 'Game Boy Color', year: 2001, isCollector: false, status: 'missing', condition: 'Boîte + Notice' },
  { id: 'pkmn-emerald', title: 'Pokémon Émeraude', category: 'game', brand: 'Nintendo', platform: 'Game Boy Advance', year: 2005, isCollector: false, status: 'missing', condition: 'Complet' },
  { id: 'gb-pikachu', title: 'Game Boy Color Édition Pikachu & Pichu', category: 'console', brand: 'Nintendo', platform: 'Game Boy Color', year: 2000, isCollector: true, status: 'owned', condition: 'Complet en boîte' },
  { id: 'n64-pikachu', title: 'Nintendo 64 Édition Pikachu Bleue', category: 'console', brand: 'Nintendo', platform: 'Nintendo 64', year: 2000, isCollector: true, status: 'missing', condition: 'Console + Manette' },
  { id: 'snes-pal', title: 'Super Nintendo (SNES) PAL', category: 'console', brand: 'Nintendo', platform: 'SNES', year: 1992, isCollector: false, status: 'owned', condition: '2 manettes' },
  { id: 'zelda-oot-ce', title: 'Zelda: Ocarina of Time - Édition Collector', category: 'game', brand: 'Nintendo', platform: 'Nintendo 64', year: 1998, isCollector: true, status: 'missing', condition: 'Boîte dorée' },
  { id: 'md-1', title: 'Sega Mega Drive Model 1', category: 'console', brand: 'Sega', platform: 'Mega Drive', year: 1990, isCollector: false, status: 'owned', condition: 'Boîte origine' },
  { id: 'sonic-2', title: 'Sonic The Hedgehog 2', category: 'game', brand: 'Sega', platform: 'Mega Drive', year: 1992, isCollector: false, status: 'owned', condition: 'Boîte + Notice' },
  { id: 'dreamcast-pal', title: 'Sega Dreamcast PAL', category: 'console', brand: 'Sega', platform: 'Dreamcast', year: 1999, isCollector: false, status: 'missing', condition: 'Avec VMU' },
  { id: 'atari-2600', title: 'Atari 2600 Vader / Woodgrain', category: 'console', brand: 'Atari', platform: 'Atari 2600', year: 1977, isCollector: false, status: 'owned', condition: '2 Joysticks' },
  { id: 'atari-et', title: 'E.T. the Extra-Terrestrial', category: 'game', brand: 'Atari', platform: 'Atari 2600', year: 1982, isCollector: true, status: 'missing', condition: 'Cartouche' }
];

export class CatalogService {
  static inferBrand(platformName = '') {
    const p = platformName.toLowerCase();
    if (p.includes('nintendo') || p.includes('game boy') || p.includes('snes') || p.includes('nes') || p.includes('wii') || p.includes('switch') || p.includes('ds')) return 'Nintendo';
    if (p.includes('sega') || p.includes('mega drive') || p.includes('genesis') || p.includes('dreamcast') || p.includes('saturn') || p.includes('master system')) return 'Sega';
    if (p.includes('atari')) return 'Atari';
    if (p.includes('playstation') || p.includes('psp') || p.includes('ps1') || p.includes('ps2')) return 'Sony';
    if (p.includes('xbox')) return 'Microsoft';
    return 'Autre';
  }

  /**
   * Recherche dans l'API ouverte RAWG.io (clé gratuite sur rawg.io/apidocs)
   */
  static async searchOnline(query, apiKey) {
    if (!query || query.trim().length < 2) return [];
    if (!apiKey) return [];

    const url = `https://api.rawg.io/api/games?key=${encodeURIComponent(apiKey.trim())}&search=${encodeURIComponent(query.trim())}&page_size=12`;
    const res = await fetch(url);
    if (!res.ok) throw new Error('Erreur API RAWG');
    const data = await res.json();

    return (data.results || []).map((g) => {
      const firstPlatform = g.platforms?.[0]?.platform?.name || 'Multi-plateforme';
      return {
        id: `rawg-${g.id}`,
        title: g.name,
        category: 'game',
        brand: this.inferBrand(firstPlatform),
        platform: firstPlatform,
        year: g.released ? Number(g.released.slice(0, 4)) : null,
        isCollector: /collector|special|limited|gold|deluxe/i.test(g.name),
        status: 'missing',
        condition: 'À définir',
        image: g.background_image || ''
      };
    });
  }
}
