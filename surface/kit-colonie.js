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
export const POUSSIERE = 0xaa8163;   // régolithe d'Ashar IV (couleur du sol éclairé)
// peinture des coques (colonie_commun.peinture, procédurale) : claire et teintée par module, foncée pour les cadres ;
// les éclats laissent voir l'acier gris (pas de rouille dans une atmosphère sèche de CO₂)
const PEINTURE = '../../colonie/materiaux/peinture';
// matériaux col_* qui sont des sources de lumière (les vitrages, cultures, végétaux et le régolithe reçoivent l'ombre)
const LUMIERES = new Set(['col_lampe', 'col_lampeB', 'col_rouge', 'col_vert']);
// vitrages lumineux opaques (membrane des serres, verrières des puits, vitres de l'astroport) : reçoivent l'ombre sans en porter
const VITRAGES = new Set(['col_serre', 'col_puits', 'col_vitre']);
// matériaux propres à la colonie, au format de materiaux.json (ville/kit.js) : une ligne par matériau, préfixe du lot
const EXTRA = {
  hab_peinture: { carte: PEINTURE, echelle: 3.0, rugo: 1.0, metal: 0.15, teinte: 1.0, usure: '#77756f' },
  hab_sombre: { carte: PEINTURE, echelle: 3.0, rugo: 0.95, metal: 0.45, teinte: 0.12, couleur: '#45484c', usure: '#8a8880' },
  voute_regolithe: { carte: '../../colonie/materiaux/voute_regolithe', echelle: 4.0, rugo: 1.0, teinte: 0.6, couleur: '#b49074', usure: '#9a6a4e' },
  voute_fritte: { carte: 'beton_sale', echelle: 2.5, rugo: 1.0, teinte: 0.3, couleur: '#d2b49c', usure: '#8a6a56' },
  urb_regolithe: { carte: '../../colonie/materiaux/urb_regolithe', echelle: 4.0, rugo: 1.0, metal: 0.0, teinte: 0.0, couleur: '#ddf9ff', usure: '#9a6a4a' },
  urb_fritte: { carte: '../../colonie/materiaux/urb_fritte', echelle: 2.0, rugo: 1.0, metal: 0.0, teinte: 0.0, couleur: '#daf6ff', usure: '#6e4a36' },
  urb_orange: { carte: PEINTURE, echelle: 3.0, rugo: 1.0, metal: 0.15, teinte: 0.08, couleur: '#b4561c', usure: '#77756f' },
  // lot Industrie (blender/colonie_industrie.py) : charpentes peintes en gris, peinture orange de repérage, minerai concassé,
  // panneaux de radiateurs (tôle nervurée sombre, métallique)
  ind_charpente: { carte: PEINTURE, echelle: 3.0, rugo: 0.85, metal: 0.4, teinte: 0.1, couleur: '#8e9294', usure: '#a3a29c' },
  ind_orange: { carte: PEINTURE, echelle: 3.0, rugo: 1.0, metal: 0.15, teinte: 0.08, couleur: '#b85c26', usure: '#77756f' },
  ind_minerai: { carte: '../../colonie/materiaux/ind_minerai', echelle: 2.0, rugo: 1.0, metal: 0.0, teinte: 0.7 },
  ind_radiateur: { carte: 'tole_nervuree', echelle: 1.2, rugo: 0.55, metal: 0.75, teinte: 0.0, couleur: '#3a3f45', usure: '#8a8880' },
  port_orange: { carte: PEINTURE, echelle: 3.0, rugo: 1.0, metal: 0.15, teinte: 0.0, couleur: '#c0642a', usure: '#77756f' },   // livrée des navettes, bornes
};

// cartes des matériaux propres à la colonie, pour le préchargement (fichiersColonie, surface.js)
export const fichiersCartes = () => [...new Set(Object.values(EXTRA).map(d => d.carte))].flatMap(c => ['_c', '_n'].map(x => new URL('../ville/materiaux/' + c + x + '.webp', BASE).href));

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
  // Une InstancedMesh par pièce, par version (proche, lointaine) et par matériau pour toute la colonie, et non plus par groupe :
  // le coût d'une image tient au nombre de maillages dessinés (≈ 2 000 au loin avec un jeu par groupe), pas aux triangles.
  // Les groupes (quartier, maille de ville, engin…) gardent la bascule : quand l'un passe de proche à lointain, on réécrit
  // les instances des pièces qu'il contient, la version proche ne recevant que celles des groupes proches.
  const group = new THREE.Group(); group.name = 'kit-colonie';
  const BLANC = new THREE.Color(1, 1, 1), v = new THREE.Vector3();
  const groupes = new Map();   // groupe → { pts, centre, rayon, pres }
  const lots = new Map();      // pièce → { liste: [{ p, G }], groupes: Set, proche: [InstancedMesh], loin: [InstancedMesh] | null }
  const absentes = new Set();
  for (const p of poses) {
    if (!pieces.has(p.piece)) { if (!absentes.has(p.piece)) { absentes.add(p.piece); console.warn('colonie : pièce absente du kit', p.piece); } continue; }
    const gk = p.groupe ?? '';
    let G = groupes.get(gk);
    if (!G) groupes.set(gk, G = { pts: [], pres: false });
    G.pts.push(v.setFromMatrixPosition(p.matrice).clone());
    let L = lots.get(p.piece);
    if (!L) lots.set(p.piece, L = { liste: [], groupes: new Set(), proche: null, loin: null });
    L.liste.push({ p, G }); L.groupes.add(G);
  }
  const creer = (piece, liste, lointaine) => pieces.get(piece).flatMap(({ geometrie, materiau }) => {
    const col = materiau.startsWith('col_'), mat = col ? M[materiau.slice(4)] : kit.materiaux.get(materiau);
    if (!mat) { console.warn('colonie : matériau inconnu', materiau); return []; }
    const im = new THREE.InstancedMesh(geometrie, mat, liste.length); im.name = `kit:${piece}:${materiau}`;
    // teintes posées dès la création, sur toute la capacité : le shader est construit avec la couleur d'instance
    liste.forEach(({ p }, i) => { im.setMatrixAt(i, p.matrice); if (!col) im.setColorAt(i, p.teinte || BLANC); });
    im.userData.teinte = !col;
    const lumiere = LUMIERES.has(materiau);   // sources ponctuelles : ni ombre portée ni ombre reçue
    // pas d'ombre portée : vitrages (même opaques), sacs (milliers de coussins, ombre sur leur seul toit) et versions lointaines
    // (au-delà de la distance proche, les texels de l'ombre sont trop gros pour elles : on épargne la passe d'ombre)
    im.castShadow = !lumiere && !mat.transparent && !VITRAGES.has(materiau) && !piece.endsWith('sacs') && !lointaine; im.receiveShadow = !lumiere;
    group.add(im);
    return [im];
  });
  for (const [nom, L] of lots) {
    L.proche = creer(nom, L.liste, false);
    if (pieces.has(nom + '__loin')) L.loin = creer(nom + '__loin', L.liste, true);
  }
  for (const G of groupes.values()) {
    G.centre = G.pts.reduce((a, p) => a.add(p), new THREE.Vector3()).divideScalar(G.pts.length);
    G.rayon = Math.max(...G.pts.map(p => p.distanceTo(G.centre))) + 20; delete G.pts;
  }
  const ecrire = (ims, sel) => {
    for (const im of ims) {
      sel.forEach(({ p }, i) => { im.setMatrixAt(i, p.matrice); if (im.userData.teinte) im.setColorAt(i, p.teinte || BLANC); });
      im.count = sel.length; im.visible = sel.length > 0;
      im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
      if (sel.length) im.computeBoundingSphere();   // sur les seules instances écrites (count)
    }
  };
  const remplir = (L) => {
    if (!L.loin) { ecrire(L.proche, L.liste); return; }   // une seule version : toujours entière
    ecrire(L.proche, L.liste.filter(e => e.G.pres)); ecrire(L.loin, L.liste.filter(e => !e.G.pres));
  };
  for (const L of lots.values()) remplir(L);   // lointain d'abord ; maj() bascule à l'approche
  for (const parts of pieces.values()) for (const { geometrie } of parts) own.geo.add(geometrie);
  for (const m of kit.materiaux.values()) { own.mat.add(m); for (const k of ['map', 'normalMap']) if (m[k]) own.tex.add(m[k]); }
  const changes = new Set();
  const maj = (camera) => {
    for (const G of groupes.values()) {
      const d = camera.position.distanceTo(G.centre) - G.rayon;
      const pres = G.pres ? d < proche + 40 : d < proche;   // hystérésis : pas de va-et-vient à la limite
      if (pres !== G.pres) { G.pres = pres; changes.add(G); }
    }
    if (!changes.size) return;
    for (const L of lots.values()) if (L.loin) for (const G of changes) if (L.groupes.has(G)) { remplir(L); break; }
    changes.clear();
  };
  return { group, maj };
}
