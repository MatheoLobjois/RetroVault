/**
 * ScannerService - Compression photo Canvas pour stockage dans la BD interne
 */
export class ScannerService {
  static compressImage(file, maxWidth = 540, quality = 0.72) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          const scale = Math.min(1, maxWidth / img.width);
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.onerror = reject;
        img.src = e.target.result;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  static guessMetadata(rawText = '') {
    const clean = rawText.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
    const lower = clean.toLowerCase();

    let brand = 'Nintendo';
    if (/sega|sonic|mega drive|dreamcast|saturn/.test(lower)) brand = 'Sega';
    else if (/atari|2600|lynx|jaguar/.test(lower)) brand = 'Atari';
    else if (/playstation|ps1|ps2|psp|sony/.test(lower)) brand = 'Sony';
    else if (/xbox/.test(lower)) brand = 'Microsoft';

    const isConsole = /console|game boy|n64|snes|nes|mega drive|dreamcast|atari 2600|switch|ds/.test(lower);
    const isCollector = /collector|limited|pikachu|gold|special|edition/.test(lower);

    return {
      suggestedTitle: clean && !/^img|^pxl|^dsc|^\d+$/.test(lower) ? clean : '',
      brand,
      category: isConsole ? 'console' : 'game',
      isCollector
    };
  }

  static #loadScript(src, integrity) {
    return new Promise((resolve, reject) => {
      const el = document.createElement('script');
      el.src = src; el.integrity = integrity; el.crossOrigin = 'anonymous'; el.onload = resolve; el.onerror = () => reject(new Error(`Chargement impossible : ${src}`));
      document.head.appendChild(el);
    });
  }

  /** Lit le texte visible sur une photo (OCR dans le navigateur, gratuit). */
  static async readText(file) {
    if (!window.Tesseract) await ScannerService.#loadScript('https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js', 'sha384-GJqSu7vueQ9qN0E9yLPb3Wtpd7OrgK8KmYzC8T1IysG1bcvxvIO4qtYR/D3A991F');
    const img = await ScannerService.compressImage(file, 1400, 0.9);
    const { data } = await window.Tesseract.recognize(img, 'eng');
    return data.text || '';
  }

  /** Transforme le texte OCR en requêtes de recherche (lignes les plus longues d'abord). */
  static textToQueries(text = '') {
    const lines = text.split(/\r?\n/)
      .map((l) => l.replace(/[^\p{L}\p{N}:' &-]/gu, ' ').replace(/\s+/g, ' ').trim())
      .filter((l) => l.length >= 4 && /\p{L}{3}/u.test(l));
    return [...new Set(lines)].sort((a, b) => b.length - a.length).slice(0, 4).map((l) => l.slice(0, 60));
  }

  /** Lit un fichier Excel (.xlsx/.xls) → [{ name, csv }] par feuille (SheetJS chargé à la demande). */
  static async readSpreadsheet(file) {
    if (!window.XLSX) await ScannerService.#loadScript('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js', 'sha384-vtjasyidUo0kW94K5MXDXntzOJpQgBKXmE7e2Ga4LG0skTTLeBi97eFAXsqewJjw');
    const wb = window.XLSX.read(await file.arrayBuffer(), { type: 'array' });
    return wb.SheetNames.map((name) => ({ name, csv: window.XLSX.utils.sheet_to_csv(wb.Sheets[name]) }));
  }
}
