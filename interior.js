// Intérieur de l'anneau : assemble le terrain, la végétation, la ville, la zone agricole,
// les terrasses, les tours d'ascenseur et le monde de collisions.
import * as THREE from 'three';
import { update as lodUpdate, chunkify, register as lodRegister } from './lod.js';
import { fusionner } from './fusion.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {FLOOR,R,TUBE,OFF,C,SEC,WATER,MONO_Y,TER_C,TER_A,FROW,NROW,spokeS,SECTORS,zoneW,heightAt,riverY,riverHalf,towerD,cityPark,field,hash2,wrapS,dS,sm,routeD,ROUTE_HW} from './zones.js';
import {buildTerrain} from './terrain.js';
import {createFlora} from './flora.js';
import {textureFeuillage,SEUIL} from './feuillage.js';
import {creerCirculation} from './vehicules.js';
import {creerPassants} from './passants.js';
import {poserToitures} from './toitures.js';
import {planCity,cityGround,buildCity,cityCollide,GARES,pontsPietons,inEsplanade,surCanal,piliersPont} from './city.js';
import {buildShores} from './shores.js';
import {buildCanal} from './canal.js';
import {poserTerrasses} from './terrasses.js';

export function buildInterior(ctx){
  const {station,rnd,canvasTex,addFill,ANISO,fillU}=ctx;
  const TAU=Math.PI*2;
  const root=new THREE.Group();root.name='interior';station.add(root);
  const nightList=[];let lampMat=null;
  const B=new THREE.Matrix4(),M=new THREE.Matrix4(),_t=new THREE.Vector3(),_u=new THREE.Vector3(),_a=new THREE.Vector3(0,-1,0),_sc=new THREE.Vector3();
  function frameAt(s,y,lift){const phi=s/FLOOR,c=Math.cos(phi),sn=Math.sin(phi);_t.set(-sn,0,c);_u.set(-c,0,-sn);B.makeBasis(_t,_u,_a);B.setPosition(c*(FLOOR-lift),y,sn*(FLOOR-lift));return B;}
  function mtx(s,y,lift,sx,sy,sz,rot=0){M.makeRotationY(rot);M.scale(_sc.set(sx,sy,sz));return M.premultiply(frameAt(s,y,lift));}
  const tl=new THREE.TextureLoader();
  const T=(url,srgb,rx=1,ry=1)=>{const t=tl.load(url);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=ANISO;if(srgb)t.colorSpace=THREE.SRGBColorSpace;t.repeat.set(rx,ry);return t;};

  // ---------- collision world ----------
  const NB=Math.ceil(C/16),grid=Array.from({length:NB},()=>[]),wk=k=>((k%NB)+NB)%NB;
  function addRect(s0,s1,y0,y1,h,b=-99){const len=s1-s0;s0=wrapS(s0);const o={t:0,m:s0+len/2,hs:len/2,y0,y1,h,b};for(let k=Math.floor(s0/16);k<=Math.floor((s0+len)/16);k++)grid[wk(k)].push(o);return o;}
  function addCirc(s,y,r,h,b=-99){s=wrapS(s);const o={t:1,s,y,r,h,b};for(let k=Math.floor((s-r)/16);k<=Math.floor((s+r)/16);k++)grid[wk(k)].push(o);return o;}
  // ramp: a stair flight seen by the walker as an inclined plane from (sa,ha) to (sb,hb), sa<sb
  function addRamp(sa,sb,y0,y1,ha,hb){const len=sb-sa,m=wrapS(sa+len/2);const o={t:2,m,hs:len/2,y0,y1,ha,hb,h:Math.max(ha,hb),b:Math.min(ha,hb)-0.3};
    for(let k=Math.floor((m-len/2)/16);k<=Math.floor((m+len/2)/16);k++)grid[wk(k)].push(o);}
  // oriented ramp (city walkways and stairs, any direction): rectangle centred on (s, y), axis (ux, uy), half length hl,
  // half width hw, rising from ha at −hl to hb at +hl; b: its underside (the walker passes below); mur: a solid block
  // (a building), kept at the walker's full radius instead of the few centimetres of a ramp's edge
  function addPente(as,ay,bs,by,hw,ha,hb,b=Math.min(ha,hb)-0.3,mur=false){const ds=bs-as,dy=by-ay,L=Math.hypot(ds,dy)||1e-6,s=wrapS(as+ds/2);
    const o={t:3,s,y:ay+dy/2,ux:ds/L,uy:dy/L,hl:L/2,hw,ha,hb,h:Math.max(ha,hb),b,mur},es=Math.abs(o.ux)*o.hl+Math.abs(o.uy)*hw;
    for(let k=Math.floor((s-es)/16);k<=Math.floor((s+es)/16);k++)grid[wk(k)].push(o);return o;}
  const locP=(o,s,y)=>{const a=dS(s,o.s),c=y-o.y;return [a*o.ux+c*o.uy,-a*o.uy+c*o.ux];};
  const topH=(o,s,y)=>o.t===2?o.ha+(o.hb-o.ha)*Math.min(1,Math.max(0,(dS(s,o.m)+o.hs)/(2*o.hs)))
    :o.t===3?o.ha+(o.hb-o.ha)*Math.min(1,Math.max(0,(locP(o,s,y)[0]+o.hl)/(2*o.hl))):o.h;
  function each(s,fn){const k=Math.floor(wrapS(s)/16);for(let i=-1;i<=1;i++)for(const o of grid[wk(k+i)])if(fn(o))return true;return false;}
  function hit(o,s,y,rad){if(o.t===3){const [u,v]=locP(o,s,y);return Math.abs(u)<o.hl+rad&&Math.abs(v)<o.hw+rad;}if(o.t!==1)return Math.abs(dS(s,o.m))<o.hs+rad&&y>o.y0-rad&&y<o.y1+rad;return Math.hypot(dS(s,o.s),y-o.y)<o.r+rad;}
  const free=(s,y,r)=>!each(s,o=>hit(o,s,y,r));
  const free0=(s,y,r,h)=>!each(s,o=>o.h>h+0.2&&o.b<h+2&&hit(o,s,y,r));   // libre à la hauteur h (toits)
  // obstacles that older versions of the monorail leave on the city station forecourts (§ 3), still declared by life.js:
  // the piers the station's frame replaced (r 0.65 on the track axis, within ±37 m) and the old access tower (r 2.2 at
  // Δs +34 m, Δy −6.5 m). The new columns (r 0.45) and lift tower (r 2.6) of gare_ville.glb are left alone.
  function clearForecourts(){const gone=new Set();
    for(const L of grid)for(let i=L.length-1;i>=0;i--){const o=L[i];if(o.t!==1)continue;const dy=o.y-MONO_Y;
      for(const g of GARES){const d=dS(o.s,g);
        if((Math.abs(o.r-0.65)<1e-6&&Math.abs(dy)<0.01&&Math.abs(d)<37)||(Math.abs(o.r-2.2)<1e-6&&Math.abs(dy+6.5)<0.01&&Math.abs(d-34)<0.5)){L.splice(i,1);gone.add(o);break;}}}
    return gone.size;}
  const world={C,L:C/24,
    groundAt(s,y,h){let g=heightAt(s,y);each(s,o=>{const oh=topH(o,s,y);if(oh<=h+0.6&&oh>g&&hit(o,s,y,0))g=oh;return false;});return g;},
    blocked(s,y,h,rad,walk){
      const g=heightAt(s,y);if(g>h+1.1||world.mobile?.(s,y,h,rad))return true;
      if(walk&&g<WATER-0.6&&!each(s,o=>Math.abs(topH(o,s,y)-h)<0.7&&hit(o,s,y,0)))return true;
      return each(s,o=>h+0.6<topH(o,s,y)&&h>o.b-1.7&&hit(o,s,y,o.t===2||(o.t===3&&!o.mur)?Math.min(rad,0.1):rad));
    },
    // obstacles fixes à la hauteur h, rangés par cases de 4 m : même réponse que blocked, bien plus vite (passants.js)
    indexSol(h){const m=new Map(),K=4,NS=Math.ceil(C/K),cle=(i,j)=>(((i%NS)+NS)%NS)*4096+j+2048;
      for(const o of new Set(grid.flat())){if(!(h+0.6<o.h&&h>o.b-1.7))continue;const c=o.t===1||o.t===3?o.s:o.m,es=o.t===1?o.r:o.t===3?Math.abs(o.ux)*o.hl+Math.abs(o.uy)*o.hw:o.hs,
          y0=o.t===1?o.y-o.r:o.t===3?o.y-Math.abs(o.uy)*o.hl-Math.abs(o.ux)*o.hw:o.y0,y1=o.t===1?o.y+o.r:o.t===3?o.y+Math.abs(o.uy)*o.hl+Math.abs(o.ux)*o.hw:o.y1;
        for(let i=Math.floor((c-es-0.5)/K);i<=Math.floor((c+es+0.5)/K);i++)for(let j=Math.floor((y0-0.5)/K);j<=Math.floor((y1+0.5)/K);j++){const k=cle(i,j);let l=m.get(k);if(!l)m.set(k,l=[]);l.push(o);}}
      return (s,y,rad)=>{const l=m.get(cle(Math.floor(wrapS(s)/K),Math.floor(y/K)));if(l)for(const o of l)if(h+0.6<topH(o,s,y)&&hit(o,s,y,o.t===2||(o.t===3&&!o.mur)?Math.min(rad,0.1):rad))return true;return false;};},
    inCanal:()=>false,
    inTube:(rho,y)=>Math.hypot(rho-R,y)<TUBE-6
  };

  // ---------- terrain, water, grass ----------
  const plan=planCity();
  cityCollide(plan,addPente);
  const terrain=buildTerrain({parent:root,ANISO,fillU,hook:(s,y,o)=>cityGround(s,y,o,plan)});
  const flora=createFlora({ANISO,addCirc});
  const lathe=(pts,segs=720,s0=null,s1=null)=>s0===null?new THREE.LatheGeometry(pts.map(p=>new THREE.Vector2(p[0],p[1])),segs)
    :new THREE.LatheGeometry(pts.map(p=>new THREE.Vector2(p[0],p[1])),segs,Math.PI/2-s1/FLOOR,(s1-s0)/FLOOR);
  // cross-section cap: closed polygon in (radius, y), placed at ring abscissa s
  function capGeo(poly,s){const g=new THREE.ShapeGeometry(new THREE.Shape(poly.map(p=>new THREE.Vector2(p[0],p[1])))),p=g.attributes.position,phi=s/FLOOR;
    for(let i=0;i<p.count;i++){const r=p.getX(i),y=p.getY(i);p.setXYZ(i,Math.cos(phi)*r,y,Math.sin(phi)*r);}g.computeVertexNormals();return g;}
  function cap(poly,s,mat){const sh=new THREE.Shape(poly.map(p=>new THREE.Vector2(p[0],p[1])));const g=new THREE.ShapeGeometry(sh);const p=g.attributes.position,phi=s/FLOOR;
    for(let i=0;i<p.count;i++){const r=p.getX(i),y=p.getY(i);p.setXYZ(i,Math.cos(phi)*r,y,Math.sin(phi)*r);}g.computeVertexNormals();const m=new THREE.Mesh(g,mat);m.castShadow=m.receiveShadow=true;root.add(m);}
  // ---------- stair flights: treads, stringers, handrails; walkable as a ramp ----------
  const flights=[];
  const RZ=new THREE.Matrix4(),RS=new THREE.Matrix4();
  function mtxR(s,y,lift,sx,sy,sz,rz){RZ.makeRotationZ(rz);RS.makeScale(sx,sy,sz);return RZ.multiply(RS).premultiply(frameAt(s,y,lift)).clone();}
  // a straight flight along the ring from (s0,h0) to (s0+dir*L,h1), centred on y=yc, width w
  function flight(kind,s0,dir,yc,w,h0,h1,ly0=yc-w/2,ly1=yc+w/2){const rise=h1-h0,L=rise/Math.tan(33*Math.PI/180),n=Math.max(2,Math.round(rise/0.175)),tr=L/n,an=Math.atan2(rise,L)*dir;
    const f={kind,treads:[],side:[],rails:[],posts:[]};
    for(let i=0;i<n;i++){const sc=s0+dir*(i+0.5)*tr,hh=h0+(i+1)*rise/n;f.treads.push(mtx(sc,yc,hh-0.05,tr+0.02,0.1,w).clone());f.treads.push(mtx(s0+dir*(i*tr+0.02),yc,hh-rise/n*0.5,0.04,rise/n,w*0.98).clone());}
    const sm=s0+dir*L/2,hm=(h0+h1)/2,sl=Math.hypot(L,rise);
    for(const e of[-1,1]){f.side.push(mtxR(sm,yc+e*(w/2+0.05),hm-0.25,sl+0.3,0.42,0.1,an));
      f.rails.push(mtxR(sm,yc+e*(w/2+0.02),hm+1.0,sl,0.05,0.05,an));
      for(let i=0;i<=Math.ceil(L/1.6);i++){const u=Math.min(1,i*1.6/L);f.posts.push(mtx(s0+dir*L*u,yc+e*(w/2+0.02),h0+rise*u+0.5,0.045,1.0,0.045).clone());}}
    // landing at the head of the flight with a guard rail at its far end
    const se=s0+dir*L,la=dir>0?se-0.1:se-1.5,lb=la+1.6,lm=(la+lb)/2,lc=(ly0+ly1)/2,lw=ly1-ly0,ge=dir>0?lb:la;
    addRect(la,lb,ly0,ly1,h1,h1-0.4);f.treads.push(mtx(lm,lc,h1-0.08,1.6,0.16,lw).clone());
    addRect(ge-0.08,ge+0.08,ly0,ly1,h1+1.1,h1);f.rails.push(mtx(ge,lc,h1+1.0,0.05,0.05,lw).clone());
    for(const e of[-1,1])f.posts.push(mtx(ge,lc+e*(lw/2-0.03),h1+0.5,0.045,1.0,0.045).clone());
    flights.push(f);const sa=Math.min(s0,se),sb=Math.max(s0,se);addRamp(sa,sb,yc-w/2,yc+w/2,dir>0?h0:h1,dir>0?h1:h0);return L;}
  // landing slab at the head of a farm flight, bridging the sloped stone face to the next field
  const landings=[];
  function landing(se,dir,side,ya,yb,h){const s0=dir>0?se-0.2:se-1.3,s1=s0+1.5,y0=side>0?ya:-yb,y1=side>0?yb:-ya;addRect(s0,s1,y0,y1,h,h-0.4);landings.push(mtx((s0+s1)/2,(y0+y1)/2,h-0.08,1.5,0.16,y1-y0).clone());}
  function buildFlights(){const mats={city:[addFill(new THREE.MeshStandardMaterial({color:0xd3cfc6,roughness:0.75})),addFill(new THREE.MeshStandardMaterial({color:0x3a3f44,metalness:0.6,roughness:0.4}))],
      farm:[addFill(new THREE.MeshStandardMaterial({color:0x9d9483,roughness:0.9})),addFill(new THREE.MeshStandardMaterial({color:0x6f5a44,roughness:0.85}))]};
    const box=new THREE.BoxGeometry(1,1,1);
    if(landings.length)flights.push({kind:'farm',treads:landings,side:[],rails:[],posts:[]});
    for(const kind of['city','farm']){const F=flights.filter(f=>f.kind===kind);if(!F.length)continue;const [stone,metal]=mats[kind];
      for(const [key,mat] of[['treads',stone],['side',stone],['rails',metal],['posts',metal]]){const L=F.flatMap(f=>f[key]);const im=new THREE.InstancedMesh(box,mat,L.length);
        L.forEach((m,i)=>im.setMatrixAt(i,m));im.castShadow=true;im.receiveShadow=true;im.computeBoundingSphere();root.add(im);}}}
  const hullLining=[]; // surfaces lying just under the hull, drawn only from inside the ring (see the garden bands below)
  const hullArc=(a0,a1,side)=>{const pts=[],hr=TUBE-0.4;for(let a=a0;a>=a1;a-=3){const ar=a*Math.PI/180;pts.push([R+hr*Math.cos(ar),side*hr*Math.sin(ar)]);}return pts;};

  // ---------- city: residential terraces on the walls ----------
  // axial position of the hull's inner face at height h above the floor (terraces must stay inside it)
  const hullY=h=>Math.sqrt(Math.max(0,(TUBE-1)*(TUBE-1)-(OFF-h)*(OFF-h)));
  // as many terrace levels as fit under the hull
  const CT0=55,CT1=2*SEC-55;let NCT=0,NAT=0;while(hullY(6*NCT+6)-(TER_C+3*NCT+3)>=2.5)NCT++;while(hullY(3.5*NAT+3.5)-(TER_A+2.4*(NAT+1))>=-1)NAT++;
  const cityStairs=[],farmStairs=[];for(let s=CT0+170;s<CT1-170;s+=330)if(towerD(s,0)>60)cityStairs.push(s);
  const nearStair=(L,s,m)=>L.some(c=>s>c-m&&s<c+m);
  const murCaps=[],murPierre=addFill(new THREE.MeshStandardMaterial({map:T('tex/f/stacked_stone_wall.jpg',true,1/2.6,1/1.4),normalMap:T('tex/f/stacked_stone_wall_nor.jpg',false,1/2.6,1/1.4),color:new THREE.Color(1.35,1.75,2.2),roughness:0.95,side:THREE.DoubleSide})),murRails=[];
  // ivy: hanging strips of leaves (tex/v/lierre.webp) along the crests of the dry-stone walls and over the stone ends of the
  // terraces, all in one mesh. ruban: strip along the ring over the crest of a wall; voile: strip across the ring at s
  const lierres=[];
  const quads=(n,f)=>{const pos=[],uv=[],idx=[];for(let i=0;i<=n;i++){const L=f(i/n),m=L.length;L.forEach((p,j)=>{pos.push(p[0],p[1],p[2]);uv.push(p[3],p[4]);if(i<n&&j<m-1){const v=i*m+j;idx.push(v,v+m,v+1,v+1,v+m,v+m+1);}});}
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(idx);g.computeVertexNormals();lierres.push(g);};
  const ptR=(s,y,h,u,v)=>{const p=s/FLOOR;return [Math.cos(p)*(FLOOR-h),y,Math.sin(p)*(FLOOR-h),u,v];};
  // crest at (|y| = yc, h), wall leaning back by pente metres per metre; H: length of the hanging leaves
  const ruban=(a,b,side,yc,h,pente,H,ph,ep=0.12)=>quads(Math.max(1,Math.round((b-a)/10)),t=>{const s=a+(b-a)*t,u=(s-a)/(2*H)+ph,w=ep+0.07*Math.sin(s*0.7+ph*9);
    return [ptR(s,side*(yc-pente*H*0.86-w),h-H*0.86,u,0),ptR(s,side*(yc-w),h+0.05,u,0.86),ptR(s,side*(yc+0.22),h+0.09,u,1)];});
  const voile=(s,dir,side,y0,y1,h,H,ph)=>{if(y1-y0<0.5)return;quads(Math.max(1,Math.round((y1-y0)/4)),t=>{const y=y0+(y1-y0)*t,u=(y-y0)/(2*H)+ph;
    return [ptR(s+dir*0.3,side*y,h-H*0.9,u,0),ptR(s+dir*0.22,side*y,h+0.06,u,0.9),ptR(s-dir*0.25,side*y,h+0.1,u,1)];});};
  const terraceHomes=[],terraceProps={wall:[],glass:[],cap:[],planter:[],parasol:[],parasolC:[],lounger:[]};
  // murs en terrasses (terrasses.js) : ?terrasses=0 garde l'état d'avant (niveaux pleine longueur, façades provisoires) ;
  // sinon les niveaux finissent en gradins aux deux bouts de la ville (TAP m de moins par niveau, le niveau du dessus
  // devient un jardin jusqu'à la coque) et les modules Blender remplacent les façades une fois le kit chargé
  const MURS=new URLSearchParams(location.search).get('terrasses')!=='0',TAP=MURS?25:0;
  const lvS=k=>CT0+TAP*k,lvE=k=>CT1-TAP*k;
  const boutsPlantes=[];   // foot of each stone end: {s, side, y0 … y1, h}
  const murProv=new THREE.Group();murProv.name='terrasses-provisoires';root.add(murProv);   // retiré quand les modules sont posés
  const murMob={bac:[],transat:[],parasol:[]};
  {
    // terraced housing: individual two-storey homes of varied width, style and colour, some stepping forward;
    // their roofs are the garden terraces of the homes above (paving, planters, parasols, glass balustrades)
    // (fin en gradins : un logement est rogné à [lvS(k), lvE(k)] ; les tirages de rnd restent les mêmes)
    const deckMat=addFill(new THREE.MeshStandardMaterial({map:T('tex/g/concrete_pavers_02_diff.jpg',true,Math.round((CT1-CT0)/2.4),1.25),normalMap:T('tex/g/concrete_pavers_02_nor_gl.jpg',false,Math.round((CT1-CT0)/2.4),1.25),roughness:0.85,side:THREE.DoubleSide}));
    const segs=Math.round((CT1-CT0)/8),colL=2.5+6/Math.tan(33*Math.PI/180);
    const inColumn=s=>cityStairs.some(c=>s>c-3&&s<c+colL+3);
    // a deck strip [a, b] × [y0, y1] (|y|) at height h, textured like the full-length decks (same repeat per metre)
    // (secteur Ville : dalles de béton gris clair ; Bas-Quartiers : pavés, comme avant)
    const deckGeos=[],deckGeosV=[],deckPart=(a,b,y0,y1,h,side)=>{if(b-a<0.5||y1-y0<0.05)return;
      if(a<SEC&&b>SEC){deckPart(a,SEC,y0,y1,h,side);deckPart(SEC,b,y0,y1,h,side);return;}
      const g=lathe([[FLOOR-h,side*y0],[FLOOR-h,side*y1]],Math.max(2,Math.round((b-a)/8)),a,b),uv=g.attributes.uv;
      for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)*(b-a)/2.4,uv.getY(i)*1.25*(y1-y0)/3);(b<=SEC?deckGeosV:deckGeos).push(g);};
    for(const side of[1,-1]){
      const poly=[];
      for(let k=0;k<NCT;k++){
        const yF=side*(TER_C+3*k),h0=6*k,yD=side*Math.min(TER_C+3+3*k+(k===NCT-1?3:0),hullY(h0+6));
        if(!MURS){const dk=new THREE.Mesh(lathe([[FLOOR-h0-6,yF],[FLOOR-h0-6,yD]],segs,CT0,CT1),deckMat);dk.receiveShadow=true;root.add(dk);}
        else{// deck of level k over its own length; where the level above has ended, it runs back to the hull (roof garden)
          const a=lvS(k),b=lvE(k),ay=Math.abs(yF),hy=hullY(h0+6)-0.6;
          if(k===NCT-1)deckPart(a,b,ay,Math.abs(yD),h0+6,side);
          else{deckPart(lvS(k+1),lvE(k+1),ay,ay+3,h0+6,side);deckPart(a,lvS(k+1),ay,hy,h0+6,side);deckPart(lvE(k+1),b,ay,hy,h0+6,side);}}
        poly.push([FLOOR-h0,yF],[FLOOR-h0-6,yF]);if(k===NCT-1)poly.push([FLOOR-6*NCT,yD]);
        // homes along the level
        let s=CT0+0.3;const L0=lvS(k),L1=lvE(k);
        while(s<CT1-1){const w=Math.min(CT1-0.3-s,6+rnd()*9);if(w<3){break;}
          const st0=[1,1,1,1,5,5,4,6,2,3][Math.floor(rnd()*10)],st=s<SEC?0:st0,pal=Math.floor(rnd()*8),near=inColumn(s)||inColumn(s+w);
          const dp=near?0:(rnd()<0.35?(k===0?1.5+rnd()*2:0.6+rnd()*0.6):0);
          const yFront=Math.abs(yF)-dp,ya=side>0?yFront:-(Math.abs(yF)+2.9),yb=side>0?Math.abs(yF)+2.9:-yFront;
          const ca=Math.max(s,L0),cb=Math.min(s+w,L1),keep=cb-ca>=2;   // part of the home within the level's length
          const bay=1.5+rnd()*0.9,seed=rnd()*100,tint=rnd();
          if(keep){terraceHomes.push({s0:ca,w:cb-ca-0.06,y0:ya,y1:yb,base:h0,top:h0+5.97,st,fl:3,bay,seed,tint,pal,k,side,yF:Math.abs(yF),yFront,dp,near});
          // party wall between homes
          if(ca===s)terraceProps.wall.push(mtx(s,side*(yFront-0.25),h0,0.28,6.0,0.5).clone());
          if(dp>0){addRect(ca,cb,side>0?yFront:-Math.abs(yF),side>0?Math.abs(yF):-yFront,h0+6);}}
          // glass balustrade on the terrace edge (left open where the stairs arrive)
          if(!near){if(keep){terraceProps.glass.push(mtx((ca+cb)/2,side*(yFront+0.04),h0+6,cb-ca-0.2,1.05,0.03).clone());
            terraceProps.cap.push(mtx((ca+cb)/2,side*(yFront+0.04),h0+7.05,cb-ca-0.1,0.05,0.07).clone());
            for(const [p,q] of plan.bords.libres(side,ca,cb,v=>v.n>=k+1&&v.b<=k+1))addRect(p,q,side*(yFront+0.04)-0.06,side*(yFront+0.04)+0.06,h0+7.1,h0+6);}
            // garden furniture and plants on the terrace
            const dmid=yFront+1.0;let q=s+0.8;const ok=(a,b)=>keep&&(!MURS||((a+b)/2>=ca&&(a+b)/2<=cb));
            while(q<s+w-0.8){const r=rnd();
              if(r<0.38){const sp=rnd()<0.75?'shrub':'birch',sz=rnd()<0.75?0.5+rnd()*0.3:0.26+rnd()*0.08,tn=0.9+rnd()*0.2;
                if(ok(q,q+1.2)){terraceProps.planter.push(mtx(q+0.6,side*(dmid),h0+6,1.2,0.5,0.6).clone());murMob.bac.push({s:q+0.6,y:side*dmid,h:h0+6});
                  flora.add(sp,q+0.6,side*dmid,sz,tn,undefined,h0+6.45);addRect(q,q+1.2,side*dmid-0.3,side*dmid+0.3,h0+6.5);}q+=2.0;}
              else if(r<0.55){const ro=rnd()*6,c=new THREE.Color([0xf1ece0,0x2f4a63,0xa4472f,0x3d5e3a,0xd7b04a][Math.floor(rnd()*5)]);
                if(ok(q,q+2.3)){terraceProps.parasol.push(mtx(q+1,side*(dmid+0.4),h0+6,1,1,1,ro).clone());terraceProps.parasolC.push(c);murMob.parasol.push({s:q+1,y:side*(dmid+0.4),h:h0+6,rot:ro,c});}q+=3.0;}
              else if(r<0.68){if(ok(q,q+1.8)){const ro=side>0?0:Math.PI;terraceProps.lounger.push(mtx(q+0.9,side*(dmid),h0+6,1,1,1,ro).clone());murMob.transat.push({s:q+0.9,y:side*dmid,h:h0+6,rot:ro});}q+=2.2;}
              else q+=1.5+rnd()*2;}}
          s+=w;}
      }
      poly.push(...hullArc(Math.acos((OFF-6*NCT)/TUBE)*180/Math.PI+3,38,side));
      const capM=new THREE.MeshStandardMaterial({color:0xe9ebea,roughness:0.6,side:THREE.DoubleSide});addFill(capM);
      if(!MURS){cap(poly,CT0,capM);cap(poly,CT1,capM);
        for(let k=0;k<NCT;k++)addRect(CT0,CT1,side>0?TER_C+3*k:-(TER_C+3*NCT+12),side>0?TER_C+3*NCT+12:-(TER_C+3*k),6*k+6);}
      else{// stepped ends: each level closes with its own cross-section (the level's front up to the hull), in dry stone
        // like the farm terraces; a rail across the end of each deck
        for(let k=0;k<NCT;k++){const yF=TER_C+3*k,h0=6*k,pl=[[FLOOR-h0,side*yF],[FLOOR-h0-6,side*yF]];
          for(let i=0;i<=6;i++){const hh=h0+6-i;pl.push([FLOOR-hh,side*(hullY(hh)-0.3)]);}
          murCaps.push(capGeo(pl,lvS(k)),capGeo(pl,lvE(k)));
          for(const [se,dir] of[[lvS(k),-1],[lvE(k),1]]){voile(se,dir,side,yF-0.1,hullY(h0+6)-0.6,h0+6,3.4,k*0.37+(side>0?0:0.5));boutsPlantes.push({s:se+dir*3,dir,side,y0:yF+4,y1:hullY(h0)-2,h:h0});}
          addRect(lvS(k),lvE(k),side>0?yF:-(TER_C+3*NCT+12),side>0?TER_C+3*NCT+12:-yF,h0+6);
          for(const [se,dir] of[[lvS(k),1],[lvE(k),-1]]){const y0=yF,y1=hullY(h0+6)-0.6,yc=side*(y0+y1)/2,sx=se+dir*0.06;
            addRect(sx-0.06,sx+0.06,Math.min(side*y0,side*y1),Math.max(side*y0,side*y1),h0+7.1,h0+6);murRails.push(mtx(sx,yc,h0+6,y1-y0,1.05,0.05,Math.PI/2).clone());}}}
      // gardens on the roof terraces of the stepped ends (private random draws: the shared rnd sequence is unchanged)
      if(MURS){let ga=side>0?0x7a11:0x7a22;const pr=()=>{ga=ga+0x6D2B79F5|0;let t=Math.imul(ga^ga>>>15,1|ga);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};
        const SP=[['olive',0.55,0.25],['cypress',0.6,0.2],['shrub',0.5,0.3],['lavender',0.95,0.3],['birch',0.3,0.08]];
        for(let k=0;k<NCT-1;k++){const h=6*k+6,y0=TER_C+3*k+4,y1=hullY(h)-2.5;if(y1-y0<2)continue;
          for(const [a,b] of[[lvS(k)+2,lvS(k+1)-2],[lvE(k+1)+2,lvE(k)-2]])
            for(let ss=a;ss<b;ss+=4.5)for(let yy=y0+pr()*2;yy<y1;yy+=4+pr()*2){const r=pr(),sp=SP[r<0.3?0:r<0.45?1:r<0.7?2:r<0.92?3:4];
              flora.add(sp[0],ss+(pr()-0.5)*2,side*yy,sp[1]+pr()*sp[2],0.9+pr()*0.2,undefined,h-0.05);}}}
      // (a flight climbs onto the deck of level k: it stops where that level has ended)
      for(const sc of cityStairs){let s0=sc,dir=1;for(let k=0;k<=NCT-1;k++){if(sc-2<lvS(k)+1||sc+colL>lvE(k)-1)break;const yc=side*(TER_C+3*k-0.78);const L=flight('city',s0,dir,yc,1.66,6*k,6*k+6);s0+=dir*L;dir=-dir;}}
    }
    // the stone ends of the levels in one mesh
    if(murCaps.length){const m=new THREE.Mesh(mergeGeometries(murCaps),murPierre);m.castShadow=m.receiveShadow=true;root.add(m);}
    // the stepped decks in one mesh (texture in metres, as on the full-length decks)
    if(deckGeos.length){const m=deckMat.clone();m.map=deckMat.map.clone();m.normalMap=deckMat.normalMap.clone();for(const t of[m.map,m.normalMap]){t.repeat.set(1,1);t.needsUpdate=true;}addFill(m);
      const dk=new THREE.Mesh(mergeGeometries(deckGeos),m);dk.receiveShadow=true;root.add(dk);}
    if(deckGeosV.length){const m=addFill(new THREE.MeshStandardMaterial({map:T('tex/g/concrete_tiles_02_diff.jpg',true,1/1.2,1/1.2),normalMap:T('tex/g/concrete_tiles_02_nor_gl.jpg',false,1/1.2,1/1.2),color:0xd4d6d8,roughness:0.7,side:THREE.DoubleSide}));
      const dk=new THREE.Mesh(mergeGeometries(deckGeosV),m);dk.receiveShadow=true;root.add(dk);}
  }

  // ---------- agriculture: terraced fields on the walls ----------
  const AT0=2*SEC+55,AT1=4*SEC-55;for(let s=AT0+140;s<AT1-140;s+=290)if(towerD(s,0)>60)farmStairs.push(s);
  {
    // dry-stone retaining walls and grassed field terraces
    const stoneM=new THREE.MeshStandardMaterial({map:T('tex/f/stacked_stone_wall.jpg',true,Math.round((AT1-AT0)/2.6),1.4),normalMap:T('tex/f/stacked_stone_wall_nor.jpg',false,Math.round((AT1-AT0)/2.6),1.4),color:new THREE.Color(1.35,1.75,2.2),roughness:0.95,side:THREE.DoubleSide});addFill(stoneM);
    const soilM=addFill(new THREE.MeshStandardMaterial({map:T('tex/g/grass_ground_diff.jpg',true,Math.round((AT1-AT0)/2.5),0.55),normalMap:T('tex/g/grass_ground_nor_gl.jpg',false,Math.round((AT1-AT0)/2.5),0.55),color:new THREE.Color(0.82,1.42,0.86),roughness:0.95,side:THREE.DoubleSide}));
    const segs=Math.round((AT1-AT0)/8);
    for(const side of[1,-1]){
      const poly=[];
      for(let k=0;k<NAT;k++){
        const yF=side*(TER_A+2.4*k),yT=side*(TER_A+2.4*k+1.1),h0=3.5*k,yD=side*Math.min(TER_A+2.4*(k+1)+(k===NAT-1?3:0),hullY(h0+3.5));
        poly.push([FLOOR-h0,yF],[FLOOR-h0-3.5,yT]);if(k===NAT-1)poly.push([FLOOR-3.5*NAT,yD]);
        const f=new THREE.Mesh(lathe([[FLOOR-h0,yF],[FLOOR-h0-3.5,yT]],segs,AT0,AT1),stoneM);f.castShadow=f.receiveShadow=true;root.add(f);
        ruban(AT0,AT1,side,TER_A+2.4*k+1.1,h0+3.5,1.1/3.5,1.7+0.5*Math.sin(k*2.1),k*0.31+(side>0?0:0.5));
        for(const [se,dir] of[[AT0,-1],[AT1,1]])voile(se,dir,side,TER_A+2.4*k+0.9,hullY(h0+3.5)-0.3,h0+3.5,3.4,k*0.43);
        const d=new THREE.Mesh(lathe([[FLOOR-h0-3.5,yT],[FLOOR-h0-3.5,yD]],segs,AT0,AT1),soilM);d.receiveShadow=true;root.add(d);
        // each terrace is planted in plots: vines on posts, lavender, olive trees, cypress windbreaks, vegetable rows
        const yc=side*(TER_A+2.4*k+1.75),hp=h0+3.5-0.05;let s=AT0+2;
        while(s<AT1-2){const len=40+rnd()*90,crop=rnd(),e=Math.min(AT1-2,s+len);
          for(let q=s;q<e;){if(nearStair(farmStairs,q,9)){q+=1;continue;}
            if(crop<0.42){flora.add('vine',q,yc+(rnd()-0.5)*0.1,0.9+rnd()*0.2,0.9+rnd()*0.2,(rnd()-0.5)*0.2,hp);q+=1.8;}
            else if(crop<0.66){flora.add('lavender',q,yc+(rnd()-0.5)*0.2,0.95+rnd()*0.3,0.9+rnd()*0.2,undefined,hp);q+=1.2;}
            else if(crop<0.8){flora.add('olive',q,yc,0.55+rnd()*0.25,0.9+rnd()*0.15,undefined,hp);q+=5+rnd()*2;}
            else if(crop<0.86){flora.add('cypress',q,yc,0.6+rnd()*0.2,0.9+rnd()*0.15,undefined,hp);q+=3.2;}
            else{if(rnd()<0.6)flora.add('shrub',q,yc+(rnd()-0.5)*0.3,0.35+rnd()*0.2,0.95+rnd()*0.15,undefined,hp);q+=1.4;}}
          s=e+1.5;}
      }
      for(let k=0;k<NAT;k++)addRect(AT0,AT1,side>0?TER_A+2.4*k+0.55:-(TER_A+2.4*NAT+12),side>0?TER_A+2.4*NAT+12:-(TER_A+2.4*k+0.55),3.5*k+3.5);
      for(const sc of farmStairs){let s0=sc,dir=1;for(let k=0;k<NAT;k++){const yF=TER_A+2.4*k,yc=side*(yF-0.62);const L=flight('farm',s0,dir,yc,1.05,3.5*k,3.5*k+3.5,side>0?yF-1.15:-(yF+0.75),side>0?yF+0.75:-(yF-1.15));s0+=dir*L;dir=-dir;}}
      poly.push(...hullArc(Math.acos((OFF-3.5*NAT)/TUBE)*180/Math.PI+5,38,side));cap(poly,AT0,stoneM);cap(poly,AT1,stoneM);
    }
  }

  // ---------- hanging gardens between the walls and the glass ----------
  {
    // face intérieure de la coque au-dessus des terrasses : habillage de panneaux métalliques (gris acier, joints, couples
    // de structure tous les 50 m, rangées de hublots éclairés), à la place des anciennes bandes de gazon
    let ga=0x5eed;const gRnd=()=>{ga=ga+0x6D2B79F5|0;let t=Math.imul(ga^ga>>>15,1|ga);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};
    const gT=canvasTex(1024,256,(x,w,h)=>{x.fillStyle='#5d636a';x.fillRect(0,0,w,h);
      const pw=w/8,ph=h/4;
      for(let i=0;i<8;i++)for(let j=0;j<4;j++){const v=0.86+gRnd()*0.22,c=Math.round(93*v),c2=Math.round(99*v),c3=Math.round(106*v);
        x.fillStyle=`rgb(${c},${c2},${c3})`;x.fillRect(i*pw+2,j*ph+2,pw-4,ph-4);
        const g=x.createLinearGradient(0,j*ph,0,(j+1)*ph);g.addColorStop(0,'rgba(255,255,255,0.06)');g.addColorStop(1,'rgba(0,0,0,0.08)');x.fillStyle=g;x.fillRect(i*pw+2,j*ph+2,pw-4,ph-4);}
      x.fillStyle='rgba(20,22,26,0.9)';for(let i=0;i<=8;i++)x.fillRect(i*pw-1,0,2,h);for(let j=0;j<=4;j++)x.fillRect(0,j*ph-1,w,2);
      x.fillStyle='#2e3238';x.fillRect(0,0,22,h);x.fillStyle='#8a9098';x.fillRect(22,0,3,h);x.fillStyle='#1c1f23';x.fillRect(25,0,4,h);   // couple
      for(let j=0;j<4;j++)for(let i=0;i<8;i++)if(gRnd()<0.18){x.fillStyle='rgba(255,236,200,0.85)';x.fillRect(i*pw+pw*0.4,j*ph+ph*0.42,pw*0.2,ph*0.16);}
      for(let k=0;k<200;k++){x.fillStyle=`rgba(0,0,0,${0.03+gRnd()*0.05})`;x.fillRect(gRnd()*w,gRnd()*h,1+gRnd()*30,1+gRnd()*2);}});
    for(let i=0;i<4180;i++)rnd();   // même consommation du hasard commun que l'ancienne texture de gazon : la suite ne bouge pas
    const gm=new THREE.MeshStandardMaterial({color:new THREE.Color(1.8,1.78,1.72),map:gT,roughness:0.55,metalness:0.55,side:THREE.DoubleSide});addFill(gm);
    const glow=new THREE.MeshBasicMaterial({color:new THREE.Color(2.6,2.3,1.9)});
    // these bands lie less than a metre under the hull: seen from kilometres outside, the depth buffer can no longer
    // tell them from it and the green shows through in patches, so they are only drawn from inside the ring (hullLining)
    // the lining starts below the upper edge of the terrain (|y| = HALF): no bare strip of hull between the two
    const g0=Math.acos((OFF-28.5)/TUBE)*180/Math.PI,gH=Math.acos((OFF-3.5*NAT)/TUBE)*180/Math.PI-5,gr=TUBE-0.9,gl=TUBE-1.1;
    gT.repeat.set(300,5*(108.5-g0)/(108.5-gH));   // same panel size
    for(const side of[1,-1]){const pts=[];for(let a=g0;a<=108.5;a+=1.5){const ar=a*Math.PI/180;pts.push([R+gr*Math.cos(ar),side*gr*Math.sin(ar)]);}
      const band=new THREE.Mesh(lathe(pts,960),gm);root.add(band);const ar=108.8*Math.PI/180;
      const strip=new THREE.Mesh(lathe([[R+gl*Math.cos(ar),side*gl*Math.sin(ar)],[R+gl*Math.cos(ar+0.006),side*gl*Math.sin(ar+0.006)]],960),glow);root.add(strip);
      hullLining.push(band,strip);}
    // couples de structure en relief sous chaque couple peint de l'habillage (tous les C/300 m), rampes de lumière
    // le long de la coque ; dessinés de l'intérieur seulement, comme l'habillage (pas avec ?terrasses=0)
    if(MURS){const gi=TUBE-1.5,go=TUBE-0.85,hw=0.55,P=[];
      for(const side of[1,-1])for(let a=g0;a<108.5;a+=3){const a1=Math.min(108.5,a+3),A=[a,a1].map(x=>x*Math.PI/180);
        const q=(g,ar,z)=>[R+g*Math.cos(ar),side*g*Math.sin(ar),z],f=(p0,p1,p2,p3)=>{side>0?P.push(...p0,...p1,...p2,...p0,...p2,...p3):P.push(...p0,...p2,...p1,...p0,...p3,...p2);};
        f(q(gi,A[0],-hw),q(gi,A[1],-hw),q(gi,A[1],hw),q(gi,A[0],hw));
        f(q(gi,A[0],hw),q(gi,A[1],hw),q(go,A[1],hw),q(go,A[0],hw));
        f(q(go,A[0],-hw),q(go,A[1],-hw),q(gi,A[1],-hw),q(gi,A[0],-hw));}
      const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(P,3));g.computeVertexNormals();
      const rm=addFill(new THREE.MeshStandardMaterial({color:0x4e545b,metalness:0.6,roughness:0.42,side:THREE.DoubleSide}));
      const per=C/300,n=300,ribs=new THREE.InstancedMesh(g,rm,n),Mr=new THREE.Matrix4();
      for(let j=0;j<n;j++){const s=FLOOR*Math.PI/2-(j+0.013)*per;ribs.setMatrixAt(j,Mr.makeRotationY(-s/FLOOR));}
      ribs.computeBoundingSphere();ribs.receiveShadow=true;root.add(ribs);hullLining.push(ribs);
      const ramp=new THREE.MeshBasicMaterial({color:new THREE.Color(1.5,1.4,1.2)});
      for(const side of[1,-1])for(const deg of[76,94]){const ar=deg*Math.PI/180,g2=TUBE-1.6;
        const m=new THREE.Mesh(lathe([[R+g2*Math.cos(ar),side*g2*Math.sin(ar)],[R+g2*Math.cos(ar+0.004),side*g2*Math.sin(ar+0.004)]],960),ramp);root.add(m);hullLining.push(m);}}
  }

  // ---------- bords fondus dans la ville (city.js, bordsVille) : obstacles des volumes adossés, toits et placettes plantés ----------
  const mobBords=[];
  if(MURS){let g=0x3b0d;const pr=()=>{g=g+0x6D2B79F5|0;let t=Math.imul(g^g>>>15,1|g);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};
    const {V,P}=plan.bords,rs=(s0,s1,side,a,b,h,b0)=>addRect(s0,s1,side>0?a:-b,side>0?b:-a,h,b0),pose=(nom,s,y,h,rot,r,hh)=>{mobBords.push({nom,s,y,h,rot});addCirc(s,y,r,h+hh,h);};
    const dedans=(v,s,a,h)=>V.some(w=>w!==v&&w.side===v.side&&s>w.s0-0.5&&s<w.s1+0.5&&a>TER_C-w.d-0.5&&6*w.n>h+0.1&&6*w.b<h+3);
    for(const v of V){const {side,s0,s1,d,b,n}=v,y0=TER_C-d,y1=TER_C+3*(n-1),h=6*n;rs(s0,s1,side,y0,y1+0.4,h,b?6*b:-5);
      // garde-corps : rive et deux flancs (ouverts vers un volume voisin de même hauteur)
      rs(s0,s1,side,y0,y0+0.12,h+1.1,h);
      for(const [x,dx] of[[s0,-0.4],[s1,0.4]]){const w=V.find(w=>w!==v&&w.side===side&&x+dx>w.s0&&x+dx<w.s1&&w.n===n);rs(x-0.06,x+0.06,side,y0,w?Math.max(y0,TER_C-w.d):y1,h+1.1,h);}
      if(b){for(const p of piliersPont(v))for(let j=0;j<b;j++)addCirc(p[0],side*p[1],0.42,6*j+5.7,6*j-0.5);}
      // toit : bacs plantés, parasols, pergola
      if(d>=5&&n<9){const L=y1-y0,m=Math.floor((s1-s0)*L/17);for(let i=0;i<m;i++){const s=s0+1.6+pr()*(s1-s0-3.2),a=y0+1.3+pr()*Math.max(0.1,L-3),y=side*a,q=pr(),ro=pr()*6.28;
          if(!free0(s,y,1.3,h)||dedans(v,s,a,h))continue;
          if(q<0.62){pose('p_bac',s,y,h,pr()<0.5?0:Math.PI/2,0.45,0.6);const sp=pr();flora.add(sp<0.6?'shrub':sp<0.8?'olive':'birch',s,y,sp<0.6?0.5+pr()*0.3:sp<0.8?0.42:0.3+pr()*0.08,0.9+pr()*0.2,ro,h+0.45);}
          else if(q<0.82)mobBords.push({nom:'p_parasol',s,y,h,rot:ro,c:[0xf1ece0,0x2f4a63,0xa4472f,0x3d5e3a,0xd7b04a][Math.floor(pr()*5)]});
          else if(q<0.93)mobBords.push({nom:'p_transat',s,y,h,rot:ro});
          else if(L>5&&s-s0>2&&s1-s>2&&a-y0>2&&y1-a>2)pose('p_pergola',s,y,h,0,0.1,0.1);}}}
    // placettes : arbres en banquettes rondes, bosquets sur les pelouses, parasols
    for(const p of P){const {side,s0,s1,d,jardin}=p;if(d<7)continue;const A=(s1-s0)*d,n=Math.round(A/(jardin?26:48));
      for(let i=0;i<n;i++){const s=s0+1.8+pr()*(s1-s0-3.6),a=TER_C-d+2+pr()*Math.max(0.1,d-6),y=side*a,q=pr(),ro=pr()*6.28;if(plan.streetD(s,y)<2)continue;
        if(jardin&&plan.bords.pelouse(s,y)>0.8){if(!free(s,y,1.1))continue;const sp=q<0.3?'maple':q<0.5?'birch':q<0.62?'olive':'shrub';flora.add(sp,s,y,sp==='shrub'?0.6+pr()*0.5:0.6+pr()*0.3,0.88+pr()*0.24,ro);if(sp!=='shrub')addCirc(s,y,0.3,4);}
        else if(q<0.6){if(!free(s,y,2.4))continue;pose('p_banquette',s,y,0,0,1.75,0.45);flora.add(pr()<0.6?'maple':'birch',s,y,0.6+pr()*0.25,0.9+pr()*0.2,ro,0.5);addCirc(s,y,0.3,4);}
        else if(q<0.85){if(!free(s,y,1.6))continue;mobBords.push({nom:'p_parasol',s,y,h:0,rot:ro,c:[0xa4472f,0x2f4a63,0xd7b04a][Math.floor(pr()*3)]});addCirc(s,y,0.5,0.75);}
        else{if(!free(s,y,2.4))continue;pose('p_pergola',s,y,0,0,0.1,0.1);for(const x of[-1.5,1.5])for(const z of[-1.3,1.3])addCirc(s+x,y+z,0.1,2.6);}}}
  }

  // ---------- city ----------
  const city=buildCity({root,plan,mtx,addFill,flora,free,addCirc,addRect,addPente,canvasTex,T,fillU,rnd,ANISO});
  buildCanal({plan,root,mtx,addFill,addRect,addRamp,addCirc,canvasTex,rnd});
  city.facadeMesh(terraceHomes,murProv);
  if(MURS){const V=plan.bords.V,im=new THREE.InstancedMesh(new THREE.BoxGeometry(1,1,1),addFill(new THREE.MeshStandardMaterial({color:0x8a8d90,roughness:0.8})),V.length);   // volumes adossés, sans les modules
    V.forEach((v,i)=>{const y0=TER_C-v.d,y1=TER_C+3*(v.n-1),h=6*(v.n-v.b);im.setMatrixAt(i,mtx((v.s0+v.s1)/2,v.side*(y0+y1)/2,6*v.b+h/2,v.s1-v.s0,h,y1-y0,0));});im.frustumCulled=false;im.receiveShadow=true;murProv.add(im);}
  {const box=new THREE.BoxGeometry(1,1,1).translate(0,0.5,0),propMeshes=[];
    const mk=(geo,mat,L,cols)=>{if(!L.length)return;const im=new THREE.InstancedMesh(geo,mat,L.length);L.forEach((m,i)=>{im.setMatrixAt(i,m);if(cols)im.setColorAt(i,cols[i]);});im.castShadow=im.receiveShadow=true;im.computeBoundingSphere();im.layers.set(1);im.userData.noAO=true;murProv.add(im);propMeshes.push(im);return im;};
    const white=addFill(new THREE.MeshStandardMaterial({color:0xeceae4,roughness:0.6})),steel=addFill(new THREE.MeshStandardMaterial({color:0x3a3f44,metalness:0.6,roughness:0.4}));
    const glass=new THREE.MeshStandardMaterial({color:0xcfe3ea,metalness:0.1,roughness:0.05,transparent:true,opacity:0.25,depthWrite:false,side:THREE.DoubleSide});
    mk(box,white,terraceProps.wall);const gl=mk(box,glass,terraceProps.glass);if(gl)gl.castShadow=false;mk(box,steel,terraceProps.cap);
    mk(box,addFill(new THREE.MeshStandardMaterial({color:0x9a9389,roughness:0.85})),terraceProps.planter);
    const parG=mergeGeometries([new THREE.ConeGeometry(1.3,0.4,10,1,true).translate(0,2.35,0)]),poleG=mergeGeometries([new THREE.CylinderGeometry(0.03,0.03,2.3,5).translate(0,1.15,0),new THREE.CylinderGeometry(0.4,0.4,0.04,14).translate(0.9,0.72,0),new THREE.CylinderGeometry(0.04,0.04,0.72,5).translate(0.9,0.36,0)]);
    mk(parG,addFill(new THREE.MeshStandardMaterial({color:0xffffff,roughness:0.9,side:THREE.DoubleSide})),terraceProps.parasol,terraceProps.parasolC);mk(poleG,steel,terraceProps.parasol);
    const loungeG=mergeGeometries([new THREE.BoxGeometry(1.8,0.08,0.65).translate(0,0.32,0),new THREE.BoxGeometry(0.6,0.08,0.65).rotateZ(0.7).translate(-0.95,0.52,0),new THREE.BoxGeometry(0.06,0.3,0.6).translate(0.8,0.15,0),new THREE.BoxGeometry(0.06,0.3,0.6).translate(-0.7,0.15,0)]);
    mk(loungeG,addFill(new THREE.MeshStandardMaterial({color:0xb49a78,roughness:0.8})),terraceProps.lounger);
    // terrace furniture is only drawn near the viewer
    for(const im of propMeshes)chunkify(im,48,im.material.transparent?500:650);
    // rails across the ends of the decks (stepped ends of the city, kept with the modules)
    if(murRails.length){const g=new THREE.InstancedMesh(box,glass,murRails.length),c=new THREE.InstancedMesh(box,steel,murRails.length);
      murRails.forEach((m,i)=>{g.setMatrixAt(i,m);c.setMatrixAt(i,m.clone().multiply(new THREE.Matrix4().makeTranslation(0,1,0).multiply(new THREE.Matrix4().makeScale(1,0.05/1.05,1.4))));});
      for(const x of[g,c]){x.computeBoundingSphere();x.layers.set(1);root.add(x);}c.castShadow=true;}}

  // ---------- bridges ----------
  {
    const stone=new THREE.MeshStandardMaterial({color:0xd9d6cf,roughness:0.6});addFill(stone);
    const plank=canvasTex(256,256,(x,w,h)=>{x.fillStyle='#7a5a3e';x.fillRect(0,0,w,h);for(let i=0;i<16;i++){x.fillStyle=`rgb(${100+rnd()*40|0},${70+rnd()*30|0},${48+rnd()*20|0})`;x.fillRect(0,i*16+1,w,14);}
      for(let i=0;i<300;i++){x.fillStyle='rgba(40,25,15,0.25)';x.fillRect(rnd()*w,rnd()*h,20+rnd()*40,1);}});
    const wood=new THREE.MeshStandardMaterial({map:plank,roughness:0.85});addFill(wood);
    const list=[];
    for(let s=CT0+70;s<CT1-40;s+=118)list.push([s,6,stone]);
    for(const o of[0.25,0.65,1.1,1.55])list.push([2*SEC+o*SEC,3.4,wood]);
    for(const o of[0.2,1.27,1.86])list.push([4*SEC+o*SEC,2.6,wood]);
    const box=new THREE.BoxGeometry(1,1,1),km=new Map(),lot=s=>{const k=Math.floor(s/1000);let g=km.get(k);if(!g){km.set(k,g=new THREE.Group());root.add(g);}return g;}; // merged per km (fusion.js)
    // un pont piéton que double le pont d'une rue n'est pas construit ; ses obstacles restent posés, inertes (free() inchangé)
    const gardes=pontsPietons(plan);
    for(const [s,w,mat] of list){const z=zoneW(s),yr=riverY(s),span=riverHalf(z,s)*2+3;if(towerD(s,yr)<30)continue;
      if(mat===stone&&!gardes.includes(s)){for(const e of[-1,1])addRect(s+e*(w/2-0.1)-0.12,s+e*(w/2-0.1)+0.12,yr-span/2,yr+span/2,-1e3);addRect(s-w/2,s+w/2,yr-span/2,yr+span/2,-1e3);continue;}
      const deck=new THREE.Mesh(box,mat);deck.matrixAutoUpdate=false;deck.matrix.copy(mtx(s,yr,-0.15,w,0.6,span));deck.receiveShadow=deck.castShadow=true;lot(s).add(deck);
      for(const e of[-1,1]){const rl=new THREE.Mesh(box,mat);rl.matrixAutoUpdate=false;rl.matrix.copy(mtx(s+e*(w/2-0.1),yr,0.6,0.12,0.9,span));rl.castShadow=true;lot(s).add(rl);
        addRect(s+e*(w/2-0.1)-0.12,s+e*(w/2-0.1)+0.12,yr-span/2,yr+span/2,1.15,-0.2);}
      addRect(s-w/2,s+w/2,yr-span/2,yr+span/2,0.15,-3);}
    for(const g of km.values())fusionner(g);
  }

  // ---------- agriculture: greenhouses, barns ----------
  {
    const glassM=new THREE.MeshStandardMaterial({color:0xd8e6ea,metalness:0.1,roughness:0.08,transparent:true,opacity:0.22,side:THREE.DoubleSide,depthWrite:false});
    const frameM=new THREE.MeshStandardMaterial({color:0xe9ecec,metalness:0.4,roughness:0.4});addFill(frameM);
    const plantM=new THREE.MeshStandardMaterial({color:0x3f6e2a,roughness:0.9});addFill(plantM);
    const woodT=canvasTex(256,256,(x,w,h)=>{x.fillStyle='#6b4a32';x.fillRect(0,0,w,h);for(let i=0;i<32;i++){x.fillStyle=`rgb(${90+rnd()*40|0},${60+rnd()*25|0},${40+rnd()*15|0})`;x.fillRect(i*8+1,0,6,h);}});
    woodT.repeat.set(4,1);const barnM=new THREE.MeshStandardMaterial({map:woodT,roughness:0.85});addFill(barnM);
    const roofM=new THREE.MeshStandardMaterial({color:0x3a3f44,metalness:0.6,roughness:0.45});addFill(roofM);
    const vault=new THREE.CylinderGeometry(6.2,6.2,40,28,1,true,-Math.PI/2,Math.PI).rotateZ(-Math.PI/2).rotateX(-Math.PI/2);
    const arch=new THREE.TorusGeometry(6.25,0.09,5,24,Math.PI).rotateY(Math.PI/2);
    const endG=new THREE.CircleGeometry(6.2,24,0,Math.PI).rotateY(Math.PI/2);
    const box=new THREE.BoxGeometry(1,1,1).translate(0,0.5,0);
    const prism=new THREE.CylinderGeometry(1,1,1,3,1).rotateX(Math.PI/2).rotateZ(Math.PI/2);
    const gh=[],barns=[];
    for(let cs=Math.ceil((2*SEC+80)/56);cs<Math.floor((4*SEC-80)/56);cs++)for(let cy=0;cy<NROW;cy++){
      const s=cs*56+28,y=cy*21-FROW+10.5,f=field(s,y),z=zoneW(s);if(z.a<0.95||towerD(s,y)<34)continue;
      if(Math.abs(y-riverY(s))<riverHalf(z,s)+13||Math.abs(riverY(s-20)-y)<riverHalf(z,s)+13||Math.abs(riverY(s+20)-y)<riverHalf(z,s)+13)continue;
      if(Math.abs(y-MONO_Y)<9)continue;
      if(f.type===6){const hg=Math.min(...[-20,0,20].flatMap(a=>[-6,0,6].map(b=>heightAt(s+a,y+b))));gh.push(frameAt(s,y,hg).clone());addRect(s-20,s+20,y-6.3,y+6.3,hg+6.3,-1);}
      else if(f.type===4&&hash2(cs,cy+50)<0.22){const hb=heightAt(s,y);barns.push(frameAt(s,y,hb-0.1).clone());addRect(s-8,s+8,y-4.5,y+4.5,hb+9);}
    }
    // all greenhouses and barns share a handful of instanced meshes
    const archesG=mergeGeometries(Array.from({length:11},(_,k)=>arch.clone().translate(-20+k*4,0,0)));
    const endsG=mergeGeometries([endG.clone().translate(-20,0,0),endG.clone().translate(20,0,0)]);
    const rowsG=mergeGeometries([-2,-1,0,1,2].map(r=>box.clone().scale(37,0.7,1.1).translate(0,0,r*2.2)));
    const barnG=box.clone().scale(16,6,9),roofG=prism.clone().scale(16.6,3.2,5.6).translate(0,6.8,0);
    const inst=(geo,mat,L,sh)=>{if(!L.length)return;const im=new THREE.InstancedMesh(geo,mat,L.length);L.forEach((m,i)=>im.setMatrixAt(i,m));im.castShadow=sh;im.receiveShadow=true;im.computeBoundingSphere();root.add(im);};
    inst(vault,glassM,gh,false);inst(endsG,glassM,gh,false);inst(archesG,frameM,gh,true);inst(rowsG,plantM,gh,true);inst(barnG,barnM,barns,true);inst(roofG,roofM,barns,true);
  }

  // ---------- agriculture: pasture fences, hay bales ----------
  const farmProps=[];
  {
    const postG=new THREE.BoxGeometry(0.12,1.25,0.12).translate(0,0.62,0),railG=new THREE.BoxGeometry(1,0.09,0.05);
    const woodM=new THREE.MeshStandardMaterial({color:0x7b6249,roughness:0.9});addFill(woodM);
    const posts=[],rails=[],bales=[];
    for(let cs=Math.ceil((2*SEC+80)/56);cs<Math.floor((4*SEC-80)/56);cs++)for(let cy=0;cy<NROW;cy++){
      const sc0=cs*56,yc0=cy*21-FROW,f=field(sc0+28,yc0+10.5),z=zoneW(sc0+28);if(z.a<0.95)continue;
      const inRiver=(ss,yy)=>Math.abs(yy-riverY(ss))<riverHalf(zoneW(ss),ss)+3||towerD(ss,yy)<26||Math.abs(yy-MONO_Y)<1.5||routeD(ss,yy)<ROUTE_HW+1.4;
      if(f.type===4){
        const pts=[];const S0=sc0+1.6,S1=sc0+54.4,Y0=yc0+1.6,Y1=yc0+19.4;
        for(let q=S0;q<=S1;q+=2.6)pts.push([q,Y0],[q,Y1]);for(let q=Y0+2.6;q<Y1-0.5;q+=2.6)pts.push([S0,q],[S1,q]);
        for(const [ps,py] of pts){if(inRiver(ps,py))continue;const g=heightAt(ps,py);posts.push(mtx(ps,py,g-0.05,1,1,1).clone());}
        const seg=(a0,b0,a1,b1)=>{const L=Math.hypot(a1-a0,b1-b0);if(inRiver((a0+a1)/2,(b0+b1)/2))return;const g=Math.min(heightAt(a0,b0),heightAt(a1,b1));
          for(const hh of[0.55,1.05]){const m=mtx((a0+a1)/2,(b0+b1)/2,g+hh,1,1,1,a1===a0?Math.PI/2:0).clone();m.multiply(new THREE.Matrix4().makeScale(L,1,1));rails.push(m);}};
        for(let q=S0;q<S1-0.1;q+=2.6){seg(q,Y0,Math.min(q+2.6,S1),Y0);seg(q,Y1,Math.min(q+2.6,S1),Y1);}
        for(let q=Y0;q<Y1-0.1;q+=2.6){seg(S0,q,S0,Math.min(q+2.6,Y1));seg(S1,q,S1,Math.min(q+2.6,Y1));}
      }
      if(f.type===1&&hash2(cs,cy+77)<0.35){for(let k=0;k<9;k++){const bs=sc0+6+rnd()*44,by=yc0+4+rnd()*13;if(inRiver(bs,by)){if(routeD(bs,by)<ROUTE_HW+1.4)rnd();continue;}bales.push([bs,by,rnd()*6.28]);}}
    }
    const pm=new THREE.InstancedMesh(postG,woodM,posts.length);posts.forEach((m,i)=>pm.setMatrixAt(i,m));
    const rm=new THREE.InstancedMesh(railG,woodM,rails.length);rails.forEach((m,i)=>rm.setMatrixAt(i,m));
    const strawT=canvasTex(256,256,(x,w,h)=>{x.fillStyle='#c9a85e';x.fillRect(0,0,w,h);for(let i=0;i<2500;i++){x.strokeStyle=`rgba(${150+rnd()*90|0},${120+rnd()*70|0},${50+rnd()*40|0},0.6)`;x.beginPath();const px=rnd()*w,py=rnd()*h;x.moveTo(px,py);x.lineTo(px+rnd()*14-7,py+rnd()*4-2);x.stroke();}});
    const baleG=new THREE.CylinderGeometry(0.78,0.78,1.25,18).rotateX(Math.PI/2);
    const bm=new THREE.InstancedMesh(baleG,addFill(new THREE.MeshStandardMaterial({map:strawT,roughness:0.95})),bales.length);
    bales.forEach((b,i)=>{const g=heightAt(b[0],b[1]);bm.setMatrixAt(i,mtx(b[0],b[1],g+0.74,1,1,1,b[2]));addCirc(b[0],b[1],0.85,g+1.6);farmProps.push({s:b[0],y:b[1],r:1.5,k:0.4});});
    for(const x of[pm,rm,bm]){x.castShadow=x.receiveShadow=true;x.computeBoundingSphere();root.add(x);}
  }

  // ---------- spoke towers: core, two glass lift shafts down to a walk-in lobby, cabins with sliding doors ----------
  const towers=[];
  const CAB_Y0=0.15,CAB_Y1=FLOOR-(R-TUBE)-6;
  {
    const shaftH=FLOOR-(R-TUBE),H=shaftH-7;
    const glassM=new THREE.MeshStandardMaterial({color:0x8fa6b2,metalness:0.5,roughness:0.05,transparent:true,opacity:0.3,depthWrite:false,envMapIntensity:1.6,side:THREE.DoubleSide});
    const clearM=new THREE.MeshStandardMaterial({color:0xcfe3ea,metalness:0.1,roughness:0.04,transparent:true,opacity:0.16,depthWrite:false,side:THREE.DoubleSide});
    const doorGlass=new THREE.MeshStandardMaterial({color:0xd6e6ec,metalness:0.1,roughness:0.03,transparent:true,opacity:0.24,depthWrite:false,side:THREE.DoubleSide});
    const whiteM=addFill(new THREE.MeshStandardMaterial({color:0xf0f1f0,roughness:0.38,metalness:0.12}));
    const steelM=addFill(new THREE.MeshStandardMaterial({color:0xa9b0b5,roughness:0.3,metalness:0.8}));
    const brushM=addFill(new THREE.MeshStandardMaterial({color:0xc4c9cc,roughness:0.22,metalness:0.9}));
    const darkM=addFill(new THREE.MeshStandardMaterial({color:0x2a2f34,roughness:0.4,metalness:0.6}));
    const floorM=addFill(new THREE.MeshStandardMaterial({color:0xd9d6cf,roughness:0.25,metalness:0.05,emissive:new THREE.Color(1,0.9,0.75),emissiveIntensity:0.12}));
    const coreM=addFill(new THREE.MeshStandardMaterial({color:0xf0f1f0,roughness:0.38,metalness:0.12,emissive:new THREE.Color(1,0.92,0.8),emissiveIntensity:0.14}));
    const cyanL=new THREE.MeshBasicMaterial({color:new THREE.Color(0.4,2.4,3.2)});
    const warmL=new THREE.MeshBasicMaterial({color:new THREE.Color(1.5,1.32,1.05)});
    const screenM=new THREE.MeshBasicMaterial({map:canvasTex(256,128,(x,w,h)=>{x.fillStyle='#0b1620';x.fillRect(0,0,w,h);x.fillStyle='#7fd6ff';x.font='bold 22px sans-serif';x.fillText('ASCENSEURS',14,34);
      x.fillStyle='#d8e6ee';x.font='16px sans-serif';x.fillText('Moyeu · quai d\u2019amarrage',14,64);x.fillText('Durée du trajet : 1 min',14,88);x.fillStyle='#ffcf7a';x.fillText('Gravité décroissante',14,112);}),color:new THREE.Color(1.6,1.6,1.6)});
    const box=new THREE.BoxGeometry(1,1,1);
    const coreG=new THREE.CylinderGeometry(3.3,4.3,H,48);
    const finG=new THREE.BoxGeometry(0.22,H,0.7);
    // lobby glass wall with two entrances (local +z and -z)
    const DOOR_A=0.21;
    const lobbyG=mergeGeometries([new THREE.CylinderGeometry(8,8,6.4,40,1,true,DOOR_A,Math.PI-2*DOOR_A),new THREE.CylinderGeometry(8,8,6.4,40,1,true,Math.PI+DOOR_A,Math.PI-2*DOOR_A)]);
    // a sliding leaf: glass pane in a thin steel frame, or a solid brushed-steel panel
    const R_DETAILS=700;
    function leaf(parent,w,h,glass){const g=new THREE.Group();parent.add(g);
      const p=(mat,x,y,a,b,d)=>{const m=new THREE.Mesh(box,mat);m.position.set(x,y,0);m.scale.set(a,b,d);g.add(m);};
      if(glass){p(doorGlass,0,h/2,w-0.06,h-0.06,0.02);p(steelM,0,0.03,w,0.06,0.05);p(steelM,0,h-0.03,w,0.06,0.05);p(steelM,-w/2+0.02,h/2,0.04,h,0.05);p(steelM,w/2-0.02,h/2,0.04,h,0.05);p(steelM,w/2-0.06,1.05,0.03,0.5,0.07);}
      else{p(brushM,0,h/2,w,h,0.04);p(darkM,w/2-0.01,h/2,0.02,h,0.045);}
      return fusionner(g);}
    // pair of leaves centred on (x,z) in the group, sliding along x; open(o) moves them apart
    function doorPair(parent,x,y,z,w,h,glass,travel){const L=leaf(parent,w/2,h,glass),Rl=leaf(parent,w/2,h,glass);L.position.set(x-w/4,y,z);Rl.position.set(x+w/4,y,z);
      return o=>{L.position.x=x-w/4-o*travel;Rl.position.x=x+w/4+o*travel;};}
    for(let k=0;k<6;k++){
      const s=spokeS(k),gT=new THREE.Group();gT.matrixAutoUpdate=false;gT.matrix.copy(frameAt(s,0,0));root.add(gT);
      const det=new THREE.Group();gT.add(det);lodRegister(s,10,R_DETAILS,[det]); // sliding doors and cabins: nothing to see of them from afar
      const add=(geo,mat,x,y,z,sx=1,sy=1,sz=1,sh=true)=>{const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);m.scale.set(sx,sy,sz);m.castShadow=sh;m.receiveShadow=true;gT.add(m);return m;};
      // lobby: glass drum with two entrances, floor, ceiling lights, canopy
      add(lobbyG,glassM,0,3.2,0,1,1,1,false);
      const muls=[];for(let i=0;i<32;i++){const a=i/32*Math.PI*2;const th=Math.PI/2-a;const n=((th%Math.PI)+Math.PI)%Math.PI;if(Math.min(n,Math.PI-n)<DOOR_A+0.02)continue;muls.push(a);}
      const mul=new THREE.InstancedMesh(box,steelM,muls.length);muls.forEach((a,i)=>mul.setMatrixAt(i,new THREE.Matrix4().compose(new THREE.Vector3(Math.cos(a)*8.02,3.2,Math.sin(a)*8.02),new THREE.Quaternion().setFromEuler(new THREE.Euler(0,-a,0)),new THREE.Vector3(0.12,6.4,0.16))));mul.castShadow=true;gT.add(mul);
      add(new THREE.CylinderGeometry(7.95,7.95,0.04,64),floorM,0,0.02,0,1,1,1,false);
      add(new THREE.CylinderGeometry(10.8,10.4,0.55,64),whiteM,0,6.75,0);
      add(new THREE.TorusGeometry(6.2,0.08,6,96).rotateX(Math.PI/2),warmL,0,6.42,0,1,1,1,false);
      // the spoke's name, lit, on four sides of the canopy
      {const nm=SECTORS[k].toUpperCase(),tx=canvasTex(1024,128,(x,w,h)=>{x.clearRect(0,0,w,h);x.fillStyle='#ffffff';const t='RAYON  '+nm;let fs=76;x.font='600 '+fs+'px Sora, system-ui, sans-serif';while(fs>40&&x.measureText(t).width>w-40){fs-=2;x.font='600 '+fs+'px Sora, system-ui, sans-serif';}x.textAlign='center';x.fillText(t,w/2,94);});
       const sm2=new THREE.MeshBasicMaterial({map:tx,transparent:true,depthWrite:false,color:new THREE.Color(1.7,1.6,1.4),side:THREE.DoubleSide});
       for(let i=0;i<4;i++){const a=i*Math.PI/2,m=add(new THREE.PlaneGeometry(8,1),sm2,Math.cos(a)*10.9,7.55,Math.sin(a)*10.9,1,1,1,false);m.rotation.y=Math.PI/2-a;m.receiveShadow=false;}}
      add(new THREE.TorusGeometry(10.75,0.06,6,96).rotateX(Math.PI/2),cyanL,0,6.5,0,1,1,1,false);
      add(new THREE.TorusGeometry(11,0.1,6,96).rotateX(Math.PI/2),cyanL,0,0.06,0,1,1,1,false);
      const lobbyDoors=[];
      for(const zs of[1,-1]){const zz=zs*7.93;
        for(const e of[-1,1])add(box,steelM,e*1.62,3.2,zz,0.14,6.4,0.18);add(box,steelM,0,2.72,zz,3.4,0.16,0.18);add(box,clearM,0,4.6,zz,3.1,3.6,0.03,false);
        lobbyDoors.push({set:doorPair(det,0,0,zz,3.0,2.64,true,1.45),pos:{s,y:-zs*8}});}
      // core: base inside the lobby (stairs / services) and white shaft with fins above
      add(new THREE.CylinderGeometry(3.3,3.3,7,48),coreM,0,3.5,0);
      for(const zs of[1,-1])add(box,screenM,0,1.75,zs*3.31,1.6,0.8,0.02,false);
      add(coreG,whiteM,0,7+H/2,0);
      const fins=new THREE.InstancedMesh(finG,whiteM,12);for(let i=0;i<12;i++){const a=i/12*Math.PI*2+0.13;const r0=3.8;fins.setMatrixAt(i,new THREE.Matrix4().compose(new THREE.Vector3(Math.cos(a)*r0,7+H/2,Math.sin(a)*r0),new THREE.Quaternion().setFromEuler(new THREE.Euler(0,-a,0)),new THREE.Vector3(1,1,1)));}fins.castShadow=true;gT.add(fins);
      // two lift shafts from the lobby floor to the spoke, steel framing, landing doors on both faces
      const bars=[],landings=[];
      for(const sx of[-6.4,6.4]){add(box,clearM,sx,shaftH/2,0,3.0,shaftH,3.0,false);
        for(const cx of[-1.5,1.5])for(const cz of[-1.5,1.5])bars.push([sx+cx,shaftH/2,cz,0.16,shaftH,0.16]);
        for(let y=3.5;y<=shaftH;y+=3.5){bars.push([sx,y,1.5,3.1,0.12,0.12],[sx,y,-1.5,3.1,0.12,0.12],[sx+1.5,y,0,0.12,0.12,3.1],[sx-1.5,y,0,0.12,0.12,3.1]);}
        for(let y=10;y<7+H;y+=14)bars.push([sx*0.66,y,0,Math.abs(sx)-4.6,0.5,0.6]);
        const sets=[];
        for(const zs of[1,-1]){const zz=zs*1.56;
          bars.push([sx-0.72,1.25,zz,0.14,2.5,0.12],[sx+0.72,1.25,zz,0.14,2.5,0.12],[sx,2.55,zz,1.58,0.2,0.12],[sx,0.02,zz,1.6,0.04,0.3]);
          add(box,cyanL,sx+0.95,1.25,zz+zs*0.05,0.05,0.18,0.02,false);
          sets.push(doorPair(det,sx,0,zz+zs*0.04,1.3,2.42,false,0.62));}
        landings.push(o=>sets.forEach(f=>f(o)));}
      const bm=new THREE.InstancedMesh(box,steelM,bars.length);bars.forEach((b,i)=>bm.setMatrixAt(i,new THREE.Matrix4().compose(new THREE.Vector3(b[0],b[1],b[2]),new THREE.Quaternion(),new THREE.Vector3(b[3],b[4],b[5]))));bm.castShadow=true;gT.add(bm);
      // cabins: floor, ceiling light, glass side walls, sliding glass doors on both faces
      const cabs=[];
      for(const sx of[6.4,-6.4]){const c=new THREE.Group();c.position.set(sx,CAB_Y0,0);det.add(c);
        const cp=(geo,mat,x,y,z,a,b,d,sh=true)=>{const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);m.scale.set(a,b,d);m.castShadow=sh;c.add(m);};
        cp(box,darkM,0,0,0,2.7,0.18,2.7);cp(box,whiteM,0,2.75,0,2.7,0.22,2.7);cp(box,warmL,0,2.62,0,1.6,0.03,1.6,false);
        for(const e of[-1,1]){cp(box,clearM,e*1.33,1.37,0,0.03,2.56,2.66,false);cp(box,steelM,e*1.3,1.0,0,0.05,0.05,2.5,false);}
        for(const a of[-1.3,1.3])for(const b of[-1.3,1.3])cp(box,steelM,a,1.37,b,0.1,2.56,0.1);
        const sets=[];
        for(const zs of[1,-1]){const zz=zs*1.3;for(const e of[-1,1])cp(box,clearM,e*1.0,1.37,zz,0.6,2.56,0.03,false);
          sets.push(doorPair(c,0,0.09,zz-zs*0.04,1.3,2.45,true,0.62));}
        fusionner(c);cabs.push({g:c,doors:o=>sets.forEach(f=>f(o)),sx,door:0});}
      add(new THREE.CylinderGeometry(9,5.4,6,48),whiteM,0,shaftH-3,0);
      add(new THREE.TorusGeometry(8.9,0.12,6,96).rotateX(Math.PI/2),cyanL,0,shaftH-0.4,0,1,1,1,false);
      fusionner(gT);
      towers.push({s,cabs,landings,lobbyDoors,k,ride:false,rideY:CAB_Y0,rideDoor:1,rideCab:0});
      // collisions: core, shafts, glass drum (left open at the two entrances)
      addCirc(s,0,3.7,999);for(const sx of[-6.4,6.4])addRect(s+sx-1.58,s+sx+1.58,-1.62,1.62,999);
      for(let a=0;a<Math.PI*2;a+=0.06){const n=((a%Math.PI)+Math.PI)%Math.PI;if(Math.min(n,Math.PI-n)<DOOR_A)continue;addCirc(s+8*Math.sin(a),-8*Math.cos(a),0.3,6.6);}
    }
  }

  buildFlights();
  // ---------- natural vegetation ----------
  flora.populate();
  const shores=buildShores({root,mtx,T,addFill,addCirc,addRect,addRamp,rnd,canvasTex});
  // trees at the foot of the stone ends of the city terraces, groves on the rock walls (own random numbers, planted last)
  {let ga=0xb0b7;const r=()=>{ga=ga+0x6D2B79F5|0;let t=Math.imul(ga^ga>>>15,1|ga);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};
    for(const b of boutsPlantes)for(let y=b.y0;y<b.y1;y+=3){const q=r(),e=r(),ds=r()*5,t=0.85+r()*0.3;const s=b.s+b.dir*ds;
      flora.add(q<0.3?'cypress':q<0.55?'conifer':q<0.75?'birch':q<0.9?'maple':'olive',s,b.side*(y+r()*1.5),0.42+e*0.22,t,undefined,Math.max(b.h-0.05,heightAt(s,b.side*y)-0.15));}}
  flora.boiserParois();
  // ivy over the seam between the rock and the metal lining, along the nature zone and the gaps between terraces
  for(const side of[1,-1])for(const [a,b] of[[CT1-60,AT0+2],[AT1-2,C+CT0+60]])for(let s=a,i=0;s<b;s+=60,i++)
    ruban(s,Math.min(b,s+60),side,Math.sqrt((TUBE-1.6)**2-(OFF-30.5)**2),30.5,0.5,4.6,0);
  if(lierres.length){const m=addFill(new THREE.MeshStandardMaterial({map:textureFeuillage('lierre',1024,512,ANISO),alphaTest:SEUIL,side:THREE.DoubleSide,roughness:0.9}));m.name='lierre';
    const o=new THREE.Mesh(mergeGeometries(lierres),m);o.name='lierre';o.receiveShadow=true;o.userData.noAO=true;root.add(o);}
  const stats=flora.finalize(root);
  terrain.darken([...flora.footprints(),...city.footprints(),...farmProps]);

  let nuitK=0;function setNight(k){nuitK=k;circulation?.setNight(k);for(const e of nightList)e.m.emissiveIntensity=e.b*(1+k*3.2);city.setNight(k);}
  // the city's kit buildings and walkways are assembled the first time someone is inside the ring
  // then the wall terraces (terrasses.js), with the kit's materials; without the models, the provisional state stays
  let assemblage=null,murs=null,circulation=null,passants=null,toitures=null;
  // scooters garés : ceux du mobilier des rues, et ceux des façades des Bas-Quartiers (rangs de n, l'avant vers la façade)
  const scootersGares=()=>{const L=city.mobilier.filter(m=>m.nom==='scooter').map(m=>({s:m.s,y:m.y,h:m.h,rot:m.rot})),a=new THREE.Vector3(),b=new THREE.Vector3();
    (plan.infos||[]).forEach((inf,j)=>{for(const [k,g] of (inf?.scooters||[]).entries())for(let i=0;i<g.n;i++){if(Math.abs(Math.sin(j*12.9898+k*78.233+i*37.719)*43758.5453)%1<0.3)continue;const x=-g.n*0.39+0.39+i*0.78;a.set(x,0,0).applyMatrix4(g.m);b.set(x+Math.sin(j*3.1+k+i*1.7)*0.2,0,-1).applyMatrix4(g.m);
        const s=wrapS(Math.atan2(a.z,a.x)*FLOOR),h=FLOOR-Math.hypot(a.x,a.z);if(h>1||city.mobilier.some(m=>Math.abs(m.y-a.y)<1&&Math.abs(dS(m.s,s))<1))continue;L.push({s,y:a.y,h:Math.max(0,h),rot:Math.atan2(b.y-a.y,dS(Math.atan2(b.z,b.x)*FLOOR,s))});addCirc(s,a.y,0.38,h+1.1);}});return L;};
  const assembler=()=>assemblage||(assemblage=city.assembler({ANISO,register:lodRegister}).then(async r=>{
    if(MURS&&r?.kit_){try{murs=await poserTerrasses({root,kit:r.kit_,homes:terraceHomes,mobilier:murMob,niveaux:{NCT,CT0,CT1,FLOOR,TER_C,debut:lvS,fin:lvE,escaliers:cityStairs,bords:plan.bords,mobBords},mtx,addFill,T,addRect});
      murProv.removeFromParent();murProv.traverse(o=>{if(o.isInstancedMesh)o.dispose();});}
      catch(e){console.warn('Terrasses : modules indisponibles, façades provisoires conservées',e);murs=null;}}
    if(r?.kit_&&plan.infos)try{toitures=await poserToitures({root,kit:r.kit_,plan,mtx,addFill,T,addPente});}catch(e){console.warn('Toitures indisponibles',e);toitures=null;}
    // les véhicules, une fois connus les escaliers, piliers et bâtiments définitifs (obstacles des voies)
    if(city.rues)try{circulation=await creerCirculation({root,RU:city.rues,abris:city.mobilier.filter(m=>m.nom==='abribus').map(m=>[m.s,m.y]),scooters:scootersGares(),world,heightAt,inEsplanade,towerD,surCanal,addPente,addFill,canvasTex});circulation.setNight(nuitK);}
      catch(e){console.warn('Circulation : véhicules indisponibles',e);circulation=null;}
    // puis les passants, dont les chemins contournent le mobilier et qui traversent entre les véhicules
    if(city.rues)try{passants=await creerPassants({root,RU:city.rues,mobilier:city.mobilier,world,circulation,addFill,canvasTex,
        places:MURS?plan.bords.P.filter(p=>p.d>=7).map(p=>({s0:p.s0,s1:p.s1,y0:p.side>0?TER_C-p.d+1.5:-TER_C+4,y1:p.side>0?TER_C-4:-TER_C+p.d-1.5,h:0,n:Math.min(6,Math.round((p.s1-p.s0)*p.d/170))})):[]});}
      catch(e){console.warn('Passants indisponibles',e);passants=null;}
    return r;}));
  // seen from space a texel of the station's shadow map is over a metre: trees, rocks and fences cast nothing visible there
  let sansOmbre=null;
  function ombres(on){
    if(on){for(const o of sansOmbre||[])o.castShadow=true;sansOmbre=null;}
    else if(!sansOmbre){sansOmbre=[];root.traverse(o=>{if(o.isInstancedMesh&&o.castShadow){o.castShadow=false;sansOmbre.push(o);}});}}
  function update(t,dt,player,rider){
    if(player)assembler();
    terrain.update(dt,t,player);flora.update(t,player||rider);lodUpdate(player||rider);city.update(player||rider);murs?.update(player||rider);toitures?.update(player||rider);circulation?.update(dt,player);passants?.update(dt,player);shores.update(t);
    // lifts: dwell at the lobby with doors open, close, climb to the spoke, wait, come back down
    for(const tw of towers){tw.cabs.forEach((c,i)=>{let y,door;
        if(tw.ride&&i===tw.rideCab){y=tw.rideY;door=tw.rideDoor;}
        else{const P=66,ph=((t+tw.k*11+i*33)%P+P)%P;
          if(ph<12){y=CAB_Y0;door=sm(0.3,1.6,ph)*(1-sm(10.4,11.7,ph));}
          else if(ph<36){y=CAB_Y0+(CAB_Y1-CAB_Y0)*sm(12,36,ph);door=0;}
          else if(ph<42){y=CAB_Y1;door=0;}
          else{y=CAB_Y1-(CAB_Y1-CAB_Y0)*sm(42,66,ph);door=0;}}
        c.g.position.y=y;if(Math.abs(door-c.door)>1e-3){c.door=door;c.doors(door);}
        const land=y<CAB_Y0+0.05?door:0;if(Math.abs(land-(c.land??-1))>1e-3){c.land=land;tw.landings[c.sx>0?1:0](land);}});
      // automatic lobby doors
      for(const d of tw.lobbyDoors){const near=player&&player.alt<3?Math.hypot(dS(player.s,d.pos.s),player.y-d.pos.y)<4.5:false;d.o=(d.o||0)+((near?1:0)-(d.o||0))*Math.min(1,dt*3);d.set(d.o);}}
  }
  return {get circulation(){return circulation;},get passants(){return passants;},root,world,update,ombres,hullLining,towers,CAB_Y0,CAB_Y1,C,L:C/24,addCirc,setNight,stats,heightAt,terrain,plan,assembler,prochesPrets:city.prochesPrets,clearForecourts,loadTextures:async(cb)=>{await terrain.loadTextures(ANISO,cb);await city.loadTextures(ANISO,cb);}};
}
