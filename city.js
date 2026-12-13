// Ville : plan des immeubles (volumes en socle, tour, attique, aile), façades détaillées
// (pièces visibles derrière les vitres, balcons, bandeaux, ailettes, acrotères, stores),
// sols urbains et mobilier.
import * as THREE from 'three';
import { chunkify } from './lod.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {canalStairs} from './canal.js';
import {C,SEC,zoneW,heightAt,riverY,riverHalf,towerD,cityPark,sm,wrapS,NS,NY,HALF,TER_C,vil,spokeS} from './zones.js';
const CYM=TER_C-20;                       // the city's blocks stop short of the wall terraces

function rng(seed){let a=seed|0;return()=>{a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
export const CT0=55,CT1=2*SEC-55;

// ---------- plan ----------
export function planCity(){
  const r=rng(9071),blds=[];
  const bands=[];for(let y0=7;y0+13.5<=CYM;y0+=21)bands.push([-y0-13.5,-y0],[y0,y0+13.5]);
  for(const [ya,yb] of bands){let s=CT0+50+r()*10;
    while(s<CT1-60){
      const w=16+r()*16,d=(yb-ya)-1-r()*1.5,yc=(ya+yb)/2,y0=yc-d/2,y1=yc+d/2;let ok=true;
      for(let k=0;k<=6;k++){const ss=s+w*k/6,z=zoneW(ss);if(z.c<0.97){ok=false;break;}const yr=riverY(ss),hw=riverHalf(z,ss);if(yr+hw+4>y0&&yr-hw-4<y1){ok=false;break;}}
      if(ok&&(towerD(s+w/2,yc)<30||cityPark(s+w/2,yc)>0.62))ok=false;
      if(!ok){s+=4;continue;}
      // Ville (spoke 1): towers and tall blocks; Village (spoke 2): town houses and low houses under tiled roofs
      const vv=vil(s+w/2),village=r()<vv,central=Math.abs(yc)<50,q=r(),seed=r()*100,bay=1.7+r()*1.3,pieces=[],pal=Math.floor(r()*8),facesAvenue=Math.abs(yb)<21||Math.abs(ya)<21;
      let type=village?(q<0.12?'block':q<0.68?'row':'low'):(central&&q<0.36?'tower':q<0.7?'block':q<0.88?'row':'low');
      // terraced town houses: narrow plots, each with its own style, colour, height and roof
      if(type==='row'){let ss=s;const end=s+w;while(ss<end-3.5){const hw0=Math.min(end-ss,5.5+r()*4.5);const st2=[1,1,1,4,4,5,6][Math.floor(r()*7)],nf2=3+Math.floor(r()*3),fl2=st2===6?3.6:3.2;
          const pc=[{s0:ss,w:hw0,y0,y1,base:0,top:nf2*fl2,st:st2,fl:fl2,bay:1.4+r()*0.7,seed:r()*100,tint:r(),pal:Math.floor(r()*8)}];
          blds.push({s0:ss,s1:ss+hw0,y0,y1,yc,pieces:pc,facesAvenue,roof:r()<(village?0.95:0.7)?(st2>=5?'slate':'clay'):null,ridgeY:true,shut:(st2===1||st2===6)&&r()<0.6,shutC:Math.floor(r()*6)});ss+=hw0;}
        s+=w+5+r()*5;continue;}
      const st=type==='tower'?[0,0,2,3,5][Math.floor(r()*5)]:type==='low'?[1,1,4,5,6][Math.floor(r()*5)]:[1,1,2,3,4,4,5,6,6][Math.floor(r()*9)];
      const fl=st===0?3.8:st===6?3.6:3.3,tint=r();
      const P=(s0,w0,a0,a1,base,top,sty,flr)=>pieces.push({s0,w:w0,y0:a0,y1:a1,base,top,st:sty,fl:flr,bay,seed,tint,pal});
      if(type==='tower'){
        const H=36+r()*44,podSt=r()<0.5?1:3;P(s,w,y0,y1,0,7.6,podSt,3.8);
        const cut=H>42?H-7.6:H;P(s+3,w-6,y0+2.2,y1-2.2,7.6,cut,st,fl);if(cut<H)P(s+5,w-10,y0+4,y1-4,cut,H,st,fl);
      }else if(type==='block'){
        const nf=village?2+Math.floor(r()*3):3+Math.floor(r()*8),top=nf*fl;
        if(w>26&&r()<0.45){const sp=s+w*0.58,dw=d*0.55,wy0=yc<0?y0:y1-dw,wy1=yc<0?y0+dw:y1;
          P(s,sp-s,y0,y1,0,top,st,fl);P(sp,s+w-sp,wy0,wy1,0,Math.max(2,nf-2)*fl,st,fl);}
        else if(r()<0.5){P(s,w,y0,y1,0,top-fl,st,fl);P(s+2,w-4,y0+2,y1-2,top-fl,top,st===0?2:st,fl);}
        else P(s,w,y0,y1,0,top,st,fl);
      }else{const nf=2+Math.floor(r()*2);P(s,w,y0,y1,0,nf*fl,st,fl);}
      const single=pieces.length===1,pitch=(type==='low'||(type==='block'&&single&&r()<(village?0.9:0.35)))&&st!==0&&st!==2&&st!==3;
      blds.push({s0:s,s1:s+w,y0,y1,yc,pieces,facesAvenue,roof:pitch?(st>=5?'slate':'clay'):null,ridgeY:false,shut:(st===1||st===6)&&r()<0.5,shutC:Math.floor(r()*6)});
      s+=w+5+r()*5;
    }}
  // distance from every ground cell to the nearest building footprint
  const ds=C/NS,dist=new Float32Array(NS*NY).fill(99);
  for(const b of blds)for(const p of b.pieces){if(p.base>0)continue;const s0=p.s0,s1=p.s0+p.w;
    for(let i=Math.floor((s0-4)/ds);i<=Math.ceil((s1+4)/ds);i++){const s=i*ds,ii=((i%NS)+NS)%NS;
      for(let j=Math.max(0,Math.floor(p.y0-4)+HALF);j<=Math.min(NY-1,Math.ceil(p.y1+4)+HALF);j++){const y=j-HALF;
        const dx=Math.max(s0-s,0,s-s1),dy=Math.max(p.y0-y,0,y-p.y1),dd=Math.hypot(dx,dy),k=ii*NY+j;if(dd<dist[k])dist[k]=dd;}}}
  return {blds,dist,NS,NY,ds};
}

// ground hook used while the terrain is sampled: sidewalks, avenue, cobbled streets, contact shade
export function cityGround(s,y,o,plan){
  const zc=o.z.c;if(zc<0.05)return;
  const i=Math.round(wrapS(s)/plan.ds)%plan.NS,j=Math.round(y+HALF);if(j<0||j>=plan.NY)return;
  const d=plan.dist[i*plan.NY+j],w=o.w,pave=w[5];
  if(pave>0.001){
    const side=1-sm(2.4,3.2,d),avenue=(1-sm(6.0,6.8,Math.abs(y)))*(1-side),plaza=1-sm(13,16,o.dt);
    let tiles=pave*side*(1-plaza),cob=pave*(1-side)*(1-avenue)+pave*plaza*(1-side);cob=Math.min(cob,pave-tiles);
    w[5]=Math.max(0,pave-tiles-cob);w[8]+=tiles;w[9]+=cob;
  }
  if(d<3){const ao=0.55+0.45*sm(0,3,d);o.tint=o.tint.map(v=>v*ao);o.grass*=sm(0.6,2.6,d);}
  let t=0;for(let k=0;k<w.length;k++)t+=w[k];if(t>0)for(let k=0;k<w.length;k++)w[k]/=t;
}

// ---------- facade shader with interior mapping ----------
const ROOM=`
float bh(vec2 p){return fract(sin(dot(p,vec2(41.3,289.1)))*13758.5453);}
float bvn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(bh(i),bh(i+vec2(1.0,0.0)),f.x),mix(bh(i+vec2(0.0,1.0)),bh(i+vec2(1.0,1.0)),f.x),f.y);}
float bfbm(vec2 p){return 0.5*bvn(p)+0.25*bvn(p*2.07+3.1)+0.125*bvn(p*4.13+7.7);}
vec3 roomCol(vec2 cf,vec2 ci,float W,float Hh,vec3 d,float seed,out float lit,bool gfl){
  float D=gfl?6.5:4.3;vec3 o=vec3(cf.x*W,cf.y*Hh,0.0);d.z=max(d.z,0.05);
  float tx=d.x>0.0?(W-o.x)/max(d.x,1e-4):o.x/max(-d.x,1e-4);
  float ty=d.y>0.0?(Hh-o.y)/max(d.y,1e-4):o.y/max(-d.y,1e-4);
  float tz=D/d.z;float t=min(min(tx,ty),tz);vec3 h=o+d*t;
  vec2 rc=ci+vec2(seed,seed*0.37);float r=bh(rc),r2=bh(rc+7.13),r3=bh(rc+3.7);
  vec3 wallc=mix(vec3(0.7,0.66,0.58),vec3(0.5,0.55,0.6),r2);if(r3>0.8)wallc=mix(wallc,vec3(0.74,0.56,0.43),0.6);
  vec3 c;
  if(t==tz){c=wallc;float fx=h.x/W;
    if(h.y<0.85&&fx>0.1&&fx<0.1+0.75*r)c*=0.38;
    if(h.y>1.3&&h.y<2.0&&abs(fx-0.5)<0.16&&r>0.55)c=mix(c,vec3(0.22,0.28,0.36),0.75);
    if(gfl){c=mix(c,vec3(0.92,0.9,0.84),0.35);if(h.y<1.1&&fract(fx*3.0)<0.8)c=mix(c,vec3(0.55,0.35,0.25)*(0.6+0.8*r3),0.7);}}
  else if(t==ty)c=d.y<0.0?vec3(0.4,0.29,0.2)*(0.8+0.25*fract(h.z*0.9+h.x*0.2)):vec3(0.94,0.93,0.9);
  else c=wallc*0.8;
  c*=mix(1.0,0.5,clamp(t/D,0.0,1.0)*0.8);
  if(r2>0.72&&!gfl){float cv=1.0-smoothstep(0.16,0.3,min(cf.x,1.0-cf.x));c=mix(c,vec3(0.86,0.83,0.77),cv*0.9);}
  if(t==ty&&d.y>0.0)c+=vec3(1.0,0.86,0.62)*0.6*(1.0-smoothstep(0.0,0.35,length(h.xz-vec2(W*0.5,D*0.45))/W));
  lit=step(0.42,r);return c;
}`;
function facadeMaterial(U,fillU){
  const m=new THREE.MeshStandardMaterial({color:0xffffff,roughness:0.8,metalness:0});
  m.onBeforeCompile=sh=>{Object.assign(sh.uniforms,U);sh.uniforms.uFill=fillU;
    sh.vertexShader='attribute vec4 aSty;attribute vec4 aSty2;varying vec4 vSty;varying vec4 vSty2;varying vec2 vFac;varying float vRoof;varying vec3 vRw;varying vec3 vUw;varying vec3 vNw;varying vec3 vView;\n'
      +sh.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
        vSty=aSty;vSty2=aSty2;mat3 im3=mat3(instanceMatrix);
        vec3 isc=vec3(length(im3[0]),length(im3[1]),length(im3[2]));
        vRoof=step(0.5,abs(normal.y));
        vec3 rr=vRoof>0.5?vec3(1.0,0.0,0.0):vec3(normal.z,0.0,-normal.x);
        float fu=dot(position*isc,rr)+0.5*dot(isc,abs(rr));
        vFac=vec2(fu+aSty.y*17.0,position.y*isc.y+aSty2.x);
        mat3 mm=mat3(modelMatrix)*im3;vRw=normalize(mm*rr);vUw=normalize(mm*vec3(0.0,1.0,0.0));vNw=normalize(mm*normal);
        vView=(modelMatrix*instanceMatrix*vec4(position,1.0)).xyz-cameraPosition;`);
    sh.fragmentShader='uniform float uNight;uniform float uFill;uniform sampler2D tWall;uniform sampler2DArray tFac;varying vec4 vSty;varying vec4 vSty2;varying vec2 vFac;varying float vRoof;varying vec3 vRw;varying vec3 vUw;varying vec3 vNw;varying vec3 vView;\n'+ROOM+'\n'+sh.fragmentShader
      .replace('#include <map_fragment>',`
        float fl=vSty.z,bay=vSty.w;int st=int(vSty.x+0.5);
        vec2 cl=vec2(vFac.x/bay,vFac.y/fl);vec2 cf=fract(cl);vec2 ci=floor(cl);bool gfl=ci.y<0.5;
        vec4 wr=st==0?vec4(0.03,0.05,0.97,0.97):(st==1||st==4)?vec4(0.22,0.22,0.78,0.84):st==2?vec4(0.0,0.32,1.0,0.88):st==5?vec4(0.2,0.2,0.8,0.86):st==6?vec4(0.27,0.08,0.73,0.86):vec4(0.12,0.12,0.88,0.9);
        if(gfl)wr=st==6?vec4(0.12,0.04,0.88,0.9):vec4(0.05,0.18,0.95,0.92);
        vec2 fw=fwidth(cl)*0.9+1e-4;
        float inW=smoothstep(wr.x-fw.x,wr.x+fw.x,cf.x)*(1.-smoothstep(wr.z-fw.x,wr.z+fw.x,cf.x))*smoothstep(wr.y-fw.y,wr.y+fw.y,cf.y)*(1.-smoothstep(wr.w-fw.y,wr.w+fw.y,cf.y));
        if(st==2&&!gfl)inW*=smoothstep(0.02,0.05,fract(vFac.x/1.3));
        // window frames and glazing bars
        float frm=0.0;
        if(st!=0&&st!=2){float ex=min(cf.x-wr.x,wr.z-cf.x)*bay,ey=min(cf.y-wr.y,wr.w-cf.y)*fl;frm=inW*(1.0-smoothstep(0.05,0.08,min(ex,ey)));
          if(!gfl&&(st==1||st==4||st==6))frm=max(frm,inW*(1.0-smoothstep(0.02,0.04,abs(cf.x-0.5)*bay)));
          if(!gfl&&st==6)frm=max(frm,inW*(1.0-smoothstep(0.015,0.03,abs(cf.y-0.62)*fl)));
          if(!gfl&&st==5)frm=max(frm,inW*(1.0-smoothstep(0.02,0.035,abs(cf.y-0.7)*fl)));}
        float gls=max(inW-frm,0.0);
        // wall material from the photo texture array
        float tsz=3.0;float L=6.0;vec3 tint=vec3(1.0);int pal=int(vSty2.w+0.5);
        vec3 PAL[8]=vec3[8](vec3(1.02,0.96,0.86),vec3(1.0,0.84,0.6),vec3(1.0,0.8,0.74),vec3(0.9,0.91,0.9),vec3(0.82,0.88,0.77),vec3(0.8,0.88,0.95),vec3(1.06,1.05,1.03),vec3(0.95,0.62,0.46));
        if(st==1){L=fract(vSty.y*3.7)<0.5?2.0:3.0;tsz=3.8;tint=PAL[pal]*(L>2.5?1.12:1.08);}
        else if(st==2){L=6.0;tsz=3.0;tint=vec3(1.32,1.3,1.26);}
        else if(st==3){L=7.0;tsz=2.8;tint=mix(vec3(1.05),vec3(1.5,1.12,0.85),vSty2.y);}
        else if(st==4){L=vSty2.y<0.55?0.0:1.0;tsz=2.4;tint=vec3(0.95+0.15*vSty2.y);}
        else if(st==5){L=4.0;tsz=2.2;tint=vSty2.y>0.62?vec3(0.78,0.76,0.74):vec3(1.0);}
        else if(st==6){L=gfl?8.0:5.0;tsz=gfl?2.6:3.6;tint=gfl?vec3(1.05,1.0,0.92):vec3(1.55,1.47,1.32);}
        vec3 tx=texture(tFac,vec3((vFac+vec2(vSty.y*7.3,0.0))/tsz,L)).rgb;
        float gH=dot(tx,vec3(0.333))*(st==1?0.012:st==4||st==6?0.04:0.025);
        vec3 wt=texture2D(tWall,vFac/6.0).rgb;float wl=mix(1.0,dot(wt,vec3(0.33))*1.7,0.35);
        vec3 wallC=st==0?vec3(0.16,0.18,0.2)*wl:tx*tint;
        if(st==4&&cf.y>0.86&&cf.y<0.93&&cf.x>0.17&&cf.x<0.83&&!gfl)wallC=vec3(0.7,0.68,0.62);
        if(st==6&&!gfl&&cf.y<0.08)wallC*=1.08;
        // weathering: streaks below windows and below the roof edge, patchy stains, rising grime
        {float colN=bh(vec2(floor(vFac.x*3.0),vSty.y));
         float under=(st!=0&&st!=2&&!gfl)?step(wr.x+0.02,cf.x)*step(cf.x,wr.z-0.02)*step(cf.y,wr.y)*(1.0-smoothstep(0.0,1.4,(wr.y-cf.y)*fl)):0.0;
         float roofS=(1.0-smoothstep(0.0,3.2,vSty2.z-vFac.y))*(0.35+0.65*bh(vec2(floor(vFac.x*2.3),vSty.y+1.0)));
         float patchy=bfbm(vFac*vec2(0.09,0.06)+vSty.y);float dirt=bfbm(vec2(vFac.x*1.7,vFac.y*0.12)+vSty.y*3.0);
         float rise=1.0-smoothstep(0.25,1.6+0.8*dirt,vFac.y);
         float k=1.0-0.2*under*(0.5+0.5*colN)-0.24*roofS*smoothstep(0.3,0.7,dirt+0.3);
         wallC*=k*(0.86+0.26*patchy);wallC=mix(wallC,wallC*vec3(0.7,0.74,0.62),rise*0.55);}
        if(vFac.y<0.55){wallC=vec3(0.3,0.3,0.29)*wl;inW=0.0;gls=0.0;frm=0.0;}
        wallC*=0.7+0.3*smoothstep(0.0,1.8,vFac.y);
        vec3 Vd=normalize(vView);float ndv=clamp(-dot(Vd,vNw),0.0,1.0);
        vec3 room=vec3(0.0);float lit=0.0;
        if(gls>0.01&&vRoof<0.5){vec3 dts=vec3(dot(Vd,vRw),dot(Vd,vUw),-dot(Vd,vNw));room=roomCol(cf,ci,bay,fl,dts,vSty.y,lit,gfl);}
        vec3 frC=(st==4||st==5||st==3)?vec3(0.12,0.12,0.13):st==0?vec3(0.2):vec3(0.86,0.85,0.81);
        vec3 col=mix(wallC,vec3(0.02,0.03,0.035),gls);col=mix(col,frC,frm);
        if(vRoof>0.5){col=vec3(0.4,0.4,0.39)*wl;inW=0.0;gls=0.0;frm=0.0;gH=0.0;}
        diffuseColor.rgb*=col;float wG=gls;inW=gls;float fres=pow(1.0-ndv,4.0);
        vec3 roomE=room*inW*(1.0-fres)*(gfl?1.5:1.0);`)
      .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
        {float bk=(1.0-wG)*(1.0-frm);vec3 dpx=dFdx(-vViewPosition),dpy=dFdy(-vViewPosition);float hx=dFdx(gH)*bk,hy=dFdy(gH)*bk;
         vec3 r1=cross(dpy,normal),r2=cross(normal,dpx);float det=dot(dpx,r1);vec3 grd=sign(det)*(hx*r1+hy*r2);normal=normalize(abs(det)*normal-grd);}`)
      .replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\nroughnessFactor=mix(0.85,0.05+0.16*bvn(vFac*1.3),wG);')
      .replace('#include <metalnessmap_fragment>','#include <metalnessmap_fragment>\nmetalnessFactor=mix(0.0,0.15,wG);')
      .replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\ntotalEmissiveRadiance+=roomE*(0.1+uNight*(lit*1.6-0.08))+diffuseColor.rgb*uFill;');};
  m.customProgramCacheKey=()=>'facade';return m;
}

// ---------- build ----------
export function buildCity({root,plan,mtx,addFill,flora,free,addCirc,addRect,canvasTex,T,fillU,rnd}){
  const FAC=['red_brick_03','brick_wall_001','white_stucco','painted_plaster_wall','hinoki_planks','large_sandstone_blocks','concrete_wall_008','rectangular_facade_tiles','white_sandstone_blocks_02'];
  const ph=new THREE.DataArrayTexture(new Uint8Array(4*FAC.length).fill(170),1,1,FAC.length);ph.needsUpdate=true;
  const U={uNight:{value:0},tWall:{value:T('tex/g/grey_plaster_02_diff.jpg',true)},tFac:{value:ph}};
  async function loadTextures(ANISO,onStep){const S=512,data=new Uint8Array(S*S*4*FAC.length),cv=document.createElement('canvas');cv.width=cv.height=S;const cx=cv.getContext('2d',{willReadFrequently:true});
    for(let i=0;i<FAC.length;i++){const img=await new Promise((res,rej)=>{const im=new Image();im.onload=()=>res(im);im.onerror=()=>rej(new Error('texture '+FAC[i]));im.src='tex/f/'+FAC[i]+'.jpg';});
      cx.setTransform(1,0,0,-1,0,S);cx.drawImage(img,0,0,S,S);data.set(cx.getImageData(0,0,S,S).data,i*S*S*4);onStep&&onStep();}
    const t=new THREE.DataArrayTexture(data,S,S,FAC.length);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.minFilter=THREE.LinearMipmapLinearFilter;t.magFilter=THREE.LinearFilter;t.generateMipmaps=true;t.anisotropy=ANISO;t.colorSpace=THREE.SRGBColorSpace;t.needsUpdate=true;U.tFac.value=t;}
  const pieces=[];for(const b of plan.blds)for(const p of b.pieces)pieces.push(p);
  const box=new THREE.BoxGeometry(1,1,1).translate(0,0.5,0);
  const facMat=facadeMaterial(U,fillU);
  // facade boxes (also used for the terrace housing on the walls)
  function facadeMesh(list,parent=root){
    const g=box.clone(),a=new Float32Array(list.length*4),a2=new Float32Array(list.length*4);
    list.forEach((p,i)=>{a.set([p.st,p.seed,p.fl,p.bay],i*4);a2.set([p.base,p.tint,p.top,p.pal||0],i*4);});
    g.setAttribute('aSty',new THREE.InstancedBufferAttribute(a,4));g.setAttribute('aSty2',new THREE.InstancedBufferAttribute(a2,4));
    const im=new THREE.InstancedMesh(g,facMat,list.length);
    list.forEach((p,i)=>im.setMatrixAt(i,mtx(p.s0+p.w/2,(p.y0+p.y1)/2,p.base,p.w,p.top-p.base,p.y1-p.y0)));
    im.castShadow=im.receiveShadow=true;im.computeBoundingSphere();parent.add(im);return im;}
  facadeMesh(pieces);
  // detail boxes, grouped by material
  const lists={slab:[],rail:[],post:[],sill:[],band:[],fin:[],parapet:[],awning:[],valance:[],sign:[],garden:[],solar:[],tech:[],shutter:[],fbox:[],bloom:[],chimney:[]};const signColors=[],shutColors=[],bloomColors=[];
  const shutPal=[0x2f4f3a,0x4b6377,0xeeeee8,0x5a4030,0x6b2b33,0x8a9a7a].map(c=>new THREE.Color(c));
  const bloomPal=[0xd9354a,0xf06aa0,0xf4f1ea,0xf2c230,0x8a5ad8,0xe8743a].map(c=>new THREE.Color(c));
  const roofs={clay:[],slate:[]},gables=[],gableC=[],tanks=[],pergolas=[];
  const PALC=[[1.02,0.96,0.86],[1,0.84,0.6],[1,0.8,0.74],[0.9,0.91,0.9],[0.82,0.88,0.77],[0.8,0.88,0.95],[1.06,1.05,1.03],[0.95,0.62,0.46]];
  const sigPal=[0xd9483b,0x2f7fbf,0xe6b43c,0x3f9e6a,0xf2f2ee].map(c=>new THREE.Color(c));
  const awnColors=[];const awnPal=[0xe9e4d8,0x2f4a63,0xa4472f,0x3d5e3a,0xd7b04a,0x6b2b3a].map(c=>new THREE.Color(c));
  const push=(L,s,y,lift,sx,sy,sz)=>L.push(mtx(s,y,lift,sx,sy,sz).clone());
  // faces of a piece: dir (+1/-1), axis ('y' faces run along s, 's' faces run along y)
  // window column centres along a face, matching the facade shader (u measured from the face start)
  function winU(f,p){const L=[];const len=f.len,off=p.seed*17,flip=(f.ax==='y'&&f.dir>0)||(f.ax==='s'&&f.dir<0);
    for(let n=Math.floor(off/p.bay)-1;;n++){const fu=(n+0.5)*p.bay-off;if(fu>len-0.3)break;if(fu<0.3)continue;L.push(flip?len-fu:fu);}return L;}
  function faces(p){return [{ax:'y',dir:1,at:p.y1,c:p.s0+p.w/2,len:p.w},{ax:'y',dir:-1,at:p.y0,c:p.s0+p.w/2,len:p.w},{ax:'s',dir:1,at:p.s0+p.w,c:(p.y0+p.y1)/2,len:p.y1-p.y0},{ax:'s',dir:-1,at:p.s0,c:(p.y0+p.y1)/2,len:p.y1-p.y0}];}
  // place a box on a face: u = position along the face (from its start), out = distance from the wall to the box centre
  function onFace(L,f,u,width,depth,lift,height,out){
    if(f.ax==='y'){const s=f.c-f.len/2+u;push(L,s,f.at+f.dir*out,lift,width,height,depth);}
    else{const y=f.c-f.len/2+u;push(L,f.at+f.dir*out,y,lift,depth,height,width);}
  }
  for(const b of plan.blds){
    const top=b.pieces.reduce((a,p)=>p.top>a.top?p:a,b.pieces[0]);
    for(const p of b.pieces){
      const nf=Math.round((p.top-p.base)/p.fl),F=faces(p);
      // parapet
      if(!(b.roof&&p===top))for(const f of F)onFace(lists.parapet,f,f.len/2,f.len+0.3,0.25,p.top,1.0,-0.12);
      else for(const f of F)onFace(lists.band,f,f.len/2,f.len+0.5,0.4,p.top-0.22,0.22,0.12);
      if(p.st===2)for(let k=1;k<=nf;k++)for(const f of F)onFace(lists.band,f,f.len/2,f.len+0.9,0.45,p.base+k*p.fl-0.16,0.28,0.2);
      if(p.st===0)for(const f of F)for(let u=p.bay;u<f.len-0.3;u+=p.bay)onFace(lists.fin,f,u,0.14,0.6,p.base,p.top-p.base,0.3);
      if(p.st===1||p.st===3||p.st===4){
        for(const f of F){const wu=winU(f,p);
          // sills under every window (from the first floor up)
          if(p.st!==3)for(let k=(p.base>0?0:1);k<nf;k++)for(const u of wu)onFace(lists.sill,f,u,p.bay*0.64,0.22,p.base+k*p.fl+p.fl*0.2-0.06,0.07,0.08);
          // folding shutters beside the windows, window boxes full of flowers
          const ww=(p.st===6?0.46:0.56)*p.bay,wy0=p.st===6?0.08:0.22,wy1=p.st===6?0.86:0.84;
          for(let k=(p.base>0?0:1);k<nf;k++)for(const u of wu){const lift=p.base+k*p.fl;
            if(b.shut)for(const e of[-1,1]){onFace(lists.shutter,f,u+e*(ww*0.75+0.03),ww*0.5,0.05,lift+wy0*p.fl,(wy1-wy0)*p.fl,0.06);shutColors.push(shutPal[b.shutC]);}
            if(p.st!==5&&rnd()<0.14){onFace(lists.fbox,f,u,ww*0.95,0.24,lift+wy0*p.fl-0.02,0.2,0.16);onFace(lists.bloom,f,u,ww*0.9,0.26,lift+wy0*p.fl+0.16,0.22,0.17);bloomColors.push(bloomPal[Math.floor(rnd()*bloomPal.length)]);}}
          // balconies in front of pairs of windows, stacked floor after floor
          if(f.ax!=='y'||p.base>10)continue;const cols=[];for(let i=0;i+1<wu.length;i+=2)if(rnd()<0.6)cols.push((wu[i]+wu[i+1])/2);
          for(let k=1;k<nf;k++)for(const u of cols){const lift=p.base+k*p.fl;const W=p.bay*2-0.3;
            onFace(lists.slab,f,u,W,1.5,lift-0.18,0.18,0.75);onFace(lists.rail,f,u,W,0.05,lift,1.0,1.48);
            onFace(lists.post,f,u-W/2+0.03,0.05,1.5,lift,1.02,0.75);onFace(lists.post,f,u+W/2-0.03,0.05,1.5,lift,1.02,0.75);}}
      }
      if(p.base===0&&b.facesAvenue){
        for(const f of F){if(f.ax!=='y'||Math.abs(f.at)>Math.abs(f.at-f.dir*0.1)&&false)continue;if(Math.sign(-b.yc)!==f.dir)continue;
          for(let u=p.bay;u+p.bay<f.len;u+=p.bay*2){if(rnd()<0.45)continue;const W=p.bay*2-0.4;
            onFace(lists.awning,f,u,W,1.7,3.05,0.08,0.85);onFace(lists.valance,f,u,W,0.04,2.75,0.32,1.7);awnColors.push(awnPal[Math.floor(rnd()*awnPal.length)]);
            if(rnd()<0.5){if(f.ax==='y'){const ss=f.c-f.len/2+u-W/2-0.2;push(lists.sign,ss,f.at+f.dir*0.55,3.4,0.07,0.6,0.9);}signColors.push(sigPal[Math.floor(rnd()*sigPal.length)]);}}}
      }
    }
    // roof
    const r0=rnd(),p=top,cx=p.s0+p.w/2,cy=(p.y0+p.y1)/2;
    if(b.roof){const span=b.ridgeY?p.w:(p.y1-p.y0),len=b.ridgeY?(p.y1-p.y0):p.w,rh=span*0.5*Math.tan((b.roof==='slate'?42:33)*Math.PI/180);
      const m=b.ridgeY?mtx(cx,cy,p.top,len+0.6,rh,span+0.5,Math.PI/2).clone():mtx(cx,cy,p.top,len+0.6,rh,span+0.5).clone();roofs[b.roof].push(m);const gh=rh*span/(span+0.5);gables.push(b.ridgeY?mtx(cx,cy,p.top,len,gh,span,Math.PI/2).clone():mtx(cx,cy,p.top,len,gh,span).clone());
      const c=PALC[p.pal||0];gableC.push(p.st===4?new THREE.Color(0.55,0.3,0.22):p.st===5?new THREE.Color(0.62,0.45,0.3):new THREE.Color(c[0]*0.85,c[1]*0.85,c[2]*0.85));
      const nc=1+Math.floor(rnd()*2);for(let q=0;q<nc;q++){const t=(rnd()-0.5)*0.7*len;push(lists.chimney,b.ridgeY?cx:cx+t,b.ridgeY?cy+t:cy,p.top+rh*0.55,0.6,rh*0.6+1.1,0.9);}
      continue;}
    if(rnd()<0.16){const tr=1.1+rnd()*0.6;tanks.push(mtx(p.s0+p.w*(0.25+0.5*rnd()),cy+(rnd()-0.5)*(p.y1-p.y0)*0.4,p.top+2.2,tr,1,tr).clone());}
    if(r0<0.38){push(lists.garden,cx,cy,p.top,p.w*0.8,0.45,(p.y1-p.y0)*0.75);
      if(rnd()<0.6)pergolas.push(mtx(cx+p.w*0.2,cy,p.top+0.45,Math.min(6,p.w*0.4),1,Math.min(4,(p.y1-p.y0)*0.4)).clone());
      for(let q=0;q<3;q++)if(rnd()<0.7)flora.add(rnd()<0.6?'shrub':'birch',cx+(rnd()-0.5)*p.w*0.6,cy+(rnd()-0.5)*(p.y1-p.y0)*0.5,rnd()<0.6?0.7+rnd()*0.5:0.32+rnd()*0.15,1,undefined,p.top+0.42);}
    else if(r0<0.72)push(lists.solar,cx,cy,p.top+0.25,p.w*0.7,0.16,(p.y1-p.y0)*0.6);
    for(let k=0;k<2;k++)if(rnd()<0.65)push(lists.tech,p.s0+p.w*(0.2+0.6*rnd()),cy+(rnd()-0.5)*(p.y1-p.y0)*0.5,p.top,2.2,1.6,2.2);
  }
  const SMALL=new Set(['sill','post','rail','shutter','fbox','bloom','valance','sign','awning','tech','chimney']);
  const M=(c,o={})=>addFill(new THREE.MeshStandardMaterial(Object.assign({color:c,roughness:0.7},o)));
  const signM=new THREE.MeshStandardMaterial({color:0xffffff,roughness:0.5});const sU={value:0};
  signM.onBeforeCompile=sh=>{sh.uniforms.uSN=sU;sh.fragmentShader='uniform float uSN;\n'+sh.fragmentShader.replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\ntotalEmissiveRadiance+=diffuseColor.rgb*(0.15+uSN*1.6);');};signM.customProgramCacheKey=()=>'sign';
  const mats={sill:M(0xd8d5cd,{roughness:0.6}),post:M(0x3a3f44,{metalness:0.6,roughness:0.4}),sign:signM,slab:M(0xe3e1db,{roughness:0.65}),rail:new THREE.MeshStandardMaterial({color:0xbcd3da,roughness:0.05,metalness:0.1,transparent:true,opacity:0.28,depthWrite:false}),
    band:M(0xefefeb,{roughness:0.55}),fin:M(0x2b3036,{metalness:0.6,roughness:0.35}),parapet:M(0xd3d2cd),awning:M(0xffffff,{roughness:0.9,side:THREE.DoubleSide}),valance:M(0xffffff,{roughness:0.9}),
    garden:M(0x4b6a33,{roughness:0.95}),solar:M(0x1a2532,{roughness:0.2,metalness:0.7}),tech:M(0x9ea3a6,{roughness:0.6,metalness:0.3}),
    shutter:M(0xffffff,{roughness:0.6}),fbox:M(0x8a4b32,{roughness:0.85}),bloom:M(0xffffff,{roughness:0.9}),chimney:M(0x8f8378,{roughness:0.9})};
  for(const [k,L] of Object.entries(lists)){if(!L.length)continue;const im=new THREE.InstancedMesh(box,mats[k],L.length);L.forEach((x,i)=>im.setMatrixAt(i,x));
    if(k==='awning'||k==='valance')L.forEach((x,i)=>im.setColorAt(i,awnColors[i]));if(k==='sign')L.forEach((x,i)=>im.setColorAt(i,signColors[i]||sigPal[0]));
    if(k==='shutter')L.forEach((x,i)=>im.setColorAt(i,shutColors[i]));if(k==='bloom')L.forEach((x,i)=>im.setColorAt(i,bloomColors[i]));
    im.castShadow=k!=='rail';im.receiveShadow=true;im.computeBoundingSphere();root.add(im);
    if(SMALL.has(k)){im.layers.set(1);im.userData.noAO=true;chunkify(im,48,k==='awning'||k==='sign'||k==='chimney'?700:380);}}

  // ---------- pitched roofs: tiled slopes with real-world UVs, rendered gable ends ----------
  {const slopeG=new THREE.BufferGeometry(),gableG=new THREE.BufferGeometry();
    slopeG.setAttribute('position',new THREE.Float32BufferAttribute([-0.5,0,-0.5, 0.5,0,-0.5, 0.5,1,0, -0.5,1,0, 0.5,0,0.5, -0.5,0,0.5, -0.5,1,0, 0.5,1,0],3));slopeG.setIndex([0,2,1,0,3,2,4,6,5,4,7,6]);
    slopeG.setAttribute('uv',new THREE.Float32BufferAttribute(new Array(16).fill(0),2));slopeG.computeVertexNormals();
    gableG.setAttribute('position',new THREE.Float32BufferAttribute([-0.5,0,-0.5, -0.5,0,0.5, -0.5,1,0, 0.5,0,0.5, 0.5,0,-0.5, 0.5,1,0],3));gableG.computeVertexNormals();
    const roofMat=(img,nor)=>{const m=new THREE.MeshStandardMaterial({map:T('tex/f/'+img+'.jpg',true),roughness:0.85,side:THREE.DoubleSide});if(nor){m.normalMap=T('tex/f/'+nor+'.jpg',false);}
      m.onBeforeCompile=sh=>{sh.vertexShader=sh.vertexShader.replace('#include <uv_vertex>',`#include <uv_vertex>
        {mat3 im3=mat3(instanceMatrix);vec3 isc=vec3(length(im3[0]),length(im3[1]),length(im3[2]));vec2 ruv=vec2(position.x*isc.x,length(vec2((0.5-abs(position.z))*isc.z,(1.0-position.y)*isc.y)))/2.2;
         #ifdef USE_MAP
         vMapUv=ruv;
         #endif
         #ifdef USE_NORMALMAP
         vNormalMapUv=ruv;
         #endif
        }`);};m.customProgramCacheKey=()=>'roof'+img;return addFill(m);};
    const mk=(geo,mat,L,cols)=>{if(!L.length)return;const im=new THREE.InstancedMesh(geo,mat,L.length);L.forEach((m,i)=>{im.setMatrixAt(i,m);if(cols)im.setColorAt(i,cols[i]);});im.castShadow=im.receiveShadow=true;im.computeBoundingSphere();root.add(im);};
    mk(slopeG,roofMat('clay_roof_tiles','clay_roof_tiles_nor'),roofs.clay);mk(slopeG,roofMat('grey_roof_tiles',null),roofs.slate);
    mk(gableG,M(0xffffff,{roughness:0.9,side:THREE.DoubleSide}),gables,gableC);
    const tankG=mergeGeometries([new THREE.CylinderGeometry(1,1,2.2,16).translate(0,-0.6,0),new THREE.ConeGeometry(1.05,0.5,16).translate(0,0.75,0)]);
    mk(tankG,M(0x7d8a8f,{metalness:0.6,roughness:0.45}),tanks);
    const perG=mergeGeometries([...[-0.5,0.5].flatMap(x=>[-0.5,0.5].map(z=>new THREE.BoxGeometry(0.08,2.4,0.08).translate(x,1.2,z))),...[-0.4,-0.2,0,0.2,0.4].map(x=>new THREE.BoxGeometry(0.05,0.12,1.1).translate(x,2.42,0)),new THREE.BoxGeometry(1.08,0.14,0.08).translate(0,2.3,0.5),new THREE.BoxGeometry(1.08,0.14,0.08).translate(0,2.3,-0.5)]);
    mk(perG,M(0x8a6446,{roughness:0.8}),pergolas);}
  // ---------- street trees, lamps, benches, planters, cafés ----------
  const lampPts=[],benches=[],planters=[],cafes=[],grates=[],quay=[];
  const okCity=(s,y,m)=>{const z=zoneW(s);return z.c>0.9&&Math.abs(y-riverY(s))>riverHalf(z,s)+m;};
  for(let s=CT0+30;s<CT1-30;s+=12){
    for(const y of[5.2,-5.2])if(okCity(s,y,3)&&towerD(s,y)>22&&free(s,y,1.2)){flora.add(rnd()<0.7?'oak':'birch',s,y,0.62+rnd()*0.18,1);grates.push([s,y]);}
    for(const y of[3.3,-3.3])if(okCity(s+6,y,2)&&towerD(s+6,y)>16)lampPts.push([s+6,y]);
    if(Math.round(s/12)%2===0)for(const y of[4.1,-4.1])if(okCity(s,y,2)&&towerD(s,y)>18&&free(s,y,0.8))benches.push([s,y,y>0?1:-1]);
    if(Math.round(s/12)%3===0&&okCity(s,0,3)&&towerD(s,0)>18)planters.push([s,0]);
  }
  // side streets: lamps on alternate sides, small trees in the village
  for(let y0=28;y0+13.5<=CYM;y0+=21)for(const sg of[-1,1]){const yc=sg*(y0-3.75);
    for(let s=CT0+30;s<CT1-30;s+=13){const y=yc+((Math.round(s/13)%2)?2.9:-2.9);if(okCity(s,y,2)&&towerD(s,y)>16&&free(s,y,0.5))lampPts.push([s,y]);
      const yt=yc-((Math.round(s/13)%2)?2.3:-2.3);if(rnd()<0.25+0.4*vil(s)&&okCity(s,yt,3)&&towerD(s,yt)>22&&free(s,yt,1.4)){flora.add(rnd()<0.5?'maple':'birch',s,yt,0.42+rnd()*0.16,1);grates.push([s,yt]);}}}
  for(let s=CT0+20;s<CT1-20;s+=10){const z=zoneW(s);if(z.c<0.9)continue;const yr=riverY(s),hw=riverHalf(z,s);
    for(const sg of[-1,1]){const y=yr+sg*(hw+3.2);if(Math.abs(y)>CYM+4||towerD(s,y)<22)continue;if(free(s,y,1.5)){flora.add(rnd()<0.5?'willow':'oak',s,y,0.6+rnd()*0.2,1);grates.push([s,y]);}
      const yl=yr+sg*(hw+1.0);if(Math.abs(s%20)<10&&towerD(s,yl)>16)lampPts.push([s+5,yl]);}}
  for(let s=CT0;s<CT1;s+=7)for(let y=-CYM-2;y<=CYM-6;y+=7){const ss=s+rnd()*5,yy=y+rnd()*5;if(cityPark(ss,yy)<0.55||rnd()>0.42)continue;
    if(!okCity(ss,yy,4)||towerD(ss,yy)<20||!free(ss,yy,3))continue;flora.add(rnd()<0.6?'oak':rnd()<0.5?'birch':'conifer',ss,yy,0.6+rnd()*0.4,0.95+rnd()*0.1);}
  // flower beds and clipped hedges in the parks
  for(let s=CT0;s<CT1;s+=4.5)for(let y=-CYM-2;y<=CYM-4;y+=4.5){const ss=s+rnd()*3,yy=y+rnd()*3;const pk=cityPark(ss,yy);if(pk<0.6||!okCity(ss,yy,3)||towerD(ss,yy)<18||!free(ss,yy,1))continue;
    const q=rnd();if(q<0.16)flora.add('flowers',ss,yy,0.9+rnd()*0.6,1);else if(q<0.22)flora.add('hedge',ss,yy,0.7+rnd()*0.3,0.9+rnd()*0.2,rnd()*3);else if(q<0.27)flora.add('maple',ss,yy,0.55+rnd()*0.3,0.9+rnd()*0.2);}
  // quay copings and railings along the canal (open where bridges cross)
  const bridgeS=[];for(let s=CT0+70;s<CT1-40;s+=118)bridgeS.push(s);
  for(let s=CT0+10;s<CT1-10;s+=2){const z=zoneW(s+1);if(z.c<0.95)continue;if(bridgeS.some(b=>Math.abs(b-(s+1))<4.2))continue;if(towerD(s+1,riverY(s+1))<24)continue;
    const hw=riverHalf(z,s+1);for(const sg of[-1,1]){if(canalStairs.some(c=>c.side===sg&&(s+1)>c.s-2.6&&(s+1)<c.s+1.4))continue;const y=riverY(s+1)+sg*(hw+0.25);quay.push([s+1,y,sg]);addRect(s,s+2,y-0.1,y+0.1,1.1);}}
  // café terraces: around the city tower plaza and in front of some buildings
  for(let k=0;k<56;k++){const s=k<16?spokeS(k>>3)+Math.cos(k/8*Math.PI*2)*19:CT0+60+rnd()*(CT1-CT0-120),y=k<16?Math.sin(k/8*Math.PI*2)*19:(rnd()<0.5?-1:1)*(23.5+rnd()*2);
    if(!okCity(s,y,4))continue;for(let q=0;q<4;q++){const ss=s+(q%2)*3.4-1.7,yy=y+Math.floor(q/2)*3.4-1.7;if(free(ss,yy,1.4)){cafes.push([ss,yy]);addCirc(ss,yy,0.6,2.4);}}}
  {
    const lampMat=new THREE.MeshBasicMaterial({color:new THREE.Color(2.2,2.0,1.7)});
    const metal=new THREE.MeshStandardMaterial({color:0x2e3338,metalness:0.6,roughness:0.4});
    const pole=new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05,0.07,4.6,6).translate(0,2.3,0),metal,lampPts.length);
    const head=new THREE.InstancedMesh(new THREE.BoxGeometry(0.22,0.12,0.9),lampMat,lampPts.length);
    lampPts.forEach((p,i)=>{pole.setMatrixAt(i,mtx(p[0],p[1],0,1,1,1));head.setMatrixAt(i,mtx(p[0],p[1],4.6,1,1,1));addCirc(p[0],p[1],0.12,4.6);});
    pole.castShadow=true;
    const wood=M(0x8a6446,{roughness:0.8}),bm=box;
    const seat=mergeGeometries([bm.clone().scale(1.8,0.07,0.46).translate(0,0.44,0),bm.clone().scale(1.8,0.42,0.06).translate(0,0.5,0.24)]);
    const legs=mergeGeometries([bm.clone().scale(0.06,0.44,0.46).translate(-0.8,0,0),bm.clone().scale(0.06,0.44,0.46).translate(0.8,0,0)]);
    const bs=new THREE.InstancedMesh(seat,wood,benches.length),bl=new THREE.InstancedMesh(legs,metal,benches.length);
    benches.forEach((b,i)=>{const m=mtx(b[0],b[1],0,1,1,1,b[2]>0?0:Math.PI);bs.setMatrixAt(i,m);bl.setMatrixAt(i,m);addCirc(b[0],b[1],0.5,0.8);});
    const conc=M(0xbdb8ae,{roughness:0.85});const pl=new THREE.InstancedMesh(bm,conc,planters.length);
    planters.forEach((p,i)=>{pl.setMatrixAt(i,mtx(p[0],p[1],0,2.6,0.6,1.1));addCirc(p[0],p[1],1.2,0.6);flora.add('shrub',p[0],p[1],0.9,1,undefined,0.55);});
    const parG=new THREE.ConeGeometry(1.35,0.45,10,1,true).translate(0,2.45,0),poleG=new THREE.CylinderGeometry(0.03,0.03,2.4,5).translate(0,1.2,0),tabG=new THREE.CylinderGeometry(0.38,0.38,0.04,14).translate(0,0.74,0);
    const chairG=mergeGeometries([bm.clone().scale(0.42,0.04,0.42).translate(0.75,0.44,0),bm.clone().scale(0.04,0.42,0.42).translate(0.95,0.46,0),bm.clone().scale(0.42,0.04,0.42).translate(-0.75,0.44,0),bm.clone().scale(0.04,0.42,0.42).translate(-0.95,0.46,0)]);
    const parM=M(0xffffff,{roughness:0.9,side:THREE.DoubleSide});
    const pa=new THREE.InstancedMesh(parG,parM,cafes.length),po=new THREE.InstancedMesh(poleG,metal,cafes.length),ta=new THREE.InstancedMesh(tabG,metal,cafes.length),ch=new THREE.InstancedMesh(chairG,metal,cafes.length);
    const parPal=[0xf1ece0,0xe8e2d2,0x2f4a63,0xa4472f,0x3d5e3a].map(c=>new THREE.Color(c));
    cafes.forEach((c,i)=>{const m=mtx(c[0],c[1],0,1,1,1,rnd()*6.28);for(const x of[pa,po,ta,ch])x.setMatrixAt(i,m);pa.setColorAt(i,parPal[i%parPal.length]);});
    const grM=M(0x2a2d30,{metalness:0.7,roughness:0.5});const gr=new THREE.InstancedMesh(bm,grM,grates.length);grates.forEach((g,i)=>gr.setMatrixAt(i,mtx(g[0],g[1],0.0,1.7,0.04,1.7)));
    const binG=new THREE.CylinderGeometry(0.26,0.24,0.9,12).translate(0,0.45,0);const bins=new THREE.InstancedMesh(binG,M(0x2f4a3a,{metalness:0.5,roughness:0.5}),benches.length);
    benches.forEach((b,i)=>{bins.setMatrixAt(i,mtx(b[0]+1.4,b[1],0,1,1,1));addCirc(b[0]+1.4,b[1],0.3,0.9);});
    const stone=M(0xb9b3a7,{roughness:0.8});const qc=new THREE.InstancedMesh(bm,stone,quay.length),qp=new THREE.InstancedMesh(bm,metal,quay.length),qr=new THREE.InstancedMesh(bm,metal,quay.length);
    quay.forEach((q,i)=>{qc.setMatrixAt(i,mtx(q[0],q[1],0,2.02,0.22,0.55));qp.setMatrixAt(i,mtx(q[0]-0.95,q[1],0.2,0.05,0.9,0.05));qr.setMatrixAt(i,mtx(q[0],q[1],1.08,2.0,0.05,0.05));});
    for(const x of[pole,head,bs,bl,pl,pa,po,ta,ch,gr,bins,qc,qp,qr]){x.castShadow=x!==head&&x!==gr;x.receiveShadow=true;x.computeBoundingSphere();root.add(x);}
    return {facadeMesh,loadTextures,U,setNight(k){U.uNight.value=k;sU.value=k;lampMat.color.setRGB(2.2+k*4.5,2.0+k*3.8,1.7+k*2.6);},
      footprints(){const L=[];for(const c of cafes)L.push({s:c[0],y:c[1],r:1.6,k:0.35});for(const b of benches)L.push({s:b[0],y:b[1],r:1.3,k:0.3});for(const p of planters)L.push({s:p[0],y:p[1],r:1.8,k:0.35});return L;}};
  }
}
