const { app, BrowserWindow, ipcMain, shell, dialog, nativeImage, clipboard } = require('electron');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const { Client: FtpClient, FileType } = require('basic-ftp');

let mainWindow = null;

/* ----------------------------- FTP sessions ----------------------------- */
// sessionId -> { client, host, port, user, password, secure }
const ftpSessions = new Map();
let FTP_SEQ = 0;

/* ----------------------------- job / progress tracking ----------------------------- */
const activeJobs = new Map(); // jobId -> { id, cancelled }

function createJob() {
  const id = `job-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  activeJobs.set(id, { id, cancelled: false });
  return id;
}
function cancelJob(id) {
  const job = activeJobs.get(id);
  if (job) job.cancelled = true;
}
function ensureAlive(job) {
  if (job && job.cancelled) {
    const err = new Error('已取消');
    err.code = 'CANCELLED';
    throw err;
  }
}
function emitProgress(ctx, currentFile) {
  if (currentFile) ctx.currentFile = currentFile;
  const elapsed = Math.max(1, Date.now() - ctx.start);
  const payload = {
    jobId: ctx.job.id,
    phase: ctx.phase,
    bytes: ctx.bytes,
    totalBytes: ctx.totalBytes,
    files: ctx.files,
    totalFiles: ctx.totalFiles,
    speed: ctx.bytes / (elapsed / 1000),
    currentFile: ctx.currentFile || '',
    elapsed,
  };
  try { ctx.event.sender.send('fs:progress', payload); } catch (_) { /* window closed */ }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 720,
    minHeight: 480,
    frame: false, // we draw our own Windows-style title bar
    titleBarStyle: 'hidden',
    backgroundColor: '#f3f3f3',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'index.html'));
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    mainWindow.focus();
  });
  mainWindow.on('maximize', () => {
    try { mainWindow.webContents.send('win:maximizeChange', { maximized: true }); } catch (_) {}
  });
  mainWindow.on('unmaximize', () => {
    try { mainWindow.webContents.send('win:maximizeChange', { maximized: false }); } catch (_) {}
  });

  // Watch /Volumes so external drives (USB sticks, external disks) appear/disappear live.
  watchVolumes();

  // When the renderer requests navigation to an external http(s) link, open in browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  // On macOS apps commonly stay open, but this is a utility window; quit fully.
  app.quit();
});

/* ----------------------------- filesystem helpers ----------------------------- */

// Poll /Volumes for mount changes and notify the renderer. macOS does not emit
// reliable filesystem events for mount/unmount, so a lightweight poll is used.
let volumeWatcher = null;
let lastVolumesKey = '';
function volumesKey() {
  try { return fs.readdirSync('/Volumes').sort().join('|'); } catch (_) { return ''; }
}
function watchVolumes() {
  if (volumeWatcher) return;
  lastVolumesKey = volumesKey();
  volumeWatcher = setInterval(() => {
    const key = volumesKey();
    if (key !== lastVolumesKey) {
      lastVolumesKey = key;
      try { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('volumes:changed'); } catch (_) {}
    }
  }, 1200);
  volumeWatcher.unref && volumeWatcher.unref();
}

// Enumerate mounted volumes. Internal system volumes are hidden; external
// disks and USB sticks (which live under /Volumes) are included with metadata.
function enumerateVolumes() {
  const SYSTEM_VOLUMES = new Set(['Macintosh HD', 'Recovery', 'Preboot', 'VM', 'com.apple.TimeMachine.localsnapshots']);
  const items = [];
  try {
    const statfs = (p) => { try { const s = fs.statfsSync(p); return { size: s.blocks * s.bsize, free: s.bavail * s.bsize }; } catch (_) { return { size: 0, free: 0 }; } };
    const rootFs = statfs('/');
    items.push({ path: '/', label: 'Macintosh HD', name: 'Macintosh HD', isExternal: false, size: rootFs.size, free: rootFs.free, icon: 'drive' });
    for (const v of fs.readdirSync('/Volumes')) {
      if (v.startsWith('.')) continue;
      if (SYSTEM_VOLUMES.has(v)) continue;
      // Skip symlinks such as "Macintosh HD -> /"
      let st;
      try { st = fs.lstatSync(path.join('/Volumes', v)); } catch (_) { continue; }
      if (st.isSymbolicLink()) continue;
      const p = path.join('/Volumes', v);
      const info = statfs(p);
      items.push({ path: p, label: v, name: v, isExternal: true, size: info.size, free: info.free, icon: 'usb' });
    }
  } catch (_) { /* /Volumes unavailable */ }
  return items;
}

function kindOf(name, isDir) {
  if (isDir) return '文件夹';
  const ext = path.extname(name).toLowerCase();
  const map = {
    '.txt': '文本文档', '.md': 'Markdown 文件', '.rtf': 'RTF 格式文本',
    '.pdf': 'PDF 文件', '.doc': 'Word 文档', '.docx': 'Word 文档',
    '.xls': 'Excel 工作表', '.xlsx': 'Excel 工作表', '.csv': 'CSV 文件',
    '.ppt': 'PowerPoint 演示文稿', '.pptx': 'PowerPoint 演示文稿',
    '.png': 'PNG 图片', '.jpg': 'JPEG 图片', '.jpeg': 'JPEG 图片',
    '.gif': 'GIF 图片', '.bmp': '位图图像', '.webp': 'WebP 图片',
    '.svg': 'SVG 图像', '.ico': '图标文件', '.heic': 'HEIC 图片',
    '.mp3': 'MP3 音频', '.wav': 'WAV 音频', '.flac': 'FLAC 音频', '.m4a': '音频文件',
    '.mp4': 'MP4 视频', '.mov': 'QuickTime 视频', '.mkv': 'MKV 视频', '.avi': 'AVI 视频',
    '.zip': 'ZIP 压缩文件', '.rar': 'RAR 压缩文件', '.7z': '7-Zip 压缩文件', '.tar': 'Tar 压缩文件', '.gz': 'GZip 压缩文件',
    '.js': 'JavaScript 文件', '.ts': 'TypeScript 文件', '.json': 'JSON 文件', '.html': 'HTML 文件',
    '.css': 'CSS 文件', '.py': 'Python 文件', '.sh': 'Shell 脚本', '.swift': 'Swift 文件',
    '.app': '应用程序', '.dmg': '磁盘映像', '.pkg': '安装包', '.exe': '应用程序',
  };
  return map[ext] || (ext ? `${ext.slice(1).toUpperCase()} 文件` : '文件');
}

async function listDir(dirPath) {
  const entries = await fsp.readdir(dirPath, { withFileTypes: true });
  const out = [];
  for (const e of entries) {
    const full = path.join(dirPath, e.name);
    let stat = null;
    try { stat = await fsp.lstat(full); } catch (_) { /* ignore broken links */ }
    const isDir = e.isDirectory();
    out.push({
      name: e.name,
      path: full,
      isDir,
      isSymlink: e.isSymbolicLink(),
      size: stat ? stat.size : 0,
      mtime: stat ? stat.mtimeMs : 0,
      kind: kindOf(e.name, isDir),
    });
  }
  // folders first, then name (locale-aware)
  out.sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  });
  return out;
}

// Measure total bytes and file count of a path before starting the copy.
async function measurePath(p) {
  let stat;
  try { stat = await fsp.lstat(p); } catch (_) { return { bytes: 0, files: 0 }; }
  if (stat.isDirectory()) {
    let bytes = 0, files = 0;
    let children = [];
    try { children = await fsp.readdir(p); } catch (_) {}
    for (const c of children) {
      const m = await measurePath(path.join(p, c));
      bytes += m.bytes; files += m.files;
    }
    return { bytes, files };
  }
  return { bytes: stat.size || 0, files: 1 };
}

// Stream a single file, reporting bytes as they are written.
async function copyFileWithProgress(src, dest, ctx) {
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  await new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn, val) => { if (settled) return; settled = true; fn(val); };
    const rs = fs.createReadStream(src);
    const ws = fs.createWriteStream(dest);
    let lastEmit = 0;
    rs.on('data', (chunk) => {
      ctx.bytes += chunk.length;
      const now = Date.now();
      if (now - lastEmit > 80) { lastEmit = now; emitProgress(ctx); }
      if (ctx.job && ctx.job.cancelled) {
        const err = new Error('已取消');
        err.code = 'CANCELLED';
        finish(reject, err);
        rs.destroy();
        ws.destroy();
        fsp.unlink(dest).catch(() => {}); // discard partial file
      }
    });
    rs.on('error', (e) => finish(reject, e));
    ws.on('error', (e) => finish(reject, e));
    ws.on('finish', () => finish(resolve));
    rs.pipe(ws);
  });
  // Preserve original timestamps like Finder does.
  try {
    const s = await fsp.stat(src);
    await fsp.utimes(dest, s.atime, s.mtime);
  } catch (_) {}
}

async function copyTree(src, dest, ctx) {
  ensureAlive(ctx.job);
  const stat = await fsp.lstat(src);
  if (stat.isDirectory()) {
    await fsp.mkdir(dest, { recursive: true });
    const children = await fsp.readdir(src);
    for (const c of children) {
      await copyTree(path.join(src, c), path.join(dest, c), ctx);
    }
  } else {
    await copyFileWithProgress(src, dest, ctx);
    ctx.files += 1;
    emitProgress(ctx, path.basename(src));
  }
}

async function runTransfer(event, jobId, sources, destDir, mode) {
  const job = activeJobs.get(jobId) || { id: jobId, cancelled: false };
  activeJobs.set(jobId, job);
  const ctx = {
    event, job, phase: mode === 'cut' ? 'move' : 'copy',
    bytes: 0, totalBytes: 0, files: 0, totalFiles: 0,
    start: Date.now(), currentFile: '',
  };
  const results = [];
  try {
    // Pre-scan so we can show a meaningful total / percentage.
    const measures = [];
    for (const src of sources) {
      ensureAlive(job);
      const m = await measurePath(src);
      measures.push(m);
      ctx.totalBytes += m.bytes;
      ctx.totalFiles += m.files;
    }
    emitProgress(ctx, '正在准备…');

    for (let i = 0; i < sources.length; i++) {
      ensureAlive(job);
      const src = sources[i];
      const dest = uniqueDest(destDir, path.basename(src));
      ctx.currentFile = path.basename(src);

      if (mode === 'cut') {
        // Fast path: same-volume rename is instantaneous.
        let renamed = false;
        try { await fsp.rename(src, dest); renamed = true; } catch (e) { if (e.code !== 'EXDEV' && e.code !== 'EPERM') throw e; }
        if (renamed) {
          ctx.bytes += measures[i].bytes;
          ctx.files += measures[i].files;
          emitProgress(ctx, path.basename(src));
        } else {
          // Cross-volume: copy then delete source.
          await copyTree(src, dest, ctx);
          await fsp.rm(src, { recursive: true, force: true });
        }
      } else {
        await copyTree(src, dest, ctx);
      }
      results.push(dest);
    }
    emitProgress(ctx);
    activeJobs.delete(jobId);
    return { ok: true, paths: results, cancelled: false };
  } catch (err) {
    activeJobs.delete(jobId);
    if (err.code === 'CANCELLED') return { ok: false, cancelled: true, error: '已取消' };
    return { ok: false, error: err.message };
  }
}

function uniqueDest(destDir, name) {
  let candidate = path.join(destDir, name);
  if (!fs.existsSync(candidate)) return candidate;
  const ext = path.extname(name);
  const base = path.basename(name, ext);
  let i = 2;
  while (fs.existsSync(path.join(destDir, `${base} (${i})${ext}`))) i++;
  return path.join(destDir, `${base} (${i})${ext}`);
}

/* ----------------------------- IPC handlers ----------------------------- */

ipcMain.handle('fs:listDir', async (_e, dirPath) => {
  try { return { ok: true, items: await listDir(dirPath) }; }
  catch (err) { return { ok: false, error: err.message }; }
});

ipcMain.handle('fs:home', () => ({ ok: true, path: os.homedir() }));

// Resolve the real names of the standard user folders. On Chinese-language macOS
// these may be localized (e.g. "Videos" is actually "Movies"); returning what
// really exists prevents quick-access tiles from pointing at dead paths.
ipcMain.handle('fs:homeDirs', () => {
  const home = os.homedir();
  const defs = {
    desktop: ['Desktop', '桌面'],
    documents: ['Documents', '文档'],
    downloads: ['Downloads', '下载'],
    pictures: ['Pictures', '图片'],
    music: ['Music', '音乐'],
    videos: ['Movies', 'Videos', '影片', '视频'],
  };
  const dirs = {};
  for (const [key, candidates] of Object.entries(defs)) {
    let found = null;
    for (const c of candidates) {
      const p = path.join(home, c);
      try { if (fs.statSync(p).isDirectory()) { found = p; break; } } catch (_) {}
    }
    dirs[key] = found || path.join(home, candidates[0]);
  }
  return { ok: true, dirs };
});

ipcMain.handle('fs:volumes', () => {
  try { return { ok: true, volumes: enumerateVolumes() }; }
  catch (_) { return { ok: true, volumes: [{ path: '/', label: 'Macintosh HD', name: 'Macintosh HD', isExternal: false, size: 0, free: 0, icon: 'drive' }] }; }
});

ipcMain.handle('fs:stat', async (_e, p) => {
  try {
    const s = await fsp.stat(p);
    return { ok: true, size: s.size, mtime: s.mtimeMs, isDir: s.isDirectory() };
  } catch (err) { return { ok: false, error: err.message }; }
});

ipcMain.handle('fs:exists', async (_e, p) => {
  try { await fsp.access(p); return { ok: true, exists: true }; }
  catch (_) { return { ok: true, exists: false }; }
});

ipcMain.handle('fs:mkdir', async (_e, parent, name) => {
  try {
    const target = uniqueDest(parent, name);
    await fsp.mkdir(target);
    return { ok: true, path: target };
  } catch (err) { return { ok: false, error: err.message }; }
});

ipcMain.handle('fs:createFile', async (_e, parent, name) => {
  try {
    const target = uniqueDest(parent, name);
    await fsp.writeFile(target, '');
    return { ok: true, path: target };
  } catch (err) { return { ok: false, error: err.message }; }
});

ipcMain.handle('fs:rename', async (_e, oldPath, newName) => {
  try {
    const parent = path.dirname(oldPath);
    const target = path.join(parent, newName);
    if (target !== oldPath && fs.existsSync(target)) return { ok: false, error: '目标文件已存在' };
    await fsp.rename(oldPath, target);
    return { ok: true, path: target };
  } catch (err) { return { ok: false, error: err.message }; }
});

ipcMain.handle('fs:newJob', () => ({ ok: true, jobId: createJob() }));
ipcMain.handle('fs:cancelJob', (_e, jobId) => { cancelJob(jobId); return { ok: true }; });

ipcMain.handle('fs:copyItems', async (event, sources, destDir, jobId) => {
  return runTransfer(event, jobId, sources, destDir, 'copy');
});

ipcMain.handle('fs:moveItems', async (event, sources, destDir, jobId) => {
  return runTransfer(event, jobId, sources, destDir, 'cut');
});

ipcMain.handle('fs:trashItems', async (_e, paths) => {
  try {
    for (const p of paths) await shell.trashItem(p);
    return { ok: true };
  } catch (err) { return { ok: false, error: err.message }; }
});

ipcMain.handle('fs:openPath', async (_e, p) => {
  const err = await shell.openPath(p);
  return err ? { ok: false, error: err } : { ok: true };
});

ipcMain.handle('fs:revealInFinder', (_e, p) => {
  shell.showItemInFolder(p);
  return { ok: true };
});

ipcMain.handle('fs:readFile', async (_e, p, maxBytes) => {
  try {
    const buf = await fsp.readFile(p);
    const sliced = maxBytes && buf.length > maxBytes ? buf.slice(0, maxBytes) : buf;
    return { ok: true, content: sliced.toString('utf-8'), truncated: buf.length > (maxBytes || Infinity) };
  } catch (err) { return { ok: false, error: err.message }; }
});

// Get a native file icon as a data URL. Renderer caches results.
ipcMain.handle('fs:getFileIcon', async (_e, p, size = 32) => {
  try {
    const icon = await app.getFileIcon(p, { size: size <= 16 ? 'small' : 'normal' });
    return { ok: true, dataUrl: icon.toDataURL() };
  } catch (_) { return { ok: false }; }
});

ipcMain.handle('fs:search', async (_e, root, query, limit = 200) => {
  const results = [];
  const q = (query || '').toLowerCase();
  async function walk(dir, depth) {
    if (results.length >= limit || depth > 12) return;
    let entries;
    try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch (_) { return; }
    for (const e of entries) {
      if (results.length >= limit) break;
      if (e.name.startsWith('.')) continue; // skip hidden in search
      const full = path.join(dir, e.name);
      if (e.name.toLowerCase().includes(q)) {
        let stat = null;
        try { stat = await fsp.lstat(full); } catch (_) {}
        results.push({
          name: e.name, path: full, isDir: e.isDirectory(),
          size: stat ? stat.size : 0, mtime: stat ? stat.mtimeMs : 0,
          kind: kindOf(e.name, e.isDirectory()),
        });
      }
      if (e.isDirectory()) await walk(full, depth + 1);
    }
  }
  try { await walk(root, 0); } catch (_) {}
  return { ok: true, items: results };
});

ipcMain.handle('fs:getParent', (_e, p) => ({ ok: true, path: path.dirname(p) }));
ipcMain.handle('fs:basename', (_e, p) => ({ ok: true, name: path.basename(p) }));

ipcMain.handle('dialog:pickFolder', async () => {
  const res = await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory'] });
  return { ok: !res.canceled, path: res.filePaths[0] };
});

/* ----------------------------- shell extras ----------------------------- */
// Copy paths to the system clipboard (Windows: "Copy as path")
ipcMain.handle('fs:copyToClipboard', (_e, text) => {
  try { clipboard.writeText(String(text || '')); return { ok: true }; }
  catch (err) { return { ok: false, error: err.message }; }
});

// Open a terminal with the working directory set to the given folder
ipcMain.handle('fs:openTerminal', async (_e, folder) => {
  try {
    let dir = folder;
    const st = await fsp.stat(folder).catch(() => null);
    if (!st || !st.isDirectory()) dir = path.dirname(folder);
    const term = process.env.TERM_PROGRAM || '';
    if (/iterm/i.test(term)) {
      execFile('/usr/bin/open', ['-a', 'iTerm', dir]);
    } else {
      execFile('/usr/bin/open', ['-a', 'Terminal', dir]);
    }
    return { ok: true };
  } catch (err) { return { ok: false, error: err.message }; }
});

// Open a file with a specific application by bundle id or name
ipcMain.handle('fs:openWith', async (_e, targetPath, appName) => {
  try {
    if (!appName) return shell.openPath(targetPath).then(err => err ? { ok: false, error: err } : { ok: true });
    const r = await new Promise((resolve) => {
      execFile('/usr/bin/open', ['-a', appName, targetPath], { timeout: 6000 }, (err, so, se) => resolve({ ok: !err, err, se }));
    });
    return r.ok ? { ok: true } : { ok: false, error: String(r.se || (r.err && r.err.message) || '无法打开') };
  } catch (err) { return { ok: false, error: err.message }; }
});

// List applications that can open files (for the "Open with" submenu)
ipcMain.handle('fs:listApps', async () => {
  const seen = new Set();
  const apps = [];
  const dirs = ['/Applications', path.join(os.homedir(), 'Applications'), '/System/Applications'];
  for (const d of dirs) {
    let entries = [];
    try { entries = await fsp.readdir(d); } catch (_) { continue; }
    for (const name of entries) {
      if (!name.endsWith('.app')) continue;
      const label = name.replace(/\.app$/, '');
      if (seen.has(label)) continue;
      seen.add(label);
      apps.push(label);
    }
  }
  apps.sort((a, b) => a.localeCompare(b, 'zh'));
  return { ok: true, apps: apps.slice(0, 120) };
});

// Compress files/folders into a ZIP archive using ditto (macOS native)
ipcMain.handle('fs:compress', async (_e, sources, destZip) => {
  try {
    if (!sources.length) return { ok: false, error: '没有可压缩的项目' };
    const args = ['-c', '-k', '--sequesterRsrc', '--keepParent'];
    if (sources.length === 1) {
      args.push(sources[0], destZip);
    } else {
      // ditto can archive multiple items into a zip by adding them sequentially
      args.push(...sources, destZip);
    }
    const r = await new Promise((resolve) => {
      execFile('/usr/bin/ditto', args, { timeout: 300000, maxBuffer: 8 * 1024 * 1024 }, (err, so, se) => resolve({ ok: !err, se }));
    });
    if (!r.ok) return { ok: false, error: String(r.se || '压缩失败') };
    return { ok: true, path: destZip };
  } catch (err) { return { ok: false, error: err.message }; }
});

/* ----------------------------- network ----------------------------- */
function runCmd(cmd, args, timeout = 5000) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ ok: !err, stdout: stdout || '', stderr: stderr || '' });
    });
  });
}

ipcMain.handle('net:interfaces', () => {
  const interfaces = [];
  try {
    for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
      for (const a of addrs || []) {
        if (a.family === 'IPv4' && !a.internal) {
          interfaces.push({ name, address: a.address, netmask: a.netmask, mac: a.mac, cidr: a.cidr });
        }
      }
    }
  } catch (_) {}
  return { ok: true, interfaces };
});

ipcMain.handle('net:shares', async () => {
  const r = await runCmd('/sbin/mount', [], 6000);
  const shares = [];
  for (const line of r.stdout.split('\n')) {
    const m = line.match(/^(.+?) on (.+?) \(([^)]*)\)/);
    if (!m) continue;
    const [, remote, local, optsRaw] = m;
    const opts = optsRaw.split(',').map(s => s.trim().toLowerCase());
    const type = opts.find(o => ['smbfs', 'afpfs', 'nfs', 'webdav', 'ftp'].includes(o)) || '';
    if (!type) continue;
    let server = remote;
    let name = local.split('/').pop() || local;
    if (remote.startsWith('//')) {
      const parts = remote.slice(2).split('/');
      server = parts[0].split('@').pop();
      if (parts[1]) name = parts[1];
    }
    shares.push({ remote, local, type, server, name });
  }
  return { ok: true, shares };
});

ipcMain.handle('net:hosts', async () => {
  const r = await runCmd('/usr/sbin/arp', ['-a'], 6000);
  const hosts = [];
  for (const line of r.stdout.split('\n')) {
    const m = line.match(/^\S+\s+\(([^)]+)\)\s+at\s+([0-9a-f:]+)/i);
    if (m) hosts.push({ ip: m[1], mac: m[2].toLowerCase(), name: '' });
  }
  return { ok: true, hosts };
});

ipcMain.handle('net:scan', async (event) => {
  let iface = null;
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs || []) {
      if (a.family === 'IPv4' && !a.internal && /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address)) {
        iface = { name, ...a }; break;
      }
    }
    if (iface) break;
  }
  if (!iface) return { ok: false, error: '未找到可用的局域网连接' };
  const base = iface.address.split('.').slice(0, 3).join('.');
  const ips = [];
  for (let i = 1; i < 255; i++) ips.push(`${base}.${i}`);
  const queue = [...ips];
  const hosts = [];
  let done = 0;
  async function worker() {
    while (queue.length) {
      const ip = queue.shift();
      const r = await runCmd('/sbin/ping', ['-c', '1', '-t', '1', ip], 2500);
      if (r.ok && r.stdout.includes('1 packets received') && !r.stdout.includes('100.0% packet loss')) {
        hosts.push({ ip, mac: '', name: '' });
      }
      done++;
      try { event.sender.send('net:scanProgress', { done, total: ips.length, found: hosts.length }); } catch (_) {}
    }
  }
  await Promise.all(Array.from({ length: 20 }, worker));
  hosts.sort((a, b) => a.ip.localeCompare(b.ip, undefined, { numeric: true }));
  return { ok: true, hosts, subnet: `${base}.0/24` };
});

ipcMain.handle('net:connect', async (_e, address) => {
  let url = (address || '').trim();
  if (!url) return { ok: false, error: '请输入服务器地址' };
  if (!/^[a-z]+:\/\//i.test(url)) url = 'smb://' + url;
  if (!/^(smb|afp|nfs|http|https):\/\//i.test(url)) {
    return { ok: false, error: '不支持的协议，请使用 smb:// / afp:// / nfs://' };
  }
  const r = await runCmd('/usr/bin/open', [url], 8000);
  if (!r.ok) return { ok: false, error: r.stderr || '无法连接，请检查地址或网络' };
  return { ok: true, url };
});

ipcMain.handle('net:disconnect', async (_e, localPath) => {
  const r = await runCmd('/sbin/umount', [localPath], 8000);
  if (!r.ok) return { ok: false, error: r.stderr || '断开失败，共享可能正在使用中' };
  return { ok: true };
});

/* ----------------------------- FTP ----------------------------- */
// FTP paths are encoded as virtual URLs: ftp://<sessionId>@<host>/remote/path
// The renderer keeps these opaque; the main process resolves sessionId to a
// live client and translates remote paths for every operation.

function parseFtpPath(virtualPath) {
  // ftp://<sid>@<host>/<path>   -> { sid, host, remote }
  const m = /^ftp:\/\/([^/@]+)@([^/]+)(\/.*)?$/i.exec(virtualPath || '');
  if (!m) return null;
  return { sid: m[1], host: m[2], remote: m[3] || '/' };
}
function ftpSession(sid) {
  const s = ftpSessions.get(sid);
  if (!s) throw new Error('FTP 连接已断开，请重新连接');
  return s;
}
function ftpVirtual(sessionId, host, remote) {
  const r = remote.startsWith('/') ? remote : '/' + remote;
  return `ftp://${sessionId}@${host}${r}`;
}
function ftpKind(name, isDir) {
  if (isDir) return '文件夹';
  return kindOf(name, false);
}

ipcMain.handle('ftp:connect', async (_e, opts) => {
  const host = (opts?.host || '').trim();
  if (!host) return { ok: false, error: '请输入 FTP 服务器地址' };
  const port = opts.port ? Number(opts.port) : 21;
  const client = new FtpClient(30000);
  try {
    await client.access({
      host, port,
      user: opts.user || 'anonymous',
      password: opts.password || 'anonymous@',
      secure: opts.secure === true,
    });
    const sid = `ftp-${++FTP_SEQ}`;
    ftpSessions.set(sid, { client, host, port, user: opts.user || 'anonymous', remote: '/' });
    let cwd = '/';
    try { cwd = await client.pwd(); } catch (_) {}
    return { ok: true, sessionId: sid, host, cwd, root: ftpVirtual(sid, host, cwd) };
  } catch (err) {
    try { client.close(); } catch (_) {}
    return { ok: false, error: err.message || '无法连接到 FTP 服务器' };
  }
});

ipcMain.handle('ftp:disconnect', async (_e, sid) => {
  const s = ftpSessions.get(sid);
  if (s) { try { s.client.close(); } catch (_) {} ftpSessions.delete(sid); }
  return { ok: true };
});

ipcMain.handle('ftp:list', async (_e, virtualPath) => {
  const parsed = parseFtpPath(virtualPath);
  if (!parsed) return { ok: false, error: '无效的 FTP 路径' };
  try {
    const s = ftpSession(parsed.sid);
    const entries = await s.client.list(parsed.remote);
    const items = entries.map(e => {
      const remote = parsed.remote.replace(/\/$/, '') + '/' + e.name;
      let mtime = e.modifiedAt ? e.modifiedAt.getTime() : 0;
      if (!mtime && e.date) { const t = Date.parse(e.date); if (!isNaN(t)) mtime = t; }
      return {
        name: e.name,
        path: ftpVirtual(parsed.sid, parsed.host, remote),
        isDir: e.type === FileType.Directory,
        isSymlink: e.type === FileType.SymbolicLink,
        size: e.size || 0,
        mtime,
        kind: ftpKind(e.name, e.type === FileType.Directory),
        ftp: true,
      };
    });
    items.sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    });
    return { ok: true, items };
  } catch (err) { return { ok: false, error: err.message }; }
});

ipcMain.handle('ftp:mkdir', async (_e, virtualParent, name) => {
  const parsed = parseFtpPath(virtualParent);
  if (!parsed) return { ok: false, error: '无效的 FTP 路径' };
  try {
    const s = ftpSession(parsed.sid);
    const remote = (parsed.remote.replace(/\/$/, '') || '') + '/' + name;
    await s.client.ensureDir(remote);
    return { ok: true, path: ftpVirtual(parsed.sid, parsed.host, remote) };
  } catch (err) { return { ok: false, error: err.message }; }
});

ipcMain.handle('ftp:rename', async (_e, virtualPath, newName) => {
  const parsed = parseFtpPath(virtualPath);
  if (!parsed) return { ok: false, error: '无效的 FTP 路径' };
  try {
    const s = ftpSession(parsed.sid);
    const parent = parsed.remote.slice(0, parsed.remote.lastIndexOf('/')) || '/';
    const from = parsed.remote;
    const to = (parent.replace(/\/$/, '') || '') + '/' + newName;
    await s.client.rename(from, to);
    return { ok: true, path: ftpVirtual(parsed.sid, parsed.host, to) };
  } catch (err) { return { ok: false, error: err.message }; }
});

ipcMain.handle('ftp:delete', async (_e, paths) => {
  try {
    for (const vp of paths) {
      const parsed = parseFtpPath(vp);
      if (!parsed) continue;
      const s = ftpSession(parsed.sid);
      // Decide dir vs file by listing the parent and matching the name.
      const name = parsed.remote.split('/').filter(Boolean).pop();
      const parent = parsed.remote.slice(0, parsed.remote.lastIndexOf('/')) || '/';
      let isDir = false;
      try {
        const entries = await s.client.list(parent);
        const match = entries.find(e => e.name === name);
        isDir = match && match.type === FileType.Directory;
      } catch (_) {}
      if (isDir) await s.client.removeDir(parsed.remote);
      else await s.client.remove(parsed.remote, true);
    }
    return { ok: true };
  } catch (err) { return { ok: false, error: err.message }; }
});

// Download remote files/folders to a local directory, with progress.
ipcMain.handle('ftp:download', async (event, sid, remotePaths, localDir, jobId) => {
  const job = activeJobs.get(jobId) || { id: jobId, cancelled: false };
  activeJobs.set(jobId, job);
  const ctx = { event, job, phase: 'copy', bytes: 0, totalBytes: 0, files: 0, totalFiles: 0, start: Date.now(), currentFile: '' };
  const results = [];
  try {
    const s = ftpSession(sid);
    s.client.trackProgress(info => {
      ctx.bytes = info.bytesOverall;
      const now = Date.now();
      if (now - (ctx._last || 0) > 80) { ctx._last = now; emitProgress(ctx, ctx.currentFile); }
    });
    // Measure
    for (const rp of remotePaths) {
      const name = rp.split('/').filter(Boolean).pop();
      try {
        const entries = await s.client.list(rp);
        let bytes = 0, files = 0;
        const walk = async (dir) => {
          for (const e of await s.client.list(dir)) {
            const child = dir.replace(/\/$/, '') + '/' + e.name;
            if (e.type === FileType.Directory) await walk(child);
            else { bytes += e.size || 0; files++; }
          }
        };
        await walk(rp);
        ctx.totalBytes += bytes; ctx.totalFiles += Math.max(1, files);
      } catch (_) { ctx.totalFiles += 1; }
      void name;
    }
    emitProgress(ctx, '正在准备…');

    await fsp.mkdir(localDir, { recursive: true });
    const downloadOne = async (remote) => {
      ensureAlive(job);
      const name = remote.split('/').filter(Boolean).pop() || 'download';
      const local = uniqueDest(localDir, name);
      ctx.currentFile = name;
      let isDir = false;
      try {
        const parent = remote.slice(0, remote.lastIndexOf('/')) || '/';
        const entries = await s.client.list(parent);
        const match = entries.find(e => e.name === name);
        isDir = match && match.type === FileType.Directory;
      } catch (_) {}
      if (isDir) {
        await fsp.mkdir(local, { recursive: true });
        const walk = async (rDir, lDir) => {
          ensureAlive(job);
          for (const e of await s.client.list(rDir)) {
            const rChild = rDir.replace(/\/$/, '') + '/' + e.name;
            const lChild = path.join(lDir, e.name);
            if (e.type === FileType.Directory) { await fsp.mkdir(lChild, { recursive: true }); await walk(rChild, lChild); }
            else { await s.client.downloadTo(lChild, rChild); ctx.files++; emitProgress(ctx, e.name); }
          }
        };
        await walk(remote, local);
      } else {
        await s.client.downloadTo(local, remote);
        ctx.files++;
        emitProgress(ctx, name);
      }
      results.push(local);
    };
    for (const rp of remotePaths) await downloadOne(rp);
    s.client.trackProgress(undefined);
    activeJobs.delete(jobId);
    return { ok: true, paths: results, cancelled: false };
  } catch (err) {
    try { ftpSession(sid).client.trackProgress(undefined); } catch (_) {}
    activeJobs.delete(jobId);
    if (err.code === 'CANCELLED') return { ok: false, cancelled: true, error: '已取消' };
    return { ok: false, error: err.message };
  }
});

// Upload local files/folders to a remote directory, with progress.
ipcMain.handle('ftp:upload', async (event, sid, localSources, remoteDir, jobId) => {
  const job = activeJobs.get(jobId) || { id: jobId, cancelled: false };
  activeJobs.set(jobId, job);
  const ctx = { event, job, phase: 'copy', bytes: 0, totalBytes: 0, files: 0, totalFiles: 0, start: Date.now(), currentFile: '' };
  try {
    const s = ftpSession(sid);
    for (const src of localSources) { const m = await measurePath(src); ctx.totalBytes += m.bytes; ctx.totalFiles += m.files; }
    emitProgress(ctx, '正在准备…');
    s.client.trackProgress(info => {
      ctx.bytes = info.bytesOverall;
      const now = Date.now();
      if (now - (ctx._last || 0) > 80) { ctx._last = now; emitProgress(ctx, ctx.currentFile); }
    });
    for (const src of localSources) {
      ensureAlive(job);
      const name = path.basename(src);
      ctx.currentFile = name;
      const st = await fsp.lstat(src);
      const remote = remoteDir.replace(/\/$/, '') + '/' + name;
      if (st.isDirectory()) {
        await s.client.uploadFromDir(src, remote);
        ctx.files++; emitProgress(ctx, name);
      } else {
        await s.client.uploadFrom(src, remote);
        ctx.files++; emitProgress(ctx, name);
      }
    }
    s.client.trackProgress(undefined);
    activeJobs.delete(jobId);
    return { ok: true, cancelled: false };
  } catch (err) {
    try { ftpSession(sid).client.trackProgress(undefined); } catch (_) {}
    activeJobs.delete(jobId);
    if (err.code === 'CANCELLED') return { ok: false, cancelled: true, error: '已取消' };
    return { ok: false, error: err.message };
  }
});

/* ----------------------------- window controls ----------------------------- */
ipcMain.handle('win:minimize', () => { mainWindow && mainWindow.minimize(); return { ok: true }; });
ipcMain.handle('win:toggleFullscreen', () => {
  if (!mainWindow) return { ok: true };
  mainWindow.setFullScreen(!mainWindow.isFullScreen());
  return { ok: true, fullscreen: mainWindow.isFullScreen() };
});
ipcMain.handle('win:maximize', () => {
  if (!mainWindow) return { ok: true };
  if (mainWindow.isMaximized()) mainWindow.unmaximize(); else mainWindow.maximize();
  return { ok: true, maximized: mainWindow.isMaximized() };
});
ipcMain.handle('win:close', () => { mainWindow && mainWindow.close(); return { ok: true }; });

ipcMain.handle('app:version', () => ({ ok: true, version: app.getVersion() }));
