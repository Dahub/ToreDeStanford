// Intérieur du moyeu : atrium en apesanteur, tunnel d'amarrage, sas des six rayons.
// Repère local de la station : axe = Y. Profil intérieur donné en (y, rayon).
import * as THREE from 'three';
import { fusionner } from './fusion.js';

export const HUB_PROFILE=[[-137,16],[-104,16],[-86,58],[-64,81],[62,81],[81.5,87.6],[107.5,71.5],[120,40],[126,22],[129,0]];

import {SECTORS} from './zones.js';
export function buildHub({parent, canvasTex, rnd, ANISO}){
  const TAU=Math.PI*2;
  const g=new THREE.Group(); g.name='hub'; parent.add(g);

  // lathe whose v coordinate follows the profile length (metres / tile)
  function lathe(pts,segs,tile){
    const geo=new THREE.LatheGeometry(pts.map(p=>new THREE.Vector2(p[0],p[1])),segs);
    const cum=[0];for(let j=1;j<pts.length;j++)cum.push(cum[j-1]+Math.hypot(pts[j][0]-pts[j-1][0],pts[j][1]-pts[j-1][1]));
    const uv=geo.attributes.uv;for(let i=0;i<=segs;i++)for(let j=0;j<pts.length;j++)uv.setY(i*pts.length+j,cum[j]/tile);
    uv.needsUpdate=true;return geo;
  }

  // panel textures
  const pan=[];for(let i=0;i<4;i++)for(let j=0;j<4;j++){const k=rnd();if(k<0.3)pan.push([i*256,j*256,256,128],[i*256,j*256+128,256,128]);else pan.push([i*256,j*256,256,256]);}
  const mapT=canvasTex(1024,1024,(x,w,h)=>{
    x.fillStyle='#c4cbd1';x.fillRect(0,0,w,h);
    pan.forEach(p=>{const l=(rnd()<0.05?172:198)+rnd()*14|0;x.fillStyle=`rgb(${l},${l+3},${l+6})`;x.fillRect(p[0],p[1],p[2],p[3]);
      if(rnd()<0.25){x.fillStyle='#9aa5ad';for(let k=0;k<6;k++)x.fillRect(p[0]+24,p[1]+24+k*10,p[2]*0.35,4);}
      if(rnd()<0.18){x.fillStyle='#3a4650';x.fillRect(p[0]+p[2]-70,p[1]+20,46,30);}});
    x.strokeStyle='#8b959d';x.lineWidth=4;pan.forEach(p=>x.strokeRect(p[0]+2,p[1]+2,p[2]-4,p[3]-4));
    x.fillStyle='#c8d0d6';x.fillRect(0,500,w,24);
  });
  const emT=canvasTex(1024,1024,(x,w,h)=>{x.fillStyle='#000';x.fillRect(0,0,w,h);x.fillStyle='#bfefff';x.fillRect(0,508,w,8);
    pan.forEach(p=>{if(rnd()<0.12){x.fillStyle='#fff2dc';x.fillRect(p[0]+p[2]/2-40,p[1]+p[3]/2-3,80,6);}});});
  for(const t of[mapT,emT])t.repeat.set(40,1);
  const shellMat=new THREE.MeshStandardMaterial({map:mapT,emissiveMap:emT,emissive:new THREE.Color(0.7,0.9,1),emissiveIntensity:0.9,roughness:0.5,metalness:0.12,side:THREE.DoubleSide});
  const lower=new THREE.Mesh(lathe([[16,-137],[16,-104],[58,-86],[81,-64],[81,62],[87.6,81.5]],160,13),shellMat);
  const upper=new THREE.Mesh(lathe([[71.5,107.5],[40,120],[22,126],[0.01,129]],160,13),shellMat);
  lower.receiveShadow=upper.receiveShadow=true;g.add(lower,upper);
  const mouth=new THREE.Mesh(new THREE.RingGeometry(15.9,18.6,64).rotateX(Math.PI/2),new THREE.MeshStandardMaterial({color:0x2a3138,metalness:0.6,roughness:0.4,side:THREE.DoubleSide}));
  mouth.position.y=-136.2;g.add(mouth);

  const cyan=new THREE.MeshBasicMaterial({color:new THREE.Color(0.4,2.6,3.4)});
  const warm=new THREE.MeshBasicMaterial({color:new THREE.Color(3.2,2.8,2.3)});
  // docking tunnel light rings + iris door
  for(let i=0;i<5;i++){const t=new THREE.Mesh(new THREE.TorusGeometry(15.4,0.22,6,64).rotateX(Math.PI/2),cyan);t.position.y=-134+i*7.5;g.add(t);}
  const doorMat=new THREE.MeshStandardMaterial({color:0x7d878f,metalness:0.6,roughness:0.35,side:THREE.DoubleSide});
  const doorA=new THREE.Mesh(new THREE.CircleGeometry(16.2,48,0,Math.PI).rotateX(-Math.PI/2),doorMat);
  const doorB=new THREE.Mesh(new THREE.CircleGeometry(16.2,48,Math.PI,Math.PI).rotateX(-Math.PI/2),doorMat);
  for(const d of[doorA,doorB]){d.position.y=-128;g.add(d);}
  const doorEdge=new THREE.Mesh(new THREE.BoxGeometry(32.4,0.3,0.3),cyan);doorEdge.position.y=-127.8;g.add(doorEdge);
  for(const d of[doorA,doorB,doorEdge])d.userData.mobile=true;

  // atrium light rings, axial guide line, hub lights
  for(const y of[-48,-16,16,48]){const t=new THREE.Mesh(new THREE.TorusGeometry(80.3,0.35,6,160).rotateX(Math.PI/2),warm);t.position.y=y;g.add(t);}
  const spine=new THREE.Mesh(new THREE.CylinderGeometry(0.35,0.35,226,12),cyan);spine.position.y=-1;g.add(spine);
  for(let y=-100;y<=110;y+=15){const d=new THREE.Mesh(new THREE.TorusGeometry(1.6,0.12,6,24).rotateX(Math.PI/2),warm);d.position.y=y;g.add(d);}
  const lights=[];for(const y of[-60,0,60]){const l=new THREE.PointLight(0xfff1e0,0,0,2);l.position.y=y;g.add(l);lights.push(l);}

  // spoke portals (one per spoke, on the equator)
  const portals=[];
  const doorGlow=new THREE.MeshStandardMaterial({color:0x2b3c48,metalness:0.4,roughness:0.2,emissive:new THREE.Color(0.25,0.55,0.7),emissiveIntensity:0.8});
  for(let k=0;k<6;k++){
    const th=(k+0.5)*Math.PI/3, rad=V(Math.cos(th),0,Math.sin(th));
    const pg=new THREE.Group();pg.position.copy(rad).multiplyScalar(80.6);pg.rotation.y=Math.atan2(-Math.cos(th),-Math.sin(th));g.add(pg);
    const frame=new THREE.Mesh(new THREE.TorusGeometry(8.2,0.55,10,64),cyan);pg.add(frame);
    const back=new THREE.Mesh(new THREE.CircleGeometry(7.7,48),doorGlow);back.position.z=-0.2;pg.add(back);
    const bar=new THREE.Mesh(new THREE.BoxGeometry(0.25,15,0.2),cyan);pg.add(bar);
    const label=canvasTex(512,160,(x,w,h)=>{x.clearRect(0,0,w,h);x.fillStyle='#e8f6ff';const t='RAYON '+SECTORS[k].toUpperCase();let fs=54;x.font='600 '+fs+'px Sora, system-ui, sans-serif';while(fs>30&&x.measureText(t).width>w-24){fs-=2;x.font='600 '+fs+'px Sora, system-ui, sans-serif';}x.textAlign='center';x.fillText(t,w/2,72);
      x.font='300 34px Sora, system-ui, sans-serif';x.fillStyle='#9fdcf0';x.fillText("ascenseur vers l'anneau",w/2,128);});
    const lm=new THREE.Mesh(new THREE.PlaneGeometry(16,5),new THREE.MeshBasicMaterial({map:label,transparent:true,color:new THREE.Color(1.6,1.6,1.6),depthWrite:false}));
    lm.position.set(0,12,0.3);pg.add(lm);fusionner(pg);
    portals.push({k,pos:rad.clone().multiplyScalar(76),rad});
  }
  // vertical gardens between portals (hydroponic walls with grow lights)
  const gardenT=canvasTex(512,512,(x,w,h)=>{x.fillStyle='#1f3a22';x.fillRect(0,0,w,h);
    for(let i=0;i<1400;i++){x.fillStyle=['#3d6e2e','#4f8a3a','#2f5a26','#66a046','#7fb455'][i%5];x.beginPath();x.arc(rnd()*w,rnd()*h,3+rnd()*9,0,TAU);x.fill();}
    for(let i=0;i<120;i++){x.fillStyle=['#d77aa8','#f0d36a','#ffffff'][i%3];x.beginPath();x.arc(rnd()*w,rnd()*h,2+rnd()*3,0,TAU);x.fill();}
    x.fillStyle='#dfe4e8';for(let k=0;k<4;k++)x.fillRect(0,k*128,w,6);});
  gardenT.repeat.set(3,2);
  const gardenMat=new THREE.MeshStandardMaterial({map:gardenT,roughness:0.9,side:THREE.DoubleSide,emissive:new THREE.Color(0.55,0.25,0.6),emissiveIntensity:0.12,emissiveMap:gardenT});
  const glowLine=new THREE.MeshBasicMaterial({color:new THREE.Color(2.4,0.9,2.8)});
  for(let k=0;k<6;k++){const mid=k*60+30;const phiS=Math.PI/2-(mid+19)*Math.PI/180,phiL=38*Math.PI/180;
    for(const [y0,y1] of[[-58,-12],[12,58]]){
      const m=new THREE.Mesh(new THREE.LatheGeometry([new THREE.Vector2(80.2,y0),new THREE.Vector2(80.2,y1)],24,phiS,phiL),gardenMat);g.add(m);
      const lt=new THREE.Mesh(new THREE.LatheGeometry([new THREE.Vector2(79.6,y1+0.6),new THREE.Vector2(79.6,y1+1.1)],24,phiS,phiL),glowLine);g.add(lt);}}

  // service drones drifting in the atrium
  const drones=[];
  {const body=new THREE.MeshStandardMaterial({color:0xe8ecef,metalness:0.3,roughness:0.35});const eye=new THREE.MeshBasicMaterial({color:new THREE.Color(3,2.2,0.8)});
   for(let i=0;i<6;i++){const d=new THREE.Group();d.add(new THREE.Mesh(new THREE.BoxGeometry(1.6,0.7,1.1),body));
     for(const sx of[-1,1]){const r2=new THREE.Mesh(new THREE.TorusGeometry(0.45,0.08,6,16).rotateX(Math.PI/2),body);r2.position.set(sx*1.15,0,0);d.add(r2);}
     const e=new THREE.Mesh(new THREE.SphereGeometry(0.18,10,8),eye);e.position.z=0.6;d.add(e);fusionner(d);
     g.add(d);drones.push({d,r:22+rnd()*45,y:-55+rnd()*110,w:(rnd()<0.5?-1:1)*(0.03+rnd()*0.05),a:rnd()*TAU,b:rnd()*TAU});}}

  fusionner(g);
  function update(t,open){
    const o=Math.min(1,Math.max(0,open))*16.5;doorA.position.z=-o;doorB.position.z=o;doorEdge.visible=o<0.5;
    for(const q of drones){const a=q.a+t*q.w;q.d.position.set(Math.cos(a)*q.r,q.y+Math.sin(t*0.2+q.b)*4,Math.sin(a)*q.r);q.d.rotation.y=-a+(q.w>0?0:Math.PI);}
  }
  function V(x,y,z){return new THREE.Vector3(x,y,z);}
  return {group:g,portals,lights,update};
}
