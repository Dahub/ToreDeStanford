// ============================================================================
//  Post-traitement de la voie WebGPU d'index.html (RenderPipeline, TSL). Même interface que post-webgl.js :
//  creerPost(...) → { composer, farPass, skyGrade, nearPass, ao, bloom, flarePass, finish, render(), setSize(w, h) }.
//
//  Composition : la passe lointaine (ciel en km, farCam) est rendue d'abord ; la passe proche (station en m) la reprend
//  comme fond (scene.backgroundNode, échantillonné à l'écran, retouché par skyGrade vu de l'intérieur), ce qui équivaut au
//  « clear = false » de l'EffectComposer : le verre et les halos additifs se posent sur le ciel comme en WebGL.
//  Tonalité et sRGB en sortie (renderOutput du pipeline, d'après renderer.toneMapping / toneMappingExposure).
//  Étape 2 de la migration : bloom, occlusion ambiante, reflet d'objectif et finition ne sont pas encore portés
//  (leurs réglages sont acceptés et gardés, sans effet) ; voir l'étape 3.
// ============================================================================
import * as THREE from 'three/webgpu';
import { pass, uniform, screenUV, vec3, vec4, float, dot, mix, smoothstep, max, Fn } from 'three/tsl';

// les réglages d'une passe GLSL ({ value }) branchés sur des uniformes TSL
const reglages = (o) => {
  const u = {};
  for (const [k, v] of Object.entries(o)) u[k] = uniform(v);
  return u;
};

export function creerPost({ renderer, scene, farScene, cam, farCam }) {
  const farPass = pass(farScene, farCam);
  const farTex = farPass.getTextureNode('output');

  // ciel vu de l'intérieur : même retouche que la passe skyGrade de post-webgl.js (gain, ombres froides, hautes lumières chaudes)
  const skyU = reglages({ uGain: 1.7, uOn: 0 });
  const skyGrade = { uniforms: skyU, get enabled() { return skyU.uOn.value > 0.5; }, set enabled(v) { skyU.uOn.value = v ? 1 : 0; } };
  const fond = Fn(() => {
    const c0 = farTex.sample(screenUV).rgb;
    const c = c0.mul(skyU.uGain).toVar();
    const l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c.mulAssign(mix(vec3(0.92, 0.98, 1.1), vec3(1.06, 1.0, 0.9), smoothstep(0.02, 0.5, l)));
    const g = max(mix(vec3(l), c, 1.12), 0.0);
    return vec4(mix(c0, g, skyU.uOn), 1.0);
  })();
  scene.backgroundNode = fond;

  // MSAA ×4 comme la cible de l'EffectComposer (samples: 4)
  const nearPass = pass(scene, cam, { samples: 4 });
  const pipeline = new (THREE.RenderPipeline ?? THREE.PostProcessing)(renderer);
  pipeline.outputNode = nearPass.getTextureNode('output');

  // pas encore portés (étape 3) : réglages gardés, sans effet
  const bloom = { threshold: 1.9, strength: 0.55, radius: 0.55, setSize() {} };
  const ao = { enabled: false };
  const flarePass = { uniforms: reglages({ uSun: new THREE.Vector2(0.5, 0.5), uOn: 0, uAsp: 1, uRad: 0.005, uThr: 40, uGain: 1 }) };
  const finish = { uniforms: reglages({ uT: 0, uV: 0.3, uG: 0.016, uGrade: 1 }) };

  return { composer: null, farPass, skyGrade, nearPass, ao, bloom, flarePass, finish, pipeline,
    render: () => pipeline.render(),
    // pipelines of both passes for their own render targets (MSAA ×4 for the near one), before the first frame
    compile: async () => { await farPass.compileAsync(renderer); await nearPass.compileAsync(renderer); },
    setSize: () => {} };
}
