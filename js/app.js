/**
 * App - Contrôleur principal & Rendu DOM sécurisé (sans injection HTML non échappée)
 */
import { StorageService } from './services/StorageService.js';
import { CatalogService } from './services/CatalogService.js';
import { ScannerService } from './services/ScannerService.js';
import { ShareService } from './services/ShareService.js';
import { CollectionStore } from './store/CollectionStore.js';

const storage = new StorageService();
const store = new CollectionStore(storage);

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
  window.__toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

/* --- Rendu de la carte d'un élément --- */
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
        ${item.year ? `<span>• ${escapeHTML(item.year)}</span>` : ''}
        ${item.condition ? `<span>• ${escapeHTML(item.condition)}</span>` : ''}
      </div>
      <div class="card-actions">${actionButtons}</div>
    </div>
  `;

  if (isOnlineResult) {
    card.querySelectorAll('[data-action="add-online"]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const newItem = {
          ...item,
          id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          status: btn.dataset.status
        };
        await store.upsertItem(newItem);
        showToast(`Ajouté (${newItem.status === 'owned' ? "J'ai" : 'Manquant'}) : ${newItem.title}`);
      });
    });
  }

  return card;
}

/* --- Rendu Principal --- */
function render(state) {
  // Stats header
  const ownedCount = state.items.filter((i) => i.status === 'owned').length;
  const missingCount = state.items.filter((i) => i.status === 'missing').length;
  document.getElementById('stat-owned').textContent = ownedCount;
  document.getElementById('stat-missing').textContent = missingCount;

  // Navigation active state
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
  // Bannière liste partagée d'un ami
  const banner = document.getElementById('shared-banner');
  if (state.sharedWishlist) {
    banner.classList.remove('hidden');
    document.getElementById('shared-owner').textContent = state.sharedWishlist.ownerName;
  } else {
    banner.classList.add('hidden');
  }

  // Chips actifs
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
    if (q && !`${item.title} ${item.platform} ${item.brand}`.toLowerCase().includes(q)) return false;
    return true;
  });

  const grid = document.getElementById('items-grid');
  grid.innerHTML = '';
  if (filtered.length === 0) {
    grid.innerHTML = `<p style="color:var(--text-secondary);grid-column:1/-1;padding:24px;text-align:center;">Aucun élément trouvé. Utilise la recherche ouverte ou le bouton photo ci-dessous pour en ajouter !</p>`;
  } else {
    filtered.forEach((item) => grid.appendChild(renderCard(item, false)));
  }

  // Résultats API ouverte RAWG
  const onlineSection = document.getElementById('online-section');
  const onlineGrid = document.getElementById('online-grid');
  if (state.onlineResults.length > 0 || state.loadingOnline) {
    onlineSection.classList.remove('hidden');
    onlineGrid.innerHTML = state.loadingOnline ? '<p style="color:var(--text-secondary)">Recherche dans la base ouverte...</p>' : '';
    state.onlineResults.forEach((item) => onlineGrid.appendChild(renderCard(item, true)));
  } else {
    onlineSection.classList.add('hidden');
  }
}

function renderBackup(state) {
  document.getElementById('setting-owner').value = state.settings.ownerName || '';
  document.getElementById('setting-rawg').value = state.settings.rawgKey || '';
}

/* --- Modale Photo / Ajout rapide --- */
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

/* --- Initialisation des événements --- */
function bindEvents() {
  // Navigation inférieure (Explorer / Photo / Sauvegarde)
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => store.setTab(btn.dataset.tab));
  });

  document.getElementById('btn-open-scan').addEventListener('click', openScanModal);
  document.getElementById('btn-close-scan').addEventListener('click', closeScanModal);

  // Capture photo téléphone / ordinateur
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

  // Soumission formulaire ajout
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

  // Recherche locale + API ouverte
  let searchTimer;
  document.getElementById('search-input').addEventListener('input', (e) => {
    const val = e.target.value;
    store.setFilter('search', val);
    clearTimeout(searchTimer);
    searchTimer = setTimeout(async () => {
      const apiKey = store.state.settings.rawgKey;
      if (apiKey && val.trim().length >= 3) {
        store.setOnlineResults([], true);
        try {
          const results = await CatalogService.searchOnline(val, apiKey);
          store.setOnlineResults(results, false);
        } catch {
          store.setOnlineResults([], false);
        }
      } else {
        store.setOnlineResults([], false);
      }
    }, 450);
  });

  // Filtres chips
  document.querySelectorAll('[data-filter-status]').forEach((c) => {
    c.addEventListener('click', () => store.setFilter('status', c.dataset.filterStatus));
  });
  document.querySelectorAll('[data-filter-category]').forEach((c) => {
    c.addEventListener('click', () => store.setFilter('category', c.dataset.filterCategory));
  });
  document.querySelectorAll('[data-filter-brand]').forEach((c) => {
    c.addEventListener('click', () => store.setFilter('brand', c.dataset.filterBrand));
  });

  // Délégation actions sur les cartes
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

  // Quitter mode wishlist partagée
  document.getElementById('btn-exit-shared').addEventListener('click', () => store.clearSharedWishlist());

  // Sauvegarde : Partage lien manquants
  document.getElementById('btn-share-link').addEventListener('click', async () => {
    const link = ShareService.encodeWishlist(store.state.items, store.state.settings.ownerName);
    await navigator.clipboard.writeText(link);
    showToast('Lien des manquants copié ! Envoie-le à tes amis.');
  });

  // Sauvegarde : Paramètres API / Profil
  document.getElementById('btn-save-settings').addEventListener('click', () => {
    store.updateSettings({
      ownerName: document.getElementById('setting-owner').value.trim() || 'Ma Collection',
      rawgKey: document.getElementById('setting-rawg').value.trim()
    });
    showToast('Paramètres enregistrés');
  });

  // Sauvegarde : Export JSON complet
  document.getElementById('btn-export-json').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(store.state.items, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `retrovault-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  // Sauvegarde : Import JSON
  document.getElementById('import-json-input').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) {
        await store.importItems(parsed);
        showToast(`${parsed.length} éléments importés !`);
      }
    } catch {
      showToast('Fichier JSON invalide.');
    }
  });
}

// Démarrage
store.subscribe(render);
bindEvents();
store.init(ShareService.parseSharedWishlistFromHash());
