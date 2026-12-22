// ============================================================================
//  Moteur de rendu de la page (migration WebGPU) : partagé par index.html et ses modules.
//  (défaut)       WebGPURenderer, matériaux en nœuds (TSL) et RenderPipeline ; repli WebGL2 automatique sans WebGPU
//  ?rendu=webgl   l'ancienne voie : WebGLRenderer, shaders GLSL (onBeforeCompile, ShaderMaterial) et EffectComposer
//  ?rendu=webgl2  le même WebGPURenderer, forcé sur WebGL2 (ce qu'ont les machines sans WebGPU)
//  La page écrit sa carte d'imports d'après ?rendu (voir index.html) : en WebGPU, 'three' pointe sur build/three.webgpu.js.
//  NOEUDS dit donc, pour chaque module, s'il doit fabriquer des matériaux en nœuds, sans passer le renderer partout.
// ============================================================================
import * as THREE from 'three';
import { lueurNoeud } from './lueur.js';

const Q = new URLSearchParams(location.search);
export const RENDU = ['webgl', 'webgpu', 'webgl2'].includes(Q.get('rendu')) ? Q.get('rendu') : 'webgpu';
export const NOEUDS = 'WebGPURenderer' in THREE;
export const TSL = NOEUDS ? await import('three/tsl') : null;

// un uniforme TSL par réglage { value } partagé (fillU, nuit…), relu une fois par rendu et non à chaque objet
const partages = new WeakMap();
export function partage(o) {
  if (!partages.has(o)) partages.set(o, TSL.uniform(o.value ?? 0).onRenderUpdate(() => o.value));
  return partages.get(o);
}

// lumière d'appoint (addFill d'index.html) : émission += couleur diffuse × uFill. En r187 le matériau standard en nœuds
// garde diffuseColor entier (le facteur 1 − métal va dans diffuseContribution), comme diffuseColor en GLSL.
// Posé sur le matériau classique : WebGPURenderer recopie ses propriétés (emissiveNode compris) dans le matériau en nœuds.
export function appointNoeuds(mat, fillU) {
  mat.emissiveNode = TSL.materialEmissive.add(TSL.diffuseColor.rgb.mul(lueurNoeud().add(partage(fillU))));
  mat.customProgramCacheKey = () => 'appoint';   // pas le même programme qu'un matériau identique sans appoint (voir cleUnique)
  return mat;
}

// Clé de programme propre à un matériau. WebGPURenderer met en cache l'état construit (nœuds, uniformes, textures
// capturées) par clé de matériau, et cette clé ignore l'identité du matériau, la valeur des uniformes et, pour un
// matériau classique, ses nœuds (seul customProgramCacheKey(), par défaut le texte d'onBeforeCompile, et des propriétés
// ramenées à 0/1). Deux matériaux de même forme partageraient donc les uniformes et textures du premier construit.
export function cleUnique(m, prefixe = 'm') {
  m.customProgramCacheKey = () => prefixe + ':' + m.uuid;
  return m;
}

// Compilations asynchrones pour une cible de rendu (passes, cubes des PMREM) : l'une après l'autre, et la cible remise même
// en cas d'échec. Deux défauts de three r187 se combinaient quand la colonie se construisait deux fois à la fois (surface
// préconstruite et colonie demandée par le menu, page lente ou en arrière-plan) :
//  · deux renderer.compileAsync qui se chevauchent échouent (un seul état de précompilation : « Cannot destructure property
//    'useFrameBufferTarget' of 'this._precompilationState' as it is null ») ;
//  · PassNode.compileAsync règle sa cible au début, la remet à la fin, mais pas si la compilation échoue : le renderer
//    restait sur la texture « output » de la passe. Les images suivantes s'y dessinaient au lieu du canevas (écran noir,
//    station figée) et la chaîne de la colonie, qui lit cette texture, déclenchait « [Texture "output"] usage
//    (TextureBinding|RenderAttachment) includes writable usage and another usage in the same synchronization scope ».
// La cible reste réglée pendant toute l'attente : renderer.compileAsync la relit à chaque reprise (yieldPreCompile).
const files = new WeakMap();
function enFile(renderer, f) {
  const p = (files.get(renderer) || Promise.resolve()).then(f);
  files.set(renderer, p.catch(() => {}));
  return p;
}
export function compilerPour(renderer, cible, scene, camera) {
  return enFile(renderer, async () => {
    const rt = renderer.getRenderTarget();
    renderer.setRenderTarget(cible);
    try { await renderer.compileAsync(scene, camera); } finally { renderer.setRenderTarget(rt); }
  });
}
// pareil pour une passe (PassNode) : sa compileAsync règle sa cible (taille, MSAA), sa MRT et son contexte
export function compilerPasse(renderer, passe) {
  return enFile(renderer, async () => {
    const rt = renderer.getRenderTarget(), m = renderer.getMRT(), c = renderer.contextNode;
    try { await passe.compileAsync(renderer); } finally { renderer.setRenderTarget(rt); renderer.setMRT(m); renderer.contextNode = c; }
  });
}

// ---- migration : inventaire de ce qui n'est pas encore porté (voie WebGPU) ----
// Un ShaderMaterial ne se dessine pas en WebGPU : l'objet est masqué et noté ; un onBeforeCompile est ignoré sans erreur
// (l'objet se dessine avec le matériau de base) : il est seulement noté. window.__nonPortes liste les deux.
const nonPortes = new Map();
if (NOEUDS) window.__nonPortes = nonPortes;
export function masquerNonPortes(...racines) {
  if (!NOEUDS) return;
  for (const r of racines) r?.traverse((o) => {
    const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of ms) {
      if (m.isNodeMaterial) continue;
      const nom = (o.name || o.type) + ' · ' + (m.name || m.type);
      if (m.isShaderMaterial) { o.visible = false; if (!nonPortes.has(nom)) nonPortes.set(nom, 'ShaderMaterial (masqué)'); }
      else if (m.onBeforeCompile && m.onBeforeCompile.toString() !== THREE.Material.prototype.onBeforeCompile.toString() && !m.emissiveNode && !m.colorNode && !m.positionNode) {
        const k = 'onBeforeCompile ' + (m.customProgramCacheKey?.() || m.type);
        if (!nonPortes.has(k)) nonPortes.set(k, nom);
      }
    }
  });
}
