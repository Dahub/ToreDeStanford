// ============================================================================
//  Post-traitement de la voie WebGPU d'index.html (RenderPipeline, TSL). Même interface que post-webgl.js :
//  creerPost(...) → { composer, farPass, skyGrade, nearPass, ao, bloom, flarePass, finish, render(), setSize(w, h), compile() }.
//
//  Même chaîne que l'EffectComposer de la voie WebGL, dans le même ordre :
//  1. passe lointaine (ciel en km, farCam), retouchée par skyGrade vu de l'intérieur ;
//  2. passe proche (station en m, MSAA ×4) qui la reprend comme fond (scene.backgroundNode, échantillonné à l'écran) :
//     l'équivalent du « clear = false » de l'EffectComposer ;
//  3. occlusion ambiante (anneau et moyeu), 4. bloom de r170 (entrée écrêtée à 6), 5. reflet d'objectif en HDR,
//  6. tonalité et sRGB (OutputPass), 7. finition (étalonnage, vignette, grain).
//  Les réglages gardent les noms de la voie WebGL (bloom.threshold, ao.enabled, finish.uniforms.uT.value…).
// ============================================================================
import * as THREE from 'three/webgpu';
import {
  pass, uniform, screenUV, vec2, vec3, vec4, float, dot, mix, smoothstep, max, abs, exp, length, cos, sin, Fn, If, Loop,
} from 'three/tsl';
import { bloomR170, occlusion, tonalite, finitionStation } from './post-tsl.js';
import { compilerPasse } from './rendu.js';

// les réglages d'une passe GLSL ({ value }) branchés sur des uniformes TSL
const reglages = (o) => {
  const u = {};
  for (const [k, v] of Object.entries(o)) u[k] = uniform(v);
  return u;
};

export function creerPost({ renderer, scene, farScene, cam, farCam, walkCam }) {
  // 1. ciel lointain et sa retouche vue de l'intérieur (gain, ombres froides, hautes lumières chaudes)
  const farPass = pass(farScene, farCam);
  const farTex = farPass.getTextureNode('output');
  const skyU = reglages({ uGain: 1.7, uOn: 0 });
  const skyGrade = { uniforms: skyU, get enabled() { return skyU.uOn.value > 0.5; }, set enabled(v) { skyU.uOn.value = v ? 1 : 0; } };
  scene.backgroundNode = Fn(() => {
    const c0 = farTex.sample(screenUV).rgb;
    const c = c0.mul(skyU.uGain).toVar();
    const l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c.mulAssign(mix(vec3(0.92, 0.98, 1.1), vec3(1.06, 1.0, 0.9), smoothstep(0.02, 0.5, l)));
    const g = max(mix(vec3(l), c, 1.12), 0.0);
    return vec4(mix(c0, g, skyU.uOn), 1.0);
  })();

  // 2. passe proche, MSAA ×4 comme la cible de l'EffectComposer (samples: 4)
  const nearPass = pass(scene, cam, { samples: 4 });
  const scene0 = nearPass.getTextureNode('output');

  // 3. occlusion ambiante (caméra du promeneur, comme l'AOPass), mêmes réglages que post-webgl.js
  const A = occlusion(scene, walkCam, { echelle: 0.6,
    gtao: { radius: 1.8, distanceExponent: 1.3, thickness: 1.4, scale: 1.2, samples: 16, distanceFallOff: 1.0 },
    pd: { lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 } });
  const ao = A.reglages;
  const hdr0 = vec4(scene0.rgb.mul(A.facteur), 1.0);

  // 4. bloom (seuil, force et rayon réglés par index.html selon le mode et la nuit)
  const B = bloomR170(hdr0.rgb, 0.55, 0.55, 1.9);
  const bloom = B.reglages;
  const hdr = hdr0.add(vec4(B.node.rgb, 0.0));

  // 5. reflet d'objectif : visibilité de l'étoile lue dans l'image (tout ce qui passe devant le disque la cache)
  const fu = reglages({ uSun: new THREE.Vector2(0.5, 0.5), uOn: 0, uAsp: 1, uRad: 0.005, uThr: 40, uGain: 1 });
  const flarePass = { uniforms: fu };
  const reflet = Fn(() => {
    const c = hdr.rgb.toVar();
    If(fu.uOn.greaterThan(0.001), () => {
      // uSun est en UV de WebGL (y vers le haut) ; screenUV et les textures de passe ont y vers le bas
      const S = vec2(fu.uSun.x, float(1.0).sub(fu.uSun.y)).toVar();
      const lum = (p) => dot(scene0.sample(p).rgb, vec3(0.333));   // l'étoile (×140) domine : le bloom n'y change rien
      const vis = float(0.0).toVar();
      for (let i = 0; i < 12; i++) {
        const a = i * 0.5236, k = i < 6 ? 0.35 : 0.7;
        const o = vec2(Math.cos(a), Math.sin(a)).div(vec2(fu.uAsp, 1.0)).mul(fu.uRad).mul(k);
        vis.addAssign(smoothstep(fu.uThr.mul(0.6), fu.uThr, lum(S.add(o))));
      }
      vis.addAssign(smoothstep(fu.uThr.mul(0.6), fu.uThr, lum(S)).mul(2.0));
      vis.divAssign(14.0);
      const k = vis.mul(fu.uOn).mul(fu.uGain).toVar();
      If(k.greaterThan(0.001), () => {
        const axis = vec2(0.5).sub(S), f = vec3(0.0).toVar(), st = screenUV;
        const ghost = (cc, r, col) => { const d = st.sub(cc).mul(vec2(fu.uAsp, 1.0)), l = length(d); return vec3(...col).mul(smoothstep(r, r * 0.55, l)).mul(smoothstep(r * 0.4, r, l).mul(0.4).add(0.6)); };
        f.addAssign(ghost(S.add(axis.mul(0.55)), 0.035, [0.25, 0.18, 0.1])); f.addAssign(ghost(S.add(axis.mul(0.9)), 0.07, [0.06, 0.1, 0.14]));
        f.addAssign(ghost(S.add(axis.mul(1.25)), 0.025, [0.2, 0.12, 0.06])); f.addAssign(ghost(S.add(axis.mul(1.55)), 0.12, [0.05, 0.08, 0.06]));
        f.addAssign(ghost(S.add(axis.mul(1.9)), 0.05, [0.12, 0.06, 0.12]));
        const dd = st.sub(S).mul(vec2(fu.uAsp, 1.0));
        f.addAssign(vec3(1.0, 0.85, 0.7).mul(exp(abs(dd.y).mul(-90.0))).mul(exp(abs(dd.x).mul(-2.2))).mul(0.22));
        f.addAssign(vec3(1.0, 0.88, 0.75).mul(0.08).mul(exp(length(dd).mul(-2.5))));
        c.addAssign(f.mul(k));
      });
    });
    return vec4(c, 1.0);
  })();

  // 6. tonalité et sRGB, 7. finition
  const finish = { uniforms: reglages({ uT: 0, uV: 0.3, uG: 0.016, uGrade: 1 }) };
  const pipeline = new (THREE.RenderPipeline ?? THREE.PostProcessing)(renderer);
  pipeline.outputColorTransform = false;   // tonalité et sRGB faits ici, avant la finition (comme OutputPass puis finish)
  const T = tonalite(renderer, reflet);
  pipeline.outputNode = finitionStation(T.node, finish.uniforms);

  return { composer: null, farPass, skyGrade, nearPass, ao, bloom, flarePass, finish, pipeline,
    render: () => { T.maj(); pipeline.render(); },
    // pipelines des passes pour leurs propres cibles (MSAA ×4 pour la proche), avant la première image
    compile: async () => { await compilerPasse(renderer, farPass); await compilerPasse(renderer, nearPass); },   // voir rendu.js
    setSize: () => {} };
}
