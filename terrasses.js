// =====================================================================================================================
// Murs en terrasses de la ville (docs/ville-verre.md § 5, lot « Murs en terrasses ») : les modules Blender de
// modeles/ville/terrasses/terrasses.glb (blender/ville_terrasses.py) posés le long des logements des terrasses murales
// (interior.js, terraceHomes), une travée de 3 m après l'autre, une fois le kit de la ville chargé (ses matériaux).
//  · secteur Ville : immeubles en gradins de métal et de verre (murs-rideaux, verre fumé, lames, loggias), garde-corps
//    de verre à LED ou jardins suspendus, refends d'aluminium entre deux immeubles, halls vitrés sur la rue ;
//  · Bas-Quartiers : carrelage, cages de fenêtre, auvents, climatiseurs, linge, caissons lumineux, boutiques ;
//  · lisières : les immeubles laissent place, sur les 600 derniers mètres, à des murs de pierre sèche plantés ;
//  · un « immeuble » couvre 2 à 4 niveaux sur 30 à 80 m (même façade, même teinte) : le mur ne se lit plus comme des
//    gradins de stade ;
//  · bords fondus dans la ville (city.js, bordsVille) : volumes adossés qui avancent jusqu'aux immeubles, immeubles-ponts
//    au-dessus de la rue du pied des murs, placettes ; failles plantées sur toute la hauteur du mur.
// Rendu : version proche (une InstancedMesh par pièce et par tronçon de PAS m et par côté, près du promeneur) et
// lointaine (BatchedMesh par matériau et par tronçon, une géométrie fusionnée par teinte d'immeuble), basculées par
// distance (s, y, h) au promeneur.
// Tirages au hasard privés (graine fixe) : la suite commune rnd du diorama n'est pas touchée.
// =====================================================================================================================
import * as THREE from 'three';
import {SEC,C,dS,sm} from './zones.js';
import {NOEUDS} from './rendu.js';
import {piliersPont} from './city.js';

const PAS=500, R_PROCHE=120, R_LOIN=140, R_OMBRE=60;   // tronçons ; bascule proche ↔ lointaine (m, avec hystérésis) ; ombres portées
// version lointaine : moins de matériaux (chaque matériau d'un tronçon est un appel de dessin) ; null = pièce omise
const LOIN={ville_vitre_claire:null,ville_neon_cyan:'ville_neon_blanc',ville_plastique:null,ville_bache:'ville_tole_ondulee',ville_fenetre_boutique:'ville_fenetre_logement',ville_granit:'ville_beton_clair'};
const BASE=new URL('./modeles/ville/terrasses/',import.meta.url);

// hasard privé reproductible
export function hasard(g){let a=(g>>>0)^0x9e3779b9;return ()=>{a|=0;a=(a+0x6d2b79f5)|0;let t=Math.imul(a^(a>>>15),1|a);t=(t+Math.imul(t^(t>>>7),61|t))^t;return((t^(t>>>14))>>>0)/4294967296;};}
const h2=(i,j,k=0)=>{const s=Math.sin(i*127.1+j*311.7+k*74.7)*43758.5453;return s-Math.floor(s);};

// glTF → Map(nom → [{geometrie, materiau}]) ; matériaux : bibliothèque du kit (par nom), ou ceux de la page (extra)
export async function charger(url,kit,extra){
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
  const pierre=addFill(new THREE.MeshStandardMaterial({map:T('tex/f/stacked_stone_wall.jpg',true,1/2.6,1/1.4),normalMap:T('tex/f/stacked_stone_wall_nor.jpg',false,1/2.6,1/1.4),color:new THREE.Color(1.35,1.75,2.2),roughness:0.95}));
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
  const CARREAUX=[[1.25,0.98,0.62],[0.62,0.86,0.84],[1.2,0.78,0.7],[0.72,0.84,1.02],[1.05,1.05,1.02],[1.2,1.1,0.92],[0.92,0.98,1.06],[1.15,1.0,0.98],[0.85,0.85,0.86],[1.1,1.1,0.95],[1.25,1.22,1.15]];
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
  const poser=(nom,m,teintes,remap=null)=>{if(has(nom))P.push({nom,m,t:teintes,r:remap});};
  // volumes adossés : parties d'un intervalle qui restent libres au niveau k (façade) et sur sa rive haute (garde-corps)
  const bords=niveaux.bords||{V:[],P:[],libres:(side,a,b)=>[[a,b]]};
  const facLibre=(side,k,a,b)=>bords.libres(side,a,b,v=>v.b<=k&&v.n>k),riveLibre=(side,k,a,b)=>bords.libres(side,a,b,v=>v.b<=k+1&&v.n>k);
  // failles plantées : bandes de 9 à 18 m où tout le mur, ou sa moitié haute ou basse, est un jardin suspendu
  const failles={1:[],'-1':[]};for(const side of[1,-1]){const R=hasard(side>0?0xfa1:0xfa2);for(let s=CT0+260+R()*120;s<CT1-260;s+=130+R()*170){const q=R();failles[side].push({s0:s,s1:s+9+R()*12,k0:q<0.3?4:0,k1:q>0.75?6:99});}}
  const enFaille=(side,k,s)=>failles[side].some(f=>s>f.s0&&s<f.s1&&k>=f.k0&&k<=f.k1);
  for(const h of homes){
    const {s0,w,base,k,side,yF,yFront,dp,near}=h,rot=side>0?0:Math.PI,sc=s0+w/2;
    const cel=cellule(side,k,sc),R=hasard(cel.id*7+(side>0?1:2)+k*131),rc=hasard(cel.id*13+(side>0?5:9));   // R : par logement/niveau, rc : par immeuble
    const ville=estVille(sc,h2(cel.id,side,4)),jardin=h2(Math.floor(sc/9),k,side)<jardinP(sc)||(k>0&&enFaille(side,k,sc));
    const n=Math.max(1,Math.round(w/3)),wu=w/n;
    // teintes de l'immeuble
    const vt=VERRES[Math.floor(rc()*VERRES.length)],ct=CARREAUX[Math.floor(rc()*CARREAUX.length)],tt=TOLES[Math.floor(rc()*TOLES.length)];
    const me=METAUX[choisir(rc(),M_POIDS)],sty=choisir(rc(),V_POIDS),fb=Math.floor(rc()*3),rm=ville&&!jardin?me[3]:null;
    const T0={ville_allege:col(vt[0],vt[1],vt[2]),ville_alu:ville?col(me[0],me[1],me[2]):col(1,1,1),ville_alu_sombre:col(0.95,0.95,0.97),ville_carrelage:col(ct[0],ct[1],ct[2]),ville_tole_ondulee:col(tt[0],tt[1],tt[2]),ville_plastique:col(0.92,0.92,0.9),terrasse_pierre:col(0.92,0.9,0.86),terrasse_feuillage:col(0.85+rc()*0.2,0.9+rc()*0.15,0.8)};
    let fac,haut;
    if(jardin){fac='j_mur';haut='g_haie';}
    else if(ville){[fac,haut]=V_STY[sty];if(k===0)fac='v_hall';}
    else{fac=k===0?'b_boutique':null;haut='g_acrotere';}
    const modB=!ville&&!jardin&&k>0&&h2(cel.id,side,9)<0.22?3:0;   // Bas-Quartiers : un immeuble sur cinq à loggias, plus récent
    if(near)haut=null;   // arrivée d'escalier : terrasse ouverte
    for(let i=0;i<n;i++){const s=s0+(i+0.5)*wu,m=mtx(s,side*yFront,base,wu/3,1,1,rot).clone();
      const f=fac||(modB?V_STY[modB][0]:B_FAC[(fb+(R()<0.3?1+Math.floor(R()*2):0))%3]);
      const vu=facLibre(side,k,s-wu/2,s+wu/2).length>0;if(vu)poser(f,m,T0,rm);
      if(haut)for(const [p,q] of riveLibre(side,k,s-wu/2,s+wu/2))poser(haut,q-p>wu-0.01?m:mtx((p+q)/2,side*yFront,base,(q-p)/3,1,1,rot).clone(),T0,rm);
      if(!vu)continue;
      if(!ville&&!jardin&&k>0){   // accessoires des Bas-Quartiers
        if(f==='b_cages'||f==='b_cage_bas')saillie(s-1.25*wu/3,s+1.2*wu/3,side,yFront,0.65,base+0.3,base+2.6);
        if((f==='b_cages'||f==='b_cage_bas')&&R()<0.3){const L=LINGE[Math.floor(R()*LINGE.length)];poser('b_linge',m,{ville_bache:col(L[0],L[1],L[2])});}
        if(f==='b_cages'&&R()<0.3){const mp=mtx(s,side*yFront,base+2.85,wu/3,1,1,rot).clone();poser('b_plantes',mp,T0);}}}
    // enseignes lumineuses en drapeau (Bas-Quartiers, bas des murs)
    if(!ville&&!jardin&&k<=3&&R()<0.35&&facLibre(side,k,s0,s0+0.8).length){const z0=base+(k===0?2.0:0.8);poser(R()<0.6?'b_enseigne_rose':'b_enseigne_blanc',mtx(s0+0.4,side*yFront,z0,1,1,1,rot).clone(),{});saillie(s0+0.25,s0+0.55,side,yFront,1.3,z0+0.2,z0+4.4);}
    // avancée : toit et joues (de la rive de la terrasse jusqu'à la façade avancée)
    if(dp>0.05&&!jardin&&riveLibre(side,k,s0,s0+w).length){for(const [p,q] of riveLibre(side,k,s0,s0+w))poser('v_toit',mtx((p+q)/2,side*yF,base,q-p,1,dp,rot).clone(),T0,rm);
      for(const [se,droite] of[[s0+w,true],[s0,false]]){const d=(droite===(side>0))?'v_retour_d':'v_retour_g';poser(d,mtx(se,side*yF,base,1,1,dp,rot).clone(),T0,rm);}}
    h.cel=cel.id;h.ville=ville;h.jardin=jardin;h.fac=fac;}
  // immeubles-tours : une façade verticale de n niveaux posée sur la rive du niveau k (plan |y| = TER_C + 3k), qui
  // enferme les terrasses des niveaux k+1 … k+n−1 en galeries couvertes (on y marche toujours : les garde-corps restent
  // à la rive de chaque dalle, à l'intérieur) ; joues en gradins aux deux bouts, toit-terrasse au sommet. Ruptures
  // verticales lisibles de loin (tous les 120 à 260 m de chaque côté), hors des colonnes d'escalier et des lisières.
  const tours=[];
  {const {TER_C,NCT,escaliers=[]}=niveaux;
    for(const side of[1,-1]){const R=hasard(side>0?0x51:0x52);let s=CT0+420+R()*120;
      while(s<CT1-420){const w=3*(5+Math.floor(R()*6)),kv=Math.max(0,...bords.V.filter(v=>v.side===side&&v.s0<s+w&&v.s1>s).map(v=>v.n)),k=Math.max(kv,Math.floor(R()*R()*(NCT-6))),n=Math.min(NCT-k,4+Math.floor(R()*5));
        const libre=n>=3&&!failles[side].some(f=>s<f.s1&&s+w>f.s0)&&!escaliers.some(c=>s+w>c-15&&s<c+30)&&jardinP(s)<0.05&&jardinP(s+w)<0.05&&niveaux.fin(k+n-1)>s+w+5&&niveaux.debut(k+n-1)<s-5;
        if(libre){const ville=estVille(s+w/2,R()),rot=side>0?0:Math.PI,yk=TER_C+3*k,rc=hasard(Math.floor(s)*3+(side>0?1:2));
          const vt=VERRES[Math.floor(rc()*VERRES.length)],ct=CARREAUX[Math.floor(rc()*CARREAUX.length)],tt=TOLES[Math.floor(rc()*TOLES.length)],me=METAUX[choisir(rc(),M_POIDS)];
          const T0={ville_allege:col(vt[0],vt[1],vt[2]),ville_alu:ville?col(me[0],me[1],me[2]):col(1,1,1),ville_alu_sombre:col(0.95,0.95,0.97),ville_carrelage:col(ct[0],ct[1],ct[2]),ville_tole_ondulee:col(tt[0],tt[1],tt[2]),ville_plastique:col(0.92,0.92,0.9)};
          const rm=ville?me[3]:null,[fac,haut]=ville?V_STY[[0,1,2,1,2][Math.floor(rc()*5)]]:[null,'g_acrotere'],nu=w/3,fb=Math.floor(rc()*3);
          for(let j=k+1;j<k+n;j++){const base=6*j;
            for(let i=0;i<nu;i++){const m=mtx(s+(i+0.5)*3,side*yk,base,1,1,1,rot).clone();poser(fac||B_FAC[(fb+i+j)%3],m,T0,rm);if(j===k+n-1)poser(haut,m,T0,rm);}
            const d=3*(j-k);for(const [se,droite] of[[s+w,true],[s,false]])poser((droite===(side>0))?'v_retour_d':'v_retour_g',mtx(se,side*(TER_C+3*j),base,1,1,d,rot).clone(),T0,rm);}
          poser('v_toit',mtx(s+w/2,side*(TER_C+3*(k+n-1)),6*(k+n-1),w,1,3*(n-1),rot).clone(),T0,rm);
          tours.push([side,Math.round(s),w,k,n]);s+=w+45+R()*90;}
        else s+=20;}}}
  // volumes adossés et immeubles-ponts (bordsVille) : mêmes modules que le mur ; façade sur la ville, flancs, toit-terrasse
  for(const v of bords.V){const {side,s0,s1,d,b,n}=v,w=s1-s0,rot=side>0?0:Math.PI,{TER_C}=niveaux,sc=(s0+s1)/2,rc=hasard(v.g),ville=estVille(sc,rc()),nu=Math.max(1,Math.round(w/3)),wu=w/nu;
    const vt=VERRES[Math.floor(rc()*VERRES.length)],ct=CARREAUX[Math.floor(rc()*CARREAUX.length)],tt=TOLES[Math.floor(rc()*TOLES.length)],me=METAUX[choisir(rc(),M_POIDS)];
    const T0={ville_allege:col(vt[0],vt[1],vt[2]),ville_alu:ville?col(me[0],me[1],me[2]):col(1,1,1),ville_alu_sombre:col(0.95,0.95,0.97),ville_carrelage:col(ct[0],ct[1],ct[2]),ville_tole_ondulee:col(tt[0],tt[1],tt[2]),ville_plastique:col(0.92,0.92,0.9),ville_beton_clair:col(0.8,0.78,0.74),terrasse_pierre:col(0.92,0.9,0.86),terrasse_feuillage:col(0.95,1,0.9)};
    const rm=ville?me[3]:null,vert=rc()<0.2,sty=choisir(rc(),V_POIDS),mod=!ville&&rc()<0.25,fb=Math.floor(rc()*3),hall=rc()<0.3;
    const haut=vert?'g_haie':ville?V_STY[sty][1]:mod?'g_verre':'g_acrotere',R=hasard(v.g+7);
    const fac=(i,j)=>j===0?(ville?(hall?'v_hall':'v_boutique'):'b_boutique'):ville?V_STY[sty][0]:mod?'v_loggia':B_FAC[(fb+(R()<0.3?1+Math.floor(R()*2):0))%3];
    // un point du flanc est caché s'il touche un autre volume
    const cache=(s,a,j)=>bords.V.some(q=>q!==v&&q.side===side&&s>q.s0&&s<q.s1&&a>TER_C-q.d-0.3&&q.b<=j&&q.n>j);
    for(let j=b;j<n;j++){const base=6*j;
      for(let i=0;i<nu;i++){const m=mtx(s0+(i+0.5)*wu,side*(TER_C-d),base,wu/3,1,1,rot).clone(),f=fac(i,j);poser(f,m,T0,rm);if(j===n-1&&!(haut==='g_bac'&&f==='j_mur'))poser(haut,m,T0,rm);
        if(!ville&&!mod&&j>0&&f==='b_cages'){if(R()<0.3){const L=LINGE[Math.floor(R()*LINGE.length)];poser('b_linge',m,{ville_bache:col(L[0],L[1],L[2])});}if(R()<0.3)poser('b_plantes',mtx(s0+(i+0.5)*wu,side*(TER_C-d),base+2.85,wu/3,1,1,rot).clone(),T0);}}
      const Lj=d+3*j,nd=Math.max(1,Math.round(Lj/3)),wd=Lj/nd;
      for(const [se,sg] of[[s0,-1],[s1,1]])for(let i=0;i<nd;i++){const a=TER_C-d+(i+0.5)*wd;if(cache(se+sg*0.35,a,j))continue;
        const m=mtx(se,side*a,base,wd/3,1,1,sg*Math.PI/2).clone();poser(j===0&&a>TER_C-1.5?(ville?'v_hall':'b_simple'):fac(i,j),m,T0,rm);if(j===n-1)poser(haut,m,T0,rm);}}
    // toit en dalles de 3 × 3 m, du bord à la terrasse du niveau n − 1 ; sous-face et piliers d'un immeuble-pont
    // coin de lames de bois : un rectangle du toit, sur les toits assez grands
    const bi=Math.floor(rc()*nu*0.6),bw=2+Math.floor(rc()*Math.max(1,nu*0.5)),bk=rc(),bois=(i,k,nd)=>nd>=3&&i>=bi&&i<bi+bw&&k>=Math.floor(bk*nd*0.5)&&k<Math.floor(bk*nd*0.5)+Math.max(2,nd*0.45);
    {const L=d+3*(n-1),nd=Math.max(1,Math.round(L/3)),wd=L/nd;for(let i=0;i<nu;i++)for(let k=0;k<nd;k++)poser(bois(i,k,nd)?'v_dalle_bois':'v_dalle',mtx(s0+(i+0.5)*wu,side*(TER_C-d+(k+1)*wd),6*(n-1),wu/3,1,wd/3,rot).clone(),T0,rm);}
    if(b){const L=d+3*(b-1),nd=Math.max(1,Math.round(L/3)),wd=L/nd;for(let i=0;i<nu;i++)for(let k=0;k<nd;k++)poser('v_sousface',mtx(s0+(i+0.5)*wu,side*(TER_C-d+(k+1)*wd),6*b,wu/3,1,wd/3,rot).clone(),T0,rm);
      for(const [s,a] of piliersPont(v))for(let j=0;j<b;j++)poser('v_pilier',mtx(s,side*a,6*j+(j<b-1?0:0.05),1,1.045,1,rot).clone(),T0,rm);}
    // enseignes en drapeau sur les volumes bas
    if(!vert&&b===0&&rc()<(ville?0.3:0.6))poser(rc()<0.6?'b_enseigne_rose':'b_enseigne_blanc',mtx(s0+0.6,side*(TER_C-d),n>1?6.2:2,1,1,1,rot).clone(),{});}
  // mobilier des toits et des placettes (interior.js)
  for(const x of niveaux.mobBords||[])poser(x.nom,mtx(x.s,x.y,x.h,1,1,1,x.rot).clone(),{ville_beton_clair:new THREE.Color(1,1,1),terrasse_pierre:new THREE.Color(0.35,0.28,0.22),ville_bache:x.c!=null?new THREE.Color(x.c):new THREE.Color(0.9,0.86,0.78),terrasse_feuillage:new THREE.Color(0.95,1,0.9)});
  // refends d'aluminium entre deux immeubles (Ville), à la rive de chaque niveau
  {const par=new Map();for(const h of homes){const key=h.side*100+h.k;(par.get(key)||par.set(key,[]).get(key)).push(h);}
    for(const L of par.values()){L.sort((a,b)=>a.s0-b.s0);
      for(let i=1;i<L.length;i++){const a=L[i-1],b=L[i];if(a.cel===b.cel||!(a.ville||b.ville)||a.jardin||b.jardin||!facLibre(b.side,b.k,b.s0-0.3,b.s0+0.3).length||!riveLibre(b.side,b.k,b.s0-0.3,b.s0+0.3).length)continue;
        const rot=b.side>0?0:Math.PI,yf=Math.min(a.yFront,b.yFront);poser('v_refend',mtx(b.s0,b.side*yf,b.base,1,1,1,rot).clone(),{ville_alu_sombre:new THREE.Color(0.9,0.9,0.92)});
        saillie(b.s0-0.22,b.s0+0.22,b.side,yf,1.12,b.base-0.3,b.base+7.6);}}}
  // mobilier des terrasses (mêmes emplacements que celui d'avant : jardinières et leurs arbustes, transats, parasols)
  {const cache=x=>!bords.libres(Math.sign(x.y),x.s-0.1,x.s+0.1,v=>6*v.b<=x.h&&6*v.n>x.h+1).length;for(const k of['bac','transat','parasol'])mobilier[k]=mobilier[k].filter(x=>!cache(x));}   // pris dans un volume
  for(const x of mobilier.bac)poser('p_bac',mtx(x.s,x.y,x.h,1,1,1,0).clone(),{ville_beton_clair:new THREE.Color(1,1,1),terrasse_pierre:new THREE.Color(0.35,0.28,0.22)});
  for(const x of mobilier.transat)poser('p_transat',mtx(x.s,x.y,x.h,1,1,1,x.rot).clone(),{ville_bache:new THREE.Color(0.9,0.86,0.78)});
  for(const x of mobilier.parasol)poser('p_parasol',mtx(x.s,x.y,x.h,1,1,1,x.rot).clone(),{ville_bache:x.c});

  // ---- tronçons : côté × PAS m
  const groupe=new THREE.Group();groupe.name='terrasses';root.add(groupe);
  const tr=new Map(),_p=new THREE.Vector3(),PIECES=new Map();
  for(const p of P){_p.setFromMatrixPosition(p.m);let s=Math.atan2(_p.z,_p.x)*niveaux.FLOOR;if(s<0)s+=C;const side=_p.y>0?1:-1,i=Math.floor(s/PAS),key=side*1000+i;
    let t=tr.get(key);if(!t)tr.set(key,t={side,s0:i*PAS,s1:(i+1)*PAS,P:[],loin:[],etat:-1});t.P.push(p);}
  const blanc=new THREE.Color(1,1,1),stats={placements:P.length,troncons:tr.size,proche:{maillages:0,instances:0,tris:0},loin:{maillages:0,tris:0}};
  const triOf=g=>(g.index?g.index.count:g.attributes.position.count)/3;
  const matDe=(m,r)=>r&&r[m.name]?kit.materiaux.get(r[m.name])||m:m;
  const matLoin=m=>{if(!(m.name in LOIN))return m;const n=LOIN[m.name];return n?kit.materiaux.get(n)||m:null;};
  const yieldUI=()=>new Promise(r=>setTimeout(r,0));
  const _n=new THREE.Matrix3(),_v=new THREE.Vector3();
  for(const t of tr.values()){
    // proche : instances de chaque pièce (géométrie × matériau) du tronçon, rangées à part ; elles sont recopiées dans
    // l'InstancedMesh unique de la pièce quand le tronçon devient proche (voir majProches)
    t.pieces=new Map();
    for(const p of t.P)for(const part of geos.get(p.nom)){const mat=matDe(part.materiau,p.r),key=part.geometrie.uuid+'|'+mat.uuid;
      let e=t.pieces.get(key);if(!e)t.pieces.set(key,e={L:[]});e.L.push(p);
      let g=PIECES.get(key);if(!g)PIECES.set(key,g={geo:part.geometrie,mat,nom:p.nom,total:0});g.total++;}
    for(const [key,e] of t.pieces){const mat=PIECES.get(key).mat,n=e.L.length,M=new Float32Array(n*16),Cc=new Float32Array(n*3);
      e.L.forEach((p,i)=>{p.m.toArray(M,i*16);(p.t[mat.name]||blanc).toArray(Cc,i*3);});e.M=M;e.C=Cc;e.n=n;delete e.L;
      stats.proche.tris+=triOf(PIECES.get(key).geo)*n;stats.proche.instances+=n;}
    // lointaine : géométrie fusionnée par matériau (les vitres allumables gardent un numéro de fenêtre distinct)
    const parMatL=new Map();
    for(const p of t.P){const g=geos.get(p.nom+'_loin');if(!g)continue;for(const part of g){const mat=matLoin(matDe(part.materiau,p.r));if(!mat)continue;let e=parMatL.get(mat);if(!e)parMatL.set(mat,e=[]);e.push({part,p});}}
    // une géométrie fusionnée par teinte (immeubles de même teinte ensemble), une instance chacune : la teinte d'immeuble
    // passe par la couleur d'instance, comme de près
    for(const [mat,L] of parMatL){const fen=!!(mat.userData.kit||{}).fen,parT=new Map();let NV=0,NI=0,num=0;
      for(const e of L){const c=e.p.t[mat.name],q=x=>Math.round(x*5)/5,key=c?q(c.r)+','+q(c.g)+','+q(c.b):'';let g=parT.get(key);if(!g)parT.set(key,g={c:c||blanc,L:[],nv:0,ni:0});
        g.L.push(e);g.nv+=e.part.geometrie.attributes.position.count;g.ni+=e.part.geometrie.index.count;NV+=e.part.geometrie.attributes.position.count;NI+=e.part.geometrie.index.count;}
      const bm=new THREE.BatchedMesh(parT.size,NV,NI,mat);bm.name=mat.name+':terrasses_loin';bm.sortObjects=false;
      for(const g of parT.values()){
        const pos=new Float32Array(g.nv*3),nor=new Float32Array(g.nv*3),uv=new Float32Array(g.nv*2),cl=new Float32Array(g.nv*3),idx=new Uint32Array(g.ni);let ov=0,oi=0;
        for(const {part,p} of g.L){const G=part.geometrie,A=G.attributes,n=A.position.count;_n.getNormalMatrix(p.m);const du=fen?(num++)*8:0;
          for(let i=0;i<n;i++){_v.fromBufferAttribute(A.position,i).applyMatrix4(p.m);pos.set([_v.x,_v.y,_v.z],(ov+i)*3);
            _v.fromBufferAttribute(A.normal,i).applyMatrix3(_n).normalize();nor.set([_v.x,_v.y,_v.z],(ov+i)*3);
            uv[(ov+i)*2]=A.uv.getX(i)+du;uv[(ov+i)*2+1]=A.uv.getY(i);cl[(ov+i)*3]=A.color.getX(i);cl[(ov+i)*3+1]=A.color.getY(i);cl[(ov+i)*3+2]=A.color.getZ(i);}
          const I=G.index.array;for(let j=0;j<I.length;j++)idx[oi+j]=I[j]+ov;ov+=n;oi+=I.length;}
        const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.BufferAttribute(pos,3));geo.setAttribute('normal',new THREE.BufferAttribute(nor,3));
        geo.setAttribute('uv',new THREE.BufferAttribute(uv,2));geo.setAttribute('color',new THREE.BufferAttribute(cl,3));geo.setIndex(new THREE.BufferAttribute(idx,1));
        const id=bm.addInstance(bm.addGeometry(geo));bm.setColorAt(id,g.c);stats.loin.tris+=g.ni/3;}
      bm.computeBoundingBox();bm.computeBoundingSphere();bm.castShadow=false;bm.receiveShadow=true;bm.layers.set(1);bm.userData.noAO=true;   // pas d'occlusion ambiante au loin
      groupe.add(bm);t.loin.push(bm);stats.loin.maillages++;stats.loin.instances=(stats.loin.instances||0)+parT.size;}
    t.P=null;await yieldUI();}
  const TR=[...tr.values()];
  // version proche : UNE InstancedMesh par pièce pour tout le mur (comme les flottes de la colonie). En WebGPU, three.js
  // émet un appel de dessin par instance d'une BatchedMesh (≈ 40 000 instances proches : +50 ms de processeur mesurés),
  // et plusieurs InstancedMesh de même géométrie et de même matériau partageraient le tampon d'instances de la première
  // construite (état mis en cache par clé de matériau, voir cleUnique dans rendu.js) ; ici, une seule par pièce, dont les
  // instances des tronçons proches sont recopiées en tête, count = leur nombre
  // WebGPU : WebGPURenderer met en cache l'état construit par clé de programme du matériau, tampon d'instances compris
  // (voir cleUnique dans rendu.js, colonnesInstance dans city-tsl.js) : deux InstancedMesh d'un même matériau dessineraient
  // avec les instances de la première. Chaque pièce a donc son clone du matériau, à clé propre (WebGL n'en a pas besoin).
  const vues=new Set(),matVu=new Set();
  for(const g of PIECES.values()){if(vues.has(g.geo))g.geo=g.geo.clone();vues.add(g.geo);
    if(NOEUDS&&matVu.has(g.mat)){const m2=g.mat.clone(),base=g.mat.customProgramCacheKey?.()||'m';m2.name=g.mat.name;m2.userData=g.mat.userData;m2.customProgramCacheKey=()=>base+':'+m2.uuid;g.mat=m2;}
    else matVu.add(g.mat);
    const im=new THREE.InstancedMesh(g.geo,g.mat,g.total);im.name=g.mat.name+':terrasses';im.count=0;
    for(let i=0;i<g.total;i++)im.setColorAt(i,blanc);   // attribut de couleur créé avant le premier rendu (WebGPU)
    const k=g.mat.userData.kit||{};im.userData.ombre=!k.neon&&!k.fen&&!k.trans&&!g.mat.transparent&&g.mat!==feuille;
    // passe d'occlusion ambiante : façades seulement (mobilier, têtes, accessoires, refends : un appel de moins chacun)
    im.userData.noAO=!/^(v_rideau|v_sombre|v_lames|v_loggia|v_hall|b_cages|b_cage_bas|b_simple|b_boutique|v_boutique|j_mur)$/.test(g.nom);
    im.frustumCulled=false;im.castShadow=false;im.receiveShadow=true;im.layers.set(1);im.visible=false;groupe.add(im);g.im=im;stats.proche.maillages++;}
  let cleProches='';
  function majProches(ombre){const P_=TR.filter(t=>t.etat===1),cle=P_.map(t=>t.side*1000+t.s0).join(',');
    if(cle!==cleProches){cleProches=cle;
      for(const [key,g] of PIECES){let o=0;const im=g.im;
        for(const t of P_){const e=t.pieces.get(key);if(!e)continue;im.instanceMatrix.array.set(e.M,o*16);im.instanceColor.array.set(e.C,o*3);o+=e.n;}
        im.count=o;im.visible=o>0;if(o){im.instanceMatrix.needsUpdate=true;im.instanceColor.needsUpdate=true;}}}
    // pas d'ombres portées : dans les passes d'ombre (matériau de profondeur commun), WebGPURenderer lierait le tampon
    // d'instances d'une seule InstancedMesh à toutes (« Instance range … requires a larger buffer », voir city-tsl.js)
  }
  // bascule proche ↔ lointaine : distance au tronçon (le long de l'anneau, en travers vers le mur du côté, en hauteur)
  function update(player){let ombre=false;
    for(const t of TR){let n=0;
      if(player&&player.y!=null){const ds=Math.max(0,Math.abs(dS(player.s,(t.s0+t.s1)/2))-PAS/2);
        const dy=Math.max(0,Math.abs(player.y-t.side*165)-25),dh=Math.max(0,(player.alt||0)-95);
        const D=Math.hypot(ds,dy,dh);t.D=D;n=t.etat===1?(D<R_LOIN?1:0):(D<R_PROCHE?1:0);}
      else if(player&&player.s!=null){const D=Math.max(0,Math.abs(dS(player.s,(t.s0+t.s1)/2))-PAS/2);n=D<R_PROCHE?1:0;}
      if(n!==t.etat){t.etat=n;for(const m of t.loin)m.visible=!n;}
      if(n&&player&&player.y!=null&&t.D<R_OMBRE)ombre=true;}
    majProches(ombre);}
  update(null);
  stats.tours=tours.length;stats.ms=Math.round(performance.now()-t0);
  console.info('Terrasses posées',stats);
  return {groupe,update,stats};
}
