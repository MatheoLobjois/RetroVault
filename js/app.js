/**
 * App - Contrôleur principal (BD interne + RAWG.io direct + Multi-utilisateur)
 */
import { StorageService } from './services/StorageService.js?v=14';
import { AuthService } from './services/AuthService.js?v=14';
import { CatalogService } from './services/CatalogService.js?v=14';
import { ScannerService } from './services/ScannerService.js?v=14';
import { createCloud } from './services/CloudService.js?v=14';
import { PdfService } from './services/PdfService.js?v=14';
import { checkPassword, passwordHint } from './passwordPolicy.js?v=14';
import { FORMATS, FORMAT_KEYS, FORMAT_HELP, stripPriceLabel } from './formats.js?v=14';
import { VisionService } from './services/VisionService.js?v=14';
import { rankRecognition, looksUnrelated } from './services/RecognitionService.js?v=14';
import { CONSOLE_DB } from './data/consoles.js?v=14';
import { CollectionParserService } from './services/CollectionParserService.js?v=14';
import { CollectionStore } from './store/CollectionStore.js?v=14';

const storage = new StorageService();
const auth = new AuthService(storage);
const catalogService = new CatalogService(storage);
const cloud = createCloud();
const vision = new VisionService();
const VISION_KEY = 'rv_vision';

let store = null;
let currentCapturedImage = '';
let scanToken = 0;
let scanCandidates = [];
let scanSelected = -1;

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

const BRAND_ORDER = ['Nintendo', 'Sega', 'Sony', 'Microsoft', 'Atari', 'Autre'];

/** Range en deux blocs bien distincts : 🕹️ Consoles (par constructeur et année), puis 🎮 Jeux (par plateforme). */
function appendSections(grid, items, mode) {
  const byTitle = (a, b) => a.title.localeCompare(b.title, 'fr', { numeric: true });
  const consoles = items.filter((i) => i.category === 'console').sort((a, b) =>
    (BRAND_ORDER.indexOf(a.brand) - BRAND_ORDER.indexOf(b.brand)) || ((a.year || 9999) - (b.year || 9999)) || byTitle(a, b));
  const games = items.filter((i) => i.category !== 'console').sort((a, b) =>
    String(a.platform || '').localeCompare(String(b.platform || ''), 'fr', { numeric: true }) || byTitle(a, b));
  const block = (kind, label, list) => {
    if (!list.length) return;
    const head = document.createElement('div');
    head.className = `grid-section ${kind}`;
    head.innerHTML = `<span>${label}</span><b>${list.length}</b>`;
    grid.appendChild(head);
    list.forEach((item) => grid.appendChild(renderCard(item, mode)));
  };
  block('console', '🕹️ Consoles', consoles);
  block('game', '🎮 Jeux', games);
}

function renderCard(item, mode = 'collection') {
  const card = document.createElement('article');
  card.className = 'item-card';
  card.dataset.brand = item.brand || 'Autre';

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
    const isConsole = item.category === 'console';
    formatRow = `<div class="card-format card-format-row">
      <select class="select-field format-select" data-action="category" data-id="${escapeHTML(item.itemId)}" aria-label="Console ou jeu" title="Console ou jeu ? Tu peux corriger à la main">
        <option value="game"${isConsole ? '' : ' selected'}>🎮 Jeu</option><option value="console"${isConsole ? ' selected' : ''}>🕹️ Console</option></select>
      <select class="select-field format-select" data-action="format" data-id="${escapeHTML(item.itemId)}" aria-label="Format"
      title="${owned ? 'Format que tu possèdes' : 'Format que tu recherches'}">${formatOptions(item.format, owned ? 'Format ?' : 'Peu importe')}</select></div>`;
  }
  const region = item.condition && !['Possédé', 'Manquant'].includes(item.condition) ? item.condition : '';
  const formatTag = item.format ? `<span class="format-tag fmt-${escapeHTML(item.format)}">${escapeHTML(FORMATS[item.format] || '')}</span>` : '';

  let actionButtons = '';
  if (mode === 'catalog') {
    actionButtons = `
      <button class="btn btn-owned" data-add-status="owned">+ J'ai</button>
      <button class="btn btn-missing" data-add-status="missing">+ Manquant</button>
    `;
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
        ${item.category === 'console' ? '' : `<span>${escapeHTML(item.platform || 'Rétro')}</span>`}
        ${item.year ? `<span>${item.category === 'console' ? '' : '• '}${escapeHTML(item.year)}</span>` : ''}
        ${region ? `<span class="region-tag">${escapeHTML(region)}</span>` : ''}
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
  document.getElementById('active-user-name').textContent = state.activeUser.cloud ? state.activeUser.name : 'Invité';

  const merged = store.getMergedCollection();
  const owned = merged.filter((i) => i.status === 'owned').length;
  const missing = merged.filter((i) => i.status === 'missing').length;
  const percent = owned + missing ? Math.round((owned / (owned + missing)) * 100) : 0;
  document.getElementById('stat-owned').textContent = owned;
  document.getElementById('stat-missing').textContent = missing;
  document.getElementById('stat-complete').textContent = merged.filter((i) => i.status === 'owned' && i.format === 'complete').length;
  document.getElementById('dash-percent').textContent = percent;
  document.getElementById('progress-bar').style.width = `${percent}%`;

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

  const activeFilters = ['status', 'category', 'brand', 'format'].filter((k) => state.filters[k] !== 'all').length;
  const countEl = document.getElementById('filters-count');
  countEl.textContent = String(activeFilters);
  countEl.classList.toggle('hidden', activeFilters === 0);

  const sourceItems = merged;
  const q = state.filters.search.toLowerCase().trim();

  const filtered = sourceItems.filter((item) => {
    if (state.filters.status !== 'all' && item.status !== state.filters.status) return false;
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
    const emptyCollection = sourceItems.length === 0;
    grid.innerHTML = emptyCollection
      ? `<div class="empty-state"><div class="empty-emoji">🎮</div><h3>Aucun élément pour l'instant</h3>
          <p>Commence ta collection : cherche un jeu ou une console, prends-le en photo, ou importe une liste existante.</p>
          <div class="empty-actions">
            <button class="btn btn-primary" data-empty="search">🔍 Rechercher un jeu</button>
            <button class="btn btn-ghost" data-empty="photo">📸 Prendre une photo</button>
            <button class="btn btn-ghost" data-empty="import">📥 Importer ma liste</button>
          </div></div>`
      : `<div class="empty-state"><div class="empty-emoji">🔎</div><h3>Aucun élément ne correspond</h3>
          <p>Aucun résultat avec ces filtres ou cette recherche. Regarde les suggestions du catalogue ci-dessous, ou réinitialise les filtres.</p>
          <div class="empty-actions"><button class="btn btn-ghost" data-empty="reset">↺ Réinitialiser les filtres</button></div></div>`;
  } else {
    appendSections(grid, filtered, 'collection');
  }

  const catalogSection = document.getElementById('catalog-section');
  const catalogGrid = document.getElementById('catalog-grid');
  if (q.length >= 2 && (state.loadingSearch || state.searchSuggestions.length > 0)) {
    catalogSection.classList.remove('hidden');
    document.getElementById('catalog-title').textContent = state.loadingSearch ? 'Recherche dans le catalogue…' : `Dans le catalogue (${state.searchSuggestions.length})`;
    catalogGrid.innerHTML = state.loadingSearch && state.searchSuggestions.length === 0
      ? '<p style="color:var(--text-secondary)">Recherche en cours...</p>'
      : '';
    appendSections(catalogGrid, state.searchSuggestions, 'catalog');
  } else {
    catalogSection.classList.add('hidden');
  }
}

function openUserModal() {
  updateCloudUI();
  document.getElementById('user-modal').classList.add('open');
}

function closeUserModal() {
  document.getElementById('user-modal').classList.remove('open');
}

/** Remet la fiche à zéro (statut « J'ai » par défaut). `keep` conserve statut et format pour enchaîner les ajouts. */
function resetScanForm(keep = null) {
  scanToken += 1;
  currentCapturedImage = '';
  scanCandidates = [];
  scanSelected = -1;
  document.getElementById('scan-form').reset();
  if (keep) {
    document.getElementById('item-status').value = keep.status;
    document.getElementById('item-format').value = keep.format;
  }
  syncSegments();
  document.getElementById('scan-search').value = '';
  document.getElementById('photo-preview').innerHTML = '<span class="muted">Aucune photo pour l\'instant</span>';
  setScanStatus('');
  renderCandidates();
}

function openScanModal() {
  resetScanForm();
  const on = visionEnabled();
  document.getElementById('vision-toggle').checked = on;
  setVisionStatus('');
  if (on) ensureVision(); // consentement déjà donné : on prépare le modèle en arrière-plan
  document.getElementById('scan-modal').classList.add('open');
}

function closeScanModal() {
  scanToken += 1; // abandonne toute analyse en cours
  document.getElementById('scan-modal').classList.remove('open');
}

const importOptions = () => ({ category: document.getElementById('import-type').value });

function bindEvents() {
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => store.setTab(btn.dataset.tab));
  });

  document.getElementById('btn-open-users').addEventListener('click', openUserModal);
  document.getElementById('btn-header-login').addEventListener('click', openUserModal);
  document.getElementById('btn-close-users').addEventListener('click', closeUserModal);

  document.getElementById('btn-open-scan').addEventListener('click', openScanModal);
  document.getElementById('btn-close-scan').addEventListener('click', closeScanModal);

  for (const id of ['camera-input', 'gallery-input']) {
    document.getElementById(id).addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      onPhotoChosen(file);
    });
  }

  document.getElementById('scan-candidates').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-cand]');
    if (btn) selectCandidate(Number(btn.dataset.cand));
  });
  bindSegments();
  document.getElementById('vision-toggle').addEventListener('change', (e) => {
    try { localStorage.setItem(VISION_KEY, e.target.checked ? '1' : '0'); } catch { /* stockage bloqué : réglage valable pour cette session */ }
    if (e.target.checked) ensureVision(); else setVisionStatus('');
  });
  const runSearch = () => searchByName(document.getElementById('scan-search').value);
  document.getElementById('btn-scan-search').addEventListener('click', runSearch);
  document.getElementById('scan-search').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); runSearch(); } });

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
    if (e.submitter?.dataset.next) { // enchaîner : on garde « J'ai / Manquant » et le format, on rouvre l'appareil photo
      resetScanForm({ status, format });
      showToast(`"${title}" enregistré — photo suivante`);
      document.getElementById('camera-input').click();
      return;
    }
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
  document.getElementById('btn-reset-filters').addEventListener('click', () => store.resetFilters());
  document.getElementById('items-grid').addEventListener('click', (e) => {
    const cta = e.target.closest('[data-empty]');
    if (!cta) return;
    if (cta.dataset.empty === 'search') document.getElementById('search-input').focus();
    else if (cta.dataset.empty === 'photo') openScanModal();
    else if (cta.dataset.empty === 'import') store.setTab('backup');
    else if (cta.dataset.empty === 'reset') store.resetFilters();
  });
  document.getElementById('items-grid').addEventListener('change', async (e) => {
    const cat = e.target.closest('select[data-action="category"]');
    if (cat) {
      await store.setCategory(cat.dataset.id, cat.value);
      return showToast(cat.value === 'console' ? 'Classé en console 🕹️' : 'Classé en jeu 🎮');
    }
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


  document.getElementById('import-list-file').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      if (file.size > 5 * 1024 * 1024) { e.target.value = ''; return showToast('Fichier trop gros (5 Mo max).'); }
      showToast('Lecture du fichier…');
      let parsed;
      if (/\.xlsx?$/i.test(file.name)) {
        const sheets = await ScannerService.readSpreadsheet(file);
        parsed = sheets.flatMap(({ name, csv }) => CollectionParserService.parseAny(csv, name, importOptions()));
      } else {
        const text = await file.text();
        parsed = CollectionParserService.parseAny(text, '', importOptions());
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
    const parsed = CollectionParserService.parseAny(raw, '', importOptions());
    if (parsed.length === 0) {
      showToast('Aucune ligne [ ] ou [X] détectée.');
      return;
    }
    await store.importParsedList(parsed);
    store.setTab('explore');
    showToast(`${parsed.length} éléments importés pour ${store.state.activeUser.name} !`);
  });

  document.getElementById('btn-reclassify').addEventListener('click', async () => {
    const n = await store.autoClassify();
    showToast(n ? `${n} élément(s) reclassé(s) en console 🕹️` : 'Rien à corriger : le classement est déjà bon.');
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

}


/* ===== Photo : OCR + préremplissage ===== */
function fillFromHit(hit) {
  document.getElementById('item-title').value = hit.title;
  document.getElementById('item-category').value = hit.category;
  const brand = document.getElementById('item-brand');
  brand.value = [...brand.options].some((o) => o.value === hit.brand) ? hit.brand : 'Autre';
  document.getElementById('item-platform').value = hit.platform || '';
  document.getElementById('item-year').value = hit.year || '';
  document.getElementById('item-collector').checked = Boolean(hit.isCollector);
  syncSegments();
}

/** Boutons à choix : ils pilotent les <select> cachés (valeurs lues à l'ajout). */
function syncSegments() {
  document.querySelectorAll('.seg[data-seg-for]').forEach((seg) => {
    const value = document.getElementById(seg.dataset.segFor).value;
    seg.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.value === value));
  });
}

function bindSegments() {
  document.querySelectorAll('.seg[data-seg-for]').forEach((seg) => {
    seg.addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      const select = document.getElementById(seg.dataset.segFor);
      // sur le format, un 2e clic retire le choix (« non précisé »)
      select.value = seg.dataset.segToggle && select.value === btn.dataset.value ? '' : btn.dataset.value;
      syncSegments();
    });
  });
  document.getElementById('scan-form').addEventListener('reset', () => setTimeout(syncSegments));
}

const visionEnabled = () => { try { return localStorage.getItem(VISION_KEY) === '1'; } catch { return false; } };

function setVisionStatus(msg) {
  const el = document.getElementById('vision-status');
  el.textContent = msg || '';
  el.classList.toggle('hidden', !msg);
}

/** Charge le modèle d'IA (téléchargement la 1re fois). Ne lève jamais d'erreur : renvoie vrai si prêt. */
async function ensureVision() {
  if (vision.ready) return setVisionStatus('🧠 Reconnaissance visuelle prête'), true;
  try {
    await vision.load((e) => {
      if (e.phase === 'download' && e.total) setVisionStatus(`Téléchargement du modèle d'IA : ${Math.round((e.loaded / e.total) * 100)} % (une seule fois)…`);
      else if (e.phase === 'labels') setVisionStatus('Préparation de la reconnaissance visuelle…');
    });
    setVisionStatus('🧠 Reconnaissance visuelle prête');
    return true;
  } catch (err) {
    console.warn(err);
    setVisionStatus('Reconnaissance visuelle indisponible pour le moment : le texte de la photo est quand même analysé.');
    return false;
  }
}

const withTimeout = (promise, ms) => Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error('délai dépassé')), ms))]);

function setScanStatus(msg, progress = null) {
  document.getElementById('scan-status').classList.toggle('hidden', !msg);
  document.getElementById('scan-status-text').textContent = msg || '';
  document.getElementById('scan-progress').classList.toggle('hidden', progress === null);
  document.getElementById('scan-progress-bar').style.width = `${Math.round((progress || 0) * 100)}%`;
}

function renderCandidates() {
  const box = document.getElementById('scan-candidates');
  box.classList.toggle('hidden', scanCandidates.length === 0);
  box.innerHTML = scanCandidates.map(({ item, score }, i) => {
    const behind = i > 0 && score < scanCandidates[0].score - 0.15; // nettement moins bon que le premier
    const [label, cls] = behind ? ['Moins probable', 'low'] : score >= 0.85 ? ['Très probable', 'ok'] : score >= 0.6 ? ['Probable', 'mid'] : ['À vérifier', 'low'];
    const img = safeImage(item.image);
    const src = scanCandidates[i].sources;
    const chips = `${src?.text ? '<i>📖 texte</i>' : ''}${src?.image ? '<i>👁️ image</i>' : ''}`;
    return `<button type="button" class="cand${i === scanSelected ? ' selected' : ''}" data-cand="${i}">
      <span class="cand-thumb">${img ? `<img src="${escapeHTML(img)}" alt="" loading="lazy">` : (item.category === 'console' ? '🕹️' : '👾')}</span>
      <span class="cand-info"><strong>${escapeHTML(item.title)}</strong><small>${escapeHTML(item.category === 'console' ? `Console · ${item.brand}` : item.platform || '')}${item.year ? ` · ${escapeHTML(item.year)}` : ''}<span class="cand-src">${chips}</span></small></span>
      <span class="cand-conf ${cls}">${label}</span></button>`;
  }).join('');
}

function selectCandidate(i) {
  const c = scanCandidates[i];
  if (!c) return;
  scanSelected = i;
  fillFromHit(c.item);
  renderCandidates();
}

/** Cherche (catalogue local, base de consoles, puis en ligne) et classe selon le texte lu + l'avis de l'image. */
async function findCandidates(text, queries, token, visionResult = null) {
  const pool = [...store.state.catalog, ...CONSOLE_DB];
  let ranked = rankRecognition(text, pool, visionResult, { min: queries.length ? 0.5 : 0.3 });
  for (const q of queries) {
    if (token !== scanToken || ranked[0]?.score >= 0.9) break;
    setScanStatus(`Recherche : « ${q} »…`);
    pool.push(...await catalogService.searchExternal(q));
    ranked = rankRecognition(text, pool, visionResult, { min: 0.3 });
  }
  return token === scanToken ? ranked : [];
}

function showCandidates(ranked, token, emptyMessage = 'Rien trouvé automatiquement. Cherche par nom ci-dessous, ou remplis la fiche à la main.') {
  if (token !== scanToken) return;
  scanCandidates = ranked.slice(0, 5);
  scanSelected = -1;
  if (!scanCandidates.length) {
    setScanStatus(emptyMessage);
  } else if (scanCandidates[0].score >= 0.6) {
    selectCandidate(0);
    setScanStatus(`Reconnu : ${scanCandidates[0].item.title}. Vérifie la fiche, corrige si besoin (jeu ou console, format…), puis ajoute.`);
  } else {
    setScanStatus('Je ne suis pas sûr : choisis le bon résultat ci-dessous, ou corrige la fiche.');
  }
  renderCandidates();
}

async function searchByName(query) {
  const q = String(query || '').trim();
  if (q.length < 2) return showToast('Saisis au moins 2 lettres.');
  const token = ++scanToken;
  scanCandidates = []; scanSelected = -1; renderCandidates();
  setScanStatus(`Recherche : « ${q} »…`, null);
  try {
    showCandidates(await findCandidates(q, [q], token), token);
  } catch (err) {
    console.warn(err);
    if (token === scanToken) setScanStatus('Recherche impossible (hors ligne ?). Remplis la fiche à la main.');
  }
}

/** Photo choisie : aperçu, lecture du texte + analyse visuelle (en parallèle), présélection du meilleur résultat. */
async function onPhotoChosen(file) {
  if (!file) return;
  const token = ++scanToken;
  scanCandidates = []; scanSelected = -1; renderCandidates();
  try {
    currentCapturedImage = await ScannerService.compressImage(file);
    document.getElementById('photo-preview').innerHTML = `<img src="${currentCapturedImage}" alt="Photo prise">`;
  } catch {
    return setScanStatus('Impossible de lire cette image. Essaie une autre photo.');
  }
  const guess = ScannerService.guessMetadata(file.name);
  if (guess.suggestedTitle && !document.getElementById('item-title').value) document.getElementById('item-title').value = guess.suggestedTitle;

  let best = 0;
  const onProgress = (m) => {
    const step = m.status === 'recognizing text' ? 0.5 + 0.5 * m.progress : 0.5 * (m.progress || 0);
    best = Math.max(best, step);
    setScanStatus(m.status === 'recognizing text' ? 'Lecture du texte sur la photo…' : 'Préparation du lecteur (1re fois : ~10 Mo)…', best);
  };
  const useVision = document.getElementById('vision-toggle').checked;
  setScanStatus(useVision ? 'Analyse de la photo (texte + image)…' : 'Analyse de la photo…', 0);

  const textJob = ScannerService.readText(file, onProgress).catch((err) => { console.warn(err); return null; });
  const visionJob = useVision
    ? ensureVision().then((ok) => (ok ? withTimeout(vision.analyze(file), 120000) : null)).catch((err) => { console.warn(err); return null; })
    : Promise.resolve(null);
  const [text, seen] = await Promise.all([textJob, visionJob]);
  if (token !== scanToken) return;

  if (text === null && !seen) {
    return setScanStatus('Analyse automatique indisponible (hors ligne ?). Cherche le nom ci-dessous ou remplis la fiche.');
  }
  const queries = ScannerService.textToQueries(text || '');
  const hasText = /\p{L}{3}/u.test(text || ''); // un texte « GAME BOY COLOR » suffit à identifier une console, même sans titre de jeu
  if (!queries.length && !hasText && !seen) {
    setScanStatus(useVision
      ? 'Aucun texte lisible et rien reconnu visuellement. Cherche par nom ci-dessous.'
      : 'Aucun texte lisible sur la photo. Active la reconnaissance visuelle pour identifier aussi les consoles sans texte, ou cherche par nom ci-dessous.');
    return document.getElementById('scan-search').focus();
  }
  try {
    const ranked = await findCandidates(text || '', queries, token, seen);
    const unrelated = !queries.length && looksUnrelated(seen);
    showCandidates(ranked, token, unrelated
      ? 'Je ne reconnais ni jeu ni console sur cette photo. Cherche par nom ci-dessous.'
      : 'Rien trouvé automatiquement. Cherche par nom ci-dessous, ou remplis la fiche à la main.');
  } catch (err) {
    console.warn(err);
    if (token === scanToken) setScanStatus('Recherche impossible (hors ligne ?). Remplis la fiche à la main.');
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
let cloudReady = false; // vrai une fois l'état de connexion connu (évite le clignotement du bouton)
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
  document.getElementById('btn-header-login').classList.toggle('hidden', !(cloudReady && cloud.enabled && !logged));
  document.getElementById('cloud-banner').classList.toggle('hidden', !cloud.enabled || logged);
  document.getElementById('guest-note').textContent = logged ? '' : 'Tu utilises RetroVault en invité : tes données restent sur cet appareil et peuvent être perdues. Crée un compte pour les sauvegarder en ligne et retrouver tes amis.';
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
  const pwInput = document.getElementById('cloud-password');
  document.getElementById('pw-hint').textContent = passwordHint();
  document.getElementById('cloud-show-pw').addEventListener('change', (e) => { pwInput.type = e.target.checked ? 'text' : 'password'; });
  const setCloudError = (msg) => {
    const el = document.getElementById('cloud-error');
    el.textContent = msg || '';
    el.classList.toggle('hidden', !msg);
    if (msg) showToast(msg);
  };

  document.getElementById('cloud-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    setCloudError('');
    try {
      const prev = store.state.activeUser;
      const prevCount = prev.cloud ? 0 : (await storage.getUserEntries(prev.id)).length;
      const u = await cloud.signIn(val('cloud-email'), document.getElementById('cloud-password').value);
      const migrate = prevCount > 0 && window.confirm(`Envoyer les ${prevCount} élément(s) de « ${prev.name} » (stockés sur cet appareil) vers ton compte en ligne ?\n\nOK = les ajouter à ta collection en ligne.\nAnnuler = ne rien envoyer.`);
      await enterCloudSession(u, migrate ? prev.id : null);
      updateCloudUI(); closeUserModal();
      showToast(`Connecté : ${u.displayName || u.email}`);
    } catch (err) { setCloudError(cloudMsg(err)); }
  });

  document.getElementById('btn-cloud-signup').addEventListener('click', async () => {
    const name = val('cloud-name'), email = val('cloud-email'), pw = document.getElementById('cloud-password').value;
    setCloudError('');
    if (!name || !email || !pw) return setCloudError('Pseudo, e-mail et mot de passe requis.');
    const pwError = checkPassword(pw);
    if (pwError) return setCloudError(pwError);
    try {
      const prev = store.state.activeUser;
      const u = await cloud.signUp(name, email, pw);
      await enterCloudSession(u, prev.cloud ? null : prev.id);
      updateCloudUI(); closeUserModal();
      showToast('Compte créé : ta collection actuelle a été envoyée dans le cloud.');
    } catch (err) { setCloudError(cloudMsg(err)); }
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

/* ===== Visionneuse de listes : manquants d'un ami, listes reçues ===== */
const wishNorm = (str) => String(str ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const WISH_PAGE = 60;
let wish = null;
let lastInbox = new Map();

/** Unifie les deux formes de données : friend_wishlist (title, platform…) et messages reçus (t, p, c…). */
function toWishItem(x) {
  const fmt = x.format ?? x.f;
  return {
    title: String(x.title ?? x.t ?? '').slice(0, 120),
    platform: String(x.platform ?? x.p ?? '').slice(0, 60),
    category: (x.category ?? x.c) === 'console' ? 'console' : 'game',
    brand: String(x.brand ?? x.b ?? 'Autre').slice(0, 20),
    year: Number(x.year ?? x.y) || null,
    isCollector: Boolean(x.is_collector ?? x.col),
    format: FORMAT_KEYS.includes(fmt) ? fmt : ''
  };
}

/** « Tu l'as » : même titre et même plateforme (ou plateforme inconnue) parmi mes éléments possédés. */
function iOwn(item, owned) {
  const t = wishNorm(item.title);
  const pl = wishNorm(item.platform);
  return owned.some(([ot, op]) => ot === t && (!pl || !op || op === pl || op.includes(pl) || pl.includes(op)));
}

function openWishViewer({ title, subtitle = '', owner = '', items }) {
  const owned = store.getMergedCollection().filter((i) => i.status === 'owned').map((i) => [wishNorm(i.title), wishNorm(i.platform)]);
  const list = items.map(toWishItem).filter((x) => x.title).map((x) => ({ ...x, mine: iOwn(x, owned) }));
  wish = { title, subtitle, owner, items: list, q: '', type: 'all', own: false, platform: 'all', limits: {}, open: new Set() };
  document.getElementById('wish-search').value = '';
  document.getElementById('wish-modal').classList.add('open');
  renderWish();
  document.getElementById('wish-body').scrollTop = 0;
}

/** Clé de groupe : « console:Nintendo » (consoles par constructeur) ou « game:Game Boy » (jeux par plateforme). */
const wishGroup = (i) => (i.category === 'console' ? `console:${i.brand || 'Autre'}` : `game:${i.platform || 'Autre plateforme'}`);
const wishLabel = (key) => key.slice(key.indexOf(':') + 1);
const wishKeySort = (a, b) => {
  const [ka, kb] = [wishLabel(a), wishLabel(b)];
  if (a.startsWith('console:') && b.startsWith('console:')) return (BRAND_ORDER.indexOf(ka) - BRAND_ORDER.indexOf(kb)) || ka.localeCompare(kb, 'fr');
  return ka.localeCompare(kb, 'fr', { numeric: true });
};

function wishFiltered(w) {
  const q = wishNorm(w.q);
  return w.items.filter((i) => {
    if (w.type === 'game' && i.category !== 'game') return false;
    if (w.type === 'console' && i.category !== 'console') return false;
    if (w.type === 'collector' && !i.isCollector) return false;
    if (w.own && !i.mine) return false;
    if (w.platform !== 'all' && wishGroup(i) !== w.platform) return false;
    return !q || wishNorm(`${i.title} ${i.platform}`).includes(q);
  });
}

function wishCard(i) {
  return `<div class="wish-card${i.mine ? ' mine' : ''}" data-brand="${clip(i.brand, 20)}">
    <div class="wish-title">${clip(i.title, 120)}</div>
    <div class="wish-meta">${clip(i.platform, 60)}${i.year ? ` · ${i.year}` : ''}</div>
    <div class="wish-tags">${i.format ? `<span class="format-tag fmt-${i.format}">${FORMATS[i.format]}</span>` : ''}${i.isCollector ? '<span class="tag-collector">★ Collector</span>' : ''}${i.mine ? '<span class="tag-mine">🎁 Tu l\'as</span>' : ''}</div>
  </div>`;
}

function renderWish() {
  const w = wish;
  if (!w) return;
  document.getElementById('wish-title').textContent = w.title;
  document.getElementById('wish-sub').textContent = w.subtitle;

  const all = w.items;
  const mine = all.filter((i) => i.mine).length;
  document.getElementById('wish-stats').innerHTML =
    `<span class="wish-stat"><b>${all.length}</b> au total</span>`
    + `<span class="wish-stat"><b>${all.filter((i) => i.category === 'game').length}</b> jeux</span>`
    + `<span class="wish-stat"><b>${all.filter((i) => i.category === 'console').length}</b> consoles</span>`
    + `<span class="wish-stat"><b>${all.filter((i) => i.isCollector).length}</b> collectors</span>`
    + (mine ? `<span class="wish-stat mine">🎁 <b>${mine}</b> que tu possèdes</span>` : '');

  const ownChip = document.getElementById('wish-own-chip');
  ownChip.classList.toggle('hidden', mine === 0);
  ownChip.textContent = `🎁 Je l'ai (${mine})`;
  ownChip.classList.toggle('active', w.own);
  document.querySelectorAll('[data-wish-type]').forEach((b) => b.classList.toggle('active', b.dataset.wishType === w.type));

  const counts = new Map();
  for (const i of all) counts.set(wishGroup(i), (counts.get(wishGroup(i)) || 0) + 1);
  const keys = [...counts.keys()].sort(wishKeySort);
  const option = (k) => `<option value="${clip(k, 80)}"${k === w.platform ? ' selected' : ''}>${clip(wishLabel(k), 60)} (${counts.get(k)})</option>`;
  const consoleKeys = keys.filter((k) => k.startsWith('console:'));
  const gameKeys = keys.filter((k) => k.startsWith('game:'));
  document.getElementById('wish-platform').innerHTML = '<option value="all">Toutes les consoles et plateformes</option>'
    + (consoleKeys.length ? `<optgroup label="🕹️ Consoles">${consoleKeys.map(option).join('')}</optgroup>` : '')
    + (gameKeys.length ? `<optgroup label="🎮 Jeux">${gameKeys.map(option).join('')}</optgroup>` : '');

  const filtered = wishFiltered(w);
  const groups = new Map();
  for (const i of filtered) {
    const g = wishGroup(i);
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(i);
  }
  const body = document.getElementById('wish-body');
  if (filtered.length === 0) {
    body.innerHTML = `<div class="empty-state"><div class="empty-emoji">🔎</div><h3>Aucun résultat</h3><p>Rien ne correspond à cette recherche.</p>
      <div class="empty-actions"><button class="btn btn-ghost" data-wish-reset="1">↺ Réinitialiser</button></div></div>`;
    return;
  }
  const filtering = Boolean(w.q || w.type !== 'all' || w.own || w.platform !== 'all');
  const section = (kind, label) => {
    const names = [...groups.keys()].filter((k) => k.startsWith(`${kind}:`)).sort(wishKeySort);
    if (!names.length) return '';
    const total = names.reduce((n, k) => n + groups.get(k).length, 0);
    const autoOpen = filtering || filtered.length <= 80 || (kind === 'console' && total <= 40);
    return `<h4 class="wish-section ${kind}"><span>${label}</span><b>${total}</b></h4>` + names.map((name) => {
      const list = groups.get(name).sort((a, b) => a.title.localeCompare(b.title, 'fr', { numeric: true }));
      const limit = w.limits[name] || WISH_PAGE;
      return `<details class="wish-group" data-group="${clip(name, 80)}"${autoOpen || w.open.has(name) ? ' open' : ''}>
        <summary><span>${clip(wishLabel(name), 60)}</span><b>${list.length}</b></summary>
        <div class="wish-grid">${list.slice(0, limit).map(wishCard).join('')}</div>
        ${list.length > limit ? `<button class="btn btn-ghost btn-sm wish-more" data-wish-more="${clip(name, 80)}">Afficher plus (${list.length - limit})</button>` : ''}
      </details>`;
    }).join('');
  };
  body.innerHTML = section('console', '🕹️ Consoles') + section('game', '🎮 Jeux');
}

function bindWishViewer() {
  const modal = document.getElementById('wish-modal');
  const body = document.getElementById('wish-body');
  const refresh = () => renderWish();
  document.getElementById('btn-close-wish').addEventListener('click', () => { modal.classList.remove('open'); wish = null; });
  document.getElementById('wish-search').addEventListener('input', (e) => { if (wish) { wish.q = e.target.value; refresh(); } });
  document.getElementById('wish-platform').addEventListener('change', (e) => { if (wish) { wish.platform = e.target.value; refresh(); } });
  modal.addEventListener('click', (e) => {
    if (!wish) return;
    const type = e.target.closest('[data-wish-type]');
    if (type) { wish.type = type.dataset.wishType; return refresh(); }
    if (e.target.closest('[data-wish-own]')) { wish.own = !wish.own; return refresh(); }
    const more = e.target.closest('[data-wish-more]');
    if (more) { const n = more.dataset.wishMore; wish.limits[n] = (wish.limits[n] || WISH_PAGE) + WISH_PAGE; return refresh(); }
    if (e.target.closest('[data-wish-reset]')) {
      Object.assign(wish, { q: '', type: 'all', own: false, platform: 'all' });
      document.getElementById('wish-search').value = '';
      return refresh();
    }
  });
  body.addEventListener('toggle', (e) => {
    const g = e.target.closest?.('details[data-group]');
    if (!g || !wish) return;
    if (g.open) wish.open.add(g.dataset.group); else wish.open.delete(g.dataset.group);
  }, true);
  document.getElementById('btn-wish-pdf').addEventListener('click', async () => {
    if (!wish) return;
    const list = wishFiltered(wish);
    if (!list.length) return showToast('Rien à exporter.');
    try { await PdfService.exportMissing(list, wish.owner || wish.title); } catch (err) { showToast(`PDF impossible : ${err.message}`); }
  });
}

/* ===== Amis et partage de manquants (Supabase) ===== */
const FRIENDS_TTL = 10000;
let friendsLoadedAt = 0;
let friendsBusy = false;
let friendsTimer = null;

const clip = (v, n) => escapeHTML(String(v ?? '').slice(0, n));
const socialReady = () => Boolean(cloud.enabled && cloud.supportsSocial && cloud.user);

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
            <button class="btn btn-ghost" data-fa="wish" data-id="${clip(r.other_id, 40)}" data-u="${clip(r.username, 20)}">👀 Ses manquants</button>
            <button class="btn btn-primary" data-fa="send" data-id="${clip(r.other_id, 40)}" data-u="${clip(r.username, 20)}">📤 Envoyer les miens</button>
            <button class="btn btn-danger" data-fa="decline" data-fid="${clip(r.friendship_id, 20)}" data-remove="1">Retirer</button>
          </div></div>`).join('');

    lastInbox = new Map();
    document.getElementById('inbox-list').innerHTML = inbox.length === 0
      ? '<p class="muted">Rien reçu pour l\'instant.</p>'
      : inbox.map((m) => {
        const items = Array.isArray(m.items) ? m.items : [];
        lastInbox.set(String(m.id), m);
        return `<div class="share-card ${m.read_at ? '' : 'unread'}"><div><strong>${clip(m.sender_name || m.sender_username, 40)}</strong>
          <span class="muted">@${clip(m.sender_username, 20)} · ${clip(String(m.created_at).slice(0, 10), 10)} · ${items.length} élément(s)</span></div>
          ${m.message ? `<p style="margin:6px 0;">« ${clip(m.message, 280)} »</p>` : ''}
          <p class="share-preview">${items.slice(0, 3).map((x) => clip(x.t, 50)).join(' · ')}${items.length > 3 ? ` … +${items.length - 3}` : ''}</p>
          <div class="row-actions"><button class="btn btn-primary btn-sm" data-fa="openshare" data-id="${clip(m.id, 20)}">👀 Voir les ${items.length} élément(s)</button>
          ${m.read_at ? '' : `<button class="btn btn-ghost btn-sm" data-fa="read" data-id="${clip(m.id, 20)}">Marquer comme lu</button>`}</div></div>`;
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
        const list = await cloud.friendWishlist(id);
        openWishViewer({ title: `👀 Manquants de @${u}`, subtitle: 'Visible parce que vous êtes amis. Les jeux que tu possèdes déjà sont repérés 🎁', owner: `Manquants de @${u}`, items: list });
      } else if (fa === 'openshare') {
        const m = lastInbox.get(String(id));
        if (!m) return;
        openWishViewer({ title: `📬 Reçu de @${m.sender_username}`, subtitle: [String(m.created_at).slice(0, 10), m.message ? `« ${String(m.message).slice(0, 200)} »` : ''].filter(Boolean).join(' · '), owner: `Reçu de @${m.sender_username}`, items: Array.isArray(m.items) ? m.items : [] });
        if (!m.read_at) { cloud.markRead(id).then(() => { friendsLoadedAt = 0; loadFriends(); }).catch(() => {}); }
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
  document.getElementById('btn-open-db').addEventListener('click', () => { closeUserModal(); openDbViewer(); });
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
  cloudReady = true;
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
    bindWishViewer();
    await store.init();
    document.getElementById('app-version').textContent = 'v14 ✓';
    window.__rvBooted = true;
    if (storage.fallbackReason) showStorageWarning(storage.fallbackReason);
    initCloudInBackground(); // en arrière-plan : n'empêche jamais l'affichage
  } catch (err) {
    console.error(err);
    window.rvBanner?.(`Erreur au démarrage : ${err.message}`);
  }
})();
