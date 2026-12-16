// ============================================================================
//  Bloom de la voie WebGPU de l'aperçu (ville/apercu.html), réglé comme l'UnrealBloomPass de three r170 (WebGL).
//  Après r170, BloomNode a changé son flou : noyaux de rayon [6, 10, 14, 18, 22] au lieu de [3, 5, 7, 9, 11], σ = rayon / 3
//  au lieu de σ = rayon, échantillons fusionnés en lectures bilinéaires. À mêmes force, rayon et seuil, le halo des néons
//  est plus court et son pic plus faible qu'en WebGL (mesuré : pic du halo 0,97 contre 1,42 sur l'enseigne « Bouquins »).
//  BloomR170 rend le flou de r170 (rayon r = rayon r187 / 2, gaussienne σ = r tronquée à r, normalisée) avec la structure
//  de r187 ; en three r170 c'est le BloomNode d'origine.
//
//  const bl = await bloomCommeWebGL(entree, force, rayon, seuil)   → nœud ; bl.threshold.value, bl.strength.value
// ============================================================================
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import BloomNode, { bloom } from 'three/addons/tsl/display/BloomNode.js';

export function bloomCommeWebGL(entree, force, rayon, seuil) {
  if (+THREE.REVISION <= 170) return bloom(entree, force, rayon, seuil);
  return new BloomR170(TSL.nodeObject ? TSL.nodeObject(entree) : entree, force, rayon, seuil);
}

class BloomR170 extends BloomNode {
  _getSeparableBlurMaterial(sharedContext, rayon187) {
    const { texture, uniform, uv, Fn, Loop, int, vec4, add, array } = TSL;
    const kernelRadius = Math.round(rayon187 / 2);   // [6, 10, 14, 18, 22] → [3, 5, 7, 9, 11] (r170)
    const coef = [];
    for (let i = 0; i < kernelRadius; i++) coef.push(Math.exp(-0.5 * i * i / (kernelRadius * kernelRadius)));   // σ = rayon (r170)
    const somme = coef[0] + 2 * coef.slice(1).reduce((a, b) => a + b, 0);                                       // normalisée (r170)
    const offsets = [], weights = [];
    for (let i = 1; i < kernelRadius; i += 2) {   // paires de lectures fusionnées en une lecture bilinéaire (comme r187)
      const wa = coef[i] / somme, wb = (i + 1) < kernelRadius ? coef[i + 1] / somme : 0, w = wa + wb;
      offsets.push((i * wa + (i + 1) * wb) / w); weights.push(w);
    }
    const centre = coef[0] / somme;
    const colorTexture = texture(null), gOff = array(offsets), gW = array(weights);
    const invSize = uniform(new THREE.Vector2()), direction = uniform(new THREE.Vector2(0.5, 0.5)), uvNode = uv();
    const passe = Fn(() => {
      const s = colorTexture.sample(uvNode).rgb.mul(centre).toVar();
      Loop({ start: int(0), end: int(offsets.length), type: 'int', condition: '<' }, ({ i }) => {
        const d = direction.mul(invSize).mul(gOff.element(i));
        s.addAssign(add(colorTexture.sample(uvNode.add(d)).rgb, colorTexture.sample(uvNode.sub(d)).rgb).mul(gW.element(i)));
      });
      return vec4(s, 1.0);
    });
    const m = new THREE.NodeMaterial();
    m.contextNode = sharedContext; m.fragmentNode = passe(); m.name = 'Bloom_separable_r170'; m.needsUpdate = true;
    m.colorTexture = colorTexture; m.direction = direction; m.invSize = invSize;
    return m;
  }
}
