// Intérieur du moyeu : atrium en apesanteur, tunnel d'amarrage, sas des six rayons.
// Repère local de la station : axe = Y. Profil intérieur donné en (y, rayon).
//  · buildHub : coque, écoutille, titres des rayons, guide axial, drones ; tout de suite ;
//  · equiper  : jardins, logements, panneaux, galeries, portes, nervures, coupole et cône (modeles/station/moyeu.glb,
//    blender/station_moyeu.py). Un sixième du tour est fondu en un maillage par matériau, dessiné six fois.
import * as THREE from 'three';
import { fusionner } from './fusion.js';

export const HUB_PROFILE=[[-137,16],[-104,16],[-86,56],[-64,78.4],[62,78.4],[81.5,85.4],[107.5,69.5],[120,38],[123.5,20],[125.5,0]];   // devant le relief des parois

import {SECTORS} from './zones.js';
import {cleUnique} from './rendu.js';

const BASE=new URL('./modeles/',import.meta.url);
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
  const shellMat=new THREE.MeshStandardMaterial({map:mapT,emissiveMap:emT,emissive:new THREE.Color(0.7,0.9,1),emissiveIntensity:0.25,color:0x6f767c,roughness:0.6,metalness:0.2,side:THREE.DoubleSide});
  const lower=new THREE.Mesh(lathe([[16,-137],[16,-104],[58,-86],[81,-64],[81,62],[87.6,81.5]],160,13),shellMat);
  const upper=new THREE.Mesh(lathe([[71.5,107.5],[40,120],[22,126],[0.01,129]],160,13),shellMat);
  lower.receiveShadow=upper.receiveShadow=true;g.add(lower,upper);
  const mouth=new THREE.Mesh(new THREE.RingGeometry(15.9,18.6,64).rotateX(Math.PI/2),new THREE.MeshStandardMaterial({color:0x2a3138,metalness:0.6,roughness:0.4,side:THREE.DoubleSide}));
  mouth.position.y=-136.2;g.add(mouth);

  const cyan=new THREE.MeshBasicMaterial({color:new THREE.Color(0.25,1.25,1.6)});
  const warm=new THREE.MeshBasicMaterial({color:new THREE.Color(1.5,1.25,0.95)});
  // docking tunnel light rings + iris door
  for(let i=0;i<5;i++){const t=new THREE.Mesh(new THREE.TorusGeometry(15.4,0.22,6,64).rotateX(Math.PI/2),cyan);t.position.y=-134+i*7.5;g.add(t);}
  const doorMat=new THREE.MeshStandardMaterial({color:0x7d878f,metalness:0.6,roughness:0.35,side:THREE.DoubleSide});
  const doorA=new THREE.Mesh(new THREE.CircleGeometry(16.2,48,0,Math.PI).rotateX(-Math.PI/2),doorMat);
  const doorB=new THREE.Mesh(new THREE.CircleGeometry(16.2,48,Math.PI,Math.PI).rotateX(-Math.PI/2),doorMat);
  for(const d of[doorA,doorB]){d.position.y=-128;g.add(d);}
  const doorEdge=new THREE.Mesh(new THREE.BoxGeometry(32.4,0.3,0.3),cyan);doorEdge.position.y=-127.8;g.add(doorEdge);
  for(const d of[doorA,doorB,doorEdge])d.userData.mobile=true;

  // guide axial : câble et anneaux d'appel
  const spine=new THREE.Mesh(new THREE.CylinderGeometry(0.09,0.09,226,8),cyan);spine.position.y=-1;g.add(spine);
  for(let y=-100;y<=110;y+=15){const d=new THREE.Mesh(new THREE.TorusGeometry(1.6,0.09,6,24).rotateX(Math.PI/2),warm);d.position.y=y;g.add(d);}
  const lights=[];for(const y of[-60,0,60]){const l=new THREE.PointLight(0xfff1e0,0,0,2);l.position.y=y;g.add(l);lights.push(l);}

  // spoke portals (one per spoke, on the equator)
  const portals=[];
  for(let k=0;k<6;k++){
    const th=(k+0.5)*Math.PI/3, rad=V(Math.cos(th),0,Math.sin(th));
    const pg=new THREE.Group();pg.position.copy(rad).multiplyScalar(80.6);pg.rotation.y=Math.atan2(-Math.cos(th),-Math.sin(th));g.add(pg);
    const label=canvasTex(512,160,(x,w,h)=>{x.clearRect(0,0,w,h);x.fillStyle='#e8f6ff';const t='RAYON '+SECTORS[k].toUpperCase();let fs=54;x.font='600 '+fs+'px Sora, system-ui, sans-serif';while(fs>30&&x.measureText(t).width>w-24){fs-=2;x.font='600 '+fs+'px Sora, system-ui, sans-serif';}x.textAlign='center';x.fillText(t,w/2,72);
      x.font='300 34px Sora, system-ui, sans-serif';x.fillStyle='#9fdcf0';x.fillText("ascenseur vers l'anneau",w/2,128);});
    const lm=new THREE.Mesh(new THREE.PlaneGeometry(12,3.75),new THREE.MeshBasicMaterial({map:label,transparent:true,color:new THREE.Color(1.15,1.15,1.15),depthWrite:false}));
    lm.position.set(0,13,3.95);pg.add(lm);   // sur le linteau de mh_portail
    portals.push({k,pos:rad.clone().multiplyScalar(76),rad});
  }
  for(let i=0;i<4560;i++)rnd();   // tirages de l'ancienne texture des jardins : la suite commune ne bouge pas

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
  // ---- pièces Blender
  let detail=null;
  async function equiper(){
    const [{GLTFLoader},{DRACOLoader},f]=await Promise.all([import('three/addons/loaders/GLTFLoader.js'),import('three/addons/loaders/DRACOLoader.js'),fetch(new URL('station/moyeu.json',BASE)).then(q=>q.json())]);
    const draco=new DRACOLoader().setDecoderPath(new URL('libs/draco/gltf/',import.meta.resolve('three/addons/')).href),gl=await new GLTFLoader().setDRACOLoader(draco).loadAsync(new URL('station/moyeu.glb',BASE).href);draco.dispose();
    const tl=new THREE.TextureLoader(),tex=(u,srgb,k)=>{const t=tl.load(new URL(u,BASE).href);t.flipY=false;t.anisotropy=ANISO;t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(k,k);if(srgb)t.colorSpace=THREE.SRGBColorSpace;return t;};
    const VM='ville/materiaux/',alu=tex(VM+'alu_brosse_c.webp',true,0.5),aluN=tex(VM+'alu_brosse_n.webp',false,0.5),bois=tex(VM+'bois_c.webp',true,0.5),boisN=tex(VM+'bois_n.webp',false,0.5),fen=tex(VM+'fenetres_c.webp',true,1),leaf=tex('../tex/leaf_broad.png',true,1);
    leaf.flipY=true;
    // matière Blender → matériau de la page et teinte (linéaire)
    const MAT={mh_blanc:['metal',0.86,0.87,0.86],mh_clair:['metal',0.56,0.575,0.58],mh_gris:['metal',0.3,0.32,0.34],mh_sombre:['metal',0.07,0.078,0.088],mh_orange:['metal',0.62,0.2,0.05],mh_bois:['bois',2.6,2.1,1.6],mh_vitre:['vitre',1,1,1],mh_feuille:['feuille',1.25,1.4,1.0],mh_l_chaud:['lampe',1.9,1.5,1.05],mh_l_froid:['lampe',0.75,1.45,1.7],mh_l_rose:['lampe',1.7,1.05,1.5]};
    const NS=new THREE.Vector2(0.5,-0.5),neuf={
      metal:()=>new THREE.MeshStandardMaterial({map:alu,normalMap:aluN,normalScale:NS,roughness:0.5,metalness:0.25}),
      bois:()=>new THREE.MeshStandardMaterial({map:bois,normalMap:boisN,normalScale:NS,roughness:0.7}),
      vitre:()=>new THREE.MeshStandardMaterial({map:fen,color:0x3a4046,roughness:0.42,metalness:0,emissive:0xffffff,emissiveMap:fen,emissiveIntensity:0.75}),
      feuille:()=>new THREE.MeshStandardMaterial({map:leaf,alphaTest:0.45,side:THREE.DoubleSide,roughness:0.85,emissive:0xf2ffe0,emissiveMap:leaf,emissiveIntensity:0.16}),
      lampe:()=>new THREE.MeshBasicMaterial()};
    const P=new Map();gl.scene.updateMatrixWorld(true);for(const o of gl.scene.children){const L=[];o.traverse(q=>{if(q.isMesh)L.push([q.geometry,q.material.name]);});P.set(o.name,L);}
    // ---- plan d'un sixième, centré sur une porte (angle 0) ; colonnes de 6°
    let a0=77;const R=()=>{a0=a0+0x6D2B79F5|0;let t=Math.imul(a0^a0>>>15,1|a0);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};
    const un=n=>n[Math.floor(R()*n.length)],D=Math.PI/180,X=V(),Y=V(0,1,0),Z=V(),S=[],pose=(nom,deg,y,axe=false,ton=1)=>{const c=Math.cos(deg*D),s=Math.sin(deg*D),r=axe?0:f.rayon;X.set(-s,0,c);Z.set(-c,0,-s);S.push([nom,new THREE.Matrix4().makeBasis(X,Y,Z).setPosition(c*r,y,s*r),ton]);};
    const HJ=f.hauteur_jardin,HM=f.hauteur_mur;
    for(let c=-4;c<=5;c++){const deg=c*6,ac=Math.abs(c);
      for(const y0 of[-58.4,16.4])for(let k=0;k<6;k++)if(ac<=3)pose('mh_jardin_'+un('abc'),deg,y0+k*HJ,false,0.75+R()*0.5);else pose('mh_logement_'+(ac===5?un('ab'):un('abc')),deg,y0+k*HJ);
      if(ac>1)for(let k=0;k<4;k++)pose(un(['mh_mur_a','mh_mur_d','mh_mur_b','mh_mur_b','mh_mur_c']),deg,-16+k*HM);
      for(const y of[-58.8,-16,16,58.2])pose('mh_galerie',deg,y);}
    pose('mh_portail',0,0);for(const d of[-21,21])pose('mh_arche',d,0,true);
    // ---- fusion par matériau
    const grp=new THREE.Group();grp.name='moyeu-detail';let tris=0;const v=V(),n3=new THREE.Matrix3();
    const fondre=(liste,copies)=>{const T={};for(const [nom,m,ton] of liste)for(const [geo,mn] of P.get(nom)||[]){const d=MAT[mn];if(!d)continue;const t=T[d[0]]??={L:[],v:0,i:0};t.L.push([geo,m,d,ton]);t.v+=geo.attributes.position.count;t.i+=geo.index.count;}
      for(const [cle,t] of Object.entries(T)){const p=new Float32Array(t.v*3),nr=new Float32Array(t.v*3),uv=new Float32Array(t.v*2),co=new Float32Array(t.v*3),ix=new Uint32Array(t.i);let kv=0,ki=0;
        for(const [geo,m,d,ton] of t.L){const A=geo.attributes,N=A.position.count,c=A.color;n3.getNormalMatrix(m);
          for(let i=0;i<N;i++){v.fromBufferAttribute(A.position,i).applyMatrix4(m).toArray(p,(kv+i)*3);v.fromBufferAttribute(A.normal,i).applyNormalMatrix(n3).toArray(nr,(kv+i)*3);uv[(kv+i)*2]=A.uv.getX(i);uv[(kv+i)*2+1]=A.uv.getY(i);
            const o=cle==='lampe'?1:(cle==='feuille'?ton:1)*(!c?1:cle==='feuille'?0.5+0.5*c.getX(i):(0.22+0.78*c.getX(i))*(1-0.2*c.getY(i)));for(let q=0;q<3;q++)co[(kv+i)*3+q]=d[q+1]*o;}
          for(let i=0;i<geo.index.count;i++)ix[ki+i]=geo.index.getX(i)+kv;kv+=N;ki+=geo.index.count;}
        const g2=new THREE.BufferGeometry();for(const [n,a,k] of[['position',p,3],['normal',nr,3],['uv',uv,2],['color',co,3]])g2.setAttribute(n,new THREE.BufferAttribute(a,k));g2.setIndex(new THREE.BufferAttribute(ix,1));
        const mat=neuf[cle]();mat.vertexColors=true;const im=new THREE.InstancedMesh(g2,cleUnique(mat,'moyeu'),copies.length);copies.forEach((a,i)=>im.setMatrixAt(i,new THREE.Matrix4().makeRotationY(-a)));
        im.name='moyeu:'+cle;im.frustumCulled=false;im.receiveShadow=cle!=='lampe';im.castShadow=false;grp.add(im);tris+=t.i/3*copies.length;}};
    fondre(S,[0,1,2,3,4,5].map(k=>(k+0.5)*Math.PI/3));fondre([['mh_coupole',new THREE.Matrix4(),1],['mh_cone',new THREE.Matrix4(),1]],[0]);
    g.add(grp);detail=grp;console.info('Moyeu',{appels:grp.children.length,tris:Math.round(tris)});return grp;}
  function V(x=0,y=0,z=0){return new THREE.Vector3(x,y,z);}
  return {group:g,portals,lights,update,equiper,get detail(){return detail;}};
}
