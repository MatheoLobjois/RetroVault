import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { JSDOM } from 'jsdom';
import { build } from 'esbuild';
import path from 'node:path';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';

const emptyConfigPlugin = { name: 'empty-config', setup(b) { b.onResolve({ filter: /\/config\.js/ }, () => ({ path: path.resolve('tests/fakes/empty-config.js') })); } };
const bundle = (await build({ entryPoints: ['js/app.js'], bundle: true, format: 'iife', write: false, logLevel: 'silent', plugins: [emptyConfigPlugin] })).outputFiles[0].text;
// Variante avec un faux compte en ligne (tests de l'onglet Amis)
const fakeCloudPlugin = { name: 'fake-cloud', setup(b) { b.onResolve({ filter: /services\/CloudService\.js/ }, () => ({ path: path.resolve('tests/fakes/fake-cloud.js') })); } };
const socialBundle = (await build({ entryPoints: ['js/app.js'], bundle: true, format: 'iife', write: false, logLevel: 'silent', plugins: [fakeCloudPlugin, emptyConfigPlugin] })).outputFiles[0].text;
const html = readFileSync('index.html', 'utf8');
const wait = (ms = 250) => new Promise((r) => setTimeout(r, ms));

const opened = [];
after(() => opened.forEach((w) => w.close()));

async function boot({ withIndexedDB = true, social = false, loggedOut = false } = {}) {
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'https://user.github.io/RetroVault/', pretendToBeVisual: true });
  const w = dom.window;
  if (withIndexedDB) { w.indexedDB = new IDBFactory(); w.IDBKeyRange = IDBKeyRange; } // base neuve à chaque test
  Object.defineProperty(w, 'crypto', { value: webcrypto });
  w.TextEncoder = TextEncoder;
  w.fetch = async () => ({ ok: true, json: async () => ({ search: [], entities: {}, query: { search: [] } }) });
  opened.push(w);
  if (loggedOut) w.__fakeLoggedOut = true;
  w.eval(social ? socialBundle : bundle);
  await wait(1200);
  return w;
}

test('e2e : parcours complet (recherche, ajout, import, panneau Données)', async () => {
  const w = await boot();
  const d = w.document;
  assert.equal(d.getElementById('app-version').textContent, 'v14 ✓');
  assert.ok(/Aucun élément/.test(d.getElementById('items-grid').innerHTML));

  const si = d.getElementById('search-input');
  si.value = 'pokémon'; si.dispatchEvent(new w.Event('input', { bubbles: true })); await wait(900);
  const add = d.querySelectorAll('#catalog-grid [data-add-status]');
  assert.ok(add.length > 0, 'résultats de recherche avec boutons');
  add[0].click(); await wait();
  si.value = ''; si.dispatchEvent(new w.Event('input', { bubbles: true })); await wait();
  assert.equal(d.querySelectorAll('#items-grid .item-card').length, 1);
  assert.equal(d.getElementById('stat-owned').textContent, '1');

  d.querySelector('#items-grid [data-action="toggle"]').click(); await wait();
  assert.equal(d.getElementById('stat-missing').textContent, '1');

  d.getElementById('list-text-input').value = '=== GAME BOY ===\n[X] Tetris | Principal | PAL\n[ ] Pokémon Bleu | Principal | PAL';
  d.getElementById('btn-parse-text').click(); await wait(500);
  assert.equal(d.querySelectorAll('#items-grid .item-card').length, 3);

  assert.equal(d.getElementById('btn-share-link'), null, 'plus de partage par lien');
  assert.equal(d.getElementById('btn-export-json'), null, 'plus d\'export JSON');
  assert.ok(d.getElementById('btn-export-pdf'), 'le PDF reste disponible');
  w.close();
});

test('e2e : la vue « base de données » affiche contenu et source', async () => {
  const w = await boot();
  const d = w.document;
  d.getElementById('btn-open-db').click(); await wait(300);
  assert.ok(d.getElementById('db-modal').classList.contains('open'));
  assert.match(d.getElementById('db-content').textContent, /IndexedDB/);
  assert.match(d.getElementById('db-content').textContent, /profil\(s\) local/);
  w.close();
});

test("e2e : IndexedDB bloqué => l'app démarre quand même, avec avertissement", async () => {
  const w = await boot({ withIndexedDB: false });
  const d = w.document;
  assert.equal(d.getElementById('app-version').textContent, 'v14 ✓');
  assert.equal(w.__rvBooted, true);
  assert.ok(!d.getElementById('storage-warning').classList.contains('hidden'));
  d.getElementById('list-text-input').value = '[X] Tetris | Principal | PAL';
  d.getElementById('btn-parse-text').click(); await wait(400);
  assert.equal(d.querySelectorAll('#items-grid .item-card').length, 1, "l'app reste utilisable en mémoire");
  w.close();
});

test('e2e : contenu hostile échappé (pas de XSS à l\'affichage)', async () => {
  const w = await boot();
  const d = w.document;
  d.getElementById('list-text-input').value = '[X] <img src=x onerror=window.__xss=1> | Principal | PAL';
  d.getElementById('btn-parse-text').click(); await wait(500);
  assert.equal(d.querySelectorAll('#items-grid img[src="x"]').length, 0);
  assert.equal(w.__xss, undefined);
  assert.match(d.getElementById('items-grid').textContent, /<img src=x/);
  w.close();
});

test('e2e : onglet Amis (liste, manquants d\'un ami, envoi, boîte de réception, XSS)', async () => {
  const w = await boot({ social: true });
  const d = w.document;
  const state = w.__fakeState;
  await wait(800); // le cloud est initialisé en arrière-plan
  assert.equal(d.getElementById('friends-badge').textContent, '1', 'badge de messages non lus');

  d.querySelector('[data-tab="friends"]').click(); await wait(500);
  assert.ok(!d.getElementById('view-friends').classList.contains('hidden'));
  assert.equal(d.getElementById('my-username').textContent, '@moi');
  assert.match(d.getElementById('friend-list').textContent, /@bob/);

  // le contenu envoyé par un autre utilisateur est affiché sans interprétation HTML
  assert.equal(d.querySelectorAll('#inbox-list b').length, 0, 'pas de HTML injecté depuis un message');
  assert.match(d.getElementById('inbox-list').textContent, /<b>ça<\/b>/);

  d.querySelector('[data-fa="wish"]').click(); await wait(300);
  assert.ok(d.getElementById('wish-modal').classList.contains('open'), 'la visionneuse s\'ouvre');
  assert.match(d.getElementById('wish-title').textContent, /@bob/);
  assert.match(d.getElementById('wish-body').textContent, /Zelda <i>Wii<\/i>/);
  assert.equal(d.querySelectorAll('#wish-body i').length, 0, 'texte affiché sans interprétation HTML');
  d.getElementById('btn-close-wish').click();

  // envoyer ses manquants à un ami
  d.getElementById('list-text-input').value = '[ ] Pokémon X | Principal | PAL\n[ ] Pokémon Y | Principal | PAL';
  d.getElementById('btn-parse-text').click(); await wait(500);
  d.querySelector('[data-tab="friends"]').click(); await wait(200);
  Object.defineProperty(w, 'prompt', { value: () => 'Salut !', configurable: true });
  d.querySelector('[data-fa="send"]').click(); await wait(300);
  assert.deepEqual(JSON.parse(JSON.stringify(state.sent[0])), { to: 'u-bob', n: 2, message: 'Salut !' }); // objets issus d'un autre contexte (jsdom)

  // ajouter un ami (inconnu => erreur claire)
  d.getElementById('friend-username').value = 'inconnu';
  d.getElementById('btn-add-friend').click(); await wait(200);
  assert.match(d.getElementById('toast').textContent, /Aucun utilisateur/);

  d.querySelector('[data-fa="read"]').click(); await wait(300);
  assert.equal(d.getElementById('friends-badge').classList.contains('hidden'), true);
  w.close();
});

test('e2e : formats loose / en boîte / complet (carte, filtre, recherche, base)', async () => {
  const w = await boot();
  const d = w.document;
  d.getElementById('list-text-input').value = '[X] Zelda (complet) | Principal | PAL\n[X] Tetris | Principal | PAL\n[ ] Mario (loose) | Principal | PAL';
  d.getElementById('btn-parse-text').click(); await wait(600);
  assert.equal(d.querySelectorAll('#items-grid .item-card').length, 3);
  assert.equal(d.querySelectorAll('.format-tag.fmt-complete').length, 1, 'format lu dans le titre');
  assert.equal(d.querySelector('[data-filter-format="complete"]').textContent, 'Complet (1)');
  assert.equal(d.querySelector('[data-filter-format="none"]').textContent, 'Non précisé (1)');

  // changer le format d'une carte
  const tetris = [...d.querySelectorAll('#items-grid .item-card')].find((c) => /Tetris/.test(c.textContent));
  const sel = tetris.querySelector('select[data-action="format"]');
  sel.value = 'boxed'; sel.dispatchEvent(new w.Event('change', { bubbles: true })); await wait(300);
  assert.equal(d.querySelectorAll('.format-tag.fmt-boxed').length, 1);

  // filtrer
  d.querySelector('[data-filter-format="boxed"]').click(); await wait(200);
  assert.equal(d.querySelectorAll('#items-grid .item-card').length, 1);
  assert.match(d.getElementById('items-grid').textContent, /Tetris/);
  d.querySelector('[data-filter-format="all"]').click(); await wait(200);
  assert.equal(d.querySelectorAll('#items-grid .item-card').length, 3);

  // ajouter depuis la recherche avec un format
  const si = d.getElementById('search-input');
  si.value = 'pokémon'; si.dispatchEvent(new w.Event('input', { bubbles: true })); await wait(900);
  const card = d.querySelector('#catalog-grid .item-card');
  card.querySelector('[data-add-format]').value = 'complete';
  card.querySelector('[data-add-status="missing"]').click(); await wait(400);
  si.value = ''; si.dispatchEvent(new w.Event('input', { bubbles: true })); await wait(300);
  assert.equal(d.querySelectorAll('.format-tag.fmt-complete').length, 2);

  d.getElementById('btn-open-db').click(); await wait(300);
  assert.match(d.getElementById('db-content').textContent, /Format/);
  assert.match(d.getElementById('db-content').textContent, /En boîte/);
  w.close();
});

test('e2e : à la connexion, la collection locale peut être envoyée vers le compte en ligne', async () => {
  const w = await boot({ social: true, loggedOut: true });
  const d = w.document;
  await wait(600);
  assert.ok(!d.getElementById('cloud-banner').classList.contains('hidden'), 'bannière « connecte-toi » visible');
  d.getElementById('list-text-input').value = '[X] Tetris | Principal | PAL\n[ ] Zelda | Principal | PAL';
  d.getElementById('btn-parse-text').click(); await wait(500);

  d.getElementById('btn-open-users').click(); await wait(300);
  d.getElementById('cloud-email').value = 'moi@x.io';
  d.getElementById('cloud-password').value = 'motdepasse-solide';
  Object.defineProperty(w, 'confirm', { value: () => true, configurable: true });
  d.getElementById('cloud-form').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true })); await wait(800);

  assert.equal(d.getElementById('active-user-name').textContent, 'Moi');
  assert.equal(w.__fakeState.pushed.length, 2, 'les 2 éléments locaux sont envoyés au compte');
  assert.ok(d.getElementById('cloud-banner').classList.contains('hidden'), 'bannière masquée une fois connecté');
  w.close();
});

test('e2e : fenêtre « Mon compte » sans profils locaux ni PIN, avec aide mot de passe', async () => {
  const w = await boot();
  const d = w.document;
  assert.equal(d.getElementById('active-user-name').textContent, 'Invité');
  d.getElementById('btn-open-users').click(); await wait(200);
  assert.ok(d.getElementById('user-modal').classList.contains('open'));
  assert.equal(d.getElementById('create-user-form'), null);
  assert.equal(d.getElementById('pin-login-box'), null);
  assert.equal(d.getElementById('new-user-pin'), null);
  assert.match(d.getElementById('guest-note').textContent, /invité/);
  assert.match(d.getElementById('pw-hint').textContent, /72/);
  w.close();
});

test('e2e : état vide, tableau de bord, filtres repliables', async () => {
  const w = await boot();
  const d = w.document;
  assert.ok(d.querySelector('#items-grid .empty-state'), 'état vide avec appels à l\'action');
  assert.ok(!d.getElementById('btn-header-login') || d.getElementById('btn-header-login').classList.contains('hidden'), 'pas de bouton Se connecter sans compte en ligne configuré');
  assert.equal(d.getElementById('dash-percent').textContent, '0');

  d.querySelector('[data-empty="photo"]').click(); await wait(100);
  assert.ok(d.getElementById('scan-modal').classList.contains('open'), 'le bouton « photo » de l\'état vide ouvre la fenêtre photo');
  d.getElementById('btn-close-scan').click();

  d.getElementById('list-text-input').value = '[X] Tetris | Principal | PAL\n[X] Zelda | Principal | PAL\n[ ] Mario | Principal | PAL\n[ ] Metroid | Principal | PAL';
  d.getElementById('btn-parse-text').click(); await wait(500);
  assert.equal(d.getElementById('dash-percent').textContent, '50', '2 possédés sur 4');
  assert.equal(d.getElementById('progress-bar').style.width, '50%');

  d.querySelector('[data-filter-status="missing"]').click(); await wait(200);
  assert.equal(d.getElementById('filters-count').textContent, '1');
  assert.equal(d.querySelectorAll('#items-grid .item-card').length, 2);
  assert.equal(d.querySelector('.item-card').dataset.brand.length > 0, true, 'couleur de constructeur');
  d.getElementById('btn-reset-filters').click(); await wait(200);
  assert.equal(d.querySelectorAll('#items-grid .item-card').length, 4);
  assert.ok(d.getElementById('filters-count').classList.contains('hidden'));
  w.close();
});

test('e2e : le bouton « Se connecter » n\'apparaît qu\'en mode invité (compte en ligne configuré)', async () => {
  const w = await boot({ social: true, loggedOut: true });
  const d = w.document;
  await wait(800);
  const btn = d.getElementById('btn-header-login');
  assert.ok(!btn.classList.contains('hidden'), 'visible pour un invité');
  assert.equal(d.getElementById('active-user-name').textContent, 'Invité');
  btn.click(); await wait(150);
  assert.ok(d.getElementById('user-modal').classList.contains('open'), 'ouvre la fenêtre de connexion');

  d.getElementById('cloud-email').value = 'moi@x.io';
  d.getElementById('cloud-password').value = 'motdepasse-solide';
  d.getElementById('cloud-form').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true })); await wait(700);
  assert.ok(btn.classList.contains('hidden'), 'masqué une fois connecté');
  assert.equal(d.getElementById('active-user-name').textContent, 'Moi');
  w.close();
});

test('e2e : le bouton « Se connecter » est masqué pour un utilisateur déjà connecté', async () => {
  const w = await boot({ social: true });
  await wait(800);
  assert.ok(w.document.getElementById('btn-header-login').classList.contains('hidden'));
  w.close();
});

test('e2e : visionneuse — grosse liste d\'un ami (groupes, recherche, filtres, pagination, « Tu l\'as »)', async () => {
  const w = await boot({ social: true });
  const d = w.document;
  await wait(800);
  const platforms = ['Game Boy', 'Super Nintendo', 'Mega Drive', 'PlayStation'];
  w.__bigWishlist = Array.from({ length: 300 }, (_, i) => ({
    item_id: `i${i}`, title: `Jeu ${i}`, platform: platforms[i % 4], category: 'game',
    brand: ['Nintendo', 'Nintendo', 'Sega', 'Sony'][i % 4], year: 1990 + (i % 20), is_collector: i % 25 === 0, format: i % 3 === 0 ? 'complete' : ''
  })).concat([{ item_id: 'c1', title: 'Game Boy Color', platform: 'Game Boy Color', category: 'console', brand: 'Nintendo', year: 1998, is_collector: true }]);
  // je possède « Jeu 4 » (Game Boy) : il doit être repéré
  d.getElementById('list-text-input').value = '=== GAME BOY ===\n[X] Jeu 4 | Principal | PAL';
  d.getElementById('btn-parse-text').click(); await wait(500);
  d.querySelector('[data-tab="friends"]').click(); await wait(400);
  d.querySelector('[data-fa="wish"]').click(); await wait(400);

  assert.equal(d.querySelectorAll('#wish-stats .wish-stat')[0].textContent.trim(), '301 au total');
  const groups = [...d.querySelectorAll('#wish-body .wish-group')];
  assert.equal(groups.length, 5, '4 plateformes + « Consoles »');
  const sections = [...d.querySelectorAll('#wish-body .wish-section')];
  assert.equal(sections.length, 2, 'deux blocs distincts : consoles et jeux');
  assert.match(sections[0].textContent, /Consoles/);
  assert.match(sections[1].textContent, /Jeux/);
  assert.match(groups[0].querySelector('summary').textContent, /Nintendo/, 'les consoles sont rangées par constructeur');
  assert.ok(groups[0].open, 'le petit groupe « Consoles » est ouvert');
  assert.ok(groups.slice(1).every((g) => !g.open), 'liste longue : les autres groupes sont repliés pour garder une vue d\'ensemble');
  assert.equal(d.querySelectorAll('#wish-body .wish-card').length, 241, '4 groupes limités à 60 cartes + 1 console');

  // recherche : ouvre les groupes concernés
  const search = d.getElementById('wish-search');
  search.value = 'jeu 17'; search.dispatchEvent(new w.Event('input', { bubbles: true })); await wait(150);
  const hits = [...d.querySelectorAll('#wish-body .wish-card .wish-title')].map((e) => e.textContent);
  assert.ok(hits.includes('Jeu 17') && hits.every((t) => /jeu 17/i.test(t)));
  search.value = ''; search.dispatchEvent(new w.Event('input', { bubbles: true })); await wait(100);

  // filtre console + plateforme
  d.querySelector('[data-wish-type="console"]').click(); await wait(100);
  assert.equal(d.querySelectorAll('#wish-body .wish-card').length, 1);
  d.querySelector('[data-wish-type="all"]').click(); await wait(100);
  const sel = d.getElementById('wish-platform');
  sel.value = 'game:Game Boy'; sel.dispatchEvent(new w.Event('change', { bubbles: true })); await wait(100);
  assert.equal(d.querySelectorAll('#wish-body .wish-group').length, 1);
  assert.equal(d.querySelectorAll('#wish-body .wish-card').length, 60, 'pagination : 60 cartes d\'abord (sur 75)');
  d.querySelector('[data-wish-more]').click(); await wait(100);
  assert.equal(d.querySelectorAll('#wish-body .wish-card').length, 75, 'les 75 jeux Game Boy sont affichés après « Afficher plus »');
  assert.equal(d.querySelectorAll('[data-wish-more]').length, 0);

  // « Tu l'as »
  assert.ok(!d.getElementById('wish-own-chip').classList.contains('hidden'));
  assert.match(d.getElementById('wish-own-chip').textContent, /\(1\)/);
  d.getElementById('wish-own-chip').click(); await wait(100);
  const own = [...d.querySelectorAll('#wish-body .wish-card')];
  assert.equal(own.length, 1);
  assert.match(own[0].textContent, /Jeu 4/);
  assert.ok(own[0].classList.contains('mine'));
  w.close();
});

test('e2e : une liste reçue s\'ouvre dans la visionneuse et se marque comme lue', async () => {
  const w = await boot({ social: true });
  const d = w.document;
  await wait(800);
  d.querySelector('[data-tab="friends"]').click(); await wait(500);
  assert.match(d.querySelector('.share-preview').textContent, /Pokémon Y/);
  d.querySelector('[data-fa="openshare"]').click(); await wait(400);
  assert.match(d.getElementById('wish-title').textContent, /Reçu de @bob/);
  assert.match(d.getElementById('wish-body').textContent, /Pokémon Y/);
  assert.equal(w.__fakeState.inbox[0].read_at, 'now', 'marquée lue à l\'ouverture');
  w.close();
});

test('e2e : collection séparée en « Consoles » et « Jeux », avec correction à la main', async () => {
  const w = await boot();
  const d = w.document;
  d.getElementById('list-text-input').value = '=== GAME BOY ===\n[X] Tetris | PAL\n[X] Game Boy Color | PAL\n[ ] Zelda | PAL\n[ ] Game Boy Pocket | PAL';
  d.getElementById('btn-parse-text').click(); await wait(500);

  const heads = [...d.querySelectorAll('#items-grid .grid-section')];
  assert.equal(heads.length, 2);
  assert.match(heads[0].textContent, /Consoles/); assert.equal(heads[0].querySelector('b').textContent, '2');
  assert.match(heads[1].textContent, /Jeux/); assert.equal(heads[1].querySelector('b').textContent, '2');
  assert.ok(d.getElementById('items-grid').firstElementChild.classList.contains('console'), 'les consoles d\'abord');

  // erreur de classement : on corrige à la main (Jeu -> Console)
  const tetris = [...d.querySelectorAll('#items-grid .item-card')].find((c) => /Tetris/.test(c.textContent));
  const sel = tetris.querySelector('select[data-action="category"]');
  assert.equal(sel.value, 'game');
  sel.value = 'console'; sel.dispatchEvent(new w.Event('change', { bubbles: true })); await wait(300);
  assert.equal(d.querySelector('#items-grid .grid-section.console b').textContent, '3');
  assert.equal(d.querySelector('#items-grid .grid-section.game b').textContent, '1');
  w.close();
});

test('e2e : option d\'import « uniquement des jeux » puis reclassement automatique des consoles', async () => {
  const w = await boot();
  const d = w.document;
  d.getElementById('import-type').value = 'game';
  d.getElementById('list-text-input').value = '[ ] Famicom | Exclu Japon | Loose : 35 € | Complet : 80 € [ ] Nintendo Switch Sports | PAL [ ] Wii Mini | PAL';
  d.getElementById('btn-parse-text').click(); await wait(500);
  assert.equal(d.querySelectorAll('#items-grid .item-card').length, 3, '3 éléments sur une seule ligne');
  assert.equal(d.querySelector('#items-grid .grid-section.console'), null, 'tout a été forcé en jeu');

  d.getElementById('btn-reclassify').click(); await wait(500);
  assert.equal(d.querySelector('#items-grid .grid-section.console b').textContent, '2', 'Famicom et Wii Mini repassent en consoles');
  assert.equal(d.querySelector('#items-grid .grid-section.game b').textContent, '1', 'Nintendo Switch Sports reste un jeu');
  assert.match(d.getElementById('toast').textContent, /2 élément/);
  d.getElementById('btn-reclassify').click(); await wait(300);
  assert.match(d.getElementById('toast').textContent, /Rien à corriger/);
  w.close();
});

test('e2e : fiche d\'ajout — console trouvée par nom, J\'ai par défaut, format à la main, bloc Consoles, photo suivante', async () => {
  const w = await boot();
  const d = w.document;
  d.getElementById('btn-open-scan').click(); await wait(100);

  // valeurs par défaut : « J'ai », aucun format, « Jeu »
  const active = (forId) => d.querySelector(`.seg[data-seg-for="${forId}"] .seg-btn.active`)?.dataset.value;
  assert.equal(active('item-status'), 'owned');
  assert.equal(active('item-format'), undefined);
  assert.equal(active('item-category'), 'game');

  // recherche par nom : la base de consoles intégrée répond, même hors ligne
  const search = d.getElementById('scan-search');
  search.value = 'game boy color';
  d.getElementById('btn-scan-search').click(); await wait(500);
  const cands = [...d.querySelectorAll('#scan-candidates .cand strong')].map((e) => e.textContent);
  assert.equal(cands[0], 'Game Boy Color');
  assert.equal(d.getElementById('item-title').value, 'Game Boy Color', 'fiche pré-remplie');
  assert.equal(d.getElementById('item-category').value, 'console');
  assert.equal(active('item-category'), 'console', 'le bouton « Console » est coché tout seul');
  assert.equal(d.getElementById('item-year').value, '1998');
  assert.equal(d.getElementById('item-platform').value, 'Game Boy Color');
  assert.equal(active('item-status'), 'owned', 'toujours « J\'ai »');

  // les gens précisent à la main : Complet (un 2e clic retire le choix)
  const seg = (forId, value) => d.querySelector(`.seg[data-seg-for="${forId}"] [data-value="${value}"]`);
  seg('item-format', 'complete').click();
  assert.equal(d.getElementById('item-format').value, 'complete');
  seg('item-format', 'complete').click();
  assert.equal(d.getElementById('item-format').value, '', 'un 2e clic retire le format');
  seg('item-format', 'boxed').click();
  assert.equal(active('item-format'), 'boxed');

  // correction à la main : ce n'est pas une console -> Jeu, puis on revient
  seg('item-category', 'game').click();
  assert.equal(d.getElementById('item-category').value, 'game');
  seg('item-category', 'console').click();

  // ajout puis « photo suivante » : le statut et le format sont conservés
  let cameraOpened = 0;
  d.getElementById('camera-input').addEventListener('click', (e) => { cameraOpened += 1; e.preventDefault(); });
  seg('item-status', 'missing').click();
  d.getElementById('scan-form').requestSubmit(d.querySelector('[data-next="1"]')); await wait(500);
  assert.equal(cameraOpened, 1, 'l\'appareil photo se rouvre');
  assert.ok(d.getElementById('scan-modal').classList.contains('open'));
  assert.equal(d.getElementById('item-title').value, '', 'fiche vidée');
  assert.equal(d.getElementById('item-status').value, 'missing', 'statut conservé');
  assert.equal(d.getElementById('item-format').value, 'boxed', 'format conservé');
  assert.equal(active('item-category'), 'game', 'type remis à « Jeu »');
  d.getElementById('btn-close-scan').click(); await wait(100);

  const cards = [...d.querySelectorAll('#items-grid .item-card')];
  assert.equal(cards.length, 1);
  assert.match(d.querySelector('#items-grid .grid-section.console').textContent, /Consoles/);
  assert.match(cards[0].textContent, /Game Boy Color/);
  assert.match(cards[0].textContent, /En boîte/);
  w.close();
});

test('e2e : l\'interrupteur de reconnaissance visuelle se souvient du choix', async () => {
  const w = await boot();
  const d = w.document;
  d.getElementById('btn-open-scan').click(); await wait(100);
  const toggle = d.getElementById('vision-toggle');
  assert.equal(toggle.checked, false, 'désactivée par défaut : aucun téléchargement sans accord');
  assert.match(d.querySelector('.vision-toggle').textContent, /150 Mo/);
  assert.match(d.querySelector('.vision-toggle').textContent, /nulle part/);
  assert.equal(w.localStorage.getItem('rv_vision'), null);
  toggle.checked = true; toggle.dispatchEvent(new w.Event('change', { bubbles: true })); await wait(200);
  assert.equal(w.localStorage.getItem('rv_vision'), '1');
  assert.ok(!d.getElementById('vision-status').classList.contains('hidden'), 'un message explique l\'état (téléchargement ou indisponible)');
  toggle.checked = false; toggle.dispatchEvent(new w.Event('change', { bubbles: true })); await wait(50);
  assert.equal(w.localStorage.getItem('rv_vision'), '0');
  w.close();
});
