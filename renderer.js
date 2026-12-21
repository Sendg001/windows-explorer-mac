/* ============================================================
   File Explorer — Renderer logic
   ============================================================ */
const API = window.explorerAPI;
const $ = (sel, scope = document) => scope.querySelector(sel);
const $$ = (sel, scope = document) => Array.from(scope.querySelectorAll(sel));

/* ---------------- State ---------------- */
const DEFAULT_COL_WIDTHS = { name: 300, mtime: 170, kind: 150, size: 100 };
function loadColumnWidths() {
  try {
    const raw = localStorage.getItem('explorer.columnWidths');
    if (raw) return { ...DEFAULT_COL_WIDTHS, ...JSON.parse(raw) };
  } catch (_) {}
  return { ...DEFAULT_COL_WIDTHS };
}
function saveColumnWidths() {
  try { localStorage.setItem('explorer.columnWidths', JSON.stringify(state.columnWidths)); } catch (_) {}
}
function loadQuickPins() {
  try { const raw = localStorage.getItem('explorer.quickPins'); if (raw) return JSON.parse(raw) || []; } catch (_) {}
  return [];
}
function saveQuickPins() {
  try { localStorage.setItem('explorer.quickPins', JSON.stringify(state.quickPins)); } catch (_) {}
}

const state = {
  home: '/Users/senzeng',
  tabs: [],
  activeTab: 0,
  clipboard: null, // { mode: 'copy'|'cut', sources: [] }
  navCollapsed: false,
  previewShown: false,
  searchQuery: '',
  sort: { key: 'name', dir: 'asc' },
  view: 'details', // details | grid | list | tiles
  columnOrder: ['name', 'mtime', 'kind', 'size'],
  columnWidths: loadColumnWidths(),
  quickPins: loadQuickPins(),
  homeDirs: null, // resolved real paths of standard user folders (Videos -> Movies etc.)
  iconCache: new Map(),
};

let currentJob = null; // { id, cancelled }

let TAB_ID = 0;
function newTab(path) {
  const tab = { id: ++TAB_ID, path: path || state.home, history: [], hIndex: -1, selected: new Set(), anchor: null, renaming: null };
  state.tabs.push(tab);
  if (path) pushHistory(tab, path);
  state.activeTab = state.tabs.length - 1;
  renderTabs();
  navigateTo(path || state.home, false);
}
const active = () => state.tabs[state.activeTab];

function pushHistory(tab, path) {
  if (tab.history[tab.hIndex] === path) return;
  tab.history = tab.history.slice(0, tab.hIndex + 1);
  tab.history.push(path);
  tab.hIndex = tab.history.length - 1;
  updateNavButtons();
}

/* ---------------- Icons ---------------- */
function iconSVG(name, size = 20) {
  const P = {
    folder: `<svg viewBox="0 0 24 24" width="${size}" height="${size}"><path fill="#ffc83d" d="M2 6.5A1.5 1.5 0 0 1 3.5 5h5.2l1.7 2h10.1A1.5 1.5 0 0 1 22 8.5v10a1.5 1.5 0 0 1-1.5 1.5h-17A1.5 1.5 0 0 1 2 18.5v-12z"/><path fill="#ffb900" d="M2 9.5h20v9a1.5 1.5 0 0 1-1.5 1.5h-17A1.5 1.5 0 0 1 2 18.5v-9z"/></svg>`,
    drive: `<svg viewBox="0 0 24 24" width="${size}" height="${size}"><path fill="#8a8f98" d="M3 7h18v10H3V7z"/><path fill="#b6bbc4" d="M3 7h18v2H3V7z"/><circle cx="17.5" cy="14.5" r="1.2" fill="#4caf50"/></svg>`,
    usb: `<svg viewBox="0 0 24 24" width="${size}" height="${size}"><path fill="#5a8fbf" d="M11 2h2v3h2.5l1.5 2v3h-2V8h-1v9.2a3.5 3.5 0 1 1-2 0V8H9v2H7V7l1.5-2H11V2z"/></svg>`,
    ftp: `<svg viewBox="0 0 24 24" width="${size}" height="${size}"><path fill="#2e7d32" d="M3 20h18v-2H3v2zm1.5-4h15l-1.2-9.4a1 1 0 0 0-1-.9H7.7a1 1 0 0 0-1 .9L5.5 16zm6.3-9h2v6h-2V7zm4 0h2v6h-2V7z"/></svg>`,
    home: `<svg viewBox="0 0 24 24" width="${size}" height="${size}"><path fill="#d58300" d="M12 3l9 8h-3v10h-5v-6h-2v6H6V11H3l9-8z"/></svg>`,
    network: `<svg viewBox="0 0 24 24" width="${size}" height="${size}"><path fill="#0067c0" d="M12 2a10 10 0 0 0-10 10h3a7 7 0 0 1 14 0h3A10 10 0 0 0 12 2zm0 6a4 4 0 0 0-4 4h8a4 4 0 0 0-4-4zm0 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4z"/></svg>`,
    txt: `<svg viewBox="0 0 24 24" width="${size}" height="${size}"><path fill="#fff" stroke="#9aa0a6" d="M6 2h9l5 5v15H6V2z"/><path fill="#e8eaed" d="M15 2v5h5"/><path fill="#5f6368" d="M9 12h8v1.5H9V12zm0 3h8v1.5H9V15zm0 3h5v1.5H9V18z"/></svg>`,
    img: `<svg viewBox="0 0 24 24" width="${size}" height="${size}"><path fill="#fff" stroke="#9aa0a6" d="M4 4h16v16H4V4z"/><circle cx="9" cy="9" r="2" fill="#f9ab00"/><path fill="#34a853" d="M4 17l5-5 4 4 3-3 4 4H4z"/></svg>`,
    video: `<svg viewBox="0 0 24 24" width="${size}" height="${size}"><rect x="3" y="5" width="18" height="14" rx="2" fill="#7b1fa2"/><path fill="#fff" d="M10 9l5 3-5 3V9z"/></svg>`,
    audio: `<svg viewBox="0 0 24 24" width="${size}" height="${size}"><path fill="#e91e63" d="M9 3v12.5a3 3 0 1 0 2 2.8V8h6V3H9z"/></svg>`,
    pdf: `<svg viewBox="0 0 24 24" width="${size}" height="${size}"><path fill="#fff" stroke="#9aa0a6" d="M6 2h9l5 5v15H6V2z"/><path fill="#e8eaed" d="M15 2v5h5"/><text x="7" y="18" font-size="7" fill="#d32f2f" font-family="Arial" font-weight="bold">PDF</text></svg>`,
    zip: `<svg viewBox="0 0 24 24" width="${size}" height="${size}"><path fill="#fbc02d" d="M6 2h9l5 5v15H6V2z"/><path fill="#f57f17" d="M10 2h3v3h-3V2zm0 3h3v3h-3V5zm0 3h3v3h-3V8z"/></svg>`,
    code: `<svg viewBox="0 0 24 24" width="${size}" height="${size}"><path fill="#fff" stroke="#9aa0a6" d="M6 2h9l5 5v15H6V2z"/><path fill="#e8eaed" d="M15 2v5h5"/><path fill="#1a73e8" d="M10 12l-2 2 2 2m4-4l2 2-2 2" stroke="#1a73e8" stroke-width="1.5" fill="none"/></svg>`,
    doc: `<svg viewBox="0 0 24 24" width="${size}" height="${size}"><path fill="#fff" stroke="#9aa0a6" d="M6 2h9l5 5v15H6V2z"/><path fill="#e8eaed" d="M15 2v5h5"/><text x="7.5" y="17" font-size="8" fill="#1a73e8" font-family="Arial" font-weight="bold">W</text></svg>`,
    xls: `<svg viewBox="0 0 24 24" width="${size}" height="${size}"><path fill="#fff" stroke="#9aa0a6" d="M6 2h9l5 5v15H6V2z"/><path fill="#e8eaed" d="M15 2v5h5"/><text x="7.5" y="17" font-size="8" fill="#188038" font-family="Arial" font-weight="bold">X</text></svg>`,
    exe: `<svg viewBox="0 0 24 24" width="${size}" height="${size}"><path fill="#5f6368" d="M7 3h10l3 3v15H4V6l3-3z"/><path fill="#fff" d="M8 10h8v7H8V10z"/><circle cx="11" cy="13" r="1" fill="#5f6368"/></svg>`,
    generic: `<svg viewBox="0 0 24 24" width="${size}" height="${size}"><path fill="#fff" stroke="#9aa0a6" d="M6 2h9l5 5v15H6V2z"/><path fill="#e8eaed" d="M15 2v5h5"/></svg>`,
  };
  return P[name] || P.generic;
}

function iconFor(item, size = 20) {
  if (item.isDir) return iconSVG(item.isSymlink ? 'folder' : 'folder', size);
  const ext = (item.name.split('.').pop() || '').toLowerCase();
  if (['png','jpg','jpeg','gif','bmp','webp','svg','heic','ico'].includes(ext)) return iconSVG('img', size);
  if (['mp4','mov','mkv','avi','wmv','flv'].includes(ext)) return iconSVG('video', size);
  if (['mp3','wav','flac','m4a','aac','ogg'].includes(ext)) return iconSVG('audio', size);
  if (ext === 'pdf') return iconSVG('pdf', size);
  if (['zip','rar','7z','tar','gz','bz2'].includes(ext)) return iconSVG('zip', size);
  if (['js','ts','jsx','tsx','json','html','css','py','swift','java','c','cpp','rb','go','sh','xml','vue'].includes(ext)) return iconSVG('code', size);
  if (['doc','docx','rtf','md','txt','pages'].includes(ext)) return iconSVG('doc', size);
  if (['xls','xlsx','csv','numbers'].includes(ext)) return iconSVG('xls', size);
  if (['app','exe','dmg','pkg'].includes(ext)) return iconSVG('exe', size);
  return iconSVG('generic', size);
}

/* ---------------- Formatting ---------------- */
function formatSize(bytes) {
  if (bytes === 0 || bytes == null) return '';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0, n = bytes;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}
function formatDate(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function formatEta(sec) {
  if (!isFinite(sec) || sec <= 0) return '即将完成';
  if (sec < 60) return `约 ${Math.ceil(sec)} 秒`;
  if (sec < 3600) return `约 ${Math.floor(sec / 60)} 分 ${Math.ceil(sec % 60)} 秒`;
  return `约 ${Math.floor(sec / 3600)} 小时 ${Math.floor((sec % 3600) / 60)} 分`;
}
function esc(s) { return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

/* ---------------- Toast / Modal ---------------- */
let toastTimer;
function toast(msg, error = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = `toast${error ? ' error' : ''}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), 2600);
}
function showProgress(label) {
  const p = $('#progressToast');
  p.innerHTML = `<div class="pt-label"><span>${esc(label)}</span></div><div class="pt-bar"><span></span></div>`;
  p.classList.remove('hidden');
}
function hideProgress() { $('#progressToast').classList.add('hidden'); }

function modal({ title, body, input, inputValue = '', hint, okText = '确定', cancelText = '取消', onOk }) {
  $('#modalTitle').textContent = title;
  let bodyHTML = `<div>${body || ''}</div>`;
  if (input) bodyHTML += `<input id="modalInput" value="${esc(inputValue)}" />`;
  if (hint) bodyHTML += `<div class="hint">${hint}</div>`;
  $('#modalBody').innerHTML = bodyHTML;
  const actions = $('#modalActions');
  actions.innerHTML = `<button id="modalCancel">${cancelText}</button><button class="primary" id="modalOk">${okText}</button>`;
  $('#modalBackdrop').classList.remove('hidden');
  const close = () => $('#modalBackdrop').classList.add('hidden');
  $('#modalCancel').onclick = close;
  $('#modalOk').onclick = async () => {
    const val = input ? $('#modalInput').value : null;
    const result = onOk ? await onOk(val) : true;
    if (result !== false) close();
  };
  if (input) {
    const inp = $('#modalInput');
    inp.focus(); inp.select();
    inp.onkeydown = (e) => { if (e.key === 'Enter') $('#modalOk').click(); };
  }
}
function closeModal() { $('#modalBackdrop').classList.add('hidden'); }
$('#modalBackdrop').addEventListener('click', (e) => { if (e.target.id === 'modalBackdrop') closeModal(); });

/* ============================================================
   Navigation
   ============================================================ */
const isFtpPath = (p) => /^ftp:\/\//i.test(p || '');
function ftpParts(p) {
  const m = /^ftp:\/\/([^/@]+)@([^/]+)(\/.*)?$/i.exec(p || '');
  return m ? { sid: m[1], host: m[2], remote: m[3] || '/' } : null;
}

// Open an item: folders navigate; local files open directly; FTP files are
// downloaded to Downloads first, then opened with the system default app.
async function openItem(p) {
  const it = active()?.items?.find(i => i.path === p);
  if (it?.isDir) { navigateTo(p); return; }
  if (isFtpPath(p)) {
    toast('正在下载文件…');
    const job = await API.newJob();
    currentJob = { id: job.jobId, cancelled: false };
    beginTransferUI('copy');
    const sid = ftpParts(p).sid;
    const res = await API.ftpDownload(sid, [ftpParts(p).remote], `${state.home}/Downloads`, currentJob.id);
    endTransferUI();
    if (!res.ok) { toast(res.error || '下载失败', true); return; }
    if (res.paths?.[0]) API.openPath(res.paths[0]);
    return;
  }
  API.openPath(p);
}

async function downloadFtpTo(p) {
  toast('请选择下载位置…');
  const res = await API.pickFolder();
  if (!res.ok) return;
  const job = await API.newJob();
  currentJob = { id: job.jobId, cancelled: false };
  beginTransferUI('copy');
  const sid = ftpParts(p).sid;
  const r = await API.ftpDownload(sid, [ftpParts(p).remote], res.path, currentJob.id);
  endTransferUI();
  if (!r.ok) toast(r.error || '下载失败', true);
  else toast('已下载到所选文件夹');
}

async function navigateTo(path, push = true) {
  if (!path) return;
  const tab = active();
  if (isFtpPath(path)) {
    const res = await API.ftpList(path);
    if (!res.ok) { toast(`FTP 访问失败：${res.error}`, true); return; }
    tab.path = path;
    tab.selected.clear();
    tab.renaming = null;
    tab.items = res.items;
    if (push) pushHistory(tab, path);
    state.searchQuery = '';
    $('#searchInput').value = '';
    $('#searchbox').classList.remove('has-value');
    renderAddressBar();
    renderTabs();
    renderContent();
    updateNavButtons();
    updateNavSelection();
    return;
  }
  if (path === '__NETWORK__') {
    tab.path = path;
    tab.selected.clear();
    tab.items = [];
    if (push) pushHistory(tab, path);
    state.searchQuery = '';
    $('#searchInput').value = '';
    $('#searchbox').classList.remove('has-value');
    renderAddressBar();
    renderTabs();
    renderNetwork();
    updateNavButtons();
    updateNavSelection();
    return;
  }
  const res = await API.listDir(path);
  if (!res.ok) {
    // maybe it's a file
    const stat = await API.getStat(path);
    if (stat.ok && !stat.isDir) { API.openPath(path); return; }
    toast(`无法访问：${path}`, true);
    return;
  }
  tab.path = path;
  tab.selected.clear();
  tab.renaming = null;
  tab.items = res.items;
  if (push) pushHistory(tab, path);
  state.searchQuery = '';
  $('#searchInput').value = '';
  $('#searchbox').classList.remove('has-value');
  renderAddressBar();
  renderTabs();
  renderContent();
  updateNavButtons();
  updateNavSelection();
}

function updateNavButtons() {
  const tab = active();
  $('#backBtn').disabled = !tab || tab.hIndex <= 0;
  $('#forwardBtn').disabled = !tab || tab.hIndex >= tab.history.length - 1;
}
function goBack() { const t = active(); if (t && t.hIndex > 0) { t.hIndex--; navigateTo(t.history[t.hIndex], false); updateNavButtons(); } }
function goForward() { const t = active(); if (t && t.hIndex < t.history.length - 1) { t.hIndex++; navigateTo(t.history[t.hIndex], false); updateNavButtons(); } }
async function goUp() {
  const cur = active().path;
  if (isFtpPath(cur)) {
    const fp = ftpParts(cur);
    const segs = fp.remote.split('/').filter(Boolean);
    segs.pop();
    const parent = `ftp://${fp.sid}@${fp.host}/` + segs.join('/');
    if (parent !== cur) navigateTo(parent);
    return;
  }
  const p = await API.getParent(cur);
  if (p.path !== cur) navigateTo(p.path);
}
function refresh() { navigateTo(active().path, false); }

$('#backBtn').onclick = goBack;
$('#forwardBtn').onclick = goForward;
$('#upBtn').onclick = goUp;
$('#refreshBtn').onclick = refresh;

/* ============================================================
   Tabs
   ============================================================ */
function renderTabs() {
  const el = $('#tabs');
  el.innerHTML = state.tabs.map((tab, i) => {
    const isNetwork = tab.path === '__NETWORK__';
    const isFtp = isFtpPath(tab.path);
    const fp = isFtp ? ftpParts(tab.path) : null;
    const name = isNetwork ? '网络' : isFtp ? (fp.remote.split('/').filter(Boolean).pop() || fp.host) : (tab.path === state.home ? '主页' : (tab.path.split('/').pop() || tab.path));
    const isHome = tab.path === state.home;
    return `<div class="tab ${i === state.activeTab ? 'active' : ''}" data-idx="${i}">
      <span class="tab-icon">${isNetwork ? iconSVG('network', 15) : isFtp ? iconSVG('ftp', 15) : isHome ? iconSVG('home', 15) : iconSVG('folder', 15)}</span>
      <span class="tab-label">${esc(name)}</span>
      <button class="tab-close" data-close="${i}" title="关闭标签页">×</button>
    </div>`;
  }).join('');
  $$('.tab').forEach(t => t.onclick = (e) => {
    if (e.target.closest('.tab-close')) return;
    switchTab(Number(t.dataset.idx));
  });
  $$('.tab-close').forEach(b => b.onclick = (e) => { e.stopPropagation(); closeTab(Number(b.dataset.close)); });
}
function switchTab(i) {
  state.activeTab = i;
  renderTabs();
  const tab = active();
  if (tab.items) renderContent(); else navigateTo(tab.path, false);
  renderAddressBar();
  updateNavButtons();
  updateNavSelection();
}
function closeTab(i) {
  state.tabs.splice(i, 1);
  if (state.tabs.length === 0) { newTab(state.home); return; }
  if (state.activeTab >= i) state.activeTab = Math.max(0, state.activeTab - 1);
  switchTab(state.activeTab);
}
$('#newTabBtn').onclick = () => newTab(state.home);

/* ============================================================
   Address bar
   ============================================================ */
function renderAddressBar() {
  const path = active()?.path || state.home;
  const bc = $('#breadcrumb');
  if (path === '__NETWORK__') {
    bc.innerHTML = `<span class="crumb current">${iconSVG('network', 15)} 网络</span>`;
    $('#pathInput').value = '网络';
    return;
  }
  if (isFtpPath(path)) {
    const fp = ftpParts(path);
    const segs = (fp.remote || '/').split('/').filter(Boolean);
    let acc = `ftp://${fp.host}`;
    let html = `<span class="crumb current" title="${esc(path)}">${iconSVG('ftp', 15)} ${esc(fp.host)}</span>`;
    segs.forEach((s) => {
      acc += '/' + s;
      html += `<span class="crumb-sep">›</span><span class="crumb" data-path="${esc(acc)}">${esc(s)}</span>`;
    });
    // Rebuild with host as a clickable root
    acc = `ftp://${fp.sid}@${fp.host}/`;
    html = `<span class="crumb" data-path="${esc(acc)}" title="FTP 根目录">${iconSVG('ftp', 15)} ${esc(fp.host)}</span>`;
    segs.forEach((s) => {
      acc += (acc.endsWith('/') ? '' : '/') + s;
      html += `<span class="crumb-sep">›</span><span class="crumb ${s === segs[segs.length - 1] ? 'current' : ''}" data-path="${esc(acc)}">${esc(s)}</span>`;
    });
    bc.innerHTML = html;
    $$('.crumb', bc).forEach(c => c.onclick = () => navigateTo(c.dataset.path));
    $('#pathInput').value = path;
    return;
  }
  const parts = path.split('/').filter(Boolean);
  let html = `<span class="crumb" data-path="/" title="根目录">${iconSVG('drive', 15)}</span>`;
  let acc = '';
  parts.forEach((p, i) => {
    acc += '/' + p;
    const isLast = i === parts.length - 1;
    const label = p === state.home.split('/').pop() && acc === state.home ? '用户' : p;
    html += `<span class="crumb-sep">›</span><span class="crumb ${isLast ? 'current' : ''}" data-path="${esc(acc)}">${esc(label)}</span>`;
  });
  bc.innerHTML = html;
  $$('.crumb', bc).forEach(c => c.onclick = () => navigateTo(c.dataset.path));
  $('#pathInput').value = path;
}
$('#breadcrumb').onclick = () => {
  $('#breadcrumb').classList.add('hidden');
  const inp = $('#pathInput');
  inp.classList.add('active'); inp.focus(); inp.select();
};
$('#pathInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    let p = $('#pathInput').value.trim();
    if (p === '网络' || p.toLowerCase() === 'network') p = '__NETWORK__';
    else if (p === '~') p = state.home;
    else if (p.startsWith('~/')) p = state.home + p.slice(1);
    if (/^ftp:\/\//i.test(p)) { showFtpConnectDialog(p); return; }
    navigateTo(p);
    $('#pathInput').classList.remove('active');
    $('#breadcrumb').classList.remove('hidden');
  } else if (e.key === 'Escape') {
    $('#pathInput').classList.remove('active');
    $('#breadcrumb').classList.remove('hidden');
  }
});
$('#pathInput').addEventListener('blur', () => {
  setTimeout(() => { $('#pathInput').classList.remove('active'); $('#breadcrumb').classList.remove('hidden'); }, 150);
});

/* ============================================================
   Search
   ============================================================ */
let searchTimer;
$('#searchInput').addEventListener('input', (e) => {
  const q = e.target.value.trim();
  $('#searchbox').classList.toggle('has-value', !!q);
  clearTimeout(searchTimer);
  if (!q) { state.searchQuery = ''; renderContent(); return; }
  searchTimer = setTimeout(async () => {
    showProgress('正在搜索…');
    const res = await API.search(active().path, q, 300);
    hideProgress();
    state.searchQuery = q;
    active().items = res.items || [];
    active().selected.clear();
    $('#contentTitle').textContent = `搜索结果：${q}`;
    renderItems(active().items);
    updateStatus();
  }, 300);
});
$('#clearSearch').onclick = () => { $('#searchInput').value = ''; $('#searchbox').classList.remove('has-value'); state.searchQuery = ''; renderContent(); };

/* ============================================================
   Selection & content rendering
   ============================================================ */
function sortedItems(items) {
  const { key, dir } = state.sort;
  const arr = [...items];
  arr.sort((a, b) => {
    let r = 0;
    if (key === 'name') r = a.isDir !== b.isDir ? (a.isDir ? -1 : 1) : a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    else if (key === 'mtime') r = a.mtime - b.mtime;
    else if (key === 'size') r = (a.isDir ? -1 : a.size) - (b.isDir ? -1 : b.size);
    else if (key === 'kind') r = a.kind.localeCompare(b.kind);
    return dir === 'asc' ? r : -r;
  });
  return arr;
}

function renderContent() {
  const tab = active();
  const path = tab.path;
  let title = path === state.home ? '主页' : (path.split('/').pop() || path);
  if (isFtpPath(path)) {
    const fp = ftpParts(path);
    title = fp.remote.split('/').filter(Boolean).pop() || `FTP · ${fp.host}`;
  }
  $('#contentTitle').textContent = state.searchQuery ? `搜索结果：${state.searchQuery}` : title;
  if (path === state.home && !state.searchQuery) { renderHome(); return; }
  if (state.view === 'gallery') { renderGallery(tab.items); return; }
  renderItems(tab.items);
}

const COL_DEFS = {
  name:  { label: '名称' },
  mtime: { label: '修改日期' },
  kind:  { label: '类型' },
  size:  { label: '大小' },
};
let lastColumnDrag = 0;
let columnResize = null; // { key, startX, startWidth }

function gridTemplate() {
  return state.columnOrder.filter(k => COL_DEFS[k]).map(k => `${state.columnWidths[k]}px`).join(' ');
}

function cellHTML(it, key) {
  if (key === 'name') return `<div class="cell name"><span class="item-icon">${iconFor(it, 20)}</span><span>${esc(it.name)}</span></div>`;
  if (key === 'mtime') return `<div class="cell">${formatDate(it.mtime)}</div>`;
  if (key === 'kind') return `<div class="cell">${esc(it.kind)}</div>`;
  return `<div class="cell">${it.isDir ? '' : formatSize(it.size)}</div>`;
}

function bindColumnDrag(container, rawItems) {
  const cols = $$('.dv-header .col', container);
  let draggedKey = null;
  cols.forEach(col => {
    col.ondragstart = (e) => {
      draggedKey = col.dataset.sort;
      col.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      try { e.dataTransfer.setData('text/plain', draggedKey); } catch (_) {}
    };
    col.ondragend = () => {
      lastColumnDrag = Date.now();
      col.classList.remove('dragging');
      cols.forEach(c => c.classList.remove('drag-over'));
      draggedKey = null;
    };
    col.ondragover = (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      if (draggedKey && col.dataset.sort !== draggedKey) col.classList.add('drag-over');
    };
    col.ondragleave = () => col.classList.remove('drag-over');
    col.ondrop = (e) => {
      e.preventDefault();
      lastColumnDrag = Date.now();
      col.classList.remove('drag-over');
      const from = draggedKey || e.dataTransfer.getData('text/plain');
      const to = col.dataset.sort;
      if (!from || from === to) return;
      const order = [...state.columnOrder];
      const fi = order.indexOf(from), ti = order.indexOf(to);
      if (fi < 0 || ti < 0) return;
      order.splice(fi, 1);
      order.splice(ti, 0, from);
      state.columnOrder = order;
      renderItems(rawItems);
    };
  });
}

function bindColumnResize(container, rawItems) {
  const handles = $$('.dv-header .col-resize', container);
  handles.forEach(h => {
    h.onmousedown = (e) => {
      e.preventDefault();
      e.stopPropagation();
      columnResize = { key: h.dataset.resize, startX: e.clientX, startWidth: state.columnWidths[h.dataset.resize] };
      document.body.classList.add('col-resizing');
      h.classList.add('active');
    };
  });
}

let resizeFrame = 0;
document.addEventListener('mousemove', (e) => {
  if (!columnResize) return;
  const delta = e.clientX - columnResize.startX;
  const next = Math.max(60, columnResize.startWidth + delta);
  state.columnWidths[columnResize.key] = next;
  if (!resizeFrame) {
    resizeFrame = requestAnimationFrame(() => {
      resizeFrame = 0;
      if (!columnResize) return;
      const grid = gridTemplate();
      const header = $('.dv-header');
      if (header) header.style.gridTemplateColumns = grid;
      $$('.dv-row').forEach(r => r.style.gridTemplateColumns = grid);
    });
  }
});
document.addEventListener('mouseup', () => {
  if (!columnResize) return;
  columnResize = null;
  document.body.classList.remove('col-resizing');
  $$('.col-resize.active').forEach(h => h.classList.remove('active'));
  // Force a final sync in case the rAF throttled frame never ran (e.g. hidden window)
  const grid = gridTemplate();
  const header = $('.dv-header');
  if (header) header.style.gridTemplateColumns = grid;
  $$('.dv-row').forEach(r => r.style.gridTemplateColumns = grid);
  saveColumnWidths();
});

function renderItems(items) {
  const body = $('#contentBody');
  const arr = sortedItems(items || []);
  if (!arr.length) {
    body.innerHTML = `<div class="empty-state">${iconSVG('folder', 56)}<div class="es-title">此文件夹为空</div><div class="es-sub">在空白处右键新建项目</div></div>`;
    updateStatus(0);
    return;
  }
  if (state.view === 'details') {
    const order = state.columnOrder.filter(k => COL_DEFS[k]);
    const gridCols = gridTemplate();
    let html = `<div class="dv-header" style="grid-template-columns:${gridCols}">${order.map((k, i) => {
      const s = state.sort.key === k ? `<span class="sort-indicator">${state.sort.dir === 'asc' ? '▲' : '▼'}</span>` : '';
      return `<div class="col ${state.sort.key === k ? 'sorted' : ''}" data-sort="${k}" draggable="true" title="拖动表头可调整列顺序，拖动右边缘可调整宽度"><span class="col-label">${COL_DEFS[k].label}${s}</span>${i < order.length - 1 ? `<span class="col-resize" data-resize="${k}" title="拖动调整列宽"></span>` : ''}</div>`;
    }).join('')}</div>`;
    html += `<div class="dv-rows">${arr.map(it => `
      <div class="dv-row ${active().selected.has(it.path) ? 'selected' : ''}" style="grid-template-columns:${gridCols}" data-path="${esc(it.path)}">
        ${order.map(k => cellHTML(it, k)).join('')}
      </div>`).join('')}</div>`;
    body.innerHTML = html;
    bindColumnDrag(body, items);
    bindColumnResize(body, items);
    $$('.dv-header .col').forEach(c => c.onclick = (e) => {
      if (Date.now() - lastColumnDrag < 350) return;
      if (e.target.closest('.col-resize')) return;
      const k = c.dataset.sort;
      if (state.sort.key === k) state.sort.dir = state.sort.dir === 'asc' ? 'desc' : 'asc';
      else state.sort = { key: k, dir: 'asc' };
      renderItems(items);
    });
  } else if (state.view === 'grid') {
    body.innerHTML = `<div class="grid-view">${arr.map(it => `
      <div class="grid-item ${active().selected.has(it.path) ? 'selected' : ''}" data-path="${esc(it.path)}">
        <span class="item-icon">${iconFor(it, 38)}</span>
        <span class="grid-label">${esc(it.name)}</span>
      </div>`).join('')}</div>`;
  } else if (state.view === 'list') {
    body.innerHTML = `<div class="list-view">${arr.map(it => `
      <div class="list-item ${active().selected.has(it.path) ? 'selected' : ''}" data-path="${esc(it.path)}">
        <span class="item-icon">${iconFor(it, 18)}</span>
        <span>${esc(it.name)}</span>
      </div>`).join('')}</div>`;
  } else if (state.view === 'tiles') {
    body.innerHTML = `<div class="tiles-view">${arr.map(it => `
      <div class="tile-item ${active().selected.has(it.path) ? 'selected' : ''}" data-path="${esc(it.path)}">
        <span class="item-icon">${iconFor(it, 36)}</span>
        <span class="tile-meta"><span class="t-name">${esc(it.name)}</span><span class="t-sub">${it.isDir ? '文件夹' : formatSize(it.size)} · ${formatDate(it.mtime)}</span></span>
      </div>`).join('')}</div>`;
  }
  bindItemEvents(body, arr);
  updateStatus(arr.length);
}

function bindItemEvents(container, arr) {
  const rows = $$('[data-path]', container);
  rows.forEach(row => {
    const p = row.dataset.path;
    row.onclick = (e) => {
      if (active().renaming) return;
      if (e.metaKey || e.ctrlKey) {
        if (active().selected.has(p)) active().selected.delete(p); else active().selected.add(p);
        active().anchor = p;
      } else if (e.shiftKey && active().anchor) {
        const idxA = arr.findIndex(x => x.path === active().anchor);
        const idxB = arr.findIndex(x => x.path === p);
        if (idxA >= 0 && idxB >= 0) {
          active().selected.clear();
          for (let i = Math.min(idxA, idxB); i <= Math.max(idxA, idxB); i++) active().selected.add(arr[i].path);
        }
      } else {
        active().selected.clear();
        active().selected.add(p);
        active().anchor = p;
      }
      updateSelectionUI();
      updateStatus(arr.length);
      updatePreview();
    };
    row.ondblclick = () => openItem(p);
    row.oncontextmenu = (e) => {
      e.preventDefault();
      if (!active().selected.has(p)) {
        active().selected.clear(); active().selected.add(p); active().anchor = p;
        updateSelectionUI();
      }
      showItemContextMenu(e.clientX, e.clientY);
    };
  });
  container.oncontextmenu = (e) => {
    if (e.target.closest('[data-path]')) return;
    e.preventDefault();
    showBackgroundContextMenu(e.clientX, e.clientY);
  };
  container.onclick = (e) => {
    if (!e.target.closest('[data-path]')) {
      active().selected.clear(); updateSelectionUI(); updateStatus(arr.length); updatePreview();
    }
  };
}

function updateSelectionUI() {
  const sel = active().selected;
  $$('#contentBody [data-path]').forEach(el => el.classList.toggle('selected', sel.has(el.dataset.path)));
  const count = sel.size;
  $('#editGroup').querySelectorAll('.cmd-btn').forEach(b => {
    const cmd = b.dataset.cmd;
    if (cmd === 'paste') b.disabled = !state.clipboard;
    else b.disabled = count === 0;
  });
}

function updateStatus(total) {
  const sel = active()?.selected?.size || 0;
  $('#statusLeft').textContent = sel ? `已选择 ${sel} 个项目` : `${total != null ? total : active()?.items?.length || 0} 个项目`;
}

/* ============================================================
   Home page
   ============================================================ */
function homeDir(key, fallbackName) {
  return state.homeDirs?.[key] || `${state.home}/${fallbackName}`;
}

async function renderHome() {
  const body = $('#contentBody');
  const quick = [
    { name: '桌面', path: homeDir('desktop', 'Desktop') },
    { name: '文档', path: homeDir('documents', 'Documents') },
    { name: '下载', path: homeDir('downloads', 'Downloads') },
    { name: '图片', path: homeDir('pictures', 'Pictures') },
    { name: '音乐', path: homeDir('music', 'Music') },
    { name: '视频', path: homeDir('videos', 'Movies') },
  ];
  // Pinned folders appear first
  for (const p of [...state.quickPins].reverse()) {
    if (!quick.some(q => q.path === p)) quick.unshift({ name: p.split('/').filter(Boolean).pop() || p, path: p, pinned: true });
  }
  let quickHTML = quick.map(q => `
    <div class="quick-card" data-path="${esc(q.path)}">
      <span class="item-icon">${iconSVG('folder', 28)}</span>
      <span class="qc-meta"><span class="qc-name">${q.name}</span><span class="qc-path">${esc(q.path)}</span></span>
      ${q.pinned ? `<button class="qc-unpin" data-unpin="${esc(q.path)}" title="取消固定">⊗</button>` : ''}
    </div>`).join('');
  body.innerHTML = `
    <div class="home-section-title">快捷访问</div>
    <div class="quick-grid">${quickHTML}</div>
    <div class="home-section-title">最近的文件</div>
    <div class="recent-table" id="recentTable"><div class="empty-state" style="min-height:120px"><div class="es-sub">暂无最近文件</div></div></div>
  `;
  $$('.quick-card', body).forEach(c => {
    c.onclick = () => navigateTo(c.dataset.path);
    c.oncontextmenu = (e) => { e.preventDefault(); showQuickContextMenu(e.clientX, e.clientY, c.dataset.path); };
  });
  $$('.qc-unpin', body).forEach(b => b.onclick = (e) => { e.stopPropagation(); toggleQuickPin(b.dataset.unpin); });
  updateStatus(0);
}

/* ============================================================
   Gallery — images in current folder and subfolders
   ============================================================ */
async function renderGallery(items) {
  const body = $('#contentBody');
  const imgs = (items || []).filter(it => /\.(png|jpe?g|gif|webp|heic|bmp)$/i.test(it.name));
  if (!imgs.length) {
    body.innerHTML = `<div class="empty-state">${iconSVG('img', 56)}<div class="es-title">此文件夹中没有图片</div></div>`;
    return;
  }
  body.innerHTML = `<div class="gallery-grid">${imgs.map(it => `
    <div class="gallery-card" data-path="${esc(it.path)}">
      <img class="thumb" src="${'file://' + encodeURI(it.path)}" onerror="this.style.display='none'" />
      <div class="g-name">${esc(it.name)}</div>
    </div>`).join('')}</div>`;
  $$('.gallery-card').forEach(c => {
    c.onclick = () => API.openPath(c.dataset.path);
  });
  updateStatus(imgs.length);
}
function setGallery() {
  state.view = 'gallery';
  navigateTo(active().path, false);
}

/* ============================================================
   FTP
   ============================================================ */
function showFtpConnectDialog(prefill = '') {
  let host = '', port = '21', user = 'anonymous', password = '', startPath = '/';
  const raw = (prefill || '').trim();
  if (raw) {
    const m = /^ftp:\/\/([^/]+)(\/.*)?$/i.exec(raw);
    if (m) {
      let authority = m[1];
      if (authority.includes('@')) {
        const at = authority.lastIndexOf('@');
        const cred = authority.slice(0, at);
        const hp = authority.slice(at + 1);
        const ci = cred.indexOf(':');
        user = ci >= 0 ? cred.slice(0, ci) : cred;
        password = ci >= 0 ? cred.slice(ci + 1) : '';
        authority = hp;
      }
      const pi = authority.indexOf(':');
      if (pi >= 0) { host = authority.slice(0, pi); port = authority.slice(pi + 1); }
      else host = authority;
      startPath = m[2] || '/';
    }
  }
  modal({
    title: '连接到 FTP 服务器',
    body: `<div class="ftp-form">
      <label>服务器地址<input id="ftpHost" placeholder="例如 192.168.1.10 或 ftp.example.com" value="${esc(host)}"></label>
      <div class="ftp-row">
        <label>端口<input id="ftpPort" value="${esc(port)}"></label>
        <label>用户名<input id="ftpUser" value="${esc(user)}"></label>
      </div>
      <label>密码<input id="ftpPass" type="password" placeholder="匿名访问可留空" value="${esc(password)}"></label>
      <label class="ftp-check"><input id="ftpSecure" type="checkbox"> 使用 FTPS（TLS 加密）</label>
    </div>`,
    okText: '连接',
    hint: '连接后可在 FTP 目录中浏览、下载到本地，或从本地上传文件（支持复制/粘贴）。',
    onOk: async () => {
      const opts = {
        host: $('#ftpHost').value.trim(),
        port: $('#ftpPort').value.trim() || '21',
        user: $('#ftpUser').value.trim() || 'anonymous',
        password: $('#ftpPass').value,
        secure: $('#ftpSecure').checked,
      };
      if (!opts.host) { toast('请输入服务器地址', true); return false; }
      toast('正在连接 FTP 服务器…');
      const res = await API.ftpConnect(opts);
      if (!res.ok) { toast(res.error, true); return false; }
      toast(`已连接到 ${opts.host}`);
      let root = res.root;
      if (startPath && startPath !== '/') root = `ftp://${res.sessionId}@${res.host}${startPath}`;
      newTab(root);
      return true;
    }
  });
}

/* ============================================================
   Network
   ============================================================ */
function showConnectDialog(prefill = '') {
  modal({
    title: '连接到网络服务器',
    body: '输入服务器地址，例如 smb://192.168.1.10 或 afp://nas.local',
    input: true,
    inputValue: prefill || 'smb://',
    okText: '连接',
    hint: '支持 SMB、AFP、NFS 协议，连接时会打开 macOS 的登录对话框。',
    onOk: async (val) => {
      const res = await API.netConnect(val);
      if (!res.ok) { toast(res.error, true); return false; }
      toast('已发起连接，请在访达中完成登录');
      setTimeout(() => { if (active()?.path === '__NETWORK__') renderNetwork(); }, 2500);
      return true;
    }
  });
}

API.onScanProgress((p) => {
  const btn = $('#netScanBtn');
  if (btn) btn.textContent = `扫描中 ${p.done}/${p.total}（发现 ${p.found}）`;
});

function renderHostTable(hosts, label) {
  const hostsEl = $('#netHosts');
  if (!hostsEl) return;
  $('#netHostsCount').textContent = `${hosts.length} 台设备${label ? ` · ${label}` : ''}`;
  hostsEl.innerHTML = hosts.length
    ? `<div class="net-table"><div class="net-table-head"><span>IP 地址</span><span>MAC 地址</span><span>状态</span><span>操作</span></div>
       ${hosts.map(h => `<div class="net-table-row"><span class="nt-name">${esc(h.ip)}</span><span class="nt-mac">${esc(h.mac || '—')}</span><span class="nt-sub">${esc(h.name || '已发现')}</span><span><button class="net-link" data-ip="${esc(h.ip)}">连接共享</button></span></div>`).join('')}</div>`
    : `<div class="net-empty">ARP 缓存中没有设备，点击「扫描局域网」主动发现。</div>`;
  $$('.net-link', hostsEl).forEach(b => b.onclick = () => showConnectDialog(`smb://${b.dataset.ip}`));
}

async function renderNetwork() {
  const body = $('#contentBody');
  $('#contentTitle').textContent = '网络';
  body.innerHTML = `
    <div class="net-toolbar">
      <button class="net-action primary" id="netConnectBtn">＋ 连接到服务器…</button>
      <button class="net-action" id="netFtpBtn">${iconSVG('ftp', 15)} 连接到 FTP…</button>
      <button class="net-action" id="netScanBtn">⟳ 扫描局域网</button>
      <span class="net-hint">发现同一网络中的设备与共享文件夹</span>
    </div>
    <div class="net-section-title">网络位置 <span class="net-sub" id="netSharesCount">加载中…</span></div>
    <div id="netShares"></div>
    <div class="net-section-title">此网络上的设备 <span class="net-sub" id="netHostsCount">加载中…</span></div>
    <div id="netHosts"></div>
    <div class="net-section-title">网络连接 <span class="net-sub" id="netIfCount">加载中…</span></div>
    <div id="netIfaces"></div>
  `;
  $('#netConnectBtn').onclick = () => showConnectDialog();
  if ($('#netFtpBtn')) $('#netFtpBtn').onclick = () => showFtpConnectDialog();
  $('#netScanBtn').onclick = async () => {
    const btn = $('#netScanBtn');
    btn.disabled = true;
    const res = await API.netScan();
    btn.disabled = false;
    btn.textContent = '⟳ 扫描局域网';
    if (!res.ok) { toast(res.error, true); return; }
    toast(`扫描完成，发现 ${res.hosts.length} 台设备`);
    renderHostTable(res.hosts || [], `扫描 ${res.subnet}`);
  };
  updateStatus(0);

  // Mounted network shares
  const sharesRes = await API.netShares();
  if (active()?.path !== '__NETWORK__') return;
  const shares = sharesRes.shares || [];
  $('#netSharesCount').textContent = `${shares.length} 个已连接`;
  $('#netShares').innerHTML = shares.length
    ? `<div class="net-share-grid">${shares.map((s, i) => `
        <div class="net-share-card" data-index="${i}">
          <span class="net-share-ico">${iconSVG('drive', 30)}</span>
          <span class="net-share-meta"><span class="ns-name">${esc(s.name)}</span><span class="ns-sub">${esc(s.server)} · ${esc(s.type)}</span><span class="ns-path">${esc(s.local)}</span></span>
          <button class="net-eject" data-path="${esc(s.local)}" title="断开连接">⏏</button>
        </div>`).join('')}</div>`
    : `<div class="net-empty">未连接网络共享。点击「连接到服务器」添加。</div>`;
  $$('.net-share-card', body).forEach(c => c.onclick = (e) => {
    if (e.target.closest('.net-eject')) return;
    navigateTo(shares[Number(c.dataset.index)].local);
  });
  $$('.net-eject', body).forEach(b => b.onclick = async (e) => {
    e.stopPropagation();
    const p = b.dataset.path;
    modal({
      title: '断开网络共享', body: `确定要断开「${esc(p)}」吗？`, okText: '断开',
      onOk: async () => {
        const res = await API.netDisconnect(p);
        if (!res.ok) { toast(res.error, true); return false; }
        toast('已断开网络共享');
        renderNetwork();
        return true;
      }
    });
  });

  // Hosts discovered from the ARP cache
  const hostsRes = await API.netHosts();
  if (active()?.path !== '__NETWORK__') return;
  renderHostTable(hostsRes.hosts || [], '');

  // Local network interfaces
  const ifRes = await API.netInterfaces();
  if (active()?.path !== '__NETWORK__') return;
  const ifs = ifRes.interfaces || [];
  $('#netIfCount').textContent = `${ifs.length} 个连接`;
  $('#netIfaces').innerHTML = ifs.length
    ? `<div class="net-table"><div class="net-table-head"><span>连接</span><span>IP 地址</span><span>子网掩码</span><span>MAC 地址</span></div>
       ${ifs.map(i => `<div class="net-table-row"><span class="nt-name">${esc(i.name)}</span><span>${esc(i.address)}</span><span class="nt-sub">${esc(i.netmask)}</span><span class="nt-mac">${esc(i.mac)}</span></div>`).join('')}</div>`
    : `<div class="net-empty">未找到已启用的网络连接。</div>`;
}

/* ============================================================
   Preview pane
   ============================================================ */
async function updatePreview() {
  if (!state.previewShown) return;
  const sel = [...active().selected];
  const body = $('#previewBody');
  if (sel.length !== 1) { body.innerHTML = '<div class="preview-empty">选择单个文件以预览</div>'; return; }
  const p = sel[0];
  const it = active().items.find(x => x.path === p);
  const name = it?.name || p.split('/').pop();
  const info = await API.getStat(p);
  let head = `<div class="pv-info"><div class="pv-row"><span class="pv-key">名称</span><span>${esc(name)}</span></div>
    <div class="pv-row"><span class="pv-key">路径</span><span>${esc(p)}</span></div>
    <div class="pv-row"><span class="pv-key">修改日期</span><span>${formatDate(info.mtime)}</span></div>
    <div class="pv-row"><span class="pv-key">大小</span><span>${formatSize(info.size)}</span></div></div>`;
  if (/\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(name)) {
    body.innerHTML = `<img src="${'file://' + encodeURI(p)}" onerror="this.replaceWith(document.createTextNode('无法预览图片'))" /><div style="height:12px"></div>${head}`;
  } else if (/\.(txt|md|json|js|ts|css|html|py|log|csv|xml)$/i.test(name)) {
    const res = await API.readFile(p, 20000);
    body.innerHTML = `<div class="pv-text">${esc(res.ok ? res.content : '无法读取文件')}</div><div style="height:12px"></div>${head}`;
  } else {
    body.innerHTML = `<div style="width:72px;height:72px;margin:20px auto">${iconFor(it || {name}, 72)}</div>${head}`;
  }
}
$('#closePreview').onclick = () => { state.previewShown = false; $('#previewPane').classList.add('hidden'); };

/* ============================================================
   Context menus
   ============================================================ */
function menuHTML(items) {
  return items.map(m => {
    if (m.sep) return '<div class="menu-sep"></div>';
    const cls = ['menu-item', m.disabled ? 'disabled' : '', m.sub ? 'has-sub' : ''].filter(Boolean).join(' ');
    return `<div class="${cls}" data-action="${m.action || ''}" ${m.data ? `data-val="${esc(m.data)}"` : ''}>
      <span class="mi-ico">${m.icon || ''}</span><span>${m.label}</span>
      ${m.shortcut ? `<span class="mi-shortcut">${m.shortcut}</span>` : ''}
    </div>`;
  }).join('');
}
function placeMenu(menu, x, y) {
  menu.classList.remove('hidden');
  const r = menu.getBoundingClientRect();
  const nx = Math.min(x, window.innerWidth - r.width - 6);
  const ny = Math.min(y, window.innerHeight - r.height - 6);
  menu.style.left = Math.max(2, nx) + 'px';
  menu.style.top = Math.max(2, ny) + 'px';
}
function bindMenu(menu, handlers, after) {
  $$('.menu-item', menu).forEach(el => el.onclick = () => {
    menu.classList.add('hidden');
    const h = handlers[el.dataset.action];
    if (h) h(el.dataset.val);
    if (after) after();
  });
}
let submenuEl = null;
function hideSubmenu() { if (submenuEl) { submenuEl.remove(); submenuEl = null; } }
function openSubmenu(anchorEl, items, handlers) {
  hideSubmenu();
  const sub = document.createElement('div');
  sub.className = 'submenu';
  sub.innerHTML = menuHTML(items);
  document.body.appendChild(sub);
  const r = anchorEl.getBoundingClientRect();
  sub.style.left = Math.min(r.right + 2, window.innerWidth - sub.offsetWidth - 6) + 'px';
  sub.style.top = Math.max(2, Math.min(r.top - 5, window.innerHeight - sub.offsetHeight - 6)) + 'px';
  sub.classList.add('open');
  submenuEl = sub;
  bindMenu(sub, handlers, hideSubmenu);
}
document.addEventListener('click', () => {
  $('#contextMenu').classList.add('hidden');
  $('#dropdown').classList.add('hidden');
  hideSubmenu();
});

// The single selected item object (or null)
function selectedItem() {
  const p = [...active().selected][0];
  return p ? active().items.find(i => i.path === p) || { path: p, name: p.split('/').pop(), isDir: false } : null;
}

function showItemContextMenu(x, y) {
  const count = active().selected.size;
  const it = selectedItem();
  const single = count === 1;
  const isDir = it?.isDir;
  const onFtp = it ? isFtpPath(it.path) : false;
  const menu = $('#contextMenu');
  menu.innerHTML = menuHTML([
    { action: 'open', label: onFtp ? (isDir ? '打开' : '下载并打开') : '打开', icon: iconSVG('folder', 16), shortcut: 'Enter' },
    ...(single ? [
      { action: 'openNewTab', label: isDir ? '在新标签页中打开' : (onFtp ? '下载到电脑…' : '用其他应用打开…'), icon: isDir ? iconSVG('folder', 16) : '' },
      { action: 'openTerminal', label: '在终端中打开', icon: '', disabled: !isDir || onFtp },
    ] : []),
    { sep: true },
    { action: 'cut', label: '剪切', shortcut: '⌘X' },
    { action: 'copy', label: '复制', shortcut: '⌘C' },
    { action: 'copyPath', label: '复制为路径名', shortcut: '⌥⌘C' },
    { action: 'paste', label: '粘贴到此处', shortcut: '⌘V', disabled: !state.clipboard },
    { sep: true },
    { action: 'rename', label: '重命名', shortcut: 'F2', disabled: !single },
    { action: 'delete', label: '删除', shortcut: 'Delete' },
    { sep: true },
    { action: 'pin', label: state.quickPins.includes(it?.path) ? '从快速访问取消固定' : '固定到快速访问', disabled: !single || onFtp },
    { action: 'compress', label: '压缩为 ZIP', disabled: onFtp },
    { sep: true },
    { action: 'reveal', label: '在访达中显示', disabled: !single || onFtp },
    { action: 'properties', label: '属性', disabled: !single },
  ]);
  placeMenu(menu, x, y);
  bindMenu(menu, {
    open: () => { const p = [...active().selected][0]; if (p) openItem(p); },
    openNewTab: async () => {
      const p = [...active().selected][0];
      const o = active().items.find(i => i.path === p);
      if (o?.isDir) newTab(p);
      else if (isFtpPath(p)) downloadFtpTo(p);
      else showOpenWith(p);
    },
    openTerminal: () => { if (it?.path) API.openTerminal(it.path); },
    cut: () => setClipboard('cut'),
    copy: () => setClipboard('copy'),
    copyPath: () => copyPathsToClipboard([...active().selected]),
    paste: () => pasteInto(active().path),
    rename: () => startRename(),
    delete: () => deleteSelected(),
    pin: () => toggleQuickPin(it?.path),
    compress: () => compressSelected([...active().selected]),
    reveal: () => API.revealInFinder([...active().selected][0]),
    properties: () => showProperties([...active().selected][0]),
  });
}

async function showOpenWith(p) {
  const res = await API.listApps();
  const apps = res.ok ? res.apps : [];
  modal({
    title: '打开方式',
    body: `<div>选择要用哪个应用打开 <strong>${esc(p.split('/').pop())}</strong>：</div>
      <div class="app-grid" id="appGrid">${apps.map(a => `<button class="app-btn" data-app="${esc(a)}">${esc(a)}</button>`).join('')}</div>`,
    cancelText: '取消', okText: '系统默认',
    onOk: async () => { const r = await API.openWith(p, ''); if (!r.ok) toast(r.error, true); return true; }
  });
  $$('#appGrid .app-btn').forEach(b => b.onclick = async () => {
    const r = await API.openWith(p, b.dataset.app);
    closeModal();
    if (!r.ok) toast(r.error, true); else toast(`已用 ${b.dataset.app} 打开`);
  });
}

function copyPathsToClipboard(paths) {
  if (!paths.length) return;
  API.copyToClipboard(paths.join('\n'));
  toast(paths.length === 1 ? '已复制路径' : `已复制 ${paths.length} 个路径`);
}

function toggleQuickPin(p) {
  if (!p) return;
  const idx = state.quickPins.indexOf(p);
  if (idx >= 0) { state.quickPins.splice(idx, 1); toast('已从快速访问取消固定'); }
  else { state.quickPins.push(p); toast('已固定到快速访问'); }
  saveQuickPins();
  if (active()?.path === state.home) renderHome();
}

async function compressSelected(paths) {
  if (!paths.length) return;
  const parent = paths[0].split('/').slice(0, -1).join('/') || '/';
  const suggested = paths.length === 1 ? (paths[0].split('/').pop() + '.zip') : '压缩文件.zip';
  modal({
    title: '压缩为 ZIP',
    body: `将 ${paths.length} 个项目压缩到 <strong>${esc(parent)}</strong>`,
    input: true, inputValue: suggested, okText: '压缩',
    onOk: async (name) => {
      if (!name || !name.trim()) return false;
      let dest = name.trim();
      if (!/\.zip$/i.test(dest)) dest += '.zip';
      const destZip = dest.startsWith('/') ? dest : pathJoin(parent, dest);
      toast('正在压缩…');
      const res = await API.compress(paths, destZip);
      if (!res.ok) { toast(res.error || '压缩失败', true); return false; }
      toast('压缩完成：' + dest.split('/').pop());
      refresh();
      return true;
    }
  });
}
function pathJoin(dir, name) { return dir === '/' ? '/' + name : dir + '/' + name; }
function showBackgroundContextMenu(x, y) {
  const onFtp = isFtpPath(active().path);
  const menu = $('#contextMenu');
  menu.innerHTML = menuHTML([
    { action: 'newFolder', label: '新建文件夹', icon: iconSVG('folder', 16), shortcut: '⌘⇧N' },
    { action: 'newFile', label: '新建文本文档', icon: iconSVG('txt', 16), disabled: onFtp },
    { sep: true },
    { action: 'paste', label: '粘贴', shortcut: '⌘V', disabled: !state.clipboard },
    { action: 'pastePath', label: '粘贴为路径' },
    { sep: true },
    { action: 'openTerminal', label: '在终端中打开', disabled: onFtp },
    { action: 'copyPath', label: '复制文件夹路径' },
    { sep: true },
    { action: 'selectAll', label: '全选', shortcut: '⌘A' },
    { action: 'refresh', label: '刷新', shortcut: 'F5' },
    { sep: true },
    { action: 'properties', label: '属性' },
  ]);
  placeMenu(menu, x, y);
  bindMenu(menu, {
    newFolder: () => createNew('folder'),
    newFile: () => createNew('file'),
    paste: () => pasteInto(active().path),
    pastePath: async () => {
      const r = await new Promise(res => navigator.clipboard?.readText?.().then(t => res(t)).catch(() => res('')) || res(''));
      if (!r) { toast('剪贴板中没有路径', true); return; }
      toast(`路径：${r.split('\n')[0]}`);
    },
    openTerminal: () => { if (!isFtpPath(active().path)) API.openTerminal(active().path); },
    copyPath: () => copyPathsToClipboard([active().path]),
    selectAll: () => { active().items.forEach(i => active().selected.add(i.path)); updateSelectionUI(); updateStatus(); },
    refresh,
    properties: () => showFolderProperties(),
  });
}
function showQuickContextMenu(x, y, p) {
  const menu = $('#contextMenu');
  menu.innerHTML = menuHTML([
    { action: 'open', label: '打开' },
    { action: 'openTerminal', label: '在终端中打开' },
    { action: 'copyPath', label: '复制为路径名' },
    { sep: true },
    { action: 'pin', label: state.quickPins.includes(p) ? '从快速访问取消固定' : '固定到快速访问' },
    { action: 'reveal', label: '在访达中显示' },
  ]);
  placeMenu(menu, x, y);
  bindMenu(menu, {
    open: () => navigateTo(p),
    openTerminal: () => API.openTerminal(p),
    copyPath: () => copyPathsToClipboard([p]),
    pin: () => toggleQuickPin(p),
    reveal: () => API.revealInFinder(p),
  });
}

/* ============================================================
   File operations
   ============================================================ */
function setClipboard(mode) {
  const sources = [...active().selected];
  if (!sources.length) return;
  state.clipboard = { mode, sources };
  updateSelectionUI();
  toast(`${mode === 'cut' ? '已剪切' : '已复制'} ${sources.length} 个项目`);
}
function updateTransferUI(p) {
  const sz = (n) => (n && n > 0) ? formatSize(n) : '0 B';
  const pct = p.totalBytes > 0 ? Math.min(100, (p.bytes / p.totalBytes) * 100) : 0;
  $('#transferFill').style.width = pct.toFixed(1) + '%';
  $('#transferCurrent').textContent = p.currentFile || '正在准备…';
  $('#transferFiles').textContent = `${p.files} / ${p.totalFiles} 个项目`;
  $('#transferBytes').textContent = `${sz(p.bytes)} / ${sz(p.totalBytes)}`;
  $('#transferSpeed').textContent = `速度：${sz(p.speed)}/秒`;
  const remain = Math.max(0, p.totalBytes - p.bytes);
  $('#transferEta').textContent = `剩余时间：${formatEta(remain / Math.max(1, p.speed))}`;
}

API.onProgress((p) => {
  if (!currentJob || p.jobId !== currentJob.id) return;
  updateTransferUI(p);
});

function beginTransferUI(mode) {
  $('#transferTitle').textContent = mode === 'cut' ? '正在移动' : '正在复制';
  $('#transferIcon').innerHTML = iconSVG('folder', 30);
  $('#transferCancel').disabled = false;
  $('#transferCancel').textContent = '取消';
  updateTransferUI({ bytes: 0, totalBytes: 0, files: 0, totalFiles: 0, speed: 0, currentFile: '正在准备…' });
  $('#transferBackdrop').classList.remove('hidden');
}
function endTransferUI() {
  $('#transferBackdrop').classList.add('hidden');
  currentJob = null;
}

async function pasteInto(destDir) {
  if (!state.clipboard) return;
  const { mode, sources } = state.clipboard;
  const anyFtpSrc = sources.some(isFtpPath);
  const destFtp = isFtpPath(destDir);
  const job = await API.newJob();
  currentJob = { id: job.jobId, cancelled: false };
  beginTransferUI(mode);

  let res;
  if (!anyFtpSrc && !destFtp) {
    // local -> local
    res = mode === 'cut'
      ? await API.moveItems(sources, destDir, currentJob.id)
      : await API.copyItems(sources, destDir, currentJob.id);
  } else if (anyFtpSrc && !destFtp) {
    // FTP -> local (download). Cut also downloads (FTP server-side move across dirs is separate).
    const sid = ftpParts(sources[0]).sid;
    const remotePaths = sources.map(s => ftpParts(s).remote);
    res = await API.ftpDownload(sid, remotePaths, destDir, currentJob.id);
    if (res.ok && mode === 'cut') await API.ftpDelete(sources);
  } else if (!anyFtpSrc && destFtp) {
    // local -> FTP (upload)
    const sid = ftpParts(destDir).sid;
    const remoteDir = ftpParts(destDir).remote;
    res = await API.ftpUpload(sid, sources, remoteDir, currentJob.id);
    if (res.ok && mode === 'cut') await API.trashItems(sources);
  } else {
    // FTP -> FTP (same or different session): download to a temp dir, then upload
    toast('正在通过临时目录在 FTP 间传输…');
    const tmp = `${state.home}/Downloads/__ftp_transfer_${Date.now()}`;
    const srcSid = ftpParts(sources[0]).sid;
    const srcRemote = sources.map(s => ftpParts(s).remote);
    res = await API.ftpDownload(srcSid, srcRemote, tmp, currentJob.id);
    if (res.ok) {
      const dst = ftpParts(destDir);
      const r2 = await API.ftpUpload(dst.sid, res.paths, dst.remote, currentJob.id);
      if (!r2.ok) res = r2;
      if (res.ok && mode === 'cut') await API.ftpDelete(sources);
      await API.trashItems([tmp]).catch(() => {});
    }
  }

  endTransferUI();
  if (!res.ok) {
    if (res.cancelled) { toast('已取消操作'); refresh(); }
    else toast(res.error || '操作失败', true);
    return;
  }
  if (mode === 'cut') state.clipboard = null;
  updateSelectionUI();
  toast(`${mode === 'cut' ? '移动' : '复制'}完成`);
  refresh();
}

$('#transferCancel').onclick = async () => {
  if (!currentJob) return;
  currentJob.cancelled = true;
  $('#transferCancel').disabled = true;
  $('#transferCancel').textContent = '正在取消…';
  $('#transferCurrent').textContent = '正在取消操作…';
  await API.cancelJob(currentJob.id);
};

function createNew(type) {
  modal({
    title: type === 'folder' ? '新建文件夹' : '新建文本文档',
    body: type === 'folder' ? '输入文件夹名称：' : '输入文件名称：',
    input: true, inputValue: type === 'folder' ? '新建文件夹' : '新建文本文档.txt',
    okText: '创建',
    onOk: async (name) => {
      if (!name || !name.trim()) return false;
      const cur = active().path;
      let res;
      if (isFtpPath(cur)) {
        if (type !== 'folder') { toast('FTP 服务器仅支持新建文件夹', true); return false; }
        res = await API.ftpMkdir(cur, name.trim());
      } else {
        res = type === 'folder'
          ? await API.mkdir(cur, name.trim())
          : await API.createFile(cur, name.trim());
      }
      if (!res.ok) { toast(res.error, true); return false; }
      refresh();
      return true;
    }
  });
}
function startRename() {
  const sel = [...active().selected];
  if (sel.length !== 1) return;
  const p = sel[0];
  active().renaming = p;
  const row = $(`#contentBody [data-path="${CSS.escape(p)}"]`);
  if (!row) return;
  const labelEl = row.classList.contains('grid-item') ? row.querySelector('.grid-label') : (row.querySelector('.cell.name span:last-child') || row.querySelector('span:last-child') || row);
  const old = labelEl.textContent;
  labelEl.innerHTML = `<input class="rename-input" value="${esc(old)}" />`;
  const inp = labelEl.querySelector('input');
  inp.focus(); inp.select();
  const done = async (save) => {
    active().renaming = null;
    if (save && inp.value.trim() && inp.value.trim() !== old) {
      const res = isFtpPath(p)
        ? await API.ftpRename(p, inp.value.trim())
        : await API.rename(p, inp.value.trim());
      if (!res.ok) toast(res.error, true);
      refresh();
    } else renderContent();
  };
  inp.onkeydown = (e) => {
    if (e.key === 'Enter') { e.preventDefault(); done(true); }
    else if (e.key === 'Escape') { e.preventDefault(); done(false); }
  };
  inp.onblur = () => { if (active().renaming) done(true); };
}
async function deleteSelected() {
  const paths = [...active().selected];
  if (!paths.length) return;
  const ftp = paths.some(isFtpPath);
  modal({
    title: '删除项目',
    body: ftp
      ? `确定要从 FTP 服务器永久删除 ${paths.length} 个项目吗？此操作不可撤销。`
      : `确定要将 ${paths.length} 个项目移动到废纸篓吗？`,
    okText: '删除',
    onOk: async () => {
      const res = ftp ? await API.ftpDelete(paths) : await API.trashItems(paths);
      if (!res.ok) { toast(res.error, true); return false; }
      toast(ftp ? `已删除 ${paths.length} 个远程项目` : `已将 ${paths.length} 个项目移到废纸篓`);
      refresh();
      return true;
    }
  });
}
async function showProperties(p) {
  if (!p) return;
  const it = active().items.find(x => x.path === p);
  const onFtp = isFtpPath(p);
  const stat = onFtp ? { size: it?.size || 0, mtime: it?.mtime || 0 } : await API.getStat(p);
  const name = it?.name || (onFtp ? ftpParts(p).remote.split('/').pop() : p.split('/').pop());
  const loc = onFtp ? `FTP · ${ftpParts(p).host}${ftpParts(p).remote.slice(0, ftpParts(p).remote.lastIndexOf('/')) || ''}` : p.split('/').slice(0, -1).join('/');
  modal({
    title: '属性',
    body: `<div style="display:flex;gap:14px;align-items:center"><div style="width:48px;height:48px">${iconFor(it || {name}, 48)}</div><div><strong>${esc(name)}</strong><br><span style="font-size:11px">${it?.kind || '文件'}</span></div></div>
      <div style="margin-top:14px;line-height:1.9">
      <div>位置：${esc(loc)}</div>
      <div>大小：${formatSize(stat?.size)}</div>
      <div>修改日期：${formatDate(stat?.mtime)}</div>
      <div>类型：${esc(it?.kind || '文件')}</div></div>`,
    cancelText: '关闭', okText: '确定', onOk: () => {}
  });
}
async function showFolderProperties() {
  const p = active().path;
  const onFtp = isFtpPath(p);
  const fp = onFtp ? ftpParts(p) : null;
  const label = onFtp ? (fp.remote.split('/').filter(Boolean).pop() || fp.host) : (p.split('/').pop() || p);
  const loc = onFtp ? `FTP · ${fp.host}${fp.remote.slice(0, fp.remote.lastIndexOf('/')) || ''}` : p.split('/').slice(0, -1).join('/');
  modal({
    title: '文件夹属性',
    body: `<div><strong>${esc(label)}</strong></div><div style="margin-top:12px">位置：${esc(loc)}<br><br>此文件夹包含 ${active().items.length} 个项目。</div>`,
    cancelText: '关闭', okText: '确定', onOk: () => {}
  });
}

/* ============================================================
   Command bar & dropdowns
   ============================================================ */
$('#newBtn').onclick = (e) => {
  const menu = $('#dropdown');
  const r = e.currentTarget.getBoundingClientRect();
  menu.innerHTML = menuHTML([
    { action: 'newFolder', label: '文件夹', icon: iconSVG('folder', 16) },
    { action: 'newFile', label: '文本文档', icon: iconSVG('txt', 16) },
    { sep: true },
    { action: 'pickFolder', label: '从位置新建…' },
  ]);
  placeMenu(menu, r.left, r.bottom + 2);
  bindMenu(menu, {
    newFolder: () => createNew('folder'),
    newFile: () => createNew('file'),
    pickFolder: async () => { const res = await API.pickFolder(); if (res.ok) navigateTo(res.path); },
  });
  e.stopPropagation();
};

$('#editGroup').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-cmd]');
  if (!btn) return;
  const cmd = btn.dataset.cmd;
  if (cmd === 'cut') setClipboard('cut');
  else if (cmd === 'copy') setClipboard('copy');
  else if (cmd === 'paste') pasteInto(active().path);
  else if (cmd === 'rename') startRename();
  else if (cmd === 'delete') deleteSelected();
});

$('#viewGroup').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-cmd]');
  if (!btn) return;
  const menu = $('#dropdown');
  const r = btn.getBoundingClientRect();
  if (btn.dataset.cmd === 'view') {
    const opts = [
      { key: 'details', label: '详细信息', ico: '☰' },
      { key: 'grid', label: '大图标', ico: '▦' },
      { key: 'list', label: '列表', ico: '☷' },
      { key: 'tiles', label: '平铺', ico: '▤' },
      { key: 'gallery', label: '图库', ico: '🖼' },
    ];
    menu.innerHTML = opts.map(o => `<div class="menu-item" data-action="setview" data-val="${o.key}"><span class="mi-ico">${o.ico}</span><span>${o.label}</span>${state.view === o.key ? '<span class="mi-shortcut">✓</span>' : ''}</div>`).join('');
    placeMenu(menu, r.left, r.bottom + 2);
    bindMenu(menu, { setview: (key) => {
      if (key === 'gallery') setGallery();
      else { state.view = key; renderContent(); }
    }});
  } else {
    const opts = [
      { key: 'name', label: '名称' }, { key: 'mtime', label: '修改日期' },
      { key: 'kind', label: '类型' }, { key: 'size', label: '大小' },
    ];
    menu.innerHTML = `<div class="menu-item" data-action="sortdir"><span class="mi-ico">↕</span><span>${state.sort.dir === 'asc' ? '升序' : '降序'}</span></div><div class="menu-sep"></div>` +
      opts.map(o => `<div class="menu-item" data-action="setSort" data-val="${o.key}"><span class="mi-ico">${state.sort.key === o.key ? '✓' : ''}</span><span>${o.label}</span></div>`).join('');
    placeMenu(menu, r.left, r.bottom + 2);
    bindMenu(menu, {
      sortdir: () => { state.sort.dir = state.sort.dir === 'asc' ? 'desc' : 'asc'; renderContent(); },
      setSort: (k) => { state.sort.key = k; renderContent(); },
    });
  }
  e.stopPropagation();
});

$('#toggleNavBtn').onclick = () => {
  state.navCollapsed = !state.navCollapsed;
  $('#navpane').classList.toggle('collapsed', state.navCollapsed);
};
$('#viewStatusBtn').onclick = (e) => {
  const btn = $('#viewStatusBtn');
  const views = ['details','grid','list','tiles'];
  const idx = views.indexOf(state.view);
  state.view = views[(idx + 1) % views.length];
  if (state.view === 'gallery') state.view = 'details';
  renderContent();
};

/* ============================================================
   Navigation pane
   ============================================================ */
async function initNav() {
  const home = await API.getHome();
  state.home = home.path;
  // Resolve real standard-folder names (Videos->Movies on macOS, localized names, etc.)
  try { const r = await API.getHomeDirs(); if (r.ok) state.homeDirs = r.dirs; } catch (_) {}
  $$('[data-path^="__HOME__"]').forEach(b => {
    let p = b.dataset.path.replace('__HOME__', state.home);
    // Map the standard folders to their real resolved paths
    const key = { Desktop: 'desktop', Documents: 'documents', Downloads: 'downloads', Pictures: 'pictures', Music: 'music', Videos: 'videos', Movies: 'videos' }[p.slice(state.home.length + 1)];
    if (key && state.homeDirs?.[key]) p = state.homeDirs[key];
    b.dataset.path = p;
  });
  await renderVolumes();
  bindNavItems();
  newTab(state.home);
}

async function renderVolumes() {
  const vols = await API.getVolumes();
  const drives = $('#navDrives');
  const list = vols.volumes || vols.paths?.map(p => ({ path: p, label: p === '/' ? 'Macintosh HD' : (p.split('/').pop() || p), isExternal: p !== '/' })) || [];
  drives.innerHTML = list.map(v => {
    const label = v.label || v.name || (v.path.split('/').pop() || v.path);
    const size = v.size ? ` · ${formatSize(v.size)}` : '';
    const free = v.free ? ` · 可用 ${formatSize(v.free)}` : '';
    const title = `${v.path}${size}${free}`;
    return `<button class="nav-item" data-path="${esc(v.path)}" title="${esc(title)}"><span class="nav-ico">${iconSVG(v.isExternal ? 'usb' : 'drive', 18)}</span>${esc(label)}${v.isExternal ? `<span class="nav-eject" data-eject="${esc(v.path)}" title="推出">⏏</span>` : ''}</button>`;
  }).join('');
  $$('.nav-eject', drives).forEach(b => b.onclick = async (e) => {
    e.stopPropagation();
    toast('正在推出设备…');
    const r = await API.netDisconnect(b.dataset.eject);
    if (!r.ok) toast(r.error || '推出失败，设备可能正在使用中', true);
    else { toast('已推出'); await renderVolumes(); bindNavItems(); }
  });
  // Rebind only drive items; other nav items keep their handlers.
  $$('.nav-item[data-path]', drives).forEach(b => b.onclick = () => navigateTo(b.dataset.path));
  updateNavSelection();
}

// External drives can be attached/detached at any time; refresh the pane live.
API.onVolumesChanged(() => { if ($('#navDrives')) renderVolumes(); });
function bindNavItems() {
  $$('.nav-item[data-path]').forEach(b => b.onclick = () => navigateTo(b.dataset.path));
  $$('.nav-item[data-nav]').forEach(b => b.onclick = () => {
    const n = b.dataset.nav;
    if (n === 'home') navigateTo(state.home);
    else if (n === 'gallery') setGallery();
    else if (n === 'quick') navigateTo(state.home);
    else if (n === 'network') navigateTo('__NETWORK__');
  });
}
function updateNavSelection() {
  const p = active()?.path;
  $$('.nav-item').forEach(b => {
    b.classList.toggle('active', b.dataset.path === p
      || (p === state.home && b.dataset.nav === 'home')
      || (p === '__NETWORK__' && b.dataset.nav === 'network'));
  });
}

/* ============================================================
   Keyboard shortcuts
   ============================================================ */
document.addEventListener('keydown', (e) => {
  const typing = ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName);
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === 't') { e.preventDefault(); newTab(state.home); }
  else if (mod && e.key.toLowerCase() === 'w') { e.preventDefault(); closeTab(state.activeTab); }
  else if (mod && e.altKey && e.key.toLowerCase() === 'c' && !typing) { e.preventDefault(); copyPathsToClipboard([...active().selected]); }
  else if (mod && e.key.toLowerCase() === 'c' && !typing) { e.preventDefault(); setClipboard('copy'); }
  else if (mod && e.key.toLowerCase() === 'x' && !typing) { e.preventDefault(); setClipboard('cut'); }
  else if (mod && e.key.toLowerCase() === 'v' && !typing) { e.preventDefault(); pasteInto(active().path); }
  else if (mod && e.key.toLowerCase() === 'a' && !typing) { e.preventDefault(); active().items.forEach(i => active().selected.add(i.path)); updateSelectionUI(); updateStatus(); }
  else if (mod && e.key.toLowerCase() === 'f') { e.preventDefault(); $('#searchInput').focus(); }
  else if (mod && e.shiftKey && e.key.toLowerCase() === 'n') { e.preventDefault(); createNew('folder'); }
  else if (e.key === 'F2') { e.preventDefault(); startRename(); }
  else if (e.key === 'F5') { e.preventDefault(); refresh(); }
  else if (e.key === 'Delete' || (mod && e.key === 'Backspace')) { e.preventDefault(); deleteSelected(); }
  else if (e.key === 'Enter' && !typing) {
    const sel = [...active().selected];
    if (sel.length === 1) openItem(sel[0]);
  } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (typing) return;
    e.preventDefault();
    const arr = sortedItems(active().items || []);
    if (!arr.length) return;
    const sel = [...active().selected];
    let idx = sel.length ? arr.findIndex(x => x.path === sel[sel.length - 1]) : -1;
    idx = e.key === 'ArrowDown' ? Math.min(arr.length - 1, idx + 1) : Math.max(0, idx - 1);
    active().selected.clear(); active().selected.add(arr[idx].path); active().anchor = arr[idx].path;
    updateSelectionUI(); updateStatus(); updatePreview();
    const row = $(`#contentBody [data-path="${CSS.escape(arr[idx].path)}"]`);
    row?.scrollIntoView({ block: 'nearest' });
  } else if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); goBack(); }
  else if (e.altKey && e.key === 'ArrowRight') { e.preventDefault(); goForward(); }
  else if (e.altKey && e.key === 'ArrowUp') { e.preventDefault(); goUp(); }
  else if (e.key === 'Escape' && !typing) { active().selected.clear(); updateSelectionUI(); updateStatus(); }
});

/* ============================================================
   Window controls
   ============================================================ */
$('#minBtn').onclick = () => API.winMinimize();
$('#maxBtn').onclick = () => API.winMaximize();
$('#fullBtn').onclick = () => API.winToggleFullscreen();
$('#closeBtn').onclick = () => API.winClose();

function setMaxIcon(maximized) {
  $('#maxBtn').title = maximized ? '还原' : '最大化';
  $('#maxBtn').querySelector('.wc-max').classList.toggle('hidden', maximized);
  $('#maxBtn').querySelector('.wc-restore').classList.toggle('hidden', !maximized);
}
API.onMaximizeChange((d) => setMaxIcon(d.maximized));

/* ============================================================
   Init
   ============================================================ */
initNav();
