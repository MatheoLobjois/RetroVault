import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import * as jspdf from 'jspdf';

import { CatalogService } from '../js/services/CatalogService.js';
import { CollectionParserService as P } from '../js/services/CollectionParserService.js';
import { AuthService } from '../js/services/AuthService.js';
import { ShareService } from '../js/services/ShareService.js';
import { PdfService } from '../js/services/PdfService.js';
import { StorageService } from '../js/services/StorageService.js';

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

/* ---------- PIN ---------- */
function fakeStorage(users = []) {
  return { getUsers: async () => users, saveUser: async (u) => { const i = users.findIndex((x) => x.id === u.id); if (i >= 0) users[i] = u; else users.push(u); return u; } };
}

test('PIN : salé, étiré, jamais en clair', async () => {
  const a = await AuthService.hashPin('1234');
  const b = await AuthService.hashPin('1234');
  assert.match(a, /^pbkdf2\$150000\$/);
  assert.notEqual(a, b); // sel aléatoire
  assert.ok(!a.includes('1234'));
  assert.equal(await AuthService.verifyPin('1234', a), true);
  assert.equal(await AuthService.verifyPin('0000', a), false);
});

test('PIN : ancien format SHA-256 accepté puis migré', async () => {
  const legacy = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('4321'))).toString('hex');
  const users = [{ id: 'u1', name: 'A', pinHash: legacy }];
  const auth = new AuthService(fakeStorage(users));
  await auth.login('u1', '4321');
  assert.match(users[0].pinHash, /^pbkdf2\$/);
});

test('PIN : verrouillage après 5 échecs, PIN invalide refusé', async () => {
  const users = [{ id: 'u1', name: 'A', pinHash: await AuthService.hashPin('1234') }];
  const auth = new AuthService(fakeStorage(users));
  for (let i = 0; i < 5; i++) await assert.rejects(auth.login('u1', '0000'), /incorrect/);
  await assert.rejects(auth.login('u1', '1234'), /Trop d'essais/);
  await assert.rejects(new AuthService(fakeStorage([])).createUser('X', 'abc'), /PIN/);
});

/* ---------- Lien de partage ---------- */
test('partage : lien hostile nettoyé et borné', () => {
  const payload = { o: 'x'.repeat(500), items: [{ t: 'Jeu', c: 'pirate', b: '<script>', f: '<img>' }, { t: 'Jeu2', f: 'complete' }, { t: '' }, null, ...Array.from({ length: 800 }, (_, i) => ({ t: `J${i}` }))] };
  globalThis.window = { location: { hash: '#wishlist=' + btoa(unescape(encodeURIComponent(JSON.stringify(payload)))), origin: 'https://x', pathname: '/' } };
  const r = ShareService.parseSharedWishlistFromHash();
  assert.equal(r.ownerName.length, 40);
  assert.equal(r.items.length, 500);
  assert.equal(r.items[0].category, 'game');
  assert.equal(r.items[0].brand, 'Autre');
  assert.equal(r.items[0].format, '', 'format inconnu rejeté');
  assert.equal(r.items[1].format, 'complete');
  globalThis.window = { location: { hash: '#wishlist=%%%pas-du-base64', origin: '', pathname: '' } };
  assert.equal(ShareService.parseSharedWishlistFromHash(), null);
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
