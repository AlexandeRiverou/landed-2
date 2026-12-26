// Painting the land (story campaign, campaign.js). Grumbleglobe has drained a chapter's land of its colour: the ground,
// the trees and houses (terrain props) and the water are drawn washed out (WASH), and the plane paints them back in a
// circle under it as it flies low. Where the paint is down the colour shows again; once the land's boss falls the
// colour washes back over everything in a ring from where you are (RESTORE).
//
// The paint lives in one small texture laid over the world in tiles (PAINT.size texels, PAINT.cell m each, repeating
// every size × cell m): a fragment shader reads it by world position, so it costs a texture read per pixel and stays
// put when chunks rebuild. Only materials marked `userData.wash` (the terrain, its props, the water) take part: the
// plane, enemies, bosses, set pieces and the sky keep their colours. Free flights never see any of it (WASH 0).
import * as THREE from 'three';

// size/cell: the paint texture; reach: m above the ground the plane still paints from (any normal flying height);
// rMax/rMin: brush radius (m) at ground level and at `reach`; ahead: m in front of the plane the brush is centred, so
// the fresh colour shows on screen; wash: how washed out unpainted land is (0 none, 1 fully gray); upload: s between
// texture uploads while painting; ring: m/s the colour spreads back once a chapter is won; fade: s it takes after that.
export const PAINT = { size: 512, cell: 8, reach: 1000, rMax: 110, rMin: 85, ahead: 90, wash: 0.82, upload: 0.08, ring: 450, fade: 4 };

const N = PAINT.size;
const data = new Uint8Array(N * N);
// Three rolls Math.random for a texture's id: roll it from a fixed stream of its own, so loading this module shifts no
// roll the game makes after it (the world seed at boot comes out as it would without the campaign).
const tex = (() => {
  const main = Math.random;
  Math.random = () => 0.5;
  try { return new THREE.DataTexture(data, N, N, THREE.RedFormat, THREE.UnsignedByteType); } finally { Math.random = main; }
})();
tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
tex.magFilter = tex.minFilter = THREE.LinearFilter;
tex.needsUpdate = true;

// Shared uniforms (every washed material points at these objects, so one change reaches all of them).
export const WASH = { value: 0 };
const MAP = { value: tex };
const TILE = { value: N * PAINT.cell };
export const RESTORE = { value: new THREE.Vector3(0, 0, -1) }; // x, z, ring radius (m); negative: no ring

// World position of the vertex, before curve.js bends it (the same view-to-world step as its BEND).
export const WASH_VERTEX = `
  { vec3 pw = transpose(mat3(viewMatrix)) * (mvPosition.xyz - viewMatrix[3].xyz); vPaintXZ = pw.xz; }`;
const WASH_FRAGMENT = `
  if (uWash > 0.001) {
    float paintC = texture2D(uPaintMap, vPaintXZ / uPaintTile).r;
    float back = uRestore.z > 0.0 ? 1.0 - smoothstep(uRestore.z - 80.0, uRestore.z, length(vPaintXZ - uRestore.xy)) : 0.0;
    float w = uWash * (1.0 - max(paintC, back));
    float lum = dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114));
    gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(vec3(lum), vec3(0.6, 0.62, 0.66), 0.3), w);
  }`;

// curve.js's onBeforeCompile calls this for a washed material (after it has put WASH_VERTEX in the vertex shader).
export function addWash(shader) {
  if (!shader.fragmentShader.includes('#include <fog_fragment>')) return;
  shader.uniforms.uWash = WASH;
  shader.uniforms.uPaintMap = MAP;
  shader.uniforms.uPaintTile = TILE;
  shader.uniforms.uRestore = RESTORE;
  shader.vertexShader = `varying vec2 vPaintXZ;\n${shader.vertexShader}`;
  shader.fragmentShader = `uniform float uWash;\nuniform sampler2D uPaintMap;\nuniform float uPaintTile;\nuniform vec3 uRestore;\nvarying vec2 vPaintXZ;\n${shader.fragmentShader
    .replace('#include <fog_fragment>', `${WASH_FRAGMENT}\n#include <fog_fragment>`)}`;
}

export function washable(material) { material.userData.wash = true; return material; }

// The paint itself: stamps, coverage and the restore ring.
export class Paint {
  constructor() {
    this.dirty = false;
    this.uploadT = 0;
    this.ringT = -1; // s since the colour started coming back; -1: not yet
  }

  // Paint a soft circle of radius r (m) at (x, z). Returns the square metres newly painted.
  stamp(x, z, r) {
    const c = PAINT.cell, cx = x / c, cz = z / c, rc = r / c;
    let gained = 0;
    for (let j = Math.floor(cz - rc); j <= Math.ceil(cz + rc); j++) {
      for (let i = Math.floor(cx - rc); i <= Math.ceil(cx + rc); i++) {
        const d = Math.hypot(i + 0.5 - cx, j + 0.5 - cz) / rc;
        if (d >= 1) continue;
        const v = Math.round(255 * Math.min(1, (1 - d) * 3)); // a soft rim
        const k = (((j % N) + N) % N) * N + (((i % N) + N) % N);
        if (v > data[k]) { gained += v - data[k]; data[k] = v; }
      }
    }
    if (gained) this.dirty = true;
    return (gained / 255) * c * c;
  }

  // Rub the paint out of a circle of radius r (m) at (x, z), the reverse of stamp: the middle back to washed out, a
  // soft rim (eraser gremlins, gremlins.js). Returns the square metres of paint lost.
  erase(x, z, r) {
    const c = PAINT.cell, cx = x / c, cz = z / c, rc = r / c;
    let lost = 0;
    for (let j = Math.floor(cz - rc); j <= Math.ceil(cz + rc); j++) {
      for (let i = Math.floor(cx - rc); i <= Math.ceil(cx + rc); i++) {
        const d = Math.hypot(i + 0.5 - cx, j + 0.5 - cz) / rc;
        if (d >= 1) continue;
        const v = Math.round(255 * Math.max(0, (d - 0.6) / 0.4)); // the most paint left here
        const k = (((j % N) + N) % N) * N + (((i % N) + N) % N);
        if (v < data[k]) { lost += data[k] - v; data[k] = v; }
      }
    }
    if (lost) this.dirty = true;
    return (lost / 255) * c * c;
  }

  // How much of the circle round (x, z) is painted (0-1): tests and the HUD's "fresh land" hint read it.
  coverage(x, z, r = 30) {
    const c = PAINT.cell, cx = x / c, cz = z / c, rc = r / c;
    let sum = 0, n = 0;
    for (let j = Math.floor(cz - rc); j <= Math.ceil(cz + rc); j++) {
      for (let i = Math.floor(cx - rc); i <= Math.ceil(cx + rc); i++) {
        if (Math.hypot(i + 0.5 - cx, j + 0.5 - cz) >= rc) continue;
        sum += data[(((j % N) + N) % N) * N + (((i % N) + N) % N)] / 255; n++;
      }
    }
    return n ? sum / n : 0;
  }

  // A washed-out land (wash on), no paint yet.
  start() {
    data.fill(0);
    tex.needsUpdate = true;
    this.dirty = false;
    this.ringT = -1;
    RESTORE.value.set(0, 0, -1);
    WASH.value = PAINT.wash;
  }

  // Back to full colour at once (out of the campaign).
  off() {
    WASH.value = 0;
    this.ringT = -1;
    RESTORE.value.set(0, 0, -1);
  }

  // The chapter is won: the colour spreads back from (x, z), then the wash fades out.
  restore(x, z) {
    this.ringT = 0;
    RESTORE.value.set(x, z, 1);
  }

  update(dt) {
    this.uploadT -= dt;
    if (this.dirty && this.uploadT <= 0) { tex.needsUpdate = true; this.dirty = false; this.uploadT = PAINT.upload; }
    if (this.ringT >= 0 && WASH.value > 0) {
      this.ringT += dt;
      RESTORE.value.z = 1 + this.ringT * PAINT.ring;
      if (this.ringT > PAINT.fade) WASH.value = Math.max(0, WASH.value - dt * 0.5);
    }
  }
}
