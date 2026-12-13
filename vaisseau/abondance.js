// ============================================================================
//  ABONDANCE — ravitailleur d'escadre de la Marine Confédérale d'Ashar (design original)
//  RA 31 · 640 m
//
//  buildAbondance({THREE, ANISO, onProgress, texBase, atelier, key}) → {group, update(t), dispose(), ready, setThrust, stats, info}
//  · mètres ; axe long +Z ; z de −335 (tuyères) à +305 (proue)
//  · poutre-treillis portant cinq couronnes de six réservoirs (deutérium, eau, munitions)
//  · module de commandement blindé à l'avant, bloc propulsif à l'arrière
//  · deux perches de ravitaillement déployées avec paniers et feux de guidage ; défense légère (PDC, 2 tourelles)
// ============================================================================
import { getAtelier, sec, rosterIndex, vec } from './kit-mil.js';
const { add, mul } = vec;

export function buildAbondance({ THREE, ANISO = 8, onProgress, texBase, atelier, key = 'abondance', seed = 431 } = {}) {
  const A = atelier ? (atelier.refs++, atelier) : getAtelier({ THREE, ANISO, onProgress, texBase });
  const ri = rosterIndex(key), R = A.ROSTER[ri];
  const F = A.forge({ name: R.name, seed, uvS: 48 });
  const { rnd, V3, light, turret, decal, engine, rcs, gb, on, body, pdcAlong, put, K, addI, truss } = F;
  const LV = A.LV;
  const INFO = {
    name: R.name.charAt(0) + R.name.slice(1).toLowerCase(), registry: `${R.code} ${R.num}`, operator: A.NAVY.name,
    role: "Ravitailleur d'escadre", length: 640, focus: { center: [0, 0, -15], radius: 340, minDist: 60 },
  };
  const PS = 48;
  const mat = (k, i, P, r) => { const x = r(); return x < 0.12 ? 'bronze' : x < 0.13 ? 'dark' : 'armor'; };

  // ======================== MODULE DE COMMANDEMENT (z 190 – 305) ========================
  const C = [[190, 0.7], [205, 1], [270, 1], [295, 0.8], [305, 0.5]].map(([z, k]) => sec(z, { w: 34 * k, wt: 24 * k, wb: 24 * k, ht: 30 * k, hs: 14 * k, hb: -30 * k, hbs: -14 * k }));
  for (const [k, s] of [[0, 1], [4, -1]]) {
    { const f = on(C, k, 238, 0.5); decal(f.P, f.en, [0, 1, 0], 26, 26, LV.num(ri), 1.2, { sink: 1.5 }); }
    { const f = on(C, k === 0 ? 1 : 3, 240, 0.5); decal(f.P, f.en, [0, 1, 0], 64, 8, LV.name(ri), 1.2, { sink: 1.5 }); }
    { const f = on(C, k, 280, 0.75); decal(f.P, f.en, [0, 1, 0], 34, 3, LV.bridge, 1, { sink: 1.5 }); }
  }
  { const f = on(C, 2, 230, 0.5); decal(f.P, f.en, [0, 0, 1], 22, 22, LV.emblem, 1.2, { sink: 1.5 }); }
  { const f = on(C, 2, 262, 0.5, 1.4); turret('sec', f.Q, f.en, [0, 0, 1], 11, { lod: 2500 }); }
  pdcAlong(C, 200, 296, 30, 2.4, [1, 3, 5, 7], 1.4);
  body(C, { pu: 9, pv: 14, thick: [0.6, 1.3], gap: 0.45, sink: 1.5, deep: 5, plateS: PS, mat, greeble: 0.06, gSize: 1.1, bevel: 0.4 }, { capBack: true, capFront: true });

  // ======================== POUTRE ET RÉSERVOIRS ========================
  truss(4, 12, -250, 192, 22, 1.1, 0.7, 0.55);
  const tank = (x, y, z, r, L) => K.rev([[0.01, z - L / 2 - r * 0.6], [r * 0.55, z - L / 2 - r * 0.45], [r * 0.9, z - L / 2 - r * 0.15], [r, z - L / 2], [r, z + L / 2], [r * 0.9, z + L / 2 + r * 0.15], [r * 0.55, z + L / 2 + r * 0.45], [0.01, z + L / 2 + r * 0.6]], 28).translate(x, y, 0);
  [130, 50, -30, -110, -190].forEach((z, ring) => {
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * Math.PI * 2 + (ring % 2) * Math.PI / 6, rr = 36, x = Math.cos(a) * rr, y = Math.sin(a) * rr;
      put(ring === 2 ? 'S:bronze' : 'S:armor', tank(x, y, z, 17, 50));
      for (const dz of [-20, 20]) addI('S:main:coil', F.mtx([x, y, z + dz], [0, 0, 0], [18.2, 18.2, 14]), ring === 2 ? new THREE.Color(0.55, 0.55, 0.58) : new THREE.Color(0.85, 0.66, 0.2));
      addI('S:main:strut', K.strutM(V3(x * 0.33, y * 0.33, z - 18), V3(x * 0.6, y * 0.6, z - 10), 1.2));
      addI('S:main:strut', K.strutM(V3(x * 0.33, y * 0.33, z + 18), V3(x * 0.6, y * 0.6, z + 10), 1.2));
    }
    // couronne de liaison
    addI('S:main:coil', F.mtx([0, 0, z], [0, 0, 0], [20, 20, 30]), new THREE.Color(0.5, 0.5, 0.52));
  });
  // perches de ravitaillement déployées
  for (const s of [1, -1]) {
    const a0 = V3(s * 14, 0, 0), a1 = V3(s * 150, -18, -40), a2 = V3(s * 165, -22, -46);
    addI('S:main:strut', K.strutM(a0, a1, 2.2), new THREE.Color(0.55, 0.55, 0.56));
    addI('S:main:strut', K.strutM(V3(s * 14, 0, 40), V3(s * 90, -10, -18), 1.2), new THREE.Color(0.5, 0.5, 0.5));
    addI('S:main:strut', K.strutM(a1, a2, 0.6), new THREE.Color(0.2, 0.2, 0.2));
    put('S:dark', K.rev([[0.6, -6], [3.2, 0], [3.4, 0.6]], 16).translate(0, 0, 0).applyMatrix4(new THREE.Matrix4().makeTranslation(a2.x, a2.y, a2.z)));
    for (let i = 0; i < 6; i++) { const p = a0.clone().lerp(a1, (i + 1) / 7); light([p.x, p.y - 2.4, p.z], [5, 3.4, 0.8], 0.9, 'chase', i * 0.12); }
    light([a2.x, a2.y, a2.z - 1], s > 0 ? [4.8, 0.25, 0.12] : [0.15, 3.6, 0.5], 1.2, 'steady');
    put('S:dark', K.rev([[5, -6], [5, 6]], 16).applyMatrix4(new THREE.Matrix4().makeTranslation(s * 14, 0, 0)));
  }

  // ======================== BLOC PROPULSIF (z −300 – −250) ========================
  const E = [[-300, 0.8], [-290, 1], [-258, 1], [-248, 0.7]].map(([z, k]) => sec(z, { w: 40 * k, wt: 28 * k, wb: 28 * k, ht: 32 * k, hs: 14 * k, hb: -32 * k, hbs: -14 * k }));
  for (const k of [0, 4]) { const f = on(E, k, -274, 0.5); decal(f.P, f.en, [0, 1, 0], 44, 4, LV.haz, 1, { sink: 1.5 }); }
  pdcAlong(E, -296, -252, 20, 2.4, [1, 3, 5, 7], 1.4);
  { const f = on(E, 6, -274, 0.5, 1.4); turret('sec', f.Q, f.en, [0, 0, 1], 11, { lod: 2500 }); }
  body(E, { pu: 9, pv: 12, thick: [0.6, 1.3], gap: 0.45, sink: 1.5, deep: 5, plateS: PS, mat: (k, i, P, r) => r() < 0.5 ? 'bronze' : 'armor' }, { capBack: true, capFront: true });
  engine([{ x: -16, y: 0, r: 15, L: 26, z: -300 - 26 * 0.92 }, { x: 16, y: 0, r: 15, L: 26, z: -300 - 26 * 0.92 }], { col: [0.62, 0.72, 1.0], plume: 8 });
  for (const k of [0, 2, 4, 6]) { const f = on(E, k, -270, 0.5, 1.4); rcs(f.Q, f.en, [0, 0, 1], 3); }
  for (const k of [0, 2, 4, 6]) { const f = on(C, k, 285, 0.5, 1.4); rcs(f.Q, f.en, [0, 0, 1], 3); }
  light([0, 32, 300], [8, 8, 8], 1.2, 'strobe', 0.2); light([0, -26, -298], [8, 8, 8], 1.2, 'strobe', 0.7);
  for (const z of [130, -30, -190]) light([0, 56, z], [6, 0.3, 0.2], 1.1, 'beacon', rnd());

  F.assemble({ secZ: { main: 0 }, lod: { greeble: 700, rcs: 1000, light: 1300, lightScale: 5, pdc: 1100, sec: 2500 } });
  return F.ship(INFO);
}
