/**
 * ScannerService - Photo -> jeu / console reconnu.
 *  1. prepareForOcr : redimensionne + niveaux de gris + contraste (lecture du texte bien plus fiable)
 *  2. readText      : OCR dans le navigateur (Tesseract.js, chargé à la demande, empreinte SRI)
 *  3. textToQueries : transforme le texte lu en requêtes de recherche
 *  4. rankCandidates: classe les fiches trouvées selon leur ressemblance avec le texte lu (fautes d'OCR tolérées)
 */
const PLATFORM_WORDS = [
  'game boy color', 'game boy advance', 'game boy', 'nintendo 64', 'super nintendo', 'snes', 'nes', 'gamecube', 'wii u', 'wii',
  'switch', 'nintendo ds', '3ds', 'mega drive', 'genesis', 'master system', 'game gear', 'dreamcast', 'saturn',
  'playstation', 'ps2', 'psp', 'xbox 360', 'xbox', 'atari 2600'
];
const GENERIC = new Set([...PLATFORM_WORDS, 'nintendo', 'sega', 'sony', 'atari', 'microsoft', 'pal', 'ntsc', 'licensed by nintendo']);
const STOP = new Set(['the', 'of', 'de', 'la', 'le', 'les', 'du', 'des', 'and', 'et', 'an', 'un', 'une', 'version', 'edition', 'pal']);

const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

function levenshtein(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length];
}

/** Deux mots « presque » identiques (une faute de lecture tolérée à partir de 5 lettres, deux à partir de 8). */
function near(a, b) {
  if (a === b) return true;
  const len = Math.max(a.length, b.length);
  if (Math.min(a.length, b.length) < 5) return false;
  return levenshtein(a, b) <= (len >= 8 ? 2 : 1);
}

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
          canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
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
      brand, category: isConsole ? 'console' : 'game', isCollector
    };
  }

  static #loadScript(src, integrity) {
    return new Promise((resolve, reject) => {
      const el = document.createElement('script');
      el.src = src; el.integrity = integrity; el.crossOrigin = 'anonymous'; el.onload = resolve;
      el.onerror = () => reject(new Error(`Chargement impossible : ${src}`));
      document.head.appendChild(el);
    });
  }

  static #loadImage(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => { const img = new Image(); img.onload = () => resolve(img); img.onerror = reject; img.src = e.target.result; };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  /** Niveaux de gris + étirement du contraste (2 % - 98 %) sur une image de ~1600 px de large. */
  static async prepareForOcr(file) {
    const img = await ScannerService.#loadImage(file);
    const scale = Math.min(1600 / img.width, 2);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const px = data.data;
    const hist = new Uint32Array(256);
    for (let i = 0; i < px.length; i += 4) {
      const g = (px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114) | 0;
      px[i] = g; hist[g]++;
    }
    const total = canvas.width * canvas.height;
    let lo = 0, hi = 255, acc = 0;
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= total * 0.02) { lo = v; break; } }
    acc = 0;
    for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc >= total * 0.02) { hi = v; break; } }
    const range = Math.max(40, hi - lo);
    for (let i = 0; i < px.length; i += 4) {
      const v = Math.max(0, Math.min(255, ((px[i] - lo) * 255) / range));
      px[i] = px[i + 1] = px[i + 2] = v;
    }
    ctx.putImageData(data, 0, 0);
    return canvas.toDataURL('image/jpeg', 0.92);
  }

  /** Lit le texte visible sur une photo (OCR dans le navigateur, gratuit). onProgress({status, progress}) facultatif. */
  static async readText(file, onProgress) {
    if (!window.Tesseract) await ScannerService.#loadScript('https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js', 'sha384-GJqSu7vueQ9qN0E9yLPb3Wtpd7OrgK8KmYzC8T1IysG1bcvxvIO4qtYR/D3A991F');
    const img = await ScannerService.prepareForOcr(file);
    const { data } = await window.Tesseract.recognize(img, 'eng', { logger: (m) => onProgress?.(m) });
    return data.text || '';
  }

  /** Requêtes de recherche à partir du texte lu : les deux lignes les plus parlantes ensemble, puis chacune seule. */
  static textToQueries(text = '') {
    const lines = text.split(/\r?\n/)
      .map((l) => l.replace(/[^\p{L}\p{N}:' &-]/gu, ' ').replace(/\s+/g, ' ').trim())
      .filter((l) => l.length >= 4 && /\p{L}{3}/u.test(l) && !GENERIC.has(norm(l)));
    const unique = [...new Set(lines)];
    const top = unique.map((l, i) => ({ l: l.slice(0, 60), i })).sort((a, b) => b.l.length - a.l.length).slice(0, 3);
    const pair = top.slice(0, 2).sort((a, b) => a.i - b.i).map((x) => x.l).join(' ');
    return [...new Set([pair, ...top.map((x) => x.l)])].filter((q) => q.length >= 4).slice(0, 4);
  }

  /** 0 à 1 : part des mots importants du titre retrouvés (même mal lus) dans le texte, + bonus de plateforme. */
  static score(ocrText, cand) {
    const ocr = norm(ocrText);
    const ocrTokens = ocr.split(' ').filter((t) => t.length > 1);
    const title = norm(cand.title).split(' ').filter((t) => t.length > 1 && !STOP.has(t));
    if (!title.length || !ocrTokens.length) return 0;
    let hit = 0;
    for (const t of title) if (ocrTokens.some((o) => near(o, t))) hit++;
    if (!hit) return 0;
    let s = hit / title.length;
    const plat = norm(cand.platform);
    if (plat && PLATFORM_WORDS.some((p) => ocr.includes(p) && plat.includes(p))) s += 0.15;
    return Math.min(1, s) + hit * 0.001; // à score égal, la fiche qui explique le plus de mots gagne
  }

  /** Classe des fiches du catalogue selon le texte lu. Renvoie [{ item, score }] (meilleures d'abord). */
  static rankCandidates(ocrText, items, { min = 0.3, max = 6 } = {}) {
    const seen = new Set();
    const out = [];
    for (const item of items) {
      const key = `${norm(item.title)}|${norm(item.platform)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const score = ScannerService.score(ocrText, item);
      if (score >= min) out.push({ item, score });
    }
    return out.sort((a, b) => b.score - a.score).slice(0, max);
  }

  /** Lit un fichier Excel (.xlsx/.xls) → [{ name, csv }] par feuille (SheetJS chargé à la demande). */
  static async readSpreadsheet(file) {
    if (!window.XLSX) await ScannerService.#loadScript('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js', 'sha384-vtjasyidUo0kW94K5MXDXntzOJpQgBKXmE7e2Ga4LG0skTTLeBi97eFAXsqewJjw');
    const wb = window.XLSX.read(await file.arrayBuffer(), { type: 'array' });
    return wb.SheetNames.map((name) => ({ name, csv: window.XLSX.utils.sheet_to_csv(wb.Sheets[name]) }));
  }
}
