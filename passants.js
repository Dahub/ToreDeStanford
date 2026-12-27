// =====================================================================================================================
// Passants : les habitants Blender (modeles/ville/passants/passants.glb, blender/ville_passants.py) sur les trottoirs.
//  · réseau : chaque trottoir de planRues (city.js) donne un chemin qui contourne le mobilier (programmation dynamique sur
//    la largeur libre) ; les chemins se rejoignent aux coins de rue et par les passages piétons dessinés ;
//  · conduite : on marche à droite, on attend au bord que la voie soit libre, les véhicules laissent finir ceux qui
//    traversent (vehicules.js), on évite le promeneur ; d'autres attendent la navette, sont assis ou parlent par deux ;
//  · rendu : un appel par silhouette et par distance. La marche est calculée dans le nuanceur d'après les poids portés par
//    les sommets (voir le script Blender) ; la place de chacun vient de l'attribut aP, pas d'une matrice d'instance
//    (positionNode passe après l'instanciation en WebGPU).
// Hasard privé : la suite commune rnd du diorama n'est pas touchée.
// =====================================================================================================================
import * as THREE from 'three';
import {FLOOR,dS,sm,wrapS} from './zones.js';
import {NOEUDS,TSL,cleUnique,partage} from './rendu.js';

const BASE=new URL('./modeles/ville/passants/',import.meta.url);
const R_PROCHE=38,R_LOIN=330,HK=0.14,HR=0.05,PAS=0.8,RAYON=0.24;
function hasard(g){let a=(g>>>0)^0x9e3779b9;return ()=>{a|=0;a=(a+0x6d2b79f5)|0;let t=Math.imul(a^(a>>>15),1|a);t=(t+Math.imul(t^(t>>>7),61|t))^t;return((t^(t>>>14))>>>0)/4294967296;};}

// couleurs linéaires des tenues : blancs et gris techniques, bleus glacier et pétrole, quelques teintes franches
const HAUTS=[[0.60,0.61,0.61],[0.42,0.44,0.46],[0.20,0.22,0.24],[0.045,0.048,0.055],[0.34,0.46,0.52],[0.018,0.085,0.110],[0.05,0.07,0.16],[0.52,0.45,0.35],[0.46,0.17,0.035],[0.40,0.055,0.045],[0.17,0.24,0.19],[0.16,0.10,0.24]];
const BAS=[[0.018,0.020,0.024],[0.050,0.054,0.062],[0.150,0.158,0.168],[0.012,0.045,0.060],[0.40,0.41,0.41],[0.028,0.030,0.065]];
const TYPES={tunique:{part:0.13,hauts:[0,1,2,3,5,6],bas:[0,1,3],assis:true},manteau:{part:0.10,hauts:[0,1,3,4,5,7,11]},robe:{part:0.09,hauts:[0,1,4,7,8,11]},capuche:{part:0.14,assis:true},technicien:{part:0.06,assis:true},combinaison:{part:0.14,assis:true},
  sport:{part:0.07,assis:true},ancien:{part:0.07,hauts:[1,2,5,7,10],bas:[1,2,3],lent:0.72},cape:{part:0.09,hauts:[0,1,4,5,7,9,11],bas:[0,1,3]},parka:{part:0.11,assis:true}};
const ENFANTS=new Set(['combinaison','capuche','sport','parka']);

async function charger(){
  const [{GLTFLoader},{DRACOLoader}]=await Promise.all([import('three/addons/loaders/GLTFLoader.js'),import('three/addons/loaders/DRACOLoader.js')]);
  const draco=new DRACOLoader().setDecoderPath(new URL('libs/draco/gltf/',import.meta.resolve('three/addons/')).href);
  const g=await new GLTFLoader().setDRACOLoader(draco).loadAsync(new URL('passants.glb',BASE).href);draco.dispose();
  g.scene.updateMatrixWorld(true);const G=new Map();
  g.scene.traverse(o=>{if(!o.isMesh)return;const s=o.geometry.clone().applyMatrix4(o.matrixWorld),A=s.attributes,n=A.position.count,c=new Float32Array(n*3),m=new Float32Array(n*4);
    for(let i=0;i<n;i++){c[i*3]=A.color.getX(i);c[i*3+1]=A.color.getY(i);c[i*3+2]=A.color.getZ(i);
      // l'export glTF retourne v : jambe et bras sont lus en 1 − v
      m[i*4]=A.uv.getX(i);m[i*4+1]=(0.5-A.uv.getY(i))*2;m[i*4+2]=A.uv1.getX(i);m[i*4+3]=(0.5-A.uv1.getY(i))*2;}
    const geo=new THREE.InstancedBufferGeometry();geo.setIndex(s.index);geo.setAttribute('position',A.position);geo.setAttribute('normal',A.normal);
    geo.setAttribute('aCoul',new THREE.BufferAttribute(c,3));geo.setAttribute('aMat',new THREE.BufferAttribute(m,4));G.set(o.name,geo);});
  return G;}

// ---------------------------------------------------------------------------------------------------------------- réseau
async function reseau({RU,world,souffle}){
  const T=[],bloque=world.indexSol(HK),libre=(s,y)=>!bloque(s,y,RAYON);let dernier=performance.now();
  const pause=async()=>{if(performance.now()-dernier>9){await souffle();dernier=performance.now();}};
  for(const sl of RU.slots){if(sl.mediane)continue;const a=sl.a,k0=a.rh+0.42,k1=a.hw+0.62,nk=Math.max(1,Math.min(14,Math.round((k1-k0)/0.16)+1)),dk=nk>1?(k1-k0)/(nk-1):0;
    const n=Math.floor((sl.u1-sl.u0-0.5)/PAS);if(n<6)continue;const K=j=>k0+j*dk,pref=(k0+k1)/2+0.1;
    let F=[],C=[],B=[],D0=0;
    const clore=i1=>{const m=i1-D0;if(m>=9){let j=0;for(let q=1;q<nk;q++)if(C[i1-1][q]<C[i1-1][j])j=q;const ks=new Float32Array(m);for(let i=i1-1;i>=D0;i--){ks[i-D0]=j;j=B[i][j];}
        const e={a,sg:sl.sg,bas:sl.bas,n:m,S:new Float32Array(m),Y:new Float32Array(m),N:new Float32Array(m*2),lo:new Float32Array(m),hi:new Float32Array(m),liens:[],L:0,T:new Float32Array(m),id:T.length};
        // lissage du chemin, puis largeur libre de part et d'autre
        const kl=new Float32Array(m);for(let i=0;i<m;i++){let t=0,w=0;for(let d=-3;d<=3;d++){const q=i+d;if(q>=0&&q<m){t+=K(ks[q]);w++;}}kl[i]=t/w;if(!F[i+D0][Math.round((kl[i]-k0)/(dk||1))])kl[i]=K(ks[i]);}
        for(let i=0;i<m;i++){const u=sl.u0+0.25+(i+D0)*PAS,p=a.pt(u,sl.sg*kl[i]),q=a.pt(u,sl.sg*(kl[i]+0.1)),l=Math.hypot(q[0]-p[0],q[1]-p[1])||1,c=Math.round((kl[i]-k0)/(dk||1));
          let x=c,y=c;while(x>0&&F[i+D0][x-1])x--;while(y<nk-1&&F[i+D0][y+1])y++;e.S[i]=p[0];e.Y[i]=p[1];e.N[i*2]=(q[0]-p[0])/l;e.N[i*2+1]=(q[1]-p[1])/l;e.lo[i]=Math.min(0,K(x)-kl[i]);e.hi[i]=Math.max(0,K(y)-kl[i]);
          if(i)e.T[i]=e.T[i-1]+Math.hypot(dS(e.S[i],e.S[i-1]),e.Y[i]-e.Y[i-1]);}
        e.L=e.T[m-1];T.push(e);}};
    for(let i=0;i<n;i++){const u=sl.u0+0.25+i*PAS;let un=false;F[i]=new Uint8Array(nk);C[i]=new Float32Array(nk).fill(1e6);B[i]=new Uint8Array(nk);
      for(let j=0;j<nk;j++){const [s,y]=a.pt(u,sl.sg*K(j));F[i][j]=libre(s,y)?1:0;}
      for(let j=0;j<nk;j++){if(!F[i][j])continue;const base=Math.abs(K(j)-pref)*0.25;if(i===D0){C[i][j]=base;un=true;continue;}
        for(let q=Math.max(0,j-3);q<=Math.min(nk-1,j+3);q++){const c=C[i-1][q]+base+Math.abs(j-q)*dk*2;if(c<C[i][j]&&c<1e5){C[i][j]=c;B[i][j]=q;un=true;}}}
      if(!un){clore(i);D0=i+1;}}
    if(D0<n)clore(n);await pause();}
  // point le plus proche d'un autre chemin
  const g=new Map(),cle=(s,y)=>Math.floor(wrapS(s)/6)*4096+Math.floor(y/6)+2048;
  for(const e of T)for(let i=0;i<e.n;i++){const c=cle(e.S[i],e.Y[i]);let l=g.get(c);if(!l)g.set(c,l=[]);l.push([e,i]);}
  const pres=(s,y,r,sauf)=>{const m=new Map();for(let a=-1;a<=1;a++)for(let b=-1;b<=1;b++)for(const [e,i] of g.get(cle(s+a*6,y+b*6))||[]){if(e===sauf)continue;const d=Math.hypot(dS(e.S[i],s),e.Y[i]-y);if(d<r&&!(m.get(e)?.[1]<=d))m.set(e,[i,d]);}return [...m].sort((p,q)=>p[1][1]-q[1][1]);};
  const passe=(s0,y0,s1,y1)=>{const ds=dS(s1,s0),n=Math.ceil(Math.hypot(ds,y1-y0)/0.35);for(let i=1;i<n;i++)if(!libre(s0+ds*i/n,y0+(y1-y0)*i/n))return false;return true;};
  const X=[];const relier=(e,i,f,j,mil,trav)=>{const P=[[e.S[i],e.Y[i],HK],...mil,[f.S[j],f.Y[j],HK]],t=[0];for(let k=1;k<P.length;k++)t.push(t[k-1]+Math.hypot(dS(P[k][0],P[k-1][0]),P[k][1]-P[k-1][1]));
    const l={P,t,L:t[t.length-1],trav,bouts:[[e,e.T[i]],[f,f.T[j]]]};X.push(l);e.liens.push({x:e.T[i],l,sens:0});f.liens.push({x:f.T[j],l,sens:1});};
  const vus=new Set();
  for(const e of T){for(const i of[0,e.n-1]){let k=0;for(const [f,[j]] of pres(e.S[i],e.Y[i],4.6,e)){if(k>=2)break;const c=[e.id,f.id].sort().join()+'|'+Math.round(e.S[i]/6)+'|'+Math.round(e.Y[i]/6);if(vus.has(c)||!passe(e.S[i],e.Y[i],f.S[j],f.Y[j]))continue;
      if(Math.abs(e.a.lat(f.S[j],f.Y[j]))<e.a.rh+0.2&&e.a.dans(f.S[j],f.Y[j]))continue;vus.add(c);relier(e,i,f,j,[],null);k++;}}await pause();}
  let trav=0;
  for(const p of RU.passages||[]){const a=p.a,B=[-1,1].map(sg=>{const q=a.pt(p.u,sg*(a.rh+0.45));for(const [e,[i]] of pres(q[0],q[1],4.2))if(passe(q[0],q[1],e.S[i],e.Y[i]))return {q,e,i,r:a.pt(p.u,sg*(a.rh-0.05))};return null;});
    if(!B[0]||!B[1])continue;if(!passe(...B[0].q,...B[1].q))continue;
    const [s,y]=a.pt(p.u,0),d=a.dir(p.u);relier(B[0].e,B[0].i,B[1].e,B[1].i,[[...B[0].q,HK],[...B[0].r,HR],[...B[1].r,HR],[...B[1].q,HK]],{s,y,d,demi:a.rh,duree:(2*a.rh+0.5)/1.3});trav++;}
  for(const e of T)e.liens.sort((p,q)=>p.x-q.x);
  return {trottoirs:T,liens:X,traversees:trav,longueur:T.reduce((a,e)=>a+e.L,0)};}

// --------------------------------------------------------------------------------------------------------------- matière
// aP : pied (x, y, z du repère de l'anneau), lacet · aA : couleur du haut, phase (partie décimale) + 8·peau + cheveux
// aB : couleur du bas, allure (0…1 marche, 0…−1 s'assoit, −2 debout qui parle, −3…−4 lève un bras vers la poignée) ; taille dans
// la partie entière du rouge, 1 dans celle du vert sous les lampes du monorail (gares et rames, la nuit)
const GL_ANIM=`
attribute vec3 aCoul;attribute vec4 aMat,aP,aA,aB;varying vec3 vCoul;varying float vRug,vLis,vLam;
vec2 tour(vec2 p,vec2 c,float a){float s=sin(a),k=cos(a);p-=c;return c+vec2(p.x*k-p.y*s,p.x*s+p.y*k);}
void corps(out vec3 P,out vec3 Nn){float w=aB.w,A=clamp(w,0.,1.),S=step(-1.5,w)*clamp(-w,0.,1.),Q=step(w,-1.5)*step(-2.5,w),T=step(w,-2.5)*clamp(-w-3.,0.,1.),ph=fract(aA.w)*6.2831853,j=aMat.y,b=aMat.w,L=abs(j),R=abs(b),sj=sign(j),sb=sign(b),sn=sin(ph),cs=cos(ph);
  float th=.44*A*sj*sn+S*1.5,kn=A*(.10+.90*max(0.,sj*cs))+S*1.5,ta=-.40*A*sb*sn+S*.55+Q*.12+T*2.45*step(0.,sb),el=.16+.22*A+S*.75+Q*(.75+.55*sin(ph*2.+sb*1.3))*step(0.,sb+sin(ph)*.8);
  vec2 p=position.xy,n=normal.xy;
  float a1=-kn*(1.-smoothstep(.42,.56,position.y))*L,a2=th*L;p=tour(p,vec2(0.,.49),a1);p=tour(p,vec2(0.,.92),a2);
  float a3=el*(1.-smoothstep(1.07,1.19,position.y))*R,a4=ta*R;p=tour(p,vec2(-.01,1.13),a3);p=tour(p,vec2(0.,1.385),a4);
  n=tour(n,vec2(0.),a1+a2+a3+a4);p.y-=.90*(1.-cos(.44*A*sn))+S*.37;
  float k=.80+.05*floor(aB.x);vec3 q=vec3(p,position.z)*k;vec3 up=-normalize(vec3(aP.x,0.,aP.z)),tg=vec3(up.z,0.,-up.x);float c=cos(aP.w),s=sin(aP.w);
  vec3 fx=tg*c+vec3(0.,s,0.),fz=tg*s-vec3(0.,c,0.);P=aP.xyz+fx*q.x+up*q.y+fz*q.z;Nn=fx*n.x+up*n.y+fz*normal.z;}
vec3 teinteCorps(){float t=aMat.z,i=floor(aA.w),pe=floor(i/8.)/7.,ch=i-floor(i/8.)*8.;
  vec3 pk=mix(vec3(.075,.036,.022),vec3(.60,.36,.255),pe),hr=mix(mix(vec3(.010,.008,.007),vec3(.13,.062,.026),min(ch/4.,1.)),mix(vec3(.40,.25,.10),vec3(.42,.42,.43),step(6.5,ch)),step(4.5,ch));
  vec3 c=vec3(1.);c=mix(c,aA.rgb,step(.12,t));c=mix(c,vec3(fract(aB.xy),aB.z),step(.37,t));c=mix(c,pk,step(.62,t));c=mix(c,hr,step(.87,t));c=mix(c,mix(mix(vec3(.45,.86,1.),vec3(1.,.74,.42),step(2.5,ch)),vec3(.50,1.,.72),step(5.5,ch)),step(1.12,t));return c;}
`;
function matiere(addFill,lisere,lampes){
  const m=new THREE.MeshStandardMaterial({color:0xffffff,roughness:0.85,metalness:0,envMapIntensity:0.9});
  if(!NOEUDS){addFill(m,'passant',sh=>{sh.uniforms.uLisere=lisere;sh.uniforms.uLampes=lampes;
      sh.vertexShader=GL_ANIM+sh.vertexShader.replace('#include <beginnormal_vertex>','vec3 pasP,objectNormal;corps(pasP,objectNormal);').replace('#include <begin_vertex>','vec3 transformed=pasP;vCoul=aCoul*teinteCorps();vRug=aMat.x;vLis=step(1.12,aMat.z);vLam=floor(aB.y);');
      sh.fragmentShader='uniform float uLisere,uLampes;varying vec3 vCoul;varying float vRug,vLis,vLam;\n'+sh.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\ndiffuseColor.rgb*=vCoul;').replace('#include <roughnessmap_fragment>','float roughnessFactor=vRug;').replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\ntotalEmissiveRadiance+=vCoul*(vLis*uLisere+vLam*uLampes);');});return m;}
  const {attribute,vec2,vec3,float,sin,cos,step,smoothstep,mix,max,min,fract,floor,sign,abs,clamp,normalize,varying,positionGeometry:G,normalGeometry:H,transformNormalToView}=TSL;addFill(m);
  const co=attribute('aCoul','vec3'),ma=attribute('aMat','vec4'),aP=attribute('aP','vec4'),aA=attribute('aA','vec4'),aB=attribute('aB','vec4');
  const w=aB.w,A=clamp(w,0,1),S=step(-1.5,w).mul(clamp(w.negate(),0,1)),Q=step(w,-1.5).mul(step(-2.5,w)),TI=step(w,-2.5).mul(clamp(w.negate().sub(3),0,1)),ph=fract(aA.w).mul(6.2831853).toVar(),j=ma.y,b=ma.w,L=abs(j),R=abs(b),sj=sign(j),sb=sign(b),sn=sin(ph),cs=cos(ph);
  const th=A.mul(0.44).mul(sj).mul(sn).add(S.mul(1.5)),kn=A.mul(max(0,sj.mul(cs)).mul(0.9).add(0.1)).add(S.mul(1.5)),ta=A.mul(-0.4).mul(sb).mul(sn).add(S.mul(0.55)).add(Q.mul(0.12)).add(TI.mul(2.45).mul(step(0,sb)));
  const el=float(0.16).add(A.mul(0.22)).add(S.mul(0.75)).add(Q.mul(sin(ph.mul(2).add(sb.mul(1.3))).mul(0.55).add(0.75)).mul(step(0,sb.add(sin(ph).mul(0.8)))));
  const tour=(p,x,y,a)=>{const s=sin(a),k=cos(a),X=p.x.sub(x),Y=p.y.sub(y);return vec2(X.mul(k).sub(Y.mul(s)).add(x),X.mul(s).add(Y.mul(k)).add(y));};
  const a1=kn.negate().mul(float(1).sub(smoothstep(0.42,0.56,G.y))).mul(L),a2=th.mul(L),a3=el.mul(float(1).sub(smoothstep(1.07,1.19,G.y))).mul(R),a4=ta.mul(R);
  let p=tour(G.xy,0,0.49,a1).toVar();p=tour(p,0,0.92,a2).toVar();p=tour(p,-0.01,1.13,a3).toVar();p=tour(p,0,1.385,a4).toVar();
  const n=tour(H.xy,0,0,a1.add(a2).add(a3).add(a4)).toVar(),py=p.y.sub(float(1).sub(cos(A.mul(0.44).mul(sn))).mul(0.9)).sub(S.mul(0.37)),k=floor(aB.x).mul(0.05).add(0.8);
  const up=normalize(vec3(aP.x,0,aP.z)).negate().toVar(),tg=vec3(up.z,0,up.x.negate()),c=cos(aP.w),s=sin(aP.w),fx=tg.mul(c).add(vec3(0,s,0)),fz=tg.mul(s).sub(vec3(0,c,0));
  m.positionNode=aP.xyz.add(fx.mul(p.x.mul(k))).add(up.mul(py.mul(k))).add(fz.mul(G.z.mul(k)));
  m.normalNode=normalize(varying(transformNormalToView(fx.mul(n.x).add(up.mul(n.y)).add(fz.mul(H.z)))));
  const t=ma.z,i=floor(aA.w),pe=floor(i.div(8)).div(7),ch=i.sub(floor(i.div(8)).mul(8));
  const pk=mix(vec3(0.075,0.036,0.022),vec3(0.60,0.36,0.255),pe),hr=mix(mix(vec3(0.010,0.008,0.007),vec3(0.13,0.062,0.026),min(ch.div(4),1)),mix(vec3(0.40,0.25,0.10),vec3(0.42,0.42,0.43),step(6.5,ch)),step(4.5,ch));
  let q=mix(vec3(1),aA.rgb,step(0.12,t));q=mix(q,vec3(fract(aB.x),fract(aB.y),aB.z),step(0.37,t));q=mix(q,pk,step(0.62,t));q=mix(q,hr,step(0.87,t));
  // liserés lumineux des tenues : trois teintes, tirées avec les cheveux
  q=mix(q,mix(mix(vec3(0.45,0.86,1),vec3(1,0.74,0.42),step(2.5,ch)),vec3(0.50,1,0.72),step(5.5,ch)),step(1.12,t));
  const cv=varying(co.mul(q));m.colorNode=cv;m.emissiveNode=(m.emissiveNode||vec3(0)).add(cv.mul(varying(step(1.12,t)).mul(partage(lisere)).add(varying(floor(aB.y)).mul(partage(lampes)))));m.roughnessNode=ma.x;return cleUnique(m,'passant');}

// -------------------------------------------------------------------------------------------------------------- habitants
export async function creerPassants({root,RU,mobilier=[],places=[],world,circulation,addFill,canvasTex}){
  const G=await charger(),souffle=()=>new Promise(r=>setTimeout(r,0)),Q=await reseau({RU,world,souffle}),R=hasard(0x51c3),noms=Object.keys(TYPES).filter(n=>G.has(n)&&G.has(n+'_loin')),V=[];
  const total=noms.reduce((a,n)=>a+TYPES[n].part,0),pick=l=>l[Math.floor(R()*l.length)];
  const habiller=(assis=false)=>{let nom;do{let k=R()*total;for(nom of noms){k-=TYPES[nom].part;if(k<=0)break;}}while(assis&&!TYPES[nom].assis);const t=TYPES[nom];
    let h=HAUTS[t.hauts?pick(t.hauts):Math.floor(R()*HAUTS.length)],b=BAS[t.bas?pick(t.bas):Math.floor(R()*BAS.length)];const v=0.8+R()*0.45;
    // taille : 0,80 + 0,05 × rang ; quelques enfants
    const enfant=ENFANTS.has(nom)&&R()<0.14,taille=enfant?-2-Math.floor(R()*3):3+Math.floor(R()*4);
    return {nom,h:h.map(c=>Math.min(0.9,c*v)),b,taille,tete:8*Math.floor(R()*8)+(nom==='ancien'?7:Math.min(7,Math.floor(Math.pow(R(),1.3)*8))),ph:R(),vm:(1.12+R()*0.42)*(t.lent||1)*(enfant?0.9:1),v:0,rot:0,s:0,y:0,h0:HK,allure:0,off:0,ex:0,ey:0,cote:0.2+R()*0.5,att:0};};
  // promeneurs : d'autant plus nombreux que le trottoir est au cœur de la ville
  for(const e of Q.trottoirs){if(e.L<14)continue;const pas=e.a.ceint?46:e.a.mono?17:e.bas?17:25;for(let x=R()*pas;x<e.L;x+=pas*(0.4+R()*1.2)){const d=R()<0.5?1:-1,duo=R()<0.2,v=habiller();Object.assign(v,{e,x,d});V.push(v);
      if(duo&&x>1.5){const w=habiller();Object.assign(w,{e,x:x-0.25*d,d,vm:v.vm,avec:v});v.cote=0.55;w.cote=-0.15;V.push(w);}}}
  const marcheurs=V.length;
  // immobiles : au banc, à l'arrêt de bus, en conversation
  const poser=(s,y,h,rot,al,assis)=>{const v=habiller(assis);Object.assign(v,{fixe:true,s:wrapS(s),y,h0:h,rot,allure:al,cad:0.10+R()*0.12});V.push(v);return v;};
  const local=(o,dx,dy)=>{const c=Math.cos(o.rot),n=Math.sin(o.rot);return [o.s+dx*c-dy*n,o.y+dx*n+dy*c];};
  for(const o of mobilier){
    if(o.nom==='banc'){for(const d of[-0.5,0.5])if(R()<0.34)poser(...local(o,d,0.02),o.h,o.rot-Math.PI/2,-1,true);}
    else if(o.sieges){for(const [dx,dy,dr] of o.sieges)if(R()<0.3)poser(...local(o,dx,dy),o.h,o.rot-Math.PI/2+dr,-1,true);}
    else if(o.nom==='abribus'){const n=1+Math.floor(R()*4);for(let i=0;i<n;i++){const [s,y]=local(o,-1.7+i*1.05+R()*0.4,-0.45-R()*0.7);if(!world.blocked(s,y,o.h,0.2,false))poser(s,y,o.h,o.rot-Math.PI/2+(R()-0.5)*1.1,R()<0.3?-2:0);}}}
  const duo=(s,y,h)=>{const a=R()*6.28,n=R()<0.3?3:2,r=n===3?0.55:0.46,P=[];for(let i=0;i<n;i++){const t=a+i*2*Math.PI/n,p=[s+Math.cos(t)*r,y+Math.sin(t)*r];if(world.blocked(p[0],p[1],h,0.25,false))return false;P.push([p,t+Math.PI]);}
    for(const [p,t] of P)poser(p[0],p[1],h,t+(R()-0.5)*0.35,R()<0.75?-2:0);return true;};
  for(const e of Q.trottoirs){if(e.a.hw+0.8-e.a.rh<2.6)continue;for(let x=R()*70;x<e.L;x+=45+R()*90){const i=Math.min(e.n-1,Math.floor(x/e.L*e.n));if(e.hi[i]-e.lo[i]<1.9)continue;const o=e.hi[i]-0.5;duo(e.S[i]+e.N[i*2]*o,e.Y[i]+e.N[i*2+1]*o,HK);}}
  for(const p of places)for(let i=0;i<p.n;i++)for(let k=0;k<6;k++)if(duo(p.s0+1+R()*(p.s1-p.s0-2),p.y0+0.8+R()*(p.y1-p.y0-1.6),p.h))break;

  // ---- maillages
  const grp=new THREE.Group();grp.name='passants';root.add(grp);const lisere={value:0.45},lampes={value:0},mat=matiere(addFill,lisere,lampes),compte=n=>Math.max(1,V.reduce((a,v)=>a+(v.nom===n),0));
  const lot=(nom,n)=>{const g=G.get(nom),l={n:0,max:n,g};for(const k of['aP','aA','aB']){l[k]=new THREE.InstancedBufferAttribute(new Float32Array(n*4),4);l[k].setUsage(THREE.DynamicDrawUsage);g.setAttribute(k,l[k]);}g.instanceCount=0;
    const m=new THREE.Mesh(g,mat);m.name='passant:'+nom;m.frustumCulled=false;m.castShadow=false;m.receiveShadow=true;m.visible=false;m.userData.noAO=true;grp.add(m);l.m=m;return l;};
  const L1={},L2={};for(const n of noms){L1[n]=lot(n,Math.min(40,compte(n)));L2[n]=lot(n+'_loin',Math.min(260,compte(n)));}
  const listes=[...Object.values(L1),...Object.values(L2)];
  const OM=new THREE.InstancedMesh(new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2),cleUnique(new THREE.MeshBasicMaterial({map:canvasTex(64,64,(x,w,h)=>{const g=x.createRadialGradient(w/2,h/2,0,w/2,h/2,w/2);g.addColorStop(0,'rgba(0,0,0,1)');g.addColorStop(0.45,'rgba(0,0,0,.55)');g.addColorStop(1,'rgba(0,0,0,0)');x.fillStyle=g;x.fillRect(0,0,w,h);}),color:0,transparent:true,depthWrite:false,opacity:0.6}),'passant-sol'),900);
  OM.instanceMatrix.setUsage(THREE.DynamicDrawUsage);OM.frustumCulled=false;OM.count=0;OM.visible=false;OM.userData.noAO=true;OM.renderOrder=1;grp.add(OM);

  // ---- conduite
  let actif=true,pres=[];const traversent=[];if(circulation)circulation.pietons=traversent;
  const bout=(e,x)=>{const n=e.n-1;let i=Math.min(n-1,Math.max(0,Math.floor(x/(e.L||1)*n)));while(i>0&&e.T[i]>x)i--;while(i<n-1&&e.T[i+1]<x)i++;return [i,Math.min(1,Math.max(0,(x-e.T[i])/(e.T[i+1]-e.T[i]||1)))];};
  const sur=(v,o)=>{if(v.l){const l=v.l,x=v.sens?l.L-v.lx:v.lx;let i=0;while(i<l.P.length-2&&l.t[i+1]<x)i++;const f=Math.min(1,Math.max(0,(x-l.t[i])/(l.t[i+1]-l.t[i]||1))),a=l.P[i],b=l.P[i+1];o[0]=a[0]+dS(b[0],a[0])*f;o[1]=a[1]+(b[1]-a[1])*f;o[2]=a[2]+(b[2]-a[2])*f;return o;}
    const e=v.e,[i,f]=bout(e,v.x),lo=e.lo[i]+(e.lo[i+1]-e.lo[i])*f,hi=e.hi[i]+(e.hi[i+1]-e.hi[i])*f,k=Math.max(lo,Math.min(hi,v.off)),nx=e.N[i*2]+(e.N[i*2+2]-e.N[i*2])*f,ny=e.N[i*2+1]+(e.N[i*2+3]-e.N[i*2+1])*f;
    o[0]=e.S[i]+dS(e.S[i+1],e.S[i])*f+nx*k;o[1]=e.Y[i]+(e.Y[i+1]-e.Y[i])*f+ny*k;o[2]=HK;return o;};
  const O=[0,0,0],O2=[0,0,0];
  const changer=(v,f)=>{sur(v,O);const s=O[0],y=O[1];f();sur(v,O2);v.ex+=dS(s,O2[0]);v.ey+=y-O2[1];};
  // la voie est-elle libre le temps de traverser ?
  const dessus=(t,s,y,m)=>{const dx=dS(s,t.s),dy=y-t.y;return Math.abs(dx*t.d[0]+dy*t.d[1])<m&&Math.abs(-dx*t.d[1]+dy*t.d[0])<t.demi+0.4;};
  const voieLibre=t=>{if(!circulation)return true;for(const w of circulation.vehicules){const dx=dS(w.s,t.s),dy=w.y-t.y,l=w.f.longueur/2;if(dx*dx+dy*dy>4900)continue;
      for(let d=-l;d<=l+Math.max(0.6,w.v>0.3?w.v*(t.duree+1)+2:0);d+=1.5){const p=d<0?[w.s+Math.cos(w.rot)*d,w.y+Math.sin(w.rot)*d]:circulation.devant(w,d);if(dessus(t,p[0],p[1],2.3))return false;}}return true;};
  // un véhicule arrêté en travers du passage : on attend qu'il s'en aille
  const barre=v=>{if(!circulation)return false;const x=v.s+Math.cos(v.rot)*0.7,y=v.y+Math.sin(v.rot)*0.7;for(const w of circulation.vehicules){const dx=dS(x,w.s),dy=y-w.y;if(dx*dx+dy*dy>49)continue;const c=Math.cos(w.rot),n=Math.sin(w.rot),dans=(a,b)=>Math.abs(a*c+b*n)<w.f.longueur/2+0.25&&Math.abs(-a*n+b*c)<w.f.largeur/2+0.25;if(dans(dx,dy)&&!dans(dS(v.s,w.s),v.y-w.y))return true;}return false;};
  const arriver=(v)=>{const l=v.l,[e,x]=l.bouts[v.sens?0:1];changer(v,()=>{v.l=null;v.e=e;v.x=x;v.d=x<3?1:x>e.L-3?-1:R()<0.5?1:-1;v.der=l;});};
  const partir=(v,k)=>{changer(v,()=>{v.l=k.l;v.sens=k.sens;v.lx=0;v.att=0;});};
  function avancer(v,dt,player){let vm=v.vm;
    if(v.l){const t=v.l.trav;if(t&&!v.go){const bord=v.sens?v.l.L-v.l.t[4]:v.l.t[1];if(v.lx>=bord-0.05){v.att+=dt;vm=0;if(v.att>0.6&&((v.test=(v.test||0)-dt)<=0)){v.test=0.4;if(voieLibre(t))v.go=true;else if(v.att>40){v.go=false;v.sens=1-v.sens;v.lx=v.l.L-v.lx;v.retour=true;}}}}
      if(v.retour)vm=v.vm;if(v.go){vm=Math.max(1.25,v.vm*1.08);if(barre(v)&&(v.bl=(v.bl||0)+dt)<8)vm=0;else if(vm)v.bl=Math.max(0,(v.bl||0)-dt);}}
    // le promeneur devant soi : on ralentit et on passe à côté
    let gx=0;if(player&&player.alt<2.2){const dx=dS(player.s,v.s),dy=player.y-v.y,c=Math.cos(v.rot),n=Math.sin(v.rot),a=dx*c+dy*n,b=-dx*n+dy*c;if(a>-0.2&&a<2.4&&Math.abs(b)<0.7){vm*=a<0.75?0:0.6;gx=(b>0?-1:1)*0.9;}}
    // les autres : on s'écarte de ceux qui viennent en face, on ne marche pas sur les talons
    for(const w of pres){if(w===v||w===v.avec||w.avec===v)continue;const dx=dS(w.s,v.s),dy=w.y-v.y;if(dx*dx+dy*dy>4)continue;const c=Math.cos(v.rot),n=Math.sin(v.rot),a=dx*c+dy*n,b=-dx*n+dy*c;
      if(a>0.05&&a<1.7&&Math.abs(b)<0.55){if(Math.cos(w.rot-v.rot)>0.4&&!w.fixe&&!v.go)vm=Math.min(vm,Math.max(0.35,w.v*0.92));gx+=(b>0?-1:1)*0.45*(1-a/1.9);}}
    v.v+=Math.max(-3*dt,Math.min(1.8*dt,vm-v.v));const pas=v.v*dt;
    if(v.l){v.lx+=pas;if(v.lx>=v.l.L){v.go=false;v.retour=false;arriver(v);}}
    else{const x0=v.x,e=v.e;v.x+=v.d*pas;
      // un lien (coin de rue, passage piéton) dépassé : on le prend parfois ; au bout, toujours s'il y en a un
      for(const k of e.liens){if(k.l===v.der)continue;const passe=(k.x-x0)*(k.x-v.x)<=0&&pas>0,fin=k.x<3.2||k.x>e.L-3.2;if(passe&&R()<(fin?0.6:k.l.trav?0.22:0.34)){partir(v,k);if(v.avec)v.avec=null;return;}}
      if(v.der&&Math.abs(v.x-(v.der.bouts.find(b=>b[0]===e)?.[1]??1e9))>6)v.der=null;
      if(v.x<=0||v.x>=e.L){v.x=Math.max(0,Math.min(e.L,v.x));const S=e.liens.filter(k=>Math.abs(k.x-v.x)<3.4);if(S.length){partir(v,pick(S));}else{v.d=-v.d;v.der=null;}}
      // à droite du sens de marche ; N pointe vers les façades
      const [i]=bout(e,v.x),sg=e.sg*v.d,q=sg>0?-1:1,cible=q*v.cote*(q<0?-e.lo[i]:e.hi[i])+q*0;v.off+=(cible+gx*(sg>0?1:-1)-v.off)*Math.min(1,dt*1.6);}
    const z=Math.exp(-pas*1.1);v.ex*=z;v.ey*=z;sur(v,O);const s=O[0]+v.ex,y=O[1]+v.ey,dx=dS(s,v.s),dy=y-v.y,d=Math.hypot(dx,dy);
    if(d>1e-4&&d<3&&v.v>0.05){let r=Math.atan2(dy,dx)-v.rot;r=Math.atan2(Math.sin(r),Math.cos(r));v.rot+=r*Math.min(1,dt*6);}
    v.s=wrapS(s);v.y=y;v.h0=O[2];v.allure+=(Math.min(1,v.v/1.25)-v.allure)*Math.min(1,dt*7);const k=(v.taille*0.05+0.8);v.ph=(v.ph+pas/(1.42*k))%1;
    if(v.go&&v.lx>(v.sens?v.l.L-v.l.t[4]:v.l.t[1])-0.1&&v.lx<(v.sens?v.l.L-v.l.t[1]:v.l.t[4]))traversent.push(v);}
  const placer=v=>{if(v.fixe)return;const e=v.e,[i]=bout(e,v.x),q=e.sg*v.d>0?-1:1;v.off=q*v.cote*(q<0?-e.lo[i]:e.hi[i]);sur(v,O);v.s=wrapS(O[0]);v.y=O[1];const j=Math.min(e.n-2,i);v.rot=Math.atan2((e.Y[j+1]-e.Y[j])*v.d,dS(e.S[j+1],e.S[j])*v.d);v.v=v.vm;v.allure=1;};
  for(const v of V)placer(v);

  const M=new THREE.Matrix4();
  function ecrire(l,v){if(l.n>=l.max)return false;const i=l.n*4,f=v.s/FLOOR,r=FLOOR-v.h0,P=l.aP.array,A=l.aA.array,B=l.aB.array;P[i]=Math.cos(f)*r;P[i+1]=v.y;P[i+2]=Math.sin(f)*r;P[i+3]=v.rot;
    A[i]=v.h[0];A[i+1]=v.h[1];A[i+2]=v.h[2];A[i+3]=v.tete+Math.min(0.9999,v.ph);B[i]=v.b[0]+v.taille;B[i+1]=v.b[1]+(v.lampe?1:0);B[i+2]=v.b[2];B[i+3]=v.fixe?v.allure:Math.max(0.001,v.allure);l.n++;return true;}
  const near=[],api={voyageurs:[]};
  function update(dt,player){grp.visible=actif&&!!player;traversent.length=0;pres.length=0;if(!grp.visible)return;dt=Math.min(dt,0.1);
    for(const l of listes)l.n=0;let no=0;near.length=0;
    const ombre=(v,k)=>{const f=v.s/FLOOR,c=Math.cos(f),n=Math.sin(f),r=FLOOR-v.h0-0.022;M.set(-n*k,-c,0,c*r, 0,0,-k,v.y, c*k,-n,0,n*r, 0,0,0,1);M.toArray(OM.instanceMatrix.array,no++*16);};
    for(const v of api.voyageurs){const dx=dS(v.s,player.s),dy=v.y-player.y,dh=v.h0-(player.h||0),D2=dx*dx+dy*dy+dh*dh;v.D2=D2;if(D2>R_LOIN*R_LOIN)continue;
      if(!(D2<R_PROCHE*R_PROCHE&&ecrire(L1[v.nom],v)))ecrire(L2[v.nom],v);if(D2<60*60&&!v.sansOmbre)ombre(v,0.78);}
    for(const v of V){const dx=dS(v.s,player.s),dy=v.y-player.y,D2=dx*dx+dy*dy+(player.alt||0)**2;v.D2=D2;if(D2<R_LOIN*R_LOIN){near.push(v);if(D2<50*50)pres.push(v);}}
    const tout=pres;for(const v of near){if(!v.fixe){if(v.D2>=2500)pres=VIDE;avancer(v,dt,v.D2<100?player:null);pres=tout;}else if(v.allure!==0)v.ph=(v.ph+dt*v.cad)%1;
      if(!(v.D2<R_PROCHE*R_PROCHE&&ecrire(L1[v.nom],v)))ecrire(L2[v.nom],v);
      if(v.D2<150*150&&no<900&&!(v.fixe&&v.allure===-1))ombre(v,0.78);}
    for(const l of listes){l.g.instanceCount=l.n;l.m.visible=l.n>0;if(l.n)for(const k of['aP','aA','aB']){l[k].clearUpdateRanges();l[k].addUpdateRange(0,l.n*4);l[k].needsUpdate=true;}}
    OM.count=no;OM.visible=no>0;if(no){OM.instanceMatrix.clearUpdateRanges();OM.instanceMatrix.addUpdateRange(0,no*16);OM.instanceMatrix.needsUpdate=true;}}
  const VIDE=[];
  // le promeneur ne passe pas à travers les gens ; déjà au contact, il peut toujours s'éloigner
  const avant=world.mobile;let joueur=null;world.mobile=(s,y,h,rad)=>{if(avant?.(s,y,h,rad))return true;if(!joueur)return false;for(const L of[pres,api.voyageurs])for(const v of L){if(v.D2>900)continue;if(Math.abs(h-v.h0)>1.8)continue;const d=Math.hypot(dS(s,v.s),y-v.y);if(d<0.42&&d<Math.hypot(dS(joueur.s,v.s),joueur.y-v.y)-0.002)return true;}return false;};
  const stats={habitants:V.length,marcheurs,trottoirs:Q.trottoirs.length,km:Math.round(Q.longueur/100)/10,liens:Q.liens.length,traversees:Q.traversees};console.info('Passants',stats);
  // voyageurs : à remplir avant update, avec les champs d'un passant (habiller, s, y, h0, rot, allure, ph)
  Object.assign(api,{update:(dt,p)=>{joueur=p;update(dt,p);},habiller(assis){const v=habiller(assis);v.peutAsseoir=!!TYPES[v.nom].assis;return v;},gens:V,reseau:Q,stats,groupe:grp,traversent,setNight(k){lisere.value=0.45+0.75*k;lampes.value=0.42*k;},activer(b){actif=b;}});return api;
}
