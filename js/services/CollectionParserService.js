/**
 * CollectionParserService - Import de collections existantes :
 *  - listes texte : === SECTION === puis [X] Titre | … | Loose : … | Complet : …  (plusieurs éléments possibles sur la même ligne)
 *  - tableaux CSV / TSV / Excel (en-têtes reconnus : titre, plateforme, statut, état, année, prix…)
 *  - export JSON RetroVault
 *  - simple liste (un titre par ligne)
 * Console ou jeu : détecté automatiquement (nom du matériel, section « consoles », section entièrement composée de
 * matériel) ou imposé via options.category = 'console' | 'game'.
 */
import { CatalogService } from './CatalogService.js?v=13';
import { parseFormat, splitFormatTag } from '../formats.js?v=13';
import { isHardwareTitle, cleanHardwareName } from '../hardware.js?v=13';

const COLLECTOR = /collector|limited|limitée|édition (spéciale|limitée|collector)|special edition|steelbook|anniversar|gold edition|pikachu/i;
const OWNED = /^(x|oui|yes|y|1|true|vrai|poss[ée]d[ée]s?|owned|j'ai|have)$/i;
const REGION = /^(pal|secam|ntsc([-\s]?[uj])?|jap(on|an)?|jp|us|usa|eu|fr|uk|chine|china|exclu\b.*|import\b.*|asie.*|multi[-\s]?r[ée]gion)$/i;
const PRICE = /(\d.*[€$£]|[€$£].*\d|\d.*\beur\b)/i;
const SECTION_IS_CONSOLES = /\b(consoles?|machines?|hardware|mat[ée]riel)\b/i;

function splitCsv(line, d) {
  const out = []; let cur = ''; let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
    else if (ch === d && !q) { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out.map((x) => x.trim());
}

export class CollectionParserService {
  /** Transforme des lignes brutes en fiches ; décide console / jeu (en tenant compte de toute la section). */
  static #finalize(rows, { category = 'auto' } = {}) {
    const tagged = rows.map((r) => ({ r, tag: splitFormatTag(r.title) }));
    const stats = new Map();
    for (const { r, tag } of tagged) {
      const key = r.section || '';
      const s = stats.get(key) || { n: 0, hw: 0 };
      s.n += 1;
      if (isHardwareTitle(tag.title)) s.hw += 1;
      stats.set(key, s);
    }
    return tagged.map(({ r, tag }, i) => {
      const title = tag.title || `Élément ${i + 1}`;
      const section = r.section || 'Rétro';
      const s = stats.get(r.section || '');
      const consoleSection = SECTION_IS_CONSOLES.test(section) || (s.n >= 3 && s.hw / s.n >= 0.85);
      const detected = /console/i.test(r.subType || '') || isHardwareTitle(title) || consoleSection;
      const cat = ['console', 'game'].includes(category) ? category : (r.category || (detected ? 'console' : 'game'));
      const slug = `${section}-${title}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const catalogItem = {
        id: r.id || `cat-${slug || i}`,
        title,
        category: cat,
        brand: CatalogService.inferBrand(`${section} ${title}`),
        platform: cat === 'console' ? (cleanHardwareName(title) || section) : section,
        year: r.year || null,
        isCollector: COLLECTOR.test(`${title} ${r.subType || ''}`),
        image: '',
        source: 'import-list'
      };
      const entry = {
        userId: null,
        itemId: catalogItem.id,
        status: r.owned ? 'owned' : 'missing',
        condition: r.condition || (r.owned ? 'Possédé' : 'Manquant'),
        format: r.format || tag.format || '',
        priceLoose: r.priceLoose || '',
        priceBoxed: r.priceBoxed || '',
        priceComplete: r.priceComplete || '',
        image: '',
        updatedAt: new Date().toISOString()
      };
      return { catalogItem, entry };
    });
  }

  /** Point d'entrée : détecte le format tout seul. options.category : 'auto' | 'console' | 'game'. */
  static parseAny(raw, sheetName = '', options = {}) {
    const t = String(raw || '').replace(/^\uFEFF/, '').trim();
    if (!t) return [];
    if (/\[\s*[xX]?\s*\]/.test(t)) return this.parseText(t, options);
    if (/^[[{]/.test(t)) {
      try {
        const j = JSON.parse(t);
        const arr = Array.isArray(j) ? j : (j.collection || j.items || []);
        const rows = arr.filter((x) => x && x.title).map((x) => ({
          id: x.itemId || x.id, title: x.title, section: x.platform, owned: x.status !== 'missing', condition: x.condition, format: parseFormat(x.format),
          priceLoose: x.priceLoose, priceBoxed: x.priceBoxed, priceComplete: x.priceComplete, year: x.year,
          category: ['console', 'game'].includes(x.category) ? x.category : '', raw: x
        }));
        const out = this.#finalize(rows, options);
        out.forEach((pair, i) => {
          const x = rows[i].raw;
          if (x.brand) pair.catalogItem.brand = x.brand;
          if (typeof x.isCollector === 'boolean') pair.catalogItem.isCollector = x.isCollector;
          pair.catalogItem.image = pair.entry.image = x.image || '';
        });
        return out;
      } catch { /* pas du JSON valide : on tente le tableau */ }
    }
    return this.parseTable(t, sheetName, options);
  }

  static parseTable(text, sheetName = '', options = {}) {
    const lines = String(text).split(/\r?\n/).filter((l) => l.trim());
    if (!lines.length) return [];
    const count = (c) => (lines[0].split(c).length - 1);
    const delim = [';', '\t', ','].sort((a, b) => count(b) - count(a)).find((c) => count(c) > 0) || null;
    const rows = lines.map((l) => (delim ? splitCsv(l, delim) : [l.replace(/^[-*•\d.)\s]+/, '').trim()]));
    const head = rows[0].map((h) => h.toLowerCase());
    const idx = (re) => head.findIndex((h) => re.test(h));
    const c = {
      title: idx(/titre|title|^nom$|^name$|^jeu$|^game$|produit/),
      platform: idx(/plateforme|platform|console|syst/),
      status: idx(/statut|status|poss|owned|^have/),
      region: idx(/r[ée]gion/),
      cond: idx(/[ée]tat|condition/),
      format: idx(/format|compl[ée]tude/),
      box: idx(/^bo[iî]te$|^box$/),
      manual: idx(/notice|manuel|manual/),
      year: idx(/ann[ée]e|year|date/),
      price: idx(/prix|price|valeur|value/)
    };
    const hasHeader = c.title >= 0;
    const get = (r, i) => (i >= 0 ? (r[i] || '').trim() : '');
    const built = (hasHeader ? rows.slice(1) : rows).map((r) => {
      const title = hasHeader ? get(r, c.title) : (r[0] || '');
      if (!title) return null;
      const platform = hasHeader ? get(r, c.platform) : (r[1] || '');
      return {
        title,
        section: platform || sheetName,
        owned: c.status < 0 ? true : OWNED.test(get(r, c.status)),
        condition: get(r, c.cond) || get(r, c.region),
        format: c.format >= 0 ? parseFormat(get(r, c.format)) : (c.box >= 0 || c.manual >= 0) ? (OWNED.test(get(r, c.box)) ? (OWNED.test(get(r, c.manual)) ? 'complete' : 'boxed') : 'loose') : '',
        priceLoose: get(r, c.price),
        year: Number(get(r, c.year).match(/\d{4}/)?.[0]) || null
      };
    }).filter(Boolean);
    return this.#finalize(built, options);
  }

  /** Une ligne = un ou plusieurs éléments « [X] Titre | région | Loose : … | Complet : … » (même collés sur une seule ligne). */
  static parseText(rawText, options = {}) {
    const lines = String(rawText || '').split(/\r?\n/);
    let section = 'Rétro';
    const rows = [];
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      const sm = line.match(/^===\s*(.+?)\s*===$/);
      if (sm) { section = sm[1].trim(); continue; }
      for (const segment of line.split(/(?=\[\s*[xX]?\s*\])/)) {
        const im = segment.trim().match(/^\[\s*([xX])?\s*\]\s*(.+)$/);
        if (!im) continue;
        const parts = im[2].trim().split('|').map((p) => p.trim());
        const row = { title: parts[0], subType: '', section, owned: Boolean(im[1]) };
        const prices = []; // prix sans étiquette : 1er = loose, 2e = complet (ancien format)
        for (const part of parts.slice(1)) {
          const m = part.match(/^(loose|en bo[iî]te|bo[iî]te|boxed|complet|complete|cib|format)\s*:\s*(.*)$/i);
          if (m) {
            const key = m[1].toLowerCase();
            if (key === 'format') row.format = parseFormat(m[2]);
            else if (key === 'loose') row.priceLoose = m[2];
            else if (/bo[iî]te|boxed/.test(key)) row.priceBoxed = m[2];
            else row.priceComplete = m[2];
          } else if (REGION.test(part)) {
            row.condition ||= part;
          } else if (parseFormat(part)) {
            row.format = parseFormat(part);
          } else if (PRICE.test(part)) {
            prices.push(part);
          } else if (part && !row.subType) {
            row.subType = part; // « Principal », « Console », « Collector »…
          }
        }
        if (prices[0]) row.priceLoose ??= prices[0];
        if (prices[1]) row.priceComplete ??= prices[1];
        rows.push(row);
      }
    }
    return this.#finalize(rows, options);
  }
}
