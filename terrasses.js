// =====================================================================================================================
// Murs en terrasses de la ville (docs/ville-verre.md § 5, lot « Murs en terrasses ») : les modules Blender de
// modeles/ville/terrasses/terrasses.glb (blender/ville_terrasses.py) posés le long des logements des terrasses murales
// (interior.js, terraceHomes), une travée de 3 m après l'autre, une fois le kit de la ville chargé (ses matériaux).
//  · secteur Ville : immeubles en gradins de métal et de verre (murs-rideaux, verre fumé, lames, loggias), garde-corps
//    de verre à LED ou jardins suspendus, refends d'aluminium entre deux immeubles, halls vitrés sur la rue ;
//  · Bas-Quartiers : carrelage, cages de fenêtre, auvents, climatiseurs, linge, caissons lumineux, boutiques ;
//  · lisières : les immeubles laissent place, sur les 600 derniers mètres, à des murs de pierre sèche plantés ;
//  · un « immeuble » couvre 2 à 4 niveaux sur 30 à 80 m (même façade, même teinte) : le mur ne se lit plus comme des
//    gradins de stade.
// Rendu : version proche (une BatchedMesh par matériau et par tronçon de PAS m et par côté, près du promeneur) et
// lointaine (géométrie fusionnée par matériau et par tronçon), basculées par distance (s, y, h) au promeneur.
// Tirages au hasard privés (graine fixe) : la suite commune rnd du diorama n'est pas touchée.
// =====================================================================================================================
import * as THREE from 'three';
import {SEC,C,dS,sm} from './zones.js';

const PAS=500, R_PROCHE=120, R_LOIN=140, R_OMBRE=60;   // tronçons ; bascule proche ↔ lointaine (m, avec hystérésis) ; ombres portées
// version lointaine : moins de matériaux (chaque matériau d'un tronçon est un appel de dessin) ; null = pièce omise
const LOIN={ville_vitre_claire:null,ville_neon_cyan:'ville_neon_blanc',ville_plastique:null,ville_bache:'ville_tole_ondulee',ville_fenetre_boutique:'ville_fenetre_logement',ville_granit:'ville_beton_clair'};
const BASE=new URL('./modeles/ville/terrasses/',import.meta.url);

// hasard privé reproductible
function hasard(g){let a=(g>>>0)^0x9e3779b9;return ()=>{a|=0;a=(a+0x6d2b79f5)|0;let t=Math.imul(a^(a>>>15),1|a);t=(t+Math.imul(t^(t>>>7),61|t))^t;return((t^(t>>>14))>>>0)/4294967296;};}
const h2=(i,j,k=0)=>{const s=Math.sin(i*127.1+j*311.7+k*74.7)*43758.5453;return s-Math.floor(s);};

// glTF → Map(nom → [{geometrie, materiau}]) ; matériaux : bibliothèque du kit (par nom), ou ceux de la page (extra)
async function charger(url,kit,extra){
  const [{GLTFLoader},{DRACOLoader}]=await Promise.all([import('three/addons/loaders/GLTFLoader.js'),import('three/addons/loaders/DRACOLoader.js')]);
  const draco=new DRACOLoader().setDecoderPath(new URL('libs/draco/gltf/',import.meta.resolve('three/addons/')).href);
  const g=await new GLTFLoader().setDRACOLoader(draco).loadAsync(url);draco.dispose();
  g.scene.updateMatrixWorld(true);const out=new Map(),repli=kit.materiaux.get('ville_alu_sombre');
  for(const node of g.scene.children){const parts=[];
    node.traverse(o=>{if(!o.isMesh)return;let geo=o.geometry;const rel=new THREE.Matrix4().copy(node.matrixWorld).invert().multiply(o.matrixWorld);
      if(!rel.equals(new THREE.Matrix4()))geo=geo.clone().applyMatrix4(rel);
      if(!geo.attributes.color){const n=geo.attributes.position.count,c=new Float32Array(n*3);for(let i=0;i<n;i++)c[i*3]=1;geo.setAttribute('color',new THREE.BufferAttribute(c,3));}
      if(!geo.attributes.uv)geo.setAttribute('uv',new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count*2),2));
      geo.computeBoundingSphere();const nm=o.material?.name||'';
      parts.push({geometrie:geo,materiau:extra[nm]||kit.materiaux.get(nm)||(console.warn('terrasses : matériau inconnu',nm),repli)});});
    if(parts.length)out.set(node.name,parts);}
  return out;}

// ---------------------------------------------------------------------------------------------------------------------
// homes : logements gardés (interior.js) {s0, w, base, k, side, yF, yFront, dp, near}
// niveaux : {NCT, CT0, CT1, debut(k), fin(k)} ; mobilier : {bac:[{s,y,h}], transat:[{s,y,h,rot}], parasol:[{s,y,h,rot,c}]}
export async function poserTerrasses({root,kit,homes,mobilier,niveaux,mtx,addFill,T,addRect}){
  // obstacle en saillie devant une façade (côté side, plan |y| = yf, profondeur d vers la ville, de h0 à h1)
  const saillie=(s0,s1,side,yf,d,h0,h1)=>{if(!addRect)return;const a=yf-d,b=yf;addRect(s0,s1,side>0?a:-b,side>0?b:-a,h1,h0);};
  const t0=performance.now();
  // matériaux de la page : feuillage des jardins suspendus, pierre sèche des lisières (comme les terrasses agricoles)
  const feuille=addFill(new THREE.MeshStandardMaterial({map:T('tex/leaf_broad.png',true),alphaTest:0.45,side:THREE.DoubleSide,roughness:0.85,color:0xc8d8b8}));
  feuille.name='terrasse_feuillage';
  const pierre=addFill(new THREE.MeshStandardMaterial({map:T('tex/f/stacked_stone_wall.jpg',true,1/2.6,1/1.4),normalMap:T('tex/f/stacked_stone_wall_nor.jpg',false,1/2.6,1/1.4),color:0xe6ddd0,roughness:0.95}));
  pierre.name='terrasse_pierre';
  const geos=await charger(new URL('terrasses.glb',BASE).href,kit,{terrasse_feuillage:feuille,terrasse_pierre:pierre});
  const has=n=>geos.has(n);
  for(const n of['v_rideau','b_cages','j_mur','g_verre'])if(!has(n))throw new Error('terrasses.glb : module absent '+n);

  // ---- styles des immeubles : un immeuble = une cellule de 30 à 80 m sur une bande de 2 à 4 niveaux
  const {CT0,CT1}=niveaux;
  const V_STY=[['v_rideau','g_verre'],['v_sombre','g_verre_sombre'],['v_lames','g_verre'],['v_loggia','g_verre'],['v_rideau','g_bac'],['v_sombre','g_bac'],['v_lames','g_bac']];
  const V_POIDS=[0.22,0.2,0.14,0.12,0.14,0.1,0.08];
  const B_FAC=['b_cages','b_cage_bas','b_simple'];
  const VERRES=[[0.78,0.86,0.92],[0.62,0.7,0.74],[0.86,0.8,0.68],[0.7,0.8,0.78],[0.8,0.8,0.84]];
  const CARREAUX=[[1.05,1.05,1.02],[1.2,1.1,0.92],[0.92,0.98,1.06],[1.15,1.0,0.98],[0.85,0.85,0.86],[1.1,1.1,0.95],[1.25,1.22,1.15]];
  // métal de l'immeuble : argent, graphite (aluminium sombre), bronze, blanc
  const METAUX=[[1,1,1.02,null],[0.9,0.9,0.92,{ville_alu:'ville_alu_sombre'}],[1.15,0.86,0.6,null],[1.25,1.25,1.25,null]],M_POIDS=[0.4,0.3,0.15,0.15];
  const TOLES=[[0.35,0.5,0.62],[0.4,0.55,0.42],[0.62,0.36,0.26],[0.6,0.62,0.6],[0.75,0.72,0.6]];
  const LINGE=[[0.9,0.9,0.88],[0.85,0.3,0.3],[0.3,0.45,0.8],[0.95,0.8,0.3],[0.4,0.7,0.5],[0.85,0.55,0.75],[0.2,0.22,0.26]];
  const choisir=(r,P)=>{let a=0;for(let i=0;i<P.length;i++){a+=P[i];if(r<a)return i;}return P.length-1;};
  // bandes de niveaux (2 à 4) et longueur des cellules, par côté et par bande
  const bandes=[];for(const side of[1,-1]){const L=[];let k=0,b=0;while(k<niveaux.NCT){const n=2+Math.floor(h2(side,b,1)*3);for(let i=0;i<n;i++)L.push({b,ph:h2(side,b,2)*80,len:30+h2(side,b,3)*50});k+=n;b++;}bandes.push(L);}
  const cellule=(side,k,s)=>{const B=bandes[side>0?0:1][k];return {id:B.b*100000+Math.floor((s+B.ph)/B.len),b:B.b};};
  // part de jardins : ~0 en pleine ville, 1 à la fin des niveaux (600 → 150 m des bouts)
  const jardinP=s=>{const d=Math.min(s-CT0,CT1-s);return 1-sm(150,650,d);};
  // mélange Ville ↔ Bas-Quartiers sur ±120 m autour de la limite des secteurs
  const estVille=(s,r)=>r<1-sm(SEC-120,SEC+120,s);

  // ---- placements : {nom, m (Matrix4), c: matériau → couleur | défaut}
  const P=[];const col=(r,g,b)=>new THREE.Color(r,g,b);
  const poser=(nom,m,teintes,remap=null,lum=1)=>{if(has(nom))P.push({nom,m,t:teintes,r:remap,l:lum});};
  for(const h of homes){
    const {s0,w,base,k,side,yF,yFront,dp,near}=h,rot=side>0?0:Math.PI,sc=s0+w/2;
    const cel=cellule(side,k,sc),R=hasard(cel.id*7+(side>0?1:2)+k*131),rc=hasard(cel.id*13+(side>0?5:9));   // R : par logement/niveau, rc : par immeuble
    const ville=estVille(sc,h2(cel.id,side,4)),jardin=h2(Math.floor(sc/9),k,side)<jardinP(sc);
    const n=Math.max(1,Math.round(w/3)),wu=w/n;
    // teintes de l'immeuble
    const vt=VERRES[Math.floor(rc()*VERRES.length)],ct=CARREAUX[Math.floor(rc()*CARREAUX.length)],tt=TOLES[Math.floor(rc()*TOLES.length)];
    const me=METAUX[choisir(rc(),M_POIDS)],sty=choisir(rc(),V_POIDS),fb=Math.floor(rc()*3),rm=ville&&!jardin?me[3]:null,lum=ville?1:Math.min(1,(ct[0]+ct[1]+ct[2])/3.3);
    const T0={ville_allege:col(vt[0],vt[1],vt[2]),ville_alu:ville?col(me[0],me[1],me[2]):col(1,1,1),ville_alu_sombre:col(0.95,0.95,0.97),ville_carrelage:col(ct[0],ct[1],ct[2]),ville_tole_ondulee:col(tt[0],tt[1],tt[2]),ville_plastique:col(0.92,0.92,0.9),terrasse_pierre:col(0.92,0.9,0.86),terrasse_feuillage:col(0.85+rc()*0.2,0.9+rc()*0.15,0.8)};
    let fac,haut;
    if(jardin){fac='j_mur';haut='g_haie';}
    else if(ville){[fac,haut]=V_STY[sty];if(k===0)fac='v_hall';}
    else{fac=k===0?'b_boutique':null;haut='g_acrotere';}
    if(near)haut=null;   // arrivée d'escalier : terrasse ouverte
    for(let i=0;i<n;i++){const s=s0+(i+0.5)*wu,m=mtx(s,side*yFront,base,wu/3,1,1,rot).clone();
      const f=fac||B_FAC[(fb+(R()<0.3?1+Math.floor(R()*2):0))%3];
      poser(f,m,T0,rm,lum);if(haut)poser(haut,m,T0,rm,lum);
      if(!ville&&!jardin&&k>0){   // accessoires des Bas-Quartiers
        if(f==='b_cages'||f==='b_cage_bas')saillie(s-1.25*wu/3,s+1.2*wu/3,side,yFront,0.65,base+0.3,base+2.6);
        if((f==='b_cages'||f==='b_cage_bas')&&R()<0.3){const L=LINGE[Math.floor(R()*LINGE.length)];poser('b_linge',m,{ville_bache:col(L[0],L[1],L[2])});}
        if(f==='b_cages'&&R()<0.3){const mp=mtx(s,side*yFront,base+2.85,wu/3,1,1,rot).clone();poser('b_plantes',mp,T0);}}}
    // enseignes lumineuses en drapeau (Bas-Quartiers, bas des murs)
    if(!ville&&!jardin&&k<=3&&R()<0.35){const z0=base+(k===0?2.0:0.8);poser(R()<0.6?'b_enseigne_rose':'b_enseigne_blanc',mtx(s0+0.4,side*yFront,z0,1,1,1,rot).clone(),{});saillie(s0+0.25,s0+0.55,side,yFront,1.3,z0+0.2,z0+4.4);}
    // avancée : toit et joues (de la rive de la terrasse jusqu'à la façade avancée)
    if(dp>0.05&&!jardin){const mt=mtx(sc,side*yF,base,w,1,dp,rot).clone();poser('v_toit',mt,T0,rm,lum);
      for(const [se,droite] of[[s0+w,true],[s0,false]]){const d=(droite===(side>0))?'v_retour_d':'v_retour_g';poser(d,mtx(se,side*yF,base,1,1,dp,rot).clone(),T0,rm,lum);}}
    h.cel=cel.id;h.ville=ville;h.jardin=jardin;h.fac=fac;}
  // refends d'aluminium entre deux immeubles (Ville), à la rive de chaque niveau
  {const par=new Map();for(const h of homes){const key=h.side*100+h.k;(par.get(key)||par.set(key,[]).get(key)).push(h);}
    for(const L of par.values()){L.sort((a,b)=>a.s0-b.s0);
      for(let i=1;i<L.length;i++){const a=L[i-1],b=L[i];if(a.cel===b.cel||!(a.ville||b.ville)||a.jardin||b.jardin)continue;
        const rot=b.side>0?0:Math.PI,yf=Math.min(a.yFront,b.yFront);poser('v_refend',mtx(b.s0,b.side*yf,b.base,1,1,1,rot).clone(),{ville_alu_sombre:new THREE.Color(0.9,0.9,0.92)});
        saillie(b.s0-0.22,b.s0+0.22,b.side,yf,1.12,b.base-0.3,b.base+7.6);}}}
  // mobilier des terrasses (mêmes emplacements que celui d'avant : jardinières et leurs arbustes, transats, parasols)
  for(const x of mobilier.bac)poser('p_bac',mtx(x.s,x.y,x.h,1,1,1,0).clone(),{ville_beton_clair:new THREE.Color(1,1,1),terrasse_pierre:new THREE.Color(0.35,0.28,0.22)});
  for(const x of mobilier.transat)poser('p_transat',mtx(x.s,x.y,x.h,1,1,1,x.rot).clone(),{ville_bache:new THREE.Color(0.9,0.86,0.78)});
  for(const x of mobilier.parasol)poser('p_parasol',mtx(x.s,x.y,x.h,1,1,1,x.rot).clone(),{ville_bache:x.c});

  // ---- tronçons : côté × PAS m
  const groupe=new THREE.Group();groupe.name='terrasses';root.add(groupe);
  const tr=new Map(),_p=new THREE.Vector3();
  for(const p of P){_p.setFromMatrixPosition(p.m);let s=Math.atan2(_p.z,_p.x)*niveaux.FLOOR;if(s<0)s+=C;const side=_p.y>0?1:-1,i=Math.floor(s/PAS),key=side*1000+i;
    let t=tr.get(key);if(!t)tr.set(key,t={side,s0:i*PAS,s1:(i+1)*PAS,P:[],proche:[],loin:[],etat:-1});t.P.push(p);}
  const blanc=new THREE.Color(1,1,1),stats={placements:P.length,troncons:tr.size,proche:{maillages:0,instances:0,tris:0},loin:{maillages:0,tris:0}};
  const triOf=g=>(g.index?g.index.count:g.attributes.position.count)/3;
  const matDe=(m,r)=>r&&r[m.name]?kit.materiaux.get(r[m.name])||m:m;
  const matLoin=m=>{if(!(m.name in LOIN))return m;const n=LOIN[m.name];return n?kit.materiaux.get(n)||m:null;};
  const yieldUI=()=>new Promise(r=>setTimeout(r,0));
  const _n=new THREE.Matrix3(),_v=new THREE.Vector3();
  for(const t of tr.values()){
    // proche : une BatchedMesh par matériau
    const parMat=new Map();
    for(const p of t.P)for(const part of geos.get(p.nom)){const mat=matDe(part.materiau,p.r);let e=parMat.get(mat);if(!e)parMat.set(mat,e=[]);e.push({part,p});}
    for(const [mat,L] of parMat){const ug=new Map();let nv=0,ni=0;for(const {part} of L)if(!ug.has(part.geometrie)){ug.set(part.geometrie,-1);nv+=part.geometrie.attributes.position.count;ni+=part.geometrie.index?part.geometrie.index.count:0;}
      const bm=new THREE.BatchedMesh(L.length,nv,Math.max(ni,1),mat);bm.name=mat.name+':terrasses';
      for(const g of ug.keys())ug.set(g,bm.addGeometry(g));
      for(const {part,p} of L){const id=bm.addInstance(ug.get(part.geometrie));bm.setMatrixAt(id,p.m);bm.setColorAt(id,p.t[mat.name]||blanc);stats.proche.tris+=triOf(part.geometrie);}
      bm.computeBoundingBox();bm.computeBoundingSphere();const k=mat.userData.kit||{};
      bm.userData.ombre=!k.neon&&!k.fen&&!k.trans&&!mat.transparent&&mat!==feuille;bm.castShadow=false;bm.receiveShadow=true;bm.layers.set(1);bm.visible=false;
      groupe.add(bm);t.proche.push(bm);stats.proche.maillages++;stats.proche.instances+=L.length;}
    // lointaine : géométrie fusionnée par matériau (les vitres allumables gardent un numéro de fenêtre distinct)
    const parMatL=new Map();
    for(const p of t.P){const g=geos.get(p.nom+'_loin');if(!g)continue;for(const part of g){const mat=matLoin(matDe(part.materiau,p.r));if(!mat)continue;let e=parMatL.get(mat);if(!e)parMatL.set(mat,e=[]);e.push({part,p});}}
    for(const [mat,L] of parMatL){let nv=0,ni=0;for(const {part} of L){nv+=part.geometrie.attributes.position.count;ni+=part.geometrie.index.count;}
      const pos=new Float32Array(nv*3),nor=new Float32Array(nv*3),uv=new Float32Array(nv*2),cl=new Float32Array(nv*3),idx=new Uint32Array(ni);let ov=0,oi=0,num=0;
      const fen=!!(mat.userData.kit||{}).fen;
      for(const {part,p} of L){const g=part.geometrie,A=g.attributes,n=A.position.count;_n.getNormalMatrix(p.m);const du=fen?(num++)*8:0;
        for(let i=0;i<n;i++){_v.fromBufferAttribute(A.position,i).applyMatrix4(p.m);pos.set([_v.x,_v.y,_v.z],(ov+i)*3);
          _v.fromBufferAttribute(A.normal,i).applyMatrix3(_n).normalize();nor.set([_v.x,_v.y,_v.z],(ov+i)*3);
          uv[(ov+i)*2]=A.uv.getX(i)+du;uv[(ov+i)*2+1]=A.uv.getY(i);cl[(ov+i)*3]=A.color.getX(i)*p.l;cl[(ov+i)*3+1]=A.color.getY(i);cl[(ov+i)*3+2]=A.color.getZ(i);}
        const I=g.index.array;for(let j=0;j<I.length;j++)idx[oi+j]=I[j]+ov;ov+=n;oi+=I.length;}
      const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.BufferAttribute(pos,3));geo.setAttribute('normal',new THREE.BufferAttribute(nor,3));
      geo.setAttribute('uv',new THREE.BufferAttribute(uv,2));geo.setAttribute('color',new THREE.BufferAttribute(cl,3));geo.setIndex(new THREE.BufferAttribute(idx,1));geo.computeBoundingSphere();
      const me=new THREE.Mesh(geo,mat);me.name=mat.name+':terrasses_loin';me.castShadow=false;me.receiveShadow=true;me.layers.set(1);me.matrixAutoUpdate=false;
      groupe.add(me);t.loin.push(me);stats.loin.maillages++;stats.loin.tris+=ni/3;}
    await yieldUI();}
  const TR=[...tr.values()];
  // bascule proche ↔ lointaine : distance au tronçon (le long de l'anneau, en travers vers le mur du côté, en hauteur)
  function update(player){
    for(const t of TR){let n=0;
      if(player&&player.y!=null){const ds=Math.max(0,Math.abs(dS(player.s,(t.s0+t.s1)/2))-PAS/2);
        const dy=Math.max(0,Math.abs(player.y-t.side*165)-25),dh=Math.max(0,(player.alt||0)-95);
        const D=Math.hypot(ds,dy,dh);t.D=D;n=t.etat===1?(D<R_LOIN?1:0):(D<R_PROCHE?1:0);}
      else if(player&&player.s!=null){const D=Math.max(0,Math.abs(dS(player.s,(t.s0+t.s1)/2))-PAS/2);n=D<R_PROCHE?1:0;}
      if(n!==t.etat){t.etat=n;for(const m of t.proche)m.visible=!!n;for(const m of t.loin)m.visible=!n;}
      const o=n&&player&&player.y!=null&&t.D<R_OMBRE?1:0;if(o!==t.ombre){t.ombre=o;for(const m of t.proche)m.castShadow=!!o&&m.userData.ombre;}}}
  update(null);
  stats.ms=Math.round(performance.now()-t0);
  console.info('Terrasses posées',stats);
  return {groupe,update,stats};
}
