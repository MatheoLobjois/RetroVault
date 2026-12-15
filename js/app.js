/**
 * App - Contrôleur principal (BD interne + RAWG.io direct + Multi-utilisateur)
 */
import { StorageService } from './services/StorageService.js?v=4';
import { AuthService } from './services/AuthService.js?v=4';
import { CatalogService } from './services/CatalogService.js?v=4';
import { ScannerService } from './services/ScannerService.js?v=4';
import { createCloud } from './services/CloudService.js?v=4';
import { PdfService } from './services/PdfService.js?v=4';
import { ShareService } from './services/ShareService.js?v=4';
import { CollectionParserService } from './services/CollectionParserService.js?v=4';
import { CollectionStore } from './store/CollectionStore.js?v=4';

const storage = new StorageService();
const auth = new AuthService(storage);
const catalogService = new CatalogService(storage);
const cloud = createCloud();

let store = null;
let pendingLoginUserId = null;
let currentCapturedImage = '';

function escapeHTML(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => el.classList.remove('show'), 2700);
}

function renderCard(item, mode = 'collection') {
  const card = document.createElement('article');
  card.className = 'item-card';

  const typeBadge = item.isCollector
    ? '<span class="badge badge-collector">Collector</span>'
    : item.category === 'console'
      ? '<span class="badge badge-console">Console</span>'
      : '<span class="badge badge-game">Jeu</span>';

  const mediaContent = item.image
    ? `<img src="${escapeHTML(item.image)}" alt="${escapeHTML(item.title)}" loading="lazy">`
    : `<div class="card-placeholder">${item.category === 'console' ? '🕹️' : '👾'}</div>`;

  const priceBlock = (item.priceLoose || item.priceComplete)
    ? `<div class="card-prices">
        ${item.priceLoose ? `<div>${escapeHTML(item.priceLoose)}</div>` : ''}
        ${item.priceComplete ? `<div>${escapeHTML(item.priceComplete)}</div>` : ''}
       </div>`
    : '';

  let actionButtons = '';
  if (mode === 'catalog') {
    actionButtons = `
      <button class="btn btn-owned" data-add-status="owned">+ J'ai</button>
      <button class="btn btn-missing" data-add-status="missing">+ Manquant</button>
    `;
  } else if (mode === 'shared') {
    actionButtons = `<span class="badge badge-brand">Manquant</span>`;
  } else {
    actionButtons = `
      <button class="btn ${item.status === 'owned' ? 'btn-owned' : 'btn-missing'}" data-action="toggle" data-id="${escapeHTML(item.itemId)}">
        ${item.status === 'owned' ? "✓ J'ai" : '☆ Manquant'}
      </button>
      <button class="btn btn-ghost" data-action="delete" data-id="${escapeHTML(item.itemId)}" title="Retirer">✕</button>
    `;
  }

  card.innerHTML = `
    <div class="card-media">
      ${mediaContent}
      <div class="badge-group">
        <span class="badge badge-brand">${escapeHTML(item.brand)}</span>
        ${typeBadge}
      </div>
    </div>
    <div class="card-body">
      <h4 class="card-title">${escapeHTML(item.title)}</h4>
      <div class="card-meta">
        <span>${escapeHTML(item.platform || 'Rétro')}</span>
        ${item.year ? `<span>• ${escapeHTML(item.year)}</span>` : ''}
        ${!item.priceLoose && item.condition ? `<span>• ${escapeHTML(item.condition)}</span>` : ''}
      </div>
      ${priceBlock}
      <div class="card-actions">${actionButtons}</div>
    </div>
  `;

  if (mode === 'catalog') {
    card.querySelectorAll('[data-add-status]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await store.addOrSetStatus(item, btn.dataset.addStatus);
        showToast(`Ajouté (${btn.dataset.addStatus === 'owned' ? "J'ai" : 'Manquant'}) : ${item.title}`);
      });
    });
  }

  return card;
}

function render(state) {
  document.getElementById('active-user-name').textContent = state.activeUser.name;

  const merged = store.getMergedCollection();
  document.getElementById('stat-owned').textContent = merged.filter((i) => i.status === 'owned').length;
  document.getElementById('stat-missing').textContent = merged.filter((i) => i.status === 'missing').length;

  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === state.activeTab);
  });

  const exploreView = document.getElementById('view-explore');
  const backupView = document.getElementById('view-backup');

  if (state.activeTab === 'explore') {
    exploreView.classList.remove('hidden');
    backupView.classList.add('hidden');
    renderExplore(state, merged);
  } else {
    exploreView.classList.add('hidden');
    backupView.classList.remove('hidden');
  }
}

function renderExplore(state, merged) {
  const banner = document.getElementById('shared-banner');
  if (state.sharedWishlist) {
    banner.classList.remove('hidden');
    document.getElementById('shared-owner').textContent = state.sharedWishlist.ownerName;
  } else {
    banner.classList.add('hidden');
  }

  document.querySelectorAll('[data-filter-status]').forEach((c) => c.classList.toggle('active', c.dataset.filterStatus === state.filters.status));
  document.querySelectorAll('[data-filter-category]').forEach((c) => c.classList.toggle('active', c.dataset.filterCategory === state.filters.category));
  document.querySelectorAll('[data-filter-brand]').forEach((c) => c.classList.toggle('active', c.dataset.filterBrand === state.filters.brand));

  const isShared = Boolean(state.sharedWishlist);
  const sourceItems = isShared ? state.sharedWishlist.items : merged;
  const q = state.filters.search.toLowerCase().trim();

  const filtered = sourceItems.filter((item) => {
    if (!isShared && state.filters.status !== 'all' && item.status !== state.filters.status) return false;
    if (state.filters.category === 'collector' && !item.isCollector) return false;
    if (state.filters.category !== 'all' && state.filters.category !== 'collector' && item.category !== state.filters.category) return false;
    if (state.filters.brand !== 'all' && item.brand !== state.filters.brand) return false;
    if (q && !`${item.title} ${item.platform} ${item.brand} ${item.condition || ''}`.toLowerCase().includes(q)) return false;
    return true;
  });

  const grid = document.getElementById('items-grid');
  grid.innerHTML = '';
  if (filtered.length === 0) {
    grid.innerHTML = `<p style="color:var(--text-secondary);grid-column:1/-1;padding:20px;text-align:center;">Aucun élément dans ta collection actuelle pour ce filtre. Consulte les suggestions ci-dessous ou ajoute un élément.</p>`;
  } else {
    filtered.forEach((item) => grid.appendChild(renderCard(item, isShared ? 'shared' : 'collection')));
  }

  const catalogSection = document.getElementById('catalog-section');
  const catalogGrid = document.getElementById('catalog-grid');
  if (q.length >= 2 && (state.loadingSearch || state.searchSuggestions.length > 0)) {
    catalogSection.classList.remove('hidden');
    catalogGrid.innerHTML = state.loadingSearch && state.searchSuggestions.length === 0
      ? '<p style="color:var(--text-secondary)">Recherche en cours...</p>'
      : '';
    state.searchSuggestions.forEach((item) => catalogGrid.appendChild(renderCard(item, 'catalog')));
  } else {
    catalogSection.classList.add('hidden');
  }
}

async function openUserModal() {
  const users = await auth.getUsers();
  const listEl = document.getElementById('user-list');
  listEl.innerHTML = '';

  users.filter((u) => !u.cloud || u.id === store.state.activeUser.id).forEach((u) => {
    const isCurrent = u.id === store.state.activeUser.id;
    const row = document.createElement('div');
    row.className = `user-row ${isCurrent ? 'active-user' : ''}`;
    row.innerHTML = `
      <div>
        <strong>${escapeHTML(u.name)}</strong>
        <div style="font-size:0.78rem;color:var(--text-secondary);">${u.pinHash ? '🔒 PIN actif' : 'Sans PIN'} ${isCurrent ? '• Connecté' : ''}</div>
      </div>
      <button class="btn ${isCurrent ? 'btn-ghost' : 'btn-primary'}" data-uid="${escapeHTML(u.id)}">${isCurrent ? 'Connecté' : 'Se connecter'}</button>
    `;
    row.querySelector('[data-uid]').addEventListener('click', async () => {
      if (isCurrent) return;
      if (u.pinHash) {
        pendingLoginUserId = u.id;
        document.getElementById('pin-login-box').classList.remove('hidden');
        document.getElementById('pin-login-target').textContent = u.name;
        document.getElementById('pin-login-input').value = '';
        document.getElementById('pin-login-input').focus();
      } else {
        const loggedUser = await auth.login(u.id);
        await store.switchUser(loggedUser);
        closeUserModal();
        showToast(`Connecté en tant que ${loggedUser.name}`);
      }
    });
    listEl.appendChild(row);
  });

  document.getElementById('pin-login-box').classList.add('hidden');
  updateCloudUI();
  document.getElementById('user-modal').classList.add('open');
}

function closeUserModal() {
  pendingLoginUserId = null;
  document.getElementById('user-modal').classList.remove('open');
}

function openScanModal() {
  currentCapturedImage = '';
  document.getElementById('scan-form').reset();
  document.getElementById('photo-preview').innerHTML = '<span style="color:var(--text-muted);font-size:0.88rem;">Aperçu de la photo</span>';
  document.getElementById('scan-modal').classList.add('open');
}

function closeScanModal() {
  document.getElementById('scan-modal').classList.remove('open');
}

function bindEvents() {
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => store.setTab(btn.dataset.tab));
  });

  document.getElementById('btn-open-users').addEventListener('click', openUserModal);
  document.getElementById('btn-close-users').addEventListener('click', closeUserModal);

  document.getElementById('btn-confirm-pin').addEventListener('click', async () => {
    if (!pendingLoginUserId) return;
    try {
      const pin = document.getElementById('pin-login-input').value;
      const loggedUser = await auth.login(pendingLoginUserId, pin);
      await store.switchUser(loggedUser);
      closeUserModal();
      showToast(`Connecté en tant que ${loggedUser.name}`);
    } catch (err) {
      showToast(err.message);
    }
  });

  document.getElementById('create-user-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('new-user-name').value.trim();
    const pin = document.getElementById('new-user-pin').value.trim();
    if (!name) return;
    try {
      const created = await auth.createUser(name, pin);
      await store.switchUser(created);
      document.getElementById('new-user-name').value = '';
      document.getElementById('new-user-pin').value = '';
      closeUserModal();
      showToast(`Compte "${created.name}" créé !`);
    } catch (err) {
      showToast(err.message);
    }
  });

  document.getElementById('btn-open-scan').addEventListener('click', openScanModal);
  document.getElementById('btn-close-scan').addEventListener('click', closeScanModal);

  document.getElementById('camera-input').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      currentCapturedImage = await ScannerService.compressImage(file);
      document.getElementById('photo-preview').innerHTML = `<img src="${currentCapturedImage}" alt="Capture">`;
      const guess = ScannerService.guessMetadata(file.name);
      if (guess.suggestedTitle && !document.getElementById('item-title').value) {
        document.getElementById('item-title').value = guess.suggestedTitle;
      }
      document.getElementById('item-brand').value = guess.brand;
      document.getElementById('item-category').value = guess.category;
      document.getElementById('item-collector').checked = guess.isCollector;
      showToast('Photo compressée !');
      identifyFromPhoto(file);
    } catch {
      showToast('Lecture photo impossible.');
    }
  });

  document.getElementById('btn-autofill').addEventListener('click', async () => {
    const title = document.getElementById('item-title').value.trim();
    if (title.length < 2) return showToast('Saisis d\'abord un nom.');
    showToast('Recherche en cours…');
    const results = await catalogService.searchExternal(title);
    const hit = results[0];
    if (!hit) return showToast('Aucun résultat, complète à la main.');
    fillFromHit(hit);
    showToast(`Infos chargées : ${hit.title}${hit.year ? ' (' + hit.year + ')' : ''}`);
  });

  document.getElementById('scan-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = document.getElementById('item-title').value.trim();
    if (!title) return;
    const catItem = {
      id: `cat-custom-${Date.now()}`,
      title,
      category: document.getElementById('item-category').value,
      brand: document.getElementById('item-brand').value,
      platform: document.getElementById('item-platform').value.trim() || 'Rétro',
      year: Number(document.getElementById('item-year').value) || null,
      isCollector: document.getElementById('item-collector').checked,
      image: currentCapturedImage,
      source: 'user-photo'
    };
    const status = document.getElementById('item-status').value;
    const condition = document.getElementById('item-condition').value.trim();
    await store.addOrSetStatus(catItem, status, { condition, image: currentCapturedImage });
    closeScanModal();
    store.setTab('explore');
    showToast(`"${title}" enregistré !`);
  });

  let searchTimer;
  document.getElementById('search-input').addEventListener('input', (e) => {
    const val = e.target.value;
    store.setFilter('search', val);
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      store.searchCatalogAndApi(val);
    }, 300);
  });

  document.querySelectorAll('[data-filter-status]').forEach((c) => {
    c.addEventListener('click', () => store.setFilter('status', c.dataset.filterStatus));
  });
  document.querySelectorAll('[data-filter-category]').forEach((c) => {
    c.addEventListener('click', () => store.setFilter('category', c.dataset.filterCategory));
  });
  document.querySelectorAll('[data-filter-brand]').forEach((c) => {
    c.addEventListener('click', () => store.setFilter('brand', c.dataset.filterBrand));
  });

  document.getElementById('items-grid').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const { action, id } = btn.dataset;
    if (action === 'toggle') {
      await store.toggleStatus(id);
      showToast('Statut mis à jour');
    } else if (action === 'delete') {
      await store.removeFromCollection(id);
      showToast('Retiré de la collection');
    }
  });

  document.getElementById('btn-exit-shared').addEventListener('click', () => store.clearSharedWishlist());

  document.getElementById('import-list-file').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      showToast('Lecture du fichier…');
      let parsed;
      if (/\.xlsx?$/i.test(file.name)) {
        const sheets = await ScannerService.readSpreadsheet(file);
        parsed = sheets.flatMap(({ name, csv }) => CollectionParserService.parseAny(csv, name));
      } else {
        const text = await file.text();
        parsed = CollectionParserService.parseAny(text);
      }
      if (!parsed.length) return showToast('Aucun élément reconnu dans ce fichier.');
      await store.importParsedList(parsed);
      store.setTab('explore');
      showToast(`${parsed.length} éléments importés depuis ${file.name} !`);
    } catch (err) {
      console.error(err);
      showToast(`Import impossible : ${err.message}`);
    }
    e.target.value = '';
  });

  document.getElementById('btn-parse-text').addEventListener('click', async () => {
    const raw = document.getElementById('list-text-input').value;
    const parsed = CollectionParserService.parseAny(raw);
    if (parsed.length === 0) {
      showToast('Aucune ligne [ ] ou [X] détectée.');
      return;
    }
    await store.importParsedList(parsed);
    store.setTab('explore');
    showToast(`${parsed.length} éléments importés pour ${store.state.activeUser.name} !`);
  });

  document.getElementById('btn-share-link').addEventListener('click', async () => {
    const link = ShareService.encodeWishlist(store.getMergedCollection(), store.state.activeUser.name);
    if (navigator.share) {
      try { await navigator.share({ title: 'Ma liste de manquants RetroVault', url: link }); return; } catch { /* annulé → copie */ }
    }
    try {
      await navigator.clipboard.writeText(link);
      showToast('Lien des manquants copié !');
    } catch {
      window.prompt('Copie ce lien :', link);
    }
  });

  document.getElementById('btn-export-pdf').addEventListener('click', async () => {
    const missing = store.getMergedCollection().filter((i) => i.status === 'missing');
    if (!missing.length) return showToast('Aucun manquant à exporter.');
    try {
      showToast('Génération du PDF…');
      await PdfService.exportMissing(missing, store.state.activeUser.name);
    } catch (err) {
      console.error(err);
      showToast(`PDF impossible : ${err.message}`);
    }
  });

  document.getElementById('btn-export-json').addEventListener('click', () => {
    const payload = {
      user: store.state.activeUser.name,
      exportedAt: new Date().toISOString(),
      collection: store.getMergedCollection()
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `retrovault-${store.state.activeUser.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });
}


/* ===== Photo : OCR + préremplissage ===== */
function fillFromHit(hit) {
  document.getElementById('item-title').value = hit.title;
  document.getElementById('item-category').value = hit.category;
  document.getElementById('item-brand').value = hit.brand;
  document.getElementById('item-platform').value = hit.platform || '';
  document.getElementById('item-year').value = hit.year || '';
  document.getElementById('item-collector').checked = hit.isCollector;
}

async function identifyFromPhoto(file) {
  try {
    showToast('Lecture du texte sur la photo… (1re fois : ~10 Mo à télécharger)');
    const text = await ScannerService.readText(file);
    for (const q of ScannerService.textToQueries(text)) {
      const hits = await catalogService.searchExternal(q);
      if (hits.length) {
        fillFromHit(hits[0]);
        return showToast(`Reconnu : ${hits[0].title}${hits[0].year ? ' (' + hits[0].year + ')' : ''} — vérifie avant d'ajouter`);
      }
    }
    showToast('Texte non reconnu : saisis le nom puis clique 🔎 Auto.');
  } catch (err) {
    console.warn(err);
    showToast('Lecture automatique indisponible : saisis le nom puis 🔎 Auto.');
  }
}

/* ===== Cloud : comptes + synchro temps réel ===== */
const CLOUD_ERRORS = {
  'auth/invalid-credential': 'E-mail ou mot de passe incorrect.',
  'auth/wrong-password': 'E-mail ou mot de passe incorrect.',
  'auth/user-not-found': 'E-mail ou mot de passe incorrect.',
  'auth/email-already-in-use': 'Cet e-mail a déjà un compte.',
  'auth/weak-password': 'Mot de passe trop court (6 caractères min.).',
  'auth/invalid-email': 'E-mail invalide.',
  'auth/network-request-failed': 'Réseau indisponible.',
  'auth/unauthorized-domain': 'Domaine non autorisé : ajoute-le dans Firebase > Authentication > Paramètres > Domaines autorisés.'
};
const cloudMsg = (e) => CLOUD_ERRORS[e.code] || e.message;
const localIdOf = (fbUser) => `cloud-${fbUser.uid}`;
let stopWatch = null;
let syncChain = Promise.resolve();

async function cloudLocalUser(fbUser) {
  const user = { id: localIdOf(fbUser), name: fbUser.displayName || (fbUser.email || 'Compte').split('@')[0], pinHash: '', cloud: true, createdAt: new Date().toISOString() };
  await storage.saveUser(user);
  return user;
}

async function cloudPush(entry) {
  if (!cloud.user || entry.userId !== localIdOf(cloud.user)) return;
  try { await cloud.push(entry, await storage.getCatalogItem(entry.itemId)); }
  catch (e) { console.warn(e); showToast('Synchronisation cloud impossible (hors ligne ?)'); }
}

async function cloudRemove(userId, itemId) {
  if (!cloud.user || userId !== localIdOf(cloud.user)) return;
  try { await cloud.remove(itemId); } catch (e) { console.warn(e); }
}

async function applyRemote(docs) {
  const uid = localIdOf(cloud.user);
  const remoteIds = new Set();
  for (const d of docs) {
    if (!d?.entry) continue;
    remoteIds.add(d.entry.itemId);
    if (d.catalogItem) await storage.saveCatalogItem(d.catalogItem);
    await storage.saveUserEntry({ ...d.entry, userId: uid }, { silent: true });
  }
  for (const e of await storage.getUserEntries(uid)) {
    if (!remoteIds.has(e.itemId)) await storage.deleteUserEntry(uid, e.itemId, { silent: true });
  }
  if (store.state.activeUser.id === uid) await store.reload();
}

function startWatch() {
  stopWatch?.();
  stopWatch = cloud.watch(
    (docs) => { syncChain = syncChain.then(() => applyRemote(docs)).catch((e) => console.warn(e)); },
    (err) => { console.warn(err); showToast('Synchro cloud interrompue : vérifie les règles Firestore.'); }
  );
}

async function enterCloudSession(fbUser, migrateFromUserId = null) {
  const user = await cloudLocalUser(fbUser);
  if (migrateFromUserId) {
    for (const e of await storage.getUserEntries(migrateFromUserId)) {
      const { key, ...rest } = e;
      await storage.saveUserEntry({ ...rest, userId: user.id }); // le hook l'envoie au cloud
    }
  }
  await store.switchUser(user);
  startWatch();
}

function updateCloudUI() {
  const logged = Boolean(cloud.user);
  document.getElementById('cloud-form').classList.toggle('hidden', !cloud.enabled || logged);
  document.getElementById('btn-cloud-logout').classList.toggle('hidden', !logged);
  document.getElementById('cloud-status').textContent = !cloud.enabled
    ? 'Non configuré : renseigne js/config.js (voir README) pour synchroniser tes appareils.'
    : logged ? `Connecté : ${cloud.user.email} — collection synchronisée sur tous tes appareils.`
      : 'Connecte-toi pour retrouver ta collection sur tous tes appareils.';
}

function bindCloudEvents() {
  storage.hooks = { saved: cloudPush, deleted: cloudRemove };
  const val = (id) => document.getElementById(id).value.trim();

  document.getElementById('cloud-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const u = await cloud.signIn(val('cloud-email'), document.getElementById('cloud-password').value);
      await enterCloudSession(u);
      updateCloudUI(); closeUserModal();
      showToast(`Connecté : ${u.displayName || u.email}`);
    } catch (err) { showToast(cloudMsg(err)); }
  });

  document.getElementById('btn-cloud-signup').addEventListener('click', async () => {
    const name = val('cloud-name'), email = val('cloud-email'), pw = document.getElementById('cloud-password').value;
    if (!name || !email || !pw) return showToast('Pseudo, e-mail et mot de passe requis.');
    try {
      const prev = store.state.activeUser;
      const u = await cloud.signUp(name, email, pw);
      await enterCloudSession(u, prev.cloud ? null : prev.id);
      updateCloudUI(); closeUserModal();
      showToast('Compte créé : ta collection actuelle a été envoyée dans le cloud.');
    } catch (err) { showToast(cloudMsg(err)); }
  });

  document.getElementById('btn-cloud-logout').addEventListener('click', async () => {
    stopWatch?.(); stopWatch = null;
    await cloud.signOut();
    const users = await auth.getUsers();
    await store.switchUser(users.find((u) => !u.cloud) || users[0]);
    updateCloudUI(); closeUserModal();
    showToast('Déconnecté du cloud.');
  });
}

(async function start() {
  try {
  const users = await auth.ensureDefaultUsers();
  await cloud.init().catch((e) => console.warn('Cloud indisponible', e));
    let firstUser = users.find((u) => !u.cloud) || users[0];
    if (cloud.user) firstUser = await cloudLocalUser(cloud.user);
    store = new CollectionStore(storage, catalogService, firstUser);
  store.subscribe(render);
  bindEvents();
  await store.init(ShareService.parseSharedWishlistFromHash());
    if (cloud.user) startWatch();
    bindCloudEvents();
    document.getElementById('app-version').textContent = 'v4 ✓';
    window.__rvBooted = true;
  } catch (err) {
    console.error(err);
    document.body.insertAdjacentHTML('afterbegin', `<p style="padding:16px;background:#7f1d1d;color:#fff">Erreur au démarrage : ${escapeHTML(err.message)}. Ouvre la console (F12) ; si IndexedDB est bloqué (navigation privée ?), réessaie en navigation normale.</p>`);
  }
})();
