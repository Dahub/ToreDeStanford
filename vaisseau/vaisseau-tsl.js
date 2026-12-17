// ============================================================================
//  Matériaux des vaisseaux (shipMat de vaisseau/kit.js et vaisseau/ship.js) en TSL, voie WebGPU. Portage des
//  onBeforeCompile : détail photo lu dans aoMap (B : salissure, G : rugosité), relief (bumpMap) ajouté à la carte de
//  normales, feux colorés par instance ou par sommet, panaches adoucis selon l'angle, carte cuite de l'Astrée lue dans
//  lightMap (R occlusion, G crasse, B usure). Les nœuds sont posés sur le MeshStandardMaterial classique, que
//  WebGPURenderer recopie dans son matériau en nœuds ; la voie WebGL garde ses onBeforeCompile.
// ============================================================================
import {
  Fn, uniform, vec3, vec4, float, mix, clamp, abs, dot, pow, normalize, cross, sign, dFdx, dFdy, uv, texture,
  materialColor, materialRoughness, materialMetalness, materialEmissive, materialNormal, positionView, positionViewDirection,
  normalView, faceDirection, instanceColor, vertexColor,
} from 'three/tsl';
import { cleUnique } from '../rendu.js';

const un = float(1.0);

// relief d'une bumpMap posé sur la normale courante (perturbNormalArb + dHdxy_fwd, comme BumpMapNode de r187, mais à
// partir de la normale déjà perturbée par la carte de normales et non de la normale géométrique)
function relief(base, M) {
  const tex = texture(M.bumpMap), s = uniform(M.bumpScale);
  // même TextureNode, UV décalées d'une dérivée écran (la transformation d'UV de la texture reste appliquée)
  const lire = (f) => float(tex.isolate().context({ getUV: (t) => f(t.uvNode || uv()), forceUVContext: true }).x);
  const Hll = lire((u) => u);
  const dx = lire((u) => u.add(dFdx(u))).sub(Hll).mul(s), dy = lire((u) => u.add(dFdy(u))).sub(Hll).mul(s);
  const sx = normalize(dFdx(positionView)), sy = normalize(dFdy(positionView));
  const R1 = cross(sy, base), R2 = cross(base, sx), det = dot(sx, R1).mul(faceDirection);
  const grad = sign(det).mul(R1.mul(dx).add(R2.mul(dy)));
  return normalize(abs(det).mul(base).sub(grad));
}

// M : MeshStandardMaterial de shipMat ; U : { uDetA, uDetR, uBk? } ({ value }) ; o : options de shipMat
export function navireNoeuds(M, U, o) {
  const uDetA = uniform(U.uDetA.value), uDetR = uniform(U.uDetR.value);
  let col = materialColor.rgb, rough = materialRoughness, metal = null;
  if (M.aoMap) {   // détail photo : B assombrit (×2), G module la rugosité
    const det = texture(M.aoMap).rgb;   // UV du canal de la carte, avec sa répétition (texture.matrix)
    col = col.mul(mix(1.0, det.b.mul(2.0), uDetA));
    rough = clamp(rough.mul(mix(1.0, det.g.mul(0.9).add(0.55), uDetR)), 0.04, 1.0);
  }
  if (M.lightMap && U.uBk) {   // carte cuite du modèle Blender (TEXCOORD_1), intensité de lumière nulle
    const uBk = uniform(U.uBk.value);
    const bk = texture(M.lightMap).rgb;
    col = col.mul(mix(1.0, bk.r, uBk.x));
    col = mix(col, col.mul(vec3(0.36, 0.33, 0.29)), bk.g.mul(uBk.y));
    rough = clamp(rough.add(bk.g.mul(0.18).mul(uBk.y)), 0.04, 1.0);
    col = mix(col, vec3(0.52, 0.53, 0.55), bk.b.mul(uBk.z));
    metal = mix(materialMetalness, 0.85, bk.b.mul(uBk.z));
  }
  if (col !== materialColor.rgb) M.colorNode = vec4(col, materialColor.a);
  if (rough !== materialRoughness) M.roughnessNode = rough;
  if (metal) M.metalnessNode = metal;
  if (M.bumpMap && M.normalMap) M.normalNode = relief(materialNormal, M);   // la carte de normales seule sinon (comme en GLSL)
  if (o.lights) {   // feux : émission × couleur de sommet (variante du modèle Blender) ou d'instance (InstancedMesh des feux)
    // choisi à la création, pas par objet dans une Fn : le résultat d'une Fn se garde d'un objet à l'autre (même matériau)
    M.emissiveNode = o.vc ? materialEmissive.mul(vertexColor().rgb) : materialEmissive.mul(instanceColor);
  } else if (o.soft) {   // panache : plus doux de profil
    M.emissiveNode = materialEmissive.mul(pow(abs(dot(normalView, positionViewDirection)), o.softPow ?? 2.5));
  }
  // un programme par matériau : uDetA/uDetR et les textures capturées (texture(M.aoMap)…) lui sont propres
  return cleUnique(M, 'navire');
}
