// Terrain de l'anneau : maillage en relief texturé (8 matériaux PBR mélangés), eau, herbe et cultures en 3D.
import * as THREE from 'three';
import {FLOOR,FLOOR_W,C,WATER,sample,NS,NY,HALF} from './zones.js';
import {register as lodRegister} from './lod.js';
import {NOEUDS} from './rendu.js';
const AT=NOEUDS?await import('./anneau-tsl.js'):null; // WebGPU: terrain, water and grass shaders in TSL
const WY=Math.round(FLOOR_W-8);   // half-width of the water sheet (rivers, canal, lake)

export const LAYERS=['forrest_ground_01','leafy_grass','aerial_rocks_02','coast_sand_01','farm_soil','concrete_pavers_02','brown_mud_rocks_01','grass_ground','concrete_tiles_02','cobblestone_pavement'];
const NL=LAYERS.length;

function loadImg(url){return new Promise((res,rej)=>{const i=new Image();i.onload=()=>res(i);i.onerror=()=>rej(new Error('texture '+url));i.src=url;});}
export async function loadLayerArray(suffix,srgb,ANISO,onStep){
  const S=1024,n=LAYERS.length,data=new Uint8Array(S*S*4*n);
  const cv=document.createElement('canvas');cv.width=cv.height=S;const cx=cv.getContext('2d',{willReadFrequently:true});
  for(let i=0;i<n;i++){const img=await loadImg(`tex/g/${LAYERS[i]}_${suffix}.jpg`);cx.setTransform(1,0,0,-1,0,S);cx.drawImage(img,0,0,S,S);data.set(cx.getImageData(0,0,S,S).data,i*S*S*4);onStep&&onStep();}
  const t=new THREE.DataArrayTexture(data,S,S,n);
  t.wrapS=t.wrapT=THREE.RepeatWrapping;t.minFilter=THREE.LinearMipmapLinearFilter;t.magFilter=THREE.LinearFilter;t.generateMipmaps=true;t.anisotropy=ANISO;
  if(srgb)t.colorSpace=THREE.SRGBColorSpace;t.needsUpdate=true;return t;
}
function placeholder(rgba){const n=LAYERS.length,d=new Uint8Array(4*n);for(let i=0;i<n;i++)d.set(rgba,i*4);const t=new THREE.DataArrayTexture(d,1,1,n);t.needsUpdate=true;return t;}

const SPLAT_HEAD=`
precision highp sampler2DArray;
uniform sampler2DArray tAlb;uniform sampler2DArray tNor;uniform float uFill;
varying vec4 vW;varying vec4 vW2;varying vec2 vW3;varying vec3 vCrop;varying vec2 vM;
float th(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float thp(vec2 i,float P){i.x=mod(i.x,P);return th(i);}
float tn(vec2 p,float P){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(thp(i,P),thp(i+vec2(1.,0.),P),f.x),mix(thp(i+vec2(0.,1.),P),thp(i+vec2(1.,1.),P),f.x),f.y);}
const float SC[10]=float[10](__SC__);
const float RG[10]=float[10](0.93,0.95,0.8,0.9,0.96,0.72,0.45,0.94,0.68,0.74);
const vec3 TN[10]=vec3[10](vec3(0.84,1.1,0.72),vec3(0.92,1.0,0.84),vec3(1.0),vec3(1.0),vec3(1.0),vec3(1.0),vec3(0.95),vec3(0.86,1.08,0.7),vec3(1.12),vec3(1.0));
`;
const SPLAT=`
float wt[10];wt[0]=vW.x;wt[1]=vW.y;wt[2]=vW.z;wt[3]=vW.w;wt[4]=vW2.x;wt[5]=vW2.y;wt[6]=vW2.z;wt[7]=vW2.w;wt[8]=vW3.x;wt[9]=vW3.y;
vec2 gx=dFdx(vM),gy=dFdy(vM);
float mac=tn(vM/__M1__,__P1__),mac2=tn(vM/__M2__+vec2(0.,5.3),__P2__);
vec3 albAcc=vec3(0.);vec3 norAcc=vec3(0.);float tot=0.;float rAcc=0.;
for(int i=0;i<10;i++){
  float w=wt[i];if(w<0.004)continue;
  float sc=SC[i],sc2=__CC__/floor(__CC__/(sc*3.0)+0.5);vec2 u1=vM/sc;vec2 u2=vM/sc2+vec2(0.37,0.11);
  vec3 a1=textureGrad(tAlb,vec3(u1,float(i)),gx/sc,gy/sc).rgb;
  vec3 a2=textureGrad(tAlb,vec3(u2,float(i)),gx/sc2,gy/sc2).rgb;
  vec3 a=mix(a1,a2,0.2+0.35*mac)*TN[i];
  float hgt=dot(a,vec3(0.3,0.5,0.2));
  float bw=pow(w*(0.3+hgt*1.4),3.0)+1e-6;
  vec3 n=textureGrad(tNor,vec3(u1,float(i)),gx/sc,gy/sc).xyz*2.0-1.0;
  albAcc+=a*bw;norAcc+=n*bw;rAcc+=RG[i]*bw;tot+=bw;
}
vec3 alb=albAcc/tot;vec3 tnrm=normalize(norAcc/tot+vec3(0.,0.,0.001));float trough=rAcc/tot;
alb*=0.88+0.24*mac2;
float wet=1.0-smoothstep(__W1__,__W2__,vCrop.z);alb*=mix(1.0,0.56,wet);trough=mix(trough,0.28,wet*0.85);
if(vCrop.y>0.01){
  int ct=int(vCrop.x+0.5);float cs=__CS__;vec3 det=textureGrad(tAlb,vec3(vM/cs,7.0),gx/cs,gy/cs).rgb;float dl=dot(det,vec3(0.33))*2.3;
  vec3 cc=alb;float pat=1.0;
  if(ct==1)cc=vec3(0.80,0.62,0.30)*dl;
  else if(ct==2){cc=vec3(0.15,0.29,0.09)*dl;pat=smoothstep(0.12,0.3,abs(fract(vM.y/0.9)-0.5));}
  else if(ct==3)cc=vec3(0.88,0.78,0.16)*dl;
  else if(ct==4){vec2 c=floor(vM*3.1);float f=step(0.95,th(c));cc=mix(alb,mix(vec3(0.9,0.78,0.3),vec3(0.78,0.42,0.62),th(c+3.)),f*0.45);}
  alb=mix(alb,cc,vCrop.y*pat);
}
diffuseColor.rgb*=alb;
`;

// tile sizes chosen so that a whole number of tiles fits around the ring (no seam at s = 0)
const fit=m=>C/Math.round(C/m);
const SPLAT_SRC=()=>SPLAT_HEAD.replace('__SC__',[2.6,3.2,7.0,3.4,3.0,2.6,2.4,3.4,2.4,1.8].map(v=>fit(v).toFixed(5)).join(','))+'';
const SPLAT_BODY=()=>SPLAT.replace('__M1__',fit(41).toFixed(4)).replace('__P1__',Math.round(C/41).toFixed(1)).replace('__M2__',fit(13).toFixed(4)).replace('__P2__',Math.round(C/13).toFixed(1)).replace('__CS__',fit(2.2).toFixed(5)).split('__CC__').join(C.toFixed(4)).replace('__W1__',(WATER+0.04).toFixed(3)).replace('__W2__',(WATER+0.75).toFixed(3));
export function buildTerrain({parent,ANISO,fillU,hook}){
  const ds=C/NS;
  const N=NS*NY,H=new Float32Array(N),W8=new Float32Array(N*NL),CR=new Float32Array(N*3),TI=new Float32Array(N*3);
  const data=new Float32Array(N*4);
  const o={w:new Float32Array(NL)};
  for(let i=0;i<NS;i++)for(let j=0;j<NY;j++){
    const k=i*NY+j;sample(i*ds,j-HALF,o);if(hook)hook(i*ds,j-HALF,o);
    H[k]=o.h;W8.set(o.w,k*NL);CR[k*3]=o.crop;CR[k*3+1]=o.cover;CR[k*3+2]=o.h;TI.set(o.tint,k*3);
    const d=(j*NS+i)*4;data[d]=o.h;data[d+1]=o.grass;data[d+2]=o.crop;data[d+3]=o.cover;
  }
  const P=(i,j,out)=>{const ii=((i%NS)+NS)%NS,jj=Math.min(NY-1,Math.max(0,j)),h=H[ii*NY+jj],phi=i*ds/FLOOR,r=FLOOR-h;out[0]=Math.cos(phi)*r;out[1]=jj-HALF;out[2]=Math.sin(phi)*r;return out;};
  const a=[0,0,0],b=[0,0,0],c=[0,0,0],d=[0,0,0];
  // shared splat material
  const U={tAlb:{value:placeholder([128,128,128,255])},tNor:{value:placeholder([128,128,255,255])}};
  const dummy=new THREE.DataTexture(new Uint8Array([255,255,255,255]),1,1);dummy.needsUpdate=true;
  const mat=new THREE.MeshStandardMaterial({map:dummy,normalMap:dummy,vertexColors:true,roughness:1,metalness:0});
  if(NOEUDS)AT.terrainNoeuds(mat,U,fillU,{SC:[2.6,3.2,7.0,3.4,3.0,2.6,2.4,3.4,2.4,1.8].map(fit),M1:fit(41),P1:Math.round(C/41),M2:fit(13),P2:Math.round(C/13),
    CS:fit(2.2),CC:C,W1:WATER+0.04,W2:WATER+0.75});
  else mat.onBeforeCompile=sh=>{
    Object.assign(sh.uniforms,U);sh.uniforms.uFill=fillU;
    sh.vertexShader='attribute vec4 aW;attribute vec4 aW2;attribute vec2 aW3;attribute vec3 aCrop;varying vec4 vW;varying vec4 vW2;varying vec2 vW3;varying vec3 vCrop;varying vec2 vM;\n'
      +sh.vertexShader.replace('#include <uv_vertex>','#include <uv_vertex>\nvW=aW;vW2=aW2;vW3=aW3;vCrop=aCrop;vM=uv;');
    sh.fragmentShader=SPLAT_SRC()+sh.fragmentShader
      .replace('#include <map_fragment>',SPLAT_BODY())
      .replace('#include <normal_fragment_maps>','vec3 mapN=tnrm;normal=normalize(tbn*mapN);')
      .replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\nroughnessFactor=trough;')
      .replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\ntotalEmissiveRadiance+=diffuseColor.rgb*uFill;');
  };
  mat.customProgramCacheKey=()=>'terrain';
  const CH=32,meshes=[],chunks=[];
  for(let ch=0;ch<CH;ch++){
    const i0=Math.floor(ch*NS/CH),i1=Math.floor((ch+1)*NS/CH),nc=i1-i0+1,nv=nc*NY;
    const pos=new Float32Array(nv*3),nor=new Float32Array(nv*3),uv=new Float32Array(nv*2),aw=new Float32Array(nv*4),aw2=new Float32Array(nv*4),aw3=new Float32Array(nv*2),acr=new Float32Array(nv*3),col=new Float32Array(nv*3);
    for(let ci=0;ci<nc;ci++){const i=i0+ci,ii=i%NS;for(let j=0;j<NY;j++){
      const v=ci*NY+j,k=ii*NY+j;P(i,j,a);pos.set(a,v*3);
      P(i+1,j,b);P(i-1,j,c);const ex=[b[0]-c[0],b[1]-c[1],b[2]-c[2]];P(i,j+1,b);P(i,j-1,d);const ey=[b[0]-d[0],b[1]-d[1],b[2]-d[2]];
      let nx=ey[1]*ex[2]-ey[2]*ex[1],ny=ey[2]*ex[0]-ey[0]*ex[2],nz=ey[0]*ex[1]-ey[1]*ex[0];
      const rr=Math.hypot(a[0],a[2]);if(nx*(-a[0]/rr)+nz*(-a[2]/rr)<0){nx=-nx;ny=-ny;nz=-nz;}
      const l=Math.hypot(nx,ny,nz)||1;nor[v*3]=nx/l;nor[v*3+1]=ny/l;nor[v*3+2]=nz/l;
      uv[v*2]=i*ds;uv[v*2+1]=j-HALF;
      for(let q=0;q<4;q++){aw[v*4+q]=W8[k*NL+q];aw2[v*4+q]=W8[k*NL+4+q];}aw3[v*2]=W8[k*NL+8];aw3[v*2+1]=W8[k*NL+9];
      acr.set(CR.subarray(k*3,k*3+3),v*3);col.set(TI.subarray(k*3,k*3+3),v*3);
    }}
    const idx=new Uint32Array((nc-1)*(NY-1)*6);let p=0;
    for(let ci=0;ci<nc-1;ci++)for(let j=0;j<NY-1;j++){const v=ci*NY+j;idx[p++]=v;idx[p++]=v+NY;idx[p++]=v+1;idx[p++]=v+1;idx[p++]=v+NY;idx[p++]=v+NY+1;}
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.BufferAttribute(pos,3));g.setAttribute('normal',new THREE.BufferAttribute(nor,3));g.setAttribute('uv',new THREE.BufferAttribute(uv,2));
    g.setAttribute('aW',new THREE.BufferAttribute(aw,4));g.setAttribute('aW2',new THREE.BufferAttribute(aw2,4));g.setAttribute('aW3',new THREE.BufferAttribute(aw3,2));g.setAttribute('aCrop',new THREE.BufferAttribute(acr,3));g.setAttribute('color',new THREE.BufferAttribute(col,3));
    g.setIndex(new THREE.BufferAttribute(idx,1));g.computeBoundingSphere();
    const m=new THREE.Mesh(g,mat);m.receiveShadow=true;m.castShadow=true;parent.add(m);meshes.push(m);chunks.push({i0,i1,col:g.attributes.color});
    // distant version: every other vertex in both directions, sharing the same vertex buffers
    {const fi=[];for(let ci=0;ci+2<nc;ci+=2)for(let j=0;j+2<NY;j+=2){const v=ci*NY+j;fi.push(v,v+2*NY,v+2,v+2,v+2*NY,v+2*NY+2);}
     const gf=new THREE.BufferGeometry();for(const k in g.attributes)gf.setAttribute(k,g.attributes[k]);gf.setIndex(new THREE.BufferAttribute(new Uint32Array(fi),1));gf.boundingSphere=g.boundingSphere;
     const mf=new THREE.Mesh(gf,mat);mf.receiveShadow=true;mf.castShadow=true;parent.add(mf);
     lodRegister((i0+i1)/2*ds,(i1-i0)/2*ds,650,[m],[mf]);}
  }
  // contact shading baked into the vertex colours (foot of trees, rocks, buildings)
  function darken(points){
    const dirty=new Set();
    for(const q of points){const ic=Math.round(q.s/ds),jc=Math.round(q.y+HALF),ri=Math.ceil(q.r/ds),rj=Math.ceil(q.r);
      for(let di=-ri;di<=ri;di++)for(let dj=-rj;dj<=rj;dj++){const j=jc+dj;if(j<0||j>=NY)continue;const d=Math.hypot(di*ds,dj)/q.r;if(d>=1)continue;
        const f=1-q.k*(1-d)*(1-d);const ii=(((ic+di)%NS)+NS)%NS;
        for(let c2=0;c2<chunks.length;c2++){const ch=chunks[c2];let col=-1;if(ii>=ch.i0&&ii<=ch.i1)col=ii-ch.i0;else if(ii===0&&ch.i1===NS)col=NS-ch.i0;if(col<0)continue;
          const v=(col*NY+j)*3,a=ch.col.array;a[v]*=f;a[v+1]*=f;a[v+2]*=f;dirty.add(ch);}}}
    for(const ch of dirty)ch.col.needsUpdate=true;
  }
  // data texture for the grass shader (h, grass density, crop type, crop cover)
  const dataTex=new THREE.DataTexture(data,NS,NY,THREE.RGBAFormat,THREE.FloatType);
  dataTex.wrapS=THREE.RepeatWrapping;dataTex.wrapT=THREE.ClampToEdgeWrapping;dataTex.minFilter=dataTex.magFilter=THREE.LinearFilter;dataTex.needsUpdate=true;

  // ---------- water ----------
  function waterNormal(seed){const S=512,cv=document.createElement('canvas');cv.width=cv.height=S;const x=cv.getContext('2d'),img=x.createImageData(S,S);
    const waves=[];for(let k=0;k<14;k++){const a=Math.random()*Math.PI*2,f=1+Math.floor(Math.random()*9);waves.push([Math.round(Math.cos(a)*f),Math.round(Math.sin(a)*f)||1,Math.random()*6.28,1/(f*0.8+1)]);}
    const Hf=(u,v)=>{let s=0;for(const w of waves)s+=Math.sin((w[0]*u+w[1]*v)*Math.PI*2/S+w[2])*w[3];return s;};
    for(let j=0;j<S;j++)for(let i=0;i<S;i++){const dx=Hf(i+1,j)-Hf(i-1,j),dy=Hf(i,j+1)-Hf(i,j-1);let nx=-dx*9,ny=-dy*9,nz=1;const l=Math.hypot(nx,ny,nz);const q=(j*S+i)*4;
      img.data[q]=(nx/l*0.5+0.5)*255;img.data[q+1]=(ny/l*0.5+0.5)*255;img.data[q+2]=(nz/l*0.5+0.5)*255;img.data[q+3]=255;}
    x.putImageData(img,0,0);const t=new THREE.CanvasTexture(cv);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=ANISO;return t;}
  const wn1=waterNormal(1),wn2=waterNormal(2);wn1.repeat.set(Math.round(C/3.36),Math.round(2*WY/3.9));wn2.repeat.set(Math.round(C/6.1),Math.round(2*WY/7.2));
  const waterMat=new THREE.MeshPhysicalMaterial({color:0x07242a,roughness:0.06,metalness:0,transparent:true,opacity:0.9,normalMap:wn1,normalScale:new THREE.Vector2(0.28,0.28),
    clearcoat:0.6,clearcoatRoughness:0.03,clearcoatNormalMap:wn2,clearcoatNormalScale:new THREE.Vector2(0.2,0.2),envMapIntensity:1.0,depthWrite:false,side:THREE.DoubleSide});
  const wU={uData:{value:dataTex},uWT:{value:0},tRefl:{value:null},uTexMat:{value:new THREE.Matrix4()},uReflOn:{value:0}};
  // WebGPU: the mirror's render target is made here and reused by index.html (reflRT), so the water's texture never changes
  if(NOEUDS){wU.reflRT=new THREE.RenderTarget(1,1,{type:THREE.HalfFloatType});wU.tRefl.value=wU.reflRT.texture;AT.eauNoeuds(waterMat,wU,{FLOOR,C,NS,NY,HALF,WATER});}
  else waterMat.onBeforeCompile=sh=>{Object.assign(sh.uniforms,wU);
    sh.vertexShader='uniform mat4 uTexMat;varying vec2 vSY;varying vec4 vRC;\n'+sh.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nfloat wphi=atan(position.z,position.x);if(wphi<0.0)wphi+=6.2831853;vSY=vec2(wphi*'+FLOOR.toFixed(1)+',position.y);vRC=uTexMat*(modelMatrix*vec4(position,1.0));');
    sh.fragmentShader='uniform sampler2D uData;uniform sampler2D tRefl;uniform float uWT,uReflOn;varying vec2 vSY;varying vec4 vRC;\n'+sh.fragmentShader.replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
      if(uReflOn>0.01){vec3 Vv=normalize(vViewPosition);float ndv=clamp(dot(normal,Vv),0.0,1.0);float fr=0.02+0.98*pow(1.0-ndv,5.0);
        vec2 ruv=vRC.xy/vRC.w+normal.xy*0.025;vec3 rc=texture2D(tRefl,clamp(ruv,0.001,0.999)).rgb;totalEmissiveRadiance+=rc*mix(0.35,1.0,fr)*uReflOn*1.15;}`).replace('#include <color_fragment>',`#include <color_fragment>
      float hb=texture2D(uData,vec2(vSY.x/${C.toFixed(4)}+${(0.5/NS).toFixed(7)},(vSY.y+${HALF}.5)/${NY}.0)).x;
      float dep=${WATER.toFixed(2)}-hb;float shd=smoothstep(0.0,1.7,dep);
      diffuseColor.rgb=mix(vec3(0.045,0.055,0.03),vec3(0.006,0.02,0.024),shd);
      diffuseColor.a*=mix(0.18,0.94,smoothstep(0.0,0.95,dep));
      float foam=(1.0-smoothstep(0.0,0.06,dep))*(0.6+0.4*sin(vSY.x*1.3+vSY.y*1.1+uWT*1.1));
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.5,0.53,0.5),foam*0.12);`);};
  waterMat.customProgramCacheKey=()=>'water';
  const water=new THREE.Mesh(new THREE.LatheGeometry([new THREE.Vector2(FLOOR-WATER,WY),new THREE.Vector2(FLOOR-WATER,-WY)],Math.round(C/4)),waterMat);
  water.receiveShadow=true;water.renderOrder=1;parent.add(water);

  // ---------- grass & crops (GPU, around the player) ----------
  const PATCH=56,NB=230000;
  const bl=new THREE.InstancedBufferGeometry();
  const bp=[],bi=[];const segs=4;for(let k=0;k<=segs;k++){const t=k/segs,w=(1-t*0.92)*0.5;bp.push(-w,t,0,w,t,0);}for(let k=0;k<segs;k++){const a0=k*2;bi.push(a0,a0+1,a0+2,a0+1,a0+3,a0+2);}
  bl.setAttribute('position',new THREE.Float32BufferAttribute(bp,3));bl.setIndex(bi);
  // normals are computed in the vertex shader; the attribute only keeps three r171+ from switching to flat shading (no normal attribute)
  bl.setAttribute('normal',new THREE.Float32BufferAttribute(new Float32Array(bp.length),3));
  const off=new Float32Array(NB*2),rn=new Float32Array(NB*4);
  for(let i=0;i<NB;i++){off[i*2]=Math.random()*PATCH;off[i*2+1]=Math.random()*PATCH;rn[i*4]=Math.random();rn[i*4+1]=Math.random();rn[i*4+2]=Math.random();rn[i*4+3]=Math.random();}
  bl.setAttribute('aOff',new THREE.InstancedBufferAttribute(off,2));bl.setAttribute('aRnd',new THREE.InstancedBufferAttribute(rn,4));bl.instanceCount=NB;
  const GU={uData:{value:dataTex},uCenter:{value:new THREE.Vector2()},uTime:{value:0},uC:{value:C},uFloor:{value:FLOOR},uP:{value:PATCH},uNS:{value:NS}};
  const gm=new THREE.MeshStandardMaterial({color:0xffffff,roughness:0.82,side:THREE.DoubleSide});
  if(NOEUDS)AT.herbeNoeuds(gm,GU,{HALF,NY,eauHerbe:WATER+0.25,eauJonc:WATER-0.45});
  else gm.onBeforeCompile=sh=>{
    Object.assign(sh.uniforms,GU);
    sh.vertexShader=`uniform sampler2D uData;uniform vec2 uCenter;uniform float uTime,uC,uFloor,uP,uNS;attribute vec2 aOff;attribute vec4 aRnd;varying vec3 vGCol;varying float vGt;\n`+sh.vertexShader
      .replace('#include <beginnormal_vertex>',`
        float gS=aOff.x+uP*floor((uCenter.x-aOff.x)/uP+0.5);float gY=aOff.y+uP*floor((uCenter.y-aOff.y)/uP+0.5);
        vec4 dat=textureLod(uData,vec2((gS/uC*uNS)/uNS+0.5/uNS,(gY+${HALF}.0+0.5)/${NY}.0),0.0);
        float gh=dat.x,dens=dat.y,ct=dat.z,cov=dat.w;
        float dist=length(vec2(gS,gY)-uCenter);float fade=1.0-smoothstep(uP*0.32,uP*0.5,dist);
        float ht=0.0,wd=0.07,keep=dens;vec3 cB=vec3(0.07,0.14,0.035),cT=vec3(0.42,0.56,0.2);
        if(ct>0.5&&ct<1.5){keep=cov;ht=0.95;wd=0.018;cB=vec3(0.36,0.30,0.12);cT=vec3(0.95,0.80,0.44);}
        else if(ct>1.5&&ct<2.5){keep=cov*step(0.42,abs(fract(gY/0.9)-0.5)*2.0);ht=0.34;wd=0.13;cB=vec3(0.05,0.14,0.04);cT=vec3(0.22,0.42,0.14);}
        else if(ct>2.5&&ct<3.5){keep=cov;ht=1.05;wd=0.03;cB=vec3(0.12,0.24,0.06);cT=vec3(0.98,0.85,0.12);}
        else if(ct>4.5&&ct<5.5){keep=cov;ht=1.75;wd=0.03;cB=vec3(0.14,0.19,0.07);cT=vec3(0.56,0.53,0.32);}
        else{ht=0.2+0.22*aRnd.y;if(ct>3.5&&aRnd.x>0.92){cT=mix(vec3(0.98,0.9,0.4),vec3(0.9,0.45,0.75),aRnd.z);ht+=0.12;}}
        float alive=step(aRnd.w,keep*fade)*step((ct>4.5&&ct<5.5)?${(WATER-0.45).toFixed(2)}:${(WATER+0.25).toFixed(2)},gh);
        ht*=(0.72+0.56*aRnd.y)*alive;
        float phi=gS/uFloor;vec3 radial=vec3(cos(phi),0.,sin(phi));vec3 Uu=-radial;vec3 Tt=vec3(-sin(phi),0.,cos(phi));vec3 Aa=vec3(0.,1.,0.);
        float ang=aRnd.x*6.2831;vec3 side=Tt*cos(ang)+Aa*sin(ang);vec3 face=normalize(cross(side,Uu));
        float t=position.y;
        vec2 wind=vec2(sin(uTime*1.7+gS*0.33+gY*0.21),cos(uTime*1.3+gS*0.19-gY*0.27))*0.16+(aRnd.zw-0.5)*0.35;
        vec3 gpos=radial*(uFloor-gh)+Aa*gY+side*position.x*wd+Uu*(t*ht)+(Tt*wind.x+Aa*wind.y)*t*t*ht;
        vec3 objectNormal=normalize(Uu*0.92+face*0.2);
        vGCol=mix(cB,cT,smoothstep(0.0,0.9,t))*(0.78+0.44*aRnd.z);vGt=t;`)
      .replace('#include <begin_vertex>','vec3 transformed=gpos;');
    sh.fragmentShader='varying vec3 vGCol;varying float vGt;\n'+sh.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\ndiffuseColor.rgb*=vGCol;');
  };
  gm.customProgramCacheKey=()=>'grass';
  const grass=new THREE.Mesh(bl,gm);grass.userData.noAO=true;grass.frustumCulled=false;grass.receiveShadow=true;grass.visible=false;parent.add(grass);

  let wt=0;
  function update(dt,t,player){
    wt+=dt;wn1.offset.set(wt*0.05,wt*0.012);wn2.offset.set(-wt*0.03,wt*0.02);wU.uWT.value=wt;
    GU.uTime.value=t;
    if(player){GU.uCenter.value.set(player.s,player.y);grass.visible=player.alt<26;}else grass.visible=false;
  }
  async function loadTextures(ANISO,onStep){
    // WebGPU: loaded into the placeholder texture itself (its texture nodes, and their .sample() clones, keep pointing at it)
    const put=(u,t)=>{if(NOEUDS){u.value.copy(t);u.value.needsUpdate=true;}else u.value=t;};
    put(U.tAlb,await loadLayerArray('diff',true,ANISO,onStep));
    put(U.tNor,await loadLayerArray('nor_gl',false,ANISO,onStep));
  }
  return {meshes,water,grass,update,loadTextures,dataTex,darken,waterU:wU,waterMat};
}
