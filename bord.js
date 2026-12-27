// Le monorail vu par le promeneur : monter au quai, prendre la rame, regarder défiler l'anneau par les fenêtres, descendre
// à une autre gare. Les rames elles-mêmes (marche, arrêts, modèles) sont dans life.js ; la marche à bord, dans walker.js.
//
// Repères : dans la rame, x le long de l'anneau depuis le milieu de la rame (l'avant vers +x), y en travers (axe de la station).
// En gare, (x, y) du modèle, dont l'accès est toujours du côté −y : s = s0 + f·x, y = yM + f·y (f = −1 si la gare est retournée).
import {C,FLOOR} from './zones.js';
import {voiture,libre,porte,PLACES} from './rame.js';

export function creerBord({life,walker,addRect,heightAt,gares,OMEGA}){
  const {VMAX,FERME,yM,ST,sol,quai,aQuai,prochaine,attente,avancer,duree}=life.ligne;
  const dS=(a,b)=>{let d=a-b;d-=Math.round(d/C)*C;return d;};
  const f=k=>ST[k].rot?-1:1,ville=k=>ST[k].kind==='ville',pied=k=>ville(k)?-16.5:-15.4;
  const EMBARQUE=FERME+0.6;   // s : en deçà, les portes se ferment, on n'y monte plus

  // ---------- quais : planchers et garde-corps (ceux-ci n'arrêtent que les piétons, pas le vol) ----------
  for(const {k,s0} of ST){const X=ville(k)?34:30;
    const pose=(x0,x1,y0,y1,h,b,marche)=>{const g=f(k),a=[g*x0,g*x1].sort((p,q)=>p-q),c=[g*y0,g*y1].sort((p,q)=>p-q);addRect(s0+a[0],s0+a[1],yM+c[0],yM+c[1],h,b).marche=!!marche;};
    const mur=(x0,x1,y0,y1)=>pose(x0,x1,y0,y1,quai+3,quai-0.3,true);
    mur(-X-1,X+1,-1.45,1.45);                                                       // bord de quai, au droit de la voie
    for(const sg of ville(k)?[-1,1]:[-1]){
      pose(-X,X,sg*1.58,sg*6,quai,quai-0.5);
      mur(-X-1,X+1,sg*5.55,sg*6.2);for(const e of[-1,1])mur(e*X,e*(X+1),sg*1.4,sg*6.2);
      if(ville(k)){const [a,b]=sg<0?[6,18]:[-14.4,-2.4];mur(a,b,sg*3.5,sg*6);}}}    // trémies des escaliers

  // ---------- la rame ----------
  // (son plan est dans rame.js) ; gens.gene(tr, x, y, r) : un voyageur s'y tient-il ? (voyageurs.js)
  const gens={gene:()=>false};
  let tr=null,cible=null;const DEBOUT=1.7,ASSIS=1.2;
  const veh={x:0,y:0,oeil:DEBOUT,assis:false,
    // on ne traverse pas les gens ; déjà au contact, on peut s'écarter
    libre:(x,y)=>libre(x,y)&&(!gens.gene(tr,x,y,0.4)||gens.gene(tr,veh.x,veh.y,0.4)),
    lever(){if(!veh.assis)return;veh.assis=false;veh.oeil=DEBOUT;cible=null;veh.y=Math.sign(veh.y)*0.66;},
    placer(p,dt){
      if(cible){const e=Math.min(1,dt*6);veh.x+=(cible.x-veh.x)*e;veh.y+=(cible.y-veh.y)*e;}
      const phi=(tr.s+veh.x)/FLOOR,r=FLOOR-sol;p.set(Math.cos(phi)*r,yM+veh.y,Math.sin(phi)*r);}};
  // la place assise la plus proche, dos à la vitre : on regarde par celle d'en face, du côté où l'on regardait déjà
  function asseoir(){
    if(!tr)return;if(veh.assis){veh.lever();return;}
    const cote=Math.sin(walker.yaw)<0?1:-1,c=voiture(veh.x).c;let m=null,dm=1e9;
    for(const p of PLACES){if(!p.assis||p.c!==c||gens.gene(tr,p.x,p.y,0.3))continue;const d=Math.abs(p.x-veh.x)+(p.y*cote>0?0:1.2);if(d<dm){dm=d;m=p;}}
    if(!m)return;cible={x:m.x,y:m.y};veh.assis=true;veh.oeil=ASSIS;walker.setView(m.rot,0);}

  // on entre par la porte la plus proche et l'on se tient à la fenêtre voisine, du côté du milieu de l'anneau (+y)
  function embarquer(t,x){tr=t;tr.wait=Math.max(tr.wait,FERME+2.4);const p=porte(x),v=voiture(p),d=-Math.sign(v.l*v.sens);
    veh.x=p+d*1.4;veh.y=0.66;                                       // la première place dégagée le long de la vitre
    for(const [e,y] of[[1.4,0.66],[1.9,0.66],[2.4,0.66],[0.5,0.7],[1.4,-0.66],[1.9,-0.66],[2.9,0.66]])if(libre(p+d*e,y)&&!gens.gene(tr,p+d*e,y,0.42)){veh.x=p+d*e;veh.y=y;break;}
    veh.assis=false;veh.oeil=DEBOUT;cible=null;life.ligne.aBord(true);walker.enterBord(veh,1.25,-0.16);}
  function quitter(){if(!tr)return;tr=null;cible=null;life.ligne.aBord(false);}

  // ---------- positions d'arrivée du promeneur : {s, y, yaw, h} ----------
  const surQuai=k=>({s:ST[k].s0-f(k)*3.2,y:yM-f(k)*4.3,yaw:(f(k)<0?Math.PI:0)+0.45,h:quai});   // le quai et la rame en enfilade
  const auPied=k=>{const y=yM+f(k)*(pied(k)-2.2);return {s:ST[k].s0,y,yaw:-f(k)*Math.PI/2,h:Math.max(0,heightAt(ST[k].s0,y))};};
  // descente : toujours du côté de l'accès (seul quai des gares de campagne)
  const sortie=()=>{const k=tr.gare;return {k,s:tr.s+porte(veh.x),y:yM-f(k)*2.6,yaw:-f(k)*Math.PI/2,h:quai};};

  // gare dont le promeneur foule le quai, et ses coordonnées dans la gare
  function gare(st){for(const {k,s0} of ST){const x=f(k)*dS(st.s,s0),y=f(k)*(st.y-yM);if(Math.abs(x)<36&&Math.abs(y)<24)return {k,x,y};}return null;}
  const auQuai=st=>{if(tr||Math.abs(st.alt-quai)>0.6)return null;const g=gare(st);return g&&Math.abs(g.y)<6.2?g:null;};
  // action offerte par la touche E
  function action(st){
    if(life.model.state!=='pret')return null;            // la rame de repli n'a pas d'intérieur
    if(tr)return tr.wait>EMBARQUE?{mono:'descendre',label:'Descendre ('+gares[tr.gare]+')'}:null;
    const q=auQuai(st);
    if(q){const t=aQuai(q.k);
      const acces=Math.abs(q.x)<4&&q.y<-4.6;                // devant la tour d'accès, on peut redescendre même si une rame attend
      if(t&&t.wait>EMBARQUE&&!acces&&Math.abs(dS(st.s,t.s))<27)return {mono:'monter',k:q.k,label:'Monter dans la rame vers '+gares[t.vers]};
      return {mono:'sol',k:q.k,label:'Redescendre au pied de la gare'};}
    const g=gare(st);
    return g&&Math.abs(g.x)<3.5&&g.y<pied(g.k)+0.4&&g.y>pied(g.k)-5&&st.alt-heightAt(st.s,st.y)<1?{mono:'quai',k:g.k,label:'Monter au quai du monorail ('+gares[g.k]+')'}:null;}

  const delai=t=>{t=Math.max(0,Math.round(t));return t<60?t+' s':Math.floor(t/60)+' min '+String(t%60).padStart(2,'0');};
  // message de l'interface, sur le quai ou à l'arrêt ; mesures à bord : [valeur, libellé]
  function texte(st){
    if(tr)return tr.wait>0?`Arrêt ${gares[tr.gare]}, départ dans ${delai(tr.wait)}`:null;
    const q=auQuai(st);if(!q)return null;const a=attente(q.k),t=prochaine(q.k);
    return `Gare ${gares[q.k]}, `+(a===0?`rame à quai, départ dans ${delai(t.wait)}`:`prochaine rame dans ${delai(a)}`);}
  const vitesse=()=>[Math.round((tr?tr.v:0)*3.6)+' km/h','vitesse'];
  const gareSuivante=()=>tr?[delai(duree(tr)),'pour '+gares[tr.vers]]:['','gare'];
  return {gens,action,texte,vitesse,prochaine:gareSuivante,embarquer,quitter,asseoir,surQuai,auPied,sortie,avancer,aQuai,
    // la rame roule à contresens de la rotation : sa vitesse s'en retranche, on y pèse moins lourd
    pesanteur:rho=>(OMEGA*rho-(tr?tr.v:0))**2/rho/9.81,
    get rame(){return tr;},get allure(){return tr?tr.v/VMAX:0;},veh};
}
