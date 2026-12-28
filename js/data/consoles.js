/**
 * Base intégrée : consoles (matériel) et supports de jeux par plateforme.
 * Sert à (1) proposer une console même quand la photo n'a pas de texte lisible, (2) fabriquer les « étiquettes » de la
 * reconnaissance visuelle, (3) retrouver la plateforme d'un jeu (cartouche, boîtier).
 */
const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const slug = (s) => norm(s).replace(/ /g, '-');

// [titre, constructeur, année de première sortie, alias reconnus dans un texte, description pour la reconnaissance visuelle]
const RAW = [
  ['Nintendo Entertainment System (NES)', 'Nintendo', 1983, ['nes', 'famicom', 'nintendo entertainment system'], 'Nintendo NES gray 8-bit console'],
  ['Super Nintendo (SNES)', 'Nintendo', 1990, ['super nintendo', 'snes', 'super famicom', 'super nes', 'super nintendo entertainment system'], 'Super Nintendo SNES gray console'],
  ['Nintendo 64', 'Nintendo', 1996, ['nintendo 64', 'n64'], 'Nintendo 64 console'],
  ['Nintendo GameCube', 'Nintendo', 2001, ['gamecube', 'nintendo gamecube'], 'Nintendo GameCube purple cube console'],
  ['Nintendo Wii', 'Nintendo', 2006, ['wii', 'nintendo wii'], 'Nintendo Wii white console'],
  ['Nintendo Wii U', 'Nintendo', 2012, ['wii u'], 'Nintendo Wii U console and gamepad'],
  ['Nintendo Switch', 'Nintendo', 2017, ['nintendo switch', 'switch'], 'Nintendo Switch hybrid console with Joy-Con'],
  ['Nintendo Switch Lite', 'Nintendo', 2019, ['switch lite'], 'Nintendo Switch Lite handheld console'],
  ['Nintendo Switch OLED', 'Nintendo', 2021, ['switch oled'], 'Nintendo Switch OLED console'],
  ['Game Boy', 'Nintendo', 1989, ['game boy', 'gameboy', 'dmg'], 'Nintendo Game Boy original gray handheld console'],
  ['Game Boy Pocket', 'Nintendo', 1996, ['game boy pocket'], 'Nintendo Game Boy Pocket small handheld console'],
  ['Game Boy Color', 'Nintendo', 1998, ['game boy color', 'gameboy color', 'gbc'], 'Nintendo Game Boy Color colorful handheld console'],
  ['Game Boy Advance', 'Nintendo', 2001, ['game boy advance', 'gameboy advance', 'gba'], 'Nintendo Game Boy Advance horizontal handheld console'],
  ['Game Boy Advance SP', 'Nintendo', 2003, ['game boy advance sp', 'gba sp'], 'Nintendo Game Boy Advance SP clamshell handheld console'],
  ['Game Boy Micro', 'Nintendo', 2005, ['game boy micro'], 'Nintendo Game Boy Micro tiny handheld console'],
  ['Virtual Boy', 'Nintendo', 1995, ['virtual boy'], 'Nintendo Virtual Boy red stereoscopic console'],
  ['Nintendo DS', 'Nintendo', 2004, ['nintendo ds', 'ds'], 'Nintendo DS dual screen handheld console'],
  ['Nintendo DS Lite', 'Nintendo', 2006, ['ds lite'], 'Nintendo DS Lite clamshell handheld console'],
  ['Nintendo DSi', 'Nintendo', 2008, ['dsi', 'nintendo dsi'], 'Nintendo DSi handheld console'],
  ['Nintendo 3DS', 'Nintendo', 2011, ['3ds', 'nintendo 3ds'], 'Nintendo 3DS handheld console'],
  ['Nintendo 3DS XL', 'Nintendo', 2012, ['3ds xl'], 'Nintendo 3DS XL large handheld console'],
  ['Nintendo 2DS', 'Nintendo', 2013, ['2ds', 'nintendo 2ds'], 'Nintendo 2DS flat handheld console'],
  ['New Nintendo 3DS', 'Nintendo', 2014, ['new 3ds', 'new nintendo 3ds'], 'New Nintendo 3DS handheld console'],
  ['Sega Master System', 'Sega', 1985, ['master system', 'sega master system'], 'Sega Master System black console'],
  ['Sega Mega Drive', 'Sega', 1988, ['mega drive', 'genesis', 'sega genesis'], 'Sega Mega Drive Genesis black console'],
  ['Sega Game Gear', 'Sega', 1990, ['game gear', 'sega game gear'], 'Sega Game Gear handheld console'],
  ['Sega Mega-CD', 'Sega', 1991, ['mega cd', 'sega cd'], 'Sega Mega-CD add-on under a Mega Drive'],
  ['Sega 32X', 'Sega', 1994, ['32x', 'sega 32x'], 'Sega 32X add-on mushroom shape'],
  ['Sega Saturn', 'Sega', 1994, ['saturn', 'sega saturn'], 'Sega Saturn console'],
  ['Sega Dreamcast', 'Sega', 1998, ['dreamcast', 'sega dreamcast'], 'Sega Dreamcast white console with swirl logo'],
  ['Sony PlayStation', 'Sony', 1994, ['playstation', 'ps1', 'psx'], 'Sony PlayStation 1 gray console'],
  ['Sony PSone', 'Sony', 2000, ['psone', 'ps one'], 'Sony PSone small white console'],
  ['Sony PlayStation 2', 'Sony', 2000, ['playstation 2', 'ps2'], 'Sony PlayStation 2 black console'],
  ['Sony PlayStation 2 Slim', 'Sony', 2004, ['ps2 slim', 'playstation 2 slim'], 'Sony PlayStation 2 Slim console'],
  ['Sony PlayStation 3', 'Sony', 2006, ['playstation 3', 'ps3'], 'Sony PlayStation 3 black console'],
  ['Sony PlayStation 4', 'Sony', 2013, ['playstation 4', 'ps4'], 'Sony PlayStation 4 black console'],
  ['Sony PlayStation 5', 'Sony', 2020, ['playstation 5', 'ps5'], 'Sony PlayStation 5 white console'],
  ['Sony PSP', 'Sony', 2004, ['psp', 'playstation portable'], 'Sony PSP handheld console'],
  ['Sony PlayStation Vita', 'Sony', 2011, ['ps vita', 'playstation vita', 'vita'], 'Sony PlayStation Vita handheld console'],
  ['Microsoft Xbox', 'Microsoft', 2001, ['xbox', 'xbox original'], 'Microsoft original Xbox big black and green console'],
  ['Microsoft Xbox 360', 'Microsoft', 2005, ['xbox 360'], 'Microsoft Xbox 360 console'],
  ['Microsoft Xbox One', 'Microsoft', 2013, ['xbox one'], 'Microsoft Xbox One console'],
  ['Microsoft Xbox Series X', 'Microsoft', 2020, ['xbox series x', 'series x'], 'Microsoft Xbox Series X black tower console'],
  ['Microsoft Xbox Series S', 'Microsoft', 2020, ['xbox series s', 'series s'], 'Microsoft Xbox Series S white console'],
  ['Atari 2600', 'Atari', 1977, ['atari 2600', 'atari vcs', '2600'], 'Atari 2600 woodgrain console with joystick'],
  ['Atari 5200', 'Atari', 1982, ['atari 5200', '5200'], 'Atari 5200 console'],
  ['Atari 7800', 'Atari', 1986, ['atari 7800', '7800'], 'Atari 7800 console'],
  ['Atari Lynx', 'Atari', 1989, ['atari lynx', 'lynx'], 'Atari Lynx handheld console'],
  ['Atari Jaguar', 'Atari', 1993, ['atari jaguar', 'jaguar'], 'Atari Jaguar console'],
  ['SNK Neo Geo AES', 'Autre', 1990, ['neo geo', 'neo geo aes', 'neogeo'], 'SNK Neo Geo AES console'],
  ['SNK Neo Geo Pocket Color', 'Autre', 1999, ['neo geo pocket', 'neo geo pocket color'], 'SNK Neo Geo Pocket Color handheld console'],
  ['NEC PC Engine / TurboGrafx-16', 'Autre', 1987, ['pc engine', 'turbografx', 'turbografx 16'], 'NEC PC Engine TurboGrafx-16 console'],
  ['Panasonic 3DO', 'Autre', 1993, ['3do'], 'Panasonic 3DO console'],
  ['ColecoVision', 'Autre', 1982, ['colecovision', 'coleco vision'], 'ColecoVision console'],
  ['Mattel Intellivision', 'Autre', 1979, ['intellivision'], 'Mattel Intellivision console'],
  ['Bandai WonderSwan', 'Autre', 1999, ['wonderswan', 'wonder swan'], 'Bandai WonderSwan handheld console'],
  ['Nokia N-Gage', 'Autre', 2003, ['n gage', 'ngage'], 'Nokia N-Gage taco phone handheld console'],
  ['Philips CD-i', 'Autre', 1991, ['cd i', 'philips cd i'], 'Philips CD-i console']
];

export const CONSOLE_DB = RAW.map(([title, brand, year, aliases, prompt]) => ({
  id: `console-${slug(title)}`, title, category: 'console', brand, platform: title, year, isCollector: false, image: '',
  source: 'console-db', aliases, prompt
}));

// Supports de jeux par plateforme : [clé, noms reconnus dans un texte, description du support pour la reconnaissance visuelle]
const MEDIA_RAW = [
  ['game boy', ['game boy'], 'Game Boy video game cartridge'],
  ['game boy color', ['game boy color'], 'Game Boy Color video game cartridge'],
  ['game boy advance', ['game boy advance'], 'Game Boy Advance video game cartridge'],
  ['nes', ['nes', 'nintendo entertainment system', 'famicom'], 'NES video game cartridge'],
  ['snes', ['super nintendo', 'snes', 'super famicom'], 'Super Nintendo video game cartridge'],
  ['nintendo 64', ['nintendo 64', 'n64'], 'Nintendo 64 video game cartridge'],
  ['gamecube', ['gamecube', 'nintendo gamecube'], 'GameCube video game case'],
  ['wii', ['wii', 'nintendo wii'], 'Wii video game case'],
  ['wii u', ['wii u'], 'Wii U video game case'],
  ['switch', ['nintendo switch', 'switch'], 'Nintendo Switch video game case'],
  ['nintendo ds', ['nintendo ds', 'ds'], 'Nintendo DS video game card case'],
  ['nintendo 3ds', ['nintendo 3ds', '3ds'], 'Nintendo 3DS video game case'],
  ['mega drive', ['mega drive', 'genesis', 'sega genesis'], 'Sega Mega Drive video game case'],
  ['master system', ['master system'], 'Sega Master System video game case'],
  ['game gear', ['game gear'], 'Sega Game Gear video game case'],
  ['saturn', ['saturn', 'sega saturn'], 'Sega Saturn video game case'],
  ['dreamcast', ['dreamcast', 'sega dreamcast'], 'Sega Dreamcast video game case'],
  ['playstation', ['playstation', 'ps1', 'psone'], 'PlayStation 1 video game case'],
  ['playstation 2', ['playstation 2', 'ps2'], 'PlayStation 2 video game case'],
  ['playstation 3', ['playstation 3', 'ps3'], 'PlayStation 3 video game case'],
  ['playstation 4', ['playstation 4', 'ps4'], 'PlayStation 4 video game case'],
  ['playstation 5', ['playstation 5', 'ps5'], 'PlayStation 5 video game case'],
  ['psp', ['psp', 'playstation portable'], 'PSP UMD video game case'],
  ['ps vita', ['ps vita', 'playstation vita', 'vita'], 'PlayStation Vita video game case'],
  ['xbox', ['xbox'], 'original Xbox video game case'],
  ['xbox 360', ['xbox 360'], 'Xbox 360 video game case'],
  ['xbox one', ['xbox one'], 'Xbox One video game case'],
  ['atari 2600', ['atari 2600', 'atari'], 'Atari 2600 video game cartridge']
];

export const MEDIA = MEDIA_RAW.map(([key, names, label]) => ({ key, names, label }));

/** Éléments sans rapport : si la photo leur ressemble le plus, on le dit au lieu de deviner. */
export const NOT_A_GAME = [
  'a person', 'a landscape', 'a smartphone', 'a book', 'a DVD movie case', 'a board game box', 'a music CD',
  'a computer keyboard', 'text on a white document', 'a pet animal', 'a plate of food', 'a toy'
];

/** Clé de support d'une plateforme écrite en toutes lettres (« Nintendo Game Boy Color » -> « game boy color »). */
export function mediaKeyFor(platform) {
  const p = ` ${norm(platform)} `;
  let best = null;
  let bestLen = 0;
  for (const m of MEDIA) {
    for (const name of m.names) {
      if (p.includes(` ${name} `) && name.length > bestLen) { best = m.key; bestLen = name.length; }
    }
  }
  return best;
}

/** Fiche de la base intégrée correspondant à un titre de console (même nom ou alias exact). */
export function consoleDbIdFor(title) {
  const t = norm(title);
  return CONSOLE_DB.find((c) => norm(c.title) === t || c.aliases.some((a) => norm(a) === t))?.id ?? null;
}
