// ============================================================================
//  Matériaux du kit de bâtiments en TSL (node materials) pour WebGPURenderer (pilote WebGPU, ville/apercu.html).
//  Portage, à l'identique, des onBeforeCompile de creerMateriau() dans ville/kit.js : fenêtres procédurales, néons et
//  affiches, salissures (coulures + couleurs cuites), verre transparent (Fresnel), lumière d'appoint, teinte d'instance.
//  Chargé par chargerKit() seulement quand le renderer est un WebGPURenderer (import dynamique) : index.html, en
//  WebGLRenderer, ne le charge jamais. La page doit faire pointer 'three', 'three/webgpu' et 'three/tsl' sur
//  build/three.webgpu.js (une seule copie de three, sinon BatchedMesh et matériaux viennent de deux bibliothèques).
//
//  creerMateriauTSL(nom, def, K) → THREE.MeshStandardNodeMaterial (même signature que creerMateriau de kit.js)
//
//  Différences à connaître :
//  · les réglages ({ value }) du kit restent des { value } (kit.nuit.value = k…) : chacun a UN uniforme partagé par tous
//    les matériaux, recopié une fois par rendu (reference() le relirait à chaque objet : ~1 200 BatchedMesh par passe) ;
//  · la graine des fenêtres (vSeed) est relue dans la texture des matrices de la BatchedMesh (comme BatchNode) ou
//    dans instanceMatrix d'une InstancedMesh ; 0 pour un Mesh simple, comme en WebGL ;
//  · NodeMaterial multiplie d'office la couleur par la couleur d'instance (vBatchColor) : MateriauKit l'en empêche,
//    la teinte étant dosée par uTeinte comme en WebGL (mix(1, couleur d'instance, uTeinte), voir colorNode).
// ============================================================================
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { lueurNoeud } from '../lueur.js';
const {
  Fn, uv, texture, textureLoad, uniform, materialEmissive, materialRoughness,
  vec2, vec3, vec4, float, int, ivec2, floor, fract, sin, dot, clamp, mix, smoothstep, step, pow, abs,
  varying, varyingProperty, instanceIndex, drawIndex, instancedBufferAttribute, diffuseColor, property, positionViewDirection,
} = TSL;
// noms qui changent entre three r170 et r187 (la page choisit la version, voir ville/apercu.html)
const normaleVue = TSL.transformedNormalView ?? TSL.normalView;   // normale de rendu (cartes de normales comprises), espace vue
const couleurLot = TSL.batchColor ? TSL.batchColor.rgb : null;     // r187 : vec4 exporté ; r170 : varying vec3 'vBatchColor'
const attribut = TSL.attribute;
const modI = (i, n) => i.sub(i.div(n).mul(n));                     // i mod n entier (modInt n'existe plus en r187)

const kitH = (p) => fract(sin(dot(p, vec2(12.9898, 78.233))).mul(43758.5453));
const kitBase = property('vec3', 'kitBase');   // couleur diffuse avant le facteur (1 − métal) : base de la lumière d'appoint

// graine d'instance : floor(fract(dot(translation, k)) * 997), calculée au sommet (comme vSeed en WebGL)
const graineInstance = Fn((a, b) => {
  const builder = b ?? a, o = builder.object;
  let T = null;
  if (o?.isBatchedMesh) {   // même lecture que BatchNode (three r170) : identifiant de tracé → indice indirect → matrice
    const ind = o._indirectTexture, mt = o._matricesTexture, wI = ind.image.width, wM = mt.image.width;
    const id = int(builder.getDrawIndex() === null ? instanceIndex : drawIndex).toVar();
    const k = textureLoad(ind, ivec2(modI(id, int(wI)), id.div(int(wI)))).x;
    const j = int(float(k).mul(4)).add(3).toVar();
    T = textureLoad(mt, ivec2(modI(j, int(wM)), j.div(int(wM)))).xyz;
  } else if (o?.isInstancedMesh) {
    T = instancedBufferAttribute(new THREE.InstancedInterleavedBuffer(o.instanceMatrix.array, 16, 1), 'vec4', 16, 12).xyz;
  }
  return T ? floor(fract(dot(T, vec3(0.01031, 0.01137, 0.00973))).mul(997.0)) : float(0);
});

// couleur d'instance (setColorAt) disponible pour cet objet, ou null
const couleurInstance = (o) => (o?.isBatchedMesh && o._colorsTexture) ? (couleurLot ?? varyingProperty('vec3', 'vBatchColor'))
  : o?.instanceColor ? (TSL.instanceColor ?? varyingProperty('vec3', 'vInstanceColor')) : null;

// un uniforme par réglage { value }, partagé par tous les matériaux, mis à jour une fois par rendu
const partages = new WeakMap();
const partage = (o) => {
  if (!partages.has(o)) partages.set(o, uniform(o.value ?? 0).onRenderUpdate(() => o.value));
  return partages.get(o);
};

class MateriauKit extends THREE.MeshStandardNodeMaterial {
  constructor(p) { super(p); this.kitTrans = false; }
  setupDiffuseColor(builder) {
    // NodeMaterial sans la multiplication automatique par la couleur d'instance (la teinte est dans colorNode) : on masque
    // le temps de cet appel les couleurs d'instance de l'objet (le vertex shader, déjà construit, garde son varying)
    const o = builder.object, ct = o._colorsTexture, ic = o.instanceColor;
    if (ct) o._colorsTexture = null;
    if (ic) o.instanceColor = null;
    try { super.setupDiffuseColor(builder); } finally { if (ct) o._colorsTexture = ct; if (ic) o.instanceColor = ic; }
    if (this.kitTrans) {   // verre : plus opaque (reflet) sous un angle rasant (Fresnel de Schlick), après l'alpha test comme en WebGL
      const fr = pow(float(1).sub(abs(dot(positionViewDirection, normaleVue))), 5.0);
      diffuseColor.a.assign(mix(diffuseColor.a, 0.9, fr));
    }
    kitBase.assign(diffuseColor.rgb);
  }
}

export function creerMateriauTSL(nom, def, K) {
  const em = def.emission, fen = em === 'fenetre', aff = em === 'affiche', neon = em === 'neon' || aff, vitre = !!def.vitre, cut = def.decoupe;
  const trans = def.transparence != null;
  const m = new MateriauKit({ roughness: def.rugo ?? 0.9, metalness: def.metal ?? 0 });
  m.name = nom;
  if (def.couleur) m.color.set(def.couleur);
  if (aff) { m.emissiveMap = K.texture(def.carte + '_c', true, 1); m.emissive.set(0xffffff); m.color.set(0x0c0c0e); }
  else if (def.carte) {
    m.map = K.texture(def.carte + '_c', true, fen || def.bandes ? 1 : def.echelle);
    if (!fen) { m.normalMap = K.texture(def.carte + '_n', false, def.bandes ? 1 : def.echelle); m.normalScale.set(def.normale ?? 1, def.normale ?? 1); }
  }
  if (cut) { m.alphaTest = cut; m.side = THREE.DoubleSide; }
  if (neon && !aff) { m.emissive.set(def.couleur); m.color.set(def.couleur).multiplyScalar(0.35); }
  if (fen) m.emissive.set(0xffffff);
  if (trans) Object.assign(m, { transparent: true, opacity: def.transparence, depthWrite: false, side: THREE.DoubleSide });
  m.kitTrans = trans;

  // uniformes : réglages partagés du kit ({ value } lus à chaque objet) et constantes du matériau
  const r = partage;
  const uNuit = r(K.nuit), uFill = r(K.fill), uSale = r(K.reglages.sale).mul(def.sale ?? 1);
  const uNeonJour = r(K.reglages.neonJour), uNeonNuit = r(K.reglages.neonNuit), uFenJour = r(K.reglages.fenJour), uFenNuit = r(K.reglages.fenNuit);
  const uTeinte = uniform(def.teinte ?? 0), uIntens = uniform(def.intensite ?? 1), uAllumees = uniform(def.allumees ?? 0.55);
  const uRangs = uniform(new THREE.Vector2(...(def.rangs || [0, 4])));
  const uUsure = uniform(new THREE.Color(def.usure ?? (def.metal > 0.2 ? 0x6a3a1e : 0xb8b2a6)));
  const vUs = attribut('color', 'vec3'), vUvM = uv();
  const couleur = uniform(m.color);   // couleur seule (materialColor y ajoute la carte)

  if (fen) {
    // fenêtres : une pièce de l'atlas 4 × 4 par baie (colonne au hasard, rangée dans uRangs), allumée ou non
    const vSeed = varying(graineInstance(), 'vKitSeed');
    const luv = vec2(fract(vUvM.x), clamp(vUvM.y, 0.02, 0.98)).toVar('kitLuv');
    const wid = floor(vUvM.x), sd = floor(vSeed.add(0.5));
    const h1 = kitH(vec2(wid, sd)), h2 = kitH(vec2(wid.mul(1.7).add(3.1), sd.add(11.0))), h3 = kitH(vec2(wid.mul(0.37).add(7.3), sd.mul(1.9).add(5.0)));
    const cell = vec2(floor(h1.mul(4.0)), uRangs.x.add(floor(h2.mul(uRangs.y))));
    const room = texture(m.map, cell.add(clamp(luv, 0.015, 0.985)).div(4.0)).toVar('kitRoom');
    const lit = step(h3, uAllumees).toVar('kitLit');
    const vig = smoothstep(0.0, 0.1, luv.x).mul(smoothstep(1.0, 0.9, luv.x)).mul(smoothstep(0.0, 0.16, luv.y)).mul(smoothstep(1.0, 0.86, luv.y)).toVar('kitVig');
    m.colorNode = vec4(room.rgb.mul(0.16).mul(mix(0.45, 1.0, vig)), 1.0);   // color_fragment retiré : pas de teinte
    const fenE = room.rgb.mul(room.a.mul(1.6).add(0.3)).mul(mix(0.25, 1.0, lit)).mul(mix(0.0, 1.0, lit.add(0.12))).mul(mix(0.4, 1.0, vig));
    if (def.reflet) {
      // mur-rideau (verre à couche, materiaux.json reflet) : le reflet domine le jour (couleur = teinte de la couche, métal
      // élevé), la pièce derrière se devine et s'allume la nuit ; chaque vitre a sa teinte et une inclinaison de quelques
      // milliradians : les vitrages d'un vrai mur-rideau ne sont jamais coplanaires, les reflets se brisent d'une vitre à l'autre
      const hp = kitH(vec2(wid.mul(2.31).add(0.7), sd.add(3.3))), hq = kitH(vec2(wid.mul(0.73).add(9.1), sd.mul(1.3).add(1.1)));
      m.colorNode = vec4(couleur.mul(mix(0.8, 1.12, hp)).add(room.rgb.mul(0.05).mul(vig)), 1.0);
      m.roughnessNode = clamp(materialRoughness.add(hp.mul(0.05)), 0.02, 1.0);
      m.normalNode = TSL.normalView.add(vec3(hq.sub(0.5), hp.sub(0.5), 0.0).mul(def.reflet * 0.04)).normalize();
      m.emissiveNode = fenE.mul(mix(uFenJour.mul(0.4), uFenNuit, uNuit));
      return fini(m, { fen, neon, vitre, cut: !!cut, trans, sansOmbre: def.ombre === false });
    }
    m.emissiveNode = fenE.mul(mix(uFenJour.mul(def.jour ?? 1), uFenNuit, uNuit));
    return fini(m, { fen, neon, vitre, cut: !!cut, trans, sansOmbre: def.ombre === false });
  }

  const sale = !neon && !vitre, pous = sale && K.poussiere != null;
  const uPous = uniform(new THREE.Color(K.poussiere ?? 0));
  let rgb = couleur, a = float(1), rA = float(1), kitPou = null, kitCl = null;
  if (m.map) {
    const sDC = texture(m.map).toVar('kitSDC');   // uv transformée (répétition de la carte), comme vMapUv
    rgb = rgb.mul(sDC.rgb);
    if (cut) a = sDC.a; else rA = sDC.a;
  }
  if (sale) {
    const cl = texture(K.coulures, vUvM.mul(vec2(0.21, 0.13))).rgb.toVar('kitCl');
    const ao = mix(1.0, vUs.r, 0.82);
    const sl = clamp(vUs.g.mul(cl.r.mul(1.2).add(0.3)).add(cl.g.mul(0.18)), 0.0, 1.0).mul(uSale).toVar('kitSl');
    rgb = rgb.mul(ao);
    if (pous) { kitCl = cl; kitPou = clamp(vUs.g.mul(cl.g.mul(0.7).add(0.5)).add(cl.b.mul(0.06)), 0.0, 1.0).mul(uSale).mul(0.85).toVar('kitPou'); }
    else rgb = mix(rgb, rgb.mul(vec3(0.36, 0.32, 0.27)), sl);
    const w = vUs.b.mul(smoothstep(0.35, 0.75, cl.b));
    rgb = mix(rgb, uUsure, w.mul(0.5));
    rA = mix(rA, 1.0, pous ? kitPou.mul(0.7) : sl.mul(0.4));
  } else rgb = rgb.mul(mix(1.0, vUs.r, 0.6));
  const base = rgb.toVar('kitRgb');
  // teinte : mix(1, couleur d'instance, uTeinte), comme le rend WebGL. En r170 le préfixe du vertex shader ne définit
  // USE_COLOR que pour material.vertexColors (le fragment, lui, l'a aussi pour batchingColor) : « vColor *= color » est
  // donc compilé hors du vertex shader et vColor = couleur d'instance seule (vérifié en lisant vColor à l'écran).
  m.colorNode = Fn((x, y) => {
    const ci = couleurInstance((y ?? x).object);
    let t = ci ? base.mul(mix(vec3(1.0), ci, uTeinte)) : base;
    // poussière (chargerKit({ poussiere })) : posée après la teinte, comme en WebGL
    if (pous) t = mix(t, uPous.mul(kitCl.g.mul(0.4).add(0.75)).mul(mix(1.0, vUs.r, 0.5)), kitPou);
    return vec4(t, a);
  })();
  m.roughnessNode = clamp(materialRoughness.mul(rA), 0.04, 1.0);
  m.emissiveNode = neon ? materialEmissive.mul(mix(uNeonJour, uNeonNuit, uNuit).mul(uIntens))
    : materialEmissive.add(kitBase.mul(lueurNoeud().add(uFill)));   // même lumière d'appoint que addFill (index.html), et lueur des enseignes
  return fini(m, { fen, neon, vitre, cut: !!cut, trans, sansOmbre: def.ombre === false, intens: def.intensite ?? 1 });
}

// un programme par matériau : uTeinte, uIntens, uAllumees, uRangs… lui sont propres (WebGPURenderer partagerait sinon
// l'état construit, uniformes compris, entre matériaux de même forme ; voir cleUnique dans rendu.js)
function fini(m, kit) { m.userData.kit = kit; m.customProgramCacheKey = () => 'kit:' + m.uuid; return m; }
