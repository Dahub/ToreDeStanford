// ============================================================================
//  PÈLERIN — transport lourd à propulsion par impulsions (design original)
//  Compagnie des Lignes Lointaines · immatriculation CLL-0031
//
//  buildShip({THREE, ANISO, onProgress}) → {group, update(t), dispose(), ready, setThrust, stats, info}
//  · mètres ; axe long = +Z (proue en +Z) ; longueur ≈ 2 000 m ; origine ≈ centre de masse
//  · proue : lentille de glace de comète (Ø 480 m), bouclier et réserve d'eau
//  · habitats : deux bolas contrarotatives, chacune deux modules au bout de câbles en treillis (r 220 m)
//  · train de conteneurs hexagonaux autour d'une poutre triangulaire
//  · poupe : plaque de poussée Ø 280 m, amortisseurs à deux étages, magasin de charges
//  Nécessite kit.js et tex/ dans le même dossier.
// ============================================================================
import { makeKit, mulberry32 } from './kit.js';

const LABELS = ['CLL-0031', 'PÈLERIN', 'NE PAS MARCHER', 'ACCÈS EVA', 'ARRIMAGE', 'ATTENTION · PRESSION', 'ANCRAGE', 'CÂBLE 600 V',
  'POINT DE LEVAGE', 'INSPECTION 2231', 'ÉVENT', '▲ PROUE', 'VANNE 4-C', 'NE PAS PERCER', 'MASSE', 'TRAPPE 12', 'EAU POTABLE'];

export function buildShip({ THREE, ANISO = 8, onProgress, texBase } = {}) {
  const K = makeKit({ THREE, ANISO, onProgress, texBase, seed: 31, name: 'Pelerin', labels: LABELS });
  const { TAU, V3, rnd, pick, put, rev, box, boxRegion, at, torus, sphere, tube, strut, addI, mtx, light, lamp, greebleRing, colOf, METALC, GREY } = K;
  const INFO = {
    name: 'Pèlerin', registry: 'CLL-0031', operator: 'Compagnie des Lignes Lointaines', length: 1994,
    focus: { center: [0, 0, -7], radius: 1000, minDist: 160 },
  };
  K.progress(0.02, 'Textures procédurales');

  // ------------------------------------------------------------------ textures
  const PAL = { std: [0.80, 0.77, 0.70], accent: [[0.20, 0.36, 0.30], [0.66, 0.47, 0.18]] };
  const tLight = K.buildTile(true, 311, { win: 0.05, label: 0.06 }, 2048, PAL);
  const tHab = K.buildTile(true, 323, { win: 0.55, lit: 0.75, label: 0.03, hs: [2, 3, 3, 4] }, 1024, PAL);
  const tDark = K.buildTile(false, 337, { label: 0.04, led: 0.05 }, 1024);
  const tFoil = K.foilTex(true), tRad = K.radTex('#2a2a2a'), tGlow = K.plumeTex(1.8);
  tGlow.flipY = false; // v = 0 (centre de la plaque) le plus chaud
  const tRadial = (() => { const c = K.cnv(256, 256), g = c.getContext('2d'), gr = g.createRadialGradient(128, 128, 0, 128, 128, 128); gr.addColorStop(0, '#fff'); gr.addColorStop(0.35, '#9a9a9a'); gr.addColorStop(0.75, '#262626'); gr.addColorStop(1, '#000'); g.fillStyle = gr; g.fillRect(0, 0, 256, 256); const t = K.ctex(c, true); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t; })();
  const GREEN = '#20453a', OCHRE = '#a8772c', INK = '#1d2326';
  const LV = {
    hub: [0, 0, 2048, 420],
    pod: i => [0, 430 + i * 200, 2048, 190],
    sec: i => [i * 256, 1240, 256, 128],
    mag: [0, 1380, 2048, 104],
    stripes: [0, 1500, 1024, 100],
    plain: [1024, 1500, 1024, 100],
  };
  const emblem = (g, cx, cy, R, fg, bg) => { // logo inventé : rose à quatre branches dans un anneau
    g.save(); g.strokeStyle = fg; g.lineWidth = R * 0.1; g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.stroke();
    g.fillStyle = fg; g.beginPath();
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 - Math.PI / 2, r = i % 2 ? R * 0.22 : R * 0.8; g.lineTo(cx + r * Math.cos(a), cy + r * Math.sin(a)); }
    g.closePath(); g.fill(); g.fillStyle = bg; g.beginPath(); g.arc(cx, cy, R * 0.12, 0, TAU); g.fill(); g.restore();
  };
  const tLiv = K.liveryAtlas(L => {
    L.region('hub', LV.hub, true, { label: 0.03 }, (W, H) => {
      L.band(0, 14, W, 12, GREEN); L.band(0, 30, W, 5, OCHRE);
      L.windows(8, W, 52, 26, 30, 34, 0.85);
      for (const ox of [0, 1024]) {
        L.paint(g => emblem(g, ox + 140, 236, 80, GREEN, '#d9d4c8'));
        L.txt('PÈLERIN', ox + 250, 142, 148, INK);
        L.txt('CLL-0031', ox + 262, 300, 58, GREEN);
        L.txt('COMPAGNIE DES LIGNES LOINTAINES', ox + 264, 366, 26, '#3a3a3c');
      }
      L.band(0, H - 20, W, 12, GREEN);
    }, PAL);
    for (let i = 0; i < 4; i++) L.region('pod' + i, LV.pod(i), true, { label: 0.02 }, (W, H) => {
      L.band(0, 10, W, 12, GREEN); L.band(0, H - 22, W, 12, GREEN);
      L.paint(g => emblem(g, 160, 95, 66, GREEN, '#d9d4c8'));
      L.txt('PÈLERIN', 270, 46, 100, INK);
      L.txt('MODULE ' + 'ABCD'[i], 820, 58, 80, GREEN);
      L.txt('CLL-0031 · 1 g · 2,0 tr/min · 900 PASSAGERS', 1250, 86, 28, '#3a3a3c');
    }, PAL);
    for (let i = 0; i < 8; i++) L.region('sec' + i, LV.sec(i), false, { label: 0 }, (W, H) => {
      L.paint(g => { g.strokeStyle = '#c99a3a'; g.lineWidth = 6; g.strokeRect(10, 10, W - 20, H - 20); });
      L.txt('C-' + String(i + 1).padStart(2, '0'), 46, 26, 74, '#ebe7dc');
    });
    L.region('mag', LV.mag, false, { label: 0 }, (W, H) => {
      L.haz(0, 0, W, 24); L.haz(0, H - 24, W, 24); L.band(0, 24, W, H - 48, '#141416', 0.6);
      L.txt("DANGER · CHARGES À IMPULSION · ZONE D'EXCLUSION 50 KM", 30, 34, 38, '#e8c227');
      L.txt("DANGER · CHARGES À IMPULSION · ZONE D'EXCLUSION 50 KM", 1054, 34, 38, '#e8c227');
    });
    L.region('stripes', LV.stripes, false, { label: 0 }, (W, H) => L.haz(0, 0, W, H));
    L.region('plain', LV.plain, false, { label: 0.1 }, null, PAL);
  });
  // conteneur hexagonal : 6 faces de 256 px (≈ 12,6 m) × 2048 px le long de l'axe (≈ 100 m)
  const tCan = (() => {
    const W = 1536, H = 2048, c = K.cnv(W, H), g = c.getContext('2d'), r = mulberry32(4401);
    g.fillStyle = '#d8d6d0'; g.fillRect(0, 0, W, H);
    for (let f = 0; f < 6; f++) {
      const x = f * 256;
      for (let y = 0; y < H; y += 128) { g.fillStyle = `rgba(0,0,0,${0.03 + r() * 0.05})`; g.fillRect(x + 6, y + 4, 244, 120); }
      g.fillStyle = 'rgba(30,30,30,0.55)'; g.fillRect(x, 0, 4, H);
      for (let y = 256; y < H; y += 256) g.fillRect(x, y - 2, 256, 4);
      K.hazard(g, x, 0, 256, 54, 14); K.hazard(g, x, H - 54, 256, 54, 14);
      g.fillStyle = 'rgba(25,28,30,0.85)'; g.font = 'bold 34px "Arial Narrow", Arial, sans-serif'; g.textBaseline = 'top';
      const codes = ['CLL-0031', 'SEMENCES', 'VIVRES', 'MACHINES', 'AZOTE', 'EAU', 'OUTILLAGE', 'PIÈCES'];
      g.fillText(pick(r, codes), x + 22, 110); g.font = 'bold 22px Arial, sans-serif'; g.fillText('FRET · ' + (800 + Math.floor(r() * 30) * 50) + ' t', x + 22, 152);
      g.fillText('LOT ' + (100 + Math.floor(r() * 899)), x + 22, H - 120);
      if (r() < 0.5) { g.fillStyle = 'rgba(25,28,30,0.7)'; g.fillRect(x + 30, 1000, 196, 6); g.fillRect(x + 30, 1040, 196, 6); }
    }
    K.grime(g, W, H, 0.9);
    return K.ctex(c, true);
  })();
  // glace de comète : couleur, relief macro, normales fines
  const tIce = (() => {
    const N = 512, F = K.fbmField(N, 5, 5, 6, 7001), F2 = K.fbmField(N, 16, 16, 4, 7002), F3 = K.fbmField(256, 8, 8, 5, 7003, true);
    const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const col = K.fieldCanvas(F.map((v, i) => v * 0.75 + F2[i] * 0.25), N, v => {
      const dirt = sm(0.4, 0.72, v) * 0.75, frost = 1 - sm(0.28, 0.46, v), q = 0.92 + 0.08 * Math.sin(v * 37);
      const c = [0.56 * q, 0.61 * q, 0.67 * q].map((x, k) => x * (1 - dirt) + [0.34, 0.32, 0.30][k] * dirt);
      return c.map((x, k) => 255 * Math.min(1, x + frost * [0.08, 0.09, 0.1][k]));
    });
    const bump = K.fieldCanvas(F, N, v => { const c = 255 * v; return [c, c, c]; });
    return { col: K.ctex(col, true), bump: K.ctex(bump, false), nor: K.ctex(K.normalCanvas(F3, 256, 5), false) };
  })();
  K.progress(0.3, 'Matériaux');

  const M = K.shipMat;
  const MAT = {
    paint: M({ name: 'peinture', map: tLight.col, bump: tLight.bump, rm: tLight.rm, emi: tLight.emi, emiI: 3.2, det: 'hull', bumpScale: 1.2 }),
    hab: M({ name: 'habitat', map: tHab.col, bump: tHab.bump, rm: tHab.rm, emi: tHab.emi, emiI: 3.4, det: 'hull', bumpScale: 1.2 }),
    dark: M({ name: 'machinerie', map: tDark.col, bump: tDark.bump, rm: tDark.rm, emi: tDark.emi, emiI: 4, det: 'worn', detA: 0.8 }),
    livery: M({ name: 'livree', map: tLiv.col, bump: tLiv.bump, rm: tLiv.rm, emi: tLiv.emi, emiI: 3.4, det: 'hull', detRep: [24, 24], detA: 0.7 }),
    foil: M({ name: 'isolant', map: tFoil.col, rm: tFoil.rm, nor: tFoil.nor, macroRep: [4, 4], ns: 0.9, env: 1.6 }),
    rad: M({ name: 'radiateur', map: tRad.col, macroRep: [3, 1], det: 'ribbed', detRep: [40, 16], rough: 0.62, metal: 0.35, emi: tRad.emi, emiRep: [1, 1], emiCol: [1, 0.2, 0.05], emiI: 0.3, detA: 0.6 }),
    ice: M({ name: 'glace', map: tIce.col, bump: tIce.bump, bumpScale: 6, nor: tIce.nor, norRep: [16, 16], ns: 0.8, rough: 0.62, metal: 0, env: 1.2 }),
    can: M({ name: 'conteneurs', map: tCan, det: 'corrug', detRep: [24, 24], rough: 0.7, metal: 0.3, detA: 0.8 }),
    bag: M({ name: 'coussins', color: 0x6a625a, map: tDark.col, det: 'worn', detRep: [8, 8], rough: 0.9, metal: 0.05, detA: 0.6 }),
    piston: M({ name: 'pistons', color: 0xc4c4c8, det: 'worn', detRep: [2, 6], rough: 0.24, metal: 1, detA: 0.25, detR: 0.4 }),
    plate: M({ name: 'plaque', color: 0x8a847c, map: tDark.col, bump: tDark.bump, rm: tDark.rm, det: 'worn', rough: 0.8, metal: 0.4 }),
    plateHot: M({ name: 'plaque-chaude', color: 0x3a3632, map: tDark.col, det: 'worn', detRep: [2, 40], rough: 0.85, metal: 0.2, emi: tGlow, emiRep: [1, 64 / 141], emiCol: [1, 0.5, 0.22], emiI: 0 }),
    flash: M({ name: 'impulsion', color: 0x000000, rough: 1, metal: 0, emiCol: [1, 0.86, 0.72], emiI: 0, env: 0, transparent: true, soft: true, softPow: 1.2, side: THREE.DoubleSide }),
    hot: M({ name: 'incandescent', color: 0x000000, rough: 1, metal: 0, emiCol: [1, 0.55, 0.25], emiI: 4, env: 0 }),
    nozzle: M({ name: 'tuyere', color: 0x9a948c, map: tDark.col, rm: tDark.rm, det: 'worn', side: THREE.DoubleSide, detA: 0.9, rough: 0.8 }),
    lights: M({ name: 'feux', color: 0x000000, rough: 1, metal: 0, emiCol: [1, 1, 1], emiI: 1, env: 0, lights: true }),
    gPaint: M({ name: 'greebles', det: 'hull', detRep: [1, 1], rough: 0.7, metal: 0.25 }),
    gMetal: M({ name: 'greebles-metal', det: 'worn', detRep: [1, 2], rough: 0.75, metal: 0.7 }),
  };
  K.progress(0.4, 'Géométrie');
  const GRP = [[0.78, 0.75, 0.68], [0.62, 0.6, 0.56], [0.7, 0.68, 0.62], [0.24, 0.38, 0.32], [0.46, 0.47, 0.49], [0.66, 0.5, 0.26]];

  // ======================== 1. LENTILLE DE GLACE (z 880 – 990) ========================
  const ICE = { rx: 240, rz: 55, zc: 935 };
  {
    const hash = (x, y, z) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1274126177) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
    const vn = (x, y, z) => {
      const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), fx = x - X, fy = y - Y, fz = z - Z;
      const s = t => t * t * (3 - 2 * t), u = s(fx), v = s(fy), w = s(fz), L = (a, b, t) => a + (b - a) * t;
      return L(L(L(hash(X, Y, Z), hash(X + 1, Y, Z), u), L(hash(X, Y + 1, Z), hash(X + 1, Y + 1, Z), u), v),
        L(L(hash(X, Y, Z + 1), hash(X + 1, Y, Z + 1), u), L(hash(X, Y + 1, Z + 1), hash(X + 1, Y + 1, Z + 1), u), v), w);
    };
    const fbm3 = (x, y, z) => { let a = 0.5, s = 0, f = 1; for (let o = 0; o < 6; o++) { s += a * vn(x * f, y * f, z * f); f *= 2.03; a *= 0.5; } return s; };
    const craters = []; for (let i = 0; i < 14; i++) { const a = rnd() * TAU, rr = Math.sqrt(rnd()) * 0.85; craters.push([rr * Math.cos(a), rr * Math.sin(a), 0.05 + rnd() * 0.09]); }
    const g = new THREE.IcosahedronGeometry(1, 48), P = g.attributes.position, n = P.count, keyOf = (x, y, z) => `${Math.round(x * 1e5)},${Math.round(y * 1e5)},${Math.round(z * 1e5)}`;
    const dirs = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const x = P.getX(i), y = P.getY(i), z = P.getZ(i); dirs.set([x, y, z], i * 3);
      const front = Math.max(0, z), rear = z < 0 ? 0.25 : 1;
      let d = (fbm3(x * 3 + 7, y * 3, z * 3) - 0.5) * 34 * rear + (fbm3(x * 14, y * 14 + 3, z * 14) - 0.5) * 7 * rear;
      for (const [cx, cy, cr] of craters) { const q = Math.hypot(x - cx, y - cy) / cr; if (q < 1.25 && z > 0) d -= front * (q < 1 ? 16 * (1 - q * q) : -6 * Math.sin((q - 1) / 0.25 * Math.PI)) * cr * 6; }
      let px = x * (ICE.rx + d), py = y * (ICE.rx + d), pz = z * (ICE.rz + d * 0.6);
      if (pz < -38) pz = -38 + (pz + 38) * 0.3;
      P.setXYZ(i, px, py, pz + ICE.zc);
    }
    // normales lissées (sommets partagés repérés par leur direction d'origine)
    const acc = new Map(), A = V3(), B = V3(), C = V3(), N = V3();
    for (let t = 0; t < n; t += 3) {
      A.fromBufferAttribute(P, t); B.fromBufferAttribute(P, t + 1); C.fromBufferAttribute(P, t + 2);
      N.subVectors(C, B).cross(A.clone().sub(B));
      for (let k = 0; k < 3; k++) { const j = (t + k) * 3, key = keyOf(dirs[j], dirs[j + 1], dirs[j + 2]); const v = acc.get(key) || [0, 0, 0]; v[0] += N.x; v[1] += N.y; v[2] += N.z; acc.set(key, v); }
    }
    const nor = g.attributes.normal, uv = g.attributes.uv;
    for (let i = 0; i < n; i++) { const v = acc.get(keyOf(dirs[i * 3], dirs[i * 3 + 1], dirs[i * 3 + 2])), l = Math.hypot(...v) || 1; nor.setXYZ(i, v[0] / l, v[1] / l, v[2] / l); }
    // projection planaire par triangle selon l'axe dominant (texture raccordable, pas de couture polaire)
    for (let t = 0; t < n; t += 3) {
      A.fromBufferAttribute(P, t); B.fromBufferAttribute(P, t + 1); C.fromBufferAttribute(P, t + 2);
      N.subVectors(C, B).cross(A.clone().sub(B)); const ax = Math.abs(N.x), ay = Math.abs(N.y), az = Math.abs(N.z);
      for (let k = 0; k < 3; k++) { const p = [A, B, C][k], [u, v] = az >= ax && az >= ay ? [p.x, p.y] : ax >= ay ? [p.y, p.z] : [p.x, p.z]; uv.setXY(t + k, u / 170, v / 170); }
    }
    put('S:ice', g);
  }
  // berceau : anneau d'ancrage et haubans vers le moyeu
  put('S:dark', torus(150, 2.2, 8, 96).translate(0, 0, 884));
  for (let i = 0; i < 16; i++) {
    const a = i / 16 * TAU, r = i % 2 ? 90 : 150, z = 884;
    strut(V3(15 * Math.cos(a), 15 * Math.sin(a), 872), V3(r * Math.cos(a), r * Math.sin(a), z), i % 2 ? 1.1 : 1.4);
    put('S:dark', at(box(8, 8, 22), [r * Math.cos(a), r * Math.sin(a), z + 9], [0, 0, a]));
    if (i % 2 === 0) light([(r + 4.6) * Math.cos(a), (r + 4.6) * Math.sin(a), z + 2], [6, 4.4, 1.6], 1.0, 'steady');
  }
  for (let i = 0; i < 70; i++) { // forages et pompes de fonte sur la face arrière
    const a = rnd() * TAU, r = 30 + rnd() * 190, z = ICE.zc - ICE.rz * Math.sqrt(Math.max(0, 1 - (r / ICE.rx) ** 2)) * 0.72 - 2;
    addI('S:ice:gMetal', mtx([r * Math.cos(a), r * Math.sin(a), Math.min(z, 893) - 3], [0, 0, a], [2 + rnd() * 5, 2 + rnd() * 5, 16]), colOf(METALC, rnd));
  }
  light([156, 0, 884], [0.2, 6, 0.6], 2.6); light([-156, 0, 884], [6, 0.3, 0.15], 2.6); light([0, 156, 884], [8, 8, 8], 2.4, 'strobe', 0); light([0, -156, 884], [8, 8, 8], 2.4, 'strobe', 0.5);

  // ======================== 2. MOYEU AVANT, BOLAS CONTRAROTATIVES ========================
  put('S:dark', rev([[14, 640], [14, 728]], 96));
  put('S:livery', rev([[14, 728], [14, 746]], 128, { region: LV.hub })); // entre les deux bolas : hors de l'ombre de la glace
  put('S:paint', rev([[14, 746], [14, 852], [14, 852], [19, 858], [19, 868], [19, 868], [14, 874]], 96));
  for (const z of [700, 790]) put('S:dark', rev([[14, z - 13], [16, z - 12], [16, z - 12], [16, z + 12], [16, z + 12], [14, z + 13]], 64));
  greebleRing('hub', 0, 0, 14, 642, 684, 70, { pipes: 0.3, w: 2.2, h: 1.1, d: 4, metal: 0.6 });
  greebleRing('hub', 0, 0, 14, 750, 774, 45, { pipes: 0.3, w: 2.2, h: 1.1, d: 4, metal: 0.6 });
  greebleRing('hub', 0, 0, 14, 815, 850, 50, { pipes: 0.2, w: 2.2, h: 1.1, d: 4, metal: 0.6 });
  // ports d'amarrage radiaux + deux traversiers
  for (const a of [0, Math.PI, Math.PI / 2]) {
    const g = rev([[4.6, -0.5], [4.6, 3], [4.6, 3], [6, 3], [6, 3], [6, 5.2], [6, 5.2], [4.8, 5.8], [3.2, 6]], 32);
    put('S:dark', g.applyMatrix4(new THREE.Matrix4().makeRotationY(Math.PI / 2)).applyMatrix4(new THREE.Matrix4().makeRotationZ(a)).translate(18.6 * Math.cos(a), 18.6 * Math.sin(a), 863));
    light([25 * Math.cos(a), 25 * Math.sin(a), 868], [0.3, 5, 0.8], 0.7, 'pulse', a);
  }
  function ferry(m) { // traversier : capsule tronconique + module de service (design original, ~32 m)
    const add = (k, g) => put(k, g.applyMatrix4(m));
    add('S:paint', rev([[0.01, -16], [3.2, -15.6], [4.6, -14], [4.6, 0], [4.6, 0], [5.6, 1], [5.6, 2.5], [4.4, 9], [2.4, 14.5], [1.4, 15.8], [0.01, 16]], 32));
    add('S:livery', rev([[4.62, -9], [4.62, -3]], 32, { region: LV.stripes }));
    add('S:nozzle', rev([[2.6, -20.5], [1.3, -17.5], [0.9, -16]], 16));
    for (const s of [-1, 1]) { add('S:rad', at(box(13, 0.3, 5), [s * 11.3, 0, -8])); add('S:dark', at(box(4, 0.6, 1), [s * 5.6, 0, -8])); }
    const p = V3(0, 3.6, 8.5).applyMatrix4(m), q = new THREE.Quaternion().setFromRotationMatrix(m);
    addI('S:lamp:lamp', new THREE.Matrix4().compose(p, q, V3(2.4, 0.4, 1.4)), new THREE.Color(1.6, 1.8, 2.2));
  }
  ferry(mtx([24.6 + 16, 0, 863], [0, -Math.PI / 2, 0]));
  ferry(mtx([-24.6 - 16, 0, 863], [0, Math.PI / 2, 0]));
  // antenne grand gain à l'arrière du moyeu (+Y)
  {
    put('S:dark', at(rev([[1.4, 0], [1.4, 34]], 16), [0, 13, 655], [-Math.PI / 2, 0, 0]));
    const dish = rev([[0.01, -1.2], [8, 0.2], [14, 2.4], [20, 6.0], [22, 7.6], [22, 7.6], [22, 8.6], [22, 8.6], [16, 5], [9, 1.6], [0.01, 0]], 64);
    const dm = new THREE.Matrix4().compose(V3(0, 50, 655), new THREE.Quaternion().setFromUnitVectors(V3(0, 0, 1), V3(-0.3, 0.55, 0.78).normalize()), V3(1, 1, 1));
    put('S:paint', dish.applyMatrix4(dm));
    for (let i = 0; i < 3; i++) { const a = i / 3 * TAU; strut(V3(18 * Math.cos(a), 18 * Math.sin(a), 5).applyMatrix4(dm), V3(0, 0, 14).applyMatrix4(dm), 0.3); }
    light([0, 48, 655], [6, 0.3, 0.2], 0.9, 'beacon', 1.3);
  }
  const SPIN_R = 220, POD_r = 15, OMEGA = Math.sqrt(9.81 / SPIN_R);
  INFO.spinRadius = SPIN_R; INFO.spinRPM = +(OMEGA * 60 / TAU).toFixed(2);
  const BOLA = [{ grp: 'A', z: 790, a0: 0 }, { grp: 'B', z: 700, a0: Math.PI / 2 }];
  let podN = 0;
  for (const { grp, z, a0 } of BOLA) {
    put(grp + ':dark', rev([[16.2, z - 10], [20, z - 8], [20, z - 8], [20, z + 8], [20, z + 8], [16.2, z + 10]], 64));
    for (const a of [a0, a0 + Math.PI]) {
      const c = Math.cos(a), s = Math.sin(a), t = V3(-s, c, 0), cx = SPIN_R * c, cy = SPIN_R * s;
      // câble en treillis triangulaire, de la bague au module
      const r0 = 20, r1 = SPIN_R - POD_r + 0.5, nseg = 26, dr = (r1 - r0) / nseg, w = 2.4;
      const ch = [[w, 0], [-w * 0.5, w * 0.87], [-w * 0.5, -w * 0.87]].map(([u, v]) => ({ u, v }));
      const P = (r, k) => V3(r * c, r * s, z).addScaledVector(t, ch[k].u).add(V3(0, 0, ch[k].v));
      for (let k = 0; k < 3; k++) strut(P(r0, k), P(r1, k), 0.34, grp + ':main:strut');
      for (let i = 0; i <= nseg; i++) for (let k = 0; k < 3; k++) {
        const r = r0 + i * dr; strut(P(r, k), P(r, (k + 1) % 3), 0.2, grp + ':main:strut');
        if (i < nseg) strut(P(r + ((i + k) % 2 ? dr : 0), k), P(r + ((i + k) % 2 ? 0 : dr), (k + 1) % 3), 0.16, grp + ':main:strut');
      }
      for (const off of [-1, 1]) strut(V3(20 * c, 20 * s, z + off * 7), V3(r1 * c, r1 * s, z + off * 22), 0.3, grp + ':main:strut'); // haubans vers les extrémités du module
      const cab = r0 + 40 + rnd() * 120; addI(grp + ':teth:gPaint', mtx([cab * c, cab * s, z], [0, 0, a - Math.PI / 2], [6, 4, 6]), new THREE.Color(0.78, 0.75, 0.68));
      // module habité, axe parallèle à Z
      const sec = K.latheAngle(a) - 0.19, i = podN++;
      put(grp + ':hab', rev([[0.01, z - 40], [6, z - 39], [10.5, z - 37], [13.6, z - 34], [15, z - 30]], 64).translate(cx, cy, 0));
      put(grp + ':hab', rev([[15, z + 30], [13.6, z + 34], [10.5, z + 37], [6, z + 39], [0.01, z + 40]], 64).translate(cx, cy, 0));
      put(grp + ':hab', rev([[15, z - 30], [15, z + 30]], 58, { phi0: sec + 0.38, phiLen: TAU - 0.38 }).translate(cx, cy, 0));
      put(grp + ':livery', rev([[15, z - 30], [15, z + 30]], 6, { phi0: sec, phiLen: 0.38, region: LV.pod(i), swap: true, flipV: true }).translate(cx, cy, 0));
      for (const dz of [-20, 0, 20]) put(grp + ':dark', rev([[15, z + dz - 1], [16.4, z + dz - 0.8], [16.4, z + dz - 0.8], [16.4, z + dz + 0.8], [16.4, z + dz + 0.8], [15, z + dz + 1]], 64).translate(cx, cy, 0));
      put(grp + ':dark', at(box(8, 5, 12), [(SPIN_R - POD_r - 1.5) * c, (SPIN_R - POD_r - 1.5) * s, z], [0, 0, a]));
      for (const sd of [-1, 1]) put(grp + ':rad', at(box(0.4, 16, 40), [cx + t.x * sd * (POD_r + 9), cy + t.y * sd * (POD_r + 9), z], [0, 0, a]));
      for (const sd of [-1, 1]) strut(V3(cx, cy, z).addScaledVector(t, sd * POD_r), V3(cx, cy, z).addScaledVector(t, sd * (POD_r + 1.2)), 0.8, grp + ':main:strut');
      greebleRing('pod', cx, cy, POD_r, z - 28, z + 28, 80, { grp, skip: b => Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a))) < 0.3, metal: 0.3, h: 1.2, pal: GRP });
      light([cx + (POD_r + 1.4) * c, cy + (POD_r + 1.4) * s, z], [6, 3, 0.6], 2.2, 'beacon', i * 0.25, grp);
      light([cx, cy, z + 40.6], [8, 8, 8], 1.4, 'strobe', i * 0.3, grp);
    }
  }

  // ======================== 3. POUTRE TRIANGULAIRE + TRAIN DE CONTENEURS ========================
  const SPZ0 = -890, SPZ1 = 640, SPW = 9.5;
  K.truss(3, SPW, SPZ0, SPZ1, 102, 1.0, 0.5, 0.42);
  put('S:paint', rev([[3, SPZ0], [3, SPZ1]], 24));
  for (const a of [Math.PI / 6, Math.PI * 5 / 6, -Math.PI / 2]) put('S:foil', rev([[0.9, SPZ0], [0.9, SPZ1]], 12).translate(5.2 * Math.cos(a), 5.2 * Math.sin(a), 0));
  const Rc = 12.6, cell = 13.3 * Math.sqrt(3), HEX = [];
  for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; HEX.push([cell * Math.cos(a), cell * Math.sin(a), 1]); }
  for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; HEX.push([2 * cell * Math.cos(a), 2 * cell * Math.sin(a), 2]); const b = a + Math.PI / 6; HEX.push([13.3 * 3 * Math.cos(b), 13.3 * 3 * Math.sin(b), 2]); }
  const CANC = ['#c9c4b8', '#7d2f24', '#2e5866', '#a87a34', '#5d6b4c', '#8e8d88', '#384a63', '#b8b2a2', '#6a3a52'].map(h => new THREE.Color(h));
  const NCL = 8, CL = 105, GAP = 30;
  const clusters = [];
  for (let k = 0; k < NCL; k++) {
    const z1 = 600 - k * (CL + GAP), z0 = z1 - CL, zc = (z0 + z1) / 2; clusters.push([z0, z1]);
    for (const [x, y, ring] of HEX) {
      if (ring === 2 && rnd() < 0.1) continue;
      addI('S:cargo:can', new THREE.Matrix4().compose(V3(x, y, zc), new THREE.Quaternion(), V3(Rc, Rc, CL - 4)), pick(rnd, CANC).clone().multiplyScalar(0.82 + rnd() * 0.3));
    }
    for (const z of [z0, z1]) { // cadres d'écartement aux extrémités
      put('S:dark', torus(70, 1.3, 6, 6).rotateZ(Math.PI / 6).translate(0, 0, z));
      for (let j = 0; j < 6; j++) { const a = Math.PI / 6 + j * Math.PI / 3; strut(V3(10 * Math.cos(a), 10 * Math.sin(a), z), V3(69 * Math.cos(a), 69 * Math.sin(a), z), 0.9); }
      for (let j = 0; j < 6; j++) { const a = j * Math.PI / 3; put('S:dark', at(box(3.4, 3.4, 3.4), [70 * Math.cos(a + Math.PI / 6) * 0.97, 70 * Math.sin(a + Math.PI / 6) * 0.97, z])); }
    }
    for (let j = 0; j < 6; j++) { const a = Math.PI / 6 + j * Math.PI / 3; put('S:dark', at(box(2, 2, CL), [68 * Math.cos(a), 68 * Math.sin(a), zc], [0, 0, a])); }
  }
  // nœuds de section entre les blocs (plaques numérotées, feux)
  for (let k = 0; k < NCL; k++) {
    const z = clusters[k][1] + (k === 0 ? 20 : GAP / 2);
    put('S:livery', at(boxRegion(30, 30, 5, LV.sec(k), [0, 1, 2, 3], LV.plain), [0, 0, z]));
    for (const a of [Math.PI / 4, -Math.PI / 4, Math.PI * 3 / 4, -Math.PI * 3 / 4]) light([21.5 * Math.cos(a), 21.5 * Math.sin(a), z + 2.8], [5, 3.6, 1.2], 0.7);
    for (let j = 0; j < 10; j++) { const b = rnd() * TAU, rr = 6 + rnd() * 8; addI('S:spine:gMetal', mtx([rr * Math.cos(b), rr * Math.sin(b), z + (j % 2 ? 3.2 : -3.2)], [0, 0, b], [1 + rnd() * 2.5, 1 + rnd() * 2.5, 1.6]), colOf(METALC, rnd)); }
  }
  for (let z = SPZ0 + 20; z < SPZ1 - 20; z += 50) for (const a of [Math.PI / 2, Math.PI * 7 / 6, Math.PI * 11 / 6]) {
    if (rnd() < 0.4) continue; addI('S:spine:gMetal', mtx([(SPW - 1.8) * Math.cos(a), (SPW - 1.8) * Math.sin(a), z + 12], [0, 0, 0], [1, 1, 18 + rnd() * 8]), colOf(METALC, rnd));
  }

  // ======================== 4. RADIATEURS TRAPÉZOÏDAUX (trois ailes à 120°) ========================
  const RZ0 = -500, RZ1 = -820, RTZ0 = -560, RTZ1 = -760;
  function fin(a, span) {
    const root = 12, nS = 7, sl = (span - (nS - 1)) / nS, rot = new THREE.Matrix4().makeRotationZ(a), nL = 4;
    for (let i = 0; i < nS; i++) {
      const x0 = root + i * (sl + 1), f = (i + 0.5) / nS, za = RZ0 + (RTZ0 - RZ0) * f, zb = RZ1 + (RTZ1 - RZ1) * f, ll = (za - zb - (nL - 1) * 1.2) / nL;
      for (let j = 0; j < nL; j++) {
        const zc = za - j * (ll + 1.2) - ll / 2, g = new THREE.BoxGeometry(sl, 0.6, ll), pos = g.attributes.position, uv = g.attributes.uv;
        g.translate(x0 + sl / 2, 0, zc);
        const zAt = x => RZ1 + (RTZ1 - RZ1) * (x - root) / span, zFr = x => RZ0 + (RTZ0 - RZ0) * (x - root) / span;
        if (j === nL - 1) K.slantBack(g, zAt, zc + ll / 2);
        if (j === 0) { for (let v = 0; v < pos.count; v++) if (pos.getZ(v) > zc - ll / 2 + 1e-3) pos.setZ(v, zFr(pos.getX(v))); g.computeVertexNormals(); }
        for (let v = 0; v < pos.count; v++) uv.setXY(v, (pos.getX(v) - root) / span, pos.getZ(v) / 64);
        put('S:rad', g.applyMatrix4(rot));
      }
      if (i > 0) put('S:dark', at(box(1.4, 1.2, za - zb + 2), [x0 - 0.5, 0, (za + zb) / 2]).applyMatrix4(rot));
    }
    put('S:dark', at(box(1.8, 1.6, RTZ0 - RTZ1 + 2), [root + span + 0.6, 0, (RTZ0 + RTZ1) / 2]).applyMatrix4(rot));
    put('S:foil', rev([[2.4, RZ1 - 4], [2.4, RZ0 + 4]], 20).translate(root - 1, 0, 0).applyMatrix4(rot));
    for (const z of [-560, -760]) strut(V3(SPW * 0.5, 0, z).applyMatrix4(rot), V3(root + span * 0.5, 1, z + 12).applyMatrix4(rot), 0.5);
    return V3(root + span + 2, 0, (RTZ0 + RTZ1) / 2).applyMatrix4(rot);
  }
  const tips = [fin(Math.PI / 2, 170), fin(Math.PI * 7 / 6, 170), fin(-Math.PI / 6, 170)];
  light(tips[0].toArray(), [8, 8, 8], 2.4, 'strobe', 0.2); light(tips[1].toArray(), [6, 0.3, 0.15], 2.4); light(tips[2].toArray(), [0.2, 6, 0.6], 2.4);

  // ======================== 5. MAGASIN DE CHARGES + CADRE DE POUSSÉE (z -900 – -830) ========================
  put('S:dark', rev([[22, -852], [22, -838], [9.5, -832]], 96));
  put('S:livery', rev([[22, -859], [22, -852]], 128, { region: LV.mag }));
  put('S:dark', rev([[22, -884], [22, -859]], 96));
  put('S:dark', rev([[22, -898], [26, -896], [26, -884], [22, -884]], 96));
  for (let k = 0; k < 6; k++) { // tambours de charges
    const a = k * Math.PI / 3, cx = 44 * Math.cos(a), cy = 44 * Math.sin(a);
    put('S:paint', rev([[0.01, -888], [7, -886], [9, -882], [9, -846], [7, -842], [0.01, -840]], 40).translate(cx, cy, 0));
    put('S:livery', rev([[9.05, -872], [9.05, -866]], 40, { region: LV.stripes }).translate(cx, cy, 0));
    strut(V3(cx * 0.5, cy * 0.5, -864), V3(cx * 0.8, cy * 0.8, -864), 1.6, 'S:main:foilpipe');
    greebleRing('stern', cx, cy, 9, -880, -848, 20, { pal: GRP });
  }
  put('S:dark', torus(84, 3.2, 8, 6).rotateZ(Math.PI / 6).translate(0, 0, -900));
  for (let k = 0; k < 12; k++) { const a = k / 12 * TAU, ring = V3(84 * Math.cos(a), 84 * Math.sin(a), -900); strut(V3(20 * Math.cos(a), 20 * Math.sin(a), -848), ring, 1.6); strut(ring, V3(28 * Math.cos(a + 0.26), 28 * Math.sin(a + 0.26), -892), 1.2); }
  put('S:dark', rev([[3.4, -1006], [3.4, -880]], 24)); // tube d'éjection
  greebleRing('stern', 0, 0, 22, -896, -862, 90, { pipes: 0.3, pal: GRP });

  // ======================== 6. AMORTISSEURS + PLAQUE DE POUSSÉE (groupe mobile P) ========================
  const PIST = []; for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + k * Math.PI / 3; PIST.push([62 * Math.cos(a), 62 * Math.sin(a), a]); }
  for (const [x, y] of PIST) { // cylindres fixes (second étage)
    put('S:nozzle', rev([[6.4, -946], [6.4, -906], [6.4, -906], [4.2, -903]], 32).translate(x, y, 0));
    strut(V3(x, y, -902), V3(x * 1.3, y * 1.3, -900), 2.2);
  }
  for (const [x, y] of PIST) put('P:piston', rev([[3.2, -966], [3.2, -944]], 24).translate(x, y, 0));
  put('P:dark', torus(64, 3.6, 8, 6).rotateZ(Math.PI / 6).translate(0, 0, -966));          // plateau intermédiaire
  for (const [x, y, a] of PIST) put('P:dark', at(box(14, 14, 4), [x, y, -966], [0, 0, a]));
  put('P:bag', torus(78, 7.5, 16, 96).translate(0, 0, -975.5));                                // coussins (premier étage)
  put('P:bag', torus(40, 6, 14, 72).translate(0, 0, -974));
  put('P:plate', rev([[140, -990], [140, -986], [140, -986], [120, -983], [60, -979], [20, -977.2], [0.01, -976.6]], 192));
  put('P:plateHot', rev([[0.01, -1004], [30, -1003], [80, -999], [130, -993], [140, -990]], 192, { voff: 0 }));
  put('P:hot', torus(4.2, 0.9, 8, 32).translate(0, 0, -1004.3));
  for (let i = 0; i < 24; i++) { const a = i / 24 * TAU; addI('P:plate:gMetal', mtx([136 * Math.cos(a), 136 * Math.sin(a), -985.6], [0, 0, a], [6, 4, 2]), new THREE.Color(0.3, 0.3, 0.32)); }
  for (let i = 0; i < 8; i++) { const a = i / 8 * TAU + 0.2; light([141.2 * Math.cos(a), 141.2 * Math.sin(a), -988], [8, 8, 8], 2.4, i % 2 ? 'strobe' : 'beacon', i * 0.12, 'P'); }
  // RCS : moyeu avant et cadre de poussée
  const rcsSites = [];
  for (let k = 0; k < 4; k++) { const a = Math.PI / 4 + k * Math.PI / 2; rcsSites.push(['hub', 14.8 * Math.cos(a), 14.8 * Math.sin(a), 648, a], ['stern', 87 * Math.cos(a), 87 * Math.sin(a), -900, a], ['ice', 150 * Math.cos(a), 150 * Math.sin(a), 893, a]); }
  for (const [sec, x, y, z, a] of rcsSites) {
    addI(`S:${sec}:rcs`, mtx([x, y, z], [0, 0, a], [4, 4, 4]), new THREE.Color(0.78, 0.75, 0.68));
    const t = V3(-Math.sin(a), Math.cos(a), 0);
    for (const d of [t, t.clone().negate(), V3(0, 0, 1), V3(0, 0, -1)]) addI(`S:${sec}:bell`, new THREE.Matrix4().compose(V3(x, y, z).addScaledVector(d, 2.9), new THREE.Quaternion().setFromUnitVectors(V3(0, 1, 0), d), V3(1.5, 1.5, 1.5)), new THREE.Color(0.3, 0.3, 0.3));
  }
  // impulsion : éclair + disque de plasma derrière la plaque (masqués au repos)
  const flash = new THREE.Group(); flash.name = 'impulsion'; flash.visible = false;
  const fBall = new THREE.Mesh(sphere(1, 32, 16), MAT.flash), fDisc = new THREE.Mesh(new THREE.CircleGeometry(1, 64).rotateX(Math.PI), shipMatClone());
  fBall.position.z = -1070; fDisc.position.z = -1008; fBall.frustumCulled = fDisc.frustumCulled = false; fBall.renderOrder = fDisc.renderOrder = 10;
  flash.add(fBall, fDisc);
  function shipMatClone() { return K.shipMat({ name: 'impulsion-disque', color: 0x000000, rough: 1, metal: 0, emi: tRadial, emiRep: [1, 1], emiCol: [1, 0.7, 0.45], emiI: 0, env: 0, transparent: true, side: THREE.DoubleSide }); }
  K.progress(0.5, 'Fusion des géométries');

  // ------------------------------------------------------------------ assemblage
  const structure = new THREE.Group(); structure.name = 'structure';
  const bolaA = new THREE.Group(); bolaA.name = 'bola-A';
  const bolaB = new THREE.Group(); bolaB.name = 'bola-B';
  const pusher = new THREE.Group(); pusher.name = 'plaque';
  K.group.add(structure, bolaA, bolaB, pusher, flash);
  const hexGeo = new THREE.CylinderGeometry(1, 1, 1, 6, 1, false).rotateX(Math.PI / 2); K.own.geo.add(hexGeo);
  K.assemble({
    MAT, parents: { S: structure, A: bolaA, B: bolaB, P: pusher },
    secZ: { ice: 900, hub: 720, pod: 745, teth: 745, spine: 0, stern: -880, plate: -985 },
    lod: { greeble: 2800, rcs: 5000, light: 3200, lightScale: 6 },
    types: { can: { geo: hexGeo, mat: MAT.can } },
  });
  K.progress(0.58, 'Chargement des textures photo');

  // ------------------------------------------------------------------ animation
  let thrust = 0, lastPulse = -1e9, nextPulse = 0;
  function update(t) {
    bolaA.rotation.z = OMEGA * t; bolaB.rotation.z = -OMEGA * t;
    K.updateLights(t);
    // une impulsion toutes les 0,9 à 2,5 s selon la poussée
    if (thrust > 0.01) { if (t >= nextPulse || t < lastPulse) { lastPulse = t; nextPulse = t + 2.5 - 1.6 * thrust; } }
    const dt = t - lastPulse, on = thrust > 0.01 && dt >= 0 && dt < 0.45;
    flash.visible = on;
    if (on) {
      const e = Math.exp(-dt * 14);
      fBall.scale.setScalar(12 + 90 * Math.sqrt(dt / 0.45)); fBall.material.emissiveIntensity = 26 * e * (0.6 + 0.4 * thrust);
      fDisc.scale.setScalar(30 + 260 * Math.sqrt(dt / 0.45)); fDisc.material.emissiveIntensity = 7 * Math.exp(-dt * 7);
    }
    const heat = thrust > 0.01 && dt >= 0 ? Math.exp(-dt * 2.2) : 0;
    MAT.plateHot.emissiveIntensity = 6 * heat + 0.25 * thrust;
    MAT.hot.emissiveIntensity = 3 + 4 * heat;
    // course des amortisseurs : compression rapide puis retour amorti
    pusher.position.z = thrust > 0.01 && dt >= 0 ? 9 * Math.sin(Math.min(dt, 1.2) / 1.2 * Math.PI) * Math.exp(-dt * 1.2) : 0;
  }
  update(0);

  return {
    group: K.group, update, dispose: K.dispose, ready: K.ready,
    setThrust(x) { thrust = Math.max(0, Math.min(1, x)); },
    stats: K.stats, materials: MAT, info: INFO,
  };
}
