// ============================================================================
//  Ashar IV : kit Blender de la colonie (blender/colonie_*.py → modeles/colonie/*.glb ; outils : colonie_commun.py)
//
//  const kit = await chargerKitColonie({ THREE, renderer, ANISO, atmo, fichiers: ['habitats.glb', …] })
//                              → null si aucun modèle ne se charge ou si le kit de la ville manque (formes simples partout) ;
//                              un fichier absent est sauté sans bruit : les lots pas encore faits gardent leurs formes simples
//  kit.pieces                → Map nom de pièce → [{ geometrie, materiau (nom) }] ; « <nom>__loin » : version lointaine
//                              (sans biseaux ni petits détails), présente pour chaque pièce des scripts Blender
//  kit.a(nom)                → la pièce existe-t-elle ?
//  kit.instancier(poses, M, own, { proche }) → { group, maj(camera) } :
//      poses = [{ piece, matrice (THREE.Matrix4), teinte (THREE.Color | null), groupe }] ; une InstancedMesh par
//      groupe (quartier), par pièce, par matériau et par version : chaque quartier est écarté hors champ à part, et
//      maj(camera) montre sa version proche à moins de `proche` m (défaut 320) de son enveloppe, la lointaine au-delà.
//  Matériaux : hab_* → peinture des coques (EXTRA ci-dessous) ; ville_* → matériaux partagés de la ville (ville/kit.js :
//  textures photo, occlusion, poussière et usure cuites), seuls ceux qu'emploient les modèles sont créés ; la crasse
//  urbaine y devient une poussière de régolithe ; col_* → matériaux de la colonie (M.hublot, M.lampe, M.rouge…).
//  Brouillard : fogify() en WebGL ; en WebGPU, le brouillard de la scène (scene.fogNode) s'applique de lui-même.
// ============================================================================
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { chargerKit } from '../ville/kit.js';
import { fogify } from './ciel.js';

const BASE = new URL('../modeles/colonie/', import.meta.url);
const DRACO = new URL('libs/draco/gltf/', import.meta.resolve('three/addons/')).href;
export const POUSSIERE = 0xb27a55;   // régolithe d'Ashar IV (couleur du sol éclairé)
// peinture des coques (colonie_commun.peinture, procédurale) : claire et teintée par module, foncée pour les cadres ;
// les éclats laissent voir l'acier gris (pas de rouille dans une atmosphère sèche de CO₂)
const PEINTURE = '../../colonie/materiaux/peinture';
// matériaux propres à la colonie, au format de materiaux.json (ville/kit.js) : une ligne par matériau, préfixe du lot
const EXTRA = {
  hab_peinture: { carte: PEINTURE, echelle: 3.0, rugo: 1.0, metal: 0.15, teinte: 1.0, usure: '#77756f' },
  hab_sombre: { carte: PEINTURE, echelle: 3.0, rugo: 0.95, metal: 0.45, teinte: 0.12, couleur: '#45484c', usure: '#8a8880' },
  voute_regolithe: { carte: '../../colonie/materiaux/voute_regolithe', echelle: 4.0, rugo: 1.0, teinte: 0.6, couleur: '#c08c68', usure: '#9a6a4e' },
  voute_fritte: { carte: 'beton_sale', echelle: 2.5, rugo: 1.0, teinte: 0.3, couleur: '#d2b49c', usure: '#8a6a56' },
  urb_regolithe: { carte: '../../colonie/materiaux/urb_regolithe', echelle: 4.0, rugo: 1.0, metal: 0.0, teinte: 0.0, usure: '#9a6a4a' },
  urb_fritte: { carte: '../../colonie/materiaux/urb_fritte', echelle: 2.0, rugo: 1.0, metal: 0.0, teinte: 0.0, usure: '#6e4a36' },
  urb_orange: { carte: PEINTURE, echelle: 3.0, rugo: 1.0, metal: 0.15, teinte: 0.08, couleur: '#b4561c', usure: '#77756f' },
  // lot Industrie (blender/colonie_industrie.py) : charpentes peintes en gris, peinture orange de repérage, minerai concassé,
  // panneaux de radiateurs (tôle nervurée sombre, métallique)
  ind_charpente: { carte: PEINTURE, echelle: 3.0, rugo: 0.85, metal: 0.4, teinte: 0.1, couleur: '#8e9294', usure: '#a3a29c' },
  ind_orange: { carte: PEINTURE, echelle: 3.0, rugo: 1.0, metal: 0.15, teinte: 0.08, couleur: '#b85c26', usure: '#77756f' },
  ind_minerai: { carte: '../../colonie/materiaux/ind_minerai', echelle: 2.0, rugo: 1.0, metal: 0.0, teinte: 0.7 },
  ind_radiateur: { carte: 'tole_nervuree', echelle: 1.2, rugo: 0.55, metal: 0.75, teinte: 0.0, couleur: '#3a3f45', usure: '#8a8880' },
  port_orange: { carte: PEINTURE, echelle: 3.0, rugo: 1.0, metal: 0.15, teinte: 0.0, couleur: '#c0642a', usure: '#77756f' },   // livrée des navettes, bornes
};

export async function chargerKitColonie({ THREE, renderer, ANISO = 8, atmo, fichiers = ['habitats.glb'] }) {
  try {
    const draco = new DRACOLoader().setDecoderPath(DRACO);
    const loader = new GLTFLoader().setDRACOLoader(draco);
    // un lot dont le modèle n'existe pas encore est sauté (sa section garde ses formes simples)
    const res = await Promise.allSettled(fichiers.map(f => loader.loadAsync(new URL(f, BASE).href)));
    draco.dispose();
    const gltfs = res.filter(r => r.status === 'fulfilled').map(r => r.value);
    res.forEach((r, i) => { if (r.status === 'rejected' && !/404|Not Found/i.test(String(r.reason))) console.warn('colonie : modèle illisible', fichiers[i], r.reason); });
    if (!gltfs.length) return null;
    const pieces = new Map(), noms = new Set();
    for (const gltf of gltfs) {
      gltf.scene.updateMatrixWorld(true);
      for (const node of gltf.scene.children) {
        const parts = [];
        node.traverse(o => {
          if (!o.isMesh) return;
          let g = o.geometry;
          const rel = new THREE.Matrix4().copy(node.matrixWorld).invert().multiply(o.matrixWorld);
          if (!rel.equals(new THREE.Matrix4())) g = g.clone().applyMatrix4(rel);
          g.applyMatrix4(node.matrixWorld);   // les nœuds sont à l'origine : rien ne bouge, mais on reste exact
          const nm = o.material?.name || ''; noms.add(nm);
          parts.push({ geometrie: g, materiau: nm });
        });
        if (parts.length) pieces.set(node.name, parts);
      }
    }
    const kit = await chargerKit({ renderer, anisotropie: ANISO, styles: [], rajouts: false, poussiere: POUSSIERE, extra: EXTRA,
      materiaux: [...noms].filter(n => n.startsWith('ville_')) });
    for (const [nom, m] of kit.materiaux) { m.userData.key = 'colk-' + nom; fogify(m, atmo); }
    return { pieces, kit, a: (nom) => pieces.has(nom), instancier: (poses, M, own, o) => instancier(THREE, kit, pieces, poses, M, own, o) };
  } catch (e) {
    console.warn('colonie : kit Blender indisponible, formes simples à la place', e);
    return null;
  }
}

function instancier(THREE, kit, pieces, poses, M, own, { proche = 320 } = {}) {
  const group = new THREE.Group(); group.name = 'kit-colonie';
  const BLANC = new THREE.Color(1, 1, 1), v = new THREE.Vector3();
  const groupes = new Map();   // groupe → { centre, rayon, proche: [], loin: [], pres: null }
  const parPiece = new Map();
  for (const p of poses) { const k = (p.groupe ?? '') + '|' + p.piece; (parPiece.get(k) || parPiece.set(k, []).get(k)).push(p); }
  for (const [k, liste] of parPiece) {
    const gk = k.slice(0, k.indexOf('|')), nom = k.slice(k.indexOf('|') + 1);
    if (!pieces.has(nom)) { console.warn('colonie : pièce absente du kit', nom); continue; }
    let G = groupes.get(gk);
    if (!G) groupes.set(gk, G = { pts: [], proche: [], loin: [], pres: null });
    for (const p of liste) G.pts.push(v.setFromMatrixPosition(p.matrice).clone());
    const versions = pieces.has(nom + '__loin') ? [[nom, G.proche], [nom + '__loin', G.loin]] : [[nom, null]];
    for (const [piece, dest] of versions) for (const { geometrie, materiau } of pieces.get(piece)) {
      const col = materiau.startsWith('col_'), mat = col ? M[materiau.slice(4)] : kit.materiaux.get(materiau);
      if (!mat) { console.warn('colonie : matériau inconnu', materiau); continue; }
      const im = new THREE.InstancedMesh(geometrie, mat, liste.length); im.name = `kit:${piece}:${materiau}`;
      liste.forEach((p, i) => { im.setMatrixAt(i, p.matrice); if (!col) im.setColorAt(i, p.teinte || BLANC); });
      im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.computeBoundingSphere();
      const lumiere = col && materiau !== 'col_hublot';
      im.castShadow = !lumiere && !mat.transparent && !nom.endsWith('sacs'); im.receiveShadow = !lumiere;   // sacs : milliers de coussins, ombre sur leur seul toit
      if (dest) dest.push(im);
      group.add(im);
    }
  }
  for (const G of groupes.values()) {
    G.centre = G.pts.reduce((a, p) => a.add(p), new THREE.Vector3()).divideScalar(G.pts.length);
    G.rayon = Math.max(...G.pts.map(p => p.distanceTo(G.centre))) + 20; delete G.pts;
    for (const im of G.proche) im.visible = false;   // lointain d'abord ; maj() bascule à l'approche
  }
  for (const parts of pieces.values()) for (const { geometrie } of parts) own.geo.add(geometrie);
  for (const m of kit.materiaux.values()) { own.mat.add(m); for (const k of ['map', 'normalMap']) if (m[k]) own.tex.add(m[k]); }
  const maj = (camera) => {
    for (const G of groupes.values()) {
      const d = camera.position.distanceTo(G.centre) - G.rayon;
      const pres = G.pres ? d < proche + 40 : d < proche;   // hystérésis : pas de va-et-vient à la limite
      if (pres === G.pres) continue;
      G.pres = pres; for (const im of G.proche) im.visible = pres; for (const im of G.loin) im.visible = !pres;
    }
  };
  return { group, maj };
}
