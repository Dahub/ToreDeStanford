// ============================================================================
//  MARTINET — navire de prospection à propulsion électrique nucléaire (design original)
//  Institut de Prospection d'Ashar · immatriculation IPA-0208
//
//  buildShip({THREE, ANISO, onProgress}) → {group, update(t), dispose(), ready, setThrust, stats, info}
//  · mètres ; axe long = +Z (proue en +Z) ; longueur ≈ 500 m ; origine ≈ centre de masse
//  · coque d'équipage octogonale à facettes, atterrisseur amarré sous le ventre
//  · réacteur à fission derrière un bouclier d'ombre ; radiateurs triangulaires dans le cône d'ombre
//  · panneau de 19 moteurs ioniques à grilles
//  Nécessite kit.js et tex/ dans le même dossier.
// ============================================================================
import { makeKit, mulberry32 } from './kit.js';

const LABELS = ['IPA-0208', 'MARTINET', 'NE PAS MARCHER', 'ACCÈS EVA', 'ARGON', 'ATTENTION · HAUTE TENSION', 'ANCRAGE', 'CÂBLE 2 kV',
  'POINT DE LEVAGE', 'INSPECTION 2229', 'ÉVENT', '▲ PROUE', 'VANNE 2-A', 'NE PAS PERCER', 'MASSE', 'TRAPPE 3', 'CAPTEUR'];

export function buildShip({ THREE, ANISO = 8, onProgress, texBase } = {}) {
  const K = makeKit({ THREE, ANISO, onProgress, texBase, seed: 208, name: 'Martinet', labels: LABELS });
  const { TAU, V3, rnd, put, rev, box, boxRegion, at, torus, sphere, strut, addI, mtx, light, lamp, greebleRing, colOf, METALC } = K;
  const INFO = {
    name: 'Martinet', registry: 'IPA-0208', operator: "Institut de Prospection d'Ashar", length: 500,
    focus: { center: [0, 0, 2], radius: 260, minDist: 45 },
  };
  K.progress(0.02, 'Textures procédurales');

  // ------------------------------------------------------------------ textures
  const PAL = { std: [0.17, 0.18, 0.19], accent: [[0.86, 0.36, 0.07], [0.92, 0.62, 0.12]] };
  const PAL2 = { std: [0.60, 0.62, 0.64], accent: [[0.86, 0.36, 0.07], [0.3, 0.32, 0.34]] };
  const tHull = K.buildTile(false, 2081, { win: 0.05, lit: 0.7, label: 0.05, led: 0.04 }, 2048, PAL);
  const tLight = K.buildTile(true, 2083, { label: 0.05 }, 1024, PAL2);
  const tDark = K.buildTile(false, 2087, { label: 0.04, led: 0.05 }, 1024);
  const tFoil = K.foilTex(false), tGold = K.foilTex(true), tRad = K.radTex('#2c2b2a'), tPlume = K.plumeTex(2.6);
  const ORANGE = '#d9621a', INK = '#e9e6de';
  const LV = {
    cmd: [0, 0, 2048, 300],
    sec: i => [i * 256, 310, 256, 128],
    haz: [0, 450, 2048, 104],
    lander: [0, 570, 2048, 200],
    stripes: [0, 780, 1024, 100],
    plain: [1024, 780, 1024, 100],
  };
  const emblem = (g, cx, cy, R, fg) => { // logo inventé : martinet stylisé (ailes en croissant, queue fourchue)
    g.save(); g.fillStyle = fg; g.beginPath();
    g.moveTo(cx - R, cy - R * 0.1); g.quadraticCurveTo(cx - R * 0.4, cy - R * 0.55, cx, cy - R * 0.15);
    g.quadraticCurveTo(cx + R * 0.4, cy - R * 0.55, cx + R, cy - R * 0.1); g.quadraticCurveTo(cx + R * 0.35, cy - R * 0.2, cx + R * 0.12, cy + R * 0.1);
    g.lineTo(cx + R * 0.32, cy + R * 0.75); g.lineTo(cx, cy + R * 0.3); g.lineTo(cx - R * 0.32, cy + R * 0.75); g.lineTo(cx - R * 0.12, cy + R * 0.1);
    g.quadraticCurveTo(cx - R * 0.35, cy - R * 0.2, cx - R, cy - R * 0.1); g.fill();
    g.lineWidth = R * 0.07; g.strokeStyle = fg; g.beginPath(); g.arc(cx, cy + R * 0.05, R * 1.12, 0, TAU); g.stroke(); g.restore();
  };
  const tLiv = K.liveryAtlas(L => {
    L.region('cmd', LV.cmd, false, { label: 0.03 }, (W, H) => {
      L.band(0, 10, W, 10, ORANGE, 0.5); L.band(0, 24, W, 4, ORANGE, 0.5);
      L.windows(10, W, 40, 22, 22, 30, 0.8);
      for (const ox of [0, 1024]) {
        L.paint(g => emblem(g, ox + 120, 170, 62, ORANGE));
        L.txt('MARTINET', ox + 215, 96, 112, INK);
        L.txt('IPA-0208', ox + 222, 214, 44, ORANGE);
        L.txt("INSTITUT DE PROSPECTION D'ASHAR", ox + 470, 226, 24, '#b8b4ac');
      }
      L.band(0, H - 14, W, 8, ORANGE, 0.5);
    }, PAL);
    for (let i = 0; i < 4; i++) L.region('sec' + i, LV.sec(i), false, { label: 0 }, (W, H) => {
      L.paint(g => { g.strokeStyle = ORANGE; g.lineWidth = 6; g.strokeRect(10, 10, W - 20, H - 20); });
      L.txt('M-' + (i + 1), 62, 26, 74, INK);
    }, PAL);
    L.region('haz', LV.haz, false, { label: 0 }, (W, H) => {
      L.haz(0, 0, W, 24); L.haz(0, H - 24, W, 24); L.band(0, 24, W, H - 48, '#141416', 0.6);
      L.txt('DANGER · RÉACTEUR À FISSION · RAYONNEMENTS', 30, 34, 38, '#e8c227');
      L.txt('DANGER · RÉACTEUR À FISSION · RAYONNEMENTS', 1054, 34, 38, '#e8c227');
    });
    L.region('lander', LV.lander, true, { label: 0.02 }, (W, H) => {
      L.band(0, 8, W, 12, ORANGE, 0.5); L.band(0, H - 20, W, 12, ORANGE, 0.5);
      for (const ox of [0, 1024]) { L.paint(g => emblem(g, ox + 90, 100, 50, '#26282b')); L.txt('MARTINET · ATTERRISSEUR 1', ox + 170, 66, 62, '#26282b'); }
    }, PAL2);
    L.region('stripes', LV.stripes, false, { label: 0 }, (W, H) => L.haz(0, 0, W, H, '#d9621a', '#16161a'));
    L.region('plain', LV.plain, false, { label: 0.1 }, null, PAL);
  });
  // grille de moteur ionique : trous en nid d'abeille, plus lumineux au centre
  const tGrid = (() => {
    const N = 256, c = K.cnv(N, N), g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, N, N);
    for (let y = -N; y < N * 2; y += 7.8) for (let x = -N, row = 0; x < N * 2; x += 9, row++) {
      const px = x + ((Math.round(y / 7.8)) % 2 ? 4.5 : 0), py = y, r = Math.hypot(px - 128, py - 128);
      if (r > 118) continue; const b = 0.55 + 0.45 * (1 - (r / 118) ** 2);
      g.fillStyle = `rgb(${255 * b | 0},${255 * b | 0},${255 * b | 0})`; g.beginPath(); g.arc(px, py, 2.9, 0, TAU); g.fill();
    }
    const t = K.ctex(c, true); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
  })();
  K.progress(0.3, 'Matériaux');

  const M = K.shipMat;
  const MAT = {
    paint: M({ name: 'coque', map: tHull.col, bump: tHull.bump, rm: tHull.rm, emi: tHull.emi, emiI: 3.4, det: 'hull', bumpScale: 1.0, detA: 0.75 }),
    light: M({ name: 'coque-claire', map: tLight.col, bump: tLight.bump, rm: tLight.rm, emi: tLight.emi, emiI: 3.2, det: 'hull', bumpScale: 1.1 }),
    dark: M({ name: 'machinerie', map: tDark.col, bump: tDark.bump, rm: tDark.rm, emi: tDark.emi, emiI: 4, det: 'worn', detA: 0.8 }),
    livery: M({ name: 'livree', map: tLiv.col, bump: tLiv.bump, rm: tLiv.rm, emi: tLiv.emi, emiI: 3.6, det: 'hull', detRep: [24, 24], detA: 0.7 }),
    foil: M({ name: 'isolant-argent', map: tFoil.col, rm: tFoil.rm, nor: tFoil.nor, macroRep: [3, 3], ns: 0.9, env: 1.5 }),
    gold: M({ name: 'isolant-or', map: tGold.col, rm: tGold.rm, nor: tGold.nor, macroRep: [3, 3], ns: 0.9, env: 1.6 }),
    rad: M({ name: 'radiateur', map: tRad.col, macroRep: [2, 1], det: 'ribbed', detRep: [32, 16], rough: 0.6, metal: 0.35, emi: tRad.emi, emiRep: [1, 1], emiCol: [1, 0.24, 0.06], emiI: 0.36, detA: 0.6 }),
    nozzle: M({ name: 'tuyere', color: 0x9a948c, map: tDark.col, rm: tDark.rm, det: 'worn', side: THREE.DoubleSide, detA: 0.9, rough: 0.8 }),
    grid: M({ name: 'grilles', color: 0x111214, rough: 0.5, metal: 0.8, emi: tGrid, emiRep: [1, 1], emiCol: [0.3, 0.5, 1.0], emiI: 0.3, env: 0.5 }),
    plume: M({ name: 'jet-ionique', color: 0x000000, rough: 1, metal: 0, emi: tPlume, emiCol: [0.3, 0.5, 1.0], emiI: 0, emiRep: [1, 1], env: 0, transparent: true, soft: true, softPow: 1.5, side: THREE.FrontSide }),
    lights: M({ name: 'feux', color: 0x000000, rough: 1, metal: 0, emiCol: [1, 1, 1], emiI: 1, env: 0, lights: true }),
    gPaint: M({ name: 'greebles', det: 'hull', detRep: [1, 1], rough: 0.65, metal: 0.3 }),
    gMetal: M({ name: 'greebles-metal', det: 'worn', detRep: [1, 2], rough: 0.75, metal: 0.7 }),
  };
  K.progress(0.4, 'Géométrie');
  const GRP = [[0.22, 0.23, 0.24], [0.16, 0.17, 0.18], [0.55, 0.57, 0.6], [0.3, 0.31, 0.32], [0.8, 0.38, 0.1], [0.45, 0.46, 0.48]];
  // facettes : normales plates (coque octogonale)
  const facet = g => { const n = g.toNonIndexed(); g.dispose(); n.computeVertexNormals(); return n; };
  const OCT = { phi0: Math.PI / 8 }; // une face à plat en haut, en bas et sur les côtés
  const HR = 16, AP = HR * Math.cos(Math.PI / 8); // rayon aux arêtes, apothème

  // ======================== 1. COQUE D'ÉQUIPAGE (z 165 – 252) ========================
  put('S:paint', facet(rev([[16, 236], [12, 244], [6.5, 249.5], [2.2, 251.8], [0.01, 252]], 8, OCT)));
  put('S:paint', facet(rev([[16, 180], [16, 212]], 8, OCT)));
  put('S:livery', facet(rev([[16, 212], [16, 226]], 8, { ...OCT, region: LV.cmd })));
  put('S:paint', facet(rev([[16, 226], [16, 236]], 8, OCT)));
  put('S:dark', facet(rev([[9, 165], [14, 172], [16, 180]], 8, OCT)));
  for (const z of [196, 236]) put('S:dark', facet(rev([[15.9, z - 0.8], [16.8, z - 0.6], [16.8, z - 0.6], [16.8, z + 0.6], [16.8, z + 0.6], [15.9, z + 0.8]], 8, OCT)));
  put('S:dark', rev([[1.8, 251.5], [2.6, 252.2], [2.6, 252.2], [2.6, 254], [2.6, 254], [1.6, 254.4]], 24)); // port d'amarrage de proue
  greebleRing('cmd', 0, 0, AP, 182, 210, 70, { skip: b => Math.abs(Math.sin(b)) > 0.92, pal: GRP, w: 2.2, h: 0.9, d: 3, rails: 0.35 });
  greebleRing('cmd', 0, 0, AP, 228, 235, 30, { pal: GRP, w: 1.8, h: 0.7, d: 2 });
  for (const s of [-1, 1]) { // antennes fouet
    strut(V3(s * 6, AP, 230), V3(s * 7, AP + 16, 226), 0.12, 'S:main:strut', new THREE.Color(0.7, 0.7, 0.7));
    light([s * 7, AP + 16.2, 226], [6, 0.3, 0.2], 0.35, 'beacon', s > 0 ? 0 : 0.5);
  }
  light([0, 0, 254.8], [8, 8, 8], 0.8, 'strobe', 0); light([0, AP + 0.6, 200], [6, 0.3, 0.2], 0.9, 'beacon', 0.3); light([0, -AP - 0.6, 186], [6, 0.3, 0.2], 0.9, 'beacon', 0.8);

  // ======================== 2. ATTERRISSEUR (amarré sous le ventre, z 200) ========================
  {
    const m = mtx([0, -AP - 2.2, 202], [-Math.PI / 2, 0, 0]); // axe local +Z → +Y (vers la coque)
    const add = (k, g) => put(k, g.applyMatrix4(m));
    add('S:dark', rev([[3.2, -2.4], [3.2, 0], [3.2, 0], [4.2, 0.3], [4.2, 2.2]], 24));                 // collerette
    add('S:light', facet(rev([[5.6, -12], [5.6, -10]], 8, OCT)));
    add('S:livery', facet(rev([[5.6, -10], [5.6, -6.5]], 8, { ...OCT, region: LV.lander })));
    add('S:light', facet(rev([[5.6, -6.5], [5.6, -4], [3.4, -2.4]], 8, OCT)));
    add('S:dark', facet(rev([[7.4, -17], [7.4, -13], [5.6, -12]], 8, OCT)));                           // étage de descente
    add('S:gold', facet(rev([[7.2, -16.6], [7.25, -13.4]], 8, OCT)));
    for (let k = 0; k < 4; k++) {
      const a = Math.PI / 4 + k * Math.PI / 2, c = Math.cos(a), s = Math.sin(a);
      add('S:nozzle', rev([[1.6, -20], [0.9, -18.2], [0.6, -17]], 16).translate(2.8 * c, 2.8 * s, 0));
      const A = V3(7 * c, 7 * s, -15).applyMatrix4(m), B = V3(10.5 * c, 10.5 * s, -9).applyMatrix4(m), F = V3(11 * c, 11 * s, -8.4).applyMatrix4(m);
      strut(A, B, 0.35, 'S:main:strut', new THREE.Color(0.75, 0.74, 0.7)); // jambes repliées
      addI('S:lander:gMetal', new THREE.Matrix4().compose(F, new THREE.Quaternion().setFromRotationMatrix(m), V3(2.4, 2.4, 0.4)), new THREE.Color(0.5, 0.5, 0.5));
    }
    const cab = V3(0, 5.2, -8.4).applyMatrix4(m);
    addI('S:lamp:lamp', new THREE.Matrix4().compose(cab, new THREE.Quaternion().setFromRotationMatrix(m), V3(3.2, 0.5, 1.4)), new THREE.Color(1.6, 1.8, 2.2));
    for (const s of [-1, 1]) { const p = V3(s * 7.6, 0, -15).applyMatrix4(m); light(p.toArray(), s > 0 ? [0.2, 5, 0.6] : [5, 0.25, 0.15], 0.3); }
  }

  // ======================== 3. INSTRUMENTS : antenne, télescope, anneau de capteurs (z 148 – 165) ========================
  put('S:dark', rev([[6, 148], [11, 152], [11, 152], [11, 163], [11, 163], [9, 165]], 12));
  greebleRing('inst', 0, 0, 11, 152.5, 162.5, 50, { pal: GRP, w: 2, h: 1.6, d: 2.5, metal: 0.6 });
  {
    put('S:dark', at(rev([[0.9, 0], [0.9, 15]], 12), [0, 10, 158], [-Math.PI / 2, 0, 0]));
    const dish = rev([[0.01, -0.6], [6, 0.4], [11, 2.2], [15, 4.6], [17, 6], [17, 6], [17, 6.6], [17, 6.6], [12, 3.4], [6.5, 1.2], [0.01, 0]], 64);
    const dm = new THREE.Matrix4().compose(V3(0, 27, 158), new THREE.Quaternion().setFromUnitVectors(V3(0, 0, 1), V3(0.55, 0.62, -0.56).normalize()), V3(1, 1, 1));
    put('S:light', dish.applyMatrix4(dm));
    for (let i = 0; i < 4; i++) { const a = i / 4 * TAU; strut(V3(14 * Math.cos(a), 14 * Math.sin(a), 4.6).applyMatrix4(dm), V3(0, 0, 9).applyMatrix4(dm), 0.16); }
    put('S:dark', at(box(1.2, 1.2, 1.8), [0, 0, 0]).applyMatrix4(new THREE.Matrix4().multiplyMatrices(dm, mtx([0, 0, 9.6]))));
    put('S:light', rev([[3.1, 138], [3.1, 161], [3.1, 161], [3.5, 161.4], [3.5, 163], [3.5, 163], [2.6, 163]], 32).translate(-13.6, 0, 0)); // télescope
    put('S:dark', rev([[2.6, 161.6], [2.6, 162.4]], 32).translate(-13.6, 0, 0));
    for (const z of [144, 156]) put('S:dark', at(box(2.6, 2, 2), [-11.2, 0, z]));
  }

  // ======================== 4. RÉSERVOIRS D'ARGON + POUTRE ========================
  const BW = 5;
  K.truss(3, BW, -150, 148, 36, 0.45, 0.26, 0.2);
  for (const a of [Math.PI / 6, Math.PI * 5 / 6, -Math.PI / 2]) put('S:gold', rev([[0.45, -150], [0.45, 148]], 10).translate(2.6 * Math.cos(a), 2.6 * Math.sin(a), 0));
  for (const [z, off] of [[133, Math.PI / 4], [113, 0]]) for (let k = 0; k < 4; k++) {
    const a = off + k * Math.PI / 2, p = V3(15.5 * Math.cos(a), 15.5 * Math.sin(a), z);
    put('S:foil', sphere(8.4, 40, 24).translate(p.x, p.y, p.z));
    put('S:dark', torus(8.45, 0.5, 6, 48).translate(p.x, p.y, p.z));
    strut(V3(4.4 * Math.cos(a), 4.4 * Math.sin(a), z + 5), p.clone().multiplyScalar(0.56).setZ(z + 2), 0.5);
    strut(V3(4.4 * Math.cos(a), 4.4 * Math.sin(a), z - 5), p.clone().multiplyScalar(0.56).setZ(z - 2), 0.5);
    addI('S:tank:gMetal', mtx([p.x * 1.05, p.y * 1.05, z + 8.2], [0, 0, a], [1.4, 1.4, 1.6]), colOf(METALC, rnd));
  }
  [90, 20, -50, -120].forEach((z, i) => {
    put('S:livery', at(boxRegion(11.4, 11.4, 2.4, LV.sec(i), [0, 1, 2, 3], LV.plain), [0, 0, z]));
    for (const [sx, sy] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) light([sx * 5.9, sy * 5.9, z + 1.4], [5, 2.6, 0.8], 0.28);
  });
  for (let z = -140; z < 140; z += 26) for (const a of [Math.PI / 2, Math.PI * 7 / 6, Math.PI * 11 / 6]) {
    if (rnd() < 0.45) continue; addI('S:boom:gMetal', mtx([(BW - 1) * Math.cos(a), (BW - 1) * Math.sin(a), z + 6], [0, 0, 0], [0.6, 0.6, 8 + rnd() * 6]), colOf(METALC, rnd));
  }

  // ======================== 5. RADIATEURS TRIANGULAIRES (dans le cône d'ombre du bouclier) ========================
  const RF = 70, RB = -140;
  function fin(a, span) {
    const root = 6, nS = 6, sl = (span - (nS - 1) * 0.8) / nS, rot = new THREE.Matrix4().makeRotationZ(a);
    for (let i = 0; i < nS; i++) {
      const x0 = root + i * (sl + 0.8), zb = RB + (RF - RB) * (i * (sl + 0.8)) / span + 3, za = RF, nL = Math.max(1, Math.round((za - zb) / 60)), ll = (za - zb - (nL - 1) * 0.8) / nL;
      for (let j = 0; j < nL; j++) {
        const zc = za - j * (ll + 0.8) - ll / 2, g = new THREE.BoxGeometry(sl, 0.35, ll), pos = g.attributes.position, uv = g.attributes.uv;
        g.translate(x0 + sl / 2, 0, zc);
        if (j === nL - 1) K.slantBack(g, x => Math.min(zc + ll / 2 - 1.5, RB + (RF - RB) * (x - root) / span + 1), zc + ll / 2);
        for (let v = 0; v < pos.count; v++) uv.setXY(v, (pos.getX(v) - root) / span, pos.getZ(v) / 64);
        put('S:rad', g.applyMatrix4(rot));
      }
      if (i > 0) put('S:dark', at(box(0.7, 0.7, za - zb + 1), [x0 - 0.4, 0, (za + zb) / 2]).applyMatrix4(rot));
    }
    put('S:dark', at(box(0.9, 0.9, 12), [root + span + 0.4, 0, RF - 6]).applyMatrix4(rot));
    put('S:gold', rev([[1.1, RB], [1.1, RF + 1]], 12).translate(root - 0.6, 0, 0).applyMatrix4(rot));
    strut(V3(4, 0, -164).applyMatrix4(rot), V3(root - 0.6, 0, RB).applyMatrix4(rot), 0.7, 'S:main:foilpipe');
    for (const z of [-40, 40]) strut(V3(BW * 0.5, 0, z).applyMatrix4(rot), V3(root + span * 0.45, 0.4, z + 10).applyMatrix4(rot), 0.22);
    return V3(root + span + 1.2, 0, RF).applyMatrix4(rot);
  }
  const tipXp = fin(0, 85), tipXm = fin(Math.PI, 85), tipYp = fin(Math.PI / 2, 45), tipYm = fin(-Math.PI / 2, 45);
  light(tipXp.toArray(), [0.2, 6, 0.6], 1.0); light(tipXm.toArray(), [6, 0.3, 0.15], 1.0);
  light(tipYp.toArray(), [8, 8, 8], 0.9, 'strobe', 0.4); light(tipYm.toArray(), [8, 8, 8], 0.9, 'strobe', 0.4);

  // ======================== 6. RÉACTEUR + BOUCLIER D'OMBRE (z -148 – -195) ========================
  put('S:dark', rev([[4, -158], [12.5, -155], [12.5, -155], [12.5, -151], [12.5, -151], [5, -148]], 64));
  put('S:dark', rev([[3.4, -195], [5.5, -192], [5.5, -172]], 48));
  put('S:livery', rev([[5.5, -172], [5.5, -169]], 64, { region: LV.haz }));
  put('S:dark', rev([[5.5, -169], [5.5, -161], [4, -158]], 48));
  for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; put('S:dark', at(box(0.3, 1.6, 14), [6.3 * Math.cos(a), 6.3 * Math.sin(a), -183], [0, 0, a - Math.PI / 2])); }
  for (let k = 0; k < 4; k++) { // convertisseurs Brayton
    const a = Math.PI / 4 + k * Math.PI / 2;
    put('S:light', at(box(4, 4, 8), [9 * Math.cos(a), 9 * Math.sin(a), -197], [0, 0, a]));
    strut(V3(5 * Math.cos(a), 5 * Math.sin(a), -190), V3(8 * Math.cos(a), 8 * Math.sin(a), -194), 0.6, 'S:main:foilpipe');
  }
  greebleRing('stern', 0, 0, 5.5, -191, -175, 40, { pal: GRP, w: 1.4, h: 0.8, d: 2, metal: 0.6 });

  // ======================== 7. PANNEAU DE MOTEURS IONIQUES (z -200 – -248) ========================
  put('S:dark', rev([[3, -234], [3, -195]], 16));
  for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; strut(V3(12 * Math.cos(a), 12 * Math.sin(a), -154.5), V3(25 * Math.cos(a), 25 * Math.sin(a), -234.5), 0.6); strut(V3(3 * Math.cos(a), 3 * Math.sin(a), -205), V3(24 * Math.cos(a + 0.5), 24 * Math.sin(a + 0.5), -234.5), 0.4); }
  put('S:light', facet(rev([[0.01, -237.5], [30, -237.5], [30, -237.5], [30, -234.5], [30, -234.5], [0.01, -234.5]], 6, { phi0: Math.PI / 6 })));
  const D = 10.5, THR = [[0, 0]];
  for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; THR.push([D * Math.cos(a), D * Math.sin(a)], [2 * D * Math.cos(a), 2 * D * Math.sin(a)], [Math.sqrt(3) * D * Math.cos(a + Math.PI / 6), Math.sqrt(3) * D * Math.sin(a + Math.PI / 6)]); }
  for (const [x, y] of THR) {
    put('S:nozzle', rev([[4.4, -244], [4.4, -237.6]], 32).translate(x, y, 0));
    put('S:dark', torus(4.4, 0.4, 6, 32).translate(x, y, -244));
    put('S:grid', new THREE.CircleGeometry(4.15, 32).rotateX(Math.PI).translate(x, y, -243.6));
  }
  for (let i = 0; i < 60; i++) { const a = rnd() * TAU, r = 6 + rnd() * 20; addI('S:stern:gMetal', mtx([r * Math.cos(a), r * Math.sin(a), -233.4], [0, 0, a], [1 + rnd() * 3, 1 + rnd() * 3, 1 + rnd() * 2]), colOf(METALC, rnd)); }
  for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; light([30.4 * Math.cos(a), 30.4 * Math.sin(a), -236], k % 2 ? [8, 8, 8] : [6, 0.3, 0.15], 0.6, k % 2 ? 'strobe' : 'beacon', k * 0.1); }
  // RCS
  const rcsSites = [];
  for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2; rcsSites.push(['cmd', (AP + 1.2) * Math.cos(a), (AP + 1.2) * Math.sin(a), 241, a], ['stern', 27.2 * Math.cos(a + Math.PI / 6), 27.2 * Math.sin(a + Math.PI / 6), -233, a + Math.PI / 6]); }
  for (const [sec, x, y, z, a] of rcsSites) {
    addI(`S:${sec}:rcs`, mtx([x, y, z], [0, 0, a], [1.8, 1.8, 1.8]), new THREE.Color(0.5, 0.5, 0.52));
    const t = V3(-Math.sin(a), Math.cos(a), 0);
    for (const d of [t, t.clone().negate(), V3(0, 0, 1), V3(0, 0, -1)]) addI(`S:${sec}:bell`, new THREE.Matrix4().compose(V3(x, y, z).addScaledVector(d, 1.3), new THREE.Quaternion().setFromUnitVectors(V3(0, 1, 0), d), V3(0.7, 0.7, 0.7)), new THREE.Color(0.3, 0.3, 0.3));
  }
  // jets ioniques (masqués sans poussée)
  const plume = new THREE.Group(); plume.name = 'jets'; plume.visible = false;
  // jet ionique : lueur bleue très ténue (le jet réel est presque invisible) ; deux coques emboîtées
  for (const [k, parts] of [[0.5, [rev([[60, -470], [32, -244.4]], 64, { uv: 'native' })]], [1.0, [rev([[40, -360], [28, -244.4]], 64, { uv: 'native' })]]]) {
    const mat = k === 1 ? MAT.plume : K.shipMat({ name: 'jet-ionique', color: 0x000000, rough: 1, metal: 0, emi: tPlume, emiCol: [0.3, 0.5, 1.0], emiI: 0, emiRep: [1, 1], env: 0, transparent: true, soft: true, softPow: 1.5, side: THREE.FrontSide });
    const m = new THREE.Mesh(K.merge(parts), mat); m.userData.k = k; m.renderOrder = 10; m.frustumCulled = false; plume.add(m);
  }
  K.progress(0.5, 'Fusion des géométries');

  // ------------------------------------------------------------------ assemblage
  const structure = new THREE.Group(); structure.name = 'structure';
  K.group.add(structure, plume);
  K.assemble({
    MAT, parents: { S: structure },
    secZ: { cmd: 210, lander: 200, inst: 158, tank: 123, boom: 0, stern: -210 },
    lod: { greeble: 800, rcs: 1400, light: 1000, lightScale: 3.5 },
    noShadow: ['lights', 'grid'],
  });
  K.progress(0.58, 'Chargement des textures photo');

  let thrust = 0;
  function update(t) {
    K.updateLights(t);
    const flick = 0.95 + 0.05 * Math.sin(t * 29) * Math.sin(t * 11.7);
    MAT.grid.emissiveIntensity = (0.3 + 2.4 * thrust) * flick;
    plume.visible = thrust > 0.01;
    if (plume.visible) plume.children.forEach(m => (m.material.emissiveIntensity = 0.32 * thrust * m.userData.k * flick));
  }
  update(0);

  return {
    group: K.group, update, dispose: K.dispose, ready: K.ready,
    setThrust(x) { thrust = Math.max(0, Math.min(1, x)); },
    stats: K.stats, materials: MAT, info: INFO,
  };
}
