/**
 * CollectionParserService - Lit un fichier texte ou un bloc collé au format :
 * === CONSOLE / PLATEFORME ===
 * [ ] Titre | Type/Sous-type | Région | Loose : XX € – YY € | Complet : AA € – BB €
 * Fonctionne pour les jeux, consoles et éditions collector.
 */
import { CatalogService } from './CatalogService.js';

export class CollectionParserService {
  static parseText(rawText) {
    const lines = String(rawText || '').split(/\r?\n/);
    let currentSection = 'Rétro';
    const parsedItems = [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;

      // Détection d'en-tête de section : === GAME BOY === ou === CONSOLES NINTENDO ===
      const sectionMatch = line.match(/^===\s*(.+?)\s*===$/);
      if (sectionMatch) {
        currentSection = sectionMatch[1].trim();
        continue;
      }

      // Détection d'une ligne d'élément : [ ] ... ou [X] ... ou [ x ] ...
      const itemMatch = line.match(/^\[\s*([xX])?\s*\]\s*(.+)$/);
      if (!itemMatch) continue;

      const isOwned = Boolean(itemMatch[1]);
      const rest = itemMatch[2].trim();
      const parts = rest.split('|').map((p) => p.trim());

      const title = parts[0] || `Élément ${i + 1}`;
      const subType = parts[1] || '';
      const region = parts[2] || 'PAL';
      const priceLoose = parts[3] || '';
      const priceComplete = parts[4] || '';

      const lowerAll = `${currentSection} ${title} ${subType}`.toLowerCase();
      const isConsole = /console|game boy|nintendo ds|3ds|switch|wii|nes|snes|n64|gamecube|mega drive|dreamcast|saturn|master system|atari|playstation|xbox|mini/.test(lowerAll) && !/pokémon|zelda|mario|sonic|kirby|metroid|donkey kong/.test(title.toLowerCase());
      const isCollector = /collector|limited|édition|edition|spécial|special|gold|pikachu|mini/.test(lowerAll);

      parsedItems.push({
        id: `imp-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
        title,
        category: isConsole ? 'console' : 'game',
        brand: CatalogService.inferBrand(`${currentSection} ${title}`),
        platform: currentSection,
        subType,
        region,
        priceLoose,
        priceComplete,
        year: null,
        isCollector,
        status: isOwned ? 'owned' : 'missing',
        condition: isOwned ? (region || 'Possédé') : (region || 'Manquant')
      });
    }

    return parsedItems;
  }
}
