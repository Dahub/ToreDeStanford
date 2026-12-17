// ============================================================================
//  Post-traitement de la voie WebGL d'index.html (EffectComposer) : passe lointaine (km), retouche du ciel vu de
//  l'intérieur, passe proche (m), occlusion ambiante, bloom (r170), reflet d'objectif, sortie (tonalité, sRGB), finition.
//  Même interface que post-webgpu.js : creerPost(...) → { composer, farPass, skyGrade, nearPass, ao, bloom, flarePass,
//  finish, render(), setSize(w, h) }. Sorti tel quel d'index.html (migration WebGPU, étape 2).
// ============================================================================
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { bloomR170 } from './bloom-r170.js';
// ambient occlusion that ignores cut-out foliage, grass, water and glass
class AOPass extends GTAOPass{
  noAO(o){const m=o.material;return o.isPoints||o.isLine||o.isSprite||o.userData.noAO||(m&&!Array.isArray(m)&&(m.transparent||m.alphaTest>0));}
  overrideVisibility(){const c=this._visibilityCache;this.scene.traverse(o=>{c.set(o,o.visible);if(this.noAO(o))o.visible=false;});} // three r170: a Map, restored by GTAOPass
  _overrideVisibility(){const c=this._visibilityCache;this.scene.traverse(o=>{if(o.visible&&this.noAO(o)){o.visible=false;c.push(o);}});} // r171+: a list of the hidden ones
  setSize(w,h){super.setSize(Math.max(1,Math.round(w*0.6)),Math.max(1,Math.round(h*0.6)));}
}

export function creerPost({renderer,scene,farScene,cam,farCam,walkCam,dpr}){
const rt=new THREE.WebGLRenderTarget(innerWidth*dpr,innerHeight*dpr,{type:THREE.HalfFloatType,samples:4});
const composer=new EffectComposer(renderer,rt);
const farPass=new RenderPass(farScene,farCam);
const nearPass=new RenderPass(scene,cam);nearPass.clear=false;nearPass.clearDepth=true;
const bloom=bloomR170(new UnrealBloomPass(new THREE.Vector2(innerWidth,innerHeight),0.55,0.55,1.9));
// cap what feeds the bloom: a near-point source thousands of times brighter than the scene would reveal
// the square footprint of the separable blur kernels (the star's own round glow is drawn by its shader)
{const m=bloom.materialHighPassFilter,k='vec4 texel = texture2D( tDiffuse, vUv );';
  if(!m.fragmentShader.includes(k))console.error('bloom: high-pass shader changed, cap not applied');
  m.fragmentShader=m.fragmentShader.replace(k,k+' texel.rgb = min( texel.rgb, vec3( 6.0 ) );');m.needsUpdate=true;}
const finish=new ShaderPass({uniforms:{tDiffuse:{value:null},uT:{value:0},uV:{value:0.3},uG:{value:0.016},uGrade:{value:1}},
  vertexShader:`varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
  fragmentShader:`uniform sampler2D tDiffuse;uniform float uT,uV,uG,uGrade;varying vec2 vUv;
    float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
    void main(){vec4 c=texture2D(tDiffuse,vUv);
      // cinematic grade (outside): cool shadows, warm highlights, gentle S-curve
      float l=dot(c.rgb,vec3(0.299,0.587,0.114));
      vec3 g=c.rgb*mix(vec3(0.9,0.97,1.1),vec3(1.07,1.0,0.9),smoothstep(0.05,0.6,l));
      g=mix(vec3(l),g,1.1);g=mix(g,g*g*(3.0-2.0*g),0.35);
      c.rgb=mix(c.rgb,clamp(g,0.0,1.0),uGrade);
      vec2 q=vUv-0.5;c.rgb*=1.0-uV*dot(q,q)*2.0;c.rgb+=(h(gl_FragCoord.xy+fract(uT)*91.7)-0.5)*uG;gl_FragColor=c;}`});
// sky seen from inside: same look as outside (compensates the interior exposure / tone curve)
const skyGrade=new ShaderPass({uniforms:{tDiffuse:{value:null},uGain:{value:1.7}},
  vertexShader:`varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
  fragmentShader:`uniform sampler2D tDiffuse;uniform float uGain;varying vec2 vUv;
    void main(){vec3 c=texture2D(tDiffuse,vUv).rgb*uGain;float l=dot(c,vec3(0.2126,0.7152,0.0722));
      c*=mix(vec3(0.92,0.98,1.1),vec3(1.06,1.0,0.9),smoothstep(0.02,0.5,l));c=max(mix(vec3(l),c,1.12),0.0);
      gl_FragColor=vec4(c,1.0);}`});
skyGrade.enabled=false;
// lens flare in HDR: the star's visibility is read from the image itself (anything in front of the disc hides it)
const flarePass=new ShaderPass({uniforms:{tDiffuse:{value:null},uSun:{value:new THREE.Vector2(0.5,0.5)},uOn:{value:0},uAsp:{value:1},uRad:{value:0.005},uThr:{value:40},uGain:{value:1}},
  vertexShader:`varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
  fragmentShader:`uniform sampler2D tDiffuse;uniform vec2 uSun;uniform float uOn,uAsp,uRad,uThr,uGain;varying vec2 vUv;
    vec3 ghost(vec2 c,float r,vec3 col){vec2 d=(vUv-c)*vec2(uAsp,1.0);float l=length(d);return col*smoothstep(r,r*0.55,l)*(0.6+0.4*smoothstep(r*0.4,r,l));}
    void main(){vec4 c=texture2D(tDiffuse,vUv);
      if(uOn>0.001){
        float vis=0.0;
        for(int i=0;i<12;i++){float a=float(i)*0.5236;vec2 o=vec2(cos(a)/uAsp,sin(a))*uRad*(i<6?0.35:0.7);
          vis+=smoothstep(uThr*0.6,uThr,dot(texture2D(tDiffuse,uSun+o).rgb,vec3(0.333)));}
        vis+=smoothstep(uThr*0.6,uThr,dot(texture2D(tDiffuse,uSun).rgb,vec3(0.333)))*2.0;vis/=14.0;
        float k=vis*uOn*uGain;
        if(k>0.001){vec2 axis=vec2(0.5)-uSun;vec3 f=vec3(0.0);
          f+=ghost(uSun+axis*0.55,0.035,vec3(0.25,0.18,0.1));f+=ghost(uSun+axis*0.9,0.07,vec3(0.06,0.1,0.14));
          f+=ghost(uSun+axis*1.25,0.025,vec3(0.2,0.12,0.06));f+=ghost(uSun+axis*1.55,0.12,vec3(0.05,0.08,0.06));
          f+=ghost(uSun+axis*1.9,0.05,vec3(0.12,0.06,0.12));
          vec2 dd=(vUv-uSun)*vec2(uAsp,1.0);f+=vec3(1.0,0.85,0.7)*exp(-abs(dd.y)*90.0)*exp(-abs(dd.x)*2.2)*0.22;
          f+=vec3(1.0,0.88,0.75)*0.08*exp(-length(dd)*2.5);
          c.rgb+=f*k;}}
      gl_FragColor=c;}`});
const ao=new AOPass(scene,walkCam,Math.round(innerWidth*dpr*0.6),Math.round(innerHeight*dpr*0.6));
ao.updateGtaoMaterial({radius:1.8,distanceExponent:1.3,thickness:1.4,scale:1.2,samples:16,distanceFallOff:1.0});
ao.updatePdMaterial({lumaPhi:10,depthPhi:2,normalPhi:3,radius:6,rings:2,samples:12});
ao.enabled=false;
composer.addPass(farPass);composer.addPass(skyGrade);composer.addPass(nearPass);composer.addPass(ao);composer.addPass(bloom);composer.addPass(flarePass);composer.addPass(new OutputPass());composer.addPass(finish);
return {composer,farPass,skyGrade,nearPass,ao,bloom,flarePass,finish,
  render:()=>composer.render(),
  setSize:(w,h)=>{composer.setSize(w,h);bloom.setSize(w*dpr,h*dpr);}};
}
