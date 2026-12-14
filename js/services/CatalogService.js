/**
 * CatalogService - Catalogue rétro intégré (Nintendo, Sega, Atari, Pokémon, Zelda, Consoles, Collectors)
 * + Connecteur API ouverte RAWG.io (avec recherche immédiate même sans clé via catalogue élargi + suggestions).
 */
export const STARTER_CATALOG = [
  { id: 'pkmn-red', title: 'Pokémon Version Rouge', category: 'game', brand: 'Nintendo', platform: 'Game Boy', year: 1999, isCollector: false, status: 'owned', condition: 'Boîte + Notice' },
  { id: 'pkmn-blue', title: 'Pokémon Version Bleue', category: 'game', brand: 'Nintendo', platform: 'Game Boy', year: 1999, isCollector: false, status: 'missing', condition: 'Recherché CIB' },
  { id: 'pkmn-yellow', title: 'Pokémon Version Jaune', category: 'game', brand: 'Nintendo', platform: 'Game Boy', year: 2000, isCollector: false, status: 'owned', condition: 'Loose' },
  { id: 'pkmn-emerald', title: 'Pokémon Émeraude', category: 'game', brand: 'Nintendo', platform: 'Game Boy Advance', year: 2005, isCollector: false, status: 'missing', condition: 'Complet' },
  { id: 'zelda-skyward-wii', title: 'The Legend of Zelda: Skyward Sword', category: 'game', brand: 'Nintendo', platform: 'Wii', year: 2011, isCollector: false, status: 'missing', condition: 'PAL' },
  { id: 'zelda-skyward-hd', title: 'The Legend of Zelda: Skyward Sword HD', category: 'game', brand: 'Nintendo', platform: 'Nintendo Switch', year: 2021, isCollector: false, status: 'missing', condition: 'PAL' },
  { id: 'zelda-oot-ce', title: 'Zelda: Ocarina of Time - Édition Collector', category: 'game', brand: 'Nintendo', platform: 'Nintendo 64', year: 1998, isCollector: true, status: 'missing', condition: 'Boîte dorée' },
  { id: 'gb-pikachu', title: 'Game Boy Color Édition Pikachu & Pichu', category: 'console', brand: 'Nintendo', platform: 'Game Boy Color', year: 2000, isCollector: true, status: 'owned', condition: 'Complet en boîte' },
  { id: 'n64-pikachu', title: 'Nintendo 64 Édition Pikachu Bleue', category: 'console', brand: 'Nintendo', platform: 'Nintendo 64', year: 2000, isCollector: true, status: 'missing', condition: 'Console + Manette' },
  { id: 'snes-pal', title: 'Super Nintendo (SNES) PAL', category: 'console', brand: 'Nintendo', platform: 'SNES', year: 1992, isCollector: false, status: 'owned', condition: '2 manettes' },
  { id: 'md-1', title: 'Sega Mega Drive Model 1', category: 'console', brand: 'Sega', platform: 'Mega Drive', year: 1990, isCollector: false, status: 'owned', condition: 'Boîte origine' },
  { id: 'sonic-2', title: 'Sonic The Hedgehog 2', category: 'game', brand: 'Sega', platform: 'Mega Drive', year: 1992, isCollector: false, status: 'owned', condition: 'Boîte + Notice' },
  { id: 'dreamcast-pal', title: 'Sega Dreamcast PAL', category: 'console', brand: 'Sega', platform: 'Dreamcast', year: 1999, isCollector: false, status: 'missing', condition: 'Avec VMU' },
  { id: 'atari-2600', title: 'Atari 2600 Vader / Woodgrain', category: 'console', brand: 'Atari', platform: 'Atari 2600', year: 1977, isCollector: false, status: 'owned', condition: '2 Joysticks' },
  { id: 'atari-et', title: 'E.T. the Extra-Terrestrial', category: 'game', brand: 'Atari', platform: 'Atari 2600', year: 1982, isCollector: true, status: 'missing', condition: 'Cartouche' }
];

export const OPEN_DATABASE_PRESETS = [
  { title: 'The Legend of Zelda: Skyward Sword', category: 'game', brand: 'Nintendo', platform: 'Wii', year: 2011, isCollector: false },
  { title: 'The Legend of Zelda: Skyward Sword HD', category: 'game', brand: 'Nintendo', platform: 'Nintendo Switch', year: 2021, isCollector: false },
  { title: 'The Legend of Zelda: Twilight Princess', category: 'game', brand: 'Nintendo', platform: 'GameCube / Wii', year: 2006, isCollector: false },
  { title: 'The Legend of Zelda: Breath of the Wild', category: 'game', brand: 'Nintendo', platform: 'Nintendo Switch / Wii U', year: 2017, isCollector: false },
  { title: 'The Legend of Zelda: Tears of the Kingdom', category: 'game', brand: 'Nintendo', platform: 'Nintendo Switch', year: 2023, isCollector: false },
  { title: 'Super Mario 64', category: 'game', brand: 'Nintendo', platform: 'Nintendo 64', year: 1996, isCollector: false },
  { title: 'Super Mario World', category: 'game', brand: 'Nintendo', platform: 'SNES', year: 1990, isCollector: false },
  { title: 'Game Boy Advance SP Édition Tribal', category: 'console', brand: 'Nintendo', platform: 'Game Boy Advance SP', year: 2004, isCollector: true },
  { title: 'Sega Saturn Model 2', category: 'console', brand: 'Sega', platform: 'Sega Saturn', year: 1994, isCollector: false },
  { title: 'Atari Lynx II', category: 'console', brand: 'Atari', platform: 'Atari Lynx', year: 1991, isCollector: true }
];

export class CatalogService {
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
   * Recherche combinée : presets ouverts instantanés + API RAWG.io si clé configurée
   */
  static async searchOnline(query, apiKey = '') {
    const q = String(query || '').trim().toLowerCase();
    if (q.length < 2) return [];

    const presetMatches = OPEN_DATABASE_PRESETS
      .filter((item) => `${item.title} ${item.platform} ${item.brand}`.toLowerCase().includes(q))
      .map((item, idx) => ({
        ...item,
        id: `preset-${idx}-${item.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        status: 'missing',
        condition: 'À définir'
      }));

    if (!apiKey || !apiKey.trim()) {
      return presetMatches;
    }

    try {
      const url = `https://api.rawg.io/api/games?key=${encodeURIComponent(apiKey.trim())}&search=${encodeURIComponent(query.trim())}&page_size=12`;
      const res = await fetch(url);
      if (!res.ok) return presetMatches;
      const data = await res.json();

      const rawgMatches = (data.results || []).map((g) => {
        const firstPlatform = g.platforms?.[0]?.platform?.name || 'Multi-plateforme';
        return {
          id: `rawg-${g.id}`,
          title: g.name,
          category: 'game',
          brand: this.inferBrand(`${firstPlatform} ${g.name}`),
          platform: firstPlatform,
          year: g.released ? Number(g.released.slice(0, 4)) : null,
          isCollector: /collector|special|limited|gold|deluxe/i.test(g.name),
          status: 'missing',
          condition: 'À définir',
          image: g.background_image || ''
        };
      });

      return [...presetMatches, ...rawgMatches];
    } catch {
      return presetMatches;
    }
  }
}
