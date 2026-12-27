// ============================================================================
//  ASCENSEUR SPATIAL d'Ashar IV — câble à quatre rubans, gare et structure de tension du moyeu,
//  terminal de transbordement (fret), grimpeurs de fret et de passagers, contrepoids (astéroïde aménagé)
//
//  const elev = buildElevator({THREE, scene, farScene, KS, MIR_Y, ALT_KM, P_RAD, P_DIST, sunDir, sunCol, east, ANISO, cargoTarget})
//  elev.update(t, {camPos, cam, farCam, vh, cut, patOn, beaconHide})  — chaque image
//  elev.contacts / targets / alert / avoid / nearest      — pour vol.js (collisions, radar, autopilote)
//  elev.makeCabin() / PASS / setQuai(u, show) / setTraffic(on)  — pour la descente (descente.js)
//  elev.VIEWS (points de vue nommés), elev.gapAz(a)       — pour index.html
//
//  SPÉCIFICATION COMMUNE (station ⇄ colonie) :
//  · câble : 4 rubans plats de 5 m de large, un au milieu de chaque côté d'un carré de 20 m (côtés face à l'est, au nord,
//    à l'ouest, au sud), reliés tous les 50 m par des entretoises ; deux rails de guidage sur la face extérieure de chaque
//    ruban ; une conduite d'énergie à chaque coin ; balises tous les 400 m ; nœuds de maintenance éclairés tous les 10 km.
//  · grimpeur de fret : 140 m, 4 groupes de roues motrices (un par ruban), râtelier de 12 conteneurs de 12 m rouille et gris,
//    coque gris-blanc à bandes orange et marquages noirs, feux rouge (ouest) et vert (est), flash blanc au sommet.
//    Grimpeur passagers : 40 m, anneau de cabine vitré. Un grimpeur occupe tout le câble : circulation à sens unique
//    (le fret monte ; pendant une descente, la cabine a la voie pour elle).
//
//  Repère local (groupe « root ») : x = est, z = nord (axe de rotation de la planète, SPIN), y = haut (vers l'espace).
//  Mètres ; la station est à l'origine, la planète en −y. Les câbles lointains sont des bandes face caméra calculées
//  en coordonnées relatives à la caméra (précises à 4 000 km), dessinées par la scène proche jusqu'à « cut » puis par
//  la scène lointaine (km). Textures photo CC0 (Poly Haven) déjà publiées dans vaisseau/tex/.
// ============================================================================
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { NOEUDS } from './rendu.js';
const AS = NOEUDS ? await import('./ascenseur-tsl.js') : null;   // WebGPU : câbles, balises, feux et coupe en TSL

export const ELEV = {
  SQ: 10, RW: 5, RT: 0.35,         // demi-côté du carré (m), largeur et épaisseur d'un ruban
  STRUT: 50,                        // pas des entretoises
  GARE_Y: -160, GARE_R: 46,         // couronne de la gare du moyeu (non tournante), tambours de tension
  YOKE_Y: -1380,                    // joug de tension du terminal : les quatre rubans s'y séparent (patte d'oie)
  TERM_BOT: -1712,                  // bas du terminal : le câble principal en sort
  CORE: 26,                         // demi-côté de la tour centrale du terminal
  CW_Y: 5000, CW_R: 500,            // contrepoids : centre à 5 km au-dessus du moyeu, rayon moyen 500 m
  FREIGHT_H: 140, PASS_H: 40,
  TILE: 100, TILE_CUT: 3500,        // fenêtre de câble détaillé autour de la caméra
};

// ---------------------------------------------------------------- shaders : câble lointain (bande face caméra, faisceau)
const LINE_VS = `attribute float aJ;attribute float aSide;
uniform vec3 uPerp,uDir,uSideV;uniform float uJ0,uFrac,uSeg,uRad,uMinPx,uVH,uPat;
varying float vA,vSide,vS,vDist,vHw;varying vec3 vRel;
void main(){
  float along=(aJ-uJ0)*uSeg-uFrac;
  vec3 rel=uPerp+uDir*along;float dist=length(rel);
  float px=dist*2.0/(projectionMatrix[1][1]*uVH);
  float hw=max(uRad,uMinPx*0.5*px);
  vA=uRad/hw;vHw=hw/px;
  rel+=uSideV*aSide*hw;
  vSide=aSide;vS=along+uPat;vDist=dist;vRel=rel;
  gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*rel,1.0);
}`;
const LINE_FS = `uniform vec3 uSun,uSunCol,uCol,uCam,uPC,uViewN,uSideV,uFogC;
uniform float uPR,uCutIn,uCutOut,uFogD,uAtmoH,uAmb,uPatOn,uOpacity,uLitMin;
varying float vA,vSide,vS,vDist,vHw;varying vec3 vRel;
void main(){
  if(vDist<uCutIn||vDist>uCutOut)discard;
  float a=clamp(vSide,-1.0,1.0);
  vec3 N=normalize(uSideV*a+uViewN*sqrt(max(0.0,1.0-a*a)));
  vec3 W=uCam+vRel,rc=W-uPC;float tt=dot(rc,uSun),sh=1.0;
  if(tt<0.0){float d2=dot(rc,rc)-tt*tt;sh=smoothstep(uPR*uPR*0.985,uPR*uPR*1.015,d2);}
  sh=max(sh,uLitMin);
  vec3 col=uCol;
  if(uPatOn>0.001){ // quatre rubans vus de loin : bandes sombres entre les rubans, rails clairs
    float r=abs(fract(a*2.0+0.5)-0.5);col=mix(col,col*0.55,uPatOn*smoothstep(0.32,0.45,r));
    col=mix(col,vec3(0.62,0.64,0.68),uPatOn*0.5*smoothstep(0.06,0.0,abs(abs(a)-0.5)));
  }
  float dif=max(dot(N,uSun),0.0);vec3 H=normalize(uSun+uViewN);float sp=pow(max(dot(N,H),0.0),36.0)*0.25;
  vec3 c=(col*(uSunCol*dif*1.5)+uSunCol*sp)*sh+col*uAmb;
  float al=vA*uOpacity*smoothstep(1.0,max(0.0,1.0-1.2/max(vHw,0.6)),abs(vSide));
  if(uAtmoH>0.0){float alt=length(rc)-uPR;al*=mix(0.04,1.0,smoothstep(2.0,uAtmoH,alt));}
  if(uFogD>0.0){float f=1.0-exp(-pow(vDist*uFogD,2.0));c=mix(c,uFogC,f);}
  gl_FragColor=vec4(c,al);
}`;
const BEA_VS = `attribute float aK;
uniform vec3 uPerp,uDir,uLat,uLat2;uniform float uK0,uFrac,uSp,uT,uVH,uSize,uMinPx,uLatR,uCutIn,uCutOut,uHide,uWave;
varying float vOn;varying float vF;
void main(){
  float along=(aK-uK0)*uSp-uFrac;float m=mod(aK,4.0);
  vec3 lat=(m<1.0?uLat+uLat2:m<2.0?uLat-uLat2:m<3.0?-uLat-uLat2:-uLat+uLat2);
  vec3 rel=uPerp+uDir*along+lat*uLatR;float d=length(rel);
  float ph=fract(uT*0.5+aK*uWave);vOn=1.0-smoothstep(0.0,0.06,ph);
  float px=uSize/(d*2.0/(projectionMatrix[1][1]*uVH));
  vF=clamp(px/uMinPx,0.25,1.0);
  gl_PointSize=(d<uCutIn||d>uCutOut||d<uHide)?0.0:clamp(px,uMinPx,22.0)*(1.0+0.8*vOn);
  gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*rel,1.0);
}`;
const BEA_FS = `uniform vec3 uCol;varying float vOn;varying float vF;
void main(){vec2 q=gl_PointCoord-0.5;float d=length(q)*2.0;if(d>1.0)discard;
  float k=exp(-d*d*5.0);gl_FragColor=vec4(uCol*k*(0.18+vOn*1.4)*vF,1.0);}`;
// feux fixes et projecteurs (positions absolues, à moins de 10 km de la station)
const GLI_VS = `attribute vec3 aCol;attribute float aPh;attribute float aSz;uniform float uT,uVH,uMinPx,uCutIn;
varying vec3 vC;
void main(){vec4 mv=modelViewMatrix*vec4(position,1.0);float d=length(mv.xyz);
  float ph=fract(uT/2.6+aPh);float on=aPh<0.0?1.0:(1.0-smoothstep(0.0,0.05,ph));
  vC=aCol*(aPh<0.0?1.0:0.12+on*1.6);
  float px=aSz/(d*2.0/(projectionMatrix[1][1]*uVH));
  gl_PointSize=d<uCutIn?0.0:clamp(px,uMinPx,40.0);
  gl_Position=projectionMatrix*mv;}`;
const GLI_FS = `varying vec3 vC;void main(){vec2 q=gl_PointCoord-0.5;float d=length(q)*2.0;if(d>1.0)discard;gl_FragColor=vec4(vC*exp(-d*d*5.0),1.0);}`;

export function buildElevator(o) {
  const { THREE, scene, farScene, MIR_Y, ALT_KM, P_RAD, P_DIST, sunDir, sunCol, ANISO = 8 } = o;
  const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
  const E = ELEV, ALT = ALT_KM * 1000, SQ = E.SQ;
  const EAST = (o.east || V3(1, 0, 0)).clone().setY(0).normalize();
  const TH = Math.atan2(-EAST.z, EAST.x), cT = Math.cos(TH), sT = Math.sin(TH);
  const toW = (v, out = V3()) => out.set(v.x * cT + v.z * sT, v.y, -v.x * sT + v.z * cT);      // local → monde
  const toL = (v, out = V3()) => out.set(v.x * cT - v.z * sT, v.y, v.x * sT + v.z * cT);       // monde → local
  const group = new THREE.Group(); group.name = 'ascenseur'; scene.add(group);
  const root = new THREE.Group(); root.name = 'ascenseur-local'; root.rotation.y = TH; group.add(root);
  const farGroup = new THREE.Group(); farGroup.name = 'ascenseur-loin'; farScene.add(farGroup);
  const _t = V3(), _u = V3(), _w = V3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = V3(1, 1, 1), YAX = V3(0, 1, 0);
  const A_EAST = Math.atan2(EAST.z, EAST.x);

  // ------------------------------------------------ textures photo CC0 (détail) et matériaux
  const loader = new THREE.TextureLoader(), texCache = {};
  const photo = n => { if (texCache[n]) return texCache[n];
    const t = loader.load(new URL('./vaisseau/tex/' + n + '.jpg', import.meta.url).href); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = ANISO; t.colorSpace = THREE.NoColorSpace; return (texCache[n] = t); };
  const cutU = { value: E.TILE_CUT };
  const cutPatch = (m, key) => { if (NOEUDS) return AS.coupe(m, cutU); m.onBeforeCompile = sh => { sh.uniforms.uCut = cutU;
    sh.vertexShader = 'varying float vCutD;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvCutD=length(mvPosition.xyz);');
    sh.fragmentShader = 'uniform float uCut;varying float vCutD;\n' + sh.fragmentShader.replace('void main() {', 'void main() {\nif(vCutD>uCut)discard;'); };
    m.customProgramCacheKey = () => 'cut-' + key; return m; };
  const winMat = (() => { const c = document.createElement('canvas'); c.width = 256; c.height = 32; const g = c.getContext('2d'); g.fillStyle = '#0b0d10'; g.fillRect(0, 0, 256, 32);
    for (let i = 0; i < 32; i++) { const w = 0.55 + 0.45 * ((i * 7919) % 13) / 13; g.fillStyle = `rgb(${255 * w | 0},${205 * w | 0},${150 * w | 0})`; g.fillRect(i * 8 + 1, 3, 6, 26); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = ANISO;
    return new THREE.MeshStandardMaterial({ color: 0x1a1f24, metalness: 0.6, roughness: 0.12, emissive: new THREE.Color(1, 0.8, 0.56), emissiveMap: t, emissiveIntensity: 2.6 }); })();
  const M = {
    paint: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.35, normalMap: photo('hull_nor'), normalScale: new THREE.Vector2(0.7, 0.7) }),
    metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.75, normalMap: photo('ribbed_nor'), normalScale: new THREE.Vector2(0.5, 0.5) }),
    cont: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.3, normalMap: photo('corrug_nor'), normalScale: new THREE.Vector2(1.1, 1.1) }),
    rock: (() => { const ld = (f, srgb) => { const t = loader.load(new URL('./modeles/colonie/materiaux/' + f, import.meta.url).href); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = ANISO; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; return t; };
      return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0.06, map: ld('sol_roche_c.webp', true), normalMap: ld('sol_roche_n.webp'), normalScale: new THREE.Vector2(1.6, 1.6) }); })(),
    lamp: new THREE.MeshBasicMaterial({ vertexColors: true }),
    flash: new THREE.MeshBasicMaterial({ color: new THREE.Color(8, 8, 8.5) }),
    win: winMat,
  };
  const tileM = { rib: cutPatch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.25, normalMap: photo('ribbed_nor'), normalScale: new THREE.Vector2(0.6, 0.6) }), 'rib'),
    metal: cutPatch(M.metal.clone(), 'met'), lamp: cutPatch(new THREE.MeshBasicMaterial({ vertexColors: true }), 'lamp') };

  // ------------------------------------------------ petit atelier de géométrie (couleurs par sommet, UV à l'échelle du monde)
  const COL = { white: 0xbdc0c2, offw: 0x8b9095, grey: 0x7d848b, dark: 0x2b3036, black: 0x141618, orange: 0xd9601c, rust: 0x7a3a1c, rust2: 0x5d2f1c, cgrey: 0x6e747b, blue: 0x1c2740, ribbon: 0x3a3f46, rail: 0xa7adb3, pipe: 0x5a5f66, yellow: 0xc9a21c };
  const _c = new THREE.Color();
  function kit() {
    const parts = [];
    const add = (g, p = [0, 0, 0], r = [0, 0, 0], c = COL.white, k = 1) => {
      for (const a of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(a)) g.deleteAttribute(a);
      g.applyMatrix4(_m.makeRotationFromEuler(_e.set(r[0], r[1], r[2]))); g.translate(p[0], p[1], p[2]);
      _c.set(c).multiplyScalar(k); const n = g.attributes.position.count, ca = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { ca[i * 3] = _c.r; ca[i * 3 + 1] = _c.g; ca[i * 3 + 2] = _c.b; }
      g.setAttribute('color', new THREE.BufferAttribute(ca, 3)); parts.push(g); return g;
    };
    const box = (w, h, d, p, c, r, k) => add(new THREE.BoxGeometry(w, h, d), p, r, c, k);
    const cyl = (r1, r2, h, p, c, r, seg = 16, k) => add(new THREE.CylinderGeometry(r1, r2, h, seg), p, r, c, k);
    const beam = (A, B, s, c = COL.grey) => { const d = _u.subVectors(B, A), L = d.length(); const g = new THREE.BoxGeometry(s, L, s);
      g.applyMatrix4(_m.makeRotationFromQuaternion(_q.setFromUnitVectors(YAX, d.normalize()))); g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2); return add(g, [0, 0, 0], [0, 0, 0], c); };
    const build = (T = 4) => { if (!parts.length) return null; const g = mergeGeometries(parts); triUV(g, T); g.computeBoundingSphere(); return g; };
    return { add, box, cyl, beam, build };
  }
  function triUV(g, T) { const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) { const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
      if (ax >= ay && ax >= az) uv.setXY(i, p.getZ(i) / T, p.getY(i) / T); else if (ay >= az) uv.setXY(i, p.getX(i) / T, p.getZ(i) / T); else uv.setXY(i, p.getX(i) / T, p.getY(i) / T); }
    uv.needsUpdate = true; }
  const shadowed = m => { m.castShadow = true; m.receiveShadow = true; return m; };
  const mesh = (g, mat, parent = root, sh = true) => { if (!g) return null; const m = new THREE.Mesh(g, mat); if (sh) shadowed(m); m.userData.noAO = true; parent.add(m); return m; };
  // les quatre côtés du carré (local) : ruban k au milieu du côté de normale extérieure SIDES[k]
  const SIDES = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  const rotK = k => new THREE.Matrix4().makeRotationY(-k * Math.PI / 2); // amène +x sur le côté k (x → z → −x → −z)

  // ------------------------------------------------ repères principaux
  const TERM_TOP = E.YOKE_Y, MAIN_A = V3(0, E.TERM_BOT, 0), MAIN_B = V3(0, -ALT, 0);
  const ANCH_Y = MIR_Y + 16;
  // contrepoids : ellipsoïde irrégulier (rayon selon la direction), réutilisé pour les collisions
  const CW = V3(0, E.CW_Y, 0), CW_S = V3(1.15, 0.95, 0.9);
  const rockR = (() => {
    let s = 11; const rr = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    const waves = []; for (let i = 0; i < 16; i++) { const d = V3(rr() * 2 - 1, rr() * 2 - 1, rr() * 2 - 1).normalize(); waves.push([d, 1.2 + rr() * 6, rr() * 6.28, 0.08 / (1 + i * 0.3)]); }
    const cr = []; for (let i = 0; i < 26; i++) cr.push([V3(rr() * 2 - 1, rr() * 2 - 1, rr() * 2 - 1).normalize(), 0.1 + rr() * 0.28, 0.025 + rr() * 0.05]);
    return d => { let f = 1; for (const [w, k, p, a] of waves) f += a * Math.sin(w.dot(d) * k + p);
      for (const [c, r, dep] of cr) { const x = Math.acos(Math.max(-1, Math.min(1, c.dot(d)))) / r; if (x < 1.4) f -= dep * (x < 1 ? 1 - x * x : 0) - dep * 0.35 * Math.exp(-(((x - 1) * 4) ** 2)); }
      const e = 1 / Math.sqrt((d.x / CW_S.x) ** 2 + (d.y / CW_S.y) ** 2 + (d.z / CW_S.z) ** 2);
      return E.CW_R * f * e; };
  })();
  const CW_BASE_Y = E.CW_Y - rockR(V3(0, -1, 0)) - 18;
  const TETH_A = V3(0, ANCH_Y + 16, 0), TETH_B = V3(0, CW_BASE_Y - 26, 0);
  // patte d'oie : chaque ruban remonte seul, du joug du terminal au tambour de la gare
  const LEGS = SIDES.map(([x, z]) => ({ A: V3(x * E.GARE_R, E.GARE_Y - 8, z * E.GARE_R), B: V3(x * (SQ + 5), TERM_TOP - 2, z * (SQ + 5)), n: V3(x, 0, z), t: V3(-z, 0, x) }));

  // ------------------------------------------------ câbles lointains : bandes face caméra (monde)
  const lines = [], bea = [];
  const lineGeo = N => { const n = (N + 1) * 2, g = new THREE.BufferGeometry(), aJ = new Float32Array(n), aS = new Float32Array(n), idx = [];
    for (let j = 0; j <= N; j++) { aJ[2 * j] = aJ[2 * j + 1] = j; aS[2 * j] = -1; aS[2 * j + 1] = 1; if (j < N) { const a = 2 * j; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('aJ', new THREE.BufferAttribute(aJ, 1)); g.setAttribute('aSide', new THREE.BufferAttribute(aS, 1)); g.setIndex(idx);
    if (NOEUDS) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));   // WebGPU : le matériau en nœuds réclame uv (inutilisé)
    g.boundingSphere = new THREE.Sphere(V3(), 1e12); return g; };
  function makeLine({ A, B, rad, col, segs = 64, pattern = 1, far = false, atmoH = 0, minPx = 1.1, opacity = 1, amb = 0.012, cutIn = 0 }) {
    const L = A.distanceTo(B), dir = B.clone().sub(A).normalize(), seg = L / segs;
    const u = { uPerp: { value: V3() }, uDir: { value: dir }, uSideV: { value: V3(1, 0, 0) }, uViewN: { value: V3(0, 0, 1) }, uJ0: { value: 0 }, uFrac: { value: 0 }, uSeg: { value: seg },
      uRad: { value: rad }, uMinPx: { value: minPx }, uVH: { value: 1000 }, uPat: { value: 0 }, uSun: { value: sunDir }, uSunCol: { value: sunCol }, uCol: { value: new THREE.Color(col) },
      uCam: { value: V3() }, uPC: { value: V3(0, far ? -P_DIST : -P_DIST * 1000, 0) }, uPR: { value: far ? P_RAD : P_RAD * 1000 }, uCutIn: { value: 0 }, uCutOut: { value: 1e12 },
      uFogD: { value: 0 }, uFogC: { value: new THREE.Color(0, 0, 0) }, uAtmoH: { value: atmoH }, uAmb: { value: amb }, uPatOn: { value: pattern }, uOpacity: { value: opacity }, uLitMin: { value: 0 } };
    const U = NOEUDS ? AS.enNoeuds(u) : u;
    const mat = NOEUDS ? AS.ligneMat(U) : new THREE.ShaderMaterial({ uniforms: u, vertexShader: LINE_VS, fragmentShader: LINE_FS, transparent: true, depthWrite: false, fog: false });
    const m = new THREE.Mesh(lineGeo(segs), mat); m.frustumCulled = false; m.userData.noAO = true; m.renderOrder = 1;
    (far ? farGroup : group).add(m);
    const Ln = { A, B, L, dir, seg, mat, u: U, mesh: m, far, pattern, cutIn }; lines.push(Ln); return Ln;
  }
  const footOn = (Ln, P) => _t.subVectors(P, Ln.A).dot(Ln.dir);
  function updLine(Ln, P, vh, cutIn, cutOut) {
    const u = Ln.u, s = footOn(Ln, P), J0 = Math.floor(s / Ln.seg);
    u.uJ0.value = J0; u.uFrac.value = s - J0 * Ln.seg; u.uPat.value = ((s % 1000) + 1000) % 1000;
    const perp = u.uPerp.value.copy(Ln.A).addScaledVector(Ln.dir, s).sub(P);
    const vn = u.uViewN.value.copy(perp).negate(); if (vn.lengthSq() < 1e-8) vn.set(1, 0, 0).addScaledVector(Ln.dir, -Ln.dir.x); vn.normalize();
    u.uSideV.value.crossVectors(Ln.dir, vn).normalize();
    u.uCam.value.copy(P); u.uVH.value = vh; u.uCutIn.value = cutIn; u.uCutOut.value = cutOut;
  }
  function makeBeacons(Ln, sp, { col, size, minPx = 1.6, lat = 0, wave = 0.021 }) {
    const K = Math.floor(Ln.L / sp), g = new THREE.BufferGeometry(), aK = new Float32Array(K + 1);
    for (let k = 0; k <= K; k++) aK[k] = k;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((K + 1) * 3), 3)); g.setAttribute('aK', new THREE.BufferAttribute(aK, 1)); g.boundingSphere = new THREE.Sphere(V3(), 1e12);
    const u = { uPerp: { value: V3() }, uDir: { value: Ln.dir }, uLat: { value: toW(V3(1, 0, 0)) }, uLat2: { value: toW(V3(0, 0, 1)) }, uK0: { value: 0 }, uFrac: { value: 0 }, uSp: { value: sp }, uT: { value: 0 }, uVH: { value: 1000 },
      uSize: { value: size }, uMinPx: { value: minPx }, uLatR: { value: lat }, uCutIn: { value: 0 }, uCutOut: { value: 1e12 }, uHide: { value: 0 }, uWave: { value: wave }, uCol: { value: new THREE.Color(...col) } };
    const U = NOEUDS ? AS.enNoeuds(u) : u;
    const pts = NOEUDS ? AS.balises(K, U) : new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: u, vertexShader: BEA_VS, fragmentShader: BEA_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    pts.frustumCulled = false; pts.userData.noAO = true; (Ln.far ? farGroup : group).add(pts);
    const B = { Ln, sp, u: U, pts }; bea.push(B); return B;
  }
  function updBea(B, P, vh, t, cutIn, cutOut, hide) {
    const u = B.u, s = footOn(B.Ln, P), K0 = Math.floor(s / B.sp);
    u.uK0.value = K0; u.uFrac.value = s - K0 * B.sp; u.uPerp.value.copy(B.Ln.A).addScaledVector(B.Ln.dir, s).sub(P);
    u.uVH.value = vh; u.uT.value = t; u.uCutIn.value = cutIn; u.uCutOut.value = cutOut; u.uHide.value = hide;
  }
  const CABC = 0x4b5159;
  const main = makeLine({ A: MAIN_A, B: MAIN_B, rad: SQ + 0.5, col: CABC, segs: 4096, cutIn: E.TILE_CUT });
  const teth = makeLine({ A: TETH_A, B: TETH_B, rad: SQ + 0.5, col: CABC, segs: 64, cutIn: E.TILE_CUT });
  for (const L of LEGS) makeLine({ A: toW(L.A), B: toW(L.B), rad: E.RW / 2, col: CABC, segs: 16, pattern: 0, cutIn: 1500 });
  makeBeacons(main, 400, { col: [7, 0.55, 0.35], size: 3.5, lat: SQ + 0.8 });
  makeBeacons(teth, 200, { col: [6, 6, 6.5], size: 3.5, lat: SQ + 0.8, wave: 0.07 });
  // le même câble vu de loin (km) : du contrepoids jusqu'au sol, il s'efface dans l'atmosphère
  const farLine = makeLine({ A: V3(0, E.CW_Y / 1000, 0), B: V3(0, -ALT_KM, 0), rad: (SQ + 0.5) / 1000, col: 0x4a5058, segs: 1024, pattern: 0, far: true, atmoH: 110, minPx: 1.15, opacity: 0.95, amb: 0.02 });
  makeBeacons(farLine, 50, { col: [5, 0.45, 0.3], size: 0.004, minPx: 1.8, wave: 0.045 });
  const farGl = (() => { // la station et le contrepoids vus de très loin (descente)
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 0, E.CW_Y / 1000, 0]), 3));
    g.setAttribute('aCol', new THREE.BufferAttribute(new Float32Array([5, 4.6, 4.2, 2.4, 2.1, 1.8]), 3));
    g.setAttribute('aPh', new THREE.BufferAttribute(new Float32Array([-1, -1]), 1)); g.setAttribute('aSz', new THREE.BufferAttribute(new Float32Array([4.6, 1.0]), 1));
    const gu = { uT: { value: 0 }, uVH: { value: 1000 }, uMinPx: { value: 2.4 }, uCutIn: { value: 60 } }, ga = g.attributes;
    const p = NOEUDS ? AS.feux({ pos: ga.position.array, col: ga.aCol.array, ph: ga.aPh.array, sz: ga.aSz.array }, gu)
      : new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: gu, vertexShader: GLI_VS, fragmentShader: GLI_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    p.frustumCulled = false; farGroup.add(p); return p; })();

  // ------------------------------------------------ câble détaillé : un tronçon de 100 m (2 entretoises), instancié autour de la caméra
  const tileGeo = (() => {
    const R = kit(), Mt = kit(), Lp = kit(), TL = E.TILE;
    for (let k = 0; k < 4; k++) {
      const Rm = rotK(k), put = (g, c, tgt = Mt, kk = 1) => tgt.add(g.applyMatrix4(Rm), [0, 0, 0], [0, 0, 0], c, kk);
      put(new THREE.BoxGeometry(E.RT, TL, E.RW).translate(SQ, TL / 2, 0), COL.ribbon, R);
      for (const z of [-2.05, 2.05]) put(new THREE.BoxGeometry(0.45, TL, 0.5).translate(SQ + 0.4, TL / 2, z), COL.rail);
      // conduite d'énergie au coin, gainée de jaune tous les 25 m
      put(new THREE.CylinderGeometry(0.75, 0.75, TL, 10).translate(SQ - 0.6, TL / 2, SQ - 0.6), COL.pipe);
      for (let y = 12.5; y < TL; y += 25) put(new THREE.CylinderGeometry(0.95, 0.95, 1.2, 10).translate(SQ - 0.6, y, SQ - 0.6), COL.yellow);
      for (const y of [0, E.STRUT]) {
        // entretoise : poutre le long du côté (à l'intérieur du ruban), collier de serrage, nœud d'angle, tirant diagonal
        put(new THREE.BoxGeometry(1.1, 1.3, 2 * SQ - 1.6).translate(SQ - 1.2, y + 0.65, 0), COL.grey);
        put(new THREE.BoxGeometry(1.6, 2.2, E.RW + 0.6).translate(SQ, y + 1.1, 0), COL.dark);
        put(new THREE.BoxGeometry(2.4, 2.4, 2.4).translate(SQ - 0.6, y + 1.2, SQ - 0.6), COL.offw);
        put(new THREE.BoxGeometry(0.5, 0.5, 2 * SQ * 1.38).applyMatrix4(new THREE.Matrix4().makeRotationY(Math.PI / 4)).translate(0, y + 0.7, 0), COL.grey);
        put(new THREE.SphereGeometry(0.35, 6, 4).translate(SQ + 1.0, y + 2.4, 2.6), k % 2 ? 0x30ff60 : 0xffffff, Lp, k % 2 ? 1.2 : 2.2);
      }
    }
    return { rib: R.build(6), metal: Mt.build(4), lamp: Lp.build(4) };
  })();
  const MAX_TILES = 160;
  const tiles = ['rib', 'metal', 'lamp'].map(k => { const m = new THREE.InstancedMesh(tileGeo[k], tileM[k], MAX_TILES); m.frustumCulled = false; m.userData.noAO = true; m.count = 0; m.receiveShadow = k !== 'lamp'; root.add(m); return m; });
  let tileKey = '';
  function placeTiles(camL, show) {
    const W = E.TILE_CUT + 150, o = Math.round(camL.y / 500) * 500;
    const key = o + ':' + Math.round(camL.y / E.TILE) + ':' + show; if (key === tileKey) return; tileKey = key;
    const segs = [[TERM_TOP - 2, -ALT], [TETH_B.y, TETH_A.y]]; // [haut, bas] ; le câble traverse le terminal jusqu'au joug
    let n = 0;
    for (const m of tiles) m.position.y = o;
    if (show) for (const [top, bot] of segs) {
      const lo = Math.max(bot, camL.y - W), hi = Math.min(top, camL.y + W); if (hi <= lo) continue;
      // tronçons calés sur le pas de 100 m depuis le haut du segment : les entretoises ne glissent pas
      for (let y = top - Math.floor((top - hi) / E.TILE) * E.TILE; y > lo && n < MAX_TILES; y -= E.TILE) {
        const yb = Math.max(bot, y - E.TILE); _m.makeScale(1, (y - yb) / E.TILE, 1).setPosition(0, yb - o, 0); for (const m of tiles) m.setMatrixAt(n, _m); n++; }
    }
    for (const m of tiles) { m.count = n; m.instanceMatrix.needsUpdate = true; }
  }

  // ------------------------------------------------ nœuds de maintenance éclairés, tous les 10 km
  const MN_SP = 10000, MN_N = Math.floor((ALT - 20000) / MN_SP);
  const mnGeo = (() => { const P = kit(), L = kit();
    for (let k = 0; k < 4; k++) { const Rm = rotK(k), put = (g, c, tgt = P, kk = 1) => tgt.add(g.applyMatrix4(Rm), [0, 0, 0], [0, 0, 0], c, kk);
      put(new THREE.BoxGeometry(5, 14, 2 * SQ + 12).translate(SQ + 4.5, 0, 0), COL.offw);
      put(new THREE.BoxGeometry(5.2, 1.6, 2 * SQ + 12.2).translate(SQ + 4.5, 3.5, 0), COL.orange);
      put(new THREE.BoxGeometry(3, 3, 3).translate(SQ + 7.5, -5, 6), COL.black);
      put(new THREE.BoxGeometry(5.3, 1.1, 2 * SQ + 6).translate(SQ + 4.5, -1, 0), 0xffc890, L, 2.4);
      put(new THREE.SphereGeometry(0.8, 8, 6).translate(SQ + 7, 7.6, SQ + 5), 0xff3020, L, 5); }
    return { p: P.build(4), l: L.build(4) }; })();
  const mnodes = [new THREE.InstancedMesh(mnGeo.p, M.paint, MN_N), new THREE.InstancedMesh(mnGeo.l, M.lamp, MN_N)];
  for (const m of mnodes) { m.frustumCulled = false; m.userData.noAO = true; root.add(m); }
  let mnOrigin = NaN;
  function placeNodes(camY, show) {
    const o = Math.round(camY / 1000) * 1000; if (o === mnOrigin && show === mnodes[0].visible) return; mnOrigin = o;
    for (const m of mnodes) { m.visible = show; m.position.y = o; }
    for (let i = 0; i < MN_N; i++) { _m.makeTranslation(0, E.TERM_BOT - 10000 - i * MN_SP - o, 0); for (const m of mnodes) m.setMatrixAt(i, _m); }
    for (const m of mnodes) m.instanceMatrix.needsUpdate = true;
  }

  // ------------------------------------------------ gare du moyeu : couronne non tournante, tambours de tension, vérins, quais
  {
    const P = kit(), Mt = kit(), Lp = kit(), W = kit(), y0 = E.GARE_Y;
    Mt.add(new THREE.TorusGeometry(E.GARE_R, 4.2, 14, 96).rotateX(Math.PI / 2), [0, y0, 0], [0, 0, 0], COL.grey);
    Mt.add(new THREE.TorusGeometry(E.GARE_R - 7, 1.6, 8, 96).rotateX(Math.PI / 2), [0, y0 + 4, 0], [0, 0, 0], COL.dark);
    Mt.add(new THREE.CylinderGeometry(25, 25, 16, 48, 1, true), [0, y0 + 17, 0], [0, 0, 0], COL.dark);
    Mt.add(new THREE.RingGeometry(20, 25.4, 48).rotateX(-Math.PI / 2), [0, y0 + 25, 0], [0, 0, 0], COL.dark);
    Lp.add(new THREE.TorusGeometry(25.3, 0.4, 6, 64).rotateX(Math.PI / 2), [0, y0 + 12, 0], [0, 0, 0], 0x40d8ff, 3);
    for (let k = 0; k < 4; k++) {
      const Rm = rotK(k), put = (g, c, tgt = Mt, kk = 1) => tgt.add(g.applyMatrix4(Rm), [0, 0, 0], [0, 0, 0], c, kk);
      // bras radial (manchon → couronne), tambour de tension où le ruban s'enroule, joues orange, vérins hydrauliques
      put(new THREE.BoxGeometry(E.GARE_R - 25, 4, 6).translate((E.GARE_R + 25) / 2, y0 + 2, 0), COL.grey);
      put(new THREE.CylinderGeometry(6, 6, 10, 24).rotateX(Math.PI / 2).translate(E.GARE_R, y0 - 8, 0), COL.dark);
      for (const z of [-5.6, 5.6]) put(new THREE.CylinderGeometry(6.6, 6.6, 1.2, 24).rotateX(Math.PI / 2).translate(E.GARE_R, y0 - 8, z), COL.orange, P);
      for (const z of [-7.5, 7.5]) {
        put(new THREE.BoxGeometry(3, 18, 2).translate(E.GARE_R, y0 - 2, z), COL.grey);
        put(new THREE.CylinderGeometry(1.4, 1.4, 22, 12).rotateZ(Math.PI / 2 - 0.35).translate(E.GARE_R - 12, y0 - 4, z), COL.offw);
        put(new THREE.CylinderGeometry(0.9, 0.9, 16, 10).rotateZ(Math.PI / 2 - 0.35).translate(E.GARE_R - 22, y0, z), COL.rail);
      }
      // quai pressurisé : module, bande orange, marquage, baies éclairées
      put(new THREE.BoxGeometry(14, 10, 20).translate(E.GARE_R + 14, y0 + 6, 0), COL.white, P);
      put(new THREE.BoxGeometry(14.2, 1.2, 20.2).translate(E.GARE_R + 14, y0 + 2, 0), COL.orange, P);
      put(new THREE.BoxGeometry(4, 2.2, 0.3).translate(E.GARE_R + 14, y0 + 7, 10.15), COL.black, P);
      put(new THREE.BoxGeometry(14.3, 1.8, 16).translate(E.GARE_R + 14, y0 + 7.5, 0), 0xffffff, W);
      put(new THREE.BoxGeometry(6, 8, 6).translate(E.GARE_R + 6, y0 + 4, 0), COL.grey);
      put(new THREE.SphereGeometry(0.9, 8, 6).translate(E.GARE_R + 21.5, y0 + 11.5, 0), k < 2 ? 0x30ff60 : 0xff3020, Lp, 5);
    }
    mesh(P.build(4), M.paint); mesh(Mt.build(4), M.metal); mesh(Lp.build(4), M.lamp, root, false); mesh(W.build(40), M.win, root, false);
  }
  // les quatre brins de la patte d'oie : rubans plats avec rails
  {
    const R = kit(), Mt = kit();
    for (const L of LEGS) {
      const d = _u.subVectors(L.B, L.A), len = d.length(), up = d.clone().normalize(), n = L.n.clone().addScaledVector(up, -L.n.dot(up)).normalize(), t = V3().crossVectors(n, up);
      const basis = new THREE.Matrix4().makeBasis(n, up, t).setPosition((L.A.x + L.B.x) / 2, (L.A.y + L.B.y) / 2, (L.A.z + L.B.z) / 2);
      R.add(new THREE.BoxGeometry(E.RT, len, E.RW).applyMatrix4(basis), [0, 0, 0], [0, 0, 0], COL.ribbon);
      for (const z of [-2.05, 2.05]) Mt.add(new THREE.BoxGeometry(0.45, len, 0.5).translate(0.4, 0, z).applyMatrix4(basis), [0, 0, 0], [0, 0, 0], COL.rail);
    }
    mesh(R.build(6), M.metal); mesh(Mt.build(4), M.metal, root, false);
  }

  // ------------------------------------------------ grimpeurs : géométries (fret 140 m, passagers 40 m, navette de liaison)
  function freightGeo() {
    const P = kit(), Mt = kit(), C = kit(), L = kit(), F = kit(), H = E.FREIGHT_H / 2;
    for (let k = 0; k < 4; k++) {
      const Rm = rotK(k), put = (g, c, tgt = P, kk = 1) => tgt.add(g.applyMatrix4(Rm), [0, 0, 0], [0, 0, 0], c, kk);
      // groupe de roues motrices sur le ruban k : carter extérieur (bande orange, marquages noirs), carter intérieur, pont, 4 paires de roues qui pincent le ruban
      put(new THREE.BoxGeometry(5, 18, 9).translate(SQ + 3.6, H - 12, 0), COL.white);
      put(new THREE.BoxGeometry(5.1, 2.2, 9.1).translate(SQ + 3.6, H - 9, 0), COL.orange);
      put(new THREE.BoxGeometry(0.2, 3.2, 3.5).translate(SQ + 6.15, H - 15, 1.8), COL.black);
      put(new THREE.BoxGeometry(0.2, 1, 6).translate(SQ + 6.15, H - 19.5, 0), COL.black);
      put(new THREE.BoxGeometry(2.2, 18, 6).translate(SQ - 2.4, H - 12, 0), COL.grey, Mt);
      put(new THREE.BoxGeometry(8, 2.4, 7).translate(SQ + 0.6, H - 2.4, 0), COL.grey, Mt);
      for (const y of [-19, -14.5, -10, -5.5]) for (const x of [SQ + 1.1, SQ - 1.1]) put(new THREE.CylinderGeometry(1.25, 1.25, 4.6, 14).rotateX(Math.PI / 2).translate(x, H + y + 0.5, 0), COL.dark, Mt);
      // longeron d'angle, guides inférieurs
      put(new THREE.BoxGeometry(2.6, E.FREIGHT_H - 8, 2.6).translate(16, 0, 16), COL.offw);
      put(new THREE.BoxGeometry(3.2, 8, 5).translate(SQ + 2.4, -H + 6, 0), COL.white);
      for (const y of [-H + 3, -H + 9]) put(new THREE.CylinderGeometry(0.9, 0.9, 3.6, 12).rotateX(Math.PI / 2).translate(SQ + 0.9, y, 0), COL.dark, Mt);
      // râtelier : cadres d'étage et contreventement
      for (const y of [-40, -26, -12, 2, 30, 48]) put(new THREE.BoxGeometry(1.6, 1.6, 34).translate(16.5, y, 0), COL.grey, Mt);
      Mt.beam(V3(16.5, -40, -16).applyMatrix4(Rm), V3(16.5, 2, 16).applyMatrix4(Rm), 0.7);
      // 3 conteneurs de minerai de 12 m par face, rouille et gris
      for (let i = 0; i < 3; i++) { put(new THREE.BoxGeometry(3.4, 3.4, 12).translate(19.2, -33 + i * 14, 0), (i + k) % 2 ? COL.cgrey : COL.rust, C);
        put(new THREE.BoxGeometry(3.5, 0.5, 12.1).translate(19.2, -33 + i * 14 + 1.9, 0), (i + k) % 2 ? 0x55595e : COL.rust2, C); }
      // ailettes de radiateur, batteries
      put(new THREE.BoxGeometry(0.5, 30, 14).translate(23, 22, 0).applyMatrix4(new THREE.Matrix4().makeRotationY(Math.PI / 4)), COL.offw);
      put(new THREE.BoxGeometry(8, 10, 10).translate(15, -54, 0), COL.grey, Mt);
      put(new THREE.BoxGeometry(8.1, 1.4, 10.1).translate(15, -50, 0), COL.orange);
    }
    // chapeau, plancher, récepteur du faisceau laser (énergie envoyée du sol) sous le grimpeur
    P.box(34, 3, 34, [0, H - 1.5, 0], COL.white); P.box(34.2, 1.2, 34.2, [0, H - 4, 0], COL.orange);
    P.box(36, 4, 36, [0, -H + 2, 0], COL.white); P.box(36.2, 1.2, 36.2, [0, -H + 5, 0], COL.orange);
    P.add(new THREE.RingGeometry(14, 30, 8, 1).rotateX(Math.PI / 2).rotateY(Math.PI / 8), [0, -H - 0.5, 0], [0, 0, 0], COL.blue);
    P.add(new THREE.RingGeometry(30, 31, 8, 1).rotateX(Math.PI / 2).rotateY(Math.PI / 8), [0, -H - 0.6, 0], [0, 0, 0], COL.orange);
    for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2 + Math.PI / 8; Mt.beam(V3(Math.cos(a) * 30, -H - 0.5, Math.sin(a) * 30), V3(Math.cos(a) * 17, -H + 4, Math.sin(a) * 17), 0.8); }
    // feux : rouge à l'ouest, vert à l'est (haut et bas), projecteurs, flash blanc au sommet
    for (const y of [H - 2, -H + 3]) { L.add(new THREE.SphereGeometry(0.9, 8, 6), [-18.5, y, 0], [0, 0, 0], 0xff2010, 6); L.add(new THREE.SphereGeometry(0.9, 8, 6), [18.5, y, 0], [0, 0, 0], 0x20ff50, 4); }
    for (const [x, z] of [[17, 17], [-17, 17], [17, -17], [-17, -17]]) L.add(new THREE.BoxGeometry(1.2, 0.6, 1.2), [x, -H + 0.2, z], [0, 0, 0], 0xfff0d8, 3);
    F.add(new THREE.SphereGeometry(1.3, 10, 8), [0, H + 1.2, 12], [0, 0, 0], 0xffffff);
    F.add(new THREE.SphereGeometry(1.3, 10, 8), [0, H + 1.2, -12], [0, 0, 0], 0xffffff);
    return { paint: P.build(4), metal: Mt.build(3), cont: C.build(3), lamp: L.build(3), flash: F.build(3) };
  }
  function passGeo() {
    const P = kit(), Mt = kit(), Wn = kit(), L = kit(), F = kit(), H = E.PASS_H / 2;
    for (let k = 0; k < 4; k++) {
      const Rm = rotK(k), put = (g, c, tgt = P, kk = 1) => tgt.add(g.applyMatrix4(Rm), [0, 0, 0], [0, 0, 0], c, kk);
      put(new THREE.BoxGeometry(4, 11, 7).translate(SQ + 3.2, H - 6, 0), COL.white);
      put(new THREE.BoxGeometry(4.1, 1.4, 7.1).translate(SQ + 3.2, H - 3.5, 0), COL.orange);
      put(new THREE.BoxGeometry(1.8, 11, 5).translate(SQ - 2.2, H - 6, 0), COL.grey, Mt);
      for (const y of [-9.5, -6, -2.5]) for (const x of [SQ + 1.05, SQ - 1.05]) put(new THREE.CylinderGeometry(1.0, 1.0, 4, 12).rotateX(Math.PI / 2).translate(x, H + y, 0), COL.dark, Mt);
      put(new THREE.BoxGeometry(3, 6, 4.5).translate(SQ + 2.2, -H + 5, 0), COL.white);
      for (const y of [-H + 3.5, -H + 6.5]) put(new THREE.CylinderGeometry(0.75, 0.75, 3, 10).rotateX(Math.PI / 2).translate(SQ + 0.8, y, 0), COL.dark, Mt);
      put(new THREE.BoxGeometry(0.2, 1.2, 4).translate(21.2, -6.9, 0), COL.black);
    }
    // anneau de cabine vitré (octogone) autour du câble : deux ponts, verrière continue
    const lathe = (pts, c, tgt) => tgt.add(new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0], p[1])), 8), [0, 0, 0], [0, Math.PI / 8, 0], c);
    lathe([[13.6, -8], [21, -8], [22.2, -6.4], [22.2, -4.6], [22.2, 5.4], [21.6, 7], [13.6, 7.6], [13.6, -8]], COL.white, P);
    lathe([[22.25, -7.2], [22.25, -6.2]], COL.orange, P);
    lathe([[22.3, -4.4], [22.3, 4.8]], 0xffffff, Wn);
    P.add(new THREE.RingGeometry(13, 20, 8, 1).rotateX(Math.PI / 2).rotateY(Math.PI / 8), [0, -H - 0.3, 0], [0, 0, 0], COL.blue);
    P.box(26, 2, 26, [0, H - 1, 0], COL.white);
    for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2 + Math.PI / 8; Mt.beam(V3(Math.cos(a) * 19.5, -H - 0.3, Math.sin(a) * 19.5), V3(Math.cos(a) * 21.5, -8, Math.sin(a) * 21.5), 0.6);
      Mt.beam(V3(Math.cos(a) * 14, H - 2, Math.sin(a) * 14), V3(Math.cos(a) * 21, 7, Math.sin(a) * 21), 0.6); }
    L.add(new THREE.SphereGeometry(0.7, 8, 6), [-22.6, 6, 0], [0, 0, 0], 0xff2010, 6); L.add(new THREE.SphereGeometry(0.7, 8, 6), [22.6, 6, 0], [0, 0, 0], 0x20ff50, 4);
    L.add(new THREE.SphereGeometry(0.7, 8, 6), [-22.6, -7, 0], [0, 0, 0], 0xff2010, 6); L.add(new THREE.SphereGeometry(0.7, 8, 6), [22.6, -7, 0], [0, 0, 0], 0x20ff50, 4);
    F.add(new THREE.SphereGeometry(0.9, 10, 8), [0, H + 0.8, 8], [0, 0, 0], 0xffffff);
    return { paint: P.build(4), metal: Mt.build(3), win: Wn.build(40), lamp: L.build(3), flash: F.build(3) };
  }
  function shuttleGeo() { // navette de liaison : pince un seul ruban de la patte d'oie
    const P = kit(), Mt = kit(), Wn = kit(), L = kit();
    P.box(5, 9, 7, [3.2, 0, 0], COL.white); P.box(5.1, 1, 7.1, [3.2, -2.4, 0], COL.orange); Mt.box(2, 8, 3, [-1.2, 0, 0], COL.grey);
    for (const y of [-3, 3]) for (const x of [0.6, -0.6]) Mt.cyl(0.7, 0.7, 3.2, [x, y, 0], COL.dark, [Math.PI / 2, 0, 0], 10);
    Wn.box(5.2, 1.6, 6, [3.2, 1.6, 0], 0xffffff); L.add(new THREE.SphereGeometry(0.5, 8, 6), [5.9, 4.6, 0], [0, 0, 0], 0xff3020, 5);
    return { paint: P.build(3), metal: Mt.build(3), win: Wn.build(40), lamp: L.build(3) };
  }
  const FG = freightGeo(), PG = passGeo(), SG = shuttleGeo();
  const addParts = (G, parent, sh = true) => { const g = new THREE.Group(); parent.add(g);
    for (const [k, mat] of [['paint', M.paint], ['metal', M.metal], ['cont', M.cont], ['win', M.win]]) if (G[k]) mesh(G[k], mat, g, sh);
    if (G.lamp) mesh(G.lamp, M.lamp, g, false); if (G.flash) mesh(G.flash, M.flash, g, false); return g; };

  // ------------------------------------------------ terminal de transbordement (au bas de la patte d'oie, 1,4 → 1,7 km sous le moyeu)
  const termBoxes = []; // boîtes de collision (repère local) : [cx, cy, cz, hx, hy, hz]
  const BERTH_X = 66, PASS_Z = 52, DECK_Y = -1652;
  {
    const P = kit(), Mt = kit(), Lp = kit(), W = kit(), y0 = TERM_TOP, C = E.CORE, yb = E.TERM_BOT;
    for (let k = 0; k < 4; k++) {
      const Rm = rotK(k), put = (g, c, tgt = Mt, kk = 1) => tgt.add(g.applyMatrix4(Rm), [0, 0, 0], [0, 0, 0], c, kk);
      // joug de tension : cadre, tambour où le ruban du câble passe pour remonter en brin, blocs d'ancrage, vérins
      put(new THREE.BoxGeometry(7, 8, 2 * C + 7).translate(C, y0 - 10, 0), COL.grey);
      put(new THREE.CylinderGeometry(5, 5, 11, 24).rotateX(Math.PI / 2).translate(SQ + 5, y0 - 2, 0), COL.dark);
      for (const z of [-5.8, 5.8]) put(new THREE.CylinderGeometry(5.6, 5.6, 1, 24).rotateX(Math.PI / 2).translate(SQ + 5, y0 - 2, z), COL.orange, P);
      put(new THREE.BoxGeometry(9, 12, 9).translate(SQ, y0 - 22, 0), COL.offw, P);
      put(new THREE.BoxGeometry(9.1, 1.6, 9.1).translate(SQ, y0 - 18, 0), COL.orange, P);
      for (const z of [-7, 7]) { put(new THREE.CylinderGeometry(1.6, 1.6, 20, 12).rotateZ(0.5).translate(SQ + 10, y0 - 14, z), COL.offw, P); put(new THREE.CylinderGeometry(1, 1, 14, 10).rotateZ(0.5).translate(SQ + 16, y0 - 6, z), COL.rail); }
      // tour centrale : colonnes d'angle, cadres tous les 30 m (face sud contreventée plus bas, les autres ouvertes sur les quais)
      put(new THREE.BoxGeometry(4, y0 - yb + 30, 4).translate(C, (y0 + yb) / 2 - 15, C), COL.offw, P);
      for (let y = y0 - 20; y >= yb; y -= 30) put(new THREE.BoxGeometry(2.4, 2.4, 2 * C).translate(C, y, 0), COL.grey);
      // entonnoir du bas : galets de guidage du câble
      put(new THREE.BoxGeometry(5, 10, 8).translate(SQ + 3, yb + 6, 0), COL.white, P);
      put(new THREE.BoxGeometry(5.1, 1.2, 8.1).translate(SQ + 3, yb + 9, 0), COL.orange, P);
      put(new THREE.SphereGeometry(1, 8, 6).translate(C + 2.4, yb - 2, C + 2.4), 0xff3020, Lp, 5);
      put(new THREE.SphereGeometry(1.2, 8, 6).translate(C + 2.4, y0 + 2, C + 2.4), 0xffffff, Lp, 4);
      put(new THREE.BoxGeometry(2.6, 1.2, 2.6).translate(C + 3, y0 - 40, 0), 0xfff0d8, Lp, 3);
    }
    for (let y = y0 - 20; y > yb + 1; y -= 30) { Mt.beam(V3(-C, y, -C - 0.5), V3(C, y - 30, -C - 0.5), 1.2); Mt.beam(V3(C, y, -C - 0.5), V3(-C, y - 30, -C - 0.5), 1.2); }
    Mt.add(new THREE.TorusGeometry(19, 2.4, 10, 48).rotateX(Math.PI / 2), [0, yb + 1, 0], [0, 0, 0], COL.dark);
    P.box(2 * C + 8, 6, 2 * C + 8, [0, y0 - 30, 0], COL.white); P.box(2 * C + 8.2, 1.4, 2 * C + 8.2, [0, y0 - 28, 0], COL.orange);
    termBoxes.push([0, (y0 + yb) / 2, 0, C + 3, (y0 - yb) / 2 + 4, C + 3]);
    // quais de fret (est, ouest) : rails verticaux, poutres de transfert en haut et en bas, chariots, puits du monte-charge, cabine de contrôle
    for (const s of [1, -1]) {
      const x = s * BERTH_X, top = -1418, bot = -1598, xr = x + s * 22;
      for (const z of [-12, 12]) Mt.box(3.4, top - bot + 10, 3.4, [xr, (top + bot) / 2, z], COL.offw);
      for (const y of [top, bot]) { Mt.box(BERTH_X - C + 26, 4, 7, [s * (C + (BERTH_X - C + 22) / 2), y, 0], COL.grey); P.box(12, 6, 12, [x, y - 4, 0], COL.white); P.box(12.1, 1.4, 12.1, [x, y - 2, 0], COL.orange); }
      for (let y = top; y > bot + 1; y -= 45) { Mt.beam(V3(xr, y, -12), V3(xr, y - 45, 12), 1); Mt.beam(V3(xr, y, 12), V3(xr, y - 45, -12), 1); }
      for (const dx of [10, -10]) Mt.box(2, bot - DECK_Y + 10, 2, [x + dx, (bot + DECK_Y) / 2, -36], COL.grey);
      P.box(14, 7, 10, [xr + s * 6, -1460, 22], COL.white); W.box(14.2, 1.8, 10.2, [xr + s * 6, -1459, 22], 0xffffff);
      termBoxes.push([xr, (top + bot) / 2, 0, 3, (top - bot) / 2 + 6, 14], [s * (C + (BERTH_X - C + 22) / 2), top, 0, (BERTH_X - C + 26) / 2, 4, 5], [s * (C + (BERTH_X - C + 22) / 2), bot, 0, (BERTH_X - C + 26) / 2, 4, 5]);
    }
    // quai des passagers (nord) : rails et poutres de transfert ; le chariot est animé au départ d'une descente
    {
      const z = PASS_Z, top = -1490, bot = -1548;
      for (const x of [-12, 12]) Mt.box(3, top - bot + 14, 3, [x, (top + bot) / 2, z + 24], COL.offw);
      for (const y of [top, bot]) Mt.box(24, 3.4, z - C + 26, [0, y, C + (z - C + 22) / 2], COL.grey);
      P.box(30, 12, 14, [0, -1470, z + 34], COL.white); P.box(30.2, 1.4, 14.2, [0, -1466, z + 34], COL.orange); W.box(30.3, 2, 12, [0, -1472, z + 34], 0xffffff);
      termBoxes.push([0, (top + bot) / 2, z + 24, 14, (top - bot) / 2 + 8, 3], [0, -1470, z + 34, 15, 6, 7]);
    }
    // parc à conteneurs : dalle percée autour de la tour, poutres sous la dalle, tour de contrôle, radiateurs, rails des portiques
    const dk = [[-150, 150, -175, -30], [-150, 150, 30, 70], [-150, -30, -30, 30], [30, 150, -30, 30]];
    for (const [x0, x1, z0, z1] of dk) { P.box(x1 - x0, 4, z1 - z0, [(x0 + x1) / 2, DECK_Y, (z0 + z1) / 2], COL.offw); termBoxes.push([(x0 + x1) / 2, DECK_Y, (z0 + z1) / 2, (x1 - x0) / 2, 3, (z1 - z0) / 2]); }
    for (let x = -150; x <= 150; x += 30) Mt.box(2, 6, 245, [x, DECK_Y - 5, -52], COL.grey);
    // sous-face : plaques de tons variés, coffrets et conduites entre les poutres (elle fait face à la planète et au soleil)
    { const h = (i, j) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };
      for (const [x0, x1, z0, z1] of dk) for (let x = -135; x <= 135; x += 30) for (let z = -165; z <= 65; z += 18) { const a = Math.max(x - 13.5, x0 + 1), b = Math.min(x + 13.5, x1 - 1), c = Math.max(z - 8.5, z0 + 1), d = Math.min(z + 8.5, z1 - 1); if (b - a < 4 || d - c < 4) continue;
        const q = h(x, z), col = q < 0.18 ? COL.dark : q < 0.42 ? COL.grey : q < 0.47 ? COL.rust : q < 0.62 ? COL.offw : COL.cgrey; P.box(b - a, 0.5, d - c, [(a + b) / 2, DECK_Y - 2.2, (c + d) / 2], col);
        if (h(z, x) < 0.35 && b - a > 20) { P.box(9, 3, 7, [(a + b) / 2 - 5, DECK_Y - 4, (c + d) / 2], COL.grey); P.box(5, 2, 5, [(a + b) / 2 + 6, DECK_Y - 3.4, (c + d) / 2], COL.dark); } }
      for (const x of [-105, -45, 45, 105]) for (const e of [-3, 0, 3]) Mt.box(1.3, 1.3, 230, [x + e, DECK_Y - 3.4, -52], e ? COL.pipe : COL.yellow); }
    for (const z of [-175, 70]) P.box(300, 1, 1.5, [0, DECK_Y + 2.5, z], COL.yellow);
    P.box(18, 34, 18, [-128, DECK_Y + 19, 52], COL.white); P.box(18.2, 2, 18.2, [-128, DECK_Y + 28, 52], COL.orange); W.box(18.4, 3, 18.4, [-128, DECK_Y + 32, 52], 0xffffff);
    termBoxes.push([-128, DECK_Y + 19, 52, 10, 17, 10]);
    for (const s of [1, -1]) { Mt.box(1.4, 1.4, 110, [s * 90, DECK_Y - 8, 125], COL.grey); for (let i = 0; i < 4; i++) P.box(44, 0.6, 24, [s * 90, DECK_Y - 8, 85 + i * 26], COL.white); }
    for (const z of [-170, -38]) Mt.box(300, 1.6, 2, [0, DECK_Y + 2.8, z], COL.grey);
    mesh(P.build(4), M.paint); mesh(Mt.build(4), M.metal); mesh(Lp.build(4), M.lamp, root, false); mesh(W.build(40), M.win, root, false);
  }
  // conteneurs empilés sur le parc (instances, rouille et gris)
  const contGeo = (() => { const C = kit(); C.box(12, 3.4, 3.4, [0, 1.7, 0], 0xffffff); C.box(12.1, 0.4, 3.5, [0, 3.3, 0], 0xb0b0b0); return C.build(3); })();
  {
    let s = 5; const rr = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    const list = [];
    for (let z = -160; z <= -48; z += 5.5) for (let x = -138; x <= 138; x += 14.5) { if (Math.abs(x) < 40 && z > -60) continue; const h = 1 + Math.floor(rr() * rr() * 5); for (let k = 0; k < h; k++) list.push([x, DECK_Y + 2 + k * 3.5, z, rr()]); }
    const im = new THREE.InstancedMesh(contGeo, M.cont, list.length);
    list.forEach((p, i) => { im.setMatrixAt(i, _m.makeTranslation(p[0], p[1], p[2])); im.setColorAt(i, _c.set(p[3] < 0.5 ? COL.rust : p[3] < 0.8 ? COL.cgrey : 0x8c4a26)); });
    im.castShadow = im.receiveShadow = true; im.userData.noAO = true; root.add(im);
  }
  // cargos amarrés au terminal (porte-conteneurs) : poutre-cargo, baies de conteneurs, passerelle, propulsion
  function cargoGeo(len = 230) {
    const P = kit(), Mt = kit(), C = kit(), L = kit(), W = kit();
    Mt.box(len, 7, 7, [0, 0, 0], COL.grey);
    for (let i = 0; i < 7; i++) { const x = -len / 2 + 40 + i * 24;
      for (const z of [-7.5, 7.5]) for (let k = 0; k < 3; k++) C.box(12, 3.4, 3.4, [x, -3.4 + k * 3.6, z], (i + k) % 3 ? COL.rust : COL.cgrey);
      Mt.box(1.2, 14, 22, [x - 7, 0, 0], COL.grey); }
    P.box(26, 16, 20, [len / 2 - 6, 2, 0], COL.white); P.box(26.2, 2, 20.2, [len / 2 - 6, -3, 0], COL.orange); W.box(26.4, 2.4, 14, [len / 2 - 6, 6, 0], 0xffffff);
    P.box(30, 20, 22, [-len / 2 + 10, 0, 0], COL.offw); P.box(30.2, 2, 22.2, [-len / 2 + 10, 7, 0], COL.orange);
    for (const z of [-6, 6]) for (const y of [-5, 5]) Mt.cyl(4, 2.6, 10, [-len / 2 - 8, y, z], COL.dark, [0, 0, Math.PI / 2], 14);
    P.box(0.3, 3, 10, [len / 2 + 7.2, 2, 0], COL.black);
    L.add(new THREE.SphereGeometry(1, 8, 6), [len / 2 + 7, 10, -10], [0, 0, 0], 0xff2010, 6); L.add(new THREE.SphereGeometry(1, 8, 6), [len / 2 + 7, 10, 10], [0, 0, 0], 0x20ff50, 4);
    return { paint: P.build(4), metal: Mt.build(4), cont: C.build(3), lamp: L.build(3), win: W.build(40) };
  }
  const CG = cargoGeo();
  for (const [x, y, z, ry] of [[0, DECK_Y - 14, -200, 0], [-196, DECK_Y - 14, -40, Math.PI / 2]]) { const g = addParts(CG, root); g.position.set(x, y, z); g.rotation.y = ry; termBoxes.push([x, y, z, ry ? 14 : 125, 12, ry ? 125 : 14]); }
  // portiques mobiles, bras de transbordement, conteneurs en mouvement, remorqueur
  const gantryGeo = (() => { const P = kit(), Mt = kit(), L = kit();
    for (const z of [-170, -38]) { for (const x of [-12, 12]) Mt.box(2.2, 46, 2.2, [x, 23, z], COL.offw); P.box(28, 4, 6, [0, 2, z], COL.white); }
    P.box(6, 5, 150, [0, 48, -104], COL.white); P.box(6.1, 1.4, 150.1, [0, 46, -104], COL.orange); P.box(0.2, 2.4, 20, [3.1, 48.5, -80], COL.black);
    L.add(new THREE.SphereGeometry(0.8, 8, 6), [0, 51.5, -170], [0, 0, 0], 0xff3020, 5); L.add(new THREE.SphereGeometry(0.8, 8, 6), [0, 51.5, -38], [0, 0, 0], 0xff3020, 5);
    return { paint: P.build(4), metal: Mt.build(4), lamp: L.build(3) }; })();
  const gantries = [0, 1].map(i => { const g = addParts(gantryGeo, root); g.position.set(i ? 60 : -60, DECK_Y + 2, 0); return g; });
  const trolleyGeo = (() => { const P = kit(), Mt = kit(); P.box(8, 4, 8, [0, 0, 0], COL.offw); Mt.box(0.4, 10, 0.4, [0, -6, 0], COL.dark); Mt.box(13, 1, 4, [0, -12, 0], COL.dark); return { paint: P.build(3), metal: Mt.build(3) }; })();
  const trolleys = gantries.map(g => addParts(trolleyGeo, g));
  const moving = new THREE.InstancedMesh(contGeo, M.cont, 12); moving.frustumCulled = false; moving.userData.noAO = true; moving.castShadow = true; root.add(moving);
  for (let i = 0; i < 12; i++) moving.setColorAt(i, _c.set(i % 3 ? COL.rust : COL.cgrey));
  const armGeo = (() => { const P = kit(), Mt = kit();
    Mt.cyl(4, 4, 6, [0, 0, 0], COL.dark); P.box(28, 3, 3, [14, 2, 0], COL.white); P.box(28.1, 0.8, 3.1, [14, 3.2, 0], COL.orange); Mt.box(3, 14, 3, [28, -5, 0], COL.offw); Mt.box(4, 1.5, 13, [28, -12.5, 0], COL.dark);
    return { paint: P.build(3), metal: Mt.build(3) }; })();
  const arms = [1, -1].map(s => { const pv = new THREE.Group(); pv.position.set(s * (BERTH_X + 22), -1470, -16); root.add(pv); addParts(armGeo, pv); return { pv, s }; });
  const tugGeo = (() => { const P = kit(), Mt = kit(), L = kit(), C = kit();
    P.box(14, 8, 8, [0, 0, 0], COL.white); P.box(14.2, 1.4, 8.2, [0, 2.5, 0], COL.orange); Mt.cyl(2.6, 1.6, 5, [-9, 0, 0], COL.dark, [0, 0, Math.PI / 2], 12);
    Mt.box(30, 1.2, 1.2, [22, 0, 0], COL.grey); for (let i = 0; i < 3; i++) for (const z of [-2, 2]) C.box(12, 3.4, 3.4, [24, -3.6 + i * 3.6, z], i % 2 ? COL.cgrey : COL.rust);
    L.add(new THREE.SphereGeometry(0.8, 8, 6), [0, 5, 0], [0, 0, 0], 0xffffff, 6);
    return { paint: P.build(3), metal: Mt.build(3), cont: C.build(3), lamp: L.build(3) }; })();
  const tug = addParts(tugGeo, root);
  const TUG_A = V3(-40, DECK_Y - 6, -232), TUG_B = (() => { const t = o.cargoTarget ? toL(o.cargoTarget.clone()) : V3(1500, -900, -2800); return t.clone().sub(TUG_A).setLength(Math.max(300, t.distanceTo(TUG_A) - 700)).add(TUG_A); })();

  // ------------------------------------------------ contrepoids : astéroïde capturé aménagé, station de lest, radiateurs géants
  {
    const g = new THREE.Group(); g.name = 'contrepoids'; g.position.copy(CW); root.add(g);
    const ico = new THREE.IcosahedronGeometry(1, 44); ico.deleteAttribute('normal'); ico.deleteAttribute('uv');
    const geo = mergeVertices(ico), pa = geo.attributes.position, col = new Float32Array(pa.count * 3), uv = new Float32Array(pa.count * 2), d = V3(), pitC = V3(0.6, -0.5, 0.62).normalize();
    // bruit de valeur 3D : relief fin (±7 m) et grandes taches, pour que la texture répétée ne se voie pas de loin
    const hs = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
    const vn = (x, y, z) => { const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), f = t => t * t * (3 - 2 * t), u = f(x - X), v = f(y - Y), w = f(z - Z), l = (a, b, t) => a + (b - a) * t;
      const pl = k => l(l(hs(X, Y, Z + k), hs(X + 1, Y, Z + k), u), l(hs(X, Y + 1, Z + k), hs(X + 1, Y + 1, Z + k), u), v); return l(pl(0), pl(1), w); };
    const fbm = (q, k) => { let s = 0, a = 0.5; for (let o = 0; o < 5; o++) { s += a * vn(q.x * k + 9, q.y * k + 4, q.z * k + 7); k *= 2.07; a *= 0.5; } return s / 0.97; };
    for (let i = 0; i < pa.count; i++) { d.fromBufferAttribute(pa, i).normalize(); const fin = fbm(d, 9), R0 = rockR(d) + (fin - 0.5) * 34;
      pa.setXYZ(i, d.x * R0, d.y * R0, d.z * R0);
      const n = THREE.MathUtils.smoothstep(fbm(d, 2.6) * 0.75 + fin * 0.25, 0.34, 0.66);
      const pit = Math.exp(-((Math.acos(Math.max(-1, Math.min(1, d.dot(pitC)))) / 0.32) ** 2)), terr = pit * (0.5 + 0.5 * Math.sign(Math.sin(R0 * 0.25)));
      const g0 = (0.75 + 1.15 * n) * (0.55 + 0.9 * fin) * (1 - 0.3 * pit) + 0.25 * terr; col[i * 3] = g0; col[i * 3 + 1] = g0 * (1.02 - 0.05 * n); col[i * 3 + 2] = g0 * (1.06 - 0.12 * n);
      uv[i * 2] = (Math.atan2(d.z, d.x) / Math.PI + 1) * 5; uv[i * 2 + 1] = d.y * R0 / 190; }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.computeVertexNormals();
    const rock = new THREE.Mesh(geo, M.rock); rock.castShadow = rock.receiveShadow = true; rock.userData.noAO = true; g.add(rock);
    const P = kit(), Mt = kit(), W = kit(), Lp = kit(), by = CW_BASE_Y - E.CW_Y;
    // station de lest sous la roche : plateau d'ancrage, jambes ancrées, treuils, modules habités, réservoirs
    P.cyl(80, 88, 16, [0, by, 0], COL.white, [0, 0, 0], 32); P.cyl(88.3, 88.3, 2.4, [0, by + 4, 0], COL.orange, [0, 0, 0], 32); W.cyl(88.5, 88.5, 2, [0, by - 2, 0], 0xffffff, [0, 0, 0], 32);
    Mt.cyl(20, 26, 20, [0, by - 16, 0], COL.dark, [0, 0, 0], 24);
    for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + Math.PI / 4, c = Math.cos(a), s = Math.sin(a);
      Mt.beam(V3(c * 70, by + 6, s * 70), V3(c * 210, by + 230, s * 210), 7);
      P.cyl(10, 10, 26, [c * 52, by + 14, s * 52], COL.offw, [0, 0, Math.PI / 2], 16);
      P.box(30, 10, 14, [c * 120, by - 4, s * 120], COL.white, [0, -a, 0]); W.box(30.2, 2, 14.2, [c * 120, by - 3, s * 120], 0xffffff, [0, -a, 0]);
      Lp.add(new THREE.SphereGeometry(2.2, 8, 6), [c * 89, by - 10, s * 89], [0, 0, 0], k % 2 ? 0x20ff50 : 0xff2010, 6); }
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; P.add(new THREE.SphereGeometry(16, 16, 12), [Math.cos(a) * 300, -330 + (i % 2) * 40, Math.sin(a) * 260], [0, 0, 0], COL.offw); }
    // usine de traitement sur le flanc
    for (let i = 0; i < 5; i++) { P.box(40, 26, 30, [420 + i * 6, -120 + i * 34, 80 - i * 30], COL.white, [0, 0.4, 0.25]); W.box(40.4, 3, 30.4, [420 + i * 6, -116 + i * 34, 80 - i * 30], 0xffffff, [0, 0.4, 0.25]); }
    // ailes de radiateurs : deux poutres de 700 m, panneaux blancs (le lest se voit de loin)
    for (const s of [1, -1]) { const r0 = rockR(V3(s, 0, 0)); Mt.box(720, 10, 10, [s * (r0 + 330), -60, 0], COL.grey);
      for (let i = 0; i < 9; i++) { const x = s * (r0 + 60 + i * 72); P.box(64, 2, 150, [x, -60, 0], COL.white); P.box(64.4, 2.4, 3, [x, -60, 74], COL.orange); P.box(64.4, 2.4, 3, [x, -60, -74], COL.orange); }
      Lp.add(new THREE.SphereGeometry(4, 8, 6), [s * (r0 + 700), -50, 0], [0, 0, 0], s > 0 ? 0x20ff50 : 0xff2010, 8); }
    mesh(P.build(8), M.paint, g); mesh(Mt.build(6), M.metal, g); mesh(W.build(40), M.win, g, false); mesh(Lp.build(4), M.lamp, g, false);
  }
  // tête de mât (au dos du miroir) : ancrage de la longe, tambours
  {
    const Mt = kit(), P = kit();
    Mt.cyl(9, 16, 24, [0, ANCH_Y, 0], COL.dark, [0, 0, 0], 16);
    for (let k = 0; k < 4; k++) { const Rm = rotK(k); Mt.add(new THREE.CylinderGeometry(4, 4, 8, 16).rotateX(Math.PI / 2).translate(SQ + 2, ANCH_Y + 16, 0).applyMatrix4(Rm), [0, 0, 0], [0, 0, 0], COL.grey);
      P.add(new THREE.BoxGeometry(6, 6, 9).translate(SQ + 2, ANCH_Y + 22, 0).applyMatrix4(Rm), [0, 0, 0], [0, 0, 0], COL.white); }
    P.cyl(16.4, 16.4, 2, [0, ANCH_Y - 8, 0], COL.orange, [0, 0, 0], 16);
    mesh(Mt.build(4), M.metal); mesh(P.build(4), M.paint);
  }
  // ------------------------------------------------ feux fixes et projecteurs (points)
  const glints = (() => {
    const P = [], C = [], H = [], S = [];
    const add = (p, c, ph, s) => { const w = toW(p); P.push(w.x, w.y, w.z); C.push(...c); H.push(ph); S.push(s); };
    for (const [x, z] of [[150, 70], [-150, 70], [150, -175], [-150, -175]]) add(V3(x, DECK_Y + 30, z), [5, 4.4, 3.6], -1, 14);
    for (let k = 0; k < 4; k++) { const [x, z] = SIDES[k]; add(V3(x * (E.GARE_R + 21), E.GARE_Y + 12, z * (E.GARE_R + 21)), [6, 6, 6.5], k * 0.12, 2.5); add(V3(x * 30, TERM_TOP + 4, z * 30), [6, 0.5, 0.35], 0.3 + k * 0.05, 4); }
    add(V3(0, E.TERM_BOT - 26, 0), [6, 6, 6.5], 0.65, 5);
    add(V3(0, ANCH_Y + 30, 0), [6, 0.5, 0.35], 0.2, 4);
    add(V3(0, CW_BASE_Y - 30, 0), [7, 7, 7.5], 0.0, 18); add(V3(0, E.CW_Y + rockR(V3(0, 1, 0)) + 10, 0), [6, 0.5, 0.35], 0.5, 16);
    for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; add(V3(Math.cos(a) * 560, E.CW_Y - 260 + (i % 3) * 120, Math.sin(a) * 480), [4.4, 3.8, 3.0], -1, 30); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aCol', new THREE.Float32BufferAttribute(C, 3));
    g.setAttribute('aPh', new THREE.Float32BufferAttribute(H, 1)); g.setAttribute('aSz', new THREE.Float32BufferAttribute(S, 1));
    const gu = { uT: { value: 0 }, uVH: { value: 1000 }, uMinPx: { value: 1.6 }, uCutIn: { value: 0 } }, ga = g.attributes;
    const p = NOEUDS ? AS.feux({ pos: ga.position.array, col: ga.aCol.array, ph: ga.aPh.array, sz: ga.aSz.array }, gu)
      : new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: gu, vertexShader: GLI_VS, fragmentShader: GLI_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    p.frustumCulled = false; p.userData.noAO = true; group.add(p); return p; })();

  // ------------------------------------------------ trafic : grimpeurs de fret (montée), à quai, passagers, navettes de liaison
  const instParts = (G, n, mats) => Object.keys(mats).filter(k => G[k]).map(k => { const m = new THREE.InstancedMesh(G[k], mats[k], n); m.frustumCulled = false; m.userData.noAO = true; m.castShadow = m.receiveShadow = k !== 'lamp' && k !== 'flash'; root.add(m); return m; });
  const N_UP = 3, N_FREIGHT = N_UP + 2; // 3 en montée, 2 à quai
  const fInst = instParts(FG, N_FREIGHT, { paint: M.paint, metal: M.metal, cont: M.cont, lamp: M.lamp, flash: M.flash });
  const pInst = instParts(PG, 1, { paint: M.paint, metal: M.metal, win: M.win, lamp: M.lamp, flash: M.flash });
  const sInst = instParts(SG, 4, { paint: M.paint, metal: M.metal, win: M.win, lamp: M.lamp });
  const freight = []; for (let i = 0; i < N_FREIGHT; i++) freight.push({ p: V3(), on: true });
  const PASS_Y = -1519; let passOn = true, quai = 0, traffic = true;
  const smooth01 = x => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
  const UP_SPAN = 36000, UP_V = 70;
  function setInst(list, i, p, show, rotY = 0) { _q.setFromAxisAngle(YAX, rotY); _m.compose(p, _q, _s.setScalar(show ? 1 : 1e-4)); for (const m of list) m.setMatrixAt(i, _m); }
  function animTraffic(t) {
    // fret en montée : apparaît loin sous le terminal, monte à 250 km/h, entre dans la tour (puis rejoint un quai)
    for (let i = 0; i < N_UP; i++) { const c = freight[i], x = ((t * UP_V + i * UP_SPAN / N_UP) % UP_SPAN + UP_SPAN) % UP_SPAN;
      c.p.set(0, E.TERM_BOT - UP_SPAN + x - E.FREIGHT_H / 2 + 40, 0); c.on = traffic; setInst(fInst, i, c.p, c.on); }
    for (let k = 0; k < 2; k++) { const c = freight[N_UP + k]; c.p.set((k ? -1 : 1) * BERTH_X, -1508, 0); setInst(fInst, N_UP + k, c.p, true, k ? Math.PI : 0); }
    for (const m of fInst) m.instanceMatrix.needsUpdate = true;
    // passagers à quai (le chariot l'amène sur l'axe au départ d'une descente)
    setInst(pInst, 0, _w.set(0, PASS_Y, PASS_Z * (1 - smooth01(quai))), passOn); for (const m of pInst) m.instanceMatrix.needsUpdate = true;
    if (passQuai) { passQuai.position.copy(_w); passQuai.visible = passOn; }
    // navettes de liaison : aller-retour gare ⇄ terminal sur chaque brin
    LEGS.forEach((L, k) => { const ph = ((t + k * 40) % 160) / 160, u = ph < 0.2 ? 0 : ph < 0.5 ? smooth01((ph - 0.2) / 0.3) : ph < 0.7 ? 1 : 1 - smooth01((ph - 0.7) / 0.3);
      setInst(sInst, k, _w.lerpVectors(L.A, L.B, 0.03 + 0.94 * u).addScaledVector(L.n, 0.4), true, -k * Math.PI / 2); });
    for (const m of sInst) m.instanceMatrix.needsUpdate = true;
    // transbordement : bras (du râtelier au monte-charge), monte-charge, portiques (vers les piles), remorqueur
    let n = 0; const put = (x, y, z, ry = 0) => { _q.setFromAxisAngle(YAX, ry); _m.compose(_w.set(x, y, z), _q, _s.setScalar(1)); moving.setMatrixAt(n++, _m); };
    for (const A of arms) { const ph = (t / 24 + (A.s > 0 ? 0 : 0.5)) % 1, u = ph < 0.5 ? smooth01(ph * 2) : 1 - smooth01((ph - 0.5) * 2);
      A.pv.rotation.y = (A.s > 0 ? Math.PI : 0) + A.s * (-0.6 + 1.25 * u);
      if (ph < 0.5) { _u.set(28, -16.2, 0).applyAxisAngle(YAX, A.pv.rotation.y).add(A.pv.position); put(_u.x - 6 * Math.cos(A.pv.rotation.y), _u.y, _u.z + 6 * Math.sin(A.pv.rotation.y), A.pv.rotation.y); }
      const lift = (t / 18 + (A.s > 0 ? 0.3 : 0.8)) % 1; put(A.s * BERTH_X - 6, -1602 + (DECK_Y + 2 + 1602) * smooth01(lift), -36); }
    gantries.forEach((G, i) => { const ph = (t / 46 + i * 0.5) % 1, u = ph < 0.5 ? smooth01(ph * 2) : 1 - smooth01((ph - 0.5) * 2);
      G.position.x = (i ? 1 : -1) * (40 + 80 * u); const tz = -50 - 110 * u; trolleys[i].position.set(0, 46, tz);
      if (ph < 0.5) put(G.position.x - 6, DECK_Y + 2 + 46 - 12.5 - 3.4, tz); });
    { const ph = (t / 260) % 1, u = ph < 0.45 ? smooth01(ph / 0.45) : ph < 0.55 ? 1 : 1 - smooth01((ph - 0.55) / 0.45);
      tug.position.lerpVectors(TUG_A, TUG_B, u); _u.subVectors(TUG_B, TUG_A); tug.rotation.y = Math.atan2(-_u.z, _u.x) + (ph > 0.5 ? Math.PI : 0); }
    moving.count = n; moving.instanceMatrix.needsUpdate = true;
  }
  // ------------------------------------------------ grimpeur passagers détaillé : modeles/grimpeur-passagers.json (glTF généré par blender/grimpeur_passagers.py)
  // chargé en tâche de fond ; jusque-là, ou s'il manque, la version simplifiée ci-dessus reste affichée.
  // Noeuds : coque (textures cuites : couleur, ORM, normales), vitrage, interieur (plafonds lumineux), feux, flash (clignote ici)
  const glassPass = new THREE.MeshStandardMaterial({ color: 0x8aa0ad, metalness: 0.6, roughness: 0.05, transparent: true, opacity: 0.26, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.6 });
  let passModel = null, passQuai = null; const passWait = [];
  const partOf = o => { while (o.parent && o.parent.type !== 'Scene' && o.parent.parent) o = o.parent; return o.name; };
  let finPret; const pret = new Promise(r => { finPret = r; });   // résolue une fois le modèle en place, ou s'il manque
  new GLTFLoader().load(new URL('./modeles/grimpeur-passagers.json', import.meta.url).href, gltf => {
    const g = gltf.scene; g.name = 'grimpeur-passagers';
    g.traverse(o => { if (!o.isMesh) return; const part = partOf(o); o.userData.noAO = true; o.frustumCulled = false;
      if (part.startsWith('vitrage')) { o.material = glassPass; o.renderOrder = 2; }
      else if (part.startsWith('flash')) o.material = M.flash;
      else if (part.startsWith('coque')) { o.castShadow = o.receiveShadow = true; const m = o.material;
        for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) if (m[k]) m[k].anisotropy = ANISO; }
      if (o.material !== M.flash) o.material.fog = false; });
    passModel = g;
    // le grimpeur à quai remplace sa version simplifiée (instance unique)
    passQuai = g.clone(true); root.add(passQuai); for (const m of pInst) m.visible = false;
    passWait.splice(0).forEach(f => f()); finPret();
  }, undefined, e => { console.warn('grimpeur passagers : version simplifiée conservée', e); finPret(); });

  // la cabine de la descente : un grimpeur de passagers complet (prend le brouillard de l'atmosphère)
  function makeCabin() { const holder = new THREE.Group(); holder.name = 'cabine-descente';
    const fogged = g => { g.traverse(m => { if (m.material && m.material.isMeshStandardMaterial) { m.material = m.material.clone(); m.material.fog = true; } }); return g; };
    const simple = fogged(addParts(PG, holder, false));
    const swap = () => { holder.remove(simple); holder.add(fogged(passModel.clone(true))); };
    if (passModel) swap(); else passWait.push(swap);
    return holder; }

  // les matériaux de l'ascenseur ne prennent pas le brouillard de l'anneau (vus de l'intérieur à travers les baies)
  for (const m of [...Object.values(M), ...Object.values(tileM)]) m.fog = false;

  // ------------------------------------------------ mise à jour, chaque image
  const _cl = V3();
  function update(t, c) {
    const P = c.camPos, vh = c.vh, cut = c.cut, hide = c.beaconHide || 0, det = (c.patOn ?? 1) > 0.5;
    toL(P, _cl);
    cutU.value = Math.min(E.TILE_CUT, cut);
    for (const Ln of lines) {
      if (Ln.far) updLine(Ln, _u.copy(c.farCam.position), vh, cut / 1000, 1e12);
      else { updLine(Ln, P, vh, det ? Math.min(Ln.cutIn, cut) : 0, cut); Ln.u.uPatOn.value = det ? 0 : Ln.pattern; }
    }
    for (const B of bea) { if (B.Ln.far) updBea(B, _u.copy(c.farCam.position), vh, t, cut / 1000, 1e12, 0); else updBea(B, P, vh, t, 0, cut, hide); }
    glints.material.uniforms.uT.value = t; glints.material.uniforms.uVH.value = vh;
    farGl.material.uniforms.uVH.value = vh; farGl.material.uniforms.uCutIn.value = cut / 1000;
    placeTiles(_cl, det); placeNodes(_cl.y, det);
    animTraffic(t);
    M.flash.color.setScalar(((t % 1.5) < 0.1) ? 9 : 0.15);
  }
  function setFog(d, col) { for (const Ln of lines) if (!Ln.far) { Ln.u.uFogD.value = d; Ln.u.uFogC.value.copy(col); } }
  function setLitMin(v) { for (const Ln of lines) Ln.u.uLitMin.value = v; }

  // ------------------------------------------------ vol.js : collisions, radar, alerte, évitement (tests en repère local)
  const segClosest = (P, A, B, out) => { _w.subVectors(B, A); const u = Math.max(0, Math.min(1, _t.subVectors(P, A).dot(_w) / _w.lengthSq())); return out.copy(A).addScaledVector(_w, u); };
  const MAIN_C = [V3(0, E.TERM_BOT, 0), V3(0, -45000, 0)];
  const _cp = V3(), _n = V3(), _d = V3(), _pl = V3(), _nw = V3();
  let hitW = null;
  const hitL = (n, depth) => hitW(toW(n, _nw), depth, null);
  function segHit(P, A, B, rad) { segClosest(P, A, B, _cp); _n.subVectors(P, _cp); const d = _n.length(); if (d < rad) hitL(_n.divideScalar(d || 1), rad - d); }
  function boxHit(P, b, rho) { // boîte alignée sur le repère local [cx,cy,cz,hx,hy,hz]
    const dx = P.x - b[0], dy = P.y - b[1], dz = P.z - b[2], qx = Math.abs(dx) - b[3], qy = Math.abs(dy) - b[4], qz = Math.abs(dz) - b[5];
    const ox = Math.max(qx, 0), oy = Math.max(qy, 0), oz = Math.max(qz, 0), out = Math.hypot(ox, oy, oz);
    if (out > 0) { if (out < rho) hitL(_n.set(Math.sign(dx) * ox, Math.sign(dy) * oy, Math.sign(dz) * oz).divideScalar(out), rho - out); return; }
    const m = Math.max(qx, qy, qz); // dedans : on sort par la face la plus proche
    if (m === qx) hitL(_n.set(Math.sign(dx) || 1, 0, 0), rho - qx); else if (m === qy) hitL(_n.set(0, Math.sign(dy) || 1, 0), rho - qy); else hitL(_n.set(0, 0, Math.sign(dz) || 1), rho - qz);
  }
  function tugHit(P, rho) { if (P.distanceToSquared(tug.position) < 120 * 120) boxHit(P, [tug.position.x, tug.position.y, tug.position.z, 40, 8, 40], rho); }
  function contacts(Pw, rho, hit) {
    hitW = hit; const P = toL(Pw, _pl), rh = Math.hypot(P.x, P.z);
    const nearCW = P.distanceToSquared(CW) < 1300 * 1300, nearT = P.y < -1300 && P.y > -1800 && rh < 420;
    tugHit(P, rho);
    if (rh > 120 && !nearCW && !nearT) return;
    if (rh < SQ + 6 + rho && P.y < E.TERM_BOT + 10) segHit(P, MAIN_C[0], MAIN_C[1], SQ + 5 + rho);
    if (rh < SQ + 6 + rho && P.y > ANCH_Y - 20 && P.y < TETH_B.y + 20) segHit(P, TETH_A, TETH_B, SQ + 5 + rho);
    if (P.y < E.GARE_Y + 40 && P.y > TERM_TOP - 40 && rh < 90) for (const L of LEGS) segHit(P, L.A, L.B, E.RW / 2 + 1.5 + rho);
    if (Math.abs(P.y - E.GARE_Y) < 40 + rho && rh < 90) { const dx = rh - E.GARE_R, dy = P.y - E.GARE_Y, d = Math.hypot(dx, dy), m = 4.5 + rho;
      if (d < m) hitL(_n.set(P.x / (rh || 1) * dx / (d || 1), dy / (d || 1), P.z / (rh || 1) * dx / (d || 1)), m - d);
      for (const [x, z] of SIDES) { _d.set(x * (E.GARE_R + 10), E.GARE_Y, z * (E.GARE_R + 10)); _n.subVectors(P, _d); const dd = _n.length(), mm = 16 + rho; if (dd < mm) hitL(_n.divideScalar(dd || 1), mm - dd); } }
    if (nearT) { for (const b of termBoxes) boxHit(P, b, rho);
      for (let k = N_UP; k < N_FREIGHT; k++) { const c = freight[k]; boxHit(P, [c.p.x, c.p.y, c.p.z, 22, E.FREIGHT_H / 2, 22], rho); }
      if (passOn) boxHit(P, [0, PASS_Y, PASS_Z * (1 - smooth01(quai)), 23, E.PASS_H / 2, 23], rho); }
    if (traffic && rh < 60) for (let i = 0; i < N_UP; i++) { const c = freight[i]; if (Math.abs(P.y - c.p.y) < 90) boxHit(P, [c.p.x, c.p.y, c.p.z, 22, E.FREIGHT_H / 2, 22], rho); }
    if (nearCW) {
      _n.subVectors(P, CW); const d = _n.length(); _d.copy(_n).divideScalar(d || 1); const R0 = rockR(_d) + 4 + rho;
      if (d < R0) hitL(_d.clone(), R0 - d);
      boxHit(P, [0, CW_BASE_Y, 0, 92, 18, 92], rho);
      for (const s of [1, -1]) boxHit(P, [s * (rockR(V3(s, 0, 0)) + 360), E.CW_Y - 60, 0, 360, 6, 78], rho);
    }
  }
  const _q1 = V3(), _tc = V3(), _tl = V3();
  function nearest(Pw, out) { // point le plus proche (monde) sur le câble, la longe ou un brin
    const P = toL(Pw, _pl); let best = Infinity;
    const test = (A, B) => { segClosest(P, A, B, _q1); const d = _q1.distanceTo(P); if (d < best) { best = d; _tl.copy(_q1); } };
    test(MAIN_C[0], MAIN_C[1]); test(TETH_A, TETH_B); for (const L of LEGS) test(L.A, L.B);
    toW(_tl, out); return best;
  }
  const TERM_W = toW(V3(0, -1560, -40)), _tw = V3(), _cw = V3();
  const targets = [
    { name: 'Câble de l’ascenseur', center: p => { nearest(p, _tc); return _tc; }, rad: 30, cls: 'st' },
    { name: 'Terminal de fret', center: () => _tw.copy(TERM_W), rad: 260, cls: 'st' },
    { name: 'Contrepoids', center: () => _cw.copy(CW), rad: E.CW_R * 1.2, cls: 'st' },
  ];
  function alert(P, v) {
    const d = nearest(P, _tc); if (d > 320) return null;
    const closing = v ? -_n.subVectors(P, _tc).normalize().dot(v) : 1;
    return closing > -5 ? { txt: 'Câble de l’ascenseur à ' + Math.round(d) + ' m', crit: d < 120 } : null;
  }
  function avoid(pw, Tw, out) {
    for (let i = 1; i <= 32; i++) {
      _cp.lerpVectors(pw, Tw, i / 32); const L = toL(_cp, _pl), rh = Math.hypot(L.x, L.z), inT = rh < 450 && L.y < -1250 && L.y > -1850;
      if ((rh < 200 && (L.y < E.GARE_Y + 30 || L.y > ANCH_Y - 30)) || inT) {
        let hx = pw.x, hz = pw.z, h = Math.hypot(hx, hz); if (h < 1) { hx = 1; hz = 0; h = 1; }
        const r = inT ? 900 : 700; return out.set(hx / h * r, _cp.y, hz / h * r);
      }
      if (_cp.distanceTo(CW) < E.CW_R * 1.3 + 250) return out.copy(_cp).sub(CW).setLength(E.CW_R * 1.3 + 800).add(CW);
    }
    return null;
  }

  // ------------------------------------------------ points de vue nommés (pour index.html : elevViews)
  const gap = (k, r, y) => toW(V3(Math.cos(Math.PI / 4 + k * Math.PI / 2) * r, y, Math.sin(Math.PI / 4 + k * Math.PI / 2) * r));
  const climber = () => { const up = freight.slice(0, N_UP), c = up.filter(f => f.p.y < E.TERM_BOT - 800); return (c.length ? c.reduce((a, b) => a.p.y > b.p.y ? a : b) : up.reduce((a, b) => a.p.y < b.p.y ? a : b)).p; };
  const VIEWS = [
    { id: 'gare', nom: 'Gare du moyeu', sub: 'Couronne non tournante, tambours de tension et quais des navettes de liaison', pos: () => gap(0, 230, -360), tgt: () => V3(0, -185, 0), fov: 46, minD: 120 },
    { id: 'patte', nom: 'Patte d’oie', sub: 'Les quatre rubans s’écartent du terminal jusqu’au moyeu, 1,2 km plus haut', pos: () => gap(1, 900, -1150), tgt: () => V3(0, -800, 0), fov: 50, minD: 200 },
    { id: 'terminal', nom: 'Terminal de fret', sub: 'Quais des grimpeurs, bras de transbordement, parc à conteneurs, cargos amarrés', pos: () => toW(V3(380, -1930, -460)), tgt: () => toW(V3(0, -1580, -60)), fov: 50, minD: 150 },
    { id: 'quais', nom: 'Quais des grimpeurs', sub: 'Deux grimpeurs de fret de 140 m en déchargement, le grimpeur passagers à quai', pos: () => toW(V3(190, -1600, 230)), tgt: () => toW(V3(0, -1505, 10)), fov: 50, minD: 100 },
    { id: 'cable', nom: 'Le câble', sub: 'Quatre rubans de 5 m en carré de 20 m, entretoises tous les 50 m, jusqu’à Ashar IV', pos: () => gap(0, 70, -5200), tgt: () => V3(0, -5400, 0), fov: 55, minD: 40 },
    { id: 'grimpeur', nom: 'Grimpeur de fret en montée', sub: '140 m · 12 conteneurs de minerai · 250 km/h', follow: () => toW(climber(), V3()), off: () => gap(3, 300, 90), fov: 50, minD: 60 },
    { id: 'contrepoids', nom: 'Contrepoids', sub: 'Astéroïde capturé de 1 km, station de lest et radiateurs, 5 km au-dessus du moyeu', pos: () => toW(V3(1700, 3600, 2100)), tgt: () => V3(0, E.CW_Y - 120, 0), fov: 46, minD: 600 },
    { id: 'ensemble', nom: 'Vue d’ensemble', sub: 'Du terminal au contrepoids : 6,7 km d’ascenseur autour de la station', pos: () => toW(V3(9000, 2600, 9500)), tgt: () => V3(0, 1500, 0), fov: 42, minD: 2000 },
  ];

  return {
    group, farGroup, update, pret, setFog, setLitMin, contacts, targets, alert, avoid, nearest, makeCabin, VIEWS, toW, toL, ROT: TH,
    gapAz: a => { const k = Math.PI / 2, g0 = A_EAST + Math.PI / 4; return Math.round((a - g0) / k) * k + g0; },
    MAIN_A, MAIN_B, CW, ANCH_Y, rockR, TERM_BOT: E.TERM_BOT, TERM_TOP,
    PASS: { berth: toW(V3(0, PASS_Y, PASS_Z)), y: PASS_Y, z: PASS_Z },
    setTraffic(on) { traffic = on; }, setQuai(u, show = true) { quai = u; passOn = show; },
    freightPos: i => toW(freight[i].p, V3()),
    lengths: { main: MAIN_A.distanceTo(MAIN_B), tether: TETH_A.distanceTo(TETH_B), leg: LEGS[0].A.distanceTo(LEGS[0].B) },
  };
}
