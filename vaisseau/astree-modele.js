// ============================================================================
//  Astrée détaillée : modèle Blender (blender/astree.py) substitué à la version procédurale de ship.js
//
//  const M = createAstreeModel({THREE, ship, ANISO, url, lightUrl});
//  M.request()   → lance le chargement (une seule fois) ; la version procédurale reste affichée jusqu'à la substitution
//  M.near(d)     → à chaque image, distance caméra–vaisseau (m) : le modèle s'affiche en deçà de ~1,8 km, la version
//                  procédurale (et son niveau de détail lointain, ~5 fois moins de triangles) au-delà
//  M.state       → 'attente' | 'chargement' | 'pret' | 'echec'
//  M.ready       → promesse résolue à la substitution (rejetée en cas d'échec : la version procédurale reste)
//
//  Fichiers : modeles/astree.glb (géométrie Draco) et modeles/astree-lumiere.webp (carte cuite sur TEXCOORD_1 :
//  R occlusion, G crasse des recoins, B usure des arêtes). Les matériaux du glTF portent les noms de ceux de ship.js
//  (paint, hab, dark, livery, foil, rad, nozzle, hot, cargo, gPaint, gMetal) : chacun est remplacé par la variante
//  correspondante de ship.js (textures tuilées, livrée, hublots), avec la carte cuite pour les coques et les
//  couleurs de sommets (couleur × occlusion) pour les détails. Feux, lampes, panache et colonne de plasma restent ceux de ship.js.
// ============================================================================
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

const DRACO = 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/';
const KEEP = /^(feux-|S:lamp:)/;   // éléments procéduraux conservés : feux de position et lampes (émissifs animés)

export function createAstreeModel({ THREE, ship, ANISO = 8, url, lightUrl }) {
  let resolve, reject;
  const ready = new Promise((a, b) => { resolve = a; reject = b; });
  ready.catch(() => { });
  const api = { state: 'attente', ready, request, near, stats: null };
  const SHOW = 1700, HIDE = 1900;   // hystérésis de la bascule (m)
  let modelNodes = [], procedural = [], shown = false;
  function show(v) {
    shown = v;
    for (const n of modelNodes) n.visible = v;
    for (const c of procedural) c.visible = !v;
  }
  function near(d) { if (api.state === 'pret' && (shown ? d > HIDE : d < SHOW)) show(!shown); }

  function request() {
    if (api.state !== 'attente') return ready;
    api.state = 'chargement';
    const t0 = performance.now();
    const draco = new DRACOLoader().setDecoderPath(DRACO);
    const loader = new GLTFLoader().setDRACOLoader(draco);
    const light = new Promise((ok, ko) => new THREE.TextureLoader().load(lightUrl, ok, undefined, ko));
    const model = new Promise((ok, ko) => loader.load(url, ok, undefined, ko));
    Promise.all([model, light]).then(([gltf, lm]) => {
      draco.dispose();
      lm.flipY = false; lm.colorSpace = THREE.NoColorSpace; lm.anisotropy = ANISO; lm.channel = 1; lm.needsUpdate = true;
      ship.adopt(lm);
      attach(gltf.scene, lm);
      api.state = 'pret'; api.stats.ms = Math.round(performance.now() - t0);
      resolve(api.stats);
    }).catch(e => {
      draco.dispose(); api.state = 'echec';
      console.warn('Astrée : modèle détaillé indisponible, version procédurale conservée', e); reject(e);
    });
    return ready;
  }

  function attach(scene, lm) {
    const { structure, carousel } = ship.parts;
    const meshes = [];
    scene.traverse(o => { if (o.isMesh) meshes.push(o); });
    let tris = 0;
    for (const m of meshes) {
      const g = m.geometry, key = m.material.name;
      tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
      if (key === 'hot') m.material = ship.materials.hot;   // anneaux chauds : même matériau que ship.js (scintillement, poussée)
      else if (ship.materials[key]) m.material = ship.variant(key, { lm: g.attributes.uv1 ? lm : null, vc: !!g.attributes.color });
      else console.warn('Astrée : matériau inconnu dans le modèle', key);
      m.castShadow = m.receiveShadow = key !== 'hot';
    }
    // les nœuds racines (structure, carrousel, details_structure, details_carrousel) rejoignent les groupes de ship.js
    modelNodes = [...scene.children];
    for (const node of modelNodes) { node.userData.astreeModel = true; (node.name.includes('carrousel') ? carousel : structure).add(node); }
    // ce qui bascule avec le modèle : la version procédurale, sauf les feux et les lampes
    for (const grp of [structure, carousel])
      for (const c of grp.children) if (!c.userData.astreeModel && !KEEP.test(c.name)) procedural.push(c);
    show(true);
    api.stats = { triangles: Math.round(tris), meshes: meshes.length };
  }
  return api;
}
