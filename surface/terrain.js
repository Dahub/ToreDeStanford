// ============================================================================
//  Ashar IV : sol (maillage polaire jusqu'à 150 km + carreau fin sur la mine),
//  carte du site (routes, aires, éclairages au sol), rochers instanciés.
// ============================================================================
import { heightAt, SITE, ROADS, FLATS, roadDist, mulberry32, noise2 } from './site.js';
import { fogify } from './ciel.js';
import { NOEUDS, cleUnique } from '../rendu.js';
const SN = NOEUDS ? await import('./surface-tsl.js') : null;   // WebGPU : shaders de la surface en TSL


export const MAP_HALF = 5200;   // la carte du site couvre ±5,2 km

// ---------------------------------------------------------------- carte du site
// site   : R distance signée au bord des routes, G au bord des aires (±PORTEE m sur 8 bits, positive dedans : bords nets de
//          près malgré 5 m par pixel), A pistes étroites (opacité) ; marques : peinture au sol, sur le seul rectangle utile ;
// lueurs : R lumière au sol, G sol remué
const PORTEE = 20;
export function buildSiteMaps(THREE, plan, ANISO, lowEnd) {
  const N = lowEnd ? 1536 : 2048, NG = 1024, pas = 2 * MAP_HALF / N;
  const D = new Uint8Array(N * N * 4), clampI = v => Math.max(0, Math.min(N - 1, v));
  // f(x, z) rend la distance signée ; seuls les pixels du rectangle (élargi de PORTEE) sont parcourus
  const tracer = (x0, x1, z0, z1, canal, f) => {
    const i0 = clampI(Math.floor((x0 + MAP_HALF) / pas)), i1 = clampI(Math.ceil((x1 + MAP_HALF) / pas)), j0 = clampI(Math.floor((z0 + MAP_HALF) / pas)), j1 = clampI(Math.ceil((z1 + MAP_HALF) / pas));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const v = f((i + 0.5) * pas - MAP_HALF, (j + 0.5) * pas - MAP_HALF), o = (j * N + i) * 4 + canal; if (v > D[o]) D[o] = v; }
  };
  const code = d => Math.max(0, Math.min(255, Math.round((d / (2 * PORTEE) + 0.5) * 255)));
  const ligne = (pts, w, canal, val) => { for (let k = 0; k < pts.length - 1; k++) { const s = [pts[k], pts[k + 1]], m = w / 2 + PORTEE;
    tracer(Math.min(s[0][0], s[1][0]) - m, Math.max(s[0][0], s[1][0]) + m, Math.min(s[0][1], s[1][1]) - m, Math.max(s[0][1], s[1][1]) + m, canal, (x, z) => val(w / 2 - roadDist(x, z, s))); } };
  for (const r of ROADS) ligne(r.pts, r.w, 0, code);
  for (const t of plan.tracks) if (t.w >= 6) ligne(t.pts, t.w, 0, code); else ligne(t.pts, t.w, 3, d => 255 * t.a * Math.max(0, Math.min(1, d / pas + 0.6)));
  for (const a of plan.pads) {
    const m = PORTEE + (a.r || Math.hypot(a.w, a.d) / 2), c = Math.cos(a.a || 0), s = Math.sin(a.a || 0);
    tracer(a.x - m, a.x + m, a.z - m, a.z + m, 1, (x, z) => { const dx = x - a.x, dz = z - a.z;
      if (a.r) return code(a.r - Math.hypot(dx, dz));
      const u = Math.abs(dx * c + dz * s) - a.w / 2, v = Math.abs(dz * c - dx * s) - a.d / 2; return code(-(Math.hypot(Math.max(u, 0), Math.max(v, 0)) + Math.min(Math.max(u, v), 0))); });
  }
  const site = new THREE.DataTexture(D, N, N); Object.assign(site, { magFilter: THREE.LinearFilter, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: ANISO, needsUpdate: true });
  const toile = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, w, h); return [c, g]; };
  const tex = c => { const t = new THREE.CanvasTexture(c); t.flipY = false; t.anisotropy = ANISO; t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t; };
  // marquages (anneaux des aires de posé, axe de piste) : 4096 pixels sur leur seul rectangle, moins d'un mètre par pixel
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (const m of plan.marks) { const rx = m.ring || (m.dash ? m.len : m.w) / 2, rz = m.ring || (m.dash ? m.lw : m.d) / 2; x0 = Math.min(x0, m.x - rx); x1 = Math.max(x1, m.x + rx); z0 = Math.min(z0, m.z - rz); z1 = Math.max(z1, m.z + rz); }
  if (x0 > x1) { x0 = z0 = 0; x1 = z1 = 1; } x0 -= 10; z0 -= 10; x1 += 10; z1 += 10;
  const NM = lowEnd ? 2048 : 4096, sm = NM / Math.max(x1 - x0, z1 - z0), [cM, gM] = toile(Math.ceil((x1 - x0) * sm), Math.ceil((z1 - z0) * sm));
  gM.strokeStyle = '#fff'; gM.fillStyle = '#fff'; gM.scale(cM.width / (x1 - x0), cM.height / (z1 - z0)); gM.translate(-x0, -z0);
  for (const m of plan.marks) {
    gM.save(); gM.translate(m.x, m.z); gM.rotate(m.a || 0); gM.lineWidth = m.lw || 1.5;
    if (m.ring) { gM.beginPath(); gM.arc(0, 0, m.ring, 0, 6.283); gM.stroke(); if (m.cross) { const s = m.ring * 0.45; gM.beginPath(); gM.moveTo(-s, 0); gM.lineTo(s, 0); gM.moveTo(0, -s); gM.lineTo(0, s); gM.stroke(); } }
    else if (m.dash) { gM.setLineDash([m.dash, m.dash]); gM.beginPath(); gM.moveTo(-m.len / 2, 0); gM.lineTo(m.len / 2, 0); gM.stroke(); }
    else gM.fillRect(-m.w / 2, -m.d / 2, m.w, m.d);
    gM.restore();
  }
  // lumières au sol + sol remué
  const [cL, gL] = toile(NG, NG), [cD, gD] = toile(NG, NG), sg = NG / (2 * MAP_HALF), px = v => (v + MAP_HALF) * sg;
  gL.globalCompositeOperation = 'lighter';
  for (const l of plan.lights) {
    const x = px(l.x), y = px(l.z), r = Math.max(1.5, l.r * sg);
    const gr = gL.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(255,0,0,${l.i})`); gr.addColorStop(1, 'rgba(255,0,0,0)');
    gL.fillStyle = gr; gL.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  gD.filter = 'blur(6px)'; gD.fillStyle = 'rgba(0,255,0,0.55)';
  for (const d of plan.disturb) { gD.beginPath(); gD.ellipse(px(d.x), px(d.z), d.rx * sg, d.rz * sg, d.a || 0, 0, 6.283); gD.fill(); }
  gL.drawImage(cD, 0, 0);   // canaux distincts : l'addition les réunit
  return { site, glow: tex(cL), marques: tex(cM), rect: new THREE.Vector4(x0, z0, 1 / (x1 - x0), 1 / (z1 - z0)) };
}

// ---------------------------------------------------------------- matériau du sol
export function terrainMaterial(THREE, atmo, tex, maps, mask) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.96, metalness: 0 });
  m.userData.key = 'sol' + mask.mode;
  const U = {
    tSand: { value: tex.sand }, tRock: { value: tex.rock }, tCliff: { value: tex.cliff }, tConc: { value: tex.conc },
    tSandN: { value: tex.sandN }, tRockN: { value: tex.rockN },
    tGeo: { value: tex.geo }, tRelief: { value: tex.relief }, tMarks: { value: maps.marques }, uMarks: { value: maps.rect },
    tSite: { value: maps.site }, tGlow: { value: maps.glow }, uMapHalf: { value: MAP_HALF },
    uMask: { value: new THREE.Vector4(mask.x, mask.z, mask.r, mask.mode) },
    uCrater: { value: new THREE.Vector3(SITE.crater.x, SITE.crater.z, SITE.crater.R) },
  };
  if (NOEUDS) { SN.solNoeuds(m, U, atmo); fogify(m, atmo); return m; }
  fogify(m, atmo, sh => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWP=(modelMatrix*vec4(transformed,1.0)).xyz; vWN=normalize(mat3(modelMatrix)*objectNormal);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vWP; varying vec3 vWN;
      uniform sampler2D tSand,tRock,tCliff,tConc,tSandN,tRockN,tSite,tGlow,tGeo,tRelief,tMarks; uniform vec4 uMarks; uniform float uMapHalf,uNight,uStorm; uniform vec4 uMask; uniform vec3 uCrater;
      vec3 sat(vec3 c,float s){ float l=dot(c,vec3(0.299,0.587,0.114)); return mix(vec3(l),c,s); }
      float frostK; float rockK; vec4 siteK; vec4 glowK; vec4 rel; vec4 rel2; float duneK;`)
      .replace('void main() {', `void main() {
        { float dm=length(vWP.xz-uMask.xy); if(uMask.w>0.5){ if(dm<uMask.z) discard; } else if(uMask.w<-0.5){ if(dm>uMask.z) discard; } }`)
      .replace('#include <map_fragment>', `
        vec2 wp=vWP.xz;
        vec2 suv=wp/(2.0*uMapHalf)+0.5; float inMap=step(abs(suv.x-0.5),0.499)*step(abs(suv.y-0.5),0.499);
        vec4 sd=mix(vec4(0.0),texture2D(tSite,suv),inMap); glowK=texture2D(tGlow,suv)*inMap;
        float slope=1.0-vWN.y;
        float macro=texture2D(tRock,wp/1700.0).r; float macro2=texture2D(tSand,wp/530.0+0.3).g;
        vec3 sand=texture2D(tSand,wp/7.0).rgb*0.55+texture2D(tSand,wp/41.0).rgb*0.45;
        vec3 rock=texture2D(tRock,wp/11.0).rgb*0.6+texture2D(tRock,wp/67.0).rgb*0.4;
        vec3 cliff=texture2D(tCliff,vec2(wp.x+wp.y,vWP.y*1.4)/38.0).rgb;
        // routes et aires : bord net tiré de la distance signée, dentelé par le sable
        float pxm=length(fwidth(wp)); float aa=clamp(pxm*0.7,0.08,12.0); float dent=(min(texture2D(tRock,wp/5.3).g*8.0,1.2)-0.5)*1.8;
        float sdR=(sd.r-0.5)*40.0, sdP=(sd.g-0.5)*40.0;
        float roadK=smoothstep(-aa,aa,sdR+dent*0.8), padK=smoothstep(-aa,aa,sdP+dent*0.15);
        vec2 muv=(wp-uMarks.xy)*uMarks.zw; float inMk=step(abs(muv.x-0.5),0.5)*step(abs(muv.y-0.5),0.5);
        siteK=vec4(max(roadK,sd.a),padK,texture2D(tMarks,muv).r*inMk,0.0);
        // géologie : nappes de basalte, traînées de vent, poussière claire (deux échelles, la seconde tournée)
        vec2 wr=vec2(wp.x*0.857-wp.y*0.515,wp.x*0.515+wp.y*0.857);
        vec4 g1=texture2D(tGeo,wp/3600.0+0.13), g2=texture2D(tGeo,wr/830.0+0.4), g3=texture2D(tGeo,wr/12700.0+0.71);
        rel=texture2D(tRelief,wp/190.0); rel2=texture2D(tRelief,wr/1370.0);
        float rg=min(rock.g*8.0,1.0);   // roche ramenée vers 0..1 (médiane ≈ 0,45)
        float basK=smoothstep(0.44,0.72,g1.r*0.72+g2.r*0.28+(g3.r-0.5)*0.55), vent=g1.g*0.4+g2.g*0.6; duneK=smoothstep(0.50,0.74,g1.b*0.6+g2.b*0.4+(g3.b-0.5)*0.4)*(1.0-basK*0.8);
        vec3 ocre=sat(sand,1.22)*vec3(1.06,0.80,0.61);
        vec3 rust=sat(rock,1.15)*vec3(0.98,0.68,0.53);
        vec3 c=mix(ocre,rust,smoothstep(0.3,0.7,macro)*0.8);
        c*=0.70+0.55*macro2;
        c=mix(c,sat(rock,0.45)*vec3(0.66,0.56,0.51),basK*0.78);
        c=mix(c,sat(sand,0.95)*vec3(1.22,1.00,0.80),duneK*0.55);
        c*=0.80+0.40*vent;
        c*=0.78+0.44*rel.b;
        // grain de près
        c*=mix(1.0,0.62+0.85*texture2D(tSand,wp/1.7).g,smoothstep(0.06,0.012,pxm)*0.8);
        rockK=smoothstep(0.12,0.38,slope);
        c=mix(c,sat(cliff,0.4)*vec3(1.35,0.98,0.80),rockK);
        // cratère : éjecta sombres et métalliques
        float dc=length(wp-uCrater.xy)/uCrater.z;
        c=mix(c,c*vec3(0.62,0.58,0.6),smoothstep(1.6,0.9,dc)*0.65);
        // givre : versants nord et creux du cratère, jamais sur les routes
        float north=smoothstep(0.08,0.35,-vWN.z)*smoothstep(0.06,0.25,slope);
        float hollow=smoothstep(0.95,0.7,dc)*smoothstep(0.5,0.65,dc)*smoothstep(0.0,0.4,slope)*0.7;
        float fn=texture2D(tSand,wp/23.0+0.7).b;
        frostK=clamp((north+hollow)*smoothstep(0.25,0.6,fn+0.25*north),0.0,1.0)*(1.0-siteK.r)*(1.0-siteK.g);
        c=mix(c,vec3(0.80,0.82,0.86),frostK*0.85);
        // sol remué, pistes et routes compactées, aires bétonnées, marquages
        c=mix(c,c*vec3(0.78,0.74,0.72),glowK.g);
        vec3 poudre=sat(sand,1.05)*vec3(1.10,0.86,0.68);
        // routes compactées : ornières le long du bord, bourrelet de sable dehors, poussière soufflée dessus
        c=mix(c,poudre,smoothstep(-4.5,-0.8,sdR)*(1.0-roadK)*0.45);
        vec3 piste=vec3(0.135,0.108,0.092)*(0.7+0.9*sand.r); piste*=1.0-0.35*smoothstep(1.0,0.0,abs(sdR-2.4)); piste=mix(piste,poudre,smoothstep(0.45,0.85,g2.g*0.5+rg*0.5)*0.45);
        c=mix(c,piste,siteK.r*0.85);
        vec3 conc=sat(texture2D(tConc,wp/6.0).rgb,0.6)*vec3(1.22,1.04,0.88)*(0.85+0.9*macro2);
        conc=mix(conc,vec3(0.27,0.235,0.20),smoothstep(1.3,0.9,sdP)*smoothstep(0.2,0.5,sdP)*0.6);   // bordure
        conc=mix(conc,poudre*0.9,clamp(smoothstep(9.0,0.5,sdP)*0.45+smoothstep(0.5,0.85,g2.g*0.6+rel.b*0.4)*0.28,0.0,0.8)*smoothstep(0.15,0.6,rg));
        c=mix(c,conc,siteK.g*0.95);
        c=mix(c,vec3(0.72,0.68,0.60)*(0.75+0.6*sand.g),siteK.b*(0.55+0.4*rg));
        diffuseColor.rgb*=c;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=mix(0.97,0.7,frostK)-siteK.g*0.12;')
      .replace('#include <normal_fragment_maps>', `
        { vec2 wp2=vWP.xz;
          vec3 nS=texture2D(tSandN,wp2/7.0).xyz*2.0-1.0; vec3 nR=texture2D(tRockN,wp2/11.0).xyz*2.0-1.0;
          vec3 nm=mix(nS,nR,0.35+0.4*rockK); float k=(0.55-0.4*siteK.g)*(1.0-frostK*0.6);
          // relief fin (cratères, rides) et ondulations larges : pentes de sol_relief, gommées sous les routes et les aires
          vec2 r1=rel.xy*2.0-1.0, r2=rel2.xy*2.0-1.0; r2=vec2(r2.x*0.857+r2.y*0.515,-r2.x*0.515+r2.y*0.857);
          vec2 rr=(r1*(0.75+0.5*duneK)+r2*0.55)*(1.0-siteK.g)*(1.0-siteK.r*0.8);
          vec3 pn=normalize(vWN+vec3(nm.x,0.0,-nm.y)*k+vec3(rr.x,0.0,rr.y));
          normal=normalize((viewMatrix*vec4(pn,0.0)).xyz); }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance+=vec3(1.0,0.72,0.42)*glowK.r*glowK.r*uNight*0.55;
        totalEmissiveRadiance+=vec3(0.9,0.95,1.0)*siteK.b*uNight*0.05;`);
  });
  return m;
}

// ---------------------------------------------------------------- maillages du sol
export function buildTerrain(THREE, atmo, tex, maps, lowEnd) {
  const group = new THREE.Group(); group.name = 'sol';
  const MINE = { x: SITE.pit.x, z: SITE.pit.z, R: SITE.pit.R + 50 };
  // grille polaire : mailles presque carrées, fines au pied de la tour, kilométriques à l'horizon
  const NT = lowEnd ? 320 : 400, k = 2 * Math.PI / NT, RMAX = 150000;
  const radii = [0]; while (radii[radii.length - 1] < RMAX) { const r = radii[radii.length - 1]; radii.push(r + Math.max(lowEnd ? 4 : 3, r * k)); }
  const NR = radii.length, pos = new Float32Array(NR * (NT + 1) * 3);
  let o = 0;
  for (let i = 0; i < NR; i++) {
    const r = radii[i], det = r > 25000 ? 0 : r > 6000 ? 1 : 2;
    for (let j = 0; j <= NT; j++) { const a = j * k, x = Math.cos(a) * r, z = Math.sin(a) * r; pos[o++] = x; pos[o++] = heightAt(x, z, det); pos[o++] = z; }
  }
  const idx = new Uint32Array((NR - 1) * NT * 6); o = 0;
  for (let i = 0; i < NR - 1; i++) for (let j = 0; j < NT; j++) {
    const a = i * (NT + 1) + j, b = a + 1, c = a + NT + 1, d = c + 1;
    idx[o++] = a; idx[o++] = b; idx[o++] = c; idx[o++] = b; idx[o++] = d; idx[o++] = c;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeVertexNormals();
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), RMAX * 1.01);
  const main = new THREE.Mesh(g, terrainMaterial(THREE, atmo, tex, maps, { x: MINE.x, z: MINE.z, r: MINE.R - 40, mode: 1 }));
  main.receiveShadow = true; main.name = 'sol-principal'; group.add(main);
  // carreau fin de la mine (gradins de 15 m)
  const NM = lowEnd ? 180 : 270, S = MINE.R * 2 / NM, mp = new Float32Array((NM + 1) * (NM + 1) * 3); o = 0;
  for (let i = 0; i <= NM; i++) for (let j = 0; j <= NM; j++) { const x = MINE.x - MINE.R + j * S, z = MINE.z - MINE.R + i * S; mp[o++] = x; mp[o++] = heightAt(x, z, 2); mp[o++] = z; }
  const mi = new Uint32Array(NM * NM * 6); o = 0;
  for (let i = 0; i < NM; i++) for (let j = 0; j < NM; j++) { const a = i * (NM + 1) + j, b = a + 1, c = a + NM + 1, d = c + 1; mi[o++] = a; mi[o++] = c; mi[o++] = b; mi[o++] = b; mi[o++] = c; mi[o++] = d; }
  const gm = new THREE.BufferGeometry(); gm.setAttribute('position', new THREE.BufferAttribute(mp, 3)); gm.setIndex(new THREE.BufferAttribute(mi, 1)); gm.computeVertexNormals(); gm.computeBoundingSphere();
  const mine = new THREE.Mesh(gm, terrainMaterial(THREE, atmo, tex, maps, { x: MINE.x, z: MINE.z, r: MINE.R, mode: -1 }));
  mine.receiveShadow = true; mine.castShadow = true; mine.name = 'sol-mine'; group.add(mine);
  return { group, meshes: [main, mine], stats: { main: pos.length / 3, mine: mp.length / 3 } };
}

// ---------------------------------------------------------------- rochers
// altitude du maillage dessiné (mailles de 30 m à 2 km) : une roche posée sur heightAt y flotterait ou s'y enfoncerait
// (elle sert aussi au promeneur et à la caméra ; dans la fosse, le carreau fin suit heightAt)
export function solDessine(lowEnd) {
  const NT = lowEnd ? 320 : 400, k = 2 * Math.PI / NT, R = [0]; while (R[R.length - 1] < 14000) { const r = R[R.length - 1]; R.push(r + Math.max(lowEnd ? 4 : 3, r * k)); }
  return (x, z) => {
    const r = Math.hypot(x, z); if (r > 13500 || Math.hypot(x - SITE.pit.x, z - SITE.pit.z) < SITE.pit.R + 30) return heightAt(x, z);
    let i = 0, j = R.length - 1; while (j - i > 1) { const m = i + j >> 1; if (R[m] <= r) i = m; else j = m; }
    const det = q => q > 6000 ? 1 : 2, a = (Math.atan2(z, x) / k + NT) % NT, a0 = Math.floor(a), u = a - a0, v = Math.min(1, (r - R[i]) / (R[j] - R[i]));
    const H = (q, b) => heightAt(Math.cos(b * k) * q, Math.sin(b * k) * q, det(q)), hb = H(R[i], a0 + 1), hc = H(R[j], a0);
    return u + v <= 1 ? (1 - u - v) * H(R[i], a0) + u * hb + v * hc : (1 - v) * hb + (1 - u) * hc + (u + v - 1) * H(R[j], a0 + 1);
  };
}
// roches Blender (blender/colonie_sol.py → modeles/colonie/roches.glb) : bouquets autour d'un affleurement, éjecta du cratère
export const ROCHES = new URL('../modeles/colonie/roches.glb', import.meta.url).href;
export async function buildRocks(THREE, atmo, tex, lowEnd, avoid) {
  const [{ GLTFLoader }, { DRACOLoader }] = await Promise.all([import('three/addons/loaders/GLTFLoader.js'), import('three/addons/loaders/DRACOLoader.js')]);
  const draco = new DRACOLoader().setDecoderPath(new URL('libs/draco/gltf/', import.meta.resolve('three/addons/')).href);
  const g = await new GLTFLoader().setDRACOLoader(draco).loadAsync(ROCHES); draco.dispose();
  const r = mulberry32(911), sol = solDessine(lowEnd), C = SITE.crater, L = new Map(), obst = [], ENFONCE = nom => /petit|galets/.test(nom) ? 0.08 : nom === 'roc_dalle' ? 0.14 : 0.32, N = lowEnd ? 2600 : 7000; let n = 0;
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), Sv = new THREE.Vector3(), Pv = new THREE.Vector3();
  const poser = (x, z, s, nom) => {
    if (avoid(x, z, s)) return false; const y = sol(x, z), e = Math.max(0.6, s), gx = (sol(x + e, z) - sol(x - e, z)) / (2 * e), gz = (sol(x, z + e) - sol(x, z - e)) / (2 * e);
    E.set(gz + (r() - 0.5) * 0.16, r() * 6.283, -gx + (r() - 0.5) * 0.16, 'XZY'); Q.setFromEuler(E); E.set(0, r() * 6.283, 0);
    Sv.set(s * (0.85 + r() * 0.35), s * (0.75 + r() * 0.5), s * (0.85 + r() * 0.35)); Pv.set(x, y - s * ENFONCE(nom), z); if (s > 1.3 && nom !== 'roc_galets') obst.push({ ax: x, az: z, bx: x, bz: z, r: s * (nom === 'roc_eperon' ? 0.7 : 0.85) });
    if (!L.has(nom)) L.set(nom, []); L.get(nom).push(M.compose(Pv, Q, Sv).clone()); n++; return true;
  };
  const petit = s => s > 1.1 ? (r() < 0.5 ? 'roc_bloc_a' : 'roc_bloc_b') : r() < 0.6 ? 'roc_petit' : 'roc_galets';
  for (let t = 0; n < N && t < N * 3; t++) {
    let x, z, S; const q = r(), a = r() * 6.283;
    if (q < 0.42) { const d = C.R * (0.96 + Math.pow(r(), 1.7) * 1.5); x = C.x + Math.cos(a) * d; z = C.z + Math.sin(a) * d; S = 0.7 + Math.pow(r(), 3) * 5; }
    else if (q < 0.78) { const d = 260 + Math.pow(r(), 0.8) * 3600; x = Math.cos(a) * d - 400; z = Math.sin(a) * d + 300; S = 0.5 + Math.pow(r(), 4) * 5; }
    else { const d = 1500 + r() * 6500; x = Math.cos(a) * d; z = Math.sin(a) * d; S = 1 + Math.pow(r(), 2.6) * 5.5; }
    const k = r(), nom = S < 1.4 ? petit(S) : k < 0.3 ? 'roc_dalle' : k < 0.48 && S > 2.5 ? 'roc_eperon' : k < 0.75 ? 'roc_amas' : 'roc_bloc_a';
    if (!poser(x, z, S * (nom === 'roc_dalle' ? 1.5 : 1), nom)) continue;
    // éboulis : du plus gros, près, au plus petit, loin
    for (let i = 0, m = Math.floor(4 + r() * 12); i < m && n < N; i++) { const b = r() * 6.283, d = S * (1.4 + r() * r() * 7) + 0.8, s = Math.max(0.22, S * (0.1 + 0.35 * Math.pow(r(), 2)) * 1.6 / (1 + d / S * 0.25)); poser(x + Math.cos(b) * d, z + Math.sin(b) * d, s, petit(s)); }
  }
  const group = new THREE.Group(); group.name = 'rochers'; group.userData.obst = obst; let tris = 0;
  g.scene.traverse(o => { const ms = o.isMesh && (L.get(o.name) || L.get(o.parent?.name)); if (!ms) return;
    const geo = o.geometry, c = geo.attributes.color, V = new Float32Array(c.count * 3);
    for (let i = 0; i < c.count; i++) { const oc = 0.3 + 0.7 * c.getX(i), p = Math.min(1, c.getY(i)); for (let k = 0; k < 3; k++) V[i * 3 + k] = oc * (1 + p * [0.9, 0.62, 0.42][k]); }   // poussière sur les replats
    geo.setAttribute('color', new THREE.BufferAttribute(V, 3));
    // un matériau par maillage : en WebGPU, un matériau partagé partagerait aussi le tampon des instances
    const mat = fogify(new THREE.MeshStandardMaterial({ map: tex.pierre, normalMap: tex.pierreN, vertexColors: true, roughness: 0.95 }), atmo);
    if (NOEUDS) cleUnique(mat, 'roche'); else mat.userData.key = 'roche';
    const mesh = new THREE.InstancedMesh(geo, mat, ms.length); ms.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.castShadow = !/galets/.test(o.name); mesh.receiveShadow = true; mesh.name = 'rochers-' + o.name; mesh.computeBoundingSphere(); group.add(mesh); tris += geo.index.count / 3 * ms.length; });
  console.info('Colonie : roches', { posees: n, appels: group.children.length, tris: Math.round(tris) });
  return group;
}
