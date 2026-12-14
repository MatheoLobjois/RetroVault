/**
 * App - Contrôleur principal, Multi-utilisateur, Recherche instantanée & Import de listes structurées
 */
import { AuthService } from './services/AuthService.js';
import { StorageService } from './services/StorageService.js';
import { CatalogService } from './services/CatalogService.js';
import { ScannerService } from './services/ScannerService.js';
import { ShareService } from './services/ShareService.js';
import { CollectionParserService } from './services/CollectionParserService.js';
import { CollectionStore } from './store/CollectionStore.js';

const initialUserId = AuthService.getActiveUserId();
const initialUser = AuthService.getUsers().find((u) => u.id === initialUserId) || AuthService.getUsers()[0];
const storage = new StorageService(initialUser.id);
const store = new CollectionStore(storage, initialUser);

let pendingLoginUserId = null;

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

function renderCard(item, isOnlineResult = false) {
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

  const actionButtons = isOnlineResult
    ? `
      <button class="btn btn-owned" data-action="add-online" data-status="owned">+ J'ai</button>
      <button class="btn btn-missing" data-action="add-online" data-status="missing">+ Manquant</button>
    `
    : `
      <button class="btn ${item.status === 'owned' ? 'btn-owned' : 'btn-missing'}" data-action="toggle" data-id="${escapeHTML(item.id)}">
        ${item.status === 'owned' ? '✓ Dans ma collection' : '☆ Manquant'}
      </button>
      <button class="btn btn-ghost" data-action="delete" data-id="${escapeHTML(item.id)}" title="Supprimer">✕</button>
    `;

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
        ${item.region ? `<span>• ${escapeHTML(item.region)}</span>` : ''}
        ${item.year ? `<span>• ${escapeHTML(item.year)}</span>` : ''}
        ${!item.priceLoose && item.condition ? `<span>• ${escapeHTML(item.condition)}</span>` : ''}
      </div>
      ${priceBlock}
      <div class="card-actions">${actionButtons}</div>
    </div>
  `;

  if (isOnlineResult) {
    card.querySelectorAll('[data-action="add-online"]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const newItem = {
          ...item,
          id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          status: btn.dataset.status,
          condition: btn.dataset.status === 'owned' ? 'Ajouté' : 'Recherché'
        };
        await store.upsertItem(newItem);
        showToast(`Ajouté (${newItem.status === 'owned' ? "J'ai" : 'Manquant'}) : ${newItem.title}`);
      });
    });
  }

  return card;
}

function render(state) {
  document.getElementById('active-user-name').textContent = state.activeUser.name;

  const ownedCount = state.items.filter((i) => i.status === 'owned').length;
  const missingCount = state.items.filter((i) => i.status === 'missing').length;
  document.getElementById('stat-owned').textContent = ownedCount;
  document.getElementById('stat-missing').textContent = missingCount;

  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === state.activeTab);
  });

  const exploreView = document.getElementById('view-explore');
  const backupView = document.getElementById('view-backup');

  if (state.activeTab === 'explore') {
    exploreView.classList.remove('hidden');
    backupView.classList.add('hidden');
    renderExplore(state);
  } else {
    exploreView.classList.add('hidden');
    backupView.classList.remove('hidden');
    renderBackup(state);
  }
}

function renderExplore(state) {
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

  const sourceItems = state.sharedWishlist ? state.sharedWishlist.items : state.items;
  const q = state.filters.search.toLowerCase().trim();

  const filtered = sourceItems.filter((item) => {
    if (!state.sharedWishlist && state.filters.status !== 'all' && item.status !== state.filters.status) return false;
    if (state.filters.category === 'collector' && !item.isCollector) return false;
    if (state.filters.category !== 'all' && state.filters.category !== 'collector' && item.category !== state.filters.category) return false;
    if (state.filters.brand !== 'all' && item.brand !== state.filters.brand) return false;
    if (q && !`${item.title} ${item.platform} ${item.brand} ${item.region || ''}`.toLowerCase().includes(q)) return false;
    return true;
  });

  const grid = document.getElementById('items-grid');
  grid.innerHTML = '';
  if (filtered.length === 0) {
    grid.innerHTML = `<p style="color:var(--text-secondary);grid-column:1/-1;padding:20px;text-align:center;">Aucun élément trouvé dans ta collection actuelle. Regarde ci-dessous dans la base ouverte ou ajoute-le via photo !</p>`;
  } else {
    filtered.forEach((item) => grid.appendChild(renderCard(item, false)));
  }

  // Résultats recherche base ouverte (toujours visibles dès qu'on tape >= 2 caractères)
  const onlineSection = document.getElementById('online-section');
  const onlineGrid = document.getElementById('online-grid');
  if (q.length >= 2 && (state.onlineResults.length > 0 || state.loadingOnline)) {
    onlineSection.classList.remove('hidden');
    onlineGrid.innerHTML = state.loadingOnline ? '<p style="color:var(--text-secondary)">Recherche dans la base ouverte...</p>' : '';
    state.onlineResults.forEach((item) => onlineGrid.appendChild(renderCard(item, true)));
  } else {
    onlineSection.classList.add('hidden');
  }
}

function renderBackup(state) {
  document.getElementById('setting-rawg').value = state.settings.rawgKey || '';
}

/* --- Modale Multi-Utilisateur / Connexion --- */
function openUserModal() {
  const users = AuthService.getUsers();
  const listEl = document.getElementById('user-list');
  listEl.innerHTML = '';

  users.forEach((u) => {
    const isCurrent = u.id === store.state.activeUser.id;
    const row = document.createElement('div');
    row.className = `user-row ${isCurrent ? 'active-user' : ''}`;
    row.innerHTML = `
      <div>
        <strong>${escapeHTML(u.name)}</strong>
        <div style="font-size:0.78rem;color:var(--text-secondary);">${u.pinHash ? '🔒 Protégé par PIN' : 'Sans PIN'} ${isCurrent ? '• Connecté' : ''}</div>
      </div>
      <button class="btn ${isCurrent ? 'btn-ghost' : 'btn-primary'}" data-login-id="${escapeHTML(u.id)}">${isCurrent ? 'Actif' : 'Connexion'}</button>
    `;
    row.querySelector('[data-login-id]').addEventListener('click', async () => {
      if (isCurrent) return;
      if (u.pinHash) {
        pendingLoginUserId = u.id;
        document.getElementById('pin-login-box').classList.remove('hidden');
        document.getElementById('pin-login-target').textContent = u.name;
        document.getElementById('pin-login-input').value = '';
        document.getElementById('pin-login-input').focus();
      } else {
        await store.switchUser(u);
        closeUserModal();
        showToast(`Connecté en tant que ${u.name}`);
      }
    });
    listEl.appendChild(row);
  });

  document.getElementById('pin-login-box').classList.add('hidden');
  document.getElementById('user-modal').classList.add('open');
}

function closeUserModal() {
  pendingLoginUserId = null;
  document.getElementById('user-modal').classList.remove('open');
}

/* --- Modale Photo --- */
let currentCapturedImage = '';

function openScanModal() {
  currentCapturedImage = '';
  document.getElementById('scan-form').reset();
  document.getElementById('photo-preview').innerHTML = '<span style="color:var(--text-muted);font-size:0.88rem;">Aperçu de la photo du jeu ou de la console</span>';
  document.getElementById('scan-modal').classList.add('open');
}

function closeScanModal() {
  document.getElementById('scan-modal').classList.remove('open');
}

function bindEvents() {
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => store.setTab(btn.dataset.tab));
  });

  // Multi-user modal events
  document.getElementById('btn-open-users').addEventListener('click', openUserModal);
  document.getElementById('btn-close-users').addEventListener('click', closeUserModal);

  document.getElementById('btn-confirm-pin').addEventListener('click', async () => {
    if (!pendingLoginUserId) return;
    try {
      const pin = document.getElementById('pin-login-input').value;
      const user = await AuthService.verifyAndLogin(pendingLoginUserId, pin);
      await store.switchUser(user);
      closeUserModal();
      showToast(`Connecté en tant que ${user.name}`);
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
      const created = await AuthService.createUser(name, pin);
      await store.switchUser(created);
      document.getElementById('new-user-name').value = '';
      document.getElementById('new-user-pin').value = '';
      closeUserModal();
      showToast(`Compte "${created.name}" créé et actif !`);
    } catch (err) {
      showToast(err.message);
    }
  });

  // Photo modal events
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
      showToast('Photo compressée et prête !');
    } catch {
      showToast('Impossible de lire cette image.');
    }
  });

  document.getElementById('scan-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = document.getElementById('item-title').value.trim();
    if (!title) return;
    const newItem = {
      id: `custom-${Date.now()}`,
      title,
      category: document.getElementById('item-category').value,
      brand: document.getElementById('item-brand').value,
      platform: document.getElementById('item-platform').value.trim() || 'Rétro',
      year: Number(document.getElementById('item-year').value) || null,
      isCollector: document.getElementById('item-collector').checked,
      status: document.getElementById('item-status').value,
      condition: document.getElementById('item-condition').value.trim(),
      image: currentCapturedImage
    };
    await store.upsertItem(newItem);
    closeScanModal();
    store.setTab('explore');
    showToast(`"${title}" ajouté à la collection !`);
  });

  // Recherche instantanée (catalogue local + presets ouverts + API RAWG)
  let searchTimer;
  document.getElementById('search-input').addEventListener('input', async (e) => {
    const val = e.target.value;
    store.setFilter('search', val);
    clearTimeout(searchTimer);

    if (val.trim().length >= 2) {
      const immediateMatches = await CatalogService.searchOnline(val, '');
      store.setOnlineResults(immediateMatches, Boolean(store.state.settings.rawgKey));

      searchTimer = setTimeout(async () => {
        const apiKey = store.state.settings.rawgKey;
        if (apiKey) {
          const allResults = await CatalogService.searchOnline(val, apiKey);
          store.setOnlineResults(allResults, false);
        } else {
          store.setOnlineResults(immediateMatches, false);
        }
      }, 350);
    } else {
      store.setOnlineResults([], false);
    }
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
      await store.removeItem(id);
      showToast('Élément retiré');
    }
  });

  document.getElementById('btn-exit-shared').addEventListener('click', () => store.clearSharedWishlist());

  // Import d'un fichier texte ou texte collé au format === SECTION === / [X] / [ ]
  document.getElementById('import-list-file').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    document.getElementById('list-text-input').value = text;
    const parsed = CollectionParserService.parseText(text);
    await store.mergeParsedItems(parsed);
    showToast(`${parsed.length} éléments importés depuis ${file.name} !`);
  });

  document.getElementById('btn-parse-text').addEventListener('click', async () => {
    const raw = document.getElementById('list-text-input').value;
    const parsed = CollectionParserService.parseText(raw);
    if (parsed.length === 0) {
      showToast('Aucune ligne [ ] ou [X] détectée.');
      return;
    }
    await store.mergeParsedItems(parsed);
    store.setTab('explore');
    showToast(`${parsed.length} éléments importés dans la collection de ${store.state.activeUser.name} !`);
  });

  // Partage lien manquants
  document.getElementById('btn-share-link').addEventListener('click', async () => {
    const link = ShareService.encodeWishlist(store.state.items, store.state.activeUser.name);
    await navigator.clipboard.writeText(link);
    showToast('Lien des manquants copié !');
  });

  document.getElementById('btn-save-settings').addEventListener('click', () => {
    store.updateSettings({
      rawgKey: document.getElementById('setting-rawg').value.trim()
    });
    showToast('Clé API enregistrée');
  });

  document.getElementById('btn-export-json').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(store.state.items, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `retrovault-${store.state.activeUser.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  document.getElementById('import-json-input').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) {
        await store.importItems(parsed);
        showToast(`${parsed.length} éléments JSON importés !`);
      }
    } catch {
      showToast('Fichier JSON invalide.');
    }
  });
}

store.subscribe(render);
bindEvents();
store.init(ShareService.parseSharedWishlistFromHash());
