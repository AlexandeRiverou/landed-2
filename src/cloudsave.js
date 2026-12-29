// Steam Cloud saves (desktop build under Steam only). The game keeps its progress in about 25 localStorage entries
// (landed.* and landed-*, written by each module on its own). Under Steam, electron/preload.js adds
// `window.landedDesktop.steam.cloud = { load(), save(text, now) }`, which reads and writes one Steam Cloud file
// (landed-save.json, see electron/main.js). This module:
//   - at boot, before any other module reads localStorage (it is main.js's first import), takes the cloud copy when it
//     is newer than what this computer last sent or took (another computer played since), and
//   - while playing, sends a snapshot of every landed entry when one changed (every few seconds, and when the window
//     hides or closes); Steam uploads the file when the game quits.
// Off Steam, in a browser and on the web build, there is no `cloud` and none of this runs: saves stay on the device.
//
// Which copy wins: the newest snapshot (its `at` time). The one exception is a computer that has never synced but
// already has progress (played before Steam Cloud was on): there the bigger save wins, since it holds more progress, and
// the save it replaced is kept on this computer under landed.cloud-backup. Neither landed.cloud nor landed.cloud-backup
// is ever sent.
const cloud = window.landedDesktop?.steam?.cloud ?? null;

export const CLOUD_VERSION = 1;
const MARK_KEY = 'landed.cloud'; // { at }: the snapshot this computer last sent or took
const BACKUP_KEY = 'landed.cloud-backup'; // the local save a cloud copy replaced on a first sync
const OLD_KEYS = new Set(['loop-de-whoops-best']); // the game's old name: progression.js still reads it
const SAVE_EVERY_MS = 5000;
export const CLOUD_MAX_CHARS = 512 * 1024; // electron/main.js refuses anything bigger

export const isCloudKey = (k) => typeof k === 'string' && k !== MARK_KEY && k !== BACKUP_KEY && (k.startsWith('landed') || OLD_KEYS.has(k));

function localEntries() {
  const out = {};
  try {
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (isCloudKey(k)) keys.push(k); }
    for (const k of keys.sort()) out[k] = localStorage.getItem(k);
  } catch { /* storage unavailable */ }
  return out;
}

const size = (entries) => Object.entries(entries).reduce((n, [k, v]) => n + k.length + v.length, 0);

function readMark() {
  try { const m = JSON.parse(localStorage.getItem(MARK_KEY) || 'null'); return Number.isFinite(m?.at) ? m.at : 0; } catch { return 0; }
}
function writeMark(at) { try { localStorage.setItem(MARK_KEY, JSON.stringify({ at })); } catch { /* storage unavailable */ } }

// A cloud snapshot is { v: 1, at: <ms>, keys: { name: string } }; anything else is ignored.
export function parseSnapshot(text) {
  if (typeof text !== 'string' || !text || text.length > CLOUD_MAX_CHARS) return null;
  let s;
  try { s = JSON.parse(text); } catch { return null; }
  if (!s || s.v !== CLOUD_VERSION || !Number.isFinite(s.at) || s.at <= 0 || !s.keys || typeof s.keys !== 'object' || Array.isArray(s.keys)) return null;
  const keys = {};
  for (const [k, v] of Object.entries(s.keys)) if (isCloudKey(k) && typeof v === 'string') keys[k] = v;
  return { at: s.at, keys };
}

function take(snap, local) {
  try {
    for (const k of Object.keys(local)) if (!(k in snap.keys)) localStorage.removeItem(k);
    for (const [k, v] of Object.entries(snap.keys)) localStorage.setItem(k, v);
  } catch { return false; }
  return true;
}

export const cloudSave = {
  on: !!cloud,
  took: false, // the boot took the cloud copy
  sent: 0, // snapshots sent this session
  lastAt: 0,
  last: '', // the entries last sent or taken, as JSON
  timer: 0,

  boot() {
    let remote = null;
    try { remote = parseSnapshot(cloud.load()); } catch { /* Steam Cloud unreachable: play on the local save */ }
    const local = localEntries(), mark = readMark();
    this.lastAt = mark;
    if (remote) {
      const firstSync = mark === 0 && Object.keys(local).length > 0;
      const newer = remote.at > mark && (!firstSync || size(remote.keys) >= size(local));
      if (newer && take(remote, local)) {
        if (firstSync) { try { localStorage.setItem(BACKUP_KEY, JSON.stringify(local)); } catch { /* storage unavailable */ } }
        this.took = true;
        this.lastAt = remote.at;
        this.last = JSON.stringify(localEntries());
        writeMark(remote.at);
      }
    }
    this.timer = setInterval(() => this.flush(), SAVE_EVERY_MS);
    addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') this.flush(true); });
    addEventListener('pagehide', () => this.flush(true));
    addEventListener('beforeunload', () => this.flush(true));
  },

  // Sends the snapshot when an entry changed since the last one. `now` waits for Steam (closing, hiding).
  flush(now = false) {
    if (!cloud) return false;
    const entries = localEntries(), body = JSON.stringify(entries);
    if (body === this.last) return false;
    const at = Math.max(Date.now(), this.lastAt + 1);
    const text = JSON.stringify({ v: CLOUD_VERSION, at, keys: entries });
    if (text.length > CLOUD_MAX_CHARS) return false;
    let ok = false;
    try { ok = cloud.save(text, now) !== false; } catch { ok = false; }
    if (!ok) return false;
    this.last = body;
    this.lastAt = at;
    this.sent++;
    writeMark(at);
    return true;
  },
};

if (cloud) cloudSave.boot();
