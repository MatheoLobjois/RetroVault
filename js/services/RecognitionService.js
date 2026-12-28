/**
 * RecognitionService - Fusionne ce que dit le texte de la photo (OCR) et ce que « voit » le modèle visuel.
 * Pur calcul, sans réseau ni DOM : facile à tester.
 *
 *  Console : score = meilleur des deux signaux, renforcé quand le texte ET l'image sont d'accord.
 *  Jeu     : il faut un titre lisible ; l'image confirme la plateforme (cartouche, boîtier) et départage.
 */
import { ScannerService } from './ScannerService.js?v=14';
import { mediaKeyFor, consoleDbIdFor } from '../data/consoles.js?v=14';

const clamp = (x) => Math.max(0, Math.min(1, x));

/** Probabilité visuelle associée à une fiche : console précise, ou plateforme pour un jeu. */
export function visionSignal(item, vision) {
  if (!vision) return 0;
  if (item.category === 'console') {
    const id = item.source === 'console-db' ? item.id : consoleDbIdFor(item.title);
    return id ? (vision.consoles[id] ?? 0) : 0;
  }
  const key = mediaKeyFor(item.platform);
  return key ? (vision.platforms[key] ?? 0) : 0;
}

/**
 * @param {string} ocrText texte lu sur la photo ('' si rien)
 * @param {object[]} items fiches candidates (catalogue, base de consoles, résultats en ligne)
 * @param {object|null} vision résultat de VisionService.analyze
 * @returns {{item, score, sources:{text:boolean,image:boolean}}[]}
 */
export function rankRecognition(ocrText, items, vision, { min = 0.3, max = 6 } = {}) {
  const seen = new Set();
  const scored = [];
  for (const item of items) {
    const key = `${item.category}|${String(item.title).toLowerCase()}|${String(item.platform).toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const ocr = ScannerService.score(ocrText, item);
    const v = visionSignal(item, vision);
    const raw = item.category === 'console'
      ? Math.max(ocr, 0.9 * v) + 0.25 * Math.min(ocr, v)
      : (ocr > 0 ? ocr + 0.2 * v : 0);
    scored.push({ item, raw, sources: { text: ocr >= 0.5, image: v >= (item.category === 'console' ? 0.25 : 0.3) } });
  }
  // Une jaquette de jeu écrit « GAME BOY » dessus : si un titre de jeu est bien reconnu, une console trouvée
  // uniquement par le texte passe derrière (sauf si l'image confirme la console).
  const gameFound = scored.some((r) => r.item.category !== 'console' && r.raw >= 0.6);
  const out = [];
  for (const r of scored) {
    if (gameFound && r.item.category === 'console' && !r.sources.image) r.raw *= 0.5;
    const score = clamp(r.raw);
    // on garde `raw` pour départager les égalités : « PlayStation 2 » doit passer avant « PlayStation »
    if (score >= min) out.push({ ...r, score });
  }
  return out.sort((a, b) => b.raw - a.raw).slice(0, max).map(({ item, score, sources }) => ({ item, score, sources }));
}

/** La photo ressemble-t-elle surtout à autre chose qu'un jeu ou une console ? */
export const looksUnrelated = (vision) => Boolean(vision) && vision.other >= 0.6;
