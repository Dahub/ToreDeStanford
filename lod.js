// Niveaux de détail le long de l'anneau : chaque tronçon bascule entre sa version proche et sa version lointaine
// selon la distance (le long de l'anneau) au promeneur. Sans promeneur (vue extérieure), tout est en version lointaine.
import * as THREE from 'three';
import {C,FLOOR} from './zones.js';

const items=[];
// near/far: lists of objects shown when the viewer is within r metres of the stretch [s-half, s+half], or beyond
export function register(s,half,r,near,far=[]){const it={s,half,r,near,far,state:null};items.push(it);apply(it,false);return it;}
function apply(it,n){if(it.state===n)return;it.state=n;for(const m of it.near)m.visible=n;for(const m of it.far)m.visible=!n;}
// near version built on demand: until preparer() gives it, `attend` keeps the far version on screen
export function preparer(it,near){it.near=near;it.attend=false;it.state=null;apply(it,false);}
export function update(player){
  for(const it of items){let n=false;if(player){let d=Math.abs(player.s-it.s);d=Math.min(d,C-d);n=d<it.r+it.half;}apply(it,n&&!it.attend);}
}
// ring position (s) of a point in station-local coordinates
export const sOf=(x,z)=>{let s=Math.atan2(z,x)*FLOOR;if(s<0)s+=C;return s;};

// split an instanced mesh into nch stretches along the ring, each drawn only within r metres (or always, r=Infinity)
export function chunkify(mesh,nch,r,far=null){
  const parent=mesh.parent,n=mesh.count,a=mesh.instanceMatrix.array,ch=C/nch,groups=Array.from({length:nch},()=>[]);
  for(let i=0;i<n;i++){const s=sOf(a[i*16+12],a[i*16+14]);groups[Math.min(nch-1,Math.floor(s/ch))].push(i);}
  const out=[];
  for(let g=0;g<nch;g++){const L=groups[g];if(!L.length)continue;
    const m=new THREE.InstancedMesh(mesh.geometry,mesh.material,L.length);
    L.forEach((i,j)=>{m.instanceMatrix.array.set(a.subarray(i*16,i*16+16),j*16);});
    if(mesh.instanceColor){const c=mesh.instanceColor.array;m.instanceColor=new THREE.InstancedBufferAttribute(new Float32Array(L.length*3),3);L.forEach((i,j)=>m.instanceColor.array.set(c.subarray(i*3,i*3+3),j*3));}
    m.castShadow=mesh.castShadow;m.receiveShadow=mesh.receiveShadow;m.layers.mask=mesh.layers.mask;m.renderOrder=mesh.renderOrder;Object.assign(m.userData,mesh.userData);
    m.position.copy(mesh.position);m.quaternion.copy(mesh.quaternion);m.scale.copy(mesh.scale);m.matrixAutoUpdate=mesh.matrixAutoUpdate;m.matrix.copy(mesh.matrix);
    m.computeBoundingSphere();parent.add(m);out.push(m);
    if(r<Infinity)register((g+0.5)*ch,ch/2,r,[m],far?[far(m)]:[]);}
  parent.remove(mesh);mesh.dispose();
  return out;
}

// a light stand-in for a crown of leaf cards: one card in k, enlarged to keep the same leaf area
export function thinCards(geo,k){
  const idx=geo.index.array,P=geo.attributes.position,Nn=geo.attributes.normal,U=geo.attributes.uv,nc=idx.length/6;
  const K=geo.attributes.color,pos=[],nor=[],uv=[],col=[],ind=[],f=Math.sqrt(k)*0.92,c=new THREE.Vector3(),v=new THREE.Vector3();
  for(let q=0;q<nc;q+=k){const vs=[...new Set(Array.from(idx.subarray(q*6,q*6+6)))];c.set(0,0,0);for(const i of vs)c.add(v.fromBufferAttribute(P,i));c.multiplyScalar(1/vs.length);
    const base=pos.length/3,map=new Map();vs.forEach((i,j)=>{map.set(i,base+j);v.fromBufferAttribute(P,i).sub(c).multiplyScalar(f).add(c);pos.push(v.x,v.y,v.z);nor.push(Nn.getX(i),Nn.getY(i),Nn.getZ(i));uv.push(U.getX(i),U.getY(i));if(K)col.push(K.getX(i),K.getY(i),K.getZ(i));});
    for(let t=0;t<6;t++)ind.push(map.get(idx[q*6+t]));}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('normal',new THREE.Float32BufferAttribute(nor,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));if(K)g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));g.setIndex(ind);g.computeBoundingSphere();return g;
}
