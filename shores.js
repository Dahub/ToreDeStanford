// Rivages : enrochements le long des champs, blocs sur les berges raides, galets et bois flotté
// sur les bancs de gravier, plage, ponton et barques au bout du lac.
import * as THREE from 'three';
import { fusionner } from './fusion.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {SEC,WATER,LAKE,zoneW,heightAt,riverY,riverHalf,bankSide,towerD,lakeE,wrapS} from './zones.js';

function rng(seed){let a=seed|0;return()=>{a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}

// irregular stone: a subdivided icosahedron pushed around by a few random lobes, flattened
function stoneGeo(seed,flat,detail=1){const r=rng(seed),g=new THREE.IcosahedronGeometry(1,detail),p=g.attributes.position,v=new THREE.Vector3();
  const lobes=[...Array(6)].map(()=>[new THREE.Vector3(r()-0.5,r()-0.5,r()-0.5).normalize(),0.15+r()*0.25]);
  for(let i=0;i<p.count;i++){v.fromBufferAttribute(p,i);const n=v.clone().normalize();let d=1;for(const [l,a] of lobes)d+=a*Math.max(0,n.dot(l))**3;
    d+=0.06*Math.sin(n.x*9+seed)*Math.sin(n.z*7);v.copy(n).multiplyScalar(d);v.y*=flat;if(v.y<-0.2*flat)v.y=-0.2*flat+(v.y+0.2*flat)*0.3;p.setXYZ(i,v.x,v.y,v.z);}
  g.computeVertexNormals();return g;}

// small clinker-built boat hull: U-shaped sections along the length, pointed bow, square stern
export function hullGeo(L,W,D){const N=24,M=10,pos=[],idx=[];
  for(let i=0;i<=N;i++){const u=i/N,x=(u-0.5)*L,bow=Math.max(0,(u-0.55)/0.45),w=W/2*(1-bow*bow)*(u<0.06?0.85+u*2.5:1),d=D*(1-0.25*bow);
    for(let j=0;j<=M;j++){const a=(j/M-0.5)*Math.PI;pos.push(x,-d*Math.cos(a)+D*0.15*bow*bow,w*Math.sin(a));}}
  for(let i=0;i<N;i++)for(let j=0;j<M;j++){const a=i*(M+1)+j,b=a+M+1;idx.push(a,b,a+1,a+1,b,b+1);}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setIndex(idx);g.computeVertexNormals();return g;}

export function buildShores({root,mtx,T,addFill,addCirc,addRect,addRamp,rnd,canvasTex}){
  const r=rng(4411),box=new THREE.BoxGeometry(1,1,1);
  const stoneT=T('tex/g/mossy_rock_diff.jpg',true,2,1),stoneN=T('tex/g/mossy_rock_nor_gl.jpg',false,2,1);
  const ripM=addFill(new THREE.MeshStandardMaterial({map:stoneT,normalMap:stoneN,color:0xd8d4cc,roughness:0.92}));
  const boulM=addFill(new THREE.MeshStandardMaterial({map:stoneT,normalMap:stoneN,color:0xc2bcb0,roughness:0.95}));
  const pebM=addFill(new THREE.MeshStandardMaterial({color:0xffffff,roughness:0.8}));
  const driftM=addFill(new THREE.MeshStandardMaterial({color:0x9a8e80,roughness:0.95}));
  const geos=[stoneGeo(1,0.62),stoneGeo(2,0.5),stoneGeo(3,0.7)];
  const L={rip:[[],[],[]],boul:[[],[],[]],peb:[],pebC:[],drift:[]};
  const bridges=[0.25,0.65,1.1,1.55].map(o=>2*SEC+o*SEC).concat([0.2,1.27,1.86].map(o=>4*SEC+o*SEC));
  const nearBridge=s=>bridges.some(b=>Math.abs(b-s)<6);
  const M4=new THREE.Matrix4(),Q=new THREE.Quaternion(),E=new THREE.Euler();
  const place=(s,y,lift,sc,sy,rot)=>{const m=mtx(s,y,lift,sc,sc*sy,sc,rot).clone();return m;};
  // farmland: riprap on the outside of bends, a band of stones down the bank face
  for(let s=2*SEC+70;s<4*SEC-70;s+=0.7){const z=zoneW(s);if(z.a<0.8||nearBridge(s))continue;const yr=riverY(s),hw=riverHalf(z,s);
    for(const sg of[-1,1]){const bk=bankSide(s,yr+sg*hw);if(bk.cut<0.3||r()>bk.cut+0.15)continue;if(towerD(s,yr+sg*hw)<26)continue;
      for(let q=0;q<2;q++){const dr=hw*(0.84+0.06*q)+r()*0.9,y=yr+sg*dr,h=heightAt(s,y),sc=0.32+r()*0.4;L.rip[(r()*3)|0].push(place(s+r()*0.4,y,h-0.12*sc,sc,1,r()*6.28));}}}
  // nature: boulders on cut banks, pebbles and driftwood on the gravel bars
  for(let s=4*SEC+40;s<6*SEC-40;s+=0.55){const z=zoneW(s);if(z.n<0.7||nearBridge(s))continue;const yr=riverY(s),hw=riverHalf(z,s);
    for(const sg of[-1,1]){const yb=yr+sg*hw,bk=bankSide(s,yb);if(towerD(s,yb)<22)continue;if(lakeE(s,yb)<1.5)continue;
      if(bk.cut>0.35&&r()<0.16){const dr=hw*(0.8+0.25*r()),y=yr+sg*dr,h=heightAt(s,y),sc=0.45+Math.pow(r(),2)*1.3;L.boul[(r()*3)|0].push(place(s,y,h-0.25*sc,sc,0.8,r()*6.28));if(sc>0.8)addCirc(s,y,sc*0.8,h+sc*0.6);}
      if(bk.bar>0.35){for(let q=0;q<4;q++){if(r()>bk.bar)continue;const dr=hw*(0.42+0.62*r()),y=yr+sg*dr,h=heightAt(s,y);if(h<WATER-0.5)continue;
          const sc=0.04+Math.pow(r(),3)*0.2;L.peb.push(place(s+r()*0.5,y,h-0.02,sc,0.55,r()*6.28));const c=0.2+r()*0.28,w=r();L.pebC.push(new THREE.Color(c*(1.02+0.1*w),c*(0.98+0.04*w),c*(0.9-0.05*w)));}
        if(r()<0.012){const dr=hw*(0.55+0.4*r()),y=yr+sg*dr,h=heightAt(s,y);if(h>WATER-0.2)L.drift.push([s,y,h,2.5+r()*4,0.12+r()*0.15,r()*6.28]);}}}}
  // lake: stones along the far shore, driftwood on the beach
  for(let i=0;i<500;i++){const a=r()*Math.PI*2,e=0.86+r()*0.2,s=LAKE.s+Math.cos(a)*LAKE.a*Math.sqrt(e),y=LAKE.y+Math.sin(a)*LAKE.b*Math.sqrt(e);
    if(Math.cos(a)>0.55)continue;const h=heightAt(s,y),sc=0.2+Math.pow(r(),2)*0.9;L.boul[(r()*3)|0].push(place(s,y,h-0.2*sc,sc,0.75,r()*6.28));}
  for(let i=0;i<7;i++){const s=LAKE.s+LAKE.a*(0.9+r()*0.25),y=LAKE.y+(r()-0.5)*LAKE.b*0.9,h=heightAt(s,y);L.drift.push([s,y,h,2+r()*3.5,0.1+r()*0.12,r()*6.28]);}
  const inst=(geo,mat,list,shadow=true)=>{if(!list.length)return null;const im=new THREE.InstancedMesh(geo,mat,list.length);list.forEach((m,i)=>im.setMatrixAt(i,m));im.castShadow=shadow;im.receiveShadow=true;im.computeBoundingSphere();root.add(im);return im;};
  geos.forEach((g,i)=>{inst(g,ripM,L.rip[i]);inst(g,boulM,L.boul[i]);});
  const pe=inst(stoneGeo(7,0.6,0),pebM,L.peb,false);if(pe){pe.layers.set(1);pe.userData.noAO=true;}if(pe){L.pebC.forEach((c,i)=>pe.setColorAt(i,c));pe.instanceColor.needsUpdate=true;}
  {const dg=mergeGeometries([new THREE.CylinderGeometry(0.75,1,1,7,1).rotateZ(Math.PI/2),new THREE.CylinderGeometry(0.3,0.45,0.45,5,1).rotateZ(0.9).translate(0.2,0.3,0.4)]);
   inst(dg,driftM,L.drift.map(d=>mtx(d[0],d[1],d[2]+d[4]*0.5,d[3],d[4]*2,d[4]*2,d[5]).clone()));}

  // ---------- lake: wooden jetty with moored rowing boats ----------
  const boats=[];
  {const plankT=canvasTex(256,256,(x,w,h)=>{x.fillStyle='#6d5038';x.fillRect(0,0,w,h);for(let i=0;i<16;i++){const c=90+rnd()*40|0;x.fillStyle=`rgb(${c},${c*0.72|0},${c*0.5|0})`;x.fillRect(i*16+1,0,14,h);}
      for(let i=0;i<500;i++){x.fillStyle='rgba(30,20,12,0.25)';x.fillRect(rnd()*w,rnd()*h,1,10+rnd()*30);}});plankT.repeat.set(1,6);
    const deckM=addFill(new THREE.MeshStandardMaterial({map:plankT,roughness:0.85}));const postM=addFill(new THREE.MeshStandardMaterial({color:0x4b3a2c,roughness:0.9}));
    const DH=WATER+1.05,s1=LAKE.s+LAKE.a*0.99,s0=LAKE.s+LAKE.a*0.8,yc=LAKE.y,len=s1-s0;
    const g=new THREE.Group();root.add(g);const put=(mat,s,y,h,a,b,c)=>{const m=new THREE.Mesh(box,mat);m.matrixAutoUpdate=false;m.matrix.copy(mtx(s,y,h,a,b,c));m.castShadow=m.receiveShadow=true;g.add(m);};
    put(deckM,(s0+s1)/2,yc,DH-0.08,len,0.16,2.4);put(deckM,s0+3,yc,DH-0.08,6,0.16,6);
    for(let s=s0;s<=s1;s+=2.5)for(const e of[-1,1]){const gh=heightAt(s,yc+e*1.1);put(postM,s,yc+e*1.15,(gh-0.6+DH)/2,0.2,DH-gh+0.6,0.2);}
    for(const e of[-1,1]){put(postM,(s0+s1)/2,yc+e*1.17,DH+0.9,len,0.07,0.07);for(let s=s0+0.1;s<=s1;s+=2.5)put(postM,s,yc+e*1.17,DH+0.45,0.07,0.9,0.07);}
    addRect(s0,s1,yc-1.2,yc+1.2,DH,DH-0.5);addRect(s0,s0+6,yc-3,yc+3,DH,DH-0.5);
    for(const e of[-1,1])addRect(s0+6,s1,yc+e*1.2-0.05,yc+e*1.2+0.05,DH+1.0,DH);
    const gl=heightAt(s1+4,yc);addRamp(s1-0.2,s1+4,yc-1.2,yc+1.2,DH,Math.max(gl,DH-1.2));put(deckM,s1+2,yc,(DH+gl)/2-0.05,4.4,0.14,2.4);fusionner(g);
    // boats
    const hull=hullGeo(4.2,1.35,0.55),paints=[0xe9e6df,0x2f4a63,0xa4472f,0x3d5e3a];
    for(let i=0;i<4;i++){const b=new THREE.Group();b.matrixAutoUpdate=false;root.add(b);const col=paints[i%4];
      const hm=new THREE.Mesh(hull,addFill(new THREE.MeshStandardMaterial({color:col,roughness:0.55,side:THREE.DoubleSide})));hm.castShadow=true;b.add(hm);
      const rim=new THREE.Mesh(box,deckM);rim.scale.set(3.6,0.06,0.08);for(const e of[-1,1]){const m=rim.clone();m.position.set(-0.1,0.02,e*0.63);b.add(m);}
      for(const x of[-0.9,0.4]){const st=new THREE.Mesh(box,deckM);st.scale.set(0.3,0.05,1.2);st.position.set(x,-0.12,0);b.add(st);}
      const oar=new THREE.Mesh(box,deckM);oar.scale.set(2.6,0.04,0.06);oar.position.set(-0.2,0.0,0.25);oar.rotation.y=0.1;b.add(oar);fusionner(b);
      const beached=i===3,s=beached?s1+6:s0+3+i*4.6,y=beached?yc+5:yc+(i%2?2.4:-2.4);boats.push({b,s,y,beached,rot:beached?0.4:(r()-0.5)*0.15,ph:r()*6});}
  }
  function update(t){for(const o of boats){const h=o.beached?heightAt(o.s,o.y)+0.38:WATER+0.18+0.03*Math.sin(t*0.9+o.ph);
      o.b.matrix.copy(mtx(o.s,o.y,h,1,1,1,o.rot));if(!o.beached)o.b.matrix.multiply(M4.makeRotationFromEuler(E.set(0.03*Math.sin(t*0.7+o.ph),0,0.02*Math.sin(t*0.8+o.ph*2))));else o.b.matrix.multiply(M4.makeRotationX(0.12));}}
  return {update,count:L.rip.flat().length+L.boul.flat().length+L.peb.length};
}
