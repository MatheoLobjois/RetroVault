/**
 * App - Contrôleur principal (BD interne + RAWG.io direct + Multi-utilisateur)
 */
import { StorageService } from './services/StorageService.js?v=8';
import { AuthService } from './services/AuthService.js?v=8';
import { CatalogService } from './services/CatalogService.js?v=8';
import { ScannerService } from './services/ScannerService.js?v=8';
import { createCloud } from './services/CloudService.js?v=8';
import { PdfService } from './services/PdfService.js?v=8';
import { FORMATS, FORMAT_KEYS, FORMAT_HELP, stripPriceLabel } from './formats.js?v=8';
import { ShareService } from './services/ShareService.js?v=8';
import { CollectionParserService } from './services/CollectionParserService.js?v=8';
import { CollectionStore } from './store/CollectionStore.js?v=8';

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

const SAFE_IMAGE = /^(https:\/\/(commons|upload)\.wikimedia\.org\/|https:\/\/media\.rawg\.io\/|data:image\/(jpeg|png|webp);base64,)/;
const safeImage = (u) => (typeof u === 'string' && SAFE_IMAGE.test(u) ? u : '');

function renderCard(item, mode = 'collection') {
  const card = document.createElement('article');
  card.className = 'item-card';

  const typeBadge = item.isCollector
    ? '<span class="badge badge-collector">Collector</span>'
    : item.category === 'console'
      ? '<span class="badge badge-console">Console</span>'
      : '<span class="badge badge-game">Jeu</span>';

  const mediaContent = safeImage(item.image)
    ? `<img src="${escapeHTML(safeImage(item.image))}" alt="${escapeHTML(item.title)}" loading="lazy">`
    : `<div class="card-placeholder">${item.category === 'console' ? '🕹️' : '👾'}</div>`;

  const priceLine = (key, label, v) => (v
    ? `<div class="${item.format === key ? 'price-on' : ''}">${label} : ${escapeHTML(stripPriceLabel(v))}</div>` : '');
  const priceBlock = (item.priceLoose || item.priceBoxed || item.priceComplete)
    ? `<div class="card-prices">
        ${priceLine('loose', 'Loose', item.priceLoose)}
        ${priceLine('boxed', 'En boîte', item.priceBoxed)}
        ${priceLine('complete', 'Complet', item.priceComplete)}
       </div>`
    : '';

  const formatOptions = (selected, placeholder) => `<option value="">${placeholder}</option>`
    + FORMAT_KEYS.map((k) => `<option value="${k}"${selected === k ? ' selected' : ''}>${FORMATS[k]}</option>`).join('');
  let formatRow = '';
  if (mode === 'catalog') {
    formatRow = `<div class="card-format"><select class="select-field format-select" data-add-format aria-label="Format" title="${escapeHTML(FORMAT_HELP)}">${formatOptions('', 'Format ?')}</select></div>`;
  } else if (mode === 'collection') {
    const owned = item.status === 'owned';
    formatRow = `<div class="card-format"><select class="select-field format-select" data-action="format" data-id="${escapeHTML(item.itemId)}" aria-label="Format"
      title="${owned ? 'Format que tu possèdes' : 'Format que tu recherches'}">${formatOptions(item.format, owned ? 'Format ?' : 'Peu importe')}</select></div>`;
  }
  const formatTag = item.format ? `<span class="format-tag fmt-${escapeHTML(item.format)}">${escapeHTML(FORMATS[item.format] || '')}</span>` : '';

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
        ${formatTag}
      </div>
      ${priceBlock}
      ${formatRow}
      <div class="card-actions">${actionButtons}</div>
    </div>
  `;

  if (mode === 'catalog') {
    card.querySelectorAll('[data-add-status]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const format = card.querySelector('[data-add-format]')?.value || '';
        await store.addOrSetStatus(item, btn.dataset.addStatus, { format });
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

  for (const tab of ['explore', 'backup', 'friends']) {
    document.getElementById(`view-${tab}`).classList.toggle('hidden', state.activeTab !== tab);
  }
  if (state.activeTab === 'explore') renderExplore(state, merged);
  if (state.activeTab === 'friends') renderFriends();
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
  document.querySelectorAll('[data-filter-format]').forEach((c) => {
    const f = c.dataset.filterFormat;
    c.classList.toggle('active', f === state.filters.format);
    if (f !== 'all') {
      const n = merged.filter((i) => (f === 'none' ? !i.format : i.format === f)).length;
      c.textContent = `${c.dataset.label} (${n})`;
    }
  });

  const isShared = Boolean(state.sharedWishlist);
  const sourceItems = isShared ? state.sharedWishlist.items : merged;
  const q = state.filters.search.toLowerCase().trim();

  const filtered = sourceItems.filter((item) => {
    if (!isShared && state.filters.status !== 'all' && item.status !== state.filters.status) return false;
    if (state.filters.category === 'collector' && !item.isCollector) return false;
    if (state.filters.category !== 'all' && state.filters.category !== 'collector' && item.category !== state.filters.category) return false;
    if (state.filters.brand !== 'all' && item.brand !== state.filters.brand) return false;
    if (state.filters.format === 'none' && item.format) return false;
    if (!['all', 'none'].includes(state.filters.format) && item.format !== state.filters.format) return false;
    if (q && !`${item.title} ${item.platform} ${item.brand} ${item.condition || ''} ${FORMATS[item.format] || ''}`.toLowerCase().includes(q)) return false;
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
    const format = document.getElementById('item-format').value;
    await store.addOrSetStatus(catItem, status, { condition, image: currentCapturedImage, format });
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
  document.querySelectorAll('[data-filter-format]').forEach((c) => {
    c.addEventListener('click', () => store.setFilter('format', c.dataset.filterFormat));
  });
  document.getElementById('items-grid').addEventListener('change', async (e) => {
    const sel = e.target.closest('select[data-action="format"]');
    if (!sel) return;
    await store.setFormat(sel.dataset.id, sel.value);
    showToast(sel.value ? `Format : ${FORMATS[sel.value]}` : 'Format retiré');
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
      if (file.size > 5 * 1024 * 1024) { e.target.value = ''; return showToast('Fichier trop gros (5 Mo max).'); }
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

async function applyRemote({ docs, removed = [], full = true }) {
  const uid = localIdOf(cloud.user);
  const remoteIds = new Set();
  for (const d of docs) {
    if (!d?.entry) continue;
    remoteIds.add(d.entry.itemId);
    if (d.catalogItem) await storage.saveCatalogItem(d.catalogItem);
    await storage.saveUserEntry({ ...d.entry, userId: uid }, { silent: true });
  }
  for (const id of removed) await storage.deleteUserEntry(uid, id, { silent: true });
  if (full) {
    for (const e of await storage.getUserEntries(uid)) {
      if (!remoteIds.has(e.itemId)) await storage.deleteUserEntry(uid, e.itemId, { silent: true });
    }
  }
  if (store.state.activeUser.id === uid && (full || docs.length || removed.length)) await store.reload();
}

function startWatch() {
  stopWatch?.();
  stopWatch = cloud.watch(
    (delta) => { syncChain = syncChain.then(() => applyRemote(delta)).catch((e) => console.warn(e)); },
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
  document.getElementById('cloud-banner').classList.toggle('hidden', !cloud.enabled || logged);
  friendsLoadedAt = 0;
  updateInboxBadge();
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
      const prev = store.state.activeUser;
      const prevCount = prev.cloud ? 0 : (await storage.getUserEntries(prev.id)).length;
      const u = await cloud.signIn(val('cloud-email'), document.getElementById('cloud-password').value);
      const migrate = prevCount > 0 && window.confirm(`Envoyer les ${prevCount} élément(s) de « ${prev.name} » (stockés sur cet appareil) vers ton compte en ligne ?\n\nOK = les ajouter à ta collection en ligne.\nAnnuler = ne rien envoyer.`);
      await enterCloudSession(u, migrate ? prev.id : null);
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

/* ===== Amis et partage de manquants (Supabase) ===== */
const FRIENDS_TTL = 10000;
let friendsLoadedAt = 0;
let friendsBusy = false;
let friendsTimer = null;

const clip = (v, n) => escapeHTML(String(v ?? '').slice(0, n));
const socialReady = () => Boolean(cloud.enabled && cloud.supportsSocial && cloud.user);

function itemLine(x) {
  const fmt = FORMATS[x.format ?? x.f] || '';
  return `<li>${clip(x.title ?? x.t, 120)} <span class="muted">— ${clip(x.platform ?? x.p, 60)}${fmt ? ` · ${fmt}` : ''}${(x.is_collector ?? x.col) ? ' ★ Collector' : ''}</span></li>`;
}

async function updateInboxBadge() {
  const badge = document.getElementById('friends-badge');
  if (!socialReady()) return badge.classList.add('hidden');
  try {
    const n = Number(await cloud.unreadCount()) || 0;
    badge.textContent = String(n);
    badge.classList.toggle('hidden', n === 0);
  } catch { /* hors ligne : on garde l'ancien état */ }
}

function renderFriends(force = false) {
  const ok = socialReady();
  document.getElementById('friends-offline').classList.toggle('hidden', ok);
  document.getElementById('friends-online').classList.toggle('hidden', !ok);
  if (!ok) {
    document.getElementById('friends-offline-msg').textContent = cloud.enabled && cloud.supportsSocial
      ? 'Connecte-toi à ton compte en ligne pour ajouter des amis et partager tes manquants.'
      : 'Les amis et le partage nécessitent Supabase (voir le README).';
    return;
  }
  if (!force && Date.now() - friendsLoadedAt < FRIENDS_TTL) return;
  loadFriends();
}

async function loadFriends() {
  if (friendsBusy) return;
  friendsBusy = true;
  try {
    const [profile, rows, inbox] = await Promise.all([cloud.myProfile(), cloud.friendships(), cloud.inbox()]);
    friendsLoadedAt = Date.now();
    document.getElementById('my-username').textContent = profile?.username ? `@${profile.username}` : '';
    const friends = rows.filter((r) => r.status === 'accepted');
    const incoming = rows.filter((r) => r.status === 'pending' && r.incoming);
    const outgoing = rows.filter((r) => r.status === 'pending' && !r.incoming);

    document.getElementById('friend-requests').innerHTML = (incoming.length + outgoing.length) === 0
      ? '<p class="muted">Aucune demande en attente.</p>'
      : incoming.map((r) => `<div class="user-row"><div><strong>${clip(r.display_name || r.username, 40)}</strong> <span class="muted">@${clip(r.username, 20)} veut être ton ami</span></div>
          <div class="row-actions"><button class="btn btn-primary" data-fa="accept" data-fid="${clip(r.friendship_id, 20)}">Accepter</button>
          <button class="btn btn-ghost" data-fa="decline" data-fid="${clip(r.friendship_id, 20)}">Refuser</button></div></div>`).join('')
        + outgoing.map((r) => `<div class="user-row"><div>Demande envoyée à <strong>@${clip(r.username, 20)}</strong> <span class="muted">en attente</span></div>
          <button class="btn btn-ghost" data-fa="decline" data-fid="${clip(r.friendship_id, 20)}">Annuler</button></div>`).join('');

    document.getElementById('friend-list').innerHTML = friends.length === 0
      ? '<p class="muted">Pas encore d\'ami : ajoute un pseudo ci-dessus.</p>'
      : friends.map((r) => `<div class="user-row"><div><strong>${clip(r.display_name || r.username, 40)}</strong> <span class="muted">@${clip(r.username, 20)}</span></div>
          <div class="row-actions">
            <button class="btn btn-ghost" data-fa="wish" data-id="${clip(r.other_id, 40)}">👀 Ses manquants</button>
            <button class="btn btn-primary" data-fa="send" data-id="${clip(r.other_id, 40)}" data-u="${clip(r.username, 20)}">📤 Envoyer les miens</button>
            <button class="btn btn-danger" data-fa="decline" data-fid="${clip(r.friendship_id, 20)}" data-remove="1">Retirer</button>
          </div></div><div class="friend-wish hidden" id="wish-${clip(r.other_id, 40)}"></div>`).join('');

    document.getElementById('inbox-list').innerHTML = inbox.length === 0
      ? '<p class="muted">Rien reçu pour l\'instant.</p>'
      : inbox.map((m) => {
        const items = Array.isArray(m.items) ? m.items : [];
        return `<div class="share-card ${m.read_at ? '' : 'unread'}"><div><strong>${clip(m.sender_name || m.sender_username, 40)}</strong>
          <span class="muted">@${clip(m.sender_username, 20)} · ${clip(String(m.created_at).slice(0, 10), 10)} · ${items.length} élément(s)</span></div>
          ${m.message ? `<p style="margin:6px 0;">« ${clip(m.message, 280)} »</p>` : ''}
          <ul style="margin:6px 0 6px 18px;font-size:0.86rem;">${items.slice(0, 50).map(itemLine).join('')}</ul>
          ${items.length > 50 ? '<p class="muted">… et d\'autres.</p>' : ''}
          ${m.read_at ? '' : `<button class="btn btn-ghost" data-fa="read" data-id="${clip(m.id, 20)}">Marquer comme lu</button>`}</div>`;
      }).join('');
    updateInboxBadge();
  } catch (e) {
    console.warn(e);
    showToast(e.message);
  } finally { friendsBusy = false; }
}

function bindFriends() {
  const reload = () => { friendsLoadedAt = 0; return loadFriends(); };
  document.getElementById('btn-friends-login').addEventListener('click', () => openUserModal());
  document.getElementById('btn-banner-login').addEventListener('click', () => openUserModal());
  document.getElementById('btn-refresh-friends').addEventListener('click', reload);
  document.getElementById('btn-add-friend').addEventListener('click', async () => {
    const input = document.getElementById('friend-username');
    try {
      await cloud.sendFriendRequest(input.value);
      input.value = '';
      showToast('Demande envoyée !');
      reload();
    } catch (e) { showToast(e.message); }
  });
  document.getElementById('view-friends').addEventListener('click', async (ev) => {
    const btn = ev.target.closest('[data-fa]');
    if (!btn) return;
    const { fa, id, fid, u } = btn.dataset;
    try {
      if (fa === 'accept') { await cloud.acceptFriend(fid); showToast('Ami ajouté !'); reload(); }
      else if (fa === 'decline') {
        if (btn.dataset.remove && !window.confirm('Retirer cet ami ?')) return;
        await cloud.removeFriendship(fid); reload();
      } else if (fa === 'read') { await cloud.markRead(id); reload(); }
      else if (fa === 'wish') {
        const box = document.getElementById(`wish-${id}`);
        if (!box.classList.contains('hidden')) return box.classList.add('hidden');
        box.innerHTML = '<span class="muted">Chargement…</span>'; box.classList.remove('hidden');
        const list = await cloud.friendWishlist(id);
        box.innerHTML = list.length === 0 ? '<span class="muted">Aucun manquant.</span>'
          : `<strong>${list.length} manquant(s)</strong><ul>${list.slice(0, 200).map(itemLine).join('')}</ul>`;
      } else if (fa === 'send') {
        const missing = store.getMergedCollection().filter((i) => i.status === 'missing');
        if (!missing.length) return showToast('Tu n\'as aucun manquant à envoyer.');
        const msg = window.prompt(`Envoyer tes ${Math.min(missing.length, 500)} manquants à @${u} ? Message (facultatif) :`, '');
        if (msg === null) return;
        const n = await cloud.shareMissing(id, missing, msg);
        showToast(`${n} manquants envoyés à @${u}`);
      }
    } catch (e) { showToast(e.message); }
  });
  clearInterval(friendsTimer);
  friendsTimer = setInterval(() => { if (!document.hidden) updateInboxBadge(); }, 60000);
}

/* ===== Stockage indisponible / vue de la base ===== */
function showStorageWarning(reason) {
  const el = document.getElementById('storage-warning');
  el.textContent = `⚠️ Stockage local indisponible (${reason}). Tes données ne seront PAS conservées à la fermeture. Autorise les cookies / données de sites pour ce site (ou quitte la navigation privée), ou connecte un compte en ligne.`;
  el.classList.remove('hidden');
}

async function openDbViewer() {
  const [users, catalog] = await Promise.all([storage.getUsers(), storage.getCatalog()]);
  const merged = store.getMergedCollection();
  const owned = merged.filter((i) => i.status === 'owned').length;
  const local = storage.fallbackReason
    ? `Mémoire du navigateur (non conservée : ${escapeHTML(storage.fallbackReason)})`
    : 'IndexedDB du navigateur « RetroVaultInternalDB » (propre à cet appareil)';
  const provider = cloud.sb ? 'Supabase (Postgres, table <code>entries</code>)' : 'Firebase (Firestore, <code>users/…/entries</code>)';
  const online = !cloud.enabled ? 'non configurée (voir README)'
    : cloud.user ? `${provider} — connecté : ${escapeHTML(cloud.user.email)}` : `${provider} — configurée, non connectée`;
  const rows = merged.slice(0, 200).map((i) => `
    <tr><td>${escapeHTML(i.title)}</td><td>${escapeHTML(i.platform || '')}</td>
    <td>${i.status === 'owned' ? "J'ai" : 'Manquant'}</td><td>${escapeHTML(FORMATS[i.format] || '—')}</td><td>${escapeHTML(String(i.updatedAt || '').slice(0, 10))}</td></tr>`).join('');
  document.getElementById('db-content').innerHTML = `
    <div class="panel-card" style="padding:14px;">
      <p style="margin-bottom:6px;"><strong>Stockage local :</strong> ${local}</p>
      <p style="margin-bottom:6px;"><strong>Base en ligne :</strong> ${online}</p>
      <p style="margin:0;"><strong>Contenu :</strong> ${users.length} profil(s) local(aux) · ${catalog.length} fiche(s) au catalogue ·
        ${merged.length} élément(s) pour <strong>${escapeHTML(store.state.activeUser.name)}</strong> (${owned} « J'ai », ${merged.length - owned} manquants)</p>
    </div>
    <div style="overflow-x:auto;"><table class="db-table"><thead><tr><th>Nom</th><th>Plateforme</th><th>Statut</th><th>Format</th><th>Modifié</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="5">Aucune donnée.</td></tr>'}</tbody></table></div>
    ${merged.length > 200 ? '<p style="margin-top:8px;">… 200 premières lignes affichées.</p>' : ''}
    <p style="margin-top:12px;font-size:0.82rem;">Voir la vraie base : <strong>Supabase</strong> → Table Editor → <code>entries</code> ·
      <strong>Firebase</strong> → Firestore Database → Données · <strong>local</strong> → F12 → Application → IndexedDB.</p>`;
  document.getElementById('db-modal').classList.add('open');
}

function bindDbViewer() {
  document.getElementById('btn-open-db').addEventListener('click', openDbViewer);
  document.getElementById('btn-close-db').addEventListener('click', () => document.getElementById('db-modal').classList.remove('open'));
}

async function initCloudInBackground() {
  try {
    await Promise.race([cloud.init(), new Promise((_, reject) => setTimeout(() => reject(new Error('délai dépassé')), 8000))]);
    if (cloud.user) {
      await store.switchUser(await cloudLocalUser(cloud.user));
      startWatch();
    }
  } catch (e) {
    console.warn('Cloud indisponible', e);
  }
  updateCloudUI();
}

(async function start() {
  try {
    const users = await auth.ensureDefaultUsers();
    store = new CollectionStore(storage, catalogService, users.find((u) => !u.cloud) || users[0]);
    store.subscribe(render);
    bindEvents();
    bindCloudEvents();
    bindDbViewer();
    bindFriends();
    await store.init(ShareService.parseSharedWishlistFromHash());
    document.getElementById('app-version').textContent = 'v8 ✓';
    window.__rvBooted = true;
    if (storage.fallbackReason) showStorageWarning(storage.fallbackReason);
    initCloudInBackground(); // en arrière-plan : n'empêche jamais l'affichage
  } catch (err) {
    console.error(err);
    window.rvBanner?.(`Erreur au démarrage : ${err.message}`);
  }
})();
