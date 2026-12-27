// Le monorail vu par le promeneur : monter au quai, prendre la rame, regarder défiler l'anneau par les fenêtres, descendre
// à une autre gare. Les rames elles-mêmes (marche, arrêts, modèles) sont dans life.js ; la marche à bord, dans walker.js.
//
// Repères : dans la rame, x le long de l'anneau depuis le milieu de la rame (l'avant vers +x), y en travers (axe de la station).
// En gare, (x, y) du modèle, dont l'accès est toujours du côté −y : s = s0 + f·x, y = yM + f·y (f = −1 si la gare est retournée).
import {C,FLOOR} from './zones.js';

export function creerBord({life,walker,addRect,heightAt,gares,OMEGA}){
  const {NC,carSp,VMAX,yM,ST,sol,quai,aQuai,prochaine,attente,avancer,duree}=life.ligne;
  const dS=(a,b)=>{let d=a-b;d-=Math.round(d/C)*C;return d;};
  const f=k=>ST[k].rot?-1:1,ville=k=>ST[k].kind==='ville',pied=k=>ville(k)?-16.5:-15.4;
  const ABORD=5;              // profondeur de quai d'où l'on monte (derrière : l'accès au sol)
  const EMBARQUE=1.2;         // s : en deçà, la rame part, on n'y monte plus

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
  // où l'on tient debout : couloir entre les bancs, plateformes des portes, passages entre voitures, porte des cabines
  const voiture=x=>{const c=Math.max(0,Math.min(NC-1,Math.round((NC-1)/2-x/carSp))),l=x-((NC-1)/2-c)*carSp;return {c,bout:c===0||c===NC-1,l:c===NC-1?-l:l,sens:c===NC-1?-1:1};};
  function libre(x,y){const {bout,l}=voiture(x),a=Math.abs(y),av=bout?2.8:6.2;
    if(bout&&l>3.15)return false;
    if(l>av||l<-6.2)return a<0.28;
    const p=Math.abs(Math.abs(l)-3.2);
    if(p<0.7&&!(bout&&l>0))return a<1.08&&Math.hypot(p,a-0.55)>0.16;                // plateforme, moins les barres
    return a<0.76;}
  const bancs=bout=>bout?[[-5.9,-4.4],[-2,2]]:[[-5.9,-4.4],[-2,2],[4.4,5.9]];
  const portes=[];for(let c=0;c<NC;c++)for(const l of[-3.2,3.2]){if((c===0&&l>0)||(c===NC-1&&l<0))continue;portes.push(((NC-1)/2-c)*carSp+l);} // sauf celles des cabines
  const porte=x=>portes.reduce((a,b)=>Math.abs(b-x)<Math.abs(a-x)?b:a);

  let tr=null,cible=null;const DEBOUT=1.7,ASSIS=1.2;
  const veh={x:0,y:0,oeil:DEBOUT,assis:false,libre,
    lever(){if(!veh.assis)return;veh.assis=false;veh.oeil=DEBOUT;cible=null;veh.y=Math.sign(veh.y)*0.7;},
    placer(p,dt){
      if(cible){const e=Math.min(1,dt*6);veh.x+=(cible.x-veh.x)*e;veh.y+=(cible.y-veh.y)*e;}
      const phi=(tr.s+veh.x)/FLOOR,r=FLOOR-sol;p.set(Math.cos(phi)*r,yM+veh.y,Math.sin(phi)*r);}};
  // la place assise la plus proche, dos à la vitre : on regarde par celle d'en face, du côté où l'on regardait déjà
  function asseoir(){
    if(!tr)return;if(veh.assis){veh.lever();return;}
    const v=voiture(veh.x),x0=veh.x-v.l*v.sens;let m=null;
    for(const [a,b] of bancs(v.bout)){const l=Math.max(a+0.3,Math.min(b-0.3,v.l));if(m===null||Math.abs(l-v.l)<Math.abs(m-v.l))m=l;}
    const cote=Math.sin(walker.yaw)<0?1:-1;
    cible={x:x0+m*v.sens,y:cote*1.1};veh.assis=true;veh.oeil=ASSIS;walker.setView(-cote*Math.PI/2,0);}

  // on entre par la porte la plus proche et l'on se tient à la fenêtre voisine, du côté du milieu de l'anneau (+y)
  function embarquer(t,x){tr=t;tr.wait=Math.max(tr.wait,5);{const p=porte(x);veh.x=p-Math.sign(voiture(p).l*voiture(p).sens)*1.4;}veh.y=0.7;veh.assis=false;veh.oeil=DEBOUT;cible=null;life.ligne.aBord(true);
    walker.enterBord(veh,1.25,-0.16);}
  function quitter(){if(!tr)return;tr=null;cible=null;life.ligne.aBord(false);}

  // ---------- positions d'arrivée du promeneur : {s, y, yaw, h} ----------
  const surQuai=k=>({s:ST[k].s0,y:yM-f(k)*4.3,yaw:f(k)*Math.PI/2,h:quai});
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
      if(t&&t.wait>EMBARQUE&&Math.abs(q.y)<ABORD&&Math.abs(dS(st.s,t.s))<27)return {mono:'monter',k:q.k,label:'Monter dans la rame vers '+gares[t.vers]};
      return q.y<-3.7&&Math.abs(q.x)<4?{mono:'sol',k:q.k,label:'Redescendre au pied de la gare'}:null;}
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
  return {action,texte,vitesse,prochaine:gareSuivante,embarquer,quitter,asseoir,surQuai,auPied,sortie,avancer,aQuai,
    // la rame roule à contresens de la rotation : sa vitesse s'en retranche, on y pèse moins lourd
    pesanteur:rho=>(OMEGA*rho-(tr?tr.v:0))**2/rho/9.81,
    get rame(){return tr;},get allure(){return tr?tr.v/VMAX:0;},veh};
}
