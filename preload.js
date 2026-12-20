const { contextBridge, ipcRenderer } = require('electron');

// Expose a safe, typed API to the renderer process.
contextBridge.exposeInMainWorld('explorerAPI', {
  // file system
  listDir: (dirPath) => ipcRenderer.invoke('fs:listDir', dirPath),
  getHome: () => ipcRenderer.invoke('fs:home'),
  getVolumes: () => ipcRenderer.invoke('fs:volumes'),
  getStat: (p) => ipcRenderer.invoke('fs:stat', p),
  exists: (p) => ipcRenderer.invoke('fs:exists', p),

  mkdir: (parent, name) => ipcRenderer.invoke('fs:mkdir', parent, name),
  createFile: (parent, name) => ipcRenderer.invoke('fs:createFile', parent, name),
  rename: (oldPath, newName) => ipcRenderer.invoke('fs:rename', oldPath, newName),
  copyItems: (sources, destDir, jobId) => ipcRenderer.invoke('fs:copyItems', sources, destDir, jobId),
  moveItems: (sources, destDir, jobId) => ipcRenderer.invoke('fs:moveItems', sources, destDir, jobId),
  newJob: () => ipcRenderer.invoke('fs:newJob'),
  cancelJob: (jobId) => ipcRenderer.invoke('fs:cancelJob', jobId),
  trashItems: (paths) => ipcRenderer.invoke('fs:trashItems', paths),
  openPath: (p) => ipcRenderer.invoke('fs:openPath', p),
  revealInFinder: (p) => ipcRenderer.invoke('fs:revealInFinder', p),
  readFile: (p, maxBytes) => ipcRenderer.invoke('fs:readFile', p, maxBytes),
  getFileIcon: (p, size) => ipcRenderer.invoke('fs:getFileIcon', p, size),
  search: (root, query, limit) => ipcRenderer.invoke('fs:search', root, query, limit),
  getParent: (p) => ipcRenderer.invoke('fs:getParent', p),
  basename: (p) => ipcRenderer.invoke('fs:basename', p),

  // network
  netInterfaces: () => ipcRenderer.invoke('net:interfaces'),
  netShares: () => ipcRenderer.invoke('net:shares'),
  netHosts: () => ipcRenderer.invoke('net:hosts'),
  netScan: () => ipcRenderer.invoke('net:scan'),
  netConnect: (address) => ipcRenderer.invoke('net:connect', address),
  netDisconnect: (localPath) => ipcRenderer.invoke('net:disconnect', localPath),

  // shell extras
  copyToClipboard: (text) => ipcRenderer.invoke('fs:copyToClipboard', text),
  openTerminal: (folder) => ipcRenderer.invoke('fs:openTerminal', folder),
  openWith: (targetPath, appName) => ipcRenderer.invoke('fs:openWith', targetPath, appName),
  listApps: () => ipcRenderer.invoke('fs:listApps'),
  compress: (sources, destZip) => ipcRenderer.invoke('fs:compress', sources, destZip),

  // dialogs
  pickFolder: () => ipcRenderer.invoke('dialog:pickFolder'),

  // window controls
  winMinimize: () => ipcRenderer.invoke('win:minimize'),
  winMaximize: () => ipcRenderer.invoke('win:maximize'),
  winToggleFullscreen: () => ipcRenderer.invoke('win:toggleFullscreen'),
  winClose: () => ipcRenderer.invoke('win:close'),

  // app info
  getVersion: () => ipcRenderer.invoke('app:version'),

  // event listeners
  on: (channel, cb) => ipcRenderer.on(channel, cb),
  onProgress: (cb) => ipcRenderer.on('fs:progress', (_e, data) => cb(data)),
  onScanProgress: (cb) => ipcRenderer.on('net:scanProgress', (_e, data) => cb(data)),
  onMaximizeChange: (cb) => ipcRenderer.on('win:maximizeChange', (_e, data) => cb(data)),
});
