// ============================================================================
//  Ashar IV : pied de l'ascenseur spatial (spécification commune avec la station)
//   · câble : 4 rubans plats de 5 m de large disposés en carré de 20 m (au milieu de chaque côté),
//     reliés tous les 50 m par des entretoises, avec rails de guidage et conduites d'énergie ;
//   · grimpeur de fret : 140 m, 4 groupes de roues motrices (un par ruban), râtelier de 12 conteneurs
//     de 12 m rouille et gris, coque gris-blanc à bandes orange et marquages noirs, feux rouge et vert,
//     flash blanc au sommet ;
//   · grimpeur passagers : 40 m, anneau de cabine vitré (c'est lui qui amène le visiteur) ;
//   · plateforme d'ancrage, structure de tension (portique de 330 m), baies de chargement nord et est
//     alimentées par les convoyeurs de la mine, quai des passagers au sud. Les grimpeurs passent du câble
//     aux baies sur des chariots de transfert, se chargent, reviennent sur l'axe et repartent chargés.
//  Repère : origine au pied de la tour, y au zénith, +x est, +z sud.
// ============================================================================
import { Batch } from './materiaux.js';
import { fogify } from './ciel.js';
import { NOEUDS } from '../rendu.js';
const SN = NOEUDS ? await import('./surface-tsl.js') : null;   // WebGPU : shaders de la surface en TSL

import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mulberry32 } from './site.js';

export const ANCH = { deck: 30, plat: 155, col: 48, colTop: 330, strut: 50, rib: 10, ribW: 5, gap: 190 };
// rubans : centre (x, z) et sens du plat ('x' : le ruban s'étend selon x)
export const RIBBONS = [[ANCH.rib, 0, 'z'], [-ANCH.rib, 0, 'z'], [0, ANCH.rib, 'x'], [0, -ANCH.rib, 'x']];
export const BAYS = [{ id: 'nord', x: 0, z: -275 }, { id: 'est', x: 275, z: 0 }];
export const PAX_BAY = { x: 0, z: 275 };
export const FREIGHT_H = 140, PAX_H = 40, PAX_FLOOR = 8, PAX_R = 23;
// grimpeur passagers détaillé (modeles/grimpeur-passagers.json, le même que côté station) : plancher du pont supérieur
export const PAX_FLOOR_M = 20.8;

const TILES = { beton: 6, betonmur: 10, blanc: 5, gris: 4, tole: 4, orange: 4, jaune: 4, sombre: 3, radiateur: 3, bandes: 3, fenetres: 16, fenetresB: 16, panneaux: 8, dalles: 5, ruban: 6 };

export function buildAnchor(THREE, M, own, lowEnd, plan, H, atmo = null) {
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
  const D = ANCH.deck, rnd = mulberry32(5150);
  const group = new THREE.Group(); group.name = 'ancrage';
  const G = { box: new THREE.BoxGeometry(1, 1, 1), c8: new THREE.CylinderGeometry(1, 1, 1, 8), c16: new THREE.CylinderGeometry(1, 1, 1, 16), c32: new THREE.CylinderGeometry(1, 1, 1, 32),
    o32: new THREE.CylinderGeometry(1, 1, 1, 48, 1, true), sph: new THREE.SphereGeometry(1, 12, 8), cone: new THREE.ConeGeometry(1, 1, 16) };
  Object.values(G).forEach(g => own.geo.add(g));
  const up = V3(0, 1, 0), q = new THREE.Quaternion(), m4 = new THREE.Matrix4();
  const strut = (b, k, a, c, r, geo = G.c8) => { const d = c.clone().sub(a), L = d.length(); q.setFromUnitVectors(up, d.normalize()); m4.compose(a.clone().add(c).multiplyScalar(0.5), q, V3(r, L, r)); b.addM(k, geo, m4); };
  const box = (b, k, x, y, z, w, h, d, ry = 0) => b.add(k, G.box, x, y, z, ry, 0, 0, w, h, d);
  const cyl = (b, k, x, y, z, r, h, g = G.c16, ry = 0, rx = 0, rz = 0) => b.add(k, g, x, y, z, ry, rx, rz, r, h, r);
  const lamp = (b, k, x, y, z, s = 0.6) => b.add(k, G.sph, x, y, z, 0, 0, 0, s, s, s);
  const circle = (x, z, r) => plan.obst.push({ ax: x, az: z, bx: x, bz: z, r });
  const light = (x, z, r, i) => plan.lights.push({ x, z, r, i });

  // ================================================================ plateforme d'ancrage et structure de tension
  {
    const b = new Batch(THREE, M, own), R = ANCH.plat;
    b.add('betonmur', G.c8, 0, D / 2 - 8, 0, Math.PI / 8, 0, 0, R, D + 16, R);
    b.add('beton', G.c8, 0, D + 0.5, 0, Math.PI / 8, 0, 0, R - 2, 1, R - 2);
    // contreforts et parapet
    const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.lineTo(34, 0); sh.lineTo(0, D + 4); sh.lineTo(0, 0);
    const wedge = new THREE.ExtrudeGeometry(sh, { depth: 14, bevelEnabled: false }); wedge.translate(0, 0, -7); own.geo.add(wedge);
    for (let k = 0; k < 16; k++) { const a = k * Math.PI / 8 + Math.PI / 16; b.add('betonmur', wedge, Math.cos(a) * (R * 0.93), -4, Math.sin(a) * (R * 0.93), -a); }
    for (let k = 0; k < 8; k++) { const a0 = k * Math.PI / 4, a1 = a0 + Math.PI / 4, r = R - 1.5, p0 = V3(Math.cos(a0) * r, D + 1.6, Math.sin(a0) * r), p1 = V3(Math.cos(a1) * r, D + 1.6, Math.sin(a1) * r);
      p0.applyAxisAngle(up, Math.PI / 8); p1.applyAxisAngle(up, Math.PI / 8); strut(b, 'gris', p0, p1, 0.25, G.box); }
    // rampes d'accès (vers la ville au sud-ouest et vers la route de la mine au nord-est)
    for (const a of [Math.PI * 0.75, -Math.PI * 0.25]) {
      const L = 190, c = Math.cos(a), s = Math.sin(a), x = c * (R + L / 2 - 20), z = s * (R + L / 2 - 20), g0 = H(c * (R + L - 20), s * (R + L - 20));
      const slope = Math.atan2(D - g0, L); b.add('beton', G.box, x, (D + g0) / 2 - 2, z, -a + Math.PI / 2, slope, 0, 22, 4, L / Math.cos(slope));
      for (const o of [-11, 11]) b.add('gris', G.box, x - s * o, (D + g0) / 2 - 0.6, z + c * o, -a + Math.PI / 2, slope, 0, 0.3, 1.4, L / Math.cos(slope));
    }
    // fosse d'ancrage : les 4 rubans plongent dans leurs tendeurs (tambours sous capots)
    b.add('sombre', G.box, 0, D + 0.6, 0, 0, 0, 0, 34, 1.2, 34);
    for (const [x, z, o] of RIBBONS) {
      const rx = o === 'z' ? 0 : Math.PI / 2;
      b.add('gris', G.c32, x * 1.9, D + 5, z * 1.9, rx, 0, Math.PI / 2, 4.6, 8, 4.6);
      box(b, 'blanc', x * 1.9, D + 3, z * 1.9, o === 'z' ? 12 : 9, 6, o === 'z' ? 9 : 12);
      box(b, 'bandes', x * 1.9, D + 6.2, z * 1.9, o === 'z' ? 12.2 : 9.2, 0.6, o === 'z' ? 9.2 : 12.2);
      box(b, 'sombre', x * 1.45, D + 3, z * 1.45, o === 'z' ? 3 : 6, 6, o === 'z' ? 6 : 3);
    }
    // structure de tension : 4 colonnes (béton puis acier), portiques ouverts de 190 m côté baies, collier au sommet
    const C = ANCH.col, T = ANCH.colTop;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const x = sx * C, z = sz * C;
      box(b, 'betonmur', x, D + 60, z, 12, 120, 12); box(b, 'beton', x, D + 2, z, 18, 4, 18);
      box(b, 'gris', x, (D + 120 + T) / 2, z, 6.5, T - D - 120, 6.5);
      for (const y of [D + 120, ANCH.gap, 240, 290]) box(b, 'orange', x, y, z, 7.2, 1.4, 7.2);
      for (let y = D + 40; y < T; y += 60) lamp(b, 'rouge', x + sx * 4, y, z + sz * 4, 0.9);
      // haubans vers les massifs d'ancrage
      const foot = V3(sx * 128, D + 2, sz * 128); strut(b, 'cable', V3(x, T - 10, z), foot, 0.35);
      strut(b, 'cable', V3(x, ANCH.gap, z), foot, 0.3); box(b, 'beton', foot.x, D + 3, foot.z, 12, 6, 12);
    }
    // ceintures et croix de Saint-André au-dessus du gabarit des grimpeurs (190 m) ; côté ouest, sur toute la hauteur
    const corners = [[-C, -C], [C, -C], [C, C], [-C, C]];
    for (const y of [ANCH.gap, 240, 290, T]) for (let i = 0; i < 4; i++) { const a = corners[i], c = corners[(i + 1) % 4]; strut(b, 'gris', V3(a[0], y, a[1]), V3(c[0], y, c[1]), 1.6, G.box); }
    for (let i = 0; i < 4; i++) { const a = corners[i], c = corners[(i + 1) % 4], west = a[0] < 0 && c[0] < 0;
      const levels = west ? [D + 10, 110, ANCH.gap, 240, 290, T] : [ANCH.gap, 240, 290, T];
      for (let l = 0; l < levels.length - 1; l++) { strut(b, 'gris', V3(a[0], levels[l], a[1]), V3(c[0], levels[l + 1], c[1]), 0.9); strut(b, 'gris', V3(c[0], levels[l], c[1]), V3(a[0], levels[l + 1], a[1]), 0.9); } }
    // collier de guidage du faisceau et passerelles
    for (const y of [T - 2, ANCH.gap - 2]) {
      box(b, 'sombre', 0, y, 22, 44, 4, 4); box(b, 'sombre', 0, y, -22, 44, 4, 4); box(b, 'sombre', 22, y, 0, 4, 4, 44); box(b, 'sombre', -22, y, 0, 4, 4, 44);
      for (const [x, z] of [[C, 0], [-C, 0], [0, C], [0, -C]]) strut(b, 'gris', V3(x * 0.47, y, z * 0.47), V3(x, y, z), 1.2, G.box);
    }
    box(b, 'blanc', 0, T + 6, 0, 2 * C + 10, 8, 2 * C + 10); box(b, 'orange', 0, T + 10.5, 0, 2 * C + 10.4, 1, 2 * C + 10.4);
    for (const [x, z] of corners) { lamp(b, 'rouge', x * 1.1, T + 12, z * 1.1, 1.4); cyl(b, 'gris', x * 1.1, T + 16, z * 1.1, 0.4, 8, G.c8); }
    // mâts d'éclairage sur le pourtour
    for (let k = 0; k < 12; k++) { const a = k / 12 * 6.283 + 0.13, x = Math.cos(a) * (R - 8), z = Math.sin(a) * (R - 8);
      cyl(b, 'gris', x, D + 14, z, 0.5, 28, G.c8); box(b, 'lampe', x, D + 28.4, z, 3, 0.8, 1.6, -a); light(x, z, 60, 0.7); }
    group.add(b.build('plateforme', TILES));
    circle(0, 0, R + 4); light(0, 0, 260, 0.9);
    plan.pads.push({ x: 0, z: 0, r: R + 40 }); plan.disturb.push({ x: 0, z: 0, rx: 520, rz: 480 });
  }

  // ================================================================ faisceaux de nuit sur la structure de tension
  const beamMat = NOEUDS ? SN.faisceauMat(0) : new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uI: { value: 0 } },
    vertexShader: `varying float vH; varying vec3 vN, vV; void main(){ vH=uv.y; vec4 w=modelMatrix*vec4(position,1.0); vN=normalize(mat3(modelMatrix)*normal); vV=normalize(cameraPosition-w.xyz); gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `uniform float uI; varying float vH; varying vec3 vN, vV; void main(){ float e=pow(abs(dot(vN,vV)),1.5); float a=(1.0-vH)*(1.0-vH)*e*uI; gl_FragColor=vec4(vec3(1.0,0.86,0.66)*a,1.0); }` });
  own.mat.add(beamMat);
  { const cg = new THREE.CylinderGeometry(9, 1.2, 230, 24, 1, true); cg.translate(0, 115, 0); own.geo.add(cg);
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const m = new THREE.Mesh(cg, beamMat); m.position.set(sx * (ANCH.col + 16), D + 1, sz * (ANCH.col + 16)); m.rotation.set(sz * 0.07, 0, -sx * 0.07); m.userData.noAO = true; m.renderOrder = 2; group.add(m); } }

  // ================================================================ viaducs de transfert, baies de chargement, quai des passagers
  const crane = [];
  {
    const b = new Batch(THREE, M, own);
    const viaduct = (tx, tz) => { // de la plateforme à la baie, au niveau du pont
      const a = Math.atan2(tx, tz), L = Math.hypot(tx, tz) - ANCH.plat - 30, cx = tx * (ANCH.plat + L / 2 - 4) / Math.hypot(tx, tz), cz = tz * (ANCH.plat + L / 2 - 4) / Math.hypot(tx, tz);
      b.add('beton', G.box, cx, D - 1.5, cz, a, 0, 0, 40, 3, L + 10); plan.obst.push({ ax: tx * ANCH.plat / Math.hypot(tx, tz), az: tz * ANCH.plat / Math.hypot(tx, tz), bx: tx, bz: tz, r: 24 });
      for (const o of [-9, 9]) b.add('sombre', G.box, cx + Math.cos(a) * o, D + 0.3, cz - Math.sin(a) * o, a, 0, 0, 1.2, 0.6, L + 10);
      for (let k = -1; k <= 1; k += 2) for (let s = 0.15; s < 1; s += 0.35) { const px = tx * (ANCH.plat + L * s) / Math.hypot(tx, tz) + Math.cos(a) * k * 14, pz = tz * (ANCH.plat + L * s) / Math.hypot(tx, tz) - Math.sin(a) * k * 14, g = H(px, pz);
        b.add('betonmur', G.box, px, (D - 3 + g) / 2 - 1, pz, a, 0, 0, 6, D - g + 2, 6); }
    };
    // baies de fret : plateau, cadre de guidage, tour de chargement, silo, trémie
    for (const bay of BAYS) {
      const { x, z } = bay, out = V3(x, 0, z).normalize(), side = V3(-out.z, 0, out.x), g = H(x, z);
      viaduct(x, z);
      b.add('betonmur', G.box, x, (D + g) / 2 - 4, z, 0, 0, 0, 70, D - g + 8, 70); box(b, 'beton', x, D + 0.4, z, 68, 0.8, 68);
      for (const o of [-9, 9]) b.add('sombre', G.box, x + side.x * o, D + 0.9, z + side.z * o, Math.atan2(out.x, out.z), 0, 0, 1.2, 0.6, 66);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const px = x + sx * 27, pz = z + sz * 27; box(b, 'gris', px, D + 80, pz, 3.2, 160, 3.2); lamp(b, 'rouge', px, D + 162, pz, 0.8); }
      for (const y of [D + 60, D + 120, D + 158]) for (const [ax, az, cx2, cz2] of [[-27, -27, 27, -27], [27, -27, 27, 27], [27, 27, -27, 27], [-27, 27, -27, -27]]) strut(b, 'gris', V3(x + ax, y, z + az), V3(x + cx2, y, z + cz2), 1.0, G.box);
      // tour de chargement (côté extérieur) avec ascenseur à conteneurs
      const tx = x + out.x * 52, tz = z + out.z * 52;
      for (const s of [-1, 1]) for (const s2 of [-1, 1]) box(b, 'jaune', tx + side.x * s * 5 + out.x * s2 * 5, D + 80, tz + side.z * s * 5 + out.z * s2 * 5, 1.4, 160, 1.4);
      for (let y = D + 10; y < D + 160; y += 20) for (const s of [-1, 1]) strut(b, 'jaune', V3(tx + side.x * s * 5 - out.x * 5, y, tz + side.z * s * 5 - out.z * 5), V3(tx + side.x * s * 5 + out.x * 5, y + 20, tz + side.z * s * 5 + out.z * 5), 0.35);
      box(b, 'blanc', tx, D + 164, tz, 14, 8, 14); lamp(b, 'rouge', tx, D + 169, tz, 1);
      b.add('jaune', G.box, (x + tx) / 2, D + 158, (z + tz) / 2, Math.atan2(out.x, out.z), 0, 0, 4, 3, 50);
      // silos et trémie d'ensachage au pied de la tour
      for (let k = -1; k <= 1; k++) { const sx2 = tx + out.x * 28 + side.x * k * 22, sz2 = tz + out.z * 28 + side.z * k * 22, sg = H(sx2, sz2);
        cyl(b, k ? 'blanc' : 'gris', sx2, sg + 22, sz2, 9.5, 44, G.c32); b.add('gris', G.cone, sx2, sg + 48, sz2, 0, 0, 0, 9.5, 8, 9.5); box(b, 'orange', sx2, sg + 2.5, sz2, 6, 5, 6); circle(sx2, sz2, 11); }
      b.add('orange', G.cone, tx + side.x * 14, D + 22, tz + side.z * 14, 0, Math.PI, 0, 7, 12, 7);
      crane.push({ x, z, tx, tz, out, side });
      circle(x, z, 40); circle(tx, tz, 9); light(x, z, 120, 0.9); light(tx, tz, 60, 0.7);
      plan.pads.push({ x: (x + tx) / 2, z: (z + tz) / 2, w: 150, d: 150 });
    }
    // quai des passagers : plateau, hall vitré, passerelles
    { const { x, z } = PAX_BAY, g = H(x, z); viaduct(x, z);
      b.add('betonmur', G.box, x, (D + g) / 2 - 4, z, 0, 0, 0, 70, D - g + 8, 70); box(b, 'dalles', x, D + 0.4, z, 68, 0.8, 68);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(b, 'gris', x + sx * 27, D + 26, z + sz * 27, 2.4, 52, 2.4);
      const hz = z + 58, hg = H(x, hz);
      b.add('panneaux', G.box, x, D - 4, hz, 0, 0, 0, 120, 20, 34); box(b, 'regolithe', x, D + 7, hz, 124, 2, 38);
      for (let k = -5; k <= 5; k++) { box(b, 'puits', x + k * 10, D + 8.3, hz, 3, 0.6, 3); box(b, 'lampe', x + k * 10, D + 2.5, hz + 17.2, 2.4, 0.3, 0.3); }
      box(b, 'betonmur', x, (D - 14 + hg) / 2, hz, 120, D - 14 - hg + 2, 34);
      for (const o of [-14, 14]) { box(b, 'blanc', x + o, D + 10, z + 26, 4, 4, 14); box(b, 'blanc', x + o, D + 10, z + 22, 4.2, 3, 4); box(b, 'lampe', x + o, D + 12.2, z + 22, 3, 0.25, 4.2); }
      light(x, z, 110, 0.8); light(x, hz, 90, 0.9); circle(x, z, 40); circle(x, hz, 62); plan.pads.push({ x, z: z + 30, w: 150, d: 120 }); }
    group.add(b.build('baies', TILES));
  }

  // ================================================================ câble : 4 rubans, rails, conduites ; entretoises tous les 50 m
  const cable = (() => {
    const parts = [];
    for (const [x, z, o] of RIBBONS) {
      const w = o === 'x' ? ANCH.ribW : 0.35, d = o === 'x' ? 0.35 : ANCH.ribW;
      const g = new THREE.BoxGeometry(w, 1, d); g.translate(x, 0.5, z); parts.push({ g, k: 'ruban' });
      // rails de guidage sur les deux chants du ruban
      for (const e of [-1, 1]) { const r = new THREE.BoxGeometry(0.5, 1, 0.5); r.translate(o === 'x' ? x + e * (ANCH.ribW / 2 + 0.4) : x, 0.5, o === 'x' ? z : z + e * (ANCH.ribW / 2 + 0.4)); parts.push({ g: r, k: 'gris' }); }
    }
    // conduites d'énergie (deux paires, aux coins du carré)
    for (const [x, z] of [[7.5, 7.5], [-7.5, -7.5], [7.5, -7.5], [-7.5, 7.5]]) { const p = new THREE.CylinderGeometry(0.55, 0.55, 1, 8); p.translate(x, 0.5, z); parts.push({ g: p, k: 'orange' }); }
    const g2 = {}; for (const { g, k } of parts) (g2[k] ||= []).push(g);
    const grp = new THREE.Group(); grp.name = 'câble';
    for (const k in g2) { const geo = mergeSimple(THREE, g2[k]); g2[k].forEach(x => x.dispose()); own.geo.add(geo); const m = new THREE.Mesh(geo, M[k]); m.frustumCulled = false; m.castShadow = k === 'ruban'; grp.add(m); }
    grp.position.y = D; return grp;
  })();
  group.add(cable);
  // entretoise : cadre en losange qui relie les 4 rubans, avec pinces
  const strutGeo = (() => {
    const l = [];
    for (let i = 0; i < 4; i++) { const a = RIBBONS[i], c = RIBBONS[[2, 3, 1, 0][i]];
      const dx = c[0] - a[0], dz = c[1] - a[1], L = Math.hypot(dx, dz); const g = new THREE.BoxGeometry(0.7, 0.9, L); g.rotateY(Math.atan2(dx, dz)); g.translate((a[0] + c[0]) / 2, 0, (a[1] + c[1]) / 2); l.push(g); }
    for (const [x, z, o] of RIBBONS) { const g = new THREE.BoxGeometry(o === 'x' ? ANCH.ribW + 2 : 1.4, 1.6, o === 'x' ? 1.4 : ANCH.ribW + 2); g.translate(x, 0, z); l.push(g); }
    const g = mergeSimple(THREE, l); l.forEach(x => x.dispose()); own.geo.add(g); return g;
  })();
  const NST = 130, struts = new THREE.InstancedMesh(strutGeo, M.sombre, NST); struts.frustumCulled = false; struts.castShadow = true; struts.name = 'entretoises'; group.add(struts);
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = V3(1, 1, 1), _p = V3();

  // ================================================================ grimpeurs
  const flashMat = M.flash;
  function freightModel() {
    const b = new Batch(THREE, M, own);
    box(b, 'sombre', 0, 4, 0, 28, 8, 28); box(b, 'bandes', 0, 9, 0, 28.4, 2, 28.4);
    for (let k = 0; k < 3; k++) { const y0 = 12 + k * 16;
      box(b, 'blanc', 0, y0 + 8, 0, 23, 16, 23);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(b, 'gris', sx * 14, y0 + 8, sz * 14, 1.4, 16, 1.4);
      box(b, 'gris', 0, y0 + 0.5, 0, 30, 1, 30); }
    box(b, 'gris', 0, 60.5, 0, 30, 1, 30);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(b, 'gris', sx * 13, 68, sz * 13, 1.8, 16, 1.8);
    for (const [ax, az, cx, cz] of [[-13, -13, 13, -13], [13, -13, 13, 13], [13, 13, -13, 13], [-13, 13, -13, -13]]) { strut(b, 'gris', V3(ax, 61, az), V3(cx, 76, cz), 0.5); strut(b, 'gris', V3(cx, 61, cz), V3(ax, 76, az), 0.5); }
    box(b, 'blanc', 0, 88, 0, 26, 24, 26); box(b, 'orange', 0, 77.5, 0, 26.3, 2.2, 26.3); box(b, 'orange', 0, 98.5, 0, 26.3, 2.2, 26.3);
    for (const s of [-1, 1]) { box(b, 'radiateur', s * 13.4, 88, 0, 0.6, 16, 18); box(b, 'sombre', 0, 92, s * 13.2, 10, 3, 0.3); box(b, 'sombre', 0, 84, s * 13.2, 4, 6, 0.3); }
    // groupes de roues motrices, un par ruban
    for (const [x, z, o] of RIBBONS) {
      for (const e of [-1, 1]) for (const y of [103, 108]) { if (o === 'z') b.add('sombre', G.c16, x + e * 2.2, y, z, 0, Math.PI / 2, 0, 1.9, 6.4, 1.9); else b.add('sombre', G.c16, x, y, z + e * 2.2, 0, 0, Math.PI / 2, 1.9, 6.4, 1.9); }
      box(b, 'jaune', x * 1.35, 105.5, z * 1.35, o === 'z' ? 2 : 8, 9, o === 'z' ? 8 : 2);
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(b, 'gris', sx * 13.5, 106, sz * 13.5, 2, 12, 2);
    box(b, 'blanc', 0, 123, 0, 28, 22, 28); box(b, 'orange', 0, 116, 0, 28.3, 2.4, 28.3); box(b, 'orange', 0, 131, 0, 28.3, 1.2, 28.3);
    for (const s of [-1, 1]) { box(b, 'sombre', s * 14.15, 124, 4, 0.3, 5, 9); box(b, 'sombre', 4, 124, s * 14.15, 9, 5, 0.3); box(b, 'sombre', s * 14.15, 124, -7, 0.3, 5, 2); }
    b.add('blanc', G.cone, 0, 136, 0, Math.PI / 4, 0, 0, 19, 6, 19);
    cyl(b, 'gris', 0, 138, 0, 0.35, 4, G.c8);
    lamp(b, 'rouge', -14.6, 125, -14.6, 0.9); lamp(b, 'vert', 14.6, 125, -14.6, 0.9); lamp(b, 'rouge', -14.6, 70, 14.6, 0.7); lamp(b, 'vert', 14.6, 70, 14.6, 0.7);
    lamp(b, 'flash', 0, 140, 0, 1.0);
    for (const sx of [-1, 1]) box(b, 'lampe', sx * 14.4, 8, 0, 0.4, 0.8, 3);
    return b.build('grimpeur-fret', TILES);
  }
  function paxModel() {
    const b = new Batch(THREE, M, own);
    box(b, 'sombre', 0, 3, 0, 24, 6, 24); cyl(b, 'dalles', 0, 7, 0, 17.5, 2, G.c32); cyl(b, 'blanc', 0, 6.4, 0, PAX_R + 0.5, 1.2, G.o32); cyl(b, 'sombre', 0, 7.9, 0, PAX_R + 0.4, 0.25, G.o32);
    for (let k = 0; k < 12; k++) { const a = k / 12 * 6.283; b.add('gris', G.box, Math.cos(a) * 20.5, 7.7, Math.sin(a) * 20.5, -a, 0, 0, 5.5, 0.2, 0.15); }
    cyl(b, 'blanc', 0, 12, 0, 14, 8, G.c32); cyl(b, 'lampe', 0, 15.6, 0, 14.1, 0.25, G.o32);
    cyl(b, 'blanc', 0, 16.5, 0, PAX_R + 0.5, 1, G.c32); cyl(b, 'sombre', 0, 8.2, 0, PAX_R + 0.1, 0.4, G.o32);
    for (let k = 0; k < 20; k++) { const a = (k + 0.5) / 20 * 6.283; b.add('gris', G.box, Math.cos(a) * PAX_R, 12, Math.sin(a) * PAX_R, -a, 0, 0, 0.3, 8, 0.09); }
    for (let k = 0; k < 18; k++) { const a = k / 18 * 6.283; b.add('orange', G.box, Math.cos(a) * 16.2, 8.6, Math.sin(a) * 16.2, -a, 0, 0, 1.0, 1.0, 2.2); b.add('orange', G.box, Math.cos(a) * 15.6, 9.6, Math.sin(a) * 15.6, -a, 0, 0, 0.2, 1.4, 2.2); }
    const cone = new THREE.CylinderGeometry(12, PAX_R + 0.5, 14, 32); own.geo.add(cone); b.add('blanc', cone, 0, 24, 0);
    cyl(b, 'orange', 0, 19, 0, PAX_R - 1.5, 1.2, G.o32);
    box(b, 'sombre', 0, 35, 0, 22, 10, 22); box(b, 'bandes', 0, 30.4, 0, 22.4, 1, 22.4);
    for (const [x, z] of RIBBONS) box(b, 'jaune', x * 1.25, 35, z * 1.25, 5, 8, 5);
    lamp(b, 'rouge', -PAX_R - 0.4, 12, 0, 0.6); lamp(b, 'vert', PAX_R + 0.4, 12, 0, 0.6); lamp(b, 'flash', 0, 40.6, 0, 0.8);
    const g = b.build('grimpeur-passagers', TILES);
    // vitrage de l'anneau (transparent, à part)
    const glass = new THREE.MeshStandardMaterial({ color: 0x8fa2b0, roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.6 }); own.mat.add(glass);
    const gg = new THREE.CylinderGeometry(PAX_R, PAX_R, 8, 64, 1, true); gg.translate(0, 12, 0); own.geo.add(gg);
    const gm = new THREE.Mesh(gg, glass); gm.userData.noAO = true; g.add(gm);
    const fg = new THREE.RingGeometry(17.5, PAX_R, 64); fg.rotateX(-Math.PI / 2); fg.translate(0, 7.9, 0); own.geo.add(fg); const fm = new THREE.Mesh(fg, glass); fm.userData.noAO = true; g.add(fm);
    return g;
  }
  const freightProto = freightModel();
  const climbers = BAYS.map((bay, i) => { const g = freightProto.clone(); g.name = 'grimpeur-fret-' + bay.id; group.add(g); return { g, bay, phase: i * 120 }; });
  const pax = paxModel(); pax.name = 'grimpeur-passagers'; group.add(pax);
  // le modèle détaillé remplace la version simplifiée dès qu'il est chargé (paxReady : vrai s'il est en place)
  let paxModelOn = false;
  const paxReady = new Promise(done => new GLTFLoader().load(new URL('../modeles/grimpeur-passagers.json', import.meta.url).href, gltf => {
    const g = gltf.scene; g.name = 'grimpeur-passagers-detail'; g.position.y = PAX_H / 2; // modèle centré : sa base est à y = 0
    const glassD = new THREE.MeshStandardMaterial({ color: 0x8fa2b0, roughness: 0.04, metalness: 0.5, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.6 });
    own.mat.add(glassD); if (atmo) fogify(glassD, atmo);
    g.traverse(o => { if (!o.isMesh) return; let top = o; while (top.parent && top.parent !== g) top = top.parent; const part = top.name;
      own.geo.add(o.geometry);
      if (part.startsWith('vitrage')) { o.material = glassD; o.renderOrder = 2; o.userData.noAO = true; return; }
      if (part.startsWith('flash')) { o.material = flashMat; return; }
      const m = o.material; own.mat.add(m); for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) if (m[k]) own.tex.add(m[k]);
      if (atmo) fogify(m, atmo);
      if (part.startsWith('coque')) o.castShadow = o.receiveShadow = true; else o.userData.noAO = true; });
    pax.clear(); pax.add(g); paxModelOn = true; done(true);
  }, undefined, e => { console.warn('grimpeur passagers : version simplifiée conservée', e); done(false); }));
  // conteneurs : 12 par grimpeur, plus un dans chaque ascenseur de chargement, plus le stock des baies
  const COLS = [0x8a4a2a, 0x9a5634, 0x6e6c68, 0x7b3e26, 0x84827c, 0xa0603a].map(c => new THREE.Color(c));
  const contGeo = new THREE.BoxGeometry(1, 1, 1); own.geo.add(contGeo);
  const NSTOCK = lowEnd ? 24 : 60;
  const conts = new THREE.InstancedMesh(contGeo, M.tole, climbers.length * 13 + NSTOCK); conts.castShadow = true; conts.receiveShadow = true; conts.frustumCulled = false; conts.name = 'conteneurs';
  for (let i = 0; i < conts.count; i++) conts.setColorAt(i, COLS[Math.floor(rnd() * COLS.length)]);
  group.add(conts);
  // stock au pied des tours de chargement (statique)
  { let n = climbers.length * 13;
    for (const c of crane) for (let k = 0; k < NSTOCK / crane.length; k++) {
      const row = k % 5, col = Math.floor(k / 5) % 3, lev = Math.floor(k / 15);
      const px = c.tx + c.side.x * (-18 - row * 3.2) + c.out.x * (col * 13 - 13), pz = c.tz + c.side.z * (-18 - row * 3.2) + c.out.z * (col * 13 - 13);
      _p.set(px, H(px, pz) + 1.3 + lev * 2.6, pz); _q.setFromAxisAngle(up, Math.atan2(c.out.x, c.out.z)); _s.set(2.5, 2.6, 12.2); _m.compose(_p, _q, _s); conts.setMatrixAt(n++, _m); }
    _s.set(1, 1, 1); }
  // emplacement des conteneurs dans le râtelier : 3 niveaux × 4 faces, debout
  const SLOT = []; for (let k = 0; k < 3; k++) for (const [fx, fz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) SLOT.push([fx * 13.0, 12 + k * 16 + 8, fz * 13.0, fx !== 0]);

  // ================================================================ horaire du fret
  // cycle de 240 s par grimpeur : descente à vide (0–40), transfert vers la baie (40–65), chargement (65–175),
  // retour sur l'axe (175–200), départ chargé (200–240) ; les deux grimpeurs sont décalés de 120 s.
  const CYC = 240, ease = x => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
  const ascent = tau => tau < 62.5 ? 2 * tau * tau : 7812.5 + 250 * (tau - 62.5);
  let ft = 50, paxState = { mode: 'axis', y: D, t: 0 };
  function freightPose(c, ph) {
    const bayPos = V3(c.bay.x, D, c.bay.z), axis = V3(0, D, 0);
    if (ph < 40) { const u = ph / 40; return { p: axis.clone().setY(D + 4200 * (1 - u) * (1 - u)), load: 0 }; }
    if (ph < 65) return { p: axis.clone().lerp(bayPos, ease((ph - 40) / 25)), load: 0 };
    if (ph < 175) return { p: bayPos, load: Math.min(12, Math.floor((ph - 65) / 110 * 12.999)), loading: (ph - 65) / 110 * 12 };
    if (ph < 200) return { p: bayPos.clone().lerp(axis, ease((ph - 175) / 25)), load: 12 };
    return { p: axis.clone().setY(D + ascent(ph - 200)), load: 12 };
  }
  function update(t, dt, { camY, arrivalY = null, night = 0 }) {
    const top = Math.max(2600, camY + 3000);
    // câble et entretoises (fenêtre autour de la caméra)
    cable.scale.y = top - D;
    const y0 = Math.max(D + ANCH.strut, Math.floor((camY - NST * ANCH.strut / 2) / ANCH.strut) * ANCH.strut);
    for (let i = 0; i < NST; i++) { const y = y0 + i * ANCH.strut; _p.set(0, y < top ? y : -1e5, 0); _m.compose(_p, _q.identity(), _s); struts.setMatrixAt(i, _m); }
    struts.instanceMatrix.needsUpdate = true;
    // grimpeur passagers : sur l'axe pendant l'arrivée, puis transféré au quai sud
    if (arrivalY !== null) { paxState = { mode: 'axis', y: arrivalY, t: 0 }; }
    else if (paxState.mode === 'axis') paxState = { mode: 'out', y: D, t: 0 };
    if (paxState.mode === 'out') { paxState.t += dt; const u = ease(paxState.t / 28); pax.position.set(PAX_BAY.x * u, D, PAX_BAY.z * u); if (u >= 1) paxState.mode = 'quai'; }
    else if (paxState.mode === 'axis') pax.position.set(0, paxState.y, 0);
    // fret : figé dans les baies tant que l'arrivée occupe le câble
    const sky = [];
    if (arrivalY === null) ft += dt;
    let n = 0;
    climbers.forEach((c, ci) => {
      const ph = (((ft + c.phase) % CYC) + CYC) % CYC;
      let pose = arrivalY !== null ? { p: V3(c.bay.x, D, c.bay.z), load: 4 + ci * 3 } : freightPose(c, ph);
      c.g.position.copy(pose.p); c.g.visible = pose.p.y < top;
      if (!c.g.visible) sky.push(pose.p.y + 70);
      // trace du départ précédent (point dans le ciel tant qu'il est visible)
      if (arrivalY === null && ph < 200) { const ya = D + ascent(ph + 40); if (ya > top && ya < 6e5) sky.push(ya); }
      for (let k = 0; k < 12; k++) {
        const s = SLOT[k], on = k < pose.load;
        _p.set(pose.p.x + s[0], pose.p.y + s[1], pose.p.z + s[2]); _s.set(s[3] ? 2.6 : 2.5, 12.2, s[3] ? 2.5 : 2.6);
        if (!on || !c.g.visible) _s.set(1e-4, 1e-4, 1e-4);
        _m.compose(_p, _q.identity(), _s); conts.setMatrixAt(n++, _m);
      }
      // ascenseur de chargement : monte un conteneur au niveau suivant
      const cr = crane[ci]; let ly = D + 2, show = false;
      if (pose.loading !== undefined && pose.load < 12) { const f = pose.loading % 1, lvl = SLOT[pose.load][1]; ly = D + 2 + (lvl - 2) * (f < 0.6 ? f / 0.6 : 1); show = f < 0.85; }
      _p.set(cr.tx, ly + 6, cr.tz); _s.set(2.5, show ? 12.2 : 1e-4, 2.6); _m.compose(_p, _q.identity(), _s); conts.setMatrixAt(n++, _m);
      _s.set(1, 1, 1);
    });
    conts.instanceMatrix.needsUpdate = true;
    flashMat.emissiveIntensity = (t % 1.6) < 0.08 ? 30 : 0; beamMat.uniforms.uI.value = 0.22 * night;
    return { top, sky };
  }
  // position de la caméra dans l'anneau de cabine du grimpeur passagers
  // (modèle détaillé : assis au premier rang du pont supérieur ; version simplifiée : debout sur son plancher)
  const paxCabin = (y) => V3(0, y + (paxModelOn ? PAX_FLOOR_M + 1.2 : PAX_FLOOR + 1.65), 0);
  return { group, update, pax, paxCabin, paxReady, climbers, cable, ANCH };
}

function mergeSimple(THREE, list) {
  const gs = list.map(g => g.index ? g.toNonIndexed() : g); let n = 0; gs.forEach(g => n += g.attributes.position.count);
  const p = new Float32Array(n * 3), no = new Float32Array(n * 3); let o = 0;
  gs.forEach(g => { p.set(g.attributes.position.array, o * 3); no.set(g.attributes.normal.array, o * 3); o += g.attributes.position.count; });
  const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.BufferAttribute(p, 3)); out.setAttribute('normal', new THREE.BufferAttribute(no, 3)); return out;
}
