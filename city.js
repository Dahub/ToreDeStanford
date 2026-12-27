// Ville cyberpunk : plan urbain (axes, districts orientés, parcelles, hauteurs, liaisons entre bâtiments), bâtiments du
// kit Blender (ville/kit.js : styles, empilements, tours repères) et passerelles Blender assemblés à la première entrée
// dans l'anneau, niveaux de détail et nuit de la ville, sols urbains et éclairage des rues. Les volumes provisoires ne
// servent plus qu'en attendant l'assemblage (ou si le kit manque).
//
// planCity() renvoie (format du cahier des charges docs/ville-cyberpunk.md § 7) :
//   batiments : [{ s, y, rot, style, emprise:[ls,ly], etages, graine, quartier, hauteur, etage, base, sur }]
//     s, y      centre de l'emprise au sol (m) ; rot : angle (rad) de l'axe X local depuis +s vers +y,
//               le même que mtx(s,y,lift,sx,sy,sz,rot) : X local → (cos rot, sin rot), Z local → (sin rot, −cos rot)
//     emprise   [ls le long de X local, ly le long de Z local], multiples de 4 m
//     etages    nombre d'étages, etage : hauteur d'étage du style (m), hauteur = etages·etage (m)
//     base      hauteur du pied (0 au sol ; > 0 pour un empilement posé sur le toit du bâtiment n° sur)
//   liens : [{ a:{s,y,h}, b:{s,y,h}, type, largeur, de, vers }]
//     a, b      extrémités (h = dessus du tablier, m) ; type : passerelle | tube | pont | fortune | escalier
//     de, vers  indices dans batiments (null pour un pied d'escalier posé au sol)
//   axes : grands axes (rues larges) ; dist, NS, NY, ds : distance de chaque case du sol au bâti le plus proche.
import * as THREE from 'three';
import { chunkify, preparer } from './lod.js';
import {semer,semerPoses,finirLueur} from './lueur.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { NOEUDS } from './rendu.js';
import {tableauVide} from './terrain.js';
const CT=NOEUDS?await import('./city-tsl.js'):null; // WebGPU: the facade and sign shaders in TSL
import {canalStairs,bridgeS} from './canal.js';
import {C,FLOOR,SEC,OFF,TUBE,MONO_Y,zoneW,heightAt,riverY,riverHalf,towerD,cityPark,fbm,sm,wrapS,NS,NY,HALF,TER_C,spokeS} from './zones.js';

function rng(seed){let a=seed|0;return()=>{a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
// catalogue of the building kit (modeles/ville/catalogue.json, § 4 and § 7): read before the plan, which picks the styles,
// floor counts and heights of the buildings from it. Without it (file missing), the city keeps its provisional volumes.
export const CATALOGUE=await fetch(new URL('./modeles/ville/catalogue.json',import.meta.url)).then(r=>r.ok?r.json():null).catch(()=>null);
export const CT0=55,CT1=2*SEC-55;
export const YM=TER_C-20;                                   // |y| limit of the built area (128 m)
export const QUARTIERS=['Ville','Bas-Quartiers'];
export const GARES=[spokeS(0)+0.13*SEC,spokeS(1)+0.13*SEC]; // city stations (life.js)
// clear station forecourts (§ 3, emprise of gare_ville.glb): ±60 m along the ring, from y − MONO_Y = −40 to +7.3 m across
export const ESPLANADE={ds:60,y0:-40,y1:7.3};
export const inEsplanade=(s,y,m=0)=>{const d=y-MONO_Y;if(d<ESPLANADE.y0-m||d>ESPLANADE.y1+m)return false;for(const g of GARES)if(Math.abs(s-g)<ESPLANADE.ds+m)return true;return false;};
// monorail piers (copy of life.js: NP = 316 evenly spaced, pierS(i) = i·C/316 + 7, none within ±37 m of a city station);
// footing 2.6 × 2.6 m (voie.glb), head 2.5 m wide up to 26 m: low links keep PILE_CLR m from their axis, plus half their width
export const PILES=[];{const NP=316;for(let i=0;i<NP;i++){const s=i*C/NP+7;if(!GARES.some(g=>Math.abs(s-g)<37))PILES.push(s);}}
const PILE_CLR=2.8,PILE_TOP=27.5;
const MONO_CLR=10;                                          // buildings stay this far from the track axis
const CANAL_M=5;                                            // buildings keep the quays free: canal half-width + 5 m (§ 3: at least + 4)
// provisional styles (§ 4) : floor height, facade shader style, palette
export const STYLES={
  corpo:{etage:4.2,st:0},megabloc:{etage:3.4,st:2},conteneurs:{etage:3.2,st:1},ancien:{etage:3.6,st:4},capsules:{etage:3.2,st:3},
  marche:{etage:4.5,st:1},atelier:{etage:4.5,st:4},antennes:{etage:4.0,st:2},pagode:{etage:4.0,st:6},silo:{etage:3.2,st:2},brutal:{etage:3.4,st:2},
  hotel:{etage:2.6,st:3},galerie:{etage:5.0,st:0}};
// the floor height of the catalogue rules (by id or alias, e.g. megabloc → brutal)
if(CATALOGUE)for(const sd of CATALOGUE.styles)for(const id of[sd.id,...(sd.alias||[])])if(STYLES[id])STYLES[id].etage=sd.etage;
const styleOf=id=>STYLES[id]||STYLES.megabloc;               // a style the catalogue adds later still gets a provisional volume
const hFree=y=>OFF+Math.sqrt(Math.max(0,TUBE*TUBE-y*y));    // free height under the hull at y

// canal and zone weight tables, 1 m along the ring
let LUT=null;
function lut(){if(LUT)return LUT;const n=Math.ceil(2*SEC)+3,ry=new Float32Array(n),rh=new Float32Array(n),zc=new Float32Array(n);
  for(let i=0;i<n;i++){const z=zoneW(i);ry[i]=riverY(i);rh[i]=riverHalf(z,i);zc[i]=z.c;}
  const at=(A,s)=>{const x=Math.max(0,Math.min(n-1.001,s)),i=Math.floor(x),f=x-i;return A[i]+(A[i+1]-A[i])*f;};
  return LUT={ry:s=>at(ry,s),rh:s=>at(rh,s),zc:s=>at(zc,s)};}
// reserved zones of § 3 : 0 free, 1 outside the city, 2 monorail, 3 station forecourt, 4 spoke foot, 5 canal
export function reservedAt(s,y,canal=4){const L=lut();
  if(s<CT0||s>CT1||Math.abs(y)>YM||L.zc(s)<0.97)return 1;
  if(Math.abs(y-MONO_Y)<MONO_CLR)return 2;
  if(inEsplanade(s,y))return 3;
  if(towerD(s,y)<40)return 4;
  if(Math.abs(y-L.ry(s))<L.rh(s)+canal)return 5;
  return 0;}

// ---------- oriented footprints ----------
// local frame of a footprint: X along (ux,uy), Z along (zx,zy) = (sin rot, −cos rot), half sizes hx, hz
function obb(s,y,rot,ls,ly){const c=Math.cos(rot),n=Math.sin(rot);return {s,y,ux:c,uy:n,zx:n,zy:-c,hx:ls/2,hz:ly/2};}
const toLoc=(o,s,y)=>{const dx=s-o.s,dy=y-o.y;return [dx*o.ux+dy*o.uy,dx*o.zx+dy*o.zy];};
const toW=(o,lx,lz)=>[o.s+lx*o.ux+lz*o.zx,o.y+lx*o.uy+lz*o.zy];
const inObb=(o,s,y,m=0)=>{const [lx,lz]=toLoc(o,s,y);return Math.abs(lx)<o.hx+m&&Math.abs(lz)<o.hz+m;};
function obbOverlap(a,b,m){const dx=b.s-a.s,dy=b.y-a.y;
  for(const [px,py] of[[a.ux,a.uy],[a.zx,a.zy],[b.ux,b.uy],[b.zx,b.zy]]){
    const ra=a.hx*Math.abs(a.ux*px+a.uy*py)+a.hz*Math.abs(a.zx*px+a.zy*py),rb=b.hx*Math.abs(b.ux*px+b.uy*py)+b.hz*Math.abs(b.zx*px+b.zy*py);
    if(Math.abs(dx*px+dy*py)>ra+rb+m)return false;}return true;}
function corners(o){return [[-1,-1],[1,-1],[1,1],[-1,1]].map(([a,b])=>toW(o,a*o.hx,b*o.hz));}
// every point of a footprint on a ≤ 4 m grid (edges included)
function footEvery(o,test){const nx=Math.max(1,Math.ceil(o.hx/2)),nz=Math.max(1,Math.ceil(o.hz/2));
  for(let i=0;i<=nx;i++)for(let j=0;j<=nz;j++){const [s,y]=toW(o,-o.hx+2*o.hx*i/nx,-o.hz+2*o.hz*j/nz);if(!test(s,y))return false;}return true;}
// distance between 2D segments
function segD(ax,ay,bx,by,cx,cy,dx,dy){
  const pd=(px,py,qx,qy,rx,ry)=>{const vx=rx-qx,vy=ry-qy,l=vx*vx+vy*vy||1e-9;let t=((px-qx)*vx+(py-qy)*vy)/l;t=t<0?0:t>1?1:t;return Math.hypot(px-qx-t*vx,py-qy-t*vy);};
  const o=(px,py,qx,qy,rx,ry)=>Math.sign((qx-px)*(ry-py)-(qy-py)*(rx-px));
  if(o(ax,ay,bx,by,cx,cy)!==o(ax,ay,bx,by,dx,dy)&&o(cx,cy,dx,dy,ax,ay)!==o(cx,cy,dx,dy,bx,by))return 0;
  return Math.min(pd(ax,ay,cx,cy,dx,dy),pd(bx,by,cx,cy,dx,dy),pd(cx,cy,ax,ay,bx,by),pd(dx,dy,ax,ay,bx,by));}
// spatial hash over (s, y)
function hashGrid(G){const m=new Map(),k=(i,j)=>i*64+j+32;let mark=new Uint32Array(4096),stamp=0;
  return {add(item,s0,s1,y0,y1){if(item>=mark.length){const n=new Uint32Array(mark.length*2);n.set(mark);mark=n;}
      for(let i=Math.floor(s0/G);i<=Math.floor(s1/G);i++)for(let j=Math.floor(y0/G);j<=Math.floor(y1/G);j++){const q=k(i,j);let L=m.get(q);if(!L)m.set(q,L=[]);L.push(item);}},
    each(s0,s1,y0,y1,fn){stamp++;for(let i=Math.floor(s0/G);i<=Math.floor(s1/G);i++)for(let j=Math.floor(y0/G);j<=Math.floor(y1/G);j++){const L=m.get(k(i,j));if(!L)continue;
      for(let n=0;n<L.length;n++){const it=L[n];if(mark[it]===stamp)continue;mark[it]=stamp;if(fn(it))return true;}}return false;}};}
const bbox=o=>{const r=Math.abs(o.hx*o.ux)+Math.abs(o.hz*o.zx),q=Math.abs(o.hx*o.uy)+Math.abs(o.hz*o.zy);return [o.s-r,o.s+r,o.y-q,o.y+q];};
// ray (p + n·t) entering footprint o: distance and normal of the face hit
function rayIn(o,ps,py,nx,ny){const [lx,lz]=toLoc(o,ps,py),dx=nx*o.ux+ny*o.uy,dz=nx*o.zx+ny*o.zy;let t0=-1e9,t1=1e9,ax=null;
  for(const [p,d,h,k] of[[lx,dx,o.hx,0],[lz,dz,o.hz,1]]){if(Math.abs(d)<1e-6){if(Math.abs(p)>h)return null;continue;}
    let a=(-h-p)/d,b=(h-p)/d;if(a>b)[a,b]=[b,a];if(a>t0){t0=a;ax=[k,d>0?-1:1];}t1=Math.min(t1,b);}
  if(t0>t1||t0<0)return null;const nn=ax[0]===0?[o.ux*ax[1],o.uy*ax[1]]:[o.zx*ax[1],o.zy*ax[1]];return {t:t0,n:nn};}

// ---------- kit styles ----------
// A building takes a style of the catalogue on one of its footprints that is exactly the plot (or the plot turned by
// 90°), failing that one at most RETRAIT m smaller, centred: the kit never stretches a module. A plot that no footprint
// fits is cut into adjoining buildings (planCity); as soon as the catalogue lists a footprint, the plots of that size
// take it, with no change here.
// pilote « ville de métal et de verre » : dans le secteur Ville, les styles de métal et de verre remplacent le béton et
// la brique : verre, exo, lames (tours et immeubles), podium (socles commerçants à écrans), halle (halles techniques),
// resille (parkings-silos), temple (tours-temples de néon). Les anciens styles du kit n'y gardent qu'un poids infime
// (ANC0 : ils ne servent que si aucun nouveau style n'a d'emprise pour la parcelle) ; les nouveaux ne vont pas dans les
// Bas-Quartiers.
const NOUVEAUX=new Set(['verre','exo','lames','podium','halle','resille','temple']);
const ANC0=Object.fromEntries(['brutal','corpo','capsules','ancien','conteneurs','marche','atelier','pagode','silo','antennes','hotel','galerie'].map(k=>[k,1e-5]));
const AV=o=>({...ANC0,...o});
const AFF_VILLE={corpo:AV({verre:3,exo:1.4,temple:0.5,lames:0.4}),megabloc:AV({lames:2.5,verre:1.2,exo:0.6,resille:0.3}),capsules:AV({lames:2,verre:0.6,temple:0.4}),
  antennes:AV({temple:2,exo:1.2,verre:0.8}),silo:AV({resille:3,lames:0.4}),pagode:AV({temple:3,verre:0.5}),
  galerie:AV({podium:3,lames:0.5}),ancien:AV({lames:2,podium:0.8,verre:0.4,halle:0.2}),conteneurs:AV({lames:1.5,podium:0.6,halle:0.4}),
  marche:AV({podium:2.5,halle:0.5}),atelier:AV({halle:1.5,podium:1.5,lames:0.6}),hotel:AV({lames:1.5,verre:0.5})};
// Affinity of the provisional styles of the plan for the styles of the kit (the rest weighs 0.15)
const AFF_ANCIENNE={corpo:{corpo:3,brutal:1,capsules:0.4,galerie:0.3},megabloc:{brutal:3,capsules:1,corpo:0.5,silo:0.4},conteneurs:{conteneurs:3,capsules:1,ancien:0.5,hotel:0.5},
  ancien:{ancien:3,conteneurs:0.6,pagode:0.4,hotel:0.3},capsules:{capsules:3,conteneurs:1,brutal:0.6,hotel:0.8},marche:{marche:3,atelier:1,ancien:0.3,galerie:0.4},
  atelier:{atelier:3,marche:0.6,conteneurs:0.6,silo:0.3},antennes:{antennes:3,capsules:0.8,corpo:1,brutal:0.5},pagode:{pagode:3,ancien:0.5},
  silo:{silo:3,brutal:1,atelier:0.5},hotel:{hotel:3,capsules:1,conteneurs:0.5},galerie:{galerie:3,marche:0.5,corpo:0.4}};
// Bas-Quartiers (photo de référence, docs/ville-verre.md § 1) : quand le catalogue a les styles bq_* (immeubles
// carrelés à cages d'inox), ils remplacent hors de la Ville les anciens styles, qui n'y gardent qu'un poids résiduel ;
// les halles de marché restent sur les places de marché. Sans eux (repli), AFF reste celle d'avant. Les styles bq_* ne
// vont pas dans la Ville (kitPour les saute : les tirages de la Ville ne changent pas).
const BQ=['bq_cages','bq_balcons','bq_haut'],BQ_OK=!!CATALOGUE&&BQ.every(id=>CATALOGUE.styles.some(s=>s.id===id));
const AFF_BQ=(()=>{const tours={bq_haut:3,bq_balcons:1.2,bq_cages:0.4},bas={bq_cages:2.6,bq_balcons:2.2,bq_haut:0.2},
    A={corpo:tours,megabloc:tours,brutal:tours,antennes:{bq_haut:3,bq_balcons:0.5},silo:{bq_haut:2,bq_balcons:1},capsules:{bq_haut:2.5,bq_balcons:1.5,bq_cages:1},
      conteneurs:{bq_cages:3,bq_balcons:1.5,bq_haut:0.3},ancien:bas,atelier:bas,pagode:bas,galerie:{bq_balcons:2,bq_cages:1},
      hotel:{bq_balcons:2.5,bq_cages:2,bq_haut:0.5},marche:{marche:3,bq_cages:1,bq_balcons:0.6}},
    anciens=['corpo','brutal','capsules','ancien','conteneurs','marche','atelier','pagode','silo','antennes','hotel','galerie'];
  const out={};for(const [k,v] of Object.entries(A)){out[k]={...v};for(const id of anciens)out[k][id]??=0.01;}return out;})();
const AFF=BQ_OK?AFF_BQ:AFF_ANCIENNE;
let KIT=null;
const mod0=(e,role)=>(e.modules[role]||[])[0]||{h:0,haut:0};
export function kitStyles(){if(KIT||!CATALOGUE)return KIT;
  KIT=CATALOGUE.styles.map(sd=>({id:sd.id,q:sd.quartier,et:sd.etage,min:sd.etages_min??0,cour:sd.couronne?1:0,
    emp:sd.emprises.map(e=>({W:e.taille[0],D:e.taille[1],max:Math.max(1,e.etages_max??sd.etages_max),rdc:mod0(e,'rdc').h,toit:mod0(e,'toit'),
      rep:e.budget_repere&&e.modules.toit_repere?{max:e.etages_max_repere,toit:mod0(e,'toit_repere'),trans:mod0(e,'trans').h}:null}))}));
  return KIT;}
// floor count n (current floors, without ground floor and roof, as the kit counts them) and style for a plot of height H.
// Exact footprints first; failing that, a clean fallback: a kit footprint at most RETRAIT m shorter on each side of the
// plot, centred in it (the extra ground becomes pavement; links are fitted to the real facades at assembly).
const RETRAIT=4;
function empriseKit(k,ls,ly){let best=null;
  for(const e of k.emp)for(const [W,D] of[[e.W,e.D],[e.D,e.W]]){const mx=ls-W,mz=ly-D;if(mx<-0.01||mz<-0.01||mx>RETRAIT+0.01||mz>RETRAIT+0.01)continue;
    const g=mx+mz;if(!best||g<best.g)best={e,g,taille:[W,D]};}
  return best;}
function kitPour(b,H,cap,R){const K=kitStyles();if(!K)return null;const [ls,ly]=b.emprise,bas=b.quartier!=='Ville',aff=(bas?AFF:AFF_VILLE)[b.style]||{},a0=bas?0.15:0.02;let tot=0;const c=[];
  for(const k of K){if(bas&&NOUVEAUX.has(k.id))continue;if(!bas&&BQ.includes(k.id))continue;const m=empriseKit(k,ls,ly);if(!m)continue;const e=m.e;
    const h=n=>e.rdc+n*k.et+e.toit.h,top=n=>h(n)+Math.max(0,e.toit.haut-e.toit.h);if(top(k.min)>cap)continue;
    let n=Math.round((H-e.rdc-e.toit.h)/k.et);n=Math.max(k.min,Math.min(e.max,n));while(n>k.min&&top(n)>cap)n--;
    const miss=Math.abs(h(n)-H)/Math.max(10,H),w=(aff[k.id]??a0)*((k.q==='tous'||(k.q==='bas')===bas)?1.5:0.6)*Math.exp(-3*miss);
    const wf=w*(m.g?0.35:1);c.push({k,e,n,w:wf,taille:m.taille});tot+=wf;}
  // an exact footprint wins over a smaller one whenever there is one
  if(c.some(o=>o.taille[0]===ls&&o.taille[1]===ly)){for(const o of c)if(o.taille[0]!==ls||o.taille[1]!==ly){tot-=o.w;o.w=0;}}
  if(!c.length)return null;let x=R()*tot;for(const o of c){x-=o.w;if(x<=0)return o;}return c[c.length-1];}

// ---------- plan ----------
export function planCity(){
  const r=rng(9071),L=lut(),TAU=Math.PI*2;
  // main axes: tilted cross streets, long streets following the ring (the one under the monorail is the widest)
  const X=[];{let s=CT0+70+r()*40;while(s<CT1-60){const bq=s>SEC,a=(r()-0.5)*(bq?0.6:0.45);X.push({s0:s,t:Math.tan(a),c:Math.cos(a),hw:bq?3+r()*1.5:4.5+r()*2});s+=bq?110+r()*120:160+r()*150;}}
  const LG=[{b:-96,a:6,p:510,f:0.5,hw:3},{b:MONO_Y,a:0,p:1,f:0,hw:12.5},{b:38,a:14,p:700,f:1,hw:4.5},{b:92,a:6,p:450,f:4,hw:3}];
  for(const l of LG)l.y=s=>l.b+l.a*Math.sin(s/l.p+l.f);
  const crossIdx=(s,y)=>{let lo=0,hi=X.length;while(lo<hi){const m=(lo+hi)>>1;if(X[m].s0+X[m].t*y<s)lo=m+1;else hi=m;}return lo;};
  const streetD=(s,y)=>{const k=crossIdx(s,y);let d=1e9;for(const q of[k-1,k]){const x=X[q];if(x)d=Math.min(d,Math.abs(s-x.s0-x.t*y)*x.c-x.hw);}
    for(const l of LG)d=Math.min(d,Math.abs(y-l.y(s))-l.hw);return d;};
  // raster (1 m) of the buildable ground: district number (cross index·8 + band) or −1 (reserved, street, waste lot)
  const RS0=Math.floor(CT0)-4,RNS=Math.ceil(CT1)+4-RS0,RY0=-YM-2,RNY=2*YM+5,RAST=new Int16Array(RNS*RNY).fill(-1);
  {const PNY=(RNY>>2)+1,PK=new Float32Array(((RNS>>2)+1)*PNY);for(let i=0;i<RNS;i+=4)for(let j=0;j<RNY;j+=4)PK[(i>>2)*PNY+(j>>2)]=cityPark(RS0+i,RY0+j);
    const ly=new Float32Array(LG.length);
    for(let i=0;i<RNS;i++){const s=RS0+i;if(s<CT0+0.8||s>CT1-0.8||L.zc(s-1)<0.97||L.zc(s+1)<0.97)continue;const ry=L.ry(s),rh=L.rh(s)+CANAL_M;for(let q=0;q<LG.length;q++)ly[q]=LG[q].y(s);
      const gare=GARES.some(g=>Math.abs(s-g)<ESPLANADE.ds+0.8),near=Math.abs(s-spokeS(Math.round(s/SEC-0.5)))<42;
      for(let j=0;j<RNY;j++){const y=RY0+j;if(Math.abs(y)>YM-0.8||Math.abs(y-MONO_Y)<MONO_CLR+0.8||Math.abs(y-ry)<rh)continue;
        if(gare&&y-MONO_Y>ESPLANADE.y0-0.8&&y-MONO_Y<ESPLANADE.y1+0.8)continue;if(near&&towerD(s,y)<40.8)continue;
        let b=0,ok=true;for(let q=0;q<ly.length;q++){const d=y-ly[q];if(Math.abs(d)<LG[q].hw+0.8){ok=false;break;}if(d>0)b++;}if(!ok)continue;
        const k=crossIdx(s,y);let ok2=true;for(const q of[k-1,k]){const x=X[q];if(x&&Math.abs(s-x.s0-x.t*y)*x.c<x.hw+0.8){ok2=false;break;}}if(!ok2)continue;
        if(PK[(i>>2)*PNY+(j>>2)]>=0.6)continue;RAST[i*RNY+j]=k*8+b;}}}
  const cellAt=(s,y)=>{const i=Math.round(s-RS0),j=Math.round(y-RY0);return i<0||j<0||i>=RNS||j>=RNY?-1:RAST[i*RNY+j];};
  const buildable=(s,y)=>cellAt(s,y)>=0;
  const isVille=s=>s<SEC;
  const B=[],O=[],grid=hashGrid(24);
  function tryAdd(s,y,rot,ls,ly,dist,q,mkt,margin){
    const c0=cellAt(s,y);if(c0<0||(dist>=0&&c0!==dist))return false;
    const o=obb(s,y,rot,ls,ly),[s0,s1,y0,y1]=bbox(o);
    if(grid.each(s0-4,s1+4,y0-4,y1+4,j=>obbOverlap(O[j],o,margin)))return false;
    if(!footEvery(o,(ss,yy)=>{const c=cellAt(ss,yy);return c>=0&&(dist<0||c===dist);}))return false;
    const i=B.length;B.push({s,y,rot,emprise:[ls,ly],q,mkt});O.push(o);grid.add(i,s0,s1,y0,y1);return true;}
  // districts between the axes: each has its own grid orientation, block depth, plot widths and alley widths
  const pick=(a)=>a[Math.floor(r()*a.length)];
  for(let k=0;k<=X.length;k++)for(let b=0;b<=LG.length;b++){
    const sA=k?X[k-1].s0:CT0,sB=k<X.length?X[k].s0:CT1,yA=b?LG[b-1].b-LG[b-1].a:-YM,yB=b<LG.length?LG[b].b+LG[b].a:YM;
    const sc=(sA+sB)/2,yc=(yA+yB)/2,ville=isVille(sc),dist=k*8+b,mkt=!ville&&r()<0.22;
    const tilt=k&&k<X.length?-Math.atan(pick([X[k-1].t,X[k].t])):0,q=r();
    let th=ville?(q<0.35?0:q<0.6?(r()-0.5)*0.3:q<0.85?tilt:(r()<0.5?-1:1)*(0.35+r()*0.45)):(q<0.25?0:q<0.55?(r()-0.5)*0.35:q<0.75?tilt:(r()-0.5)*1.6);
    const ux=Math.cos(th),uy=Math.sin(th),vx=-uy,vy=ux;
    const cs=[[sA-45,yA],[sB+45,yA],[sB+45,yB],[sA-45,yB]].map(([s,y])=>[(s-sc)*ux+(y-yc)*uy,(s-sc)*vx+(y-yc)*vy]);
    const u0=Math.min(...cs.map(c=>c[0])),u1=Math.max(...cs.map(c=>c[0])),v0=Math.min(...cs.map(c=>c[1])),v1=Math.max(...cs.map(c=>c[1]));
    const core=ville?1-Math.min(1,Math.abs(sc-spokeS(0)-150)/1300):0;
    let v=v0+r()*6;
    while(v<v1){
      const D=ville?pick(core>0.5?[16,20,24,28,32,36,40]:[12,16,20,24,28]):(mkt?pick([12,16,20,24]):pick([8,12,12,16,16,20]));
      let u=u0+r()*10;
      while(u<u1){
        let ls=ville?4*(3+Math.floor(r()*(core>0.5?8:6))):4*(2+Math.floor(r()*(mkt?5:4)));
        const ly0=D>=16&&r()<0.3?D-4:D,sd=r()<0.5?-1:1;
        const jit=ville?0:(r()<0.35?(r()-0.5)*0.08:0);
        let ok=false;
        // shrink the plot (depth first, then width) until it fits between the streets and the reserved zones
        for(let l2=ls;l2>=8&&!ok;l2-=4)for(let ly=ly0;ly>=8&&!ok;ly-=4)for(const e of ly<D?[sd,-sd]:[0]){
          const uc=u+l2/2,vc=v+D/2+e*(D-ly)/2,s=sc+uc*ux+vc*vx,y=yc+uc*uy+vc*vy;
          if(tryAdd(s,y,th+jit,l2,ly,dist,ville?0:1,mkt,-0.05)){ok=true;ls=l2;}}
        if(!ok){u+=2;continue;}
        const g=r();u+=ls+(ville?(g<0.4?0:g<0.85?1+r()*1.5:3+r()*2):(g<0.5?0:g<0.88?0.8+r()*1.4:2.2+r()*1.3));
      }
      const g=r();v+=D+(ville?(g<0.2?0:3+r()*3):(g<0.25?0:2+r()*1.5));
    }
    // greedy fill of what the rows left over, same orientation, narrow alleys
    const sizes=ville?[[24,20],[20,16],[16,16],[16,12],[12,12],[12,8],[8,8]]:[[16,12],[12,12],[12,8],[8,12],[8,8]],mg=ville?2:1.4;
    for(let v2=v0;v2<v1;v2+=4)for(let u2=u0;u2<u1;u2+=4){const s=sc+u2*ux+v2*vx,y=yc+u2*uy+v2*vy;
      if(cellAt(s,y)!==dist)continue;
      if(grid.each(s-1,s+1,y-1,y+1,j=>inObb(O[j],s,y,mg)))continue;
      for(const [a,bb] of sizes){const uc=u2+a/2,vc=v2+bb/2;if(tryAdd(sc+uc*ux+vc*vx,yc+uc*uy+vc*vy,th,a,bb,dist,ville?0:1,mkt,mg))break;}}
  }
  // canal frontage: plots turned to follow the quays
  for(const sg of[-1,1])for(let s=CT0+10;s<CT1-20;){const ls=pick([8,12,12,16,20]),ly=pick([8,12,16,16]),sm1=s+ls/2,d=(L.ry(sm1+1)-L.ry(sm1-1))/2,nrm=Math.hypot(1,d);
    const off=L.rh(sm1)+CANAL_M+0.4+ly/2+Math.abs(d)*ls/2,cs=sm1-sg*d/nrm*off,cy=L.ry(sm1)+sg*off/nrm;
    if(tryAdd(cs,cy,Math.atan(d),ls,ly,-1,isVille(cs)?0:1,false,isVille(cs)?1.5:0.8)){s+=ls/nrm+(r()<0.5?0:1+r()*2);}else s+=3;}
  // infill: small plots in the leftover corners along the tilted streets
  for(let s=CT0;s<CT1;s+=4)for(let y=-YM;y<=YM;y+=4){const ss=s+r()*3,yy=y+r()*3;if(!buildable(ss,yy))continue;
    if(grid.each(ss-3,ss+3,yy-3,yy+3,j=>inObb(O[j],ss,yy,2.2)))continue;
    const ville=isVille(ss),k=crossIdx(ss,yy),x=X[Math.min(X.length-1,k)],rot=r()<0.6&&x?-Math.atan(x.t):(r()-0.5)*0.4;
    for(const [ls,ly] of[[16,12],[12,16],[12,12],[8,12],[12,8],[8,8]])if(tryAdd(ss,yy,rot,ls,ly,-1,ville?0:1,false,1.2))break;}

  // heights and styles
  const W=k=>{let t=0;for(const v of Object.values(k))t+=v;let x=r()*t;for(const [n,v] of Object.entries(k)){x-=v;if(x<=0)return n;}return Object.keys(k)[0];};
  const batiments=[];
  for(let i=0;i<B.length;i++){const b=B[i],o=O[i],[ls,ly]=b.emprise,mn=Math.min(ls,ly);
    const yfar=Math.max(...corners(o).map(c=>Math.abs(c[1]))),cap=Math.min(150,0.7*hFree(yfar));
    let H,style;
    if(b.q===0){const core=1-Math.min(1,Math.abs(b.s-spokeS(0)-150)/1300),g=0.5+0.5*fbm(b.s,b.y+500,40,90,2),tall=Math.min(1,core*0.6+g*0.7);
      H=10+140*Math.pow(r(),2.9-1.5*tall);if(r()<0.18)H=8+r()*14;H=Math.min(H,6*mn+12);
      style=H>70?W({corpo:6,megabloc:2.5,antennes:mn<=16?1.5:0,pagode:mn<=28?0.6:0}):H>25?W({megabloc:3,ancien:2,capsules:2,corpo:1.5,silo:1,pagode:0.5,galerie:mn>=12?0.6:0}):
        W({atelier:3,ancien:3,marche:1,silo:1.5,pagode:0.5,conteneurs:1,galerie:mn>=12?1.4:0});}
    else{// Bas-Quartiers : avec les styles bq_*, 4 à 8 étages (18 à 34 m), quelques immeubles-tours de 33 à 53 m ; H0 est la
      // hauteur d'avant, qui décide comme avant de l'appel à W (mêmes tirages de r() : le reste du plan ne bouge pas)
      const mk=b.mkt&&r()<0.6,x=r();let H0=mk?8+x*6:8+40*Math.pow(x,2.3);H=mk||!BQ_OK?H0:18+16*Math.pow(x,1.4);
      if(r()<0.06&&mn>=12){const t=r();H0=45+40*t;H=BQ_OK?33+20*t:H0;}H0=Math.min(H0,5*mn+10);H=Math.min(H,5*mn+10);
      style=b.mkt&&H0<15?(H<15?'marche':'ancien'):H>(BQ_OK?32:45)?W({conteneurs:4,capsules:3,megabloc:2,antennes:mn<=16?1:0,hotel:2}):H>20?W({conteneurs:3,ancien:3.5,capsules:1.5,atelier:1,pagode:1,hotel:1.5}):
        W(BQ_OK?{ancien:3,atelier:2,conteneurs:1.5,hotel:0.8}:{marche:2,ancien:3,atelier:2.5,conteneurs:1.5,hotel:0.8});}
    {const d=Math.min(b.s-CT0,CT1-b.s);if(d<600){const u=Math.max(0,d)/600;H=Math.max(8,H*(0.25+0.75*u*u*(3-2*u)));}}   // lisière : la ville s'abaisse
    const et=STYLES[style].etage;let n=Math.max(2,Math.round(H/et));while(n>2&&n*et>cap)n--;
    batiments.push({s:+b.s.toFixed(2),y:+b.y.toFixed(2),rot:+(((b.rot+Math.PI/2)%Math.PI+Math.PI)%Math.PI-Math.PI/2).toFixed(4),style,emprise:[ls,ly],etages:n,graine:Math.floor(r()*2147483647),
      quartier:QUARTIERS[b.q],hauteur:+(n*et).toFixed(2),etage:et,base:0,sur:null});}
  // landmarks near the centre line of the Ville, 160 to 190 m (built with the kit below)
  const reperes=[];
  {const cand=batiments.map((b,i)=>i).filter(i=>{const b=batiments[i];return b.quartier==='Ville'&&Math.min(...b.emprise)>=24&&Math.abs(b.y)<70;}).sort(()=>r()-0.5),chosen=[];
    for(const i of cand){const b=batiments[i];if(chosen.length>=8)break;if(chosen.some(j=>Math.abs(batiments[j].s-b.s)<260))continue;chosen.push(i);
      b.style=chosen.length===4?'pagode':chosen.length===2||chosen.length===6?'antennes':'corpo';b.etage=STYLES[b.style].etage;
      const yfar=Math.max(...corners(O[i]).map(c=>Math.abs(c[1])));const Hm=Math.min(190,0.7*hFree(yfar));b.Hrep=160+r()*30;b.etages=Math.floor(b.Hrep/b.etage);while(b.etages*b.etage>Hm)b.etages--;b.hauteur=+(b.etages*b.etage).toFixed(2);b.repere=true;reperes.push(i);}}
  // kit styles (catalogue): exact footprint, current floors, ground floor and roof heights of the kit
  const capOf=o=>Math.min(150,0.7*hFree(Math.max(...corners(o).map(c=>Math.abs(c[1])))));
  const kitDe=(b,o)=>{Object.assign(b,{kit:true,style:o.k.id,etages:o.n,etage:o.k.et,rdc:o.e.rdc,toit:o.e.toit.h,hauteur:+(o.e.rdc+o.n*o.k.et+o.e.toit.h).toFixed(2)});
    if(o.taille[0]!==b.emprise[0]||o.taille[1]!==b.emprise[1])b.emprise_kit=o.taille;};   // smaller than the plot, centred
  for(let i=0;i<batiments.length;i++){const b=batiments[i];b.kit=false;if(b.repere)continue;
    const o=kitPour(b,b.hauteur,capOf(O[i]),rng(b.graine^0x2c1b3c6d));if(o)kitDe(b,o);}
  const K=kitStyles(),nPlots=batiments.length,tours=[];   // tours: landmark towers stacked on a podium
  if(K){
    // plots too long or too large for any footprint of the kit (32 to 40 m): cut in two along their long side, again if
    // need be, into adjoining buildings of their own style and height (own random stream: the rest of the plan stays)
    const SP=rng(0x5d1f3),fits=(ls,ly)=>K.some(k=>empriseKit(k,ls,ly));
    const decoupe=(cx,cz,ls,ly,d,out)=>{const L=Math.max(ls,ly);if(fits(ls,ly)||d>=3||L<16){out.push([cx,cz,ls,ly]);return;}
      const a=4*Math.round(L/8),c=L-a,u1=-L/2+a/2,u2=L/2-c/2;
      if(ls>=ly){decoupe(cx+u1,cz,a,ly,d+1,out);decoupe(cx+u2,cz,c,ly,d+1,out);}else{decoupe(cx,cz+u1,ls,a,d+1,out);decoupe(cx,cz+u2,ls,c,d+1,out);}};
    for(let i=0;i<nPlots;i++){const b=batiments[i];if(b.kit||b.repere)continue;const L=[];decoupe(0,0,b.emprise[0],b.emprise[1],0,L);if(L.length<2)continue;
      const o0=O[i],b0={...b};
      L.forEach(([cx,cz,a,c],k)=>{const [s,y]=toW(o0,cx,cz),nb=k?{...b0}:b,ob=obb(s,y,b.rot,a,c);
        Object.assign(nb,{s:+s.toFixed(2),y:+y.toFixed(2),emprise:[a,c],graine:k?Math.floor(SP()*2147483647):b0.graine,piece:k});
        const H=k?b0.hauteur*(0.7+0.6*SP()):b0.hauteur,o=kitPour(nb,H,capOf(ob),rng(nb.graine^0x2c1b3c6d));if(o)kitDe(nb,o);
        if(!k)O[i]=ob;else{const j=batiments.length;batiments.push(nb);O.push(ob);const [s0,s1,y0,y1]=bbox(ob);grid.add(j,s0,s1,y0,y1);}});}
    // landmarks (wave 3 of the kit): a tower on a footprint that carries a landmark roof (spire, finial or pylon,
    // `toit_repere`), passed to the kit with repere: true; its floors fill the target height of 160 to 190 m, spire
    // included, under 0.7 of the free height. Failing such a footprint, a tower of 150 m or more on a podium of shops
    // (galerie) that fills the plot, stacked on it, or straight from the street.
    const LM=rng(0x1a3d7),kOf=id=>K.find(k=>k.id===id);
    const meilleure=(k,ls,ly,base,Ht,Hm,marge)=>{let best=null;
      for(const e of k.emp)for(const [W,D] of[[e.W,e.D],[e.D,e.W]]){if(W>ls-marge+0.01||D>ly-marge+0.01)continue;
        const top=n=>base+e.rdc+n*k.et+Math.max(e.toit.h,e.toit.haut);let n=e.max;while(n>k.min&&top(n)>Ht)n--;
        if(top(n)>Hm||top(n)<150)continue;if(!best||W*D>best.W*best.D)best={e,W,D,n};}
      return best;};
    for(const i of reperes){const b=batiments[i],[ls,ly]=b.emprise,Hm=Math.min(190,0.7*hFree(Math.max(...corners(O[i]).map(c=>Math.abs(c[1]))))),Ht=Math.min(b.Hrep,Hm);
      const ordre=[...new Set([...(b.quartier==='Ville'?['verre']:[]),b.style,'corpo','pagode','antennes'])];let fait=false;
      for(const id of ordre){const k=kOf(id);if(!k)continue;let best=null;
        for(const e of k.emp){if(!e.rep)continue;for(const [W,D] of[[e.W,e.D],[e.D,e.W]]){const g=(ls-W)+(ly-D);if(W>ls+0.01||D>ly+0.01||g>8.01)continue;
          // the kit sets the setback module in the place of one floor (a landmark always steps back), and most crowned
          // styles (antennes) get one more on top: real height rdc + (n − 1 + cour)·… + trans + roof
          const tr=e.rep.trans-k.et+k.cour*e.rep.trans,n=Math.min(e.rep.max,Math.floor((Ht-e.rdc-tr-e.rep.toit.haut)/k.et)),top=e.rdc+n*k.et+tr+e.rep.toit.haut;
          if(top<150||top>Hm)continue;if(!best||g<best.g)best={e,W,D,n,g};}}
        if(!best)continue;const {e,W,D,n}=best;
        kitDe(b,{k,e,n,taille:[W,D]});Object.assign(b,{toit:e.rep.toit.h,hauteur:+(e.rdc+n*k.et+e.rep.trans-k.et+e.rep.toit.h).toFixed(2),fleche:e.rep.toit.haut});fait=true;break;}
      const g=kOf('galerie');
      if(!fait&&g){const pn=1+Math.floor(LM()*2);
        for(const id of ordre){const k=kOf(id);if(!k)continue;let best=null;
          for(const e of g.emp)for(const [W,D] of[[e.W,e.D],[e.D,e.W]]){if(W>ls+0.01||D>ly+0.01)continue;const hp=e.rdc+pn*g.et+e.toit.h,t=meilleure(k,W,D,hp,Ht,Hm,8);
            if(t&&Math.min(t.W,t.D)>=16&&(!best||t.W*t.D>best.t.W*best.t.D||(t.W*t.D===best.t.W*best.t.D&&W*D>best.W*best.D)))best={e,W,D,hp,t};}
          if(!best)continue;kitDe(b,{k:g,e:best.e,n:pn,taille:[best.W,best.D]});tours.push({sur:i,k,t:best.t,base:best.hp});fait=true;break;}}
      if(!fait)for(const id of ordre){const k=kOf(id),t=k&&meilleure(k,ls,ly,0,Ht,Hm,0);if(!t)continue;kitDe(b,{k,e:t.e,n:t.n,taille:[t.W,t.D]});fait=true;break;}}
  }
  // stacked housing on the roofs of the Bas-Quartiers: containers, capsules or capsule hotels of the kit, smaller than the
  // roof they stand on (the kit sets them on the real roof slab of their carrier: construire(…, { empiler: true }))
  const nGround=batiments.length;
  if(K){
    for(const {sur,k,t,base} of tours){const p=batiments[sur];
      batiments.push({s:p.s,y:p.y,rot:p.rot,style:k.id,emprise:[t.W,t.D],etages:t.n,graine:(p.graine*7+13)%2147483647,quartier:p.quartier,
        hauteur:+(t.e.rdc+t.n*k.et+t.e.toit.h).toFixed(2),etage:k.et,base:+base.toFixed(2),sur,kit:true,rdc:t.e.rdc,toit:t.e.toit.h,repere:true});}
    const ST=rng(0x7ac41),PILE=['conteneurs','capsules','hotel'].map(id=>K.find(k=>k.id===id)).filter(Boolean);
    for(let i=0;i<nGround;i++){const p=batiments[i];
      if(!p.kit||p.quartier!=='Bas-Quartiers'||p.hauteur>45||p.etages>=10||!['conteneurs','ancien','atelier','capsules','hotel','marche'].includes(p.style)||ST()>0.35)continue;
      let sur=i,base=p.hauteur,[pw,pd]=p.emprise_kit||p.emprise,ox0=0,oz0=0;const n=1+(ST()<0.4?1:0);
      for(let q=0;q<n;q++){const k=PILE[Math.floor(ST()*PILE.length)],fit=[];
        for(const e of k.emp)for(const [W,D] of[[e.W,e.D],[e.D,e.W]])if(W<=pw-4&&D<=pd-4)fit.push({e,W,D});if(!fit.length)break;
        const {e,W,D}=fit[Math.floor(ST()*fit.length)],ox=ox0+(ST()-0.5)*(pw-W),oz=oz0+(ST()-0.5)*(pd-D),[s,y]=toW(O[i],ox,oz),lim=0.7*hFree(Math.abs(y)+Math.max(W,D)/2);
        const top=m=>base+e.rdc+m*k.et+Math.max(e.toit.h,e.toit.haut);let ne=Math.min(e.max,k.min+Math.floor(ST()*3));while(ne>k.min&&top(ne)>lim)ne--;if(top(ne)>lim)break;
        const h=e.rdc+ne*k.et+e.toit.h;
        batiments.push({s:+s.toFixed(2),y:+y.toFixed(2),rot:p.rot,style:k.id,emprise:[W,D],etages:ne,graine:Math.floor(ST()*2147483647),quartier:p.quartier,
          hauteur:+h.toFixed(2),etage:k.et,base:+base.toFixed(2),sur,kit:true,rdc:e.rdc,toit:e.toit.h});
        sur=batiments.length-1;base+=h;pw=W;pd=D;ox0=ox;oz0=oz;}}
  }
  const topOf=new Float32Array(nGround);for(let i=0;i<nGround;i++)topOf[i]=batiments[i].hauteur;
  const pied=i=>{while(i>=nGround)i=batiments[i].sur;return i;};   // ground building under a stack
  for(let i=nGround;i<batiments.length;i++){const b=batiments[i],g=pied(b.sur);topOf[g]=Math.max(topOf[g],b.base+b.hauteur);}

  // ---------- links: walkways, glass tubes, bridges, makeshift planks, stairs ----------
  const liens=[],lg=hashGrid(24);
  const ENV={tube:[0.7,3.4],passerelle:[0.7,3.1],pont:[1.3,1.3],fortune:[0.5,1.1],escalier:[0.5,1.1]};
  function linkOK(a,b,type,w,ex,skip=-1){const dS0=b.s-a.s,dY0=b.y-a.y,len=Math.hypot(dS0,dY0),n=Math.max(2,Math.ceil(len/2)),[lo,hi]=ENV[type];
    const nx=-dY0/len,ny=dS0/len;
    for(let i=0;i<=n;i++){const t=i/n,s=a.s+dS0*t,y=a.y+dY0*t,h=a.h+(b.h-a.h)*t;
      for(const e of[-w/2,0,w/2]){const ss=s+nx*e,yy=y+ny*e,rs=reservedAt(ss,yy,0);
        if(rs===1||rs===3||rs===4)return false;
        if(Math.abs(yy-MONO_Y)<4&&!(h+hi<20||h-lo>38))return false;}
      if(grid.each(s-1,s+1,y-1,y+1,j=>j<nGround&&!ex.includes(j)&&topOf[j]>h-lo-0.5&&inObb(O[j],s,y,type==='escalier'?w/2+0.1:w/2+0.4)))return false;}
    const [s0,s1]=[Math.min(a.s,b.s),Math.max(a.s,b.s)],[y0,y1]=[Math.min(a.y,b.y),Math.max(a.y,b.y)];
    // keep clear of the monorail piers (links low enough to meet them: the beam itself is checked above)
    if(Math.min(a.h,b.h)-lo<PILE_TOP&&y0<MONO_Y+w/2+PILE_CLR&&y1>MONO_Y-w/2-PILE_CLR)
      for(const ps of PILES)if(ps>s0-w-PILE_CLR&&ps<s1+w+PILE_CLR&&segD(a.s,a.y,b.s,b.y,ps,MONO_Y,ps,MONO_Y)<w/2+PILE_CLR)return false;
    if(lg.each(s0-4,s1+4,y0-4,y1+4,k=>{if(k===skip||skip.has?.(k))return false;const l=liens[k];if(Math.min(Math.abs(l.a.h-a.h),Math.abs(l.b.h-b.h),Math.abs((l.a.h+l.b.h)/2-(a.h+b.h)/2))>5.5)return false;
      return segD(a.s,a.y,b.s,b.y,l.a.s,l.a.y,l.b.s,l.b.y)<(w+l.largeur)/2+0.6;}))return false;
    return true;}
  function addLink(a,b,type,w,de,vers){const i=liens.length;liens.push({a,b,type,largeur:+w.toFixed(2),de,vers});
    lg.add(i,Math.min(a.s,b.s)-1,Math.max(a.s,b.s)+1,Math.min(a.y,b.y)-1,Math.max(a.y,b.y)+1);return i;}
  const P=(s,y,h)=>({s:+s.toFixed(2),y:+y.toFixed(2),h:+h.toFixed(2)});
  // face of A that looks towards B: outward normal n, tangent t, half length e, centre f
  function faceTo(o,s,y){const [lx,lz]=toLoc(o,s,y);
    if(Math.abs(lx)/o.hx>Math.abs(lz)/o.hz){const sg=Math.sign(lx)||1;return {n:[o.ux*sg,o.uy*sg],t:[o.zx,o.zy],e:o.hz,f:toW(o,sg*o.hx,0)};}
    const sg=Math.sign(lz)||1;return {n:[o.zx*sg,o.zy*sg],t:[o.ux,o.uy],e:o.hx,f:toW(o,0,sg*o.hz)};}
  function stairFrom(pt,n,t,h,w,iA,li){ // stair along the facade of A from the ground up to (pt, h)
    const ws=1.2+r()*0.5,run=h*1.35,sg=r()<0.5?-1:1;
    for(const sd of[sg,-sg]){const ts=pt[0]+n[0]*(ws/2+0.6)+t[0]*sd*(w/2+0.2),ty=pt[1]+n[1]*(ws/2+0.6)+t[1]*sd*(w/2+0.2);
      const gs=ts+t[0]*sd*run,gy=ty+t[1]*sd*run,a=P(gs,gy,0),b=P(ts,ty,h);
      let ok=linkOK(a,b,'escalier',ws,[iA],li);
      if(ok)for(let k=0;k<=6;k++){const s=gs+(ts-gs)*k/6,y=gy+(ty-gy)*k/6;if(reservedAt(s,y,1)===5||inObb(O[iA],s,y,0.05)){ok=false;break;}}
      if(ok){const k=addLink(a,b,'escalier',ws,null,iA);liens[k].lien=li;return true;}}   // lien: the link it serves
    return false;}
  for(let i=0;i<nGround;i++){const A=batiments[i],oA=O[i],[s0,s1,y0,y1]=bbox(oA),ville=A.quartier==='Ville',R=ville?70:40;
    const nb=[];grid.each(s0-R,s1+R,y0-R,y1+R,j=>{if(j>i&&j<nGround)nb.push(j);});
    for(const j of nb){const Bb=batiments[j],oB=O[j];
      const fwd=r()<0.5,[iA,iB]=fwd?[i,j]:[j,i],X0=batiments[iA],X1=batiments[iB],o0=O[iA],o1=O[iB];
      const f=faceTo(o0,o1.s,o1.y);
      // overlap of B's projection on A's face
      let p0=1e9,p1=-1e9;for(const c of corners(o1)){const u=(c[0]-f.f[0])*f.t[0]+(c[1]-f.f[1])*f.t[1];p0=Math.min(p0,u);p1=Math.max(p1,u);}
      const hmax=Math.min(topOf[iA],topOf[iB],X0.hauteur,X1.hauteur)-3.2;if(hmax<4.5)continue;
      const pr=ville?0.42:0.6;if(r()>pr)continue;
      const levels=1+(r()<(ville?0.45:0.3)?1:0)+(r()<0.15?1:0);
      for(let lv=0;lv<levels;lv++){
        const across=0;let type,w;
        const o=Math.max(p0,-f.e)+1.6,o1e=Math.min(p1,f.e)-1.6;if(o1e<o)break;
        // on a kit building, most links leave from the middle of the face: the anchor of the module (ancre_<n>, § 4)
        const u=X0.kit&&o<=0&&o1e>=0&&r()<0.65?0:o+r()*(o1e-o),ps=f.f[0]+f.t[0]*u,py=f.f[1]+f.t[1]*u,hit=rayIn(o1,ps,py,f.n[0],f.n[1]);
        if(!hit||hit.n[0]*f.n[0]+hit.n[1]*f.n[1]>-0.85)break;
        const gap=hit.t,maxG=ville?(r()<0.3?90:45):28;if(gap<2.5||gap>maxG)break;
        const bs=ps+f.n[0]*gap,by=py+f.n[1]*gap;
        // over the canal?
        let canal=false;for(let k=1;k<8;k++){const s=ps+(bs-ps)*k/8,y=py+(by-py)*k/8;if(reservedAt(s,y,0)===5){canal=true;break;}}
        // deck level on a floor of A: kit floors start at the top of its ground floor (rdc + k·etage)
        let h=4.5+r()*(hmax-4.5);const et=X0.etage,z0=X0.kit?X0.rdc:0.2;h=z0+Math.round((h-z0)/et)*et;if(h>hmax)h-=et;if(h<4)break;
        const q=r();
        if(canal&&h<14){type='pont';w=4+r()*3;}
        else if(ville){type=gap>25?(q<0.6?'tube':'passerelle'):(q<0.2?'tube':q<0.88?'passerelle':'fortune');}
        else{type=q<0.55?'fortune':q<0.9?'passerelle':(h<12?'pont':'passerelle');}
        if(!w)w=type==='tube'?3+r()*1.2:type==='passerelle'?2.5+r()*1.2:type==='pont'?3.5+r()*2.5:1.2+r()*0.8;
        let hb=h;if(type==='fortune')hb=Math.max(4,Math.min(hmax,h+(r()-0.5)*Math.min(3,gap*0.15)));
        const a=P(ps,py,h),b=P(bs,by,hb);
        if(!linkOK(a,b,type,w,[iA,iB]))continue;
        const li=addLink(a,b,type,w,iA,iB);
        // stair down to the street from low links
        if(h<=16&&r()<(ville?0.3:0.5))stairFrom([ps,py],f.n,f.t,h,w,iA,li);
      }
      // roof stair: from the roof of the lower building to a facade of the taller one
      if(r()<(ville?0.06:0.14)){const lowA=X0.hauteur<X1.hauteur,[iL,iH]=lowA?[iA,iB]:[iB,iA],L0=batiments[iL],oL=O[iL],oH=O[iH];
        if(L0.base===0&&topOf[iL]===L0.hauteur){const fl=faceTo(oL,oH.s,oH.y);
          let q0=1e9,q1=-1e9;for(const c of corners(oH)){const u=(c[0]-fl.f[0])*fl.t[0]+(c[1]-fl.f[1])*fl.t[1];q0=Math.min(q0,u);q1=Math.max(q1,u);}
          const lo=Math.max(q0,-fl.e)+1,hi=Math.min(q1,fl.e)-1;
          if(hi>lo){const u=lo+r()*(hi-lo),ps=fl.f[0]+fl.t[0]*u,py=fl.f[1]+fl.t[1]*u,hit=rayIn(oH,ps,py,fl.n[0],fl.n[1]);
            if(hit&&hit.t>=2&&hit.t<=10){const hA=L0.hauteur,hB=hA+0.75*hit.t;
              if(hB<=batiments[iH].hauteur-3){const a=P(ps-fl.n[0]*1.2,py-fl.n[1]*1.2,hA),b=P(ps+fl.n[0]*hit.t,py+fl.n[1]*hit.t,hB);
                if(linkOK(a,b,'escalier',1.3,[iL,iH]))addLink(a,b,'escalier',1.3+r()*0.3,iL,iH);}}}}}
    }}

  // distance from every ground cell to the nearest footprint
  const ds=C/NS,dist=new Float32Array(NS*NY).fill(99);
  for(let i=0;i<nGround;i++){const o=O[i],[s0,s1,y0,y1]=bbox(o);
    for(let k=Math.floor((s0-4)/ds);k<=Math.ceil((s1+4)/ds);k++){const s=k*ds,kk=((k%NS)+NS)%NS;
      for(let j=Math.max(0,Math.floor(y0-4)+HALF);j<=Math.min(NY-1,Math.ceil(y1+4)+HALF);j++){const [lx,lz]=toLoc(o,s,j-HALF);
        const dd=Math.hypot(Math.max(0,Math.abs(lx)-o.hx),Math.max(0,Math.abs(lz)-o.hz)),c=kk*NY+j;if(dd<dist[c])dist[c]=dd;}}}
  const axes={travers:X.map(x=>({s0:x.s0,pente:x.t,largeur:2*x.hw})),long:LG.map(l=>({y0:l.b,amplitude:l.a,periode:l.p,phase:l.f,largeur:2*l.hw}))};
  // la ceinture et la route de campagne s'ajoutent après coup (elles sont hors de la zone bâtie, le plan ne bouge pas)
  const coupes=coupesCeinture(axes.travers),demi=x=>x.largeur/2;
  const rueD=(s,y)=>Math.min(streetD(s,y),coupeCeint(plan,s,y,demi)?1e9:Math.abs(ceintureD(s,y))-CEINT_HW,routeD(s,y)-ROUTE_HW);
  const plan={batiments,liens,axes,dist,NS,NY,ds,streetD:rueD,nGround,coupes};plan.bords=bordsVille(plan,O,streetD);
  // un escalier de passerelle ne débouche pas au milieu d'une chaussée : retourné de l'autre côté de la passerelle quand
  // il y tient, sinon retiré à l'assemblage (marqué seulement : le nombre de liens, donc la suite de rnd(), ne change pas)
  {const AX=axesRues(plan),sur=(s,y)=>AX.some(a=>a.dans(s,y)&&Math.abs(a.lat(s,y))<a.rh+0.9);
    const gene=(a,b)=>{const n=32;for(let i=0;i<=n;i++){const t=i/n;if(b.h*t>4.6)break;if(sur(a.s+(b.s-a.s)*t,a.y+(b.y-a.y)*t))return true;}return false;};
    liens.forEach((l,i)=>{if(l.type!=='escalier'||l.de!==null||!gene(l.a,l.b))return;const p=liens[l.lien];
      if(p){const L=Math.hypot(l.b.s-l.a.s,l.b.y-l.a.y),t=[(l.b.s-l.a.s)/L,(l.b.y-l.a.y)/L],q=p.vers===l.vers?p.b:p.a,m=o=>{const d=(o.s-q.s)*t[0]+(o.y-q.y)*t[1];return P(o.s-2*d*t[0],o.y-2*d*t[1],o.h);};
        const a=m(l.a),b=m(l.b);let ok=!gene(a,b)&&linkOK(a,b,'escalier',l.largeur,[l.vers],new Set([i,l.lien]));
        for(let k=0;k<=6&&ok;k++){const s=a.s+(b.s-a.s)*k/6,y=a.y+(b.y-a.y)*k/6;if(reservedAt(s,y,1)===5||inObb(O[l.vers],s,y,0.05))ok=false;}
        if(ok){l.a=a;l.b=b;return;}}
      l.surRue=true;});}
  return plan;
}
// ceinture : rectangle arrondi (demi-côtés SEC − CEINT_S et CEINT_Y, congés CEINT_R) ; distance signée, positive dedans
export const CEINT_HW=5.2,CEINT_R=16;
const ceintureD=(s,y)=>{const a=Math.abs((s>C/2+SEC?s-C:s)-SEC)-(SEC-CEINT_S-CEINT_R),b=Math.abs(y)-(CEINT_Y-CEINT_R);
  return CEINT_R-Math.hypot(Math.max(a,0),Math.max(b,0))-Math.min(Math.max(a,b),0);};
// ---------- bords fondus dans la ville : les murs en terrasses avancent jusqu'aux immeubles ----------
// La rue de ceinture ne reste, au pied des murs, qu'un intervalle sur deux entre rues transversales (chaque transversale
// garde un voisin relié : pas d'impasse) ; ailleurs, la bande se remplit. plan.coupes : intervalles sans ceinture
// {sg, a, b} (côté, transversales de part et d'autre). plan.bords.V : volumes adossés {side, s0, s1, d, b, n, g} (du plan
// |y| = TER_C − d jusqu'à la terrasse du niveau n − 1, niveaux b à n − 1 de 6 m ; b > 0 : immeuble-pont au-dessus de la
// rue) ; leur toit prolonge la terrasse du niveau n − 1. plan.bords.P : placettes et jardins {side, s0, s1, d, jardin}.
// Posés par terrasses.js (modules) et interior.js (obstacles, plantations). Tirages privés : la suite de r() ne change pas.
// piliers d'un immeuble-pont : [s, |y|], du côté des murs et, sauf s'il s'appuie sur un immeuble, côté ville
export function piliersPont(v){const L=[],n=v.s1-v.s0>15?3:2;for(let i=0;i<n;i++){const s=v.s0+0.7+(v.s1-v.s0-1.4)*i/(n-1);L.push([s,TER_C-5.3],[s,TER_C-v.d+0.5]);}return L;}
const latX=(x,s,y)=>(s-x.s0-x.pente*y)/Math.hypot(1,x.pente);
function coupeCeint(plan,s,y,m){if(Math.abs(y)<CEINT_Y-10)return false;
  for(const c of plan.coupes)if(c.sg*y>0&&latX(c.a,s,y)>m(c.a)&&latX(c.b,s,y)<-m(c.b))return true;return false;}
function coupesCeinture(X){const L=[];
  for(const [sg,par] of[[1,1],[-1,0]])for(let i=1;i<X.length;i++){if(i%2!==par)continue;const a=X[i-1],b=X[i],y=sg*CEINT_Y;
    if(b.s0+b.pente*y-a.s0-a.pente*y>45)L.push({sg,a,b});}
  return L;}
function bordsVille(plan,O,croixD){
  const R=rng(0x6b0d),V=[],P=[],esc=[];for(let s=CT0+170;s<CT1-170;s+=330)if(towerD(s,0)>60)esc.push(s);   // escaliers des murs (interior.js)
  for(const sg of[1,-1]){
    const L=[];for(let i=0;i<plan.nGround;i++){const o=O[i];if(sg*o.y>95)L.push({o,h:plan.batiments[i].hauteur});}
    // profondeur libre devant le mur sur [s0, s1] : jusqu'au premier immeuble (contact) ou à la première rue
    const libre=(s0,s1,y,base,LL)=>{const n=Math.ceil((s1-s0)/1.5);for(let k=0;k<=n;k++){const s=s0+(s1-s0)*k/n;
        if(LL.some(q=>q.h>base&&inObb(q.o,s,sg*y,0.05))||croixD(s,sg*y)<1.2||(!base&&plan.streetD(s,sg*y)<1))return false;}return true;};
    const prof=(s0,s1,base)=>{const LL=L.filter(q=>Math.abs(q.o.s-(s0+s1)/2)<60);let d=0;while(d<27&&libre(s0,s1,TER_C-d-0.5,base,LL))d+=0.5;return d;};
    const coupe=(s0,s1)=>plan.coupes.some(c=>c.sg===sg&&latX(c.a,s0,sg*CEINT_Y)>c.a.largeur/2+0.8&&latX(c.b,s1,sg*CEINT_Y)<-c.b.largeur/2-0.8);
    let s=CT0+75,avant='';
    while(s<CT1-90){const w=3*(3+Math.floor(R()*6)),s1=s+w,e=esc.find(c=>s1>c-6&&s<c+28);
      if(e!=null){const a=Math.min(s,e-6),b=e+28;P.push({side:sg,s0:Math.max(a,s),s1:b,d:Math.min(20,prof(Math.max(a,s),b,0)),jardin:R()<0.6,esc:true});s=b;avant='place';continue;}
      const nM=Math.max(1,Math.min(8,1+Math.floor((Math.min(s-CT0,CT1-s1)-40)/75))),haut=q=>Math.min(nM,1+Math.floor(8*Math.pow(R(),q))),vol=(d,b,n)=>V.push({side:sg,s0:s,s1,d,b,n,g:Math.floor(R()*1e9)}),r=R();
      if(coupe(s,s1)){
        if(r<0.74||avant==='place'){const D=prof(s,s1,0);if(D<3){s+=3;continue;}
          const u=R();let d=u<0.72?D:u<0.88?Math.max(3,D*0.65):Math.max(3,D*0.35);if(D-d<3.5)d=D;
          vol(d,0,haut(1.5));avant='vol';s=s1+(R()<0.78?0:3+R()*3);continue;}
        const b=s+12+R()*14;if(!coupe(s,b)){s+=3;continue;}
        P.push({side:sg,s0:s,s1:b,d:Math.min(20,prof(s,b,0)),jardin:R()<0.65});avant='place';s=b;continue;}
      if(r<0.42&&nM>=3&&w>=12){const b=R()<0.6?1:2,D=prof(s,s1,6*b);
        if(D>=17.5){vol(D>=24?18.2:D,b,Math.min(nM,b+2+Math.floor(R()*4)));avant='pont';s=s1+9+R()*24;continue;}}
      if(r<0.82){const D=prof(s,s1,0);if(D>=3){vol(R()<0.55?D:3,0,haut(1.8));avant='vol';s=s1+(R()<0.6?0:3+R()*6);continue;}s+=3;continue;}
      avant='';s+=6+R()*12;}}
  // au niveau k du côté side, l'abscisse s est-elle prise dans un volume (façade du niveau cachée, terrasse prolongée) ?
  const parCote={1:V.filter(v=>v.side===1),'-1':V.filter(v=>v.side===-1)};
  // parties libres de [a, b] une fois ôtés les volumes qui satisfont f
  const libres=(side,a,b,f)=>{let L=[[a,b]];for(const v of parCote[side]){if(v.s1<=a||v.s0>=b||!f(v))continue;L=L.flatMap(([p,q])=>[[p,Math.min(q,v.s0)],[Math.max(p,v.s1),q]].filter(([x,y])=>y-x>0.12));}return L;};
  // pelouse des placettes en jardin (cityGround) : 0 à 1, allée centrale et abords du mur dallés
  const pelouse=(s,y)=>{const a=Math.abs(y);if(a<TER_C-20||a>TER_C-3.5)return 0;for(const p of P){if(!p.jardin||s<p.s0||s>p.s1||p.side*y<0||p.d<8)continue;
      const c=(p.s0+p.s1)/2;return sm(0.8,1.8,s-p.s0)*sm(0.8,1.8,p.s1-s)*sm(1,2,Math.abs(s-c))*sm(1,2.2,a-(TER_C-p.d))*sm(3.5,4.5,TER_C-a);}return 0;};
  return {V,P,libres,pelouse};}
// ponts piétons du canal gardés : ceux que ne double pas un pont de rue
export const pontsPietons=plan=>bridgeS.filter(b=>{const yr=riverY(b),h=riverHalf(zoneW(b),b);for(const ds of[-3,0,3])for(const f of[-1.2,-0.6,0,0.6,1.2])if(plan.streetD(b+ds,yr+f*h)<1.6)return false;return true;});


// collisions: an oriented footprint from `bottom` to `top`, as one oriented block of the collision world (addPente)
function collideObb(addPente,o,top,bottom){return [addPente(o.s-o.ux*o.hx,o.y-o.uy*o.hx,o.s+o.ux*o.hx,o.y+o.uy*o.hx,o.hz,top,top,bottom,true)];}
// footprints of the ground buildings, at their planned height; plan.rects[i] keeps them so that the assembly can
// replace them by the real tiers of the kit buildings (setbacks, roof level)
export function cityCollide(plan,addPente){plan.rects=[];
  for(let i=0;i<plan.nGround;i++){const b=plan.batiments[i];plan.rects[i]=collideObb(addPente,obb(b.s,b.y,b.rot,b.emprise[0],b.emprise[1]),b.hauteur,-5);}
}

// ground hook used while the terrain is sampled: sidewalks, worn paving, contact shade, grime
// (lot « sol, rues et lisières ») : la chaussée, les trottoirs et leurs bordures sont des maillages (rues(), plus bas) ;
// le terrain donne le sol entre eux : dalles claires dans la Ville, pavés et dalles de béton dans les Bas-Quartiers,
// parvis de dalles au pied des bâtiments, et vers les deux bouts de la ville le pavage nu loin du bâti redevient pelouse
export function cityGround(s,y,o,plan){
  const zc=o.z.c;if(zc<0.05)return;
  const i=Math.round(wrapS(s)/plan.ds)%plan.NS,j=Math.round(y+HALF);if(j<0||j>=plan.NY)return;
  const d=plan.dist[i*plan.NY+j],w=o.w,bas=vil(s),L=lisiere(s);
  // the shore rule of sample() leaves ~11 % sand on all the flat city ground (h = 0 lies under WATER + 1.1): back to paving
  {const q=w[3]*sm(0.3,0.7,zc);if(q>0){w[3]-=q;w[5]+=q;}}
  // ends of the city: paving far from any building and off the streets turns to lawn and meadow
  if(L>0&&w[5]>0.001){const sd=plan.streetD(s,y),open=sm(4,9,d)*sm(0.5,3,sd),g=w[5]*open*Math.min(1,L*1.7);
    if(g>0){w[5]-=g;w[0]+=g*0.75;w[7]+=g*0.25;o.grass=Math.min(1,o.grass+g*0.85);}}
  // placettes en jardin au pied des murs
  {const g=plan.bords.pelouse(s,y);if(g>0){const q=(w[5]+w[8])*g;w[5]*=1-g;w[8]*=1-g;w[0]+=q*0.8;w[7]+=q*0.2;o.grass=Math.max(o.grass,g*0.9);}}
  // buildings standing in a park keep a forecourt of slabs
  if(w[0]>0.001&&d<2.6){const f=w[0]*(1-sm(1.4,2.6,d));w[0]-=f;w[8]+=f;}
  const pave=w[5];
  if(pave>0.001){
    const side=1-sm(2.0,2.8,d),alley=(1-sm(5,9,d))*(1-side),plaza=1-sm(13,16,o.dt);
    let tiles=pave*side*(1-plaza),cob=pave*Math.max(alley*bas,plaza)*(1-side);cob=Math.min(cob,pave-tiles);
    // Ville: light slabs on the open ground and in the alleys (the brown pavers and the setts of the alleys stay in the
    // Bas-Quartiers), granite setts on the spoke plazas
    const lt=(pave-tiles-cob)*(1-bas)*0.9;tiles+=lt;
    w[5]=Math.max(0,pave-tiles-cob);w[8]+=tiles;w[9]+=cob;
  }
  const ao=d<3?0.5+0.5*sm(0,3,d):1;o.tint=o.tint.map(v=>v*ao*(1-0.16*zc*(1-0.6*(1-bas))));if(d<3)o.grass*=sm(0.6,2.6,d);
  // no grass blades through the carriageways and sidewalks (streets also cross the parks)
  if(o.grass>0)o.grass*=sm(1.2,2.4,plan.streetD(s,y));
  let t=0;for(let k=0;k<w.length;k++)t+=w[k];if(t>0)for(let k=0;k<w.length;k++)w[k]/=t;
}
import {lisiere,vil,parcSol,cityEndD,allee,CEINT_S,CEINT_Y,ROUTE_HW,routeY,routeD} from './zones.js';
import {cleUnique} from './rendu.js';

// ---------- streets (lot « sol, rues et lisières ») ----------
// Every main axis of the plan becomes a street: carriageway of asphalt (lifted HR above the flat city ground), kerbs and
// sidewalks raised HK, which run under the facades (at least hw + 0.8 m from the axis) and then bevel down to the terrain.
// Sidewalks stop at the carriageway of the street they meet; those of the long streets keep the corners. Nothing is
// laid outside the built area, on the station forecourts, at the spoke feet or near the canal. Markings (dashed lanes,
// zebra crossings) and the patches of the Bas-Quartiers are asphalt quads whose vertex colour lightens or darkens the
// texture (paint: colour > 1), so a stretch costs two draws: asphalt, sidewalk (slabs in the Ville, tiles below).
export const RUE={PAS:500,HK:0.14,HR:0.05,BORD:0.2};
// the street furniture of the lot is there (modeles/ville/rue/rue.glb): without it, the city keeps its former lamps and
// lays neither streets nor furniture (the ground and the edges of the city, which need no file, stay)
export const RUE_OK=await fetch(new URL('./modeles/ville/rue/rue.glb',import.meta.url),{method:'HEAD'}).then(r=>r.ok).catch(()=>false);
function axesRues(plan){const A=[];
  for(const l of plan.axes.long){const hw=l.largeur/2,f=s=>l.y0+l.amplitude*Math.sin(s/l.periode+l.phase),df=s=>l.amplitude/l.periode*Math.cos(s/l.periode+l.phase);
    A.push({long:true,rang:1,hw,mono:hw>10,u0:CEINT_S,u1:2*SEC-CEINT_S,f,
      pt:(u,o)=>{const d=df(u),n=Math.hypot(1,d);return [u-o*d/n,f(u)+o/n];},
      dir:u=>{const d=df(u),n=Math.hypot(1,d);return [1/n,d/n];},
      lat:(s,y)=>(y-f(s))/Math.hypot(1,df(s)),uOf:(s,y)=>s,len:u=>u,dans:(s,y)=>s>CEINT_S-1&&s<2*SEC-CEINT_S+1});}
  for(const x of plan.axes.travers){const t=x.pente,c=1/Math.hypot(1,t),hw=x.largeur/2;
    // (o > 0 à gauche du sens de marche, comme sur les rues longues)
    A.push({long:false,rang:0,hw,mono:false,trav:x,u0:-CEINT_Y-3.1,u1:CEINT_Y+3.1,s0:x.s0,
      pt:(u,o)=>[x.s0+t*u-o*c,u+o*t*c],dir:()=>[t*c,c],
      lat:(s,y)=>-(s-x.s0-t*y)*c,uOf:(s,y)=>((s-x.s0)*t+y)*c*c,len:u=>u/c,dans:(s,y)=>Math.abs(y)<CEINT_Y+1,dansT:(s,y)=>Math.abs(y)<CEINT_Y+3.12});}   // dansT : trottoirs (tour du coin quand la ceinture s'arrête)
  A.push(axeCeinture(plan));A.push(axeRoute());
  for(const a of A){if(a.route){a.sw=0;a.rh=a.hw;a.med=0;a.bas=null;continue;}
    const bas=vil(a.long?(CT0+CT1)/2:a.s0)>0.5;a.bas=a.long?null:bas;
    // cross-section: sidewalk sw (kerb included), carriageway |o| < rh; the monorail axis has a 3.2 m median under its piers
    // (long streets keep one width through both quarters: only the sidewalk material changes at the boundary)
    // (Ville, ceinture et rue longue centrale : deux voies d'au moins 2,7 m ; ailleurs une seule voie, à sens unique)
    a.sw=a.mono?3.6:a.rang===2?2.1:a.long?(a.hw<=3.6?1.4:a.hw-2.8):bas?Math.min(2.0,Math.max(1.3,0.48*a.hw)):a.hw-Math.min(3.3,Math.max(2.75,0.56*a.hw));
    a.rh=a.hw-a.sw;a.med=a.mono?1.6:0;if(a.trav)a.trav.rh=a.rh;}
  return A;}
// la ceinture, d'un seul tenant (u : abscisse curviligne, sens direct, la ville à gauche)
function axeCeinture(plan){const HS=SEC-CEINT_S-CEINT_R,HY=CEINT_Y-CEINT_R,q=Math.PI/2*CEINT_R,L=[HS,q,2*HY,q,2*HS,q,2*HY,q,HS],B=[0];for(const l of L)B.push(B[B.length-1]+l);
  const P=B[B.length-1],cs=[[1,-1],[1,1],[-1,1],[-1,-1]],DR=[[1,0],[0,1],[-1,0],[0,-1],[1,0]];
  const at=u=>{u=((u%P)+P)%P;let i=0;while(i<8&&u>=B[i+1])i++;const d=u-B[i];
    if(i%2===0){const k=i/2,[dx,dy]=DR[k];const o=k===0?[SEC,-HY-CEINT_R]:[SEC+cs[k-1][0]*HS+(k%2?CEINT_R*cs[k-1][0]:0),cs[k-1][1]*HY+(k%2?0:CEINT_R*cs[k-1][1])];return [o[0]+dx*d,o[1]+dy*d,dx,dy];}
    const k=(i-1)/2,a=-Math.PI/2+k*Math.PI/2+d/CEINT_R;return [SEC+cs[k][0]*HS+Math.cos(a)*CEINT_R,cs[k][1]*HY+Math.sin(a)*CEINT_R,-Math.sin(a),Math.cos(a)];};
  return {long:true,rang:2,ceint:true,hw:CEINT_HW,mono:false,u0:0,u1:P,pt:(u,o)=>{const [s,y,dx,dy]=at(u);return [s-dy*o,y+dx*o];},dir:u=>{const r=at(u);return [r[2],r[3]];},
    lat:(s,y)=>ceintureD(s,y),len:u=>u,
    dans:(s,y)=>!coupeCeint(plan,s,y,x=>x.rh+0.05),dansT:(s,y)=>!coupeCeint(plan,s,y,x=>x.largeur/2+0.8)};}
// la route de campagne (u : abscisse d'anneau, de 2·SEC − CEINT_S à C + CEINT_S)
function axeRoute(){const dy=s=>(routeY(s+1.5)-routeY(s-1.5))/3,U0=2*SEC-CEINT_S,U1=C+CEINT_S;
  const cu=[0];for(let s=U0+2;s<=U1+2;s+=2)cu.push(cu[cu.length-1]+Math.hypot(2,routeY(s)-routeY(s-2)));
  return {long:true,rang:3,route:true,hw:ROUTE_HW,mono:false,u0:U0,u1:U1,pt:(u,o)=>{const d=dy(u),n=Math.hypot(1,d);return [u-o*d/n,routeY(u)+o/n];},dir:u=>{const d=dy(u),n=Math.hypot(1,d);return [1/n,d/n];},
    lat:(s,y)=>(y-routeY(s))/Math.hypot(1,dy(s)),len:u=>{const x=(u-U0)/2,i=Math.max(0,Math.min(cu.length-2,Math.floor(x)));return cu[i]+(cu[i+1]-cu[i])*(x-i);},
    dans:(s,y)=>routeD(s,y)<20};}
// où passe la chaussée : le canal ne coupe plus les rues (tablier, pontsRues) ; restent les parvis des gares et le pied des rayons
const solVoie=(s,y,m=0)=>!inEsplanade(s,y,m)&&towerD(s,y)>30+m;
export const surCanal=(s,y,m=0)=>{const w=wrapS(s);return w>CEINT_S-20&&w<2*SEC-CEINT_S+20&&Math.abs(y-riverY(w))<riverHalf(zoneW(w),w)+m;};
// ground of a street: inside the built area, off the forecourts, spoke feet and canal (m: margin, m)
function solRue(s,y,m=0){const L=lut();if(s<CEINT_S-7||s>2*SEC-CEINT_S+7||L.zc(s)<0.9||Math.abs(y)>CEINT_Y+7)return false;
  if(inEsplanade(s,y,m)||towerD(s,y)<30+m)return false;return Math.abs(y-L.ry(s))>L.rh(s)+1.6+m;}
// intervals of [u0, u1] where ok(u) holds, ends refined by bisection
function intervalles(u0,u1,du,ok){const out=[];let a=null,prev=ok(u0),up=u0;if(prev)a=u0;
  const bis=(x0,x1,v0)=>{for(let k=0;k<12;k++){const m=(x0+x1)/2;if(ok(m)===v0)x0=m;else x1=m;}return (x0+x1)/2;};
  for(let u=u0+du;;u+=du){const uu=Math.min(u,u1),v=ok(uu);if(v!==prev){const x=bis(up,uu,prev);if(v)a=x;else{out.push([a,x]);a=null;}}prev=v;up=uu;if(uu>=u1)break;}
  if(a!==null&&u1-a>0.05)out.push([a,u1]);return out.filter(([x,y])=>y-x>0.3);}
// one end of an interval found on a line parallel to the axis, moved to where that line crosses the same boundary
function affiner(u,du,ok,entree){const a=u-du,b=u+du;if(ok(a)===ok(b))return u;let x0=a,x1=b;const v0=ok(a);
  for(let k=0;k<14;k++){const m=(x0+x1)/2;if(ok(m)===v0)x0=m;else x1=m;}return (x0+x1)/2;}

class GeoRue{constructor(){this.p=[];this.n=[];this.uv=[];this.c=[];}
  // quad a b c d (station coordinates), uv per corner, colour, normal turned towards `vers`
  quad(a,b,c,d,ta,tb,tc,td,col,vers){const ux=b[0]-a[0],uy=b[1]-a[1],uz=b[2]-a[2],vx=d[0]-a[0],vy=d[1]-a[1],vz=d[2]-a[2];
    let nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;const l=Math.hypot(nx,ny,nz);if(l<1e-9)return;nx/=l;ny/=l;nz/=l;
    let P=[a,b,c,d],U=[ta,tb,tc,td];if(nx*vers[0]+ny*vers[1]+nz*vers[2]<0){P=[a,d,c,b];U=[ta,td,tc,tb];nx=-nx;ny=-ny;nz=-nz;}
    for(const k of[0,1,2,0,2,3]){this.p.push(...P[k]);this.n.push(nx,ny,nz);this.uv.push(...U[k]);this.c.push(col,col,col);}}
  geometrie(){const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(this.p,3));g.setAttribute('normal',new THREE.Float32BufferAttribute(this.n,3));
    g.setAttribute('uv',new THREE.Float32BufferAttribute(this.uv,2));g.setAttribute('color',new THREE.Float32BufferAttribute(this.c,3));g.computeBoundingSphere();return g;}}
const P3a=(s,y,h)=>{const f=s/FLOOR;return [Math.cos(f)*(FLOOR-h),y,Math.sin(f)*(FLOOR-h)];};
const UPa=s=>{const f=s/FLOOR;return [-Math.cos(f),0,-Math.sin(f)];};

// the streets of the plan: geometry by stretch of RUE.PAS m and material, and the furniture slots along the sidewalks
export function planRues(plan){
  const A=axesRues(plan),R=rng(4471),geo=new Map(),{HK,HR,BORD}=RUE,DU=3;
  const G=(s,mat)=>{const k=Math.floor(wrapS(s)/RUE.PAS)+'|'+mat;let g=geo.get(k);if(!g)geo.set(k,g=new GeoRue());return g;};
  // other streets' carriageways (and the long streets' sidewalks, which keep the corners)
  const surChaussee=(a,s,y,m=0)=>A.some(b=>b!==a&&b.dans(s,y)&&Math.abs(b.lat(s,y))<b.rh+BORD+m);
  const surTrottoirLong=(a,s,y)=>A.some(b=>!b.route&&b.rang>a.rang&&b.dans(s,y)&&Math.abs(b.lat(s,y))<b.hw+0.8);
  const basAt=s=>vil(s)>0.5;
  // a band of the cross-section [oA, oB] at heights hA, hB, cut where ok fails (ends refined on each edge)
  function bande(a,oA,oB,hA,hB,mat,col,ok,vers,uvMode,embouts){
    const mid=(oA+oB)/2,runs=intervalles(a.u0,a.u1,DU,u=>{const [s,y]=a.pt(u,mid);return ok(s,y);});
    for(const [ua,ub] of runs){
      const okE=o=>u=>{const [s,y]=a.pt(u,o);return ok(s,y);};
      const eA=[affiner(ua,1.5,okE(oA)),affiner(ub,1.5,okE(oA))],eB=[affiner(ua,1.5,okE(oB)),affiner(ub,1.5,okE(oB))];
      const n=Math.max(1,Math.ceil(Math.max(eA[1]-eA[0],eB[1]-eB[0])/DU));
      let prev=null;
      for(let k=0;k<=n;k++){const t=k/n,uA=eA[0]+(eA[1]-eA[0])*t,uB=eB[0]+(eB[1]-eB[0])*t,[sA,yA]=a.pt(uA,oA),[sB,yB]=a.pt(uB,oB);
        // uv in metres: world (s, y) on the carriageways, (along, across + height) on kerbs and sidewalks (faces included)
        const pA=P3a(sA,yA,hA),pB=P3a(sB,yB,hB),tA=uvMode==='monde'?[sA,yA]:[a.len(uA),oA+hA*Math.sign(oA||1)],tB=uvMode==='monde'?[sB,yB]:[a.len(uB),oB+hB*Math.sign(oB||1)],cur={pA,pB,tA,tB,s:sA};
        if(prev)G(prev.s,mat).quad(prev.pA,cur.pA,cur.pB,prev.pB,prev.tA,cur.tA,cur.tB,prev.tB,col,vers==='haut'?UPa(sA):vers(uA,sA,yA));
        prev=cur;}
      // vertical end faces of a raised band (kerb and sidewalk ends at a junction)
      if(embouts)for(const [uA,uB,sg] of[[eA[0],eB[0],-1],[eA[1],eB[1],1]]){const [sA,yA]=a.pt(uA,oA),[sB,yB]=a.pt(uB,oB),d=a.dir(uA),T=[-Math.sin(sA/FLOOR)*d[0]*sg,d[1]*sg,Math.cos(sA/FLOOR)*d[0]*sg];
        G(sA,mat).quad(P3a(sA,yA,HR*0.5),P3a(sB,yB,HR*0.5),P3a(sB,yB,hB),P3a(sA,yA,hA),[a.len(uA),0],[a.len(uB),0],[a.len(uB),hB],[a.len(uA),hA],col*0.85,T);}}
    return runs;}
  const lateral=(a,sg)=>(u,s,y)=>{const d=a.dir(u),f=s/FLOOR;const ls=-d[1]*sg,ly=d[0]*sg;return [-Math.sin(f)*ls,ly,Math.cos(f)*ls];};   // horizontal, towards +o·sg
  const slots=[];
  for(const a of A){if(a.route){routeCampagne(a);continue;}
    const okR=(s,y)=>a.dans(s,y)&&solVoie(s,y,0.5);
    const okM=(s,y)=>okR(s,y)&&!surChaussee(a,s,y);   // terre-plein : ouvert aux carrefours
    // carriageway (world uv: overlapping carriageways at a junction draw the same texels)
    const roads=[];
    if(a.mono){for(const sg of[-1,1]){const o0=sg*a.med,o1=sg*a.rh;roads.push(...bande(a,Math.min(o0,o1),Math.max(o0,o1),HR,HR,'asphalte',1,okR,'haut','monde',false));}}
    else roads.push(...bande(a,-a.rh-0.05,a.rh+0.05,HR,HR,'asphalte',1,okR,'haut','monde',false));
    // kerbs and sidewalks on both sides (the sidewalk material follows the quarter of the stretch)
    for(const sg of[-1,1]){
      const okS=a.dansT&&!(a.ceint&&sg>0)?a.dansT:a.dans;
      const okT=(s,y)=>okS(s,y)&&solVoie(s,y,0.5)&&!surChaussee(a,s,y)&&!surTrottoirLong(a,s,y);
      for(const bas of[false,true]){if(!a.long&&a.bas!==bas)continue;
        const okQ=a.long?(s,y)=>okT(s,y)&&basAt(s)===bas:okT,mat=bas?'carreaux':'dalles',o=k=>sg*k,lo=(x,y)=>[Math.min(x,y),Math.max(x,y)];
        const sw=a.sw,rh=a.rh;
        let [p,q]=lo(o(rh),o(rh+BORD));bande(a,p,q,HK,HK,'dalles',bas?0.5:0.62,okQ,'haut','axe',true);              // kerb top (granite, darker)
        bande(a,o(rh),o(rh),HR,HK,'dalles',bas?0.42:0.55,okQ,lateral(a,-sg),'axe',false);                        // kerb face
        [p,q]=lo(o(rh+BORD),o(a.hw+0.8));const runs=bande(a,p,q,HK,HK,mat,1,okQ,'haut','axe',true);             // sidewalk
        bande(a,o(a.hw+0.8),o(a.hw+1.25),HK,0,mat,0.8,(s,y)=>okQ(s,y)&&!surCanal(s,y,0.5),lateral(a,sg),'axe',false);                         // bevel
        for(const [u0,u1] of runs)slots.push({a,sg,u0,u1,bas,rh,sw});}
      if(a.mono){const [p,q]=[Math.min(o2(sg,a.med-BORD),o2(sg,a.med)),Math.max(o2(sg,a.med-BORD),o2(sg,a.med))];
        bande(a,p,q,HK,HK,'dalles',0.62,okM,'haut','axe',true);bande(a,sg*a.med,sg*a.med,HR,HK,'dalles',0.55,okM,lateral(a,sg),'axe',false);}}
    if(a.mono){bande(a,-a.med+BORD,a.med-BORD,HK,HK,'dalles',0.9,okM,'haut','axe',true);slots.push({a,sg:0,mediane:true,runs:intervalles(a.u0,a.u1,DU,u=>okM(...a.pt(u,0)))});}
    // markings: dashed lanes (two-way carriageways of 5.6 m and more), patches and sealed cracks in the Bas-Quartiers
    const marque=(u0,u1,o0,o1,col,lift=0.018)=>{const [s0,y0]=a.pt(u0,o0),[s1,y1]=a.pt(u1,o0),[s2,y2]=a.pt(u1,o1),[s3,y3]=a.pt(u0,o1);
      G(s0,'asphalte').quad(P3a(s0,y0,HR+lift),P3a(s1,y1,HR+lift),P3a(s2,y2,HR+lift),P3a(s3,y3,HR+lift),[s0,y0],[s1,y1],[s2,y2],[s3,y3],col,UPa(s0));};
    const libre=(u,o)=>{const [s,y]=a.pt(u,o);return okR(s,y)&&!surChaussee(a,s,y,1.5);};
    for(const [u0,u1] of roads){
      const lignes=a.mono?[-(a.med+(a.rh-a.med)/2),a.med+(a.rh-a.med)/2]:a.rh>=2.8?[0]:[];
      for(const oc of lignes)for(let u=u0+2;u+3<u1;u+=a.long?9:8){const bas=basAt(a.pt(u,0)[0]);if(libre(u,oc)&&libre(u+3,oc))marque(u,u+3,oc-0.06,oc+0.06,bas?2.6:4.2);}
      if(a.mono)for(const sg of[-1,1])for(let u=u0+1;u+6<u1;u+=6){const oc=sg*(a.rh-0.35);if(libre(u,oc)&&libre(u+6,oc))marque(u,u+6,oc-0.06,oc+0.06,3.8);}
      for(let u=u0+1;u<u1-4;u+=5){const [s]=a.pt(u,0),bas=basAt(s);if(R()>(bas?0.45:0.08))continue;
        const L=0.6+R()*(bas?3:1.5),W=0.5+R()*Math.min(2,a.rh),o=(R()*2-1)*Math.max(0,a.rh-W/2-0.3);
        if(!libre(u,o)||!libre(u+L,o))continue;marque(u,u+L,o-W/2,o+W/2,R()<0.5?0.72:1.22,0.008);
        if(bas&&R()<0.35){let uu=u+L+1,oo=(R()*2-1)*a.rh*0.7;for(let k=0;k<4+R()*5&&libre(uu+1.5,oo);k++){const o2=Math.max(-a.rh+0.2,Math.min(a.rh-0.2,oo+(R()-0.5)*0.5));marque(uu,uu+1.5,Math.min(oo,o2)-0.03,Math.max(oo,o2)+0.03,0.5,0.006);uu+=1.5;oo=o2;}}}}
  }
  function o2(sg,k){return sg*k;}
  // route de campagne : enrobé posé sur le terrain aplani, lignes de rive et axe en pointillés
  function routeCampagne(a){const DS=4,hR=(s,y)=>Math.max(0,heightAt(s,y))+HR;
    const pose=(u0,u1,o0,o1,col,lift)=>{const q=[[u0,o0],[u1,o0],[u1,o1],[u0,o1]].map(([u,o])=>a.pt(u,o));
      G(q[0][0],'asphalte').quad(...q.map(p=>P3a(p[0],p[1],hR(p[0],p[1])+lift)),...q.map(p=>[p[0],p[1]]),col,UPa(q[0][0]));};
    const n=Math.round((a.u1-a.u0)/DS),d=(a.u1-a.u0)/n;
    for(let k=0;k<n;k++){const u=a.u0+k*d;pose(u,u+d,-a.hw,0,1,0);pose(u,u+d,0,a.hw,1,0);
      if(k>1&&k<n-2)for(const sg of[-1,1])pose(u,u+d,sg*(a.hw-0.28)-0.05,sg*(a.hw-0.28)+0.05,3.4,0.018);
      if(k>1&&k<n-3&&k%3===0)pose(u,u+3,-0.055,0.055,3.6,0.018);}}
  // tabliers au-dessus du canal : rives et sous-face, sous la chaussée et les trottoirs, qui passent sans interruption
  const ponts=[];
  for(const a of A){if(a.route)continue;const E=a.hw+0.8,EP=-0.5,okP=(s,y)=>a.dans(s,y)&&solVoie(s,y,0.5)&&surCanal(s,y,0.7);
    const autre=(s,y)=>A.some(b=>b!==a&&!b.route&&b.dans(s,y)&&Math.abs(b.lat(s,y))<b.hw+0.8);
    for(const sg of[-1,1]){const okF=(s,y)=>okP(s,y)&&!autre(s,y);
      for(const [u0,u1] of bande(a,sg*E,sg*E,EP,HK,'dalles',0.7,okF,lateral(a,sg),'axe',false))ponts.push({a,sg,u0,u1,o:E-0.18});}
    const nb=Math.max(2,Math.ceil(2*E/4));for(let k=0;k<nb;k++)bande(a,-E+2*E*k/nb,-E+2*E*(k+1)/nb,EP,EP,'dalles',0.45,okP,(u,s)=>UPa(s).map(v=>-v),'monde',false);}
  // parvis des gares : l'avenue continue de plain-pied entre les poteaux, en pavés de granit sombre
  const parvis=[];
  {const a=A.find(x=>x.mono),okPv=(s,y)=>inEsplanade(s,y,0.5);
    for(const [u0,u1] of intervalles(a.u0,a.u1,2,u=>okPv(...a.pt(u,0)))){parvis.push([u0,u1]);
      bande({...a,u0,u1},-4.2,4.2,0.085,0.085,'dalles',0.42,(s)=>s>=u0-0.01&&s<=u1+0.01,'haut','axe',false);
      for(const sg of[-1,1])bande({...a,u0,u1},sg*4.3-0.1,sg*4.3+0.1,0.09,0.09,'dalles',0.95,(s)=>s>=u0-0.01&&s<=u1+0.01,'haut','axe',false);}}
  // zebra crossings on each carriageway, just outside the other street's sidewalk, at every junction (passages : for passants.js)
  const passages=[];
  for(const a of A)for(const b of A){if(a===b||a.route||b.route||a.rang===b.rang)continue;
    const g=u=>{const [s,y]=a.pt(u,0);return b.dans(s,y)?b.lat(s,y):NaN;};
    const croix=[];for(let u=a.u0;u<a.u1-DU;u+=DU){const g0=g(u),g1=g(u+DU);if(g0*g1<=0){let x0=u,x1=u+DU;for(let k=0;k<20;k++){const m=(x0+x1)/2;if(g(m)*g0>0)x0=m;else x1=m;}croix.push((x0+x1)/2);}}
    // une rue qui débouche sur l'autre (ceinture, bouts) la touche à son extrémité sans changer de côté
    if(b.rang>a.rang)for(const u of[a.u0,a.u1])if(Math.abs(g(u))<1.5&&!croix.some(c=>Math.abs(c-u)<4))croix.push(u);
    for(const uc of croix)for(const sg of[-1,1]){if(uc+sg*6<a.u0||uc+sg*6>a.u1)continue;let x0=uc,x1=uc+sg*40;const D=b.hw+0.8+1.8;
      for(let k=0;k<24;k++){const m=(x0+x1)/2;if(Math.abs(g(m))<D)x0=m;else x1=m;}const u=(x0+x1)/2;
      const [s,y]=a.pt(u,0);if(!a.dans(s,y)||!solVoie(s,y,1)||A.some(c=>c!==a&&c!==b&&!c.route&&c.dans(s,y)&&Math.abs(c.lat(s,y))<c.hw+3))continue;
      passages.push({a,u});const bas=basAt(s),col=bas?2.4:4.0,ro=a.mono?a.rh:a.rh;
      for(let o=-ro+0.4;o+0.5<=ro-0.3;o+=1.0){if(a.mono&&Math.abs(o)<a.med+0.3)continue;
        const [sA,yA]=a.pt(u-1.5,o),[sB,yB]=a.pt(u+1.5,o),[sC,yC]=a.pt(u+1.5,o+0.5),[sD,yD]=a.pt(u-1.5,o+0.5);
        G(sA,'asphalte').quad(P3a(sA,yA,HR+0.018),P3a(sB,yB,HR+0.018),P3a(sC,yC,HR+0.018),P3a(sD,yD,HR+0.018),[sA,yA],[sB,yB],[sC,yC],[sD,yD],col,UPa(sA));}}}
  return {A,geo,slots,ponts,parvis,passages};}

// street meshes: one per stretch of RUE.PAS m and material, added once the street textures are known to be there
function rues({root,RU,T,addFill}){
  const base='modeles/ville/rue/',tex=(n,srgb,P)=>{const t=T(base+n+'.webp',srgb);t.repeat.set(1/P,1/P);return t;};
  const mk=(n,P,o)=>cleUnique(addFill(new THREE.MeshStandardMaterial(Object.assign({map:tex(n+'_c',true,P),normalMap:tex(n+'_n',false,P),vertexColors:true,metalness:0},o))),'rue-'+n);
  const mats={asphalte:mk('asphalte',4,{roughness:0.86,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-4}),
    dalles:mk('dalles',2.4,{roughness:0.62}),carreaux:mk('carreaux',1.2,{roughness:0.55})};
  const grp=new THREE.Group();grp.name='ville-rues';let tris=0;
  for(const [k,g] of RU.geo){const mat=k.split('|')[1],m=new THREE.Mesh(g.geometrie(),mats[mat]);m.name='rue:'+k;m.receiveShadow=true;m.castShadow=false;
    m.userData.noAO=false;tris+=g.p.length/9;grp.add(m);}
  grp.userData.stats={maillages:grp.children.length,tris};
  // without the street textures (the files of this lot missing), the ground stays as it was
  fetch(base+'rue.json',{method:'HEAD'}).then(r=>{if(r.ok)root.add(grp);else console.warn('Ville : textures des rues absentes');}).catch(()=>{});
  return grp;}

// furniture along the sidewalks (own random numbers): lamps go to lampPts, the rest to the returned list
// {nom, s, y, h, rot, c}; trees in pits and planter shrubs go to flora at once; obstacles for the walker
const TEINTES_SCOOTER=[[0.62,0.1,0.08],[0.95,0.95,0.93],[0.12,0.12,0.13],[0.18,0.3,0.55],[0.7,0.72,0.74],[0.45,0.68,0.58],[0.85,0.66,0.18],[0.95,0.6,0.62]];
const TEINTES_ETAL=[[0.75,0.14,0.1],[0.2,0.35,0.62],[0.22,0.48,0.3],[0.92,0.55,0.12],[0.85,0.82,0.72],[0.55,0.22,0.42]];
function mobilierRues({RU,plan,flora,free,addCirc:addCirc0,lampPts,jardinieres}){
  // obstacles kept in MOB.obs: they go (h = −1000) if the furniture cannot be drawn after all (kit unavailable)
  const obs=[],addCirc=(...a)=>{const o=addCirc0(...a);obs.push(o);return o;};
  const R=rng(7319),{HK,BORD}=RUE,MOB=[],occ=hashGrid(6),pris=[],blanc=new THREE.Color(1,1,1);
  const libre=(s,y,r)=>!occ.each(s-r-2,s+r+2,y-r-2,y+r+2,i=>Math.hypot(pris[i][0]-s,pris[i][1]-y)<pris[i][2]+r);
  const prendre=(s,y,r)=>{pris.push([s,y,r]);occ.add(pris.length-1,s-r,s+r,y-r,y+r);};
  const col=t=>new THREE.Color(t[0],t[1],t[2]);
  let abri=0;
  for(const sl of RU.slots){const a=sl.a;
    if(sl.mediane){for(const [u0,u1] of sl.runs)for(let u=u0+8;u<u1-8;u+=32){const [s,y]=a.pt(u,0);
        if(PILES.some(p=>Math.abs(p-s)<5)||!solRue(s,y,1)||!free(s,y,0.6))continue;const d=a.dir(u);
        lampPts.push([s,y,Math.atan2(d[1],d[0]),'lampadaire_double',HK]);prendre(s,y,0.8);}
      continue;}
    const sg=sl.sg,kin=a.rh+BORD,larg=a.hw+0.8-kin,bas=sl.bas,ph=(sg>0?0.5:0);
    const P=(u,k)=>a.pt(u,sg*k),rotU=u=>{const d=a.dir(u);return Math.atan2(d[1],d[0])+(sg<0?Math.PI:0);};
    const ok=(u,k,r,m=0.3)=>{if(u<sl.u0+r||u>sl.u1-r)return false;const [s,y]=P(u,k);return solRue(s,y,m)&&free(s,y,r)&&libre(s,y,r);};
    // lamps: both sides in the Ville (staggered), one side at a time in the Bas-Quartiers; not on the monorail sidewalks
    if(!a.mono){const pas=bas?22:26;
      for(let u=Math.ceil((sl.u0+4)/pas-ph)*pas+ph*pas;u<sl.u1-3;u+=pas){if(bas&&(Math.round(u/pas)%2===0)!==(sg>0))continue;
        const k=kin+0.45;if(!ok(u,k,0.5))continue;const [s,y]=P(u,k);lampPts.push([s,y,rotU(u),bas?'lampadaire_bas':'lampadaire',HK]);prendre(s,y,0.7);}}
    // bollards at both ends of a sidewalk run (corners of the junctions)
    if(sl.u1-sl.u0>14&&(!bas||R()<0.4))for(const [e,dd] of[[sl.u0,1],[sl.u1,-1]])for(let j=0;j<3;j++){const u=e+dd*(0.9+j*1.5),k=kin+0.3;
      if(!ok(u,k,0.15,0.2))continue;const [s,y]=P(u,k);MOB.push({nom:'borne',s,y,h:HK,rot:rotU(u),c:blanc});addCirc(s,y,0.1,HK+0.9);prendre(s,y,0.25);}
    if(!bas){
      // bus shelters on the broad sidewalks, about every 260 m
      if(larg>=3.6)for(let u=sl.u0+20;u<sl.u1-20;u+=10){abri-=10;if(abri>0)continue;const k=kin+1.05;
        if(![-2,0,2].every(du=>ok(u+du,k,1.0)))continue;const [s,y]=P(u,k);MOB.push({nom:'abribus',s,y,h:HK,rot:rotU(u),c:blanc});
        for(const du of[-1.8,0,1.8]){const [s2,y2]=P(u+du,k+0.8);addCirc(s2,y2,0.3,HK+2.7);}for(const du of[-2.2,-1,0,1,2.2])prendre(...P(u+du,k),1.2);abri=260;u+=30;}
      // street trees in cast-iron pits, between the lamps
      if(larg>=2.2)for(let u=Math.ceil((sl.u0+6)/13)*13+6.5;u<sl.u1-4;u+=13){const k=kin+Math.min(0.95,larg/2-0.1);if(!ok(u,k,1.0))continue;
        const [s,y]=P(u,k),rt=rotU(u);MOB.push({nom:'fosse',s,y,h:HK,rot:rt,c:blanc});flora.add(R()<0.75?'maple':'birch',s,y,0.7+R()*0.2,0.9+R()*0.2,R()*6.28,HK-0.04);prendre(s,y,1.1);}
      // benches facing the street, planters with shrubs on the broad sidewalks
      for(let u=sl.u0+18+R()*20;u<sl.u1-6;u+=34+R()*30){const k=kin+0.5;if(!ok(u,k,1.2))continue;const [s,y]=P(u,k);
        MOB.push({nom:'banc',s,y,h:HK,rot:rotU(u),c:blanc});for(const du of[-0.7,0.7])addCirc(...P(u+du,k),0.35,HK+0.5);prendre(s,y,1.3);}
      if(jardinieres&&larg>=3.0)for(let u=sl.u0+30+R()*30;u<sl.u1-6;u+=45+R()*40){const k=kin+0.75;if(!ok(u,k,1.4))continue;const [s,y]=P(u,k),rt=rotU(u);
        MOB.push({nom:'jardiniere',s,y,h:HK,rot:rt,c:blanc});for(const du of[-0.75,0,0.75]){const [s2,y2]=P(u+du,k);flora.add('shrub',s2,y2,0.42+R()*0.18,0.9+R()*0.2,R()*6.28,HK+0.47);}
        for(const du of[-0.8,0.8])addCirc(...P(u+du,k),0.55,HK+0.6);prendre(s,y,1.5);}}
    else{
      // rows of parked scooters, nose to the kerb, and street stalls against the facades
      for(let u=sl.u0+2+R()*4;u<sl.u1-2;){if(R()>0.3){u+=3+R()*4;continue;}const n=3+Math.floor(R()*6),k=kin+0.85;
        for(let j=0;j<n&&u<sl.u1-1.5;j++,u+=0.7+R()*0.15){if(!ok(u,k,0.4))continue;const [s,y]=P(u,k),d=a.dir(u),r0=Math.atan2(d[1],d[0]);
          MOB.push({nom:'scooter',s,y,h:HK,rot:r0-sg*Math.PI/2+sg*(0.3+R()*0.15),c:col(TEINTES_SCOOTER[Math.floor(R()*TEINTES_SCOOTER.length)])});addCirc(s,y,0.4,HK+1.1);prendre(s,y,0.38);}
        u+=2+R()*6;}
      if(larg>=1.9)for(let u=sl.u0+6+R()*8;u<sl.u1-3;u+=7+R()*12){if(R()>0.22)continue;const k=a.hw+0.8-0.62;if(k-1.1<kin||!ok(u,k,1.1))continue;
        const [s,y]=P(u,k);MOB.push({nom:'etal',s,y,h:HK,rot:rotU(u),c:col(TEINTES_ETAL[Math.floor(R()*TEINTES_ETAL.length)])});addCirc(s,y,0.75,HK+1.0);prendre(s,y,1.2);}}
  }
  // une rue arrêtée par le parvis d'une gare finit sur une rangée de bornes, d'un trottoir à l'autre
  for(const a of RU.A){if(a.long||a.route)continue;let p=solVoie(...a.pt(a.u0,0),0.5);for(let u=a.u0+0.5;u<a.u1;u+=0.5){const v=solVoie(...a.pt(u,0),0.5);if(v===p)continue;p=v;const [s0,y0]=a.pt(u,0);
      if(!inEsplanade(s0,y0,2))continue;for(let o=-a.rh+0.3;o<=a.rh-0.25;o+=1.35){const [s,y]=a.pt(u+(v?0.9:-0.9),o),d=a.dir(u);MOB.push({nom:'borne',s,y,h:RUE.HR,rot:Math.atan2(d[1],d[0]),c:blanc});addCirc(s,y,0.1,RUE.HR+0.9);}}}
  MOB.obs=obs;return MOB;}

// the two ends of the city: groves that thicken towards the countryside (trees on the park ground of the end belt and of
// the blend band, which the city's own tree loop leaves bare), shrubs along the alleys
// rayons : fût habillé de travées de 14 m aux six rayons ; places meublées au pied des deux rayons de la ville. Tout est
// posé en polaire autour du rayon (φ depuis +s) ; les axes ±y (entrées du hall) et les voies (à plus de 30 m) restent libres.
function placesRayons({flora,addCirc,MOB}){
  const R=rng(0x2a7e),D=Math.PI/180,blanc=new THREE.Color(1,1,1),H=FLOOR-(2300-TUBE)-7,n=Math.round((H-6)/14);
  const obst=(s,y,r,h)=>{(MOB.obs||(MOB.obs=[])).push(addCirc(s,y,r,h));};
  for(let k=0;k<6;k++)for(let i=0;i<n;i++)MOB.push({nom:'tour_fut',s:spokeS(k),y:0,h:7+(H-6)*i/n,rot:0,ly:(H-6)/n/14,c:blanc});
  for(let k=0;k<2;k++){const s0=spokeS(k),pt=(r,p)=>[s0+r*Math.cos(p*D),r*Math.sin(p*D)],
      pose=(nom,r,p,c=blanc,sieges)=>{const [s,y]=pt(r,p);MOB.push({nom,s,y,h:0,rot:(p-90)*D,c,sieges});return [s,y];};
    for(let i=0;i<24;i++)pose('place_dalle',20.5,i*15);
    for(const q of[45,135,225,315])for(const e of[-17,17]){const p=q+e;
      pose('place_bac',22,p,blanc,[-10,-5.5,-2,3,7,11].map(t=>[20.4*Math.sin(t*D),20.4*Math.cos(t*D)-22,-t*D]));
      for(let t=-14;t<=14;t+=3.5)obst(...pt(22,p+t),1.35,0.66);
      for(const t of[-8.5,8.5]){const [s,y]=pt(22.1,p+t+(R()-0.5)*2);flora.add(k?(R()<0.5?'olive':'maple'):(R()<0.6?'maple':'birch'),s,y,0.6+R()*0.18,0.9+R()*0.2,R()*6.28,0.42);}
      for(let t=-13;t<=13;t+=2.6){const [s,y]=pt(22.05+(R()-0.5)*1.4,p+t);flora.add(R()<0.45?'shrub':R()<0.5?'lavender':'flowers',s,y,0.45+R()*0.25,0.9+R()*0.2,R()*6.28,0.42);}}
    for(let i=0;i<8;i++){const [s,y]=pose('place_mat',26.8,22.5+45*i);obst(s,y,0.35,9);}
    // terrasses de part et d'autre ; un seul kiosque : l'axe −s est celui de l'arrivée des visiteurs (menu, s − 38 m)
    for(const p of[0,180]){if(!p)pose('place_kiosque',25.5,p);if(!p)for(const x of[-1.7,0,1.7])obst(...pt(Math.hypot(25.5,x),p+Math.atan2(x,25.5)/D),1.55,3);
      for(const [r,a] of(p?[[18.2,-11],[17.8,11],[18.6,21],[18.4,-21]]:[[18.2,-5],[17.6,7],[18.6,18],[18.4,-17]])){const [s,y]=pose('place_table',r,p+a,new THREE.Color(...(k?[[0.62,0.16,0.1],[0.7,0.45,0.12]]:[[0.75,0.72,0.64],[0.12,0.3,0.36]])[R()<0.5?0:1]),
          [0,1,2,3].map(j=>{const u=j*Math.PI/2+0.5;return [0.8*Math.cos(u),0.8*Math.sin(u),u+1.5*Math.PI];}));obst(s,y,1.05,2.6);}}
    const [s,y]=pose('place_maquette',24.5,180,new THREE.Color(0.75,0.42,0.08));obst(s,y,1.55,1.6);}
}

function lisiereArbres({plan,flora,free}){
  const R=rng(5521),G=7;let n=0;
  for(const [a,b] of[[-90,320],[CT1-320,2*SEC+90]])for(let s0=a;s0<b;s0+=G)for(let y0=-YM-6;y0<YM+6;y0+=G){
    const s=s0+R()*G,y=y0+R()*G,ws=wrapS(s),d=cityEndD(ws),z=zoneW(ws),u=R(),sc=R(),ti=R(),k=R(),ro=R()*6.28;
    if(z.c<0.25)continue;const dens=0.05+0.55*(1-sm(-30,260,d));if(u>dens)continue;
    if(parcSol(ws,y)<0.7||allee(ws,y)>0.2||Math.abs(y-riverY(ws))<riverHalf(z,ws)+5||towerD(ws,y)<24||inEsplanade(ws,y,4))continue;
    if(plan.streetD(ws,y)<3||!free(ws,y,2.6))continue;
    const sp=k<0.34?'oak':k<0.6?'maple':k<0.78?'birch':k<0.92?'conifer':'cypress';
    flora.add(sp,ws,y,(d<120?0.75:0.6)+sc*0.4,0.88+ti*0.22,ro);n++;
    if(R()<0.25)flora.add('shrub',ws+(R()-0.5)*4,y+(R()-0.5)*4,0.6+R()*0.6,0.9+R()*0.2);}
  return n;}

// street furniture from the Blender pieces (blender/ville_rue.py): near versions one BatchedMesh per material and stretch
// of PAS m (small pieces drawn within R_DETAIL), far versions (lamp heads, shelters) one per material and km
function batcherRue(geos,poses,nom){const parMat=new Map(),out=[],blanc=new THREE.Color(1,1,1);
  for(const [n,L] of poses){const g=geos.get(n);if(!g)continue;for(const part of g){if(!parMat.has(part.materiau))parMat.set(part.materiau,[]);parMat.get(part.materiau).push({part,L});}}
  for(const [mat,liste] of parMat){let nv=0,ni=0,nI=0;for(const {part,L} of liste){nv+=part.geometrie.attributes.position.count;ni+=part.geometrie.index?part.geometrie.index.count:0;nI+=L.length;}
    const bm=new THREE.BatchedMesh(nI,nv,Math.max(ni,1),mat);bm.name=mat.name+':'+nom;bm.sortObjects=false;const teint=/carrosserie|bache/.test(mat.name);
    for(const {part,L} of liste){const gid=bm.addGeometry(part.geometrie);for(const x of L){const id=bm.addInstance(gid);bm.setMatrixAt(id,x.m);bm.setColorAt(id,teint?x.c:blanc);}}
    bm.computeBoundingBox();bm.computeBoundingSphere();const k=mat.userData.kit||{};bm.castShadow=!k.sansOmbre&&!k.neon&&!mat.transparent;bm.receiveShadow=true;out.push(bm);}
  return out;}
async function poserMobilier({root,kit,mtx,MOB,lampPts,cachees,register,remplaces}){
  const geos=await chargerPieces(kit,new URL('./modeles/ville/rue/rue.glb',import.meta.url).href);
  const L=MOB.slice();
  lampPts.forEach((p,i)=>{if(cachees.has(i))return;let rot=p[2];
    if(rot===undefined)rot=(p[1]-riverY(p[0])>=0)?0:Math.PI;   // canal lamps: the arm over the water
    L.push({nom:p[3]||(vil(p[0])>0.5?'lampadaire_bas':'lampadaire'),s:p[0],y:p[1],h:p[4]||0,rot,c:new THREE.Color(1,1,1)});});
  const chunks=new Map();
  for(const x of L){if(x.nom==='scooter'||!geos.has(x.nom))continue;   // les scooters garés : vehicules.js
    const ch=Math.floor(wrapS(x.s)/PAS),m=mtx(x.s,x.y,x.h,x.lx||1,x.ly||1,1,x.rot).clone();let C=chunks.get(ch);
    if(!C)chunks.set(ch,C={proche:new Map(),loin:new Map()});(C.proche.get(x.nom)||C.proche.set(x.nom,[]).get(x.nom)).push({m,c:x.c});
    const nl=x.nom+'_loin';if(geos.has(nl))(C.loin.get(nl)||C.loin.set(nl,[]).get(nl)).push({m,c:x.c});}
  let appels=0,tris=0;const proxies=new Map(),parMat=new Map(),grp=new THREE.Group();grp.name='ville-mobilier';root.add(grp);
  for(const [ch,C] of chunks)for(const [n,Lp] of C.loin)for(const part of geos.get(n)){const key=part.materiau.uuid+':'+Math.floor(ch*PAS/PAS_LOIN);
    if(!parMat.has(key))parMat.set(key,[]);parMat.get(key).push({part,L:Lp,ch});}
  for(const liste of parMat.values()){const mat=liste[0].part.materiau;let nv=0,ni=0,nI=0;const seen=new Map();let c0=1e9,c1=-1e9;
    for(const {part,L:Lp} of liste){if(!seen.has(part)){seen.set(part,-1);nv+=part.geometrie.attributes.position.count;ni+=part.geometrie.index?part.geometrie.index.count:0;}nI+=Lp.length;}
    const bm=new THREE.BatchedMesh(nI,nv,Math.max(ni,1),mat);bm.name=mat.name+':rue:loin';bm.sortObjects=false;bm.perObjectFrustumCulled=false;
    for(const {part,L:Lp,ch} of liste){let gid=seen.get(part);if(gid<0){gid=bm.addGeometry(part.geometrie);seen.set(part,gid);}const ids=[];c0=Math.min(c0,ch);c1=Math.max(c1,ch);
      for(const x of Lp){const id=bm.addInstance(gid);bm.setMatrixAt(id,x.m);bm.setColorAt(id,x.c);ids.push(id);}
      let pr=proxies.get(ch);if(!pr){let vis=true;const P=[];pr={P,get visible(){return vis;},set visible(v){if(v===vis)return;vis=v;for(const [m,I] of P)for(const i of I)m.setVisibleAt(i,v);}};proxies.set(ch,pr);}
      pr.P.push([bm,ids]);}
    bm.computeBoundingBox();bm.computeBoundingSphere();bm.castShadow=false;bm.receiveShadow=false;grp.add(bm);suiviLoin(bm,c0*PAS-60,(c1+1)*PAS+60);appels++;}
  for(const [ch,C] of chunks){const proche=batcherRue(geos,C.proche,'rue:proche:'+ch);
    for(const m of proche){m.visible=false;m.perObjectFrustumCulled=false;grp.add(m);}appels+=proche.length;
    for(const [n,Lp] of C.proche)tris+=geos.get(n).reduce((a,p)=>a+p.tris,0)*Lp.length;
    if(register)register((ch+0.5)*PAS,PAS/2,R_PASS,proche,proxies.has(ch)?[proxies.get(ch)]:[]);else for(const m of proche)m.visible=true;
    suiviProche(proche,(ch+0.5)*PAS,PAS/2);suiviPetits(proche);}
  // the Blender lamps replace the stand-ins
  if(geos.has('lampadaire'))for(const m of remplaces)m.visible=false;
  const out={pieces:L.length,appels,tris};console.info('Ville : mobilier urbain',out);return out;}

// ---------- facade shader with interior mapping ----------
const ROOM=`
float bh(vec2 p){return fract(sin(dot(p,vec2(41.3,289.1)))*13758.5453);}
float bvn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(bh(i),bh(i+vec2(1.0,0.0)),f.x),mix(bh(i+vec2(0.0,1.0)),bh(i+vec2(1.0,1.0)),f.x),f.y);}
float bfbm(vec2 p){return 0.5*bvn(p)+0.25*bvn(p*2.07+3.1)+0.125*bvn(p*4.13+7.7);}
vec3 roomCol(vec2 cf,vec2 ci,float W,float Hh,vec3 d,float seed,out float lit,bool gfl){
  float D=gfl?6.5:4.3;vec3 o=vec3(cf.x*W,cf.y*Hh,0.0);d.z=max(d.z,0.05);
  float tx=d.x>0.0?(W-o.x)/max(d.x,1e-4):o.x/max(-d.x,1e-4);
  float ty=d.y>0.0?(Hh-o.y)/max(d.y,1e-4):o.y/max(-d.y,1e-4);
  float tz=D/d.z;float t=min(min(tx,ty),tz);vec3 h=o+d*t;
  vec2 rc=ci+vec2(seed,seed*0.37);float r=bh(rc),r2=bh(rc+7.13),r3=bh(rc+3.7);
  vec3 wallc=mix(vec3(0.7,0.66,0.58),vec3(0.5,0.55,0.6),r2);if(r3>0.8)wallc=mix(wallc,vec3(0.74,0.56,0.43),0.6);
  vec3 c;
  if(t==tz){c=wallc;float fx=h.x/W;
    if(h.y<0.85&&fx>0.1&&fx<0.1+0.75*r)c*=0.38;
    if(h.y>1.3&&h.y<2.0&&abs(fx-0.5)<0.16&&r>0.55)c=mix(c,vec3(0.22,0.28,0.36),0.75);
    if(gfl){c=mix(c,vec3(0.92,0.9,0.84),0.35);if(h.y<1.1&&fract(fx*3.0)<0.8)c=mix(c,vec3(0.55,0.35,0.25)*(0.6+0.8*r3),0.7);}}
  else if(t==ty)c=d.y<0.0?vec3(0.4,0.29,0.2)*(0.8+0.25*fract(h.z*0.9+h.x*0.2)):vec3(0.94,0.93,0.9);
  else c=wallc*0.8;
  c*=mix(1.0,0.5,clamp(t/D,0.0,1.0)*0.8);
  if(r2>0.72&&!gfl){float cv=1.0-smoothstep(0.16,0.3,min(cf.x,1.0-cf.x));c=mix(c,vec3(0.86,0.83,0.77),cv*0.9);}
  if(t==ty&&d.y>0.0)c+=vec3(1.0,0.86,0.62)*0.6*(1.0-smoothstep(0.0,0.35,length(h.xz-vec2(W*0.5,D*0.45))/W));
  lit=step(0.42,r);return c;
}`;
function facadeMaterial(U,fillU){
  if(NOEUDS)return CT.facadeMaterialTSL(U,fillU);
  const m=new THREE.MeshStandardMaterial({color:0xffffff,roughness:0.8,metalness:0});
  m.onBeforeCompile=sh=>{Object.assign(sh.uniforms,U);sh.uniforms.uFill=fillU;
    sh.vertexShader='attribute vec4 aSty;attribute vec4 aSty2;varying vec4 vSty;varying vec4 vSty2;varying vec2 vFac;varying float vRoof;varying vec3 vRw;varying vec3 vUw;varying vec3 vNw;varying vec3 vView;\n'
      +sh.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
        vSty=aSty;vSty2=aSty2;mat3 im3=mat3(instanceMatrix);
        vec3 isc=vec3(length(im3[0]),length(im3[1]),length(im3[2]));
        vRoof=step(0.5,abs(normal.y));
        vec3 rr=vRoof>0.5?vec3(1.0,0.0,0.0):vec3(normal.z,0.0,-normal.x);
        float fu=dot(position*isc,rr)+0.5*dot(isc,abs(rr));
        vFac=vec2(fu+aSty.y*17.0,position.y*isc.y+aSty2.x);
        mat3 mm=mat3(modelMatrix)*im3;vRw=normalize(mm*rr);vUw=normalize(mm*vec3(0.0,1.0,0.0));vNw=normalize(mm*normal);
        vView=(modelMatrix*instanceMatrix*vec4(position,1.0)).xyz-cameraPosition;`);
    sh.fragmentShader='uniform float uNight;uniform float uFill;uniform sampler2D tWall;uniform sampler2DArray tFac;varying vec4 vSty;varying vec4 vSty2;varying vec2 vFac;varying float vRoof;varying vec3 vRw;varying vec3 vUw;varying vec3 vNw;varying vec3 vView;\n'+ROOM+'\n'+sh.fragmentShader
      .replace('#include <map_fragment>',`
        float fl=vSty.z,bay=vSty.w;int st=int(vSty.x+0.5);
        vec2 cl=vec2(vFac.x/bay,vFac.y/fl);vec2 cf=fract(cl);vec2 ci=floor(cl);bool gfl=ci.y<0.5;
        vec4 wr=st==0?vec4(0.03,0.05,0.97,0.97):(st==1||st==4)?vec4(0.22,0.22,0.78,0.84):st==2?vec4(0.0,0.32,1.0,0.88):st==5?vec4(0.2,0.2,0.8,0.86):st==6?vec4(0.27,0.08,0.73,0.86):vec4(0.12,0.12,0.88,0.9);
        if(gfl)wr=st==6?vec4(0.12,0.04,0.88,0.9):vec4(0.05,0.18,0.95,0.92);
        vec2 fw=fwidth(cl)*0.9+1e-4;
        float inW=smoothstep(wr.x-fw.x,wr.x+fw.x,cf.x)*(1.-smoothstep(wr.z-fw.x,wr.z+fw.x,cf.x))*smoothstep(wr.y-fw.y,wr.y+fw.y,cf.y)*(1.-smoothstep(wr.w-fw.y,wr.w+fw.y,cf.y));
        if(st==2&&!gfl)inW*=smoothstep(0.02,0.05,fract(vFac.x/1.3));
        // window frames and glazing bars
        float frm=0.0;
        if(st!=0&&st!=2){float ex=min(cf.x-wr.x,wr.z-cf.x)*bay,ey=min(cf.y-wr.y,wr.w-cf.y)*fl;frm=inW*(1.0-smoothstep(0.05,0.08,min(ex,ey)));
          if(!gfl&&(st==1||st==4||st==6))frm=max(frm,inW*(1.0-smoothstep(0.02,0.04,abs(cf.x-0.5)*bay)));
          if(!gfl&&st==6)frm=max(frm,inW*(1.0-smoothstep(0.015,0.03,abs(cf.y-0.62)*fl)));
          if(!gfl&&st==5)frm=max(frm,inW*(1.0-smoothstep(0.02,0.035,abs(cf.y-0.7)*fl)));}
        float gls=max(inW-frm,0.0);
        // wall material from the photo texture array
        float tsz=3.0;float L=6.0;vec3 tint=vec3(1.0);int pal=int(vSty2.w+0.5);
        vec3 PAL[8]=vec3[8](vec3(1.02,0.96,0.86),vec3(1.0,0.84,0.6),vec3(1.0,0.8,0.74),vec3(0.9,0.91,0.9),vec3(0.82,0.88,0.77),vec3(0.8,0.88,0.95),vec3(1.06,1.05,1.03),vec3(0.95,0.62,0.46));
        if(st==1){L=fract(vSty.y*3.7)<0.5?2.0:3.0;tsz=3.8;tint=PAL[pal]*(L>2.5?1.12:1.08);}
        else if(st==2){L=6.0;tsz=3.0;tint=vec3(1.32,1.3,1.26);}
        else if(st==3){L=7.0;tsz=2.8;tint=mix(vec3(1.05),vec3(1.5,1.12,0.85),vSty2.y);}
        else if(st==4){L=vSty2.y<0.55?0.0:1.0;tsz=2.4;tint=vec3(0.95+0.15*vSty2.y);}
        else if(st==5){L=4.0;tsz=2.2;tint=vSty2.y>0.62?vec3(0.78,0.76,0.74):vec3(1.0);}
        else if(st==6){L=gfl?8.0:5.0;tsz=gfl?2.6:3.6;tint=gfl?vec3(1.05,1.0,0.92):vec3(1.55,1.47,1.32);}
        vec3 tx=texture(tFac,vec3((vFac+vec2(vSty.y*7.3,0.0))/tsz,L)).rgb;
        float gH=dot(tx,vec3(0.333))*(st==1?0.012:st==4||st==6?0.04:0.025);
        vec3 wt=texture2D(tWall,vFac/6.0).rgb;float wl=mix(1.0,dot(wt,vec3(0.33))*1.7,0.35);
        vec3 wallC=st==0?vec3(0.16,0.18,0.2)*wl:tx*tint;
        if(st==4&&cf.y>0.86&&cf.y<0.93&&cf.x>0.17&&cf.x<0.83&&!gfl)wallC=vec3(0.7,0.68,0.62);
        if(st==6&&!gfl&&cf.y<0.08)wallC*=1.08;
        // weathering: streaks below windows and below the roof edge, patchy stains, rising grime
        {float colN=bh(vec2(floor(vFac.x*3.0),vSty.y));
         float under=(st!=0&&st!=2&&!gfl)?step(wr.x+0.02,cf.x)*step(cf.x,wr.z-0.02)*step(cf.y,wr.y)*(1.0-smoothstep(0.0,1.4,(wr.y-cf.y)*fl)):0.0;
         float roofS=(1.0-smoothstep(0.0,3.2,vSty2.z-vFac.y))*(0.35+0.65*bh(vec2(floor(vFac.x*2.3),vSty.y+1.0)));
         float patchy=bfbm(vFac*vec2(0.09,0.06)+vSty.y);float dirt=bfbm(vec2(vFac.x*1.7,vFac.y*0.12)+vSty.y*3.0);
         float rise=1.0-smoothstep(0.25,1.6+0.8*dirt,vFac.y);
         float k=1.0-0.2*under*(0.5+0.5*colN)-0.24*roofS*smoothstep(0.3,0.7,dirt+0.3);
         wallC*=k*(0.86+0.26*patchy);wallC=mix(wallC,wallC*vec3(0.7,0.74,0.62),rise*0.55);}
        if(vFac.y<0.55){wallC=vec3(0.3,0.3,0.29)*wl;inW=0.0;gls=0.0;frm=0.0;}
        wallC*=0.7+0.3*smoothstep(0.0,1.8,vFac.y);
        vec3 Vd=normalize(vView);float ndv=clamp(-dot(Vd,vNw),0.0,1.0);
        vec3 room=vec3(0.0);float lit=0.0;
        if(gls>0.01&&vRoof<0.5){vec3 dts=vec3(dot(Vd,vRw),dot(Vd,vUw),-dot(Vd,vNw));room=roomCol(cf,ci,bay,fl,dts,vSty.y,lit,gfl);}
        vec3 frC=(st==4||st==5||st==3)?vec3(0.12,0.12,0.13):st==0?vec3(0.2):vec3(0.86,0.85,0.81);
        vec3 col=mix(wallC,vec3(0.02,0.03,0.035),gls);col=mix(col,frC,frm);
        if(vRoof>0.5){col=vec3(0.4,0.4,0.39)*wl;inW=0.0;gls=0.0;frm=0.0;gH=0.0;}
        diffuseColor.rgb*=col;float wG=gls;inW=gls;float fres=pow(1.0-ndv,4.0);
        vec3 roomE=room*inW*(1.0-fres)*(gfl?1.5:1.0);`)
      .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
        {float bk=(1.0-wG)*(1.0-frm);vec3 dpx=dFdx(-vViewPosition),dpy=dFdy(-vViewPosition);float hx=dFdx(gH)*bk,hy=dFdy(gH)*bk;
         vec3 r1=cross(dpy,normal),r2=cross(normal,dpx);float det=dot(dpx,r1);vec3 grd=sign(det)*(hx*r1+hy*r2);normal=normalize(abs(det)*normal-grd);}`)
      .replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\nroughnessFactor=mix(0.85,0.05+0.16*bvn(vFac*1.3),wG);')
      .replace('#include <metalnessmap_fragment>','#include <metalnessmap_fragment>\nmetalnessFactor=mix(0.0,0.15,wG);')
      .replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\ntotalEmissiveRadiance+=roomE*(0.1+uNight*(lit*1.6-0.08))+diffuseColor.rgb*uFill;');};
  m.customProgramCacheKey=()=>'facade';return m;
}

// ---------- build ----------
const NEON=[0xff2a8a,0x22e0ff,0xffd23a,0x3aff7a,0x9a4dff,0xff3b2f,0xf4f4ff,0xff8a1e].map(c=>new THREE.Color(c));
const FABRIC=[0xc23b2e,0x2f6d8a,0xd9a43a,0x3d6e3a,0x7a3a6b,0xd8d2c4,0x1f2a33].map(c=>new THREE.Color(c));
const TINTS={Ville:[[0.62,0.66,0.72],[0.52,0.56,0.6],[0.7,0.68,0.66],[0.46,0.52,0.6],[0.6,0.6,0.62]],
  'Bas-Quartiers':[[0.82,0.64,0.5],[0.72,0.6,0.5],[0.58,0.66,0.6],[0.8,0.52,0.42],[0.66,0.62,0.56],[0.5,0.6,0.66]]};
export function buildCity({root,plan,mtx,addFill,flora,free,addCirc,addRect,addPente,canvasTex,T,fillU,rnd,ANISO=8}){
  const FAC=['red_brick_03','brick_wall_001','white_stucco','painted_plaster_wall','hinoki_planks','large_sandstone_blocks','concrete_wall_008','rectangular_facade_tiles','white_sandstone_blocks_02'];
  const ph=tableauVide([170,170,170,170],512,FAC.length,true,ANISO);
  const U={uNight:{value:0},tWall:{value:T('tex/g/grey_plaster_02_diff.jpg',true)},tFac:{value:ph}};
  async function loadTextures(ANISO,onStep){const S=512,data=new Uint8Array(S*S*4*FAC.length),cv=document.createElement('canvas');cv.width=cv.height=S;const cx=cv.getContext('2d',{willReadFrequently:true});
    for(let i=0;i<FAC.length;i++){const img=await new Promise((res,rej)=>{const im=new Image();im.onload=()=>res(im);im.onerror=()=>rej(new Error('texture '+FAC[i]));im.src='tex/f/'+FAC[i]+'.jpg';});
      cx.setTransform(1,0,0,-1,0,S);cx.drawImage(img,0,0,S,S);data.set(cx.getImageData(0,0,S,S).data,i*S*S*4);onStep&&onStep();}
    const t=new THREE.DataArrayTexture(data,S,S,FAC.length);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.minFilter=THREE.LinearMipmapLinearFilter;t.magFilter=THREE.LinearFilter;t.generateMipmaps=true;t.anisotropy=ANISO;t.colorSpace=THREE.SRGBColorSpace;t.needsUpdate=true;
    if(NOEUDS){U.tFac.value.copy(t);U.tFac.value.needsUpdate=true;}else U.tFac.value=t;} // WebGPU: into the placeholder its texture node points at
  const box=new THREE.BoxGeometry(1,1,1).translate(0,0.5,0),cbox=new THREE.BoxGeometry(1,1,1);
  const facMat=facadeMaterial(U,fillU);
  // facade boxes: {s,y,ls,ly,rot} (city) or {s0,w,y0,y1} (wall terraces), with base/top, style, floor height, bay, seed, tint, palette, colour
  function facadeMesh(list,parent=root){
    const g=box.clone(),a=new Float32Array(list.length*4),a2=new Float32Array(list.length*4);
    list.forEach((p,i)=>{a.set([p.st,p.seed,p.fl,p.bay],i*4);a2.set([p.base,p.tint,p.top,p.pal||0],i*4);});
    g.setAttribute('aSty',new THREE.InstancedBufferAttribute(a,4));g.setAttribute('aSty2',new THREE.InstancedBufferAttribute(a2,4));
    const im=new THREE.InstancedMesh(g,facMat,list.length);
    list.forEach((p,i)=>im.setMatrixAt(i,p.ls!==undefined?mtx(p.s,p.y,p.base,p.ls,p.top-p.base,p.ly,p.rot||0):mtx(p.s0+p.w/2,(p.y0+p.y1)/2,p.base,p.w,p.top-p.base,p.y1-p.y0)));
    if(list.length&&list[0].col)list.forEach((p,i)=>im.setColorAt(i,p.col));
    if(NOEUDS)CT.colonnesInstance(g,im); // WebGPU: the instance frame as plain instanced attributes (city-tsl.js)
    im.castShadow=im.receiveShadow=true;im.computeBoundingSphere();parent.add(im);return im;}

  const M=(c,o={})=>addFill(new THREE.MeshStandardMaterial(Object.assign({color:c,roughness:0.7},o)));
  const signM=new THREE.MeshStandardMaterial({color:0xffffff,roughness:0.5});const sU={value:0};
  if(NOEUDS)CT.enseigneTSL(signM,sU);
  else signM.onBeforeCompile=sh=>{sh.uniforms.uSN=sU;sh.fragmentShader='uniform float uSN;\n'+sh.fragmentShader.replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\ntotalEmissiveRadiance+=diffuseColor.rgb*(0.25+uSN*2.2);');};signM.customProgramCacheKey=()=>'sign';
  const inst=(geo,mat,L,cols,r,shadow=true,parent=root)=>{if(!L.length)return;const im=new THREE.InstancedMesh(geo,mat,L.length);L.forEach((m,i)=>{im.setMatrixAt(i,m);if(cols)im.setColorAt(i,cols[i]);});
    im.castShadow=shadow;im.receiveShadow=true;im.computeBoundingSphere();parent.add(im);if(r<Infinity){im.layers.set(1);im.userData.noAO=true;}chunkify(im,48,r);};

  // ---------- provisional volumes: each building massed from its seed (podium, shaft, stacks, tiers, outgrowths) ----------
  // liste: buildings, liens: links drawn as simple stand-ins, parent: group that receives the meshes
  function provisoire(liste,liens,parent){
  const inst2=(geo,mat,L,cols,r,shadow=true)=>inst(geo,mat,L,cols,r,shadow,parent);
  const pieces=[],D={tech:[],tank:[],mast:[],chim:[],slab:[],sign:[],awn:[]},DC={sign:[],awn:[],slab:[]};
  for(const b of liste){
    const R=rng(b.graine),c=Math.cos(b.rot),n=Math.sin(b.rot),Wd=(lx,lz)=>[b.s+lx*c+lz*n,b.y+lx*n-lz*c];
    const sty=styleOf(b.style),fl=b.etage,H=b.hauteur,B0=b.base,[ls,ly]=b.emprise,bay=b.style==='corpo'?1.5:1.6+R()*1.4;
    const tc=TINTS[b.quartier][Math.floor(R()*TINTS[b.quartier].length)],k=0.72+0.33*R(),col=new THREE.Color(tc[0]*k,tc[1]*k,tc[2]*k);
    const seed=R()*100,tint=R(),pal=Math.floor(R()*8);
    const P=(lx,lz,pls,ply,z0,z1,drot=0,st=sty.st)=>{if(pls<3||ply<3||z1-z0<1)return;const [s,y]=Wd(lx,lz);
      pieces.push({s,y,ls:pls,ly:ply,rot:b.rot+drot,base:B0+z0,top:B0+z1,st,fl,bay,seed,tint,pal,col});};
    const fls=f=>Math.max(1,Math.round(f))*fl;
    let roof=[[0,0,ls,ly,H]];                       // roof areas for the rooftop clutter
    switch(b.style){
      case 'corpo':{const pod=Math.min(fls(2+R()*2),H*0.3),ins=1.5+R()*2.5,sx=ls-2*ins,sz=ly-2*ins;P(0,0,ls,ly,0,pod,0,R()<0.5?1:3);
        const t2=R()<0.5?H:H-fls(2+R()*5);P(0,0,sx,sz,pod,t2);if(t2<H){const ox=(R()-0.5)*sx*0.3,oz=(R()-0.5)*sz*0.3;P(ox,oz,sx*0.62,sz*0.62,t2,H);roof=[[ox,oz,sx*0.62,sz*0.62,H]];}else roof=[[0,0,sx,sz,H]];break;}
      case 'megabloc':case 'brutal':{const ix=R()<0.5?2:0,iz=2-ix;P(0,0,ls-2*ix,ly-2*iz,0,H);
        const ne=1+Math.floor(R()*4);for(let e=0;e<ne;e++){const w=4+Math.floor(R()*3)*2,h0=fls(2+R()*(H/fl-4)),h1=Math.min(H-fl,h0+fls(2+R()*4)),sd=R()<0.5?-1:1;
          if(ix)P(sd*(ls/2-1.5),(R()-0.5)*(ly-w),3,w,h0,h1);else P((R()-0.5)*(ls-w),sd*(ly/2-1.5),w,3,h0,h1);}
        if(R()<0.4){const h0=fls(H/fl*(0.3+R()*0.4));P(0,0,ls,ly,h0,h0+fl,0,2);}break;}
      case 'conteneurs':{let z=0,lev=0;roof=[];while(z<H-0.5){const nh=Math.min(H-z,fls(2+R()*2)),sx=ls*(0.72+R()*0.28),sz=ly*(0.72+R()*0.28),ox=(R()-0.5)*(ls-sx),oz=(R()-0.5)*(ly-sz),dr=lev?(R()-0.5)*0.12:0;
          P(ox,oz,sx,sz,z,z+nh,dr,lev%2?1:3);z+=nh;lev++;roof=[[ox,oz,sx,sz,z]];}break;}
      case 'ancien':{P(0,0,ls,ly,0,H-fl);P(R()<0.5?0.75:-0.75,0,ls-1.5,ly-1.5,H-fl,H);roof=[[0,0,ls-1.5,ly-1.5,H]];
        if(R()<0.5)P((R()-0.5)*ls*0.4,(R()-0.5)*ly*0.4,4,4,H,H+fl*0.8,0,1);break;}
      case 'capsules':{const sp=R()<0.5;P(0,0,ls,ly,0,sp?H*0.6:H);if(sp){const ox=(R()-0.5)*ls*0.3;P(ox,0,ls*0.6,ly*0.8,H*0.6,H);roof=[[ox,0,ls*0.6,ly*0.8,H]];}break;}
      case 'marche':{P(0,0,ls,ly,0,H);P(0,0,ls*0.5,Math.min(4,ly*0.3),H,H+2.2,0,2);break;}
      case 'atelier':{P(0,0,ls,ly,0,H);const nc=1+Math.floor(R()*3);for(let e=0;e<nc;e++){const [s,y]=Wd((R()-0.5)*ls*0.6,(R()-0.5)*ly*0.6),w=1.4+R()*0.8;D.chim.push(mtx(s,y,B0,w,H+8+R()*18,w,b.rot).clone());}break;}
      case 'antennes':{const sx=Math.max(6,ls*0.7),sz=Math.max(6,ly*0.7);P(0,0,ls,ly,0,fls(3));P(0,0,sx,sz,fls(3),H);roof=[[0,0,sx,sz,H]];
        const [s,y]=Wd(0,0),mh=Math.min(20+R()*25,0.7*(OFF+Math.sqrt(TUBE*TUBE-b.y*b.y))-B0-H);if(mh>4){D.mast.push(mtx(s,y,B0+H,0.8,mh,0.8,b.rot).clone());
          for(let q=1;q<4;q++)D.mast.push(mtx(s,y,B0+H+mh*q/4,4-q*0.8,0.25,0.25,b.rot).clone());}break;}
      case 'pagode':{const nt=3+Math.floor(R()*3);let z=0,sx=ls,sz=ly;for(let q=0;q<nt;q++){const th=q===nt-1?H-z:Math.max(fl,fls((H-z)/(nt-q)));
          P(0,0,sx,sz,z,z+th);const [s,y]=Wd(0,0);D.slab.push(mtx(s,y,B0+z+th,sx+2.4,0.5,sz+2.4,b.rot).clone());DC.slab.push(R()<0.6?new THREE.Color(0.55,0.12,0.1):new THREE.Color(0.18,0.2,0.22));
          z+=th;sx=Math.max(6,sx-3);sz=Math.max(6,sz-3);if(z>=H-0.5)break;}roof=[[0,0,sx+3,sz+3,H]];break;}
      default:P(0,0,ls,ly,0,H);
    }
    // rooftop clutter: machinery, water tanks, antennas
    for(const [rx,rz,rw,rd,rh] of roof){const nt=Math.floor(R()*4);for(let q=0;q<nt;q++){const [s,y]=Wd(rx+(R()-0.5)*rw*0.7,rz+(R()-0.5)*rd*0.7);D.tech.push(mtx(s,y,B0+rh,1.2+R()*2.5,0.9+R()*1.6,1.2+R()*2.2,b.rot).clone());}
      if(R()<0.28){const [s,y]=Wd(rx+(R()-0.5)*rw*0.5,rz+(R()-0.5)*rd*0.5),tr=1+R()*0.8;D.tank.push(mtx(s,y,B0+rh+2.2,tr,1,tr).clone());}
      if(R()<0.35){const na=1+Math.floor(R()*3);for(let q=0;q<na;q++){const [s,y]=Wd(rx+(R()-0.5)*rw*0.8,rz+(R()-0.5)*rd*0.8);D.mast.push(mtx(s,y,B0+rh,0.15,3+R()*9,0.15,b.rot).clone());}}}
    // signs and neons: blades, shop bands, giant screens, roof billboards
    const face=f=>f<2?{nx:f?-1:1,e:ly/2,X:true}:{nz:f===2?1:-1,e:ls/2,X:false};
    const onFace=(L,f,u,out,nd,td,lift,h)=>{const F=face(f);const [s,y]=F.X?Wd(F.nx*(ls/2+out),u):Wd(u,F.nz*(ly/2+out));
      L.push(F.X?mtx(s,y,lift,nd,h,td,b.rot).clone():mtx(s,y,lift,td,h,nd,b.rot).clone());};
    const ville=b.quartier==='Ville',ns=ville?(H>40?2+Math.floor(R()*3):Math.floor(R()*2.5)):1+Math.floor(R()*3.5);
    for(let q=0;q<ns;q++){const f=Math.floor(R()*4),F=face(f),u=(R()-0.5)*2*Math.max(0,F.e-1.2),kind=R();
      if(kind<0.45){const h=ville?3+R()*12:2+R()*5,lift=B0+3.5+R()*Math.max(0,H-h-5);if(lift+h>B0+H)continue;onFace(D.sign,f,u,0.75,1.4,0.25,lift,h);}
      else if(kind<0.8&&B0===0){onFace(D.sign,f,u*0.5,0.2,0.3,Math.min(2*F.e-1,3+R()*6),2.9+R()*0.6,0.7+R()*0.5);}
      else if(ville&&H>70&&b.style==='corpo'){const h=10+R()*18,lift=B0+18+R()*(H-h-24);if(lift>B0+10)onFace(D.sign,f,0,0.25,0.3,2*F.e*0.7,lift,h);else continue;}
      else continue;
      DC.sign.push(NEON[Math.floor(R()*NEON.length)]);}
    if(ville&&H>50&&(b.style==='corpo'||b.style==='megabloc')&&R()<0.35){const [s,y]=Wd(0,0),alongX=ls>=ly;
      D.sign.push(mtx(s,y,B0+H+1.5,alongX?ls*0.7:0.5,5+R()*5,alongX?0.5:ly*0.7,b.rot).clone());DC.sign.push(NEON[Math.floor(R()*NEON.length)]);}
    // market awnings and stall covers at street level
    if(B0===0&&(b.style==='marche'||(!ville&&R()<0.35))){const nf=b.style==='marche'?4:1+Math.floor(R()*2);
      for(let f0=0;f0<nf;f0++){const f=(f0+Math.floor(R()*4))%4,F=face(f);for(let u=-F.e+2;u<F.e-2;u+=3.2+R()*1.5){if(R()<0.3)continue;
        onFace(D.awn,f,u,1.0,2.0,2.8,2.5+R()*0.6,0.08);DC.awn.push(FABRIC[Math.floor(R()*FABRIC.length)]);}}}
  }
  // facades, one instanced mesh per stretch of the ring (frustum culling; per-instance styles stay with their mesh)
  {const NCH=48,ch=C/NCH,groups=new Map();for(const p of pieces){const g=Math.floor(wrapS(p.s)/ch);if(!groups.has(g))groups.set(g,[]);groups.get(g).push(p);}
    for(const L of groups.values())facadeMesh(L,parent);}

  const tankG=mergeGeometries([new THREE.CylinderGeometry(1,1,2.2,12).translate(0,-0.6,0),new THREE.ConeGeometry(1.05,0.5,12).translate(0,0.75,0)]);
  inst2(box,M(0x8d9194,{roughness:0.6,metalness:0.3}),D.tech,null,900);inst2(tankG,M(0x6f7a7e,{metalness:0.6,roughness:0.5}),D.tank,null,900);
  inst2(box,M(0x2b2f33,{metalness:0.6,roughness:0.45}),D.mast,null,1400);inst2(box,M(0x4a3f3a,{roughness:0.9}),D.chim,null,Infinity);
  inst2(box,M(0xffffff,{roughness:0.6}),D.slab,DC.slab,Infinity);inst2(box,signM,D.sign,DC.sign,1600,false);
  inst2(box,M(0xffffff,{roughness:0.9,side:THREE.DoubleSide}),D.awn,DC.awn,500);

  // ---------- links between buildings (simple stand-ins until the walkway pieces of wave 2) ----------
  {const K={deck:[],deckC:[],roof:[],glass:[],rail:[],truss:[],strip:[],stripC:[],pillar:[]};
    const RZ=new THREE.Matrix4(),TT=new THREE.Matrix4(),SS=new THREE.Matrix4();
    const DECK={passerelle:[0.55,0.54,0.52],tube:[0.24,0.26,0.29],pont:[0.3,0.31,0.33],fortune:[0.46,0.33,0.24],escalier:[0.3,0.31,0.33]};
    for(const l of liens){const dsv=l.b.s-l.a.s,dyv=l.b.y-l.a.y,L2=Math.hypot(dsv,dyv),dh=l.b.h-l.a.h,Lt=Math.hypot(L2,dh),w=l.largeur;
      const base=mtx((l.a.s+l.b.s)/2,(l.a.y+l.b.y)/2,(l.a.h+l.b.h)/2,1,1,1,Math.atan2(dyv,dsv)).clone().multiply(RZ.makeRotationZ(Math.atan2(dh,L2)));
      const part=(L,ox,oy,oz,sx,sy,sz)=>L.push(base.clone().multiply(TT.makeTranslation(ox,oy,oz)).multiply(SS.makeScale(sx,sy,sz)));
      const th=l.type==='pont'?0.8:l.type==='fortune'?0.14:l.type==='escalier'?0.25:0.4;
      part(K.deck,0,-th/2,0,Lt,th,w);const dc=DECK[l.type],v=l.type==='fortune'?0.75+0.5*rnd():0.9+0.2*rnd();K.deckC.push(new THREE.Color(dc[0]*v,dc[1]*v,dc[2]*v));
      if(l.type==='passerelle'){part(K.roof,0,2.8,0,Lt,0.18,w+0.5);for(const e of[-1,1])part(K.rail,0,0.55,e*w/2,Lt,1.1,0.1);part(K.strip,0,2.66,0,Lt,0.05,0.25);K.stripC.push(new THREE.Color(1,0.9,0.75));}
      else if(l.type==='tube'){part(K.glass,0,1.5,0,Lt,3,w);for(const e of[-1,1]){part(K.rail,0,3,e*w/2,Lt,0.14,0.14);part(K.strip,0,0.03,e*(w/2-0.05),Lt,0.07,0.07);K.stripC.push(rnd()<0.5?NEON[1]:NEON[0]);}}
      else if(l.type==='pont'){for(const e of[-1,1])part(K.truss,0,0.55,e*w/2,Lt,1.3,0.22);}
      else if(l.type==='fortune'){part(K.rail,0,1.0,w/2,Lt,0.06,0.06);if(rnd()<0.5)part(K.rail,0,1.0,-w/2,Lt,0.06,0.06);}
      else{for(const e of[-1,1])part(K.rail,0,0.95,e*w/2,Lt,0.06,0.06);}
      // a pier under long low spans, where the ground is free
      if(l.type!=='escalier'&&L2>26&&Math.min(l.a.h,l.b.h)<35){const ms=(l.a.s+l.b.s)/2,my=(l.a.y+l.b.y)/2,mh=(l.a.h+l.b.h)/2;
        if(!reservedAt(ms,my,1)&&free(ms,my,0.8))K.pillar.push(mtx(ms,my,0,1.0,mh-th,1.0).clone());}}
    const deckM=M(0xffffff,{roughness:0.75,metalness:0.25}),steel=M(0x2e3236,{metalness:0.6,roughness:0.4}),conc=M(0x8a8782,{roughness:0.85});
    const glass=new THREE.MeshStandardMaterial({color:0x9fc6d6,metalness:0.2,roughness:0.08,transparent:true,opacity:0.32,depthWrite:false});
    inst2(cbox,deckM,K.deck,K.deckC,Infinity);inst2(cbox,conc,K.roof,null,Infinity);inst2(cbox,glass,K.glass,null,Infinity,false);
    inst2(cbox,steel,K.truss,null,Infinity);inst2(box,conc,K.pillar,null,Infinity);inst2(cbox,steel,K.rail,null,900);inst2(cbox,signM,K.strip,K.stripC,1600,false);}
  }
  // buildings the kit does not cover yet stay provisional for good; the others (and the stand-in links) wait in
  // `attente` until the kit is assembled (assembler()), which then removes them
  const attente=new THREE.Group();attente.name='ville-provisoire';root.add(attente);
  provisoire(plan.batiments.filter(b=>!b.kit),[],root);
  provisoire(plan.batiments.filter(b=>b.kit),plan.liens,attente);

  // ---------- street lamps along the main axes, a few scraggy trees ----------
  // (lot « sol, rues et lisières ») lamps and furniture stand on the sidewalks of planRues; lampPts: [s, y, rot, piece]
  const lampPts=[],quay=[],RU=RUE_OK?planRues(plan):null;
  // a park or canal tree that would stand on a street is not planted, but its obstacle is laid all the same until both
  // loops are done, so that every free() of the loops, hence every draw of the shared rnd(), stays as it was
  const horsRue=(s,y)=>!RU||plan.streetD(s,y)>2.2,fantomes=[],fantome=(s,y,sc)=>fantomes.push(addCirc(s,y,0.3*sc+0.1,3.5*sc-0.15));
  if(!RU){   // without the street furniture: the former lamps along the main axes
    const lampOK=(s,y)=>!reservedAt(s,y,1.5)&&towerD(s,y)>16&&free(s,y,0.5);
    for(const x of plan.axes.travers){const t=x.pente,nrm=Math.hypot(1,t),nx=1/nrm,ny=-t/nrm,off=x.largeur/2-0.8;
      for(let y=-YM+6,k=0;y<YM-6;y+=21,k++){const s=x.s0+t*y,e=k%2?1:-1;if(lampOK(s+nx*off*e,y+ny*off*e))lampPts.push([s+nx*off*e,y+ny*off*e]);}}
    for(const l of plan.axes.long){const off=l.largeur/2-(l.largeur>20?1.5:0.8);
      for(let s=CT0+10,k=0;s<CT1-10;s+=24,k++){const y=l.y0+l.amplitude*Math.sin(s/l.periode+l.phase)+(k%2?off:-off);if(lampOK(s,y))lampPts.push([s,y]);}}}
  const okCity=(s,y,m)=>{const z=zoneW(s);return z.c>0.9&&Math.abs(y-riverY(s))>riverHalf(z,s)+m;};
  for(let s=CT0+20;s<CT1-20;s+=10){const z=zoneW(s);if(z.c<0.9)continue;const yr=riverY(s),hw=riverHalf(z,s);
    for(const sg of[-1,1]){const y=yr+sg*(hw+3.2);if(Math.abs(y)>YM+4||towerD(s,y)<22||inEsplanade(s,y,2))continue;if(rnd()<0.3&&free(s,y,1.5)){const sp=rnd()<0.5?'willow':'birch',sc=0.5+rnd()*0.2;if(horsRue(s,y))flora.add(sp,s,y,sc,1);else fantome(s,y,sc);}
      const yl=yr+sg*(hw+1.0);if(Math.abs(s%20)<10&&(!RU||plan.streetD(s+5,yl)>0.4)&&towerD(s,yl)>16&&!reservedAt(s,yl,-hw+0.5)&&!inEsplanade(s+5,yl,2))lampPts.push([s+5,yl]);}}
  for(let s=CT0;s<CT1;s+=9)for(let y=-YM;y<=YM;y+=9){const ss=s+rnd()*6,yy=y+rnd()*6;if(cityPark(ss,yy)<0.6||rnd()>0.35)continue;
    if(!okCity(ss,yy,4)||towerD(ss,yy)<20||inEsplanade(ss,yy,3)||!free(ss,yy,3))continue;const sp=rnd()<0.6?'birch':'conifer',sc=0.45+rnd()*0.3,ti=0.95+rnd()*0.1;if(horsRue(ss,yy))flora.add(sp,ss,yy,sc,ti);else fantome(ss,yy,sc);}
  for(const o of fantomes)o.h=-1e3;
  // les escaliers de quai qui tomberaient sous le pont d'une rue disparaissent
  for(let i=canalStairs.length-1;i>=0;i--){const c=canalStairs[i];if([-3,0,3,7].some(d=>[0,2.5].some(e=>plan.streetD(c.s+d,riverY(c.s+d)+c.side*(riverHalf(zoneW(c.s+d),c.s+d)-e))<1.4)))canalStairs.splice(i,1);}
  const pietons=pontsPietons(plan);
  // quay copings and railings along the canal (open where bridges cross)
  for(let s=CT0+10;s<CT1-10;s+=2){const z=zoneW(s+1);if(z.c<0.95)continue;if((RU?pietons:bridgeS).some(b=>Math.abs(b-(s+1))<4.2))continue;if(towerD(s+1,riverY(s+1))<24)continue;
    const hw=riverHalf(z,s+1);for(const sg of[-1,1]){if(canalStairs.some(c=>c.side===sg&&(s+1)>c.s-2.6&&(s+1)<c.s+1.4))continue;const y=riverY(s+1)+sg*(hw+0.25);if(RU&&plan.streetD(s+1,y)<0.7)continue;quay.push([s+1,y,sg]);addRect(s,s+2,y-0.1,y+0.1,1.1);}}
  // ponts des rues : tablier praticable (canal comblé pour le promeneur) et garde-corps le long des trottoirs
  if(RU){for(const a of RU.A){if(a.route)continue;const E=a.hw+0.8;
      for(const [u0,u1] of intervalles(a.u0,a.u1,3,u=>{for(const o of[-E,0,E])if(surCanal(...a.pt(u,o),1.2))return true;return false;})){
        const n=Math.max(1,Math.ceil((u1-u0)/6));for(let k=0;k<n;k++){const p=a.pt(u0+(u1-u0)*k/n,0),q=a.pt(u0+(u1-u0)*(k+1)/n,0);addPente(...p,...q,E,0.1,0.1,-0.55);}}}
    for(const p of RU.ponts){const L=p.a.len(p.u1)-p.a.len(p.u0),n=Math.max(1,Math.round(L/2));
      for(let k=0;k<n;k++){const A=p.a.pt(p.u0+(p.u1-p.u0)*k/n,p.sg*p.o),B=p.a.pt(p.u0+(p.u1-p.u0)*(k+1)/n,p.sg*p.o),ds=B[0]-A[0],dy=B[1]-A[1];
        quay.push([(A[0]+B[0])/2,(A[1]+B[1])/2,p.sg,Math.atan2(dy,ds),Math.hypot(ds,dy),RUE.HK]);addPente(...A,...B,0.1,1.25,1.25,0);}}}
  // ---- (lot « sol, rues et lisières ») after every draw of the shared rnd(): own random numbers from here on
  const MOB=RU?mobilierRues({RU,plan,flora,free,addCirc,lampPts,jardinieres:!!CATALOGUE}):[];
  // passerelles piétonnes du canal (interior.js en pose le tablier et les obstacles) : travées de 2 m
  if(RU)for(const s of pietons){const yr=riverY(s),L=riverHalf(zoneW(s),s)*2+3,n=Math.round(L/2);if(towerD(s,yr)>=30)for(let k=0;k<n;k++)MOB.push({nom:'pont',s,y:yr-L/2+(k+0.5)*L/n,h:0,rot:Math.PI/2,lx:L/n/2,c:new THREE.Color(1,1,1)});}
  if(RU)placesRayons({flora,addCirc,MOB});
  lisiereArbres({plan,flora,free});
  {
    const lampMat=new THREE.MeshBasicMaterial({color:new THREE.Color(2.0,2.1,2.3)});
    const metal=new THREE.MeshStandardMaterial({color:0x2e3338,metalness:0.6,roughness:0.4});
    // stand-in lamps until the Blender street furniture (modeles/ville/rue/rue.glb) is in, and for good without it
    const pole=new THREE.InstancedMesh(new THREE.CylinderGeometry(0.06,0.09,6.5,6).translate(0,3.25,0),metal,lampPts.length);
    const head=new THREE.InstancedMesh(new THREE.BoxGeometry(0.25,0.14,1.1),lampMat,lampPts.length);
    const lampObs=[];lampPts.forEach((p,i)=>{const h=p[4]||0;pole.setMatrixAt(i,mtx(p[0],p[1],h,1,1,1));head.setMatrixAt(i,mtx(p[0],p[1],h+6.5,1,1,1,p[2]===undefined?0:p[2]+Math.PI/2));lampObs[i]=addCirc(p[0],p[1],0.14,h+6.5);});
    if(RU)rues({root,RU,T,addFill});
    // pools of light under the lamps at night (additive discs on the sidewalk, one draw): cold white in the Ville, amber
    // in the Bas-Quartiers; the lamps hidden under low decks lose theirs
    const poolTex=canvasTex(128,128,(x,w,h)=>{const g=x.createRadialGradient(w/2,h/2,0,w/2,h/2,w/2);g.addColorStop(0,'rgba(255,255,255,1)');g.addColorStop(0.35,'rgba(255,255,255,0.55)');
      g.addColorStop(0.7,'rgba(255,255,255,0.16)');g.addColorStop(1,'rgba(255,255,255,0)');x.fillStyle=g;x.fillRect(0,0,w,h);});
    const poolMat=new THREE.MeshBasicMaterial({map:poolTex,transparent:true,opacity:0,blending:THREE.AdditiveBlending,depthWrite:false,fog:true});
    const flaques=[];if(RU)lampPts.forEach((p,i)=>{const nom=p[3]||'',bas=nom==='lampadaire_bas'||(!nom&&vil(p[0])>0.5),rot=p[2]??((p[1]-riverY(p[0])>=0)?0:Math.PI),c=bas?[0.62,0.42,0.22]:[0.78,0.86,1.0];
      const bras=nom==='lampadaire_double'?[-2.55,2.55]:[bas?-1.6:-2.0];for(const b of bras)flaques.push({i,s:p[0]+Math.sin(rot)*b*-1,y:p[1]+Math.cos(rot)*b,r:nom==='lampadaire_double'?8:bas?5.5:7,c});});
    // places des rayons : mâts, comptoirs des kiosques et hall vitré
    for(const m of MOB){if(m.nom==='place_mat')flaques.push({i:-1,h:0.06,s:m.s,y:m.y,r:9,c:[0.58,0.6,0.64]});
      else if(m.nom==='place_kiosque')flaques.push({i:-1,h:0.06,s:m.s+Math.sin(m.rot)*2.4,y:m.y-Math.cos(m.rot)*2.4,r:6,c:[0.95,0.6,0.28]});}
    if(MOB.some(m=>m.nom==='place_mat'))for(let k=0;k<12;k++){const a=k*Math.PI/3;flaques.push({i:-1,h:0.06,s:spokeS(k<6?0:1)+11*Math.cos(a),y:11*Math.sin(a),r:8,c:[0.42,0.38,0.31]});}   // petits : un grand disque plat couperait le sol courbe
    const pool=new THREE.InstancedMesh(new THREE.PlaneGeometry(2,2).rotateX(-Math.PI/2),poolMat,flaques.length);
    flaques.forEach((f,k)=>{pool.setMatrixAt(k,mtx(f.s,f.y,f.h??RUE.HK+0.02,f.r,1,f.r));pool.setColorAt(k,new THREE.Color(...f.c));});
    pool.computeBoundingSphere();pool.visible=false;pool.renderOrder=2;pool.userData.noAO=true;pool.name='ville-flaques';root.add(pool);
    const stone=M(0x9d978d,{roughness:0.85});const qc=new THREE.InstancedMesh(box,stone,quay.length),qp=new THREE.InstancedMesh(box,metal,quay.length),qr=new THREE.InstancedMesh(box,metal,quay.length);
    // (quais : q = [s, y, côté] ; ponts des rues : + [orientation, longueur, hauteur du trottoir])
    quay.forEach((q,i)=>{const r=q[3]||0,L=q[4]||2,h=q[5]||0,d=L/2-0.05;qc.setMatrixAt(i,mtx(q[0],q[1],h,L+0.02,0.22,h?0.36:0.55,r));
      qp.setMatrixAt(i,mtx(q[0]-d*Math.cos(r),q[1]-d*Math.sin(r),h+0.2,0.05,0.9,0.05,r));qr.setMatrixAt(i,mtx(q[0],q[1],h+1.08,L,0.05,0.05,r));});
    for(const x of[pole,head,qc,qp,qr]){x.castShadow=x!==head;x.receiveShadow=true;x.computeBoundingSphere();root.add(x);}
    // assembly with the kit (async, once): see assemblerVille below
    let assemblage=null;
    // street lamps under a low deck go (the links are only final once fitted to the kit buildings)
    const Z0=new THREE.Matrix4().makeScale(0,0,0),cachees=new Set(),lampes={pts:lampPts,cacher(i){cachees.add(i);pole.setMatrixAt(i,Z0);head.setMatrixAt(i,Z0);pole.instanceMatrix.needsUpdate=head.instanceMatrix.needsUpdate=true;lampObs[i].h=-1e3;
      flaques.forEach((f,k)=>{if(f.i===i){pool.setMatrixAt(k,Z0);pool.instanceMatrix.needsUpdate=true;}});}};
    // night of the kit (§ 1): grey, dirty, dull signs by day; by night, windows in their own colours (not burnt white
    // under the bloom of the city, threshold ≈ 1.45) and neons that bleed into the haze
    let reg=null,nuitK=0;const regler=()=>{if(!reg)return;const k=nuitK;reg.fenJour.value=0.025;reg.fenNuit.value=0.55;reg.neonJour.value=0.55;reg.neonNuit.value=5.0;reg.sale.value=1.12-0.22*k;};
    const assembler=(o={})=>assemblage||(assemblage=assemblerVille({root,plan,mtx,U,fillU,addRect,addCirc,addPente,free,attente,lampes,onKit:kit=>{reg=kit.reglages;regler();},...o}).catch(e=>{console.warn('Ville : kit indisponible, volumes provisoires conservés',e);return null;})
      // street furniture once the kit (its material library) is in and the lamps under low decks are known
      .then(async r=>{const sans=()=>{for(const x of MOB.obs||[])x.h=-1e3;};if(!RU)return r;
        if(r?.kit_)try{r.rue=await poserMobilier({root,kit:r.kit_,mtx,MOB,lampPts,cachees,register:o.register,remplaces:[pole,head]});}catch(e){sans();console.warn('Ville : mobilier urbain indisponible, lampadaires provisoires conservés',e);}
        else sans();return r;}));
    let scene=null;
    return {rues:RU,mobilier:MOB,facadeMesh,loadTextures,U,assembler,prochesPrets,update(player){if(!scene?.isScene){scene=root;while(scene.parent)scene=scene.parent;}majLoin(player,scene.fog);majProches(player);},setNight(k){U.uNight.value=k;sU.value=k;nuitK=k;regler();lampMat.color.setRGB(1.8+k*1.5,1.9+k*1.5,2.1+k*1.6);poolMat.opacity=0.4*sm(0.15,0.8,k);pool.visible=k>0.15;},
      footprints(){return lampPts.map(p=>({s:p[0],y:p[1],r:0.8,k:0.2}));}};
  }
}

// =====================================================================================================================
// ---------- assembly (wave 2): kit buildings, Blender walkways, real tiers, walkable links ----------
// The buildings of the plan that have a kit style are built by ville/kit.js (BatchedMesh per material and per stretch of
// PAS m, near and far versions switched by lod.js); the provisional stand-ins are then removed. The links of the plan are
// fitted to the real buildings (setbacks, roof levels) and drawn with the modular pieces of
// modeles/ville/passerelles/passerelles.glb (blender/ville_passerelles.py), repeated along each span; the walker can
// use them (decks as stepped strips, railings as rows of posts).
// near versions within R_PROCHE m of the walker (beyond, the far ones; 420 m in wave 2: each near stretch costs its
// instances in every pass, view, shadow and mirror, measured ≈ 8 ms of main thread more at 420 than at 250)
// far versions: one BatchedMesh per material and per sector (≈ 2.5 km). What the main thread pays is the object (≈ 13 µs per
// pass in WebGPU), hardly its number of draw calls: render bundles removed 11 000 calls out of 12 700 for no gain at all
const PAS=250,PAS_LOIN=2600,R_PROCHE=250,R_PASS=250;
// far BatchedMeshes and the stretch of ring each one covers [s0, s1]: drawn only by the cameras of layer 1 (not by the
// mirror of the canal) and hidden beyond the reach of the haze (majLoin)
const LOINS=[];
// and left out of the ambient occlusion pass (radius 1.8 m: nothing to see beyond R_PROCHE, thousands of draws to save)
function suiviLoin(m,s0,s1){m.layers.set(1);m.userData.noAO=true;LOINS.push({m,s0,s1});}
// near stretches (buildings and walkways): every one costs its instances in each pass that draws it, so only the
// stretches within R_REFLET m of the walker are seen by the mirror of the canal (layer 0, the others stay on layer 1,
// which the walking, flying and shadow cameras see as well), and only those within R_OMBRE m cast shadows. Measured in
// the street of the Ville: mirror of all the near stretches +14 ms of main thread, their shadows +9 ms; the canal shows
// the same reflections (those of the buildings close by), the shadow box reaches 230 m.
const PROCHES=[],R_REFLET=40,R_OMBRE=60;
function suiviProche(meshes,s,demi){PROCHES.push({meshes,s,demi,l:-1,o:-1,cs:meshes.map(m=>m.castShadow)});}
// FogExp2 lets less than 0.5 % of a colour through beyond 2.3 / density: a far stretch entirely past that is not drawn.
// Inside the city by day ≈ 1.8 km, by night ≈ 1.1 km; from the fields or the forest the whole city stays (≈ 5.8 km).
// small add-ons of the near stretches (air conditioners, cages, pipes, crates: bounding radius under PETIT m, lights
// excepted) are only drawn within R_DETAIL m of the walker: more than half the near instances, each of them one draw of
// the multi-draw in every pass (measured in the Bas-Quartiers: 82 000 near instances, 25 ms of main thread)
const PETITS=[],PETIT=1.5,R_DETAIL=90;let detailP=null;
function suiviPetits(meshes){const M=new THREE.Matrix4(),p=new THREE.Vector3(),S=new THREE.Sphere();
  for(const m of meshes){const k=m.material.userData.kit||{};if(k.neon||k.fen)continue;const R=new Map(),ids=[],ss=[],ys=[];
    for(let id=0;id<m.instanceCount;id++){const g=m.getGeometryIdAt(id);let r=R.get(g);if(r===undefined){r=m.getBoundingSphereAt(g,S).radius;R.set(g,r);}
      if(r>=PETIT)continue;m.getMatrixAt(id,M);const q=ringOf(p.setFromMatrixPosition(M));ids.push(id);ss.push(q.s);ys.push(q.y);}
    if(ids.length)PETITS.push({m,ids:Int32Array.from(ids),s:Float32Array.from(ss),y:Float32Array.from(ys),vu:new Uint8Array(ids.length).fill(1)});}detailP=null;}
function majPetits(player){
  if(!player||player.y==null)player=null;   // outside the ring, or riding a lift ({s} only): everything back, once
  if(player?(detailP&&detailP.s!=null&&Math.hypot(player.s-detailP.s,player.y-detailP.y,(player.alt||0)-detailP.alt)<6):detailP?.aucun)return;
  detailP=player?{s:player.s,y:player.y,alt:player.alt||0}:{aucun:true};const R2=R_DETAIL*R_DETAIL,a2=player?(player.alt||0)**2:0;
  for(const x of PETITS){if(!x.m.visible&&player)continue;
    for(let i=0;i<x.ids.length;i++){let v=1;if(player){let ds=x.s[i]-player.s;ds-=Math.round(ds/C)*C;const dy=x.y[i]-player.y;v=ds*ds+dy*dy+a2<R2?1:0;}
      if(v!==x.vu[i]){x.vu[i]=v;x.m.setVisibleAt(x.ids[i],!!v);}}}}
// Near stretches of buildings on demand: the plan of the whole city is laid out at once (roofs, links, collisions and glow
// need it) but the meshes of a stretch are only built when the walker comes within R_FAB m of it, a few milliseconds per
// frame, then kept: freeing a stretch froze the page 0.5 to 0.8 s when coming back. Until it is ready its far version stays (lod.js).
const A_FAIRE=[],R_FAB=520;let aRevoir=0;
function suiviFabrique(t){A_FAIRE.push(Object.assign(t,{faits:[],pret:false}));}
const dRing=(a,b)=>{const d=Math.abs(a-b)%C;return Math.min(d,C-d);};
function fabriquer(player){if(!player)return;let but=null,bd=1e9;
  for(const t of A_FAIRE){const d=dRing(player.s,t.s)-t.demi;
    if(!t.pret&&d<R_FAB&&d<bd){bd=d;but=t;}}
  if(!but)return;
  const t0=performance.now(),budget=bd<R_PROCHE?14:4;   // a stretch that should already show gets more of the frame
  do{for(const m of but.taches[but.faits.length].fabriquer()){m.visible=false;m.perObjectFrustumCulled=false;but.groupe.add(m);but.faits.push(m);}}
  while(but.faits.length<but.taches.length&&performance.now()-t0<budget);
  if(but.faits.length<but.taches.length)return;
  but.pret=true;suiviProche(but.faits,but.s,but.demi);suiviPetits(but.faits);preparer(but.lod,but.faits);aRevoir=2;}
// true once every stretch that should show around s is built (the light capture waits for it)
const prochesPrets=s=>A_FAIRE.every(t=>t.pret||dRing(s,t.s)-t.demi>=R_PROCHE);
function majProches(player){fabriquer(player);if(aRevoir){aRevoir--;detailP=null;}majPetits(player);
  for(const x of PROCHES){let d=1e9;if(player)for(const o of[0,C,-C])d=Math.min(d,Math.abs(player.s+o-x.s));const l=d<x.demi+R_REFLET?0:1;
    if(l!==x.l){x.l=l;for(const m of x.meshes)m.layers.set(l);}
    const o=d<x.demi+R_OMBRE?1:0;if(o!==x.o){x.o=o;x.meshes.forEach((m,i)=>m.castShadow=!!o&&x.cs[i]);}}}
function majLoin(player,fog){const D=player&&fog&&fog.density?2.3/fog.density:Infinity;
  for(const x of LOINS){let v=true;if(D<Infinity){let d=1e9;for(const o of[0,C,-C]){const p=player.s+o;d=Math.min(d,p<x.s0?x.s0-p:p>x.s1?p-x.s1:0);}v=d<D;}x.m.visible=v;}}
let BUDGET=60000;   // triangles of a near kit building (modules first, then the add-ons up to this cap)
export const reglerBudget=b=>{BUDGET=b;};
const P3=(s,y,h,v=new THREE.Vector3())=>{const f=s/FLOOR;return v.set(Math.cos(f)*(FLOOR-h),y,Math.sin(f)*(FLOOR-h));};
const UP3=(s,v=new THREE.Vector3())=>{const f=s/FLOOR;return v.set(-Math.cos(f),0,-Math.sin(f));};
// ring coordinates of a point and of a horizontal direction given in station coordinates
function ringOf(p){let s=Math.atan2(p.z,p.x)*FLOOR;if(s<0)s+=C;return {s,y:p.y,h:FLOOR-Math.hypot(p.x,p.z)};}
function ringDir(n,s){const f=s/FLOOR;return [-n.x*Math.sin(f)+n.z*Math.cos(f),n.y];}

// same footprint (ring coordinates: s is an angle, so a footprint widens along s by h / FLOOR as it rises, 1 m at most)
const sameObb=(a,b)=>Math.abs(a.s-b.s)<0.3&&Math.abs(a.y-b.y)<0.3&&Math.abs(a.hx-b.hx)<0.3&&Math.abs(a.hz-b.hz)<0.3;
// tiers of a kit building: [{h0, h1, o}] (consecutive floors of the same footprint merged) and the roof slab, from the
// footprint of every module the kit sets (v.batiments[i].niveaux, wave 3; balconies and signs stand out up to 1.5 m)
function tiersKit(inf,kit){const out=[];let toit=inf.base;
  for(const nv of inf.niveaux){const h0=inf.base+nv.h0,h1=inf.base+nv.h1;if(nv.role==='toit'){toit=h1;continue;}
    const c=kit.coinsNiveau(inf,nv).map(ringOf),[c0,c1,,c3]=c,lx=Math.hypot(c1.s-c0.s,c1.y-c0.y),lz=Math.hypot(c3.s-c0.s,c3.y-c0.y);
    const o=obb((c[0].s+c[1].s+c[2].s+c[3].s)/4,(c[0].y+c[1].y+c[2].y+c[3].y)/4,Math.atan2(c1.y-c0.y,c1.s-c0.s),lx,lz),last=out[out.length-1];
    if(last&&sameObb(last.o,o)&&Math.abs(last.h1-h0)<0.05)last.h1=h1;else out.push({h0,h1,o});}
  return {tiers:out,toit};}

// glTF pieces → Map(name → [{geometrie, materiau, tris}]), materials of the kit's shared library (by name)
async function chargerPieces(kit,url){
  const [{GLTFLoader},{DRACOLoader}]=await Promise.all([import('three/addons/loaders/GLTFLoader.js'),import('three/addons/loaders/DRACOLoader.js')]);
  const draco=new DRACOLoader().setDecoderPath(new URL('libs/draco/gltf/', import.meta.resolve('three/addons/')).href);
  const g=await new GLTFLoader().setDRACOLoader(draco).loadAsync(url);draco.dispose();
  g.scene.updateMatrixWorld(true);const out=new Map(),repli=kit.materiaux.get('ville_metal_sombre');
  // the glass of the tubes: the library's clear glass (ville_vitre_claire) when the kit has it, otherwise its ville_vitre
  // (opaque windows) made see-through, same shader
  const vc=kit.materiaux.get('ville_vitre_claire'),vk=vc?null:kit.materiaux.get('ville_vitre'),vitre=vc||(vk&&vk.clone());
  if(vk&&vitre){Object.assign(vitre,{transparent:true,opacity:0.38,depthWrite:false,side:THREE.DoubleSide,onBeforeCompile:vk.onBeforeCompile,customProgramCacheKey:vk.customProgramCacheKey});vitre.userData.kit={...vk.userData.kit,cut:true};vitre.name='ville_vitre:tube';}
  const matDe=nm=>nm==='ville_vitre'&&vitre?vitre:kit.materiaux.get(nm);
  for(const node of g.scene.children){const parts=[];
    node.traverse(o=>{if(!o.isMesh)return;let geo=o.geometry;const rel=new THREE.Matrix4().copy(node.matrixWorld).invert().multiply(o.matrixWorld);
      if(!rel.equals(new THREE.Matrix4()))geo=geo.clone().applyMatrix4(rel);
      if(!geo.attributes.color){const n=geo.attributes.position.count,c=new Float32Array(n*3);for(let i=0;i<n;i++)c[i*3]=1;geo.setAttribute('color',new THREE.BufferAttribute(c,3));}
      geo.computeBoundingSphere();const nm=o.material?.name||'';
      parts.push({geometrie:geo,materiau:matDe(nm)||(console.warn('passerelles : matériau inconnu',nm),repli),tris:(geo.index?geo.index.count:geo.attributes.position.count)/3});});
    if(parts.length)out.set(node.name,parts);}
  return out;}

// one BatchedMesh per material for a set of poses {nom → [{m, c}]}
function batcher(geos,poses,nom,shadow){const parMat=new Map(),out=[];
  for(const [n,L] of poses){const g=geos.get(n);if(!g)continue;for(const part of g){if(!parMat.has(part.materiau))parMat.set(part.materiau,[]);parMat.get(part.materiau).push({part,L});}}
  for(const [mat,liste] of parMat){let nv=0,ni=0,nI=0;for(const {part,L} of liste){nv+=part.geometrie.attributes.position.count;ni+=part.geometrie.index?part.geometrie.index.count:0;nI+=L.length;}
    const bm=new THREE.BatchedMesh(nI,nv,Math.max(ni,1),mat);bm.name=mat.name+':'+nom;bm.sortObjects=false;
    for(const {part,L} of liste){const gid=bm.addGeometry(part.geometrie);for(const x of L){const id=bm.addInstance(gid);bm.setMatrixAt(id,x.m);bm.setColorAt(id,x.c);}}
    bm.computeBoundingBox();bm.computeBoundingSphere();const k=mat.userData.kit||{};bm.castShadow=shadow&&!k.sansOmbre&&!k.cut&&!k.neon&&!k.fen&&!mat.transparent;bm.receiveShadow=true;out.push(bm);}
  return out;}

// a far BatchedMesh covering the whole city: its instances are sorted into the stretches of PAS m (by the building they
// belong to, found by position), and each stretch gets a switch that lod.js drives like a mesh (.visible)
function fusionLoin(bm,parent,tronconDe,proxies){const M=new THREE.Matrix4(),p=new THREE.Vector3(),par=new Map(),n=bm.instanceCount;let s0=1e9,s1=-1e9;
  for(let id=0;id<n;id++){bm.getMatrixAt(id,M);p.setFromMatrixPosition(M);const r=ringOf(p),ch=tronconDe(r.s,r.y);(par.get(ch)||par.set(ch,[]).get(ch)).push(id);s0=Math.min(s0,r.s);s1=Math.max(s1,r.s);}
  bm.perObjectFrustumCulled=false;bm.visible=true;parent.add(bm);suiviLoin(bm,s0-40,s1+40);
  for(const [ch,ids] of par){let pr=proxies.get(ch);
    if(!pr){let vis=true;const L=[];pr={L,get visible(){return vis;},set visible(v){if(v===vis)return;vis=v;for(const [m,I] of L)for(const i of I)m.setVisibleAt(i,v);}};proxies.set(ch,pr);}
    pr.L.push([bm,ids]);}}

async function assemblerVille({root,plan,mtx,U,fillU,addRect,addCirc,addPente,free,attente,lampes,ANISO=8,register,onEtape=null,onFichier=null,onKit=null}){
  const t0=performance.now(),yieldUI=()=>new Promise(r=>setTimeout(r,0)),B=plan.batiments,K=kitStyles();
  const {chargerKit}=await import('./ville/kit.js');
  const kit=await chargerKit({nuit:U.uNight,fill:fillU,anisotropie:ANISO,onEtape:onFichier});onKit&&onKit(kit);
  const base=new URL('./modeles/ville/passerelles/',import.meta.url);
  const piecesP=Promise.all([chargerPieces(kit,new URL('passerelles.glb',base).href),fetch(new URL('pieces.json',base)).then(r=>r.json())])
    .catch(e=>{console.warn('Ville : passerelles Blender indisponibles',e);return null;});
  const tKit=performance.now();let msLueur=0;
  // ---- buildings. Far versions: one BatchedMesh per material and per sector (a stretch of PAS m shows or hides its own
  // instances in it), so that the distant city costs few draw calls while the frustum still drops the sectors out of
  // sight (drawing every far instance of the city each frame cost ~3 M triangles); near versions:
  // one BatchedMesh per material and stretch of PAS m, built stretch by stretch (the main thread breathes in between)
  const OB=[],gridB=hashGrid(24);for(let i=0;i<plan.nGround;i++){const b=B[i];if(!b.kit)continue;OB[i]=obb(b.s,b.y,b.rot,b.emprise[0],b.emprise[1]);const [s0,s1,y0,y1]=bbox(OB[i]);gridB.add(i,s0-3,s1+3,y0-3,y1+3);}
  const groupe=new THREE.Group();groupe.name='ville-kit';root.add(groupe);
  // every kit building, stacks included (a stack goes with the ground building under it, after it: the kit sets it on
  // the real roof of its carrier when both are in the same call, `sur` being an index into that call's list)
  const pied=i=>{while(i>=plan.nGround)i=B[i].sur;return i;},chOf=i=>Math.floor(B[pied(i)].s/PAS);
  const idx=[];for(let i=0;i<B.length;i++)if(B[i].kit)idx.push(i);idx.sort((a,b)=>chOf(a)-chOf(b)||a-b);
  const elems=L=>{const loc=new Map();L.forEach((i,j)=>loc.set(i,j));return L.map(i=>{const b=B[i];return {s:b.s,y:b.y,rot:b.rot,style:b.style,emprise:b.emprise_kit||b.emprise,
    etages:b.etages,graine:b.graine,quartier:b.quartier==='Ville'?'ville':'bas',base:b.base||0,repere:!!b.repere,sur:b.sur!=null&&loc.has(b.sur)?loc.get(b.sur):null};});};
  const infos=[],place=(s,y,h,rot)=>mtx(s,y,h,1,1,1,rot).clone(),st={batiments:0,instances:0,appels:{proche:0,loin:0},tris:{proche:0,loin:0}};
  const loin=kit.construire(elems(idx),{place,troncon:PAS_LOIN,ombres:false,loin:true,proche:false,batch:true,budget:BUDGET,empiler:true}),proxies=new Map();
  for(const t of loin.troncons){
    for(const m of t.loin)fusionLoin(m,groupe,(s,y)=>{const i=chercheBat(s,y);return i<0?Math.floor(s/PAS):Math.floor(B[i].s/PAS);},proxies);}
  st.appels.loin=loin.troncons.reduce((a,t)=>a+t.loin.length,0);st.tris.loin=loin.stats().tris.loin;await yieldUI();
  function chercheBat(s,y){let best=-1,bd=1e9;gridB.each(s-1,s+1,y-1,y+1,i=>{const o=OB[i];if(inObb(o,s,y,3)){const d=Math.hypot(s-o.s,y-o.y);if(d<bd){bd=d;best=i;}}});return best;}
  for(let k=0;k<idx.length;){const ch=chOf(idx[k]),part=[];while(k<idx.length&&chOf(idx[k])===ch)part.push(idx[k++]);
    const v=kit.construire(elems(part),{place,troncon:PAS,ombres:true,loin:false,batch:true,budget:BUDGET,empiler:true,differe:true});
    // a stack whose own s falls past the stretch's end makes the kit open a second stretch: both switch as this one
    const taches=v.troncons.flatMap(t=>t.taches);{const tl=performance.now();for(const x of taches)semerPoses(x);msLueur+=performance.now()-tl;}
    const lod=register((ch+0.5)*PAS,PAS/2,R_PROCHE,[],proxies.has(ch)?[proxies.get(ch)]:[]);lod.attend=true;suiviFabrique({s:(ch+0.5)*PAS,demi:PAS/2,taches,groupe,lod});
    v.batiments.forEach((inf,j)=>infos[part[j]]=inf);
    const x=v.stats();st.batiments+=x.batiments;st.instances+=x.instances;st.appels.proche+=x.appels.proche;st.tris.proche+=x.tris.proche;
    onEtape&&onEtape(k,idx.length);await yieldUI();}
  const tBat=performance.now();
  // ---- real tiers of every building, roof levels
  const T=[],roof=new Float32Array(B.length);
  for(let i=0;i<B.length;i++){const b=B[i];
    if(b.kit&&infos[i]){const {tiers,toit}=tiersKit(infos[i],kit);if(tiers.length){T[i]=tiers;roof[i]=toit;continue;}}
    T[i]=[{h0:b.base,h1:b.base+b.hauteur,o:obb(b.s,b.y,b.rot,b.emprise[0],b.emprise[1])}];roof[i]=b.base+b.hauteur;}
  for(let i=plan.nGround;i<B.length;i++)for(let j=B[i].sur;;j=B[j].sur){roof[j]=Math.max(roof[j],roof[i]);if(j<plan.nGround)break;}
  // collisions of the kit buildings: one footprint per tier (a setback is a terrace), the plan's footprint goes away
  for(let i=0;i<B.length;i++){if(!B[i].kit||!infos[i])continue;const sol=i<plan.nGround;if(sol)for(const o of plan.rects[i]||[])o.h=o.ha=o.hb=-1e3;
    const t=T[i];t.forEach((x,k)=>{const o=obb(x.o.s,x.o.y,Math.atan2(x.o.uy,x.o.ux),2*x.o.hx-0.2,2*x.o.hz-0.2);collideObb(addPente,o,k===t.length-1?roof[i]:x.h1,k||!sol?x.h0-0.3:-5);});}
  // ---- links fitted to the real facades: each end slides along the link onto the facade of its tier (setbacks), links
  // above the real roofs or no longer facing their building are dropped
  const tierAt=(i,h)=>h<=roof[i]-2.4?T[i].find(t=>h>=t.h0-0.6&&h<=t.h1+0.3):null;
  // a link must not cross the real tiers of a third building (the kit may build it taller than the plan said: crowns,
  // landmark setbacks, stacks set on the real roofs)
  const gridT=hashGrid(24);T.forEach((t,i)=>{if(!t)return;for(const x of t){const [s0,s1,y0,y1]=bbox(x.o);gridT.add(i,s0-1,s1+1,y0-1,y1+1);}});
  const traverse=(l,a,b)=>{const L=Math.hypot(b.s-a.s,b.y-a.y),n=Math.max(2,Math.ceil(L/1.5)),ex=new Set([l.de,l.vers]);
    for(let k=1;k<n;k++){const t=k/n,s=a.s+(b.s-a.s)*t,y=a.y+(b.y-a.y)*t,h=a.h+(b.h-a.h)*t;
      if(gridT.each(s-0.5,s+0.5,y-0.5,y+0.5,i=>{if(ex.has(i))return false;for(let j=i;j>=plan.nGround;j=B[j].sur)if(ex.has(B[j].sur))return false;
        return T[i].some(x=>h>x.h0-2.6&&h<x.h1+0.4&&inObb(x.o,s,y,l.largeur/2));}))return true;}
    return false;};
  const liens=[],map=new Map();let retirees=0;
  plan.liens.forEach((l,li)=>{const a={...l.a},b={...l.b};let ok=true;
    if(l.type==='escalier'&&l.de===null){ok=!l.surRue&&b.h<=roof[l.vers]-2.4;}
    else if(l.type==='escalier'){a.h=roof[l.de];const d=[b.s-a.s,b.y-a.y],L=Math.hypot(...d);d[0]/=L;d[1]/=L;
      const t=tierAt(l.vers,a.h+0.75*L),hit=t&&rayIn(t.o,a.s,a.y,d[0],d[1]);
      if(!hit||hit.t<1.5||hit.t>12)ok=false;else{b.s=a.s+d[0]*hit.t;b.y=a.y+d[1]*hit.t;b.h=a.h+0.75*hit.t;ok=b.h<=roof[l.vers]-3;}}
    else{const tA=tierAt(l.de,a.h),tB=tierAt(l.vers,b.h);const L0=Math.hypot(b.s-a.s,b.y-a.y),d=[(b.s-a.s)/L0,(b.y-a.y)/L0];
      const hA=tA&&rayIn(tA.o,b.s,b.y,-d[0],-d[1]);
      if(!tB||!hA||hA.n[0]*-d[0]+hA.n[1]*-d[1]>-0.8)ok=false;
      else{a.s=b.s-d[0]*hA.t;a.y=b.y-d[1]*hA.t;const hB=rayIn(tB.o,a.s,a.y,d[0],d[1]);
        if(!hB||hB.n[0]*d[0]+hB.n[1]*d[1]>-0.8||hB.t<1.8||hB.t>L0+12)ok=false;else{b.s=a.s+d[0]*hB.t;b.y=a.y+d[1]*hB.t;}}}
    if(ok&&traverse(l,a,b))ok=false;
    if(!ok){retirees++;return;}map.set(li,liens.length);liens.push({...l,a,b});});
  // stairs: index of the link they serve; a stair whose link went goes too
  {const keep=liens.map(l=>l.lien===undefined||map.has(l.lien)),idx2=[];let n=0;keep.forEach((k,i)=>{idx2[i]=k?n++:-1;});
    const fin=[];liens.forEach((l,i)=>{if(!keep[i]){retirees++;return;}if(l.lien!==undefined)l.lien=idx2[map.get(l.lien)];fin.push(l);});liens.length=0;liens.push(...fin);}
  plan.liensPlan=plan.liens;plan.liens=liens;plan.tiers=T;plan.toits=roof;plan.infos=infos;
  // ---- walkways: Blender pieces along the spans, near and far versions per stretch
  const P=await piecesP;let stP=null;
  if(P){stP=poserPasserelles({root,liens,geos:P[0],D:P[1],register,free,addCirc,streetD:plan.streetD});}
  collisionsLiens(liens,addPente,addCirc);
  let lampesOtees=0;
  if(lampes){const L=lampes.pts.map((p,i)=>[p[0],p[1],i]).sort((a,b)=>a[0]-b[0]);
    for(const l of liens){if(Math.min(l.a.h,l.b.h)>8)continue;const s0=Math.min(l.a.s,l.b.s)-l.largeur,s1=Math.max(l.a.s,l.b.s)+l.largeur;
      let lo=0,hi=L.length;while(lo<hi){const m=(lo+hi)>>1;if(L[m][0]<s0)lo=m+1;else hi=m;}
      for(let k=lo;k<L.length&&L[k][0]<=s1;k++){const [ps,py,i]=L[k];if(segD(l.a.s,l.a.y,l.b.s,l.b.y,ps,py,ps,py)<l.largeur/2+0.6){lampes.cacher(i);L.splice(k--,1);lampesOtees++;}}}}
  // the provisional stand-ins of the kit buildings (and the stand-in links, if the walkways are in) go away
  attente.removeFromParent();attente.traverse(o=>{if(o.isInstancedMesh)o.dispose();});
  {const tl=performance.now();root.traverse(o=>{if(o.isBatchedMesh&&o.name.includes(':passerelles:proche'))semer(o);});finirLueur();msLueur+=performance.now()-tl;}
  const out={ms:{kit:Math.round(tKit-t0),batiments:Math.round(tBat-tKit),lueur:Math.round(msLueur),total:Math.round(performance.now()-t0)},kit:st,passerelles:stP,liens:liens.length,retirees,lampesOtees,kit_:kit};
  console.info('Ville assemblée',out);return out;}

// walkway pieces along the links (pieces.json gives each piece's nominal length, width, deck thickness):
// a span takes n = round(L / long) segments stretched to fit, both ends a collar against the facade; stairs repeat a
// flight of `run` × `rise`; long low spans get a pier where the ground is free
function poserPasserelles({root,liens,geos,D,register,free,addCirc,streetD}){
  const chunks=new Map(),has=n=>geos.has(n);
  const add=(ch,nom,m,c)=>{if(!has(nom))return;let C=chunks.get(ch);if(!C)chunks.set(ch,C={proche:new Map(),loin:new Map()});
    (C.proche.get(nom)||C.proche.set(nom,[]).get(nom)).push({m,c});const nl=has(nom+'_loin')?nom+'_loin':null;
    if(nl)(C.loin.get(nl)||C.loin.set(nl,[]).get(nl)).push({m,c});};
  const X=new THREE.Vector3(),Y=new THREE.Vector3(),Z=new THREE.Vector3(),pa=new THREE.Vector3(),pb=new THREE.Vector3(),q=new THREE.Vector3(),S=new THREE.Matrix4();
  const pose=(p,sx,sy,sz,flip=false)=>{const m=new THREE.Matrix4();if(flip)m.makeBasis(X.clone().negate(),Y,Z.clone().negate());else m.makeBasis(X,Y,Z);m.setPosition(p);return m.multiply(S.makeScale(sx,sy,sz));};
  let nSeg=0,nPil=0;const col=new THREE.Color();
  for(const l of liens){const ch=Math.floor((l.a.s+l.b.s)/2/PAS),w=l.largeur,R=rng(Math.round(l.a.s*131+l.a.y*977+l.a.h*13));
    const tint=()=>col.setScalar(0.88+0.24*R()).clone();
    UP3((l.a.s+l.b.s)/2,Y);
    if(l.type==='escalier'){const E=D.escalier,[lo,hi]=l.a.h<=l.b.h?[l.a,l.b]:[l.b,l.a];P3(lo.s,lo.y,lo.h,pa);P3(hi.s,hi.y,hi.h,pb);
      q.subVectors(pb,pa);const rise=q.dot(Y);q.addScaledVector(Y,-rise);const Lh=q.length();X.copy(q).divideScalar(Lh);Z.crossVectors(X,Y);
      const n=Math.max(1,Math.round(Lh/E.run)),run=Lh/n,rs=rise/n,c=tint();
      for(let k=0;k<n;k++){add(ch,E.volee,pose(pa.clone().addScaledVector(X,k*run).addScaledVector(Y,k*rs),run/E.run,rs/E.rise,w/E.larg),c);nSeg++;}
      continue;}
    const E=D[l.type];if(!E)continue;P3(l.a.s,l.a.y,l.a.h,pa);P3(l.b.s,l.b.y,l.b.h,pb);
    X.subVectors(pb,pa);const L=X.length();X.divideScalar(L);Y.addScaledVector(X,-X.dot(Y)).normalize();Z.crossVectors(X,Y);
    const n=Math.max(1,Math.round(L/E.long)),seg=L/n,segs=Array.isArray(E.seg)?E.seg:[E.seg],c=tint();
    for(let k=0;k<n;k++){add(ch,segs[Math.floor(R()*segs.length)],pose(pa.clone().addScaledVector(X,(k+0.5)*seg),seg/E.long,1,w/E.larg),l.type==='fortune'?tint():c);nSeg++;}
    if(E.bout){add(ch,E.bout,pose(pa,1,1,w/E.larg),c);add(ch,E.bout,pose(pb,1,1,w/E.larg,true),c);}
    // a pier under long low spans, where the ground is free
    const L2=Math.hypot(l.b.s-l.a.s,l.b.y-l.a.y);
    if(D.pilier&&L2>26&&Math.min(l.a.h,l.b.h)<35){const ms=(l.a.s+l.b.s)/2,my=(l.a.y+l.b.y)/2,mh=(l.a.h+l.b.h)/2-(E.ep||0.4);
      if(!reservedAt(ms,my,1)&&!inEsplanade(ms,my,1)&&!(streetD&&streetD(ms,my)<0.9)&&free(ms,my,0.9)){UP3(ms,Y);const Xh=X.clone().addScaledVector(Y,-X.dot(Y)).normalize();
        const m=new THREE.Matrix4().makeBasis(Xh,Y,new THREE.Vector3().crossVectors(Xh,Y)).setPosition(P3(ms,my,0,q)).multiply(S.makeScale(1,mh/D.pilier.haut,1));
        add(ch,D.pilier.nom,m,c);addCirc(ms,my,0.6,mh);nPil++;}}}
  // near: one BatchedMesh per material and stretch; far: one per material and km, toggled per stretch
  let appels=0,tris=0;const proxies=new Map(),parMat=new Map();
  for(const [ch,C] of chunks)for(const [n,L] of C.loin)for(const part of geos.get(n)){const key=part.materiau.uuid+':'+Math.floor(ch*PAS/PAS_LOIN);
    if(!parMat.has(key))parMat.set(key,[]);parMat.get(key).push({part,L,ch});}
  for(const liste of parMat.values()){const mat=liste[0].part.materiau;let nv=0,ni=0,nI=0;const seen=new Map();let c0=1e9,c1=-1e9;
    for(const {part,L} of liste){if(!seen.has(part)){seen.set(part,-1);nv+=part.geometrie.attributes.position.count;ni+=part.geometrie.index?part.geometrie.index.count:0;}nI+=L.length;}
    const bm=new THREE.BatchedMesh(nI,nv,Math.max(ni,1),mat);bm.name=mat.name+':passerelles:loin';bm.sortObjects=false;bm.perObjectFrustumCulled=false;
    for(const {part,L,ch} of liste){let gid=seen.get(part);if(gid<0){gid=bm.addGeometry(part.geometrie);seen.set(part,gid);}const ids=[];c0=Math.min(c0,ch);c1=Math.max(c1,ch);
      for(const x of L){const id=bm.addInstance(gid);bm.setMatrixAt(id,x.m);bm.setColorAt(id,x.c);ids.push(id);}
      let pr=proxies.get(ch);if(!pr){let vis=true;const P=[];pr={P,get visible(){return vis;},set visible(v){if(v===vis)return;vis=v;for(const [m,I] of P)for(const i of I)m.setVisibleAt(i,v);}};proxies.set(ch,pr);}
      pr.P.push([bm,ids]);}
    bm.computeBoundingBox();bm.computeBoundingSphere();bm.castShadow=false;bm.receiveShadow=true;root.add(bm);suiviLoin(bm,c0*PAS-60,(c1+1)*PAS+60);appels++;}
  for(const [ch,C] of chunks){const proche=batcher(geos,C.proche,'passerelles:proche:'+ch,true);
    for(const m of proche){m.visible=false;m.perObjectFrustumCulled=false;root.add(m);}appels+=proche.length;
    for(const [n,L] of C.proche)tris+=geos.get(n).reduce((a,p)=>a+p.tris,0)*L.length;
    register((ch+0.5)*PAS,PAS/2,R_PASS,proche,proxies.has(ch)?[proxies.get(ch)]:[]);suiviProche(proche,(ch+0.5)*PAS,PAS/2);}
  return {segments:nSeg,piliers:nPil,appels,tris};}

// walkable links: each deck and each stair flight is one oriented ramp of the collision world (interior.js addPente:
// the walker's height follows it continuously, as on the farm stairs), a stair with a short landing at its head; railings
// are rows of posts 0.5 m apart (closer than the walker's 0.7 m), left open where a street stair arrives beside a link
function collisionsLiens(liens,addPente,addCirc){
  const tops=new Map();liens.forEach(l=>{if(l.lien!==undefined){const hi=l.a.h>l.b.h?l.a:l.b;if(!tops.has(l.lien))tops.set(l.lien,[]);tops.get(l.lien).push([hi.s,hi.y,l.largeur]);}});
  let n=0;
  liens.forEach((l,li)=>{const stair=l.type==='escalier',[a,b]=stair&&l.a.h>l.b.h?[l.b,l.a]:[l.a,l.b];
    const ds=b.s-a.s,dy=b.y-a.y,L=Math.hypot(ds,dy),dh=b.h-a.h,ux=ds/L,uy=dy/L,nx=-uy,ny=ux,w=l.largeur;
    if(stair){addPente(a.s,a.y,b.s,b.y,w/2-0.05,a.h,b.h,a.h-0.3);addPente(b.s-ux*0.05,b.y-uy*0.05,b.s+ux*0.55,b.y+uy*0.55,w/2-0.05,b.h,b.h,b.h-0.45);n+=2;}
    else{addPente(a.s,a.y,b.s,b.y,w/2-0.05,a.h,b.h,Math.min(a.h,b.h)-0.45);n++;}
    const gaps=tops.get(li)||[],np=Math.max(1,Math.ceil(L/0.5));
    for(const e of[-1,1])for(let i=0;i<=np;i++){const t=i/np;if(stair&&(t>0.97||a.h+dh*t<0.6))continue;   // a stair's foot is open on its sides
      const ps=a.s+ds*t+nx*e*(w/2),py=a.y+dy*t+ny*e*(w/2),h=a.h+dh*t;
      if(gaps.some(g=>Math.hypot(ps-g[0],py-g[1])<g[2]/2+0.7))continue;
      addCirc(ps,py,0.08,h+1.05,h-0.3);n++;}});
  return n;}
