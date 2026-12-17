// ============================================================================
//  Shaders de city.js en TSL (voie WebGPU) : façades procédurales à intérieurs simulés (facadeMaterial) et enseignes
//  (signM). Portage à l'identique des onBeforeCompile, qui restent la voie WebGL. Chargé seulement en WebGPU.
// ============================================================================
import * as THREE from 'three/webgpu';
import {
  Fn, attribute, varying, vec2, vec3, vec4, float, floor, fract, sin, dot, mix, smoothstep, step, clamp, min, max, abs,
  pow, length, normalize, select, texture, fwidth, dFdx, dFdy, cross, sign, positionGeometry,
  normalGeometry, positionWorld, positionView, cameraPosition, modelWorldMatrix, normalView, materialColor, materialEmissive,
  diffuseColor,
} from 'three/tsl';
import { partage } from './rendu.js';

const ss = smoothstep;
const bh = (p) => fract(sin(dot(p, vec2(41.3, 289.1))).mul(13758.5453));
const bvn = Fn(([p]) => {
  const i = floor(p).toVar(), f0 = fract(p), f = f0.mul(f0).mul(float(3.0).sub(f0.mul(2.0))).toVar();
  return mix(mix(bh(i), bh(i.add(vec2(1.0, 0.0))), f.x), mix(bh(i.add(vec2(0.0, 1.0))), bh(i.add(vec2(1.0, 1.0))), f.x), f.y);
}).setLayout({ name: 'bvn', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] });
const bfbm = (p) => bvn(p).mul(0.5).add(bvn(p.mul(2.07).add(3.1)).mul(0.25)).add(bvn(p.mul(4.13).add(7.7)).mul(0.125));

// la pièce vue par la fenêtre (interior mapping) : couleur (rgb) et allumée ou non (a)
const roomCol = Fn(([cf, ci, W, Hh, d0, seed, gfl]) => {
  const D = select(gfl, 6.5, 4.3).toVar();
  const o = vec3(cf.x.mul(W), cf.y.mul(Hh), 0.0).toVar();
  const d = vec3(d0.x, d0.y, max(d0.z, 0.05)).toVar();
  const tx = select(d.x.greaterThan(0.0), W.sub(o.x).div(max(d.x, 1e-4)), o.x.div(max(d.x.negate(), 1e-4)));
  const ty = select(d.y.greaterThan(0.0), Hh.sub(o.y).div(max(d.y, 1e-4)), o.y.div(max(d.y.negate(), 1e-4))).toVar();
  const tz = D.div(d.z).toVar();
  const t = min(min(tx, ty), tz).toVar();
  const h = o.add(d.mul(t)).toVar();
  const rc = ci.add(vec2(seed, seed.mul(0.37))).toVar();
  const r = bh(rc).toVar(), r2 = bh(rc.add(7.13)).toVar(), r3 = bh(rc.add(3.7)).toVar();
  const wallc = mix(vec3(0.7, 0.66, 0.58), vec3(0.5, 0.55, 0.6), r2).toVar();
  wallc.assign(select(r3.greaterThan(0.8), mix(wallc, vec3(0.74, 0.56, 0.43), 0.6), wallc));
  // fond de la pièce
  const fx = h.x.div(W).toVar();
  const cz = wallc.toVar();
  cz.mulAssign(select(h.y.lessThan(0.85).and(fx.greaterThan(0.1)).and(fx.lessThan(r.mul(0.75).add(0.1))), 0.38, 1.0));
  cz.assign(select(h.y.greaterThan(1.3).and(h.y.lessThan(2.0)).and(abs(fx.sub(0.5)).lessThan(0.16)).and(r.greaterThan(0.55)), mix(cz, vec3(0.22, 0.28, 0.36), 0.75), cz));
  const czg = mix(cz, vec3(0.92, 0.9, 0.84), 0.35).toVar();
  czg.assign(select(h.y.lessThan(1.1).and(fract(fx.mul(3.0)).lessThan(0.8)), mix(czg, vec3(0.55, 0.35, 0.25).mul(r3.mul(0.8).add(0.6)), 0.7), czg));
  cz.assign(select(gfl, czg, cz));
  // sol ou plafond, ou murs latéraux
  const cy = select(d.y.lessThan(0.0), vec3(0.4, 0.29, 0.2).mul(fract(h.z.mul(0.9).add(h.x.mul(0.2))).mul(0.25).add(0.8)), vec3(0.94, 0.93, 0.9));
  const c = select(t.equal(tz), cz, select(t.equal(ty), cy, wallc.mul(0.8))).toVar();
  c.mulAssign(mix(1.0, 0.5, clamp(t.div(D), 0.0, 1.0).mul(0.8)));
  const cv = float(1.0).sub(ss(0.16, 0.3, min(cf.x, float(1.0).sub(cf.x))));
  c.assign(select(r2.greaterThan(0.72).and(gfl.not()), mix(c, vec3(0.86, 0.83, 0.77), cv.mul(0.9)), c));
  const lampe = vec3(1.0, 0.86, 0.62).mul(0.6).mul(float(1.0).sub(ss(0.0, 0.35, length(h.xz.sub(vec2(W.mul(0.5), D.mul(0.45)))).div(W))));
  c.addAssign(select(t.equal(ty).and(d.y.greaterThan(0.0)), lampe, vec3(0.0)));
  return vec4(c, step(0.42, r));
}).setLayout({ name: 'roomCol', type: 'vec4', inputs: [
  { name: 'cf', type: 'vec2' }, { name: 'ci', type: 'vec2' }, { name: 'W', type: 'float' }, { name: 'Hh', type: 'float' },
  { name: 'd0', type: 'vec3' }, { name: 'seed', type: 'float' }, { name: 'gfl', type: 'bool' }] });

// colonnes de la matrice d'instance : attributs aIm0..aIm2 (copies des trois premières colonnes de instanceMatrix) posés
// par city.js (facadeMesh) sur la géométrie de chaque InstancedMesh, à appeler une fois les matrices posées.
// Pas d'InterleavedBufferAttribute sur instanceMatrix : WebGPURenderer lie alors le tampon du premier maillage qui
// partage le matériau à tous les autres (erreur de validation « Instance range… requires a larger buffer »).
export function colonnesInstance(geo, im) {
  const a = im.instanceMatrix.array, n = im.count;
  for (let k = 0; k < 3; k++) {
    const c = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) for (let j = 0; j < 4; j++) c[i * 4 + j] = a[i * 16 + k * 4 + j];
    geo.setAttribute('aIm' + k, new THREE.InstancedBufferAttribute(c, 4));
  }
}

const PAL = [[1.02, 0.96, 0.86], [1.0, 0.84, 0.6], [1.0, 0.8, 0.74], [0.9, 0.91, 0.9], [0.82, 0.88, 0.77], [0.8, 0.88, 0.95], [1.06, 1.05, 1.03], [0.95, 0.62, 0.46]];
const un = float(1.0);

// façades : mêmes uniformes que facadeMaterial (U.uNight, U.tWall, U.tFac : { value }) et fillU
export function facadeMaterialTSL(U, fillU) {
  const m = new THREE.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0 });
  const uNight = partage(U.uNight), uFill = partage(fillU);
  const tFacN = texture(U.tFac.value);
  // la texture des façades arrive après coup (loadTextures remplace U.tFac.value) : le nœud suit la valeur
  tFacN.onRenderUpdate(() => { if (tFacN.value !== U.tFac.value) tFacN.value = U.tFac.value; });

  // ---- sommet : repère de la façade (instance), coordonnées de façade, toit ou mur
  const aSty = attribute('aSty', 'vec4'), aSty2 = attribute('aSty2', 'vec4');
  const c0 = attribute('aIm0', 'vec4').xyz, c1 = attribute('aIm1', 'vec4').xyz, c2 = attribute('aIm2', 'vec4').xyz;
  const nrm = normalGeometry, pos = positionGeometry;
  const isc = vec3(length(c0), length(c1), length(c2));
  const roofV = step(0.5, abs(nrm.y));
  const rr = select(roofV.greaterThan(0.5), vec3(1.0, 0.0, 0.0), vec3(nrm.z, 0.0, nrm.x.negate()));
  const fu = dot(pos.mul(isc), rr).add(dot(isc, abs(rr)).mul(0.5));
  const mm = (v) => modelWorldMatrix.mul(vec4(c0.mul(v.x).add(c1.mul(v.y)).add(c2.mul(v.z)), 0.0)).xyz;
  const sty = varying(aSty, 'vSty'), sty2 = varying(aSty2, 'vSty2');
  const fac = varying(vec2(fu.add(aSty.y.mul(17.0)), pos.y.mul(isc.y).add(aSty2.x)), 'vFac');
  const roof = varying(roofV, 'vRoof');
  const rw = varying(normalize(mm(rr)), 'vRw'), uw = varying(normalize(mm(vec3(0.0, 1.0, 0.0))), 'vUw'), nw = varying(normalize(mm(nrm)), 'vNw');
  const view = varying(positionWorld.sub(cameraPosition), 'vView');

  // ---- fragment : le calcul de map_fragment, partagé par couleur, rugosité, métal, normale et émission
  const fl = sty.z, bay = sty.w, st = floor(sty.x.add(0.5)).toVar('fSt');
  const is = (k) => st.equal(k);
  const cl = vec2(fac.x.div(bay), fac.y.div(fl)).toVar('fCl'), cf = fract(cl).toVar('fCf'), ci = floor(cl).toVar('fCi');
  const gfl = ci.y.lessThan(0.5), ngfl = gfl.not();
  const wr0 = select(is(0), vec4(0.03, 0.05, 0.97, 0.97), select(is(1).or(is(4)), vec4(0.22, 0.22, 0.78, 0.84), select(is(2), vec4(0.0, 0.32, 1.0, 0.88),
    select(is(5), vec4(0.2, 0.2, 0.8, 0.86), select(is(6), vec4(0.27, 0.08, 0.73, 0.86), vec4(0.12, 0.12, 0.88, 0.9))))));
  const wr = select(gfl, select(is(6), vec4(0.12, 0.04, 0.88, 0.9), vec4(0.05, 0.18, 0.95, 0.92)), wr0).toVar('fWr');
  const fw = fwidth(cl).mul(0.9).add(1e-4).toVar('fFw');
  let inW = ss(wr.x.sub(fw.x), wr.x.add(fw.x), cf.x).mul(un.sub(ss(wr.z.sub(fw.x), wr.z.add(fw.x), cf.x)))
    .mul(ss(wr.y.sub(fw.y), wr.y.add(fw.y), cf.y)).mul(un.sub(ss(wr.w.sub(fw.y), wr.w.add(fw.y), cf.y)));
  inW = inW.mul(select(is(2).and(ngfl), ss(0.02, 0.05, fract(fac.x.div(1.3))), 1.0)).toVar('fInW');
  // encadrements et petits bois
  const ex = min(cf.x.sub(wr.x), wr.z.sub(cf.x)).mul(bay), ey = min(cf.y.sub(wr.y), wr.w.sub(cf.y)).mul(fl);
  let frm = inW.mul(un.sub(ss(0.05, 0.08, min(ex, ey))));
  frm = select(ngfl.and(is(1).or(is(4)).or(is(6))), max(frm, inW.mul(un.sub(ss(0.02, 0.04, abs(cf.x.sub(0.5)).mul(bay))))), frm);
  frm = select(ngfl.and(is(6)), max(frm, inW.mul(un.sub(ss(0.015, 0.03, abs(cf.y.sub(0.62)).mul(fl))))), frm);
  frm = select(ngfl.and(is(5)), max(frm, inW.mul(un.sub(ss(0.02, 0.035, abs(cf.y.sub(0.7)).mul(fl))))), frm);
  frm = select(is(0).or(is(2)), 0.0, frm).toVar('fFrm');
  const gls = max(inW.sub(frm), 0.0).toVar('fGls');
  // matériau du mur, d'après la texture des façades (tableau de photos)
  const pal = floor(sty2.w.add(0.5));
  let palC = vec3(...PAL[7]);
  for (let k = 6; k >= 0; k--) palC = select(pal.equal(k), vec3(...PAL[k]), palC);
  const L1 = select(fract(sty.y.mul(3.7)).lessThan(0.5), 2.0, 3.0);
  const L = select(is(1), L1, select(is(2), 6.0, select(is(3), 7.0, select(is(4), select(sty2.y.lessThan(0.55), 0.0, 1.0),
    select(is(5), 4.0, select(is(6), select(gfl, 8.0, 5.0), 6.0))))));
  const tsz = select(is(1), 3.8, select(is(2), 3.0, select(is(3), 2.8, select(is(4), 2.4, select(is(5), 2.2, select(is(6), select(gfl, 2.6, 3.6), 3.0))))));
  const tint = select(is(1), palC.mul(select(L1.greaterThan(2.5), 1.12, 1.08)), select(is(2), vec3(1.32, 1.3, 1.26),
    select(is(3), mix(vec3(1.05), vec3(1.5, 1.12, 0.85), sty2.y), select(is(4), vec3(sty2.y.mul(0.15).add(0.95)),
      select(is(5), select(sty2.y.greaterThan(0.62), vec3(0.78, 0.76, 0.74), vec3(1.0)), select(is(6), select(gfl, vec3(1.05, 1.0, 0.92), vec3(1.55, 1.47, 1.32)), vec3(1.0)))))));
  const tx = tFacN.sample(fac.add(vec2(sty.y.mul(7.3), 0.0)).div(tsz)).depth(L).rgb.toVar('fTx');
  const gH0 = dot(tx, vec3(0.333)).mul(select(is(1), 0.012, select(is(4).or(is(6)), 0.04, 0.025)));
  const wt = texture(U.tWall.value, fac.div(6.0)).rgb, wl = mix(1.0, dot(wt, vec3(0.33)).mul(1.7), 0.35).toVar('fWl');
  let wallC = select(is(0), vec3(0.16, 0.18, 0.2).mul(wl), tx.mul(tint));
  wallC = select(is(4).and(cf.y.greaterThan(0.86)).and(cf.y.lessThan(0.93)).and(cf.x.greaterThan(0.17)).and(cf.x.lessThan(0.83)).and(ngfl), vec3(0.7, 0.68, 0.62), wallC);
  wallC = wallC.mul(select(is(6).and(ngfl).and(cf.y.lessThan(0.08)), 1.08, 1.0)).toVar('fWall0');
  // salissures : coulures sous les fenêtres et sous l'acrotère, taches, crasse qui monte du sol
  const colN = bh(vec2(floor(fac.x.mul(3.0)), sty.y));
  const under = select(is(0).or(is(2)).or(gfl), 0.0, step(wr.x.add(0.02), cf.x).mul(step(cf.x, wr.z.sub(0.02))).mul(step(cf.y, wr.y)).mul(un.sub(ss(0.0, 1.4, wr.y.sub(cf.y).mul(fl)))));
  const roofS = un.sub(ss(0.0, 3.2, sty2.z.sub(fac.y))).mul(bh(vec2(floor(fac.x.mul(2.3)), sty.y.add(1.0))).mul(0.65).add(0.35));
  const patchy = bfbm(fac.mul(vec2(0.09, 0.06)).add(sty.y)), dirt = bfbm(vec2(fac.x.mul(1.7), fac.y.mul(0.12)).add(sty.y.mul(3.0))).toVar('fDirt');
  const rise = un.sub(ss(0.25, dirt.mul(0.8).add(1.6), fac.y));
  const kS = un.sub(under.mul(colN.mul(0.5).add(0.5)).mul(0.2)).sub(roofS.mul(0.24).mul(ss(0.3, 0.7, dirt.add(0.3))));
  wallC = wallC.mul(kS.mul(patchy.mul(0.26).add(0.86))).toVar('fWall1');
  wallC = mix(wallC, wallC.mul(vec3(0.7, 0.74, 0.62)), rise.mul(0.55));
  const socle = fac.y.lessThan(0.55);
  wallC = select(socle, vec3(0.3, 0.3, 0.29).mul(wl), wallC);
  const glsS = select(socle, 0.0, gls), frmS = select(socle, 0.0, frm);
  wallC = wallC.mul(ss(0.0, 1.8, fac.y).mul(0.3).add(0.7));
  const Vd = normalize(view).toVar('fVd'), ndv = clamp(dot(Vd, nw).negate(), 0.0, 1.0);
  const dts = vec3(dot(Vd, rw), dot(Vd, uw), dot(Vd, nw).negate());
  const piece = roomCol(cf, ci, bay, fl, dts, sty.y, gfl).toVar('fRoom');
  const vitree = glsS.greaterThan(0.01).and(roof.lessThan(0.5));
  const room = select(vitree, piece.rgb, vec3(0.0)), lit = select(vitree, piece.a, 0.0);
  const frC = select(is(4).or(is(5)).or(is(3)), vec3(0.12, 0.12, 0.13), select(is(0), vec3(0.2), vec3(0.86, 0.85, 0.81)));
  const toit = roof.greaterThan(0.5);
  const col = select(toit, vec3(0.4, 0.4, 0.39).mul(wl), mix(mix(wallC, vec3(0.02, 0.03, 0.035), glsS), frC, frmS)).toVar('fCol');
  const wG = select(toit, 0.0, glsS).toVar('fWG'), frmF = select(toit, 0.0, frmS), gH = select(toit, 0.0, gH0);
  const fres = pow(un.sub(ndv), 4.0);
  const roomE = room.mul(wG).mul(un.sub(fres)).mul(select(gfl, 1.5, 1.0));

  m.colorNode = vec4(materialColor.mul(col), 1.0);
  m.roughnessNode = mix(0.85, bvn(fac.mul(1.3)).mul(0.16).add(0.05), wG);
  m.metalnessNode = mix(0.0, 0.15, wG);
  // relief du mur (perturb, d'après les dérivées écran), éteint sur le verre et les encadrements
  {
    const bk = un.sub(wG).mul(un.sub(frmF));
    const dpx = dFdx(positionView), dpy = dFdy(positionView), hx = dFdx(gH).mul(bk), hy = dFdy(gH).mul(bk);
    const n = normalView;
    const r1 = cross(dpy, n), r2 = cross(n, dpx), det = dot(dpx, r1);
    const grd = sign(det).mul(r1.mul(hx).add(r2.mul(hy)));
    m.normalNode = normalize(abs(det).mul(n).sub(grd));
  }
  m.emissiveNode = materialEmissive.add(roomE.mul(uNight.mul(lit.mul(1.6).sub(0.08)).add(0.1))).add(diffuseColor.rgb.mul(uFill));
  return m;
}

// enseignes : émission += couleur × (0,25 + uSN × 2,2) (sU : { value })
export function enseigneTSL(m, sU) {
  m.emissiveNode = materialEmissive.add(diffuseColor.rgb.mul(partage(sU).mul(2.2).add(0.25)));
  return m;
}
