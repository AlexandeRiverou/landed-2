// Page flip (campaign): moving on to another chapter's land turns the screen over like a sketchbook page. A picture of
// the land you leave is laid over the whole screen as a page (paper edge, spiral binding down the left), the new land
// is built under it, and the page turns over to the left round that binding, shading as it goes, revealing the new land
// and its chapter card beneath. It's short (PAGEFLIP.hold + PAGEFLIP.turn s) and runs on real time in CSS: the game
// never waits for it, and it lets clicks and taps through. With reduced motion the page just fades.
// main.js flyCampaign plays it when a chapter starts in a land other than the one on screen (NEXT CHAPTER, or another
// chapter picked from the Game Over card); a retry in the same land, a free flight, the World Map warp and the
// next-land portal don't flip. The developer menu's 📄 Page flip plays it on demand.
export const PAGEFLIP = { hold: 0.25, turn: 0.75, fade: 0.4, width: 1280 }; // s flat, s turning, s fade (reduced motion), px wide picture

export class PageFlip {
  constructor(G) {
    this.G = G;
    this.count = 0;       // flips played (tests)
    this.active = false;  // a page is on screen
    this.timer = 0;
    this.el = document.createElement('div');
    this.el.id = 'pageflip';
    this.el.className = 'hidden';
    this.el.setAttribute('aria-hidden', 'true');
    this.page = document.createElement('div');
    this.page.className = 'pf-page';
    this.pic = document.createElement('canvas');
    this.pic.className = 'pf-pic';
    const shade = document.createElement('div');
    shade.className = 'pf-shade';
    const rings = document.createElement('div');
    rings.className = 'pf-rings';
    this.page.append(this.pic, shade, rings);
    this.el.append(this.page);
    document.body.append(this.el);
  }

  // The land on screen now, into the page's picture. A WebGL canvas can be copied right after a render, in the same
  // task, so render once and copy. False if it can't be (no renderer, a lost context): the page shows plain paper.
  capture() {
    const G = this.G, src = G.renderer?.domElement;
    try {
      if (!src || !src.width) return false;
      G.renderer.render(G.portals?.active ? G.portals.scene : G.scene, G.camera);
      const w = Math.min(PAGEFLIP.width, src.width), h = Math.max(1, Math.round(w * src.height / src.width));
      this.pic.width = w; this.pic.height = h;
      this.pic.getContext('2d').drawImage(src, 0, 0, w, h);
      return true;
    } catch { return false; }
  }

  // Lay the page over the screen and turn it. Call before the new land is built, so the picture is of the old one.
  play() {
    const calm = !!this.G.comfort?.reducedMotion;
    this.shot = this.capture();
    this.pic.classList.toggle('hidden', !this.shot);
    clearTimeout(this.timer);
    const el = this.el;
    el.classList.remove('hidden', 'turn', 'fade');
    el.style.setProperty('--pf-hold', `${PAGEFLIP.hold}s`);
    el.style.setProperty('--pf-turn', `${calm ? PAGEFLIP.fade : PAGEFLIP.turn}s`);
    void el.offsetWidth; // restart the animation
    el.classList.add(calm ? 'fade' : 'turn');
    this.active = true;
    this.count++;
    const a = this.G.audio; // paper: a crisp lift, then a soft slap as it lands
    a?.noise?.(0.18, { vol: 0.06, freq: 5200, delay: PAGEFLIP.hold }); a?.noise?.(0.12, { vol: 0.08, freq: 900, delay: PAGEFLIP.hold + 0.55 });
    this.timer = setTimeout(() => this.stop(), (PAGEFLIP.hold + (calm ? PAGEFLIP.fade : PAGEFLIP.turn)) * 1000 + 60);
  }

  stop() {
    clearTimeout(this.timer);
    this.el.classList.add('hidden');
    this.el.classList.remove('turn', 'fade');
    this.active = false;
  }
}
