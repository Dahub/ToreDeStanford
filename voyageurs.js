// =====================================================================================================================
// Voyageurs du monorail : ils arrivent par l'escalier, attendent près des portes, laissent descendre, montent, s'assoient
// ou se tiennent aux poignées, voyagent pour de bon d'une gare à l'autre et repartent par l'escalier.
//  · silhouettes, tenues et rendu : ceux des passants (passants.js, qui les dessine : voir passants.voyageurs) ;
//  · portes, arrêts et marche des rames : life.js ; plan de la rame (places, portes) : rame.js ;
//  · chacun suit un chemin de points {x, y, h} dans le repère de la voie : x le long de l'anneau depuis sa référence (la
//    rame ou la gare, confondues à l'arrêt), y depuis l'axe de la voie. Monté à bord, il garde ses coordonnées dans la rame.
// Hasard privé : la suite commune rnd du diorama n'est pas touchée. Rien n'avance sans promeneur dans l'anneau ; au retour,
// ou après un saut dans le temps (life.ligne.avancer), tout est reposé dans un état cohérent avec les rames.
// =====================================================================================================================
import {C,FLOOR,dS,wrapS} from './zones.js';
import {PORTES,PLACES,porte} from './rame.js';

const BORD=1.58,SEUIL=1.45;                       // bord du quai, plan des portes (|y|)
const VIF=0.95;                                   // s entre deux personnes à la même porte
const VILLE={cible:15,descend:0.34},CAMPAGNE={cible:8,descend:0.22},PLEIN=62;
// repère de la gare (x, y du modèle, accès du côté −y) ; à tenir d'accord avec MOBILIER de blender/monorail.py
const BANCS={'ville-1':[-26,-13,26],'ville1':[-26,13,26],'campagne-1':[-20,-9,12]};
const TREMIE={'ville-1':[6,18],'ville1':[-14.4,-2.4]};

export function creerVoyageurs({life,bord}){
  const {trains,ligne}=life,{yM,ST,sol,quai,FERME}=ligne;
  let graine=0x2f6e2b1;const R=()=>{graine|=0;graine=(graine+0x6d2b79f5)|0;let t=Math.imul(graine^(graine>>>15),1|graine);t=(t+Math.imul(t^(t>>>7),61|t))^t;return((t^(t>>>14))>>>0)/4294967296;};
  const f=k=>ST[k].rot?-1:1,genre=k=>ST[k].kind,params=k=>genre(k)==='ville'?VILLE:CAMPAGNE;
  // un quai par côté desservi : cg, son côté dans la gare ; cv, le même dans le repère de la voie
  const quais=[];for(const {k,s0} of ST)for(const cv of ligne.cotes(k)){const cg=cv*f(k);quais.push({k,s0,cv,cg,cle:genre(k)+cg,gens:[],spots:[],arrivee:2+R()*6});}
  const g2v=(q,x,y,h=quai)=>({x:x*f(q.k),y:y*f(q.k),h});
  for(const q of quais){const T=TREMIE[q.cle],trou=x=>T&&x>T[0]-1.2&&x<T[1]+1;
    for(const d of PORTES)for(const e of[-1,1])for(let r=0;r<2;r++)for(let c=0;c<2;c++){const x=d+e*(1.02+0.62*c);if(r&&trou(x))continue;q.spots.push({...g2v(q,x,q.cg*(2.42+0.66*r)),porte:d*f(q.k)});}
    for(const b of BANCS[q.cle])for(const e of[-0.62,0.05,0.62]){const p=g2v(q,b+e,q.cg*4.88);q.spots.push({...p,porte:porte(p.x),banc:true});}}
  const quaiDe=(k,cv)=>quais.find(q=>q.k===k&&q.cv===cv);
  // escalier de la tour, de z au sol : n volées de 3,36 m depuis x0, les paires en ya, les impaires en yb (tower, monorail.py)
  const ZM=21.8,VOLEE=3.36;
  function tour(p,x0,ya,yb,z,n,dev){const x1=x0+VOLEE,e=dev*0.8;for(let k=n-1;k>=0;k--){const pair=k%2===0,y=(pair?ya:yb)+e,a=pair?x1:x0,b=pair?x0:x1,s=Math.sign(b-a),h=z*(k+1)/n,bas=z*k/n;p(a-s*0.6,y,h);p(a,y,h);p(b,y,bas);p(b+s*0.6,y,bas);}
    p(x0-0.75,yb+1,0);const ville=n===11,xa=ville?3.05:2.05,ye=ville?-9.9:-9.7;p(x0-0.75,ye+0.9,0);p(xa,ye+0.9+e*0.5,0);p(xa,ye-0.9,0);}   // jusqu'à l'accès au sous-sol
  // chemin du quai (depuis x) jusqu'au bas de l'escalier
  function sortie(q,x,monte=false){const P=[],T=TREMIE[q.cle],c=q.cg,p=(a,b,h)=>P.push(g2v(q,a,b,h)),gx=x*f(q.k),dev=(monte?1:-1)*(0.14+R()*0.22);   // on monte d'un côté, on descend de l'autre
    if(genre(q.k)==='ville'){const [h0,h1]=T,dans=a=>a>h0-0.8&&a<h1+0.8,haut=c<0?h0:h1,bas=c<0?h1-2.4:h0+2.4,av=haut+(c<0?-0.7:0.7);
      if(!dans(gx)){const loin=c<0?gx>h1:gx<h0;p(gx+Math.sign(haut-gx)*0.8,c*(3.75+dev*0.6));if(loin){p(c<0?h1+1:h0-1,c*2.95);p(haut+(c<0?-0.5:0.5),c*2.95);}else p(av+(c<0?-1.2:1.2),c*(3.9+dev*0.6));}
      else p(haut+(c<0?-0.6:0.6),c*2.95);
      p(av,c*(4.5+dev));p(haut,c*(4.5+dev));p(bas,c*(4.5+dev),ZM);
      // la salle d'échanges, ses portillons (axes tous les 0,9 m), puis la tour
      if(c<0){const l=-2.25-0.9*Math.floor(R()*2)+(monte?1.8:0);p(15.72,-3.4,ZM);p(15,-2.9,ZM);p(1.3,l,ZM);p(-1.3,l,ZM);}else{p(-12.5,3.6+dev,ZM);p(-12,2.8+dev,ZM);}
      p(-2.4+dev,-5.6,ZM);p(-2.4+dev,-12.65+dev*0.5,ZM);p(1.06,-12.65+dev*0.5,ZM);tour(p,-3,-15.55,-14.05,ZM,11,dev);}
    else{p(gx+Math.sign(-2.7-gx)*0.8,-3.75+dev*0.5);p(-2.7+dev*0.8,-4.6);p(-2.7+dev*0.8,-9.2);tour(p,-2,-14.45,-12.95,quai,14,dev);}
    return P;}

  // ---- les gens
  let P=null;const G=[],T=trains.map(()=>({gare:-1,places:new Map()}));const liste=[];
  const creer=(assis)=>{const v=P.habiller(assis);Object.assign(v,{fixe:true,lampe:true,cad:0.10+R()*0.12,x:0,y0:0,z:quai,v:0,allure:0,ch:null,i:0,etat:'',q:null,tr:-1,place:null,ox:0,oy:0,t:0,but:0});G.push(v);return v;};
  const oter=v=>{const i=G.indexOf(v);if(i>=0){G[i]=G[G.length-1];G.pop();}};
  const allureSpot=v=>v.spot.banc?-1:v.parle?-2:0;
  const versVoie=q=>-q.cv*Math.PI/2;              // cap de qui regarde la voie
  function poserQuai(v,q,sp){v.q=q;v.tr=-1;v.spot=sp;v.etat='attend';v.ch=null;v.x=sp.x;v.y0=sp.y;v.z=quai;v.but=v.rot=versVoie(q)+(sp.banc?0:(R()-0.5)*1.3);v.v=0;v.parle=!sp.banc&&R()<0.2;v.allure=allureSpot(v);q.gens.push(v);}
  function poserBord(v,i,pl){v.tr=i;v.q=null;v.place=pl;v.etat='bord';v.ch=null;v.x=pl.x;v.y0=pl.y;v.z=sol;v.rot=v.but=pl.rot+(pl.assis?0:pl.salon?(R()-0.5)*0.5:(R()-0.5)*0.4);v.v=0;v.allure=pl.assis?-1:pl.tient?-4:0;T[i].places.set(pl,v);}
  // place prise, ou trop près du promeneur monté dans cette rame
  const prise=(i,pl)=>T[i].places.has(pl)||(bord.rame===trains[i]&&Math.hypot(bord.veh.x-pl.x,bord.veh.y-pl.y)<(pl.assis?0.75:0.6));
  function choisir(i,x,assis,c=null){let m=null,dm=1e9;for(const pl of PLACES){if(prise(i,pl)||(c!==null&&pl.c!==c)||(pl.assis&&!assis))continue;const d=Math.abs(pl.x-x)*0.5+(pl.assis?0:1.6)+R()*3.2;if(d<dm){dm=d;m=pl;}}return m;}
  const spotLibre=q=>{const L=q.spots.filter(s=>!q.gens.some(v=>v.spot===s));if(!L.length)return null;const b=L.filter(s=>s.banc);return b.length&&R()<0.34?b[Math.floor(R()*b.length)]:L[Math.floor(Math.pow(R(),1.5)*L.length*0.999)];};
  const assisOk=()=>R()<0.8;

  // vient à pied du bas de la gare ; part : déjà parcourue du chemin
  function venir(q,sp,part){const v=creer(sp.banc);v.q=q;v.spot=sp;v.etat='arrive';v.ch=sortie(q,sp.x,true).reverse();v.ch.push({x:sp.x,y:sp.y,h:quai});const i=Math.floor(part*(v.ch.length-1)),a=v.ch[i],b=v.ch[i+1];v.x=a.x;v.y0=a.y;v.z=a.h;v.i=i+1;v.but=v.rot=Math.atan2(b.y-a.y,b.x-a.x);v.allure=1;v.v=v.vm;q.gens.push(v);}

  // ---- état posé : rames garnies, quais peuplés, quelques-uns en chemin
  function reposer(){
    G.length=0;for(const q of quais){q.gens.length=0;q.arrivee=2+R()*6;}
    T.forEach((o,i)=>{o.places.clear();o.gare=-1;const n=34+Math.floor(R()*20);for(let j=0;j<n;j++){const v=creer(assisOk());const L=PLACES.filter(pl=>!prise(i,pl));const A=L.filter(pl=>pl.assis),pl=(A.length&&v.peutAsseoir&&R()<0.8?A:L.filter(pl=>!pl.assis));const c=pl[Math.floor(R()*pl.length)];if(c)poserBord(v,i,c);else oter(v);}});
    for(const q of quais){const n=Math.round(params(q.k).cible*(0.65+R()*0.45));for(let j=0;j<n;j++){const sp=spotLibre(q);if(!sp)break;poserQuai(creer(sp.banc),q,sp);}
      for(let j=0;j<3;j++){const sp=spotLibre(q);if(sp)venir(q,sp,R()*0.8);}}
  }

  // ---- échange en gare : ceux qui descendent d'abord, un par un à chaque porte, puis ceux qui montent
  function arriver(i,k){
    const tr=trains[i],o=T[i];o.gare=k;const C_=ligne.cotes(k),file=new Map(),rang=(d,c)=>{const cle=d+'|'+c,n=file.get(cle)||0;file.set(cle,n+1);return n;};
    let n=o.places.size;const p=params(k).descend+(n>PLEIN-12?0.15:0)-(n<30?0.1:0);
    const D=[...o.places.values()].filter(()=>R()<p).map(v=>({v,d:porte(v.x)})).sort((a,b)=>Math.abs(a.v.x-a.d)-Math.abs(b.v.x-b.d));
    for(const {v,d} of D){const c=C_[C_.length>1&&R()<0.45?1:0],r=rang(d,c);v.etat='descend';v.porte=d;v.cote=c;v.depart=1.0+r*VIF;v.k=k;v.leve=false;n--;}
    for(const q of quais)if(q.k===k)for(const v of [...q.gens].sort((a,b)=>Math.abs(a.x-a.spot.porte)-Math.abs(b.x-b.spot.porte))){
      if(v.etat!=='attend'||n>=PLEIN)continue;const r=rang(v.spot.porte,q.cv);v.etat='monte';v.porte=v.spot.porte;v.cote=q.cv;v.depart=1.9+r*VIF;v.train=i;n++;}
  }
  // points de la place à la porte (dans la rame), et retour
  const couloir=pl=>pl.salon?pl.y*0.6:Math.sign(pl.y||1)*0.04;
  function cheminBord(pl,d){const y=couloir(pl),s=Math.sign(pl.x-d)||1;const L=[{x:pl.x,y:pl.assis?Math.sign(pl.y)*0.62:pl.y,h:sol}];if(!pl.assis)L[0].y=pl.y;L.push({x:pl.x-s*0.35,y,h:sol},{x:d+s*0.55,y,h:sol});return L;}

  // ---- marche le long d'un chemin ; vrai à l'arrivée
  function marcher(v,dt,vm){
    const b=v.ch[v.i],dx=b.x-v.x,dy=b.y-v.y0,d=Math.hypot(dx,dy),fin=v.i===v.ch.length-1;
    if(d<(fin?0.05:0.16)){v.i++;return v.i>=v.ch.length;}
    if(v.suivi<vm)vm=v.suivi;
    v.v+=Math.max(-4*dt,Math.min(2.4*dt,Math.min(vm,fin?0.25+d*2.2:9)-v.v));const pas=Math.min(d,v.v*dt);
    v.x+=dx/d*pas;v.y0+=dy/d*pas;v.z+=(b.h-v.z)*Math.min(1,pas/d);v.but=Math.atan2(dy,dx);
    v.allure+=(Math.min(1,v.v/1.25)-v.allure)*Math.min(1,dt*8);v.ph=(v.ph+pas/(1.42*(v.taille*0.05+0.8)))%1;return false;}
  const tourner=(v,dt,k=7)=>{let r=v.but-v.rot;r=Math.atan2(Math.sin(r),Math.cos(r));v.rot+=r*Math.min(1,dt*k);return Math.abs(r);};
  const versAllure=(v,a,dt,k)=>{const d=a-v.allure;v.allure+=Math.sign(d)*Math.min(Math.abs(d),dt*k);return Math.abs(d)<1e-3;};
  // on s'écarte des autres et du promeneur : décalage latéral, qui se résorbe
  function ecarter(v,dt,voisins,moi){let ex=0,ey=0;const c=Math.cos(v.rot),n=Math.sin(v.rot),px=v.x+v.ox,py=v.y0+v.oy;
    // on ne dépasse pas à travers celui qui marche devant
    v.suivi=9;if(!v.dansPorte)for(const w of voisins){if(!w.ch)continue;const dx=w.x+w.ox-px,dy=w.y0+w.oy-py,a=dx*c+dy*n;if(a>0.02&&a<0.85&&Math.abs(-dx*n+dy*c)<0.36&&Math.cos(w.rot-v.rot)>0.2)v.suivi=Math.min(v.suivi,Math.max(0.3,w.v*(a<0.5?0.7:0.95)));}
    const pousse=(x,y,r,L=1.1)=>{const dx=x-px,dy=y-py,a=dx*c+dy*n,b=-dx*n+dy*c;if(a<-0.15-(L-1.1)*0.6||a>L||Math.abs(b)>r)return;const k=(b>0?-1:1)*(r-Math.abs(b))*(1-Math.max(0,a)/(L*1.3));ex+=-n*k;ey+=c*k;};
    for(const w of voisins)if(w!==v)pousse(w.x+w.ox,w.y0+w.oy,0.46);if(moi)pousse(moi.x,moi.y,0.85,2.2);   // le promeneur : de plus loin, et plus au large
    const e=Math.min(1,dt*(moi?6:4)),l=moi?0.9:0.5;v.ox+=(Math.max(-l,Math.min(l,ex))-v.ox)*e;v.oy+=(Math.max(-l,Math.min(l,ey))-v.oy)*e;
    // et jamais à moins de 50 cm de lui
    if(moi&&!v.dansPorte){const dx=v.x+v.ox-moi.x,dy=v.y0+v.oy-moi.y,d=Math.hypot(dx,dy);if(d<0.5&&d>1e-3){v.ox+=dx/d*(0.5-d);v.oy+=dy/d*(0.5-d);}}
    // jamais dans la caisse ni dans la façade du quai
    if(v.z<quai-0.5){}   // escaliers, salle : la voie est ailleurs
    else if(!v.dansPorte){const y=v.y0+v.oy,a=Math.abs(y),s=Math.sign(y)||1;if(v.tr>=0||Math.abs(v.y0)<SEUIL){const m=Math.abs(v.x+v.ox-porte(v.x))<0.75?1.1:0.68;if(a>m)v.oy=s*Math.max(Math.abs(v.y0),m)-v.y0;}else if(a<2.02)v.oy=s*Math.max(2.02,Math.min(Math.abs(v.y0),2.02))-v.y0;}
    else{v.ox*=0.6;v.oy*=0.6;}}

  // temps qu'il faut pour franchir la porte depuis le quai, une fois devant
  const tempsPorte=v=>(Math.abs(v.x-v.porte)+Math.max(0,Math.abs(v.y0)-1.0))/1.2+0.5;
  function vivre(v,dt){
    v.t+=dt;
    if(v.etat==='attend'){tourner(v,dt,2);v.ph=(v.ph+dt*v.cad)%1;return;}
    if(v.etat==='bord'){v.ph=(v.ph+dt*v.cad*0.6)%1;return;}
    if(v.etat==='arrive'){if(marcher(v,dt,v.vm)){v.etat='pose';v.but=versVoie(v.q)+(v.spot.banc?0:(R()-0.5)*1.2);v.ch=null;}else tourner(v,dt);return;}
    if(v.etat==='pose'){v.ox*=0.9;v.oy*=0.9;const t=tourner(v,dt,5);v.v=0;if(t<0.15&&versAllure(v,allureSpot(v)===-2?0:allureSpot(v),dt,1.6)){v.etat='attend';v.allure=allureSpot(v);}else if(t>=0.15)versAllure(v,0,dt,4);return;}
    if(v.etat==='part'){if(marcher(v,dt,v.vm*1.05))v.fini=true;else tourner(v,dt);return;}
    if(v.etat==='descend'){const tr=trains[v.tr];
      if(!v.ch){ // se lève quand vient son tour ; reste à bord s'il est trop tard
        if(tr.wait<=0||tr.wait<FERME+1.2+Math.abs(v.x-v.porte)/1.1){v.etat=v.leve?'rasseoit':'bord';return;}
        if(tr.arr<v.depart-1.4)return;
        if(v.allure<-2.5){v.allure=Math.min(-3,v.allure+dt*2.5);if(v.allure>-3.001)v.allure=0;v.leve=true;return;}
        v.leve=true;if(v.place.assis&&v.allure<0){v.allure=Math.min(0,v.allure+dt*1.5);v.y0+=(Math.sign(v.place.y)*0.70-v.y0)*Math.min(1,dt*3);return;}
        if(tr.arr<v.depart||tr.ouv<0.75)return;
        const c=v.cote;v.ch=[...cheminBord(v.place,v.porte),{x:v.porte,y:c*0.62,h:sol},{x:v.porte,y:c*2.15,h:quai},{x:v.porte+(R()-0.5)*0.5,y:c*2.75,h:quai}];v.i=0;T[v.tr].places.delete(v.place);v.marche=true;}
      const dehors=Math.abs(v.y0)>BORD+0.1;
      v.dansPorte=!dehors&&Math.abs(v.y0)>0.9;
      if(!dehors&&!v.dansPorte&&(tr.ouv<0.75||tr.wait<FERME+1.0)){ // trop tard : on reprend une place
        const pl=choisir(v.tr,v.x,v.peutAsseoir);if(pl){v.place=pl;T[v.tr].places.set(pl,v);v.ch=cheminBord(pl,v.x).reverse();v.i=0;v.etat='gagne';return;}}
      if(marcher(v,dt,Math.max(1.25,v.vm))){const q=quaiDe(v.k,v.cote);v.q=q;v.tr=-1;v.dansPorte=false;v.etat='part';v.ch=sortie(q,v.x);v.i=0;}
      else tourner(v,dt,9);return;}
    if(v.etat==='rasseoit'){v.etat='gagne';v.ch=[{x:v.x,y:v.y0,h:sol}];v.i=0;return;}
    if(v.etat==='monte'){const tr=trains[v.train];
      if(!v.ch){const tard=tr.wait<=0||tr.gare!==v.q.k||tr.wait<FERME+tempsPorte(v);
        if(tard){v.etat='attend';return;}
        if(tr.arr<v.depart-0.9)return;
        if(v.allure<0){v.allure=v.allure<-1.5?0:Math.min(0,v.allure+dt*1.6);return;}
        if(tr.arr<v.depart||tr.ouv<0.75)return;
        const pl=choisir(v.train,v.porte,v.peutAsseoir);if(!pl){v.etat='attend';v.allure=allureSpot(v);return;}
        v.place=pl;T[v.train].places.set(pl,v);const c=v.cote,q=v.q.gens;q.splice(q.indexOf(v),1);
        v.ch=[{x:v.porte+Math.sign(v.x-v.porte)*0.3,y:c*2.2,h:quai},{x:v.porte,y:c*1.9,h:quai},{x:v.porte,y:c*0.62,h:sol},...cheminBord(pl,v.porte).reverse()];v.i=0;}
      const dedans=Math.abs(v.y0)<1.1;v.dansPorte=!dedans&&Math.abs(v.y0)<2.05;
      if(!dedans&&!v.dansPorte&&tr.wait<FERME+(Math.abs(v.y0)-0.9)/1.2+0.25){ // les portes se ferment : on attendra la suivante
        T[v.train].places.delete(v.place);v.place=null;v.q.gens.push(v);v.etat='arrive';v.ch=[{x:v.spot.x,y:v.spot.y,h:quai}];v.i=0;return;}
      if(dedans){v.tr=v.train;v.q=null;v.etat='gagne';v.dansPorte=false;}
      if(marcher(v,dt,Math.max(1.2,v.vm))){v.etat='gagne';v.ch=null;v.tr=v.train;}else tourner(v,dt,9);return;}
    if(v.etat==='gagne'){const pl=v.place;
      if(v.ch){if(marcher(v,dt,1.05))v.ch=null;else tourner(v,dt,8);return;}
      v.ox*=0.85;v.oy*=0.85;v.v=0;v.but=pl.rot;const t=tourner(v,dt,5);if(t>0.2){versAllure(v,0,dt,4);return;}
      if(pl.assis){v.y0+=(pl.y-v.y0)*Math.min(1,dt*3);v.x+=(pl.x-v.x)*Math.min(1,dt*3);if(versAllure(v,-1,dt,1.3))v.etat='bord';}
      else if(pl.tient){if(v.allure>-2.9)v.allure=v.allure>0.02?v.allure-Math.min(v.allure,dt*4):-3;else if(versAllure(v,-4,dt,2))v.etat='bord';}
      else if(versAllure(v,0,dt,4))v.etat='bord';}
  }

  let sale=true,sauts=-1;
  // j : promeneur dans l'anneau {s, y, h} (h absolue), ou null
  function update(dt,j,passants){
    P=passants;if(P)P.voyageurs=liste;if(!P||life.model.state!=='pret'){liste.length=0;return;}
    if(!j){sale=true;liste.length=0;return;}
    if(sale||sauts!==ligne.sauts){sale=false;sauts=ligne.sauts;reposer();}
    avancerGens(Math.min(dt,0.1),j);placer();}
  function avancerGens(dt,j){
    trains.forEach((tr,i)=>{if(tr.wait>0&&T[i].gare!==tr.gare)arriver(i,tr.gare);else if(tr.wait<=0)T[i].gare=-1;});
    // de nouveaux voyageurs arrivent par l'escalier
    for(const q of quais){q.arrivee-=dt;if(q.arrivee>0)continue;q.arrivee=2+R()*4.5;if(q.gens.length>=params(q.k).cible)continue;const sp=spotLibre(q);if(!sp)continue;
      venir(q,sp,0);}
    for(let i=G.length-1;i>=0;i--){const v=G[i];vivre(v,dt);if(v.fini)oter(v);}
    // évitement et garde des portes : seulement pour ceux qui marchent ; une porte occupée retient la rame
    for(const v of G){if(!v.ch)continue;const ref=v.tr>=0?trains[v.tr].s:v.q?v.q.s0:trains[v.train].s;
      if(v.dansPorte){const tr=trains[v.tr>=0?v.tr:v.train];if(tr.wait>0&&tr.wait<FERME+0.4)tr.wait=FERME+0.4;}
      const d=Math.abs(dS(ref+v.x,j.s));if(d>70){v.ox=v.oy=0;v.suivi=9;continue;}
      const V=G.filter(w=>w!==v&&w.etat!=='bord'&&Math.abs(w.z-v.z)<1&&(w.tr>=0)===(v.tr>=0)&&Math.abs(w.x-v.x)<1.6&&Math.abs(w.y0-v.y0)<1.6&&(v.tr>=0?w.tr===v.tr:w.q?.k===v.q?.k));
      ecarter(v,dt,V,Math.abs(j.h-v.z)<1.2&&d<4&&Math.abs(j.y-yM-v.y0)<4?{x:dS(j.s,ref),y:j.y-yM}:null);}
  }
  // positions dans l'anneau, relues par passants.js
  function placer(){liste.length=0;for(const v of G){const ref=v.tr>=0?trains[v.tr].s:v.q?v.q.s0:trains[v.train].s;v.s=wrapS(ref+v.x+v.ox);v.y=yM+v.y0+v.oy;v.h0=v.z;v.sansOmbre=v.allure<0&&v.allure>=-1.4;liste.push(v);}}
  // un voyageur se tient-il à moins de r de (x, y) dans la rame tr ? (bord.js)
  bord.gens.gene=(tr,x,y,r)=>{const i=trains.indexOf(tr);if(i<0)return false;for(const v of G)if((v.tr===i||(v.etat==='monte'&&v.train===i&&v.ch))&&Math.hypot(v.x+v.ox-x,v.y0+v.oy-y)<r)return true;return false;};
  return {update,gens:G,quais,trains:T,reposer,
    get stats(){const e={};for(const v of G)e[v.etat]=(e[v.etat]||0)+1;return {total:G.length,...e};}};
}
