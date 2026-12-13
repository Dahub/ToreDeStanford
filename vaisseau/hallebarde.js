// ============================================================================
//  HALLEBARDE — croiseur lourd de la Marine Confédérale d'Ashar (design original)
//  Classe Hallebarde · CL 11 Hallebarde, CL 12 Pertuisane · 880 m
//
//  buildHallebarde({THREE, ANISO, onProgress, texBase, atelier, key}) → {group, update(t), dispose(), ready, setThrust, stats, info}
//  · mètres ; axe long +Z ; z de −445 (tuyères) à +455 (bouches des rails)
//  · coque en « toit » : quille plate, flancs courts, pans inclinés jusqu'à une arête dorsale
//  · canon à double rail de 200 m, saillant de 120 m à la proue (la « pique » de la hallebarde), cerclé de bobines
//  · deux sponsons blindés portant les tourelles doubles, deux tourelles ventrales, 6 secondaires, ~100 PDC
//  · ailes-radiateurs horizontales à l'arrière, trois tuyères
// ============================================================================
import { getAtelier, sec, secLerp, rosterIndex, vec } from './kit-mil.js';
const { add, mul, nrm } = vec;

export function buildHallebarde({ THREE, ANISO = 8, onProgress, texBase, atelier, key = 'hallebarde', seed = 211 } = {}) {
  const A = atelier ? (atelier.refs++, atelier) : getAtelier({ THREE, ANISO, onProgress, texBase });
  const R = A.ROSTER[rosterIndex(key)], ri = rosterIndex(key);
  const F = A.forge({ name: R.name, seed, uvS: 64 });
  const { rnd, V3, light, turret, decal, engine, rcs, addI, gb, on, body, pdcAlong } = F;
  const LV = A.LV;
  const INFO = {
    name: R.name.charAt(0) + R.name.slice(1).toLowerCase(), registry: `${R.code} ${R.num}`, operator: A.NAVY.name,
    role: 'Croiseur lourd', length: 900, focus: { center: [0, 0, 5], radius: 470, minDist: 80 },
  };
  const PS = 64;
  const secOf = P => P[2] > 180 ? 'bow' : P[2] > -150 ? 'mid' : 'aft';
  const mat = (k, i, P, r) => { const z = P[2], belt = ((z % 160) + 160) % 160 < 14; return belt ? (r() < 0.8 ? 'bronze' : 'armor') : (z < -330 ? (r() < 0.5 ? 'bronze' : 'armor') : r() < 0.012 ? 'dark' : 'armor'); };
  const D = (z, k) => sec(z, { w: 70 * k, wt: 10 * k, wb: 56 * k, ht: 52 * k, hs: -4 * k, hb: -38 * k, hbs: -22 * k });
  const H = [D(-400, 0.85), D(-330, 1), D(-20, 1), D(200, 0.96), D(290, 0.72), D(330, 0.42)];

  // --------- marquages (avant le blindage)
  for (const [k, s] of [[1, 1], [3, -1]]) { // pans inclinés bâbord (+X) / tribord (−X)
    { const f = on(H, k, 40, 0.42); decal(f.P, f.en, [0, 1, 0], 150, 18.75, LV.name(ri), 1.6, { sink: 2 }); }
    { const f = on(H, k, 255, 0.45); decal(f.P, f.en, [0, 1, 0], 40, 40, LV.num(ri), 1.6, { sink: 2 }); }
    { const f = on(H, k, -260, 0.5); decal(f.P, f.en, [0, 1, 0], 34, 34, LV.emblem, 1.6, { sink: 2 }); }
    for (const z of [-60, 120]) { const f = on(H, k, z, 0.78); decal(f.P, f.en, [0, 0, 1], 26, 26, LV.vls, 1.6, { sink: 2 }); }
    { const f = on(H, k, 150, 0.2); decal(f.P, f.en, [0, 1, 0], 90, 5.5, LV.bridge, 1.2, { sink: 2 }); }
    { const f = on(H, k === 1 ? 0 : 4, 300, 0.5); decal(f.P, f.en, [0, 1, 0], 44, 4, LV.tubes, 1.4, { sink: 2 }); }
  }
  { const f = on(H, 6, 120, 0.5); decal(f.P, f.en, [0, 0, 1], 52, 52, LV.num(ri), 1.6, { sink: 2 }); }
  { const f = on(H, 6, -300, 0.5); decal(f.P, f.en, [0, 0, 1], 100, 5, LV.haz, 1.2, { sink: 2 }); }

  // --------- tourelles
  const SP = s => [[-90, 0.7], [-70, 1], [130, 1], [150, 0.7]].map(([z, k]) => sec(z, { w: 22 * k, wt: 16 * k, wb: 18 * k, ht: 18 * k, hs: 10 * k, hb: -20 * k, hbs: -12 * k, x0: s * 84, y0: -6 }));
  for (const s of [1, -1]) for (const z of [-20, 80]) turret('main', [s * 84, 12 + 2, z], [0, 1, 0], [0, 0, 1], 26, { battery: 'A', arc: Math.PI * 0.9, out: [s, 0, 0] });
  for (const z of [160, -170]) { const f = on(H, 6, z, 0.5, 2); turret('main', f.Q, f.en, [0, 0, 1], 24, { battery: 'B', arc: Math.PI * 0.85 }); }
  for (const k of [1, 3]) for (const z of [215, -120, -270]) { const f = on(H, k, z, 0.66, 2); turret('sec', f.Q, f.en, [0, 0, 1], 13, { sec: 'mid', lod: 3500, out: [k === 1 ? 1 : -1, 0, 0] }); }
  pdcAlong(H, -390, 300, 62, 3.4, [0, 1, 2, 4, 5, 6, 7], 2, secOf);

  // --------- coque, sponsons
  body(H, { pu: 13, pv: 22, thick: [0.9, 2.0], gap: 0.6, sink: 2, deep: 9, plateS: PS, mat, secOf, greeble: 0.05, gSize: 1.6, bevel: 0.6 }, { capBack: true, capFront: true });
  for (const s of [1, -1]) {
    const S = SP(s);
    body(S, { pu: 10, pv: 14, thick: [0.8, 1.6], gap: 0.5, sink: 1.5, deep: 5, plateS: PS, mat: (k, i, P, r) => r() < 0.25 ? 'bronze' : 'armor' }, { capBack: true, capFront: true });
    { const f = on(S, s > 0 ? 0 : 4, 30, 0.5); decal(f.P, f.en, [0, 1, 0], 22, 22, LV.emblem, 1.2, { sink: 1.5, reserve: false }); }
    pdcAlong(S, -60, 120, 45, 3, [1, 4], 1.6, secOf);
    light([s * 107, 0, 150], s > 0 ? [4.8, 0.25, 0.12] : [0.15, 3.6, 0.5], 1.6, 'steady');
  }

  // --------- canon à double rail et bobines
  {
    const rail = (x, z0, z1) => ({ z0, z1, p: [[x + 6, -7], [x + 6, 11], [x + 3, 14], [x - 3, 14], [x - 6, 11], [x - 6, -7], [x - 3, -10], [x + 3, -10]] });
    for (const x of [-12, 12]) {
      const r = rail(x), S = [{ z: 250, p: r.p }, { z: 440, p: r.p }, { z: 452, p: r.p.map(([a, b]) => [x + (a - x) * 0.8, 2 + (b - 2) * 0.8]) }];
      F.loft('dark', S, { capFront: true });
      for (let z = 268; z < 436; z += 30) gb('armor').slab([x + (x > 0 ? 6 : -6), 2, z], [0, 0, x > 0 ? -1 : 1], [0, 1, 0], [x > 0 ? 1 : -1, 0, 0], 12, 16, 1.2, { bevel: 0.4 });
      light([x, 2, 454], [6, 0.4, 0.2], 1.2, 'beacon', x > 0 ? 0 : 0.5);
    }
    for (let z = 300; z <= 440; z += 20) addI('S:bow:coil', F.mtx([0, 2, z], [0, 0, 0], [24, 18, 22]), new THREE.Color(0.95, 0.88, 0.8));
    for (let z = 258; z < 300; z += 14) addI('S:bow:coil', F.mtx([0, 2, z], [0, 0, 0], [22, 16, 18]), new THREE.Color(0.7, 0.7, 0.72));
  }

  // --------- ailes-radiateurs
  for (const s of [1, -1]) {
    const dir = nrm([s * Math.cos(0.2), -Math.sin(0.2), 0]), root = [s * 72, -13, -240], span = 130, L = 180;
    const ex = dir, ey = [0, 0, -1], ez = vec.cross(ex, ey);
    gb('rad').slab(add(root, mul(dir, span / 2 + 3)), ex, ey, ez, span, L, 1.4, { region: [0, 0, 2048, 2048], bottom: true, bevel: 0 });
    gb('dark').slab(add(root, mul(dir, 2)), ex, ey, ez, 6, L + 8, 3, { bevel: 0.8, bottom: true });
    gb('armor').slab(add(root, mul(dir, span + 5)), ex, ey, ez, 4, L + 4, 2.6, { bevel: 0.6, bottom: true });
    for (let i = 1; i < 4; i++) gb('dark').slab(add(add(root, mul(dir, span / 2 + 3)), [0, 0, -L / 2 + L * i / 4]), ex, ey, ez, span, 2, 2, { bevel: 0.4, bottom: true });
    const tip = add(root, mul(dir, span + 8));
    light([tip[0], tip[1], -240 + L / 2], s > 0 ? [4.8, 0.25, 0.12] : [0.15, 3.6, 0.5], 1.8, 'steady'); light([tip[0], tip[1], -240 - L / 2], [8, 8, 8], 1.8, 'strobe', 0.3);
  }

  // --------- propulsion
  engine([{ x: -30, y: -8, r: 20, L: 38, z: -400 - 38 * 0.92 }, { x: 30, y: -8, r: 20, L: 38, z: -400 - 38 * 0.92 }, { x: 0, y: 20, r: 18, L: 34, z: -400 - 34 * 0.92 }], { col: [0.62, 0.72, 1.0], plume: 8 });
  for (const k of [0, 2, 4, 6]) { const f = on(H, k, -360, 0.5, 2); rcs(f.Q, f.en, [0, 0, 1], 4, 'aft'); }
  for (const k of [0, 4, 6]) { const f = on(H, k, 270, 0.5, 2); rcs(f.Q, f.en, [0, 0, 1], 4, 'bow'); }
  // feux
  for (let z = -330; z <= 260; z += 120) light([0, 52 * (z > 200 ? 0.96 : 1) + 2, z], [6, 0.3, 0.2], 1.6, 'beacon', (z + 400) / 300);
  light([0, -40, -380], [8, 8, 8], 1.8, 'strobe', 0.6); light([0, 46, -395], [8, 8, 8], 1.8, 'strobe', 0.1);

  F.assemble({ secZ: { bow: 330, mid: 0, aft: -300 }, lod: { greeble: 900, rcs: 1400, light: 1800, lightScale: 4.5, pdc: 1500, sec: 3500 } });
  return F.ship(INFO);
}
