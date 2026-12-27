// ============================================================================
//  Kit de bâtiments de la ville (docs/ville-cyberpunk.md § 4-7) : charge le catalogue, les matériaux partagés et les
//  modules Blender, et assemble des bâtiments à partir des éléments de plan.batiments ; rendu instancié (BatchedMesh par matériau et par tronçon).
//  Aucune dépendance au reste du diorama (city.js, interior.js…) : la pose sur l'anneau est injectée (`place`).
//
//  const kit = await chargerKit({ renderer, nuit, fill, anisotropie, styles, rajouts: true, base });
//  const v = kit.construire(batiments, { place, troncon: 250, ombres: true, loin: true, proche: true, batch: true, budget: 60000 });
//      budget : triangles d'un bâtiment proche ; les rajouts sont dosés puis plafonnés pour ne pas le dépasser
//      batiments : [{ s, y, rot, style, emprise: [ls, ly], etages, graine, quartier }]
//      place(s, y, h, rot) → THREE.Matrix4 : repère du pied du bâtiment (X le long de l'anneau, Y vers le haut,
//          Z local = −y station à rot = 0, comme mtx() d'interior.js) ; défaut : plan au même sens que mtx :
//          x = s, y = h, z = −y, rotation rot autour de Y (le X local suit (cos rot, sin rot) dans (s, y)).
//  v.groupe                → THREE.Group (contient tous les tronçons)
//  v.troncons[i]           → { s, demi, proche: [BatchedMesh], loin: [BatchedMesh] } (à donner à lod.register) :
//                            une BatchedMesh par matériau et par tronçon (option batch: false → InstancedMesh par module)
//  v.batiments[i]          → { style, emprise, rot, etages, hauteur, ancres: [{ nom, position, normale, h }],
//                              tris: { proche, loin }, instances, (vague 2) base, toit, (vague 3) pied, niveaux, repere }
//  v.stats()               → { batiments, instances, appels: { proche, loin }, tris: { proche, loin } }
//  v.niveau('proche' | 'loin' | null)  → force un niveau de détail partout (null : rend la main à lod.js)
//  v.dispose()
//  kit.nuit                → { value } : 0 jour → 1 nuit (uniforme partagée par tous les matériaux du kit ;
//                            passer l'uniforme uNight du diorama dans chargerKit({ nuit }) pour les lier)
//  chargerKit({ fill })    → uniforme de lumière d'appoint du diorama (fillU d'index.html) : ajoutée ici comme le fait
//                            addFill ; NE PAS appeler addFill sur les matériaux du kit (il écraserait leur onBeforeCompile)
//  kit.reglages            → { neonJour, neonNuit, fenJour, fenNuit, sale } : uniformes de réglage (value)
//  kit.catalogue, kit.materiaux (Map nom → THREE.Material), kit.geometries (Map nom → [{ geometrie, materiau }])
//  kit.styles()            → [id…] ; kit.style(id) → entrée du catalogue (id ou alias, par ex. 'megabloc' → brutal)
//  Pilote WebGPU : chargerKit({ renderer }) avec un WebGPURenderer (déjà initialisé : await renderer.init()) crée les
//  matériaux en TSL (ville/kit-tsl.js, même rendu, mêmes réglages) au lieu des onBeforeCompile ; la page doit alors
//  faire pointer 'three' sur build/three.webgpu.js (voir ville/apercu.html). Rien ne change en WebGLRenderer.
//
//  Options ajoutées pour la colonie d'Ashar IV (surface/kit-colonie.js ; rien ne change sans elles) :
//  · chargerKit({ materiaux: ['ville_metal_peint', …] }) ne crée que ces matériaux (et ne charge que leurs textures) ;
//  · chargerKit({ extra: { nom: def } }) : matériaux en plus de materiaux.json (même format ; `carte` est relative à
//    materiaux/, '../../colonie/materiaux/peinture' par exemple) ; def.usure : couleur des éclats d'usure (tout matériau) ;
//  · chargerKit({ poussiere: 0xb27a55 }) : la crasse cuite (vert de COLOR_0) devient une poussière de cette couleur,
//    posée après la teinte d'instance (au lieu d'assombrir), et rend la surface plus mate.
//
//  Ajouts de la vague 2 (rien de l'existant ne change) :
//  · el.style est cherché par id puis par alias du catalogue (`alias: ['megabloc']`) ;
//  · el.quartier accepte aussi les valeurs du plan, 'Ville' et 'Bas-Quartiers' (tout ce qui commence par « bas ») ;
//  · el.base (m) : pied du bâtiment, passé à place(s, y, el.base ?? 0, rot) (0 sans base : bâtiments au sol, comme en vague 1) ;
//    option construire(…, { empiler: true }) : un élément empilé (sur = indice du porteur dans bats) est posé sur la
//    dalle de toit RÉELLE de son porteur dans le kit, plus haute que le base du plan, si le porteur est construit dans
//    le même appel (passer tout plan.batiments, dans l'ordre) ; sinon à el.base. v.batiments[i].base = pied retenu (m),
//    v.batiments[i].toit = hauteur de la dalle de toit au-dessus du pied (m) ;
//  · retraits des tours limités aux emprises d'au moins 40 % de la surface ;
//  · nouveaux types de prises : ecran (écrans géants), relais (antennes de relais), trottoir (poubelles, caisses, distributeurs).
//
//  Ajouts de la vague 3 (rien de l'existant ne change) :
//  · matériau ville_vitre_claire : verre transparent (opacité `transparence` de materiaux.json, plus opaque sous un angle
//    rasant, double face, sans ombre portée, instances triées par profondeur) ; userData.kit.trans = true ;
//  · option construire(…, { proche: false }) : ne bâtit que la version lointaine (t.proche reste vide, t.loin est visible
//    d'emblée). Les tirages au hasard et le budget sont ceux de la version proche : la version lointaine est identique,
//    instance pour instance, à celle d'un appel avec proche: true et le même budget ; tris.proche reste compté (estimation) ;
//  · v.batiments[i].niveaux = [{ role, nom, h0, h1, haut, taille: [W, D], centre: [ox, oz] }], un par module posé, du
//    rez-de-chaussée au toit : h0/h1 = bas et haut de l'étage au-dessus du pied (m), haut = hauteur hors tout (toits :
//    édicules et pylônes compris), taille = emprise de l'étage (retraits compris ; saillies de balcons, cages et
//    enseignes en plus, jusqu'à 1,5 m), centre = décalage du centre dans le repère local du bâtiment. Repère local :
//    v.batiments[i].pied (THREE.Matrix4 = place(s, y, base, rot)), X local = taille[0], Z local = taille[1], où rot =
//    v.batiments[i].rot inclut le quart de tour d'une emprise tournée (v.batiments[i].emprise est l'emprise du kit, non
//    tournée). coinsNiveau(v.batiments[i], niveau, h?) → 4 coins (THREE.Vector3, repère de place) à la hauteur h (défaut h0) ;
//  · repères (tours de 160 à 190 m) : un élément avec `repere: true` posé sur une emprise qui porte `budget_repere` et
//    `etages_max_repere` (catalogue) a ce budget de triangles (au lieu de l'option budget s'il est plus grand) et ce nombre
//    d'étages au plus, et son toit est le module toit_repere de l'emprise (flèche, épi, pylône) ; il se retire toujours
//    (au lieu d'une fois sur deux) mais seulement vers une emprise qui a aussi un toit_repere ; v.batiments[i].repere = true dans ce cas. catalogue.budget_triangles_repere documente ce budget.
//
//  Tronçons à la demande : option construire(…, { differe: true }) : la version proche n'est pas bâtie. Chaque tronçon
//  porte t.taches = [{ materiau, liste: [{ part, L: [{ m, c }] }], fabriquer() → [BatchedMesh] }], une par matériau ;
//  L'appelant ajoute lui-même les objets à la scène.
// ============================================================================
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { NOEUDS } from '../rendu.js';   // page en WebGPU (index.html ?rendu=webgpu) : matériaux en TSL

const DRACO = new URL('libs/draco/gltf/', import.meta.resolve('three/addons/')).href;
const BASE = new URL('../modeles/ville/', import.meta.url);

// ---------------------------------------------------------------- hasard reproductible (graine → suite)
export function hasard(graine) {
  let a = (graine >>> 0) ^ 0x9e3779b9;
  const f = () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  f.entre = (a, b) => a + (b - a) * f();
  f.choix = (L) => L[Math.floor(f() * L.length)];
  f.ent = (a, b) => a + Math.floor(f() * (b - a + 1));
  return f;
}
const hashP = (x, y, z) => { const s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453; return s - Math.floor(s); };

// ---------------------------------------------------------------- matériaux
const GLSL_HASH = `float kitH(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }`;

function creerMateriau(nom, def, K) {
  const em = def.emission, fen = em === 'fenetre', aff = em === 'affiche', neon = em === 'neon' || aff, vitre = !!def.vitre, cut = def.decoupe;
  const trans = def.transparence != null;   // vague 3 : verre transparent (ville_vitre_claire)
  const m = new THREE.MeshStandardMaterial({ roughness: def.rugo ?? 0.9, metalness: def.metal ?? 0 });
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
  const U = {
    uNuit: K.nuit, uFill: K.fill, tCoul: { value: K.coulures }, uTeinte: { value: def.teinte ?? 0 }, uSale: K.reglages.sale, uSaleMat: { value: def.sale ?? 1 },
    uUsure: { value: new THREE.Color(def.usure ?? (def.metal > 0.2 ? 0x6a3a1e : 0xb8b2a6)) },
    uPous: { value: new THREE.Color(K.poussiere ?? 0) },
    uNeonJour: K.reglages.neonJour, uNeonNuit: K.reglages.neonNuit, uFenJour: K.reglages.fenJour, uFenNuit: K.reglages.fenNuit,
    uRangs: { value: new THREE.Vector2(...(def.rangs || [0, 4])) }, uAllumees: { value: def.allumees ?? 0.55 }, uIntens: { value: def.intensite ?? 1 },
  };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec3 color; varying vec3 vUs; varying vec2 vUvM; flat varying float vSeed;`)
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        vUs = color; vUvM = uv; vSeed = 0.0;
        #ifdef USE_INSTANCING
          vSeed = floor(fract(dot(instanceMatrix[3].xyz, vec3(0.01031, 0.01137, 0.00973))) * 997.0);
        #endif`)
      .replace('#include <batching_vertex>', `#include <batching_vertex>
        #ifdef USE_BATCHING
          vSeed = floor(fract(dot(batchingMatrix[3].xyz, vec3(0.01031, 0.01137, 0.00973))) * 997.0);
        #endif`);
    let frag = sh.fragmentShader.replace('#include <common>', `#include <common>
        uniform float uNuit, uFill, uTeinte, uSale, uSaleMat, uNeonJour, uNeonNuit, uFenJour, uFenNuit, uAllumees, uIntens;
        uniform vec3 uUsure, uPous; uniform vec2 uRangs; uniform sampler2D tCoul;
        varying vec3 vUs; varying vec2 vUvM; flat varying float vSeed;
        ${GLSL_HASH}`);
    if (fen) {
      frag = frag.replace('#include <map_fragment>', `
        float rA = 1.0;
        vec2 luv = vec2(fract(vUvM.x), clamp(vUvM.y, 0.02, 0.98));
        float wid = floor(vUvM.x), sd = floor(vSeed + 0.5);
        float h1 = kitH(vec2(wid, sd)), h2 = kitH(vec2(wid * 1.7 + 3.1, sd + 11.0)), h3 = kitH(vec2(wid * 0.37 + 7.3, sd * 1.9 + 5.0));
        vec2 cell = vec2(floor(h1 * 4.0), uRangs.x + floor(h2 * uRangs.y));
        vec4 room = texture2D(map, (cell + clamp(luv, 0.015, 0.985)) / 4.0);
        float lit = step(h3, uAllumees);
        // profondeur de la baie (vague 2) : bords et pied de la vitre assombris, comme l'ombre du tableau sur la pièce ;
        // les grandes vitrines ne se lisent plus comme des aplats de couleur
        float vig = smoothstep(0.0, 0.1, luv.x) * smoothstep(1.0, 0.9, luv.x) * smoothstep(0.0, 0.16, luv.y) * smoothstep(1.0, 0.86, luv.y);
        ${def.reflet ? `float hp = kitH(vec2(wid * 2.31 + 0.7, sd + 3.3));
        diffuseColor.rgb = diffuseColor.rgb * mix(0.8, 1.12, hp) + room.rgb * 0.05 * vig;   // mur-rideau (reflet), voir kit-tsl.js`
        : `diffuseColor.rgb = room.rgb * 0.16 * mix(0.45, 1.0, vig);`}
        vec3 fenE = room.rgb * (0.3 + 1.6 * room.a) * mix(0.25, 1.0, lit) * mix(0.0, 1.0, lit + 0.12) * mix(0.4, 1.0, vig)${def.reflet ? ' * mix(0.4, 1.0, uNuit)' : ''};`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance = fenE * mix(uFenJour * ${(def.jour ?? 1).toFixed(2)}, uFenNuit, uNuit);`)
        .replace('#include <color_fragment>', '');
    } else {
      const sale = !neon && !vitre, pous = sale && K.poussiere != null;
      frag = frag.replace('#include <map_fragment>', `
        float rA = 1.0, kitPou = 0.0; vec3 kitCl = vec3(0.0);
        #ifdef USE_MAP
          vec4 sDC = texture2D(map, vMapUv);
          diffuseColor.rgb *= sDC.rgb;
          ${cut ? 'diffuseColor.a *= sDC.a;' : 'rA = sDC.a;'}
        #endif
        ${sale ? `{
          vec3 cl = texture2D(tCoul, vUvM * vec2(0.21, 0.13)).rgb;
          float ao = mix(1.0, vUs.r, 0.82);
          float sl = clamp(vUs.g * (0.3 + 1.2 * cl.r) + 0.18 * cl.g, 0.0, 1.0) * uSale * uSaleMat;
          diffuseColor.rgb *= ao;
          ${pous ? `kitCl = cl; kitPou = clamp(vUs.g * (0.5 + 0.7 * cl.g) + 0.06 * cl.b, 0.0, 1.0) * uSale * uSaleMat * 0.85;`
            : `diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.36, 0.32, 0.27), sl);`}
          float w = vUs.b * smoothstep(0.35, 0.75, cl.b);
          diffuseColor.rgb = mix(diffuseColor.rgb, uUsure, w * 0.5);
          rA = mix(rA, 1.0, ${pous ? 'kitPou * 0.7' : 'sl * 0.4'});
        }` : `diffuseColor.rgb *= mix(1.0, vUs.r, 0.6);`}`)
        .replace('#include <color_fragment>', `
        #if defined( USE_INSTANCING_COLOR ) || defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
          diffuseColor.rgb *= mix(vec3(1.0), vColor.rgb, uTeinte);   // r171+ : vColor est un vec4, USE_COLOR_ALPHA pour une BatchedMesh
        #endif
        ${pous ? 'diffuseColor.rgb = mix(diffuseColor.rgb, uPous * (0.75 + 0.4 * kitCl.g) * mix(1.0, vUs.r, 0.5), kitPou);' : ''}`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor * rA, 0.04, 1.0);`);
      if (neon) frag = frag.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance *= mix(uNeonJour, uNeonNuit, uNuit) * uIntens;`);
      else frag = frag.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * uFill;`);   // même lumière d'appoint que addFill (index.html)
      // verre transparent : plus opaque (reflet) sous un angle rasant, comme un vrai vitrage (Fresnel de Schlick)
      if (trans) frag = frag.replace('#include <opaque_fragment>', `{
          float fr = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 5.0);
          diffuseColor.a = mix(diffuseColor.a, 0.9, fr);
        }
        #include <opaque_fragment>`);
    }
    sh.fragmentShader = frag;
  };
  m.customProgramCacheKey = () => 'villekit:' + (fen ? (def.reflet ? 'fr' : 'f' + (def.jour ?? 1)) : neon ? 'n' : trans ? 't' : vitre ? 'v' : cut ? 'c' : 's') + (K.poussiere != null ? 'p' : '');
  m.userData.kit = { fen, neon, vitre, cut: !!cut, trans, sansOmbre: def.ombre === false };
  return m;
}

// ---------------------------------------------------------------- chargement
export async function chargerKit({ renderer = null, nuit = { value: 0 }, fill = { value: 0 }, anisotropie = 8, styles = null, rajouts = true, base = BASE, onEtape = null,
  materiaux: garder = null, poussiere = null, extra = null } = {}) {
  const t0 = performance.now();
  const url = (p) => new URL(p, base).href;
  const json = async (p) => { const r = await fetch(url(p)); if (!r.ok) throw new Error(`kit : ${p} (${r.status})`); return r.json(); };
  const [catalogue, mats] = await Promise.all([json('catalogue.json'), json('materiaux/materiaux.json')]);
  // WebGPURenderer (pilote WebGPU) : getMaxAnisotropy() sur le renderer (après await renderer.init()), et matériaux en TSL
  const maxAniso = renderer?.capabilities?.getMaxAnisotropy?.() ?? renderer?.getMaxAnisotropy?.();
  const aniso = maxAniso ? Math.min(anisotropie, maxAniso) : anisotropie;
  const creer = renderer?.isWebGPURenderer || NOEUDS ? (await import('./kit-tsl.js')).creerMateriauTSL : creerMateriau;
  const tl = new THREE.TextureLoader();
  const sources = new Map(), copiesDe = new Map();
  function texture(nom, srgb, echelle) {
    let src = sources.get(nom);
    if (!src) {   // une image par fichier ; les copies (répétitions différentes) partagent sa source et sont mises à jour au chargement
      const copies = [];
      src = tl.load(url('materiaux/' + nom + '.webp'), () => { for (const c of copies) c.needsUpdate = true; }, undefined, (e) => console.warn('kit : texture absente', nom, e));
      src.flipY = false; src.wrapS = src.wrapT = THREE.RepeatWrapping; src.anisotropy = aniso;
      src.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      copiesDe.set(nom, copies); sources.set(nom, src);
    }
    const t = src.clone(); t.repeat.set(1 / echelle, 1 / echelle);
    if (src.image) t.needsUpdate = true; else copiesDe.get(nom).push(t);
    return t;
  }
  const reglages = { neonJour: { value: 1.4 }, neonNuit: { value: 7.0 }, fenJour: { value: 0.06 }, fenNuit: { value: 2.4 }, sale: { value: 1.0 } };
  const K = { nuit, fill, reglages, texture, coulures: null, poussiere };
  K.coulures = texture('coulures', false, 1);
  const materiaux = new Map();
  for (const [nom, def] of Object.entries(mats.materiaux)) if (!garder || garder.includes(nom)) materiaux.set(nom, creer(nom, def, K));
  for (const [nom, def] of Object.entries(extra || {})) materiaux.set(nom, creer(nom, def, K));
  const repli = materiaux.get('ville_beton_sale') ?? materiaux.values().next().value;

  // modèles
  const draco = new DRACOLoader().setDecoderPath(DRACO);
  const loader = new GLTFLoader().setDRACOLoader(draco);
  const fichiers = new Set();
  const liste = catalogue.styles.filter(s => !styles || styles.includes(s.id));
  for (const s of liste) fichiers.add(s.fichier);
  if (rajouts && catalogue.rajouts) fichiers.add(catalogue.rajouts.fichier);
  const geometries = new Map();
  let nf = 0;
  await Promise.all([...fichiers].map(f => loader.loadAsync(url(f)).then(g => {
    g.scene.updateMatrixWorld(true);
    for (const node of g.scene.children) {
      const parts = [];
      node.traverse(o => {
        if (!o.isMesh) return;
        let geo = o.geometry;
        const rel = new THREE.Matrix4().copy(node.matrixWorld).invert().multiply(o.matrixWorld);
        if (!rel.equals(new THREE.Matrix4())) geo = geo.clone().applyMatrix4(rel);
        if (!geo.attributes.color) {   // pas de couleurs cuites : occlusion neutre
          const n = geo.attributes.position.count, c = new Float32Array(n * 3);
          for (let i = 0; i < n; i++) c[i * 3] = 1;
          geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
        }
        geo.computeBoundingSphere();
        const nm = o.material?.name || '';
        const mat = materiaux.get(nm) || (nm.startsWith('ville_') ? (console.warn('kit : matériau inconnu', nm), repli) : repli);
        parts.push({ geometrie: geo, materiau: mat, tris: (geo.index ? geo.index.count : geo.attributes.position.count) / 3 });
      });
      if (parts.length) geometries.set(node.name, parts);
    }
    onEtape && onEtape(++nf, fichiers.size, f);
  })));
  draco.dispose();
  const ms = Math.round(performance.now() - t0);

  const kit = {
    catalogue, materiaux, geometries, nuit, reglages, ms,
    styles: () => liste.map(s => s.id),
    style: (id) => trouverStyle(liste, id),
    tris: (nom) => (geometries.get(nom) || []).reduce((a, p) => a + p.tris, 0),
    construire: (bats, opts) => construire(kit, liste, bats, opts),
    coinsNiveau,
  };
  return kit;
}

// ---------------------------------------------------------------- assemblage
// coins d'un niveau (élément de v.batiments[i].niveaux) dans le repère de place(), à la hauteur h au-dessus du pied
export function coinsNiveau(bat, niv, h = niv.h0) {
  const [W, D] = niv.taille, [cx, cz] = niv.centre;
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => new THREE.Vector3(cx + a * W / 2, h, cz + b * D / 2).applyMatrix4(bat.pied));
}
const DENS = { clim: 0.42, cage: 0.22, enseigne_h: 0.75, enseigne_v: 0.16, enseigne_g: 0.55, toit: 0.75, tuyau: 0.45, linge: 0.35, auvent: 0.35, cables: 0.45,
  ecran: 0.85, relais: 0.6, trottoir: 0.5 };
const estBas = (q) => /^bas/i.test(q || '');   // 'bas' (kit) ou 'Bas-Quartiers' (plan)
const trouverStyle = (liste, id) => liste.find(s => s.id === id) || liste.find(s => (s.alias || []).includes(id));
const placeDefaut = (s, y, h, rot) => new THREE.Matrix4().makeRotationY(rot).setPosition(s, h, -y);   // même orientation que mtx()
const _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _Y = new THREE.Vector3(0, 1, 0);

function choisirEmprise(sd, ls, ly) {
  let best = null;
  for (const e of sd.emprises) for (const tourne of [false, true]) {
    const [W, D] = e.taille, [a, b] = tourne ? [D, W] : [W, D];
    const err = Math.abs(a - ls) + Math.abs(b - ly) + (a > ls + 0.1 ? 6 : 0) + (b > ly + 0.1 ? 6 : 0) + (tourne ? 0.01 : 0);
    if (!best || err < best.err) best = { e, tourne, err };
  }
  return best;
}

function construire(kit, liste, bats, { place = placeDefaut, troncon = 250, ombres = true, loin = true, proche = true, batch = true, budget: budgetOpt = 60000, empiler = false, differe = false } = {}) {
  const dalleToit = new Map();   // indice dans bats → hauteur absolue de la dalle de toit (empilements)
  const groupe = new THREE.Group(); groupe.name = 'ville-kit';
  const raj = kit.catalogue.rajouts?.modeles?.filter(r => kit.geometries.has(r.nom)) || [];
  const parType = {};
  for (const r of raj) (parType[r.type] ||= []).push(r);
  const chunks = new Map();   // indice → { proche: Map(nom → [{m, c}]), loin: Map }
  const sortie = [];
  const col = new THREE.Color();

  for (const [ib, el] of bats.entries()) {
    const bas = estBas(el.quartier);
    const sd = trouverStyle(liste, el.style) || liste.find(s => s.quartier === (bas ? 'bas' : 'ville')) || liste[0];
    const R = hasard(el.graine ?? Math.floor(el.s * 7 + el.y * 13));
    const ch = Math.floor(el.s / troncon);
    if (!chunks.has(ch)) chunks.set(ch, { proche: new Map(), loin: new Map() });
    const C = chunks.get(ch);
    const pick = choisirEmprise(sd, ...(el.emprise || sd.emprises[0].taille));
    const rot = (el.rot || 0) + (pick.tourne ? Math.PI / 2 : 0);
    const base = (empiler && el.sur != null && dalleToit.has(el.sur)) ? dalleToit.get(el.sur) : (el.base || 0);
    const B = place(el.s, el.y, base, rot);
    // repère (vague 3) : el.repere sur une emprise qui en prévoit (budget_repere) → budget relevé et plus d'étages
    const rep = !!el.repere && !!pick.e.budget_repere, budget = rep ? Math.max(budgetOpt, pick.e.budget_repere) : budgetOpt;
    const teinte = new THREE.Color(R.choix(sd.teintes || ['#ffffff'])).offsetHSL(R.entre(-0.03, 0.03), R.entre(-0.08, 0.08), R.entre(-0.06, 0.04));
    const info = { element: el, style: sd.id, emprise: pick.e.taille, rot, base, etages: 0, hauteur: 0, ancres: [], tris: { proche: 0, loin: 0 }, instances: 0,
      pied: B, niveaux: [], repere: rep };
    const ajoute = (nom, M, c, farToo = true) => {
      const g = kit.geometries.get(nom); if (!g) return false;
      if (proche) (C.proche.get(nom) || C.proche.set(nom, []).get(nom)).push({ m: M, c });   // proche: false → triangles comptés quand même (mêmes tirages)
      info.tris.proche += kit.tris(nom); info.instances++;
      if (loin && farToo) {
        const nl = kit.geometries.has(nom + '_loin') ? nom + '_loin' : nom;
        (C.loin.get(nl) || C.loin.set(nl, []).get(nl)).push({ m: M, c }); info.tris.loin += kit.tris(nl);
      }
      return true;
    };
    const dens = (t) => (DENS[t] ?? 0.3) * (bas ? 1.25 : 1) * (t.startsWith('enseigne') || t === 'ecran' ? (sd.enseignes ?? 1) : 1);
    const tuyaux = new Map();

    // empilement
    let e = pick.e, z = 0, ox = 0, oz = 0;
    const etMax = Math.max(1, (rep ? e.etages_max_repere : null) ?? e.etages_max ?? sd.etages_max);
    let n = Math.max(sd.etages_min ?? 0, Math.min(el.etages ?? sd.etages_min, etMax));
    info.etages = n;
    const retraits = sd.emprises.filter(x => x.taille[0] < e.taille[0] && x.taille[1] < e.taille[1] && x.taille[0] * x.taille[1] >= 0.4 * e.taille[0] * e.taille[1]);
    if (rep) retraits.splice(0, Infinity, ...retraits.filter(x => x.modules.toit_repere));   // un repère ne se retire que sur une emprise à toit de repère
    const kRetrait = (n >= 10 && retraits.length && (R() < 0.55 || rep)) ? Math.floor(n * R.entre(0.45, 0.75)) : -1;   // un repère a toujours son retrait
    const rythme = sd.trans_tous || 0;
    const poser = (mod, role, rotMod = 0) => {
      const L = new THREE.Matrix4().compose(_v.set(ox, z, oz), _q.setFromAxisAngle(_Y, rotMod), _s.set(1, 1, 1));
      const M = B.clone().multiply(L);
      ajoute(mod.nom, M, teinte);
      info.niveaux.push({ role, nom: mod.nom, h0: z, h1: z + mod.h, haut: mod.haut ?? mod.h, taille: [...e.taille], centre: [ox, oz] });
      for (const [i, a] of (mod.ancres || []).entries()) {
        const p = new THREE.Vector3(...a.p).applyMatrix4(M), nrm = new THREE.Vector3(...a.n).transformDirection(M);
        info.ancres.push({ nom: `${mod.nom}#${i}`, position: p, normale: nrm, h: z + a.p[1] });
      }
      poses.push([mod, M, rotMod]);
      return M;
    };
    const poses = []; let kDens = 1;
    const rajouts = (mod, M, rotMod) => {
      for (const pr of (mod.prises || [])) {
        const cands = parType[pr.type]; if (!cands) continue;
        if (pr.type === 'tuyau') {   // tuyaux : décidés une fois par façade, continus d'étage en étage
          const key = pr.p.join(',') + rotMod;
          if (!tuyaux.has(key)) tuyaux.set(key, R() < dens('tuyau') ? R.choix(cands) : null);
          const t = tuyaux.get(key); if (!t) continue;
          if (info.tris.proche + kit.tris(t.nom) > budget) continue;
          ajoute(t.nom, M.clone().multiply(local(pr, mod.h / (t.h || 1))), col.set(R.choix(['#8a8a84', '#5a6066', '#7a5a40'])), false);
          continue;
        }
        if (R() > dens(pr.type) * kDens) continue;
        const ok = cands.filter(r => (!pr.l || !r.l || r.l <= pr.l + 0.01) && (!pr.h || !r.h || r.h <= pr.h + 0.01) && (!pr.r || !r.r || r.r <= pr.r + 0.01));
        if (!ok.length) continue;
        const r = R.choix(ok);
        if (pr.type === 'bq_scooters') {   // dessinés par vehicules.js (vrai modèle) : on ne garde que leurs places
          R.choix(r.teintes || [0]); (info.scooters ||= []).push({ m: M.clone().multiply(local(pr)), n: Math.max(1, Math.round((r.l - 0.1) / 0.78)) }); continue;
        }
        const c = col.set(R.choix(r.teintes || ['#d8d4cc', '#a8b0b4', '#c8bca8', '#8a9098', '#e0dcd4'])).clone();
        if (info.tris.proche + kit.tris(r.nom) > budget) continue;
        ajoute(r.nom, M.clone().multiply(local(pr)), c, !!r.loin);
      }
    };
    const local = (pr, sy = 1) => {
      const a = Math.atan2(pr.n[0], pr.n[2]);   // +Z du rajout → normale de la prise (n horizontale) ; sinon à plat
      return new THREE.Matrix4().compose(_v.set(...pr.p), _q.setFromAxisAngle(_Y, Math.abs(pr.n[1]) > 0.9 ? R() * Math.PI * 2 : a), _s.set(1, sy, 1));
    };
    const mods = (role) => e.modules[role] || [];
    const choisir = (role) => R.choix(mods(role));
    poser(choisir('rdc'), 'rdc'); z += mods('rdc')[0].h;
    let varCourante = choisir('etage'), reste = 0, rotEt = 0;
    for (let i = 0; i < n; i++) {
      if (i === kRetrait) {
        if (mods('trans').length) { poser(choisir('trans'), 'trans'); z += mods('trans')[0].h; }
        const e2 = R.choix(retraits);
        ox += (R() - 0.5) * (e.taille[0] - e2.taille[0]); oz += (R() - 0.5) * (e.taille[1] - e2.taille[1]);
        e = e2; varCourante = choisir('etage'); reste = 0;
        continue;
      }
      if (rythme && i > 0 && i % rythme === 0 && mods('trans').length && i !== kRetrait + 1) { poser(choisir('trans'), 'trans'); z += mods('trans')[0].h; continue; }
      if (reste <= 0) { varCourante = choisir('etage'); reste = R.ent(1, 4); rotEt = R() < 0.5 ? 0 : Math.PI; }
      reste--;
      poser(varCourante, 'etage', rotEt); z += varCourante.h;
    }
    if (sd.couronne && mods('trans').length && R() < sd.couronne) { poser(choisir('trans'), 'trans'); z += mods('trans')[0].h; }   // surélévation
    const toit = choisir(rep && mods('toit_repere').length ? 'toit_repere' : 'toit'); info.toit = z; dalleToit.set(ib, base + z); poser(toit, 'toit'); info.hauteur = z + (toit.haut ?? toit.h);
    info.prisesToit = (toit.prises || []).filter(p => p.type === 'toit').map(p => [p.p[0], p.p[2], p.r || 1.5]);   // équipements : toitures.js s'installe autour
    // rajouts dosés pour tenir le budget de triangles (modules d'abord, puis rajouts au prorata, plafond strict)
    let est = 0;
    for (const [mod] of poses) for (const pr of (mod.prises || [])) {
      const c = parType[pr.type]; if (!c) continue;
      est += (pr.type === 'tuyau' ? 0.5 : dens(pr.type)) * c.reduce((a, r) => a + kit.tris(r.nom), 0) / c.length;
    }
    kDens = Math.max(0, Math.min(1, (budget - info.tris.proche) / Math.max(1, est)));
    for (const [mod, M, rotMod] of poses) rajouts(mod, M, rotMod);
    sortie.push(info);
  }

  // instanciation par tronçon : une BatchedMesh par matériau (géométries partagées, une instance par pose) → un appel
  // de rendu par matériau et par tronçon ; repli en InstancedMesh (un appel par module et matériau) si `batch: false`
  const troncons = [];
  let appelsP = 0, appelsL = 0, triP = 0, triL = 0, inst = 0;
  for (const [ch, C] of [...chunks.entries()].sort((a, b) => a[0] - b[0])) {
    const t = { s: (ch + 0.5) * troncon, demi: troncon / 2, proche: [], loin: [], taches: [] };
    for (const niv of [...(proche ? ['proche'] : []), ...(loin ? ['loin'] : [])]) {
      const parMat = new Map();   // matériau → [{ part, L }]
      for (const [nom, L] of C[niv]) for (const part of kit.geometries.get(nom)) {
        if (!parMat.has(part.materiau)) parMat.set(part.materiau, []);
        parMat.get(part.materiau).push({ part, L, nom });
      }
      for (const [mat, liste] of parMat) {
        const k = mat.userData.kit || {};
        const fabriquer = () => {
        let objs = [];
        if (batch) {
          let nv = 0, ni = 0, nInst = 0;
          for (const { part, L } of liste) { nv += part.geometrie.attributes.position.count; ni += part.geometrie.index ? part.geometrie.index.count : 0; nInst += L.length; }
          const bm = new THREE.BatchedMesh(nInst, nv, Math.max(ni, 1), mat);
          bm.name = mat.name + ':' + niv + ':' + ch; bm.sortObjects = !!k.trans;   // verre transparent : instances triées par profondeur
          for (const { part, L } of liste) {
            const gid = bm.addGeometry(part.geometrie);
            for (const x of L) { const id = bm.addInstance(gid); bm.setMatrixAt(id, x.m); bm.setColorAt(id, x.c); }
          }
          bm.computeBoundingBox(); bm.computeBoundingSphere();
          objs = [bm];
        } else {
          for (const { part, L, nom } of liste) {
            const im = new THREE.InstancedMesh(part.geometrie, mat, L.length); im.name = nom;
            L.forEach((x, i) => { im.setMatrixAt(i, x.m); im.setColorAt(i, x.c); });
            im.computeBoundingSphere(); objs.push(im);
          }
        }
        for (const o of objs) {
          o.castShadow = ombres && !k.sansOmbre && !k.cut && !k.fen && !k.neon && !k.trans && niv === 'proche'; o.receiveShadow = ombres;
          o.visible = niv === 'proche' || !proche;   // proche: false → la version lointaine est visible d'emblée
        }
        return objs; };
        const tard = differe && niv === 'proche', objs = tard ? { length: batch ? 1 : liste.length } : fabriquer();
        if (tard) t.taches.push({ materiau: mat, liste, fabriquer });
        else for (const o of objs) { t[niv].push(o); groupe.add(o); }
        const tri = liste.reduce((a, { part, L }) => a + part.tris * L.length, 0), n = liste.reduce((a, { L }) => a + L.length, 0);
        if (niv === 'proche') { appelsP += objs.length; triP += tri; inst += n; } else { appelsL += objs.length; triL += tri; }
      }
    }
    troncons.push(t);
  }
  const v = {
    groupe, troncons, batiments: sortie,
    stats: () => ({ batiments: sortie.length, instances: inst, appels: { proche: appelsP, loin: appelsL }, tris: { proche: Math.round(triP), loin: Math.round(triL) } }),
    niveau(n) { for (const t of troncons) { for (const m of t.proche) m.visible = n !== 'loin'; for (const m of t.loin) m.visible = n === 'loin'; } },
    // bascule simple par distance au point p (repère du groupe), le long de x : pour l'aperçu (le diorama utilise lod.js)
    distance(p, r = 400) { for (const t of troncons) { const near = Math.abs(p.x - t.s) < r + t.demi; for (const m of t.proche) m.visible = near; for (const m of t.loin) m.visible = !near; } },
    dispose() { groupe.removeFromParent(); for (const t of troncons) for (const m of [...t.proche, ...t.loin]) m.dispose(); },
  };
  return v;
}
