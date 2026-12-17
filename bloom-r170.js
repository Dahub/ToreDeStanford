// Le bloom de three r170, pour UnrealBloomPass (EffectComposer, voie WebGL). Deux changements depuis r171 :
//  - le flou : d'autres noyaux ([6…22] taps, σ = rayon/3, au lieu de [3…11], σ = rayon et une somme normalisée) ; les halos
//    sont plus serrés et le pic d'une enseigne baisse d'environ un tiers ;
//  - la composition : r170 écrivait alpha = 3 × force et l'ajoutait en SRC_ALPHA, ONE, donc halo × 3 × force² ; r171+ ajoute
//    en alpha prémultiplié, halo × 3 × force. À force 0,62 (extérieur), le halo de r187 est 1,6 fois plus fort.
// Pour garder le rendu réglé en r170 (index.html, surface/surface.js, ville/apercu.html), on remet le flou de r170 et on
// multiplie la composition par la force. Transitoire : le post-traitement WebGPU (étape 3 de la migration) remplacera
// l'EffectComposer ; ville/bloom-webgpu.js fait de même en TSL.
// Écart voulu avec r170 : le noyau de r170 (σ = rayon, coupé au rayon) est presque une boîte et faisait des halos carrés ;
// noyauRond (bloom-noyau.js) garde son étendue et son énergie en gaussienne ronde.
import * as THREE from 'three';
import { noyauRond } from './bloom-noyau.js';

// le flou séparable : noyau rond de même étendue que celui de r170 (bloom-noyau.js) ; KERNEL_RADIUS lectures de chaque côté
function flou(kernelRadius) {
  const { poids } = noyauRond(kernelRadius), n = poids.length;
  return new THREE.ShaderMaterial({
    defines: { KERNEL_RADIUS: n },
    uniforms: { colorTexture: { value: null }, invSize: { value: new THREE.Vector2(0.5, 0.5) }, direction: { value: new THREE.Vector2(0.5, 0.5) }, gaussianCoefficients: { value: poids } },
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `#include <common>
      varying vec2 vUv; uniform sampler2D colorTexture; uniform vec2 invSize; uniform vec2 direction; uniform float gaussianCoefficients[KERNEL_RADIUS];
      void main() {
        vec3 diffuseSum = texture2D(colorTexture, vUv).rgb * gaussianCoefficients[0];
        for (int i = 1; i < KERNEL_RADIUS; i++) {
          float w = gaussianCoefficients[i]; vec2 uvOffset = direction * invSize * float(i);
          diffuseSum += (texture2D(colorTexture, vUv + uvOffset).rgb + texture2D(colorTexture, vUv - uvOffset).rgb) * w;
        }
        gl_FragColor = vec4(diffuseSum, 1.0);
      }`,
  });
}

// remet le flou et la composition de r170 dans une UnrealBloomPass (à appeler juste après sa création)
export function bloomR170(pass) {
  if (+THREE.REVISION <= 170) return pass;
  const M = pass.separableBlurMaterials;
  [3, 5, 7, 9, 11].forEach((k, i) => { const m = flou(k); m.uniforms.invSize.value.copy(M[i].uniforms.invSize.value); M[i].dispose(); M[i] = m; });
  const c = pass.compositeMaterial, k = 'vec3 bloom = 3.0 * bloomStrength * (';
  if (!c.fragmentShader.includes(k)) console.error('bloom : composition de UnrealBloomPass changée, rendu de r170 non rétabli');
  c.fragmentShader = c.fragmentShader.replace(k, 'vec3 bloom = 3.0 * bloomStrength * bloomStrength * ('); c.needsUpdate = true;
  return pass;
}
