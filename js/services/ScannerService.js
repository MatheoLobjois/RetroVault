/**
 * ScannerService - Capture photo mobile/PC, compression intelligente (<120 Ko)
 * et pré-remplissage automatique à partir du nom de fichier / texte détecté.
 */
export class ScannerService {
  /**
   * Compresse une image File/Blob en DataURL JPEG optimisée pour IndexedDB
   */
  static compressImage(file, maxWidth = 720, quality = 0.78) {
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

  /**
   * Déduit les métadonnées probables à partir d'un texte ou nom de photo
   */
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
}
