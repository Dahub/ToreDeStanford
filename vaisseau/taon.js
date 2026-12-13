// ============================================================================
//  TAON — chasseur d'interception embarqué de l'Inébranlable (design original) · 23 m
//  Escadrille « Les Taons » : 6 patrouilles de 4 appareils, instanciées (4 appels de rendu pour tout l'essaim)
//
//  buildEscadrille({THREE, ANISO, onProgress, texBase, atelier, flights}) →
//    {group (repère qui suit le chef de la 1re patrouille), extra (essaim, à ajouter au même parent), pickGroup,
//     update(t), dispose(), ready, setThrust, stats, info}
//  · mètres ; nez en +Z ; trajectoires exprimées dans le repère de la flotte (vaisseau amiral à l'origine)
//  · chaque patrouille suit une ellipse (patrouille aérienne de combat) en formation « quatre doigts », inclinée en virage
// ============================================================================
import { getAtelier, sec, loft, GB } from './kit-mil.js';

// ellipses de patrouille : centre C, demi-axes a (le long de U) et b (le long de V), vitesse (m/s), sens
export const PATROLS = [
  { C: [0, 600, 0], U: [0, 0, 1], V: [1, 0, 0], a: 2600, b: 1400, v: 170, dir: 1, ph: 0.0 },
  { C: [0, -550, 200], U: [0, 0, 1], V: [1, 0, 0], a: 2400, b: 1600, v: 160, dir: -1, ph: 0.3 },
  { C: [0, 650, 2600], U: [0, 0, 1], V: [1, 0, 0], a: 1200, b: 2600, v: 190, dir: 1, ph: 0.6 },
  { C: [0, -300, -2400], U: [0, 0, 1], V: [1, 0, 0], a: 1200, b: 2400, v: 180, dir: -1, ph: 0.1 },
  { C: [0, 1300, 0], U: [0, 0, 1], V: [1, 0, 0], a: 3900, b: 3000, v: 220, dir: 1, ph: 0.45 },
  { C: [0, 0, 0], U: [0, 0, 1], V: [0, 1, 0], a: 2200, b: 900, v: 150, dir: 1, ph: 0.8 },
];
const FINGER = [[0, 0, 0], [-24, -2, -26], [34, 1, -40], [58, -1, -66]];

export function buildEscadrille({ THREE, ANISO = 8, onProgress, texBase, atelier, flights = PATROLS } = {}) {
  const A = atelier ? (atelier.refs++, atelier) : getAtelier({ THREE, ANISO, onProgress, texBase });
  const { MAT, K } = A;
  const N = flights.length * FINGER.length;
  const INFO = {
    name: 'Taons', registry: 'Escadrille 1', operator: A.NAVY.name, role: "Chasseurs d'interception (escadrille)", length: 23,
    focus: { center: [0, 0, -30], radius: 95, minDist: 12 },
  };

  // ------------------------------------------------ géométrie d'un chasseur (nez +Z), 3 matériaux
  const body = new GB(THREE, 12), dark = new GB(THREE, 8);
  loft(body, [
    sec(-10.5, { w: 1.5, wt: 1.1, wb: 1.1, ht: 1.0, hs: 0.45, hb: -0.9, hbs: -0.45 }),
    sec(-4, { w: 2.4, wt: 1.5, wb: 1.7, ht: 1.5, hs: 0.6, hb: -1.2, hbs: -0.6 }),
    sec(3, { w: 1.9, wt: 0.9, wb: 1.3, ht: 1.25, hs: 0.4, hb: -1.0, hbs: -0.5 }),
    sec(9.5, { w: 0.75, wt: 0.35, wb: 0.45, ht: 0.45, hs: 0.1, hb: -0.55, hbs: -0.25 }),
    sec(11.8, { w: 0.12, wt: 0.06, wb: 0.06, ht: 0.06, hs: 0.02, hb: -0.08, hbs: -0.04 }),
  ], { capBack: true });
  // verrière
  loft(dark, [
    sec(-1.5, { w: 0.7, wt: 0.45, wb: 0.7, ht: 1.6, hs: 1.45, hb: 1.2, hbs: 1.2 }),
    sec(2.5, { w: 0.8, wt: 0.5, wb: 0.8, ht: 1.95, hs: 1.75, hb: 1.15, hbs: 1.15 }),
    sec(5.5, { w: 0.45, wt: 0.2, wb: 0.6, ht: 1.3, hs: 1.25, hb: 0.85, hbs: 0.85 }),
  ], { capBack: true, capFront: true });
  // ailes en flèche (bord d'attaque, bord de fuite, saumon) et dérives inclinées
  const wing = (g, s, root, tip, y0, th, dy = 0) => {
    const [rz0, rz1, rx] = root, [tz0, tz1, tx] = tip;
    const P = [[s * rx, y0, rz0], [s * rx, y0, rz1], [s * tx, y0 + dy, tz1], [s * tx, y0 + dy, tz0]];
    const up = P.map(p => [p[0], p[1] + th / 2, p[2]]), dn = P.map(p => [p[0], p[1] - th / 2, p[2]]);
    const q = (a, b, c, d) => g.quad(a, b, c, d, [[a[2] / 12, a[0] / 12], [b[2] / 12, b[0] / 12], [c[2] / 12, c[0] / 12], [d[2] / 12, d[0] / 12]], undefined, [0, y0 + dy / 2, (rz0 + rz1) / 2]);
    q(up[0], up[1], up[2], up[3]); q(dn[0], dn[3], dn[2], dn[1]);
    for (let k = 0; k < 4; k++) q(dn[k], dn[(k + 1) % 4], up[(k + 1) % 4], up[k]);
  };
  for (const s of [1, -1]) {
    wing(body, s, [-8, 0.5, 2.0], [-9.2, -5.2, 8.2], -0.3, 0.35, -0.5);
    // dérive : plan incliné vers l'extérieur
    const fin = new GB(THREE, 8);
    wing(fin, 1, [-10.2, -5.6, 0], [-11.6, -9.2, 3.4], 0, 0.22);
    const fg = fin.geo().applyMatrix4(new THREE.Matrix4().makeRotationZ(s * (Math.PI / 2 - 0.35))).applyMatrix4(new THREE.Matrix4().makeTranslation(s * 1.0, 0.9, 0));
    body.p.push(...fg.attributes.position.array); body.n.push(...fg.attributes.normal.array); body.uv.push(...fg.attributes.uv.array); body.c.push(...fg.attributes.color.array); fg.dispose();
    // canons de saumon d'aile et réacteurs
    const gun = [-2, 5].map((z, i) => ({ z, p: Array.from({ length: 6 }, (_, k) => { const a = k / 6 * Math.PI * 2, r = i ? 0.12 : 0.2; return [s * 8.2 + Math.cos(a) * r, -0.8 + Math.sin(a) * r]; }) }));
    loft(dark, gun, { capFront: true });
    const bell = Array.from({ length: 3 }, (_, i) => ({ z: [-12.2, -10.6, -10.1][i], p: Array.from({ length: 10 }, (_, k) => { const a = k / 10 * Math.PI * 2, r = [0.95, 0.7, 0.55][i]; return [s * 0.95 + Math.cos(a) * r, -0.05 + Math.sin(a) * r]; }) }));
    loft(dark, bell, {});
  }
  const gBody = body.geo(), gDark = dark.geo();
  // lueur des réacteurs : deux cônes (z croissants vers la tuyère)
  const glowParts = [1, -1].map(s => K.rev([[0.12, -21], [0.5, -15.5], [0.62, -12.1]], 12, { uv: 'native' }).translate(s * 0.95, -0.05, 0));
  const gGlow = K.merge(glowParts);
  const glowMat = A.newMat({ name: 'jet-chasseur', color: 0x000000, rough: 1, metal: 0, emi: A.tPlume, emiCol: [0.55, 0.75, 1.0], emiI: 1.2, emiRep: [1, 1], env: 0, transparent: true, soft: true, softPow: 1.2, side: THREE.FrontSide });
  const own = [gBody, gDark, gGlow];

  // ------------------------------------------------ essaim instancié
  const swarm = new THREE.Group(); swarm.name = 'escadrille-taons'; swarm.visible = false;
  const mk = (g, m, n, name) => { const im = new THREE.InstancedMesh(g, m, n); im.name = name; im.frustumCulled = false; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); swarm.add(im); return im; };
  const mBody = mk(gBody, MAT.armor, N, 'taons-coque'), mDark = mk(gDark, MAT.dark, N, 'taons-verriere'), mGlow = mk(gGlow, glowMat, N, 'taons-jets');
  mGlow.renderOrder = 10;
  const LOFF = [[8.6, -0.3, -7.2, [4.8, 0.25, 0.12]], [-8.6, -0.3, -7.2, [0.15, 3.6, 0.5]], [0, 1.3, -11.4, [8, 8, 8]]];
  // feux : rouge à bâbord (−X vu de l'appareil… ici +X = gauche du pilote, voir basis) ; blanc en queue
  const mLights = mk(K.U.light, MAT.lights, N * 3, 'taons-feux');
  const col = new THREE.Color();
  for (let i = 0; i < N; i++) { col.setScalar(0.92 + ((i * 37) % 11) / 100); mBody.setColorAt(i, col); mDark.setColorAt(i, col.setScalar(1)); }
  mBody.instanceColor.needsUpdate = mDark.instanceColor.needsUpdate = true;
  for (let i = 0; i < N * 3; i++) mLights.setColorAt(i, col.setRGB(...LOFF[i % 3][3]));

  // repère qui suit le chef de la 1re patrouille (pour le centrage caméra)
  const proxy = new THREE.Group(); proxy.name = 'taons-chef';
  const _p = new THREE.Vector3(), _t = new THREE.Vector3(), _u = new THREE.Vector3(), _x = new THREE.Vector3(), _c = new THREE.Vector3(), _n = new THREE.Vector3(), _in = new THREE.Vector3();
  const _m = new THREE.Matrix4(), _l = new THREE.Matrix4(), _s = new THREE.Matrix4();
  const V = a => new THREE.Vector3(...a);
  const FL = flights.map(f => ({ ...f, Cv: V(f.C), Uv: V(f.U).normalize(), Vv: V(f.V).normalize(), w: f.v / ((f.a + f.b) / 2) }));
  let thrust = 0.35;
  function update(t) {
    FL.forEach((f, fi) => {
      const th = f.ph * Math.PI * 2 + f.dir * f.w * t, c = Math.cos(th), s = Math.sin(th);
      _p.copy(f.Cv).addScaledVector(f.Uv, f.a * c).addScaledVector(f.Vv, f.b * s);
      _t.copy(f.Uv).multiplyScalar(-f.a * s).addScaledVector(f.Vv, f.b * c).multiplyScalar(f.dir).normalize();
      _n.crossVectors(f.Uv, f.Vv).normalize(); if (_n.y < 0) _n.negate();
      _in.subVectors(f.Cv, _p).normalize();
      _u.copy(_n).multiplyScalar(Math.cos(0.42)).addScaledVector(_in, Math.sin(0.42));
      _u.addScaledVector(_t, -_u.dot(_t)).normalize();
      _x.crossVectors(_u, _t);
      _m.makeBasis(_x, _u, _t);
      FINGER.forEach((o, j) => {
        const i = fi * FINGER.length + j;
        _c.copy(_p).addScaledVector(_x, o[0]).addScaledVector(_u, o[1] + Math.sin(t * 0.7 + i) * 0.8).addScaledVector(_t, o[2]);
        _m.setPosition(_c);
        mBody.setMatrixAt(i, _m); mDark.setMatrixAt(i, _m);
        _s.makeScale(1, 1, 0.6 + 0.8 * thrust); mGlow.setMatrixAt(i, _l.copy(_m).multiply(_s));
        for (let k = 0; k < 3; k++) { const L = LOFF[k]; _l.copy(_m).multiply(_s.makeTranslation(L[0], L[1], L[2])).multiply(_s.makeScale(0.32, 0.32, 0.32)); mLights.setMatrixAt(i * 3 + k, _l); }
        if (i === 0) { proxy.position.copy(_c); proxy.quaternion.setFromRotationMatrix(_m); }
      });
    });
    // feux : strobe en queue, feux de position fixes
    for (let i = 0; i < N; i++) { const f = ((t / 1.4) + i * 0.137) % 1, k = f < 0.05 ? 1 : 0; mLights.setColorAt(i * 3 + 2, col.setRGB(8 * k, 8 * k, 8 * k)); }
    mLights.instanceColor.needsUpdate = true;
    for (const m of [mBody, mDark, mGlow, mLights]) m.instanceMatrix.needsUpdate = true;
    glowMat.emissiveIntensity = 0.5 + 2.2 * thrust;
  }
  update(0);
  for (const m of [mBody, mDark, mGlow, mLights]) m.computeBoundingSphere();
  A.ready.then(() => { swarm.visible = true; });

  const tri = m => Math.round((m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3 * m.count);
  const stats = () => { const s = { drawCalls: 4, triangles: [mBody, mDark, mGlow, mLights].reduce((a, m) => a + tri(m), 0) }; return { near: s, far: { ...s } }; };
  let disposed = false;
  return {
    group: proxy, extra: swarm, pickGroup: swarm, info: INFO, ready: A.ready.then(() => undefined),
    update, stats, materials: MAT, atelier: A,
    setThrust(x) { thrust = Math.max(0, Math.min(1, x)); }, get thrust() { return thrust; },
    dispose() { if (disposed) return; disposed = true; swarm.removeFromParent(); proxy.removeFromParent(); [mBody, mDark, mGlow, mLights].forEach(m => m.dispose()); own.forEach(g => g.dispose()); glowMat.dispose(); A.release(); },
  };
}
