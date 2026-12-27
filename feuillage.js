// Textures de feuillage découpé (tex/v/*.webp, fabriquées par blender/feuillages.py) : couleur opaque dans la moitié haute
// de l'image, découpe dans la moitié basse. Les niveaux de réduction sont calculés ici, car la réduction ordinaire moyenne la
// découpe : de fines feuilles passent alors sous le seuil d'alphaTest et l'arbre se dégarnit avec la distance. À chaque niveau
// l'alpha est donc remonté pour que la même part de l'image dépasse le seuil. Vaut pour les deux rendus et pour les ombres.
import * as THREE from 'three';

export const SEUIL=0.42;   // alphaTest de tous les feuillages

function reduire(a,w,h){const W=Math.max(1,w>>1),H=Math.max(1,h>>1),o=new Uint8ClampedArray(W*H*4),dx=w>1?4:0,dy=h>1?w*4:0;
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){const p=((h>1?2*y:y)*w+(w>1?2*x:x))*4,q=(y*W+x)*4;
    for(let c=0;c<4;c++)o[q+c]=(a[p+c]+a[p+dx+c]+a[p+dy+c]+a[p+dx+dy+c]+2)>>2;}
  return {data:o,width:W,height:H};}
// facteur d'alpha qui rend à un niveau la couverture voulue (histogramme : la part des texels au-dessus du seuil)
function facteur(a,part){const n=a.length/4,H=new Uint32Array(256);for(let i=3;i<a.length;i+=4)H[a[i]]++;
  let s=0,v=255;for(;v>0;v--){s+=H[v];if(s>=part*n)break;}return v>0?SEUIL*255/v:1;}

function niveaux(data,w,h){
  let c=0;for(let i=3;i<data.length;i+=4)if(data[i]>SEUIL*255)c++;const part=c/(w*h),L=[{data,width:w,height:h}];
  let b=L[0];while(b.width>1||b.height>1){b=reduire(b.data,b.width,b.height);L.push(b);}   // réduits d'après l'alpha brut
  for(let k=1;k<L.length;k++){const a=L[k].data,f=Math.min(4,Math.max(1,facteur(a,part)));if(f>1)for(let i=3;i<a.length;i+=4)a[i]=a[i]*f;}
  return L.map(m=>({data:new Uint8Array(m.data.buffer),width:m.width,height:m.height}));}

function remplir(t,data,w,h){const L=niveaux(data,w,h);t.image={data:L[0].data,width:w,height:h};t.mipmaps=L;t.needsUpdate=true;}
function vide(ANISO,w,h){const t=new THREE.DataTexture(new Uint8Array(w*h*4),w,h,THREE.RGBAFormat);   // invisible en attendant l'image
  t.colorSpace=THREE.SRGBColorSpace;t.minFilter=THREE.LinearMipmapLinearFilter;t.magFilter=THREE.LinearFilter;t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=ANISO;t.generateMipmaps=false;return t;}

// w × h : taille utile (la texture GPU garde sa taille : elle est créée d'emblée à la bonne)
export function textureFeuillage(nom,w,h,ANISO){const t=vide(ANISO,w,h);remplir(t,new Uint8ClampedArray(w*h*4),w,h);
  const img=new Image();
  t.userData.prete=new Promise(ok=>{
    img.onload=()=>{const cv=document.createElement('canvas');cv.width=w;cv.height=2*h;const x=cv.getContext('2d',{willReadFrequently:true});x.drawImage(img,0,0,w,2*h);
      const S=x.getImageData(0,0,w,2*h).data,d=new Uint8ClampedArray(w*h*4);
      for(let y=0;y<h;y++){const o=(h-1-y)*w*4;   // v vers le haut
        for(let i=0;i<w;i++){const p=(y*w+i)*4,q=o+i*4;d[q]=S[p];d[q+1]=S[p+1];d[q+2]=S[p+2];d[q+3]=S[p+h*w*4];}}
      remplir(t,d,w,h);ok(true);};
    img.onerror=()=>{console.warn('Feuillage absent : '+nom);ok(false);};});
  img.src=new URL(`./tex/v/${nom}.webp`,import.meta.url).href;return t;}

// dessin au canevas (fleurs, lavande) : la couleur des pixels vides prend la teinte moyenne du dessin
export function textureDessin(cv,ANISO){const w=cv.width,h=cv.height,S=cv.getContext('2d').getImageData(0,0,w,h).data,d=new Uint8ClampedArray(w*h*4),m=[0,0,0];let n=0;
  for(let i=0;i<S.length;i+=4)if(S[i+3]>128){n++;for(let c=0;c<3;c++)m[c]+=S[i+c];}
  for(let y=0;y<h;y++)for(let i=0;i<w;i++){const p=(y*w+i)*4,q=((h-1-y)*w+i)*4,a=S[p+3];for(let c=0;c<3;c++)d[q+c]=a>8?S[p+c]:m[c]/n;d[q+3]=a;}
  const t=vide(ANISO,w,h);remplir(t,d,w,h);return t;}
