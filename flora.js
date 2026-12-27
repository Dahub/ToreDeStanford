// Végétation : arbres à feuillage photographique (cartes de feuilles), arbustes, rochers.
// Les arbres sont instanciés par type et par tronçon d'anneau pour que les ombres et le rendu
// ne traitent que les tronçons visibles.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { NOEUDS } from './rendu.js';
const AT=NOEUDS?await import('./anneau-tsl.js'):null; // WebGPU: the foliage shader in TSL
import { register as lodRegister, thinCards } from './lod.js';
import { textureFeuillage, textureDessin, SEUIL } from './feuillage.js';
import {R,TUBE,FLOOR,FLOOR_W,FROW,NROW,C,SEC,WATER,LAKE,MONO_Y,lac,zoneW,heightAt,forestD,field,riverY,riverHalf,lakeE,towerD,hash2,fbm,sm,wrapS,dS,beachW,routeD,ROUTE_HW,reserve} from './zones.js';

const V=(x,y,z)=>new THREE.Vector3(x,y,z);
function rng(seed){let a=seed|0;return()=>{a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}

// ---------- geometry builders ----------
function cards(list){
  const pos=[],nor=[],uv=[],idx=[],col=[];
  for(const c of list){
    let n,rt,u2;const up=c.up.clone().normalize();
    if(c.rt){rt=c.rt.clone().normalize();u2=up.clone().addScaledVector(rt,-up.dot(rt)).normalize();n=new THREE.Vector3().crossVectors(rt,u2);}
    else{n=c.n.clone().normalize();rt=new THREE.Vector3().crossVectors(up,n).normalize();u2=new THREE.Vector3().crossVectors(n,rt);}
    const b=pos.length/3,q=c.q|0,u0=(q%2)*0.5,v0=Math.floor(q/2)*0.5,us=c.full?1:0.5;
    const corners=[[-0.5,0,0,0],[0.5,0,1,0],[0.5,1,1,1],[-0.5,1,0,1]];
    for(const [x,y,tu,tv] of corners){
      const p=c.c.clone().addScaledVector(rt,x*c.w).addScaledVector(u2,(y-(c.anchor??0.5))*c.h);
      pos.push(p.x,p.y,p.z);const ln=c.ln?p.clone().sub(c.ln).normalize().multiplyScalar(0.75).addScaledVector(n,0.25).normalize():n;nor.push(ln.x,ln.y,ln.z);
      uv.push(c.full?tu:u0+tu*us,c.full?tv:v0+tv*us);const o=c.o??1;col.push(o,o,o);
    }
    idx.push(b,b+1,b+2,b,b+2,b+3);
  }
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('normal',new THREE.Float32BufferAttribute(nor,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));g.setIndex(idx);return g;
}
function limb(from,dir,len,r0,r1,seg=6){
  const g=new THREE.CylinderGeometry(r1,r0,len,seg,1,true);g.translate(0,len/2,0);
  const q=new THREE.Quaternion().setFromUnitVectors(V(0,1,0),dir.clone().normalize());g.applyQuaternion(q);g.translate(from.x,from.y,from.z);return g;
}
function crownCards(r,n,center,rad,size,opt={}){
  const L=[];for(let i=0;i<n;i++){
    let d;do{d=V(r()*2-1,r()*2-1,r()*2-1);}while(d.lengthSq()>1||d.lengthSq()<0.05);
    const k=0.55+0.45*Math.cbrt(r());d.normalize();
    const c=V(center.x+d.x*rad.x*k,center.y+d.y*rad.y*k,center.z+d.z*rad.z*k);
    const n2=d.clone().add(V(r()-0.5,r()-0.5,r()-0.5).multiplyScalar(1.4));if(n2.lengthSq()<0.01)n2.set(1,0,0);
    let up=V(r()-0.5,0.8+r()*0.6,r()-0.5);if(opt.hang)up=V(r()*0.3-0.15,-1,r()*0.3-0.15);
    if(Math.abs(up.clone().normalize().dot(n2.clone().normalize()))>0.95)up.set(1,0,0);
    const o=(0.5+0.5*sm(0.55,1.0,k))*(0.8+0.2*sm(-0.8,0.5,d.y));   // inner and lower cards are darker: the crown gets depth
    L.push({c,o,n:n2,up,w:size*(0.8+0.4*r()),h:size*(0.8+0.4*r()),q:Math.floor(r()*4),ln:center,full:opt.full,anchor:opt.hang?0.15:0.5});
  }
  return cards(L);
}
// fern fronds: each card gets a middle row of vertices and its tip droops
function arquer(g){const P=g.attributes.position,N=g.attributes.normal,U=g.attributes.uv,pos=[],nor=[],uv=[],col=[],idx=[],a=V(0,0,0),b=V(0,0,0);
  for(let q=0;q<P.count;q+=4){const o=pos.length/3;   // corners: 0, 1 = tip side (v = 0), 2, 3 = foot (v = 1)
    for(let k=0;k<=3;k++){const t=k/3;for(const [i,j] of[[q+3,q],[q+2,q+1]]){a.fromBufferAttribute(P,i);b.fromBufferAttribute(P,j);const p=a.clone().lerp(b,t);p.y-=0.2*t*t*t;pos.push(p.x,p.y,p.z);
      nor.push(N.getX(i),N.getY(i),N.getZ(i));uv.push(U.getX(i),1-t);const c=0.45+0.55*Math.min(1,t*1.6);col.push(c,c,c);}}
    for(let k=0;k<3;k++){const v=o+k*2;idx.push(v,v+1,v+3,v,v+3,v+2);}}
  const h=new THREE.BufferGeometry();h.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));h.setAttribute('normal',new THREE.Float32BufferAttribute(nor,3));h.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));h.setAttribute('color',new THREE.Float32BufferAttribute(col,3));h.setIndex(idx);return h;}
const TYPES={};
function defineTypes(){
  const r=rng(42);
  const flare=r0=>limb(V(0,-0.55,0),V(0,1,0),1.15,r0*2.1,r0*1.02,9);
  // 0 oak
  {const parts=[limb(V(0,0,0),V(0,1,0),4.8,0.36,0.22,8),flare(0.36)];
   for(let i=0;i<6;i++){const a=i/6*Math.PI*2+r(),y=3.1+r()*1.5;parts.push(limb(V(0,y,0),V(Math.cos(a),0.9+r()*0.6,Math.sin(a)),2.6+r()*1.2,0.16,0.07));}
   TYPES.oak={trunk:mergeGeometries(parts),crown:crownCards(r,78,V(0,7.4,0),V(3.7,3.0,3.7),2.7),leaf:'broad',bark:'bark',h:11};}
  // 1 birch
  {const parts=[limb(V(0,0,0),V(0.05,1,0),7.5,0.17,0.07,7),flare(0.17)];for(let i=0;i<4;i++){const a=i*1.7,y=4+i*0.8;parts.push(limb(V(0,y,0),V(Math.cos(a),1.4,Math.sin(a)),1.8,0.06,0.03,5));}
   TYPES.birch={trunk:mergeGeometries(parts),crown:crownCards(r,52,V(0,8.2,0),V(2.0,3.3,2.0),1.9),leaf:'broad',bark:'birch',h:12};}
  // 2 conifer
  // étages de plus en plus serrés vers la cime ; chaque branche est un V de deux cartes, tombante en bas, dressée en haut
  {const q=rng(43),parts=[limb(V(0,0,0),V(0,1,0),14,0.3,0.03,8),flare(0.3)],L=[],NE=21,ax=V(0,1,0);
   for(let k=0;k<NE;k++){const u=k/(NE-1),y=1.7+12*(1-Math.pow(1-u,1.45)),t=(y-1.7)/12,rad=(3.0*Math.pow(1-t,0.92)+0.42)*(k<2?0.8:1),nb=Math.round(8-3*t);
     for(let i=0;i<nb;i++){const a=(i+0.5*q())/nb*Math.PI*2+k*2.4,l=rad*(0.82+0.32*q()),dir=V(Math.cos(a),-0.42+0.95*t*t+(q()-0.5)*0.14,Math.sin(a)).normalize(),tg=V(-Math.sin(a),0,Math.cos(a)),nr=V(0,0,0).crossVectors(dir,tg).normalize();
       if(nr.dot(ax)<0)nr.negate();const c=V(0,y+(q()-0.5)*0.25,0).addScaledVector(dir,l*0.5),b=0.52+0.48*q();
       for(const g of[-1,1])L.push({c:c.clone().addScaledVector(nr,-0.04*l),o:0.62+0.38*b*(0.6+0.4*t),rt:dir,up:tg.clone().addScaledVector(nr,g*0.62),w:l*1.08,h:l*(0.92+0.2*q()),q:Math.floor(q()*4),ln:V(0,y-0.9,0)});}}
   for(let i=0;i<3;i++){const a=i*1.05;L.push({c:V(0,13.75,0),o:1,rt:V(0,1,0),up:V(Math.cos(a),0,Math.sin(a)),w:1.5,h:0.85,q:i,ln:V(0,12.6,0)});}
   TYPES.conifer={trunk:mergeGeometries(parts),crown:cards(L),leaf:'conifer',bark:'bark',h:14.5};}
  // 3 poplar
  {const parts=[limb(V(0,0,0),V(0,1,0),9,0.26,0.1,7),flare(0.26)];TYPES.poplar={trunk:mergeGeometries(parts),crown:crownCards(r,66,V(0,9.6,0),V(1.7,6.0,1.7),2.1),leaf:'broad',bark:'bark',h:16};}
  // 4 fruit tree
  {const parts=[limb(V(0,0,0),V(0.1,1,0),1.7,0.14,0.1,6),flare(0.14)];for(let i=0;i<4;i++){const a=i*1.57+0.4;parts.push(limb(V(0,1.5,0),V(Math.cos(a),1.0,Math.sin(a)),1.6,0.08,0.04,5));}
   TYPES.fruit={trunk:mergeGeometries(parts),crown:crownCards(r,40,V(0,3.2,0),V(2.0,1.5,2.0),1.6),leaf:'broad',bark:'bark',h:4.6};}
  // 5 willow (hanging fronds)
  {const parts=[limb(V(0,0,0),V(0.15,1,0.05),4.2,0.34,0.2,8),flare(0.34)];for(let i=0;i<5;i++){const a=i*1.26;parts.push(limb(V(0.4,3.6,0),V(Math.cos(a),0.7,Math.sin(a)),2.8,0.13,0.06,5));}
   TYPES.willow={trunk:mergeGeometries(parts),crown:crownCards(r,54,V(0.4,6.0,0),V(3.6,1.8,3.6),3.2,{hang:true,full:true}),leaf:'frond',bark:'bark',h:9};}
  // 6 shrub
  TYPES.shrub={trunk:null,crown:crownCards(r,14,V(0,0.75,0),V(1.0,0.6,1.0),1.3),leaf:'broad',bark:null,h:1.6};
  // 7 maple: dense rounded crown
  {const parts=[limb(V(0,0,0),V(0.05,1,0),4.2,0.3,0.18,8),flare(0.3)];for(let i=0;i<5;i++){const a=i*1.3+0.3;parts.push(limb(V(0,3.4,0),V(Math.cos(a),1.1,Math.sin(a)),2.4,0.13,0.06,5));}
   TYPES.maple={trunk:mergeGeometries(parts),crown:crownCards(r,96,V(0,6.4,0),V(3.3,3.0,3.3),2.3),leaf:'broad',bark:'bark',h:9.5};}
  // 8 cypress: tall narrow column
  // rameaux dressés, serrés contre l'axe, en fuseau (les tirages de l'ancienne couronne sont gardés pour la suite)
  {crownCards(r,70,V(0,5.8,0),V(0.95,4.9,0.95),1.25);const q=rng(44),parts=[limb(V(0,0,0),V(0,1,0),2.0,0.2,0.14,6),flare(0.2)],L=[];
   for(let k=0;k<17;k++){const t=k/16,y=0.75+8.9*t,rad=0.92*Math.pow(Math.sin(Math.PI*Math.min(1,0.2+0.8*t*0.98)),0.55)*(1-0.35*t),nb=k>14?4:7;
     for(let i=0;i<nb;i++){const a=(i+0.6*q())/nb*Math.PI*2+k*2.4,rr=rad*(0.72+0.28*q()),out=V(Math.cos(a),0,Math.sin(a)),dir=V(out.x*0.2,1,out.z*0.2).normalize(),tg=V(-out.z,0,out.x).addScaledVector(out,(q()-0.5)*1.1).normalize(),l=1.5+0.5*q();
       L.push({c:V(out.x*rr,y+0.45*l,out.z*rr),o:0.6+0.4*q(),rt:dir,up:tg,w:l,h:0.95+0.3*q(),q:Math.floor(q()*4),ln:V(0,y-0.3,0)});}}
   TYPES.cypress={trunk:mergeGeometries(parts),crown:cards(L),leaf:'conifer',bark:'bark',h:11};}
  // 9 olive: gnarled low trunk, wide silvery crown
  {const parts=[limb(V(0,0,0),V(0.25,1,0.1),1.4,0.24,0.18,7),limb(V(0.3,1.2,0.1),V(-0.6,1,0.3),1.5,0.15,0.08,6),limb(V(0.3,1.2,0.1),V(0.7,1,-0.4),1.6,0.14,0.07,6),flare(0.24)];
   TYPES.olive={trunk:mergeGeometries(parts),crown:crownCards(r,50,V(0.2,2.9,0),V(2.0,1.2,2.0),1.3),leaf:'broad',bark:'bark',h:4.2};}
  // 10 vine: a trained grapevine on its post, foliage elongated along the row
  {const parts=[limb(V(0,0,0),V(0,1,0),1.5,0.05,0.045,5),limb(V(0,1.0,0),V(1,0.05,0),0.8,0.03,0.025,4),limb(V(0,1.0,0),V(-1,0.05,0),0.8,0.03,0.025,4)];
   TYPES.vine={trunk:mergeGeometries(parts),crown:crownCards(r,12,V(0,1.15,0),V(0.8,0.38,0.22),0.62),leaf:'broad',bark:'bark',h:1.6};}
  // 11 lavender, 12 flower clump: canvas sprites with the blossoms painted in
  TYPES.lavender={trunk:null,crown:crownCards(r,12,V(0,0.36,0),V(0.42,0.2,0.42),0.6,{full:true}),leaf:'lav',bark:null,h:0.7};
  TYPES.flowers={trunk:null,crown:crownCards(r,9,V(0,0.22,0),V(0.35,0.12,0.35),0.42,{full:true}),leaf:'flw',bark:null,h:0.45};
  // 13 fern: fronds springing from the centre
  {const L=[];for(let i=0;i<11;i++){const a=i/11*Math.PI*2+r()*0.4,out=V(Math.cos(a),0,Math.sin(a)),up=out.clone().multiplyScalar(0.75).add(V(0,0.55+r()*0.35,0)).normalize();
     L.push({c:V(0,0.04,0),rt:V(-Math.sin(a),0,Math.cos(a)),up:up.negate(),w:0.36,h:1.1+r()*0.4,q:0,full:true,anchor:1,ln:V(0,-0.6,0)});}
   TYPES.fern={trunk:null,crown:arquer(cards(L)),leaf:'fern',bark:null,h:0.9};}
  // 14 hedge: clipped, elongated
  TYPES.hedge={trunk:null,crown:crownCards(r,18,V(0,0.95,0),V(1.1,0.75,0.55),1.1),leaf:'broad',bark:null,h:1.8};
}

export function createFlora({ANISO,addCirc}){
  defineTypes();
  const tl=new THREE.TextureLoader();
  const T=(url,srgb,rx=1,ry=1)=>{const t=tl.load(url);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=ANISO;if(srgb)t.colorSpace=THREE.SRGBColorSpace;t.repeat.set(rx,ry);return t;};
  const uT={value:0};
  function leafMat(url){
    const m=new THREE.MeshStandardMaterial({map:url,vertexColors:true,alphaTest:SEUIL,side:THREE.DoubleSide,roughness:1,metalness:0});
    if(NOEUDS)AT.feuilleNoeuds(m,uT);
    else m.onBeforeCompile=sh=>{sh.uniforms.uT=uT;
      sh.vertexShader='uniform float uT;\n'+sh.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
        #ifdef USE_INSTANCING
        vec3 ip=instanceMatrix[3].xyz;
        #else
        vec3 ip=vec3(0.);
        #endif
        float sway=sin(uT*1.3+ip.x*0.05+ip.z*0.07)*0.06+sin(uT*3.1+position.x*1.7+position.z*1.3)*0.035;
        transformed.xz+=vec2(sway,sway*0.7)*max(0.,transformed.y-1.0)*0.25;`);
      sh.fragmentShader=sh.fragmentShader.replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\ntotalEmissiveRadiance+=diffuseColor.rgb*0.08;')
        .replace('#include <normal_fragment_begin>','float faceDirection=1.0;vec3 normal=normalize(vNormal);vec3 nonPerturbedNormal=normal;');};
    m.customProgramCacheKey=()=>'leaf';return m;
  }
  const sprite=(draw)=>{const cv=document.createElement('canvas');cv.width=cv.height=256;const x=cv.getContext('2d');const rr=rng(91);draw(x,rr);return textureDessin(cv,ANISO);};
  const lavT=sprite((x,rr)=>{for(let i=0;i<70;i++){const bx=20+rr()*216,h=110+rr()*120,lean=(rr()-0.5)*40;x.strokeStyle=`rgb(${80+rr()*30|0},${105+rr()*30|0},${80+rr()*20|0})`;x.lineWidth=2;x.beginPath();x.moveTo(128+(bx-128)*0.3,256);x.lineTo(bx+lean,256-h);x.stroke();
      for(let j=0;j<9;j++){const t=1-j*0.035,px=128+(bx-128)*0.3+(bx+lean-128-(bx-128)*0.3)*t,py=256-h*t;x.fillStyle=`rgb(${110+rr()*40|0},${80+rr()*30|0},${170+rr()*50|0})`;x.beginPath();x.ellipse(px,py,3.2,4.5,0,0,6.3);x.fill();}}});
  const flwT=sprite((x,rr)=>{const pal=['#e8344a','#f5f2ea','#f6c830','#ef77b0','#7d5ad8','#f08a3a'];for(let i=0;i<90;i++){const bx=10+rr()*236,h=40+rr()*160;x.strokeStyle='rgb(70,110,50)';x.lineWidth=2.2;x.beginPath();x.moveTo(bx*0.6+51,256);x.lineTo(bx,256-h);x.stroke();
      x.fillStyle=`rgb(${60+rr()*30|0},${105+rr()*40|0},${45+rr()*20|0})`;x.beginPath();x.ellipse(bx*0.8+25,256-h*0.4,9,4,rr()*3,0,6.3);x.fill();}
    for(let i=0;i<46;i++){const bx=10+rr()*236,by=40+rr()*170,c=pal[Math.floor(rr()*pal.length)];x.fillStyle=c;for(let p=0;p<5;p++){const a=p/5*6.28;x.beginPath();x.ellipse(bx+Math.cos(a)*5,by+Math.sin(a)*5,5,3.4,a,0,6.3);x.fill();}x.fillStyle='#f3d34a';x.beginPath();x.arc(bx,by,2.6,0,6.3);x.fill();}});
  const leafMats={broad:leafMat(textureFeuillage('feuillu',2048,2048,ANISO)),conifer:leafMat(textureFeuillage('sapin',1024,1024,ANISO)),frond:leafMat(textureFeuillage('saule',1024,1024,ANISO)),fern:leafMat(textureFeuillage('fougere',512,1024,ANISO)),lav:leafMat(lavT),flw:leafMat(flwT)};
  const birchT=(()=>{const cv=document.createElement('canvas');cv.width=256;cv.height=512;const x=cv.getContext('2d');x.fillStyle='#e6e3dc';x.fillRect(0,0,256,512);
    for(let i=0;i<140;i++){x.fillStyle=`rgba(${30+Math.random()*30|0},${28+Math.random()*25|0},${26},${0.5+Math.random()*0.5})`;x.fillRect(Math.random()*256,Math.random()*512,10+Math.random()*60,2+Math.random()*5);}
    for(let i=0;i<500;i++){x.fillStyle='rgba(150,140,125,0.25)';x.fillRect(Math.random()*256,Math.random()*512,1+Math.random()*3,1);}
    const t=new THREE.CanvasTexture(cv);t.colorSpace=THREE.SRGBColorSpace;t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(1,3);return t;})();
  const barkMats={bark:new THREE.MeshStandardMaterial({map:T('tex/g/bark_brown_02_diff.jpg',true,2,4),normalMap:T('tex/g/bark_brown_02_nor_gl.jpg',false,2,4),roughness:0.92}),
                  birch:new THREE.MeshStandardMaterial({map:birchT,roughness:0.75})};
  const rockMat=new THREE.MeshStandardMaterial({map:T('tex/g/mossy_rock_diff.jpg',true,2,2),normalMap:T('tex/g/mossy_rock_nor_gl.jpg',false,2,2),roughness:0.9});

  // ---------- instances ----------
  const NCH=24,CH=C/NCH,NCH_LOW=160,TREE_NEAR=450,nearOnly=[],items=[],LOW=new Set(['shrub','vine','lavender','flowers','fern','hedge']),NOSHADOW=new Set(['lavender','flowers','fern']);
  const add=(type,s,y,sc,tint=1,rot=Math.random()*Math.PI*2,lift=null)=>{s=wrapS(s);const h=lift??heightAt(s,y)-0.15;
    // rien ne pousse sur la route de campagne ni sur ses accotements (l'obstacle reste posé, inerte : free() inchangé)
    if(lift===null&&reserve(s,y))return;   // cours de ferme, abords des chalets, chemins
    if(lift===null&&routeD(s,y)<ROUTE_HW+(LOW.has(type)?0.8:2.2)){if(!LOW.has(type)&&addCirc)addCirc(s,y,0.3*sc+0.1,-1e3);return;}
    items.push({type,s,y,h,sc,tint,rot});
    if(!LOW.has(type)&&addCirc)addCirc(s,y,0.3*sc+0.1,h+3.5*sc,lift===null?-99:h-0.5);};   // arbre de toit : rien n'est bloqué dessous
  const rocks=[],logs=[];
  function populate(){
    const r=rng(7);
    // nature: forests, meadow trees, willows by the water, conifers on heights
    const YN=Math.round(FLOOR_W+14);
    for(let s=4*SEC-60;s<C+60;s+=5.2)for(let y=-YN;y<=YN;y+=5.2){
      const ss=s+r()*4,yy=y+(r()-0.5)*4,z=zoneW(ss);if(z.n<0.35)continue;
      const h=heightAt(ss,yy);if(h<WATER+0.35)continue;
      if(towerD(ss,yy)<18||Math.abs(yy-MONO_Y)<2||beachW(ss,yy)>0.05)continue;
      const F=forestD(ss,yy),dr=Math.abs(yy-riverY(ss)),e=lakeE(ss,yy),hw=riverHalf(z,ss);
      const shore=dr<hw+7||e<1.6;const p=0.035+0.85*F+(shore?0.12+0.1*lac(ss):0);
      if(r()>p){if(r()<0.05+0.25*F)add('shrub',ss,yy,0.7+r()*0.8);continue;}
      const ay=Math.abs(yy);let type;
      if(shore&&r()<0.55)type='willow';else if(h>12||ay>FLOOR_W-10)type=r()<0.7?'conifer':r()<0.5?'birch':'cypress';else{const q=r();type=q<0.38?'oak':q<0.58?'maple':q<0.76?'birch':q<0.92?'conifer':'cypress';}
      add(type,ss,yy,0.75+r()*0.55,0.85+r()*0.3);
    }
    // agriculture: orchards, windbreaks, river willows, pasture oaks
    for(let s=2*SEC+40;s<4*SEC-40;s+=3){
      for(let y=-FROW+1;y<=FROW-1;y+=3){
        const f=field(s,y);if(towerD(s,y)<24)continue;const z=zoneW(s);if(z.a<0.5)continue;
        const dr=Math.abs(y-riverY(s)),hw=riverHalf(z,s);if(dr<hw+2)continue;
        if(f.type===5&&f.edge>3&&dr>hw+9&&Math.abs(f.lx%6-3)<1.5&&Math.abs(f.ly%5-2.5)<1.5)add('fruit',s+(r()-0.5)*0.6,y+(r()-0.5)*0.6,0.85+r()*0.3,0.9+r()*0.2);
        else if(f.type===9&&f.edge>3&&dr>hw+9&&Math.abs(f.lx%9-4.5)<1.5&&Math.abs(f.ly%7-3.5)<1.5)add('olive',s+(r()-0.5)*1.2,y+(r()-0.5)*1.2,0.8+r()*0.35,0.9+r()*0.2);
        else if(f.type===4&&f.edge>6&&r()<0.004)add('oak',s,y,0.9+r()*0.4);
      }
    }
    // Vignes: vine rows and lavender rows running along the ring, cypress at some field corners
    for(let cs=Math.ceil((2*SEC+70)/56);cs<Math.floor((4*SEC-70)/56);cs++)for(let cy=0;cy<NROW;cy++){
      const s0=cs*56,y0=cy*21-FROW,f=field(s0+28,y0+10.5);if(f.type!==7&&f.type!==8)continue;
      const vine=f.type===7,dy=vine?2.6:1.9,dx=vine?2.3:1.45;
      if(r()<0.35){const yc=y0+(r()<0.5?1:20),sc=s0+(r()<0.5?1.5:54.5);if(Math.abs(yc-riverY(sc))>riverHalf(zoneW(sc),sc)+4&&towerD(sc,yc)>26)add('cypress',sc,yc,0.8+r()*0.3,0.9+r()*0.2);}
      for(let yy=y0+2.2;yy<y0+19.2;yy+=dy)for(let s=s0+2.5;s<s0+53.5;s+=dx){const z=zoneW(s);if(z.a<0.8)continue;
        if(Math.abs(yy-riverY(s))<riverHalf(z,s)+9||towerD(s,yy)<24||Math.abs(yy-MONO_Y)<2)continue;
        if(vine)add('vine',s+(r()-0.5)*0.2,yy+(r()-0.5)*0.1,0.85+r()*0.3,0.85+r()*0.3,Math.PI/2+(r()-0.5)*0.3);
        else add('lavender',s+(r()-0.5)*0.3,yy+(r()-0.5)*0.15,0.8+r()*0.3,0.85+r()*0.3);}}
    for(let cs=Math.ceil((2*SEC+60)/56);cs<Math.floor((4*SEC-60)/56);cs++){if(hash2(cs,99)>0.4)continue;const s0=cs*56;
      for(let y=-FROW+1;y<=FROW-1;y+=5.5){if(Math.abs(y-riverY(s0))<riverHalf(zoneW(s0),s0)+4||towerD(s0,y)<24||Math.abs(y-MONO_Y)<2)continue;add('poplar',s0+0.5,y,0.8+r()*0.35,0.9+r()*0.2);}}
    // hedgerows along some field boundaries, with an oak now and then
    for(let cs=Math.ceil((2*SEC+70)/56);cs<Math.floor((4*SEC-70)/56);cs++)for(let cy=1;cy<NROW;cy++){if(hash2(cs,cy+311)>0.3)continue;const yb=cy*21-FROW;
      for(let s=cs*56+1;s<cs*56+55;s+=1.7){const z=zoneW(s);if(z.a<0.8||towerD(s,yb)<26||Math.abs(yb-riverY(s))<riverHalf(z,s)+4||Math.abs(yb-MONO_Y)<2)continue;
        if(r()<0.04)add('oak',s,yb,0.8+r()*0.4);else add('hedge',s,yb+(r()-0.5)*0.3,0.8+r()*0.35,0.85+r()*0.2,(r()-0.5)*0.3);}}
    for(let s=2*SEC+50;s<4*SEC-50;s+=17){const z=zoneW(s);const yr=riverY(s),hw=riverHalf(z,s);for(const sg of[-1,1]){if(r()<0.5)continue;const y=yr+sg*(hw+2.5+r()*2);if(towerD(s,y)<24)continue;add('willow',s,y,0.8+r()*0.3);}}
    // undergrowth: ferns under the canopy, wild flowers and bushes in the clearings
    for(let s=4*SEC-40;s<C+40;s+=2.6)for(let y=-YN+2;y<=YN-2;y+=2.6){const ss=s+r()*2,yy=y+r()*2,z=zoneW(ss);if(z.n<0.5)continue;
      const h=heightAt(ss,yy);if(h<WATER+0.4||towerD(ss,yy)<16||beachW(ss,yy)>0.05||Math.abs(yy-MONO_Y)<1.5)continue;const F=forestD(ss,yy);
      if(F>0.35&&r()<0.38)add('fern',ss,yy,0.7+r()*0.6,0.8+r()*0.3);
      else if(F<0.25&&r()<0.07)add('flowers',ss,yy,0.8+r()*0.7,1);
      else if(F>0.15&&F<0.4&&r()<0.05)add('shrub',ss,yy,0.6+r()*0.8,0.85+r()*0.25);}
    // fallen logs in the forests
    for(let i=0;i<4000&&logs.length<1100;i++){const s=4*SEC+r()*2*SEC,y=(r()*2-1)*(YN-10),z=zoneW(s);if(z.n<0.6)continue;if(forestD(s,y)<0.35||towerD(s,y)<20)continue;
      const h=heightAt(s,y),L=3+r()*5,rad=0.18+r()*0.22,rot=r()*6.28;if(h<WATER+0.4||routeD(s,y)<ROUTE_HW+1+L/2||reserve(s,y))continue;
      const h2=Math.min(heightAt(s+Math.cos(rot)*L/2,y-Math.sin(rot)*L/2),heightAt(s-Math.cos(rot)*L/2,y+Math.sin(rot)*L/2));
      logs.push({s,y,h:Math.min(h,h2)+rad*0.55,L,rad,rot});if(addCirc)addCirc(s,y,L*0.35,h+rad*1.2);}
    // rocks: river banks, lake shore, slopes in the nature zone
    for(let i=0;i<6000;i++){const s=4*SEC+r()*2*SEC,y=(r()*2-1)*(YN-2),z=zoneW(s);if(z.n<0.5)continue;
      const h=heightAt(s,y),hx=heightAt(s+1,y),slope=Math.abs(hx-h),dr=Math.abs(y-riverY(s)),e=lakeE(s,y);
      const hw=riverHalf(z,s),ok=(dr>hw-1&&dr<hw+4)||(e>0.85&&e<1.4)||slope>0.6||r()<0.12;if(!ok||towerD(s,y)<18)continue;
      const sc=0.5+Math.pow(r(),2)*2.6;if(routeD(s,y)<ROUTE_HW+0.8+sc||reserve(s,y)){r();r();continue;}rocks.push({s,y,h:h-0.35*sc,sc,v:Math.floor(r()*3),rot:r()*6.28});if(addCirc&&sc>0.7)addCirc(s,y,sc*0.8,h+sc*0.9);}
  }
  // wooded walls: groves along the rock faces of the nature zone and in the gaps between two rows of terraces (own random
  // numbers, planted after everything else: nothing already placed moves)
  function boiserParois(){const r=rng(0xb015);
    for(let s=0;s<C;s+=5.5){const z=zoneW(s),creux=Math.abs(s-2*SEC)<62;if(z.n<0.5&&!creux)continue;
      for(const sg of[-1,1])for(let ay=FLOOR_W-7;ay<FLOOR_W+15;ay+=5.5){const ss=s+(r()-0.5)*4,y=sg*(ay+(r()-0.5)*4),d=0.5+0.5*fbm(ss,y*0.4+sg*90,170,40,2),q=r(),e=r(),t=r();
        if(q>(creux?0.95:0.75*sm(0.42,0.62,d))||heightAt(ss,y)<WATER+0.5||lakeE(ss,y)<1.5||towerD(ss,y)<18)continue;
        add(t<0.5?'conifer':t<0.68?'birch':t<0.86?'maple':'shrub',ss,y,0.55+e*0.5,0.85+r()*0.3);}}
  }
  function finalize(parent){
    const B=new THREE.Matrix4(),M=new THREE.Matrix4(),t=V(0,0,0),u=V(0,0,0),a=V(0,-1,0),sv=V(0,0,0);
    const frame=(s,y,h,sc,rot)=>{const phi=s/FLOOR,c=Math.cos(phi),sn=Math.sin(phi);t.set(-sn,0,c);u.set(-c,0,-sn);B.makeBasis(t,u,a);B.setPosition(c*(FLOOR-h),y,sn*(FLOOR-h));M.makeRotationY(rot);M.scale(sv.set(sc,sc,sc));return M.premultiply(B);};
    const col=new THREE.Color();let tris=0;
    // trees on the wall terraces: a crown must stay inside the hull (otherwise it shows through, green, from outside);
    // too big → scaled down to fit, or left out if it would get too small
    // (the distant version of a crown, thinned with enlarged cards, is a little wider: its radius counts too)
    const farOf=(name,def)=>{if(!('far' in def))def.far=!LOW.has(name)&&def.crown.index&&def.crown.index.count%6===0&&def.crown.index.count>=60?thinCards(def.crown,5):null;return def.far;};
    {const HULL=TUBE-2.5,cp=V(0,0,0);
      const fits=(it,bs)=>{cp.copy(bs.center).applyMatrix4(frame(it.s,it.y,it.h,it.sc,it.rot));return Math.hypot(Math.hypot(cp.x,cp.z)-R,cp.y)+bs.radius*it.sc<=HULL;};
      for(let i=items.length-1;i>=0;i--){const it=items[i],def=TYPES[it.type];if(!def)continue;
        if(!def.crown.boundingSphere)def.crown.computeBoundingSphere();const fg=farOf(it.type,def),sc0=it.sc;
        const bs={center:def.crown.boundingSphere.center,radius:Math.max(def.crown.boundingSphere.radius,fg?fg.boundingSphere.radius:0)};
        for(let k=0;k<8&&!fits(it,bs);k++)it.sc*=0.88;
        if(!fits(it,bs)||it.sc<0.45*sc0)items.splice(i,1);}}
    for(const [name,def] of Object.entries(TYPES)){
      // small plants are cut into short stretches and only drawn near the viewer
      const low=LOW.has(name),nch=low?NCH_LOW:NCH,ch=C/nch;
      const groups=Array.from({length:nch},()=>[]);for(const it of items)if(it.type===name)groups[Math.floor(it.s/ch)%nch].push(it);
      // distant trees: a thinned crown without trunk
      const farG=farOf(name,def);
      for(let gi=0;gi<nch;gi++){const g=groups[gi];if(!g.length)continue;
        const crown=new THREE.InstancedMesh(def.crown,leafMats[def.leaf],g.length);crown.castShadow=!NOSHADOW.has(name);crown.receiveShadow=true;
        const trunk=def.trunk?new THREE.InstancedMesh(def.trunk,barkMats[def.bark],g.length):null;if(trunk){trunk.castShadow=trunk.receiveShadow=true;}
        g.forEach((it,i)=>{const m=frame(it.s,it.y,it.h,it.sc,it.rot);crown.setMatrixAt(i,m);if(trunk)trunk.setMatrixAt(i,m);
          const k=it.tint;if(Array.isArray(k))col.setRGB(k[0],k[1],k[2]);else if(name==='lavender'||name==='flowers')col.setRGB(k,k,k);else if(name==='olive')col.setRGB(0.78*k,0.92*k,0.8*k);else if(name==='maple')col.setRGB(k*(0.95+Math.random()*0.2),k*(0.9+Math.random()*0.12),k*0.75);else if(name==='cypress')col.setRGB(0.95*k,0.95*k,0.72*k);else if(name==='birch')col.setRGB(1.05*k,1.08*k,0.85*k);else if(name==='conifer')col.setRGB((1.0+Math.random()*0.25)*k,1.05*k,0.8*k);else if(name==='fruit')col.setRGB(1.0*k,1.05*k,0.9*k);else col.setRGB(k*(1+Math.random()*0.12),k*(0.95+Math.random()*0.1),k*(0.72+Math.random()*0.1));
          crown.setColorAt(i,col);});
        crown.computeBoundingSphere();parent.add(crown);if(trunk){trunk.computeBoundingSphere();parent.add(trunk);}
        if(low){crown.layers.set(1);if(trunk)trunk.layers.set(1);}
        if(low)nearOnly.push({s:(gi+0.5)*ch,half:ch/2,r:(name==='fern'||name==='flowers')?180:name==='vine'||name==='lavender'?420:520,m:[crown,trunk].filter(Boolean)});
        else if(farG){const far=new THREE.InstancedMesh(farG,leafMats[def.leaf],g.length);far.instanceMatrix.array.set(crown.instanceMatrix.array);if(crown.instanceColor)far.instanceColor=crown.instanceColor;
          far.castShadow=true;far.receiveShadow=true;far.computeBoundingSphere();parent.add(far);lodRegister((gi+0.5)*ch,ch/2,TREE_NEAR,[crown,trunk].filter(Boolean),[far]);}
        tris+=g.length*(def.crown.index.count/3+(def.trunk?def.trunk.index.count/3:0));}
    }
    // logs
    {const lg=new THREE.CylinderGeometry(1,1.08,1,10,1).rotateZ(Math.PI/2);const im=new THREE.InstancedMesh(lg,barkMats.bark,logs.length);
     logs.forEach((o,i)=>{const m=frame(o.s,o.y,o.h,1,o.rot);m.multiply(new THREE.Matrix4().makeScale(o.L,o.rad,o.rad));im.setMatrixAt(i,m);});
     im.castShadow=im.receiveShadow=true;im.computeBoundingSphere();parent.add(im);}
    // rocks
    const rg=[0,1,2].map(v=>{let g=new THREE.IcosahedronGeometry(1,3);g.deleteAttribute('normal');g.deleteAttribute('uv');g=mergeVertices(g);const p=g.attributes.position,q=V(0,0,0);
      const uv=new Float32Array(p.count*2);
      for(let i=0;i<p.count;i++){q.fromBufferAttribute(p,i);const n=Math.sin(q.x*2.3+v*3)*Math.cos(q.y*1.9-v)*0.22+Math.sin(q.z*4.1+q.x*3.3+v)*0.1+Math.sin(q.y*7.7+q.z*5.1)*0.04;
        q.multiplyScalar(1+n);q.y*=0.62;p.setXYZ(i,q.x,q.y,q.z);uv[i*2]=Math.atan2(q.z,q.x)/Math.PI;uv[i*2+1]=q.y*0.8;}
      g.setAttribute('uv',new THREE.BufferAttribute(uv,2));g.computeVertexNormals();return g;});
    for(let v=0;v<3;v++){const L=rocks.filter(o=>o.v===v);if(!L.length)continue;const im=new THREE.InstancedMesh(rg[v],rockMat,L.length);
      L.forEach((o,i)=>im.setMatrixAt(i,frame(o.s,o.y,o.h,o.sc,o.rot)));im.castShadow=im.receiveShadow=true;im.computeBoundingSphere();parent.add(im);}
    return {trees:items.length,rocks:rocks.length,tris};
  }
  function update(t,player){uT.value=t;
    for(const c of nearOnly){let v=false;if(player){let d=Math.abs(player.s-c.s);d=Math.min(d,C-d);v=d<c.r+c.half;}for(const m of c.m)if(m.visible!==v)m.visible=v;}}
  // contact-shadow footprints for the terrain
  function footprints(){const L=[];for(const it of items){const R0=LOW.has(it.type)?1.2*it.sc:it.type==='olive'?2.2*it.sc:it.type==='cypress'?1.3*it.sc:it.type==='fruit'?2.6*it.sc:it.type==='poplar'?2.2*it.sc:4.2*it.sc;if(it.type==='fern'||it.type==='flowers'||it.type==='lavender'||it.type==='vine')continue;L.push({s:it.s,y:it.y,r:R0,k:it.type==='shrub'||it.type==='hedge'?0.35:0.5},{s:it.s,y:it.y,r:1.4*it.sc,k:0.35});}
    for(const o of rocks)L.push({s:o.s,y:o.y,r:o.sc*1.8,k:0.45});for(const o of logs)L.push({s:o.s,y:o.y,r:o.L*0.55,k:0.3});return L;}
  // une plante basse (buisson, haie, vigne, fleurs) à moins de r ? Elles ne sont pas dans la grille d'obstacles
  let basses=null;function basse(s,y,r){const K=4,n=Math.ceil(C/K);if(!basses){basses=new Map();for(const it of items)if(LOW.has(it.type)){const c=Math.floor(it.s/K)%n*4096+Math.floor(it.y/K);let l=basses.get(c);if(!l)basses.set(c,l=[]);l.push(it);}}
    const i=Math.floor(wrapS(s)/K),j=Math.floor(y/K);for(let a=-1;a<=1;a++)for(let b=-1;b<=1;b++)for(const it of basses.get(((i+a+n)%n)*4096+j+b)||[])if(Math.hypot(dS(it.s,s),it.y-y)<r+0.5*it.sc)return true;return false;}
  return {add,populate,boiserParois,finalize,update,footprints,basse,count:()=>items.length};
}
