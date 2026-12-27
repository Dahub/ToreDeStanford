// ============================================================================
//  Ashar IV : plan du site et relief (aucune dépendance, utilisable sans THREE)
//  Repère : mètres, y vers le haut (zénith = direction de la station),
//  origine = pied de la tour d'ancrage au sol, +x = est, +z = sud, −z = nord.
//  heightAt(x, z) donne l'altitude du sol (courbure de la planète comprise) :
//  la même fonction sert au maillage, à la pose des bâtiments et à la marche.
// ============================================================================

export const PLANET_R = 4000e3;          // m
export const G = 6.2;                    // m/s² (0,63 g)
export const DAY = 4 * 3600;             // s
export const STATION_ALT = 4030e3;       // m (orbite synchrone, au zénith)
export const TILT = 0.26;                // rad : le soleil passe un peu au sud du zénith

export function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// ---------------------------------------------------------------- bruit de simplexe 2D
const perm = new Uint8Array(512), grad = [[1, 1], [-1, 1], [1, -1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]];
{ const r = mulberry32(4044), p = [...Array(256).keys()]; for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1));[p[i], p[j]] = [p[j], p[i]]; } for (let i = 0; i < 512; i++) perm[i] = p[i & 255]; }
const F2 = 0.5 * (Math.sqrt(3) - 1), G2 = (3 - Math.sqrt(3)) / 6;
export function noise2(x, y) {
  const s = (x + y) * F2, i = Math.floor(x + s), j = Math.floor(y + s), t = (i + j) * G2;
  const x0 = x - i + t, y0 = y - j + t, i1 = x0 > y0 ? 1 : 0, j1 = 1 - i1;
  const x1 = x0 - i1 + G2, y1 = y0 - j1 + G2, x2 = x0 - 1 + 2 * G2, y2 = y0 - 1 + 2 * G2;
  const ii = i & 255, jj = j & 255; let n = 0, tt;
  tt = 0.5 - x0 * x0 - y0 * y0; if (tt > 0) { const g = grad[perm[ii + perm[jj]] & 7]; tt *= tt; n += tt * tt * (g[0] * x0 + g[1] * y0); }
  tt = 0.5 - x1 * x1 - y1 * y1; if (tt > 0) { const g = grad[perm[ii + i1 + perm[jj + j1]] & 7]; tt *= tt; n += tt * tt * (g[0] * x1 + g[1] * y1); }
  tt = 0.5 - x2 * x2 - y2 * y2; if (tt > 0) { const g = grad[perm[ii + 1 + perm[jj + 1]] & 7]; tt *= tt; n += tt * tt * (g[0] * x2 + g[1] * y2); }
  return 70 * n;
}
const smooth = (a, b, x) => { let t = (x - a) / (b - a); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

// ---------------------------------------------------------------- plan du site
export const SITE = {
  tower: { x: 0, z: 0, pad: 300 },
  crater: { x: 3100, z: -2300, R: 1450, depth: 210, rim: 120 },      // cratère d'impact (gisement)
  pit: { x: 3000, z: -2150, R: 760, bench: 15, n: 13, k: 0.4 },               // fosse en gradins au fond du cratère
  plant: { x: 1880, z: -1450 },                                       // usine de concassage sur la lèvre
  port: { x: -2700, z: 1900 },                                        // astroport
  power: { x: -1350, z: -900 },                                       // centrale à fusion He-3
  city: { x: -420, z: 380 },
};
const C = SITE.crater, P = SITE.pit;

// zones aplanies : x, z, rayon, fondu, (rx, rz, angle pour un rectangle)
export const FLATS = [
  { x: 0, z: 0, r: 420, b: 240 },
  { x: -500, z: 420, r: 720, b: 380 },
  { x: 520, z: 700, r: 360, b: 260 },
  { x: -1350, z: -900, r: 430, b: 260 },
  { x: -2700, z: 1900, r: 620, b: 350 },
  { x: -2700, z: 2500, rx: 1500, rz: 45, a: 0, b: 160 },             // piste
  { x: 1880, z: -1450, r: 230, b: 160 },
];

// routes (polylignes x,z) : servent au relief (nivellement), à la carte du sol et aux véhicules
export const ROADS = [
  { w: 16, pts: [[60, 40], [400, -200], [900, -620], [1450, -1050], [1880, -1450], [2150, -1600]] },     // route de la mine
  { w: 14, pts: [[-60, 60], [-500, 420], [-1100, 900], [-1800, 1450], [-2350, 1750], [-2700, 1900]] },    // route de l'astroport
  { w: 12, pts: [[-40, -60], [-500, -380], [-1000, -700], [-1350, -900]] },                                // route de la centrale
  { w: 10, pts: [[80, 80], [380, 420], [520, 700]] },                                                       // quartier est
  { w: 10, pts: [[-1350, -900], [-1150, -250], [-900, 200], [-500, 420]] },                                // rocade ouest
  { w: 9, pts: [[-500, 420], [-200, 820], [250, 900], [520, 700], [700, 300], [400, -200]] },              // rocade sud
  { w: 12, pts: [[2150, -1600], [2500, -1350], [2900, -1250], [3350, -1300], [3800, -1550], [4200, -2000], [4350, -2500], [4150, -3100], [3700, -3500], [3100, -3700], [2500, -3550], [2050, -3100], [1850, -2500], [2000, -1950], [2150, -1600]] }, // tour de la lèvre
];

// distance d'un point à une polyligne (rapide, sans allocation)
export function roadDist(x, z, pts) {
  let best = 1e9;
  for (let i = 0; i < pts.length - 1; i++) {
    const ax = pts[i][0], az = pts[i][1], bx = pts[i + 1][0], bz = pts[i + 1][1];
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    let t = ((x - ax) * dx + (z - az) * dz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
    const ex = ax + dx * t - x, ez = az + dz * t - z, d = ex * ex + ez * ez; if (d < best) best = d;
  }
  return Math.sqrt(best);
}

// petits cratères secondaires
const SMALL = [];
{ const r = mulberry32(77); for (let i = 0; i < 70; i++) { const a = r() * 6.283, d = 600 + Math.pow(r(), 0.7) * 11000, R = 15 + Math.pow(r(), 3) * 260;
  const x = Math.cos(a) * d, z = Math.sin(a) * d; if (Math.hypot(x - C.x, z - C.z) < C.R * 1.4) continue; SMALL.push([x, z, R]); } }

// buttes à gradins et crêtes basses autour du site : nulles sur les zones bâties, effacées avant 24 km (le maillage y perd
// son détail). Formes d'au moins 400 m : le maillage a des mailles de 30 m à 2 km.
const LIBRES = [[0, 0, 1250], [C.x, C.z, C.R * 1.3], [-1350, -900, 620], [-2700, 1900, 900], [-3900, 2500, 420], [-3000, 2500, 500], [-2000, 2500, 500], [-1500, 2500, 420]];
function buttes(x, z) {
  const d = Math.hypot(x, z); if (d < 1250 || d > 24000) return 0;
  let w = 1 - smooth(15000, 24000, d); for (const [a, b, r] of LIBRES) { w *= smooth(r, r + 1100, Math.hypot(x - a, z - b)); if (w === 0) return 0; }
  const v = (noise2(x / 1500 + 21, z / 1500 - 8) + 0.35 * noise2(x / 520 - 4, z / 520 + 6)) * 1.9 + 0.7, q = Math.max(0, v), f = q - Math.floor(q);
  const c = 1 - Math.abs(noise2(x / 700 + 40, z / 700));
  return w * (30 * (Math.floor(q) + smooth(0.74, 1, f) + 0.12 * f) + 9 * c * c * c);
}

// relief brut (sans nivellement) : bassins ondulés, buttes, crêtes lointaines
function baseH(x, z, detail) {
  let h = 38 * noise2(x / 3400, z / 3400) + 16 * noise2(x / 1300 + 7, z / 1300 - 3);
  const d = Math.hypot(x, z);
  // chaînes de montagnes à l'horizon (visibles depuis la tour et pendant la descente)
  if (d > 6000) {
    const m = smooth(6000, 30000, d);
    const rg = 1 - Math.abs(noise2(x / 22000 + 3, z / 22000 - 5)); const rg2 = 1 - Math.abs(noise2(x / 7000 - 1, z / 7000 + 2));
    h += m * (1400 * rg * rg * rg + 380 * rg2 * rg2 * rg) - m * 300;
  }
  if (detail > 0) h += buttes(x, z) + 5.5 * noise2(x / 420, z / 420) + 2.2 * noise2(x / 150 + 11, z / 150);
  if (detail > 1) h += 0.9 * noise2(x / 47, z / 47 - 4) + 0.35 * noise2(x / 17, z / 17 + 9);
  return h;
}
const H0 = baseH(0, 0, 2);

function craterProfile(d, R, depth, rim) {
  const q = d / R;
  if (q < 1) return -depth * (1 - q * q) * (1 - q * q * 0.25) + rim * Math.pow(q, 6);
  return rim * Math.exp(-(q - 1) * (q - 1) / 0.03) * 0.25 + rim * 0.75 * Math.exp(-(q - 1) / 0.35);
}

// fond de la fosse : gradins de 15 m (banquette plate puis talus raide)
export function pitDepth(x, z) {
  const d = Math.hypot(x - P.x, z - P.z); if (d >= P.R) return 0;
  const raw = Math.min(P.n * P.bench, (P.R - d) * P.k);
  const q = raw / P.bench, f = q - Math.floor(q);
  return (Math.floor(q) + smooth(0.62, 1.0, f)) * P.bench;
}

function bigShape(x, z) { let h = baseH(x, z, 0) - H0; const dc = Math.hypot(x - C.x, z - C.z); if (dc < C.R * 4) h += craterProfile(dc, C.R, C.depth, C.rim); return h; }
const flatTargets = FLATS.map(f => bigShape(f.x, f.z)); flatTargets[0] = flatTargets[1];
function flatW(f, x, z) {
  if (f.rx) { const c = Math.cos(f.a), s = Math.sin(f.a), dx = x - f.x, dz = z - f.z, u = Math.abs(dx * c + dz * s) - f.rx, v = Math.abs(-dx * s + dz * c) - f.rz;
    const d = Math.hypot(Math.max(u, 0), Math.max(v, 0)) + Math.min(Math.max(u, v), 0); return 1 - smooth(0, f.b, d); }
  return 1 - smooth(f.r, f.r + f.b, Math.hypot(x - f.x, z - f.z));
}

// altitude du sol (m) ; detail : 0 grandes formes, 1 moyen, 2 tout
export function heightAt(x, z, detail = 2) { return rawHeight(x, z, detail) - OFF; }
function rawHeight(x, z, detail) {
  let h = baseH(x, z, detail) - H0;
  // cratère principal et éjecta
  const dc = Math.hypot(x - C.x, z - C.z);
  if (dc < C.R * 4) h += craterProfile(dc, C.R, C.depth, C.rim) * (1 + 0.12 * noise2(x / 300, z / 300));
  for (const s of SMALL) { const dx = x - s[0], dz = z - s[1]; if (Math.abs(dx) < s[2] * 3 && Math.abs(dz) < s[2] * 3) h += craterProfile(Math.hypot(dx, dz), s[2], s[2] * 0.22, s[2] * 0.06); }
  // nivellement des zones bâties
  for (let i = 0; i < FLATS.length; i++) { const w = flatW(FLATS[i], x, z); if (w > 0) h = lerp(h, flatTargets[i], w); }
  // routes : nivelées sur le relief lissé
  if (Math.abs(x) < 4600 && z > -4000 && z < 2600) {
    for (const r of ROADS) { const d = roadDist(x, z, r.pts); if (d < r.w + 30) { const w = 1 - smooth(r.w * 0.6, r.w + 30, d); h = lerp(h, roadBase(x, z), w * 0.85); } }
  }
  // fosse à ciel ouvert
  const pd = pitDepth(x, z); if (pd > 0) h = Math.min(h, pitTop() - pd);
  // courbure de la planète
  h -= (x * x + z * z) / (2 * PLANET_R);
  return h;
}
let _pitTop = null, OFF = 0; OFF = rawHeight(0, 0, 2);
function pitTop() { if (_pitTop === null) _pitTop = bigShape(P.x, P.z) - 6; return _pitTop; }
function roadBase(x, z) {
  let h = bigShape(x, z);
  for (let i = 0; i < FLATS.length; i++) { const w = flatW(FLATS[i], x, z); if (w > 0) h = lerp(h, flatTargets[i], w); }
  return h;
}

// point le long d'une polyligne (abscisse s en m) → [x, z, angle]
export function polyLength(pts) { let L = 0; for (let i = 0; i < pts.length - 1; i++) L += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]); return L; }
export function polyAt(pts, s) {
  for (let i = 0; i < pts.length - 1; i++) {
    const dx = pts[i + 1][0] - pts[i][0], dz = pts[i + 1][1] - pts[i][1], l = Math.hypot(dx, dz);
    if (s <= l || i === pts.length - 2) { const t = Math.min(1, Math.max(0, s / l)); return [pts[i][0] + dx * t, pts[i][1] + dz * t, Math.atan2(dx, dz)]; }
    s -= l;
  }
  return [pts[0][0], pts[0][1], 0];
}
