// ============================================================================
//  Shaders de l'ascenseur spatial (ascenseur.js) en TSL, voie WebGPU : câbles lointains (bandes face caméra, calculées
//  relativement à la caméra), balises clignotantes et feux (points de taille variable, ici des quads instanciés : WebGPU
//  ne trace que des points d'un pixel), coupe du câble détaillé au-delà de TILE_CUT. La voie WebGL garde ses GLSL.
//  Les réglages restent des { value } : ascenseur.js et index.html les modifient comme avant (u.uPerp.value.copy(…)).
// ============================================================================
import * as THREE from 'three/webgpu';
import {
  Fn, uniform, attribute, varying, vec2, vec3, vec4, float, fract, mod, dot, mix, smoothstep, clamp, max, abs, pow, exp, sqrt,
  length, normalize, select, If, Discard, positionGeometry, positionView, cameraProjectionMatrix, cameraViewMatrix, modelViewMatrix,
  screenSize,
} from 'three/tsl';
import { cleUnique } from './rendu.js';

// des uniformes TSL à la place des { value } d'un ShaderMaterial (même objet : u.cle.value se lit et s'écrit pareil)
export const enNoeuds = (u) => { const U = {}; for (const [k, v] of Object.entries(u)) U[k] = uniform(v.value); return U; };
const P11 = () => cameraProjectionMatrix.element(1).y;   // projectionMatrix[1][1]
const vue3 = (v) => cameraViewMatrix.mul(vec4(v, 0.0)).xyz;   // mat3(viewMatrix) * v

// coupe du câble détaillé (cutPatch) : rien au-delà de uCut mètres de la caméra
export function coupe(m, cutU) {
  const uCut = uniform(cutU.value).onRenderUpdate(() => cutU.value);
  m.maskNode = length(positionView).lessThanEqual(uCut);
  return m;
}

// ---------- câble lointain : bande face caméra, faisceau de quatre rubans, ombre de la planète, brume ----------
export function ligneMat(U) {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
  const aJ = attribute('aJ', 'float'), aSide = attribute('aSide', 'float');
  const along = aJ.sub(U.uJ0).mul(U.uSeg).sub(U.uFrac);
  const rel0 = U.uPerp.add(U.uDir.mul(along)), dist = length(rel0);
  const px = dist.mul(2.0).div(P11().mul(U.uVH));
  const hw = max(U.uRad, U.uMinPx.mul(0.5).mul(px));
  const rel = rel0.add(U.uSideV.mul(aSide).mul(hw));
  const vA = varying(U.uRad.div(hw), 'vA'), vHw = varying(hw.div(px), 'vHw'), vSide = varying(aSide, 'vSide');
  const vDist = varying(dist, 'vDist'), vRel = varying(rel, 'vRel');
  m.vertexNode = cameraProjectionMatrix.mul(vec4(vue3(rel), 1.0));
  m.colorNode = Fn(() => {
    If(vDist.lessThan(U.uCutIn).or(vDist.greaterThan(U.uCutOut)), () => { Discard(); });
    const a = clamp(vSide, -1.0, 1.0).toVar();
    const N = normalize(U.uSideV.mul(a).add(U.uViewN.mul(sqrt(max(0.0, float(1.0).sub(a.mul(a))))))).toVar();
    const W = U.uCam.add(vRel), rc = W.sub(U.uPC).toVar(), tt = dot(rc, U.uSun).toVar(), sh = float(1.0).toVar();
    If(tt.lessThan(0.0), () => {
      const d2 = dot(rc, rc).sub(tt.mul(tt)), pr2 = U.uPR.mul(U.uPR);
      sh.assign(smoothstep(pr2.mul(0.985), pr2.mul(1.015), d2));
    });
    sh.assign(max(sh, U.uLitMin));
    const col = U.uCol.toVar();
    If(U.uPatOn.greaterThan(0.001), () => {   // quatre rubans vus de loin : bandes sombres entre les rubans, rails clairs
      const r = abs(fract(a.mul(2.0).add(0.5)).sub(0.5));
      col.assign(mix(col, col.mul(0.55), U.uPatOn.mul(smoothstep(0.32, 0.45, r))));
      col.assign(mix(col, vec3(0.62, 0.64, 0.68), U.uPatOn.mul(0.5).mul(smoothstep(0.06, 0.0, abs(abs(a).sub(0.5))))));
    });
    const dif = max(dot(N, U.uSun), 0.0), H = normalize(U.uSun.add(U.uViewN)), sp = pow(max(dot(N, H), 0.0), 36.0).mul(0.25);
    const c = col.mul(U.uSunCol.mul(dif).mul(1.5)).add(U.uSunCol.mul(sp)).mul(sh).add(col.mul(U.uAmb)).toVar();
    const al = vA.mul(U.uOpacity).mul(smoothstep(1.0, max(0.0, float(1.0).sub(float(1.2).div(max(vHw, 0.6)))), abs(vSide))).toVar();
    If(U.uAtmoH.greaterThan(0.0), () => { const alt = length(rc).sub(U.uPR); al.mulAssign(mix(0.04, 1.0, smoothstep(2.0, U.uAtmoH, alt))); });
    If(U.uFogD.greaterThan(0.0), () => { const x = vDist.mul(U.uFogD); c.assign(mix(c, U.uFogC, float(1.0).sub(exp(x.mul(x).negate())))); });
    return vec4(c, al);
  })();
  return cleUnique(m, 'cable');   // un câble par matériau : chacun ses uniformes
}

// ---------- quads instanciés à la place de points GL : taille en pixels de l'écran, coordonnée du point dans le quad ----------
function quads(n, attrs) {
  const p = new THREE.PlaneGeometry(1, 1), g = new THREE.InstancedBufferGeometry();
  g.index = p.index; g.setAttribute('position', p.attributes.position); g.setAttribute('uv', p.attributes.uv);
  for (const [k, [arr, size]] of Object.entries(attrs)) g.setAttribute(k, new THREE.InstancedBufferAttribute(arr, size));
  g.instanceCount = n; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e12);
  return g;
}
// clip d'un point + décalage du coin du quad de `taille` pixels (gl_PointSize)
const coin = (clip, taille) => vec4(clip.xy.add(positionGeometry.xy.mul(taille).div(screenSize).mul(2.0).mul(clip.w)), clip.zw);
// gl_PointCoord − 0,5, et le disque du point (au-delà : rejeté)
const disque = (fn) => Fn(() => {
  const q = positionGeometry.xy, d = length(q).mul(2.0).toVar();
  If(d.greaterThan(1.0), () => { Discard(); });
  return fn(d);
})();

// balises le long d'un câble (BEA_VS / BEA_FS) : K+1 points, aK = 0…K. Renvoie le Mesh ; U : uniformes (enNoeuds)
export function balises(K, U) {
  const aKa = new Float32Array(K + 1); for (let k = 0; k <= K; k++) aKa[k] = k;
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const aK = attribute('aK', 'float');
  const along = aK.sub(U.uK0).mul(U.uSp).sub(U.uFrac), mk = mod(aK, 4.0);
  const lat = select(mk.lessThan(1.0), U.uLat.add(U.uLat2), select(mk.lessThan(2.0), U.uLat.sub(U.uLat2), select(mk.lessThan(3.0), U.uLat.negate().sub(U.uLat2), U.uLat.negate().add(U.uLat2))));
  const rel = U.uPerp.add(U.uDir.mul(along)).add(lat.mul(U.uLatR)), d = length(rel);
  const ph = fract(U.uT.mul(0.5).add(aK.mul(U.uWave))), on = float(1.0).sub(smoothstep(0.0, 0.06, ph));
  const px = U.uSize.div(d.mul(2.0).div(P11().mul(U.uVH)));
  const vOn = varying(on, 'vOn'), vF = varying(clamp(px.div(U.uMinPx), 0.25, 1.0), 'vF');
  const cache = d.lessThan(U.uCutIn).or(d.greaterThan(U.uCutOut)).or(d.lessThan(U.uHide));
  const taille = select(cache, 0.0, clamp(px, U.uMinPx, 22.0).mul(on.mul(0.8).add(1.0)));
  m.vertexNode = coin(cameraProjectionMatrix.mul(vec4(vue3(rel), 1.0)), taille);
  m.colorNode = disque((d2) => vec4(U.uCol.mul(exp(d2.mul(d2).mul(-5.0))).mul(vOn.mul(1.4).add(0.18)).mul(vF), 1.0));
  cleUnique(m, 'balises');
  const o = new THREE.Mesh(quads(K + 1, { aK: [aKa, 1] }), m); o.frustumCulled = false;
  return o;
}

// feux fixes et projecteurs (GLI_VS / GLI_FS) : positions dans le repère du groupe. Renvoie le Mesh, .material.uniforms = U
export function feux({ pos, col, ph, sz }, u) {
  const U = enNoeuds(u), n = sz.length;
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const aPos = attribute('aPos', 'vec3'), aCol = attribute('aCol', 'vec3'), aPh = attribute('aPh', 'float'), aSz = attribute('aSz', 'float');
  const mv = modelViewMatrix.mul(vec4(aPos, 1.0)), d = length(mv.xyz);
  const phase = fract(U.uT.div(2.6).add(aPh)), on = select(aPh.lessThan(0.0), 1.0, float(1.0).sub(smoothstep(0.0, 0.05, phase)));
  const vC = varying(aCol.mul(select(aPh.lessThan(0.0), 1.0, on.mul(1.6).add(0.12))), 'vC');
  const px = aSz.div(d.mul(2.0).div(P11().mul(U.uVH)));
  const taille = select(d.lessThan(U.uCutIn), 0.0, clamp(px, U.uMinPx, 40.0));
  m.vertexNode = coin(cameraProjectionMatrix.mul(mv), taille);
  m.colorNode = disque((d2) => vec4(vC.mul(exp(d2.mul(d2).mul(-5.0))), 1.0));
  m.uniforms = U; cleUnique(m, 'feux');
  const o = new THREE.Mesh(quads(n, { aPos: [pos, 3], aCol: [col, 3], aPh: [ph, 1], aSz: [sz, 1] }), m); o.frustumCulled = false;
  return o;
}
