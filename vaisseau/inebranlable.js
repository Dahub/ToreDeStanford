// ============================================================================
//  INÉBRANLABLE — porte-vaisseaux de ligne, vaisseau amiral de la Marine Confédérale d'Ashar (design original)
//  Immatriculation PVL 01 · classe Inébranlable · 3 000 m
//
//  buildInebranlable({THREE, ANISO, onProgress, texBase, atelier}) → {group, update(t), dispose(), ready, setThrust, stats, info}
//  · mètres ; axe long +Z (proue en +Z) ; z de −1 505 (tuyères) à +1 480 (bouche du canon spinal)
//  · tête-marteau blindée, cou étranglé, dorsale avec pont de commandement blindé et CIC arrière
//  · canon spinal : quille ventrale ceinte de 36 bobines d'accélérateur, bouche Ø 68 m à la proue
//  · deux nacelles-hangars sur pylônes en flèche : bouche de catapultage à l'avant, pont d'appontage à l'arrière
//  · 16 tourelles doubles (batterie principale), 22 tourelles secondaires, ~370 PDC, tubes lance-torpilles, silos
//  · bloc propulsif : 4 tuyères principales Ø 140 m + 3 auxiliaires ; 4 radiateurs blindés en X
// ============================================================================
import { getAtelier, sec, secLerp, inset, faceAt, rosterIndex, vec, loft as loftGB } from './kit-mil.js';
const { add, mul, sub, nrm, cross, dot } = vec;

export function buildInebranlable({ THREE, ANISO = 8, onProgress, texBase, atelier, key = 'inebranlable', seed = 101 } = {}) {
  const A = atelier ? (atelier.refs++, atelier) : getAtelier({ THREE, ANISO, onProgress, texBase });
  const F = A.forge({ name: 'Inébranlable', seed, uvS: 128 });
  const { rnd, V3, light, turret, decal, plates, engine, rcs, addI, put, gb } = F;
  const LV = A.LV, ri = rosterIndex(key), R = A.ROSTER[ri];
  const INFO = {
    name: R.name.charAt(0) + R.name.slice(1).toLowerCase(), registry: `${R.code} ${R.num}`, operator: A.NAVY.name,
    role: 'Porte-vaisseaux de ligne (vaisseau amiral)', length: 2985,
    focus: { center: [0, -10, 0], radius: 1560, minDist: 260 },
  };
  const SINK = 3, PLATE_S = 96;
  const secOf = P => P[2] > 950 ? 'bow' : P[2] > 250 ? 'fwd' : P[2] > -500 ? 'mid' : P[2] > -1050 ? 'aft' : 'eng';
  const mix = (k, i, P, r) => { // choix du blindage : ceintures de bronze régulières, rares plaques de machinerie
    const z = P[2], x = r(), belt = ((z % 380) + 380) % 380 < 34;
    if (z < -1030) return x < 0.55 ? 'bronze' : 'armor';
    if (belt) return x < 0.85 ? 'bronze' : 'armor';
    if (z > 1020) return x < 0.1 ? 'bronze' : 'armor';
    return x < 0.01 ? 'dark' : 'armor';
  };
  const body = (secs, po = {}, lo = {}) => {
    // coque profonde très en retrait (pas de conflit de profondeur avec les plaques, même à 10 km) ; plaques enfoncées de « sink »
    const sink = po.sink ?? SINK, deep = po.deep ?? 16;
    F.loft(lo.mat || 'deep', secs.map(s => inset(s, deep)), lo);
    return plates(secs, { sink, secOf, mat: mix, plateS: PLATE_S, ...po });
  };
  // repère d'un point de coque : arête k, cote z, fraction s, posé à h mètres au-dessus de la surface
  const on = (secs, k, z, s, h = 0) => { const f = faceAt(secs, k, z, s); return { ...f, Q: add(f.P, mul(f.en, h)) }; };

  // ======================== COQUE PRINCIPALE ========================
  const H = [
    sec(-1400, { w: 240, wt: 170, wb: 160, ht: 150, hs: 95, hb: -165, hbs: -100 }),
    sec(-1330, { w: 255, wt: 185, wb: 175, ht: 160, hs: 100, hb: -175, hbs: -105 }),
    sec(-1080, { w: 255, wt: 185, wb: 175, ht: 160, hs: 100, hb: -175, hbs: -105 }),
    sec(-1020, { w: 220, wt: 150, wb: 140, ht: 140, hs: 85, hb: -150, hbs: -90 }),
    sec(-700, { w: 200, wt: 130, wb: 120, ht: 125, hs: 75, hb: -140, hbs: -80 }),
    sec(300, { w: 190, wt: 120, wb: 112, ht: 120, hs: 72, hb: -135, hbs: -78 }),
    sec(820, { w: 165, wt: 100, wb: 90, ht: 110, hs: 65, hb: -125, hbs: -72 }),
    sec(940, { w: 150, wt: 90, wb: 80, ht: 102, hs: 60, hb: -118, hbs: -68 }),
    sec(1030, { w: 200, wt: 130, wb: 120, ht: 128, hs: 76, hb: -150, hbs: -88 }),
    sec(1200, { w: 215, wt: 140, wb: 125, ht: 135, hs: 80, hb: -158, hbs: -92 }),
    sec(1320, { w: 185, wt: 110, wb: 100, ht: 115, hs: 62, hb: -140, hbs: -78 }),
    sec(1400, { w: 110, wt: 60, wb: 60, ht: 72, hs: 30, hb: -100, hbs: -50 }),
  ];
  const at = z => { let i = 0; while (i < H.length - 2 && H[i + 1].z < z) i++; return secLerp(H[i], H[i + 1], z); };
  const deckY = z => at(z).p[2][1], botY = z => at(z).p[6][1], sideX = z => at(z).p[0][0], wt = z => at(z).p[2][0], wb = z => at(z).p[7][0];
  K_progress(0.55, 'Inébranlable : coque');
  function K_progress(p, m) { A.K.progress(p, m); }

  // --------- marquages, tubes et silos (réservés avant le blindage)
  for (const s of [1, -1]) {
    const k = s > 0 ? 0 : 4; // flanc vertical bâbord (+X) / tribord (−X)
    const fr = z => (y) => { const S0 = at(z), y0 = S0.p[0][1], y1 = S0.p[1][1]; const t = (y - y0) / (y1 - y0); return s > 0 ? t : 1 - t; };
    // grand numéro et rangées de tubes lance-torpilles sur la tête
    { const f = on(H, k, 1140, fr(1140)(18)); decal(f.P, f.en, [0, 1, 0], 92, 92, LV.num(ri), 3, { sink: SINK }); }
    for (const y of [-52, -74]) { const f = on(H, k, 1200, fr(1200)(y)); decal(f.P, f.en, [0, 1, 0], 190, 16, LV.tubes, 3, { sink: SINK, mat: 'livery' }); }
    // nom sur le flanc avant
    { const f = on(H, k, 560, fr(560)(4)); decal(f.P, f.en, [0, 1, 0], 330, 41, LV.name(ri), 2.5, { sink: SINK }); }
    { const f = on(H, k, 330, fr(330)(4)); decal(f.P, f.en, [0, 1, 0], 64, 64, LV.emblem, 2.5, { sink: SINK }); }
    // rangées de hublots
    for (const [z, y] of [[760, 40], [-200, 45], [-420, 45], [80, -40]]) { const f = on(H, k, z, fr(z)(y)); decal(f.P, f.en, [0, 1, 0], 140, 9, LV.bridge, 2, { sink: SINK }); }
    // bandes de danger autour des sas de quille
    { const f = on(H, k, -900, fr(-900)(-55)); decal(f.P, f.en, [0, 1, 0], 120, 6, LV.haz, 2, { sink: SINK }); }
  }
  // numéro de pont (lisible depuis l'arrière), silos sur la tête et à l'arrière
  { const f = on(H, 2, 1250, 0.5); decal(f.P, f.en, [0, 0, 1], 120, 120, LV.num(ri), 3, { sink: SINK }); }
  for (const [x, z] of [[-75, 1110], [75, 1110], [-70, 1330], [70, 1330], [-95, -860], [95, -860], [-95, -940], [95, -940]]) {
    const f = on(H, 2, z, 0.5 - x / (2 * wt(z))); decal(f.P, f.en, [0, 0, 1], 46, 46, LV.vls, 2.5, { sink: SINK });
  }
  // bandes de danger sur le pont arrière du bloc moteur
  { const f = on(H, 2, -1200, 0.5); decal(f.P, f.en, [0, 0, 1], 300, 10, LV.haz, 2, { sink: SINK }); }
  { const f = on(H, 6, -1200, 0.5); decal(f.P, f.en, [0, 0, 1], 300, 10, LV.haz, 2, { sink: SINK }); }

  // --------- tourelles (batterie principale dorsale et ventrale)
  const plateTop = 2.6;
  for (const z of [720, 580, -200, -340]) for (const x of [-80, 80]) {
    const f = on(H, 2, z, 0.5 - x / (2 * wt(z)), plateTop);
    turret('main', f.Q, f.en, [0, 0, 1], 46, { battery: 'A', arc: Math.PI * 0.9, out: [x, 0, 0] });
  }
  for (const z of [-250, -420]) for (const x of [-86, 86]) {
    const f = on(H, 6, z, 0.5 + x / (2 * wb(z)), plateTop);
    turret('main', f.Q, f.en, [0, 0, 1], 46, { battery: 'B', arc: Math.PI * 0.8, out: [x, 0, 0] });
  }
  // tourelles secondaires sur les chanfreins
  for (const k of [1, 3]) for (const z of [890, 760, 450, 100, -250, -520, -820]) { const f = on(H, k, z, 0.5, plateTop); turret('sec', f.Q, f.en, [0, 0, 1], 22, { sec: 'mid', lod: 7000, out: [k === 1 ? 1 : -1, 0, 0] }); }
  for (const k of [5, 7]) for (const z of [700, 300, -100, -560]) { const f = on(H, k, z, 0.5, plateTop); turret('sec', f.Q, f.en, [0, 0, 1], 22, { sec: 'mid', lod: 7000, out: [k === 7 ? 1 : -1, 0, 0] }); }
  // PDC aux arêtes de la coque
  const pdcAlong = (secs, z0, z1, step, size, corners, jitter = 0.35) => {
    for (const k of corners) for (let z = z0; z <= z1; z += step * (1 - jitter / 2 + rnd() * jitter)) {
      const n = secs[0].p.length, a = on(secs, k, z, 0.0), b = on(secs, (k - 1 + n) % n, z, 1.0);
      const up = nrm(add(a.en, b.en)), Q = add(a.P, mul(up, plateTop + 0.5));
      turret('pdc', Q, up, [0, 0, 1], size, { sec: secOf(Q) });
    }
  };
  pdcAlong(H, -1380, 1380, 95, 7, [0, 1, 2, 3, 4, 5, 6, 7]);

  // --------- coque et blindage
  body(H, { pu: 26, pv: 42, thick: [1.4, 3.2], gap: 1.2, greeble: 0.05, gSize: 3.5, bevel: 1.2 }, { capBack: true, capFront: true });
  // face de proue : plaques en grille + bouche du canon spinal
  {
    const S0 = H[H.length - 1], z = S0.z, inside = (x, y) => { // polygone convexe
      const n = S0.p.length; for (let k = 0; k < n; k++) { const a = S0.p[k], b = S0.p[(k + 1) % n]; if ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) < 0) return false; } return true; };
    for (let x = -100; x < 100; x += 20) for (let y = -95; y < 70; y += 18) {
      const cx = x + 10, cy = y + 9;
      if (!(inside(x + 1, y + 1) && inside(x + 19, y + 1) && inside(x + 19, y + 17) && inside(x + 1, y + 17))) continue;
      if (Math.hypot(cx, cy + 30) < 44) continue;
      const th = 3 + rnd() * 3, l = 0.93 + rnd() * 0.14;
      gb(rnd() < 0.25 ? 'bronze' : 'armor').slab([cx, cy, z - SINK], [1, 0, 0], [0, 1, 0], [0, 0, 1], 18.6, 16.6, th + SINK, { bevel: 1, ou: rnd() * 16, ov: rnd() * 16, col: [l, l, l] });
    }
  }
  // canon spinal : manchon, bouche, rails
  {
    const oct = (z, r, yc = -30) => ({ z, p: Array.from({ length: 8 }, (_, k) => { const a = k / 8 * Math.PI * 2 + Math.PI / 8; return [Math.cos(a) * r, yc + Math.sin(a) * r]; }) });
    F.loft('dark', [oct(1395, 36), oct(1430, 36), oct(1430, 30), oct(1460, 30)], {});
    F.loft('bronze', [oct(1455, 34), oct(1480, 34)], { capFront: false });
    F.loft('dark', [oct(1478, 22), oct(1478, 33.9)], {}); // couronne
    put('S:dark', new THREE.CircleGeometry(22, 32).translate(0, -30, 1440));        // fond de bouche (sombre)
    F.loft('dark', [oct(1440, 22), oct(1478, 22)], { inward: true });
    for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + Math.PI / 4; gb('armor').slab([Math.cos(a) * 30, -30 + Math.sin(a) * 30, 1400], [-Math.sin(a), Math.cos(a), 0], [0, 0, 1].map(v => v), [Math.cos(a), Math.sin(a), 0], 10, 70, 8, { bevel: 1.5 }); }
    for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; light([Math.cos(a) * 40, -30 + Math.sin(a) * 40, 1462], [6, 0.4, 0.2], 1.6, 'beacon', k * 0.125); }
  }
  // quille du canon et bobines d'accélérateur
  {
    const K0 = [];
    for (const z of [-620, -560, 960, 1040]) {
      const hb = botY(Math.min(z, 1030)), d = z < -600 || z > 1000 ? 0.5 : 1;
      K0.push(sec(z, { w: 36 * d + 4, wt: 36 * d + 4, wb: 24 * d + 4, ht: hb + 14, hs: hb + 10, hb: hb - 52 * d, hbs: hb - 36 * d }));
    }
    body(K0, { pu: 14, pv: 18, thick: [1.2, 2.5], gap: 0.8, mat: () => 'dark', sink: 3, deep: 9, edges: k => k !== 2 && k !== 1 && k !== 3 }, {});
    for (let z = 80; z <= 990; z += 26) {
      const yc = botY(z) - 22;
      addI('S:fwd:coil', F.mtx([0, yc, z], [0, 0, 0], [66, 66, 56]), new THREE.Color(0.95, 0.9, 0.82));
    }
    for (let z = 120; z <= 980; z += 104) light([0, botY(z) - 90, z], [1, 2.2, 4.5], 1.4, 'pulse', z / 1000);
  }

  // ======================== DORSALE, PONT DE COMMANDEMENT, CIC ========================
  {
    const SP = [];
    for (const z of [-960, -900, 860, 920]) { const d = deckY(z), e = z < -930 || z > 890 ? 0.4 : 1; SP.push(sec(z, { w: 40, wt: 26, wb: 40, ht: d + 6 + 30 * e, hs: d + 6 + 18 * e, hb: d - 6, hbs: d - 4 })); }
    body(SP, { pu: 14, pv: 24, thick: [1.2, 2.6], gap: 1, sink: 3, deep: 10, greeble: 0.08, edges: k => k < 5, mat: (k, i, P, r) => r() < 0.12 ? 'bronze' : 'armor' }, {});
    const spineTop = z => deckY(z) + 36;
    // pont de commandement
    const B = [];
    for (const [z, h, w, wtp] of [[160, 50, 52, 40], [320, 50, 54, 42], [362, 26, 44, 30]]) { const s0 = spineTop(z); B.push(sec(z, { w, wt: wtp, wb: w, ht: s0 + h, hs: s0 + h * 0.72, hb: s0 - 8, hbs: s0 - 6 })); }
    body(B, { pu: 9, pv: 12, thick: [1, 2.2], gap: 0.6, sink: 2, deep: 7, edges: k => k < 5, mat: (k, i, P, r) => r() < 0.2 ? 'bronze' : 'armor' }, { capBack: true });
    { const f = on(B, 2, 341, 0.5); decal(f.P, f.en, [0, 1, 0.4], 64, 14, LV.bridge, 1.5, { sink: 2 }); }
    for (const k of [0, 4]) { const f = on(B, k, 260, 0.62); decal(f.P, f.en, [0, 1, 0], 140, 9, LV.bridge, 1.2, { sink: 2 }); }
    // mât et antennes
    const mz = 175, my = spineTop(mz) + 50;
    F.addI('S:main:strut', F.A.K.strutM(V3(0, my, mz), V3(0, my + 70, mz - 10), 2.2), new THREE.Color(0.5, 0.5, 0.5));
    for (const s of [-1, 1]) F.addI('S:main:strut', F.A.K.strutM(V3(0, my + 40, mz - 6), V3(s * 26, my + 52, mz - 8), 0.9), new THREE.Color(0.6, 0.6, 0.6));
    light([0, my + 71, mz - 10], [9, 9, 9], 2.6, 'strobe', 0); light([-26, my + 52, mz - 8], [6, 0.3, 0.2], 1.8, 'beacon', 0.2); light([26, my + 52, mz - 8], [6, 0.3, 0.2], 1.8, 'beacon', 0.7);
    // CIC arrière
    const C = [];
    for (const [z, h] of [[-860, 34], [-740, 34], [-712, 18]]) { const s0 = spineTop(z); C.push(sec(z, { w: 44, wt: 32, wb: 44, ht: s0 + h, hs: s0 + h * 0.7, hb: s0 - 8, hbs: s0 - 6 })); }
    body(C, { pu: 9, pv: 12, thick: [1, 2.2], gap: 0.6, sink: 2, deep: 7, edges: k => k < 5 }, { capBack: true });
    { const f = on(C, 2, -726, 0.5); decal(f.P, f.en, [0, 1, 0.3], 52, 10, LV.bridge, 1.2, { sink: 2 }); }
    for (let z = -820; z <= 800; z += 270) light([0, spineTop(z) + 4, z], [6, 0.3, 0.2], 2.2, 'beacon', (z + 1000) / 700);
    // PDC sur la dorsale
    pdcAlong(SP, -880, 840, 120, 6, [1, 4]);
  }

  // ======================== NACELLES-HANGARS SUR PYLÔNES ========================
  const NX = 425, NY = -40;
  for (const s of [1, -1]) {
    const x0 = s * NX;
    const N = [[-640, 0.9], [-600, 1], [400, 1], [480, 0.9]].map(([z, k]) => sec(z, { w: 88 * k, wt: 62 * k, wb: 58 * k, ht: 62 * k, hs: 30 * k, hb: -58 * k, hbs: -26 * k, x0, y0: NY }));
    const IN = z => sec(z, { w: 58, wt: 52, wb: 58, ht: 34, hs: 30, hb: -40, hbs: -38, x0, y0: NY });
    // bouches : réserver avant le blindage
    body(N, { pu: 22, pv: 36, thick: [1.3, 3], gap: 1.1, greeble: 0.05, gSize: 3 }, {});
    // faces avant/arrière en couronne, tunnels éclairés
    for (const [zf, zb, dir] of [[480, 262, 1], [-640, -420, -1]]) {
      const O = inset(N[dir > 0 ? 3 : 0], SINK), I = IN(zf), G = gb('armor');
      for (let k = 0; k < 8; k++) {
        const k2 = (k + 1) % 8, a = [...O.p[k], zf], b = [...O.p[k2], zf], c = [...I.p[k2], zf], d = [...I.p[k], zf];
        G.quad(a, b, c, d, [[a[0] / 128, a[1] / 128], [b[0] / 128, b[1] / 128], [c[0] / 128, c[1] / 128], [d[0] / 128, d[1] / 128]], undefined, [x0, NY, zf - dir * 50]);
      }
      const T = dir > 0 ? [IN(zb), IN(zf)] : [IN(zf), IN(zb)];
      F.loft('bay', T, { inward: true });
      decal([x0, NY, zb], [0, 0, dir], [0, 1, 0], 116, 74, LV.bayWall, 0.5, { reserve: false });
      decal([x0, NY - 40, (zf + zb) / 2], [0, 1, 0], [1, 0, 0], Math.abs(zf - zb) - 6, 100, LV.deck, 0.6, { reserve: false });
      // feux d'approche : défilement vers l'intérieur (appontage à l'arrière), fixes à l'avant
      for (let i = 0; i < 16; i++) {
        const z = zf - dir * i * 13.5;
        for (const sx of [-1, 1]) light([x0 + sx * 53, NY - 38.5, z], dir < 0 ? [5, 3.4, 0.9] : [0.6, 1.6, 5], 1.3, dir < 0 ? 'chase' : 'steady', i * 0.06);
      }
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) light([x0 + sx * 80, NY + sy * 52, zf + dir * 1], sx * s > 0 ? (s > 0 ? [4.8, 0.25, 0.12] : [0.15, 3.6, 0.5]) : [7, 7, 7], 2.2, sx * s > 0 ? 'steady' : 'strobe', 0.3);
      for (let i = 0; i < 10; i++) { const y = NY - 34 + i * 7; light([x0 + s * 61, y, zf + dir * 0.6], [5, 3.2, 0.8], 0.9, 'chase', i * 0.09); }
    }
    // marquages de nacelle
    { const f = on(N, s > 0 ? 0 : 4, 160, 0.5); decal(f.P, f.en, [0, 1, 0], 70, 70, LV.num(ri), 2.5, { sink: SINK }); }
    { const f = on(N, s > 0 ? 0 : 4, -220, 0.5); decal(f.P, f.en, [0, 1, 0], 64, 64, LV.emblem, 2.5, { sink: SINK }); }
    { const f = on(N, s > 0 ? 0 : 4, -40, 0.5); decal(f.P, f.en, [0, 1, 0], 260, 9, LV.bridge, 2, { sink: SINK }); }
    // tourelles sur le dos de la nacelle, PDC aux arêtes
    for (const z of [-10, 250]) { const f = on(N, 2, z, 0.5, plateTop); turret('main', f.Q, f.en, [0, 0, 1], 40, { battery: 'A', arc: Math.PI * 0.9 }); }
    pdcAlong(N, -600, 400, 110, 6, [0, 1, 3, 4, 5, 7]);
    for (const z of [-560, 360]) for (const k of [0, 4]) { const f = on(N, k, z, 0.85, plateTop); rcs(f.Q, f.en, [0, 0, 1], 9, secOf(f.Q)); }
    // pylônes en flèche (axe local Z → ±X monde)
    {
      const xf = new THREE.Matrix4().makeRotationY(s * Math.PI / 2);
      const P = [[sideX(200) - 30, 230, -30, 1], [x0 * s - 70, 190, NY + 2, 0.85]].map(([lz, zc, yc, k]) => sec(lz, { w: 78 * k, wt: 60 * k, wb: 60 * k, ht: 24 * k, hs: 12 * k, hb: -24 * k, hbs: -12 * k, x0: -s * zc, y0: yc }));
      const P2 = [[sideX(-380) - 30, -330, -36, 1], [x0 * s - 70, -380, NY - 4, 0.85]].map(([lz, zc, yc, k]) => sec(lz, { w: 70 * k, wt: 54 * k, wb: 54 * k, ht: 22 * k, hs: 11 * k, hb: -22 * k, hbs: -11 * k, x0: -s * zc, y0: yc }));
      for (const PP of [P, P2]) {
        const loc = new Map(), gf = k => { if (!loc.has(k)) loc.set(k, new F.GB(THREE, 128)); return loc.get(k); };
        loftGB(gf('deep'), PP.map(q => inset(q, 10)));
        plates(PP, { sink: 3, pu: 18, pv: 26, thick: [1.2, 2.6], gap: 1, plateS: PLATE_S, mat: (k, i, P, r) => r() < 0.15 ? 'bronze' : 'armor', gbFor: gf });
        for (const [k, g] of loc) put('S:' + k, g.geo().applyMatrix4(xf));
      }
    }
  }

  // ======================== RADIATEURS BLINDÉS EN X ========================
  for (const k of [1, 3, 5, 7]) {
    const z0 = -1000, z1 = -720, span = 175, zc = (z0 + z1) / 2;
    const f = on(H, k, zc, 0.5), root = add(f.P, mul(f.en, 4)), ev = [0, 0, 1], eu = nrm(cross(ev, f.en));
    // panneau : plan (en, z) ; normale = eu
    const ex = f.en, ey = [0, 0, -1], ez = cross(ex, ey);
    gb('rad').slab(add(root, mul(f.en, span / 2 + 6)), ex, ey, ez, span, z1 - z0, 2.4, { region: [0, 0, 2048, 2048], bottom: true, bevel: 0 });
    gb('dark').slab(add(root, mul(f.en, 3)), ex, ey, ez, 8, z1 - z0 + 10, 5, { bevel: 1.5, bottom: true });             // charnière
    gb('armor').slab(add(root, mul(f.en, span + 8)), ex, ey, ez, 6, z1 - z0 + 6, 4, { bevel: 1, bottom: true });         // bord d'attaque blindé
    for (let i = 1; i < 5; i++) gb('dark').slab(add(add(root, mul(f.en, span / 2 + 6)), [0, 0, z0 + (z1 - z0) * i / 5 - zc]), ex, ey, ez, span, 3, 3.4, { bevel: 0.6, bottom: true });
    const tip = add(root, mul(f.en, span + 12));
    light([tip[0], tip[1], z1], k === 1 || k === 7 ? [4.8, 0.25, 0.12] : [0.15, 3.6, 0.5], 2.4, 'steady'); light([tip[0], tip[1], z0], [8, 8, 8], 2.4, 'strobe', 0.5);
  }

  // ======================== BLOC PROPULSIF ========================
  {
    const ENG = [];
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) ENG.push({ x: sx * 112, y: sy * 80, r: 70, L: 118, z: -1400 - 118 * 0.92 });
    ENG.push({ x: 0, y: 0, r: 36, L: 64, z: -1400 - 64 * 0.92 }, { x: 206, y: 0, r: 28, L: 50, z: -1400 - 50 * 0.92 }, { x: -206, y: 0, r: 28, L: 50, z: -1400 - 50 * 0.92 });
    engine(ENG, { col: [0.62, 0.72, 1.0], plume: 5 });
    for (const e of ENG) for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; F.addI('S:main:strut', F.A.K.strutM(V3(e.x + Math.cos(a) * e.r * 0.55, e.y + Math.sin(a) * e.r * 0.55, -1400), V3(e.x + Math.cos(a) * e.r * 0.62, e.y + Math.sin(a) * e.r * 0.62, e.z + e.L * 0.7), e.r * 0.045), new THREE.Color(0.32, 0.32, 0.33)); }
    for (const [x, y] of [[240, 150], [-240, 150], [240, -165], [-240, -165]]) light([x * 1.02, y * 1.02, -1402], [8, 8, 8], 3, 'strobe', 0.1);
    for (const k of [0, 2, 4, 6]) for (const z of [-1350, -1120]) { const f = on(H, k, z, 0.5, plateTop); rcs(f.Q, f.en, [0, 0, 1], 12, 'eng'); }
    for (const k of [1, 3, 5, 7]) { const f = on(H, k, 1280, 0.5, plateTop); rcs(f.Q, f.en, [0, 0, 1], 12, 'bow'); }
  }
  // feux de position de la coque
  for (const s of [1, -1]) {
    light([s * (sideX(1200) + 6), 0, 1200], s > 0 ? [4.8, 0.25, 0.12] : [0.15, 3.6, 0.5], 3, 'steady');
    light([s * (sideX(-1200) + 6), 0, -1200], s > 0 ? [4.8, 0.25, 0.12] : [0.15, 3.6, 0.5], 3, 'steady');
    for (const z of [900, 300, -300, -900]) light([s * (sideX(z) + 6), at(z).p[1][1], z], [7, 7, 7], 2, 'strobe', z / 3000 + 0.5);
  }
  light([0, deckY(1390) + 6, 1390], [9, 9, 9], 2.8, 'strobe', 0.25);

  K_progress(0.58, 'Inébranlable : assemblage');
  F.assemble({ secZ: { bow: 1200, fwd: 600, mid: 0, aft: -750, eng: -1250 }, lod: { greeble: 1700, rcs: 2600, light: 3200, lightScale: 2.8, pdc: 2600, sec: 7000 } });
  return F.ship(INFO);
}
