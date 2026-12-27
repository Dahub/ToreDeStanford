// ============================================================================
//  Lueur des enseignes et des vitrines (nuit, voie WebGPU) : une carte vue de dessus des deux quartiers de la ville.
//  Chaque néon et chaque vitrine du kit y dépose sa couleur sur une douzaine de mètres ; le sol, les façades, les arbres
//  et le mobilier la relisent dans leur émission (couleur diffuse × lueur). Des milliers de sources, aucune lampe : une
//  lecture de texture par fragment, quel que soit le nombre d'enseignes.
//
//  semer(mesh)        → dépose les sources d'une BatchedMesh du kit (matériaux userData.kit.neon ou .fen)
//  semerPoses(tache)  → la même chose depuis les poses d'un tronçon du kit, sans BatchedMesh
//  finirLueur()       → transforme la carte en texture (une fois la ville assemblée)
//  lueur.force.value  → 0 le jour et hors de l'anneau ; réglé par index.html
//  lueur.inverse      → inverse de la matrice de la station, qui tourne (réglé par index.html)
//  lueurNoeud()       → vec3 TSL, éclairement au point dessiné
//  Limites : ni ombre ni direction (une lueur traverse un angle de mur), et rien sur les murs en terrasses.
//  L'ancienne voie WebGL ne la relit pas.
// ============================================================================
import * as THREE from 'three';
import { TSL } from './rendu.js';
import { FLOOR, SEC } from './zones.js';

const NX = 4096, NY = 256, LX = 2 * SEC, LY = 256, PX = LX / NX, PY = LY / NY;   // ≈ 1,2 m × 1 m par texel
const H_MAX = 14, PORTEE = 12, GAIN = 0.11, PLAFOND = 1.6;

const tex = new THREE.DataTexture(new Uint16Array(NX * NY * 4), NX, NY, THREE.RGBAFormat, THREE.HalfFloatType);
tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.needsUpdate = true;
export const lueur = { tex, force: { value: 0 }, inverse: new THREE.Matrix4(), sources: 0 };

let carte = null, cases = null;   // cases : sources additionnées par texel et par hauteur (paliers de 2,5 m), étalées à la fin
const amas = new WeakMap();   // géométrie → centres et surfaces, par cases de 2 m

function amasDe(geo, start = 0, count = Infinity, cle0 = geo) {
  if (amas.has(cle0)) return amas.get(cle0);
  const P = geo.attributes.position, I = geo.index; count = Math.min(count, (I ? I.count : P.count) - start);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), parCase = new Map();
  for (let i = start; i < start + count; i += 3) {
    const v = (k) => I ? I.getX(k) : k;
    a.fromBufferAttribute(P, v(i)); b.fromBufferAttribute(P, v(i + 1)); c.fromBufferAttribute(P, v(i + 2));
    const x = (a.x + b.x + c.x) / 3, y = (a.y + b.y + c.y) / 3, z = (a.z + b.z + c.z) / 3;
    const A = n.crossVectors(b.sub(a), c.sub(a)).length() / 2; if (!(A > 0)) continue;
    const cle = Math.round(x / 2) + ',' + Math.round(y / 2) + ',' + Math.round(z / 2);
    let k = parCase.get(cle); if (!k) parCase.set(cle, k = [0, 0, 0, 0]);
    k[0] += x * A; k[1] += y * A; k[2] += z * A; k[3] += A;
  }
  const L = [...parCase.values()].map(([x, y, z, A]) => [new THREE.Vector3(x / A, y / A, z / A), A]);
  amas.set(cle0, L); return L;
}

function deposer(s, y, h, r, g, b) {
  const cx = s / PX, cy = (y + LY / 2) / PY, rx = Math.ceil(PORTEE / PX), ry = Math.ceil(PORTEE / PY), h2 = Math.max(2.5, h) ** 2;
  for (let j = Math.max(0, Math.floor(cy - ry)); j <= Math.min(NY - 1, cy + ry); j++) for (let i = Math.max(0, Math.floor(cx - rx)); i <= Math.min(NX - 1, cx + rx); i++) {
    const dx = (i + 0.5 - cx) * PX, dy = (j + 0.5 - cy) * PY, d2 = dx * dx + dy * dy, f = 1 - d2 / (PORTEE * PORTEE); if (f <= 0) continue;
    const w = GAIN * f * f / (d2 + h2), k = (j * NX + i) * 3;
    carte[k] += r * w; carte[k + 1] += g * w; carte[k + 2] += b * w;
  }
}

const _M = new THREE.Matrix4(), _p = new THREE.Vector3();
function semeur(mat) {   // null si le matériau n'éclaire pas ; sinon (matrice, amas) → dépôt
  const kit = mat?.userData?.kit; if (!TSL || !kit || !(kit.neon || kit.fen)) return null;
  cases ??= new Map();
  // couleur émise : celle du néon ; une teinte moyenne pour les affiches et les pièces de l'atlas (vitrines plus vives)
  const e = mat.emissive, blanc = e.r + e.g + e.b > 2.99, k = 7 * (kit.intens ?? 1);
  const C = kit.fen ? (/boutique/.test(mat.name) ? [1.5, 1.1, 0.7] : [0.45, 0.36, 0.24]) : blanc ? [0.5 * k, 0.4 * k, 0.5 * k] : [e.r * k, e.g * k, e.b * k];
  return (M, L) => {
    const ech = M.getMaxScaleOnAxis() ** 2;
    for (const [c, A] of L) {
      const p = _p.copy(c).applyMatrix4(M), h = FLOOR - Math.hypot(p.x, p.z); if (h > H_MAX || h < -2) continue;
      let s = Math.atan2(p.z, p.x) * FLOOR; if (s < -PORTEE) s += 2 * Math.PI * FLOOR;
      const a = A * ech, i = Math.floor(s / PX), j = Math.floor((p.y + LY / 2) / PY), n = Math.max(1, Math.round(h / 2.5));
      const cle = ((i + 64) * 512 + j) * 8 + n;
      let k = cases.get(cle); if (!k) cases.set(cle, k = [(i + 0.5) * PX, (j + 0.5) * PY - LY / 2, n * 2.5, 0, 0, 0]);
      k[3] += C[0] * a; k[4] += C[1] * a; k[5] += C[2] * a; lueur.sources++;
    }
  };
}
export function semer(bm) {
  const poser = bm.isBatchedMesh && semeur(bm.material); if (!poser) return;
  const parGeo = new Map();
  for (let id = 0; id < bm.instanceCount; id++) {
    const gid = bm.getGeometryIdAt(id); let L = parGeo.get(gid);
    if (!L) { const { start, count } = bm.getGeometryRangeAt(gid); parGeo.set(gid, L = amasDe(bm.geometry, start, count, {})); }
    bm.getMatrixAt(id, _M); poser(_M, L);
  }
}
// pareil depuis les poses d'un tronçon du kit (tâche de construire(…, { differe: true })), sans bâtir la BatchedMesh
export function semerPoses({ materiau, liste }) {
  const poser = semeur(materiau); if (!poser) return;
  for (const { part, L } of liste) { const A = amasDe(part.geometrie); for (const x of L) poser(x.m, A); }
}

export function finirLueur() {
  if (!cases) return;
  carte = new Float32Array(NX * NY * 3); for (const k of cases.values()) deposer(...k); cases = null;
  const D = tex.image.data, H = THREE.DataUtils.toHalfFloat, un = H(1);
  for (let i = 0; i < NX * NY; i++) {
    let r = carte[i * 3], g = carte[i * 3 + 1], b = carte[i * 3 + 2]; const l = (r + g + b) / 3, sat = (x) => Math.max(0, l + (x - l) * 1.35);
    r = sat(r); g = sat(g); b = sat(b); const m = Math.max(r, g, b);   // les vitrines, chaudes et nombreuses, noieraient la couleur des néons
    if (m <= 0) { D[i * 4 + 3] = un; continue; }
    const k = 1 / (1 + m / PLAFOND);   // genou doux : une devanture chargée ne brûle pas le trottoir
    D[i * 4] = H(r * k); D[i * 4 + 1] = H(g * k); D[i * 4 + 2] = H(b * k); D[i * 4 + 3] = un;
  }
  carte = null; tex.needsUpdate = true;
}

let noeud = null;
export function lueurNoeud() {
  if (noeud) return noeud;
  const { uniform, texture, vec2, vec3, vec4, atan, length, exp, max, step, float, Fn, positionWorld } = TSL;
  const inv = uniform(lueur.inverse).onRenderUpdate(() => lueur.inverse), f = uniform(0).onRenderUpdate(() => lueur.force.value);
  noeud = Fn(() => {
    const p = inv.mul(vec4(positionWorld, 1.0)).xyz.toVar(), d = length(p.xz), h = float(FLOOR).sub(d);
    const u = atan(p.z, p.x).mul(FLOOR / LX), v = p.y.div(LY).add(0.5);
    const dans = step(0.0, u).mul(step(u, 1.0)).mul(step(0.0, v)).mul(step(v, 1.0));
    return vec3(texture(tex, vec2(u, v)).level(0).rgb).mul(exp(max(h.sub(4.0), 0.0).div(-6.0))).mul(dans).mul(f);
  })();
  return noeud;
}
