// Canal de la ville : murs de quai en pierre de taille, escaliers vers des pontons, bornes d'amarrage, bateaux à quai.
import * as THREE from 'three';
import {FLOOR,SEC,WATER,zoneW,riverY,riverHalf,towerD} from './zones.js';
import {hullGeo} from './shores.js';

export const CT0=55,CT1=2*SEC-55;
export const bridgeS=(()=>{const b=[];for(let s=CT0+70;s<CT1-40;s+=118)b.push(s);return b;})();
// stairs from the quay down to a landing just above the water, alternating sides
export const canalStairs=(()=>{const L=[];let side=1;for(let s=CT0+130;s<CT1-60;s+=150){const s1=s+29;if(bridgeS.some(b=>Math.abs(b-s1)<14)||towerD(s1,riverY(s1))<40)continue;L.push({s:s1,side});side=-side;}return L;})();

export function buildCanal({plan,root,mtx,addFill,addRect,addRamp,addCirc,canvasTex,rnd}){
  const box=new THREE.BoxGeometry(1,1,1);
  // ashlar texture: courses of dressed blocks, darker and greener near the waterline
  const H0=0.05,H1=-2.85,wl=(WATER-H1)/(H0-H1);
  const ash=canvasTex(512,512,(x,w,h)=>{x.fillStyle='#b8b0a2';x.fillRect(0,0,w,h);const rows=8,rh=h/rows;
    for(let r=0;r<rows;r++){let px=-(r%2)*40;while(px<w){const bw=70+rnd()*60,c=150+rnd()*45|0;x.fillStyle=`rgb(${c},${c*0.95|0},${c*0.86|0})`;x.fillRect(px+2,r*rh+2,bw-4,rh-4);
        for(let i=0;i<40;i++){x.fillStyle=`rgba(60,55,45,${rnd()*0.12})`;x.fillRect(px+rnd()*bw,r*rh+rnd()*rh,2+rnd()*4,2+rnd()*4);}px+=bw;}}
    const yW=h*(1-wl);const g=x.createLinearGradient(0,yW-50,0,h);g.addColorStop(0,'rgba(40,52,30,0)');g.addColorStop(0.2,'rgba(40,52,30,0.55)');g.addColorStop(0.45,'rgba(28,36,22,0.7)');g.addColorStop(1,'rgba(20,26,18,0.85)');
    x.fillStyle=g;x.fillRect(0,yW-50,w,h-yW+50);x.fillStyle='rgba(20,22,18,0.35)';for(let i=0;i<120;i++)x.fillRect(rnd()*w,yW+rnd()*30-30,1+rnd()*2,20+rnd()*50);});
  ash.wrapS=ash.wrapT=THREE.RepeatWrapping;
  const wallM=addFill(new THREE.MeshStandardMaterial({map:ash,roughness:0.85,side:THREE.DoubleSide}));
  // quay walls as ribbons following the canal on both sides
  for(const sg of[-1,1]){const pos=[],uv=[],idx=[];let n=0;
    for(let s=CT0+8;s<=CT1-8;s+=2){const z=zoneW(s);const y=riverY(s)+sg*(riverHalf(z,s)-0.32),phi=s/FLOOR,c=Math.cos(phi),sn=Math.sin(phi);
      for(const h of[H0,H1]){pos.push(c*(FLOOR-h),y,sn*(FLOOR-h));uv.push(s/5.5,(h-H1)/(H0-H1));}
      if(n>0){const a=(n-1)*2;idx.push(a,a+2,a+1,a+1,a+2,a+3);}n++;}
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(idx);g.computeVertexNormals();
    const m=new THREE.Mesh(g,wallM);m.receiveShadow=true;root.add(m);}
  // stairs down to timber landings, with moored launches
  const stone=addFill(new THREE.MeshStandardMaterial({color:0xb9b3a7,roughness:0.8}));
  const metal=addFill(new THREE.MeshStandardMaterial({color:0x2e3338,metalness:0.6,roughness:0.4}));
  const timber=addFill(new THREE.MeshStandardMaterial({color:0x6d5038,roughness:0.85}));
  const steps=[],decks=[],posts=[],bollards=[];
  const LH=WATER+0.32;
  for(const st of canalStairs){const s=st.s,sg=st.side,z=zoneW(s),hw=riverHalf(z,s),yr=riverY(s),yw=yr+sg*(hw-0.32),yc=yw-sg*0.85,n=4,L=1.3;
    for(let i=0;i<n;i++){const hh=-(i+1)*(-LH)/n,top=0-(i+1)*(0-LH)/n;steps.push(mtx(s-0.65+L*(i+0.5)/n,yc,top-0.2,L/n+0.02,0.4,1.6).clone());}
    addRamp(s-0.65,s+0.65,yc-0.8,yc+0.8,0,LH);
    // stone landing at the head of the stair, bridging the quay edge
    {const ya=Math.min(yw+sg*0.45,yc-sg*0.8),yb=Math.max(yw+sg*0.45,yc-sg*0.8);addRect(s-1.7,s-0.6,ya,yb,0.02,-0.6);steps.push(mtx(s-1.15,(ya+yb)/2,-0.16,1.1,0.36,yb-ya).clone());}
    decks.push(mtx(s+0.65+3,yc,LH-0.06,6,0.12,1.6).clone());addRect(s+0.65,s+6.65,yc-0.8,yc+0.8,LH,LH-0.5);
    for(const x of[s+1,s+3.6,s+6.4])posts.push(mtx(x,yc-sg*0.8,(LH+0.9-2.9)/2,0.18,LH+2.9+0.9,0.18).clone());
    addRect(s+0.65,s+6.65,yc-sg*0.86-0.05,yc-sg*0.86+0.05,LH+1.0,LH);addRect(s+6.6,s+6.75,yc-0.8,yc+0.8,LH+1.0,LH);}
  // bollards along both quays
  for(let s=CT0+14;s<CT1-14;s+=11){const z=zoneW(s);if(z.c<0.95||bridgeS.some(b=>Math.abs(b-s)<5)||towerD(s,riverY(s))<24)continue;
    for(const sg of[-1,1]){if(canalStairs.some(c=>c.side===sg&&Math.abs(c.s-s)<4))continue;const y=riverY(s)+sg*(riverHalf(z,s)+0.25);if(plan.streetD(s,y)<1.3)continue;bollards.push(mtx(s,y,0.22,1,1,1).clone());addCirc(s,y,0.2,0.75);}}
  const inst=(geo,mat,list)=>{const im=new THREE.InstancedMesh(geo,mat,list.length);list.forEach((m,i)=>im.setMatrixAt(i,m));im.castShadow=im.receiveShadow=true;im.computeBoundingSphere();root.add(im);};
  inst(box,stone,steps);inst(box,timber,decks);inst(box,timber,posts);
  const bolG=new THREE.CylinderGeometry(0.12,0.16,0.5,12).translate(0,0,0);const capG=new THREE.SphereGeometry(0.15,12,6,0,Math.PI*2,0,Math.PI/2).translate(0,0.25,0);
  inst(bolG,metal,bollards);inst(capG,metal,bollards);
  // moored electric launches: white hull, teak deck, small canopy
  const hull=hullGeo(5.6,1.8,0.7),white=addFill(new THREE.MeshStandardMaterial({color:0xeeece6,roughness:0.35,side:THREE.DoubleSide})),
    canvasM=addFill(new THREE.MeshStandardMaterial({color:0x2f4a63,roughness:0.8,side:THREE.DoubleSide}));
  const hulls=[],tops=[],seats=[],canopies=[];
  const moor=(s,y,rot)=>{const h=WATER+0.22;hulls.push(mtx(s,y,h,1,1,1,rot).clone());tops.push(mtx(s,y,h+0.02,4.6,0.05,1.5,rot).clone());
    seats.push(mtx(s,y,h+0.25,2.2,0.4,1.4,rot).clone());canopies.push(mtx(s-0.4,y,h+1.55,2.6,0.05,1.75,rot).clone());};
  for(const st of canalStairs){const z=zoneW(st.s),hw=riverHalf(z,st.s),yr=riverY(st.s);moor(st.s+3.8,yr+st.side*(hw-0.32)-st.side*2.85,0);}
  for(let s=CT0+60;s<CT1-60;s+=47){if(rnd()<0.6)continue;const z=zoneW(s);if(z.c<0.95||bridgeS.some(b=>Math.abs(b-s)<10)||canalStairs.some(c=>Math.abs(c.s-s)<12))continue;
    const sg=rnd()<0.5?-1:1;if([-3,0,3].some(d=>plan.streetD(s+d,riverY(s+d)+sg*5)<1.6))continue;moor(s,riverY(s)+sg*(riverHalf(z,s)-1.3),0);}
  inst(hull,white,hulls);inst(box,timber,tops);inst(box,white,seats);inst(box,canvasM,canopies);
}
