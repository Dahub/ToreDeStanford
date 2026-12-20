// ============================================================================
//  Briques de post-traitement en TSL (voie WebGPU), partagées par la station (post-webgpu.js) et la colonie
//  (surface/surface-tsl.js), réglées comme les passes de l'EffectComposer de la voie WebGL :
//  · bloomR170 : BloomNode avec le flou de r170 (ville/bloom-webgpu.js) et la composition de r170 (force effective
//    3 × force², voir bloom-r170.js), entrée écrêtée à 6 comme le passe-haut d'index.html ;
//  · aoPrepasse + occlusion : GTAO sur une passe de profondeur et de normales qui ignore le verre, le feuillage découpé,
//    les points et les objets userData.noAO (comme la sous-classe AOPass), à 60 % de la résolution, débruitée ;
//  · tonalite : ACES ou Neutral selon renderer.toneMapping, exposition, puis sRGB (OutputPass) ;
//  · grain et vignette, étalonnage (passes « finish »).
// ============================================================================
import * as THREE from 'three/webgpu';
import {
  Fn, uniform, vec2, vec3, vec4, float, fract, sin, dot, mix, smoothstep, clamp, select, screenCoordinate, uv, mrt, normalView,
  acesFilmicToneMapping, neutralToneMapping, sRGBTransferOETF, PassNode,
} from 'three/tsl';
import { bloomCommeWebGL } from './ville/bloom-webgpu.js';
import { ao as gtao } from 'three/addons/tsl/display/GTAONode.js';
import { denoise } from 'three/addons/tsl/display/DenoiseNode.js';

// ---------- bloom ----------
// renvoie { node, reglages } : reglages.threshold / strength / radius se règlent comme ceux d'UnrealBloomPass
export function bloomR170(entree, force, rayon, seuil) {
  const bl = bloomCommeWebGL(entree.min(vec3(6.0)), 3 * force * force, rayon, seuil);
  let s = force;
  const reglages = {
    get threshold() { return bl.threshold.value; }, set threshold(v) { bl.threshold.value = v; },
    get radius() { return bl.radius.value; }, set radius(v) { bl.radius.value = v; },
    get strength() { return s; }, set strength(v) { s = v; bl.strength.value = 3 * v * v; },   // r170 : halo × 3 × force²
    setSize() {}, resolution: new THREE.Vector2(),
  };
  return { node: bl, reglages };
}

// ---------- occlusion ambiante ----------
// passe de profondeur et de normales sans les objets que l'AO ignore (masqués le temps de cette passe)
const sansAO = (o) => { const m = o.material; return o.isPoints || o.isLine || o.isSprite || o.userData.noAO || (m && !Array.isArray(m) && (m.transparent || m.alphaTest > 0)); };
class PrepasseAO extends PassNode {
  updateBefore(frame) {
    if (!this.actif()) return;   // AO éteinte : pas de passe (comme ao.enabled = false)
    const caches = [];
    this.scene.traverse((o) => { if (o.visible && sansAO(o)) { o.visible = false; caches.push(o); } });
    try { super.updateBefore(frame); } finally { for (const o of caches) o.visible = true; }
  }
}
// renvoie { facteur (nœud float, 1 sans AO), reglages : { enabled }, dispose() (cibles de la pré-passe et de la GTAO) }
export function occlusion(scene, camera, { echelle = 0.6, gtao: g = {}, pd = {} } = {}) {
  const on = uniform(0);
  const pre = new PrepasseAO(PassNode.COLOR, scene, camera);
  pre.actif = () => on.value > 0.5;
  // normale brute (vue) dans la cible demi-flottante : GTAONode et DenoiseNode la lisent par .sample(uv).rgb.normalize()
  pre.setMRT(mrt({ output: vec4(normalView, 1.0) }));
  const depth = pre.getTextureNode('depth'), normal = pre.getTextureNode('output');
  const aoN = gtao(depth, normal, camera);
  aoN.resolutionScale = echelle;
  for (const [k, v] of Object.entries(g)) if (aoN[k]?.isNode) aoN[k].value = v;
  const dn = denoise(aoN.getTextureNode(), depth, normal, camera);
  for (const [k, v] of Object.entries(pd)) if (dn[k]?.isNode) dn[k].value = v;
  const facteur = mix(float(1.0), dn.r, on);
  return { facteur, prepasse: pre, reglages: { get enabled() { return on.value > 0.5; }, set enabled(v) { on.value = v ? 1 : 0; } },
    dispose: () => { dn.dispose(); aoN.dispose(); pre.dispose(); } };
}

// ---------- tonalité et sRGB (OutputPass) ----------
// renderer.toneMapping (ACES ou Neutral) et l'exposition, relevés par maj() juste AVANT pipeline.render() : pendant sa
// passe, RenderPipeline remet renderer.toneMapping à NoToneMapping (un onRenderUpdate lirait celle-là). Pas de
// recompilation au changement de mode. Renvoie { node, maj }.
export function tonalite(renderer, hdr) {
  const neutre = uniform(0), expo = uniform(1);
  const c = hdr.rgb;
  const t = mix(acesFilmicToneMapping(c, expo), neutralToneMapping(c, expo), neutre);
  return { node: vec4(sRGBTransferOETF(t), 1.0),
    maj: () => { neutre.value = renderer.toneMapping === THREE.NeutralToneMapping ? 1 : 0; expo.value = renderer.toneMappingExposure; } };
}

const h = (p) => fract(sin(dot(p, vec2(12.9898, 78.233))).mul(43758.5453));
// finition de la station (finish d'index.html) : étalonnage (ombres froides, hautes lumières chaudes, courbe en S) dosé
// par uGrade, vignette uV, grain uG ; U : { uT, uV, uG, uGrade } (uniformes TSL)
export function finitionStation(c0, U) {
  return Fn(() => {
    const c = c0.rgb.toVar();
    const l = dot(c, vec3(0.299, 0.587, 0.114));
    const g = c.mul(mix(vec3(0.9, 0.97, 1.1), vec3(1.07, 1.0, 0.9), smoothstep(0.05, 0.6, l))).toVar();
    g.assign(mix(vec3(l), g, 1.1));
    g.assign(mix(g, g.mul(g).mul(float(3.0).sub(g.mul(2.0))), 0.35));
    c.assign(mix(c, clamp(g, 0.0, 1.0), U.uGrade));
    const q = uv().sub(0.5);
    c.mulAssign(float(1.0).sub(U.uV.mul(dot(q, q)).mul(2.0)));
    c.addAssign(h(screenCoordinate.xy.add(fract(U.uT).mul(91.7))).sub(0.5).mul(U.uG));
    return vec4(c, 1.0);
  })();
}
// finition de la colonie (finish de surface.js) : étalonnage fixe, vignette, grain
export function finitionSurface(c0, U) {
  return Fn(() => {
    const c = c0.rgb.toVar();
    const l = dot(c, vec3(0.299, 0.587, 0.114));
    const g = c.mul(mix(vec3(0.92, 0.97, 1.08), vec3(1.05, 1.0, 0.93), smoothstep(0.05, 0.6, l))).toVar();
    g.assign(mix(g, g.mul(g).mul(float(3.0).sub(g.mul(2.0))), 0.25));
    c.assign(clamp(g, 0.0, 1.0));
    const q = uv().sub(0.5);
    c.mulAssign(float(1.0).sub(U.uV.mul(dot(q, q)).mul(2.0)));
    c.addAssign(h(screenCoordinate.xy.add(fract(U.uT).mul(91.7))).sub(0.5).mul(U.uG));
    return vec4(c, 1.0);
  })();
}
