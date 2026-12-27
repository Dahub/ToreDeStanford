// Véhicules de l'anneau : monorail aérien (rames profilées, gares, arrêts) et drones de livraison.
// Le monorail existe en deux versions : la version procédurale ci-dessous (affichée d'emblée, puis gardée comme
// niveau de détail lointain) et les modèles Blender de blender/monorail.py (modeles/ville/monorail/*.glb),
// chargés à la demande quand la caméra entre dans l'anneau, et substitués de près.
import * as THREE from 'three';
import { fusionner } from './fusion.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import {SEC,MONO_Y,FLOOR_W,spokeS,riverY} from './zones.js';
import {register as lodRegister} from './lod.js';
import {PORTES} from './rame.js';

const DRACO=new URL('libs/draco/gltf/', import.meta.resolve('three/addons/')).href;
const MODELS=new URL('./modeles/ville/monorail/',import.meta.url).href;
// noms des gares, une par secteur (Ville, Bas-Quartiers, Champs, Vignes, Forêt, Lac)
export const GARES=['Ville-Centre','Bas-Quartiers','Les Sillons','Coteaux','Sous-Bois','Rive du Lac'];
const SECTEURS=['Ville','Bas-Quartiers','Champs','Vignes','Forêt','Lac'];

// loft a closed 2D profile through a list of sections {z, sx, sy, dy}; uv = (z in metres, perimeter fraction)
function loft(prof,sections,capStart,capEnd){
  const n=prof.length,cum=[0];for(let i=1;i<=n;i++){const a=prof[i-1],b=prof[i%n];cum.push(cum[i-1]+Math.hypot(b[0]-a[0],b[1]-a[1]));}
  const per=cum[n],pos=[],uv=[],idx=[];
  for(const sc of sections)for(let j=0;j<=n;j++){const p=prof[j%n];pos.push(p[0]*sc.sx,p[1]*sc.sy+sc.dy,sc.z);uv.push(sc.z,cum[j]/per);}
  const row=n+1;for(let i=0;i<sections.length-1;i++)for(let j=0;j<n;j++){const a=i*row+j,b=a+row;idx.push(a,a+1,b,a+1,b+1,b);}
  const tri=THREE.ShapeUtils.triangulateShape(prof.map(p=>new THREE.Vector2(p[0],p[1])),[]);
  const cap=(sc,flip)=>{const base=pos.length/3;for(const p of prof){pos.push(p[0]*sc.sx,p[1]*sc.sy+sc.dy,sc.z);uv.push(sc.z,0.02);}for(const t of tri)flip?idx.push(base+t[0],base+t[2],base+t[1]):idx.push(base+t[0],base+t[1],base+t[2]);};
  if(capStart)cap(sections[0],true);if(capEnd)cap(sections[sections.length-1],false);
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(idx);g.computeVertexNormals();
  return {g,cum:cum.map(c=>c/per)};
}
// rounded cross-section of a straddle-beam monorail car (x across, y up; the beam fits in the notch)
function carProfile(){
  const P=[],W=1.5,Ht=3.25,rt=0.75,rb=0.22,ng=0.68;
  const arc=(cx,cy,r,a0,a1,k=6)=>{for(let i=0;i<=k;i++){const a=a0+(a1-a0)*i/k;P.push([cx+Math.cos(a)*r,cy+Math.sin(a)*r]);}};
  P.push([-ng,-1.15],[-ng,-0.02],[ng,-0.02],[ng,-1.15]);
  arc(W-rb,-1.15+rb,rb,-Math.PI/2,0,3);arc(W-rt,Ht-rt,rt,0,Math.PI/2,7);arc(-W+rt,Ht-rt,rt,Math.PI/2,Math.PI,7);arc(-W+rb,-1.15+rb,rb,Math.PI,1.5*Math.PI,3);
  return P;
}
export function buildLife({parent,FLOOR,C,L,rnd,addFill,addCirc,heightAt,canvasTex}){
  const TAU=Math.PI*2;
  const B=new THREE.Matrix4(),M=new THREE.Matrix4(),_t=new THREE.Vector3(),_u=new THREE.Vector3(),_a=new THREE.Vector3(0,-1,0),_sc=new THREE.Vector3();
  function frameAt(s,y,lift){const phi=s/FLOOR,c=Math.cos(phi),sn=Math.sin(phi);_t.set(-sn,0,c);_u.set(-c,0,-sn);B.makeBasis(_t,_u,_a);B.setPosition(c*(FLOOR-lift),y,sn*(FLOOR-lift));return B;}
  function mtx(s,y,lift,sx,sy,sz,rot=0){M.makeRotationY(rot);M.scale(_sc.set(sx,sy,sz));return M.premultiply(frameAt(s,y,lift));}
  const wrap=s=>((s%C)+C)%C,dS=(a,b)=>{let d=a-b;d-=Math.round(d/C)*C;return d};
  const root=new THREE.Group();parent.add(root);
  const yM=MONO_Y,hB=26,top=hB+1.2;

  // ---------- guideway: concrete beam, hammerhead piers ----------
  // NP piers evenly spaced around the ring (one beam span between two piers); the ring is cut into NCH stretches,
  // each with its own far version (lathe arcs, simple piers) and, once the Blender models are in, its near version
  const NP=316,LSEG=C/NP,NCH=48,CH=C/NCH,pierS=i=>i*LSEG+7,chunkOf=s=>Math.min(NCH-1,Math.floor(wrap(s)/CH));
  const conc=addFill(new THREE.MeshStandardMaterial({color:0xd9d6cf,roughness:0.75}));
  const railM=addFill(new THREE.MeshStandardMaterial({color:0x6d747a,metalness:0.7,roughness:0.35}));
  const V2=a=>a.map(p=>new THREE.Vector2(p[0],p[1]));
  const beamP=V2([[FLOOR-hB,yM-0.62],[FLOOR-hB-1.2,yM-0.62],[FLOOR-hB-1.2,yM+0.62],[FLOOR-hB,yM+0.62],[FLOOR-hB,yM-0.62]]);
  const railP=[-1,1].map(sg=>V2([[FLOOR-hB-0.35,yM+sg*0.63],[FLOOR-hB-0.55,yM+sg*0.63]]));
  // far version: one instanced mesh per part for the whole ring (a lathe arc per stretch, turned around the axis);
  // far[c] is a switch that blanks or restores the instances of stretch c (lod.js only sets .visible)
  const far=[],ZERO=new THREE.Matrix4().makeScale(0,0,0);let pierFar=null;
  {const pierG=mergeGeometries([new THREE.CylinderGeometry(0.42,0.62,1,14).translate(0,0.5,0)]);
   const headG=mergeGeometries([new THREE.BoxGeometry(1.6,0.9,1.5).translate(0,-0.45,0),new THREE.CylinderGeometry(0.75,0.42,0.9,14).translate(0,-1.35,0)]);
   // lathe arc of stretch 0: the lathe angle φ runs against the ring angle (x = sin φ, z = cos φ); stretch c = arc 0 turned by −c·CH/FLOOR
   const arc=pts=>new THREE.LatheGeometry(pts,30,Math.PI/2-CH/FLOOR,CH/FLOOR);
   const beamI=new THREE.InstancedMesh(arc(beamP),conc,NCH),railI=railP.map(rp=>new THREE.InstancedMesh(arc(rp),railM,NCH));
   for(let c=0;c<NCH;c++){M.makeRotationY(-c*CH/FLOOR);beamI.setMatrixAt(c,M);for(const r of railI)r.setMatrixAt(c,M);}
   const py=new THREE.InstancedMesh(pierG,conc,NP),hd=new THREE.InstancedMesh(headG,conc,NP);
   for(let i=0;i<NP;i++){const s=pierS(i),g=Math.max(-3,heightAt(s,yM)-0.3);py.setMatrixAt(i,mtx(s,yM,g,1,hB-1.8-g,1));hd.setMatrixAt(i,mtx(s,yM,hB,1,1,1));addCirc(s,yM,0.65,hB);}
   const all=[beamI,...railI,py,hd];
   for(const m of all){m.castShadow=m!==railI[0]&&m!==railI[1];m.receiveShadow=true;m.computeBoundingSphere();m.userData.orig=m.instanceMatrix.array.slice();root.add(m);}
   const set=(m,i,v)=>{if(v)m.instanceMatrix.array.set(m.userData.orig.subarray(i*16,i*16+16),i*16);else m.setMatrixAt(i,ZERO);m.instanceMatrix.needsUpdate=true;};
   const byC=Array.from({length:NCH},()=>[]);for(let i=0;i<NP;i++)byC[chunkOf(pierS(i))].push(i);
   for(let c=0;c<NCH;c++){let vis=true;const items=[[beamI,c],...railI.map(r=>[r,c]),...byC[c].flatMap(i=>[[py,i],[hd,i]])];
     far.push([{get visible(){return vis;},set visible(v){if(v===vis)return;vis=v;for(const [m,i] of items)set(m,i,v);}}]);}
   // a pier taken away for good (under a city station, once the models are in)
   pierFar=i=>{for(const m of[py,hd]){m.userData.orig.set(ZERO.elements,i*16);m.setMatrixAt(i,ZERO);m.instanceMatrix.needsUpdate=true;}};}

  // ---------- stations ----------
  // one station per sector, a short walk from its spoke (before it at the lake, whose shore lies beyond)
  const stations=[0,1,2,3,4,5].map(k=>spokeS(k)+(k===5?-0.13:0.13)*SEC);
  const procStations=[];
  {const glass=new THREE.MeshStandardMaterial({color:0xcfe3ea,metalness:0.1,roughness:0.05,transparent:true,opacity:0.22,side:THREE.DoubleSide,depthWrite:false});
   const steel=addFill(new THREE.MeshStandardMaterial({color:0xe8eaeb,metalness:0.5,roughness:0.35}));
   const floorM=addFill(new THREE.MeshStandardMaterial({color:0xbfbcb5,roughness:0.6}));
   const strip=new THREE.MeshBasicMaterial({color:new THREE.Color(2.4,2.2,1.9)});
   const box=new THREE.BoxGeometry(1,1,1).translate(0,0.5,0);
   for(const s0 of stations){const g=new THREE.Group();g.matrixAutoUpdate=false;g.matrix.copy(frameAt(s0,yM,0));root.add(g);procStations.push(g);
     const add=(geo,mat,x,y,z,sx,sy,sz,sh=true)=>{const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);m.scale.set(sx,sy,sz);m.castShadow=sh;m.receiveShadow=true;g.add(m);return m;};
     for(const sg of[-1,1]){add(box,floorM,0,top-0.1,sg*3.1,64,0.35,3.8);add(box,glass,0,top+0.25,sg*4.95,64,1.15,0.04,false);
       add(box,strip,0,top+0.26,sg*1.24,64,0.04,0.08,false);}
     for(let x=-30;x<=30;x+=10)for(const sg of[-1,1])add(box,steel,x,top+0.25,sg*4.6,0.22,4.6,0.22);
     add(box,glass,0,top+4.85,0,66,0.08,10.6,false);add(box,steel,0,top+4.8,0,66,0.12,0.4);for(const sg of[-1,1])add(box,steel,0,top+4.8,sg*5.2,66,0.14,0.14);
     add(box,strip,0,top+4.75,0,62,0.04,0.3,false);
     // access tower with glass lift down to the ground
     const gx=34,gh=heightAt(s0+gx,yM-6.5);add(box,steel,gx,gh,-6.5,3.2,top-gh+5,3.2);add(box,glass,gx,gh,-6.5,3.5,top-gh+5.2,3.5,false);
     add(box,floorM,gx-1.5,top-0.1,-5,3,0.35,4);addCirc(s0+gx,yM-6.5,2.2,top+6);fusionner(g);}}

  // ---------- trains ----------
  const prof=carProfile();const LC=13.2,NOSE=3.4;
  const midSec=[{z:-LC/2,sx:1,sy:1,dy:0},{z:LC/2,sx:1,sy:1,dy:0}];
  const endSec=[{z:-LC/2,sx:1,sy:1,dy:0},{z:LC/2-NOSE,sx:1,sy:1,dy:0}];
  for(let i=1;i<=9;i++){const t=i/9,e=Math.pow(t,1.7);endSec.push({z:LC/2-NOSE+NOSE*t,sx:1-0.38*e,sy:1-0.52*Math.pow(t,2.2),dy:-0.25*e});}
  const mid=loft(prof,midSec,true,true),end=loft(prof,endSec,true,true);
  // livery texture (u: metres along the car, v: around the profile)
  // perimeter coordinate of the point at height y on the outer wall of one side (interpolated along the segments)
  const vAt=(y,side)=>{const n=prof.length;for(let i=0;i<n;i++){const p=prof[i],q=prof[(i+1)%n];if(Math.abs(p[0])<1.2||Math.abs(q[0])<1.2||Math.sign(p[0])!==side||Math.sign(q[0])!==side)continue;
    if((y-p[1])*(y-q[1])<=0&&p[1]!==q[1]){const t=(y-p[1])/(q[1]-p[1]);return mid.cum[i]+(mid.cum[i+1]-mid.cum[i])*t;}}return 0;};
  const bands=[[vAt(1.05,1),vAt(2.25,1)],[vAt(2.25,-1),vAt(1.05,-1)]];
  const TW=2048,TH=512,UL=LC+1;
  const livery=(emit)=>canvasTex(TW,TH,(x,w,h)=>{
    const X=z=>(z+LC/2)/UL*w,Yv=v=>(1-v)*h;
    x.fillStyle=emit?'#000':'#eef0f1';x.fillRect(0,0,w,h);
    if(!emit){x.fillStyle='#d9dde0';x.fillRect(0,Yv(vAt(-0.2,1)),w,Yv(0)-Yv(vAt(-0.2,1))+2);x.fillRect(0,0,w,Yv(vAt(-0.2,-1)));}
    for(const [a,b] of bands){const y0=Yv(Math.max(a,b)),y1=Yv(Math.min(a,b));
      if(!emit){x.fillStyle='#1c2730';x.fillRect(0,y0,w,y1-y0);x.fillStyle='#2bb7d6';x.fillRect(0,y1+6,w,7);}
      for(let z=-LC/2+0.9;z<LC/2-0.6;z+=1.55){if(emit){x.fillStyle='rgba(255,226,180,0.85)';x.fillRect(X(z)+3,y0+5,X(z+1.35)-X(z)-6,y1-y0-10);}
        else{x.fillStyle='#e4e7e8';x.fillRect(X(z)-2,y0,4,y1-y0);}}
      for(const dz of[-3.2,3.2]){if(!emit){x.strokeStyle='#9aa3a8';x.lineWidth=3;x.strokeRect(X(dz-0.7),y0-12,X(dz+0.7)-X(dz-0.7),Yv(vAt(-0.6,a<b?1:-1))-y0);}}}
    if(!emit){const zW=LC/2-NOSE+1.1;x.fillStyle='#12191f';x.fillRect(X(zW),Yv(bands[0][1]+0.03),w-X(zW),Yv(bands[1][0]-0.03)-Yv(bands[0][1]+0.03));}
  });
  const tex=livery(false),etex=livery(true);for(const t of[tex,etex]){t.wrapS=t.wrapT=THREE.ClampToEdgeWrapping;}
  const uvFix=g=>{const uv=g.attributes.uv;for(let i=0;i<uv.count;i++)uv.setX(i,(uv.getX(i)+LC/2)/UL);uv.needsUpdate=true;g.rotateY(Math.PI/2);return g;};
  uvFix(mid.g);uvFix(end.g);
  const carMat=addFill(new THREE.MeshStandardMaterial({map:tex,emissiveMap:etex,emissive:new THREE.Color(1,0.9,0.75),emissiveIntensity:0.25,roughness:0.28,metalness:0.35}));
  const bellowG=new THREE.BoxGeometry(0.9,2.6,2.2).translate(0,1.3,0);const bellowM=addFill(new THREE.MeshStandardMaterial({color:0x2a2e32,roughness:0.9}));
  const NT=6,NC=4,carSp=LC+0.9,QUAI=27.45;
  const ends=new THREE.InstancedMesh(end.g,carMat,NT*2),mids=new THREE.InstancedMesh(mid.g,carMat,NT*(NC-2)),bel=new THREE.InstancedMesh(bellowG,bellowM,NT*(NC-1));
  for(const m of[ends,mids,bel]){m.frustumCulled=false;m.castShadow=true;m.receiveShadow=true;root.add(m);}
  const headL=new THREE.InstancedMesh(new THREE.SphereGeometry(0.16,10,8),new THREE.MeshBasicMaterial({color:new THREE.Color(6,5.6,5)}),NT*2);headL.frustumCulled=false;root.add(headL);
  const trains=[];for(let i=0;i<NT;i++)trains.push({s:i*C/NT+40,v:14,wait:0,gare:-1,vers:0,d:1e9,arr:0,ouv:0});
  const VMAX=25,ACC=0.9,DEC=1.0,ARRET=22,FERME=2.6,T_PORTE=1.3;
  // one step of the trains: accelerate, brake for the next station, dwell, leave. The station just served (tr.gare) is
  // ignored until it is well behind; tr.d: metres to the next stop, tr.vers: its number. Doors: tr.ouv (0 shut, 1 open)
  // follows the dwell, which others may lengthen (tr.wait): they open 0.6 s after the stop and shut FERME s before leaving
  function rouler(dt){
    for(const tr of trains){
      if(tr.wait>0){tr.arr+=dt;tr.wait-=dt;tr.v=0;tr.ouv=Math.max(0,Math.min(1,tr.ouv+(tr.arr>0.6&&tr.wait>FERME?dt:-dt)/T_PORTE));if(tr.wait>0)continue;tr.wait=0;}
      tr.ouv=0;
      let d=1e9;stations.forEach((st,k)=>{let x=dS(st,tr.s);if(k===tr.gare){if(x>-60)return;tr.gare=-1;}if(x<-1)x+=C;if(x<d){d=x;tr.vers=k;}});
      tr.v=Math.min(VMAX,tr.v+ACC*dt,Math.sqrt(2*DEC*Math.max(0,d-0.02))+0.06);   // stops true to the platform gates
      tr.d=d;
      if(d<0.035){tr.v=0;tr.wait=ARRET;tr.arr=0;tr.gare=tr.vers;tr.s=stations[tr.gare];tr.vers=(tr.gare+1)%stations.length;tr.d=wrap(stations[tr.vers]-tr.s);continue;}
      tr.s=wrap(tr.s+tr.v*dt);}}
  // seconds before a train reaches its next stop (accelerate, cruise, brake), the present dwell included
  function duree(tr){const d=Math.max(0,tr.d),v=tr.v,a=(VMAX*VMAX-v*v)/(2*ACC),b=VMAX*VMAX/(2*DEC);
    if(v*v/(2*DEC)>=d)return v/DEC;
    if(a+b<=d)return tr.wait+(VMAX-v)/ACC+(d-a-b)/VMAX+VMAX/DEC;
    const p=Math.sqrt((d+v*v/(2*ACC))/(1/(2*ACC)+1/(2*DEC)));return tr.wait+(p-v)/ACC+p/DEC;}
  // the train at the platform of station k, or the next one to come; attente(k): seconds before it stops there
  const aQuai=k=>trains.find(tr=>tr.wait>0&&tr.gare===k)||null;
  const prochaine=k=>aQuai(k)||trains.filter(tr=>tr.vers===k).sort((a,b)=>duree(a)-duree(b))[0]||null;
  const attente=k=>{const tr=prochaine(k);return !tr?Infinity:tr.wait>0&&tr.gare===k?0:duree(tr);};
  // move the whole line on (behind a fade) until a train is `delai` seconds from station k; one that is there and stays suits
  let sauts=0; // tells voyageurs.js that time has jumped
  function avancer(k,delai,reste=8){
    const q=aQuai(k);if(q&&q.wait>reste)return;sauts++;
    const pas=0.1,avant=trains.map(tr=>({...tr}));let n=0;
    do{rouler(pas);n++;}while(n<6000&&!(aQuai(k)?.wait>ARRET-pas/2));
    trains.forEach((tr,i)=>Object.assign(tr,avant[i]));
    for(let i=Math.round(delai/pas);i<n;i++)rouler(pas);}

  // ---------- delivery drones ----------
  const ND=90,drones=[];
  for(let i=0;i<ND;i++)drones.push({s0:rnd()*C,v:(rnd()<0.5?-1:1)*(7+rnd()*6),y:(rnd()*2-1)*(FLOOR_W-30),h:20+rnd()*60,ph:rnd()*TAU,pkg:rnd()<0.6});
  const dBodyG=mergeGeometries([new THREE.SphereGeometry(0.5,20,12).scale(1.25,0.42,0.8),new THREE.BoxGeometry(0.7,0.12,0.5).translate(0,-0.2,0)]);
  const armG=mergeGeometries([0,1,2,3].map(k=>{const a=Math.PI/4+k*Math.PI/2;return new THREE.CylinderGeometry(0.035,0.045,1.05,8).rotateZ(Math.PI/2).rotateY(-a).translate(Math.cos(a)*0.55,0.02,Math.sin(a)*0.55);}));
  const motG=mergeGeometries([0,1,2,3].map(k=>{const a=Math.PI/4+k*Math.PI/2;return new THREE.CylinderGeometry(0.09,0.1,0.16,12).translate(Math.cos(a)*1.05,0.06,Math.sin(a)*1.05);}));
  const skidG=mergeGeometries([-1,1].map(sg=>new THREE.BoxGeometry(1.0,0.04,0.04).translate(0,-0.42,sg*0.32)).concat([-1,1].flatMap(sg=>[-1,1].map(e=>new THREE.BoxGeometry(0.03,0.26,0.03).translate(e*0.3,-0.3,sg*0.3)))));
  const pkgG=mergeGeometries([new THREE.BoxGeometry(0.5,0.38,0.45).translate(0,-0.78,0),new THREE.CylinderGeometry(0.008,0.008,0.4,4).translate(0,-0.42,0)]);
  const rotT=canvasTex(128,128,(x,w,h)=>{x.clearRect(0,0,w,h);const g=x.createRadialGradient(64,64,6,64,64,64);g.addColorStop(0,'rgba(40,40,40,0.5)');g.addColorStop(1,'rgba(40,40,40,0.08)');x.fillStyle=g;x.beginPath();x.arc(64,64,62,0,TAU);x.fill();
    x.fillStyle='rgba(20,20,20,0.55)';for(const a of[0,Math.PI]){x.save();x.translate(64,64);x.rotate(a);x.beginPath();x.moveTo(0,-3);x.lineTo(60,-8);x.lineTo(60,8);x.lineTo(0,3);x.fill();x.restore();}});
  const rotG=new THREE.CircleGeometry(0.42,24).rotateX(-Math.PI/2);
  const shell=addFill(new THREE.MeshStandardMaterial({color:0xe9ecee,roughness:0.3,metalness:0.2})),carbon=addFill(new THREE.MeshStandardMaterial({color:0x22262a,roughness:0.5,metalness:0.4}));
  const card=addFill(new THREE.MeshStandardMaterial({color:0xb8925f,roughness:0.9}));
  const rotM=new THREE.MeshBasicMaterial({map:rotT,transparent:true,depthWrite:false,side:THREE.DoubleSide});
  const dB=new THREE.InstancedMesh(dBodyG,shell,ND),dA=new THREE.InstancedMesh(armG,carbon,ND),dMo=new THREE.InstancedMesh(motG,carbon,ND),dSk=new THREE.InstancedMesh(skidG,carbon,ND),dP=new THREE.InstancedMesh(pkgG,card,ND),dR=new THREE.InstancedMesh(rotG,rotM,ND*4);
  const ledG=new THREE.SphereGeometry(0.05,8,6);const ledR=new THREE.InstancedMesh(ledG,new THREE.MeshBasicMaterial({color:new THREE.Color(6,0.4,0.3)}),ND),ledG2=new THREE.InstancedMesh(ledG,new THREE.MeshBasicMaterial({color:new THREE.Color(0.3,6,0.8)}),ND),ledW=new THREE.InstancedMesh(ledG,new THREE.MeshBasicMaterial({color:new THREE.Color(1,1,1)}),ND);
  for(const m of[dB,dA,dMo,dSk,dP,dR,ledR,ledG2,ledW]){m.frustumCulled=false;root.add(m);}for(const m of[dB,dA,dMo,dP])m.castShadow=true;
  const _o=new THREE.Matrix4(),_b=new THREE.Matrix4(),_tr=new THREE.Matrix4(),_e=new THREE.Euler(),_v=new THREE.Vector3();

  // ---------- Blender models (blender/monorail.py): loaded on demand, swapped in near the viewer ----------
  // Station-local frame of the glTF: x along the ring (+s), y up, z = −(axial y); the station side of the
  // access tower and of the esplanade is −y, turned by π where the river runs on that side (lake station).
  const ST=stations.map((s0,k)=>({s0,k,kind:k<2?'ville':'campagne',rot:riverY(s0)<yM?Math.PI:0}));
  const cityPier=i=>ST.some(st=>st.kind==='ville'&&Math.abs(dS(pierS(i),st.s0))<37);
  const R_NEAR=350,TRAIN_NEAR=420,PIED=3.6,FUT_TOP=23.4;
  const model={state:'attente',stats:null,ready:null};
  const cam=new THREE.Vector3();let camSeen=false;
  // camera probe: an empty draw, never culled, that records where the view camera is (station-local frame)
  {const pg=new THREE.BufferGeometry();pg.setAttribute('position',new THREE.Float32BufferAttribute(new Float32Array(9),3));
   const probe=new THREE.Mesh(pg,new THREE.MeshBasicMaterial({colorWrite:false,depthWrite:false,depthTest:false}));probe.frustumCulled=false;
   probe.onBeforeRender=(r,s,c)=>{cam.setFromMatrixPosition(c.matrixWorld);root.worldToLocal(cam);camSeen=true;};root.add(probe);}
  // bend a straight piece (x along the ring, y height above the floor) onto the curved floor, around its own origin
  function bend(g){const P=g.attributes.position,N=g.attributes.normal;
    for(let i=0;i<P.count;i++){const x=P.getX(i),y=P.getY(i),th=x/FLOOR,c=Math.cos(th),s=Math.sin(th);
      P.setXY(i,(FLOOR-y)*s,FLOOR-(FLOOR-y)*c);if(N){const nx=N.getX(i),ny=N.getY(i);N.setXY(i,nx*c-ny*s,nx*s+ny*c);}}
    P.needsUpdate=true;if(N)N.needsUpdate=true;g.computeBoundingSphere();g.computeBoundingBox();return g;}
  // materials, keyed by the material names of the glTF (mono_* : surfaces ; ville_neon_*, ville_fenetre_* : lights)
  const TEXB=new URL('./',import.meta.url).href,tl=new THREE.TextureLoader(),texC={};
  const T=(f,srgb,tile)=>{const k=f+tile;if(texC[k])return texC[k];const t=tl.load(TEXB+f);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=8;if(srgb)t.colorSpace=THREE.SRGBColorSpace;t.repeat.set(1/tile,1/tile);return texC[k]=t;};
  const SPEC={
    mono_beton:{color:0xb4b2ac,roughness:0.75,map:['tex/f/white_stucco.jpg',3]},
    mono_acier_blanc:{glow:0.10,color:0xbcc2c5,roughness:0.38,metalness:0.25},mono_acier_gris:{glow:0.03,color:0x4a5157,roughness:0.42,metalness:0.6},
    mono_alu:{glow:0.04,color:0xa9b0b5,roughness:0.28,metalness:0.85},
    mono_sol_quai:{glow:0.16,color:0x9c9b97,roughness:0.42,map:['tex/f/white_stucco.jpg',1.5],normalMap:['tex/g/concrete_tiles_02_nor_gl.jpg',2]},
    mono_dalle:{glow:0.05,color:0x96948f,roughness:0.8,map:['tex/f/white_stucco.jpg',2],normalMap:['tex/g/concrete_pavers_02_nor_gl.jpg',2.4]},
    mono_podotactile:{glow:0.12,color:0xa98f4c,roughness:0.6},
    mono_bois:{jour:0.16,glow:0.3,color:0xe0b48a,roughness:0.55,map:['tex/f/hinoki_planks.jpg',1.6]},
    mono_feuille:{glow:0.06,color:0x55803a,roughness:0.7,side:THREE.DoubleSide},
    mono_rame_caisse:{phys:true,color:0x98a2a8,roughness:0.34,metalness:0.4,clearcoat:0.4,clearcoatRoughness:0.15},
    mono_rame_noir:{color:0x14181c,roughness:0.3,metalness:0.3},mono_rame_accent:{phys:true,color:0x1b6675,roughness:0.35,metalness:0.4,clearcoat:0.7,clearcoatRoughness:0.12},
    mono_rame_interieur:{glow:0.34,color:0xc3c6c4,roughness:0.5},mono_rame_sol:{glow:0.2,color:0x3c434a,roughness:0.65},mono_rame_siege:{glow:0.3,color:0x2b7a8a,roughness:0.85},
    mono_caoutchouc:{color:0x24282c,roughness:0.9,side:THREE.DoubleSide},
    mono_vitre:{glass:true,color:0xbcd6de,opacity:0.16},mono_vitre_rame:{glass:true,color:0x1c282f,opacity:0.36},
    mono_vitre_toit:{glow:0.2,glass:true,color:0xcfdce1,opacity:0.24,roughness:0.3},
  };
  // lights: colour, day level, night level (MeshBasicMaterial above 1 feeds the bloom)
  const LIGHT={ville_neon_blanc:[[1,0.93,0.82],1.05,2.1],ville_neon_cyan:[[0.3,0.85,1],1.15,2.3],ville_neon_rouge:[[1,0.08,0.05],1.6,3.0],
    ville_neon_ambre:[[1,0.55,0.12],1.4,3.0],ville_fenetre_rame:[[1,0.92,0.8],1.1,1.8],ville_fenetre_rame_loin:[[1,0.9,0.75],0.25,1.8],
    ville_fenetre_ascenseur:[[1,0.95,0.88],1.2,2.4],ville_neon_signaletique:[[1,1,1],0.9,1.2],ville_neon_ecran:[[1,1,1],0.95,1.25],ville_neon_horaire:[[1,1,1],0.95,1.25]};
  const lights=[],glows=[];let nightK=0,passager=false;
  // by night the cabin is lit; for a passenger it is dimmed, so that the landscape stays visible
  const glowOf=m=>m.userData.glow*(passager&&m.name.startsWith('mono_rame_')?0.3:1);
  // the lamps give a surface its own colour and grain back: a plain white glow would wash the paving, wood and seats out
  const eclairer=(m,k)=>m.emissive.setRGB(1,0.93,0.82).multiply(m.color).multiplyScalar(1.9*(glowOf(m)*k+(m.userData.jour||0)*(1-k)));
  const lit=(m,key)=>{const L=LIGHT[key]||[[1,1,1],1.2,2.4];m.userData.light=L;lights.push(m);m.color.setRGB(...L[0]).multiplyScalar(L[1]+(L[2]-L[1])*nightK);return m;};
  const OFF=new THREE.MeshBasicMaterial({color:0x222222});
  const matC=new Map();
  function matFor(name,vc){
    const key=name+(vc?'|vc':'');if(matC.has(key))return matC.get(key);let m;
    if(name==='ville_neon_ecran'||name==='ville_neon_horaire')m=lit(new THREE.MeshBasicMaterial({map:(name==='ville_neon_ecran'?ecran:horaire).t}),name);
    else if(name.startsWith('ville_neon_')||name.startsWith('ville_fenetre_'))m=lit(new THREE.MeshBasicMaterial(),name);
    else{const sp=SPEC[name];if(!sp)console.warn('Monorail : matériau inconnu dans le modèle',name);const o=sp||{color:0xcccccc};
      if(o.glass)m=new THREE.MeshStandardMaterial({color:o.color,roughness:o.roughness??0.05,metalness:0.1,transparent:true,opacity:o.opacity,side:THREE.DoubleSide,depthWrite:false});
      else{const p={color:o.color,roughness:o.roughness,metalness:o.metalness||0,vertexColors:vc,side:o.side??THREE.FrontSide};
        if(o.map)p.map=T(o.map[0],true,o.map[1]);if(o.normalMap)p.normalMap=T(o.normalMap[0],false,o.normalMap[1]);
        m=o.phys?new THREE.MeshPhysicalMaterial({...p,clearcoat:o.clearcoat,clearcoatRoughness:o.clearcoatRoughness}):new THREE.MeshStandardMaterial(p);addFill(m);}}
    if(SPEC[name]&&SPEC[name].glow){m.userData.glow=SPEC[name].glow;glows.push(m);if(SPEC[name].jour)m.userData.jour=SPEC[name].jour;   // undersides that the sky does not reach
      if(m.map)m.emissiveMap=m.map;eclairer(m,nightK);}
    m.name=name;matC.set(key,m);return m;}
  const isSolid=n=>!(n.startsWith('ville_')||(SPEC[n]&&SPEC[n].glass));
  // signage sheet of one station: 2 × 4 cells of 1024 × 128 (see blender/monorail.py)
  const signC=[];
  function signTex(k){
    if(signC[k])return signC[k];
    const name=GARES[k],next=GARES[(k+1)%6];
    const t=canvasTex(2048,512,(x,w,h)=>{
      const F=(px,wt=600)=>`${wt} ${px}px Sora, system-ui, sans-serif`,CY='#2bc4e6',BG='#0e1a25';
      x.fillStyle=BG;x.fillRect(0,0,w,h);
      const cell=(c,r,fn)=>{x.save();x.translate(c*1024,r*128);x.beginPath();x.rect(0,0,1024,128);x.clip();fn();x.restore();};
      const logo=(cx,cy,R)=>{x.strokeStyle=CY;x.lineWidth=R*0.22;x.beginPath();x.arc(cx,cy,R,0,Math.PI*2);x.stroke();
        x.fillStyle='#fff';x.font=F(R*1.25,700);x.textAlign='center';x.textBaseline='middle';x.fillText('M',cx,cy+R*0.06);};
      x.textBaseline='middle';
      cell(0,0,()=>{x.fillStyle=CY;x.fillRect(0,0,16,128);logo(78,64,34);x.fillStyle='#fff';x.textAlign='center';x.font=F(78,650);x.fillText(name.toUpperCase(),560,68);});
      cell(1,0,()=>{logo(70,64,38);x.fillStyle='#fff';x.textAlign='left';x.font=F(52,650);x.fillText('MONORAIL',130,48);x.fillStyle=CY;x.font=F(34,500);x.fillText('Ligne circulaire · 6 gares',132,96);});
      cell(0,1,()=>{x.fillStyle='#9fb3c2';x.textAlign='left';x.font=F(34,500);x.fillText('Prochaine gare',36,64);x.fillStyle='#fff';x.font=F(64,650);x.fillText('›  '+next,330,68);});
      cell(1,1,()=>{x.fillStyle='#fff';x.textAlign='left';x.font=F(50,600);x.fillText('↓  Sortie · Esplanade',36,64);x.fillStyle=CY;x.textAlign='right';x.fillText('⇅  Ascenseurs',990,64);});
      cell(0,2,()=>{x.fillStyle='#fff';x.fillRect(0,0,1024,128);x.strokeStyle=CY;x.lineWidth=10;x.beginPath();x.moveTo(70,52);x.lineTo(960,52);x.stroke();
        GARES.forEach((g,i)=>{const px=90+i*164;x.fillStyle=i===k?CY:'#fff';x.strokeStyle='#0e1a25';x.lineWidth=6;x.beginPath();x.arc(px,52,i===k?20:13,0,Math.PI*2);x.fill();x.stroke();
          x.fillStyle='#0e1a25';x.textAlign='center';x.font=F(i===k?26:22,i===k?700:500);x.fillText(g,px,104);});});
      cell(1,2,()=>{x.fillStyle='#fff';x.textAlign='left';x.font=F(56,650);x.fillText('Quai',40,66);x.fillStyle=CY;x.font=F(40,500);x.fillText('sens unique  ⟶  '+next,210,68);});
      cell(0,3,()=>{x.fillStyle='#f2d56b';x.fillRect(0,0,1024,128);x.fillStyle='#14202b';x.textAlign='center';x.font=F(44,650);x.fillText('Ne franchissez pas la ligne lumineuse',512,66);});
      cell(1,3,()=>{x.fillStyle='#fff';x.textAlign='left';x.font=F(60,650);x.fillText(name,40,66);x.fillStyle='#9fb3c2';x.textAlign='right';x.font=F(36,500);x.fillText('Secteur '+SECTEURS[k],990,68);});
    });
    t.flipY=false;t.wrapS=t.wrapT=THREE.ClampToEdgeWrapping;t.needsUpdate=true;
    return signC[k]=lit(new THREE.MeshBasicMaterial({map:t}),'ville_neon_signaletique');
  }
  // live screens: on board (the line and the next stop, for the train nearest to the viewer) and on the platforms (the next
  // train at the nearest station). One sheet of each for the whole line, drawn again when what it says changes.
  const police=(px,wt=600)=>`${wt} ${px}px Sora, system-ui, sans-serif`;
  function planche(w,h,dessin){const t=canvasTex(w,h,x=>{x.fillStyle='#0b141c';x.fillRect(0,0,w,h);});t.flipY=false;t.wrapS=t.wrapT=THREE.ClampToEdgeWrapping;let dit='';
    return {t,dire(cle,...a){if(cle===dit)return;dit=cle;const x=t.image.getContext('2d');x.save();x.fillStyle='#0b141c';x.fillRect(0,0,w,h);x.textBaseline='middle';dessin(x,w,h,...a);x.restore();t.needsUpdate=true;}};}
  const ecran=planche(1024,256,(x,w,h,vers,arret)=>{
    x.strokeStyle='#2bc4e6';x.lineWidth=8;x.beginPath();x.moveTo(70,44);x.lineTo(954,44);x.stroke();
    GARES.forEach((g,i)=>{const px=90+i*169,ici=i===vers;x.beginPath();x.arc(px,44,ici?19:12,0,TAU);x.fillStyle=ici?'#ffc45e':'#0b141c';x.fill();x.lineWidth=6;x.strokeStyle=ici?'#ffc45e':'#fff';x.stroke();
      x.textAlign='center';x.font=police(ici?26:22,ici?700:500);x.fillStyle=ici?'#ffc45e':'#cfdae2';x.fillText(g,px,98);});
    x.textAlign='left';x.fillStyle='#ffc45e';x.font=police(58,650);x.fillText((arret?'●  ':'›  ')+GARES[vers],36,196);x.fillStyle='#8fa4b2';x.textAlign='right';x.font=police(34,500);x.fillText('Ligne circulaire',990,198);});
  const horaire=planche(1024,256,(x,w,h,k,texte,suite)=>{
    x.fillStyle='#8fa4b2';x.textAlign='left';x.font=police(38,500);x.fillText('Prochaine rame',36,50);x.textAlign='right';x.fillText('vers '+GARES[(k+1)%6],988,50);
    x.fillStyle='#ffc45e';x.textAlign='left';x.font=police(92,650);x.fillText(texte,36,142);x.fillStyle='#8fa4b2';x.font=police(34,500);x.fillText(suite,36,222);});
  const duree1=t=>{t=Math.max(0,Math.ceil(t/5)*5);return t<60?t+' s':Math.floor(t/60)+' min '+String(t%60).padStart(2,'0');};
  function dire(cs){
    let a=null,da=1e9;for(const tr of trains){const d=Math.abs(dS(cs,tr.s));if(d<da){da=d;a=tr;}}
    const q=a.wait>FERME,v=q?a.gare:a.vers;ecran.dire(v+(q?'q':''),v,q);
    let k=0,dk=1e9;stations.forEach((s0,i)=>{const d=Math.abs(dS(cs,s0));if(d<dk){dk=d;k=i;}});if(dk>400)return;
    const tr=aQuai(k),x=tr?(tr.wait>FERME?'À quai':'Départ'):duree1(attente(k)),L=trains.filter(o=>o!==tr).map(duree1Vers(k)).sort((p,r)=>p-r),n=duree1(L[tr?0:1]);
    horaire.dire(k+x+n,k,x,'Suivante dans '+n);}
  // seconds before any train stops at station k, the stops in between included
  const TRAJET=()=>C/6/VMAX+VMAX/(2*ACC)+VMAX/(2*DEC)+ARRET;
  const duree1Vers=k=>tr=>duree(tr)+((k-tr.vers+6)%6)*TRAJET();
  // glTF → { node name: [{name: material, geo}] }, geometries in the node frame, merged per material
  function parts(gltf){
    gltf.scene.updateMatrixWorld(true);const out={};
    for(const node of gltf.scene.children){const by=new Map();
      node.traverse(o=>{if(!o.isMesh)return;const g=o.geometry.clone().applyMatrix4(o.matrixWorld),k=o.material.name;if(!by.has(k))by.set(k,[]);by.get(k).push(g);});
      out[node.name]=[...by].map(([name,gs])=>({name,geo:gs.length>1?mergeGeometries(gs):gs[0]}));}
    return out;}
  const tris=g=>(g.index?g.index.count:g.attributes.position.count)/3;
  function instGroup(list,n,{ovr=null,shadow=true,cull=true}={}){
    return list.map(p=>{const m=new THREE.InstancedMesh(p.geo,(ovr&&ovr[p.name])||matFor(p.name,!!p.geo.attributes.color),n);
      m.castShadow=shadow&&isSolid(p.name);m.receiveShadow=isSolid(p.name);m.frustumCulled=cull;root.add(m);return m;});}
  const meshGroup=(list,ovr)=>{const g=new THREE.Group();for(const p of list){const m=new THREE.Mesh(p.geo,(ovr&&ovr[p.name])||matFor(p.name,!!p.geo.attributes.color));
      m.castShadow=m.receiveShadow=isSolid(p.name);g.add(m);}return g;};
  let trainM=null,vantaux=null,portillons=null;
  // which sides of the train open at station k (ring sides): the access side, both in the city
  const cotes=k=>k<0?[]:ST[k].kind==='ville'?[-1,1]:[ST[k].rot?1:-1];
  const doux=x=>x*x*(3-2*x);
  function loadModels(){
    if(model.state!=='attente')return model.ready;
    model.state='chargement';const t0=performance.now();
    const draco=new DRACOLoader().setDecoderPath(DRACO),loader=new GLTFLoader().setDRACOLoader(draco);
    const get=f=>new Promise((ok,ko)=>loader.load(MODELS+f,ok,undefined,ko));
    model.ready=Promise.all(['voie.glb','rame.glb','gare_ville.glb','gare_campagne.glb'].map(get)).then(([gv,gr,gc,gk])=>{
      draco.dispose();
      const P={...parts(gv),...parts(gr),...parts(gc),...parts(gk)};
      for(const p of[...P.poutre,...P.gare_ville,...P.gare_ville_loin,...P.gare_ville_esplanade,...P.gare_campagne,...P.gare_campagne_loin])bend(p.geo);
      const stats={triangles:{},ms:0};for(const k in P)stats.triangles[k]=P[k].reduce((a,p)=>a+tris(p.geo),0);
      // guideway: per stretch, the beam spans and the piers (none under a city station: its frame carries the beam)
      for(let i=0;i<NP;i++)if(cityPier(i))pierFar(i);
      for(let c=0;c<NCH;c++){
        const segs=[],piers=[];
        for(let j=0;j<NP;j++)if(chunkOf(pierS(j)+LSEG/2)===c)segs.push(j);
        for(let i=0;i<NP;i++)if(chunkOf(pierS(i))===c&&!cityPier(i))piers.push(i);
        const near=[];
        const put=(list,n,fn)=>{for(const m of instGroup(list,n)){for(let j=0;j<n;j++)m.setMatrixAt(j,fn(j));m.computeBoundingSphere();near.push(m);}};
        put(P.poutre,segs.length,j=>mtx(pierS(segs[j])+LSEG/2,yM,0,1,1,1));
        const gnd=piers.map(i=>heightAt(pierS(i),yM));
        put(P.pylone_pied,piers.length,j=>mtx(pierS(piers[j]),yM,gnd[j],1,1,1));
        put(P.pylone_fut,piers.length,j=>mtx(pierS(piers[j]),yM,gnd[j]+PIED,1,Math.max(0.1,FUT_TOP-gnd[j]-PIED),1));
        put(P.pylone_tete,piers.length,j=>mtx(pierS(piers[j]),yM,0,1,1,1));
        lodRegister((c+0.5)*CH,CH/2,R_NEAR,near,far[c]);}
      // stations: detailed model near, simple volumes far; the procedural stations go away
      for(const st of ST){
        const sg=meshGroup([...P['gare_'+st.kind],...(st.kind==='ville'?P.gare_ville_esplanade:[])],{ville_neon_signaletique:signTex(st.k)});
        const fg=meshGroup(P[`gare_${st.kind}_loin`],{ville_neon_signaletique:signTex(st.k)});
        for(const g of[sg,fg]){g.matrixAutoUpdate=false;g.matrix.copy(mtx(st.s0,yM,0,1,1,1,st.rot));root.add(g);}
        // tower entrance, set on the ground (the station itself stays level with the track): origin at the foot of the tower front
        const f=st.rot?-1:1,ty=st.kind==='ville'?-16.5:-15.4,eg=meshGroup(P[`gare_${st.kind}_entree`],{ville_neon_signaletique:signTex(st.k)});
        eg.matrixAutoUpdate=false;eg.matrix.copy(mtx(st.s0,yM+f*ty,heightAt(st.s0,yM+f*(ty-0.5)),1,1,1,st.rot));root.add(eg);
        procStations[st.k].visible=false;lodRegister(st.s0,40,700,[sg,eg],[fg]);
        // obstacles for the walker: columns, access tower (local x, y → ring s, y)
        const ob=(x,y,r,h)=>addCirc(st.s0+f*x,yM+f*y,r,h);
        if(st.kind==='ville'){for(const x of[-24,-8,8,24])for(const y of[-6.4,6.4])ob(x,y,0.45,26);for(const x of[-2.3,2.3])for(const y of[-9,-14])ob(x,y,2.6,31);}
        else{for(const x of[-24,-12,0,12,24])ob(x,-6,0.45,26);for(const x of[-1.8,1.8])for(const y of[-8.6,-13])ob(x,y,2.2,31);}}
      // trains: front and rear cars share the model, with the white or the red lamps lit
      const fr={ville_neon_rouge:OFF},bk={ville_neon_blanc:OFF},o={cull:false};
      trainM={near:{f:instGroup(P.rame_tete,NT,{...o,ovr:fr}),b:instGroup(P.rame_tete,NT,{...o,ovr:bk}),m:instGroup(P.rame_milieu,NT*(NC-2),o),s:instGroup(P.rame_soufflet,NT*(NC-1),o)},
              far:{f:instGroup(P.rame_tete_loin,NT,{...o,ovr:fr,shadow:false}),b:instGroup(P.rame_tete_loin,NT,{...o,ovr:bk,shadow:false}),m:instGroup(P.rame_milieu_loin,NT*(NC-2),{...o,shadow:false}),s:[]}};
      vantaux=instGroup(P.rame_porte,NT*PORTES.length*4,{cull:false,shadow:false});
      portillons={L:instGroup(P.quai_portillon,ST.reduce((a,st)=>a+cotes(st.k).length,0)*PORTES.length*2,{cull:false,shadow:false}),etat:''};
      for(const m of[ends,mids,bel,headL])m.visible=false;
      model.state='pret';stats.ms=Math.round(performance.now()-t0);model.stats=stats;return stats;
    }).catch(e=>{draco.dispose();model.state='echec';console.warn('Monorail : modèles Blender indisponibles, version procédurale conservée',e);});
    return model.ready;}
  function setNight(k){nightK=k;for(const m of lights){const L=m.userData.light;m.color.setRGB(...L[0]).multiplyScalar(L[1]+(L[2]-L[1])*k);}
    for(const m of glows)eclairer(m,k);}

  let lastT=0;
  function update(t){
    const dt=Math.min(0.1,Math.max(0,t-lastT));lastT=t;
    // the models load once the camera is inside the ring's tube
    if(model.state==='attente'&&camSeen){const h=FLOOR-Math.hypot(cam.x,cam.z);if(h>-60&&h<450&&Math.abs(cam.y)<260)loadModels();}
    rouler(dt);
    let ie=0,im=0,ib=0;
    const tm=trainM,cnt={near:{f:0,b:0,m:0,s:0},far:{f:0,b:0,m:0,s:0}};
    let cs=0,cy=0,ch=0;if(tm){cs=wrap(Math.atan2(cam.z,cam.x)*FLOOR);cy=cam.y;ch=FLOOR-Math.hypot(cam.x,cam.z);}
    const put=(set,role,m)=>{const L=tm[set][role],i=cnt[set][role]++;for(const x of L)x.setMatrixAt(i,m);};
    for(const tr of trains){
      if(tm){const set=Math.hypot(Math.max(0,Math.abs(dS(cs,tr.s))-carSp*NC/2),cy-yM,ch-top-1.5)<TRAIN_NEAR?'near':'far';
        for(let c=0;c<NC;c++){const s=tr.s-(c-(NC-1)/2)*carSp;const m=mtx(s,yM,top+0.04,1,1,1,c===NC-1?Math.PI:0);
          put(set,c===0?'f':c===NC-1?'b':'m',m);if(c<NC-1&&set==='near')put(set,'s',mtx(s-carSp/2,yM,top+0.04,1,1,1));}
        continue;}
      for(let c=0;c<NC;c++){const s=tr.s-(c-(NC-1)/2)*carSp;const m=mtx(s,yM,top+0.04,1,1,1,c===NC-1?Math.PI:0);
        if(c===0||c===NC-1){ends.setMatrixAt(ie,m);_o.copy(m).multiply(_tr.makeTranslation(LC/2+0.02,1.55,0));headL.setMatrixAt(ie,_o);ie++;}else mids.setMatrixAt(im++,m);
        if(c<NC-1)bel.setMatrixAt(ib++,mtx(s-carSp/2,yM,top+0.04,1,1,1));}
    }
    if(tm){dire(cs);
      // door leaves: they step out of the side, then slide along it
      let n=0;for(const tr of trains){if(!(Math.abs(dS(cs,tr.s))<TRAIN_NEAR))continue;const C_=cotes(tr.wait>0?tr.gare:-1);
        for(const sg of[-1,1]){const o=C_.includes(sg)?tr.ouv:0,dehors=Math.min(1,o/0.18),glisse=doux(Math.max(0,(o-0.12)/0.88));
          for(const d of PORTES)for(const e of[-1,1]){const m=mtx(tr.s+d+e*(0.35+0.69*glisse),yM+sg*0.045*dehors,top+0.04,1,1,1,sg>0?0:Math.PI);for(const x of vantaux)x.setMatrixAt(n,m);n++;}}}
      for(const x of vantaux){x.count=n;x.visible=n>0;if(n)x.instanceMatrix.needsUpdate=true;}
      const O=ST.map(st=>aQuai(st.k)?.ouv||0),cle=O.map(o=>o.toFixed(3)).join();
      if(cle!==portillons.etat){portillons.etat=cle;n=0;for(const st of ST)for(const sg of cotes(st.k))for(const d of PORTES)for(const e of[-1,1]){
        const m=mtx(st.s0+d+e*(0.55+1.05*doux(O[st.k])),yM+sg*1.755,QUAI,1,1,1);for(const x of portillons.L)x.setMatrixAt(n,m);n++;}
        for(const x of portillons.L)x.instanceMatrix.needsUpdate=true;}
      for(const set of['near','far'])for(const role in tm[set])for(const x of tm[set][role]){x.count=cnt[set][role];x.visible=x.count>0;if(x.visible)x.instanceMatrix.needsUpdate=true;}}
    else ends.instanceMatrix.needsUpdate=mids.instanceMatrix.needsUpdate=bel.instanceMatrix.needsUpdate=headL.instanceMatrix.needsUpdate=true;
    // drones: cruise along the ring, weave, tilt into their motion, spin their rotors
    drones.forEach((d,i)=>{
      const s=wrap(d.s0+d.v*t),y=d.y+Math.sin(t*0.13+d.ph)*7,h=d.h+Math.sin(t*0.37+d.ph)*2.2;
      const vy=Math.cos(t*0.13+d.ph)*7*0.13,heading=Math.atan2(-vy,d.v);
      _e.set(Math.sin(t*0.9+d.ph)*0.03+vy*0.05,heading,-Math.sign(d.v)*0.12,'YXZ');
      _b.copy(frameAt(s,y,h)).multiply(_o.makeRotationFromEuler(_e));
      dB.setMatrixAt(i,_b);dA.setMatrixAt(i,_b);dMo.setMatrixAt(i,_b);dSk.setMatrixAt(i,_b);
      _o.copy(_b);if(!d.pkg)_o.scale(_v.set(0.001,0.001,0.001));dP.setMatrixAt(i,_o);
      for(let k=0;k<4;k++){const a=Math.PI/4+k*Math.PI/2;_o.copy(_b).multiply(_tr.makeTranslation(Math.cos(a)*1.05,0.16,Math.sin(a)*1.05)).multiply(M.makeRotationY(t*40+k));dR.setMatrixAt(i*4+k,_o);}
      _o.copy(_b).multiply(_tr.makeTranslation(0.55,-0.05,-0.25));ledR.setMatrixAt(i,_o);
      _o.copy(_b).multiply(_tr.makeTranslation(0.55,-0.05,0.25));ledG2.setMatrixAt(i,_o);
      _o.copy(_b).multiply(_tr.makeTranslation(-0.62,0.05,0));ledW.setMatrixAt(i,_o);
    });
    for(const m of[dB,dA,dMo,dSk,dP,dR,ledR,ledG2,ledW])m.instanceMatrix.needsUpdate=true;
    const on=((t*1.1)%1)<0.08?7:0.05;ledW.material.color.setRGB(on,on,on);
  }
  function nearestTrain(s,y,h){let best=1e9;for(const tr of trains){const ds=Math.max(0,Math.abs(dS(s,tr.s))-carSp*NC/2);best=Math.min(best,Math.hypot(ds,y-yM,h-(top+1.5)));}return best;}
  // setNight(k): 0 day → 1 night, for the lights of the models (to call next to interior.setNight)
  // seen from inside, the tinted panes are cleared so that the landscape keeps its light
  function aBord(on){passager=on;setNight(nightK);for(const m of matC.values())if(m.name==='mono_vitre_rame')m.opacity=on?0.07:SPEC.mono_vitre_rame.opacity;}
  // what a passenger needs to know (bord.js); heights above the floor of the ring
  const ligne={NC,carSp,VMAX,yM,ST,sol:top+0.04+0.25,quai:QUAI,ARRET,FERME,aQuai,prochaine,attente,avancer,duree,aBord,cotes,get sauts(){return sauts;}};
  return {root,update,nearestTrain,trains,drones,stations,setNight,loadModels,model,ligne};
}
