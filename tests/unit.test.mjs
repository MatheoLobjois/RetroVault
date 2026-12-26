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
