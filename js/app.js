/**
 * App - Contrôleur principal connecté à la BD interne + API RAWG.io + Multi-utilisateur
 */
import { StorageService } from './services/StorageService.js';
import { AuthService } from './services/AuthService.js';
import { CatalogService } from './services/CatalogService.js';
import { ScannerService } from './services/ScannerService.js';
import { ShareService } from './services/ShareService.js';
import { CollectionParserService } from './services/CollectionParserService.js';
import { CollectionStore } from './store/CollectionStore.js';

const storage = new StorageService();
const auth = new AuthService(storage);
const catalogService = new CatalogService(storage);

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
  if (mode === 'api') {
    actionButtons = `
      <button class="btn btn-owned" data-add-status="owned">+ J'ai</button>
      <button class="btn btn-missing" data-add-status="missing">+ Manquant</button>
    `;
  } else if (mode === 'shared') {
    actionButtons = `<span class="badge badge-brand">Manquant</span>`;
  } else {
    actionButtons = `
      <button class="btn ${item.status === 'owned' ? 'btn-owned' : 'btn-missing'}" data-action="toggle" data-id="${escapeHTML(item.itemId)}">
        ${item.status === 'owned' ? '✓ J'ai' : '☆ Manquant'}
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

  if (mode === 'api') {
    card.querySelectorAll('[data-add-status]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await store.addOrSetStatus(item, btn.dataset.addStatus);
        showToast(`Enregistré en BD (${btn.dataset.addStatus === 'owned' ? "J'ai" : 'Manquant'}) : ${item.title}`);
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
    document.getElementById('setting-rawg').value = state.settings.rawgKey || '';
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
    grid.innerHTML = `<p style="color:var(--text-secondary);grid-column:1/-1;padding:20px;text-align:center;">Aucun élément correspondant dans la collection de ${escapeHTML(state.activeUser.name)}.</p>`;
  } else {
    filtered.forEach((item) => grid.appendChild(renderCard(item, isShared ? 'shared' : 'collection')));
  }

  // Section API en ligne (RAWG.io)
  const apiSection = document.getElementById('api-section');
  const apiGrid = document.getElementById('api-grid');
  const apiNotice = document.getElementById('api-notice');

  if (q.length >= 2 && (state.loadingApi || state.apiResults.length > 0 || state.apiError)) {
    apiSection.classList.remove('hidden');
    apiNotice.textContent = state.apiError || '';
    apiGrid.innerHTML = state.loadingApi ? '<p style="color:var(--text-secondary)">Interrogation de l'API RAWG.io...</p>' : '';
    state.apiResults.forEach((item) => apiGrid.appendChild(renderCard(item, 'api')));
  } else {
    apiSection.classList.add('hidden');
  }
}

async function openUserModal() {
  const users = await auth.getUsers();
  const listEl = document.getElementById('user-list');
  listEl.innerHTML = '';

  users.forEach((u) => {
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
      showToast(`Compte "${created.name}" créé dans la BD interne !`);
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
    } catch {
      showToast('Lecture photo impossible.');
    }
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
    showToast(`"${title}" enregistré en BD !`);
  });

  let apiTimer;
  document.getElementById('search-input').addEventListener('input', (e) => {
    const val = e.target.value;
    store.setFilter('search', val);
    clearTimeout(apiTimer);
    apiTimer = setTimeout(() => {
      store.searchGamesApi(val);
    }, 450);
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
      showToast('Statut mis à jour en BD');
    } else if (action === 'delete') {
      await store.removeFromCollection(id);
      showToast('Retiré de la collection');
    }
  });

  document.getElementById('btn-exit-shared').addEventListener('click', () => store.clearSharedWishlist());

  document.getElementById('import-list-file').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    document.getElementById('list-text-input').value = text;
    const parsed = CollectionParserService.parseText(text);
    await store.importParsedList(parsed);
    showToast(`${parsed.length} éléments enregistrés en BD depuis ${file.name} !`);
  });

  document.getElementById('btn-parse-text').addEventListener('click', async () => {
    const raw = document.getElementById('list-text-input').value;
    const parsed = CollectionParserService.parseText(raw);
    if (parsed.length === 0) {
      showToast('Aucune ligne [ ] ou [X] détectée.');
      return;
    }
    await store.importParsedList(parsed);
    store.setTab('explore');
    showToast(`${parsed.length} éléments enregistrés dans la BD de ${store.state.activeUser.name} !`);
  });

  document.getElementById('btn-share-link').addEventListener('click', async () => {
    const link = ShareService.encodeWishlist(store.getMergedCollection(), store.state.activeUser.name);
    await navigator.clipboard.writeText(link);
    showToast('Lien des manquants copié !');
  });

  document.getElementById('btn-save-settings').addEventListener('click', async () => {
    await store.saveSettings({ rawgKey: document.getElementById('setting-rawg').value.trim() });
    showToast('Clé API enregistrée en BD');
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

(async function start() {
  const users = await auth.ensureDefaultUsers();
  store = new CollectionStore(storage, catalogService, users[0]);
  store.subscribe(render);
  bindEvents();
  await store.init(ShareService.parseSharedWishlistFromHash());
})();
