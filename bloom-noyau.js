// ============================================================================
//  Noyau de flou du bloom, partagé par la voie WebGL (bloom-r170.js) et la voie WebGPU (ville/bloom-webgpu.js).
//
//  Le flou de r170 (UnrealBloomPass) prend σ = rayon et s'arrête au rayon : le poids au bord vaut encore 0,6 à 0,8 de
//  celui du centre. C'est presque une boîte, et une boîte séparable (horizontale puis verticale) donne un carré : tout
//  point très lumineux (feux, lampadaires, lumières de la planète) avait un halo carré, à chaque niveau du bloom.
//
//  noyauRond(k) garde la même étendue (même variance que le noyau de r170 de rayon k) et la même énergie (somme
//  normalisée), mais en vraie gaussienne prolongée jusqu'à 3 σ : le halo est rond, de même taille apparente.
//  Rend { poids : [w0, w1, …] (w0 au centre, chaque wi > 0 compte deux fois), sigma }, la somme fait 1.
// ============================================================================
export function noyauRond(k) {
  // variance du noyau de r170 : exp(−i² / 2k²) pour |i| < k
  let s = 0, v = 0;
  for (let i = -(k - 1); i < k; i++) { const w = Math.exp(-0.5 * i * i / (k * k)); s += w; v += i * i * w; }
  const sigma = Math.sqrt(v / s), n = Math.ceil(3 * sigma) + 1;
  const poids = [];
  for (let i = 0; i < n; i++) poids.push(Math.exp(-0.5 * i * i / (sigma * sigma)));
  const somme = poids[0] + 2 * poids.slice(1).reduce((a, b) => a + b, 0);
  return { poids: poids.map((w) => w / somme), sigma };
}
