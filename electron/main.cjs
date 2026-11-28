const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const net = require('node:net');
const http = require('node:http');

const APP_TITLE = 'EWATT | STK • MFG • SRV';
const UPDATE_CHECK_INTERVAL_MS = 2 * 60 * 60 * 1000; // 2 saat

let mainWindow = null;
let serverPort = null;
let updateTimer = null;
let updater = null;

// Renderer'dan gelen "aktif işlem var" bilgisi. Stok/satış/fiş formu açıkken
// veya kayıt devam ederken true olur; güncelleme yeniden başlatması ertelenir.
let rendererBusy = false;
let downloadedUpdate = null; // { version }
let deferredPromptPending = false;
let installPromptVisible = false;

// ================= LOGLAMA =================
// Güncelleme hataları uygulamayı çökertmez; yalnızca bu dosyaya yazılır.
function updateLogPath() {
  try {
    return path.join(app.getPath('userData'), 'ewatt-update.log');
  } catch {
    return null;
  }
}

function logUpdate(...args) {
  const message = args
    .map((value) => {
      if (typeof value === 'string') return value;
      try {
        return JSON.stringify(value);
      } catch {
        return String(value);
      }
    })
    .join(' ');
  const line = `[${new Date().toISOString()}] ${message}`;
  console.log('[EWatt update]', line);
  const file = updateLogPath();
  if (file) {
    try {
      fs.appendFileSync(file, line + '\n', 'utf-8');
    } catch {
      // Log yazılamazsa sessizce devam et.
    }
  }
}

// ================= ORTAM DEĞİŞKENLERİ =================
// Paket içine .env konmaz. Kullanıcı isterse %APPDATA%/<uygulama>/.env
// dosyasına gerçek anahtarları koyabilir; bu dosya sürümlerden etkilenmez.
function loadUserEnv() {
  try {
    const candidates = [
      path.join(app.getPath('userData'), '.env'),
      path.join(app.getAppPath(), '.env'),
      path.join(process.cwd(), '.env'),
    ];
    const dotenv = require('dotenv');
    for (const envPath of candidates) {
      if (envPath && fs.existsSync(envPath)) {
        dotenv.config({ path: envPath });
        logUpdate('Ortam dosyası yüklendi:', envPath);
      }
    }
  } catch (error) {
    logUpdate('Ortam dosyası yüklenemedi:', error && error.message ? error.message : error);
  }
}

// ================= YEREL SUNUCU =================
function getFreePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.unref();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      const port = address && typeof address === 'object' ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });
}

function pingServer(port) {
  return new Promise((resolve) => {
    const request = http.get(
      { host: '127.0.0.1', port, path: '/', timeout: 1500 },
      (response) => {
        response.resume();
        resolve(true);
      }
    );
    request.on('error', () => resolve(false));
    request.on('timeout', () => {
      request.destroy();
      resolve(false);
    });
  });
}

async function waitForServer(port, timeoutMs) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (await pingServer(port)) return true;
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  return false;
}

async function startServer() {
  serverPort = await getFreePort();
  if (!serverPort) throw new Error('Boş bir yerel port bulunamadı.');

  process.env.NODE_ENV = 'production';
  process.env.PORT = String(serverPort);

  const serverPath = path.join(app.getAppPath(), 'server.cjs');
  if (!fs.existsSync(serverPath)) {
    throw new Error(
      `Sunucu paketi bulunamadı: ${serverPath}\nÖnce "npm run desktop:prepare" çalıştırılmalı.`
    );
  }

  require(serverPath);

  const ready = await waitForServer(serverPort, 30000);
  if (!ready) throw new Error('Yerel sunucu 30 saniye içinde yanıt vermedi.');

  logUpdate('Yerel sunucu hazır:', `http://127.0.0.1:${serverPort}`);
}

// ================= PENCERE =================
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    title: APP_TITLE,
    icon: path.join(__dirname, '..', 'public', 'favicon.ico'),
    backgroundColor: '#0B132B',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  // Sayfa başlığı değişse de pencere başlığı sabit kalsın.
  mainWindow.on('page-title-updated', (event) => event.preventDefault());

  mainWindow.once('ready-to-show', () => {
    if (mainWindow) mainWindow.show();
  });

  // Fiş penceresi (window.open) uygulama içinde açılır; dış bağlantılar
  // varsayılan tarayıcıya gönderilir.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (!url || url === 'about:blank' || url.startsWith('http://127.0.0.1:') || url.startsWith('http://localhost:')) {
      return { action: 'allow' };
    }
    if (/^https?:/i.test(url)) {
      shell.openExternal(url).catch(() => undefined);
      return { action: 'deny' };
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    const allowedPrefix = `http://127.0.0.1:${serverPort}`;
    if (url.startsWith(allowedPrefix)) return;
    event.preventDefault();
    if (/^https?:/i.test(url)) shell.openExternal(url).catch(() => undefined);
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.loadURL(`http://127.0.0.1:${serverPort}/`).catch((error) => {
    logUpdate('Pencere yüklenemedi:', error && error.message ? error.message : error);
  });
}

// ================= OTOMATİK GÜNCELLEME =================
function sendUpdateStatus(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('ewatt:update-status', payload);
  }
}

function quitAndInstall() {
  if (!updater || !downloadedUpdate) return;
  logUpdate('Güncelleme kuruluyor, uygulama yeniden başlatılıyor...');
  setImmediate(() => {
    try {
      updater.quitAndInstall(false, true);
    } catch (error) {
      logUpdate('quitAndInstall hatası:', error && error.message ? error.message : error);
    }
  });
}

function showMessageBox(options) {
  return mainWindow ? dialog.showMessageBox(mainWindow, options) : dialog.showMessageBox(options);
}

// Aktif stok/satış/fiş işlemi varken gösterilen erteleme uyarısı.
// true dönerse kullanıcı bilerek "Yine de yeniden başlat" demiştir.
async function showBusyWarning() {
  const result = await showMessageBox({
    type: 'warning',
    buttons: ['Tamam, ertele', 'Yine de yeniden başlat'],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
    title: 'Güncelleme ertelendi',
    message: 'Aktif bir stok, satış veya fiş işlemi var.',
    detail:
      'Güncelleme indirildi ancak işlem sürerken yeniden başlatılmadı. ' +
      'İşlemi tamamladıktan sonra uygulamayı kapatmanız yeterli; güncelleme kurulacak.',
  });
  return result.response === 1;
}

async function promptInstall() {
  if (!downloadedUpdate || installPromptVisible) return;
  installPromptVisible = true;
  try {
    if (rendererBusy) {
      const force = await showBusyWarning();
      if (force) {
        quitAndInstall();
        return;
      }
      deferredPromptPending = true;
      sendUpdateStatus({
        state: 'downloaded',
        version: downloadedUpdate.version,
        deferred: true,
      });
      return;
    }

    const versionLabel = downloadedUpdate.version ? ` (v${downloadedUpdate.version})` : '';
    const result = await showMessageBox({
      type: 'info',
      buttons: ['Şimdi yeniden başlat', 'Sonra'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
      title: 'Güncelleme hazır',
      message: `Güncelleme hazır${versionLabel}.`,
      detail:
        'Şimdi yeniden başlatırsanız yeni sürüm kurulacak. "Sonra" seçerseniz ' +
        'güncelleme, uygulamadan çıktığınızda kurulacak.',
    });
    if (result.response === 0) quitAndInstall();
  } catch (error) {
    logUpdate('Güncelleme penceresi hatası:', error && error.message ? error.message : error);
  } finally {
    installPromptVisible = false;
  }
}

async function requestRestart() {
  if (!downloadedUpdate) {
    app.relaunch();
    app.exit(0);
    return;
  }
  if (rendererBusy) {
    const force = await showBusyWarning();
    if (!force) {
      deferredPromptPending = true;
      sendUpdateStatus({
        state: 'downloaded',
        version: downloadedUpdate.version,
        deferred: true,
      });
      return;
    }
  }
  quitAndInstall();
}

function setupUpdater() {
  if (!app.isPackaged) {
    logUpdate('Geliştirme modunda otomatik güncelleme kapalı.');
    return;
  }

  try {
    updater = require('electron-updater').autoUpdater;
  } catch (error) {
    logUpdate('electron-updater yüklenemedi:', error && error.message ? error.message : error);
    return;
  }

  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  updater.logger = {
    info: (...args) => logUpdate('[autoUpdater]', ...args),
    warn: (...args) => logUpdate('[autoUpdater]', ...args),
    error: (...args) => logUpdate('[autoUpdater]', ...args),
    debug: (...args) => logUpdate('[autoUpdater]', ...args),
  };

  updater.on('checking-for-update', () => {
    logUpdate('Güncelleme kontrol ediliyor...');
    sendUpdateStatus({ state: 'checking' });
  });

  updater.on('update-available', (info) => {
    logUpdate('Yeni sürüm bulundu:', info && info.version ? info.version : '?');
    sendUpdateStatus({
      state: 'downloading',
      version: info && info.version ? info.version : undefined,
      percent: 0,
    });
  });

  updater.on('update-not-available', () => {
    logUpdate('Güncel sürüm kullanılıyor.');
    sendUpdateStatus({ state: 'idle' });
  });

  updater.on('download-progress', (progress) => {
    sendUpdateStatus({
      state: 'downloading',
      percent: progress && typeof progress.percent === 'number' ? Math.round(progress.percent) : 0,
    });
  });

  updater.on('update-downloaded', (info) => {
    downloadedUpdate = { version: info && info.version ? info.version : '' };
    logUpdate('Güncelleme indirildi:', downloadedUpdate.version || '?');
    sendUpdateStatus({
      state: 'downloaded',
      version: downloadedUpdate.version || undefined,
      deferred: rendererBusy,
    });
    if (rendererBusy) deferredPromptPending = true;
    void promptInstall();
  });

  updater.on('error', (error) => {
    // Kontrol/indirme hatası uygulamayı çökertmez.
    logUpdate('Güncelleme hatası:', error && error.message ? error.message : error);
    sendUpdateStatus({ state: 'error' });
  });

  const check = () => {
    Promise.resolve()
      .then(() => updater.checkForUpdates())
      .catch((error) => {
        logUpdate('Güncelleme kontrolü başarısız:', error && error.message ? error.message : error);
        sendUpdateStatus({ state: 'error' });
      });
  };

  // Açılışta (pencere yüklendikten kısa süre sonra) ve her 2 saatte bir.
  setTimeout(check, 10_000);
  updateTimer = setInterval(check, UPDATE_CHECK_INTERVAL_MS);
}

// ================= IPC =================
function registerIpc() {
  ipcMain.handle('ewatt:get-version', () => app.getVersion());

  ipcMain.on('ewatt:set-busy', (_event, busy) => {
    const next = Boolean(busy);
    if (next === rendererBusy) return;
    rendererBusy = next;
    if (!rendererBusy && deferredPromptPending && downloadedUpdate) {
      deferredPromptPending = false;
      // İşlem yeni bitti; kullanıcıyı hemen bölmemek için kısa gecikme.
      setTimeout(() => {
        if (!rendererBusy) void promptInstall();
      }, 1500);
    }
  });

  ipcMain.on('ewatt:restart-now', () => {
    void requestRestart();
  });

  ipcMain.on('ewatt:check-updates', () => {
    if (!updater) {
      logUpdate('Manuel güncelleme kontrolü istendi ancak güncelleyici hazır değil.');
      return;
    }
    Promise.resolve()
      .then(() => updater.checkForUpdates())
      .catch((error) => {
        logUpdate('Manuel kontrol başarısız:', error && error.message ? error.message : error);
      });
  });
}

// ================= UYGULAMA YAŞAM DÖNGÜSÜ =================
const hasSingleInstanceLock = app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.setAppUserModelId('com.ewatt.montajekibi');

  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(async () => {
    registerIpc();
    loadUserEnv();
    await startServer();
    createWindow();
    setupUpdater();
  }).catch((error) => {
    const message = error && error.message ? error.message : String(error);
    logUpdate('Uygulama başlatılamadı:', message);
    dialog.showErrorBox(`${APP_TITLE} başlatılamadı`, message);
    app.quit();
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0 && serverPort) createWindow();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('before-quit', () => {
    if (updateTimer) {
      clearInterval(updateTimer);
      updateTimer = null;
    }
  });
}
