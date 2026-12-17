// ============================================================================
//  Ashar IV : sol (maillage polaire jusqu'à 150 km + carreau fin sur la mine),
//  carte du site (routes, aires, éclairages au sol), rochers instanciés.
// ============================================================================
import { heightAt, SITE, ROADS, FLATS, roadDist, mulberry32, noise2 } from './site.js';
import { fogify } from './ciel.js';
import { NOEUDS } from '../rendu.js';
const SN = NOEUDS ? await import('./surface-tsl.js') : null;   // WebGPU : shaders de la surface en TSL


export const MAP_HALF = 5200;   // la carte du site couvre ±5,2 km

// ---------------------------------------------------------------- carte du site (canvas)
// site : R route, G aire bétonnée, B marquages ; glow : R lumière au sol, G sol remué
export function buildSiteMaps(THREE, plan, ANISO, lowEnd) {
  const N = lowEnd ? 1536 : 2048, NG = 1024;
  const mk = n => { const c = document.createElement('canvas'); c.width = c.height = n; return c; };
  const px = (v, n) => (v + MAP_HALF) / (2 * MAP_HALF) * n;
  const ch = (n) => { const c = mk(n), g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#000'; g.fillRect(0, 0, n, n); return [c, g]; };
  // routes
  const [cR, gR] = ch(N), sc = N / (2 * MAP_HALF);
  gR.lineCap = 'round'; gR.lineJoin = 'round';
  for (const r of ROADS) { gR.strokeStyle = '#fff'; gR.lineWidth = r.w * sc; gR.beginPath(); r.pts.forEach((p, i) => i ? gR.lineTo(px(p[0], N), px(p[1], N)) : gR.moveTo(px(p[0], N), px(p[1], N))); gR.stroke(); }
  for (const t of plan.tracks) { gR.strokeStyle = `rgba(255,255,255,${t.a})`; gR.lineWidth = t.w * sc; gR.beginPath(); t.pts.forEach((p, i) => i ? gR.lineTo(px(p[0], N), px(p[1], N)) : gR.moveTo(px(p[0], N), px(p[1], N))); gR.stroke(); }
  // aires
  const [cP, gP] = ch(N);
  gP.fillStyle = '#fff'; gP.filter = 'blur(1.5px)';
  for (const a of plan.pads) {
    gP.save(); gP.translate(px(a.x, N), px(a.z, N)); gP.rotate(a.a || 0);
    if (a.r) { gP.beginPath(); gP.arc(0, 0, a.r * sc, 0, 6.283); gP.fill(); } else gP.fillRect(-a.w / 2 * sc, -a.d / 2 * sc, a.w * sc, a.d * sc);
    gP.restore();
  }
  // marquages (anneaux des aires de posé, axe de piste)
  const [cM, gM] = ch(N);
  gM.strokeStyle = '#fff'; gM.fillStyle = '#fff';
  for (const m of plan.marks) {
    gM.save(); gM.translate(px(m.x, N), px(m.z, N)); gM.rotate(m.a || 0); gM.lineWidth = (m.lw || 1.5) * sc;
    if (m.ring) { gM.beginPath(); gM.arc(0, 0, m.ring * sc, 0, 6.283); gM.stroke(); if (m.cross) { const s = m.ring * 0.45 * sc; gM.beginPath(); gM.moveTo(-s, 0); gM.lineTo(s, 0); gM.moveTo(0, -s); gM.lineTo(0, s); gM.stroke(); } }
    else if (m.dash) { gM.setLineDash([m.dash * sc, m.dash * sc]); gM.beginPath(); gM.moveTo(-m.len / 2 * sc, 0); gM.lineTo(m.len / 2 * sc, 0); gM.stroke(); }
    else gM.fillRect(-m.w / 2 * sc, -m.d / 2 * sc, m.w * sc, m.d * sc);
    gM.restore();
  }
  // lumières au sol + sol remué
  const [cL, gL] = ch(NG), scg = NG / (2 * MAP_HALF);
  gL.globalCompositeOperation = 'lighter';
  for (const l of plan.lights) {
    const x = px(l.x, NG), y = px(l.z, NG), r = Math.max(1.5, l.r * scg);
    const gr = gL.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(255,255,255,${l.i})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
    gL.fillStyle = gr; gL.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  const [cD, gD] = ch(NG);
  gD.filter = 'blur(6px)'; gD.fillStyle = 'rgba(255,255,255,0.55)';
  for (const d of plan.disturb) { gD.beginPath(); gD.ellipse(px(d.x, NG), px(d.z, NG), d.rx * scg, d.rz * scg, d.a || 0, 0, 6.283); gD.fill(); }
  gD.filter = 'none';
  // assemblage
  const pack = (n, a, b, c) => {
    const out = mk(n), go = out.getContext('2d'), id = go.createImageData(n, n);
    const da = a.getContext('2d').getImageData(0, 0, n, n).data, db = b.getContext('2d').getImageData(0, 0, n, n).data, dc = c ? c.getContext('2d').getImageData(0, 0, n, n).data : null;
    for (let i = 0; i < n * n * 4; i += 4) { id.data[i] = da[i]; id.data[i + 1] = db[i]; id.data[i + 2] = dc ? dc[i] : 0; id.data[i + 3] = 255; }
    go.putImageData(id, 0, 0); const t = new THREE.CanvasTexture(out); t.flipY = false; t.anisotropy = ANISO; t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t;
  };
  return { site: pack(N, cR, cP, cM), glow: pack(NG, cL, cD, null) };
}

// ---------------------------------------------------------------- matériau du sol
export function terrainMaterial(THREE, atmo, tex, maps, mask) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.96, metalness: 0 });
  m.userData.key = 'sol' + mask.mode;
  const U = {
    tSand: { value: tex.sand }, tRock: { value: tex.rock }, tCliff: { value: tex.cliff }, tConc: { value: tex.conc },
    tSandN: { value: tex.sandN }, tRockN: { value: tex.rockN },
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
      uniform sampler2D tSand,tRock,tCliff,tConc,tSandN,tRockN,tSite,tGlow; uniform float uMapHalf,uNight,uStorm; uniform vec4 uMask; uniform vec3 uCrater;
      vec3 sat(vec3 c,float s){ float l=dot(c,vec3(0.299,0.587,0.114)); return mix(vec3(l),c,s); }
      float frostK; float rockK; vec4 siteK; vec4 glowK;`)
      .replace('void main() {', `void main() {
        { float dm=length(vWP.xz-uMask.xy); if(uMask.w>0.5){ if(dm<uMask.z) discard; } else if(uMask.w<-0.5){ if(dm>uMask.z) discard; } }`)
      .replace('#include <map_fragment>', `
        vec2 wp=vWP.xz;
        vec2 suv=wp/(2.0*uMapHalf)+0.5; float inMap=step(abs(suv.x-0.5),0.499)*step(abs(suv.y-0.5),0.499);
        siteK=texture2D(tSite,suv)*inMap; glowK=texture2D(tGlow,suv)*inMap;
        float slope=1.0-vWN.y;
        float macro=texture2D(tRock,wp/1700.0).r; float macro2=texture2D(tSand,wp/530.0+0.3).g;
        vec3 sand=texture2D(tSand,wp/7.0).rgb*0.55+texture2D(tSand,wp/41.0).rgb*0.45;
        vec3 rock=texture2D(tRock,wp/11.0).rgb*0.6+texture2D(tRock,wp/67.0).rgb*0.4;
        vec3 cliff=texture2D(tCliff,vec2(wp.x+wp.y,vWP.y*1.4)/38.0).rgb;
        // régolithe ocre / rouille
        vec3 ocre=sat(sand,1.6)*vec3(1.30,0.86,0.58)*1.05;
        vec3 rust=sat(rock,1.4)*vec3(1.15,0.70,0.50);
        vec3 c=mix(ocre,rust,smoothstep(0.3,0.7,macro)*0.85);
        c*=0.62+0.75*macro2;
        // champs de gravier sombre et plaques claires de poussière fine
        float gv=texture2D(tRock,wp/240.0+0.37).g; float fine=texture2D(tSand,wp/90.0-0.21).r;
        c=mix(c,sat(rock,1.1)*vec3(0.62,0.42,0.32),smoothstep(0.45,0.7,gv)*0.7);
        c=mix(c,ocre*1.35,smoothstep(0.55,0.8,fine)*0.45);
        rockK=smoothstep(0.12,0.38,slope);
        c=mix(c,sat(cliff,1.2)*vec3(1.0,0.74,0.56),rockK);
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
        c=mix(c,vec3(0.11,0.075,0.055)*(0.7+0.9*sand.r),siteK.r*0.8);
        vec3 conc=texture2D(tConc,wp/6.0).rgb*vec3(0.95,0.68,0.5)*0.85;
        c=mix(c,conc,siteK.g*0.85);
        c=mix(c,vec3(0.7,0.62,0.48),siteK.b*0.85);
        diffuseColor.rgb*=c;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=mix(0.97,0.7,frostK)-siteK.g*0.12;')
      .replace('#include <normal_fragment_maps>', `
        { vec2 wp2=vWP.xz;
          vec3 nS=texture2D(tSandN,wp2/7.0).xyz*2.0-1.0; vec3 nR=texture2D(tRockN,wp2/11.0).xyz*2.0-1.0;
          vec3 nm=mix(nS,nR,0.35+0.4*rockK); float k=(0.55-0.4*siteK.g)*(1.0-frostK*0.6);
          vec3 pn=normalize(vWN+vec3(nm.x,0.0,-nm.y)*k);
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
export function buildRocks(THREE, atmo, tex, lowEnd, avoid) {
  const r = mulberry32(911);
  const mkGeo = det => { const geo = new THREE.IcosahedronGeometry(1, det); const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); const n = 1 + 0.28 * noise2(x * 1.7 + 3, z * 1.7 + y) + 0.12 * noise2(y * 4, x * 4); p.setXYZ(i, x * n, y * n * 0.62, z * n); }
    geo.computeVertexNormals(); return geo; };
  const mat = fogify(new THREE.MeshStandardMaterial({ map: tex.rockC, normalMap: tex.rockN, normalScale: new THREE.Vector2(0.8, 0.8), color: new THREE.Color(0.95, 0.66, 0.5), roughness: 0.95 }), atmo);
  mat.userData.key = 'roche';
  const N = lowEnd ? 2200 : 5200, list = [];
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), Sv = new THREE.Vector3(), Pv = new THREE.Vector3();
  const C = SITE.crater; let tries = 0;
  while (list.length < N && tries < N * 8) {
    tries++;
    let x, z, s;
    const t = r();
    if (t < 0.45) { const a = r() * 6.283, d = C.R * (0.95 + Math.pow(r(), 1.6) * 1.6); x = C.x + Math.cos(a) * d; z = C.z + Math.sin(a) * d; s = 0.3 + Math.pow(r(), 4) * 7; }
    else if (t < 0.8) { const a = r() * 6.283, d = 250 + Math.pow(r(), 0.8) * 4200; x = Math.cos(a) * d - 400; z = Math.sin(a) * d + 300; s = 0.2 + Math.pow(r(), 5) * 3.5; }
    else { const a = r() * 6.283, d = 1500 + r() * 7000; x = Math.cos(a) * d; z = Math.sin(a) * d; s = 0.5 + Math.pow(r(), 3) * 5; }
    if (avoid(x, z, s)) continue;
    const y = heightAt(x, z);
    E.set(r() * 0.5, r() * 6.283, r() * 0.5); Q.setFromEuler(E);
    Sv.set(s * (0.8 + r() * 0.6), s * (0.7 + r() * 0.6), s * (0.8 + r() * 0.6)); Pv.set(x, y + s * 0.12, z);
    list.push([M.compose(Pv, Q, Sv).clone(), s]);
  }
  // gros blocs détaillés, petits cailloux simplifiés
  const group = new THREE.Group(); group.name = 'rochers';
  for (const [det, test] of [[1, s => s >= 1.6], [0, s => s < 1.6]]) {
    const sel = list.filter(e => test(e[1])); if (!sel.length) continue;
    const mesh = new THREE.InstancedMesh(mkGeo(det), mat, sel.length);
    sel.forEach((e, i) => mesh.setMatrixAt(i, e[0]));
    mesh.castShadow = det === 1; mesh.receiveShadow = true; mesh.name = 'rochers-' + det; mesh.computeBoundingSphere(); group.add(mesh);
  }
  return group;
}
