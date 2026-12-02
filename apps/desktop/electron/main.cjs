const { app, BrowserWindow, Menu, net, protocol, session } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { randomBytes } = require('node:crypto');
const { readFile } = require('node:fs/promises');

const DIST = path.join(__dirname, '..', 'dist');
// Only honoured in an unpackaged run, so an environment variable cannot repoint the installed app.
const devUrl = app.isPackaged ? undefined : process.env.SOS_DEV_URL;
const appOrigin = devUrl ? new URL(devUrl).origin : 'app://sos';

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }]);

function createWindow() {
  const window = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    backgroundColor: '#0E1712',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, webviewTag: false }
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(`${appOrigin}/`)) event.preventDefault();
  });
  window.loadURL(devUrl ?? 'app://sos/index.html');
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  protocol.handle('app', async (request) => {
    const url = new URL(request.url);
    const file = path.normalize(path.join(DIST, decodeURIComponent(url.pathname)));
    if (url.host !== 'sos' || !file.startsWith(DIST + path.sep)) return new Response('Not found', { status: 404 });
    if (path.basename(file) === 'index.html') {
      // A fresh style nonce for every load, written into both the CSP and the tag the renderer reads.
      const html = (await readFile(file, 'utf8')).replaceAll('__CSP_NONCE__', randomBytes(18).toString('base64'));
      return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } });
    }
    return net.fetch(pathToFileURL(file).toString());
  });
  // Only new-signal notifications and writing (never reading) the clipboard, for the copy buttons.
  const allowed = new Set(['notifications', 'clipboard-sanitized-write']);
  session.defaultSession.setPermissionRequestHandler((_contents, permission, done) => done(allowed.has(permission)));
  createWindow();
});

app.on('window-all-closed', () => app.quit());
