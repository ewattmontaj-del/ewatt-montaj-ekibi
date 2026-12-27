const { app, BrowserWindow, dialog, shell, session } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');

// Windows görev çubuğunda Electron'un varsayılan atom ikonu yerine EWATT ikonu görünür.
app.setAppUserModelId('com.ewatt.portal');

const APP_TITLE = 'EWATT';
const REMOTE_URL = 'https://ewattmontaj-del.github.io/ewatt-montaj-ekibi/';
const GHPAGES_ORIGIN = 'https://ewattmontaj-del.github.io';

let mainWindow = null;

function log(...args) {
  const line = `[${new Date().toISOString()}] ${args.map((v) => (typeof v === 'string' ? v : JSON.stringify(v))).join(' ')}`;
  console.log('[EWATT]', line);
}

function resolveIcon() {
  // Packaged (asar disabled but files copied): build/icon.ico sits under app.getAppPath()
  const candidates = [
    path.join(app.getAppPath(), 'build', 'icon.ico'),
    path.join(__dirname, '..', 'build', 'icon.ico'),
    path.join(process.resourcesPath || '', 'build', 'icon.ico'),
    path.join(__dirname, '..', 'public', 'favicon.ico'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

function resolveLocalIndex() {
  const candidates = [
    path.join(app.getAppPath(), 'dist', 'index.html'),
    path.join(__dirname, '..', 'dist', 'index.html'),
    path.join(process.resourcesPath || '', 'app', 'dist', 'index.html'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function canReachRemote(url, timeoutMs = 6000) {
  return new Promise((resolve) => {
    try {
      const u = new URL(url);
      const mod = u.protocol === 'https:' ? https : http;
      const req = mod.request(
        {
          method: 'HEAD',
          hostname: u.hostname,
          path: u.pathname || '/',
          port: u.port || (u.protocol === 'https:' ? 443 : 80),
          timeout: timeoutMs,
          headers: { 'User-Agent': 'EWATT-Desktop' },
        },
        (res) => {
          res.resume();
          // 2xx/3xx considered reachable; 4xx still means host is reachable but treat as reachable
          resolve(res.statusCode >= 200 && res.statusCode < 500);
        }
      );
      req.on('timeout', () => { req.destroy(); resolve(false); });
      req.on('error', () => resolve(false));
      req.end();
    } catch {
      resolve(false);
    }
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    title: APP_TITLE,
    icon: resolveIcon(),
    backgroundColor: '#0B132B',
    show: true,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  // Pencere başlığı sabit kalsın.
  mainWindow.on('page-title-updated', (event) => event.preventDefault());

  // Açılan her yeni pencere beyaz zemin ve EWATT ikonuyla oluşur;
  // boş/lacivert pencere kalması engellenir.
  const popupWindowOptions = {
    backgroundColor: '#FFFFFF',
    icon: resolveIcon(),
  };
  const applyPopupAppearance = (childWindow) => {
    childWindow.setBackgroundColor('#FFFFFF');
    const icon = resolveIcon();
    if (icon) childWindow.setIcon(icon);
  };

  // window.open: uygulama içi/about:blank izinli, dış http(s) sistem tarayıcısında.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (!url || url === 'about:blank' || url.startsWith('data:')) {
      return { action: 'allow', overrideBrowserWindowOptions: popupWindowOptions };
    }
    if (url.startsWith(GHPAGES_ORIGIN) || url.startsWith('file://')) {
      return { action: 'allow', overrideBrowserWindowOptions: popupWindowOptions };
    }
    if (/^https?:/i.test(url)) {
      shell.openExternal(url).catch(() => undefined);
      return { action: 'deny' };
    }
    return { action: 'deny' };
  });
  mainWindow.webContents.on('did-create-window', applyPopupAppearance);

  const isAllowedNavigation = (url) => {
    if (typeof url !== 'string') return false;
    if (url.startsWith(GHPAGES_ORIGIN)) return true;
    if (url.startsWith('file://')) return true;
    // Yerel fallback sırasında izin ver
    const localIndex = resolveLocalIndex();
    if (localIndex) {
      const localFileUrl = `file:///${localIndex.replace(/\\/g, '/')}`;
      if (url.startsWith('file:///') && url.toLowerCase().includes('dist/index.html'.toLowerCase())) return true;
    }
    return false;
  };

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (isAllowedNavigation(url)) return;
    event.preventDefault();
    if (/^https?:/i.test(url)) shell.openExternal(url).catch(() => undefined);
  });

  mainWindow.on('closed', () => { mainWindow = null; });
}

async function loadApp() {
  const localIndex = resolveLocalIndex();
  const remoteReachable = await canReachRemote(REMOTE_URL, 6000);

  if (remoteReachable) {
    log('Canlı URL yükleniyor:', REMOTE_URL);
    try {
      await mainWindow.loadURL(REMOTE_URL);
      return;
    } catch (err) {
      log('Canlı URL yüklenemedi, yerel fallback deneniyor:', err && err.message ? err.message : err);
    }
  } else {
    log('Canlı URL erişilemedi, yerel fallback kullanılacak.');
  }

  if (localIndex) {
    log('Yerel fallback yükleniyor:', localIndex);
    await mainWindow.loadFile(localIndex);
    return;
  }

  // Son çare: yine de remote'u dene (hata ekranı yerine)
  log('Yerel dist/index.html bulunamadı, canlı URL son kez deneniyor.');
  await mainWindow.loadURL(REMOTE_URL);
}

// ================= UYGULAMA YAŞAM DÖNGÜSÜ =================
const hasSingleInstanceLock = app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.setName(APP_TITLE);

  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(async () => {
    // Windows Masaüstü (EXE / Electron): Bildirim iznini otomatik onaylar
    session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
      if (permission === 'notifications') {
        return callback(true);
      }
      callback(true);
    });

    createWindow();
    await loadApp();
  }).catch((error) => {
    const message = error && error.message ? error.message : String(error);
    log('Uygulama başlatılamadı:', message);
    dialog.showErrorBox(`${APP_TITLE} başlatılamadı`, message);
    app.quit();
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
      loadApp().catch(() => undefined);
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
