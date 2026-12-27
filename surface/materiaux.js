// ============================================================================
//  Ashar IV : matériaux partagés et outils de géométrie (fusion par matériau)
// ============================================================================
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { fogify } from './ciel.js';
import { NOEUDS } from '../rendu.js';
const SN = NOEUDS ? await import('./surface-tsl.js') : null;   // WebGPU : shaders de la surface en TSL

import { mulberry32 } from './site.js';

// textures partagées avec la station (base = racine du site) : vaisseau/tex (coques), tex/f (façades), tex/g (sols)
const dir = n => /_(nor|arl)$/.test(n) ? 'vaisseau/tex/' : /^(concrete_wall_008|rectangular_facade_tiles)$/.test(n) ? 'tex/f/' : 'tex/g/';
const PHOTOS = {   // clé : [fichier, sRVB]
  sand: ['coast_sand_01_diff', true], sandN: ['coast_sand_01_nor_gl'],
  rock: ['brown_mud_rocks_01_diff', true], rockN: ['brown_mud_rocks_01_nor_gl'],
  cliff: ['aerial_rocks_02_diff', true], cliffN: ['aerial_rocks_02_nor_gl'],
  conc: ['concrete_tiles_02_diff', true], concN: ['concrete_tiles_02_nor_gl'],
  hullN: ['hull_nor'], hullR: ['hull_arl'], wornN: ['worn_nor'], wornR: ['worn_arl'],
  corrN: ['corrug_nor'], corrR: ['corrug_arl'], ribN: ['ribbed_nor'], ribR: ['ribbed_arl'],
  wall: ['concrete_wall_008', true], facade: ['rectangular_facade_tiles', true], pav: ['concrete_pavers_02_diff', true], pavN: ['concrete_pavers_02_nor_gl'],
};
// géologie à grande échelle et relief fin du sol (blender/colonie_sol.py)
const SOL = { geo: 'sol_geo', relief: 'sol_relief', pierre: 'sol_roche_c', pierreN: 'sol_roche_n' };
const urlPhoto = (base, n) => base + dir(n) + n + '.jpg', urlSol = (base, n) => base + 'modeles/colonie/materiaux/' + n + '.webp';
// adresses de ces textures, pour le préchargement (fichiersColonie, surface.js)
export const fichiersTextures = (base) => [...Object.values(PHOTOS).map(([n]) => urlPhoto(base, n)), ...Object.values(SOL).map(n => urlSol(base, n))];

export function loadTextures(THREE, ANISO, base, own) {
  const L = new THREE.TextureLoader(); const ps = [];
  const ld = (n, srgb) => { let t; ps.push(new Promise(res => { t = L.load(urlPhoto(base, n), res, undefined, e => { console.warn('surface : texture manquante', n, e); res(); }); }));
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = ANISO; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    own.tex.add(t); return t; };
  const T = {};
  for (const [k, [n, srgb]] of Object.entries(PHOTOS)) T[k] = ld(n, srgb);
  for (const [k, n] of Object.entries(SOL)) { const t = T[k] = L.load(urlSol(base, n), undefined, undefined, e => console.warn('surface : texture manquante', n, e)); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = ANISO; own.tex.add(t); }
  T.pierre.colorSpace = THREE.SRGBColorSpace;
  T.rockC = T.rock; T.ready = Promise.all(ps);
  return T;
}

// ---------------------------------------------------------------- textures procédurales
function canvasTex(THREE, ANISO, own, w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = ANISO; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; own.tex.add(t); return t;
}
// façade : 16 m × 16 m, étages de 3,5 m, fenêtres de 1,6 × 1,1 m
function windowMaps(THREE, ANISO, own) {
  const r = mulberry32(33), lit = [];
  for (let i = 0; i < 400; i++) lit.push(r());
  const draw = (emis) => (g, w, h) => {
    g.fillStyle = emis ? '#000' : '#8d8780'; g.fillRect(0, 0, w, h);
    if (!emis) { for (let i = 0; i < 90; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '60,50,45' : '200,190,175'},${0.05 + r() * 0.08})`; g.fillRect(r() * w, r() * h, 6 + r() * 60, 2 + r() * 30); } }
    const fx = w / 16, fy = h / 16; let k = 0;
    for (let fl = 0; fl < 4; fl++) for (let c = 0; c < 6; c++) {
      const x = (c * 16 / 6 + 0.55) * fx, y = (fl * 4 + 1.4) * fy, ww = 1.6 * fx, hh = 1.2 * fy, v = lit[k++];
      if (emis) { if (v < 0.62) { const warm = v < 0.45; g.fillStyle = warm ? `rgb(255,${190 + v * 60 | 0},${120 + v * 80 | 0})` : 'rgb(190,220,255)'; g.globalAlpha = 0.55 + v * 0.7; g.fillRect(x, y, ww, hh); g.globalAlpha = 1; } }
      else { g.fillStyle = '#1b1d22'; g.fillRect(x - 2, y - 2, ww + 4, hh + 4); g.fillStyle = '#2b3442'; g.fillRect(x, y, ww, hh); }
    }
    if (!emis) { g.fillStyle = 'rgba(40,40,40,0.5)'; for (let fl = 0; fl < 4; fl++) g.fillRect(0, (fl * 4 + 3.4) * fy, w, 3); }
  };
  return { map: canvasTex(THREE, ANISO, own, 512, 512, draw(false)), emis: canvasTex(THREE, ANISO, own, 512, 512, draw(true)) };
}
// façade à bandeaux vitrés continus (acier sombre, vitrage horizontal), 16 m × 16 m
function stripMaps(THREE, ANISO, own) {
  const r = mulberry32(77), lit = []; for (let i = 0; i < 200; i++) lit.push(r());
  const draw = emis => (g, w, h) => {
    const fy = h / 16, fx = w / 16; g.fillStyle = emis ? '#000' : '#5d5a57'; g.fillRect(0, 0, w, h);
    if (!emis) for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '40,34,30' : '170,150,130'},${0.05 + r() * 0.07})`; g.fillRect(r() * w, r() * h, 10 + r() * 80, 3 + r() * 20); }
    let k = 0;
    for (let fl = 0; fl < 4; fl++) { const y = (fl * 4 + 1.3) * fy, hh = 1.0 * fy;
      if (!emis) { g.fillStyle = '#20262e'; g.fillRect(0, y, w, hh); g.fillStyle = '#3a3633'; for (let x = 0; x < 16; x += 2) g.fillRect(x * fx, y, 3, hh); }
      else for (let x = 0; x < 16; x += 2) { const v = lit[k++]; if (v < 0.58) { g.fillStyle = v < 0.4 ? `rgb(255,${200 + v * 50 | 0},${140 + v * 60 | 0})` : 'rgb(200,226,255)'; g.globalAlpha = 0.5 + v * 0.8; g.fillRect(x * fx + 3, y, 2 * fx - 3, hh); g.globalAlpha = 1; } } }
    if (!emis) { g.fillStyle = 'rgba(200,120,50,0.8)'; g.fillRect(0, 15.4 * fy, w, 0.25 * fy); }
  };
  return { map: canvasTex(THREE, ANISO, own, 512, 512, draw(false)), emis: canvasTex(THREE, ANISO, own, 512, 512, draw(true)) };
}
function stripeTex(THREE, ANISO, own) { // bandes de sécurité jaune/noir
  return canvasTex(THREE, ANISO, own, 128, 128, (g, w, h) => { g.fillStyle = '#d6a21a'; g.fillRect(0, 0, w, h); g.fillStyle = '#1a1a1a'; for (let i = -2; i < 4; i++) { g.beginPath(); g.moveTo(i * 64, h); g.lineTo(i * 64 + 32, h); g.lineTo(i * 64 + 32 + h, 0); g.lineTo(i * 64 + h, 0); g.fill(); } });
}

// ---------------------------------------------------------------- jeu de matériaux
export function makeMaterials(THREE, ANISO, atmo, T, own) {
  const M = {};
  const std = (key, o, extra) => { const m = fogify(new THREE.MeshStandardMaterial(o), atmo, extra); m.userData.key = key; own.mat.add(m); M[key] = m; return m; };
  const win = windowMaps(THREE, ANISO, own);
  std('blanc', { color: 0xd6d1c8, roughness: 0.62, metalness: 0.15, normalMap: T.hullN, roughnessMap: T.hullR, normalScale: new THREE.Vector2(0.6, 0.6) });
  std('gris', { color: 0x77736d, roughness: 0.55, metalness: 0.55, normalMap: T.wornN, roughnessMap: T.wornR });
  std('sombre', { color: 0x2b2c2f, roughness: 0.5, metalness: 0.6, normalMap: T.ribN, normalScale: new THREE.Vector2(0.5, 0.5) });
  std('orange', { color: 0xb95a1c, roughness: 0.6, metalness: 0.2, normalMap: T.wornN, roughnessMap: T.wornR });
  std('jaune', { color: 0xc9951a, roughness: 0.55, metalness: 0.2, normalMap: T.wornN, roughnessMap: T.wornR });
  std('beton', { color: 0xb49c86, map: T.conc, normalMap: T.concN, roughness: 0.92 });
  std('tole', { color: 0xa39d92, roughness: 0.5, metalness: 0.5, normalMap: T.corrN, roughnessMap: T.corrR });
  std('regolithe', { color: new THREE.Color(1.05, 0.78, 0.62), map: T.sand, normalMap: T.sandN, roughness: 1.0 });
  std('radiateur', { color: 0x3a3e44, roughness: 0.35, metalness: 0.8, normalMap: T.ribN });
  std('cable', { color: 0x4a4744, roughness: 0.45, metalness: 0.7 });
  std('fenetres', { color: 0xffffff, map: win.map, emissive: 0xffffff, emissiveMap: win.emis, emissiveIntensity: 1, roughness: 0.45, metalness: 0.2 });
  const strip = stripMaps(THREE, ANISO, own);
  std('fenetresB', { color: 0xffffff, map: strip.map, emissive: 0xffffff, emissiveMap: strip.emis, emissiveIntensity: 1, roughness: 0.4, metalness: 0.45 });
  std('betonmur', { color: 0xc4ab92, map: T.wall, normalMap: T.concN, roughness: 0.9 });
  std('panneaux', { color: 0xd8cfc4, map: T.facade, normalMap: T.hullN, roughness: 0.6, metalness: 0.1 });
  std('dalles', { color: 0xbba48e, map: T.pav, normalMap: T.pavN, roughness: 0.85 });
  std('ruban', { color: 0x2a2826, roughness: 0.3, metalness: 0.75, normalMap: T.ribN, normalScale: new THREE.Vector2(0.4, 0.4) });
  std('flash', { color: 0x222222, emissive: new THREE.Color(1, 1, 1), emissiveIntensity: 0 });
  std('puits', { color: 0x9fb4c0, emissive: new THREE.Color(1.0, 0.8, 0.55), emissiveIntensity: 0.2, roughness: 0.08, metalness: 0.3 });
  std('combi', { color: 0xe7e2da, roughness: 0.7, metalness: 0.05 });
  std('visiere', { color: 0x120d08, emissive: new THREE.Color(1.0, 0.7, 0.35), emissiveIntensity: 0.3, roughness: 0.05, metalness: 0.8 });
  // panneaux de signalisation : un atlas (8 lignes de texte), lumineux la nuit
  const SIGN_TXT = ['PORT-ANCRE', 'ASCENSEUR · QUAI PASSAGERS', 'BAIE DE CHARGEMENT 1', 'BAIE DE CHARGEMENT 2', 'FORUM', 'HYDROPONIE', 'SAS · PRESSURISÉ', 'CENTRALE HE-3'];
  const signDraw = emis => (g, w, h) => { const rh = h / 8; g.fillStyle = emis ? '#000' : '#1d1a18'; g.fillRect(0, 0, w, h);
    SIGN_TXT.forEach((t, i) => { const y = i * rh; if (!emis) { g.fillStyle = '#2b2622'; g.fillRect(6, y + 6, w - 12, rh - 12); g.fillStyle = '#e07a2c'; g.fillRect(6, y + rh - 14, w - 12, 6); }
      g.fillStyle = emis ? '#ffd9a8' : '#f2e8dc'; g.font = `600 ${Math.round(rh * 0.5)}px Sora, system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      let fs = Math.round(rh * 0.5); while (g.measureText(t).width > w - 40 && fs > 10) { fs -= 2; g.font = `600 ${fs}px Sora, system-ui, sans-serif`; } g.fillText(t, w / 2, y + rh * 0.46); }); };
  std('signes', { color: 0xffffff, map: canvasTex(THREE, ANISO, own, 1024, 1024, signDraw(false)), emissive: 0xffffff, emissiveMap: canvasTex(THREE, ANISO, own, 1024, 1024, signDraw(true)), emissiveIntensity: 0.5, roughness: 0.5 });
  M.SIGN_TXT = SIGN_TXT;
  // régolithe fritté imprimé en couches (coques d'habitat) : stries horizontales de 0,4 m
  const fritTex = canvasTex(THREE, ANISO, own, 256, 256, (g, w, h) => { const r = mulberry32(9); g.fillStyle = '#a2704e'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 8) { g.fillStyle = `rgba(${60 + r() * 40},${35 + r() * 25},${20 + r() * 15},0.35)`; g.fillRect(0, y + 5, w, 3); g.fillStyle = 'rgba(255,220,190,0.08)'; g.fillRect(0, y, w, 2); }
    for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '40,24,14' : '220,180,150'},${0.06 + r() * 0.1})`; g.fillRect(r() * w, r() * h, 1 + r() * 4, 1 + r() * 3); } });
  std('fritte', { color: 0xffffff, map: fritTex, normalMap: T.sandN, normalScale: new THREE.Vector2(0.6, 0.6), roughness: 0.95 });
  std('hublot', { color: 0x10161c, emissive: new THREE.Color(1.0, 0.78, 0.5), emissiveIntensity: 0.1, roughness: 0.1, metalness: 0.5 });
  std('cultures', { color: 0x3f6a2a, emissive: new THREE.Color(0.55, 0.2, 0.5), emissiveIntensity: 0.4, roughness: 0.85 });
  std('serre', { color: 0x3a2b3a, emissive: new THREE.Color(1.0, 0.32, 0.78), emissiveIntensity: 1, roughness: 0.15, metalness: 0.1 });
  std('vegetal', { color: 0x4c6b2e, emissive: new THREE.Color(0.2, 0.32, 0.1), emissiveIntensity: 0.3, roughness: 0.9 });
  std('lampe', { color: 0x222222, emissive: new THREE.Color(1.0, 0.78, 0.5), emissiveIntensity: 4 });
  std('lampeB', { color: 0x222222, emissive: new THREE.Color(0.65, 0.85, 1.0), emissiveIntensity: 4 });
  std('rouge', { color: 0x220000, emissive: new THREE.Color(1.0, 0.08, 0.04), emissiveIntensity: 6 });
  std('vert', { color: 0x002200, emissive: new THREE.Color(0.1, 1.0, 0.3), emissiveIntensity: 4 });
  std('bandes', { color: 0xffffff, map: stripeTex(THREE, ANISO, own), roughness: 0.6 });
  // verre des dômes : structure géodésique dessinée par le shader (coordonnées barycentriques)
  const glass = std('verre', { color: 0x9fb0b8, emissive: new THREE.Color(1.0, 0.72, 0.45), emissiveIntensity: 0, roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.6 }, sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 bary; varying vec3 vBary;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvBary=bary;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vBary;')
      .replace('#include <alphamap_fragment>', `#include <alphamap_fragment>
        float eb=min(min(vBary.x,vBary.y),vBary.z); float fw=fwidth(eb); float fr=1.0-smoothstep(0.018,0.018+fw*1.5,eb);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.32,0.32,0.34),fr); diffuseColor.a=mix(diffuseColor.a,1.0,fr);`);
  });
  if (NOEUDS) SN.verreNoeuds(glass);
  glass.userData.noAO = true;
  // flamme des navettes et halos : additifs
  M.flamme = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.6, 1.2), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }); own.mat.add(M.flamme);
  M.vitre = std('vitre', { color: 0x1c242c, roughness: 0.08, metalness: 0.4, envMapIntensity: 1.5 });
  return M;
}

// ---------------------------------------------------------------- géométrie
export function worldUV(g, tile = 4) {
  const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    let u, v; if (ay >= ax && ay >= az) { u = p.getX(i); v = p.getZ(i); } else if (ax >= az) { u = p.getZ(i); v = p.getY(i); } else { u = p.getX(i); v = p.getY(i); }
    uv[i * 2] = u / tile; uv[i * 2 + 1] = v / tile;
  }
  g.setAttribute('uv', new THREE_BA(uv, 2)); return g;
}
let THREE_BA = null;

// regroupe des géométries par matériau, puis fusionne : un seul appel de dessin par matériau et par lot
export class Batch {
  constructor(THREE, M, own) { this.T = THREE; this.M = M; this.own = own; this.parts = {}; THREE_BA = THREE.BufferAttribute; this.m4 = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.e = new THREE.Euler(); }
  add(key, geo, x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    const T = this.T; let g = geo.index ? geo.toNonIndexed() : geo.clone();
    this.e.set(rx, ry, rz, 'YXZ'); this.q.setFromEuler(this.e); this.m4.compose(new T.Vector3(x, y, z), this.q, new T.Vector3(sx, sy, sz));
    g.applyMatrix4(this.m4);
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'bary') g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    (this.parts[key] ||= []).push(g); return this;
  }
  addM(key, geo, m4) { let g = geo.index ? geo.toNonIndexed() : geo.clone(); g.applyMatrix4(m4); for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'bary') g.deleteAttribute(k); (this.parts[key] ||= []).push(g); return this; }
  build(name, tiles = {}) {
    const group = new this.T.Group(); group.name = name;
    for (const [key, list] of Object.entries(this.parts)) {
      if (!list.length) continue;
      const hasB = list.some(g => g.attributes.bary); if (hasB) list.forEach(g => { if (!g.attributes.bary) g.setAttribute('bary', new this.T.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(0.33), 3)); });
      const g = mergeGeometries(list, false); list.forEach(x => x.dispose());
      worldUV(g, tiles[key] || 4); g.computeBoundingSphere(); this.own.geo.add(g);
      const m = new this.T.Mesh(g, this.M[key]); m.name = name + ':' + key;
      const tr = this.M[key].transparent || key.startsWith('lampe') || key === 'rouge' || key === 'vert' || key === 'flash';
      m.castShadow = !tr; m.receiveShadow = !tr; group.add(m);
    }
    this.parts = {};
    return group;
  }
}
// boîte : sans les faces du dessus et du dessous (pour les façades) ou seulement elles
export function boxParts(THREE, w, h, d) {
  const b = new THREE.BoxGeometry(w, h, d), idx = b.index.array, sides = [], caps = [];
  for (const gr of b.groups) { const arr = gr.materialIndex === 2 || gr.materialIndex === 3 ? caps : sides; for (let i = gr.start; i < gr.start + gr.count; i++) arr.push(idx[i]); }
  const mk = list => { const g = b.clone(); g.setIndex(list); g.clearGroups(); return g.toNonIndexed(); };
  const out = { sides: mk(sides), caps: mk(caps) }; b.dispose(); return out;
}
// coordonnées barycentriques (pour le verre géodésique)
export function addBary(THREE, g) {
  g = g.index ? g.toNonIndexed() : g; const n = g.attributes.position.count, b = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) b[i * 3 + (i % 3)] = 1; g.setAttribute('bary', new THREE.BufferAttribute(b, 3)); return g;
}
// demi-sphère géodésique
export function geoDome(THREE, R, detail = 3) {
  const ico = new THREE.IcosahedronGeometry(R, detail), p = ico.attributes.position, keep = [];
  for (let i = 0; i < p.count; i += 3) { const y = Math.min(p.getY(i), p.getY(i + 1), p.getY(i + 2)); if (y > -R * 0.02) for (let k = 0; k < 3; k++) keep.push(p.getX(i + k), Math.max(0, p.getY(i + k)), p.getZ(i + k)); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(keep, 3)); g.computeVertexNormals(); ico.dispose();
  return addBary(THREE, g);
}
