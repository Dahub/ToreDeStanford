// ============================================================================
//  ASHAR IV : COLONIE DE SURFACE (module autonome, Three.js 0.170, unités : mètres)
// ----------------------------------------------------------------------------
//  const S = await buildSurface({ THREE, renderer, ANISO, ...options })
//
//  Paramètres
//    THREE, renderer, ANISO   obligatoires (le moteur de rendu est celui de l'hôte, on ne le recrée pas)
//    container   élément où poser la manette tactile (défaut : parent du canvas)
//    startAlt    altitude de départ de la cabine en mètres (défaut 20000, fin de la descente de la station)
//    arrivalDuration  durée de la fin de descente en secondes (défaut 70)
//    autoArrival démarre la descente tout de suite (défaut true ; sinon mode orbite)
//    arrival     contexte de la station (voir arriveFrom) : l'arrivée reprend à son altitude, sa vitesse, son soleil
//    hour        heure locale de départ, 0 à 4 (jour de 4 h ; midi = 2 h ; défaut 1,45)
//    timeScale   accélération du temps (défaut 60 : un jour en 4 minutes)
//    lowEnd      qualité réduite (défaut : écran tactile ou petit écran)
//    onProgress(p, msg)  progression du chargement (0…1)
//
//  Renvoie
//    scene, camera           la scène (repère : origine au pied de la tour, y au zénith, +x est, +z sud)
//    update(t, dt)           simule : t = temps de l'hôte en s, dt = pas en s (ne dessine rien)
//    render(dt)              dessine avec la chaîne du module (GTAO, bloom, ACES, grain) ;
//                            l'hôte peut aussi dessiner lui-même scene/camera (sans ces effets)
//    resize(w, h)            taille CSS en pixels
//    dispose()               retire les écouteurs, la manette, libère géométries, matériaux, textures, cibles
//    anchor                  THREE.Vector3 : pied du câble (point d'ancrage sur le socle de la tour)
//    ground                  THREE.Vector3 : pied de la tour au sol (0,0,0)
//    heightAt(x, z)          altitude du sol
//    arrive(alt?, speed?)    rejoue l'arrivée en cabine depuis alt mètres
//    arriveFrom(ctx)         idem depuis le ctx de enterSurface(ctx) de la station :
//                            { altitude m, speed m/s, sunElevation °, sunAzimuth ° (du nord vers l'est), solarTime h sur 24 }
//    skipArrival()           termine l'arrivée tout de suite (vue de la tour, en vol libre)
//    setMode('orbit'|'walk'|'fly') : orbite, à pied, vol libre (commandes de l'anneau, controles.js) ; goTo(id) avec id dans POIS ; LIEUX = [{id, nom, sous:[{id, nom}]}] pour un menu :
//      Ascenseur spatial : tour, plateforme, tension, cable, baies, baie-nord, baie-est, quai
//      Ville : ville, dome-forum, dome-jardins, dome-ouest, serres, quartiers, habitats, antennes
//      Mine du cratère : mine, fosse, usine, convoyeur · Astroport : astroport, aires, piste, terminal
//      Centrale à fusion : centrale, radiateurs · Vue d'ensemble : ensemble
//  Pied de l'ascenseur (ancrage.js) : 4 rubans de 5 m en carré de 20 m, entretoises tous les 50 m, rails et conduites ;
//  grimpeurs de fret de 140 m (12 conteneurs) et passagers de 40 m (anneau vitré, celui de l'arrivée).
//    setView(pos, cible) : place la caméra en orbite (Vector3) ; setHour(h), setTimeScale(k), setStorm(bool), setActive(bool : écoute du clavier et de la souris)
//    state                   { mode, lieu (dernier lieu demandé), fly (vol libre), flying (trajet animé vers un lieu), locked (souris capturée), alt, speed (m/s réels), hour, timeScale, storm, arrival:{left,total,warp}|null, calls, tris }
//  Branchement prêt à l'emploi sur la station : voir brancher.js (surfaceHandler) ; interface : interface.js (createSurfaceUI)
//    composer, POIS, stats
//  Rendu : l'appelant fixe renderer.shadowMap.enabled = true AVANT le premier rendu (le module le fait aussi).
//  Le module règle toneMapping / exposition à chaque render() et ne suppose pas qu'ils persistent.
// ============================================================================
import { NOEUDS } from '../rendu.js';
const SN = NOEUDS ? await import('./surface-tsl.js') : null;   // WebGPU : shaders et chaîne de rendu de la surface en TSL
import { heightAt, roadDist, ROADS, SITE, DAY, TILT, PLANET_R } from './site.js';
import { makeAtmo, buildSky, skyState } from './ciel.js';
import { buildSiteMaps, buildTerrain, buildRocks, solDessine, ROCHES } from './terrain.js';
import { loadTextures, makeMaterials, fichiersTextures } from './materiaux.js';
import { buildColony } from './colonie.js';
import { chargerKitColonie, fichiersCartes } from './kit-colonie.js';
// modèles Blender de la colonie (modeles/colonie/, un par lot, docs/colonie-realiste.md), chargés ensemble ; un lot pas
// encore modélisé n'a pas de fichier : il est sauté et sa section garde ses formes simples
const KIT_COLONIE = ['habitats.glb', 'domes.glb', 'voutes.glb', 'urbain.glb', 'industrie.glb', 'astroport.glb', 'engins.glb'];
import { buildAnchor, ANCH, PAX_R, BAYS, PAX_BAY } from './ancrage.js';
import { createControls } from './controles.js';
// modèles et textures de la colonie, que la page précharge derrière son écran de chargement (le reste est commun avec la station)
export const fichiersColonie = () => [...KIT_COLONIE.map(f => new URL('../modeles/colonie/' + f, import.meta.url).href), ROCHES,
  ...fichiersCartes(), ...fichiersTextures(new URL('../', import.meta.url).href)];

export async function buildSurface({ THREE, renderer, ANISO = 8, container = null, startAlt = 20000, arrivalDuration = 70, autoArrival = true, arrival: fromCtx = null,
  hour = 1.45, timeScale = 60, lowEnd = null, onProgress = () => { } } = {}) {
  if (!THREE || !renderer) throw new Error('buildSurface : THREE et renderer sont requis');
  const prog = (p, m) => { try { onProgress(p, m); } catch (_) { } };
  const tick = () => new Promise(r => setTimeout(r, 0));
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
  if (lowEnd === null) lowEnd = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 600;
  const own = { geo: new Set(), mat: new Set(), tex: new Set() };
  const dom = renderer.domElement;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = +THREE.REVISION > 170 ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene(); scene.name = 'Ashar IV';
  const camera = new THREE.PerspectiveCamera(55, Math.max(1, dom.clientWidth) / Math.max(1, dom.clientHeight), 0.25, 160000);
  const atmo = makeAtmo(THREE);

  prog(0.05, 'Textures');
  const T = loadTextures(THREE, ANISO, new URL('../', import.meta.url).href, own);
  const M = makeMaterials(THREE, ANISO, atmo, T, own);
  await tick();
  prog(0.15, 'Colonie');
  const plan = { lights: [], pads: [], marks: [], disturb: [], tracks: [], obst: [] };
  const kitP = chargerKitColonie({ THREE, renderer, ANISO, atmo, fichiers: KIT_COLONIE });   // modèles Blender, chargés pendant l'ancrage
  const anc = buildAnchor(THREE, M, own, lowEnd, plan, heightAt, atmo); scene.add(anc.group);
  // le grimpeur passagers détaillé doit être en place avant l'arrivée (la caméra s'y assoit) ; 8 s au plus
  await Promise.race([anc.paxReady, new Promise(r => setTimeout(r, 8000))]);
  const colony = buildColony(THREE, M, own, lowEnd, plan, await kitP); scene.add(colony.group);
  await tick();
  prog(0.35, 'Carte du site');
  const maps = buildSiteMaps(THREE, colony.plan, ANISO, lowEnd); own.tex.add(maps.site); own.tex.add(maps.glow); own.tex.add(maps.marques);
  await tick();
  prog(0.45, 'Relief');
  const terrain = buildTerrain(THREE, atmo, T, maps, lowEnd); scene.add(terrain.group);
  terrain.meshes.forEach(m => { own.geo.add(m.geometry); own.mat.add(m.material); });
  await tick();
  prog(0.75, 'Rochers');
  const pads = colony.plan.pads, sol = solDessine(lowEnd);   // sol : hauteur du maillage dessiné
  const avoid = (x, z, s) => {
    for (const r of ROADS) if (roadDist(x, z, r.pts) < r.w + s + 4) return true;
    for (const t of colony.plan.tracks) if (roadDist(x, z, t.pts) < t.w / 2 + s + 2) return true;
    for (const p of pads) { if (p.r) { if (Math.hypot(x - p.x, z - p.z) < p.r + s + 6) return true; } else if (Math.hypot(x - p.x, z - p.z) < Math.hypot(p.w, p.d) / 2 + s) return true; }
    for (const o of colony.plan.obst) { const dx = o.bx - o.ax, dz = o.bz - o.az, l2 = dx * dx + dz * dz; let t = l2 ? ((x - o.ax) * dx + (z - o.az) * dz) / l2 : 0; t = Math.max(0, Math.min(1, t));
      if (Math.hypot(x - o.ax - dx * t, z - o.az - dz * t) < o.r + s + 3) return true; }
    if (Math.hypot(x - SITE.pit.x, z - SITE.pit.z) < SITE.pit.R + 20) return true;
    return false;
  };
  const rocks = await buildRocks(THREE, atmo, T, lowEnd, avoid).catch(e => { console.warn('surface : roches indisponibles', e); return new THREE.Group(); }); scene.add(rocks); colony.plan.obst.push(...(rocks.userData.obst || [])); rocks.children.forEach(m => { own.geo.add(m.geometry); own.mat.add(m.material); });
  const sky = buildSky(THREE, atmo); scene.add(sky.mesh); own.geo.add(sky.mesh.geometry); own.mat.add(sky.mat);
  await tick();

  // ---------------------------------------------------------------- lumières (nombre constant : pas de recompilation)
  const sun = new THREE.DirectionalLight(0xffffff, 3); sun.castShadow = true;
  const SM = lowEnd ? 1024 : 4096; sun.shadow.mapSize.set(SM, SM); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.6;
  sun.shadow.camera.near = 10; sun.shadow.camera.far = 6000; scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(0xd8a27a, 0x4a3022, 0.2); scene.add(hemi);
  const headlamp = new THREE.SpotLight(0xfff1dd, 0, 90, 0.55, 0.7, 1.6); camera.add(headlamp); headlamp.position.set(0.25, -0.2, 0); headlamp.target.position.set(0, -0.6, -6); camera.add(headlamp.target); scene.add(camera);
  const cabinLamp = new THREE.PointLight(0xffe0c0, 0, 16, 1.5); scene.add(cabinLamp);

  // ---------------------------------------------------------------- poussière en suspension (particules autour de la caméra)
  const NDUST = lowEnd ? 1400 : 3600, dpos = new Float32Array(NDUST * 3), dr = Math.random;
  for (let i = 0; i < NDUST; i++) { dpos[i * 3] = dr() * 160; dpos[i * 3 + 1] = dr() * 60; dpos[i * 3 + 2] = dr() * 160; }
  const dgeo = new THREE.BufferGeometry(); dgeo.setAttribute('position', new THREE.BufferAttribute(dpos, 3)); own.geo.add(dgeo);
  const dmat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uT: { value: 0 }, uCam: { value: V3() }, uWind: { value: V3(9, 0.4, 3) }, uCol: { value: new THREE.Color() }, uA: { value: 0.2 }, uPx: { value: 600 } },
    vertexShader: `uniform float uT,uPx; uniform vec3 uCam,uWind; varying float vF;
      void main(){ vec3 B=vec3(160.0,60.0,160.0); vec3 p=mod(position+uWind*uT-uCam+B*0.5,B)-B*0.5+uCam;
        vec4 mv=modelViewMatrix*vec4(p,1.0); gl_Position=projectionMatrix*mv; float d=-mv.z;
        vF=smoothstep(80.0,40.0,length(p-uCam))*smoothstep(0.5,3.0,d); gl_PointSize=clamp(uPx*0.06/d,1.0,6.0); }`,
    fragmentShader: `uniform vec3 uCol; uniform float uA; varying float vF; void main(){ vec2 c=gl_PointCoord-0.5; float a=smoothstep(0.5,0.1,length(c))*vF*uA; if(a<0.004) discard; gl_FragColor=vec4(uCol,a); }`,
  }); own.mat.add(dmat);
  const dust = NOEUDS ? SN.poussiere(dpos, dmat.uniforms) : new THREE.Points(dgeo, dmat); dust.frustumCulled = false; dust.name = 'poussière'; scene.add(dust);

  // ---------------------------------------------------------------- chaîne de rendu (EffectComposer en WebGL, RenderPipeline en WebGPU)
  const pr = renderer.getPixelRatio(), W0 = Math.max(1, dom.clientWidth), H0 = Math.max(1, dom.clientHeight);
  const PP = NOEUDS ? SN.postSurface({ renderer, scene, camera, lowEnd }) : await postWebGL();
  const { composer, ao, bloom, finish, rt } = PP;
  async function postWebGL() {
    const [{ EffectComposer }, { RenderPass }, { UnrealBloomPass }, { OutputPass }, { ShaderPass }, { GTAOPass }, { bloomR170 }] = await Promise.all([
      import('three/addons/postprocessing/EffectComposer.js'), import('three/addons/postprocessing/RenderPass.js'), import('three/addons/postprocessing/UnrealBloomPass.js'),
      import('three/addons/postprocessing/OutputPass.js'), import('three/addons/postprocessing/ShaderPass.js'), import('three/addons/postprocessing/GTAOPass.js'), import('../bloom-r170.js')]);
    // occlusion ambiante qui ignore le verre, les points et le ciel (même principe que la station)
    class AOPass extends GTAOPass {
      noAO(o) { const m = o.material; return o.isPoints || o.isLine || o.isSprite || o.userData.noAO || (m && !Array.isArray(m) && (m.transparent || m.alphaTest > 0)); }
      overrideVisibility() { const c = this._visibilityCache; this.scene.traverse(o => { c.set(o, o.visible); if (this.noAO(o)) o.visible = false; }); }   // three r170 : une Map
      _overrideVisibility() { const c = this._visibilityCache; this.scene.traverse(o => { if (o.visible && this.noAO(o)) { o.visible = false; c.push(o); } }); }   // r171+ : la liste des objets masqués
      setSize(w, h) { super.setSize(Math.max(1, Math.round(w * 0.55)), Math.max(1, Math.round(h * 0.55))); }
    }
    const rt = new THREE.WebGLRenderTarget(W0 * pr, H0 * pr, { type: THREE.HalfFloatType, samples: lowEnd ? 0 : 4 });
    const composer = new EffectComposer(renderer, rt);
    composer.addPass(new RenderPass(scene, camera));
    let ao = null;
    if (!lowEnd) { ao = new AOPass(scene, camera, Math.round(W0 * pr * 0.55), Math.round(H0 * pr * 0.55));
      ao.updateGtaoMaterial({ radius: 2.5, distanceExponent: 1.4, thickness: 2, scale: 1.1, samples: 12, distanceFallOff: 1.0 });
      ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, rings: 2, samples: 10 }); composer.addPass(ao); }
    const bloom = bloomR170(new UnrealBloomPass(new THREE.Vector2(W0, H0), 0.5, 0.6, 1.6));
    { const m = bloom.materialHighPassFilter, k = 'vec4 texel = texture2D( tDiffuse, vUv );'; if (m.fragmentShader.includes(k)) { m.fragmentShader = m.fragmentShader.replace(k, k + ' texel.rgb = min( texel.rgb, vec3( 6.0 ) );'); m.needsUpdate = true; } }
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
    const finish = new ShaderPass({ uniforms: { tDiffuse: { value: null }, uT: { value: 0 }, uV: { value: 0.32 }, uG: { value: 0.018 } },
      vertexShader: `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
      fragmentShader: `uniform sampler2D tDiffuse;uniform float uT,uV,uG;varying vec2 vUv;
        float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
        void main(){vec4 c=texture2D(tDiffuse,vUv); float l=dot(c.rgb,vec3(0.299,0.587,0.114));
          vec3 g=c.rgb*mix(vec3(0.92,0.97,1.08),vec3(1.05,1.0,0.93),smoothstep(0.05,0.6,l)); g=mix(g,g*g*(3.0-2.0*g),0.25);
          c.rgb=clamp(g,0.0,1.0); vec2 q=vUv-0.5; c.rgb*=1.0-uV*dot(q,q)*2.0; c.rgb+=(h(gl_FragCoord.xy+fract(uT)*91.7)-0.5)*uG; gl_FragColor=c;}` });
    composer.addPass(finish);
    return { composer, ao, bloom, finish, rt,
      render: (dt) => composer.render(dt),
      resize: (w, h) => { composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h); bloom.resolution.set(w, h); },
      dispose: () => { composer.dispose?.(); rt.dispose(); bloom.dispose?.(); ao?.dispose?.(); } };
  }

  // ---------------------------------------------------------------- environnement (reflets) : régénéré quand le ciel change
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene(); const envSky = new THREE.Mesh(sky.mesh.geometry, sky.mat); envSky.frustumCulled = false; envScene.add(envSky);
  // sol de l'environnement : la moitié basse des reflets et de la lumière ambiante vient du régolithe éclairé (rebond
  // chaud, plus sombre et plus saturé que la brume de l'horizon), pas du ciel prolongé sous l'horizon
  const envSol = new THREE.Mesh(new THREE.CircleGeometry(95, 48).rotateX(-Math.PI / 2).translate(0, -1.2, 0), new THREE.MeshBasicMaterial({ color: 0, fog: false }));
  envScene.add(envSol); own.geo.add(envSol.geometry); own.mat.add(envSol.material);
  const REGOLITHE = new THREE.Color(0.42, 0.25, 0.15);   // albédo du sol (linéaire)
  let envRT = null, envKey = '';
  function refreshEnv(force) {
    const s = atmo.uSun.value, key = [Math.round(s.x * 40), Math.round(s.y * 40), Math.round(atmo.uStorm.value * 10)].join();
    if (!force && key === envKey) return; envKey = key;
    const E = sun.intensity * Math.max(0, s.y) + 1.1 * sk.day + 0.015;   // éclairement du sol : soleil + ciel
    envSol.material.color.copy(REGOLITHE).multiplyScalar(E / Math.PI);
    const tm = renderer.toneMapping; const saved = sky.uni.uSunI.value; sky.uni.uSunI.value = Math.min(saved, 8);
    const r = pmrem.fromScene(envScene, 0, 0.5, 100); sky.uni.uSunI.value = saved; renderer.toneMapping = tm;
    if (envRT) envRT.dispose(); envRT = r; scene.environment = r.texture;
  }

  // ---------------------------------------------------------------- contrôles
  const ctl = createControls({ THREE, camera, dom, container: container || dom.parentElement, heightAt: sol, obst: colony.plan.obst });
  // lieux et sous-lieux (id → point de vue) ; LIEUX donne l'arborescence pour un menu
  const G0 = (x, z, dy = 0) => V3(x, heightAt(x, z) + dy, z);
  const P = (nom, t, d, e, a) => ({ nom, t, d, e, a });
  const D0 = ANCH.deck, dm = colony.domes;
  const POIS = {
    tour: P("Tour d'ancrage", V3(0, 150, 0), 760, 0.32, 0.75),
    plateforme: P("Plateforme d'ancrage", V3(0, D0 + 10, 0), 420, 0.42, 2.3),
    tension: P('Structure de tension', V3(0, 230, 0), 340, -0.28, 0.9),
    cable: P('Câble et grimpeurs', V3(0, 700, 0), 1100, 0.05, 2.6),
    baies: P('Baies de chargement', V3(150, 70, -150), 700, 0.35, 0.8),
    'baie-nord': P('Baie de chargement nord', V3(BAYS[0].x, D0 + 70, BAYS[0].z - 20), 360, 0.2, -2.4),
    'baie-est': P('Baie de chargement est', V3(BAYS[1].x + 20, D0 + 70, BAYS[1].z), 360, 0.2, 2.2),
    quai: P('Quai des passagers', V3(PAX_BAY.x, D0 + 14, PAX_BAY.z + 20), 230, 0.22, 0.5),
    ville: P('Vue de la ville', G0(-430, 470), 1150, 0.5, 0.4),
    'dome-forum': P('Dôme du Forum', G0(dm[0][0], dm[0][1], 20), 260, 0.35, 0.6),
    'dome-jardins': P('Dôme des Jardins', G0(dm[2][0], dm[2][1], 15), 220, 0.4, 1.2),
    'dome-ouest': P('Dôme Ouest', G0(dm[1][0], dm[1][1], 18), 250, 0.38, -0.6),
    serres: P('Serres hydroponiques', G0(-150, 1010), 300, 0.45, 0.3),
    quartiers: P('Quartiers semi-enterrés', G0(-600, -150), 260, 0.5, -1.0),
    habitats: P('Habitats modulaires', G0(150, 420), 220, 0.45, 1.6),
    antennes: P('Antennes et mât radio', G0(-260, -180, 50), 300, 0.25, -2.0),
    mine: P('Vue du cratère', G0(SITE.pit.x, SITE.pit.z, 120), 2500, 0.5, -2.3),
    fosse: P('Fosse en gradins', G0(SITE.pit.x, SITE.pit.z), 1100, 0.55, -2.0),
    usine: P('Usine de concassage', G0(SITE.plant.x, SITE.plant.z, 10), 420, 0.35, -2.6),
    convoyeur: P('Convoyeur principal', G0(900, -700, 30), 420, 0.3, 0.4),
    astroport: P("Vue de l'astroport", G0(SITE.port.x, SITE.port.z + 150), 1700, 0.38, 0.9),
    aires: P('Aires de posé', G0(SITE.port.x, SITE.port.z + 170), 650, 0.4, 0.6),
    piste: P('Piste', G0(-2700, 2500), 1900, 0.18, 0.2),
    terminal: P('Terminal et hangars', G0(SITE.port.x - 150, SITE.port.z - 340), 520, 0.3, 0.4),
    centrale: P('Réacteur à fusion', G0(SITE.power.x, SITE.power.z + 60), 650, 0.4, 2.4),
    radiateurs: P('Champ de radiateurs', G0(SITE.power.x, SITE.power.z + 210), 380, 0.35, 2.8),
    ensemble: P("Vue d'ensemble", V3(500, 0, -500), 9000, 0.55, 0.5),
  };
  const LIEUX = [
    { id: 'ascenseur', nom: 'Ascenseur spatial', sous: ['tour', 'plateforme', 'tension', 'cable', 'baies', 'baie-nord', 'baie-est', 'quai'] },
    { id: 'ville', nom: 'Ville', sous: ['ville', 'dome-forum', 'dome-jardins', 'dome-ouest', 'serres', 'quartiers', 'habitats', 'antennes'] },
    { id: 'mine', nom: 'Mine du cratère', sous: ['mine', 'fosse', 'usine', 'convoyeur'] },
    { id: 'astroport', nom: 'Astroport', sous: ['astroport', 'aires', 'piste', 'terminal'] },
    { id: 'centrale', nom: 'Centrale à fusion', sous: ['centrale', 'radiateurs'] },
    { id: 'ensemble', nom: "Vue d'ensemble", sous: ['ensemble'] },
  ].map(g => ({ ...g, sous: g.sous.map(id => ({ id, nom: POIS[id].nom })) }));
  let lieu = null;   // dernier lieu demandé (state.lieu)
  function goTo(name, dur) { const p = POIS[name]; if (!p) return; endArrival(); lieu = name; ctl.flyTo(p.t, p.d, p.e, p.a, dur); }

  // ---------------------------------------------------------------- arrivée en cabine
  // le visiteur est assis dans l'anneau vitré du grimpeur passagers, côté sud (vers la ville)
  // regard vers le sud-ouest, face au centre d'une face vitrée de l'anneau octogonal du grimpeur
  const outward = V3(-1, 0, 1).normalize(), endY = ANCH.deck, SEAT_R = PAX_R - 3.5;
  // la place : un siège à côté du centre de la face (au centre se dresse un montant de la verrière)
  const seatAt = y => anc.paxCabin(y).addScaledVector(outward, SEAT_R).add(V3(-outward.z, 0, outward.x).multiplyScalar(1.6));
  function endArrival() { arrival = null; cabinLamp.intensity = 0; }
  let arrival = null;
  // profil réel : freinage constant depuis la vitesse annoncée v0 jusqu'à l'arrêt au quai (durée réelle Tr = 2·D/v0),
  // montré en accéléré : le temps est multiplié par warp = Tr / durée affichée (comme la descente de la station)
  const cabAlt = (a) => { const u = Math.min(1, a.t / a.dur); return endY + (a.alt0 - endY) * (1 - u) * (1 - u); };
  function arrive(alt = startAlt, speed = 0) {
    const D = Math.max(1, alt - endY), dur = Math.max(20, arrivalDuration * Math.min(1, Math.max(0.25, alt / 20000)));
    const v0 = speed > 1 ? speed : 2 * D / dur, Tr = 2 * D / v0;
    arrival = { t: 0, dur, alt0: alt, hold: 0, prevY: alt, v0, warp: Tr / dur, speed: v0 };
    ctl.setMode('arrival', { force: true });
    ctl.look.yaw = Math.atan2(-outward.x, -outward.z); ctl.look.pitch = -0.35; ctl.look.touched = false;
  }
  // reprise depuis la descente de la station : ctx = { altitude, speed, sunElevation, sunAzimuth, solarTime, ... }
  // le soleil suit ici une course fixe (jour de 4 h) : on cale l'heure sur l'élévation annoncée, matin si l'azimut est à l'est
  function hourFromSun(elevDeg, azDeg) {
    const se = Math.sin(THREE.MathUtils.degToRad(elevDeg)) / Math.cos(TILT), a = Math.acos(THREE.MathUtils.clamp(se, -1, 1));
    const morning = azDeg == null ? true : (((azDeg % 360) + 360) % 360) < 180;
    return 4 * ((morning ? -a : a) / (2 * Math.PI) + 0.5);
  }
  function arriveFrom(ctx = {}) {
    if (Number.isFinite(ctx.sunElevation)) simT = hourFromSun(ctx.sunElevation, ctx.sunAzimuth) * 3600;
    else if (Number.isFinite(ctx.solarTime)) simT = (ctx.solarTime / 6) * 3600;
    arrive(Number.isFinite(ctx.altitude) ? ctx.altitude : startAlt, Number.isFinite(ctx.speed) ? ctx.speed : 0);
  }
  function skipArrival() { if (!arrival) return; endArrival();
    camera.position.copy(seatAt(endY)); goTo('tour', 3.2); }

  // ---------------------------------------------------------------- temps, tempête
  let simT = ((hour % 4) + 4) % 4 * 3600, scale = timeScale, stormTarget = 0, storm = 0, lastSun = null;
  const sunDir = V3(), focusV = V3(), sk = {}, camAlt = { v: 0 };
  let exposure = 1;
  function sunAt(s) { const a = 2 * Math.PI * (s / DAY - 0.5); sunDir.set(-Math.sin(a), Math.cos(a) * Math.cos(TILT), Math.cos(a) * Math.sin(TILT)).normalize(); return sunDir; }
  const starRot = new THREE.Matrix3(), m4 = new THREE.Matrix4(), axisV = V3(0, -Math.sin(TILT), Math.cos(TILT)).normalize();

  const BLINK = [M.rouge];
  function update(t, dt) {
    dt = Math.min(0.1, Math.max(0, dt || 0));
    simT = (simT + dt * (arrival && arrival.t < arrival.dur ? arrival.warp : scale)) % DAY;   // pendant l'arrivée, le soleil suit le temps réel accéléré
    storm += (stormTarget - storm) * Math.min(1, dt * 0.35); if (Math.abs(storm - stormTarget) < 0.002) storm = stormTarget;
    const s = sunAt(simT); atmo.uSun.value.copy(s); atmo.uTime.value = t; atmo.uStorm.value = storm;
    skyState(THREE, s.y, storm, sk);
    sky.uni.uZen.value.copy(sk.zen); sky.uni.uHor.value.copy(sk.hor); atmo.uFogCol.value.copy(sk.fog); atmo.uFogSun.value.copy(sk.fogSun);
    const night = 1 - sk.day; atmo.uNight.value = night;
    atmo.uFogA.value = THREE.MathUtils.lerp(1 / 29000, 1 / 380, storm); atmo.uFogB.value = THREE.MathUtils.lerp(1 / 8000, 1 / 1400, storm);
    m4.makeRotationAxis(axisV, 2 * Math.PI * simT / DAY); starRot.setFromMatrix4(m4);
    sky.uni.uStarRot.value.copy(starRot); sky.uni.uSunI.value = 45 * THREE.MathUtils.smoothstep(s.y, -0.03, 0.02);
    // soleil : atténué près de l'horizon et dans la tempête
    const elev = Math.max(0.0, s.y), trans = Math.exp(-0.12 / Math.max(0.02, elev)) * (1 - 0.88 * storm);
    sun.intensity = 3.4 * trans * THREE.MathUtils.smoothstep(s.y, -0.02, 0.04);
    sun.color.setRGB(1.0, 0.93 + 0.07 * (1 - sk.low), 0.86 + 0.12 * (1 - sk.low));
    hemi.color.copy(sk.hor); hemi.groundColor.copy(sk.fog).multiplyScalar(0.4); hemi.intensity = 0.25 * sk.day + 0.09;
    scene.environmentIntensity = 0.35 + 0.65 * sk.day;
    exposure += ((1.0 + 1.25 * night + 0.1 * storm) - exposure) * Math.min(1, dt * 2);
    // éclairages de la colonie
    M.fenetres.emissiveIntensity = 0.12 + 2.4 * night + 0.6 * storm; M.serre.emissiveIntensity = 0.5 + 1.8 * night + 0.5 * storm;
    M.vegetal.emissiveIntensity = 0.1 + 0.6 * night; M.lampe.emissiveIntensity = 0.4 + 6 * Math.max(night, storm * 0.8); M.lampeB.emissiveIntensity = 0.6 + 5 * Math.max(night, storm);
    M.vert.emissiveIntensity = 1 + 4 * night;
    M.fenetresB.emissiveIntensity = M.fenetres.emissiveIntensity; M.puits.emissiveIntensity = 0.15 + 3.2 * night; M.hublot.emissiveIntensity = 0.15 + 5 * night; M.cultures.emissiveIntensity = 0.3 + 1.4 * night;
    M.visiere.emissiveIntensity = 0.2 + 1.6 * night; M.verre.emissiveIntensity = 0.2 * night; M.signes.emissiveIntensity = 0.25 + 2.2 * night;
    const blink = (Math.sin(t * 2.4) > 0.55 ? 1 : 0.08); for (const b of BLINK) b.emissiveIntensity = (2 + 6 * night) * blink;
    for (const f of colony.anim) f(t, simT, night, dt, camera);
    // arrivée
    let arrY = null;
    if (arrival) {
      if (arrival.t < arrival.dur) arrival.t += dt; else arrival.hold += dt;
      const y = cabAlt(arrival); arrival.speed = arrival.v0 * (1 - Math.min(1, arrival.t / arrival.dur)); arrival.prevY = y; arrY = y;
      const seat = seatAt(y);
      cabinLamp.position.copy(seat).add(V3(0, 2.4, -3)); cabinLamp.intensity = 30 + 40 * night;
      // regard guidé tant que le visiteur ne touche pas : vers la colonie en contrebas, puis vers l'horizon à l'approche
      if (!ctl.look.touched) { const u = Math.min(1, arrival.t / arrival.dur); ctl.look.pitch = THREE.MathUtils.lerp(-0.35, -1.05, THREE.MathUtils.smoothstep(u, 0.08, 0.55)) + 0.85 * THREE.MathUtils.smoothstep(u, 0.8, 1.0); }
      ctl.applyLook(seat);
      if (arrival.hold > 2.5) skipArrival();
    }
    const elevState = anc.update(t, dt, { camY: camera.position.y, arrivalY: arrival ? arrY : null, night });
    ctl.update(dt);
    // profondeur : plan proche et lointain selon l'altitude
    const gC = sol(camera.position.x, camera.position.z); camAlt.v = camera.position.y - gC;
    const alt = Math.max(1, camAlt.v), horizon = Math.sqrt(2 * PLANET_R * alt + alt * alt);
    camera.near = arrival ? (alt > 2000 ? 0.6 : 0.3) : alt > 3000 ? 2 : alt > 400 ? 0.8 : alt > 30 ? 0.4 : 0.2;
    camera.far = Math.min(500000, Math.max(70000, horizon + 90000)); camera.updateProjectionMatrix();
    sky.uni.uPix.value = THREE.MathUtils.degToRad(camera.fov) / Math.max(200, dom.clientHeight * renderer.getPixelRatio());
    sky.uni.uCableTop.value = elevState.top;
    for (let i = 0; i < 8; i++) sky.uni.uCabs.value[i] = elevState.sky[i] ?? 0;
    // ombres : cadre qui suit la zone regardée
    // en vol libre, le cadre grandit avec la hauteur, par paliers (sinon les ombres fourmillent), et se place devant la caméra
    const libre = ctl.mode === 'walk', Sv = camAlt.v < 60 ? 160 : camAlt.v < 160 ? 320 : camAlt.v < 400 ? 650 : 1300;
    const focus = ctl.mode === 'orbit' ? ctl.orbit.target : libre && Sv > 160 ? camera.getWorldDirection(focusV).setY(0).normalize().multiplyScalar(Sv * 0.6).add(camera.position) : camera.position;
    const camD = ctl.mode === 'orbit' ? camera.position.distanceTo(ctl.orbit.target) : 0;
    const S = libre ? Sv : arrival ? 420 : THREE.MathUtils.clamp(camD * 0.9, 150, 1300);
    const sc = sun.shadow.camera; if (sc.right !== S) { sc.left = -S; sc.right = S; sc.top = S; sc.bottom = -S; sc.updateProjectionMatrix(); }
    const tex = 2 * S / SM, fx = Math.round(focus.x / tex) * tex, fz = Math.round(focus.z / tex) * tex, fy = sol(fx, fz);
    // biais d'ombre à la mesure du pixel d'ombre : fixe (2,4 m), il effaçait l'ombre des petits objets
    sun.shadow.normalBias = THREE.MathUtils.clamp(tex * 1.4, 0.1, 0.7); sun.shadow.bias = -THREE.MathUtils.clamp(tex * 2.5, 0.12, 2.2) / 5990;
    sun.target.position.set(fx, fy, fz); sun.position.set(fx, fy, fz).addScaledVector(s, 3000); sun.target.updateMatrixWorld();
    sun.castShadow = s.y > -0.02 && storm < 0.9;
    headlamp.intensity = libre && !ctl.vole ? 180 * Math.max(night, storm * 0.9) : 0;
    // poussière
    dmat.uniforms.uT.value = t; dmat.uniforms.uCam.value.copy(camera.position); dmat.uniforms.uCol.value.copy(sk.fog).multiplyScalar(1.4).addScalar(0.02);
    dmat.uniforms.uA.value = 0.1 + 0.75 * storm; dmat.uniforms.uWind.value.set(6 + 30 * storm, 0.3, 2 + 10 * storm);
    dmat.uniforms.uPx.value = dom.clientHeight * renderer.getPixelRatio();
    dust.visible = camAlt.v < 400;
    refreshEnv(false);
    finish.uniforms.uT.value = t;
  }

  function render(dt) {
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = exposure;
    renderer.shadowMap.enabled = true; renderer.shadowMap.autoUpdate = true;
    renderer.info.autoReset = false; renderer.info.reset();
    PP.render(dt);
    stats.calls = renderer.info.render.calls; stats.tris = renderer.info.render.triangles; renderer.info.autoReset = true;
  }
  function resize(w, h) {
    camera.aspect = w / Math.max(1, h); camera.updateProjectionMatrix();
    PP.resize(w, h);
  }
  function dispose() {
    ctl.dispose(); PP.dispose(); if (envRT) envRT.dispose(); pmrem.dispose();
    own.geo.forEach(g => g.dispose()); own.mat.forEach(m => m.dispose()); own.tex.forEach(t => t.dispose());
    scene.traverse(o => { if (o.isInstancedMesh) o.dispose(); }); scene.clear();
  }

  const stats = { calls: 0, tris: 0, terrain: terrain.stats, rocks: rocks.children.reduce((a, m) => a + m.count, 0), maps };
  // premiers calculs puis compilation, pour éviter les à-coups au premier rendu
  await T.ready;
  prog(0.9, 'Compilation');
  if (NOEUDS) {   // brouillard d'altitude pour tous les matériaux « fogify », aucun pour les autres (comme scene.fog = null en WebGL)
    scene.fogNode = SN.brouillard(atmo);
    scene.traverse(o => { for (const m of [].concat(o.material || [])) if (!m.isNodeMaterial && !m.userData.brouillard) m.fog = false; });
    await SN.compilerEnv(renderer, envScene);
  }
  update(0, 0); refreshEnv(true);
  if (fromCtx) arriveFrom(fromCtx); else if (autoArrival) arrive(startAlt); else { camera.position.set(900, 520, 1100); ctl.setMode('orbit', { force: true }); ctl.orbit.target.set(0, 120, 0); ctl.orbit.update(); }
  update(0, 0);
  try { if (PP.compile) await PP.compile(); else await renderer.compileAsync(scene, camera); } catch (_) { }
  ctl.setActive(true);
  prog(1, 'Prêt');

  return {
    scene, camera, update, render, resize, dispose, composer, POIS, stats, anc,
    anchor: V3(0, ANCH.deck, 0), ground: V3(0, 0, 0), heightAt: sol, LIEUX,
    arrive, arriveFrom, skipArrival, goTo,
    setMode: m => { endArrival(); if (m === 'orbit') ctl.setMode(m); else if (m === 'walk' && ctl.mode !== 'walk') ctl.setMode('walk'); else ctl.voler(m === 'fly'); },
    setHour: h => { simT = ((h % 4) + 4) % 4 * 3600; }, setTimeScale: k => { scale = k; }, setStorm: on => { stormTarget = on ? 1 : 0; },
    setActive: a => ctl.setActive(a),
    setView: (pos, target) => { endArrival(); ctl.setMode('orbit'); ctl.orbit.target.copy(target); camera.position.copy(pos); ctl.orbit.update(); },
    get state() {
      return { mode: arrival ? 'arrival' : ctl.mode, lieu, fly: ctl.vole, flying: ctl.flying, locked: ctl.locked, alt: camAlt.v, speed: arrival ? arrival.speed : ctl.mode === 'walk' ? ctl.speed() : 0, hour: simT / 3600, timeScale: scale,
        storm: stormTarget > 0, arrival: arrival ? { left: Math.max(0, arrival.dur - arrival.t), total: arrival.dur, warp: arrival.warp } : null, calls: stats.calls, tris: stats.tris };
    },
  };
}
