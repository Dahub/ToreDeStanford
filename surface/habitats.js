// ============================================================================
//  Ashar IV : kit des habitats modulaires (modèles Blender, blender/colonie_habitats.py → modeles/colonie/habitats.glb)
//
//  const hab = await chargerHabitats({ THREE, renderer, ANISO, atmo })   → null si le modèle ou le kit manque
//  hab.pieces                → Map nom de pièce → [{ geometrie, materiau (nom) }] (hab_A, hab_B, hab_pieds, hab_cales,
//                              hab_sas, hab_sacs, hab_toit, caisses, reservoir ; repère et cotes dans le script Blender)
//  hab.instancier(poses, M, own) → THREE.Group : une InstancedMesh par pièce et par matériau ;
//                              poses = [{ piece, matrice (THREE.Matrix4), teinte (THREE.Color | null), groupe }] ;
//                              groupe : quartier (une InstancedMesh par quartier, écartée hors champ à part)
//  Matériaux : ville_* → matériaux partagés de la ville (ville/kit.js : textures photo, occlusion, usure cuites), avec
//  la poussière de régolithe au lieu de la crasse urbaine ; col_* → matériaux de la colonie (M.hublot, M.lampe, M.rouge).
//  Brouillard : fogify() en WebGL ; en WebGPU, le brouillard de la scène (scene.fogNode) s'applique de lui-même.
// ============================================================================
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { chargerKit } from '../ville/kit.js';
import { fogify } from './ciel.js';

const URL_GLB = new URL('../modeles/colonie/habitats.glb', import.meta.url).href;
const DRACO = new URL('libs/draco/gltf/', import.meta.resolve('three/addons/')).href;
const MATERIAUX = ['ville_metal_rouille', 'ville_bache', 'ville_caillebotis',
  'ville_garde_corps', 'ville_bandes', 'ville_plastique', 'ville_caoutchouc'];
export const POUSSIERE = 0xb27a55;   // régolithe d'Ashar IV (couleur du sol éclairé)
// peinture des coques (blender/colonie_habitats.py, procédurale) : claire et teintée par module, foncée pour les cadres ;
// les éclats laissent voir l'acier gris (pas de rouille dans une atmosphère sèche de CO₂)
const PEINTURE = '../../colonie/materiaux/peinture';
const EXTRA = {
  hab_peinture: { carte: PEINTURE, echelle: 3.0, rugo: 1.0, metal: 0.15, teinte: 1.0, usure: '#77756f' },
  hab_sombre: { carte: PEINTURE, echelle: 3.0, rugo: 0.95, metal: 0.45, teinte: 0.12, couleur: '#45484c', usure: '#8a8880' },
};

export async function chargerHabitats({ THREE, renderer, ANISO = 8, atmo }) {
  try {
    const draco = new DRACOLoader().setDecoderPath(DRACO);
    const [kit, gltf] = await Promise.all([
      chargerKit({ renderer, anisotropie: ANISO, styles: [], rajouts: false, materiaux: MATERIAUX, poussiere: POUSSIERE, extra: EXTRA }),
      new GLTFLoader().setDRACOLoader(draco).loadAsync(URL_GLB),
    ]);
    draco.dispose();
    for (const [nom, m] of kit.materiaux) { m.userData.key = 'hab-' + nom; fogify(m, atmo); }
    gltf.scene.updateMatrixWorld(true);
    const pieces = new Map();
    for (const node of gltf.scene.children) {
      const parts = [];
      node.traverse(o => {
        if (!o.isMesh) return;
        let g = o.geometry;
        const rel = new THREE.Matrix4().copy(node.matrixWorld).invert().multiply(o.matrixWorld);
        if (!rel.equals(new THREE.Matrix4())) g = g.clone().applyMatrix4(rel);
        g.applyMatrix4(node.matrixWorld);   // le nœud est à l'origine : rien ne bouge, mais on reste exact
        parts.push({ geometrie: g, materiau: o.material?.name || '' });
      });
      if (parts.length) pieces.set(node.name, parts);
    }
    return { pieces, kit, instancier: (poses, M, own) => instancier(THREE, kit, pieces, poses, M, own) };
  } catch (e) {
    console.warn('colonie : habitats Blender indisponibles, modules simples à la place', e);
    return null;
  }
}

function instancier(THREE, kit, pieces, poses, M, own) {
  const group = new THREE.Group(); group.name = 'habitats';
  const BLANC = new THREE.Color(1, 1, 1);
  // une InstancedMesh par quartier (p.groupe), par pièce et par matériau : chaque quartier est écarté hors champ à part
  const parPiece = new Map();
  for (const p of poses) { const k = (p.groupe ?? '') + '|' + p.piece; (parPiece.get(k) || parPiece.set(k, []).get(k)).push(p); }
  for (const [k, liste] of parPiece) {
    const nom = k.slice(k.indexOf('|') + 1), parts = pieces.get(nom);
    if (!parts) { console.warn('colonie : pièce absente du kit', nom); continue; }
    for (const { geometrie, materiau } of parts) {
      const col = materiau.startsWith('col_'), mat = col ? M[materiau.slice(4)] : kit.materiaux.get(materiau);
      if (!mat) { console.warn('colonie : matériau inconnu', materiau); continue; }
      const im = new THREE.InstancedMesh(geometrie, mat, liste.length); im.name = `hab:${nom}:${materiau}`;
      liste.forEach((p, i) => { im.setMatrixAt(i, p.matrice); if (!col) im.setColorAt(i, p.teinte || BLANC); });
      im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.computeBoundingSphere();
      const lumiere = col && materiau !== 'col_hublot';
      im.castShadow = !lumiere && !mat.transparent && nom !== 'hab_sacs'; im.receiveShadow = !lumiere;   // sacs : 16 k triangles, ombre sur leur seul toit
      group.add(im);
    }
  }
  for (const parts of pieces.values()) for (const { geometrie } of parts) own.geo.add(geometrie);
  for (const m of kit.materiaux.values()) { own.mat.add(m); for (const k of ['map', 'normalMap']) if (m[k]) own.tex.add(m[k]); }
  return group;
}
