// Landed desktop shell (Electron main process). Steam ships these packaged folders.
//
// The game is the web build (root `npm run build` -> dist/), copied into ./app at desktop build time.
// Browsers block ES modules and import maps on file://, so the game is served from a privileged
// custom scheme instead: app://landed/index.html. Nothing is loaded from the network: every
// non-app:// request is cancelled, and a strict CSP is sent with every response.
//
// Environment / command line:
//   --windowed         start in a 1280x720 window instead of fullscreen (Steam launch option friendly)
//   LANDED_SMOKE=1     boot test: load the game, wait for window.G, exit 0 (or 1 on error/timeout)
//   LANDED_STEAM=1     start Steamworks outside Steam (local test, with the Steam client running and signed in)
//   LANDED_STEAM_OVERLAY=1  force the GPU switches the Steam overlay needs (see steamOverlaySwitches)
'use strict';

const { app, BrowserWindow, Menu, ipcMain, protocol, session } = require('electron');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

const SCHEME = 'app';
const HOST = 'landed';
const ORIGIN = `${SCHEME}://${HOST}`;
const START_URL = `${ORIGIN}/index.html`;
const GAME_ROOT = path.join(__dirname, 'app'); // inside app.asar when packaged; fs is asar-aware
const BACKGROUND = '#8ec5f0'; // html/body background in style.css, so there's no white flash
const SMOKE = process.env.LANDED_SMOKE === '1';
const SMOKE_TIMEOUT_MS = 60_000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
};

// Must run before `ready`: makes app:// behave like https (standard origin, secure context, fetch,
// module scripts, V8 code cache).
protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true } },
]);

// --- Steam ---------------------------------------------------------------------------------------
// Steamworks (achievements and stats) through steamworks.js, a prebuilt native module kept out of app.asar
// (electron-builder.json asarUnpack). It only starts when Steam launched the game (Steam sets SteamGameId /
// SteamAppId), or when forced with LANDED_STEAM=1 for a local test with the Steam client running. Off Steam it is never
// even loaded, and the page gets no `steam` bridge, so the game runs exactly as before. Never during the boot test.
//
// The page reaches it only through three fixed IPC channels (see the Bridge section and preload.js), with every name
// and number checked here; the client object itself never leaves this file.
const STEAM_APP_ID = 5991850; // Beyond Landing on Steamworks
const UNDER_STEAM = Boolean(process.env.SteamGameId || process.env.SteamAppId);
const WANT_STEAM = !SMOKE && (UNDER_STEAM || process.env.LANDED_STEAM === '1');
const STEAM_ACH = /^ACH_[A-Z0-9_]{1,48}$/; // achievement API names (src/achievements.js `steam`)
const STEAM_STAT = /^STAT_[A-Z0-9_]{1,48}$/; // stat API names (src/achievements.js `stat`, SCORE_STATS)
const STEAM_MAX_NAMES = 64;
const STEAM_STAT_MAX = 2 ** 31 - 1; // Steam's INT stats are 32-bit signed
const STEAM_STORE_EVERY_MS = 10_000; // Valve asks games not to store stats more often than they need to

let steamworks = null; // the module, once loaded
let steam = null; // the client, while Steamworks runs

function loadSteamworks() {
  if (steamworks || !WANT_STEAM) return steamworks;
  try {
    steamworks = require('steamworks.js');
  } catch (err) {
    console.warn(`[steam] steamworks.js not available here: ${err && err.message}`);
  }
  return steamworks;
}

// The Steam overlay injects into the GPU process; Chromium's out-of-process GPU and (on Windows) DirectComposition stop
// it from drawing. steamworks.js applies the switches it documents for Electron and keeps the window repainting so the
// overlay updates. They cost a little stability/perf, so only under Steam (or with LANDED_STEAM_OVERLAY=1).
function steamOverlaySwitches() {
  if (!UNDER_STEAM && process.env.LANDED_STEAM_OVERLAY !== '1') return;
  const sw = loadSteamworks();
  if (sw) {
    try { sw.electronEnableSteamOverlay(); return; } catch (err) { console.warn(`[steam] overlay setup failed: ${err && err.message}`); }
  }
  app.commandLine.appendSwitch('in-process-gpu');
  if (process.platform === 'win32') app.commandLine.appendSwitch('disable-direct-composition');
}
steamOverlaySwitches();

// Called once in app.whenReady(), before the window opens: true when Steamworks is running.
function startSteam() {
  const sw = loadSteamworks();
  if (!sw) return false;
  try {
    steam = sw.init(STEAM_APP_ID);
    console.log(`[steam] Steamworks started for app ${STEAM_APP_ID}`);
    return true;
  } catch (err) {
    // Steam isn't running, or this account doesn't own the app: play on without it.
    console.warn(`[steam] Steamworks did not start: ${err && err.message}`);
    steam = null;
    return false;
  }
}

function steamAchievement(name) {
  if (!steam || typeof name !== 'string' || !STEAM_ACH.test(name)) return;
  try {
    if (!steam.achievement.isActivated(name)) steam.achievement.activate(name);
  } catch (err) {
    console.warn(`[steam] achievement ${name} failed: ${err && err.message}`);
  }
}

// Stats only go up: the game's counts and bests are lifetime ones, and a fresh install (empty local save) mustn't
// lower what Steam already has. Unknown names are refused by Steam itself (setInt returns false).
let storeTimer = null;
let storeDirty = false;
function storeSteamStats() {
  storeTimer = null;
  if (!steam || !storeDirty) return;
  storeDirty = false;
  try { steam.stats.store(); } catch (err) { console.warn(`[steam] storing stats failed: ${err && err.message}`); }
}
function steamStats(values) {
  if (!steam || !values || typeof values !== 'object' || Array.isArray(values)) return;
  const entries = Object.entries(values);
  if (entries.length > STEAM_MAX_NAMES) return;
  for (const [name, v] of entries) {
    if (!STEAM_STAT.test(name) || !Number.isInteger(v) || v < 0 || v > STEAM_STAT_MAX) continue;
    try {
      const have = steam.stats.getInt(name);
      if (have !== null && have >= v) continue;
      if (steam.stats.setInt(name, v)) storeDirty = true;
    } catch (err) {
      console.warn(`[steam] stat ${name} failed: ${err && err.message}`);
    }
  }
  if (storeDirty && !storeTimer) storeTimer = setTimeout(storeSteamStats, STEAM_STORE_EVERY_MS);
}

// Steam Cloud: the whole save is one file (src/cloudsave.js builds it from the game's localStorage). Steam uploads it
// when the game quits and downloads it before the next start, on any computer. Needs the byte quota and file count set
// in Steamworks (App Admin, Steam Cloud); while those are unset, or the player turned Steam Cloud off, it is skipped.
const CLOUD_FILE = 'landed-save.json';
const CLOUD_MAX_CHARS = 512 * 1024; // the same limit as src/cloudsave.js; the Steamworks quota should be 1 MB
function cloudOn() {
  try { return Boolean(steam && steam.cloud.isEnabledForAccount() && steam.cloud.isEnabledForApp()); } catch { return false; }
}
function cloudLoad() {
  if (!cloudOn()) return null;
  try { return steam.cloud.fileExists(CLOUD_FILE) ? steam.cloud.readFile(CLOUD_FILE) : null; } catch (err) {
    console.warn(`[steam] reading the cloud save failed: ${err && err.message}`);
    return null;
  }
}
// Only a snapshot shaped like the game's ({ v: 1, at, keys: {} }), within the size limit, is written.
function cloudSave(text) {
  if (typeof text !== 'string' || text.length > CLOUD_MAX_CHARS || !cloudOn()) return false;
  try {
    const s = JSON.parse(text);
    if (!s || s.v !== 1 || !Number.isFinite(s.at) || !s.keys || typeof s.keys !== 'object' || Array.isArray(s.keys)) return false;
  } catch { return false; }
  try { return steam.cloud.writeFile(CLOUD_FILE, text) === true; } catch (err) {
    console.warn(`[steam] writing the cloud save failed: ${err && err.message}`);
    return false;
  }
}

// Headless boot test: software WebGL, since CI machines have no GPU. Not on macOS: SwiftShader
// runs on Vulkan there and fails to start on CI VMs, while the default Metal backend works.
if (SMOKE && process.platform !== 'darwin') {
  app.commandLine.appendSwitch('use-gl', 'angle');
  app.commandLine.appendSwitch('use-angle', 'swiftshader');
  app.commandLine.appendSwitch('enable-unsafe-swiftshader');
}

// --- Content Security Policy ---------------------------------------------------------------------
// The import map is an inline <script>; it is allowed by hash (computed from the shipped
// index.html at startup, so it follows any change to the map). No remote origins at all: the
// desktop build is fully offline (the Google Fonts link is stripped at build time; the game has a
// font fallback). Inline styles stay allowed because the UI sets style attributes from JS.
async function buildCsp() {
  // The HTML parser turns CRLF into LF before hashing an inline script, so do the same: a Windows
  // checkout (core.autocrlf) ships index.html with CRLF line endings.
  const html = (await fs.readFile(path.join(GAME_ROOT, 'index.html'), 'utf8')).replace(/\r\n?/g, '\n');
  const hashes = [];
  for (const m of html.matchAll(/<script\b(?![^>]*\bsrc\s*=)[^>]*>([\s\S]*?)<\/script>/gi)) {
    hashes.push(`'sha256-${crypto.createHash('sha256').update(m[1], 'utf8').digest('base64')}'`);
  }
  return [
    "default-src 'self'",
    `script-src 'self' ${hashes.join(' ')}`.trim(),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "frame-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; ');
}

// --- app:// file server --------------------------------------------------------------------------
// Serves files strictly from GAME_ROOT. Anything else (other host, traversal, directories,
// missing files, non-GET) is a plain 404/405.
function makeHandler(csp) {
  const headers = (type) => ({
    'content-type': type,
    'content-security-policy': csp,
    'x-content-type-options': 'nosniff',
    'cross-origin-opener-policy': 'same-origin',
  });
  const notFound = () => new Response('Not found', { status: 404, headers: headers('text/plain; charset=utf-8') });

  return async (request) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', { status: 405, headers: headers('text/plain; charset=utf-8') });
    }
    let rel;
    try {
      const url = new URL(request.url);
      if (url.host !== HOST) return notFound();
      rel = decodeURIComponent(url.pathname);
    } catch {
      return notFound(); // malformed URL or percent-encoding
    }
    if (rel.includes('\0')) return notFound();
    if (rel.endsWith('/')) rel += 'index.html';

    const file = path.resolve(GAME_ROOT, '.' + rel); // rel starts with '/'
    const inside = path.relative(GAME_ROOT, file);
    if (!inside || inside.startsWith('..') || path.isAbsolute(inside)) return notFound();

    try {
      const stat = await fs.stat(file);
      if (!stat.isFile()) return notFound();
      const body = request.method === 'HEAD' ? null : await fs.readFile(file);
      const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
      return new Response(body, { status: 200, headers: headers(type) });
    } catch {
      return notFound();
    }
  };
}

const isAppUrl = (url) => typeof url === 'string' && (url === ORIGIN || url.startsWith(ORIGIN + '/'));

// --- Hardening for every webContents -------------------------------------------------------------
app.on('web-contents-created', (_event, contents) => {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', (event, url) => { if (!isAppUrl(url)) event.preventDefault(); });
  contents.on('will-redirect', (event, url) => { if (!isAppUrl(url)) event.preventDefault(); });
  contents.on('will-attach-webview', (event) => event.preventDefault());
});

function hardenSession(ses) {
  // Fullscreen is the only permission the game can use; everything else is refused.
  const allowed = new Set(['fullscreen']);
  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    callback(allowed.has(permission) && isAppUrl(details.requestingUrl || wc.getURL()));
  });
  ses.setPermissionCheckHandler((_wc, permission, requestingOrigin) => allowed.has(permission) && requestingOrigin === ORIGIN);
  ses.setDevicePermissionHandler(() => false);

  // Offline only: cancel every request that isn't app://, data: or blob: (DevTools aside).
  ses.webRequest.onBeforeRequest((details, callback) => {
    let proto = '';
    try { proto = new URL(details.url).protocol; } catch { /* unparsable URL: cancel below */ }
    const ok = proto === `${SCHEME}:` || proto === 'data:' || proto === 'blob:' || proto === 'devtools:';
    if (!ok && SMOKE) console.log(`[smoke] blocked request: ${details.url}`);
    callback({ cancel: !ok });
  });
}

// --- Window --------------------------------------------------------------------------------------
let win = null;

function toggleFullscreen() {
  if (win && !win.isDestroyed()) win.setFullScreen(!win.isFullScreen());
}

function createWindow() {
  // Games start fullscreen; `--windowed` (e.g. a Steam launch option) and the boot test don't.
  const fullscreen = !SMOKE && !process.argv.includes('--windowed');
  win = new BrowserWindow({
    width: 1280,
    height: 720,
    minWidth: 640,
    minHeight: 360,
    fullscreen,
    show: false,
    title: 'Landed',
    backgroundColor: BACKGROUND,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
      devTools: !app.isPackaged,
      backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required',
      additionalArguments: steam ? ['--landed-steam'] : [], // the preload adds window.landedDesktop.steam only then
    },
  });
  win.once('ready-to-show', () => win.show());
  win.on('closed', () => { win = null; });

  // F11 everywhere, Alt+Enter on Windows/Linux, Ctrl+Cmd+F on macOS: toggle fullscreen.
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const mac = process.platform === 'darwin';
    if (input.key === 'F11' || (!mac && input.alt && input.key === 'Enter') || (mac && input.meta && input.control && input.key.toLowerCase() === 'f')) {
      event.preventDefault();
      toggleFullscreen();
    }
  });

  if (SMOKE) attachSmokeTest(win);
  win.loadURL(START_URL);
  return win;
}

// --- Bridge (see preload.js) ---------------------------------------------------------------------
// Fixed channels only, and only from our own page's main frame.
function fromApp(event) {
  const frame = event.senderFrame;
  return Boolean(win && event.sender === win.webContents && frame && frame === event.sender.mainFrame && isAppUrl(frame.url));
}
ipcMain.on('landed:quit', (event) => { if (fromApp(event)) app.quit(); });
ipcMain.on('landed:toggle-fullscreen', (event) => { if (fromApp(event)) toggleFullscreen(); });
// Steam (only while Steamworks runs; the preload exposes them only then). One name, a list of names, or { name: n }.
ipcMain.on('landed:steam-unlock', (event, name) => { if (fromApp(event)) steamAchievement(name); });
ipcMain.on('landed:steam-sync', (event, names) => {
  if (!fromApp(event) || !Array.isArray(names) || names.length > STEAM_MAX_NAMES) return;
  for (const name of names) steamAchievement(name);
});
ipcMain.on('landed:steam-stats', (event, values) => { if (fromApp(event)) steamStats(values); });
// Steam Cloud. load is synchronous so the save is in place before the game reads it; save is synchronous only when the
// page waits for it (closing), otherwise fire and forget.
ipcMain.on('landed:cloud-load', (event) => { event.returnValue = fromApp(event) ? cloudLoad() : null; });
ipcMain.on('landed:cloud-save', (event, text) => {
  const ok = fromApp(event) && cloudSave(text);
  event.returnValue = ok; // only read by sendSync
});

// --- Boot test (LANDED_SMOKE=1) ------------------------------------------------------------------
function attachSmokeTest(w) {
  const errors = [];
  let finished = false;
  const finish = (code, message) => {
    if (finished) return;
    finished = true;
    console.log(`[smoke] ${code === 0 ? 'PASS' : 'FAIL'}: ${message}`);
    for (const e of errors) console.log(`[smoke]   ${e}`);
    app.exit(code);
  };
  const timer = setTimeout(() => finish(1, `window.G not ready after ${SMOKE_TIMEOUT_MS / 1000}s`), SMOKE_TIMEOUT_MS);

  const wc = w.webContents;
  wc.on('console-message', ({ level, message, lineNumber, sourceId }) => {
    if (level === 'error') errors.push(`console: ${message} (${sourceId}:${lineNumber})`);
  });
  wc.on('preload-error', (_e, p, error) => errors.push(`preload-error (${p}): ${error}`));
  wc.on('did-fail-load', (_e, code, desc, url, isMainFrame) => { if (isMainFrame) errors.push(`did-fail-load ${code} ${desc} ${url}`); });
  wc.on('render-process-gone', (_e, details) => finish(1, `renderer gone: ${details.reason}`));

  wc.on('did-finish-load', async () => {
    try {
      const probe = `(() => ({
        g: typeof window.G === 'object' && window.G !== null,
        chunks: window.G && window.G.terrain && window.G.terrain.chunks ? window.G.terrain.chunks.size : null,
        bridge: !!(window.landedDesktop && window.landedDesktop.isDesktop === true
          && typeof window.landedDesktop.quit === 'function' && typeof window.landedDesktop.toggleFullscreen === 'function'),
        platform: window.landedDesktop && window.landedDesktop.platform,
        webgl: !!document.createElement('canvas').getContext('webgl2'),
      }))()`;
      let state;
      for (;;) {
        state = await wc.executeJavaScript(probe);
        // Ready = the game state exists and, if the world has terrain chunks, some were built.
        if (state.g && (state.chunks === null || state.chunks > 0)) break;
        if (errors.length) break;
        await new Promise((r) => setTimeout(r, 250));
      }
      await new Promise((r) => setTimeout(r, 1500)); // let late errors surface
      clearTimeout(timer);
      const summary = `window.G=${state.g} chunks=${state.chunks} bridge=${state.bridge} platform=${state.platform} webgl2=${state.webgl}`;
      if (errors.length) finish(1, `errors during boot (${summary})`);
      else if (!state.bridge) finish(1, `window.landedDesktop bridge missing (${summary})`);
      else finish(0, summary);
    } catch (err) {
      finish(1, `probe failed: ${err && err.message}`);
    }
  });
}

// --- Lifecycle -----------------------------------------------------------------------------------
// One copy of the game at a time (the boot test skips this so it can't silently exit 0).
if (!SMOKE && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });

  app.whenReady().then(async () => {
    // No menu bar on Windows/Linux. macOS keeps a minimal one so Cmd+Q / Cmd+H / fullscreen work.
    Menu.setApplicationMenu(process.platform === 'darwin'
      ? Menu.buildFromTemplate([{ role: 'appMenu' }, { label: 'View', submenu: [{ role: 'togglefullscreen' }] }, { role: 'windowMenu' }])
      : null);

    hardenSession(session.defaultSession);
    protocol.handle(SCHEME, makeHandler(await buildCsp()));
    startSteam();
    createWindow();
  }).catch((err) => {
    console.error(err);
    app.exit(1);
  });

  // It's a game: closing the window quits, on macOS too.
  app.on('window-all-closed', () => app.quit());
  // Stats still waiting for their next store go to Steam before the game closes.
  app.on('before-quit', () => { if (storeTimer) clearTimeout(storeTimer); storeSteamStats(); });
}
