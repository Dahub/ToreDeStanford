// Géographie de l'anneau : trois zones (ville, agriculture, nature), relief, rivière, lac.
// Coordonnées au sol : s = abscisse le long de l'anneau (0..C, m), y = position axiale (m),
// h = hauteur au-dessus du plancher de référence (m, vers l'axe).
// tube: major radius R, tube radius TUBE; the floor lies OFF metres outboard of the tube's centre line
// outer hull diameter 2*(R+TUBE) = 5 km; tube and floor keep the proportions of the original design
export const R=2300, TUBE=201, OFF=121, FLOOR=R+OFF, TAU=Math.PI*2, C=TAU*FLOOR, SEC=C/6, WATER=-0.9;
export const FLOOR_W=Math.sqrt(TUBE*TUBE-OFF*OFF);           // half-width of the floor (160 m)
export const LS=FLOOR_W/84, CS=C/7935.6;                     // lateral / along-ring growth since the 2.4 km design
export const MONO_Y=-Math.round(24.5*LS);
const N=n=>Math.max(1,Math.round(n*CS));                     // keep noise feature sizes on the longer ring
// six sectors, each centred on its spoke: spoke k stands at s=(k+0.5)*SEC
export const SECTORS=['Ville','Bas-Quartiers','Champs','Vignes','Forêt','Lac'];
export const spokeS=k=>(k+0.5)*SEC;
export const sectorAt=s=>Math.floor(((s%C)+C)%C/SEC)%6;
// agricultural parcels span +-FROW across the floor
export const FROW=21*Math.floor((FLOOR_W-17)/21), NROW=2*FROW/21;
// ground grid: ~2 m along the ring, 1 m across, from -HALF to +HALF (beyond the floor edge, up the walls)
export const HALF=Math.ceil(FLOOR_W)+18, NY=2*HALF+1, NS=Math.min(4096,Math.round(C/2));
export const TER_C=Math.round(FLOOR_W)-12, TER_A=Math.round(FLOOR_W)-10;                             // first wall terrace (city / farmland)
export const LAKE={s:5.5*SEC+400,y:-25,a:330,b:78};
export const sm=(a,b,x)=>{let t=(x-a)/(b-a);t=t<0?0:t>1?1:t;return t*t*(3-2*t);};
export const wrapS=s=>((s%C)+C)%C;
export const dS=(a,b)=>{let d=a-b;d-=Math.round(d/C)*C;return d;};

function hash(i,j){let h=Math.imul(i|0,374761393)+Math.imul(j|0,668265263)|0;h=Math.imul(h^(h>>>13),1274126177);h^=h>>>16;return (h>>>0)/4294967296;}
export const hash2=(i,j)=>hash(i*7+13,j*11+5);
function vn(x,y,P){const xi=Math.floor(x),yi=Math.floor(y),xf=x-xi,yf=y-yi,u=xf*xf*(3-2*xf),v=yf*yf*(3-2*yf);
  const x0=((xi%P)+P)%P,x1=(x0+1)%P,a=hash(x0,yi),b=hash(x1,yi),c=hash(x0,yi+1),d=hash(x1,yi+1);
  return (a+(b-a)*u+(c-a)*v+(a-b-c+d)*u*v)*2-1;}
// periodic fractal noise around the ring: n cells around the ring at the base octave, ys metres per cell across
export function fbm(s,y,n,ys,oct=4){let a=0.5,sum=0,P=n,x=s/C*n,yy=y/ys;for(let o=0;o<oct;o++){sum+=a*vn(x,yy,P);x*=2;yy=yy*2+17.3;P*=2;a*=0.5;}return sum;}

const BW=70;
export function zoneW(s){
  s=wrapS(s);const b1=2*SEC,b2=4*SEC,d0=s<=C/2?s:s-C,e0=sm(-BW,BW,d0);
  let c=e0*(1-sm(b1-BW,b1+BW,s)),a=sm(b1-BW,b1+BW,s)*(1-sm(b2-BW,b2+BW,s)),n=s>C/2?sm(b2-BW,b2+BW,s)*(1-e0):(1-e0);
  const t=c+a+n||1;return {c:c/t,a:a/t,n:n/t};
}
export function riverY(s){const th=TAU*s/SEC;return LS*(38*Math.cos(th)+11*Math.sin(2*th));}
// river half-width: the natural river widens and narrows along its course (the city canal keeps its width)
export const riverHalf=(z,s)=>(7+1.6*z.n+1*z.a)*(1+0.24*(1-z.c)*fbm(s,300,N(26),50,2));
// bend of the river at s: same sign as riverY'' (>0: the centre of curvature lies towards +y)
export function riverBend(s){const th=TAU*s/SEC;return -(38*Math.cos(th)+44*Math.sin(2*th))/60;}
// which bank a point is on: the outside of a bend is cut steep by the current, the inside builds a gravel bar
export function bankSide(s,y){const b=riverBend(s)*Math.sign(y-riverY(s));return {cut:sm(0.12,0.65,-b),bar:sm(0.12,0.65,b)};}
export function lakeE(s,y){const a=dS(s,LAKE.s)/LAKE.a,b=(y-LAKE.y)/LAKE.b;return a*a+b*b;}
// sandy beach at the +s end of the lake
export function beachW(s,y){const u=dS(s,LAKE.s)/LAKE.a;if(u<0.5)return 0;const e=lakeE(s,y);return sm(0.55,0.72,u)*(1-sm(1.3,1.55,e))*sm(0.55,0.8,e);}
export function towerD(s,y){const k=Math.round(wrapS(s)/SEC-0.5);return Math.hypot(dS(s,(k+0.5)*SEC),y);}
// blend weights of the second ambiance of each zone: Bas-Quartiers (city), Vignes (farmland), Lac (nature)
export const vil=s=>{s=wrapS(s);return sm(0.85*SEC,1.15*SEC,s);};
export const vig=s=>{s=wrapS(s);return sm(2.85*SEC,3.15*SEC,s);};
export const lac=s=>{s=wrapS(s);return sm(4.85*SEC,5.15*SEC,s);};
export function wallH(y){const ay=Math.abs(y);if(ay<=FLOOR_W-3)return 0;return Math.max(0,OFF-Math.sqrt(Math.max(0,TUBE*TUBE-ay*ay)))+0.4;}

// ---------- voirie hors du plan des bâtiments : ceinture de la ville et route de campagne ----------
// Rue de ceinture (city.js axesRues) : au pied des murs (|y| = CEINT_Y) et aux deux bouts de la ville (s = CEINT_S et
// 2·SEC − CEINT_S). Route de campagne : part de la ceinture, longe la rivière sur sa rive +y, contourne le lac et rejoint
// l'autre bout de la ville : une seule boucle, aucune impasse. Le relief s'aplanit autour des deux (heightAt).
export const CEINT_S=47,CEINT_Y=136,ROUTE_HW=2.9;
const RT_N=Math.round(C/2),RT=(()=>{const T=new Float32Array(RT_N+1),S0=2*SEC-CEINT_S,S1=C+CEINT_S;
  const yL3=s=>92+6*Math.sin(s/450+4);                       // rue longue du haut (planCity, LG), que la route prolonge
  // 17 m de l'axe de la rivière ; au lac, la route passe au large de la rive nord
  // et elle évite la gare « Rive du Lac » (voie en y = −47, quais de s0 − 60 à s0 + 60)
  const g5=wrapS(spokeS(5)-0.13*SEC),base=s=>{const d=Math.abs(dS(s,LAKE.s)),w=1-sm(300,700,d),y=(riverY(s)+17)*(1-w)+76*w,k=1-sm(260,420,Math.abs(dS(s,g5))),b=-26;
    return y+k*(0.5*(y+b+Math.sqrt((y-b)*(y-b)+60))-y);};
  // la route croise la voie du monorail en biais : elle s'écarte de la rivière de quelques mètres pour passer entre deux piles
  const NP=316,pas=C/NP,ec=[];
  for(let s=S0+60;s<S1-60;s+=1){const a=base(s)-MONO_Y,b=base(s+1)-MONO_Y;if(a*b>0)continue;const p=b-a;
    let q=((s-7)/pas)%1;const ds=(q-0.5)*pas;let e=ds*p;const tour=Math.abs(p)*pas;while(e<0)e+=tour;while(e>=tour)e-=tour;ec.push([s,e]);}
  for(let i=0;i<=RT_N;i++){let s=i*2;if(s<2*SEC-CEINT_S-4)s+=C;let y=base(s);
    for(const [c,e] of ec){const d=(s-c)/150;y+=e*Math.exp(-d*d*d*d);}
    const a=1-sm(0,120,s-S0),b=1-sm(0,120,S1-s);y=y*(1-a)*(1-b)+yL3(2*SEC-CEINT_S)*a+yL3(CEINT_S)*b;T[i]=y;}
  // et elle traverse plus franchement : à mi-chemin des deux piles, au moins 6 m entre leur axe et le sien
  const X=[];for(let i=Math.ceil(S0/2)+30;i<Math.floor(C/2)-1;i++){const a=T[i]-MONO_Y,b=T[i+1]-MONO_Y;if(a*b<=0&&a!==b)X.push(2*i+2*a/(a-b));}
  for(const c of X)for(let i=Math.floor(c/2)-75;i<=Math.ceil(c/2)+75;i++){const d=Math.abs(2*i-c),k=6.5*sm(0,24,d)*(1-sm(70,150,d)),r=T[i]-MONO_Y;if(k>0)T[i]=MONO_Y+(r<0?-1:1)*Math.sqrt(r*r+k*k);}
  return T;})();
export const enRoute=s=>{s=wrapS(s);return s<=CEINT_S||s>=2*SEC-CEINT_S;};
export function routeY(s){const x=wrapS(s)/2,i=Math.min(RT_N-1,Math.floor(x)),f=x-i;return RT[i]+(RT[i+1]-RT[i])*f;}
// distance (m) à l'axe de la route de campagne (99 en ville), et à l'axe des boulevards de bout de ville
export const routeD=(s,y)=>enRoute(s)?Math.abs(y-routeY(s)):99;
export const ceintD=s=>{s=wrapS(s);return Math.min(Math.abs(dS(s,CEINT_S)),Math.abs(s-(2*SEC-CEINT_S)));};

export function heightAt(s,y){
  const z=zoneW(s),ay=Math.abs(y);
  let nat=0,agr=0;
  if(z.n>0.001){
    nat=(15-4*lac(s))*sm(-0.15,0.75,fbm(s,y+31,N(48),70,4))+3.2*fbm(s,y,N(180),22,3);
    nat+=sm(FLOOR_W-75,FLOOR_W+10,ay)*(24+16*fbm(s,y+77,N(90),30,3));
    nat=Math.max(0,nat);
  }
  // champs : plancher doux à 0,35 m, sinon les creux passent sous la rivière (WATER) et sous la grève (sable, sans culture)
  if(z.a>0.001){const d=(0.9+2.6*vig(s))*fbm(s,y+5,N(60),50,3)-0.35;agr=0.35+0.5*(d+Math.sqrt(d*d+0.05));}
  let base=z.n*nat+z.a*agr;
  const yr=riverY(s),dr=Math.abs(y-yr),hw=riverHalf(z,s),bk=dr<hw+6?bankSide(s,y):null;
  base*=sm(hw,hw+38,dr);
  let e=9;if(z.n>0.01){e=lakeE(s,y);base*=sm(1.0,2.4,e);}
  base*=sm(15,36,towerD(s,y));
  const plat=z.c<0.999?Math.min(sm(4.5,26,routeD(s,y)),sm(9,45,ceintD(s))):1;base*=plat;
  base+=(z.n*0.35+z.a*0.12)*fbm(s,y+3,N(1200),6,2)*sm(hw,hw+6,dr)*sm(1.0,1.6,e)*(plat<0.02?0:Math.min(1,plat*4));
  let h=base;
  if(bk&&dr>=hw){const nat=1-z.c;h+=nat*0.75*bk.cut*sm(hw-0.2,hw+0.5,dr)*(1-sm(hw+0.8,hw+5,dr))*(0.75+0.25*fbm(s,y+19,N(900),8,2));}
  if(dr<hw){const t=dr/hw;
    const sym=-2.5*(1-t*t),cut=-2.8*(1-Math.pow(t,5)),bar=-2.3*Math.pow(1-t,1.5);
    const natBed=sym*(1-bk.cut-bk.bar)+cut*bk.cut+bar*bk.bar+0.15*fbm(s,y,N(2000),4,2)+0.12*bk.bar*fbm(s,y+5,N(4000),1.5,2);const canal=-2.7*(1-sm(hw-0.7,hw,dr));h=z.c*canal+(1-z.c)*natBed;}
  if(z.n>0.01&&e<1.25){const lake=e<1?(-4.3+3.9*sm(0.25,1.0,e)):-0.4*(1-sm(1,1.25,e));h=Math.min(h,z.n*lake+(1-z.n)*h);}
  return Math.abs(y)>FLOOR_W-3?Math.max(h,wallH(y)):h;
}

// agricultural parcels: 56 m along the ring, 21 m across, NROW rows from -FROW to +FROW
// Champs: 1 wheat 2 vegetables 3 rapeseed 4 pasture 6 greenhouse; Vignes: 7 vineyard 8 lavender 5 orchard 9 olive grove
export function field(s,y){
  const cs=Math.floor(wrapS(s)/56),cy=Math.floor((y+FROW)/21),lx=wrapS(s)-cs*56,ly=(y+FROW)-cy*21;
  const r=hash2(cs,cy),v=hash2(cs,cy+977)<vig(cs*56+28);
  const type=v?(r<0.5?7:r<0.68?8:r<0.86?5:9):(r<0.32?1:r<0.52?2:r<0.68?3:r<0.88?4:6);
  return {type,edge:Math.min(lx,56-lx,ly,21-ly),cs,cy,lx,ly};
}
export function forestD(s,y){
  const z=zoneW(s);if(z.n<0.01)return 0;
  const yr=riverY(s),dr=Math.abs(y-yr);
  const lk=lac(s);let f=sm(-0.22+0.3*lk,0.22+0.2*lk,fbm(s,y+123,N(36),60,3));
  f*=sm(1.4,2.2,lakeE(s,y))*sm(10,16,dr)*sm(16,30,towerD(s,y));
  return f*z.n;
}
// rare waste lots left to grass and scrub in the dense city
// parcs de la ville ; vers ses deux bouts (lisière, 420 m), ils gagnent par plaques jusqu'à tout couvrir : la ville se
// défait en jardins et en arbres avant les champs et la forêt au lieu de s'arrêter net (terrain, parcelles, arbres)
export function cityPark(s,y){const d=Math.min(s,2*SEC-s),e=d<420?1-Math.max(0,d)/420:0,k=0.5*e*e*(3-2*e);
  return sm(0.42-k,0.52-k,fbm(s,y+40,N(70),30,2));}
// distance (m) du point au bout le plus proche de la ville, comptée vers l'intérieur (négative hors de la ville, côté
// champs comme côté forêt, de l'autre côté de s = 0)
export const cityEndD=s=>{s=wrapS(s);return s>C/2?s-C:Math.min(s,2*SEC-s);};
// part de lisière : 1 aux deux bouts de la ville, 0 au-delà de 420 m vers l'intérieur
export const lisiere=s=>1-sm(0,420,cityEndD(s));
// sol des parcs (terrain, herbe, arbres ; le plan des bâtiments garde cityPark) : les parcs de cityPark, plus une ceinture
// de jardins qui couvre tout le sol sur les 40 derniers mètres et au-delà (les bâtiments s'arrêtent à 55 m du bout), et
// s'efface à 95 m : plus de pavage nu entre les derniers bâtiments et les champs ou la forêt
export function parcSol(s,y){return Math.max(cityPark(s,y),1-sm(40,95,cityEndD(s)));}
// allées des parcs : deux familles de lignes de niveau d'un bruit lent, qui serpentent ; la distance à la ligne est la
// valeur divisée par la pente du bruit, d'où une largeur constante (≈ 2,6 m) même là où le bruit s'aplatit
const ligne=(f,s,y,c)=>{const a=f(s,y)-c,gs=(f(s+1.5,y)-f(s-1.5,y))/3,gy=(f(s,y+1.5)-f(s,y-1.5))/3;return Math.abs(a)/(Math.hypot(gs,gy)+1e-4);};
const fA=(s,y)=>fbm(s,y+260,N(120),40,2),fB=(s,y)=>fbm(s,y+610,N(90),55,2);
export function allee(s,y){return Math.max(1-sm(1.0,1.6,ligne(fA,s,y,0)),1-sm(1.0,1.6,ligne(fB,s,y,0.18)));}

// full sample: height, slope, splat weights (8 layers), grass density, crop type/cover, tint
// layers: 0 grass 1 forest floor 2 rock 3 sand/dirt 4 soil 5 paving 6 riverbed 7 meadow
export function sample(s,y,o){
  const z=zoneW(s),h=heightAt(s,y),hx=heightAt(s+1,y),hy=heightAt(s,y+1),slope=Math.hypot(hx-h,hy-h);
  const w=o.w;w.fill(0);let grass=0,crop=0,cover=0;
  const yr=riverY(s),dr=Math.abs(y-yr),hw=riverHalf(z,s),ay=Math.abs(y),dt=towerD(s,y),bk=dr<hw+6?bankSide(s,y):{cut:0,bar:0};
  if(z.n>0){const F=forestD(s,y)/Math.max(z.n,1e-3),m=0.5+0.5*fbm(s,y+9,N(90),25,2);
    w[0]+=z.n*(1-F)*m;w[7]+=z.n*(1-F)*(1-m);w[1]+=z.n*F;grass+=z.n*((1-F)+F*0.25);
    if(F<0.3&&m<0.42){crop=4;cover=z.n;}}
  if(z.a>0){const f=field(s,y);let gw=0,sw=0,mw=0,pw=0;
    if(dr<hw+9||dt<24||ay>FROW-0.5){mw=1;}
    else if(f.edge<1.3){pw=1;}
    else if(f.type===1||f.type===2||f.type===3){sw=1;if(z.a>0.7){crop=f.type;cover=z.a*sm(1.3,2.6,f.edge);}}
    else if(f.type===6){pw=0.6;gw=0.4;}
    else if(f.type===7){sw=0.52;mw=0.48;}
    else if(f.type===8){sw=0.75;mw=0.25;}
    else if(f.type===5||f.type===9){gw=f.type===9?0.4:1;mw=f.type===9?0.6:0;}
    else {mw=1;crop=4;cover=z.a*0.6;}
    w[0]+=z.a*gw;w[4]+=z.a*sw;w[7]+=z.a*mw;w[3]+=z.a*pw;grass+=z.a*(gw+mw*0.95+sw*0.05);}
  // ville : pavage (réparti en dalles, pavés et trottoirs par city.js cityGround) et parcs, dont les allées en dalles claires
  if(z.c>0){const park=parcSol(s,y),al=park>0.02?allee(s,y)*park:0;w[5]+=z.c*(1-park);w[0]+=z.c*(park-al);w[8]+=z.c*al;grass+=z.c*(park-al)*0.85;}
  // accotements de la route de campagne : gravier, puis herbe rase
  if(z.c<0.98){const rd=routeD(s,y);if(rd<7){const g=1-sm(3.5,4.6,rd);for(let i=0;i<10;i++)w[i]*=1-g;w[3]+=g;grass*=sm(3.7,5.5,rd);cover*=sm(4.4,6.5,rd);}}
  // rock on steep ground
  const rk=Math.min(1,sm(0.55,1.15,slope)*(1-z.c)+(ay>FLOOR_W-8?sm(0.7,1.2,slope):0));
  if(rk>0){for(let i=0;i<10;i++)w[i]*=1-rk;grass*=1-rk;cover*=1-rk;
    // the rock face holds soil by patches: moss and meadow on the ledges
    const v=ay>FLOOR_W-8?0.65*sm(0.42,0.66,0.5+0.5*fbm(s,y*2.2+37,N(700),9,3)):0;w[2]+=rk*(1-v);w[7]+=rk*v*0.6;w[1]+=rk*v*0.4;grass+=rk*v*0.8;}
  // river banks (natural river): bare earth on the cut banks, gravel on the bars, stone riprap along the fields
  if(z.c<0.6&&dr<hw+2){const nat=1-z.c;
    const face=nat*bk.cut*sm(hw*0.78,hw*0.9,dr)*(1-sm(hw+0.6,hw+1.6,dr));
    if(face>0){const rip=z.a*sm(0.4,0.6,0.5+0.5*fbm(s,y,N(60),20,2));for(let i=0;i<10;i++)w[i]*=1-face;w[6]+=face*(1-rip)*0.75;w[4]+=face*(1-rip)*0.25;w[2]+=face*rip;grass*=1-face;cover*=1-face;}
    const bar=nat*bk.bar*(1-sm(hw+1.2,hw+3,dr))*sm(hw*0.3,hw*0.5,dr);
    if(bar>0){const g=0.5+0.5*fbm(s,y+71,N(1800),3,2);for(let i=0;i<10;i++)w[i]*=1-bar;w[6]+=bar*(0.45+0.4*g);w[3]+=bar*(0.55-0.4*g);grass*=1-bar;cover*=1-bar;}}
  // shores and river bed
  if(h<WATER+1.1){
    if(z.c>0.5&&dr<hw+0.5){const q=z.c;for(let i=0;i<10;i++)w[i]*=1-q;w[5]+=q*sm(-0.6,-0.1,h);w[6]+=q*(1-sm(-0.6,-0.1,h));}
    else{const sand=1-sm(WATER+0.15,WATER+1.1,h),bed=1-sm(WATER-0.9,WATER-0.15,h);
      for(let i=0;i<10;i++)w[i]*=1-sand;w[3]+=sand*(1-bed);w[6]+=sand*bed;}
    grass*=sm(WATER+0.3,WATER+1.0,h);cover*=sm(WATER+0.5,WATER+1.2,h);
  }
  // lake beach
  if(z.n>0.3){const bw=beachW(s,y)*z.n;if(bw>0){const wet=1-sm(WATER+0.05,WATER+0.5,h);for(let i=0;i<10;i++)w[i]*=1-bw;w[3]+=bw*(1-wet*0.5);w[6]+=bw*wet*0.5;grass*=1-bw;cover*=1-bw;}}
  // tower plazas
  const pl=1-sm(12.5,14.5,dt);if(pl>0){for(let i=0;i<10;i++)w[i]*=1-pl;w[5]+=pl;grass*=1-pl;cover*=1-pl;}
  let t=0;for(let i=0;i<10;i++)t+=w[i];if(t>0)for(let i=0;i<10;i++)w[i]/=t;else w[0]=1;
  o.h=h;o.slope=slope;o.grass=Math.max(0,Math.min(1,grass));o.crop=crop;o.cover=Math.max(0,Math.min(1,cover));o.z=z;o.dr=dr;o.dt=dt;
  // reeds in the shallows of natural banks
  if(z.c<0.5&&h>WATER-0.42&&h<WATER+0.5&&dt>16){const e=z.n>0.2?lakeE(s,y):9;
    if(((dr<hw&&dr>hw*0.5&&bk.cut<0.4&&bk.bar<0.55)||(e>0.72&&e<1.2))&&beachW(s,y)<0.05){const rn=0.5+0.5*fbm(s,y+211,N(700),9,2);if(rn>0.47){o.crop=5;o.cover=sm(0.47,0.6,rn);}}}
  const tv=fbm(s,y+55,N(160),40,2),ao=1-0.4*(z.c+z.a)*sm(TER_C-5,TER_C+0.3,ay)*(ay<TER_C+4?1:0);o.tint=[(1+0.08*tv)*ao,(1+0.04*tv)*ao,(1-0.06*tv)*ao];
  // Ville : le dallage du terrain (couches 5 et 8, brunes) prend la teinte gris clair des trottoirs de granit
  if(z.c>0&&s<SEC+40){let q=0;for(let i=0;i<10;i++)q+=w[i];if(q>0){const v=(1-vil(s)),a=w[5]/q*v,b=w[8]/q*v;o.tint[0]*=1+0.16*a+0.16*b;o.tint[1]*=1+0.38*a+0.24*b;o.tint[2]*=1+0.6*a+0.32*b;}}
  return o;
}
