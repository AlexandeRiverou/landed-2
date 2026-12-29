// Landed desktop bridge. Runs sandboxed with context isolation: the page only ever sees this small,
// fixed API on window.landedDesktop, never ipcRenderer or Node. Each function maps to one fixed IPC
// channel handled in main.js.
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// Steam: only when main.js started Steamworks (it passes --landed-steam). Off Steam there is no `steam` at all, so the
// game's achievements stay local (src/achievements.js). main.js checks every name and number again.
const steam = process.argv.includes('--landed-steam') ? Object.freeze({
  unlock: (name) => { if (typeof name === 'string') ipcRenderer.send('landed:steam-unlock', name); },
  sync: (names) => { if (Array.isArray(names)) ipcRenderer.send('landed:steam-sync', names.filter((n) => typeof n === 'string')); },
  stats: (values) => {
    if (!values || typeof values !== 'object') return;
    const clean = {};
    for (const [k, v] of Object.entries(values)) if (typeof k === 'string' && Number.isInteger(v)) clean[k] = v;
    ipcRenderer.send('landed:steam-stats', clean);
  },
  // Steam Cloud: one save file (src/cloudsave.js). load() gives its text or null; save(text, now) writes it, waiting for
  // the write only when `now` (the window is closing or hiding).
  cloud: Object.freeze({
    load: () => { const t = ipcRenderer.sendSync('landed:cloud-load'); return typeof t === 'string' ? t : null; },
    save: (text, now) => {
      if (typeof text !== 'string') return false;
      if (now) return ipcRenderer.sendSync('landed:cloud-save', text) === true;
      ipcRenderer.send('landed:cloud-save', text);
      return true;
    },
  }),
}) : undefined;

contextBridge.exposeInMainWorld('landedDesktop', Object.freeze({
  isDesktop: true,
  platform: process.platform,
  quit: () => ipcRenderer.send('landed:quit'),
  toggleFullscreen: () => ipcRenderer.send('landed:toggle-fullscreen'),
  ...(steam ? { steam } : {}),
}));
