// =====================================================================================================================
// Circulation : les véhicules autonomes (modeles/ville/vehicules/vehicules.glb, blender/ville_vehicules.py), voitures et
// camions, qui roulent dans les rues de la ville et sur la route de campagne (city.js, planRues), et ceux qui se rechargent :
// aux bornes de l'avenue, et dans les stations à ombrière posées derrière les trottoirs là où le sol est libre.
//  · réseau : les axes de planRues se coupent en carrefours ; entre deux carrefours, une voie par sens (les rues étroites
//    sont à sens unique). Une voie obstruée ou sans issue est retirée : aucun véhicule n'arrive au bout d'une impasse, aucun
//    n'apparaît ni ne disparaît, tous tournent sans fin dans la même boucle fermée ;
//  · conduite : distance au véhicule qui précède, carrefour réservé (un seul mouvement à la fois, ou plusieurs tout droit
//    sur le même axe) et jamais bloqué (on n'y entre que si la sortie est libre), arrêt pour le promeneur ; certaines voitures
//    font la navette et s'arrêtent aux abris de l'avenue ;
//  · rendu : un appel de dessin par type et par distance. La matière est portée par les sommets (voir le script Blender) ;
//    l'attribut d'instance aTeinte donne la couleur de carrosserie et l'intensité des feux arrière (freinage) ; −1 sous une
//    ombrière de recharge, dont les réglettes éclairent la carrosserie la nuit.
// Hasard privé : la suite commune rnd du diorama n'est pas touchée.
// =====================================================================================================================
import * as THREE from 'three';
import {C,FLOOR,dS,sm,wrapS,allee,field,SEC} from './zones.js';
import {NOEUDS,TSL,cleUnique,partage} from './rendu.js';

const BASE=new URL('./modeles/ville/vehicules/',import.meta.url);
const R_PROCHE=80,R_LOIN=1500;                       // bascule proche ↔ lointaine, fin d'affichage (m)
const HAUT=0.05,HAUT_PARVIS=0.09,HAUT_TROTTOIR=0.14; // dessus de la chaussée (RUE.HR), des parvis de gare, des trottoirs (RUE.HK)
function hasard(g){let a=(g>>>0)^0x9e3779b9;return ()=>{a|=0;a=(a+0x6d2b79f5)|0;let t=Math.imul(a^(a>>>15),1|a);t=(t+Math.imul(t^(t>>>7),61|t))^t;return((t^(t>>>14))>>>0)/4294967296;};}

// teintes de carrosserie (linéaires) : nacre, argent, graphite, bleu glacier, pétrole, cuivre, sable, vert sauge
const NACRE=[0.70,0.71,0.71],ARGENT=[0.40,0.42,0.44],GRAPHITE=[0.045,0.048,0.054];
const TYPES={voiture:{teintes:[NACRE,NACRE,NACRE,ARGENT,ARGENT,GRAPHITE,GRAPHITE,[0.36,0.48,0.54],[0.020,0.095,0.115],[0.36,0.13,0.055],[0.50,0.42,0.31],[0.19,0.26,0.20]]},
  camion:{teintes:[NACRE,ARGENT,GRAPHITE,[0.03,0.13,0.16],[0.55,0.24,0.03]]},
  scooter_gare:{teintes:[[0.55,0.07,0.05],[0.75,0.75,0.72],[0.06,0.06,0.07],[0.07,0.16,0.36],[0.22,0.42,0.32],[0.70,0.42,0.06]]}};
// pièces immobiles : distance de bascule proche → lointaine, fin d'affichage (m), nombre de pièces proches
const FIXES={scooter_gare:[22,300,130],station:[90,900,40],borne:[32,260,60],borne_cable:[45,45,60],station_cable_g:[60,60,60],station_cable_d:[60,60,60]};

// ---------------------------------------------------------------------------------------------------------------- réseau
export function reseau({RU,world,heightAt,inEsplanade,towerD}){
  const A=RU.A,parvis=RU.parvis||[];
  const ceint=A.find(a=>a.ceint),tab=[];if(ceint)for(let u=ceint.u0;u<ceint.u1;u+=2){const p=ceint.pt(u,0);tab.push([u,p[0],p[1]]);}
  const uSur=(b,s,y)=>{if(b.uOf)return b.uOf(s,y);let m=null,d=1e9;for(const t of tab){const e=Math.hypot(dS(t[1],s),t[2]-y);if(e<d){d=e;m=t[0];}}return m;};
  // croisements, regroupés en carrefours (la rue longue du haut, la ceinture et la route se rejoignent au même point)
  const N=[];const noeud=(s,y)=>{let n=N.find(n=>Math.hypot(dS(n.s,s),n.y-y)<13);if(!n)N.push(n={s,y,bras:new Map(),occ:new Map(),prio:null});return n;};
  for(const a of A)for(const b of A){if(a===b||b.route||b.rang<=a.rang&&!a.route||a.ceint||(a.route&&!b.ceint))continue;
    const g=u=>{const [s,y]=a.pt(u,0);return b.dans(s,y)?b.lat(s,y):NaN;},X=[];
    for(let u=a.u0;u<a.u1-3;u+=3){let g0=g(u),x0=u,x1=u+3;if(!(g0*g(x1)<=0))continue;for(let k=0;k<20;k++){const m=(x0+x1)/2;if(g(m)*g0>0)x0=m;else x1=m;}X.push((x0+x1)/2);}
    for(const u of[a.u0,a.u1])if(Math.abs(g(u))<2.5&&!X.some(x=>Math.abs(x-u)<6))X.push(u);
    for(const u of X){const [s,y]=a.pt(u,0),n=noeud(s,y);if(!n.bras.has(a))n.bras.set(a,u);if(!n.bras.has(b))n.bras.set(b,uSur(b,s,y));}}
  // retrait de la ligne d'arrêt de l'axe a au carrefour n, dans le sens d : au-delà du passage piéton
  const retrait=(n,a,d)=>{const u0=n.bras.get(a);let r=6;for(let x=2;x<60;x+=0.5){let u=u0+d*x;if(a.ceint)u=((u%a.u1)+a.u1)%a.u1;else if(u<a.u0||u>a.u1)break;const [s,y]=a.pt(u,0);
      for(const b of n.bras.keys())if(b!==a&&!(b.route||(a.route&&!b.ceint))&&b.dans(s,y)&&Math.abs(b.lat(s,y))<b.hw+4.6)r=x+0.5;}
    return r;};
  const dansParvis=u=>{let k=0;for(const [a,b] of parvis)k=Math.max(k,sm(a-22,a-2,u)*(1-sm(b+2,b+22,u)));return k;};
  const E=[];let etroites=0,rejets={court:0,sol:0,obstacle:0};const gene=[];
  for(const a of A){const L=N.filter(n=>n.bras.has(a)).map(n=>[n.bras.get(a),n]).sort((p,q)=>p[0]-q[0]);if(L.length<2)continue;
    const deux=a.mono||a.ceint||a.route||a.rh>=2.6,sens=deux?[1,-1]:[(etroites++)%2?1:-1];
    for(let i=0;i<(a.ceint?L.length:L.length-1);i++){const [ua,na]=L[i],[ub0,nb]=L[(i+1)%L.length],ub=ub0>ua?ub0:ub0+a.u1;
      if(a.ceint){const [s,y]=a.pt(((ua+ub)/2)%a.u1,0);if(!a.dans(s,y))continue;}   // la ceinture s'interrompt là où la ville touche les murs
      const r0=retrait(na,a,1),r1=retrait(nb,a,-1),x0=ua+r0,x1=ub-r1;if(x1-x0<7){rejets.court++;continue;}
      for(const d of sens){const de=d>0?na:nb,vers=d>0?nb:na,uA=d>0?x0:x1,uB=d>0?x1:x0;
        const x=a.mono?3.5:deux?a.rh/2:0,o=u=>a.mono?-d*(x+(2.3-x)*dansParvis(u)):-d*x;
        const pt=u=>{const v=a.ceint?((u%a.u1)+a.u1)%a.u1:u;return a.pt(v,o(v));},dir=u=>{const v=a.ceint?((u%a.u1)+a.u1)%a.u1:u,t=a.dir(v),n=Math.hypot(t[0],t[1])||1;return [t[0]/n*d,t[1]/n*d];};
        // longueur vraie et table position → u
        const n=Math.max(2,Math.ceil((x1-x0)/4)),T=[0];let p=pt(uA);for(let k=1;k<=n;k++){const q=pt(uA+(uB-uA)*k/n);T.push(T[k-1]+Math.hypot(dS(q[0],p[0]),q[1]-p[1]));p=q;}
        const e={a,d,de,vers,uA,uB,T,L:T[n],pt,dir,V:[],arrets:[],vmax:a.route?13:a.mono?9:a.ceint?9:a.bas?5:6.5};
        let ok=true;for(let k=0;k<=n*2&&ok;k++){const u=uA+(uB-uA)*k/(2*n),[s,y]=pt(u),pv=inEsplanade(s,y,0.5);
          if(!a.route&&((pv&&!a.mono)||towerD(s,y)<31)){ok=false;rejets.sol++;}
          else if(world.blocked(s,y,Math.max(0.1,heightAt(s,y)),0.85,false)){ok=false;rejets.obstacle++;gene.push([Math.round(s),Math.round(y)]);}}
        if(ok)E.push(e);}}}
  // u à la distance x de l'entrée de la voie
  for(const e of E)e.u=x=>{const n=e.T.length-1;let k=Math.min(n-1,Math.max(0,Math.floor(x/e.L*n)));while(k>0&&e.T[k]>x)k--;while(k<n-1&&e.T[k+1]<x)k++;const f=Math.min(1,Math.max(0,(x-e.T[k])/(e.T[k+1]-e.T[k]||1)));return e.uA+(e.uB-e.uA)*(k+f)/n;};
  // on ne garde que la plus grande partie fortement connexe : partout où l'on entre, on ressort
  const suite=new Map(E.map(e=>[e,E.filter(f=>f.de===e.vers&&!(f.a===e.a&&f.d===-e.d))]));
  const atteint=(e0,S)=>{const V=new Set([e0]),P=[e0];while(P.length)for(const f of S.get(P.pop()))if(!V.has(f)){V.add(f);P.push(f);}return V;};
  const avant=new Map(E.map(e=>[e,[]]));for(const [e,L] of suite)for(const f of L)avant.get(f).push(e);
  let garde=new Set();for(const e0 of E.filter(e=>e.a.ceint).slice(0,6)){const F=atteint(e0,suite),B=atteint(e0,avant),S=new Set([...F].filter(e=>B.has(e)));if(S.size>garde.size)garde=S;}
  const V=E.filter(e=>garde.has(e));for(const e of V)e.suite=suite.get(e).filter(f=>garde.has(f));
  const perdues=E.filter(e=>!garde.has(e)).map(e=>[e.a.ceint?'ceinture':e.a.trav?'transversale':'longue',e.d,...e.pt((e.uA+e.uB)/2).map(Math.round)]);
  return {voies:V,noeuds:N,total:E.length,rejets,gene,perdues};}

// --------------------------------------------------------------------------------------------------------------- matière
function matiere(addFill,reg){
  const m=new THREE.MeshStandardMaterial({color:0xffffff,roughness:0.5,metalness:0,envMapIntensity:0.95});
  if(NOEUDS){const {attribute,uv,mix,vec3,step,float}=TSL;addFill(m);
    const te=attribute('aTeinte','vec4'),coul=attribute('color','vec3'),u0=uv(0),u1=uv(1),av=step(0.2,u1.y).mul(float(1).sub(step(0.6,u1.y))),ar=step(0.6,u1.y).mul(float(1).sub(step(0.9,u1.y))),pe=step(0.9,u1.y);
    m.colorNode=coul.mul(mix(vec3(1),te.rgb,u1.x)).mul(partage(reg.corps));m.roughnessNode=u0.x;m.metalnessNode=u0.y;
    m.emissiveNode=m.emissiveNode.add(coul.mul(av.mul(partage(reg.avant)).mul(step(0.01,te.a)).add(ar.mul(partage(reg.arriere)).mul(te.a.max(0))).add(pe.mul(partage(reg.permanent)))));
    m.emissiveNode=m.emissiveNode.add(coul.mul(mix(vec3(1),te.rgb,u1.x)).mul(te.a.negate().max(0)).mul(partage(reg.abri)));}
  else addFill(m,'vehicule',sh=>{sh.uniforms.uAvant=reg.avant;sh.uniforms.uArriere=reg.arriere;sh.uniforms.uCorps=reg.corps;sh.uniforms.uPerm=reg.permanent;sh.uniforms.uAbri=reg.abri;
    const v='varying vec3 vCoul;varying vec4 vTe;varying vec2 vMa;varying vec2 vLu;\n';
    sh.vertexShader='attribute vec4 aTeinte;attribute vec3 aCoul;attribute vec2 aMat;attribute vec2 aLum;\n'+v+sh.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvCoul=aCoul;vTe=aTeinte;vMa=aMat;vLu=aLum;');
    sh.fragmentShader='uniform float uAvant,uArriere,uCorps,uPerm,uAbri;\n'+v+sh.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\ndiffuseColor.rgb*=uCorps*vCoul*mix(vec3(1.0),vTe.rgb,vLu.x);')
      .replace('#include <roughnessmap_fragment>','float roughnessFactor=vMa.x;').replace('#include <metalnessmap_fragment>','float metalnessFactor=vMa.y;')
      .replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\ntotalEmissiveRadiance+=vCoul*(step(0.2,vLu.y)*(1.0-step(0.6,vLu.y))*uAvant*step(0.01,vTe.a)+step(0.6,vLu.y)*(1.0-step(0.9,vLu.y))*uArriere*max(vTe.a,0.0)+step(0.9,vLu.y)*uPerm)+uAbri*max(-vTe.a,0.0)*vCoul*mix(vec3(1.0),vTe.rgb,vLu.x);');});
  return m;}

async function charger(){
  const [{GLTFLoader},{DRACOLoader},F]=await Promise.all([import('three/addons/loaders/GLTFLoader.js'),import('three/addons/loaders/DRACOLoader.js'),fetch(new URL('vehicules.json',BASE)).then(r=>{if(!r.ok)throw new Error('vehicules.json '+r.status);return r.json();})]);
  const draco=new DRACOLoader().setDecoderPath(new URL('libs/draco/gltf/',import.meta.resolve('three/addons/')).href);
  const g=await new GLTFLoader().setDRACOLoader(draco).loadAsync(new URL('vehicules.glb',BASE).href);draco.dispose();
  g.scene.updateMatrixWorld(true);const G=new Map();
  g.scene.traverse(o=>{if(!o.isMesh)return;const geo=o.geometry.clone().applyMatrix4(o.matrixWorld),c=geo.attributes.color,n=c.count,f=new Float32Array(n*3);
    for(let i=0;i<n;i++){f[i*3]=c.getX(i);f[i*3+1]=c.getY(i);f[i*3+2]=c.getZ(i);}// l'export glTF retourne v : métal et lueur sont lus en 1 − v
    for(const k of['uv','uv1']){const a=geo.attributes[k],t=new Float32Array(n*2);for(let i=0;i<n;i++){t[i*2]=a.getX(i);t[i*2+1]=1-a.getY(i);}geo.setAttribute(k,new THREE.BufferAttribute(t,2));}
    geo.deleteAttribute('color');const at=new THREE.BufferAttribute(f,3);
    if(NOEUDS)geo.setAttribute('color',at);else{geo.setAttribute('aCoul',at);geo.setAttribute('aMat',geo.attributes.uv);geo.setAttribute('aLum',geo.attributes.uv1);}
    G.set(o.name,geo);});
  return {G,F};}

// ----------------------------------------------------------------------------------------------------------- circulation
export async function creerCirculation({root,RU,abris=[],scooters=[],world,heightAt,inEsplanade,towerD,surCanal,addPente,addCirc,libreA,basse,terrain,addFill,canvasTex}){
  const {G,F}=await charger(),R=hasard(0x7ea1),Q=reseau({RU,world,heightAt,inEsplanade,towerD}),V=[],GARES=[];
  // ---- flotte
  const noms=['voiture','camion'].filter(n=>F[n]&&G.has(n)&&G.has(n+'_loin'));if(noms.length<2)throw new Error('modèles de véhicules incomplets');
  const neuf=(nom,e,x)=>{const f=F[nom],t=TYPES[nom].teintes,v={nom,f,e,x,v:0,vm:0.85+R()*0.3,t:t[Math.floor(R()*t.length)],n:null,rot:0,s:0,y:0,h:0,frein:0,att:0,roule:R()*6,choix:null,noeud:null,att0:0};e.V.push(v);V.push(v);return v;};
  // les camions restent hors des ruelles des Bas-Quartiers (voir aussi choisir)
  const tirer=a=>!a.bas&&R()<(a.mono||a.ceint?0.20:0.12)?'camion':'voiture';
  for(const e of Q.voies){const pas=e.a.route?430:e.a.mono?70:e.a.ceint?95:115;let x=R()*pas;
    while(x<e.L-3){if(x>4&&!e.V.some(w=>Math.abs(w.x-x)<16)){const v=neuf(tirer(e.a),e,x);v.navette=v.nom==='voiture'&&e.a.mono&&R()<0.22;}x+=pas*(0.5+R());}
    e.V.sort((a,b)=>b.x-a.x);
    if(e.a.mono)for(const [s,y] of abris){if((y-e.pt((e.uA+e.uB)/2)[1])*-e.d<0)continue;   // l'abri est du côté droit de la voie
        const q=(s-e.uA)/(e.uB-e.uA);if(q>0.05&&q<0.95)e.arrets.push(q*e.L+1.5);}}
  // ---- recharge le long des trottoirs de l'avenue, entre les carrefours, hors ponts, parvis et arrêts : une borne par place
  const RC=F.recharge,FIXE=[],garer=(nom,s,y,h,rot,abri=false)=>{const f=F[nom],t=TYPES[nom].teintes,l=f.longueur/2-0.1,c=Math.cos(rot),n=Math.sin(rot);
    GARES.push({nom,f,s:wrapS(s),y,h,rot,t:t[Math.floor(R()*t.length)],frein:0,roule:R()*6,gare:true,abri});addPente(s-c*l,y-n*l,s+c*l,y+n*l,f.largeur/2-0.05,f.hauteur,f.hauteur,-1,true);};
  const fixer=(nom,s,y,h,rot)=>{if(G.has(nom))FIXE.push({nom,s:wrapS(s),y,h,rot,t:NACRE,gare:true});};let bornes=0;
  for(const e of Q.voies){if(!e.a.mono)continue;const x=e.a.rh-1.12;let suite=0;
    for(let p=6;p<e.L-12;){const nom=R()<0.12?'camion':'voiture',f=F[nom],l=f.longueur,c=p+l/2;p+=l+1.6;
      if(suite<=0){suite=R()<0.55?2+Math.floor(R()*6):-(1+Math.floor(R()*4));}if(suite<0){suite++;continue;}suite--;
      const u=e.u(c),q=o=>e.a.pt(u+o,-e.d*x);if([-l/2-0.4,-l/4,0,l/4,l/2+0.4].some(o=>{const [s,y]=q(o);return inEsplanade(s,y,3)||surCanal(s,y,2.5)||towerD(s,y)<36||world.blocked(s,y,0.1,0.9,false);})||abris.some(([s])=>Math.abs(s-u)<13))continue;
      const [s,y]=q(0),d=e.dir(u),rot=Math.atan2(d[1],d[0]),occupee=R()<0.86;if(occupee)garer(nom,s,y,HAUT,rot);
      if(nom==='camion')continue;const bs=s-d[0]*0.6+d[1]*RC.borneY,by=y-d[1]*0.6-d[0]*RC.borneY;   // derrière la bordure, à droite
      if(!libreA(bs,by,0.2,0.14))continue;fixer('borne',bs,by,HAUT_TROTTOIR,rot+Math.PI);addCirc(bs,by,0.12,HAUT_TROTTOIR+1.45);bornes++;
      if(occupee&&R()<0.8)fixer('borne_cable',bs,by,HAUT_TROTTOIR,rot+Math.PI);}}

  // ---- stations de recharge : des travées de deux places sous une aile solaire, perpendiculaires à la rue, derrière le
  // trottoir. On ne prend que du sol plat et libre (ni plante, ni immeuble, ni allée de parc, ni passerelle basse) et, aux champs, que des prés
  const STATIONS=[];{const LA=RC.largeur,PR=RC.profondeur,axes=[...new Set(Q.voies.map(e=>e.a))];
    const cultive=(s,y)=>{const w=wrapS(s);return w>2*SEC-40&&w<4*SEC+40&&field(w,y).type!==4;};
    const loin=(s,y,d)=>STATIONS.every(t=>Math.hypot(dS(t.s,s),t.y-y)>d);
    const place=(a,sg,u,k)=>{const p=a.pt(u,sg*k),q=a.pt(u,sg*(k+0.5)),l=Math.hypot(dS(q[0],p[0]),q[1]-p[1])||1;return {p,n:[dS(q[0],p[0])/l,(q[1]-p[1])/l]};};
    const bon=(a,sg,u,k0)=>{const {p,n}=place(a,sg,u,k0);for(let i=0;i<=5;i++)for(let j=-3;j<=3;j++){const x=0.3+i*(PR+0.7)/5,v=j*LA/6*0.98,s=p[0]+n[0]*x-n[1]*v,y=p[1]+n[1]*x+n[0]*v;
        if(Math.abs(heightAt(s,y))>0.10||!libreA(s,y,0.55,0)||!libreA(s,y,0.55,1.7)||basse(s,y,0.5)||cultive(s,y)||inEsplanade(s,y,4)||surCanal(s,y,3)||towerD(s,y)<42||allee(wrapS(s),y)>0.15)return false;
        for(const b of RU.A)if(b!==a&&b.dans(s,y)&&Math.abs(b.lat(s,y))<b.hw+1.4)return false;}return true;};
    for(const a of axes)for(const sg of[1,-1]){const k0=a.route?a.hw+0.9:a.hw+1.27,ecart=a.route?620:a.mono?150:a.bas?170:125;
      for(let u=a.u0+10+R()*30;u<a.u1-10;u+=LA){const [cs,cy]=a.pt(u,sg*(k0+2.8));if(!loin(cs,cy,ecart)||!bon(a,sg,u,k0))continue;
        const max=a.bas?2:2+Math.floor(R()*4);let n=1;while(n<max&&u+n*LA<a.u1-8&&bon(a,sg,u+n*LA,k0))n++;if(n<2&&!a.bas)continue;
        const st={s:cs,y:cy,n,places:0};for(let i=0;i<n;i++){const {p,n:d}=place(a,sg,u+i*LA,k0),h=Math.max(0,heightAt(p[0],p[1])),rot=Math.atan2(d[1],d[0]),L=(x,y)=>[p[0]+d[0]*x-d[1]*y,p[1]+d[1]*x+d[0]*y];
          fixer('station',p[0],p[1],h,rot);const [ms,my]=L(5.22,0);addCirc(ms,my,0.24,h+3);terrain?.tondre?.(L,PR,LA);
          for(const c of[1,-1]){st.places++;if(R()>0.7)continue;const [s,y]=L(RC.stationX,c*LA/4);garer('voiture',s,y,h+0.055,rot+Math.PI,true);if(R()<0.85)fixer(c>0?'station_cable_g':'station_cable_d',p[0],p[1],h,rot);}}
        STATIONS.push(st);u+=n*LA;}}}

  // ---- scooters garés en rang le long des trottoirs et des façades (city.js, prises bq_scooters du kit)
  if(F.scooter_gare)for(const o of scooters){const t=TYPES.scooter_gare.teintes;FIXE.push({nom:'scooter_gare',s:wrapS(o.s),y:o.y,h:o.h,rot:o.rot,t:t[Math.floor(R()*t.length)],gare:true});}

  // ---- maillages : un par type et par distance, matériau et clé propres (voir terrasses.js)
  const grp=new THREE.Group();grp.name='circulation';root.add(grp);const reg={avant:{value:0.9},arriere:{value:0.5},corps:{value:0.8},permanent:{value:0.8},abri:{value:0}},NMAX=V.length+GARES.length,nScooters=FIXE.reduce((a,v)=>a+(v.nom==='scooter_gare'),0);
  const lot=(nom,n,copie)=>{const geo=copie?G.get(nom).clone():G.get(nom),te=new THREE.InstancedBufferAttribute(new Float32Array(n*4),4);te.setUsage(THREE.DynamicDrawUsage);geo.setAttribute('aTeinte',te);
    const m=matiere(addFill,reg);cleUnique(m,'vehicule');const im=new THREE.InstancedMesh(geo,m,n);im.name='vehicule:'+nom;im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);im.frustumCulled=false;im.castShadow=false;im.receiveShadow=true;im.count=0;im.visible=false;grp.add(im);
    return {im,te,n:0};};
  const compte=nom=>Math.max(1,[...V,...GARES,...FIXE].reduce((a,v)=>a+(v.nom===nom),0)),L1={},L2={};
  for(const n of[...noms,...Object.keys(FIXES)]){if(!G.has(n))continue;L1[n]=lot(n,Math.min(FIXES[n]?FIXES[n][2]:n==='voiture'?140:40,compte(n)));if(!G.has(n+'_loin'))continue;L2[n]=lot(n+'_loin',compte(n));L2[n].im.layers.set(1);L2[n].im.userData.noAO=true;}
  const RO=lot('roue',800);
  // ombre de contact sous chaque véhicule, faisceau des phares sur la chaussée la nuit : deux plans par véhicule
  const plan=(tex,o,n)=>{const im=new THREE.InstancedMesh(new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2),cleUnique(new THREE.MeshBasicMaterial({map:tex,transparent:true,depthWrite:false,...o}),'vehicule-sol'),n);
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);im.frustumCulled=false;im.count=0;im.visible=false;im.userData.noAO=true;grp.add(im);return {im,n:0};};
  const texOmbre=canvasTex(128,64,(x,w,h)=>{const d=x.createImageData(w,h);for(let j=0;j<h;j++)for(let i=0;i<w;i++){const a=Math.abs(i/(w-1)*2-1),b=Math.abs(j/(h-1)*2-1),k=(1-sm(0.62,1,a))*(1-sm(0.45,1,b));d.data[(j*w+i)*4+3]=255*k;}x.putImageData(d,0,0);}),OM=plan(texOmbre,{color:0x000000,opacity:0.62},NMAX),OMS=plan(texOmbre,{color:0x000000,opacity:0.62},Math.max(1,nScooters));OM.im.renderOrder=OMS.im.renderOrder=1;
  const FA=plan(canvasTex(128,64,(x,w,h)=>{const d=x.createImageData(w,h);for(let j=0;j<h;j++)for(let i=0;i<w;i++){const a=i/(w-1),b=j/(h-1)*2-1,l=0.18+0.7*a,k=sm(0,0.10,a)*(1-sm(0.25,1,a))*Math.exp(-((Math.abs(b)-0.2*(1-a))**2)/(l*l*0.35))*(1-sm(0.8,1,Math.abs(b)));const q=(j*w+i)*4;d.data[q]=d.data[q+1]=d.data[q+2]=255*k;d.data[q+3]=255;}x.putImageData(d,0,0);}),{color:new THREE.Color(0.15,0.16,0.175),opacity:0,blending:THREE.AdditiveBlending},V.length);FA.im.renderOrder=2;
  // la nuit, nappe de lumière des réglettes sur la dalle de chaque travée
  const LS=plan(canvasTex(64,64,(x,w,h)=>{const d=x.createImageData(w,h);for(let j=0;j<h;j++)for(let i=0;i<w;i++){const a=Math.abs(i/(w-1)*2-1),k=1-sm(0.35,1,a),q=(j*w+i)*4;d.data[q]=d.data[q+1]=d.data[q+2]=255*k;d.data[q+3]=255;}x.putImageData(d,0,0);}),{color:new THREE.Color(0.115,0.108,0.095),opacity:0,blending:THREE.AdditiveBlending},Math.max(1,FIXE.reduce((a,v)=>a+(v.nom==='station'),0)));LS.im.renderOrder=2;

  // matrice d'un véhicule : repère local (tangente, haut, −axe) tourné de rot autour du haut
  const M=new THREE.Matrix4(),W=new THREE.Matrix4(),X=new THREE.Matrix4();
  const poser=(M,s,y,h,rot)=>{const f=s/FLOOR,c=Math.cos(f),n=Math.sin(f),r=FLOOR-h,cr=Math.cos(rot),sr=Math.sin(rot),e=M.elements;
    // X local → cos·tangente + sin·axe ; Z local → sin·tangente − cos·axe
    e[0]=-n*cr;e[1]=sr;e[2]=c*cr;e[3]=0;e[4]=-c;e[5]=0;e[6]=-n;e[7]=0;e[8]=-n*sr;e[9]=-cr;e[10]=c*sr;e[11]=0;e[12]=c*r;e[13]=y;e[14]=n*r;e[15]=1;return M;};
  const ajouter=(l,M,v)=>{if(l.n>=l.im.instanceMatrix.count)return false;M.toArray(l.im.instanceMatrix.array,l.n*16);if(l.te){const a=l.te.array,q=l.n*4;a[q]=v.t[0];a[q+1]=v.t[1];a[q+2]=v.t[2];a[q+3]=v.abri?-1:v.gare?0:0.35+v.frein;}l.n++;return true;};

  // ---- conduite
  const choisir=v=>{let S=v.e.suite;if(v.nom==='camion')S=S.filter(f=>!f.a.bas);else if(v.navette)S=S.filter(f=>f.a.mono||f.a.ceint);if(!S.length)S=v.e.suite;
    const poids=f=>(f.a===v.e.a?(v.navette?6:2.2):1)*(f.a.route?0.35:f.a.mono?1.5:1)*(v.navette&&f.a.mono?5:1)/(1+f.V.length*40/Math.max(40,f.L)+(f.V.length*26/Math.max(26,f.L))**2);
    let T=0;for(const f of S)T+=poids(f);let k=R()*T;for(const f of S){k-=poids(f);if(k<=0)return f;}return S[S.length-1];};
  // virage : tout droit jusqu'au coin, un arc, tout droit. L'arc est le plus ample (9 m de coupe, au moins 2,4) qui ne
  // touche ni borne ni trottoir occupé ; null si les deux voies ne se croisent pas devant le véhicule
  const virage=(e,f,p,a,q,b)=>{const X=a[0]*b[1]-a[1]*b[0];if(Math.abs(X)<0.5)return null;
    const dx=q[0]-p[0],dy=q[1]-p[1],la=(dx*b[1]-dy*b[0])/X,lb=(dy*a[0]-dx*a[1])/X;if(la<2.4||lb<2.4)return null;   // I = p + a·la = q − b·lb
    const I=[p[0]+a[0]*la,p[1]+a[1]*la],mob=world.mobile;world.mobile=null;let Q=null;
    for(const c of[9,7.5,6,5,4.2,3.6,3,2.4]){if(c>Math.min(la,lb))continue;const A=[I[0]-a[0]*c,I[1]-a[1]*c],B=[I[0]+b[0]*c,I[1]+b[1]*c];Q=[[p,a]];
      for(let i=0;i<=16;i++){const t=i/16,u=1-t;Q.push([[0,1].map(j=>u*u*A[j]+2*u*t*I[j]+t*t*B[j]),[0,1].map(j=>u*(I[j]-A[j])+t*(B[j]-I[j]))]);}Q.push([q,b]);
      if(!Q.some(([z])=>world.blocked(z[0],z[1],Math.max(0.1,heightAt(z[0],z[1])),0.85,false)))break;}
    world.mobile=mob;if(!Q)return null;for(const z of Q){const l=Math.hypot(...z[1])||1;z[1]=[z[1][0]/l,z[1][1]/l];}
    const T=[0];for(let i=1;i<Q.length;i++)T.push(T[i-1]+Math.hypot(Q[i][0][0]-Q[i-1][0][0],Q[i][0][1]-Q[i-1][0][1]));
    return {L:T[T.length-1],droit:false,at:x=>{let i=0;while(i<Q.length-2&&T[i+1]<x)i++;const t=Math.min(1,Math.max(0,(x-T[i])/(T[i+1]-T[i]||1)));return [0,1].map(k=>[0,1].map(j=>Q[i][k][j]+(Q[i+1][k][j]-Q[i][k][j])*t));}};};
  // raccord d'une voie à la suivante à travers le carrefour (virage, sinon courbe de Bézier), longueur et table
  const courbes=new Map();
  const courbe=(e,f)=>{let m=courbes.get(e);if(!m)courbes.set(e,m=new Map());let c=m.get(f);if(c)return c;
    const p=e.pt(e.uB),a=e.dir(e.uB),q=[...f.pt(f.uA)],b=f.dir(f.uA);q[0]=p[0]+dS(q[0],p[0]);const vi=virage(e,f,p,a,q,b);if(vi){m.set(f,vi);return vi;}
    const D=Math.hypot(q[0]-p[0],q[1]-p[1]),k=D*(a[0]*b[0]+a[1]*b[1]>0.8?0.34:0.40);
    const P=[p,[p[0]+a[0]*k,p[1]+a[1]*k],[q[0]-b[0]*k,q[1]-b[1]*k],q],n=16,T=[0],B=t=>{const u=1-t;return [0,1].map(i=>u*u*u*P[0][i]+3*u*u*t*P[1][i]+3*u*t*t*P[2][i]+t*t*t*P[3][i]);};
    let o=p;for(let i=1;i<=n;i++){const z=B(i/n);T.push(T[i-1]+Math.hypot(z[0]-o[0],z[1]-o[1]));o=z;}
    c={L:T[n],droit:f.a===e.a,at:x=>{let i=0;while(i<n-1&&T[i+1]<x)i++;const t=(i+Math.min(1,Math.max(0,(x-T[i])/(T[i+1]-T[i]||1))))/n,u=1-t;
      return [B(t),[0,1].map(j=>3*u*u*(P[1][j]-P[0][j])+6*u*t*(P[2][j]-P[1][j])+3*t*t*(P[3][j]-P[2][j]))];}};m.set(f,c);return c;};
  // deux traversées se gênent si leurs trajectoires passent à moins d'une largeur de véhicule l'une de l'autre
  const genes=new Map(),conflit=(c,q)=>{if(c===q)return true;let m=genes.get(c);if(!m)genes.set(c,m=new Map());let r=m.get(q);if(r!==undefined)return r;
    const P=z=>z.pts||(z.pts=Array.from({length:15},(_,i)=>z.at(z.L*i/14)[0]));r=P(c).some(a=>P(q).some(b=>Math.hypot(dS(a[0],b[0]),a[1]-b[1])<2.7));m.set(q,r);return r;};
  // place à la sortie du carrefour : personne n'y entre sans pouvoir le dégager
  const sortieLibre=(v,n,f)=>{const der=f.V[f.V.length-1];if(der&&der.x-der.f.longueur/2<v.f.longueur+2.5)return false;for(const w of n.occ.keys())if(w!==v&&w.choix===f)return false;return true;};
  // un camion qui tourne balaie le carrefour : il l'a pour lui seul
  const balaie=(v,c)=>v.f.longueur>6&&!c.droit,gene2=(v,c,w,q)=>balaie(v,c)||balaie(w,q)||conflit(c,q);
  const peutEntrer=(v,n,f,c)=>{if(!sortieLibre(v,n,f))return false;if(n.prio&&n.prio!==v&&n.prio.choix&&gene2(v,c,n.prio,courbe(n.prio.e,n.prio.choix)))return false;
    for(const [w,q] of n.occ)if(w!==v&&gene2(v,c,w,q.c))return false;return true;};
  // point de la trajectoire à la distance d devant le centre du véhicule
  const devant=(v,d)=>{let x,c,f;if(v.noeud){x=v.noeud.x+d;c=v.noeud.c;f=v.choix;}else{x=v.x+d;if(x<=v.e.L)return v.e.pt(v.e.u(x));x-=v.e.L;if(!v.choix)return v.e.pt(v.e.uB);f=v.choix;c=courbe(v.e,f);}
    return x<=c.L?c.at(x)[0]:f.pt(f.u(Math.min(f.L,x-c.L)));};
  let promeneur=null;const api={pietons:[],devant};
  function avancer(v,dt){const e=v.e,l=v.f.longueur/2;let gap=1e3,vm=e.vmax*v.vm*(v.nom==='camion'?0.88:1);
    if(v.noeud){vm=Math.min(vm,v.noeud.c.droit?8:4.2);const f=v.choix,der=f.V[f.V.length-1];if(der)gap=v.noeud.c.L-v.noeud.x+der.x-der.f.longueur/2-l-2;}
    else{const i=e.V.indexOf(v),w=e.V[i-1];if(w)gap=w.x-w.f.longueur/2-v.x-l-2;const reste=e.L-v.x-l*0.96;
      if(!v.choix)v.choix=choisir(v);const c=courbe(e,v.choix),n=e.vers;
      if(!w){const D=v.v*v.v/4+5;if(reste<D){if(peutEntrer(v,n,v.choix,c)){n.occ.set(v,{c});v.reserve=true;if(n.prio===v)n.prio=null;}
          if(!v.reserve){gap=Math.min(gap,reste);if(v.v<0.3){v.att0+=dt;const libre=sortieLibre(v,n,v.choix);if(n.prio===v&&!libre)n.prio=null;if(v.att0>5&&!n.prio&&libre)n.prio=v;if(v.att0>14){v.choix=choisir(v);v.att0=0;if(n.prio===v)n.prio=null;}}}
          else{v.att0=0;if(!c.droit)vm=Math.min(vm,4.2+Math.max(0,reste)*0.25);}}}
      // navette : arrêt aux abris
      if(v.navette)for(const p of e.arrets){const d=p-v.x;if(v.fait===p)continue;if(d>-1&&d<40){if(d<1.2&&v.v<0.4){v.att+=dt;if(v.att>8){v.att=0;v.fait=p;}}gap=Math.min(gap,Math.max(0,d-0.2));}}}
    // le promeneur sur la trajectoire : on s'arrête à deux mètres
    if(promeneur&&promeneur.alt<2.2){const dx=dS(promeneur.s,v.s),dy=promeneur.y-v.y;if(dx*dx+dy*dy<900){const c=Math.cos(v.rot),s=Math.sin(v.rot),a=dx*c+dy*s,b=-dx*s+dy*c;if(a>l*0.6&&Math.abs(b)<v.f.largeur/2+0.9)gap=Math.min(gap,a-l-2);}}
    // les piétons engagés sur un passage (passants.js)
    for(const w of api.pietons){const dx=dS(w.s,v.s),dy=w.y-v.y;if(dx*dx+dy*dy>400)continue;
      for(let d=l*0.9;d<l+11;d+=0.8){const p=devant(v,d);if(Math.hypot(dS(p[0],w.s),p[1]-w.y)<v.f.largeur/2+(d<l+0.6?0.3:0.75)){gap=Math.min(gap,d-l-1.2);break;}}}
    const vt=Math.min(vm,Math.sqrt(Math.max(0,2*2.0*gap))),dv=vt-v.v;v.frein+=((dv<-0.25||v.v<0.2?1:0)-v.frein)*Math.min(1,dt*8);
    v.v=Math.max(0,v.v+Math.max(-6.5*dt,Math.min(1.7*dt,dv)));const pas=v.v*dt;v.roule+=pas;
    if(v.noeud){v.noeud.x+=pas;if(v.noeud.x>=v.noeud.c.L){const n=e.vers,f=v.choix,x=v.noeud.x-v.noeud.c.L;v.e=f;v.x=x;v.noeud=null;v.choix=null;v.fait=null;v.reserve=false;f.V.push(v);v.sort=n;}}
    else{v.x+=pas;if(v.x>=e.L){if(v.reserve){e.V.splice(e.V.indexOf(v),1);v.noeud={c:courbe(e,v.choix),x:v.x-e.L};}else{v.x=e.L;v.v=0;}}}
    if(v.sort&&v.x>l+1){v.sort.occ.delete(v);v.sort=null;}}
  function situer(v){let p,d;if(v.noeud)[p,d]=v.noeud.c.at(v.noeud.x);else{const u=v.e.u(v.x);p=v.e.pt(u);d=v.e.dir(u);}
    v.s=wrapS(p[0]);v.y=p[1];v.rot=Math.atan2(d[1],d[0]);v.h=v.e.a.route?Math.max(0,heightAt(v.s,v.y))+HAUT:inEsplanade(v.s,v.y,0.6)?HAUT_PARVIS:HAUT;}
  for(const v of V)situer(v);
  // le promeneur ne traverse pas la carrosserie des véhicules qui roulent (ceux garés sont dans la grille d'obstacles)
  const pres=[];world.mobile=(s,y,h,rad)=>{for(const v of pres){if(h>v.h+v.f.hauteur)continue;const dx=dS(s,v.s),dy=y-v.y,c=Math.cos(v.rot),n=Math.sin(v.rot);if(Math.abs(dx*c+dy*n)<v.f.longueur/2-0.1+rad*0.6&&Math.abs(-dx*n+dy*c)<v.f.largeur/2-0.1+rad*0.6)return true;}return false;};

  const tous=[...V,...GARES],listes=[...noms.flatMap(n=>[L1[n],L2[n]]),RO,OM,FA];let nuit=0,actif=true;
  const envoyer=l=>{l.im.count=l.n;l.im.visible=l.n>0;if(!l.n)return;l.im.instanceMatrix.clearUpdateRanges();l.im.instanceMatrix.addUpdateRange(0,l.n*16);l.im.instanceMatrix.needsUpdate=true;
    if(l.te){l.te.clearUpdateRanges();l.te.addUpdateRange(0,l.n*4);l.te.needsUpdate=true;}};
  // pièces immobiles (scooters garés, stations, bornes, câbles) : très nombreuses, rangées par tranches de 40 m et reprises
  // seulement quand le promeneur a bougé de 1,5 m
  const TR=40,NT=Math.ceil(C/TR),tranches=Array.from({length:NT},()=>[]),vu=[1e9,1e9,1e9],RS=Math.max(...Object.values(FIXES).map(f=>f[1])),LF=[...Object.keys(FIXES).flatMap(n=>[L1[n],L2[n]]).filter(Boolean),OMS,LS];
  for(const v of FIXE){poser(v.m=new THREE.Matrix4(),v.s,v.y,v.h,v.rot);v.r=FIXES[v.nom];tranches[Math.floor(wrapS(v.s)/TR)%NT].push(v);}
  function poserFixes(p){const al=p.alt||0;if(Math.hypot(dS(p.s,vu[0]),p.y-vu[1],al-vu[2])<1.5)return;vu[0]=p.s;vu[1]=p.y;vu[2]=al;for(const l of LF)l.n=0;
    const k0=Math.floor(wrapS(p.s)/TR),K=Math.ceil(RS/TR)+1;for(let k=-K;k<=K;k++)for(const v of tranches[((k0+k)%NT+NT)%NT]){const D=Math.hypot(dS(v.s,p.s),v.y-p.y,al);if(D>v.r[1])continue;
      if(!(D<v.r[0]&&ajouter(L1[v.nom],v.m,v))&&L2[v.nom])ajouter(L2[v.nom],v.m,v);
      if(D<140&&v.nom==='scooter_gare'){const f=F.scooter_gare;W.copy(v.m).multiply(X.makeScale(f.longueur*1.16,1,f.largeur*1.42).setPosition(0,0.028,0));ajouter(OMS,W,v);}
      else if(D<420&&v.nom==='station'){W.copy(v.m).multiply(X.makeScale(RC.profondeur*1.25,1,RC.largeur).setPosition(RC.profondeur/2-0.2,0.064,0));ajouter(LS,W,v);}}
    for(const l of LF)envoyer(l);}
  function dessiner(player){for(const l of listes)l.n=0;pres.length=0;
    for(const v of tous){const dx=dS(v.s,player.s),D=Math.hypot(dx,v.y-player.y,player.alt||0);if(D>R_LOIN||!L1[v.nom])continue;
      poser(M,v.s,v.y,v.h,v.rot);if(D<14&&!v.gare)pres.push(v);
      if(D<R_PROCHE&&ajouter(L1[v.nom],M,v)){for(const [x,y,r] of v.f.roues){const k=r/0.32,g=y>0,a=-v.roule/r*(g?1:-1),c=Math.cos(a)*k,s=Math.sin(a)*k,q=g?1:-1;
            // roue droite : retournée autour de la verticale (face extérieure vers l'extérieur), elle tourne alors en sens inverse
            X.set(q*c,-q*s,0,x, s,c,0,r, 0,0,q*k,-y, 0,0,0,1);ajouter(RO,W.multiplyMatrices(M,X),v);}}
      else ajouter(L2[v.nom],M,v);
      if(D<420){W.copy(M).multiply(X.makeScale(v.f.longueur*1.16,1,v.f.largeur*1.42).setPosition(0,0.028,0));ajouter(OM,W,v);
        if(nuit>0.05&&!v.gare){W.copy(M).multiply(X.makeScale(15,1,6.4).setPosition(v.f.longueur/2+7.2,0.034,0));ajouter(FA,W,v);}}}
    for(const l of listes)envoyer(l);poserFixes(player);}
  function update(dt,player){grp.visible=actif&&!!player;if(!grp.visible){pres.length=0;return;}promeneur=player;
    dt=Math.min(dt,0.1);for(const v of V){avancer(v,dt);situer(v);}dessiner(player);}
  function setNight(k){nuit=k;reg.avant.value=0.9+k*1.7;reg.arriere.value=0.7+k*2.6;reg.permanent.value=0.75+k*0.75;reg.corps.value=0.8-0.52*k;   // la nuit, une carrosserie blanche sous un lampadaire saturerait l'image
    FA.im.material.opacity=0.85*sm(0.05,0.7,k);LS.im.material.opacity=sm(0.05,0.7,k);reg.abri.value=0.16*sm(0.05,0.7,k);}
  const stats={roulent:V.length,camions:V.filter(v=>v.nom==='camion').length,navettes:V.filter(v=>v.navette).length,gares:GARES.length,bornes,stations:STATIONS.length,placesStations:STATIONS.reduce((a,t)=>a+t.places,0),scooters:nScooters,voies:Q.voies.length,voiesTotal:Q.total,rejets:Q.rejets,gene:Q.gene};console.info('Circulation',stats);
  return Object.assign(api,{update,setNight,vehicules:V,garees:GARES,stations:STATIONS,fixes:FIXE,reseau:Q,stats,groupe:grp,activer(b){actif=b;}});
}
