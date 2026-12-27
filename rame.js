// Plan d'une rame du monorail, partagé par life.js (portes), bord.js (le promeneur) et voyageurs.js. Il suit
// blender/monorail.py : y toucher ici sans refaire le modèle (ou l'inverse) décale les gens des sièges et des portes.
// Repère : x le long de l'anneau depuis le milieu de la rame (l'avant vers +x), y en travers ; mètres.
export const NC=4,PAS_V=14.1,BAIE=3.2,DEMI_BAIE=0.7;
const NEZ=3.2,L_NEZ=3.4;                         // le nez commence à 3,2 m du milieu des voitures de tête
// voiture où tombe x, et abscisse l dans cette voiture ; en queue, l est comptée vers le nez elle aussi
export const voiture=x=>{const c=Math.max(0,Math.min(NC-1,Math.round((NC-1)/2-x/PAS_V))),l=x-((NC-1)/2-c)*PAS_V,q=c===NC-1;return {c,bout:c===0||q,l:q?-l:l,sens:q?-1:1};};
const versX=(c,l)=>((NC-1)/2-c)*PAS_V+(c===NC-1?-l:l);
// milieux des baies, d'arrière en avant : deux par voiture, une seule en tête et en queue
export const PORTES=[];for(let c=0;c<NC;c++)for(const l of c===0||c===NC-1?[-BAIE]:[-BAIE,BAIE])PORTES.push(versX(c,l));PORTES.sort((a,b)=>a-b);
export const porte=x=>PORTES.reduce((a,b)=>Math.abs(b-x)<Math.abs(a-x)?b:a);
// où l'on tient debout : couloir entre les places, plateformes, passages entre voitures, salons des deux bouts
export function libre(x,y){const {bout,l}=voiture(x),a=Math.abs(y);
  if(bout&&l>2.35){const t=Math.max(0,(l-NEZ)/L_NEZ);return l<5.3&&a<Math.min(1.12,1.47*Math.sqrt(1-t*t*t)-0.32);}
  if(Math.abs(l)>6.15)return a<0.42;
  const p=Math.abs(Math.abs(l)-BAIE);
  if(p<0.78&&!(bout&&l>0))return a<1.14&&Math.hypot(p,a)>0.2;
  return a<0.72;}
// places : assises (dos à la vitre) et debout (poignées, salons). rot : cap du voyageur, dans (s, y)
export const PLACES=[];
for(let c=0;c<NC;c++){const bout=c===0||c===NC-1,rang=(m,n)=>{for(let i=0;i<n;i++)for(const sg of[-1,1])PLACES.push({c,x:versX(c,m+(i-(n-1)/2)*0.52),y:sg*1.13,rot:-sg*Math.PI/2,assis:true});};
  rang(-5.25,4);rang(bout?0.025:0,8);if(!bout)rang(5.25,4);
  for(const l of bout?[-1.5,-0.45,0.6,1.65]:[-1.55,-0.5,0.55,1.6])for(const sg of[-1,1])PLACES.push({c,x:versX(c,l),y:sg*0.42,rot:sg*Math.PI/2,tient:true});
  if(bout)for(const y of[-0.55,0.05,0.62])PLACES.push({c,x:versX(c,5.15),y,rot:c===0?0:Math.PI,salon:true});}
