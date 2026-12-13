// Véhicules de l'anneau : monorail aérien (rames profilées, gares, arrêts) et drones de livraison.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {SEC,MONO_Y,FLOOR_W,spokeS} from './zones.js';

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
  const conc=addFill(new THREE.MeshStandardMaterial({color:0xd9d6cf,roughness:0.75}));
  const beam=new THREE.Mesh(new THREE.LatheGeometry([[FLOOR-hB,yM-0.62],[FLOOR-hB-1.2,yM-0.62],[FLOOR-hB-1.2,yM+0.62],[FLOOR-hB,yM+0.62],[FLOOR-hB,yM-0.62]].map(p=>new THREE.Vector2(p[0],p[1])),1440),conc);
  beam.castShadow=beam.receiveShadow=true;root.add(beam);
  const railM=addFill(new THREE.MeshStandardMaterial({color:0x6d747a,metalness:0.7,roughness:0.35}));
  for(const sg of[-1,1]){const r=new THREE.Mesh(new THREE.LatheGeometry([[FLOOR-hB-0.35,yM+sg*0.63],[FLOOR-hB-0.55,yM+sg*0.63]].map(p=>new THREE.Vector2(p[0],p[1])),1440),railM);root.add(r);}
  {const n=Math.floor(C/48);const pierG=mergeGeometries([new THREE.CylinderGeometry(0.42,0.62,1,14).translate(0,0.5,0)]);
   const headG=mergeGeometries([new THREE.BoxGeometry(1.6,0.9,1.5).translate(0,-0.45,0),new THREE.CylinderGeometry(0.75,0.42,0.9,14).translate(0,-1.35,0)]);
   const py=new THREE.InstancedMesh(pierG,conc,n),hd=new THREE.InstancedMesh(headG,conc,n);
   for(let i=0;i<n;i++){const s=i*48+7,g=Math.max(-3,heightAt(s,yM)-0.3);py.setMatrixAt(i,mtx(s,yM,g,1,hB-1.8-g,1));hd.setMatrixAt(i,mtx(s,yM,hB,1,1,1));addCirc(s,yM,0.65,hB);}
   for(const m of[py,hd]){m.castShadow=m.receiveShadow=true;m.computeBoundingSphere();root.add(m);}}

  // ---------- stations ----------
  // one station per sector, a short walk from its spoke (before it at the lake, whose shore lies beyond)
  const stations=[0,1,2,3,4,5].map(k=>spokeS(k)+(k===5?-0.13:0.13)*SEC);
  {const glass=new THREE.MeshStandardMaterial({color:0xcfe3ea,metalness:0.1,roughness:0.05,transparent:true,opacity:0.22,side:THREE.DoubleSide,depthWrite:false});
   const steel=addFill(new THREE.MeshStandardMaterial({color:0xe8eaeb,metalness:0.5,roughness:0.35}));
   const floorM=addFill(new THREE.MeshStandardMaterial({color:0xbfbcb5,roughness:0.6}));
   const strip=new THREE.MeshBasicMaterial({color:new THREE.Color(2.4,2.2,1.9)});
   const box=new THREE.BoxGeometry(1,1,1).translate(0,0.5,0);
   for(const s0 of stations){const g=new THREE.Group();g.matrixAutoUpdate=false;g.matrix.copy(frameAt(s0,yM,0));root.add(g);
     const add=(geo,mat,x,y,z,sx,sy,sz,sh=true)=>{const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);m.scale.set(sx,sy,sz);m.castShadow=sh;m.receiveShadow=true;g.add(m);return m;};
     for(const sg of[-1,1]){add(box,floorM,0,top-0.1,sg*3.1,64,0.35,3.8);add(box,glass,0,top+0.25,sg*4.95,64,1.15,0.04,false);
       add(box,strip,0,top+0.26,sg*1.24,64,0.04,0.08,false);}
     for(let x=-30;x<=30;x+=10)for(const sg of[-1,1])add(box,steel,x,top+0.25,sg*4.6,0.22,4.6,0.22);
     add(box,glass,0,top+4.85,0,66,0.08,10.6,false);add(box,steel,0,top+4.8,0,66,0.12,0.4);for(const sg of[-1,1])add(box,steel,0,top+4.8,sg*5.2,66,0.14,0.14);
     add(box,strip,0,top+4.75,0,62,0.04,0.3,false);
     // access tower with glass lift down to the ground
     const gx=34,gh=heightAt(s0+gx,yM-6.5);add(box,steel,gx,gh,-6.5,3.2,top-gh+5,3.2);add(box,glass,gx,gh,-6.5,3.5,top-gh+5.2,3.5,false);
     add(box,floorM,gx-1.5,top-0.1,-5,3,0.35,4);addCirc(s0+gx,yM-6.5,2.2,top+6);}}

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
  const NT=6,NC=4,carSp=LC+0.9;
  const ends=new THREE.InstancedMesh(end.g,carMat,NT*2),mids=new THREE.InstancedMesh(mid.g,carMat,NT*(NC-2)),bel=new THREE.InstancedMesh(bellowG,bellowM,NT*(NC-1));
  for(const m of[ends,mids,bel]){m.frustumCulled=false;m.castShadow=true;m.receiveShadow=true;root.add(m);}
  const headL=new THREE.InstancedMesh(new THREE.SphereGeometry(0.16,10,8),new THREE.MeshBasicMaterial({color:new THREE.Color(6,5.6,5)}),NT*2);headL.frustumCulled=false;root.add(headL);
  const trains=[];for(let i=0;i<NT;i++)trains.push({s:i*C/NT+40,v:14,wait:0});
  const VMAX=25,ACC=0.9,DEC=1.0;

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

  let lastT=0;
  function update(t){
    const dt=Math.min(0.1,Math.max(0,t-lastT));lastT=t;
    // trains: accelerate, brake for the next station, dwell, leave
    let ie=0,im=0,ib=0;
    for(const tr of trains){
      if(tr.wait>0){tr.wait-=dt;tr.v=0;if(tr.wait<=0)tr.s=wrap(tr.s+1.2);}
      else{let d=1e9;for(const st of stations){let x=dS(st,tr.s);if(x<-1)x+=C;if(x>=-1&&x<d)d=x;}
        const stop=tr.v*tr.v/(2*DEC)+0.4;
        if(d<stop)tr.v=Math.max(0.4,tr.v-DEC*dt);else tr.v=Math.min(VMAX,tr.v+ACC*dt);
        if(d<0.35&&tr.v<1.2){tr.v=0;tr.wait=20;}
        tr.s=wrap(tr.s+tr.v*dt);}
      for(let c=0;c<NC;c++){const s=tr.s-(c-(NC-1)/2)*carSp;const m=mtx(s,yM,top+0.04,1,1,1,c===NC-1?Math.PI:0);
        if(c===0||c===NC-1){ends.setMatrixAt(ie,m);_o.copy(m).multiply(_tr.makeTranslation(LC/2+0.02,1.55,0));headL.setMatrixAt(ie,_o);ie++;}else mids.setMatrixAt(im++,m);
        if(c<NC-1)bel.setMatrixAt(ib++,mtx(s-carSp/2,yM,top+0.04,1,1,1));}
    }
    ends.instanceMatrix.needsUpdate=mids.instanceMatrix.needsUpdate=bel.instanceMatrix.needsUpdate=headL.instanceMatrix.needsUpdate=true;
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
  return {root,update,nearestTrain,trains,drones};
}
