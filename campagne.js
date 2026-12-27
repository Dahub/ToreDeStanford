// =====================================================================================================================
// Campagne : fermes, domaines, hameaux, chalets, cabanes du lac, serres, engins, bêtes et palissages des vignes.
// Pièces Blender (modeles/campagne/campagne.glb, blender/campagne.py) ; emplacements choisis dans zones.js (SITES), où le
// sol s'aplanit et se couvre de gravier.
//  · planCampagne  : tout de suite, sans les modèles : positions, obstacles du promeneur, arbres des cours et des jardins ;
//  · creerCampagne : les maillages. Bâtiments fondus en un maillage par matière : la version lointaine de tous (index
//    réécrit quand on s'approche), la version détaillée de ceux à moins de R_PRES. Mobilier, bêtes et palissages : une
//    InstancedMesh par pièce, remplie autour du promeneur.
// Hasard privé, d'après la position.
// =====================================================================================================================
import * as THREE from 'three';
import {FLOOR,SEC,C,FROW,NROW,MONO_Y,LAKE,WATER,SITES,dS,wrapS,hash2,field,heightAt,zoneW,riverY,riverHalf,towerD,routeD,routeY,ROUTE_HW,sentierD,siteDe} from './zones.js';
import {cleUnique} from './rendu.js';
import {charger,hasard} from './terrasses.js';

const BASE=new URL('./modeles/campagne/',import.meta.url),R_PRES=120,PAS=18;
const PORTEE={c_vache:320,c_vache_broute:320,c_mouton:260,c_mouton_broute:260,c_cheval:320,c_tracteur:260,c_remorque:260,c_palissage:230,c_pont_bois:420,c_botte:420,c_tente:260};   // m ; 150 sinon
// obstacles : rectangles (x0,y0,x1,y1,hauteur) du repère de la pièce, façade vers −y ; un 6e terme : on marche dessus
const COL={c_longere:[[-9,-3.4,9,3.4,6]],c_maison:[[-5.25,-4,5.25,4,8]],c_maison_bois:[[-6,-3.3,6,3.3,6],[-2.6,-6.5,6,-3.3,0.14,1]],c_grange:[[-11,-5.5,11,5.5,7]],c_hangar:[[-9,4.2,9,4.6,5],[-8.7,0.6,-1,3.6,3],[-9,-4.5,-8.6,-4.1,4],[-3.1,-4.5,-2.8,-4.1,4],[2.8,-4.5,3.1,-4.1,4],[8.6,-4.5,9,-4.1,4]],
  c_silos:[[-6,-2,6.3,2,9]],c_chai:[[-13,-5,13,5,7],[-13,-9.5,13,-5,0.08,1]],c_chalet:[[-4.6,-3.9,4.6,3.9,7]],c_serre:[[-20,-6.3,20,6.3,5]],c_cabane_lac:[[-2.7,-1.7,2.7,2.9,5],[-3.9,-4.6,3.9,3.4,1.22,1],[-0.75,-11,0.75,-4.6,0.44,1]],
  c_table:[[-0.9,-0.75,0.9,0.75,0.8]],c_tonneaux:[[-0.9,-0.6,0.9,0.6,0.9]],c_buches:[[-1.5,-0.3,1.5,0.3,1.3]],c_ruches:[[-2.1,-0.35,2.1,0.35,0.9]],c_caisses:[[-0.9,-0.5,1.1,0.5,1]],c_puits:[[-1,-1,1,1,2.6]],c_tente:[[-1.5,-1.2,1.5,1.2,1.6]],c_tracteur:[[-2,-1.1,2.1,1.1,2.7]],c_remorque:[[-2.6,-1.1,2.3,1.1,2.6]]};
const BATI=new Set(['c_longere','c_maison','c_maison_bois','c_grange','c_hangar','c_silos','c_chai','c_chalet','c_serre','c_cabane_lac']);

export function planCampagne({flora,addPente,addCirc}){
  const B=[],P=[];
  const poser=(nom,s,y,rot,o={})=>{s=wrapS(s);const h=(o.h??heightAt(s,y)),c=Math.cos(rot),n=Math.sin(rot),p={nom,s,y,h,rot,ech:o.ech||1,ton:o.ton||1};(BATI.has(nom)?B:P).push(p);
    for(const [x0,y0,x1,y1,H,dessus] of COL[nom]||[]){const m=(y0+y1)/2;addPente(s+c*x0-n*m,y+n*x0+c*m,s+c*x1-n*m,y+n*x1+c*m,(y1-y0)/2,h+H,h+H,dessus?h+H-0.4:h-1,!dessus);}return p;};
  // ---- cours de ferme, domaines viticoles, hameaux : (u, v) dans le repère du site, v vers le jardin (l'arrière)
  for(const o of SITES.champs){const R=hasard(o.s*13+o.cy*7),g=o.sens,m=R()<0.5?1:-1,base=g>0?0:Math.PI;
    const mettre=(nom,u,v,a=0,q)=>poser(nom,o.s+u*g,o.y+v*g,base+a,q);
    const arbre=(t,u,v,sc=0.9)=>{const s=o.s+u*g,y=o.y+v*g;flora.add(t,s,y,sc*(0.85+R()*0.3),0.88+R()*0.24,R()*6.28,heightAt(s,y)-0.12);};
    const bois=()=>['oak','maple','birch'][Math.floor(R()*3)];
    if(o.k==='ferme'){const mai=['c_longere','c_maison','c_longere','c_maison_bois'][Math.floor(R()*4)];
      mettre(mai,-15*m,mai==='c_maison_bois'?10:9,0);mettre('c_grange',14*m,8.5,0);mettre('c_hangar',13.5*m,-13,Math.PI);if(R()<0.75)mettre('c_silos',-22.5*m,-12,Math.PI/2);
      mettre('c_tracteur',(3+R()*2)*m,-3.5,(R()-0.5)*0.9+(m>0?Math.PI:0));mettre('c_remorque',-11*m,-14,Math.PI/2+(R()-0.5)*0.3);if(R()<0.7)mettre('c_puits',-3*m,1.5);
      mettre('c_buches',-1.3*m,11,0);mettre('c_caisses',1.4*m,2.2,R());mettre('c_table',-21*m,-0.5,R()*0.5);
      arbre(bois(),-1*m,16.5,1);arbre('oak',-26*m,3,1.05);for(let u=-25;u<=25;u+=6.5)if(R()<0.8)arbre('fruit',u,18.2,0.85);for(let k=0;k<6;k++)arbre('shrub',-6*m-R()*18*m,3.4+R()*0.6,0.45);}
    else if(o.k==='domaine'){mettre('c_chai',9*m,8,0);const mai=R()<0.5?'c_maison':'c_longere';mettre(mai,-17*m,mai==='c_maison'?9.5:9,0);
      mettre('c_tonneaux',-2.6*m,-3,R()*3);mettre('c_tonneaux',-5*m,-1.8,R()*3);mettre('c_caisses',22.5*m,-6,R());mettre('c_tracteur',-18*m,-8,(R()-0.5)*0.6);mettre('c_hangar',-17*m,-15.2,Math.PI);
      for(let v=-19.5;v<=-7;v+=3.1)for(const u of[-0.6,8.4])arbre('cypress',u*m,v,0.8);for(const u of[13,18,23])arbre('olive',u*m,-14,0.95);for(let u=-24;u<=24;u+=6)if(R()<0.7)arbre(R()<0.5?'olive':'fruit',u,18.6,0.9);}
    else{const L={c_longere:19,c_maison:12,c_maison_bois:13,c_chalet:11};
      for(const c of[1,-1])for(let u=-51;u<44;){const cote=c>0?'haut':'bas',noms=Object.keys(L),nom=noms[Math.floor(R()*3.3)];let w=L[nom];if(u<11&&u+w>-11){u=11.5;continue;}if(u+w>53)break;
        mettre(nom,u+w/2,c*(nom==='c_longere'?9.6:10.6),c>0?0:Math.PI);if(R()<0.6)mettre(['c_buches','c_table','c_caisses'][Math.floor(R()*3)],u+w/2+(R()-0.5)*3,c*17,R()*0.4);
        arbre(R()<0.5?'fruit':bois(),u+w+1.6,c*(12+R()*5),0.75);for(let k=0;k<4;k++)arbre('shrub',u+w*R(),c*5.3,0.4);u+=w+3.4+R()*3;}
      mettre('c_puits',0,0.5,0.3);mettre('c_table',5.5,5.5,0.4);mettre('c_table',-6,-5.5,2);mettre('c_caisses',-5.5,6.5,0.2);mettre('c_tonneaux',7,-6,1);arbre('oak',-1,9.5,1.1);arbre('maple',1.5,-9.5,1);mettre('c_tracteur',-38,0.6,0.05);}}
  // ---- serres, granges et hangars des champs, bêtes des pâtures, ruches, engins au travail, palissages
  const loinEau=(s,y,m)=>Math.abs(y-riverY(s))>riverHalf(zoneW(s),s)+m;
  for(let cs=Math.ceil((2*SEC+80)/56);cs<Math.floor((4*SEC-80)/56);cs++)for(let cy=0;cy<NROW;cy++){
    const s=cs*56+28,y=cy*21-FROW+10.5,f=field(s,y);if(f.type===10||zoneW(s).a<0.95)continue;const R=hasard(cs*97+cy*1013);
    const libre=towerD(s,y)>=34&&Math.abs(y-MONO_Y)>=9&&[-24,0,24].every(a=>loinEau(s+a,y,13)&&routeD(s+a,y)>12&&sentierD(s+a,y)>11),grange=f.type===4&&libre&&hash2(cs,cy+50)<0.2;
    if(f.type===6&&libre)poser('c_serre',s,y,0,{h:Math.min(...[-20,0,20].flatMap(a=>[-6,0,6].map(b=>heightAt(s+a,y+b))))});
    if(grange)poser(R()<0.6?'c_grange':'c_hangar',s+(R()<0.5?-12:12),y+1,R()<0.5?0:Math.PI);
    if(f.type===4){const k=R(),esp=k<0.45?'c_vache':k<0.76?'c_mouton':k<0.86?'c_cheval':null;if(!esp)continue;const n=esp==='c_vache'?4+R()*6:esp==='c_mouton'?7+R()*11:2+R()*3,cx=s+(R()-0.5)*20,cap=R()*6.28,pris=[];
      for(let i=0,q=0;q<n&&i<60;i++){const a=cx+(R()+R()-1)*24,b=y+(R()-0.5)*15;if(Math.abs(a-s)>25||!loinEau(a,b,4)||routeD(a,b)<5||sentierD(a,b)<3.5||towerD(a,b)<28||Math.abs(b-MONO_Y)<2)continue;if(grange&&Math.abs(b-y)<8.5)if(Math.abs(Math.abs(a-s)-12)<13.5)continue;
        if(pris.some(p=>Math.hypot(p[0]-a,p[1]-b)<(esp==='c_mouton'?1.3:2.8)))continue;pris.push([a,b]);q++;const nom=esp!=='c_cheval'&&R()<0.6?esp+'_broute':esp;poser(nom,a,b,cap+(R()+R()-1)*1.5,{ech:0.9+R()*0.18,ton:0.8+R()*0.3});addCirc(a,b,esp==='c_mouton'?0.4:0.75,heightAt(a,b)+1.4);}}
    if(f.type===8&&R()<0.4&&libre)poser('c_ruches',s-20+R()*40,y+9.9,0);
    if((f.type===2||f.type===1)&&libre&&R()<0.1){const a=(R()<0.5?0:Math.PI)+(R()-0.5)*0.06,q=s+(R()-0.5)*30;poser('c_tracteur',q,y+2,a);if(R()<0.6)poser('c_remorque',q-Math.cos(a)*5.2,y+2-Math.sin(a)*5.2,a);}
    if(f.type===7)for(let yy=y-8.3;yy<y+8.7;yy+=2.6)for(let k=0;k<6;k++){const a=s-25.5+8.5*k,ok=q=>loinEau(q,yy,9.5)&&towerD(q,yy)>25&&Math.abs(yy-MONO_Y)>2.2&&routeD(q,yy)>ROUTE_HW+1.4&&sentierD(q,yy)>2.3;if(ok(a)&&ok(a+8.5))P.push({nom:'c_palissage',s:a+4.25,y:yy,h:heightAt(a+4.25,yy),rot:0,ech:1,ton:1});}}
  // ---- forêt et lac : chalets, aires de tentes, panneaux au départ des chemins, cabanes sur pilotis
  for(const o of SITES.nature){const R=hasard(o.s*7+31),c=Math.cos(o.rot),n=Math.sin(o.rot),en=(nom,x,y,a=0,q)=>poser(nom,o.s+c*x-n*y,o.y+n*x+c*y,o.rot+a,q);
    if(o.v<0.27){for(let k=0;k<5;k++){const a=0.6+k*1.05,r=6.3+R();en('c_tente',Math.sin(a)*r,-Math.cos(a)*r,a+Math.PI/2+(R()-0.5)*0.4);}en('c_table',0.6,-0.8,0.5);en('c_buches',-2.6,1.8,0.8);}
    else{en(o.v>0.78?'c_maison_bois':'c_chalet',0,1.2);en('c_table',-5.8,-4.6,0.3);if(R()<0.6)en('c_buches',6.6,2.5,Math.PI/2);if(R()<0.4)en('c_ruches',-6,7,0.2);}}
  SITES.sentiers.forEach(L=>{const a=L[L.length-1],r=routeY(a[0]);if(Math.abs(a[1]-r)<3)poser('c_panneau',a[0]+1.9,r+ROUTE_HW+1.2,0);});
  for(const o of SITES.lac){const rot=o.sens<0?Math.PI:0,h=Math.max(WATER+0.15,heightAt(o.s,o.y+o.sens*8));poser('c_cabane_lac',o.s,o.y,rot,{h});addPente(o.s,o.y+o.sens*8.2,o.s,o.y+o.sens*3.4,0.75,h+0.1,h+1.2,h-0.6);
    addPente(o.s,o.y-o.sens*4.6,o.s,o.y-o.sens*6,0.6,h+1.2,h+0.44,h-0.6);}
  return {B,P};}

export async function creerCampagne({root,plan,kit,mtx,addFill,T,ANISO}){
  const t0=performance.now(),fiche=await fetch(new URL('campagne.json',BASE)).then(r=>r.json()),N=fiche.palette.length;
  const tex=(url,srgb,k=1)=>{const t=T(url,srgb,k,k);t.flipY=false;return t;};
  const paire=(nom,cote)=>[tex('modeles/campagne/'+nom+'_c.webp',true,1/cote),tex('modeles/campagne/'+nom+'_n.webp',false,1/cote)];
  const TX={camp_pierre:paire('pierre',3),camp_tuile:paire('tuile',2),camp_bardage:paire('bardage',2.4),camp_zinc:paire('zinc',3),camp_enduit:paire('enduit',3)},fen=tex('modeles/ville/materiaux/fenetres_c.webp',true),leaf=T('tex/leaf_broad.png',true);
  const dPal=(f)=>{const d=new Uint8Array(N*4);fiche.palette.forEach((h,i)=>{const c=f(parseInt(h.slice(1),16),i);d.set([c>>16&255,c>>8&255,c&255,255],i*4);});const t=new THREE.DataTexture(d,N,1);t.colorSpace=THREE.SRGBColorSpace;t.magFilter=t.minFilter=THREE.NearestFilter;t.needsUpdate=true;return t;};
  const pal=dPal(h=>h),lueurs=dPal((h,i)=>i===fiche.noms.indexOf('phare')?0xffd9a0:0),nuit=[];
  // un matériau neuf par maillage : en WebGPU, un matériau partagé partagerait aussi les instances
  const neuf=nom=>{let m;const std=o=>new THREE.MeshStandardMaterial(o);
    if(TX[nom])m=std({map:TX[nom][0],normalMap:TX[nom][1],normalScale:new THREE.Vector2(1,-1),roughness:nom==='camp_zinc'?0.45:0.9,metalness:nom==='camp_zinc'?0.35:0});
    else if(nom==='camp_vitre'){m=std({map:fen,color:0x5a626a,roughness:0.12,metalness:0.1,emissive:0xffffff,emissiveMap:fen,emissiveIntensity:0});nuit.push([m,1.5]);}
    else if(nom==='camp_feuille')m=std({map:leaf,alphaTest:0.45,side:THREE.DoubleSide,roughness:0.85,color:0xa9c48e});
    else if(nom==='camp_film')m=std({color:0xe6eef0,roughness:0.22,transparent:true,opacity:0.24,side:THREE.DoubleSide,depthWrite:false});
    else if(nom==='camp_verre')m=std({color:0x1c2428,roughness:0.08,metalness:0.2});
    else{m=std({map:pal,roughness:0.78,emissive:0xffffff,emissiveMap:lueurs,emissiveIntensity:0});nuit.push([m,3]);}
    m.name=nom;m.vertexColors=true;return cleUnique(addFill(m),'camp');};
  const noms=[...Object.keys(TX),'camp_vitre','camp_feuille','camp_film','camp_verre','camp_palette'],extra=Object.fromEntries(noms.map(n=>[n,{name:n}])),geos=await charger(new URL('campagne.glb',BASE).href,kit,extra);
  // COLOR_0 du kit (R occlusion, G salissure) → une teinte
  for(const L of geos.values())for(const {geometrie:g} of L){const c=g.attributes.color,n=c.count,a=new Float32Array(n*3);for(let i=0;i<n;i++){const v=(0.25+0.75*c.getX(i))*(1-0.25*c.getY(i));a.fill(v,i*3,i*3+3);}g.setAttribute('color',new THREE.BufferAttribute(a,3));}
  // palissage : une travée de 8,5 m, piquet et deux fils
  {const G={p:[],n:[],uv:[],c:[],i:[]},boite=(x0,y0,z0,x1,y1,z1,ci)=>{const g=new THREE.BoxGeometry(x1-x0,y1-y0,z1-z0).translate((x0+x1)/2,(y0+y1)/2,(z0+z1)/2),k=G.p.length/3;G.p.push(...g.attributes.position.array);G.n.push(...g.attributes.normal.array);for(let i=0;i<24;i++){G.uv.push((ci+0.5)/N,0.5);G.c.push(1,1,1);}G.i.push(...[...g.index.array].map(q=>q+k));};
    const b=fiche.noms.indexOf('bois'),f=fiche.noms.indexOf('metal');boite(-4.29,-0.4,-0.04,-4.21,1.75,0.04,b);boite(4.21,-0.4,-0.04,4.29,1.75,0.04,b);boite(-0.03,-0.4,-0.03,0.03,1.7,0.03,b);for(const h of[0.75,1.25,1.65])boite(-4.25,h-0.006,-0.006,4.25,h+0.006,0.006,f);
    const g=new THREE.BufferGeometry();for(const [n,a,t] of[['position',G.p,3],['normal',G.n,3],['uv',G.uv,2],['color',G.c,3]])g.setAttribute(n,new THREE.Float32BufferAttribute(a,t));g.setIndex(G.i);geos.set('c_palissage',[{geometrie:g,materiau:extra.camp_palette}]);}

  const grp=new THREE.Group();grp.name='campagne';root.add(grp);let appels=0;const B=plan.B,mat3=new THREE.Matrix3(),v=new THREE.Vector3();
  for(const p of [...B,...plan.P])p.m=mtx(p.s,p.y,p.h,p.ech*(p.lx||1),p.ech,p.ech*(p.lz||1),p.rot).clone();
  // maillage par matière dont le contenu est recomposé ; cap : sommets et indices
  const fondre=(nom,cap,ombre)=>{const g=new THREE.BufferGeometry();for(const [n,t] of[['position',3],['normal',3],['uv',2],['color',3]])g.setAttribute(n,new THREE.BufferAttribute(new Float32Array(cap.v*t),t));g.setIndex(new THREE.BufferAttribute(new Uint32Array(cap.i),1));g.setDrawRange(0,0);
    const o=new THREE.Mesh(g,neuf(nom));o.name='campagne:'+(ombre?'pres:':'loin:')+nom;o.frustumCulled=false;o.castShadow=ombre&&nom!=='camp_film';o.receiveShadow=true;o.userData.noAO=true;o.visible=false;grp.add(o);appels++;return o;};
  const copier=(o,part,m,kv,ki)=>{const g=part.geometrie,A=o.geometry.attributes,n=g.attributes.position.count,I=o.geometry.index.array;mat3.getNormalMatrix(m);
    for(let i=0;i<n;i++){v.fromBufferAttribute(g.attributes.position,i).applyMatrix4(m).toArray(A.position.array,(kv+i)*3);v.fromBufferAttribute(g.attributes.normal,i).applyNormalMatrix(mat3).toArray(A.normal.array,(kv+i)*3);A.uv.array[(kv+i)*2]=g.attributes.uv.getX(i);A.uv.array[(kv+i)*2+1]=g.attributes.uv.getY(i);}
    A.color.array.set(g.attributes.color.array,kv*3);const J=g.index.array;for(let i=0;i<J.length;i++)I[ki+i]=J[i]+kv;return [n,J.length];};
  const taille=(L,suf)=>{const t={};for(const b of L)for(const q of geos.get(b.nom+suf)){const e=t[q.materiau.name]??={v:0,i:0};e.v+=q.geometrie.attributes.position.count;e.i+=q.geometrie.index.count;}return t;};
  // lointain : tout, avec la plage d'indices de chaque bâtiment
  const loin={},plages={};for(const [n,c] of Object.entries(taille(B,'_loin'))){loin[n]=fondre(n,c,false);plages[n]=[];}
  {const k={};B.forEach((b,j)=>{for(const q of geos.get(b.nom+'_loin')){const n=q.materiau.name,e=k[n]??={v:0,i:0},[a,c]=copier(loin[n],q,b.m,e.v,e.i);plages[n].push([j,e.i,c]);e.v+=a;e.i+=c;}});for(const n in loin)loin[n].userData.plein=loin[n].geometry.index.array.slice();}
  // proche : la place du voisinage le plus fourni
  const voisins=(s,y,r)=>B.map((b,j)=>j).filter(j=>Math.hypot(dS(B[j].s,s),B[j].y-y)<r),capMax={};for(const b of B)for(const [n,c] of Object.entries(taille(voisins(b.s,b.y,R_PRES*1.6).map(j=>B[j]),''))){const e=capMax[n]??={v:0,i:0};e.v=Math.max(e.v,c.v);e.i=Math.max(e.i,c.i);}
  const pres={};for(const [n,c] of Object.entries(capMax))pres[n]=fondre(n,c,true);
  let cleB=null;function batiments(L){const cle=L.join();if(cle===cleB)return;cleB=cle;const S=new Set(L),k={};
    for(const n in pres)k[n]={v:0,i:0};
    for(const j of L)for(const q of geos.get(B[j].nom)){const n=q.materiau.name,e=k[n],g=q.geometrie,o=pres[n];if(e.v+g.attributes.position.count>o.geometry.attributes.position.count||e.i+g.index.count>o.geometry.index.count)continue;const [a,c]=copier(o,q,B[j].m,e.v,e.i);e.v+=a;e.i+=c;}
    for(const n in pres){const g=pres[n].geometry;pres[n].visible=k[n].i>0;g.setDrawRange(0,k[n].i);if(k[n].i){for(const a in g.attributes)g.attributes[a].needsUpdate=true;g.index.needsUpdate=true;}}
    for(const n in loin){const g=loin[n].geometry,I=g.index.array,F=loin[n].userData.plein;let w=0;for(const [j,i0,c] of plages[n])if(!S.has(j)){I.set(F.subarray(i0,i0+c),w);w+=c;}g.setDrawRange(0,w);g.index.needsUpdate=true;loin[n].visible=w>0;}}
  // mobilier, bêtes, palissages
  const LOTS=[],parNom=new Map(),compte={};for(const p of plan.P.sort((a,b)=>a.s-b.s)){let l=parNom.get(p.nom);if(!l)parNom.set(p.nom,l=[]);l.push(p);}for(const p of [...B,...plan.P])compte[p.nom]=(compte[p.nom]||0)+1;
  const col=new THREE.Color();for(const [nom,L] of parNom){const r=PORTEE[nom]||150;let cap=0,a=0;for(let b=0;b<L.length;b++){while(L[b].s-L[a].s>2*r+2*PAS)a++;cap=Math.max(cap,b-a+1);}
    for(const part of geos.get(nom)){const im=new THREE.InstancedMesh(part.geometrie.clone(),neuf(part.materiau.name),cap);for(let i=0;i<cap;i++)im.setColorAt(i,col.setScalar(1));im.name='campagne:'+nom;im.count=0;im.visible=false;im.frustumCulled=false;im.castShadow=nom!=='c_palissage';im.receiveShadow=true;im.userData.noAO=true;grp.add(im);LOTS.push({im,L,r,cap});appels++;}}
  let ps=null,py=0;function update(j){if(!j)return;const q={s:j.s,y:j.y??0,alt:j.alt??60},s=q.s;if(ps!==null&&Math.hypot(dS(s,ps),q.y-py)<PAS)return;ps=s;py=q.y;
    batiments(q.alt<140?voisins(s,q.y,R_PRES):[]);
    for(const {im,L,r,cap} of LOTS){let n=0;for(const p of L)if(n<cap&&Math.hypot(dS(p.s,s),p.y-q.y)<r+PAS){im.setMatrixAt(n,p.m);im.setColorAt(n,col.setScalar(p.ton));n++;}im.count=n;im.visible=n>0;if(n){im.instanceMatrix.needsUpdate=true;im.instanceColor.needsUpdate=true;}}}
  batiments([]);
  const stats={batiments:B.length,pieces:plan.P.length,appels,ms:Math.round(performance.now()-t0),compte};console.info('Campagne',stats);
  return {update,stats,groupe:grp,setNight(k){for(const [m,f] of nuit)m.emissiveIntensity=k*f;}};}
