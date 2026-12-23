/**
 * CollectionParserService - Import de collections existantes :
 *  - format RetroVault : === PLATEFORME === puis [X] Titre | Type | Région | Loose : … | Complet : …
 *  - tableaux CSV / TSV / Excel (en-têtes reconnus : titre, plateforme, statut, état, année, prix…)
 *  - export JSON RetroVault
 *  - simple liste (un titre par ligne)
 */
import { CatalogService } from './CatalogService.js?v=11';
import { parseFormat, splitFormatTag } from '../formats.js?v=11';

const HW = /^(game boy( color| advance( sp)?| pocket)?|nintendo (ds|3ds|2ds|switch|64|wii( u)?|gamecube|entertainment system)|super nintendo|snes|nes|n64|gamecube|wii( u)?|mega drive|master system|game gear|dreamcast|saturn|playstation( [1-5]| portable)?|ps[1-5]|psp|xbox( 360| one| series [xs])?|atari \d+|lynx|jaguar|neo geo)( color| advance| sp| pocket| lite| xl| mini| classic| slim| fat| oled| pal| ntsc| model \d| modèle \d| édition .*| edition .*)*$/i;
const COLLECTOR = /collector|limited|limitée|édition (spéciale|limitée|collector)|special edition|steelbook|anniversar|gold edition|pikachu/i;
const OWNED = /^(x|oui|yes|y|1|true|vrai|poss[ée]d[ée]s?|owned|j'ai|have)$/i;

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
  static #build(r, i) {
    const tag = splitFormatTag(r.title); // « Zelda OOT (complet) » -> format détecté dans le titre
    const title = tag.title || `Élément ${i + 1}`;
    const section = r.section || 'Rétro';
    const isConsole = /console/i.test(`${r.subType || ''} ${section}`) || HW.test(title);
    const slug = `${section}-${title}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const catalogItem = {
      id: r.id || `cat-${slug || i}`,
      title,
      category: isConsole ? 'console' : 'game',
      brand: CatalogService.inferBrand(`${section} ${title}`),
      platform: section,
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
  }

  /** Point d'entrée : détecte le format tout seul. */
  static parseAny(raw, sheetName = '') {
    const t = String(raw || '').replace(/^\uFEFF/, '').trim();
    if (!t) return [];
    if (/^\s*\[\s*[xX]?\s*\]/m.test(t)) return this.parseText(t);
    if (/^[[{]/.test(t)) {
      try {
        const j = JSON.parse(t);
        const arr = Array.isArray(j) ? j : (j.collection || j.items || []);
        return arr.filter((x) => x && x.title).map((x, i) => {
          const pair = this.#build({ id: x.itemId || x.id, title: x.title, section: x.platform, owned: x.status !== 'missing', condition: x.condition, format: parseFormat(x.format), priceLoose: x.priceLoose, priceBoxed: x.priceBoxed, priceComplete: x.priceComplete, year: x.year, subType: x.category === 'console' ? 'console' : '' }, i);
          if (x.category) pair.catalogItem.category = x.category;
          if (x.brand) pair.catalogItem.brand = x.brand;
          if (typeof x.isCollector === 'boolean') pair.catalogItem.isCollector = x.isCollector;
          pair.catalogItem.image = pair.entry.image = x.image || '';
          return pair;
        });
      } catch { /* pas du JSON valide : on tente le tableau */ }
    }
    return this.parseTable(t, sheetName);
  }

  static parseTable(text, sheetName = '') {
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
    return (hasHeader ? rows.slice(1) : rows).map((r, i) => {
      const title = hasHeader ? get(r, c.title) : (r[0] || '');
      if (!title) return null;
      const platform = hasHeader ? get(r, c.platform) : (r[1] || '');
      return this.#build({
        title,
        section: platform || sheetName,
        owned: c.status < 0 ? true : OWNED.test(get(r, c.status)),
        condition: get(r, c.cond) || get(r, c.region),
        format: c.format >= 0 ? parseFormat(get(r, c.format)) : (c.box >= 0 || c.manual >= 0) ? (OWNED.test(get(r, c.box)) ? (OWNED.test(get(r, c.manual)) ? 'complete' : 'boxed') : 'loose') : '',
        priceLoose: get(r, c.price),
        year: Number(get(r, c.year).match(/\d{4}/)?.[0]) || null
      }, i);
    }).filter(Boolean);
  }

  static parseText(rawText) {
    const lines = String(rawText || '').split(/\r?\n/);
    let section = 'Rétro';
    const results = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      const sm = line.match(/^===\s*(.+?)\s*===$/);
      if (sm) { section = sm[1].trim(); continue; }
      const im = line.match(/^\[\s*([xX])?\s*\]\s*(.+)$/);
      if (!im) continue;
      const parts = im[2].trim().split('|').map((p) => p.trim());
      const row = { title: parts[0], subType: parts[1] || '', section, owned: Boolean(im[1]), condition: parts[2] || 'PAL' };
      const loose = []; // prix sans étiquette : 1er = loose, 2e = complet (ancien format)
      for (const part of parts.slice(3)) {
        const m = part.match(/^(loose|en bo[iî]te|bo[iî]te|boxed|complet|complete|cib|format)\s*:\s*(.*)$/i);
        if (!m) { const f = parseFormat(part); if (f) row.format = f; else loose.push(part); continue; }
        const key = m[1].toLowerCase();
        if (key === 'format') row.format = parseFormat(m[2]);
        else if (/^loose$/.test(key)) row.priceLoose = m[2];
        else if (/bo[iî]te|boxed/.test(key)) row.priceBoxed = m[2];
        else row.priceComplete = m[2];
      }
      if (loose[0]) row.priceLoose ??= loose[0];
      if (loose[1]) row.priceComplete ??= loose[1];
      results.push(this.#build(row, i));
    }
    return results;
  }
}
