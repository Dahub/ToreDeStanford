// ============================================================================
//  Ashar IV (colonie) : shaders de la surface en TSL, voie WebGPU. Portage de ciel.js (brouillard d'altitude, dôme
//  céleste), terrain.js (matériau du sol), materiaux.js (verre géodésique), ancrage.js (faisceaux), colonie.js (halos)
//  et surface.js (poussière). La voie WebGL garde ses GLSL ; ce module n'est chargé qu'en WebGPU.
//  Les réglages restent des { value } que surface.js modifie (atmo.uSun.value.copy(…), sky.uni.uPix.value = …).
// ============================================================================
import * as THREE from 'three/webgpu';
import {
  Fn, uniform, uniformArray, attribute, varying, vec2, vec3, vec4, float, int, fract, floor, mod, dot, mix, smoothstep, step, clamp,
  min, max, abs, pow, exp, sin, cos, atan, acos, tan, length, normalize, cross, select, If, Loop, Continue, Discard, texture, fwidth,
  uv, fog, pass, positionGeometry, positionWorld, positionLocal, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, modelWorldMatrix,
  modelViewMatrix, normalWorld, materialEmissive, materialColor, materialOpacity, screenSize,
} from 'three/tsl';
import { PLANET_R, STATION_ALT } from './site.js';
import { bloomR170, occlusion, tonalite, finitionSurface } from '../post-tsl.js';
import { cleUnique, compilerPour, compilerPasse } from '../rendu.js';

const un = float(1.0);
// { value } → uniforme TSL vivant : objets (Vector3, Color, Matrix3) partagés par référence, nombres relus à chaque rendu
const vivant = (o) => (typeof o.value === 'number' ? uniform(o.value).onRenderUpdate(() => o.value) : uniform(o.value));
const vivants = (U) => { const r = {}; for (const [k, v] of Object.entries(U)) if (v && 'value' in v && !Array.isArray(v.value) && !v.value?.isTexture) r[k] = vivant(v); return r; };

// ---------------------------------------------------------------- brouillard de poussière en altitude
// densité a·exp(−b·y) intégrée le long du rayon caméra → fragment, couleur plus chaude vers le soleil (FOG_PARS_F)
export function brouillard(atmo) {
  const A = vivants(atmo);
  return Fn(() => {
    const rel = positionWorld.sub(cameraPosition).toVar(), t = length(rel).toVar(), rd = rel.div(max(t, 1e-3)).toVar();
    const y0 = max(cameraPosition.y, -600.0), k = rd.y.mul(A.uFogB).toVar();
    const base = A.uFogA.mul(exp(A.uFogB.negate().mul(y0)));
    const tau = select(abs(k.mul(t)).lessThan(1e-3), base.mul(t), base.mul(un.sub(exp(k.negate().mul(t)))).div(k));
    const fa = un.sub(exp(max(tau, 0.0).negate()));
    const s = max(dot(rd, A.uSun), 0.0);
    const c = mix(A.uFogCol, A.uFogSun, pow(s, 6.0).mul(0.8).add(pow(s, 40.0).mul(0.6)));
    return fog(c, fa);
  })();
}

// ---------------------------------------------------------------- dôme céleste (buildSky de ciel.js)
export function cielMat(uni) {
  const U = vivants(uni), cabs = uniformArray(uni.uCabs.value, 'float');
  const PR = PLANET_R, SA = STATION_ALT;
  const m = new THREE.MeshBasicNodeMaterial({ depthWrite: false, side: THREE.BackSide, fog: false });
  const vDir = varying(modelWorldMatrix.mul(vec4(positionGeometry, 0.0)).xyz, 'vDir');
  const p = cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(positionGeometry.add(cameraPosition), 1.0)));
  m.vertexNode = vec4(p.x, p.y, p.w.mul(0.99999), p.w);   // au fond, sans toucher au plan lointain
  const h3 = (q0) => { const q = fract(q0.mul(vec3(443.897, 441.423, 437.195))).toVar(); q.addAssign(dot(q, q.yzx.add(19.19))); return fract(q.x.add(q.y).mul(q.z)); };
  // ce point d'altitude s (au-dessus de la tour) est-il au soleil ou dans l'ombre de la planète ?
  // (pas une fonction setLayout : son code, généré une fois, garderait le nom d'uniforme d'un autre shader)
  const lit = (s) => {
    const q = vec3(0.0, float(s).add(PR), 0.0), d = dot(q, U.uSun);
    const r = length(q.sub(U.uSun.mul(d)));
    return select(d.greaterThan(0.0), 1.0, smoothstep(PR * 0.995, PR * 1.01, r));
  };
  m.colorNode = Fn(() => {
    const rd = normalize(vDir).toVar(), y = rd.y.toVar(), sd = max(dot(rd, U.uSun), 0.0).toVar();
    const hz = pow(un.sub(max(y, 0.0)), 5.0);
    const col = mix(U.uZen, U.uHor, hz).toVar();
    const day = clamp(U.uSun.y.mul(4.0).add(0.35), 0.0, 1.0).toVar();
    col.addAssign(vec3(0.55, 0.70, 0.95).mul(pow(sd, 12.0)).mul(0.9).mul(day).mul(un.sub(U.uStorm.mul(0.8))));
    col.addAssign(vec3(1.0, 0.92, 0.85).mul(pow(sd, 180.0)).mul(2.5).mul(day));
    // étoiles
    const starV = U.uNight.mul(un.sub(U.uStorm)).mul(smoothstep(-0.05, 0.25, y)).toVar();
    If(starV.greaterThan(0.01), () => {
      const sr = U.uStarRot.mul(rd).toVar(), sp = sr.mul(380.0), c = floor(sp).toVar(), hh = h3(c).toVar();
      If(hh.greaterThan(0.993), () => {
        const f = fract(sp).sub(0.5), mm = smoothstep(0.18, 0.0, length(f)), tw = sin(U.uTime.mul(3.0).add(hh.mul(90.0))).mul(0.25).add(0.75);
        const e = hh.sub(0.993).mul(143.0);
        col.addAssign(vec3(h3(c.add(3.1)).mul(0.2).add(0.9), 0.9, h3(c.add(7.7)).mul(0.3).add(0.85)).mul(mm).mul(tw).mul(starV).mul(e.mul(e).mul(e)).mul(2.2));
      });
      const bx = dot(sr, normalize(vec3(0.3, 0.2, 1.0))).mul(3.2);
      const band = exp(bx.mul(bx).negate());
      col.addAssign(vec3(0.035, 0.03, 0.04).mul(band).mul(starV).mul(h3(floor(sr.mul(60.0))).mul(0.4).add(0.6)));
    });
    // soleil : petit disque blanc
    const sunA = 0.0032, ang = acos(clamp(dot(rd, U.uSun), -1.0, 1.0)).toVar();
    col.addAssign(vec3(1.0, 0.98, 0.95).mul(U.uSunI).mul(smoothstep(sunA, sunA * 0.75, ang)).mul(un.sub(U.uStorm.mul(0.97))));
    col.addAssign(vec3(1.0, 0.95, 0.9).mul(U.uSunI).mul(0.004).mul(exp(ang.mul(-55.0))).mul(un.sub(U.uStorm)));
    // câble au-dessus du maillage : arc de grand cercle entre son sommet et le zénith
    const cam = cameraPosition, hd = length(cam.xz).toVar();
    const up = vec3(0.0, 1.0, 0.0), dTop = normalize(vec3(cam.x.negate(), U.uCableTop.sub(cam.y), cam.z.negate())).toVar();
    const n = cross(dTop, up).toVar(), nl = length(n).toVar();
    const cab = float(0.0).toVar(), cabSun = float(0.0).toVar();
    If(nl.greaterThan(1e-6).and(y.greaterThan(0.0)), () => {
      n.divAssign(nl);
      const a = dot(rd, n).toVar(), pp = normalize(rd.sub(n.mul(a))).toVar();
      If(dot(cross(dTop, pp), n).greaterThanEqual(0.0).and(dot(cross(pp, up), n).greaterThanEqual(-1e-5)), () => {
        const e = atan(pp.y, length(pp.xz)).toVar(), s = cam.y.add(hd.mul(tan(e))), dist = hd.div(max(cos(e), 1e-4)).toVar();
        const w = max(float(10.0).div(dist), U.uPix), cov = min(1.0, float(10.0).div(dist).div(U.uPix));
        const kk = smoothstep(w, w.mul(0.3), abs(a)).mul(cov), L = lit(s).toVar();
        cab.assign(kk.mul(L.mul(0.65).add(0.35))); cabSun.assign(L);
        Loop(8, ({ i }) => {
          const cs = cabs.element(i);
          If(cs.lessThanEqual(U.uCableTop), () => { Continue(); });
          const ce = atan(cs.sub(cam.y), hd), dd = length(vec2(a, e.sub(ce)));
          col.addAssign(vec3(1.0, 0.85, 0.6).mul(smoothstep(U.uPix.mul(2.5), 0.0, dd)).mul(U.uNight.mul(3.0).add(1.5)));
        });
      });
    });
    // station au zénith
    const sdir = normalize(vec3(cam.x.negate(), float(SA).sub(cam.y), cam.z.negate())), da = acos(clamp(dot(rd, sdir), -1.0, 1.0));
    const sl = lit(float(SA));
    const star = smoothstep(U.uPix.mul(2.2), 0.0, da).mul(sl.mul(30.0).add(2.0)).add(exp(da.div(U.uPix.mul(5.0)).negate()).mul(sl.mul(1.2).add(0.15)));
    col.addAssign(vec3(1.0, 0.96, 0.9).mul(star).mul(un.sub(U.uStorm.mul(0.9))));
    // brume à l'horizon
    const fc = mix(U.uFogCol, U.uFogSun, pow(sd, 6.0).mul(0.8).add(pow(sd, 40.0).mul(0.6))).toVar();
    const hb = exp(max(y.add(0.02), 0.0).negate().mul(mix(9.0, 1.5, U.uStorm))).toVar();
    const alt = max(cam.y, 0.0); hb.mulAssign(mix(1.0, 0.55, smoothstep(2000.0, 25000.0, alt)));
    col.assign(mix(col, fc, clamp(hb, 0.0, 1.0)));
    const cableC = mix(vec3(0.05, 0.045, 0.04), vec3(0.75, 0.7, 0.65).mul(day.mul(0.8).add(0.4)), cabSun);
    col.assign(mix(col, cableC, cab.mul(un.sub(U.uStorm.mul(0.85)))));
    col.assign(select(y.lessThan(-0.02), mix(col, fc.mul(0.8), smoothstep(-0.02, -0.2, y)), col));
    return col;
  })();
  return m;
}

// ---------------------------------------------------------------- matériau du sol (terrainMaterial de terrain.js)
// m : MeshStandardMaterial ; U : uniformes du sol ({ value }) ; atmo (uNight, uStorm)
export function solNoeuds(m, U, atmo) {
  const uNight = vivant(atmo.uNight), uMapHalf = U.uMapHalf.value, uMask = uniform(U.uMask.value), uCrater = uniform(U.uCrater.value);
  const T = (k) => U[k].value;
  const vWP = varying(positionWorld, 'vWP'), vWN = varying(normalize(normalWorld), 'vWN');
  const sat = (c, s) => mix(vec3(dot(c, vec3(0.299, 0.587, 0.114))), c, s);
  // masque (raccord entre le maillage proche et le lointain)
  const dm = length(vWP.xz.sub(uMask.xy));
  // en flottants : des select imbriqués sur des booléens donnaient le masque inverse pour le maillage de la mine
  const pos = step(0.5, uMask.w), neg = step(uMask.w, -0.5);   // mode 1 : trou au centre ; mode −1 : seulement le centre
  const garde = mix(mix(float(1.0), step(dm, uMask.z), neg), step(uMask.z, dm), pos);
  m.maskNode = garde.greaterThan(0.5);
  const wp = vWP.xz.toVar('solWp');
  const suv = wp.div(2.0 * uMapHalf).add(0.5), inMap = step(abs(suv.x.sub(0.5)), 0.499).mul(step(abs(suv.y.sub(0.5)), 0.499));
  const siteK = texture(T('tSite'), suv).mul(inMap).toVar('solSite'), glowK = texture(T('tGlow'), suv).mul(inMap).toVar('solGlow');
  const slope = un.sub(vWN.y);
  const macro = texture(T('tRock'), wp.div(1700.0)).r, macro2 = texture(T('tSand'), wp.div(530.0).add(0.3)).g;
  const sand = texture(T('tSand'), wp.div(7.0)).rgb.mul(0.55).add(texture(T('tSand'), wp.div(41.0)).rgb.mul(0.45)).toVar('solSand');
  const rock = texture(T('tRock'), wp.div(11.0)).rgb.mul(0.6).add(texture(T('tRock'), wp.div(67.0)).rgb.mul(0.4)).toVar('solRock');
  const cliff = texture(T('tCliff'), vec2(wp.x.add(wp.y), vWP.y.mul(1.4)).div(38.0)).rgb;
  const ocre = sat(sand, 1.6).mul(vec3(1.30, 0.86, 0.58)).mul(1.05).toVar('solOcre');
  const rust = sat(rock, 1.4).mul(vec3(1.15, 0.70, 0.50));
  let c = mix(ocre, rust, smoothstep(0.3, 0.7, macro).mul(0.85));
  c = c.mul(macro2.mul(0.75).add(0.62));
  const gv = texture(T('tRock'), wp.div(240.0).add(0.37)).g, fine = texture(T('tSand'), wp.div(90.0).sub(0.21)).r;
  c = mix(c, sat(rock, 1.1).mul(vec3(0.62, 0.42, 0.32)), smoothstep(0.45, 0.7, gv).mul(0.7));
  c = mix(c, ocre.mul(1.35), smoothstep(0.55, 0.8, fine).mul(0.45));
  const rockK = smoothstep(0.12, 0.38, slope).toVar('solRockK');
  c = mix(c, sat(cliff, 1.2).mul(vec3(1.0, 0.74, 0.56)), rockK);
  const dc = length(wp.sub(uCrater.xy)).div(uCrater.z).toVar('solDc');
  c = mix(c, c.mul(vec3(0.62, 0.58, 0.6)), smoothstep(1.6, 0.9, dc).mul(0.65));
  const north = smoothstep(0.08, 0.35, vWN.z.negate()).mul(smoothstep(0.06, 0.25, slope));
  const hollow = smoothstep(0.95, 0.7, dc).mul(smoothstep(0.5, 0.65, dc)).mul(smoothstep(0.0, 0.4, slope)).mul(0.7);
  const fn = texture(T('tSand'), wp.div(23.0).add(0.7)).b;
  const frostK = clamp(north.add(hollow).mul(smoothstep(0.25, 0.6, fn.add(north.mul(0.25)))), 0.0, 1.0).mul(un.sub(siteK.r)).mul(un.sub(siteK.g)).toVar('solFrost');
  c = mix(c, vec3(0.80, 0.82, 0.86), frostK.mul(0.85));
  c = mix(c, c.mul(vec3(0.78, 0.74, 0.72)), glowK.g);
  c = mix(c, vec3(0.11, 0.075, 0.055).mul(sand.r.mul(0.9).add(0.7)), siteK.r.mul(0.8));
  const conc = texture(T('tConc'), wp.div(6.0)).rgb.mul(vec3(0.95, 0.68, 0.5)).mul(0.85);
  c = mix(c, conc, siteK.g.mul(0.85));
  c = mix(c, vec3(0.7, 0.62, 0.48), siteK.b.mul(0.85));
  m.colorNode = vec4(c, 1.0);   // couleur blanche du matériau × c
  m.roughnessNode = mix(0.97, 0.7, frostK).sub(siteK.g.mul(0.12));
  // normale : détail des cartes de sable et de roche, en espace monde, ramené en espace vue
  const nS = texture(T('tSandN'), wp.div(7.0)).xyz.mul(2.0).sub(1.0), nR = texture(T('tRockN'), wp.div(11.0)).xyz.mul(2.0).sub(1.0);
  const nm = mix(nS, nR, rockK.mul(0.4).add(0.35)), kN = float(0.55).sub(siteK.g.mul(0.4)).mul(un.sub(frostK.mul(0.6)));
  const pn = normalize(vWN.add(vec3(nm.x, 0.0, nm.y.negate()).mul(kN)));
  m.normalNode = normalize(cameraViewMatrix.mul(vec4(pn, 0.0)).xyz);
  m.emissiveNode = materialEmissive.add(vec3(1.0, 0.72, 0.42).mul(glowK.r.mul(glowK.r)).mul(uNight).mul(0.55)).add(vec3(0.9, 0.95, 1.0).mul(siteK.b).mul(uNight).mul(0.05));
  return cleUnique(m, 'sol');   // deux sols (principal, mine) de même forme : chacun son masque
}

// ---------------------------------------------------------------- verre des dômes : structure géodésique (coordonnées barycentriques)
export function verreNoeuds(m) {
  const vBary = varying(attribute('bary', 'vec3'), 'vBary');
  const eb = min(min(vBary.x, vBary.y), vBary.z), fw = fwidth(eb), fr = un.sub(smoothstep(0.018, fw.mul(1.5).add(0.018), eb));
  const base = diffuseColorBase();
  m.colorNode = vec4(mix(base.rgb, vec3(0.32, 0.32, 0.34), fr), mix(base.a, 1.0, fr));
  m.opacityNode = float(1.0);   // l'opacité du matériau est déjà dans base.a
  return cleUnique(m, 'verre');
}
// couleur × opacité du matériau (diffuseColor avant alphamap, sans carte ici)
const diffuseColorBase = () => vec4(materialColor.rgb, materialOpacity);

// ---------------------------------------------------------------- faisceaux de nuit (ancrage.js)
export function faisceauMat(uI0) {
  const uI = uniform(uI0);
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
  const vH = varying(uv().y, 'vH'), vN = varying(normalize(normalWorld), 'vN'), vV = varying(normalize(cameraPosition.sub(positionWorld)), 'vV');
  const e = pow(abs(dot(vN, vV)), 1.5), h = un.sub(vH);
  m.colorNode = vec4(vec3(1.0, 0.86, 0.66).mul(h.mul(h).mul(e).mul(uI)), 1.0);
  m.uniforms = { uI };
  return m;
}

// ---------------------------------------------------------------- points de taille variable en quads instanciés
function quads(n, attrs) {
  const p = new THREE.PlaneGeometry(1, 1), g = new THREE.InstancedBufferGeometry();
  g.index = p.index; g.setAttribute('position', p.attributes.position); g.setAttribute('uv', p.attributes.uv);
  for (const [k, [arr, size]] of Object.entries(attrs)) g.setAttribute(k, new THREE.InstancedBufferAttribute(arr, size));
  g.instanceCount = n; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e12);
  return g;
}
const coin = (clip, taille) => vec4(clip.xy.add(positionGeometry.xy.mul(taille).div(screenSize).mul(2.0).mul(clip.w)), clip.zw);

// halos des éclairages (colonie.js) : pos (xyz), sz (taille). Renvoie le Mesh ; .material.uniforms = { uN, uPx }
export function halos(pos, sz) {
  const U = { uN: uniform(0), uPx: uniform(800) };
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const aPos = attribute('aPos', 'vec3'), aS = attribute('aS', 'float');
  const mv = modelViewMatrix.mul(vec4(aPos, 1.0)), d = mv.z.negate();
  const vF = varying(smoothstep(2500.0, 300.0, d), 'vF');
  m.vertexNode = coin(cameraProjectionMatrix.mul(mv), clamp(U.uPx.mul(7.0).mul(aS).div(d), 2.0, 90.0));
  const r = length(positionGeometry.xy).mul(2.0), a = exp(r.mul(r).mul(-5.0)).mul(0.55).add(exp(r.mul(r).mul(-40.0)).mul(0.6));
  m.colorNode = vec4(vec3(1.0, 0.78, 0.5).mul(a).mul(U.uN).mul(vF), 1.0);
  m.uniforms = U;
  const o = new THREE.Mesh(quads(sz.length, { aPos: [pos, 3], aS: [sz, 1] }), m); o.frustumCulled = false;
  return o;
}

// poussière en suspension autour de la caméra (surface.js) : n points dans un cube de 160 × 60 × 160 m qui suit la caméra
export function poussiere(pos, u) {
  const U = { uT: vivant(u.uT), uCam: uniform(u.uCam.value), uWind: uniform(u.uWind.value), uCol: uniform(u.uCol.value), uA: vivant(u.uA), uPx: vivant(u.uPx) };
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
  const aPos = attribute('aPos', 'vec3'), B = vec3(160.0, 60.0, 160.0);
  const p = mod(aPos.add(U.uWind.mul(U.uT)).sub(U.uCam).add(B.mul(0.5)), B).sub(B.mul(0.5)).add(U.uCam);
  const mv = modelViewMatrix.mul(vec4(p, 1.0)), d = mv.z.negate();
  const vF = varying(smoothstep(80.0, 40.0, length(p.sub(U.uCam))).mul(smoothstep(0.5, 3.0, d)), 'vF');
  m.vertexNode = coin(cameraProjectionMatrix.mul(mv), clamp(U.uPx.mul(0.06).div(d), 1.0, 6.0));
  m.colorNode = Fn(() => {
    const a = smoothstep(0.5, 0.1, length(positionGeometry.xy)).mul(vF).mul(U.uA);
    If(a.lessThan(0.004), () => { Discard(); });
    return vec4(U.uCol, a);
  })();
  const o = new THREE.Mesh(quads(pos.length / 3, { aPos: [pos, 3] }), m); o.frustumCulled = false;
  return o;
}

// ---------------------------------------------------------------- chaîne de rendu de la surface (voie WebGPU)
// Même interface que postWebGL de surface.js : { composer, ao, bloom, finish, rt, render, resize, dispose }, même chaîne :
// passe de la scène (MSAA ×4 sauf petits appareils), occlusion ambiante (sauf petits appareils), bloom de r170,
// tonalité ACES et sRGB (surface.js règle renderer.toneMapping et l'exposition à chaque rendu), finition.
export function postSurface({ renderer, scene, camera, lowEnd }) {
  const scenePass = pass(scene, camera, { samples: lowEnd ? 0 : 4 });
  const c0 = scenePass.getTextureNode('output');
  let hdr0 = c0, ao = null, A = null;
  if (!lowEnd) {
    A = occlusion(scene, camera, { echelle: 0.55,
      gtao: { radius: 2.5, distanceExponent: 1.4, thickness: 2, scale: 1.1, samples: 12, distanceFallOff: 1.0 },
      pd: { lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, rings: 2, samples: 10 } });
    A.reglages.enabled = true; ao = A.reglages;
    hdr0 = vec4(c0.rgb.mul(A.facteur), 1.0);
  }
  const B = bloomR170(hdr0.rgb, 0.5, 0.6, 1.6);
  const finish = { uniforms: { uT: uniform(0), uV: uniform(0.32), uG: uniform(0.018) } };
  const pipeline = new (THREE.RenderPipeline ?? THREE.PostProcessing)(renderer);
  pipeline.outputColorTransform = false;
  const T = tonalite(renderer, vec4(hdr0.rgb.add(B.node.rgb), 1.0));
  pipeline.outputNode = finitionSurface(T.node, finish.uniforms);
  return { composer: null, ao, bloom: B.reglages, finish, rt: null, pipeline,
    render: () => { T.maj(); pipeline.render(); }, resize: () => {},
    // toutes les cibles de la chaîne, pas seulement le matériau final : passe de la scène (MSAA ×4, plein écran), occlusion, bloom
    dispose: () => { pipeline.dispose?.(); B.node.dispose(); A?.dispose(); scenePass.dispose(); },
    // pipelines de la passe pour sa propre cible (MSAA), pas pour le canevas (renderer.compileAsync ne sert à rien ici) ;
    // une compilation à la fois sur le renderer, et sa cible remise même en cas d'échec (compilerPasse, rendu.js)
    compile: async () => { await compilerPasse(renderer, scenePass); } };
}

// la PMREM du ciel (refreshEnv de surface.js) capturerait une scène vide tant que le matériau du ciel n'est pas compilé
export async function compilerEnv(renderer, envScene) {
  const rt = new THREE.CubeRenderTarget(256, { type: THREE.HalfFloatType, colorSpace: THREE.LinearSRGBColorSpace, depthBuffer: true,
    generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const cc = new THREE.CubeCamera(0.5, 100, rt);
  await compilerPour(renderer, rt, envScene, cc.children[0]); rt.dispose();
}
