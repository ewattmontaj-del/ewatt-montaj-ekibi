const { contextBridge, ipcRenderer } = require('electron');

// Renderer tarafına yalnızca gerekli, güvenli API yüzeyi açılır.
// Node/Electron nesneleri doğrudan verilmez.
contextBridge.exposeInMainWorld('ewattDesktop', {
  isDesktop: true,
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
  },
  getAppVersion: () => ipcRenderer.invoke('ewatt:get-version'),
  // Windows yerel (tray/arka plan) bildirimi için güvenli köprü.
  notify: (payload) => ipcRenderer.invoke('ewatt:notify', payload),
  setBusy: (busy) => ipcRenderer.send('ewatt:set-busy', Boolean(busy)),
  restartNow: () => ipcRenderer.send('ewatt:restart-now'),
  checkForUpdates: () => ipcRenderer.send('ewatt:check-updates'),
  onUpdateStatus: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, payload) => {
      try {
        callback(payload);
      } catch {
        // Renderer tarafındaki hata ana süreci etkilemesin.
      }
    };
    ipcRenderer.on('ewatt:update-status', handler);
    return () => {
      ipcRenderer.removeListener('ewatt:update-status', handler);
    };
  },
});
