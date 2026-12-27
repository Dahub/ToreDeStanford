// Fusion des petits maillages fixes. Le processeur paie chaque objet dessiné, à chaque passe (vue, ombre, occlusion,
// miroir) : ≈ 13 µs mesurés en WebGPU, quelle que soit sa taille. Les pièces d'un même groupe qui ne bougent pas les
// unes par rapport aux autres et partagent matériau et réglages d'ombre deviennent un seul maillage, de même image.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const fixe=o=>o.isMesh&&!o.isInstancedMesh&&!o.isBatchedMesh&&!o.isSkinnedMesh&&!o.children.length&&!Array.isArray(o.material)&&o.visible&&!o.userData.mobile;
const cle=o=>[o.material.uuid,o.castShadow,o.receiveShadow,o.layers.mask,o.renderOrder,o.frustumCulled,!!o.userData.noAO,!!o.geometry.index,Object.keys(o.geometry.attributes).sort()].join('|');
// fusionne les enfants directs de g (sont laissés : les sous-groupes, qui peuvent bouger, et les maillages marqués userData.mobile) ; renvoie g
export function fusionner(g){
  const par=new Map();for(const o of g.children)if(fixe(o)){const k=cle(o);(par.get(k)||par.set(k,[]).get(k)).push(o);}
  for(const L of par.values()){if(L.length<2)continue;
    const geo=mergeGeometries(L.map(o=>{if(o.matrixAutoUpdate)o.updateMatrix();return o.geometry.clone().applyMatrix4(o.matrix);}));if(!geo)continue;
    const a=L[0],m=new THREE.Mesh(geo,a.material);m.name=a.name;m.castShadow=a.castShadow;m.receiveShadow=a.receiveShadow;m.layers.mask=a.layers.mask;
    m.renderOrder=a.renderOrder;m.frustumCulled=a.frustumCulled;Object.assign(m.userData,a.userData);geo.computeBoundingSphere();
    for(const o of L)g.remove(o);g.add(m);}
  return g;}
