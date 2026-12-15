/**
 * CollectionParserService - Parse les fichiers/listes structurées :
 * === PLATEFORME / CONSOLE ===
 * [X] Titre | Type | Région | Loose : ... | Complet : ...
 */
import { CatalogService } from './CatalogService.js';

export class CollectionParserService {
  static parseText(rawText) {
    const lines = String(rawText || '').split(/\r?\n/);
    let currentSection = 'Rétro';
    const results = [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;

      const sectionMatch = line.match(/^===\s*(.+?)\s*===$/);
      if (sectionMatch) {
        currentSection = sectionMatch[1].trim();
        continue;
      }

      const itemMatch = line.match(/^\[\s*([xX])?\s*\]\s*(.+)$/);
      if (!itemMatch) continue;

      const isOwned = Boolean(itemMatch[1]);
      const parts = itemMatch[2].trim().split('|').map((p) => p.trim());

      const title = parts[0] || `Élément ${i + 1}`;
      const subType = parts[1] || '';
      const region = parts[2] || 'PAL';
      const priceLoose = parts[3] || '';
      const priceComplete = parts[4] || '';

      const hw = /^(game boy( color| advance( sp)?| pocket)?|nintendo (ds|3ds|2ds|switch|64|wii( u)?|gamecube|entertainment system)|super nintendo|snes|nes|n64|gamecube|wii( u)?|mega drive|master system|game gear|dreamcast|saturn|playstation( [1-5]| portable)?|ps[1-5]|psp|xbox( 360| one| series [xs])?|atari \d+|lynx|jaguar|neo geo)( color| advance| sp| pocket| lite| xl| mini| classic| slim| fat| oled| pal| ntsc| model \d| modèle \d| édition .*| edition .*)*$/i;
      const isConsole = /console/i.test(`${subType} ${currentSection}`) || hw.test(title);
      const isCollector = /collector|limited|limitée|édition (spéciale|limitée|collector)|special edition|steelbook|anniversar|gold edition|pikachu/i.test(`${title} ${subType}`);

      const slug = `${currentSection}-${title}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const catalogItem = {
        id: `cat-${slug || i}`,
        title,
        category: isConsole ? 'console' : 'game',
        brand: CatalogService.inferBrand(`${currentSection} ${title}`),
        platform: currentSection,
        year: null,
        isCollector,
        image: '',
        source: 'import-list'
      };

      const entry = {
        userId: null,
        itemId: catalogItem.id,
        status: isOwned ? 'owned' : 'missing',
        condition: region || (isOwned ? 'Possédé' : 'Manquant'),
        priceLoose,
        priceComplete,
        image: '',
        updatedAt: new Date().toISOString()
      };

      results.push({ catalogItem, entry });
    }

    return results;
  }
}
