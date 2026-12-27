// =====================================================================================================================
// Toitures : ce qui se passe sur les toits de la ville. Les toits du kit sont des dalles de gravier presque nues ; chacun
// reçoit ici un usage (jardin, détente, potager, solaire, machines) : des sols (un appel de dessin par matière) et des
// pièces Blender (modeles/ville/toits/toits.glb, blender/ville_toits.py), une InstancedMesh par pièce et matériau.
//  · la place libre est lue sur les vraies géométries : édicules et cabanes du module de toit, prises d'équipements,
//    passerelles qui passent, immeubles empilés ;
//  · seules les pièces à moins de R_VUE du promeneur sont dessinées, recopiées quand il change de tronçon.
// Hasard privé, d'après la graine de l'immeuble.
// =====================================================================================================================
import * as THREE from 'three';
import {FLOOR,dS,wrapS} from './zones.js';
import {NOEUDS,cleUnique} from './rendu.js';
import {charger,hasard} from './terrasses.js';

const BASE=new URL('./modeles/ville/toits/',import.meta.url),PAS=60,R_VUE=620;
// usages et leurs poids, par quartier ; sol de fond, sol des zones
const USAGES={ville:{jardin:0.27,detente:0.22,machines:0.22,solaire:0.2,potager:0.09},bas:{potager:0.32,linge:0.2,detente:0.14,solaire:0.2,machines:0.06,jardin:0.08}};
const SOLS={clair:['dalles',3,[1,0.98,0.94]],gris:['dalles',3,[0.60,0.62,0.65]],blanc:['membrane',4,[0.80,0.81,0.80]],vert:['membrane',4,[0.20,0.34,0.27]],terre:['terre',2.4,[1,0.95,0.9]],bois:['lames',2.4,[0.76,0.84,0.95]],
  gazon:['herbe',2.4,[0.68,0.88,0.51]],sedum:['herbe',2.4,[1.02,0.85,0.61]]};   // texture, côté du motif (m), teinte

export async function poserToitures({root,kit,plan,mtx,addFill,T,addPente}){
  const t0=performance.now(),souffle=()=>new Promise(r=>setTimeout(r,0));
  const feuille=addFill(new THREE.MeshStandardMaterial({map:T('tex/leaf_broad.png',true),alphaTest:0.45,side:THREE.DoubleSide,roughness:0.85,color:0xc8d8b8}));feuille.name='terrasse_feuillage';
  const terre=addFill(new THREE.MeshStandardMaterial({color:0x2e2219,roughness:1}));terre.name='terrasse_pierre';
  const neuf=(nom,tx,cote,o)=>{const k=1/cote,m=addFill(new THREE.MeshStandardMaterial(Object.assign(tx?{map:T('modeles/ville/toits/'+tx+'_c.webp',true,k,k),normalMap:T('modeles/ville/toits/'+tx+'_n.webp',false,k,k)}:{},o)));m.name=nom;return m;};
  const extra={terrasse_feuillage:feuille,terrasse_pierre:terre,toit_bois:neuf('toit_bois','lames',2.4,{color:new THREE.Color(0.74,0.80,0.88),roughness:0.75}),toit_beton:neuf('toit_beton','membrane',4,{color:new THREE.Color(0.78,0.76,0.72),roughness:0.85}),toit_gomme:neuf('toit_gomme',null,1,{color:new THREE.Color(0.05,0.053,0.058),roughness:0.9})};
  const [geos,fiche]=await Promise.all([charger(new URL('toits.glb',BASE).href,kit,extra),fetch(new URL('toits.json',BASE)).then(r=>r.json())]),TA=fiche.tailles;
  const sols=new Map(),P=[],infos=plan.infos,B=plan.batiments;
  // sol : rectangle local (x0, z0, x1, z1) du toit t à la hauteur dh ; uv en mètres
  const sol=(t,nom,x0,z0,x1,z1,dh)=>{if(x1-x0<0.4||z1-z0<0.4)return;let g=sols.get(nom);if(!g)sols.set(nom,g={p:[],n:[],uv:[],i:[]});const k=g.p.length/3;
    for(const [x,z] of[[x0,z0],[x1,z0],[x1,z1],[x0,z1]]){const s=t.s+t.ux*x+t.vx*z,y=t.y+t.uy*x+t.vy*z,f=s/FLOOR,r=FLOOR-t.h-dh;g.p.push(Math.cos(f)*r,y,Math.sin(f)*r);g.n.push(-Math.cos(f),0,-Math.sin(f));g.uv.push(x,z);}
    const [a,b,c]=[0,1,2].map(j=>new THREE.Vector3().fromArray(g.p,(k+j)*3)),up=b.clone().sub(a).cross(c.clone().sub(a)).dot(new THREE.Vector3().fromArray(g.n,k*3));
    g.i.push(...(up>0?[k,k+1,k+2,k,k+2,k+3]:[k,k+2,k+1,k,k+3,k+2]));};
  // cellules de 0,5 m occupées par le module de toit lui-même (repère du module)
  const bruts=new Map(),brut=(nom,W,D)=>{if(bruts.has(nom))return bruts.get(nom);const L=[],aire=new Map();for(const {geometrie:g} of kit.geometries.get(nom)||[]){const p=g.attributes.position,I=g.index;
      for(let i=0;i<I.count;i+=3){const a=I.getX(i),b=I.getX(i+1),c=I.getX(i+2),X=[p.getX(a),p.getX(b),p.getX(c)],Y=[p.getY(a),p.getY(b),p.getY(c)],Z=[p.getZ(a),p.getZ(b),p.getZ(c)];
        // hauteur de la dalle : le plus grand plan horizontal du module (certains styles la relèvent)
        const plat=Math.max(...Y)-Math.min(...Y)<0.02,ai=Math.abs((X[1]-X[0])*(Z[2]-Z[0])-(X[2]-X[0])*(Z[1]-Z[0]))/2;if(plat&&g.attributes.normal.getY(a)>0.9){const k=Math.round(Y[0]*50)/50;aire.set(k,(aire.get(k)||0)+ai);}
        if(Math.max(...Y)<0.2)continue;
        const mx=(X[0]+X[1]+X[2])/3,mz=(Z[0]+Z[1]+Z[2])/3;if(Math.abs(mx)>W/2-0.4||Math.abs(mz)>D/2-0.4)continue;L.push([Math.min(...X),Math.min(...Z),Math.max(...X),Math.max(...Z),Math.min(...Y),Math.max(...Y)]);}}
    let h0=0,m=0;for(const [k,a] of aire)if(a>m){m=a;h0=k;}L.dalle=h0;L.part=m/(W*D);
    bruts.set(nom,L);return L;};
  // passerelles et escaliers au-dessus ou au bord des toits
  const gl=new Map();for(const l of plan.liens){const L=Math.hypot(l.b.s-l.a.s,l.b.y-l.a.y),n=Math.max(1,Math.ceil(L));for(let i=0;i<=n;i++){const q=i/n,s=l.a.s+(l.b.s-l.a.s)*q,y=l.a.y+(l.b.y-l.a.y)*q,c=Math.floor(s/20)*1000+Math.floor(y/20);let e=gl.get(c);if(!e)gl.set(c,e=[]);e.push([s,y,l.a.h+(l.b.h-l.a.h)*q,l.largeur/2]);}}
  const portes=new Map();B.forEach((b,i)=>{if(b.sur!=null){if(!portes.has(b.sur))portes.set(b.sur,[]);portes.get(b.sur).push(i);}});
  const compte={},hauts={};let nToits=0;
  for(let i=0;i<B.length;i++){const inf=infos[i];if(!inf)continue;const ville=B[i].quartier==='Ville',R=hasard((B[i].graine||i)*31+17),nv=inf.niveaux[inf.niveaux.length-1];
    // les toits : celui du sommet, et les terrasses que laisse un retrait
    const [c0,c1,,c3]=kit.coinsNiveau(inf,nv,nv.h0).map(p=>({s:wrapS(Math.atan2(p.z,p.x)*FLOOR),y:p.y})),W=nv.taille[0],D=nv.taille[1],t={h:inf.base+nv.h0,ux:dS(c1.s,c0.s)/W,uy:(c1.y-c0.y)/W,vx:dS(c3.s,c0.s)/D,vy:(c3.y-c0.y)/D};
    t.s=c0.s+t.ux*W/2+t.vx*D/2;t.y=c0.y+t.uy*W/2+t.vy*D/2;const rot=Math.atan2(t.uy,t.ux),ep=ville?0.4:0.3,w=W/2-ep,d=D/2-ep;if(w<1.5||d<1.5)continue;const br=brut(nv.nom,W,D);if(br.part<0.45)continue;nToits++;t.h+=br.dalle;if(br.dalle)hauts[nv.nom.replace(/_\d.*$/,'')]=br.dalle;
    // occupation, cellules de 0,5 m
    const nx=Math.ceil(2*w/0.5),nz=Math.ceil(2*d/0.5),occ=new Uint8Array(nx*nz),marque=(x0,z0,x1,z1,m=0.25)=>{for(let a=Math.max(0,Math.floor((x0-m+w)/0.5));a<=Math.min(nx-1,Math.floor((x1+m+w)/0.5));a++)for(let b=Math.max(0,Math.floor((z0-m+d)/0.5));b<=Math.min(nz-1,Math.floor((z1+m+d)/0.5));b++)occ[a*nz+b]=1;};
    for(const q of br)if(q[5]>br.dalle+0.2)marque(q[0],q[1],q[2],q[3]);for(const p of inf.prisesToit||[])marque(p[0]-p[2],p[1]-p[2],p[0]+p[2],p[1]+p[2],0);
    const versLocal=(s,y)=>{const a=dS(s,t.s),b=y-t.y;return [a*t.ux+b*t.uy,a*t.vx+b*t.vy];};
    for(const j of portes.get(i)||[]){const b=B[j],[x,z]=versLocal(b.s,b.y),r=Math.hypot(...b.emprise)/2;marque(x-r,z-r,x+r,z+r,0.6);}
    for(let a=-2;a<=2;a++)for(let b=-2;b<=2;b++)for(const q of gl.get(Math.floor(t.s/20+a)*1000+Math.floor(t.y/20+b))||[]){if(q[2]<t.h-1.5||q[2]>t.h+5)continue;const [x,z]=versLocal(q[0],q[1]);marque(x-q[3],z-q[3],x+q[3],z+q[3],0.5);}
    const tient=(x,z,l,p)=>{if(x-l/2<-w+0.15||x+l/2>w-0.15||z-p/2<-d+0.15||z+p/2>d-0.15)return false;for(let a=Math.floor((x-l/2+w)/0.5);a<=Math.floor((x+l/2+w-0.01)/0.5);a++)for(let b=Math.floor((z-p/2+d)/0.5);b<=Math.floor((z+p/2+d-0.01)/0.5);b++)if(occ[a*nz+b])return false;return true;};
    const poser=(nom,x,z,tour=0,marge=0.3,c=null)=>{const [l0,p0,H]=TA[nom],l=tour%2?p0:l0,p=tour%2?l0:p0;if(!tient(x,z,l,p))return false;marque(x-l/2,z-p/2,x+l/2,z+p/2,marge);
      const s=t.s+t.ux*x+t.vx*z,y=t.y+t.uy*x+t.vy*z,r=rot+tour*Math.PI/2;P.push({nom,s:wrapS(s),m:mtx(s,y,t.h+0.1,1,1,1,r).clone(),c});compte[nom]=(compte[nom]||0)+1;
      if(addPente&&H>0.6&&nom!=='p_parasol'&&nom!=='p_pergola'){const cr=Math.cos(rot),sr=Math.sin(rot),q=l/2-0.05;addPente(s-cr*q,y-sr*q,s+cr*q,y+sr*q,p/2-0.05,t.h+H*0.9,t.h+H*0.9,t.h-0.2,true);}return true;};
    // usage : un par toit, deux sur les grands
    const U=USAGES[ville?'ville':'bas'],tirer=()=>{let k=R();for(const [n,p] of Object.entries(U)){k-=p;if(k<=0)return n;}return 'solaire';};
    const long=w>=d,Lg=long?w:d,parts=Lg>9?[tirer(),tirer()]:[tirer()],coupe=parts.length>1?(R()-0.5)*Lg*0.5:Lg;
    sol(t,ville?(R()<0.55?'clair':R()<0.6?'blanc':'gris'):(R()<0.4?'terre':R()<0.45?'vert':'gris'),-w,-d,w,d,0.06);
    parts.forEach((us,ip)=>{const a0=ip?coupe+0.3:-Lg,a1=ip||parts.length===1?Lg:coupe-0.3,[x0,z0,x1,z1]=long?[a0,-d,a1,d]:[-w,a0,w,a1],lx=x1-x0,lz=z1-z0;if(Math.min(lx,lz)<2.4)return;
      const hz=(l,p)=>[x0+l/2+0.3+R()*Math.max(0,lx-l-0.6),z0+p/2+0.3+R()*Math.max(0,lz-p-0.6)],semer=(nom,n,c=null)=>{for(let k=0,q=0;k<n*5&&q<n;k++){const tr=Math.floor(R()*4),[l,p]=TA[nom],[x,z]=hz(tr%2?p:l,tr%2?l:p);if(poser(nom,x,z,tr,0.35,c&&c()))q++;}};
      const A=lx*lz,toile=()=>[[0.92,0.88,0.8],[0.62,0.26,0.18],[0.18,0.3,0.42],[0.24,0.38,0.24],[0.8,0.62,0.26]][Math.floor(R()*5)];
      // bacs le long du garde-corps
      const lisiere=(nom,pas,p)=>{const g=TA[nom][1]/2+0.2;for(const [n,f] of[[lx,(u)=>[x0+u,z0+g,0]],[lx,(u)=>[x0+u,z1-g,2]],[lz,(u)=>[x0+g,z0+u,1]],[lz,(u)=>[x1-g,z0+u,3]]]){for(let u=pas/2+0.3;u<n-pas/2;u+=pas+0.12)if(R()<p)poser(nom,...f(u),0.1);}};
      if(us==='jardin'){sol(t,R()<0.7?'gazon':'sedum',x0+0.9,z0+0.9,x1-0.9,z1-0.9,0.11);lisiere('t_haie',2.4,0.6);semer('t_arbre',Math.min(9,A/26));semer('t_arbuste',Math.min(8,A/30));if(R()<0.6)semer('p_pergola',1);semer('t_table',A/90);semer('p_transat',A/50,toile);}
      else if(us==='detente'){sol(t,'bois',x0+0.5,z0+0.5,x1-0.5,z1-0.5,0.11);lisiere('t_haie',2.4,0.38);if(R()<0.7)semer('p_pergola',1);semer('t_table',Math.min(6,A/28));semer('p_parasol',Math.min(5,A/34),toile);semer('p_transat',Math.min(8,A/20),toile);semer('t_arbuste',A/45);}
      else if(us==='solaire'){sol(t,'gris',x0+0.4,z0+0.4,x1-0.4,z1-0.4,0.11);for(let z=z0+1.6;z<z1-1.2;z+=2.75)for(let x=x0+2.2;x<x1-1.8;x+=3.55)poser('t_solaire',x,z,0,0.11);semer('t_lanterneau',A/160);}
      else if(us==='machines'){sol(t,'blanc',x0+0.4,z0+0.4,x1-0.4,z1-0.4,0.11);if(t.h>45&&Math.min(lx,lz)>7.6&&R()<0.55)semer('t_piste',1);semer('t_cta',Math.min(4,A/60));semer('t_gaine',Math.min(5,A/45));semer('t_lanterneau',A/70);if(R()<0.3)semer('t_citerne',1);if(R()<0.4)semer('t_cuves',1);}
      else if(us==='potager'){if(R()<0.5)sol(t,'sedum',x0+0.6,z0+0.6,x1-0.6,z1-0.6,0.11);if(A>45)semer('t_serre',Math.min(3,A/75));for(let z=z0+1.4,r=0;z<z1-0.9;z+=2.0,r++)for(let x=x0+1.9;x<x1-1.4;x+=3.1)if(R()<0.62)poser('t_potager',x,z,0,0.15);semer(R()<0.5?'t_citerne':'t_cuves',1);semer('t_arbuste',A/60);semer('t_table',A/90);}
      else{semer('t_sechoir',Math.max(1,Math.min(6,A/22)),()=>[[0.9,0.88,0.84],[0.55,0.62,0.75],[0.8,0.5,0.42],[0.86,0.78,0.5],[0.5,0.66,0.6]][Math.floor(R()*5)]);semer('t_cuves',R()<0.6?1:0);semer('t_potager',A/40);semer('t_table',A/60);semer('t_arbuste',A/50);}});
    // terrasses des retraits : couronne entre deux étages d'emprises différentes
    for(let k=0;k<inf.niveaux.length-1;k++){const a=inf.niveaux[k],b=inf.niveaux[k+1];if(a.taille[0]-b.taille[0]<0.5&&a.taille[1]-b.taille[1]<0.5)continue;const ta={...t,h:inf.base+b.h0},dx=a.centre[0]-nv.centre[0],dz=a.centre[1]-nv.centre[1],X0=dx-a.taille[0]/2+ep,X1=dx+a.taille[0]/2-ep,Z0=dz-a.taille[1]/2+ep,Z1=dz+a.taille[1]/2-ep;
      const ex=b.centre[0]-nv.centre[0],ez=b.centre[1]-nv.centre[1],x0=ex-b.taille[0]/2,x1=ex+b.taille[0]/2,z0=ez-b.taille[1]/2,z1=ez+b.taille[1]/2,nom=ville?(R()<0.6?'bois':'clair'):'terre';
      sol(ta,nom,X0,Z0,X1,z0,0.06);sol(ta,nom,X0,z1,X1,Z1,0.06);sol(ta,nom,X0,z0,x0,z1,0.06);sol(ta,nom,x1,z0,X1,z1,0.06);
      const pose2=(x,z,tr,larg)=>{if(larg<1.5||R()>0.55)return;const s=t.s+t.ux*x+t.vx*z,y=t.y+t.uy*x+t.vy*z;for(const q of gl.get(Math.floor(s/20)*1000+Math.floor(y/20))||[])if(Math.abs(q[2]-ta.h)<4&&Math.hypot(q[0]-s,q[1]-y)<q[3]+1.8)return;P.push({nom:'t_haie',s:wrapS(s),m:mtx(s,y,ta.h+0.06,1,1,1,rot+tr*Math.PI/2).clone(),c:null});compte.t_haie=(compte.t_haie||0)+1;};
      for(let x=X0+1.5;x<X1-1.2;x+=2.6){pose2(x,Z0+0.45,0,z0-Z0);pose2(x,Z1-0.45,2,Z1-z1);}for(let z=Z0+2.4;z<Z1-2;z+=2.6){pose2(X0+0.45,z,1,x0-X0);pose2(X1-0.45,z,3,X1-x1);}}
    if(i%60===59)await souffle();}

  // ---- maillages
  // copie d'un matériau à clé de programme propre (WebGPU) ; clone() oublie les nœuds posés sur un matériau classique et onBeforeCompile
  const copie=o=>{const m=o.clone(),b=o.customProgramCacheKey?.()||'m';m.name=o.name;m.userData=o.userData;if(NOEUDS){for(const k in o)if(k.endsWith('Node')&&o[k]&&!m[k])m[k]=o[k];m.customProgramCacheKey=()=>b+':'+m.uuid;}else{m.onBeforeCompile=o.onBeforeCompile;m.customProgramCacheKey=()=>b;}return m;};
  const grp=new THREE.Group();grp.name='toitures';root.add(grp);const blanc=new THREE.Color(1,1,1);let appels=0,tris=0;
  const matSol=([tx,cote,c])=>{const u=tx==='herbe'?['tex/g/grass_ground_diff.jpg','tex/g/grass_ground_nor_gl.jpg']:['_c','_n'].map(s=>'modeles/ville/toits/'+tx+s+'.webp'),k=1/cote;
    return cleUnique(addFill(new THREE.MeshStandardMaterial({map:T(u[0],true,k,k),normalMap:T(u[1],false,k,k),roughness:tx==='herbe'?0.95:tx==='membrane'?0.62:0.8,color:new THREE.Color(...c)})),'toit-sol');};
  for(const [nom,g] of sols){const geo=new THREE.BufferGeometry(),n=g.p.length/3;
    geo.setAttribute('position',new THREE.Float32BufferAttribute(g.p,3));geo.setAttribute('normal',new THREE.Float32BufferAttribute(g.n,3));geo.setAttribute('uv',new THREE.Float32BufferAttribute(g.uv,2));geo.setIndex(g.i);
    const mat=matSol(SOLS[nom]);mat.polygonOffset=true;mat.polygonOffsetFactor=nom==='gazon'||nom==='sedum'||nom==='bois'?-2:-1;mat.polygonOffsetUnits=-24;
    const im=new THREE.Mesh(geo,mat);im.name='toits:sol:'+nom;im.frustumCulled=false;im.receiveShadow=true;im.castShadow=false;im.userData.noAO=true;grp.add(im);appels++;tris+=n/2;}
  const LOTS=[];P.sort((a,b)=>a.s-b.s);const parNom=new Map();for(const p of P){let l=parNom.get(p.nom);if(!l)parNom.set(p.nom,l=[]);l.push(p);}
  for(const [nom,L] of parNom)for(const part of geos.get(nom)||[]){const o=part.materiau,mat=copie(o);
    const im=new THREE.InstancedMesh(part.geometrie.clone(),mat,L.length),M=new Float32Array(L.length*16),C=new Float32Array(L.length*3),toile=o.name==='ville_bache';L.forEach((p,i)=>{p.m.toArray(M,i*16);(toile&&p.c?new THREE.Color(...p.c):blanc).toArray(C,i*3);im.setColorAt(i,blanc);});
    im.name='toits:'+nom+':'+o.name;im.count=0;im.visible=false;im.frustumCulled=false;im.castShadow=false;im.receiveShadow=true;im.userData.noAO=true;grp.add(im);LOTS.push({im,M,C,L});appels++;tris+=part.geometrie.index.count/3*L.length;}
  let cle=null;function update(player){const k=player?Math.round(player.s/PAS):null;if(k===cle)return;cle=k;
    for(const l of LOTS){let n=0;if(k!==null){let deb=-1;const cop=(a,b)=>{l.im.instanceMatrix.array.set(l.M.subarray(a*16,b*16),n*16);l.im.instanceColor.array.set(l.C.subarray(a*3,b*3),n*3);n+=b-a;};
        for(let i=0;i<=l.L.length;i++){const v=i<l.L.length&&Math.abs(dS(l.L[i].s,k*PAS))<R_VUE;if(v&&deb<0)deb=i;if(!v&&deb>=0){cop(deb,i);deb=-1;}}}
      l.im.count=n;l.im.visible=n>0;if(n){l.im.instanceMatrix.needsUpdate=true;l.im.instanceColor.needsUpdate=true;}}}
  const stats={toits:nToits,pieces:P.length,appels,tris:Math.round(tris),ms:Math.round(performance.now()-t0),compte,hauts};console.info('Toitures',stats);
  return {update,stats,groupe:grp};}
