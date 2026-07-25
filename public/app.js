'use strict';

const state = {
  session: null,
  token: '',
  home: '',
  roots: [],
  currentPath: '',
  currentDisplay: '',
  currentParent: null,
  currentRoot: '',
  items: [],
  focusedItem: null,
  selected: new Set(),
  sort: localStorage.getItem('termux-nav:sort') || 'name',
  order: localStorage.getItem('termux-nav:order') || 'asc',
  showHidden: localStorage.getItem('termux-nav:hidden') === '1',
  filter: '',
  searchMode: false,
  searchQuery: '',
  trashMode: false,
  trashItems: [],
  history: [],
  historyIndex: -1,
  clipboard: null,
  preview: null,
  previewContent: '',
  editing: false,
  dirty: false,
  stale: false,
  lineCount: 1,
  mobilePane: 'browser',
  favorites: loadJson('termux-nav:favorites', []),
  recent: loadJson('termux-nav:recent', []),
  watch: null,
  watchRefreshTimer: null,
  requestSerial: 0,
  searchController: null,
  previewController: null,
  find: { query: '', matches: [], active: -1 }
};

const $ = (id) => document.getElementById(id);
const els = {
  app: $('app'),
  workspace: $('workspace'),
  brand: $('brand'),
  back: $('back-btn'),
  forward: $('forward-btn'),
  up: $('up-btn'),
  addressForm: $('address-form'),
  address: $('address-input'),
  searchForm: $('search-form'),
  search: $('search-input'),
  contentSearch: $('content-search'),
  newButton: $('new-btn'),
  uploadInput: $('upload-input'),
  refresh: $('refresh-btn'),
  rootList: $('root-list'),
  favoriteList: $('favorite-list'),
  favoriteCurrent: $('favorite-current-btn'),
  trashView: $('trash-view-btn'),
  trashCount: $('trash-count'),
  serverMode: $('server-mode'),
  version: $('version-label'),
  selectAll: $('select-all'),
  directoryTitle: $('directory-title'),
  directoryMeta: $('directory-meta'),
  paste: $('paste-btn'),
  hidden: $('hidden-btn'),
  sort: $('sort-btn'),
  sortLabel: $('sort-label'),
  filterButton: $('filter-btn'),
  filterStrip: $('filter-strip'),
  filterInput: $('filter-input'),
  filterClear: $('filter-clear-btn'),
  fileList: $('file-list'),
  searchSummary: $('search-summary'),
  searchSummaryText: $('search-summary-text'),
  closeSearch: $('close-search-btn'),
  selectionBar: $('selection-bar'),
  selectionCount: $('selection-count'),
  copy: $('copy-btn'),
  cut: $('cut-btn'),
  selectionDownload: $('selection-download-btn'),
  selectionTrash: $('selection-trash-btn'),
  clearSelection: $('clear-selection-btn'),
  leftStatus: $('left-status'),
  watchStatus: $('watch-status'),
  splitter: $('splitter'),
  previewName: $('preview-name'),
  previewKind: $('preview-kind'),
  previewPath: $('preview-path'),
  previewMeta: $('preview-meta'),
  previewStage: $('preview-stage'),
  edit: $('edit-btn'),
  save: $('save-btn'),
  download: $('download-btn'),
  more: $('more-btn'),
  findBar: $('find-bar'),
  findInput: $('find-input'),
  findCount: $('find-count'),
  findPrev: $('find-prev-btn'),
  findNext: $('find-next-btn'),
  findClose: $('find-close-btn'),
  editorWrap: $('editor-wrap'),
  editor: $('editor'),
  lineNumbers: $('line-numbers'),
  rightStatus: $('right-status'),
  cursorStatus: $('cursor-status'),
  mobileTabs: $('mobile-tabs'),
  contextMenu: $('context-menu'),
  toastRegion: $('toast-region'),
  inputDialog: $('input-dialog'),
  inputDialogForm: $('input-dialog-form'),
  inputDialogTitle: $('input-dialog-title'),
  inputDialogNote: $('input-dialog-note'),
  inputDialogLabel: $('input-dialog-label'),
  inputDialogInput: $('input-dialog-input'),
  confirmDialog: $('confirm-dialog'),
  confirmDialogForm: $('confirm-dialog-form'),
  confirmDialogTitle: $('confirm-dialog-title'),
  confirmDialogMessage: $('confirm-dialog-message'),
  confirmDialogOk: $('confirm-dialog-ok'),
  confirmCheckboxWrap: $('confirm-checkbox-wrap'),
  confirmCheckbox: $('confirm-checkbox'),
  confirmCheckboxLabel: $('confirm-checkbox-label'),
  newDialog: $('new-dialog'),
  newDialogForm: $('new-dialog-form'),
  infoDialog: $('info-dialog'),
  infoList: $('info-list')
};

function loadJson(key, fallback) {
  try {
    const parsed = JSON.parse(localStorage.getItem(key));
    return parsed ?? fallback;
  } catch (_) {
    return fallback;
  }
}

function saveJson(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function icon(name, className = '') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  if (className) svg.setAttribute('class', className);
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.appendChild(use);
  return svg;
}

function basename(filePath) {
  const parts = String(filePath || '').split('/').filter(Boolean);
  return parts.at(-1) || '/';
}

function dirname(filePath) {
  const normalized = String(filePath || '').replace(/\/+$/u, '');
  const index = normalized.lastIndexOf('/');
  if (index <= 0) return '/';
  return normalized.slice(0, index);
}

function joinPath(parent, name) {
  return `${parent.replace(/\/+$/u, '')}/${name}`;
}

function expandAddress(value) {
  const input = value.trim();
  if (!input || input === '~') return state.home;
  if (input.startsWith('~/')) return joinPath(state.home, input.slice(2));
  return input;
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return '—';
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / 1024 ** index;
  return `${value.toFixed(index === 0 ? 0 : value >= 10 ? 1 : 2)} ${units[index]}`;
}

function formatTime(milliseconds, compact = false) {
  if (!milliseconds) return '—';
  const date = new Date(milliseconds);
  if (compact) {
    const now = new Date();
    const sameDay = date.toDateString() === now.toDateString();
    return sameDay
      ? date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      : date.toLocaleDateString([], { month: 'short', day: 'numeric', year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
  }
  return date.toLocaleString([], {
    year: 'numeric', month: 'short', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit'
  });
}

function extension(name) {
  const match = /\.([^.]+)$/u.exec(name || '');
  return match ? match[1].toLowerCase() : '';
}

function iconFor(item) {
  if (item.isDir) return 'folder';
  if (item.isSymlink) return 'link';
  const ext = extension(item.name);
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico', 'avif'].includes(ext)) return 'image';
  if (['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac'].includes(ext)) return 'audio';
  if (['mp4', 'webm', 'mov', 'mkv'].includes(ext)) return 'video';
  if (ext === 'pdf') return 'pdf';
  if (['zip', 'gz', 'tgz', 'tar', '7z', 'rar', 'apk'].includes(ext)) return 'archive';
  if (['js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'json', 'html', 'css', 'py', 'sh', 'bash', 'zsh', 'java', 'c', 'h', 'cpp', 'hpp', 'rs', 'go', 'sql', 'xml', 'yaml', 'yml'].includes(ext)) return 'file-code';
  return 'file';
}

function typeLabel(item) {
  if (!item) return '—';
  if (item.isDir) return 'DIR';
  if (item.isSymlink) return 'LINK';
  const ext = extension(item.name);
  return ext ? ext.toUpperCase().slice(0, 8) : 'FILE';
}

function toast(message, type = 'info', timeout = 3000) {
  const element = document.createElement('div');
  element.className = `toast ${type}`;
  element.appendChild(icon(type === 'error' ? 'close' : type === 'ok' ? 'check' : 'info'));
  const text = document.createElement('span');
  text.textContent = message;
  element.appendChild(text);
  const close = document.createElement('button');
  close.type = 'button';
  close.appendChild(icon('close'));
  close.addEventListener('click', () => element.remove());
  element.appendChild(close);
  els.toastRegion.appendChild(element);
  window.setTimeout(() => element.remove(), timeout);
}

async function api(url, options = {}) {
  const headers = new Headers(options.headers || {});
  if (options.json !== undefined) {
    headers.set('Content-Type', 'application/json');
    options.body = JSON.stringify(options.json);
  }
  if (options.mutation) headers.set('X-Termux-Nav-Token', state.token);
  const response = await fetch(url, { ...options, headers });
  const type = response.headers.get('content-type') || '';
  if (!response.ok) {
    let payload = {};
    if (type.includes('application/json')) payload = await response.json().catch(() => ({}));
    else payload.error = await response.text().catch(() => response.statusText);
    const error = new Error(payload.error || response.statusText || `HTTP ${response.status}`);
    error.status = response.status;
    error.code = payload.code;
    throw error;
  }
  if (response.status === 204) return null;
  if (type.includes('application/json')) return response.json();
  return response.text();
}

function setBusy(message) {
  els.leftStatus.textContent = message;
}

function updateHistoryControls() {
  els.back.disabled = state.historyIndex <= 0;
  els.forward.disabled = state.historyIndex < 0 || state.historyIndex >= state.history.length - 1;
  els.up.disabled = !state.currentParent || state.trashMode;
}

function pushHistory(directory) {
  if (state.history[state.historyIndex] === directory) return;
  state.history.splice(state.historyIndex + 1);
  state.history.push(directory);
  if (state.history.length > 80) state.history.shift();
  state.historyIndex = state.history.length - 1;
  updateHistoryControls();
}

async function confirmDiscard() {
  if (!state.dirty) return true;
  return askConfirm({
    title: 'Discard unsaved changes?',
    message: 'The editor contains changes that have not been written to disk.',
    okText: 'Discard',
    danger: true
  });
}

async function loadDirectory(target = state.home, options = {}) {
  const { push = true, preservePreview = false, silent = false } = options;
  if (!(await confirmDiscard())) return false;
  closeContextMenu();
  stopWatch();
  state.searchController?.abort();
  state.searchMode = false;
  state.trashMode = false;
  state.searchQuery = '';
  els.search.value = '';
  els.searchSummary.hidden = true;
  els.fileList.classList.remove('search-mode');
  setBusy(silent ? 'Refreshing…' : 'Loading directory…');

  try {
    const params = new URLSearchParams({
      path: target || state.home,
      hidden: state.showHidden ? '1' : '0',
      sort: state.sort,
      order: state.order
    });
    const data = await api(`/api/browse?${params}`);
    state.currentPath = data.current;
    state.currentDisplay = data.display;
    state.currentParent = data.parent;
    state.currentRoot = data.root;
    state.items = data.items;
    state.filter = '';
    els.filterInput.value = '';
    els.address.value = data.display;
    els.directoryTitle.textContent = basename(data.current) === '/' ? data.display : basename(data.current);
    els.directoryMeta.textContent = `${data.count} item${data.count === 1 ? '' : 's'} · ${data.display}`;
    if (push) pushHistory(data.current);
    else updateHistoryControls();

    state.selected.clear();
    updateSelectionUi();
    renderFileList();
    renderRoots();
    rememberRecent(data.current);
    startWatch(data.current);
    setBusy(data.display);
    els.watchStatus.textContent = 'WATCH: LIVE';

    if (!preservePreview) clearPreview();
    else if (state.focusedItem) {
      const replacement = data.items.find((item) => item.path === state.focusedItem.path);
      if (replacement && !state.editing) await focusItem(replacement, { mobile: false, refetch: true });
      else if (!replacement) clearPreview();
    }
    return true;
  } catch (error) {
    setBusy(error.message);
    els.watchStatus.textContent = 'WATCH: OFF';
    toast(error.message, 'error');
    return false;
  }
}

async function refreshDirectory(options = {}) {
  if (state.trashMode) return loadTrash();
  if (state.searchMode) return runSearch();
  return loadDirectory(state.currentPath, { push: false, preservePreview: true, silent: true, ...options });
}

function visibleItems() {
  const query = state.filter.trim().toLowerCase();
  if (!query) return state.items;
  return state.items.filter((item) => item.name.toLowerCase().includes(query));
}

function renderFileList() {
  els.fileList.replaceChildren();
  const items = visibleItems();
  if (!items.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-list';
    const body = document.createElement('div');
    body.appendChild(icon(state.filter ? 'filter' : 'folder'));
    const strong = document.createElement('strong');
    strong.textContent = state.filter ? 'No filtered matches' : 'This directory is empty';
    const note = document.createElement('span');
    note.textContent = state.filter ? 'Clear the filter or use deep search.' : 'Create a file, folder, or upload something here.';
    body.append(strong, note);
    empty.appendChild(body);
    els.fileList.appendChild(empty);
    updateSelectAll();
    return;
  }

  const fragment = document.createDocumentFragment();
  for (const item of items) fragment.appendChild(createFileRow(item));
  els.fileList.appendChild(fragment);
  updateSelectAll();
}

function createFileRow(item) {
  const row = document.createElement('div');
  row.className = `file-row ${item.isDir ? 'directory' : ''} ${item.isSymlink ? 'symlink' : ''}`;
  if (state.focusedItem?.path === item.path) row.classList.add('selected');
  if (state.clipboard?.mode === 'move' && state.clipboard.paths.includes(item.path)) row.classList.add('cut');
  row.dataset.path = item.path;
  row.setAttribute('role', 'option');
  row.setAttribute('aria-selected', state.focusedItem?.path === item.path ? 'true' : 'false');

  const selection = document.createElement('label');
  selection.className = 'file-select';
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.checked = state.selected.has(item.path);
  checkbox.setAttribute('aria-label', `Select ${item.name}`);
  const custom = document.createElement('span');
  custom.className = 'custom-check';
  selection.append(checkbox, custom);
  selection.addEventListener('click', (event) => event.stopPropagation());
  checkbox.addEventListener('change', () => toggleSelection(item.path, checkbox.checked));

  const main = document.createElement('div');
  main.className = 'file-main';
  main.appendChild(icon(iconFor(item)));
  const label = document.createElement('div');
  label.className = 'file-label';
  const name = document.createElement('span');
  name.className = 'file-name';
  name.textContent = item.name;
  name.title = item.path;
  const subtitle = document.createElement('span');
  subtitle.className = 'file-subtitle';
  subtitle.textContent = item.snippet || item.relative || item.display || item.path;
  label.append(name, subtitle);
  main.appendChild(label);

  const size = document.createElement('span');
  size.className = 'file-size';
  size.textContent = item.isDir ? '—' : formatBytes(item.size);

  const time = document.createElement('span');
  time.className = 'file-time';
  time.textContent = formatTime(item.mtime, true);
  time.title = formatTime(item.mtime);

  const mode = document.createElement('span');
  mode.className = 'file-mode';
  mode.textContent = item.mode || '—';

  const more = document.createElement('button');
  more.type = 'button';
  more.className = 'file-more';
  more.title = 'Actions';
  more.appendChild(icon('more'));
  more.addEventListener('click', (event) => {
    event.stopPropagation();
    state.focusedItem = item;
    updateFocusedRow();
    openContextMenu(item, event.clientX, event.clientY);
  });

  row.append(selection, main, size, time, mode, more);
  row.addEventListener('click', () => focusItem(item));
  row.addEventListener('dblclick', () => {
    if (item.isDir) openItem(item);
    else if (isEditablePreview()) enterEdit();
  });
  row.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    state.focusedItem = item;
    updateFocusedRow();
    openContextMenu(item, event.clientX, event.clientY);
  });

  let longPressTimer = null;
  let startX = 0;
  let startY = 0;
  row.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse') return;
    startX = event.clientX;
    startY = event.clientY;
    longPressTimer = window.setTimeout(() => {
      state.focusedItem = item;
      updateFocusedRow();
      openContextMenu(item, startX, startY);
      navigator.vibrate?.(20);
    }, 560);
  });
  row.addEventListener('pointermove', (event) => {
    if (Math.abs(event.clientX - startX) > 10 || Math.abs(event.clientY - startY) > 10) {
      window.clearTimeout(longPressTimer);
    }
  });
  row.addEventListener('pointerup', () => window.clearTimeout(longPressTimer));
  row.addEventListener('pointercancel', () => window.clearTimeout(longPressTimer));

  return row;
}

function updateFocusedRow() {
  for (const row of els.fileList.querySelectorAll('.file-row')) {
    const active = row.dataset.path === state.focusedItem?.path;
    row.classList.toggle('selected', active);
    row.setAttribute('aria-selected', active ? 'true' : 'false');
  }
}

async function focusItem(item, options = {}) {
  const { mobile = true, refetch = false } = options;
  if (state.dirty && state.focusedItem?.path !== item.path && !(await confirmDiscard())) return;
  state.focusedItem = item;
  updateFocusedRow();
  if (state.trashMode) {
    renderTrashPreview(item);
  } else if (item.isDir) {
    renderDirectoryPreview(item);
  } else {
    await previewFile(item, refetch);
  }
  if (mobile) showMobilePane('preview');
}

async function openItem(item = state.focusedItem) {
  if (!item) return;
  if (state.trashMode) return restoreTrashEntry(item);
  if (item.isDir) await loadDirectory(item.path);
  else if (isEditablePreview()) enterEdit();
}

function toggleSelection(filePath, selected) {
  if (selected) state.selected.add(filePath);
  else state.selected.delete(filePath);
  updateSelectionUi();
}

function updateSelectAll() {
  const visible = visibleItems();
  const selectedVisible = visible.filter((item) => state.selected.has(item.path)).length;
  els.selectAll.checked = visible.length > 0 && selectedVisible === visible.length;
  els.selectAll.indeterminate = selectedVisible > 0 && selectedVisible < visible.length;
}

function updateSelectionUi() {
  const count = state.selected.size;
  els.selectionBar.hidden = count === 0;
  els.selectionCount.textContent = `${count} selected`;
  els.selectionDownload.disabled = [...state.selected].some((filePath) => state.items.find((item) => item.path === filePath)?.isDir);
  updateSelectAll();
}

function clearSelection() {
  state.selected.clear();
  updateSelectionUi();
  for (const checkbox of els.fileList.querySelectorAll('.file-select input')) checkbox.checked = false;
}

function selectedPaths(defaultFocused = true) {
  if (state.selected.size) return [...state.selected];
  if (defaultFocused && state.focusedItem) return [state.focusedItem.path];
  return [];
}

function clearPreview() {
  state.focusedItem = null;
  state.preview = null;
  state.previewContent = '';
  state.editing = false;
  state.dirty = false;
  state.stale = false;
  state.find = { query: '', matches: [], active: -1 };
  els.findBar.hidden = true;
  els.editorWrap.hidden = true;
  els.previewStage.hidden = false;
  els.previewName.textContent = 'No selection';
  els.previewKind.textContent = '—';
  els.previewPath.textContent = 'Select a file or directory';
  els.previewMeta.replaceChildren(metaToken('SIZE —'), metaToken('MODIFIED —'), metaToken('MODE —'));
  els.previewStage.replaceChildren(createEmptyPreview());
  setPreviewActions({ canEdit: false, canDownload: false });
  els.rightStatus.textContent = 'UTF-8';
  els.cursorStatus.textContent = 'Ln 1, Col 1';
  updateFocusedRow();
}

function createEmptyPreview() {
  const wrapper = document.createElement('div');
  wrapper.className = 'empty-preview';
  wrapper.appendChild(icon('file-code'));
  const title = document.createElement('h2');
  title.textContent = 'Browse. Inspect. Edit.';
  const text = document.createElement('p');
  text.textContent = 'Local-only file operations with no cloud, CDN, framework, or runtime dependency beyond Node.js.';
  const shortcuts = document.createElement('div');
  shortcuts.className = 'shortcut-grid';
  for (const [key, label] of [['/', 'Search'], ['N', 'New'], ['Ctrl S', 'Save'], ['F2', 'Rename']]) {
    const kbd = document.createElement('kbd');
    kbd.textContent = key;
    const span = document.createElement('span');
    span.textContent = label;
    shortcuts.append(kbd, span);
  }
  wrapper.append(title, text, shortcuts);
  return wrapper;
}

function metaToken(text) {
  const span = document.createElement('span');
  span.textContent = text;
  return span;
}

function setPreviewHeader(item, kind = typeLabel(item)) {
  els.previewName.textContent = item.name;
  els.previewKind.textContent = kind;
  els.previewPath.textContent = item.display || item.path;
  els.previewMeta.replaceChildren(
    metaToken(`SIZE ${item.isDir ? '—' : formatBytes(item.size)}`),
    metaToken(`MODIFIED ${formatTime(item.mtime)}`),
    metaToken(`MODE ${item.mode || '—'}`)
  );
}

function setPreviewActions({ canEdit, canDownload, canMore = true }) {
  els.edit.disabled = !canEdit || state.session?.readOnly;
  els.save.disabled = !state.editing || !state.dirty || state.session?.readOnly;
  els.download.disabled = !canDownload;
  els.more.disabled = !canMore;
}

function renderDirectoryPreview(item) {
  state.preview = { ...item, category: 'directory' };
  state.previewContent = '';
  state.editing = false;
  state.dirty = false;
  setPreviewHeader(item, 'DIR');
  els.editorWrap.hidden = true;
  els.previewStage.hidden = false;
  els.previewStage.replaceChildren();

  const stage = document.createElement('div');
  stage.className = 'directory-stage';
  const card = document.createElement('div');
  card.className = 'directory-card';
  card.appendChild(icon('folder-open'));
  const title = document.createElement('h2');
  title.textContent = item.name;
  const note = document.createElement('p');
  note.textContent = item.isSymlink
    ? `Symbolic link to a ${item.targetType || 'target'}.`
    : 'Directory selected. Open it, add it to Favorites, or inspect its properties.';
  const actions = document.createElement('div');
  actions.className = 'card-actions';
  actions.append(
    actionButton('Open directory', 'folder-open', () => loadDirectory(item.path), true),
    actionButton(isFavorite(item.path) ? 'Remove favorite' : 'Add favorite', 'star', () => toggleFavorite(item.path)),
    actionButton('Properties', 'info', () => showProperties(item))
  );
  card.append(title, note, actions);
  stage.appendChild(card);
  els.previewStage.appendChild(stage);
  setPreviewActions({ canEdit: false, canDownload: false });
  els.rightStatus.textContent = item.isSymlink ? 'SYMLINK' : 'DIRECTORY';
}

function actionButton(label, iconName, handler, primary = false) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = primary ? 'button-primary' : 'button-secondary';
  button.append(icon(iconName));
  const span = document.createElement('span');
  span.textContent = label;
  button.appendChild(span);
  button.addEventListener('click', handler);
  return button;
}

async function previewFile(item, force = false) {
  state.previewController?.abort();
  const controller = new AbortController();
  state.previewController = controller;
  const serial = ++state.requestSerial;
  setPreviewHeader(item);
  els.editorWrap.hidden = true;
  els.previewStage.hidden = false;
  els.previewStage.replaceChildren(createLoading('Loading preview…'));
  setPreviewActions({ canEdit: false, canDownload: true });
  els.rightStatus.textContent = 'LOADING';

  try {
    const preview = await api(`/api/preview?path=${encodeURIComponent(item.path)}${force ? `&_=${Date.now()}` : ''}`, { signal: controller.signal });
    if (serial !== state.requestSerial) return;
    state.preview = { ...item, ...preview };
    state.previewContent = preview.content || '';
    state.editing = false;
    state.dirty = false;
    state.stale = false;
    setPreviewHeader(state.preview, typeLabel(state.preview));
    renderPreview(preview);
  } catch (error) {
    if (error.name === 'AbortError') return;
    els.previewStage.replaceChildren(createErrorCard(error.message));
    els.rightStatus.textContent = 'PREVIEW ERROR';
    toast(error.message, 'error');
  }
}

function createLoading(message) {
  const wrapper = document.createElement('div');
  wrapper.className = 'empty-list';
  const body = document.createElement('div');
  body.appendChild(icon('refresh'));
  const strong = document.createElement('strong');
  strong.textContent = message;
  body.appendChild(strong);
  wrapper.appendChild(body);
  return wrapper;
}

function createErrorCard(message) {
  const stage = document.createElement('div');
  stage.className = 'binary-stage';
  const card = document.createElement('div');
  card.className = 'binary-card';
  card.appendChild(icon('info'));
  const title = document.createElement('h2');
  title.textContent = 'Preview unavailable';
  const note = document.createElement('p');
  note.textContent = message;
  card.append(title, note);
  stage.appendChild(card);
  return stage;
}

function renderPreview(preview) {
  els.previewStage.replaceChildren();
  els.findBar.hidden = true;
  state.find = { query: '', matches: [], active: -1 };
  const rawUrl = `/api/raw?path=${encodeURIComponent(preview.path)}`;

  if (preview.category === 'text') {
    renderTextPreview(preview.content);
    setPreviewActions({ canEdit: true, canDownload: true });
    els.rightStatus.textContent = `${preview.encoding.toUpperCase()} · ${preview.eol} · ${preview.lineCount} LINES`;
    return;
  }

  if (preview.category === 'image') {
    const stage = document.createElement('div');
    stage.className = 'media-stage';
    const image = document.createElement('img');
    image.src = rawUrl;
    image.alt = preview.name;
    image.addEventListener('error', () => toast('Image could not be rendered', 'error'));
    stage.appendChild(image);
    els.previewStage.appendChild(stage);
    setPreviewActions({ canEdit: false, canDownload: true });
    els.rightStatus.textContent = preview.mime;
    return;
  }

  if (preview.category === 'audio' || preview.category === 'video') {
    const stage = document.createElement('div');
    stage.className = 'media-stage';
    const media = document.createElement(preview.category);
    media.src = rawUrl;
    media.controls = true;
    media.preload = 'metadata';
    stage.appendChild(media);
    els.previewStage.appendChild(stage);
    setPreviewActions({ canEdit: false, canDownload: true });
    els.rightStatus.textContent = preview.mime;
    return;
  }

  if (preview.category === 'pdf') {
    const stage = document.createElement('div');
    stage.className = 'media-stage';
    const object = document.createElement('object');
    object.data = rawUrl;
    object.type = 'application/pdf';
    const fallback = document.createElement('p');
    fallback.textContent = 'This browser cannot render the PDF inline. Use Download.';
    object.appendChild(fallback);
    stage.appendChild(object);
    els.previewStage.appendChild(stage);
    setPreviewActions({ canEdit: false, canDownload: true });
    els.rightStatus.textContent = 'PDF';
    return;
  }

  renderBinaryCard(preview);
}

function renderTextPreview(content, highlightQuery = '', activeIndex = -1) {
  els.previewStage.replaceChildren();
  const view = document.createElement('div');
  view.className = 'code-view';
  const lines = document.createElement('div');
  lines.className = 'code-lines';
  const lineCount = Math.max(1, content.split('\n').length);
  lines.textContent = lineNumberString(lineCount);
  const pre = document.createElement('pre');
  pre.className = 'code-content';
  pre.id = 'code-content';

  if (!highlightQuery) {
    pre.textContent = content;
  } else {
    const lower = content.toLowerCase();
    const needle = highlightQuery.toLowerCase();
    let cursor = 0;
    let matchIndex = 0;
    while (matchIndex < 2000) {
      const index = lower.indexOf(needle, cursor);
      if (index === -1) break;
      pre.append(document.createTextNode(content.slice(cursor, index)));
      const mark = document.createElement('mark');
      mark.textContent = content.slice(index, index + needle.length);
      if (matchIndex === activeIndex) mark.dataset.active = '1';
      pre.appendChild(mark);
      cursor = index + needle.length;
      matchIndex++;
    }
    pre.append(document.createTextNode(content.slice(cursor)));
  }

  view.append(lines, pre);
  els.previewStage.appendChild(view);
  if (highlightQuery) {
    requestAnimationFrame(() => pre.querySelector('mark[data-active="1"]')?.scrollIntoView({ block: 'center', inline: 'nearest' }));
  }
}

function lineNumberString(count) {
  const numbers = new Array(count);
  for (let index = 0; index < count; index++) numbers[index] = String(index + 1);
  return numbers.join('\n');
}

function renderBinaryCard(preview) {
  const stage = document.createElement('div');
  stage.className = 'binary-stage';
  const card = document.createElement('div');
  card.className = 'binary-card';
  card.appendChild(icon(preview.category === 'too-large' ? 'file-code' : 'archive'));
  const title = document.createElement('h2');
  title.textContent = preview.category === 'too-large' ? 'Text preview limit reached' : 'Binary file';
  const note = document.createElement('p');
  note.textContent = preview.category === 'too-large'
    ? `${formatBytes(preview.size)} exceeds the ${formatBytes(preview.limit)} safe editor/preview limit. Download or open it with another local tool.`
    : `${preview.mime || 'Unknown binary format'} · ${formatBytes(preview.size)}. The file is protected from accidental text decoding.`;
  const actions = document.createElement('div');
  actions.className = 'card-actions';
  actions.append(actionButton('Download', 'download', downloadFocused, true), actionButton('Properties', 'info', () => showProperties(state.focusedItem)));
  card.append(title, note, actions);
  stage.appendChild(card);
  els.previewStage.appendChild(stage);
  setPreviewActions({ canEdit: false, canDownload: true });
  els.rightStatus.textContent = preview.category === 'too-large' ? 'TOO LARGE' : preview.mime;
}

function isEditablePreview() {
  return state.preview?.category === 'text';
}

function enterEdit() {
  if (!isEditablePreview() || state.session?.readOnly) return;
  state.editing = true;
  state.dirty = false;
  els.previewStage.hidden = true;
  els.editorWrap.hidden = false;
  els.editor.value = state.previewContent;
  state.lineCount = Math.max(1, state.previewContent.split('\n').length);
  updateLineNumbers(true);
  updateCursorStatus();
  setPreviewActions({ canEdit: false, canDownload: true });
  els.save.disabled = true;
  els.rightStatus.textContent = `EDITING · ${state.preview.encoding.toUpperCase()} · ${state.preview.eol}`;
  els.editor.focus();
}

async function exitEdit() {
  if (state.dirty && !(await confirmDiscard())) return false;
  state.editing = false;
  state.dirty = false;
  els.editorWrap.hidden = true;
  els.previewStage.hidden = false;
  renderTextPreview(state.previewContent, state.find.query, state.find.active);
  setPreviewActions({ canEdit: true, canDownload: true });
  els.rightStatus.textContent = `${state.preview.encoding.toUpperCase()} · ${state.preview.eol} · ${state.preview.lineCount} LINES`;
  return true;
}

async function saveEditor(force = false) {
  if (!state.editing || !state.preview || state.session?.readOnly) return;
  const content = els.editor.value;
  els.save.disabled = true;
  els.rightStatus.textContent = 'SAVING';
  try {
    const result = await api('/api/write', {
      method: 'PUT',
      mutation: true,
      json: {
        path: state.preview.path,
        content,
        encoding: state.preview.encoding,
        expectedVersion: state.preview.version,
        force
      }
    });
    state.preview.version = result.version;
    state.preview.size = result.size;
    state.preview.mtime = result.mtime;
    state.preview.lineCount = Math.max(1, content.split('\n').length);
    state.previewContent = content;
    state.dirty = false;
    state.stale = false;
    setPreviewHeader(state.preview);
    setPreviewActions({ canEdit: false, canDownload: true });
    els.rightStatus.textContent = `SAVED · ${state.preview.encoding.toUpperCase()} · ${state.preview.eol}`;
    toast('Saved to disk', 'ok');
    await refreshDirectory({ preservePreview: true });
  } catch (error) {
    if (error.status === 409 && error.code === 'STALE_WRITE') {
      const overwrite = await askConfirm({
        title: 'File changed on disk',
        message: 'Another process modified this file after it was opened. Overwrite the newer disk version with the editor contents?',
        okText: 'Overwrite',
        danger: true
      });
      if (overwrite) return saveEditor(true);
    } else {
      toast(error.message, 'error');
    }
    els.save.disabled = false;
    els.rightStatus.textContent = 'SAVE FAILED';
  }
}

function updateLineNumbers(force = false) {
  const count = Math.max(1, els.editor.value.split('\n').length);
  if (!force && count === state.lineCount) return;
  state.lineCount = count;
  els.lineNumbers.textContent = lineNumberString(count);
}

function updateCursorStatus() {
  const position = els.editor.selectionStart;
  const before = els.editor.value.slice(0, position);
  const lines = before.split('\n');
  els.cursorStatus.textContent = `Ln ${lines.length}, Col ${lines.at(-1).length + 1}`;
}

function insertText(text, selectionStart = els.editor.selectionStart, selectionEnd = els.editor.selectionEnd) {
  const value = els.editor.value;
  els.editor.setRangeText(text, selectionStart, selectionEnd, 'end');
  state.dirty = true;
  els.save.disabled = false;
  scheduleLineNumbers();
  updateCursorStatus();
}

function scheduleLineNumbers() {
  window.clearTimeout(scheduleLineNumbers.timer);
  scheduleLineNumbers.timer = window.setTimeout(() => updateLineNumbers(), 80);
}

function handleEditorKeydown(event) {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
    event.preventDefault();
    saveEditor();
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
    event.preventDefault();
    openFind();
    return;
  }
  if (event.key === 'Tab') {
    event.preventDefault();
    const start = els.editor.selectionStart;
    const end = els.editor.selectionEnd;
    if (start !== end && els.editor.value.slice(start, end).includes('\n')) {
      const lineStart = els.editor.value.lastIndexOf('\n', start - 1) + 1;
      const block = els.editor.value.slice(lineStart, end);
      const transformed = event.shiftKey
        ? block.replace(/^( {1,2}|\t)/gmu, '')
        : block.replace(/^/gmu, '  ');
      els.editor.setRangeText(transformed, lineStart, end, 'select');
      state.dirty = true;
      els.save.disabled = false;
      scheduleLineNumbers();
      return;
    }
    if (event.shiftKey) {
      const lineStart = els.editor.value.lastIndexOf('\n', start - 1) + 1;
      const prefix = els.editor.value.slice(lineStart, Math.min(lineStart + 2, els.editor.value.length));
      const remove = prefix.startsWith('  ') ? 2 : prefix.startsWith('\t') || prefix.startsWith(' ') ? 1 : 0;
      if (remove) {
        els.editor.setRangeText('', lineStart, lineStart + remove, 'end');
        els.editor.selectionStart = els.editor.selectionEnd = Math.max(lineStart, start - remove);
        state.dirty = true;
        els.save.disabled = false;
      }
      return;
    }
    insertText('  ');
    return;
  }
  if (event.key === 'Enter') {
    event.preventDefault();
    const lineStart = els.editor.value.lastIndexOf('\n', els.editor.selectionStart - 1) + 1;
    const linePrefix = els.editor.value.slice(lineStart, els.editor.selectionStart);
    const indent = (/^[\t ]*/u.exec(linePrefix) || [''])[0];
    const extra = /[{[(]\s*$/u.test(linePrefix) ? '  ' : '';
    insertText(`\n${indent}${extra}`);
  }
}

function openFind() {
  if (!state.preview || state.preview.category !== 'text') return;
  els.findBar.hidden = false;
  els.findInput.focus();
  els.findInput.select();
  updateFind();
}

function closeFind() {
  els.findBar.hidden = true;
  state.find = { query: '', matches: [], active: -1 };
  if (!state.editing && state.preview?.category === 'text') renderTextPreview(state.previewContent);
}

function updateFind(direction = 0) {
  const query = els.findInput.value;
  const content = state.editing ? els.editor.value : state.previewContent;
  if (!query) {
    state.find = { query: '', matches: [], active: -1 };
    els.findCount.textContent = '0 / 0';
    if (!state.editing && state.preview?.category === 'text') renderTextPreview(content);
    return;
  }
  if (query !== state.find.query) {
    const matches = [];
    const lower = content.toLowerCase();
    const needle = query.toLowerCase();
    let cursor = 0;
    while (matches.length < 2000) {
      const index = lower.indexOf(needle, cursor);
      if (index === -1) break;
      matches.push(index);
      cursor = index + Math.max(1, needle.length);
    }
    state.find = { query, matches, active: matches.length ? 0 : -1 };
  } else if (state.find.matches.length && direction) {
    state.find.active = (state.find.active + direction + state.find.matches.length) % state.find.matches.length;
  }

  els.findCount.textContent = state.find.matches.length
    ? `${state.find.active + 1} / ${state.find.matches.length}${state.find.matches.length === 2000 ? '+' : ''}`
    : '0 / 0';

  if (state.editing && state.find.active >= 0) {
    const index = state.find.matches[state.find.active];
    els.editor.focus();
    els.editor.setSelectionRange(index, index + query.length);
  } else if (!state.editing) {
    renderTextPreview(content, query, state.find.active);
  }
}

async function runSearch() {
  const query = els.search.value.trim();
  if (!query) {
    if (state.searchMode) await closeSearch();
    return;
  }
  if (!(await confirmDiscard())) return;
  state.searchController?.abort();
  const controller = new AbortController();
  state.searchController = controller;
  setBusy('Searching…');
  els.searchSummary.hidden = false;
  els.searchSummaryText.textContent = 'Searching…';

  try {
    const params = new URLSearchParams({
      path: state.currentPath || state.home,
      q: query,
      hidden: state.showHidden ? '1' : '0',
      content: els.contentSearch.checked ? '1' : '0',
      depth: '10'
    });
    const result = await api(`/api/search?${params}`, { signal: controller.signal });
    state.searchMode = true;
    state.trashMode = false;
    state.searchQuery = query;
    state.items = result.results;
    state.selected.clear();
    state.focusedItem = null;
    state.filter = '';
    els.filterInput.value = '';
    els.fileList.classList.add('search-mode');
    els.directoryTitle.textContent = `Search: ${query}`;
    els.directoryMeta.textContent = `${result.results.length} result${result.results.length === 1 ? '' : 's'} · ${result.scanned.toLocaleString()} scanned`;
    els.searchSummaryText.textContent = `${result.results.length} matches${result.truncated ? ' · result set truncated' : ''}${els.contentSearch.checked ? ' · contents included' : ''}`;
    renderFileList();
    clearPreview();
    updateSelectionUi();
    setBusy(`Search completed in ${state.currentDisplay || state.currentPath}`);
  } catch (error) {
    if (error.name === 'AbortError') return;
    toast(error.message, 'error');
    setBusy(error.message);
  }
}

async function closeSearch() {
  els.search.value = '';
  state.searchMode = false;
  els.searchSummary.hidden = true;
  els.fileList.classList.remove('search-mode');
  await loadDirectory(state.currentPath, { push: false });
}

async function loadTrash() {
  if (!(await confirmDiscard())) return;
  stopWatch();
  setBusy('Loading trash…');
  try {
    const result = await api('/api/trash');
    state.trashMode = true;
    state.searchMode = false;
    state.trashItems = result.items;
    state.items = result.items.map((entry) => ({
      ...entry.item,
      name: entry.name,
      path: entry.item.path,
      display: entry.originalPath,
      trashId: entry.id,
      originalPath: entry.originalPath,
      deletedAt: entry.deletedAt,
      relative: entry.originalPath,
      mtime: entry.deletedAt
    }));
    state.selected.clear();
    state.focusedItem = null;
    els.directoryTitle.textContent = 'Trash';
    els.directoryMeta.textContent = `${state.items.length} item${state.items.length === 1 ? '' : 's'} · ~/.termux-nav/trash`;
    els.address.value = 'Trash';
    els.searchSummary.hidden = true;
    els.fileList.classList.add('search-mode');
    renderFileList();
    clearPreview();
    updateSelectionUi();
    renderRoots();
    updateHistoryControls();
    els.up.disabled = true;
    els.watchStatus.textContent = 'WATCH: OFF';
    setBusy('Trash');
    updateTrashCount(state.items.length);
  } catch (error) {
    toast(error.message, 'error');
    setBusy(error.message);
  }
}

function renderTrashPreview(item) {
  state.preview = { ...item, category: 'trash' };
  state.previewContent = '';
  state.editing = false;
  state.dirty = false;
  setPreviewHeader(item, 'TRASH');
  els.previewMeta.replaceChildren(
    metaToken(`SIZE ${item.isDir ? '—' : formatBytes(item.size)}`),
    metaToken(`DELETED ${formatTime(item.deletedAt)}`),
    metaToken(`MODE ${item.mode || '—'}`)
  );
  els.editorWrap.hidden = true;
  els.previewStage.hidden = false;
  els.previewStage.replaceChildren();
  const stage = document.createElement('div');
  stage.className = 'directory-stage';
  const card = document.createElement('div');
  card.className = 'directory-card';
  card.appendChild(icon('trash'));
  const title = document.createElement('h2');
  title.textContent = item.name;
  const note = document.createElement('p');
  note.textContent = `Original location: ${item.originalPath}`;
  const actions = document.createElement('div');
  actions.className = 'card-actions';
  actions.append(
    actionButton('Restore', 'restore', () => restoreTrashEntry(item), true),
    actionButton('Delete permanently', 'close', () => permanentDeleteTrash(item))
  );
  card.append(title, note, actions);
  stage.appendChild(card);
  els.previewStage.appendChild(stage);
  setPreviewActions({ canEdit: false, canDownload: false });
  els.rightStatus.textContent = 'TRASH ITEM';
}

async function restoreTrashEntry(item = state.focusedItem) {
  if (!item?.trashId) return;
  try {
    const result = await api('/api/trash/restore', {
      method: 'POST',
      mutation: true,
      json: { id: item.trashId }
    });
    toast(`Restored to ${result.item.display || result.item.path}`, 'ok');
    await loadTrash();
  } catch (error) {
    toast(error.message, 'error');
  }
}

async function permanentDeleteTrash(item = state.focusedItem) {
  if (!item?.trashId) return;
  const confirmed = await askConfirm({
    title: 'Delete permanently?',
    message: `“${item.name}” will be removed from trash and cannot be restored.`,
    okText: 'Delete permanently',
    danger: true,
    checkboxLabel: 'I understand this cannot be undone'
  });
  if (!confirmed) return;
  try {
    await api('/api/trash', {
      method: 'DELETE',
      mutation: true,
      json: { id: item.trashId }
    });
    toast('Permanently deleted', 'ok');
    await loadTrash();
  } catch (error) {
    toast(error.message, 'error');
  }
}

async function emptyTrash() {
  const confirmed = await askConfirm({
    title: 'Empty trash?',
    message: 'Every item in TERMUX//NAV trash will be permanently deleted.',
    okText: 'Empty trash',
    danger: true,
    checkboxLabel: 'I understand this cannot be undone'
  });
  if (!confirmed) return;
  try {
    await api('/api/trash', { method: 'DELETE', mutation: true, json: { empty: true } });
    toast('Trash emptied', 'ok');
    await loadTrash();
  } catch (error) {
    toast(error.message, 'error');
  }
}

function renderRoots() {
  els.rootList.replaceChildren();
  for (const root of state.roots) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'rail-item';
    if (!state.trashMode && (state.currentPath === root.path || state.currentPath.startsWith(root.path + '/'))) button.classList.add('active');
    button.append(icon(root.path === state.home ? 'home' : 'folder'));
    const label = document.createElement('span');
    label.textContent = root.label;
    button.appendChild(label);
    button.addEventListener('click', () => loadDirectory(root.path));
    els.rootList.appendChild(button);
  }

  els.trashView.classList.toggle('active', state.trashMode);
  renderFavorites();
}

function renderFavorites() {
  els.favoriteList.replaceChildren();
  const valid = state.favorites.filter((favorite) => favorite?.path && favorite?.label);
  if (!valid.length) {
    const placeholder = document.createElement('div');
    placeholder.className = 'rail-item';
    placeholder.style.cursor = 'default';
    placeholder.append(icon('star'));
    const text = document.createElement('span');
    text.textContent = 'No favorites';
    placeholder.appendChild(text);
    els.favoriteList.appendChild(placeholder);
    return;
  }
  for (const favorite of valid) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'rail-item';
    button.title = favorite.path;
    button.append(icon('star'));
    const text = document.createElement('span');
    text.textContent = favorite.label;
    button.appendChild(text);
    button.addEventListener('click', () => loadDirectory(favorite.path));
    els.favoriteList.appendChild(button);
  }
}

function isFavorite(filePath) {
  return state.favorites.some((favorite) => favorite.path === filePath);
}

function toggleFavorite(filePath = state.currentPath) {
  if (!filePath || state.trashMode) return;
  const index = state.favorites.findIndex((favorite) => favorite.path === filePath);
  if (index >= 0) {
    state.favorites.splice(index, 1);
    toast('Removed from favorites', 'ok');
  } else {
    state.favorites.unshift({ path: filePath, label: basename(filePath) || filePath });
    state.favorites = state.favorites.slice(0, 30);
    toast('Added to favorites', 'ok');
  }
  saveJson('termux-nav:favorites', state.favorites);
  renderFavorites();
  if (state.focusedItem?.isDir) renderDirectoryPreview(state.focusedItem);
}

function rememberRecent(directory) {
  state.recent = [directory, ...state.recent.filter((value) => value !== directory)].slice(0, 20);
  saveJson('termux-nav:recent', state.recent);
}

async function updateTrashCount(known) {
  if (Number.isFinite(known)) {
    els.trashCount.textContent = known || '';
    return;
  }
  try {
    const result = await api('/api/trash');
    els.trashCount.textContent = result.items.length || '';
  } catch (_) {
    els.trashCount.textContent = '';
  }
}

function startWatch(directory) {
  stopWatch();
  if (!window.EventSource) {
    els.watchStatus.textContent = 'WATCH: UNSUPPORTED';
    return;
  }
  const source = new EventSource(`/api/watch?path=${encodeURIComponent(directory)}`);
  state.watch = source;
  source.addEventListener('ready', () => { els.watchStatus.textContent = 'WATCH: LIVE'; });
  source.addEventListener('change', () => {
    els.watchStatus.textContent = 'WATCH: CHANGE';
    window.clearTimeout(state.watchRefreshTimer);
    state.watchRefreshTimer = window.setTimeout(async () => {
      if (state.editing && state.dirty) {
        state.stale = true;
        els.rightStatus.textContent = 'MODIFIED · DISK ALSO CHANGED';
        toast('Directory changed while the editor has unsaved work', 'info', 4500);
        return;
      }
      await refreshDirectory({ preservePreview: true });
    }, 280);
  });
  source.addEventListener('fault', () => { els.watchStatus.textContent = 'WATCH: FAULT'; });
  source.onerror = () => {
    if (state.watch === source) els.watchStatus.textContent = 'WATCH: RETRY';
  };
}

function stopWatch() {
  window.clearTimeout(state.watchRefreshTimer);
  state.watch?.close();
  state.watch = null;
}

async function createNew() {
  if (state.session?.readOnly || state.trashMode) return;
  const kind = await chooseNewType();
  if (!kind) return;
  const name = await askInput({
    title: kind === 'directory' ? 'New folder' : 'New file',
    label: 'Name',
    value: kind === 'directory' ? 'new-folder' : 'untitled.txt',
    note: `Create in ${state.currentDisplay || state.currentPath}`
  });
  if (!name) return;
  try {
    const result = await api('/api/create', {
      method: 'POST',
      mutation: true,
      json: { parent: state.currentPath, name, kind }
    });
    toast(`${kind === 'directory' ? 'Folder' : 'File'} created`, 'ok');
    await refreshDirectory();
    const item = state.items.find((entry) => entry.path === result.item.path) || result.item;
    await focusItem(item);
    if (kind !== 'directory') enterEdit();
  } catch (error) {
    toast(error.message, 'error');
  }
}

async function uploadFiles(files) {
  if (!files.length || state.session?.readOnly || state.trashMode) return;
  let completed = 0;
  for (const file of files) {
    setBusy(`Uploading ${file.name} (${completed + 1}/${files.length})…`);
    let overwrite = false;
    while (true) {
      try {
        const params = new URLSearchParams({ dir: state.currentPath, name: file.name, overwrite: overwrite ? '1' : '0' });
        await api(`/api/upload?${params}`, {
          method: 'POST',
          mutation: true,
          headers: { 'Content-Type': file.type || 'application/octet-stream' },
          body: file
        });
        completed++;
        break;
      } catch (error) {
        if (error.status === 409 && !overwrite) {
          overwrite = await askConfirm({
            title: 'File already exists',
            message: `Replace “${file.name}” in this directory?`,
            okText: 'Replace',
            danger: true
          });
          if (overwrite) continue;
        } else {
          toast(`${file.name}: ${error.message}`, 'error', 5000);
        }
        break;
      }
    }
  }
  if (completed) toast(`Uploaded ${completed} file${completed === 1 ? '' : 's'}`, 'ok');
  await refreshDirectory();
}

async function renameFocused() {
  const item = state.focusedItem;
  if (!item || state.session?.readOnly || state.trashMode) return;
  const name = await askInput({
    title: 'Rename',
    label: 'New name',
    value: item.name,
    note: item.path
  });
  if (!name || name === item.name) return;
  try {
    const result = await api('/api/rename', {
      method: 'POST',
      mutation: true,
      json: { path: item.path, name }
    });
    toast('Renamed', 'ok');
    await refreshDirectory();
    const replacement = state.items.find((entry) => entry.path === result.item.path) || result.item;
    await focusItem(replacement, { mobile: false });
  } catch (error) {
    toast(error.message, 'error');
  }
}

async function chmodFocused() {
  const item = state.focusedItem;
  if (!item || state.session?.readOnly || state.trashMode) return;
  const mode = await askInput({
    title: 'Permissions',
    label: 'Octal mode',
    value: item.mode || (item.isDir ? '0755' : '0644'),
    note: 'Examples: 0644 regular file, 0755 executable or directory.'
  });
  if (!mode) return;
  try {
    const result = await api('/api/chmod', {
      method: 'POST',
      mutation: true,
      json: { path: item.path, mode }
    });
    toast(`Permissions set to ${result.item.mode}`, 'ok');
    await refreshDirectory();
  } catch (error) {
    toast(error.message, 'error');
  }
}

function setClipboard(mode) {
  const paths = selectedPaths();
  if (!paths.length || state.trashMode) return;
  state.clipboard = { mode, paths };
  els.paste.hidden = false;
  els.paste.querySelector('span').textContent = mode === 'move' ? `Move ${paths.length}` : `Paste ${paths.length}`;
  clearSelection();
  renderFileList();
  toast(`${paths.length} item${paths.length === 1 ? '' : 's'} ready to ${mode}`, 'ok');
}

async function pasteClipboard() {
  if (!state.clipboard || state.trashMode || state.session?.readOnly) return;
  try {
    const result = await api('/api/transfer', {
      method: 'POST',
      mutation: true,
      json: {
        sources: state.clipboard.paths,
        destination: state.currentPath,
        mode: state.clipboard.mode,
        strategy: 'rename'
      }
    });
    const moved = state.clipboard.mode === 'move';
    toast(`${result.results.length} item${result.results.length === 1 ? '' : 's'} ${moved ? 'moved' : 'copied'}`, 'ok');
    if (moved) clearClipboard();
    await refreshDirectory();
  } catch (error) {
    toast(error.message, 'error', 5000);
  }
}

function clearClipboard() {
  state.clipboard = null;
  els.paste.hidden = true;
  renderFileList();
}

async function trashSelected() {
  const paths = selectedPaths();
  if (!paths.length || state.session?.readOnly) return;
  if (state.trashMode) {
    const items = state.items.filter((item) => paths.includes(item.path));
    if (items.length === 1) return permanentDeleteTrash(items[0]);
    const confirmed = await askConfirm({
      title: 'Delete trash items permanently?',
      message: `${items.length} items will be permanently deleted.`,
      okText: 'Delete permanently',
      danger: true,
      checkboxLabel: 'I understand this cannot be undone'
    });
    if (!confirmed) return;
    for (const item of items) {
      await api('/api/trash', { method: 'DELETE', mutation: true, json: { id: item.trashId } });
    }
    toast(`${items.length} items permanently deleted`, 'ok');
    return loadTrash();
  }

  const confirmed = await askConfirm({
    title: 'Move to trash?',
    message: `${paths.length} item${paths.length === 1 ? '' : 's'} will be moved to TERMUX//NAV trash and can be restored.`,
    okText: 'Move to trash'
  });
  if (!confirmed) return;
  try {
    await api('/api/trash', {
      method: 'POST',
      mutation: true,
      json: { paths }
    });
    toast(`${paths.length} item${paths.length === 1 ? '' : 's'} moved to trash`, 'ok');
    clearSelection();
    clearPreview();
    await refreshDirectory();
    updateTrashCount();
  } catch (error) {
    toast(error.message, 'error');
  }
}

async function permanentDeleteSelected() {
  const paths = selectedPaths();
  if (!paths.length || state.session?.readOnly) return;
  const confirmed = await askConfirm({
    title: 'Delete permanently?',
    message: `${paths.length} item${paths.length === 1 ? '' : 's'} will be removed immediately without using trash.`,
    okText: 'Delete permanently',
    danger: true,
    checkboxLabel: 'I understand this cannot be undone'
  });
  if (!confirmed) return;
  try {
    await api('/api/delete', {
      method: 'DELETE',
      mutation: true,
      json: { paths }
    });
    toast('Permanently deleted', 'ok');
    clearSelection();
    clearPreview();
    await refreshDirectory();
  } catch (error) {
    toast(error.message, 'error');
  }
}

function downloadFocused() {
  const item = state.focusedItem;
  if (!item || item.isDir || state.trashMode) return;
  const anchor = document.createElement('a');
  anchor.href = `/api/raw?path=${encodeURIComponent(item.path)}&download=1`;
  anchor.download = item.name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

async function downloadSelection() {
  const items = state.items.filter((item) => state.selected.has(item.path) && !item.isDir);
  if (!items.length) return;
  if (items.length > 10) {
    const proceed = await askConfirm({
      title: 'Start multiple downloads?',
      message: `${items.length} files will be sent to the browser individually. The browser may ask for permission.`,
      okText: 'Download'
    });
    if (!proceed) return;
  }
  items.forEach((item, index) => {
    window.setTimeout(() => {
      const anchor = document.createElement('a');
      anchor.href = `/api/raw?path=${encodeURIComponent(item.path)}&download=1`;
      anchor.download = item.name;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    }, index * 180);
  });
}

async function copyPath(item = state.focusedItem) {
  if (!item) return;
  try {
    await navigator.clipboard.writeText(item.originalPath || item.path);
    toast('Path copied', 'ok');
  } catch (_) {
    await askInput({ title: 'Path', label: 'Copy this path', value: item.originalPath || item.path });
  }
}

function showProperties(item = state.focusedItem) {
  if (!item) return;
  const values = [
    ['Name', item.name],
    ['Path', item.originalPath || item.path],
    ['Type', item.type || typeLabel(item)],
    ['Target type', item.targetType || '—'],
    ['Size', item.isDir ? '—' : `${formatBytes(item.size)} (${Number(item.size || 0).toLocaleString()} bytes)`],
    ['Modified', formatTime(item.mtime)],
    ['Created / metadata', formatTime(item.ctime)],
    ['Mode', item.mode || '—'],
    ['Executable', item.executable ? 'Yes' : 'No'],
    ['Symbolic link', item.isSymlink ? (item.broken ? 'Broken' : 'Yes') : 'No']
  ];
  els.infoList.replaceChildren();
  for (const [label, value] of values) {
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    dd.textContent = String(value);
    els.infoList.append(dt, dd);
  }
  els.infoDialog.showModal();
}

function openContextMenu(item, x, y) {
  state.focusedItem = item;
  updateFocusedRow();
  const buttons = [...els.contextMenu.querySelectorAll('button[data-action]')];
  for (const button of buttons) {
    const action = button.dataset.action;
    const hide = state.trashMode
      ? !['open', 'trash', 'delete', 'path', 'properties'].includes(action)
      : (item.isDir && ['edit', 'download'].includes(action));
    button.hidden = hide;
    if (state.trashMode && action === 'open') {
      button.lastChild.textContent = 'Restore';
      button.querySelector('use').setAttribute('href', '#i-restore');
    } else if (action === 'open') {
      button.lastChild.textContent = item.isDir ? 'Open' : 'Open / edit';
      button.querySelector('use').setAttribute('href', item.isDir ? '#i-folder-open' : '#i-edit');
    }
    if (state.trashMode && action === 'trash') {
      button.hidden = true;
    }
  }
  els.contextMenu.hidden = false;
  const rect = els.contextMenu.getBoundingClientRect();
  const left = Math.max(8, Math.min(window.innerWidth - rect.width - 8, x));
  const top = Math.max(8, Math.min(window.innerHeight - rect.height - 8, y));
  els.contextMenu.style.left = `${left}px`;
  els.contextMenu.style.top = `${top}px`;
}

function closeContextMenu() {
  els.contextMenu.hidden = true;
}

async function handleContextAction(action) {
  closeContextMenu();
  if (state.trashMode) {
    if (action === 'open') return restoreTrashEntry();
    if (action === 'delete') return permanentDeleteTrash();
    if (action === 'path') return copyPath();
    if (action === 'properties') return showProperties();
    return;
  }
  if (action === 'open') return openItem();
  if (action === 'edit') return enterEdit();
  if (action === 'download') return downloadFocused();
  if (action === 'favorite') return toggleFavorite(state.focusedItem?.isDir ? state.focusedItem.path : dirname(state.focusedItem?.path));
  if (action === 'copy') return setClipboard('copy');
  if (action === 'cut') return setClipboard('move');
  if (action === 'rename') return renameFocused();
  if (action === 'chmod') return chmodFocused();
  if (action === 'path') return copyPath();
  if (action === 'properties') return showProperties();
  if (action === 'trash') return trashSelected();
  if (action === 'delete') return permanentDeleteSelected();
}

function askInput({ title, label, value = '', note = '' }) {
  return new Promise((resolve) => {
    els.inputDialogTitle.textContent = title;
    els.inputDialogLabel.textContent = label;
    els.inputDialogInput.value = value;
    els.inputDialogNote.textContent = note;
    els.inputDialogNote.hidden = !note;
    const onClose = () => {
      els.inputDialog.removeEventListener('close', onClose);
      resolve(els.inputDialog.returnValue === 'ok' ? els.inputDialogInput.value.trim() : null);
    };
    els.inputDialog.addEventListener('close', onClose);
    els.inputDialog.showModal();
    requestAnimationFrame(() => {
      els.inputDialogInput.focus();
      els.inputDialogInput.select();
    });
  });
}

function askConfirm({ title, message, okText = 'Confirm', danger = false, checkboxLabel = '' }) {
  return new Promise((resolve) => {
    els.confirmDialogTitle.textContent = title;
    els.confirmDialogMessage.textContent = message;
    els.confirmDialogOk.textContent = okText;
    els.confirmDialogOk.className = danger ? 'button-danger' : 'button-primary';
    els.confirmCheckboxWrap.hidden = !checkboxLabel;
    els.confirmCheckbox.checked = false;
    els.confirmCheckboxLabel.textContent = checkboxLabel;
    els.confirmDialogForm.dataset.requireCheck = checkboxLabel ? '1' : '0';
    const onClose = () => {
      els.confirmDialog.removeEventListener('close', onClose);
      resolve(els.confirmDialog.returnValue === 'ok');
    };
    els.confirmDialog.addEventListener('close', onClose);
    els.confirmDialog.showModal();
  });
}

function chooseNewType() {
  return new Promise((resolve) => {
    const onClose = () => {
      els.newDialog.removeEventListener('close', onClose);
      resolve(['file', 'directory'].includes(els.newDialog.returnValue) ? els.newDialog.returnValue : null);
    };
    els.newDialog.addEventListener('close', onClose);
    els.newDialog.showModal();
  });
}

function cycleSort() {
  const states = [
    ['name', 'asc'], ['name', 'desc'], ['mtime', 'desc'],
    ['mtime', 'asc'], ['size', 'desc'], ['size', 'asc'], ['type', 'asc']
  ];
  const current = states.findIndex(([sort, order]) => sort === state.sort && order === state.order);
  const [sort, order] = states[(current + 1) % states.length];
  state.sort = sort;
  state.order = order;
  localStorage.setItem('termux-nav:sort', sort);
  localStorage.setItem('termux-nav:order', order);
  updateSortLabel();
  refreshDirectory();
}

function updateSortLabel() {
  const labels = { name: 'Name', mtime: 'Modified', size: 'Size', type: 'Type' };
  els.sortLabel.textContent = `${labels[state.sort] || 'Name'} ${state.order === 'asc' ? '↑' : '↓'}`;
}

function toggleHidden() {
  state.showHidden = !state.showHidden;
  localStorage.setItem('termux-nav:hidden', state.showHidden ? '1' : '0');
  els.hidden.replaceChildren(icon(state.showHidden ? 'eye' : 'eye-off'));
  els.hidden.title = state.showHidden ? 'Hide hidden files' : 'Show hidden files';
  refreshDirectory();
}

function showMobilePane(pane) {
  state.mobilePane = pane;
  els.workspace.classList.toggle('mode-browser', pane === 'browser');
  els.workspace.classList.toggle('mode-preview', pane === 'preview');
  for (const button of els.mobileTabs.querySelectorAll('button')) {
    button.classList.toggle('active', button.dataset.pane === pane);
  }
}

function initializeSplitter() {
  const saved = Number.parseFloat(localStorage.getItem('termux-nav:split'));
  if (Number.isFinite(saved)) document.documentElement.style.setProperty('--split', `${Math.min(72, Math.max(30, saved))}%`);
  let dragging = false;

  const move = (clientX) => {
    if (!dragging) return;
    const rect = els.workspace.getBoundingClientRect();
    const percent = ((clientX - rect.left) / rect.width) * 100;
    const value = Math.min(72, Math.max(30, percent));
    document.documentElement.style.setProperty('--split', `${value}%`);
    localStorage.setItem('termux-nav:split', value.toFixed(2));
  };

  els.splitter.addEventListener('pointerdown', (event) => {
    dragging = true;
    els.splitter.classList.add('dragging');
    els.splitter.setPointerCapture(event.pointerId);
  });
  els.splitter.addEventListener('pointermove', (event) => move(event.clientX));
  els.splitter.addEventListener('pointerup', (event) => {
    dragging = false;
    els.splitter.classList.remove('dragging');
    els.splitter.releasePointerCapture(event.pointerId);
  });
  els.splitter.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const current = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--split')) || 47;
    const value = Math.min(72, Math.max(30, current + (event.key === 'ArrowLeft' ? -2 : 2)));
    document.documentElement.style.setProperty('--split', `${value}%`);
    localStorage.setItem('termux-nav:split', value.toFixed(2));
  });
}

function navigateHistory(delta) {
  const next = state.historyIndex + delta;
  if (next < 0 || next >= state.history.length) return;
  state.historyIndex = next;
  loadDirectory(state.history[next], { push: false });
}

function keyboardNavigation(event) {
  const target = event.target;
  const typing = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
    if (state.editing) {
      event.preventDefault();
      saveEditor();
    }
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f' && state.preview?.category === 'text') {
    event.preventDefault();
    openFind();
    return;
  }
  if (event.key === 'Escape') {
    closeContextMenu();
    if (!els.findBar.hidden) {
      closeFind();
      return;
    }
    if (state.editing) {
      exitEdit();
      return;
    }
    if (state.searchMode) {
      closeSearch();
      return;
    }
    if (typing) target.blur();
    return;
  }
  if (typing) return;

  if (event.key === '/') {
    event.preventDefault();
    els.search.focus();
    els.search.select();
    return;
  }
  if (event.key.toLowerCase() === 'n' && !event.ctrlKey && !event.metaKey) {
    event.preventDefault();
    createNew();
    return;
  }
  if (event.key === 'F2') {
    event.preventDefault();
    renameFocused();
    return;
  }
  if (event.key === 'Delete') {
    event.preventDefault();
    trashSelected();
    return;
  }
  if (event.key === 'Backspace') {
    event.preventDefault();
    if (state.currentParent) loadDirectory(state.currentParent);
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c') {
    event.preventDefault();
    setClipboard('copy');
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'x') {
    event.preventDefault();
    setClipboard('move');
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'v') {
    event.preventDefault();
    pasteClipboard();
    return;
  }
  if (event.key.toLowerCase() === 'r') {
    event.preventDefault();
    refreshDirectory();
    return;
  }

  const items = visibleItems();
  if (!items.length) return;
  const currentIndex = Math.max(0, items.findIndex((item) => item.path === state.focusedItem?.path));
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    const next = Math.min(items.length - 1, Math.max(0, currentIndex + (event.key === 'ArrowDown' ? 1 : -1)));
    focusItem(items[next], { mobile: false });
    els.fileList.querySelector(`[data-path="${CSS.escape(items[next].path)}"]`)?.scrollIntoView({ block: 'nearest' });
  } else if (event.key === 'Enter') {
    event.preventDefault();
    openItem();
  } else if (event.key === ' ') {
    event.preventDefault();
    if (state.focusedItem) toggleSelection(state.focusedItem.path, !state.selected.has(state.focusedItem.path));
    renderFileList();
  }
}

function wireEvents() {
  els.brand.addEventListener('click', () => loadDirectory(state.home));
  els.back.addEventListener('click', () => navigateHistory(-1));
  els.forward.addEventListener('click', () => navigateHistory(1));
  els.up.addEventListener('click', () => state.currentParent && loadDirectory(state.currentParent));
  els.addressForm.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!state.trashMode) loadDirectory(expandAddress(els.address.value));
  });
  els.searchForm.addEventListener('submit', (event) => {
    event.preventDefault();
    runSearch();
  });
  els.newButton.addEventListener('click', createNew);
  els.uploadInput.addEventListener('change', () => {
    const files = [...els.uploadInput.files];
    els.uploadInput.value = '';
    uploadFiles(files);
  });
  els.refresh.addEventListener('click', () => refreshDirectory());
  els.favoriteCurrent.addEventListener('click', () => toggleFavorite());
  els.trashView.addEventListener('click', (event) => {
    if (state.trashMode && event.shiftKey) emptyTrash();
    else loadTrash();
  });

  els.selectAll.addEventListener('change', () => {
    for (const item of visibleItems()) {
      if (els.selectAll.checked) state.selected.add(item.path);
      else state.selected.delete(item.path);
    }
    renderFileList();
    updateSelectionUi();
  });
  els.paste.addEventListener('click', pasteClipboard);
  els.hidden.addEventListener('click', toggleHidden);
  els.sort.addEventListener('click', cycleSort);
  els.filterButton.addEventListener('click', () => {
    els.filterStrip.hidden = !els.filterStrip.hidden;
    if (!els.filterStrip.hidden) els.filterInput.focus();
  });
  els.filterInput.addEventListener('input', () => {
    state.filter = els.filterInput.value;
    renderFileList();
  });
  els.filterClear.addEventListener('click', () => {
    state.filter = '';
    els.filterInput.value = '';
    renderFileList();
  });
  els.closeSearch.addEventListener('click', closeSearch);
  els.copy.addEventListener('click', () => setClipboard('copy'));
  els.cut.addEventListener('click', () => setClipboard('move'));
  els.selectionDownload.addEventListener('click', downloadSelection);
  els.selectionTrash.addEventListener('click', trashSelected);
  els.clearSelection.addEventListener('click', clearSelection);

  els.edit.addEventListener('click', enterEdit);
  els.save.addEventListener('click', () => saveEditor());
  els.download.addEventListener('click', downloadFocused);
  els.more.addEventListener('click', (event) => {
    if (!state.focusedItem) return;
    const rect = event.currentTarget.getBoundingClientRect();
    openContextMenu(state.focusedItem, rect.right - 210, rect.bottom + 4);
  });

  els.findInput.addEventListener('input', () => updateFind());
  els.findInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      updateFind(event.shiftKey ? -1 : 1);
    }
  });
  els.findPrev.addEventListener('click', () => updateFind(-1));
  els.findNext.addEventListener('click', () => updateFind(1));
  els.findClose.addEventListener('click', closeFind);

  els.editor.addEventListener('input', () => {
    state.dirty = els.editor.value !== state.previewContent;
    els.save.disabled = !state.dirty;
    els.rightStatus.textContent = state.dirty ? 'MODIFIED · CTRL+S TO SAVE' : 'EDITING';
    scheduleLineNumbers();
    updateCursorStatus();
  });
  els.editor.addEventListener('keydown', handleEditorKeydown);
  els.editor.addEventListener('scroll', () => { els.lineNumbers.scrollTop = els.editor.scrollTop; });
  for (const event of ['keyup', 'click', 'select']) els.editor.addEventListener(event, updateCursorStatus);

  els.mobileTabs.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-pane]');
    if (button) showMobilePane(button.dataset.pane);
  });

  els.contextMenu.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action]');
    if (button) handleContextAction(button.dataset.action);
  });
  document.addEventListener('pointerdown', (event) => {
    if (!els.contextMenu.hidden && !els.contextMenu.contains(event.target)) closeContextMenu();
  });
  window.addEventListener('resize', closeContextMenu);
  window.addEventListener('blur', closeContextMenu);
  document.addEventListener('keydown', keyboardNavigation);

  els.confirmDialogForm.addEventListener('submit', (event) => {
    if (event.submitter?.value === 'ok' && els.confirmDialogForm.dataset.requireCheck === '1' && !els.confirmCheckbox.checked) {
      event.preventDefault();
      toast('Check the acknowledgment box first', 'info');
    }
  });

  window.addEventListener('beforeunload', (event) => {
    if (!state.dirty) return;
    event.preventDefault();
    event.returnValue = '';
  });
}

async function boot() {
  wireEvents();
  initializeSplitter();
  updateSortLabel();
  els.hidden.replaceChildren(icon(state.showHidden ? 'eye' : 'eye-off'));
  showMobilePane('browser');

  try {
    const session = await api('/api/session');
    state.session = session;
    state.token = session.token;
    state.home = session.home;
    state.roots = session.roots;
    els.version.textContent = `v${session.version}`;
    els.serverMode.textContent = session.readOnly ? 'READ ONLY' : 'LOCAL R/W';
    if (session.readOnly) {
      els.newButton.disabled = true;
      els.uploadInput.disabled = true;
      toast('Server is running in read-only mode', 'info', 4500);
    }
    renderRoots();
    await loadDirectory(state.home);
    updateTrashCount();

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/service-worker.js').catch(() => {});
    }
  } catch (error) {
    els.fileList.replaceChildren(createErrorCard(error.message));
    setBusy('Server unavailable');
    toast(error.message, 'error', 7000);
  }
}

boot();
