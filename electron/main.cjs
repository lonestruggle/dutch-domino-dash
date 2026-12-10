// Wegi Domino — desktop (Electron) main process.
// Serveert de gebouwde app (dist/) via een lokale HTTP-server zodat
// absolute paden en SPA-routes werken, en opent die in een venster.
const { app, BrowserWindow, shell, dialog } = require('electron');
const http = require('http');
const path = require('path');
const fs = require('fs');

const PORT = 4199;
const DIST = path.join(__dirname, '..', 'dist');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
};

function startServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        const url = new URL(req.url, `http://localhost:${PORT}`);
        let filePath = path.join(DIST, decodeURIComponent(url.pathname));
        if (!filePath.startsWith(DIST)) {
          res.writeHead(403); res.end(); return;
        }
        if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
          filePath = path.join(DIST, 'index.html');
        }
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
        fs.createReadStream(filePath).pipe(res);
      } catch (e) {
        res.writeHead(500); res.end();
      }
    });
    server.on('error', reject);
    server.listen(PORT, '127.0.0.1', () => resolve(server));
  });
}

let serverRef = null;
let mainWindow = null;
const APP_ORIGIN = `http://localhost:${PORT}`;

// Maar één venster tegelijk: een tweede start zou dezelfde poort willen gebruiken.
// Vaste poort = vaste plek voor je login, dus die blijft bewaard tussen sessies.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

async function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 360,
    minHeight: 560,
    title: 'Wegi Domino',
    icon: path.join(__dirname, '..', 'dist', 'favicon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow = win;
  win.on('closed', () => { if (mainWindow === win) mainWindow = null; });

  // Nieuwe vensters en links naar andere sites openen in de gewone browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(APP_ORIGIN)) {
      event.preventDefault();
      if (/^https?:/i.test(url)) shell.openExternal(url);
    }
  });

  await win.loadURL(`${APP_ORIGIN}/`);
}

app.whenReady().then(async () => {
  try {
    serverRef = await startServer();
  } catch (e) {
    dialog.showErrorBox('Wegi Domino', `Poort ${PORT} is al in gebruik door een ander programma. Sluit dat programma en start Wegi Domino opnieuw.\n\nPort ${PORT} is already in use by another program. Close it and start Wegi Domino again.`);
    app.quit();
    return;
  }
  await createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  app.quit();
});
