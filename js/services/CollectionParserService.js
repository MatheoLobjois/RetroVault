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

      const lowerAll = `${currentSection} ${title} ${subType}`.toLowerCase();
      const isConsole = /console|game boy|nintendo ds|3ds|switch|wii|nes|snes|n64|gamecube|mega drive|dreamcast|saturn|master system|atari|playstation|xbox|mini/.test(lowerAll) && !/pokémon|zelda|mario|sonic|kirby|metroid|donkey kong/.test(title.toLowerCase());
      const isCollector = /collector|limited|édition|edition|spécial|special|gold|pikachu|mini/.test(lowerAll);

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
