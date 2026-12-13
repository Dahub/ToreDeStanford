// ============================================================================
//  Atelier de la flotte de guerre : Marine Confédérale d'Ashar (MCA)
//
//  getAtelier({THREE, ANISO, onProgress, texBase}) → A   (un seul atelier partagé par toute la flotte)
//  · textures et matériaux construits UNE fois (kit.js : photos CC0 + tuiles procédurales), partagés
//    par tous les vaisseaux : la mémoire GPU ne grandit pas avec le nombre de bâtiments
//  · A.forge({name, seed, uvS}) → F : constructeur d'UN vaisseau (géométrie propre, feux, tourelles,
//    LOD, tuyères) ; F.ship({info, focus}) renvoie l'objet standard {group, update, dispose, ready, setThrust, stats}
//  · coques en sections lissées à facettes (loft), blindage en plaques biseautées, marquages en atlas
//  Le compteur de références libère l'atelier quand le dernier vaisseau est détruit.
//  Nécessite kit.js (copie inchangée de ../vaisseau/kit.js) et tex/ dans le même dossier.
// ============================================================================
import { makeKit, mulberry32 } from './kit.js';
export { mulberry32 };

export const NAVY = { name: "Marine Confédérale d'Ashar", sigle: 'MCA' };
// équipage de la flotte : chaque bâtiment a son bandeau de nom et son grand numéro dans l'atlas commun
export const ROSTER = [
  { key: 'inebranlable', name: 'INÉBRANLABLE', code: 'PVL', num: '01' },
  { key: 'hallebarde', name: 'HALLEBARDE', code: 'CL', num: '11' },
  { key: 'pertuisane', name: 'PERTUISANE', code: 'CL', num: '12' },
  { key: 'rapiere', name: 'RAPIÈRE', code: 'DS', num: '21' },
  { key: 'estoc', name: 'ESTOC', code: 'DS', num: '22' },
  { key: 'dague', name: 'DAGUE', code: 'DS', num: '23' },
  { key: 'fleuret', name: 'FLEURET', code: 'DS', num: '24' },
  { key: 'abondance', name: 'ABONDANCE', code: 'RA', num: '31' },
];
export const rosterIndex = key => Math.max(0, ROSTER.findIndex(r => r.key === key));

const LABELS = ['BLINDAGE 3', 'NE PAS MARCHER', "TRAPPE D'ACCÈS", 'SAS 12', 'MUNITIONS', 'DANGER · ZONE DE TIR', 'ÉVENT', "POINT D'ANCRAGE",
  'CÂBLE HT', 'INSPECTION', 'COMPARTIMENT 7', 'VANNE B', 'ÉVACUATION', 'EXTINCTEUR', 'CAPTEUR', 'NE PAS PERCER', 'MCA', 'SOUTE 4'];

// ------------------------------------------------------------------ petite algèbre sur tableaux [x,y,z]
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(a[0], a[1], a[2]);
const nrm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const vec = { sub, add, mul, dot, cross, len, nrm, lerp };

// ------------------------------------------------------------------ constructeur de géométrie à facettes (non indexée, couleurs par sommet)
export class GB {
  constructor(THREE, S = 64) { this.T = THREE; this.S = S; this.p = []; this.n = []; this.uv = []; this.c = []; }
  get count() { return this.p.length / 3; }
  _v(p, n, uv, c) { this.p.push(p[0], p[1], p[2]); this.n.push(n[0], n[1], n[2]); this.uv.push(uv[0], uv[1]); this.c.push(c[0], c[1], c[2]); }
  // quadrilatère a b c d (sens trigonométrique vu de l'extérieur) ; inside : point intérieur pour orienter la normale
  quad(a, b, c, d, uv = [[0, 0], [1, 0], [1, 1], [0, 1]], col = [1, 1, 1], inside = null, inward = false) {
    let n = cross(sub(c, a), sub(d, b));
    if (len(n) < 1e-9) return;
    n = nrm(n);
    if (inside) {
      const ctr = mul(add(add(a, b), add(c, d)), 0.25); let s = dot(n, sub(ctr, inside)); if (inward) s = -s;
      if (s < 0) { [b, d] = [d, b]; uv = [uv[0], uv[3], uv[2], uv[1]]; n = mul(n, -1); }
    }
    this._v(a, n, uv[0], col); this._v(b, n, uv[1], col); this._v(c, n, uv[2], col);
    this._v(a, n, uv[0], col); this._v(c, n, uv[2], col); this._v(d, n, uv[3], col);
  }
  tri(a, b, c, uv = [[0, 0], [1, 0], [0, 1]], col = [1, 1, 1]) {
    const n = nrm(cross(sub(b, a), sub(c, a))); this._v(a, n, uv[0], col); this._v(b, n, uv[1], col); this._v(c, n, uv[2], col);
  }
  // pavé orienté : centre de la face inférieure c, repère (ex, ey, ez) orthonormé, ez = normale extérieure
  // o.bevel : biseau du dessus ; o.region : [x,y,w,h] de l'atlas 2048 pour la face supérieure ; o.bottom : face inférieure
  slab(c, ex, ey, ez, sx, sy, sz, o = {}) {
    const S = o.S ?? this.S, b = Math.min(o.bevel ?? 0, sx * 0.3, sy * 0.3, sz * 0.8), hx = sx / 2, hy = sy / 2, col = o.col || [1, 1, 1];
    const P = (x, y, z) => add(add(add(c, mul(ex, x)), mul(ey, y)), mul(ez, z));
    const ou = o.ou ?? 0, ov = o.ov ?? 0, R = o.region;
    const uvT = (x, y) => R ? [(R[0] + (x / sx + 0.5) * R[2]) / 2048, 1 - (R[1] + (0.5 - y / sy) * R[3]) / 2048] : [ou + x / S, ov + y / S];
    const zt = sz, zb = sz - b, ix = hx - b, iy = hy - b;
    // dessus
    this.quad(P(-ix, -iy, zt), P(ix, -iy, zt), P(ix, iy, zt), P(-ix, iy, zt), [uvT(-ix, -iy), uvT(ix, -iy), uvT(ix, iy), uvT(-ix, iy)], col);
    // biseaux
    if (b > 0.01) {
      this.quad(P(-hx, -hy, zb), P(hx, -hy, zb), P(ix, -iy, zt), P(-ix, -iy, zt), [uvT(-hx, -hy), uvT(hx, -hy), uvT(ix, -iy), uvT(-ix, -iy)], col);
      this.quad(P(hx, -hy, zb), P(hx, hy, zb), P(ix, iy, zt), P(ix, -iy, zt), [uvT(hx, -hy), uvT(hx, hy), uvT(ix, iy), uvT(ix, -iy)], col);
      this.quad(P(hx, hy, zb), P(-hx, hy, zb), P(-ix, iy, zt), P(ix, iy, zt), [uvT(hx, hy), uvT(-hx, hy), uvT(-ix, iy), uvT(ix, iy)], col);
      this.quad(P(-hx, hy, zb), P(-hx, -hy, zb), P(-ix, -iy, zt), P(-ix, iy, zt), [uvT(-hx, hy), uvT(-hx, -hy), uvT(-ix, -iy), uvT(-ix, iy)], col);
    }
    // flancs (UV en mètres)
    const s0 = ou, h = zb / S;
    if (zb > 0.01) {
      this.quad(P(-hx, -hy, 0), P(hx, -hy, 0), P(hx, -hy, zb), P(-hx, -hy, zb), [[s0, 0], [s0 + sx / S, 0], [s0 + sx / S, h], [s0, h]], col);
      this.quad(P(hx, -hy, 0), P(hx, hy, 0), P(hx, hy, zb), P(hx, -hy, zb), [[s0, 0], [s0 + sy / S, 0], [s0 + sy / S, h], [s0, h]], col);
      this.quad(P(hx, hy, 0), P(-hx, hy, 0), P(-hx, hy, zb), P(hx, hy, zb), [[s0, 0], [s0 + sx / S, 0], [s0 + sx / S, h], [s0, h]], col);
      this.quad(P(-hx, hy, 0), P(-hx, -hy, 0), P(-hx, -hy, zb), P(-hx, hy, zb), [[s0, 0], [s0 + sy / S, 0], [s0 + sy / S, h], [s0, h]], col);
    }
    if (o.bottom) this.quad(P(-hx, hy, 0), P(hx, hy, 0), P(hx, -hy, 0), P(-hx, -hy, 0), [[0, 0], [1, 0], [1, 1], [0, 1]], col);
  }
  geo() {
    const T = this.T, g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2)); g.setAttribute('color', new T.Float32BufferAttribute(this.c, 3));
    g.computeBoundingSphere(); return g;
  }
}

// ------------------------------------------------------------------ sections de coque
// contour à 8 sommets (sens trigonométrique vu de +Z) : flancs verticaux, chanfreins haut/bas, ponts plats
// w : demi-largeur au maître-bau ; wt/wb : demi-largeur du pont / de la quille ; ht/hb : hauteur du pont / de la quille (hb < 0)
// hs/hbs : hauteurs où commencent les chanfreins ; x0/y0 : décalage
export function sec(z, { w, wt = w * 0.7, wb = w * 0.6, ht, hb, hs = ht * 0.55, hbs = hb * 0.55, x0 = 0, y0 = 0 }) {
  return { z, p: [[w, hbs], [w, hs], [wt, ht], [-wt, ht], [-w, hs], [-w, hbs], [-wb, hb], [wb, hb]].map(([x, y]) => [x + x0, y + y0]) };
}
// section décalée vers l'intérieur de d mètres (décalage exact des arêtes, polygone convexe)
export function inset(S, d) {
  const n = S.p.length, c = S.p.reduce((a, q) => [a[0] + q[0] / n, a[1] + q[1] / n], [0, 0]);
  const lines = [];
  for (let k = 0; k < n; k++) {
    const a = S.p[k], b = S.p[(k + 1) % n]; let dx = b[0] - a[0], dy = b[1] - a[1]; const l = Math.hypot(dx, dy);
    if (l < 1e-6) { lines.push(null); continue; }
    dx /= l; dy /= l; let nx = -dy, ny = dx; if (nx * (c[0] - a[0]) + ny * (c[1] - a[1]) < 0) { nx = -nx; ny = -ny; }
    lines.push({ p: [a[0] + nx * d, a[1] + ny * d], d: [dx, dy], n: [nx, ny] });
  }
  const p = S.p.map((q, k) => {
    let A = null, B = null;
    for (let j = 1; j < n && !A; j++) A = lines[(k - j + n) % n];
    for (let j = 0; j < n && !B; j++) B = lines[(k + j) % n];
    const det = A.d[0] * B.d[1] - A.d[1] * B.d[0];
    if (Math.abs(det) < 1e-6) return [q[0] + B.n[0] * d, q[1] + B.n[1] * d];
    const t = ((B.p[0] - A.p[0]) * B.d[1] - (B.p[1] - A.p[1]) * B.d[0]) / det;
    return [A.p[0] + A.d[0] * t, A.p[1] + A.d[1] * t];
  });
  return { z: S.z, p };
}
// interpolation d'une section entre deux sections de même nombre de sommets
export function secLerp(A, B, z) { const t = (z - A.z) / (B.z - A.z); return { z, p: A.p.map((q, i) => [q[0] + (B.p[i][0] - q[0]) * t, q[1] + (B.p[i][1] - q[1]) * t]) }; }
const centroid = s => { let x = 0, y = 0; for (const q of s.p) { x += q[0]; y += q[1]; } return [x / s.p.length, y / s.p.length, s.z]; };
// coque lissée entre sections (z croissants) ; UV : périmètre et longueur en mètres
export function loft(gb, secs, o = {}) {
  const S = gb.S, ou = o.ou ?? 0;
  const perim = s => { const u = [0]; for (let k = 1; k <= s.p.length; k++) { const a = s.p[k - 1], b = s.p[k % s.p.length]; u.push(u[k - 1] + Math.hypot(b[0] - a[0], b[1] - a[1])); } return u; };
  const edges = o.edges || null;
  for (let i = 0; i < secs.length - 1; i++) {
    const A = secs[i], B = secs[i + 1], n = A.p.length, uA = perim(A), uB = perim(B);
    const ctr = lerp(centroid(A), centroid(B), 0.5);
    for (let k = 0; k < n; k++) {
      if (edges && !edges(k, i)) continue;
      if (o.open && k === n - 1) continue;
      const k2 = (k + 1) % n;
      const a = [A.p[k][0], A.p[k][1], A.z], b = [A.p[k2][0], A.p[k2][1], A.z], c = [B.p[k2][0], B.p[k2][1], B.z], d = [B.p[k][0], B.p[k][1], B.z];
      gb.quad(a, b, c, d, [[ou + uA[k] / S, A.z / S], [ou + uA[k + 1] / S, A.z / S], [ou + uB[k + 1] / S, B.z / S], [ou + uB[k] / S, B.z / S]], o.col, ctr, o.inward);
    }
  }
  const cap = (s, dir) => {
    const c = centroid(s), n = s.p.length;
    for (let k = 0; k < n; k++) {
      const a = [s.p[k][0], s.p[k][1], s.z], b = [s.p[(k + 1) % n][0], s.p[(k + 1) % n][1], s.z];
      let t = [a, b, c]; if (cross(sub(b, a), sub(c, a))[2] * dir < 0) t = [b, a, c];
      gb.tri(t[0], t[1], t[2], t.map(q => [q[0] / S, q[1] / S]), o.col);
    }
  };
  if (o.capFront) cap(secs[secs.length - 1], 1);
  if (o.capBack) cap(secs[0], -1);
}
// repère d'un point d'une face : arête k (sommets k → k+1), fraction s le long de l'arête, à la cote z
export function faceAt(secs, k, z, s = 0.5) {
  let i = 0; while (i < secs.length - 2 && secs[i + 1].z < z) i++;
  const S0 = secLerp(secs[i], secs[i + 1], z), n = S0.p.length, a = S0.p[k], b = S0.p[(k + 1) % n];
  const P = [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s, z];
  const eu = nrm([b[0] - a[0], b[1] - a[1], 0]);
  const z2 = Math.min(secs[secs.length - 1].z, z + 1), z1 = Math.max(secs[0].z, z - 1);
  const Pa = (zz) => { const T = secLerp(secs[i], secs[i + 1], zz), q = T.p[k], r = T.p[(k + 1) % n]; return [q[0] + (r[0] - q[0]) * s, q[1] + (r[1] - q[1]) * s, zz]; };
  let ev = nrm(sub(Pa(z2), Pa(z1)));
  let en = nrm(cross(eu, ev));
  const c = centroid(S0); if (dot(en, sub(P, c)) < 0) en = mul(en, -1);
  return { P, en, eu, ev };
}

// ============================================================================
//  ATELIER
// ============================================================================
let SHARED = null;
export function getAtelier(opts) {
  if (SHARED && SHARED.THREE === opts.THREE && !SHARED.disposed) { SHARED.refs++; return SHARED; }
  SHARED = makeAtelier(opts); SHARED.refs = 1; return SHARED;
}

function makeAtelier({ THREE, ANISO = 8, onProgress = () => { }, texBase }) {
  const K = makeKit({ THREE, ANISO, onProgress, texBase, seed: 4127, name: 'Flotte MCA (atelier)', labels: LABELS });
  const { TAU } = K;
  K.progress(0.02, 'Atelier : textures de blindage');

  // ---------------------------------------------------------------- tuiles procédurales
  const GRAY = { std: [0.50, 0.52, 0.55], accent: [[0.50, 0.41, 0.28], [0.40, 0.43, 0.42]] };
  const BRONZE = { std: [0.56, 0.45, 0.31], accent: [[0.48, 0.38, 0.26], [0.60, 0.50, 0.36]] };
  const tArmor = K.buildTile(true, 4101, { label: 0.04, led: 0.01, hs: [3, 4, 4, 6, 8], ws: [4, 6, 8, 8, 12], stripe: 0.012, win: 0.004, grime: 0.55 }, 2048, GRAY);
  const tBronze = K.buildTile(true, 4103, { label: 0.02, hs: [4, 6, 8], ws: [6, 8, 12], grime: 0.6 }, 1024, BRONZE);
  const tDark = K.buildTile(false, 4107, { label: 0.03, led: 0.05, win: 0.02 }, 1024);
  const tBay = K.buildTile(false, 4111, { win: 0.5, lit: 0.9, led: 0.15, label: 0.08, portS: 9 }, 1024);
  const tRad = K.radTex('#2b2a28'), tPlume = K.plumeTex(2.0);
  K.progress(0.2, 'Atelier : marquages');

  // ---------------------------------------------------------------- atlas de marquages (2048)
  const LV = {
    name: i => [(i % 2) * 1024, (i >> 1) * 128, 1024, 128],   // 8 bandeaux de nom
    num: i => [i * 256, 512, 256, 256],                        // 8 grands numéros de coque
    emblem: [0, 768, 256, 256], emblemDark: [256, 768, 256, 256],
    haz: [512, 768, 1536, 64], red: [512, 832, 1536, 64],
    tubes: [512, 896, 1536, 128],
    deck: [0, 1024, 1024, 512], vls: [1024, 1024, 512, 512],
    bridge: [1536, 1024, 512, 128], grille: [1536, 1152, 512, 128], bayWall: [1536, 1280, 512, 256],
    plain: [0, 1536, 1024, 512], plainDark: [1024, 1536, 1024, 512],
  };
  const INK = '#e6e3da', RED = '#9a2a20', DARKINK = '#1b1c1f';
  // insigne inventé de la MCA : étoile à huit branches dans un anneau brisé, deux chevrons dessous
  function emblem(g, cx, cy, R, fg, acc) {
    g.save(); g.translate(cx, cy);
    g.strokeStyle = fg; g.lineWidth = R * 0.1;
    for (let k = 0; k < 4; k++) { g.beginPath(); g.arc(0, -R * 0.1, R * 0.82, k * Math.PI / 2 + 0.2, (k + 1) * Math.PI / 2 - 0.2); g.stroke(); }
    g.fillStyle = fg; g.beginPath();
    for (let k = 0; k < 16; k++) { const a = k / 16 * TAU - Math.PI / 2, r = k % 2 ? R * 0.16 : (k % 4 === 0 ? R * 0.66 : R * 0.4); g.lineTo(Math.cos(a) * r, -R * 0.1 + Math.sin(a) * r); }
    g.closePath(); g.fill();
    g.fillStyle = acc; g.beginPath(); g.arc(0, -R * 0.1, R * 0.1, 0, TAU); g.fill();
    for (let j = 0; j < 2; j++) { const y = R * (0.82 + j * 0.2); g.beginPath(); g.moveTo(-R * 0.5, y); g.lineTo(0, y + R * 0.16); g.lineTo(R * 0.5, y); g.lineTo(R * 0.5, y + R * 0.09); g.lineTo(0, y + R * 0.25); g.lineTo(-R * 0.5, y + R * 0.09); g.closePath(); g.fill(); }
    g.restore();
  }
  const tLiv = K.liveryAtlas(L => {
    const { g } = L;
    const big = (s, x, y, px, col = INK) => {
      g.font = `bold ${px}px "Arial Narrow", Arial, sans-serif`; g.textBaseline = 'top';
      if (L.mode === 'col') { g.lineWidth = px * 0.07; g.strokeStyle = 'rgba(18,18,20,0.85)'; g.strokeText(s, x, y); g.fillStyle = col; g.fillText(s, x, y); }
      else if (L.mode === 'rm') { g.fillStyle = 'rgb(0,90,20)'; g.fillText(s, x, y); }
    };
    ROSTER.forEach((r, i) => {
      L.region('name' + i, LV.name(i), true, { label: 0 }, (W, H) => {
        L.band(0, 6, W, 6, RED, 0.5); L.band(0, H - 12, W, 6, RED, 0.5);
        L.paint(g2 => emblem(g2, 66, 60, 46, INK, RED));
        big(r.name, 132, 18, 66);
        L.txt(`${r.code} ${r.num} · ${NAVY.name.toUpperCase()}`, 136, 88, 20, '#2a2b2e');
      }, GRAY);
      L.region('num' + i, LV.num(i), true, { label: 0 }, (W, H) => {
        g.font = 'bold 200px "Arial Narrow", Arial, sans-serif'; const w = g.measureText(r.num).width;
        big(r.num, (W - w) / 2, 22, 200);
        L.band(20, H - 26, W - 40, 8, RED, 0.5);
      }, GRAY);
    });
    L.region('emblem', LV.emblem, true, { label: 0 }, () => L.paint(g2 => emblem(g2, 128, 118, 100, INK, RED)), GRAY);
    L.region('emblemDark', LV.emblemDark, false, { label: 0 }, () => L.paint(g2 => emblem(g2, 128, 118, 100, '#c9b48a', RED)));
    L.region('haz', LV.haz, false, { label: 0 }, (W, H) => L.haz(0, 0, W, H, '#d8b21c', '#151518'));
    L.region('red', LV.red, false, { label: 0 }, (W, H) => L.haz(0, 0, W, H, '#a32a1e', '#d9d6cc'));
    L.region('tubes', LV.tubes, false, { label: 0 }, (W, H) => {
      for (let k = 0; k < 6; k++) {
        const cx = 128 + k * 256, cy = 64;
        if (L.mode === 'col') { g.fillStyle = '#3a3b3e'; g.beginPath(); g.arc(cx, cy, 56, 0, TAU); g.fill(); g.fillStyle = '#0c0d0f'; g.beginPath(); g.arc(cx, cy, 44, 0, TAU); g.fill(); g.strokeStyle = '#5a5b5e'; g.lineWidth = 3; for (let j = 0; j < 8; j++) { const a = j / 8 * TAU; g.beginPath(); g.moveTo(cx + Math.cos(a) * 12, cy + Math.sin(a) * 12); g.lineTo(cx + Math.cos(a) * 42, cy + Math.sin(a) * 42); g.stroke(); } }
        else if (L.mode === 'bump') { g.fillStyle = '#d0d0d0'; g.beginPath(); g.arc(cx, cy, 56, 0, TAU); g.fill(); g.fillStyle = '#202020'; g.beginPath(); g.arc(cx, cy, 44, 0, TAU); g.fill(); }
        else if (L.mode === 'rm') { g.fillStyle = 'rgb(0,110,200)'; g.beginPath(); g.arc(cx, cy, 56, 0, TAU); g.fill(); }
        L.txt('T' + (k + 1), cx + 62, 10, 22, '#c9a227');
      }
    });
    L.region('deck', LV.deck, false, { label: 0 }, (W, H) => {
      L.band(0, 0, W, H, '#202124', 0.85);
      L.band(0, 20, W, 10, INK, 0.5); L.band(0, H - 30, W, 10, INK, 0.5);
      for (let x = 30; x < W; x += 90) L.band(x, H / 2 - 5, 50, 10, '#d8b21c', 0.5);
      for (let k = 0; k < 5; k++) { const x = 120 + k * 170; L.paint(g2 => { g2.fillStyle = k % 2 ? INK : '#a32a1e'; g2.beginPath(); g2.moveTo(x, 80); g2.lineTo(x + 70, H / 2); g2.lineTo(x, H - 80); g2.lineTo(x + 30, H - 80); g2.lineTo(x + 100, H / 2); g2.lineTo(x + 30, 80); g2.closePath(); g2.fill(); }); }
      if (L.mode === 'emi') { for (let x = 16; x < W; x += 48) for (const y of [44, H - 52]) { g.fillStyle = x % 96 < 48 ? '#ffd27a' : '#7ab8ff'; g.fillRect(x, y, 10, 8); } }
      big('APPONTAGE', W - 330, H / 2 - 120, 60, INK);
    });
    L.region('vls', LV.vls, false, { label: 0 }, (W, H) => {
      for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
        const x = 16 + i * 60, y = 16 + j * 60;
        if (L.mode === 'col') { g.fillStyle = '#3d3f43'; g.fillRect(x, y, 52, 52); g.strokeStyle = '#141518'; g.lineWidth = 4; g.strokeRect(x + 4, y + 4, 44, 44); g.fillStyle = '#c9a227'; g.fillRect(x + 6, y + 6, 8, 3); }
        else if (L.mode === 'bump') { g.fillStyle = '#9a9a9a'; g.fillRect(x, y, 52, 52); g.fillStyle = '#202020'; g.fillRect(x + 2, y + 2, 48, 3); g.fillRect(x + 2, y + 47, 48, 3); }
      }
    });
    L.region('bridge', LV.bridge, false, { label: 0 }, (W, H) => { L.band(0, 0, W, H, '#16171a', 0.3); L.windows(8, W, 34, 26, 40, 34, 0.9); });
    L.region('grille', LV.grille, false, { label: 0 }, (W, H) => { for (let y = 10; y < H; y += 14) L.band(10, y, W - 20, 7, '#0b0c0e', 0.9); });
    L.region('bayWall', LV.bayWall, false, { label: 0.1 }, (W, H) => { L.windows(10, W, 30, 30, 14, 40, 0.95); L.windows(10, W, 200, 30, 14, 40, 0.95); });
    L.region('plain', LV.plain, true, { label: 0.06 }, null, GRAY);
    L.region('plainDark', LV.plainDark, false, { label: 0.05, led: 0.05 }, null);
  });
  K.progress(0.4, 'Atelier : matériaux');

  // ---------------------------------------------------------------- matériaux partagés
  const M = K.shipMat;
  const MAT = {
    armor: M({ name: 'blindage', map: tArmor.col, bump: tArmor.bump, rm: tArmor.rm, emi: tArmor.emi, emiI: 2.4, det: 'worn', detA: 0.55, bumpScale: 1.0 }),
    bronze: M({ name: 'blindage-bronze', map: tBronze.col, bump: tBronze.bump, rm: tBronze.rm, det: 'hull', detA: 0.6, bumpScale: 1.0, metal: 1.6 }),
    dark: M({ name: 'machinerie', map: tDark.col, bump: tDark.bump, rm: tDark.rm, emi: tDark.emi, emiI: 3, det: 'worn', detA: 0.8 }),
    // coque profonde sous les plaques : décalage de profondeur (aucun conflit avec les plaques, quelle que soit la distance)
    deep: M({ name: 'coque-profonde', map: tDark.col, rm: tDark.rm, det: 'worn', detA: 0.8 }),
    bay: M({ name: 'hangar', map: tBay.col, rm: tBay.rm, emi: tBay.emi, emiI: 5, det: 'corrug', detRep: [24, 24], detA: 0.6, side: THREE.DoubleSide }),
    livery: M({ name: 'marquages', map: tLiv.col, bump: tLiv.bump, rm: tLiv.rm, emi: tLiv.emi, emiI: 3.5, det: 'hull', detRep: [24, 24], detA: 0.5 }),
    rib: M({ name: 'bobines', color: 0x8d8780, det: 'ribbed', detRep: [2, 6], rough: 0.5, metal: 0.8, detA: 0.7 }),
    rad: M({ name: 'radiateur', map: tRad.col, macroRep: [2, 1], det: 'ribbed', detRep: [32, 16], rough: 0.6, metal: 0.35, emi: tRad.emi, emiRep: [1, 1], emiCol: [1, 0.22, 0.05], emiI: 0.04, detA: 0.6, side: THREE.DoubleSide }),
    nozzle: M({ name: 'tuyere', color: 0x8f8a84, map: tDark.col, rm: tDark.rm, det: 'worn', side: THREE.DoubleSide, detA: 0.9, rough: 0.75 }),
    lights: M({ name: 'feux', color: 0x000000, rough: 1, metal: 0, emiCol: [1, 1, 1], emiI: 1, env: 0, lights: true }),
    gPaint: M({ name: 'greebles', det: 'hull', detRep: [1, 1], rough: 0.6, metal: 0.3 }),
    gMetal: M({ name: 'greebles-metal', det: 'worn', detRep: [1, 2], rough: 0.7, metal: 0.7 }),
  };
  for (const k of ['armor', 'bronze', 'dark', 'deep']) MAT[k].vertexColors = true;
  Object.assign(MAT.deep, { polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 8 }); // teinte de chaque plaque
  Object.values(MAT).forEach(m => (m.fog = false));
  const mats = [];
  const newMat = o => { const m = M(o); m.fog = false; mats.push(m); return m; };

  // ---------------------------------------------------------------- géométries unitaires (tourelles, PDC), avec attribut color
  const UG = {};
  {
    // tourelle principale : caisse à facettes longueur 1 (z −0,5 → +0,5), base y = 0 ; deux tubes
    const h = new GB(THREE, 0.5);
    loft(h, [sec(-0.5, { w: 0.40, wt: 0.30, wb: 0.40, ht: 0.26, hs: 0.2, hb: 0.0, hbs: 0.0 }), sec(0.2, { w: 0.44, wt: 0.33, wb: 0.44, ht: 0.30, hs: 0.22, hb: 0.0, hbs: 0.0 }),
      sec(0.5, { w: 0.34, wt: 0.2, wb: 0.34, ht: 0.17, hs: 0.12, hb: 0.0, hbs: 0.0 })], { capFront: true, capBack: true });
    h.slab([0, 0.30, -0.25], [1, 0, 0], [0, 0, -1], [0, 1, 0], 0.18, 0.2, 0.06, { bevel: 0.02 });       // télémètre
    UG.mainHouse = h.geo();
    const gn = new GB(THREE, 0.5);
    for (const s of [-1, 1]) {
      const x = s * 0.15, y = 0.15;
      gn.slab([x, y - 0.06, 0.25], [1, 0, 0], [0, 0, -1], [0, 1, 0], 0.13, 0.4, 0.12, { bevel: 0.02 });      // manchon
      // tube octogonal
      const tube = []; for (const [z, r] of [[0.4, 0.045], [1.45, 0.038], [1.45, 0.06], [1.6, 0.06]]) tube.push({ z, p: Array.from({ length: 8 }, (_, k) => { const a = k / 8 * TAU + TAU / 16; return [x + Math.cos(a) * r, y + Math.sin(a) * r]; }) });
      loft(gn, tube, { capFront: true });
    }
    UG.mainGuns = gn.geo();
    // tourelle secondaire : plus basse, un tube
    const s2 = new GB(THREE, 0.5);
    loft(s2, [sec(-0.5, { w: 0.42, wt: 0.3, wb: 0.42, ht: 0.3, hs: 0.2, hb: 0, hbs: 0 }), sec(0.5, { w: 0.36, wt: 0.22, wb: 0.36, ht: 0.22, hs: 0.14, hb: 0, hbs: 0 })], { capFront: true, capBack: true });
    UG.secHouse = s2.geo();
    const s3 = new GB(THREE, 0.5);
    loft(s3, [0.4, 1.5, 1.5, 1.62].map((z, i) => ({ z, p: Array.from({ length: 8 }, (_, k) => { const a = k / 8 * TAU, r = i < 2 ? 0.07 : 0.095; return [Math.cos(a) * r, 0.16 + Math.sin(a) * r]; }) })), { capFront: true });
    UG.secGun = s3.geo();
    // PDC : tourelle sphérique (boule à facettes) + faisceau de canons + boîtier de visée ; taille 1 = diamètre de la boule
    const p = new GB(THREE, 0.25);
    const ring = (z, r, yc = 0.5) => ({ z, p: Array.from({ length: 8 }, (_, k) => { const a = k / 8 * TAU + TAU / 16; return [Math.cos(a) * r, yc + Math.sin(a) * r]; }) });
    loft(p, [ring(-0.5, 0.0001), ring(-0.38, 0.33), ring(-0.12, 0.5), ring(0.12, 0.5), ring(0.38, 0.33), ring(0.5, 0.0001)]);
    loft(p, [ring(0.3, 0.13, 0.5), ring(1.55, 0.11, 0.5), ring(1.55, 0.14, 0.5), ring(1.75, 0.14, 0.5)], { capFront: true });
    p.slab([0.32, 0.62, -0.05], [0, 1, 0], [0, 0, 1], [1, 0, 0], 0.22, 0.3, 0.18, { bevel: 0.03 });
    UG.pdc = p.geo();
    // socle de tourelle (anneau), axe Y
    const r = new GB(THREE, 1);
    loft(r, [ring(0, 0.55, 0), ring(0.06, 0.55, 0), ring(0.06, 0.48, 0)].map(s => ({ z: s.z, p: s.p })), { capFront: true });
    UG.ring = r.geo().rotateX(-Math.PI / 2);
  }
  Object.values(UG).forEach(g => K.own.geo.add(g));
  K.progress(0.5, 'Atelier prêt');

  const A = {
    THREE, K, TAU, MAT, LV, UG, ROSTER, NAVY, tPlume, newMat, refs: 0, disposed: false,
    ready: K.ready,
    forge: o => forge(A, o),
    release() { if (--A.refs <= 0 && !A.disposed) { A.disposed = true; K.dispose(); mats.forEach(m => m.dispose()); if (SHARED === A) SHARED = null; } },
  };
  return A;
}

// ============================================================================
//  FORGE : construction d'un vaisseau à partir de l'atelier
// ============================================================================
function forge(A, { name = 'vaisseau', seed = 1, uvS = 64 } = {}) {
  const { THREE, K, MAT, UG, TAU } = A;
  const rnd = mulberry32(seed);
  const own = { geo: new Set(), mat: new Set() };
  const group = new THREE.Group(); group.name = name; group.visible = false;
  const buckets = new Map(), gbs = new Map(), inst = {}, LIGHTS = [], TUR = [], RES = [];
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

  const put = (key, g) => { if (!buckets.has(key)) buckets.set(key, []); buckets.get(key).push(g); return g; };
  // géométrie à facettes accumulée par matériau (clé « groupe:matériau »)
  const gb = (key, S = uvS) => { const k = key.includes(':') ? key : 'S:' + key; if (!gbs.has(k)) gbs.set(k, new GB(THREE, S)); return gbs.get(k); };
  const addI = (key, m, c) => { (inst[key] || (inst[key] = [])).push({ m, c }); };
  const light = (p, c, s = 1.2, mode = 'steady', ph = 0, grp = 'S') => LIGHTS.push({ p, c, s, mode, ph, grp });
  const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
  const mtx = (p, r = [0, 0, 0], s = [1, 1, 1]) => new THREE.Matrix4().compose(_p.set(...p), _q.setFromEuler(_e.set(r[0], r[1], r[2])), _s.set(...(typeof s === 'number' ? [s, s, s] : s)));
  // repère : Y local = up (normale), Z local = fwd projeté
  const basis = (pos, up, fwd) => {
    const Y = nrm(up); let Z = sub(fwd, mul(Y, dot(fwd, Y))); if (len(Z) < 1e-4) Z = Math.abs(Y[1]) < 0.9 ? [0, 1, 0] : [0, 0, 1]; Z = nrm(Z);
    const X = cross(Y, Z);
    return new THREE.Matrix4().makeBasis(V3(...X), V3(...Y), V3(...Z)).setPosition(...pos);
  };

  // ------------------------------------------------ zones réservées (pas de plaque de blindage dessus)
  const reserve = (c, ex, ey, ez, hx, hy, hz) => RES.push({ c, ex, ey, ez, hx, hy, hz });
  const reserveSphere = (c, r) => RES.push({ c, r });
  const reserved = p => RES.some(R => R.r ? len(sub(p, R.c)) < R.r : (() => { const d = sub(p, R.c); return Math.abs(dot(d, R.ex)) < R.hx && Math.abs(dot(d, R.ey)) < R.hy && Math.abs(dot(d, R.ez)) < R.hz; })());

  // ------------------------------------------------ plaques de blindage sur les faces d'une coque
  // o.edges(k,i) : faces concernées ; o.pu/pv : taille visée (m) ; o.thick [min,max] ; o.gap ; o.mat(k,i,P) → clé ; o.tint
  function plates(secs, o = {}) {
    const pu = o.pu ?? 24, pv = o.pv ?? 32, gap = o.gap ?? 1.0, th = o.thick || [1.5, 3], tint = o.tint ?? 0.045, bevel = o.bevel ?? 0.8, inset = o.inset ?? 0.6;
    let count = 0;
    for (let i = 0; i < secs.length - 1; i++) {
      const A0 = secs[i], A1 = secs[i + 1], n = A0.p.length;
      const ctr = lerp(centroid(A0), centroid(A1), 0.5);
      for (let k = 0; k < n; k++) {
        if (o.edges && !o.edges(k, i)) continue;
        const k2 = (k + 1) % n;
        const a0 = [A0.p[k][0], A0.p[k][1], A0.z], b0 = [A0.p[k2][0], A0.p[k2][1], A0.z], a1 = [A1.p[k][0], A1.p[k][1], A1.z], b1 = [A1.p[k2][0], A1.p[k2][1], A1.z];
        const Lu = (len(sub(b0, a0)) + len(sub(b1, a1))) / 2, Lv = (len(sub(a1, a0)) + len(sub(b1, b0))) / 2;
        if (Lu < 3 || Lv < 3) continue;
        const nu = Math.max(1, Math.round(Lu / pu));
        for (let j = 0; j < nu; j++) {
          const s0 = j / nu, s1 = (j + 1) / nu;
          let t = (o.stagger ?? true) ? -rnd() * 0.5 * pv / Lv : 0;
          while (t < 1) {
            let t1 = t + pv * (0.6 + rnd() * 0.8) / Lv; if ((1 - t1) * Lv < pv * 0.4) t1 = 1;
            const ta = Math.max(0, t), tb = Math.min(1, t1); t = t1;
            if ((tb - ta) * Lv < 2) continue;
            const sm = (s0 + s1) / 2, tm = (ta + tb) / 2;
            const P = lerp(lerp(a0, b0, sm), lerp(a1, b1, sm), tm);
            if (o.skip && o.skip(P, k, i)) continue;
            if (reserved(P)) continue;
            const eAB = lerp(sub(b0, a0), sub(b1, a1), tm);
            let eu = nrm(eAB); const evr = lerp(sub(a1, a0), sub(b1, b0), sm); let ev = nrm(sub(evr, mul(eu, dot(evr, eu))));
            let en = nrm(cross(eu, ev)); if (dot(en, sub(P, ctr)) < 0) { en = mul(en, -1); eu = mul(eu, -1); }
            const edgeIn = (j === 0 ? inset : 0) + (j === nu - 1 ? inset : 0);
            const wu = len(eAB) * (s1 - s0) - gap - edgeIn, wv = Lv * (tb - ta) * (len(evr) > 0 ? 1 : 1) - gap;
            if (wu < 1 || wv < 1) continue;
            const off = (j === 0 ? inset / 2 : 0) - (j === nu - 1 ? inset / 2 : 0);
            const thick = th[0] + rnd() * (th[1] - th[0]);
            const l = 1 + (rnd() - 0.5) * 2 * tint, w = (rnd() - 0.5) * tint * 0.4;
            const key = o.mat ? o.mat(k, i, P, rnd) : 'armor', sink = o.sink ?? 0;
            (o.gbFor || gb)(key).slab(add(add(P, mul(eu, off)), mul(en, -sink)), eu, ev, en, wu, wv, thick + sink, { bevel: Math.min(bevel, thick * 0.6), ou: rnd() * 16, ov: rnd() * 16, col: [l + w, l, l - w], S: o.plateS });
            count++;
            if (o.greeble && rnd() < o.greeble) {
              const top = add(P, mul(en, thick));
              for (let g = 0; g < 1 + rnd() * 3; g++) {
                const gp = add(add(top, mul(eu, (rnd() - 0.5) * wu * 0.7)), mul(ev, (rnd() - 0.5) * wv * 0.7)), sz = (o.gSize ?? 2.5) * (0.4 + rnd());
                const M4 = new THREE.Matrix4().makeBasis(V3(...eu), V3(...en), V3(...mul(ev, -1))).setPosition(...add(gp, mul(en, sz * 0.25)));
                M4.multiply(new THREE.Matrix4().makeScale(sz * (0.6 + rnd()), sz * 0.5, sz * (0.8 + rnd() * 2)));
                addI(`S:${o.secOf ? o.secOf(P) : (o.sec || 'main')}:${rnd() < 0.5 ? 'gMetal' : 'gPaint'}`, M4, K.colOf(rnd() < 0.5 ? K.METALC : K.GREY, rnd));
              }
            }
          }
        }
      }
    }
    return count;
  }
  // plaque de marquage posée sur une face (lecture : droite = up × normale)
  function decal(P, en, upHint, w, h, R, thick = 2, o = {}) {
    let up = nrm(sub(upHint, mul(en, dot(upHint, en)))); const right = nrm(cross(up, en)); up = cross(en, right);
    const sink = o.sink ?? 0;
    (o.gbFor || gb)(o.mat || 'livery').slab(add(P, mul(en, -sink)), right, up, en, w, h, thick + sink, { region: R, bevel: o.bevel ?? 0.5, ou: rnd() * 4 });
    if (o.reserve !== false) reserve(P, right, up, en, w / 2 + (o.margin ?? 2), h / 2 + (o.margin ?? 2), 30);
  }

  // ------------------------------------------------ tourelles et PDC (parties mobiles instanciées)
  // type : 'main' | 'sec' | 'pdc' ; pos, up, fwd ; size (m) ; o.sec : section LOD ; o.lod : distance (null = toujours)
  function turret(type, pos, up, fwd, size, o = {}) {
    const B = basis(pos, up, fwd);
    const arc = o.arc ?? (type === 'pdc' ? Math.PI : Math.PI * 0.8);
    // secteur de tir : symétrique, ou décalé vers l'extérieur (o.out : direction monde « vers le large »)
    let range = [-arc, arc];
    if (o.out) { const X = new THREE.Vector3().setFromMatrixColumn(B, 0), sg = Math.sign(X.dot(V3(...o.out))) || 1; range = sg > 0 ? [-0.3, arc] : [-arc, 0.3]; }
    const t = { type, B, size, sec: o.sec || 'main', lod: o.lod ?? null, yaw: o.yaw0 ?? (rnd() - 0.5) * 0.4, target: 0, pitch: type === 'pdc' ? 0.2 + rnd() * 0.5 : 0, ptarget: 0.3, timer: rnd() * 8, arc, range, battery: o.battery ?? null };
    TUR.push(t);
    if (type !== 'pdc') {
      const ring = UG.ring.clone().applyMatrix4(new THREE.Matrix4().makeScale(size * 0.62, size * 0.62, size * 0.62)).applyMatrix4(B);
      put('S:dark', ring);
      // fût (barbette) : descend sous les plaques, pas de trou dans le blindage
      const r0 = size * 0.62 * 0.5, skirt = K.rev([[r0, -(o.skirt ?? 6)], [r0, 0.01]], 24).rotateX(-Math.PI / 2).applyMatrix4(B);
      put('S:dark', skirt);
    } else {
      // socle de PDC : petit caisson
      const P = new GB(THREE, 4);
      P.slab([0, 0, 0], [1, 0, 0], [0, 0, -1], [0, 1, 0], size * 0.9, size * 0.9, size * 0.35, { bevel: size * 0.08 });
      P.slab([0, -(o.skirt ?? 4), 0], [1, 0, 0], [0, 0, -1], [0, 1, 0], size * 0.55, size * 0.55, o.skirt ?? 4, {});
      const g = P.geo().applyMatrix4(B); put(`S:dark`, g);
    }
    return t;
  }

  // ------------------------------------------------ tuyères, panaches, lueur de col
  const engines = [];
  function engine(list, o = {}) {
    // list : [{x, y, z, r, L}] ; sortie de tuyère au plan z, jet vers −Z ; o.col couleur du jet
    const col = o.col || [0.55, 0.68, 1.0];
    const plumeMat = (k) => A.newMat({ name: 'jet', color: 0x000000, rough: 1, metal: 0, emi: A.tPlume, emiCol: col, emiI: 0, emiRep: [1, 1], env: 0, transparent: true, soft: true, softPow: 2.6 + k, side: THREE.FrontSide });
    const hot = A.newMat({ name: 'col-de-tuyere', color: 0x000000, rough: 1, metal: 0, emiCol: [1, 0.78, 0.55], emiI: 0.4, env: 0 });
    const core = [], halo = [], throat = [], bells = [];
    for (const e of list) {
      const L = e.L ?? e.r * 1.6, z0 = e.z;
      // cloche : profil évasé, z croissants (sortie en arrière)
      bells.push(K.rev([[e.r, z0], [e.r * 0.86, z0 + L * 0.35], [e.r * 0.62, z0 + L * 0.75], [e.r * 0.5, z0 + L]], 40).translate(e.x, e.y, 0));
      bells.push(K.rev([[e.r + 1.2 * e.r / 30, z0 - 0.01], [e.r + 1.2 * e.r / 30, z0 + e.r * 0.12]], 40).translate(e.x, e.y, 0));
      throat.push(new THREE.CircleGeometry(e.r * 0.5, 32).rotateY(Math.PI).translate(e.x, e.y, z0 + L * 0.98));
      const pl = e.r * (o.plume ?? 9);
      core.push(K.rev([[e.r * 0.14, z0 - pl], [e.r * 0.42, z0 - pl * 0.35], [e.r * 0.5, z0 + L * 0.95]], 32, { uv: 'native' }).translate(e.x, e.y, 0));
      halo.push(K.rev([[e.r * 1.1, z0 - pl * 0.55], [e.r * 0.95, z0 - pl * 0.2], [e.r * 0.9, z0 + 0.5]], 32, { uv: 'native' }).translate(e.x, e.y, 0));
    }
    bells.forEach(g => put('S:nozzle', g));
    const jets = new THREE.Group(); jets.name = 'jets'; jets.visible = false;
    const mc = plumeMat(0), mh = plumeMat(0.8);
    const mk = (geos, mat, k) => { const m = new THREE.Mesh(K.merge(geos), mat); m.userData.k = k; m.renderOrder = 10; m.frustumCulled = false; own.geo.add(m.geometry); jets.add(m); return m; };
    mk(core, mc, 1.0); mk(halo, mh, 0.22);
    const th = new THREE.Mesh(K.merge(throat), hot); th.name = 'cols'; own.geo.add(th.geometry);
    group.add(jets, th);
    engines.push({ jets, hot, k: o.k ?? 1 });
  }
  // propulseurs d'attitude : caisson + 3 cloches
  function rcs(pos, en, fwd, size = 3, secName = 'main') {
    const B = basis(pos, en, fwd);
    addI(`S:${secName}:rcs`, B.clone().multiply(new THREE.Matrix4().makeScale(size, size * 0.8, size)), new THREE.Color(0.45, 0.46, 0.47));
    for (const d of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]]) {
      const p = V3(d[0] * size * 0.65, size * 0.1, d[2] * size * 0.65).applyMatrix4(B), q = new THREE.Quaternion().setFromUnitVectors(V3(0, 1, 0), V3(...d).transformDirection(B));
      addI(`S:${secName}:bell`, new THREE.Matrix4().compose(p, q, V3(size * 0.4, size * 0.4, size * 0.4)), new THREE.Color(0.3, 0.3, 0.3));
    }
  }

  // ------------------------------------------------ assemblage
  const fusion = (list) => { // fusion indexée avec couleurs (blanc par défaut)
    let nv = 0, ni = 0;
    for (const g of list) { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), col = new Float32Array(nv * 3).fill(1), idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
    let ov = 0, oi = 0;
    for (const g of list) {
      const p = g.attributes.position, n = g.attributes.normal, t = g.attributes.uv, c = g.attributes.color;
      pos.set(p.array.subarray(0, p.count * 3), ov * 3); nor.set(n.array.subarray(0, p.count * 3), ov * 3);
      if (t) uv.set(t.array.subarray(0, p.count * 2), ov * 2); if (c) col.set(c.array.subarray(0, p.count * 3), ov * 3);
      if (g.index) { const a = g.index.array; for (let i = 0; i < a.length; i++) idx[oi + i] = a[i] + ov; oi += a.length; }
      else { for (let i = 0; i < p.count; i++) idx[oi + i] = ov + i; oi += p.count; }
      ov += p.count; g.dispose();
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    out.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); out.setAttribute('color', new THREE.BufferAttribute(col, 3));
    out.setIndex(new THREE.BufferAttribute(idx, 1)); out.computeBoundingSphere(); own.geo.add(out); return out;
  };
  const lightSets = [], turretSets = [];
  let lodDist = {};
  function assemble({ parents = {}, secZ = {}, lod = {}, shadow = true } = {}) {
    const P = { S: group, ...parents };
    const dG = lod.greeble ?? 1500, dR = lod.rcs ?? 2500, dL = lod.light ?? 2000, farK = lod.lightScale ?? 4, dP = lod.pdc ?? 2200, dS = lod.sec ?? 6000;
    lodDist = { dG, dR, dL, dP, dS };
    for (const [k, g] of gbs) if (g.count) put(k, g.geo());
    gbs.clear();
    const parentOf = grp => P[grp] || P.S;
    for (const [key, list] of buckets) {
      const [grp, mat] = key.split(':');
      if (!MAT[mat]) throw new Error(name + ' : matériau inconnu ' + mat);
      const m = new THREE.Mesh(fusion(list), MAT[mat]); m.name = key;
      if (shadow && mat !== 'lights' && mat !== 'bay') { m.castShadow = true; m.receiveShadow = true; }
      parentOf(grp).add(m);
    }
    buckets.clear();
    const lods = {};
    const lodFor = (grp, sec, far) => {
      const key = grp + '|' + sec + '|' + far; if (lods[key]) return lods[key];
      const l = new THREE.LOD(), inner = new THREE.Group(); l.name = `lod-${sec}-${far}`; l.position.z = secZ[sec] ?? 0; inner.position.z = -l.position.z;
      l.addLevel(inner, 0); l.addLevel(new THREE.Object3D(), far);
      parentOf(grp).add(l); return (lods[key] = inner);
    };
    const U = K.U;
    const T = {
      strut: { geo: U.strut, mat: MAT.gMetal, defCol: new THREE.Color(0.34, 0.34, 0.35) },
      gPaint: { geo: U.box, mat: MAT.gPaint, lod: dG }, gMetal: { geo: U.box, mat: MAT.gMetal, lod: dG },
      pipe: { geo: U.pipe, mat: MAT.gMetal, lod: dG }, rcs: { geo: U.box, mat: MAT.gPaint, lod: dR }, bell: { geo: U.bell, mat: MAT.nozzle, lod: dR },
      coil: { geo: null, mat: MAT.rib },
    };
    for (const [key, list] of Object.entries(inst)) {
      if (!list.length) continue;
      const [grp, sec, type] = key.split(':'), t = T[type] || A.instTypes?.[type];
      if (!t) throw new Error(name + " : type d'instance inconnu " + type);
      const geo = t.geo || (type === 'coil' ? coilGeo() : null);
      const m = new THREE.InstancedMesh(geo, t.mat, list.length); m.name = key;
      list.forEach((e, i) => { m.setMatrixAt(i, e.m); if (e.c || t.defCol) m.setColorAt(i, e.c || t.defCol); });
      m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere(); if (shadow) { m.castShadow = true; m.receiveShadow = true; }
      (t.lod ? lodFor(grp, sec, t.lod) : parentOf(grp)).add(m);
    }
    // tourelles : par (type, section) → InstancedMesh caisse + canons
    const byKey = new Map();
    for (const t of TUR) { const k = t.type + '|' + t.sec; if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(t); }
    for (const [k, list] of byKey) {
      const [type, sec] = k.split('|');
      const parts = type === 'main' ? [[UG.mainHouse, MAT.armor], [UG.mainGuns, MAT.dark]] : type === 'sec' ? [[UG.secHouse, MAT.armor], [UG.secGun, MAT.dark]] : [[UG.pdc, MAT.dark]];
      const far = list[0].lod ?? (type === 'pdc' ? dP : type === 'sec' ? dS : null);
      const parent = far ? lodFor('S', sec, far) : group;
      const meshes = parts.map(([g, m]) => { const im = new THREE.InstancedMesh(g, m, list.length); im.name = 'tourelles-' + type + '-' + sec; im.frustumCulled = false; if (shadow) { im.castShadow = true; im.receiveShadow = true; } parent.add(im); return im; });
      const col = new THREE.Color();
      list.forEach((t, i) => { col.setScalar(type === 'pdc' ? 0.85 + rnd() * 0.3 : 0.95 + rnd() * 0.1); meshes.forEach(im => im.setColorAt(i, col)); });
      turretSets.push({ list, meshes, parent, type });
    }
    // feux
    for (const grp of Object.keys(P)) {
      const L = LIGHTS.filter(l => l.grp === grp); if (!L.length) continue;
      const lo = new THREE.LOD(); lo.name = 'feux-' + grp;
      const mk = kk => { const m = new THREE.InstancedMesh(U.light, MAT.lights, L.length); L.forEach((l, i) => { m.setMatrixAt(i, mtx(l.p, [0, 0, 0], l.s * kk)); m.setColorAt(i, new THREE.Color(...l.c)); }); m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere(); m.frustumCulled = false; return m; };
      const near = mk(1), far = mk(farK);
      lo.addLevel(near, 0); lo.addLevel(far, dL);
      parentOf(grp).add(lo); lightSets.push({ L, meshes: [near, far] });
    }
    updateTurrets(0, 0, true);
  }
  let coilG = null;
  function coilGeo() { // anneau d'accélérateur (bobine) : tore à section carrée, rayon 1, axe Z
    if (coilG) return coilG;
    const g = new GB(THREE, 0.5), N = 32, r0 = 0.82, r1 = 1.0, hz = 0.09;
    for (let k = 0; k < N; k++) {
      const a = k / N * TAU, b = (k + 1) / N * TAU, c = [Math.cos(a), Math.sin(a)], d = [Math.cos(b), Math.sin(b)];
      const P = (r, q, z) => [q[0] * r, q[1] * r, z];
      const u0 = k / N * 6, u1 = (k + 1) / N * 6;
      g.quad(P(r1, c, -hz), P(r1, d, -hz), P(r1, d, hz), P(r1, c, hz), [[u0, 0], [u1, 0], [u1, 0.2], [u0, 0.2]], undefined, [0, 0, 0]);
      g.quad(P(r0, c, hz), P(r0, d, hz), P(r0, d, -hz), P(r0, c, -hz), [[u0, 0], [u1, 0], [u1, 0.2], [u0, 0.2]], undefined, [0, 0, 0], true);
      g.quad(P(r0, c, hz), P(r1, c, hz), P(r1, d, hz), P(r0, d, hz), [[u0, 0], [u0, 0.1], [u1, 0.1], [u1, 0]]);
      g.quad(P(r0, d, -hz), P(r1, d, -hz), P(r1, c, -hz), P(r0, c, -hz), [[u0, 0], [u0, 0.1], [u1, 0.1], [u1, 0]]);
    }
    coilG = g.geo(); own.geo.add(coilG); return coilG;
  }

  // ------------------------------------------------ animation
  const _m = new THREE.Matrix4(), _r = new THREE.Matrix4(), _r2 = new THREE.Matrix4(), _sc = new THREE.Matrix4();
  const batteries = {};
  function updateTurrets(t, dt, force = false) {
    for (const S of turretSets) {
      if (!force && !(S.parent.visible && (!S.parent.parent || S.parent.parent.visible))) continue;
      S.list.forEach((u, i) => {
        if (dt > 0) {
          u.timer -= dt;
          if (u.battery) { // batterie principale : toutes les tourelles suivent le même gisement
            const b = batteries[u.battery] || (batteries[u.battery] = { target: 0, timer: 0 });
            if (b.t !== t) { b.t = t; b.timer -= dt; if (b.timer <= 0) { b.timer = 18 + rnd() * 20; b.target = rnd() < 0.3 ? 0 : (rnd() - 0.5) * 2 * Math.PI * 0.85; } }
            u.target = Math.max(u.range[0], Math.min(u.range[1], b.target));
          } else if (u.timer <= 0) { u.timer = (u.type === 'pdc' ? 2 : 10) + rnd() * (u.type === 'pdc' ? 6 : 18); u.target = u.range[0] + rnd() * (u.range[1] - u.range[0]); u.ptarget = 0.05 + rnd() * 0.9; }
          const sp = (u.type === 'pdc' ? 0.9 : u.type === 'sec' ? 0.12 : 0.05) * dt;
          u.yaw += Math.max(-sp, Math.min(sp, u.target - u.yaw));
          if (u.type === 'pdc') u.pitch += Math.max(-sp * 0.6, Math.min(sp * 0.6, u.ptarget - u.pitch));
        }
        _r.makeRotationY(u.yaw); _sc.makeScale(u.size, u.size, u.size);
        _m.copy(u.B).multiply(_r);
        if (u.type === 'pdc') { // boule : site autour de son centre
          _m.multiply(_r2.makeTranslation(0, 0.38 * u.size, 0)).multiply(_r2.makeRotationX(-u.pitch)).multiply(_sc).multiply(_r2.makeTranslation(0, -0.5, 0));
        } else _m.multiply(_sc);
        for (const im of S.meshes) im.setMatrixAt(i, _m);
      });
      for (const im of S.meshes) { im.instanceMatrix.needsUpdate = true; if (force) im.computeBoundingSphere(); }
    }
  }
  const _c = new THREE.Color();
  function updateLights(t) {
    for (const { L, meshes } of lightSets) {
      L.forEach((l, i) => {
        let k = 1;
        if (l.mode === 'strobe') { const f = ((t / 1.6) + l.ph) % 1; k = (f < 0.035 || (f > 0.11 && f < 0.145)) ? 1 : 0; }
        else if (l.mode === 'beacon') { const f = ((t / 2.2) + l.ph) % 1; k = Math.pow(Math.max(0, Math.sin(f * TAU)), 6); }
        else if (l.mode === 'pulse') k = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 2.4 + l.ph * 10));
        else if (l.mode === 'chase') { const f = ((t * 0.7 - l.ph) % 1 + 1) % 1; k = f < 0.08 ? 1 : 0.06; }
        _c.setRGB(l.c[0] * k, l.c[1] * k, l.c[2] * k);
        for (const m of meshes) m.setColorAt(i, _c);
      });
      for (const m of meshes) m.instanceColor.needsUpdate = true;
    }
  }
  let thrust = 0, lastT = null;
  function update(t) {
    const dt = lastT === null ? 0 : Math.min(0.1, Math.max(0, t - lastT)); lastT = t;
    updateLights(t); updateTurrets(t, dt);
    const flick = 0.94 + 0.06 * Math.sin(t * 31) * Math.sin(t * 13.3);
    for (const e of engines) {
      e.jets.visible = thrust > 0.01;
      e.hot.emissiveIntensity = (0.35 + 9 * thrust) * flick;
      if (e.jets.visible) e.jets.children.forEach(m => (m.material.emissiveIntensity = 0.45 * thrust * m.userData.k * flick * e.k));
    }
    MAT.rad.emissiveIntensity = 0.04 + 0.9 * thrust * flick;
  }

  const triCount = o => { const g = o.geometry, n = (g.index ? g.index.count : g.attributes.position.count) / 3; return Math.round(n * (o.isInstancedMesh ? o.count : 1)); };
  function stats() {
    const acc = { near: { drawCalls: 0, triangles: 0 }, far: { drawCalls: 0, triangles: 0 } };
    const walk = (o, mode, lvl = false) => {
      if (!o.visible && !lvl) return;
      if (o.isLOD) { const lv = o.levels; walk(mode === 'near' ? lv[0].object : lv[lv.length - 1].object, mode, true); return; }
      if (o.isMesh) { acc[mode].drawCalls++; acc[mode].triangles += triCount(o); }
      for (const c of o.children) walk(c, mode);
    };
    for (const mode of ['near', 'far']) for (const c of group.children) walk(c, mode);
    return acc;
  }
  let disposed = false;
  function dispose() {
    if (disposed) return; disposed = true;
    group.traverse(o => { if (o.isInstancedMesh) o.dispose(); });
    group.removeFromParent();
    own.geo.forEach(g => g.dispose());
    for (const e of engines) { e.jets.children.forEach(m => m.material.dispose()); e.hot.dispose(); }
    A.release();
  }
  // ------------------------------------------------ aides de coque communes aux classes
  // repère d'un point de coque : arête k, cote z, fraction s, posé à h mètres au-dessus de la surface
  const on = (secs, k, z, s = 0.5, h = 0) => { const f = faceAt(secs, k, z, s); return { ...f, Q: add(f.P, mul(f.en, h)) }; };
  // coque profonde en retrait (deep) + plaques enfoncées (sink) ; po : options de plates()
  function body(secs, po = {}, lo = {}) {
    const sink = po.sink ?? 2, deep = po.deep ?? 8;
    loft(gb(lo.mat || 'deep'), secs.map(q => inset(q, deep)), lo);
    return plates(secs, { sink, ...po });
  }
  // PDC le long des arêtes (sommets des sections) entre z0 et z1
  function pdcAlong(secs, z0, z1, step, size, corners, h = 2, secOf = null) {
    const n = secs[0].p.length;
    for (const k of corners) for (let z = z0; z <= z1; z += step * (0.82 + rnd() * 0.36)) {
      const a = on(secs, k, z, 0), b = on(secs, (k - 1 + n) % n, z, 1), up = nrm(add(a.en, b.en)), Q = add(a.P, mul(up, h));
      turret('pdc', Q, up, [0, 0, 1], size, { sec: secOf ? secOf(Q) : 'main' });
    }
  }
  // treillis carré/triangulaire le long de Z (membrures, cadres, diagonales)
  function truss(sides, rad, z0, z1, nseg, rc, rf, rd, cx = 0, cy = 0, a0 = Math.PI / 4) {
    const C = []; for (let i = 0; i < sides; i++) { const a = a0 + i / sides * TAU; C.push([cx + rad * Math.cos(a), cy + rad * Math.sin(a)]); }
    const dz = (z1 - z0) / nseg, S = (a, b, r) => addI('S:main:strut', K.strutM(V3(...a), V3(...b), r));
    for (const [x, y] of C) S([x, y, z0], [x, y, z1], rc);
    for (let i = 0; i <= nseg; i++) { const z = z0 + i * dz; for (let c = 0; c < sides; c++) { const A = C[c], B = C[(c + 1) % sides]; S([A[0], A[1], z], [B[0], B[1], z], rf); if (i < nseg) { const f = (i + c) % 2; S([A[0], A[1], z + (f ? dz : 0)], [B[0], B[1], z + (f ? 0 : dz)], rd); } } }
  }
  // objet standard renvoyé par chaque module de classe
  function ship(info) {
    A.ready.then(() => { group.visible = true; });
    return {
      group, update, dispose, ready: A.ready.then(() => undefined), info,
      setThrust(x) { thrust = Math.max(0, Math.min(1, x)); },
      get thrust() { return thrust; },
      stats, materials: MAT, atelier: A,
    };
  }

  return {
    A, THREE, K, MAT, TAU, rnd, V3, group, own, uvS,
    put, gb, addI, light, mtx, basis, reserve, reserveSphere, reserved,
    plates, decal, turret, engine, rcs, assemble, update, stats, dispose, ship,
    loft: (key, secs, o) => loft(gb(key, o?.S), secs, o),
    faceAt, sec, secLerp, inset, GB, vec, on, body, pdcAlong, truss,
  };
}
