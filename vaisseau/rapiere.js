// ============================================================================
//  RAPIÈRE — destroyer d'escorte de la Marine Confédérale d'Ashar (design original)
//  Classe Rapière · DS 21 Rapière, DS 22 Estoc, DS 23 Dague, DS 24 Fleuret · 375 m
//
//  buildRapiere({THREE, ANISO, onProgress, texBase, atelier, key}) → {group, update(t), dispose(), ready, setThrust, stats, info}
//  · mètres ; axe long +Z ; z de −205 (tuyère) à +170 (face de proue)
//  · coque haute et étroite à huit pans, bloc lance-torpilles renflé à l'avant (6 tubes en face de proue)
//  · joues-magasins latérales avec silos, tourelle double dorsale et ventrale, ~60 PDC
//  · dérives-radiateurs dorsale et ventrale en flèche ; une tuyère principale et quatre verniers
// ============================================================================
import { getAtelier, sec, rosterIndex, vec } from './kit-mil.js';
const { add, mul } = vec;

export function buildRapiere({ THREE, ANISO = 8, onProgress, texBase, atelier, key = 'rapiere', seed = 321 } = {}) {
  const A = atelier ? (atelier.refs++, atelier) : getAtelier({ THREE, ANISO, onProgress, texBase });
  const ri = rosterIndex(key), R = A.ROSTER[ri];
  const F = A.forge({ name: R.name, seed, uvS: 48 });
  const { rnd, light, turret, decal, engine, rcs, gb, on, body, pdcAlong, put, K } = F;
  const LV = A.LV;
  const INFO = {
    name: R.name.charAt(0) + R.name.slice(1).toLowerCase(), registry: `${R.code} ${R.num}`, operator: A.NAVY.name,
    role: "Destroyer d'escorte", length: 375, focus: { center: [0, 0, -15], radius: 200, minDist: 40 },
  };
  const PS = 48;
  const secOf = P => P[2] > 40 ? 'bow' : 'aft';
  const mat = (k, i, P, r) => { const z = P[2]; if (z > 85 && z < 100) return r() < 0.85 ? 'bronze' : 'armor'; if (z < -150) return r() < 0.45 ? 'bronze' : 'armor'; return r() < 0.012 ? 'dark' : r() < 0.03 ? 'bronze' : 'armor'; };
  const V = (z, k, kh = k) => sec(z, { w: 26 * k, wt: 15 * k, wb: 15 * k, ht: 36 * kh, hs: 17 * kh, hb: -36 * kh, hbs: -17 * kh });
  const H = [V(-180, 0.82), V(-160, 1), V(70, 1), V(100, 1.12), V(150, 1.08), V(166, 0.8, 0.86)];

  // --------- marquages
  for (const [k, s] of [[0, 1], [4, -1]]) {
    const fr = y => { const t = (y + 17) / 34; return s > 0 ? t : 1 - t; };
    { const f = on(H, k, 125, fr(1)); decal(f.P, f.en, [0, 1, 0], 30, 30, LV.num(ri), 1.2, { sink: 1.5 }); }
    { const f = on(H, k, -40, fr(9)); decal(f.P, f.en, [0, 1, 0], 104, 13, LV.name(ri), 1.2, { sink: 1.5 }); }
    { const f = on(H, k, -120, fr(-8)); decal(f.P, f.en, [0, 1, 0], 20, 20, LV.emblem, 1.2, { sink: 1.5 }); }
    { const f = on(H, k, 30, fr(-11)); decal(f.P, f.en, [0, 1, 0], 70, 3.2, LV.bridge, 1, { sink: 1.5 }); }
  }
  { const f = on(H, 2, 140, 0.5); decal(f.P, f.en, [0, 0, 1], 24, 24, LV.num(ri), 1.2, { sink: 1.5 }); }
  { const f = on(H, 2, -170, 0.5); decal(f.P, f.en, [0, 0, 1], 28, 2.6, LV.haz, 1, { sink: 1.5 }); }

  // --------- tourelles, PDC
  { const f = on(H, 2, 40, 0.5, 1.6); turret('main', f.Q, f.en, [0, 0, 1], 22, { battery: 'A', arc: Math.PI * 0.9 }); }
  { const f = on(H, 6, 40, 0.5, 1.6); turret('main', f.Q, f.en, [0, 0, 1], 22, { battery: 'A', arc: Math.PI * 0.9 }); }
  { const f = on(H, 2, -60, 0.5, 1.6); turret('sec', f.Q, f.en, [0, 0, 1], 12, { sec: 'aft', lod: 2500 }); }
  pdcAlong(H, -170, 150, 34, 2.6, [1, 2, 3, 4, 0, 5, 6, 7], 1.6, secOf);

  // --------- coque
  body(H, { pu: 9, pv: 15, thick: [0.6, 1.4], gap: 0.45, sink: 1.5, deep: 6, plateS: PS, mat, secOf, greeble: 0.05, gSize: 1.1, bevel: 0.4 }, { capBack: true });
  // face de proue blindée et six tubes lance-torpilles
  {
    const S0 = H[H.length - 1], z = S0.z;
    const ins = (x, y) => { const n = S0.p.length; for (let k = 0; k < n; k++) { const a = S0.p[k], b = S0.p[(k + 1) % n]; if ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) < 0) return false; } return true; };
    F.loft('deep', [{ z: z - 4, p: F.inset(S0, 1).p }], { capFront: true });
    const tubes = [[-8, 9], [8, 9], [-8, -2], [8, -2], [-8, -13], [8, -13]];
    for (let x = -22; x < 22; x += 7.4) for (let y = -32; y < 32; y += 6.8) {
      const cx = x + 3.7, cy = y + 3.4;
      if (![[x, y], [x + 7.4, y], [x, y + 6.8], [x + 7.4, y + 6.8]].every(([a, b]) => ins(a, b))) continue;
      if (tubes.some(([tx, ty]) => Math.hypot(cx - tx, cy - ty) < 5.5)) continue;
      const l = 0.94 + rnd() * 0.12;
      gb(rnd() < 0.2 ? 'bronze' : 'armor').slab([cx, cy, z - 3], [1, 0, 0], [0, 1, 0], [0, 0, 1], 7, 6.4, 3 + rnd() * 1.2, { bevel: 0.4, ou: rnd() * 8, ov: rnd() * 8, col: [l, l, l], S: PS });
    }
    for (const [x, y] of tubes) {
      put('S:dark', K.rev([[3.6, z - 3], [3.6, z + 1.6], [3.6, z + 1.6], [2.6, z + 1.8], [2.6, z + 1.8], [2.6, z - 6]], 20).translate(x, y, 0));
      put('S:dark', new THREE.CircleGeometry(2.6, 20).translate(x, y, z - 4));
      light([x + 3.4, y + 3.2, z + 1.8], [5, 0.6, 0.2], 0.35, 'steady');
    }
  }
  // joues-magasins latérales avec silos
  for (const s of [1, -1]) {
    const C = [[-50, 0.6], [-40, 1], [70, 1], [84, 0.6]].map(([z, k]) => sec(z, { w: 9 * k, wt: 7 * k, wb: 7 * k, ht: 13 * k, hs: 9 * k, hb: -13 * k, hbs: -9 * k, x0: s * 30, y0: -2 }));
    body(C, { pu: 7, pv: 12, thick: [0.5, 1.1], gap: 0.4, sink: 1.2, deep: 3, plateS: PS, mat: (k, i, P, r) => r() < 0.3 ? 'bronze' : 'armor' }, { capBack: true, capFront: true });
    for (const z of [-20, 12, 44]) { const f = on(C, 2, z, 0.5); decal(f.P, f.en, [0, 0, 1], 12, 12, LV.vls, 0.9, { sink: 1.2 }); }
    pdcAlong(C, -30, 60, 40, 2.2, [s > 0 ? 0 : 5], 1.2, secOf);
    light([s * 39.5, -2, 80], s > 0 ? [4.8, 0.25, 0.12] : [0.15, 3.6, 0.5], 1, 'steady');
  }
  // dérives-radiateurs dorsale et ventrale
  for (const sy of [1, -1]) {
    const root = [0, sy * 36, -95], span = 62, L = 120;
    const ex = [0, sy, 0], ey = [0, 0, -1], ez = vec.cross(ex, ey);
    // panneau en flèche : on recule les sommets extérieurs
    const g = new F.GB(THREE, 48);
    g.slab(add(root, mul(ex, span / 2 + 2)), ex, ey, ez, span, L, 0.9, { region: [0, 0, 2048, 2048], bottom: true });
    const p = g.p; for (let i = 0; i < p.length; i += 3) { const h = Math.abs(p[i + 1]) - 36; p[i + 2] -= h * 0.55; }
    put('S:rad', g.geo());
    const b = new F.GB(THREE, 48); b.slab(add(root, mul(ex, 1.5)), ex, ey, ez, 4, L + 6, 2.4, { bevel: 0.5, bottom: true }); put('S:dark', b.geo());
    const e = new F.GB(THREE, 48); e.slab(add(root, mul(ex, span + 2.5)), ex, ey, ez, 2.6, L, 1.8, { bevel: 0.4, bottom: true });
    for (let i = 0; i < e.p.length; i += 3) { const h = Math.abs(e.p[i + 1]) - 36; e.p[i + 2] -= h * 0.55; } put('S:armor', e.geo());
    light([0, sy * (36 + span + 4), -95 + L / 2 - (span + 4) * 0.55], [8, 8, 8], 1.2, 'strobe', sy > 0 ? 0 : 0.5);
  }
  // propulsion
  engine([{ x: 0, y: 0, r: 20, L: 30, z: -180 - 30 * 0.92 }, ...[[1, 1], [-1, 1], [1, -1], [-1, -1]].map(([a, b]) => ({ x: a * 19, y: b * 23, r: 6, L: 10, z: -180 - 10 * 0.92 }))], { col: [0.62, 0.72, 1.0], plume: 9 });
  for (const k of [0, 2, 4, 6]) { const f = on(H, k, -150, 0.5, 1.6); rcs(f.Q, f.en, [0, 0, 1], 3, 'aft'); }
  for (const k of [1, 3, 5, 7]) { const f = on(H, k, 135, 0.5, 1.6); rcs(f.Q, f.en, [0, 0, 1], 3, 'bow'); }
  light([0, 38, 100], [6, 0.3, 0.2], 1.2, 'beacon', rnd()); light([0, -38, -20], [6, 0.3, 0.2], 1.2, 'beacon', rnd());
  light([28, 0, -175], [4.8, 0.25, 0.12], 1.1, 'steady'); light([-28, 0, -175], [0.15, 3.6, 0.5], 1.1, 'steady');

  F.assemble({ secZ: { bow: 100, aft: -90 }, lod: { greeble: 650, rcs: 900, light: 1100, lightScale: 5.5, pdc: 1000, sec: 2500 } });
  return F.ship(INFO);
}
