/**
 * PdfService - PDF de la liste des manquants : nom du jeu + console (jsPDF chargé à la demande).
 */
import { FORMATS, FORMAT_HELP } from '../formats.js?v=13';

const JSPDF_URL = 'https://cdn.jsdelivr.net/npm/jspdf@4.2.1/dist/jspdf.umd.min.js';
const JSPDF_SRI = 'sha384-qovJwSBbRDPP5cEjCp8S0UP66wrvnjaa60XMOGzTNanrThcrGfXfnZkvgY8N1KT3';

export class PdfService {
  /** jsPDF (polices standard) ne gère que le Latin-1 : on remplace le reste proprement. */
  static clean(t = '') {
    return String(t)
      .replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...')
      .replace(/œ/g, 'oe').replace(/Œ/g, 'OE')
      .replace(/[^\x20-\x7E\u00A0-\u00FF]/g, '?');
  }

  static #load() {
    if (window.jspdf) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const el = document.createElement('script');
      el.src = JSPDF_URL; el.integrity = JSPDF_SRI; el.crossOrigin = 'anonymous'; el.onload = resolve;
      el.onerror = () => reject(new Error('Chargement de jsPDF impossible (hors ligne ?)'));
      document.head.appendChild(el);
    });
  }

  /** Regroupe par console : les consoles manquantes d'abord, puis les jeux par plateforme. */
  static group(items) {
    const groups = new Map();
    for (const it of items) {
      const key = it.category === 'console' ? 'Consoles' : (it.platform || 'Autre plateforme');
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(it);
    }
    return [...groups.entries()]
      .sort(([a], [b]) => (a === 'Consoles' ? -1 : b === 'Consoles' ? 1 : a.localeCompare(b, 'fr')))
      .map(([name, list]) => [name, list.sort((x, y) => x.title.localeCompare(y.title, 'fr', { numeric: true }))]);
  }

  static async exportMissing(items, ownerName = '', { save = true } = {}) {
    await PdfService.#load();
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    const c = PdfService.clean;
    const left = 15, textX = 24, maxW = 170;
    let y = 20;

    doc.setFont('helvetica', 'bold'); doc.setFontSize(18);
    doc.text(c('Liste de manquants'), left, y); y += 7;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(110);
    const date = new Date().toLocaleDateString('fr-FR');
    doc.text(c(`RetroVault${ownerName ? ` - ${ownerName}` : ''} - ${date} - ${items.length} élément${items.length > 1 ? 's' : ''}`), left, y);
    y += 5.5; doc.setFontSize(8.5);
    doc.text(c(`Format recherché : ${FORMAT_HELP}`), left, y);
    doc.setFontSize(10); doc.setTextColor(0); y += 9;

    const groups = PdfService.group(items);
    const totalConsoles = groups.filter(([n]) => n === 'Consoles').reduce((n, [, l]) => n + l.length, 0);
    const totalGames = items.length - totalConsoles;
    let currentBlock = '';
    for (const [name, list] of groups) {
      const block = name === 'Consoles' ? 'CONSOLES' : 'JEUX';
      if (block !== currentBlock) {
        currentBlock = block;
        if (y > 250) { doc.addPage(); y = 20; }
        doc.setFillColor(30, 41, 59); doc.rect(left, y - 5.5, 180, 9, 'F');
        doc.setTextColor(255); doc.setFont('helvetica', 'bold'); doc.setFontSize(12);
        doc.text(c(`${block} (${block === 'CONSOLES' ? totalConsoles : totalGames})`), left + 3, y + 0.8);
        doc.setTextColor(0); y += 11;
      }
      if (y > 262) { doc.addPage(); y = 20; }
      if (name !== 'Consoles') {
        doc.setFont('helvetica', 'bold'); doc.setFontSize(11);
        doc.text(c(`${name} (${list.length})`), left, y);
        doc.setDrawColor(180); doc.line(left, y + 1.8, 195, y + 1.8);
        y += 8;
      }
      doc.setFont('helvetica', 'normal'); doc.setFontSize(10.5);
      for (const it of list) {
        const label = `${it.title}${it.year ? ` (${it.year})` : ''}${FORMATS[it.format] ? ` - ${FORMATS[it.format]}` : ''}${it.isCollector ? ' [Collector]' : ''}`;
        const lines = doc.splitTextToSize(c(label), maxW);
        if (y + lines.length * 5.2 > 282) { doc.addPage(); y = 20; }
        doc.setDrawColor(90); doc.rect(left + 3, y - 3.2, 3.2, 3.2);
        doc.text(lines, textX, y);
        y += lines.length * 5.2 + 1.6;
      }
      y += 4;
    }

    const pages = doc.getNumberOfPages();
    doc.setFontSize(8); doc.setTextColor(140);
    for (let i = 1; i <= pages; i++) { doc.setPage(i); doc.text(`Page ${i}/${pages}`, 105, 290, { align: 'center' }); }
    if (save) doc.save('manquants-retrovault.pdf');
    return doc;
  }
}
