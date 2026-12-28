import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import * as jspdf from 'jspdf';

import { CatalogService } from '../js/services/CatalogService.js';
import { CollectionParserService as P } from '../js/services/CollectionParserService.js';
import { checkPassword, passwordHint, SYMBOLS } from '../js/passwordPolicy.js';
import { SupabaseCloudService, normalizeSupabaseUrl } from '../js/services/SupabaseCloudService.js';
import { PdfService } from '../js/services/PdfService.js';
import { StorageService } from '../js/services/StorageService.js';
import { ScannerService } from '../js/services/ScannerService.js';
import { VisionService, buildVisionLabels } from '../js/services/VisionService.js';
import { rankRecognition, looksUnrelated, visionSignal } from '../js/services/RecognitionService.js';
import { CONSOLE_DB, MEDIA, mediaKeyFor, consoleDbIdFor } from '../js/data/consoles.js';
import { isHardwareTitle, cleanHardwareName } from '../js/hardware.js';

/* ---------- Import de collections ---------- */
test('import : format RetroVault, catégories fiables', () => {
  const r = P.parseAny('=== GAME BOY ===\n[X] Tetris | Principal | PAL\n[ ] Game Boy Color Édition Pikachu & Pichu | Console | PAL');
  assert.equal(r[0].catalogItem.category, 'game'); // un jeu dans la section « GAME BOY » n'est pas une console
  assert.equal(r[0].entry.status, 'owned');
  assert.equal(r[1].catalogItem.category, 'console');
  assert.equal(r[1].entry.status, 'missing');
  assert.equal(r[1].catalogItem.isCollector, true);
});

test('import : CSV avec guillemets et point-virgule', () => {
  const r = P.parseAny('Titre;Plateforme;Statut;Année\n"Pokémon; Rouge";Game Boy;oui;1999\nTetris;Game Boy;non;1989');
  assert.equal(r.length, 2);
  assert.equal(r[0].catalogItem.title, 'Pokémon; Rouge');
  assert.equal(r[0].catalogItem.year, 1999);
  assert.equal(r[1].entry.status, 'missing');
});

test('import : liste simple et JSON exporté', () => {
  assert.deepEqual(P.parseAny('- Sonic 2\n3) Mario Kart').map((x) => x.catalogItem.title), ['Sonic 2', 'Mario Kart']);
  const j = P.parseAny(JSON.stringify([{ title: 'Dreamcast', platform: 'Dreamcast', status: 'owned', category: 'console', brand: 'Sega' }]));
  assert.equal(j[0].catalogItem.category, 'console');
});

test('import : entrée hostile ne casse rien', () => {
  assert.deepEqual(P.parseAny(''), []);
  assert.doesNotThrow(() => P.parseAny('{"title": <script>'));
  const r = P.parseAny('Titre;Plateforme\n<img src=x onerror=alert(1)>;SNES');
  assert.equal(r[0].catalogItem.title, '<img src=x onerror=alert(1)>'); // stocké tel quel, échappé à l'affichage
});

/* ---------- Formats : loose / en boîte / complet ---------- */
import { parseFormat, splitFormatTag, stripPriceLabel } from '../js/formats.js';

test('formats : reconnaissance des mots usuels (accents, abréviations)', () => {
  for (const t of ['Loose', 'seul', 'Cartouche seule', 'sans boîte']) assert.equal(parseFormat(t), 'loose');
  for (const t of ['En boîte', 'en boite', 'Boxed', 'boîte sans notice']) assert.equal(parseFormat(t), 'boxed');
  for (const t of ['Complet', 'CIB', 'complete', 'complet en boîte']) assert.equal(parseFormat(t), 'complete');
  assert.equal(parseFormat('neuf scellé'), '');
  assert.deepEqual(splitFormatTag('Zelda Ocarina of Time (Complet)'), { title: 'Zelda Ocarina of Time', format: 'complete' });
  assert.deepEqual(splitFormatTag('Tetris [loose]'), { title: 'Tetris', format: 'loose' });
  assert.deepEqual(splitFormatTag('Super Mario (Édition Collector)'), { title: 'Super Mario (Édition Collector)', format: '' });
  assert.equal(stripPriceLabel('Loose : 25 € – 45 €'), '25 € – 45 €');
});

test('import : prix et format étiquetés (Loose / En boîte / Complet)', () => {
  const r = P.parseAny('=== GAME BOY ===\n[X] Pokémon Rouge | Principal | PAL | Loose : 25 € | En boîte : 60 € | Complet : 120 € | Format : Complet\n[ ] Tetris (loose) | Principal | PAL | 5 € | 30 €\n[X] Mario Land | Principal | PAL | boîte');
  assert.equal(r[0].entry.format, 'complete');
  assert.equal(r[0].entry.priceLoose, '25 €');
  assert.equal(r[0].entry.priceBoxed, '60 €');
  assert.equal(r[0].entry.priceComplete, '120 €');
  assert.equal(r[1].catalogItem.title, 'Tetris');
  assert.equal(r[1].entry.format, 'loose');
  assert.equal(r[1].entry.priceLoose, '5 €', 'ancien format sans étiquette conservé');
  assert.equal(r[1].entry.priceComplete, '30 €');
  assert.equal(r[2].entry.format, 'boxed');
});

test('import : CSV avec colonne Format, ou colonnes Boîte + Notice', () => {
  const a = P.parseAny('Titre;Plateforme;Format\nZelda;N64;Complet\nMario;N64;loose\nSonic;MD;');
  assert.deepEqual(a.map((x) => x.entry.format), ['complete', 'loose', '']);
  const b = P.parseAny('Titre;Plateforme;Boîte;Notice\nA;SNES;x;x\nB;SNES;x;\nC;SNES;;');
  assert.deepEqual(b.map((x) => x.entry.format), ['complete', 'boxed', 'loose']);
  const j = P.parseAny(JSON.stringify([{ title: 'Dreamcast', platform: 'Dreamcast', status: 'owned', format: 'boxed' }, { title: 'X', format: 'pirate' }]));
  assert.deepEqual(j.map((x) => x.entry.format), ['boxed', '']);
});

/* ---------- Recherche : paires de jeux ---------- */
const split = (title, desc = '') => CatalogService.splitPair({ id: 'wd-Q1', title }, desc).map((x) => x.title);

test('paires : Pokémon X et Y => 2 jeux', () => {
  assert.deepEqual(split('Pokémon X and Y'), ['Pokémon X', 'Pokémon Y']);
  assert.deepEqual(split('Pokémon Rouge et Bleu'), ['Pokémon Rouge', 'Pokémon Bleu']);
  assert.deepEqual(split('Pokémon Black 2 and White 2', '2012 video games'), ['Pokémon Black 2', 'Pokémon White 2']);
  assert.deepEqual(split('The Legend of Zelda: Oracle of Seasons and Ages'), ['The Legend of Zelda: Oracle of Seasons', 'The Legend of Zelda: Oracle of Ages']);
});

test('paires : titres normaux inchangés', () => {
  for (const t of ['Sonic 3 & Knuckles', 'Ratchet & Clank', 'Mario & Luigi: Superstar Saga', 'Tom et Jerry']) assert.deepEqual(split(t), [t]);
  assert.deepEqual(split('Super Mario Bros. & Duck Hunt', '1988 video game compilation'), ['Super Mario Bros. & Duck Hunt']);
});

test('constructeur déduit sans faux positif', () => {
  assert.equal(CatalogService.inferBrand('PlayStation Portable Hudson'), 'Sony');
  assert.equal(CatalogService.inferBrand('Super Nintendo'), 'Nintendo');
  assert.equal(CatalogService.inferBrand('Truc inconnu'), 'Autre');
});

/* ---------- Mot de passe (règles Supabase) ---------- */
test('mot de passe : accepte un mot de passe fort, même très long (40 caractères)', () => {
  assert.equal(checkPassword('Ab3!' + 'xYz9_'.repeat(7) + 'k'), '');
  assert.equal(checkPassword('Retro-Vault2026!'), '');
  assert.equal(checkPassword('A'.repeat(30) + 'b1!' + 'c'.repeat(30)), '');
});

test('mot de passe : explique précisément ce qui manque', () => {
  assert.match(checkPassword('motdepasse1234'), /majuscule/);
  assert.match(checkPassword('MOTDEPASSE1234'), /minuscule/);
  assert.match(checkPassword('Motdepasse!!!!'), /chiffre/);
  assert.match(checkPassword('Motdepasse1234'), /symbole/);
  assert.match(checkPassword('Mdp1!'), /trop court/);
  assert.match(checkPassword('Aa1!' + 'x'.repeat(80)), /72/);
});

test('mot de passe : €, é, § ne sont PAS des symboles pour Supabase', () => {
  assert.match(checkPassword('Motdepassé1234€'), /symbole/);
  assert.match(checkPassword('Motdepasse1234§'), /symbole/);
  assert.equal(checkPassword('Motdepasse1234%'), '');
  assert.ok(passwordHint().includes('72'));
  for (const c of '!@#$%^&*()_+-=[]{};\':"|<>?,./`~') assert.ok(SYMBOLS.includes(c), `symbole ${c}`);
});

test('Supabase : les erreurs de mot de passe du serveur sont traduites précisément (jamais un message générique)', async () => {
  const failWith = async (message) => {
    const s = new SupabaseCloudService();
    s.sb = { auth: { signUp: async () => ({ data: {}, error: { message } }) } };
    return assert.rejects(s.signUp('pseudo', 'a@b.co', 'x'), (e) => { failWith.last = e.message; return true; }).then(() => failWith.last);
  };
  assert.match(await failWith('Password should contain at least one character of each: abcdefghijklmnopqrstuvwxyz, ABCDEFGHIJKLMNOPQRSTUVWXYZ, 0123456789, !@#$%^&*()_+-=[]{};\':"|<>?,./`~.'), /symbole/);
  assert.match(await failWith('Password should be at least 12 characters.'), /12 caractères minimum/);
  assert.match(await failWith('Password is known to be weak and easy to guess, please choose a different one.'), /fuite/);
  assert.match(await failWith('Password cannot be longer than 72 characters'), /72/);
  assert.equal(await failWith('Quelque chose d\'inattendu'), 'Quelque chose d\'inattendu', 'erreur inconnue : texte d\'origine conservé');
});

/* ---------- PDF ---------- */
test('PDF : manquants groupés par console, accents conservés', async () => {
  globalThis.window = { jspdf };
  const items = [
    { title: 'Pokémon X', platform: 'Nintendo 3DS', category: 'game', year: 2013, format: 'complete' },
    { title: 'Pokémon Y', platform: 'Nintendo 3DS', category: 'game' },
    { title: 'Game Boy Color', platform: 'Game Boy Color', category: 'console', isCollector: true },
    ...Array.from({ length: 80 }, (_, i) => ({ title: `Jeu ${i}`, platform: 'Game Boy', category: 'game' }))
  ];
  const groups = PdfService.group(items).map(([n]) => n);
  assert.equal(groups[0], 'Consoles');
  const doc = await PdfService.exportMissing(items, 'Beast', { save: false });
  assert.ok(doc.getNumberOfPages() >= 2);
  const raw = Buffer.from(doc.output('arraybuffer')).toString('latin1');
  assert.ok(raw.includes('Pok\xe9mon X'));
  assert.ok(raw.includes('Complet'), 'le format recherché figure dans le PDF');
  assert.ok(raw.includes('CONSOLES') && raw.includes('JEUX'), 'deux blocs bien séparés dans le PDF');
  assert.ok(raw.indexOf('CONSOLES') < raw.indexOf('JEUX'), 'consoles d\'abord');
  assert.equal(PdfService.clean('œuvre ’test’ 日本'), "oeuvre 'test' ??");
});

/* ---------- Stockage : repli si IndexedDB est bloqué ---------- */
test('stockage : sans IndexedDB, repli mémoire fonctionnel', async () => {
  delete globalThis.indexedDB;
  const s = new StorageService();
  await s.saveUser({ id: 'u', name: 'A' });
  await s.saveUserEntry({ userId: 'u', itemId: 'i1', status: 'owned' });
  assert.equal(s.mode, 'memory');
  assert.ok(s.fallbackReason);
  assert.equal((await s.getUserEntries('u')).length, 1);
  await s.deleteUserEntry('u', 'i1');
  assert.equal((await s.getUserEntries('u')).length, 0);
});

/* ---------- Garde-fous de sécurité sur le dépôt ---------- */
function walk(dir) {
  return readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)]));
}

test('sécurité : CSP stricte présente', () => {
  const html = readFileSync('index.html', 'utf8');
  const csp = html.match(/Content-Security-Policy" content="([^"]+)"/)?.[1] ?? '';
  assert.ok(csp.includes("object-src 'none'") && csp.includes("base-uri 'self'"));
  assert.ok(!/'unsafe-eval'/.test(csp)); // 'wasm-unsafe-eval' (OCR) est distinct et accepté
  assert.ok(!/script-src[^;]*'unsafe-inline'/.test(csp));
  assert.ok(!/<script>[^<]/.test(html), 'pas de script inline');
});

test('sécurité : aucun secret en dur et scripts CDN avec SRI', () => {
  for (const f of walk('js')) {
    const src = readFileSync(f, 'utf8');
    assert.ok(!/['"][0-9a-f]{32}['"]/.test(src), `clé suspecte dans ${f}`);
    assert.ok(!/service_role|sk_live|BEGIN (RSA|PRIVATE)/.test(src), `secret suspect dans ${f}`);
    for (const m of src.matchAll(/cdn\.jsdelivr\.net\/npm\/(tesseract|xlsx|jspdf)[^'"]*/g)) {
      assert.ok(/sha384-/.test(src), `SRI manquant pour ${m[0]} dans ${f}`);
    }
  }
});

/* ---------- Photo : classement des résultats ---------- */
const CATALOG = [
  { title: 'Pokémon Version Rouge', platform: 'Game Boy' }, { title: 'Pokémon Version Bleue', platform: 'Game Boy' },
  { title: 'Pokémon Version Jaune', platform: 'Game Boy' }, { title: 'Pokémon Émeraude', platform: 'Game Boy Advance' },
  { title: 'The Legend of Zelda: Skyward Sword', platform: 'Wii' }, { title: 'The Legend of Zelda: Skyward Sword HD', platform: 'Nintendo Switch' },
  { title: 'Zelda II: The Adventure of Link', platform: 'NES' }, { title: 'Sonic The Hedgehog 2', platform: 'Mega Drive' }, { title: 'Tetris', platform: 'Game Boy' }
];
const best = (text) => ScannerService.rankCandidates(text, CATALOG, { min: 0.5 })[0]?.item.title;

test('photo : le bon jeu est reconnu, même avec des fautes de lecture', () => {
  assert.equal(best('POKEMON\nVERSION ROUGE\nGAME BOY'), 'Pokémon Version Rouge');
  assert.equal(best('P0KEMON UERSION ROUGE'), 'Pokémon Version Rouge');
  assert.equal(best('ZELDA\nSKYWARD SWORD\nWii'), 'The Legend of Zelda: Skyward Sword');
  assert.equal(best('ZELDA SKYWARD SWORD HD Nintendo Switch'), 'The Legend of Zelda: Skyward Sword HD');
  assert.equal(best('TETRIS\nNintendo GAME BOY'), 'Tetris');
  assert.equal(best('lorem ipsum 1234 sans rapport'), undefined, 'texte sans rapport : aucun faux positif');
});

test('photo : lettres abîmées en fin de mot tolérées, sans faux positifs', () => {
  assert.equal(rankRecognition('GAME BOY COLOKF\nNintendo', CONSOLE_DB, null)[0].item.title, 'Game Boy Color');
  assert.equal(rankRecognition('GAME BOY POCKFT', CONSOLE_DB, null)[0].item.title, 'Game Boy Pocket');
  assert.equal(rankRecognition('SUPER NINTENDO', CONSOLE_DB, null)[0].item.title, 'Super Nintendo (SNES)');
  assert.equal(rankRecognition('SONY PLAYSTATIO', CONSOLE_DB, null)[0].item.brand, 'Sony');
  // des mots voisins mais différents ne doivent pas se confondre
  assert.equal(ScannerService.score('ROCKET LEAGUE', { title: 'Pocket Monsters', platform: '' }) < 0.6, true);
  assert.equal(ScannerService.score('MARIO KART', { title: 'Mario Party', platform: '' }) < 0.6, true);
});

test('photo : requêtes de recherche sans les lignes génériques', () => {
  const q = ScannerService.textToQueries('POKEMON\n\nVERSION ROUGE\nNintendo\n©1999 xx\nGAME BOY');
  assert.equal(q[0], 'POKEMON VERSION ROUGE');
  assert.ok(!q.some((x) => /^(nintendo|game boy)$/i.test(x)));
  assert.deepEqual(ScannerService.textToQueries('12\n..\nxx'), []);
});

test('Supabase : l\'URL du projet est nettoyée (/rest/v1/ ou / collé par erreur)', () => {
  assert.equal(normalizeSupabaseUrl('https://czux.supabase.co/rest/v1/'), 'https://czux.supabase.co');
  assert.equal(normalizeSupabaseUrl('  https://czux.supabase.co/  '), 'https://czux.supabase.co');
  assert.equal(normalizeSupabaseUrl('https://czux.supabase.co'), 'https://czux.supabase.co');
  assert.equal(normalizeSupabaseUrl('pas une url'), '');
  assert.equal(normalizeSupabaseUrl(''), '');
});

/* ---------- Console ou jeu ---------- */
test('matériel : les consoles et leurs variantes sont reconnues, pas les jeux qui portent le même nom', () => {
  for (const t of ['Game Boy (DMG-01)', 'Nintendo Wii (RVL-001 - rétro GameCube)', 'NES Top-Loader (NES-101)', 'Super Famicom Jr.', 'SNES Jr. (SNS-101)',
    'Nintendo 64DD', 'Panasonic Q (GameCube + DVD)', 'iQue Player', 'Nintendo Switch (V1 / V2)', 'Nintendo Switch 2', 'New Nintendo 2DS XL',
    'Game Boy Advance SP (AGS-001)', 'Nintendo DS (Tank)', 'PlayStation 2 Slim', 'Xbox Series X', 'Mega Drive II', 'Atari 2600']) {
    assert.equal(isHardwareTitle(t), true, t);
  }
  for (const t of ['Nintendo Switch Sports', 'Wii Sports', 'Game Boy Camera', 'Nintendo Land', 'Advance Wars', 'Tetris', 'Pokémon Rouge', 'Super Mario Land', 'Zelda']) {
    assert.equal(isHardwareTitle(t), false, t);
  }
  assert.equal(cleanHardwareName('Nintendo Wii Mini (RVL-201)'), 'Nintendo Wii Mini');
});

test('import : ta liste de consoles (éléments collés sur la même ligne, format Titre | Région | Loose | Complet)', () => {
  const r = P.parseAny(readFileSync('tests/fixtures/liste-consoles.txt', 'utf8'));
  assert.equal(r.length, 40, 'les 40 éléments sont lus, même s\'il y en a plusieurs par ligne');
  assert.ok(r.every((x) => x.catalogItem.category === 'console'), 'tout est classé en console');
  assert.ok(r.every((x) => x.catalogItem.brand === 'Nintendo'), 'marque Nintendo partout (Panasonic Q et iQue compris)');
  assert.ok(r.every((x) => x.entry.status === 'missing'));
  const famicom = r[0];
  assert.equal(famicom.catalogItem.title, 'Famicom (AV / HVC-001)');
  assert.equal(famicom.catalogItem.platform, 'Famicom');
  assert.equal(famicom.entry.condition, 'Exclu Japon', 'la région n\'est plus prise pour un type');
  assert.equal(famicom.entry.priceLoose, '35 € – 60 €');
  assert.equal(famicom.entry.priceComplete, '80 € – 150 €');
  const n64dd = r.find((x) => x.catalogItem.title === 'Nintendo 64DD');
  assert.equal(n64dd.entry.priceComplete, '1 200 € – 1 900 €');
  assert.equal(r.find((x) => x.catalogItem.title.startsWith('Game Boy (DMG')).catalogItem.category, 'console', 'une parenthèse ne fait plus passer une console pour un jeu');
});

test('import : option « consoles / jeux » et détection par section', () => {
  assert.equal(P.parseAny('[ ] Game Boy | PAL', '', { category: 'game' })[0].catalogItem.category, 'game');
  assert.equal(P.parseAny('[ ] Tetris | PAL', '', { category: 'console' })[0].catalogItem.category, 'console');
  const mixed = P.parseAny('=== GAME BOY ===\n[ ] Tetris | PAL\n[ ] Game Boy Color | PAL\n[ ] Zelda | PAL\n[ ] Game Boy Pocket | PAL').map((x) => x.catalogItem.category);
  assert.deepEqual(mixed, ['game', 'console', 'game', 'console'], 'section mélangée : décision élément par élément');
  const allHw = P.parseAny('=== MATÉRIEL ===\n[ ] Game Boy | PAL\n[ ] Une machine rare | PAL\n[ ] Game Boy Color | PAL\n[ ] Game Boy Pocket | PAL').map((x) => x.catalogItem.category);
  assert.deepEqual(allHw, ['console', 'console', 'console', 'console'], 'section presque entièrement composée de matériel');
  const legacy = P.parseAny('[X] Pokémon Rouge | Principal | PAL | Loose : 25 € | Complet : 100 €')[0];
  assert.equal(legacy.entry.condition, 'PAL');
  assert.equal(legacy.entry.priceLoose, '25 €');
  assert.equal(legacy.catalogItem.category, 'game');
});

/* ---------- Base de consoles ---------- */
test('base de consoles : cohérente (ids uniques, années plausibles, marques connues)', () => {
  assert.ok(CONSOLE_DB.length >= 50);
  assert.equal(new Set(CONSOLE_DB.map((c) => c.id)).size, CONSOLE_DB.length);
  for (const c of CONSOLE_DB) {
    assert.ok(c.year >= 1970 && c.year <= 2026, c.title);
    assert.ok(['Nintendo', 'Sega', 'Sony', 'Microsoft', 'Atari', 'Autre'].includes(c.brand), c.title);
    assert.equal(c.category, 'console');
    assert.ok(c.prompt.length > 8 && c.aliases.length > 0, c.title);
  }
  assert.equal(mediaKeyFor('Nintendo Game Boy Color'), 'game boy color');
  assert.equal(mediaKeyFor('Wii U'), 'wii u');
  assert.equal(mediaKeyFor('Wii'), 'wii');
  assert.equal(mediaKeyFor('PlayStation 2'), 'playstation 2');
  assert.equal(mediaKeyFor('Plateforme inconnue'), null);
  assert.equal(consoleDbIdFor('SNES'), 'console-super-nintendo-snes');
  assert.equal(new Set(MEDIA.map((m) => m.key)).size, MEDIA.length);
});

/* ---------- Reconnaissance : fusion texte + image ---------- */
const bestConsole = (text, vision) => rankRecognition(text, CONSOLE_DB, vision)[0];

test('reconnaissance : une console est reconnue par son texte seul, la variante précise gagne', () => {
  assert.equal(bestConsole('GAME BOY COLOR\nNintendo').item.title, 'Game Boy Color');
  assert.equal(bestConsole('PlayStation 2').item.title, 'Sony PlayStation 2');
  assert.equal(bestConsole('SEGA Dreamcast').item.title, 'Sega Dreamcast');
  assert.equal(bestConsole('SUPER NINTENDO\nENTERTAINMENT SYSTEM').item.title, 'Super Nintendo (SNES)');
  assert.equal(rankRecognition('lorem ipsum', CONSOLE_DB, null).length, 0);
});

test('reconnaissance : sans aucun texte, l\'image seule peut identifier une console', () => {
  const vision = { consoles: { 'console-game-boy-color': 0.82, 'console-game-boy': 0.1 }, platforms: {}, other: 0.01 };
  const r = rankRecognition('', CONSOLE_DB, vision);
  assert.equal(r[0].item.title, 'Game Boy Color');
  assert.ok(r[0].sources.image && !r[0].sources.text);
  assert.ok(r[0].score > 0.6);
  assert.equal(rankRecognition('', CONSOLE_DB, { consoles: { 'console-game-boy-color': 0.1 }, platforms: {}, other: 0 }).length, 0, 'image trop incertaine : on ne devine pas');
});

test('reconnaissance : texte et image d\'accord renforcent le score ; l\'image confirme la plateforme d\'un jeu', () => {
  const textOnly = rankRecognition('GAME BOY COLOR', CONSOLE_DB, null).find((x) => x.item.title === 'Game Boy Color');
  const both = rankRecognition('GAME BOY COLOR', CONSOLE_DB, { consoles: { 'console-game-boy-color': 0.9 }, platforms: {}, other: 0 }).find((x) => x.item.title === 'Game Boy Color');
  assert.ok(both.score >= textOnly.score && both.sources.image && both.sources.text);

  const games = [{ title: 'Sonic The Hedgehog 2', platform: 'Mega Drive', category: 'game' }, { title: 'Sonic The Hedgehog 2', platform: 'Master System', category: 'game' }];
  const r = rankRecognition('SONIC THE HEDGEHOG 2', games, { consoles: {}, platforms: { 'master system': 0.8, 'mega drive': 0.05 }, other: 0 });
  assert.equal(r[0].item.platform, 'Master System', 'l\'aspect du boîtier tranche entre deux plateformes');
  assert.equal(visionSignal(games[0], { consoles: {}, platforms: { 'mega drive': 0.4 } }), 0.4);
  assert.equal(rankRecognition('', games, { consoles: {}, platforms: { 'mega drive': 0.9 }, other: 0 }).length, 0, 'un jeu exige un titre lisible');
  assert.equal(looksUnrelated({ other: 0.8 }), true);
  assert.equal(looksUnrelated(null), false);
});

test('reconnaissance : sur une jaquette de jeu, la console citée dessus passe derrière le jeu', () => {
  const pool = [...CATALOG, ...CONSOLE_DB];
  const cover = rankRecognition('POKEMON\nVERSION ROUGE\nNintendo GAME BOY', pool, null);
  assert.equal(cover[0].item.title, 'Pokémon Version Rouge');
  const gb = cover.find((r) => r.item.title === 'Game Boy');
  assert.ok(!gb || gb.score < 0.6, 'la console « Game Boy » n\'est plus « très probable »');
  // une photo de console (texte = nom de la console) reste, elle, une console
  assert.equal(rankRecognition('GAME BOY COLOR\nNintendo', pool, null)[0].item.title, 'Game Boy Color');
  // si l'image confirme que c'est bien la console, on la garde
  const seen = { consoles: { 'console-game-boy': 0.8 }, platforms: {}, other: 0 };
  assert.ok(rankRecognition('POKEMON VERSION ROUGE GAME BOY', pool, seen).some((r) => r.item.title === 'Game Boy' && r.sources.image));
});

/* ---------- VisionService (faux modèle : le vrai CLIP se télécharge dans le navigateur) ---------- */
function fakeEngine() {
  const D = 24;
  const vecOf = (text) => { let h = 7; const v = []; for (let i = 0; i < D; i++) { for (const ch of `${text}#${i}`) h = (h * 31 + ch.charCodeAt(0)) >>> 0; v.push(((h % 2000) / 1000) - 1); } return v; };
  const tensor = (rows) => ({ dims: [rows.length, D], data: Float32Array.from(rows.flat()) });
  const calls = { textBatches: 0, images: 0, downloads: [] };
  return {
    calls, vecOf,
    loader: async () => ({
      env: {},
      AutoTokenizer: { from_pretrained: async () => (texts) => ({ texts }) },
      CLIPTextModelWithProjection: { from_pretrained: async (_m, o) => { o.progress_callback({ status: 'progress', file: 'text.onnx', loaded: 30, total: 60 }); return async (i) => { calls.textBatches += 1; return { text_embeds: tensor(i.texts.map(vecOf)) }; }; } },
      AutoProcessor: { from_pretrained: async () => async (image) => ({ image }) },
      CLIPVisionModelWithProjection: { from_pretrained: async (_m, o) => { o.progress_callback({ status: 'progress', file: 'vision.onnx', loaded: 90, total: 140 }); return async ({ image }) => { calls.images += 1; return { image_embeds: tensor([image.vec]) }; }; } },
      RawImage: { fromBlob: async (b) => ({ vec: b.vec }) }
    })
  };
}

test('VisionService : étiquettes, téléchargement suivi, analyse et probabilités', async () => {
  const labels = buildVisionLabels();
  assert.equal(labels.filter((l) => l.kind === 'console').length, CONSOLE_DB.length);
  assert.equal(labels.filter((l) => l.kind === 'media').length, MEDIA.length);
  assert.ok(labels.some((l) => l.kind === 'other'));

  const eng = fakeEngine();
  const vision = new VisionService({ loader: eng.loader });
  const events = [];
  assert.equal(vision.ready, false);
  await Promise.all([vision.load((e) => events.push(e)), vision.load()]); // deux appels simultanés : un seul chargement
  assert.equal(vision.ready, true);
  assert.deepEqual(events.filter((e) => e.phase === 'download').at(-1), { phase: 'download', loaded: 120, total: 200 }, 'progression cumulée de tous les fichiers');
  assert.ok(events.some((e) => e.phase === 'labels'));
  assert.equal(eng.calls.textBatches, Math.ceil(labels.length / 32), 'étiquettes encodées par lots, une seule fois');

  // une photo dont l'empreinte ressemble à « Game Boy Color » (+ bruit léger)
  const gbc = labels.find((l) => l.id === 'console-game-boy-color');
  const photo = { vec: eng.vecOf(gbc.prompt).map((x, i) => x + (i % 3 === 0 ? 0.02 : -0.02)) };
  const res = await vision.analyze(photo);
  assert.equal(res.top[0].id, 'console-game-boy-color');
  assert.ok(res.consoles['console-game-boy-color'] > 0.9);
  const total = Object.values(res.consoles).reduce((a, b) => a + b, 0) + Object.values(res.platforms).reduce((a, b) => a + b, 0) + res.other;
  assert.ok(Math.abs(total - 1) < 1e-6, 'les probabilités somment à 1');
  assert.equal(eng.calls.textBatches, Math.ceil(labels.length / 32), 'aucun ré-encodage des étiquettes à chaque photo');

  const sims = await vision.scoreTexts(res.embedding, [gbc.prompt, 'a photo of a banana']);
  assert.ok(sims[0] > sims[1] && sims[0] > 0.9);
  await assert.rejects(new VisionService({ loader: eng.loader }).analyze(photo), /non chargé/);
});

test('VisionService : un échec de chargement est signalé puis on peut réessayer', async () => {
  let attempts = 0;
  const eng = fakeEngine();
  const vision = new VisionService({ loader: async () => { attempts += 1; if (attempts === 1) throw new Error('réseau coupé'); return eng.loader(); } });
  await assert.rejects(vision.load(), /réseau coupé/);
  await vision.load();
  assert.equal(vision.ready, true);
});
