// ============================================================================
//  Ashar IV : ciel, soleil, étoiles, station au zénith, câble au-delà du maillage,
//  brouillard de poussière en altitude (même formule pour le ciel et pour tous les matériaux).
// ============================================================================
import { PLANET_R, STATION_ALT } from './site.js';
import { NOEUDS } from '../rendu.js';
const SN = NOEUDS ? await import('./surface-tsl.js') : null;   // WebGPU : shaders de la surface en TSL


// uniformes partagés par tous les matériaux de la surface
export function makeAtmo(THREE) {
  return {
    uSun: { value: new THREE.Vector3(0, 1, 0) },
    uFogA: { value: 1 / 11000 },           // densité au sol (1/m)
    uFogB: { value: 1 / 7000 },            // inverse de la hauteur d'échelle
    uFogCol: { value: new THREE.Color() }, // poussière éclairée, dos au soleil
    uFogSun: { value: new THREE.Color() }, // poussière éclairée, vers le soleil
    uNight: { value: 0 },                  // 0 jour … 1 nuit (éclairages)
    uStorm: { value: 0 },
    uTime: { value: 0 },
  };
}

// brouillard en altitude : densité a·exp(−b·y), intégrée le long du rayon
export const FOG_PARS_V = `varying vec3 vFogW;`;
export const FOG_V = `vFogW = transpose(mat3(viewMatrix)) * mvPosition.xyz;`;
export const FOG_PARS_F = `varying vec3 vFogW;
uniform vec3 uSun, uFogCol, uFogSun; uniform float uFogA, uFogB;
float fogAmount(vec3 rel){
  float t=length(rel); vec3 rd=rel/max(t,1e-3);
  float y0=max(cameraPosition.y,-600.0);
  float k=rd.y*uFogB; float tau;
  if(abs(k*t)<1e-3) tau=uFogA*exp(-uFogB*y0)*t;
  else tau=uFogA*exp(-uFogB*y0)*(1.0-exp(-k*t))/k;
  return 1.0-exp(-max(tau,0.0));
}
vec3 fogColor(vec3 rd){ float s=max(dot(rd,uSun),0.0); return mix(uFogCol,uFogSun,pow(s,6.0)*0.8+pow(s,40.0)*0.6); }`;
export const FOG_F = `{ float fa=fogAmount(vFogW); gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor(normalize(vFogW)),fa); }`;

// greffe le brouillard (et des uniformes) dans un matériau standard, sans toucher aux ShaderChunk globaux
export function fogify(mat, atmo, extra) {
  // WebGPU : le brouillard est un scene.fogNode (surface-tsl.js, brouillard) ; les retouches « extra » ont leur portage
  if (NOEUDS) { mat.userData.brouillard = true; return mat; }
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    Object.assign(sh.uniforms, atmo);
    sh.vertexShader = sh.vertexShader.replace('#include <fog_pars_vertex>', FOG_PARS_V).replace('#include <fog_vertex>', FOG_V);
    sh.fragmentShader = sh.fragmentShader.replace('#include <fog_pars_fragment>', FOG_PARS_F).replace('#include <fog_fragment>', FOG_F);
    if (extra) extra(sh);
    if (prev) prev(sh, r);
  };
  mat.customProgramCacheKey = () => 'ashar-' + (mat.userData.key || mat.type);
  return mat;
}

// ---------------------------------------------------------------- dôme céleste
export function buildSky(THREE, atmo) {
  const uni = {
    ...atmo,
    uZen: { value: new THREE.Color() }, uHor: { value: new THREE.Color() },
    uSunI: { value: 40 }, uPix: { value: 0.001 }, uCabs: { value: new Array(8).fill(0) },
    uStarRot: { value: new THREE.Matrix3() }, uCableTop: { value: 30000 },
  };
  const mat = NOEUDS ? SN.cielMat(uni) : new THREE.ShaderMaterial({
    uniforms: uni, depthWrite: false, side: THREE.BackSide,
    vertexShader: `varying vec3 vDir; void main(){ vDir=(modelMatrix*vec4(position,0.0)).xyz; vec4 p=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.0); gl_Position=p.xyww; gl_Position.z=p.w*0.99999; }`,
    fragmentShader: `varying vec3 vDir;
      uniform vec3 uSun,uFogCol,uFogSun,uZen,uHor; uniform float uSunI,uNight,uStorm,uPix,uTime,uCableTop,uFogA,uFogB; uniform float uCabs[8]; uniform mat3 uStarRot;
      const float PR=${PLANET_R.toFixed(1)}, SA=${STATION_ALT.toFixed(1)};
      float h3(vec3 p){ p=fract(p*vec3(443.897,441.423,437.195)); p+=dot(p,p.yzx+19.19); return fract((p.x+p.y)*p.z); }
      // ce point d'altitude s (au-dessus de la tour) est-il au soleil ou dans l'ombre de la planète ?
      float lit(float s){ vec3 p=vec3(0.0,PR+s,0.0); float d=dot(p,uSun); if(d>0.0) return 1.0; float r=length(p-d*uSun); return smoothstep(PR*0.995,PR*1.01,r); }
      void main(){
        vec3 rd=normalize(vDir); float y=rd.y;
        float sd=max(dot(rd,uSun),0.0);
        // dégradé : zénith fin et sombre, horizon chargé de poussière, halo froid autour du soleil
        float hz=pow(1.0-max(y,0.0),5.0);
        vec3 col=mix(uZen,uHor,hz);
        float day=clamp(uSun.y*4.0+0.35,0.0,1.0);
        col+=vec3(0.55,0.70,0.95)*pow(sd,12.0)*0.9*day*(1.0-uStorm*0.8);           // halo bleuté (diffusion avant)
        col+=vec3(1.0,0.92,0.85)*pow(sd,180.0)*2.5*day;
        // étoiles (s'effacent sous la poussière et le jour)
        float starV=uNight*(1.0-uStorm)*smoothstep(-0.05,0.25,y);
        if(starV>0.01){ vec3 sp=uStarRot*rd*380.0; vec3 c=floor(sp); float hh=h3(c);
          if(hh>0.993){ vec3 f=fract(sp)-0.5; float m=smoothstep(0.18,0.0,length(f)); float tw=0.75+0.25*sin(uTime*3.0+hh*90.0);
            col+=vec3(0.9+0.2*h3(c+3.1),0.9,0.85+0.3*h3(c+7.7))*m*tw*starV*pow((hh-0.993)*143.0,3.0)*2.2; }
          float band=exp(-pow(dot(uStarRot*rd,normalize(vec3(0.3,0.2,1.0)))*3.2,2.0));
          col+=vec3(0.035,0.03,0.04)*band*starV*(0.6+0.4*h3(floor(uStarRot*rd*60.0))); }
        // soleil : petit disque blanc
        float sunA=0.0032; float ang=acos(clamp(dot(rd,uSun),-1.0,1.0));
        col+=vec3(1.0,0.98,0.95)*uSunI*smoothstep(sunA,sunA*0.75,ang)*(1.0-uStorm*0.97);
        col+=vec3(1.0,0.95,0.9)*uSunI*0.004*exp(-ang*55.0)*(1.0-uStorm);
        // câble au-dessus du maillage : arc de grand cercle entre son sommet et le zénith
        vec3 cam=cameraPosition; float hd=length(cam.xz);
        vec3 up=vec3(0.0,1.0,0.0), dTop=normalize(vec3(-cam.x,uCableTop-cam.y,-cam.z));
        vec3 n=cross(dTop,up); float nl=length(n);
        float cab=0.0, cabSun=0.0;
        if(nl>1e-6 && y>0.0){ n/=nl; float a=dot(rd,n); vec3 p=normalize(rd-a*n);
          if(dot(cross(dTop,p),n)>=0.0 && dot(cross(p,up),n)>=-1e-5){
            float e=atan(p.y,length(p.xz)); float s=cam.y+hd*tan(e); float dist=hd/max(cos(e),1e-4);
            float w=max(10.0/dist,uPix); float cov=min(1.0,(10.0/dist)/uPix);
            float k=smoothstep(w,w*0.3,abs(a))*cov; float L=lit(s);
            cab=k*(0.35+0.65*L); cabSun=L;
            for(int i=0;i<8;i++){ float cs=uCabs[i]; if(cs<=uCableTop) continue; float ce=atan(cs-cam.y,hd);
              float dd=length(vec2(a,e-ce)); col+=vec3(1.0,0.85,0.6)*smoothstep(uPix*2.5,0.0,dd)*(1.5+3.0*uNight); }
          } }
        // station au zénith : point brillant (lumière du soleil + ses propres feux)
        vec3 sdir=normalize(vec3(-cam.x,SA-cam.y,-cam.z)); float da=acos(clamp(dot(rd,sdir),-1.0,1.0));
        float sl=lit(SA);
        float star=smoothstep(uPix*2.2,0.0,da)*(2.0+30.0*sl)+exp(-da/(uPix*5.0))*(0.15+1.2*sl);
        col+=vec3(1.0,0.96,0.9)*star*(1.0-uStorm*0.9);
        // brume : à l'horizon le ciel rejoint la couleur du brouillard
        vec3 fc=mix(uFogCol,uFogSun,pow(sd,6.0)*0.8+pow(sd,40.0)*0.6);
        float hb=exp(-max(y+0.02,0.0)*mix(9.0,1.5,uStorm));
        float alt=max(cam.y,0.0); hb*=mix(1.0,0.55,smoothstep(2000.0,25000.0,alt));
        col=mix(col,fc,clamp(hb,0.0,1.0));
        vec3 cableC=mix(vec3(0.05,0.045,0.04),vec3(0.75,0.7,0.65)*(0.4+0.8*day),cabSun);
        col=mix(col,cableC,cab*(1.0-uStorm*0.85));
        // sous l'horizon : sol lointain dans la brume (au cas où le terrain manque)
        if(y<-0.02) col=mix(col,fc*0.8,smoothstep(-0.02,-0.2,y));
        gl_FragColor=vec4(col,1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 32), mat);
  mesh.frustumCulled = false; mesh.renderOrder = -10; mesh.userData.noAO = true; mesh.name = 'ciel';
  return { mesh, uni, mat };
}

// couleurs du ciel selon l'élévation du soleil et la tempête (calcul côté JS, partagé avec l'éclairage)
export function skyState(THREE, sunY, storm, out) {
  const c = (r, g, b) => new THREE.Color(r, g, b);
  const day = THREE.MathUtils.smoothstep(sunY, -0.12, 0.25);
  const low = 1 - THREE.MathUtils.smoothstep(sunY, 0.02, 0.45);          // lumière rasante
  const tw = THREE.MathUtils.smoothstep(sunY, -0.25, 0.0) * (1 - day);   // crépuscule
  const zen = c(0.012, 0.010, 0.016).lerp(c(0.36, 0.25, 0.22), day);
  const hor = c(0.02, 0.016, 0.02).lerp(c(0.98, 0.68, 0.46), day).lerp(c(0.55, 0.38, 0.33), low * day * 0.4);
  hor.add(c(0.10, 0.07, 0.10).multiplyScalar(tw));
  const fog = hor.clone().multiplyScalar(0.92);
  const fogSun = c(1.15, 0.92, 0.78).multiplyScalar(day).add(c(0.25, 0.32, 0.45).multiplyScalar(tw));
  // tempête : tout devient ocre et opaque
  const stormCol = c(0.46, 0.25, 0.12).multiplyScalar(0.03 + 0.97 * day);
  zen.lerp(stormCol.clone().multiplyScalar(0.7), storm); hor.lerp(stormCol, storm); fog.lerp(stormCol, storm); fogSun.lerp(stormCol.clone().multiplyScalar(1.35), storm);
  out.zen = zen; out.hor = hor; out.fog = fog; out.fogSun = fogSun; out.day = day; out.low = low; out.tw = tw;
  return out;
}
