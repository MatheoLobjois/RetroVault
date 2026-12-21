/**
 * Formats de conservation d'un jeu / d'une console.
 *  loose    = l'objet seul (cartouche, disque, console nue), sans boîte
 *  boxed    = avec sa boîte, sans la notice
 *  complete = complet : boîte + notice (+ calages / inserts), le « CIB » des collectionneurs
 * Pour un élément « J'ai » : le format que tu possèdes. Pour un « Manquant » : le format que tu cherches.
 */
export const FORMATS = { loose: 'Loose', boxed: 'En boîte', complete: 'Complet' };
export const FORMAT_KEYS = Object.keys(FORMATS);
export const FORMAT_HELP = 'Loose = sans boîte · En boîte = boîte sans notice · Complet = boîte + notice';

const strip = (v) => String(v ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

/** Reconnaît « loose », « en boîte », « complet », « CIB »… dans un texte libre. Renvoie '' si inconnu. */
export function parseFormat(text) {
  const t = strip(text);
  if (/^(loose|seul|seule|nu|nue|cartouche|cartouche seule|disque seul|sans boite)$/.test(t)) return 'loose';
  if (/^(en boite|boite|boxed|avec boite|boite sans notice|cib sans notice)$/.test(t)) return 'boxed';
  if (/^(complet|complete|cib|complet en boite|avec notice|boite et notice)$/.test(t)) return 'complete';
  return '';
}

/** « Zelda OOT (complet) » -> { title: 'Zelda OOT', format: 'complete' } */
export function splitFormatTag(title) {
  const m = String(title ?? '').match(/^(.*?)\s*[([]\s*(loose|en bo[iî]te|bo[iî]te|boxed|complet|complete|cib|seul)\s*[)\]]\s*$/i);
  return m && m[1].trim() ? { title: m[1].trim(), format: parseFormat(m[2]) } : { title: String(title ?? ''), format: '' };
}

/** Retire un éventuel préfixe « Loose : » d'un prix saisi dans une liste. */
export const stripPriceLabel = (v) => String(v ?? '').replace(/^\s*(loose|en bo[iî]te|bo[iî]te|complet|cib)\s*:\s*/i, '').trim();
