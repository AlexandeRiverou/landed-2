// The Photo Album: every Photo Mode shot is kept on this device (IndexedDB, newest MAX), so the player can look back
// at them, save one again or delete it. Opened from 🖼️ PHOTOS on the title card, 🖼️ ALBUM (L, or View on a pad) in
// Photo Mode, or by clicking the print that slides in after a snap. If IndexedDB is unavailable (a private window,
// blocked storage) the album still works for this visit, in memory.
const DB = 'landed-photos', STORE = 'shots';
const MAX = 40;          // shots kept; the oldest go first
const THUMB_W = 360;     // px: album thumbnails (JPEG)
const SURE_MS = 3000;    // a DELETE asks "SURE?" for this long

const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const when = (at) => new Date(at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export class Gallery {
  constructor(G) {
    this.G = G;
    this.items = [];          // newest first: { id, name, w, h, filter, zone, at, blob, thumb }
    this.urls = new Map();    // object URLs per blob, made on demand and revoked when an item goes
    this.view = -1;           // index of the shot shown large, or -1 for the grid
    this.btns = [];
    this.build();
    const row = document.querySelector('#title .menu-row');
    if (row) row.append(this.button());
    this.ready = this.load();
  }

  // ---------- storage ----------

  db() {
    if (!this.dbp) {
      this.dbp = new Promise((res, rej) => {
        if (!globalThis.indexedDB) { rej(new Error('no IndexedDB')); return; }
        const r = indexedDB.open(DB, 1);
        r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
    }
    return this.dbp;
  }

  async load() {
    try {
      const db = await this.db();
      const all = await req(db.transaction(STORE).objectStore(STORE).getAll());
      this.items = all.filter((s) => s && s.blob).sort((a, b) => b.at - a.at);
    } catch { this.memory = true; }
    this.refresh();
  }

  // Keep a new shot (called by Photo Mode once its PNG is made).
  async add(blob, meta) {
    await this.ready;
    const rec = { ...meta, at: Date.now(), blob, thumb: await thumbnail(blob) };
    try {
      if (this.memory) throw new Error('memory only');
      const db = await this.db();
      rec.id = await req(db.transaction(STORE, 'readwrite').objectStore(STORE).add(rec));
    } catch { rec.id = `m${Date.now()}-${Math.random().toString(36).slice(2, 6)}`; }
    this.items.unshift(rec);
    while (this.items.length > MAX) await this.remove(this.items[this.items.length - 1].id);
    if (this.view >= 0) this.view++; // the shot on screen moved down one
    this.refresh();
    if (this.isOpen()) this.fill();
    return rec;
  }

  async remove(id) {
    const i = this.items.findIndex((s) => s.id === id);
    if (i < 0) return;
    const [s] = this.items.splice(i, 1);
    for (const b of [s.blob, s.thumb]) { const u = this.urls.get(b); if (u) { URL.revokeObjectURL(u); this.urls.delete(b); } }
    if (typeof id === 'number') {
      try { const db = await this.db(); await req(db.transaction(STORE, 'readwrite').objectStore(STORE).delete(id)); } catch { /* gone for this visit anyway */ }
    }
    this.refresh();
  }

  url(blob) {
    if (!this.urls.has(blob)) this.urls.set(blob, URL.createObjectURL(blob));
    return this.urls.get(blob);
  }

  get count() { return this.items.length; }

  // ---------- the panel ----------

  button() {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'menu-btn photos-btn';
    b.addEventListener('click', () => this.open());
    this.btns.push(b);
    return b;
  }

  refresh() { for (const b of this.btns) b.textContent = `🖼️ PHOTOS · ${this.count}`; }

  build() {
    const el = (this.panel = document.createElement('div'));
    el.id = 'gallery';
    el.className = 'overlay menu-panel hidden';
    el.innerHTML = `<div class="card gallery-card">
      <h2>🖼️ Photo Album</h2>
      <p class="panel-sub"></p>
      <div class="panel-list gl-grid"></div>
      <div class="gl-view hidden">
        <div class="gl-frame"><img alt=""><button type="button" class="gl-nav gl-prev" aria-label="Previous photo">‹</button><button type="button" class="gl-nav gl-next" aria-label="Next photo">›</button></div>
        <div class="gl-meta"></div>
        <div class="gl-actions">
          <button type="button" class="gl-btn gl-save">⬇ SAVE</button>
          <button type="button" class="gl-btn gl-del">🗑 DELETE</button>
          <button type="button" class="gl-btn gl-all">▦ ALL PHOTOS</button>
        </div>
      </div>
      <button type="button" class="panel-back">BACK</button>
    </div>`;
    const q = (s) => el.querySelector(s);
    this.el = { sub: q('.panel-sub'), grid: q('.gl-grid'), view: q('.gl-view'), img: q('.gl-view img'), meta: q('.gl-meta'), del: q('.gl-del'),
      prev: q('.gl-prev'), next: q('.gl-next'), back: q('.panel-back') };
    this.el.back.addEventListener('click', () => this.close());
    q('.gl-all').addEventListener('click', () => this.show(-1));
    q('.gl-save').addEventListener('click', () => this.save());
    this.el.del.addEventListener('click', () => this.del());
    this.el.prev.addEventListener('click', () => this.step(-1));
    this.el.next.addEventListener('click', () => this.step(1));
    el.addEventListener('click', (e) => { if (e.target === el) this.close(); });
    document.addEventListener('keydown', (e) => {
      if (!this.isOpen()) return;
      if (e.code === 'Escape') { this.back(); e.preventDefault(); }
      else if (this.view >= 0 && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) { this.step(e.code === 'ArrowLeft' ? -1 : 1); e.preventDefault(); }
      else if (this.view >= 0 && e.code === 'Delete') { this.del(); e.preventDefault(); }
      e.stopPropagation(); // the game's (and Photo Mode's) keys sleep while the album is open
    }, true);
    document.body.append(el);
  }

  isOpen() { return !this.panel.classList.contains('hidden'); }

  // at: a shot to open straight onto (the print just taken), or the grid.
  async open(at = -1) {
    this.G.hangar?.close?.();
    this.G.postcards?.close?.();
    if (this.G.achievements?.isOpen?.()) this.G.achievements.close();
    if (this.G.controls?.isOpen?.()) this.G.controls.close();
    this.opener = document.activeElement;
    this.panel.classList.remove('hidden');
    await this.ready;
    this.show(Math.min(at, this.count - 1));
    this.el.back.focus({ preventScroll: true });
  }

  close() {
    if (!this.isOpen()) return;
    this.panel.classList.add('hidden');
    this.view = -1;
    this.opener?.focus?.({ preventScroll: true });
    this.opener?.blur?.();
    this.opener = null;
  }

  // Esc / B: from a big photo back to the grid, from the grid out.
  back() { if (this.view >= 0) this.show(-1); else this.close(); }

  show(i) { this.view = i; this.fill(); }

  step(d) {
    if (this.view < 0 || !this.count) return;
    this.show((this.view + d + this.count) % this.count);
  }

  fill() {
    const n = this.count, v = this.view;
    this.el.sub.textContent = !n ? 'No photos yet. Press V mid-flight (📷 on the pause card, or Y on a paused pad) and snap one.'
      : `${n} photo${n === 1 ? '' : 's'} kept on this device · newest first${n >= MAX ? ` · the oldest go after ${MAX}` : ''}`;
    this.el.grid.classList.toggle('hidden', v >= 0);
    this.el.view.classList.toggle('hidden', v < 0);
    clearTimeout(this.sureTimer);
    this.el.del.textContent = '🗑 DELETE'; this.el.del.classList.remove('sure');
    if (v < 0) {
      this.el.grid.replaceChildren(...this.items.map((s, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'gl-thumb';
        b.title = `${s.name} · ${when(s.at)}`;
        const img = document.createElement('img');
        img.alt = `Photo ${i + 1}`;
        img.src = this.url(s.thumb || s.blob);
        const cap = document.createElement('span');
        cap.textContent = when(s.at);
        b.append(img, cap);
        b.addEventListener('click', () => this.show(i));
        return b;
      }));
      return;
    }
    const s = this.items[v];
    this.el.img.src = this.url(s.blob);
    this.el.img.alt = s.name;
    this.el.meta.textContent = [when(s.at), s.zone, s.filter && `🎨 ${s.filter}`, `${s.w}×${s.h}`, `${v + 1} / ${n}`].filter(Boolean).join(' · ');
    this.el.prev.classList.toggle('hidden', n < 2);
    this.el.next.classList.toggle('hidden', n < 2);
  }

  // Download the shot on screen again (the first copy went when it was taken).
  save() {
    const s = this.items[this.view];
    if (!s) return;
    const a = document.createElement('a');
    a.href = this.url(s.blob); a.download = s.name;
    document.body.append(a); a.click(); a.remove();
  }

  // DELETE, then SURE? within 3 s.
  async del() {
    const s = this.items[this.view], b = this.el.del;
    if (!s) return;
    if (!b.classList.contains('sure')) {
      b.classList.add('sure'); b.textContent = '🗑 SURE?';
      clearTimeout(this.sureTimer);
      this.sureTimer = setTimeout(() => { b.classList.remove('sure'); b.textContent = '🗑 DELETE'; }, SURE_MS);
      return;
    }
    await this.remove(s.id);
    this.show(this.count ? Math.min(this.view, this.count - 1) : -1);
  }
}

// A small JPEG for the grid; the full PNG if the browser can't make one.
async function thumbnail(blob) {
  try {
    const bmp = await createImageBitmap(blob);
    const w = Math.min(THUMB_W, bmp.width), h = Math.round((bmp.height * w) / bmp.width);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d').drawImage(bmp, 0, 0, w, h);
    bmp.close?.();
    return (await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.85))) || blob;
  } catch { return blob; }
}
