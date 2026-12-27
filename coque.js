// =====================================================================================================================
// Coque de la station vue de l'espace.
//  · plaquer(mat, nu, nv) : multiplie la texture fine d'une coque par les grandes plaques (coque_macro.webp : 1/16 de
//    l'anneau × la section), sans quoi l'anneau n'est de loin qu'un aplat clair ;
//  · creerCoque : nervures, conduites, radiateurs, cuves, sas, antennes, hangars, dômes (modeles/station/coque.glb,
//    blender/station_coque.py), une InstancedMesh par pièce. Masqués depuis l'intérieur de l'anneau.
// Placement : α = 0° à l'équateur, ±110° au bord des vitres ; hasard privé.
// =====================================================================================================================
import * as THREE from 'three';
import {NOEUDS,TSL,cleUnique} from './rendu.js';

const BASE=new URL('./modeles/station/',import.meta.url);
let macroT=null;const macro=an=>{if(!macroT){macroT=new THREE.TextureLoader().load(new URL('coque_macro.webp',BASE).href);macroT.wrapS=macroT.wrapT=THREE.RepeatWrapping;macroT.colorSpace=THREE.SRGBColorSpace;macroT.anisotropy=an;}return macroT;};
export function plaquer(mat,nu,nv,an=8){const t=macro(an);
  if(NOEUDS){mat.colorNode=TSL.vec4(TSL.materialColor.rgb.mul(TSL.texture(t,TSL.uv().mul(TSL.vec2(nu,nv))).rgb),1);return cleUnique(mat,'coque');}
  const k=new THREE.Vector2(nu/mat.map.repeat.x,nv/mat.map.repeat.y);
  mat.onBeforeCompile=sh=>{sh.uniforms.tMacro={value:t};sh.uniforms.uMacro={value:k};
    sh.fragmentShader='uniform sampler2D tMacro;uniform vec2 uMacro;\n'+sh.fragmentShader.replace('#include <map_fragment>','#include <map_fragment>\ndiffuseColor.rgb*=texture2D(tMacro,vMapUv*uMacro).rgb;');};
  mat.customProgramCacheKey=()=>'coque-macro';return mat;}

export async function creerCoque({station,R,r}){
  const [{GLTFLoader},{DRACOLoader},f]=await Promise.all([import('three/addons/loaders/GLTFLoader.js'),import('three/addons/loaders/DRACOLoader.js'),fetch(new URL('coque.json',BASE)).then(q=>q.json())]);
  const draco=new DRACOLoader().setDecoderPath(new URL('libs/draco/gltf/',import.meta.resolve('three/addons/')).href),g=await new GLTFLoader().setDRACOLoader(draco).loadAsync(new URL('coque.glb',BASE).href);draco.dispose();
  const N=f.palette.length,pal=L=>{const d=new Uint8Array(N*4);L.forEach((h,i)=>{const c=parseInt(h.slice(1),16);d.set([c>>16&255,c>>8&255,c&255,255],i*4);});const t=new THREE.DataTexture(d,N,1);t.colorSpace=THREE.SRGBColorSpace;t.magFilter=t.minFilter=THREE.NearestFilter;t.needsUpdate=true;return t;},tC=pal(f.palette),tL=pal(f.lueurs);
  // ---- placement
  let a=0xc0c;const rnd=()=>{a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};
  const L=new Map(),X=new THREE.Vector3(),Y=new THREE.Vector3(),Z=new THREE.Vector3(),D=Math.PI/180,NT=128;
  // th : angle de l'anneau ; al : angle de la section (rad) ; tour : quarts de tour ; ex : échelle le long de l'anneau
  const poser=(nom,th,al,{tour=0,ex=1,axe=false}={})=>{const c=Math.cos(th),s=Math.sin(th),ca=Math.cos(al),sa=Math.sin(al),k=axe?0:r-0.4;X.set(s,0,-c);Y.set(ca*c,sa,ca*s);Z.set(sa*c,-ca,sa*s);
    const m=new THREE.Matrix4().makeBasis(X,Y,Z).setPosition((R+k*ca)*c,k*sa,(R+k*ca)*s);if(tour)m.multiply(new THREE.Matrix4().makeRotationY(tour*Math.PI/2));if(ex!==1)m.multiply(new THREE.Matrix4().makeScale(ex,1,1));if(!L.has(nom))L.set(nom,[]);L.get(nom).push(m);};
  for(let i=0;i<NT;i+=2)poser('cq_cadre',i/NT*2*Math.PI,0,{axe:true});
  for(let i=0;i<NT;i++)for(const al of[-26,26])poser('cq_conduite',(i+0.5)/NT*2*Math.PI,al*D,{ex:(R+r*Math.cos(al*D))*2*Math.PI/NT/122*1.004});
  // les travées se spécialisent par quartiers de l'anneau : énergie, stockage, accostage, communications
  const POIDS=[{cq_radiateur:5,cq_machines_a:2,cq_machines_b:2,cq_cuves:2},{cq_cuves:4,cq_conteneurs:4,cq_machines_a:2,cq_hangar:1},{cq_hangar:3,cq_sas:4,cq_conteneurs:2,cq_dome:1,cq_machines_b:1},{cq_antennes:4,cq_dome:3,cq_machines_a:1,cq_machines_b:2,cq_radiateur:1}];
  for(let i=0;i<NT;i++){const P=POIDS[Math.floor(i/NT*12)%4],tot=Object.values(P).reduce((x,y)=>x+y),dense=0.3+0.3*Math.sin(i*0.41)+0.12*Math.sin(i*1.7);
    for(const al of[-94,-80,-66,-51,-13,13,51,66,80,94]){if(rnd()>dense)continue;let q=rnd()*tot,nom=null;for(const [n,p] of Object.entries(P)){q-=p;if(q<=0){nom=n;break;}}
      if(Math.abs(al)<20&&nom==='cq_radiateur')nom='cq_machines_a';poser(nom,(i+0.5)/NT*2*Math.PI+(rnd()-0.5)*0.004,al*D,{tour:rnd()<0.5?0:2});}}
  // ---- maillages
  const grp=new THREE.Group();grp.name='coque';let tris=0;
  for(const o of g.scene.children){const ms=L.get(o.name);if(!ms)continue;let me=null;o.traverse(q=>{if(q.isMesh)me=q;});const geo=me.geometry,c=geo.attributes.color,b=new Float32Array(c.count*3);
    for(let i=0;i<c.count;i++)b.fill((0.2+0.8*c.getX(i))*(1-0.3*c.getY(i)),i*3,i*3+3);geo.setAttribute('color',new THREE.BufferAttribute(b,3));
    const im=new THREE.InstancedMesh(geo,cleUnique(new THREE.MeshStandardMaterial({map:tC,vertexColors:true,roughness:0.55,metalness:0.3,emissive:0xffffff,emissiveMap:tL,emissiveIntensity:3.2}),'coque-piece'),ms.length);
    ms.forEach((m,i)=>im.setMatrixAt(i,m));im.name='coque:'+o.name;im.castShadow=im.receiveShadow=true;im.frustumCulled=false;grp.add(im);tris+=geo.index.count/3*ms.length;}
  station.add(grp);console.info('Coque',{pieces:[...L.values()].reduce((x,y)=>x+y.length,0),appels:grp.children.length,tris:Math.round(tris)});return grp;}
