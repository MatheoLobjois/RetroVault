/**
 * Détection des consoles (matériel) à partir d'un titre : « Game Boy (DMG-01) », « Nintendo Wii Mini (RVL-201) »,
 * « NES Top-Loader », « Switch OLED »… mais pas « Nintendo Switch Sports » ni « Wii Sports » (ce sont des jeux).
 */
const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** « Game Boy (DMG-01) » -> « Game Boy » (retire parenthèses, crochets et codes modèle). */
export function cleanHardwareName(title) {
  return String(title ?? '').replace(/\s*\([^)]*\)/g, '').replace(/\s*\[[^\]]*\]/g, '').replace(/\s{2,}/g, ' ').trim();
}

const BASES = [
  // Nintendo
  'Famicom', 'Famicom Disk System', 'AV Famicom', 'Super Famicom', 'NES', 'Nintendo Entertainment System', 'Super Nintendo', 'Super NES', 'SNES',
  'Nintendo 64', 'Nintendo 64DD', '64DD', 'N64', 'GameCube', 'Nintendo GameCube', 'Panasonic Q', 'iQue Player', 'Wii', 'Nintendo Wii', 'Wii Mini', 'Wii U', 'Nintendo Wii U',
  'Game Boy', 'Game Boy Pocket', 'Game Boy Light', 'Game Boy Color', 'Game Boy Advance', 'Game Boy Micro', 'Nintendo DS', 'DS', 'Nintendo DSi', 'DSi',
  'Nintendo 3DS', '3DS', 'New Nintendo 3DS', 'Nintendo 2DS', '2DS', 'New Nintendo 2DS', 'Nintendo Switch', 'Switch', 'Virtual Boy', 'Pokemon Mini',
  // Sega
  'Mega Drive', 'Genesis', 'Sega Genesis', 'Sega Mega Drive', 'Master System', 'Sega Master System', 'Game Gear', 'Sega Game Gear', 'Saturn', 'Sega Saturn',
  'Dreamcast', 'Sega Dreamcast', 'Mega CD', 'Sega CD', '32X', 'Sega 32X', 'SG-1000', 'Nomad',
  // Sony
  'PlayStation', 'PS1', 'PSone', 'PlayStation 2', 'PS2', 'PlayStation 3', 'PS3', 'PlayStation 4', 'PS4', 'PlayStation 5', 'PS5', 'PSP', 'PlayStation Portable', 'PS Vita', 'PlayStation Vita',
  // Microsoft
  'Xbox', 'Xbox 360', 'Xbox One', 'Xbox Series X', 'Xbox Series S', 'Xbox Series',
  // Autres
  'Atari 2600', 'Atari 5200', 'Atari 7800', 'Atari Jaguar', 'Jaguar', 'Atari Lynx', 'Lynx', 'Atari ST', 'Neo Geo', 'Neo Geo AES', 'Neo Geo MVS', 'Neo Geo CD', 'Neo Geo Pocket', 'Neo Geo Pocket Color',
  'PC Engine', 'PC Engine CD', 'TurboGrafx 16', 'TurboGrafx CD', 'ColecoVision', 'Coleco Vision', 'Intellivision', 'Vectrex', '3DO', 'Philips CD-i', 'CD-i',
  'WonderSwan', 'WonderSwan Color', 'N-Gage', 'Amiga CD32', 'Commodore 64', 'Amstrad GX4000'
].map(norm).sort((a, b) => b.length - a.length);

/** Mots qui peuvent suivre le nom d'une console sans en faire un jeu (variantes, révisions). */
const VARIANTS = new Set([
  'lite', 'xl', 'll', 'mini', 'pocket', 'jr', 'slim', 'fat', 'oled', 'color', 'colour', 'light', 'micro', 'sp', 'advance', 'new', 'edition', 'family',
  'limited', 'pal', 'ntsc', 'model', 'tank', 'top', 'loader', 'toploader', 'portable', 'console', 'v1', 'v2', 'v3', 's', 'x', 'i', 'ii', 'iii', 'dsi',
  'av', 'disk', 'system', 'player', 'digital', 'pro', 'classic', 'plus', 'lcd', 'handheld', 'bundle', 'pack', 'collector', 'one'
]);

export function isHardwareTitle(title) {
  const t = norm(cleanHardwareName(title));
  if (!t) return false;
  for (const base of BASES) {
    if (t === base) return true;
    if (t.startsWith(`${base} `) && t.slice(base.length + 1).split(' ').every((w) => VARIANTS.has(w) || /^\d+$/.test(w))) return true;
  }
  return false;
}
