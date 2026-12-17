// ============================================================================
//  Shaders d'index.html en TSL (voie WebGPU) : environnements cuits en PMREM, ciel (Voie lactée), étoiles, étoile,
//  planètes, atmosphère, anneau de la géante. Portage à l'identique des ShaderMaterial GLSL d'index.html, qui restent
//  la voie WebGL (?rendu=webgl). Chargé par index.html seulement en WebGPU (rendu.js : NOEUDS).
// ============================================================================
import * as THREE from 'three/webgpu';
import {
  Fn, uniform, positionLocal, vec2, vec3, vec4, float, normalize, dot, mix, smoothstep, sin, cos, atan, abs, clamp, max, exp, pow,
  length, uv, instancedBufferAttribute, sqrt, acos, cross, sign, floor, fract, step, dFdx, dFdy, fwidth, If, Loop, Continue, Discard,
  positionWorld, normalWorld, cameraPosition, select,
} from 'three/tsl';
import { fbm, fbm4, snoise, craters } from './tsl-bruit.js';
import { cleUnique } from './rendu.js';

const carre = (x) => x.mul(x);   // pow(x, 2.0) de GLSL (le compilateur en fait x·x, x négatif compris)

// une sphère d'environnement (dedans, BackSide), couleur calculée d'après la direction (positionLocal normalisée)
function sphereEnv(couleur) {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, fog: false });
  m.colorNode = Fn(() => couleur(normalize(positionLocal)))();
  return new THREE.Mesh(new THREE.SphereGeometry(100, 64, 32), m);
}

// dehors : le reflet chaud de la planète (sous la station) et le noir de l'espace
export function envDehors({ planetDir, sunDir, cosP }) {
  const pd = uniform(planetDir), sd = uniform(sunDir), pc = uniform(new THREE.Color(0.36, 0.18, 0.09));
  return sphereEnv((n) => {
    const cp = smoothstep(cosP - 0.04, cosP + 0.03, dot(n, pd));
    const lit = float(0.25).add(smoothstep(-0.5, 0.6, dot(normalize(n.sub(pd.mul(0.75))), sd)).mul(0.75));
    return pc.mul(cp).mul(lit).add(vec3(0.006, 0.008, 0.014));
  });
}

// dans l'anneau : brume, parois de la vallée, espace par les baies, collier lumineux au zénith, sol
export function envAnneau() {
  return sphereEnv((n) => {
    const u = n.y, az = atan(n.z, n.x);
    const haze = vec3(0.36, 0.43, 0.38);
    const walls = mix(vec3(0.34, 0.42, 0.3), vec3(0.66, 0.68, 0.66), sin(az.mul(9.0)).mul(sin(az.mul(3.0).add(1.0))).mul(0.5).add(0.5));
    const space = vec3(0.025, 0.03, 0.045);
    let c = mix(haze, walls, smoothstep(0.05, 0.35, u));
    c = mix(c, space, smoothstep(0.62, 0.82, u));
    c = c.add(vec3(4.0, 3.7, 3.2).mul(smoothstep(0.988, 0.997, u)));
    c = mix(c, vec3(0.16, 0.2, 0.11), float(1).sub(smoothstep(-0.25, 0.02, u)));
    return c.mul(0.9);
  });
}

// dans le moyeu : parois claires, bandeau lumineux à l'équateur
export function envMoyeu() {
  return sphereEnv((n) => {
    const b = float(1).sub(abs(n.y));
    const c = mix(vec3(0.5, 0.55, 0.6), vec3(0.85, 0.88, 0.9), b.mul(b)).add(vec3(1.5, 1.3, 1.1).mul(smoothstep(0.93, 0.99, b)));
    return c.mul(0.8);
  });
}

// PMREM d'une scène d'environnement. En WebGPU les pipelines se compilent en arrière-plan et un objet n'est pas dessiné
// tant que le sien n'est pas prêt : PMREMGenerator.fromScene capturerait une scène vide (environnement noir pendant
// ~20 s). On compile d'abord la scène pour une cible cube du même format que la source de la PMREM.
export async function pmremScene(renderer, sceneEnv, near = 0.1, far = 1000) {
  const rt = new THREE.CubeRenderTarget(256, { type: THREE.HalfFloatType, colorSpace: THREE.LinearSRGBColorSpace, depthBuffer: true,
    generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const cc = new THREE.CubeCamera(near, far, rt);
  const prev = renderer.getRenderTarget();
  renderer.setRenderTarget(rt);
  await renderer.compileAsync(sceneEnv, cc.children[0]);
  renderer.setRenderTarget(prev); rt.dispose();
  return new THREE.PMREMGenerator(renderer).fromScene(sceneEnv, 0, near, far).texture;
}

// ---------- ciel lointain ----------
// la Voie lactée, cuite une fois dans un cube (comme skyMat d'index.html) : bande, bulbe, amas, bandes sombres, nébuleuses
export async function voieLactee(renderer, { gN, gCore, intensite = 0.06, taille = 1024 }) {
  const uN = uniform(gN), uCore = uniform(gCore);
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
  m.colorNode = Fn(() => {
    const d = normalize(positionLocal).toVar(), lat = dot(d, uN).toVar();
    const core = pow(max(dot(d, uCore), 0.0), 3.0).toVar();
    const width = float(0.02).add(core.mul(0.06)).toVar();
    const band = exp(lat.mul(lat).div(width).negate()).toVar();
    const n = fbm(d.mul(2.2)).mul(0.5).add(0.5), n2 = fbm(d.mul(7.0).add(3.0)).mul(0.5).add(0.5);
    const n3 = fbm(d.mul(19.0).add(9.0)).mul(0.5).add(0.5).toVar();
    const clumps = smoothstep(0.32, 0.92, n2.mul(0.62).add(n3.mul(0.5)));
    const warm = vec3(1.0, 0.8, 0.58), cool = vec3(0.52, 0.62, 1.0);
    const col = mix(cool, warm, clamp(core.mul(1.5).add(n.mul(0.35)), 0.0, 1.0)).mul(band).mul(clumps.mul(1.2).add(0.2)).toVar();
    const lanes = smoothstep(0.44, 0.74, fbm(d.mul(6.0).add(11.0)).mul(0.5).add(0.5)).mul(exp(lat.mul(lat).div(width.mul(0.3)).negate()));
    col.mulAssign(float(1.0).sub(lanes.mul(0.92)));
    col.mulAssign(float(1.0).add(core.mul(6.0).mul(band)));
    const hii = smoothstep(0.74, 0.95, fbm(d.mul(5.0).add(31.0)).mul(0.5).add(0.5)).mul(band);
    col.addAssign(vec3(0.95, 0.22, 0.38).mul(hii).mul(0.6));
    const neb = carre(smoothstep(0.55, 0.95, fbm(d.mul(1.6).add(21.0)).mul(0.5).add(0.5)));
    const neb2 = carre(smoothstep(0.6, 0.95, fbm(d.mul(2.1).add(47.0)).mul(0.5).add(0.5)));
    const fil = smoothstep(0.5, 0.8, fbm(d.mul(8.0).add(5.0)).mul(0.5).add(0.5));
    col.addAssign(vec3(0.55, 0.15, 0.3).mul(neb).mul(fil.mul(0.4).add(0.25)).add(vec3(0.1, 0.26, 0.52).mul(neb2).mul(fil.mul(0.35).add(0.2))));
    const n3c = carre(n3).mul(carre(n3)).mul(carre(n3));   // pow(n3, 6.0)
    col.addAssign(vec3(0.9, 0.92, 1.0).mul(n3c).mul(0.18).mul(band));
    return col.mul(intensite);
  })();
  const s = new THREE.Scene(); s.add(new THREE.Mesh(new THREE.SphereGeometry(1000, 64, 32), m));
  const rt = new THREE.CubeRenderTarget(taille, { type: THREE.HalfFloatType });
  const cc = new THREE.CubeCamera(1, 5000, rt);
  const prev = renderer.getRenderTarget();
  renderer.setRenderTarget(rt); await renderer.compileAsync(s, cc.children[0]); renderer.setRenderTarget(prev);
  cc.update(renderer, s); m.dispose();
  return rt.texture;
}

// étoiles : un sprite instancié par étoile (WebGPU ne trace que des points d'un pixel). Même taille qu'en WebGL :
// gl_PointSize = aSize·uPR·1,2 pixels de l'écran ; sizeNode est en pixels CSS, multipliés par le rapport de pixels.
// Renvoie { objet, uniforms: { uDim } } (uDim : atténuation pendant la descente, descente.js).
export function etoiles({ pos, col, siz }) {
  const N = siz.length;
  const aPos = instancedBufferAttribute(new THREE.InstancedBufferAttribute(pos, 3));
  const aCol = instancedBufferAttribute(new THREE.InstancedBufferAttribute(col, 3));
  const aSize = instancedBufferAttribute(new THREE.InstancedBufferAttribute(siz, 1));
  const uDim = uniform(1);
  const m = new THREE.PointsNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: false, fog: false });
  m.positionNode = aPos;
  m.sizeNode = aSize.mul(1.2);
  m.colorNode = Fn(() => {
    const q = uv().sub(0.5), d = length(q).mul(2.0).toVar(), vS = aSize;
    const core = exp(d.mul(d).mul(vS.greaterThan(3.0).select(28.0, 9.0)).negate());
    const halo = exp(d.mul(4.0).negate()).mul(0.1).mul(smoothstep(2.0, 6.0, vS));
    const sp = vS.greaterThan(5.0).select(exp(abs(q.x).mul(60.0).negate()).add(exp(abs(q.y).mul(60.0).negate())).mul(0.12).mul(float(1.0).sub(d)), 0.0);
    return aCol.mul(core.add(halo).add(sp)).mul(uDim);
  })();
  m.opacityNode = float(1);
  const o = new THREE.Sprite(m); o.count = N; o.frustumCulled = false;
  return { objet: o, uniforms: { uDim } };
}

// l'étoile : cœur chaud, couronne, aigrettes de diffraction (plan face à la station, mélange additif)
export function soleil({ taille, couleur, S }) {
  const uCol = uniform(couleur);
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  m.colorNode = Fn(() => {
    const q = uv().sub(0.5).mul(2.0 * S).toVar(), x = length(q).toVar();
    const disc = float(1.0).sub(smoothstep(0.92, 1.0, x));
    const c = mix(uCol, vec3(1.0), 0.7).mul(disc).mul(140.0).toVar();
    const edge = float(1.0).sub(smoothstep(0.5 * S, S, x)).toVar();
    const e1 = max(x.sub(1.0), 0.0);
    c.addAssign(uCol.mul(exp(e1.mul(1.6).negate()).mul(4.0).add(exp(e1.mul(0.35).negate()).mul(1.1)).add(exp(x.mul(0.09).negate()).mul(0.35))).mul(edge));
    const a = atan(q.y, q.x), spikes = pow(abs(cos(a.mul(3.0))), 60.0);
    c.addAssign(uCol.mul(1.2).mul(spikes).mul(exp(x.mul(0.12).negate())).mul(edge));
    return c;
  })();
  return new THREE.Mesh(new THREE.PlaneGeometry(taille, taille), m);
}

// ---------- planètes (rocheuse ou gazeuse), comme planetMat d'index.html ----------
// o : { a, b, c, d, f, haze, hazeAmt, type, bump, crater, seed } ; sunDir et sunCol sont partagés (ils tournent pendant la descente).
// Renvoie un matériau dont .uniforms imite celui du ShaderMaterial (uAnchor, uImpact, uImpR, uCity… réglés après coup).
export function planeteMat(o, { sunDir, sunCol }) {
  const C = (h) => new THREE.Color(h);
  const U = {
    uSun: uniform(sunDir), uSunCol: uniform(sunCol), cA: uniform(C(o.a)), cB: uniform(C(o.b)), cC: uniform(C(o.c)), cD: uniform(C(o.d)),
    cF: uniform(o.f ? C(o.f) : C(o.d).multiplyScalar(1.15)), uHazeAmt: uniform(o.hazeAmt || 0), uCrater: uniform(o.crater ?? 1), uSeed: uniform(o.seed || 0),
    uAnchor: uniform(new THREE.Vector3(1, 0, 0)), uImpact: uniform(new THREE.Vector3(1, 0, 0)), uImpR: uniform(0), uCity: uniform(0),
  };
  const gaz = (o.type || 0) > 1.5, bosse = o.bump || 0;
  const m = new THREE.MeshBasicNodeMaterial({ fog: false });
  m.colorNode = Fn(() => {
    const p = normalize(positionLocal).toVar(), Ng = normalize(normalWorld).toVar(), V = normalize(cameraPosition.sub(positionWorld)).toVar();
    const alb = vec3(0).toVar(), h = float(0).toVar();
    if (gaz) {
      const lat = p.y.add(fbm(p.mul(vec3(3.0, 14.0, 3.0)).add(U.uSeed)).mul(0.05)).toVar();
      const b = sin(lat.mul(26.0)).mul(0.5).add(0.5), b2 = sin(lat.mul(63.0).add(1.3)).mul(0.5).add(0.5);
      alb.assign(mix(U.cA, U.cB, b)); alb.assign(mix(alb, U.cC, b2.mul(0.35))); alb.assign(mix(alb, U.cD, smoothstep(0.75, 1.0, abs(lat)).mul(0.6)));
    } else {
      const q = p.add(U.uSeed).toVar();
      const c = fbm(q.mul(1.4)).toVar(), w = fbm4(q.mul(3.2).add(c.mul(1.4))).toVar();
      const can = pow(float(1.0).sub(abs(snoise(q.mul(2.4).add(w.mul(0.5))))), 16.0).toVar();
      const cr = craters(q.mul(6.0)).add(craters(q.mul(15.0)).mul(0.5));
      h.assign(c.mul(0.6).add(w.mul(0.25)).sub(can.mul(0.6)).add(cr.mul(U.uCrater)));
      const n2 = fbm(q.mul(9.0)).mul(0.5).add(0.5).add(snoise(q.mul(60.0)).mul(0.08)).toVar();
      alb.assign(mix(U.cA, U.cB, smoothstep(-0.35, 0.35, c.add(w.mul(0.3)))));
      alb.assign(mix(alb, U.cC, smoothstep(0.45, 0.85, n2).mul(0.7)));
      const basin = float(1.0).sub(smoothstep(-0.35, 0.05, c)).mul(smoothstep(0.45, 0.7, fbm4(q.mul(5.0).add(7.0)).mul(0.5).add(0.5)));
      alb.assign(mix(alb, U.cD, basin)); alb.assign(mix(alb, U.cA.mul(0.6), can.mul(0.85))); alb.mulAssign(n2.mul(0.3).add(0.85));
      const cap = smoothstep(0.88, 0.96, abs(p.y).add(w.mul(0.05)));
      alb.assign(mix(alb, U.cF, cap.mul(0.85)));
      const storm = smoothstep(0.55, 0.85, fbm4(q.mul(2.2).add(vec3(4.0))).mul(0.5).add(0.5)).mul(U.uHazeAmt);
      alb.assign(mix(alb, U.cC.mul(1.2), storm.mul(0.55)));
      // le vieux bassin d'impact d'un astéroïde métallique : fond sombre, rebord clair, rayons
      If(U.uImpR.greaterThan(0.0), () => {
        const wob = snoise(p.mul(45.0)).mul(0.06), ia = acos(clamp(dot(p, U.uImpact), -1.0, 1.0)).div(U.uImpR).add(wob).toVar();
        const fl = float(1.0).sub(smoothstep(0.72, 0.95, ia)).toVar();
        const e1 = ia.sub(1.0).mul(7.0), e2 = ia.sub(1.6).mul(6.0);
        const rim = exp(e1.mul(e1).negate()).add(exp(e2.mul(e2).negate()).mul(0.45)).toVar();
        const td = normalize(p.sub(U.uImpact.mul(dot(p, U.uImpact))));
        const rays = smoothstep(0.62, 0.9, snoise(td.mul(7.0).add(U.uImpact.mul(3.0))).mul(0.5).add(0.5)).mul(step(1.0, ia)).mul(exp(ia.sub(1.0).mul(1.1).negate()));
        alb.assign(mix(alb, vec3(0.13, 0.125, 0.13).add(alb.mul(0.3)), fl.mul(0.8))); alb.addAssign(vec3(0.1, 0.075, 0.05).mul(rim)); alb.assign(mix(alb, U.cD, rays.mul(0.4)));
        h.addAssign(rim.mul(0.5).sub(fl.mul(0.3)));
      });
      // relief et grain fins, seulement de près (fin de la descente)
      const qd = q.mul(420.0).toVar(), fw = length(fwidth(qd));
      const det = snoise(qd).mul(0.6).add(snoise(qd.mul(4.1)).mul(0.3)).mul(float(1.0).sub(smoothstep(0.25, 0.9, fw)));
      alb.mulAssign(det.mul(0.24).add(1.0));
    }
    let N = Ng;
    if (bosse > 0) {   // perturb() : normale bosselée d'après les dérivées écran de la position et du relief
      const pos = positionWorld, hb = h.mul(bosse);
      const sx = dFdx(pos), sy = dFdy(pos), hx = dFdx(hb), hy = dFdy(hb);
      const r1 = cross(sy, Ng), r2 = cross(Ng, sx), det = dot(sx, r1);
      const g = sign(det).mul(r1.mul(hx).add(r2.mul(hy)));
      N = normalize(abs(det).mul(Ng).sub(g));
    }
    const mu0 = dot(Ng, U.uSun).toVar(), geo = smoothstep(-0.02, 0.12, mu0);
    const ndl = max(dot(N, U.uSun), 0.0), ndv = max(dot(Ng, V), 0.0).toVar();
    const diff = ndl.mul(geo).mul(ndv.mul(0.3).add(0.7));
    const term = mix(vec3(1.0, 0.5, 0.32), vec3(1.0), smoothstep(0.0, 0.3, mu0));
    const col = alb.mul(U.uSunCol).mul(diff).mul(term).mul(2.2).add(alb.mul(0.0015)).toVar();
    if (gaz) col.mulAssign(pow(ndv, 0.35).mul(0.45).add(0.55));
    // la colonie au pied de l'ascenseur, les avant-postes et les mines : des lumières côté nuit (planetFS d'index.html).
    // De petits points chauds (îlots éclairés sur une grille de 300 m), jamais coupés au bord d'une case (3 × 3 voisines) ;
    // leur densité suit la colonie (≈ 3 km), ses abords (≈ 12 km) et les avant-postes (une case de 24 km sur cinq, sur
    // ≈ 300 km). Plus petits qu'un pixel, ils sont remplacés par leur moyenne (densité × énergie) : ni scintillement, ni pavés.
    If(U.uCity.greaterThan(0.0), () => {
      const tx = normalize(cross(U.uAnchor, vec3(0.0, 1.0, 0.0))), ty = cross(U.uAnchor, tx);
      const g = vec2(dot(p, tx), dot(p, ty)).toVar();                       // plan tangent à la colonie (rad)
      const gf = g.div(7.5e-5).toVar(), fw = length(fwidth(gf)).toVar();    // cases de 300 m ; cases par pixel
      const nuit = float(1.0).sub(smoothstep(-0.06, 0.1, mu0)).mul(step(0.97, dot(p, U.uAnchor)));   // côté nuit, à moins de ≈ 1 000 km
      // avant-postes : la case de 24 km allumée la plus proche (mêmes endroits qu'avant : une chance sur cinq, décalage ≤ ¼ de case)
      const gc = g.div(0.006).toVar(), ic = floor(gc), co = vec2(1e4).toVar(), dm = float(1e7).toVar();
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const id = ic.add(vec2(i, j)), hh = fract(sin(dot(id, vec2(127.1, 311.7))).mul(43758.5453)).toVar();
        const c = id.add(0.5).add(vec2(fract(hh.mul(13.7)), fract(hh.mul(71.3))).sub(0.5).mul(0.5)).toVar();
        const d = gc.sub(c), dd = dot(d, d).add(step(hh, 0.8).mul(1e8)).toVar();
        const plus = dd.lessThan(dm);
        co.assign(select(plus, c, co)); dm.assign(select(plus, dd, dm));
      }
      const kO = exp(length(co).mul(0.006 / 0.07).pow(2.0).negate()).toVar();   // de moins en moins loin de la colonie
      const densite = (gp, dO) => exp(dot(gp, gp).div(-6.4e-7)).mul(1.25).add(exp(dot(gp, gp).div(-9e-6)).mul(0.25))
        .add(kO.mul(1.1).mul(exp(dot(dO, dO).div(-2.9))));
      // îlots éclairés : densité × énergie (0,8 par case) donne la luminance moyenne ; 0,6 px au moins (pas de scintillement)
      const s2 = fw.mul(fw).mul(0.36).add(0.0324).toVar(), fi = floor(gf), pts = float(0).toVar();
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const id = fi.add(vec2(i, j));
        const h0 = fract(vec3(id.x, id.y, id.x).mul(vec3(0.1031, 0.1030, 0.0973))).toVar();
        h0.addAssign(dot(h0, h0.yxz.add(33.33)));
        const h3 = fract(h0.xxy.add(h0.yxx).mul(h0.zyx)).toVar();
        const cf = id.add(0.5).add(h3.xy.sub(0.5).mul(0.6)).toVar(), gp = cf.mul(7.5e-5);
        const dO = gp.div(0.006).sub(co).mul(24.0);                           // km jusqu'à l'avant-poste
        const d = gf.sub(cf);
        pts.addAssign(step(h3.z, densite(gp, dO)).mul(exp(dot(d, d).div(s2.mul(-2.0)))));
      }
      pts.mulAssign(float(0.8 / 6.2832).div(s2));
      const dO = gc.sub(co).mul(24.0).toVar(), dens = densite(g, dO);
      const lum = mix(pts, dens.min(1.0).mul(0.8), smoothstep(0.3, 0.7, fw)).toVar();
      // lumière diffusée par l'air poussiéreux au-dessus de la colonie (≈ 12 km) et des avant-postes (≈ 2 km) : c'est elle
      // qui les garde visibles depuis la station
      lum.addAssign(exp(dot(g, g).div(-9e-6)).mul(0.3).add(kO.mul(0.3).mul(exp(dot(dO, dO).div(-6.5)))));
      col.addAssign(vec3(1.0, 0.6, 0.28).mul(lum).mul(nuit).mul(U.uCity));
    });
    return col;
  })();
  m.uniforms = U;
  return cleUnique(m, 'planete');   // Ashar IV, la lune et la géante : chacune ses couleurs
}

// ---------- atmosphère d'Ashar IV : diffusion simple (Rayleigh + poussière) par marche de rayon, avec l'ombre de la planète ----------
export function atmosphereMat({ sunDir, centre, R0, R1, HR = 16.0, HM = 7.0, bR, bM, intensite = 26.0 }) {
  const uSun = uniform(sunDir), uC = uniform(centre), uBR = uniform(bR), uBM = uniform(bM);
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.FrontSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  // intersections du rayon avec une sphère de rayon R centrée en uC : (entrée, sortie), ou (1e9, −1e9)
  const rs = (ro, rd, R) => {
    const oc = ro.sub(uC), b = dot(oc, rd), c = dot(oc, oc).sub(R * R), h = b.mul(b).sub(c);
    const sh = sqrt(max(h, 0.0));
    return select(h.lessThan(0.0), vec2(1e9, -1e9), vec2(b.negate().sub(sh), b.negate().add(sh)));
  };
  m.colorNode = Fn(() => {
    const ro = cameraPosition, rd = normalize(positionWorld.sub(ro)).toVar();
    const a = rs(ro, rd, R1).toVar();
    If(a.y.lessThan(0.0), () => { Discard(); });
    const t0 = max(a.x, 0.0).toVar(), t1 = a.y.toVar();
    const pl = rs(ro, rd, R0).toVar();
    If(pl.x.greaterThan(0.0).and(pl.x.lessThan(1e8)), () => { t1.assign(min2(t1, pl.x)); });
    const N = 16, ds = t1.sub(t0).div(N).toVar();
    const sR = vec3(0.0).toVar(), sM = vec3(0.0).toVar(), oR = float(0.0).toVar(), oM = float(0.0).toVar();
    Loop(N, ({ i }) => {
      const x = ro.add(rd.mul(t0.add(ds.mul(float(i).add(0.5))))).toVar();
      const hh = length(x.sub(uC)).sub(R0);
      const dR = exp(hh.div(HR).negate()).mul(ds).toVar(), dM = exp(hh.div(HM).negate()).mul(ds).toVar();
      oR.addAssign(dR); oM.addAssign(dM);
      const sh = rs(x, uSun, R0).toVar();
      If(sh.x.greaterThan(0.0).and(sh.x.lessThan(1e8)), () => { Continue(); });
      const l = rs(x, uSun, R1), ls = l.y.div(4.0).toVar();
      const lR = float(0.0).toVar(), lM = float(0.0).toVar();
      Loop({ start: 0, end: 4, name: 'j' }, ({ j }) => {
        const y = x.add(uSun.mul(ls.mul(float(j).add(0.5))));
        const h2 = length(y.sub(uC)).sub(R0);
        lR.addAssign(exp(h2.div(HR).negate()).mul(ls)); lM.addAssign(exp(h2.div(HM).negate()).mul(ls));
      });
      const att = exp(uBR.mul(oR.add(lR)).add(uBM.mul(1.1).mul(oM.add(lM))).negate());
      sR.addAssign(att.mul(dR)); sM.addAssign(att.mul(dM));
    });
    const mu = dot(rd, uSun), pR = mu.mul(mu).add(1.0).mul(0.0597), g = 0.78;
    const pM = float(0.1194).mul(float(1.0 - g * g).mul(mu.mul(mu).add(1.0))).div(float(2.0 + g * g).mul(pow(float(1.0 + g * g).sub(mu.mul(2.0 * g)), 1.5)));
    return sR.mul(uBR).mul(pR).add(sM.mul(uBM).mul(pM)).mul(intensite);
  })();
  return m;
}
const min2 = (a, b) => select(a.lessThan(b), a, b);

// ---------- anneaux de la géante gazeuse ----------
export function anneauMat({ r0, r1, couleur }) {
  const uCol = uniform(couleur);
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  m.colorNode = Fn(() => {
    const t = length(positionLocal.xy).sub(r0).div(r1 - r0).toVar();
    const b = sin(t.mul(90.0)).mul(sin(t.mul(23.0).add(1.0))).mul(0.45).add(0.55);
    const gap = smoothstep(0.58, 0.6, t).mul(float(1.0).sub(smoothstep(0.64, 0.66, t)));
    const a = b.mul(float(1.0).sub(gap)).mul(smoothstep(0.0, 0.05, t)).mul(float(1.0).sub(smoothstep(0.88, 1.0, t)));
    return uCol.mul(a);
  })();
  return m;
}
