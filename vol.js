// ============================================================================
//  VOL — piloter un chasseur Taon dans le secteur de la station (mode « fly » de index.html)
//
//  const vol = createFlight({THREE, scene, canvas, ANISO, R, r, SPR, KS, sunDir, getAngle, getOmega, fleet, getWarFleet, audio, onQuit, extra})
//  extra (facultatif, ici l'ascenseur spatial) : {contacts(P, rho, hit), targets:[{name, center(p), rad, cls}], alert(p, v), avoid(p, T, out)}
//  vol.enter() / vol.exit() / vol.update(dt) / vol.cam (caméra de vol) / vol.engine (0..1, pour le son)
//
//  · mètres, repère de la scène (station au centre, axe de rotation Y) ; le chasseur a le nez en +Z, +X à bâbord (gauche)
//  · pilotage « arcade » assisté par défaut (consigne de vitesse, la vitesse suit le cap) ou « newtonien » (poussées pures)
//  · collisions : formes analytiques pour la station (tore, moyeu, collerette, rayons qui tournent, mât, radiateurs, miroir),
//    grille de voxels construite une fois par vaisseau (coque réelle, pas de bulle invisible), sphères pour les Taons en patrouille
//  · secteur sphérique de SECTOR mètres : alerte à 90 %, demi-tour assisté au-delà, mur amorti 2 km plus loin
// ============================================================================
import { buildEscadrille, PATROLS } from './vaisseau/taon.js';

import { NOEUDS, TSL } from './rendu.js';
export const SECTOR = 30000;          // rayon du secteur (m)
const HARD = 2000;                    // le mur amorti, au-delà de la limite
const RHO = 10;                       // rayon de collision du chasseur (23 m de long, 17 m d'envergure)
const SP_MAX = 500, SP_MIN = -60, BOOST = 2000, VMAX_N = 3000;
const SPAWN = [1000, -1300, 4800];    // côté soleil, sous le plan de l'anneau, à 5 km du centre
const LOFF = [[8.6, -0.3, -7.2], [-8.6, -0.3, -7.2], [0, 1.3, -11.4]]; // feux du Taon (comme taon.js)

export function createFlight(o) {
  const { THREE, scene, canvas, ANISO, R, r, SPR, KS, sunDir, getAngle, getOmega, fleet, getWarFleet, audio, onQuit } = o;
  const extra = o.extra || null;
  const $ = id => document.getElementById(id);
  const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const fmtD = m => m < 1000 ? Math.round(m) + ' m' : (m / 1000).toFixed(m < 10000 ? 1 : 0).replace('.', ',') + ' km';
  const fmtN = (v, d = 0) => v.toFixed(d).replace('.', ',');

  // ------------------------------------------------ caméra de vol (poursuite ou cockpit)
  const cam = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.8, 80000);
  cam.layers.enable(1);
  const NEAR = { chase: 0.8, cockpit: 0.5 };
  const EYE = V3(0, 1.85, 2.2);         // œil du pilote, sous la verrière (le nez reste bas dans le champ)
  const FLIP = new THREE.Quaternion().setFromAxisAngle(V3(0, 1, 0), Math.PI); // la caméra regarde en −Z, le nez est en +Z
  const TILT = new THREE.Quaternion().setFromAxisAngle(V3(1, 0, 0), -0.06);

  // ------------------------------------------------ le chasseur : un exemplaire du Taon de la flotte, hors escadrille
  const fighter = new THREE.Group(); fighter.name = 'chasseur-pilote'; fighter.visible = false; scene.add(fighter);
  let esc = null, mGlow = null, mLights = null;
  const _m = new THREE.Matrix4(), _s = new THREE.Matrix4(), _s2 = new THREE.Matrix4(), _c = new THREE.Color();
  function ensureFighter() {
    if (esc) return;
    esc = buildEscadrille({ THREE, ANISO, flights: [PATROLS[0]] }); // l'atelier (textures, matériaux) est partagé avec la flotte
    const sw = esc.extra, by = n => sw.children.find(c => c.name === n);
    fighter.add(sw);
    for (const m of [by('taons-coque'), by('taons-verriere')]) { m.count = 1; m.setMatrixAt(0, _m.identity()); m.instanceMatrix.needsUpdate = true; }
    mGlow = by('taons-jets'); mGlow.count = 1;
    mLights = by('taons-feux'); mLights.count = 3;
    LOFF.forEach((L, k) => mLights.setMatrixAt(k, _m.makeTranslation(L[0], L[1], L[2]).multiply(_s.makeScale(0.32, 0.32, 0.32))));
    mLights.instanceMatrix.needsUpdate = true;
    // feux de position sous le seuil du bloom : à 40 m de la caméra, ceux de l'escadrille (faits pour être vus de loin) éblouissent
    mLights.setColorAt(0, _c.setRGB(1.5, 0.08, 0.04)); mLights.setColorAt(1, _c.setRGB(0.04, 0.9, 0.14));
  }

  // ------------------------------------------------ poussière spatiale autour de la caméra (sensation de vitesse)
  const DUST = 700, DB = 360;
  const dustPos = new Float32Array(DUST * 3);
  for (let i = 0; i < DUST * 3; i++) dustPos[i] = (Math.random() * 2 - 1) * DB;
  const dustG = new THREE.BufferGeometry(); dustG.setAttribute('position', new (NOEUDS ? THREE.InstancedBufferAttribute : THREE.BufferAttribute)(dustPos, 3));
  const dotT = (() => { const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d'), gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.4, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 32, 32);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
  const dustM = { size: 0.5, map: dotT, color: 0x8fa4b8, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, fog: false };
  // WebGPU ne trace que des points d'un pixel : un sprite instancié par grain, même taille (atténuée avec la distance),
  // plafonnée à quelques pixels. L'attribut doit être un InstancedBufferAttribute : instancedBufferAttribute() ne le rend pas
  // instancié, et les 700 grains devenaient 700 fois le même quad géant, un voile blanc sur tout l'écran
  const dust = NOEUDS ? (() => { const m = new THREE.PointsNodeMaterial(dustM); m.positionNode = TSL.instancedBufferAttribute(dustG.attributes.position);
    m.sizeNode = TSL.min(dustM.size, TSL.positionView.z.negate().mul(0.01));
    const sp = new THREE.Sprite(m); sp.count = DUST; return sp; })() : new THREE.Points(dustG, new THREE.PointsMaterial(dustM));
  dust.frustumCulled = false; dust.visible = false; dust.userData.noAO = true; scene.add(dust);
  const dustO = V3();

  // ------------------------------------------------ état du vol
  const p = V3(), v = V3(), q = new THREE.Quaternion(), camQ = new THREE.Quaternion(), prev = V3();
  let active = false, view = 'chase', newton = false, sp = 0, s = 0, boostK = 0, eng = 0.1, engS = 0.1, chaseD = 42, invertY = false;
  let pendYaw = 0, pendPitch = 0, rollR = 0, yawR = 0, pitchR = 0, strafe = V3(), shake = 0, t = 0, ap = null, assist = false, lastBeep = 0;
  const keys = new Set();
  const fwd = V3(), up = V3(), left = V3(), _a = V3(), _b = V3(), _d = V3(), _n = V3(), _vs = V3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
  const AX = V3(1, 0, 0), AY = V3(0, 1, 0), AZ = V3(0, 0, 1);
  const axes = () => { fwd.set(0, 0, 1).applyQuaternion(q); up.set(0, 1, 0).applyQuaternion(q); left.set(1, 0, 0).applyQuaternion(q); };
  // orientation qui pointe le nez vers dir (haut le plus proche possible de upHint)
  const _mb = new THREE.Matrix4();
  function lookQuat(dir, upHint, out) {
    _a.copy(dir).normalize(); _b.copy(upHint).addScaledVector(_a, -upHint.dot(_a));
    if (_b.lengthSq() < 1e-6) _b.set(0, 0, 1).addScaledVector(_a, -_a.z); // nez à la verticale : on garde un haut horizontal
    if (_b.lengthSq() < 1e-6) _b.set(1, 0, 0).addScaledVector(_a, -_a.x); _b.normalize();
    _d.crossVectors(_b, _a); return out.setFromRotationMatrix(_mb.makeBasis(_d, _b, _a));
  }
  const turnToward = (dir, step) => { axes(); lookQuat(dir, up, _q2); q.rotateTowards(_q2, step); };

  // ------------------------------------------------ collisions : station (formes analytiques)
  const MIR_Y = 1160 * KS, MIR_R = 470 * KS + 4;
  const mirN = sunDir.clone().add(V3(0, -1, 0)).normalize(), mirC = V3(0, MIR_Y, 0);
  const struts = (() => { // les trois jambes de force derrière le miroir (même construction que index.html)
    const mir = new THREE.Object3D(); mir.position.copy(mirC); mir.lookAt(mirC.clone().add(mirN)); mir.scale.setScalar(KS); mir.updateMatrixWorld(true);
    const out = []; for (let k = 0; k < 3; k++) { const a = k / 3 * Math.PI * 2 + Math.PI / 6, u = V3(Math.cos(a), Math.sin(a), 0);
      out.push([u.clone().multiplyScalar(-10).setZ(-20).applyMatrix4(mir.matrixWorld), u.clone().multiplyScalar(470).setZ(-20).applyMatrix4(mir.matrixWorld)]); }
    return out; })();
  const RAD = [0, 1, 2, 3].map(k => { const a = k * Math.PI / 2 + 20 * Math.PI / 180; return [Math.cos(a), Math.sin(a)]; });
  const segClosest = (P, A, B, out) => { _a.subVectors(B, A); const u = clamp(_b.subVectors(P, A).dot(_a) / _a.lengthSq(), 0, 1); return out.copy(A).addScaledVector(_a, u); };
  const _cp = V3(), _ln = V3();
  // appelle hit(n, profondeur, vitesse de la surface) pour chaque contact ; rho = rayon de la sphère testée
  function stationContacts(P, rho, side, hit) {
    if (P.lengthSq() > 4200 * 4200) return;
    const rh = Math.hypot(P.x, P.z) || 1e-6, ux = P.x / rh, uz = P.z / rh;
    // tore (coque, nervures, feux)
    { const dx = rh - R, d = Math.hypot(dx, P.y), m = r + 4 + rho;
      if (d < m) { if (d < 1e-3) hit(_n.set(ux, 0, uz), m, null); else hit(_n.set(ux * dx / d, P.y / d, uz * dx / d), m - d, null); } }
    if (rh < 300 && P.y > -200 && P.y < 200) {
      // moyeu : cylindre r ≤ 95 m, y −138 → 135
      const dx = rh - 95, dy = Math.abs(P.y + 1.5) - 136.5, sy = Math.sign(P.y + 1.5) || 1;
      const sd = dx > 0 && dy > 0 ? Math.hypot(dx, dy) : Math.max(dx, dy);
      if (sd < rho) { if (dx > 0 && dy > 0) { const l = Math.hypot(dx, dy); hit(_n.set(ux * dx / l, sy * dy / l, uz * dx / l), rho - sd, null); }
        else if (dx > dy) hit(_n.set(ux, 0, uz), rho - sd, null); else hit(_n.set(0, sy, 0), rho - sd, null); }
      // collerette conique : de (96 m, y 62) à (255 m, y 20)
      { const ax = 96, ay = 62, bx = 255, by = 20, ex = bx - ax, ey = by - ay, u = clamp(((rh - ax) * ex + (P.y - ay) * ey) / (ex * ex + ey * ey), 0, 1);
        const cx = rh - (ax + ex * u), cy = P.y - (ay + ey * u), d = Math.hypot(cx, cy), m = rho + 2;
        if (d < m) { let nx = cx / (d || 1), ny = cy / (d || 1); if (d < 1e-3) { nx = 0.26; ny = 0.97; } hit(_n.set(ux * nx, ny, uz * nx), m - d, null); } }
    }
    // rayons (ils tournent avec la station) : tests dans le repère de la station
    if (Math.abs(P.y) < 40 + rho && rh > 80 && rh < R - r + 10) {
      const a = getAngle(), ca = Math.cos(a), sa = Math.sin(a), lx = P.x * ca - P.z * sa, lz = P.x * sa + P.z * ca, w = getOmega();
      for (let k = 0; k < 6; k++) {
        const th = (k + 0.5) * Math.PI / 3, c = Math.cos(th), sn = Math.sin(th), al = lx * c + lz * sn;
        if (al < 92 - rho || al > R - r) continue;
        const px = lx - al * c, pz = lz - al * sn, pd = Math.hypot(px, P.y, pz), rad = al > R - r - 45 ? 25 : al < 125 ? 18 : SPR + 1.5;
        if (pd < rad + rho) { const nlx = px / (pd || 1), nlz = pz / (pd || 1);
          hit(_n.set(nlx * ca + nlz * sa, P.y / (pd || 1), -nlx * sa + nlz * ca), rad + rho - pd, _vs.set(w * P.z, 0, -w * P.x)); }
      }
    }
    // mât (fixe), radiateurs
    if (rh < 14 + rho && P.y > 133 && P.y < MIR_Y) hit(_n.set(ux, 0, uz), 14 + rho - rh, null);
    if (P.y > 310 - rho && P.y < 550 + rho && rh < 110) for (const [c, sn] of RAD) {
      const al = P.x * c + P.z * sn; if (al < 8 || al > 103) continue;
      const px = P.x - al * c, pz = P.z - al * sn, pd = Math.hypot(px, pz);
      if (pd < rho + 1) hit(_n.set(px / (pd || 1), 0, pz / (pd || 1)), rho + 1 - pd, null);
    }
    // miroir primaire (disque incliné, ~1,8 km de diamètre) et ses jambes de force
    { _a.subVectors(P, mirC); const sd = _a.dot(mirN); _a.addScaledVector(mirN, -sd);
      if (_a.length() < MIR_R && sd > -6 - rho && sd < 3 + rho) { if (side >= 0) hit(_n.copy(mirN), 3 + rho - sd, null); else hit(_n.copy(mirN).negate(), sd + 6 + rho, null); } }
    for (const [A, B] of struts) { segClosest(P, A, B, _cp); _ln.subVectors(P, _cp); const d = _ln.length(), m = 2 * KS + 1 + rho; if (d < m) hit(_ln.divideScalar(d || 1), m - d, null); }
  }

  // ------------------------------------------------ collisions : vaisseaux (grille de voxels de la coque, construite une fois)
  const colliders = [], queue = [], known = new Set();
  let taonsShip = null;
  function syncFleet() {
    for (const S of fleet) { if (known.has(S.ship)) continue; known.add(S.ship); if (S.ship.extra) { taonsShip = S.ship; continue; } queue.push(S); }
  }
  // générateur : rend la main toutes les ~3 000 faces, pour travailler par tranches de quelques millisecondes
  function* buildCollider(S) {
    const g = S.ship.group; g.updateWorldMatrix(true, true);
    const W = g.matrixWorld.clone(), inv = W.clone().invert(), list = [], tm = new THREE.Matrix4();
    const walk = ob => {
      if (ob.isLOD) { if (ob.levels.length) walk(ob.levels[0].object); return; }
      if (ob.isMesh && ob.geometry && ob.geometry.attributes.position) {
        const mt = ob.material;
        if (!(mt && !Array.isArray(mt) && mt.transparent)) {
          const M = inv.clone().multiply(ob.matrixWorld);
          if (ob.isInstancedMesh) { const mats = []; for (let i = 0; i < ob.count; i++) { ob.getMatrixAt(i, tm); mats.push(M.clone().multiply(tm)); } list.push({ g: ob.geometry, mats }); }
          else list.push({ g: ob.geometry, mats: [M] });
        }
      }
      for (const c of ob.children) walk(c);
    };
    walk(g);
    const box = new THREE.Box3(), bb = new THREE.Box3();
    for (const L of list) { if (!L.g.boundingBox) L.g.computeBoundingBox(); for (const M of L.mats) box.union(bb.copy(L.g.boundingBox).applyMatrix4(M)); }
    if (box.isEmpty()) return;
    const sz = box.getSize(V3());
    let c = Math.max(2.5, Math.max(sz.x, sz.y, sz.z) / 220);
    const dims = () => [Math.ceil(sz.x / c) + 1, Math.ceil(sz.y / c) + 1, Math.ceil(sz.z / c) + 1];
    let [nx, ny, nz] = dims(); if (nx * ny * nz > 6e6) { c *= Math.cbrt(nx * ny * nz / 6e6); [nx, ny, nz] = dims(); }
    const grid = new Uint8Array(nx * ny * nz), mx = box.min.x, my = box.min.y, mz = box.min.z;
    const mark = (x, y, z) => { const i = Math.floor((x - mx) / c), j = Math.floor((y - my) / c), k = Math.floor((z - mz) / c);
      if (i >= 0 && j >= 0 && k >= 0 && i < nx && j < ny && k < nz) grid[i + nx * (j + ny * k)] = 1; };
    const step = c * 0.8;
    for (const L of list) {
      const P = L.g.attributes.position, n = P.count, idx = L.g.index, T = new Float32Array(n * 3);
      for (const M of L.mats) {
        const e = M.elements;
        for (let i = 0; i < n; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
          T[i * 3] = e[0] * x + e[4] * y + e[8] * z + e[12]; T[i * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; T[i * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14]; }
        const nt = idx ? idx.count / 3 : n / 3;
        for (let f = 0; f < nt; f++) {
          if ((f & 4095) === 4095) yield;
          const a = (idx ? idx.getX(f * 3) : f * 3) * 3, b = (idx ? idx.getX(f * 3 + 1) : f * 3 + 1) * 3, d = (idx ? idx.getX(f * 3 + 2) : f * 3 + 2) * 3;
          const ax = T[a], ay = T[a + 1], az = T[a + 2], ux = T[b] - ax, uy = T[b + 1] - ay, uz = T[b + 2] - az, vx = T[d] - ax, vy = T[d + 1] - ay, vz = T[d + 2] - az;
          const Lm = Math.sqrt(Math.max(ux * ux + uy * uy + uz * uz, vx * vx + vy * vy + vz * vz, (ux - vx) ** 2 + (uy - vy) ** 2 + (uz - vz) ** 2));
          const ns = Math.min(64, Math.ceil(Lm / step));
          if (ns <= 1) { mark(ax, ay, az); mark(ax + ux, ay + uy, az + uz); mark(ax + vx, ay + vy, az + vz); mark(ax + (ux + vx) / 3, ay + (uy + vy) / 3, az + (uz + vz) / 3); continue; }
          for (let i = 0; i <= ns; i++) for (let j = 0; j <= ns - i; j++) { const s1 = i / ns, s2 = j / ns; mark(ax + ux * s1 + vx * s2, ay + uy * s1 + vy * s2, az + uz * s1 + vz * s2); }
        }
      }
    }
    const C = box.getCenter(V3()).applyMatrix4(W);
    colliders.push({ name: S.name, W, inv, box, c, grid, nx, ny, nz, C, rad: sz.length() / 2 });
  }
  // préparation pendant les temps morts (une coque par créneau libre), pour que l'entrée en vol ne saccade pas
  let warming = false, job = null;
  function work(ms) {
    const t0 = performance.now();
    while (performance.now() - t0 < ms) { if (!job) { if (!queue.length) return; job = buildCollider(queue.shift()); } if (job.next().done) job = null; }
  }
  function warm() {
    syncFleet(); if (warming || !(queue.length || job)) return; warming = true;
    const idle = window.requestIdleCallback || (f => setTimeout(() => f({ timeRemaining: () => 8 }), 50));
    const go = dl => { work(Math.max(3, Math.min(10, dl.timeRemaining() - 1))); if (queue.length || job) idle(go, { timeout: 1000 }); else warming = false; };
    idle(go, { timeout: 1000 });
  }
  const _lp = V3(), _sum = V3();
  // contact avec un vaisseau : renvoie la normale (monde) dans out, ou null
  function shipContact(Cl, P, rho, out) {
    _lp.copy(P).applyMatrix4(Cl.inv); const B = Cl.box, c = Cl.c;
    if (_lp.x < B.min.x - rho || _lp.y < B.min.y - rho || _lp.z < B.min.z - rho || _lp.x > B.max.x + rho || _lp.y > B.max.y + rho || _lp.z > B.max.z + rho) return null;
    const i0 = Math.max(0, Math.floor((_lp.x - rho - B.min.x) / c)), i1 = Math.min(Cl.nx - 1, Math.floor((_lp.x + rho - B.min.x) / c));
    const j0 = Math.max(0, Math.floor((_lp.y - rho - B.min.y) / c)), j1 = Math.min(Cl.ny - 1, Math.floor((_lp.y + rho - B.min.y) / c));
    const k0 = Math.max(0, Math.floor((_lp.z - rho - B.min.z) / c)), k1 = Math.min(Cl.nz - 1, Math.floor((_lp.z + rho - B.min.z) / c));
    let hit = false; _sum.set(0, 0, 0);
    for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      if (!Cl.grid[i + Cl.nx * (j + Cl.ny * k)]) continue;
      const dx = _lp.x - (B.min.x + (i + 0.5) * c), dy = _lp.y - (B.min.y + (j + 0.5) * c), dz = _lp.z - (B.min.z + (k + 0.5) * c), d = Math.hypot(dx, dy, dz);
      if (d > rho + c * 0.5) continue;
      hit = true; const w = 1 / Math.max(d, 0.5); _sum.x += dx * w; _sum.y += dy * w; _sum.z += dz * w;
    }
    if (!hit) return null;
    if (_sum.lengthSq() < 1e-8) _sum.copy(_lp).sub(B.getCenter(_a));
    return out.copy(_sum).transformDirection(Cl.W);
  }

  // ------------------------------------------------ réponse aux contacts
  let impact = 0;
  const REST = 0.3, FRIC = 0.25, _vr = V3(), _vt = V3();
  function respond(n, vs) {
    _vr.copy(v); if (vs) _vr.sub(vs);
    const vn = _vr.dot(n);
    if (vn < 0) { impact = Math.max(impact, -vn); _vr.addScaledVector(n, -(1 + REST) * vn); _vt.copy(_vr).addScaledVector(n, -_vr.dot(n)); _vr.addScaledVector(_vt, -FRIC); }
    v.copy(_vr); if (vs) v.add(vs);
  }
  const _tp = V3(), _tm = new THREE.Matrix4(), _cn = V3();
  function collide() {
    let any = false;
    // station : on repousse hors de la surface
    const side = prev.clone().sub(mirC).dot(mirN) >= -1.5 ? 1 : -1;
    stationContacts(p, RHO, side, (n, depth, vs) => { p.addScaledVector(n, depth); respond(n, vs); any = true; });
    // ascenseur spatial : câble, brins, gare, nœud, contrepoids, cabines
    if (extra) extra.contacts(p, RHO, (n, depth, vs) => { p.addScaledVector(n, depth); respond(n, vs); any = true; });
    // vaisseaux au mouillage et flotte : retour à la dernière position libre
    for (const Cl of colliders) {
      if (p.distanceToSquared(Cl.C) > (Cl.rad + RHO + 5) ** 2) continue;
      if (shipContact(Cl, p, RHO, _cn)) { p.copy(prev); if (shipContact(Cl, p, RHO, _a)) p.addScaledVector(_cn, Cl.c); respond(_cn, null); any = true; }
    }
    // les 24 Taons de l'escadrille (sphères)
    const wf = getWarFleet();
    if (taonsShip && wf && p.distanceToSquared(wf.group.position) < 7000 * 7000) {
      const mB = taonsShip.extra.children[0];
      for (let i = 0; i < mB.count; i++) { mB.getMatrixAt(i, _tm); _tp.setFromMatrixPosition(_tm).applyMatrix4(wf.group.matrixWorld);
        const d = p.distanceTo(_tp), m = 12 + RHO; if (d < m) { _n.subVectors(p, _tp).divideScalar(d || 1); p.addScaledVector(_n, m - d); respond(_n, null); any = true; } }
    }
    return any;
  }

  // ------------------------------------------------ cibles du HUD (marqueurs)
  const hud = document.createElement('div'); hud.id = 'fhud';
  hud.innerHTML = '<div id="fmks"></div><div id="faim"></div><div id="fpro"></div><div id="falert" role="status"></div><div id="fmsg" aria-live="polite"></div>' +
    '<div id="ftouch"><button type="button" data-k="KeyW">Gaz +</button><button type="button" data-k="KeyS">Gaz −</button><button type="button" data-k="ShiftLeft">Boost</button><button type="button" data-k="KeyX">Arrêt</button></div>';
  document.body.appendChild(hud);
  const css = document.createElement('style');
  css.textContent = `#fhud{position:fixed;inset:0;pointer-events:none;z-index:4;display:none;font:12px/1.3 Sora,system-ui,sans-serif;overflow:hidden}
body.m-fly #fhud{display:block}body.m-fly #cross{display:none!important}
.fmk{position:absolute;left:0;top:0;white-space:nowrap;color:#9fe6ff;text-shadow:0 1px 4px #000,0 0 2px #000;will-change:transform}
.fmk i{position:absolute;left:-6px;top:-6px;width:12px;height:12px;border:1.5px solid currentColor;transform:rotate(45deg);border-radius:2px}
.fmk span{position:absolute;left:12px;top:-9px}.fmk b{font-weight:600}
.fmk.st{color:#ffd79a}.fmk.war{color:#ffb3a8}
.fmk.off i{border:0;width:0;height:0;left:-7px;top:-7px;border-left:14px solid currentColor;border-top:7px solid transparent;border-bottom:7px solid transparent;transform:rotate(var(--a))}
.fmk.off span{left:-40px;top:10px;text-align:center;width:80px;white-space:normal}
#faim{position:absolute;left:0;top:0;width:34px;height:34px;margin:-17px 0 0 -17px;border:1.5px solid rgba(190,240,255,.7);border-radius:50%;will-change:transform}
#faim:after{content:'';position:absolute;left:50%;top:50%;width:3px;height:3px;margin:-1.5px 0 0 -1.5px;background:#bff0ff;border-radius:50%}
#fpro{position:absolute;left:0;top:0;width:16px;height:16px;margin:-8px 0 0 -8px;border:2px solid #9dff9d;border-radius:50%;will-change:transform;display:none}
#fpro:before,#fpro:after{content:'';position:absolute;background:#9dff9d}#fpro:before{left:-9px;top:5px;width:7px;height:2px;box-shadow:23px 0 0 #9dff9d}#fpro:after{left:5px;top:-9px;width:2px;height:7px}
#falert{position:absolute;left:50%;top:16px;transform:translateX(-50%);background:rgba(70,24,0,.78);border:1px solid #ff9a3c;color:#ffd9b0;border-radius:999px;padding:7px 18px;font-size:14px;display:none;text-align:center;max-width:calc(100vw - 40px)}
#falert.crit{background:rgba(90,8,8,.82);border-color:#ff5a4a}
#fmsg{position:absolute;left:50%;bottom:calc(14vh + 40px);transform:translateX(-50%);background:rgba(6,12,18,.7);border-radius:999px;padding:7px 18px;font-size:14px;opacity:0;transition:opacity .5s;text-align:center;max-width:calc(100vw - 40px)}
#fmsg.on{opacity:1}
#ftouch{position:absolute;left:50%;transform:translateX(-50%);bottom:84px;display:none;gap:8px;pointer-events:auto}
#ftouch button{min-height:52px;min-width:72px;white-space:nowrap;background:rgba(10,17,25,.78)}#ftouch button.on{background:#0d3442;border-color:#6fe3ff}
@media (pointer:coarse){body.m-fly #ftouch{display:flex}body.m-fly #prompt{display:none}}
body.m-fly #bSnd{top:100px}
@media (max-width:700px){body.m-fly #iS{display:none}body.m-fly #iacts{left:12px;right:12px;bottom:12px;justify-content:center}body.m-fly #iacts button{min-height:40px;padding:0 10px;font-size:12px}
  .fmk.war:not(.flag) span{display:none}#ftouch button{min-width:64px}}
body:not(.m-fly) #bHome,body:not(.m-fly) #bView,body:not(.m-fly) #bNewt{display:none}
#ihint kbd{font:inherit;font-weight:600;color:#e8eef4}`;
  document.head.appendChild(css);
  const touchEl = $('ftouch'), mkBox = $('fmks'), aim = $('faim'), pro = $('fpro'), alertEl = $('falert'), msgEl = $('fmsg');
  const targets = [];
  let nFleet = 0;
  function syncTargets() {
    if (targets.length && nFleet === fleet.length) return;
    const add = (name, center, rad, cls) => { const el = document.createElement('div'); el.className = 'fmk ' + (cls || ''); el.innerHTML = '<i></i><span></span>'; mkBox.appendChild(el); targets.push({ name, center, rad, el, span: el.lastChild, last: '' }); };
    if (!targets.length) { add('Station', () => _a.set(0, 0, 0), 2500, 'st'); if (extra) for (const T of extra.targets) add(T.name, T.center, T.rad, T.cls); }
    for (let i = nFleet; i < fleet.length; i++, nFleet++) {
      const S = fleet[i], f = (S.ship.info && S.ship.info.focus) || {}, cen = V3(...(f.center || [0, 0, 0]));
      const war = i >= 3;
      add(S.name, () => { S.ship.group.updateWorldMatrix(true, false); return _a.copy(cen).applyMatrix4(S.ship.group.matrixWorld); }, S.ship.extra ? 60 : f.radius || 300, war ? (i === 3 ? 'war flag' : 'war') : '');
    }
  }

  // ------------------------------------------------ entrées
  let layout = null;
  if (navigator.keyboard && navigator.keyboard.getLayoutMap) navigator.keyboard.getLayoutMap().then(m => { layout = m; if (active) writeHint(); }).catch(() => { });
  const FALL = { KeyW: 'Z/W', KeyA: 'Q/A', KeyQ: 'A/Q', KeyS: 'S', KeyD: 'D', KeyE: 'E', KeyC: 'C', KeyX: 'X', KeyV: 'V', KeyN: 'N', KeyR: 'R', KeyH: 'H', KeyI: 'I' };
  const lab = code => { const k = layout && layout.get(code); return k ? k.toUpperCase() : FALL[code] || code; };
  const k = c => '<kbd>' + lab(c) + '</kbd>';
  let hintOn = true;
  function writeHint() {
    const h = $('ihint'); if (!h) return;
    h.innerHTML = hintOn ? `Clic : souris aux commandes (tangage, lacet) · glisser sans clic : idem<br>${k('KeyW')} ${k('KeyS')} accélérer, ralentir · <kbd>Maj</kbd> boost · ${k('KeyX')} arrêt<br>` +
      `${k('KeyA')} ${k('KeyD')} roulis · ${k('KeyQ')} ${k('KeyE')} dérive · <kbd>Espace</kbd> ${k('KeyC')} monter, descendre · <kbd>flèches</kbd> tangage, lacet<br>` +
      `${k('KeyV')} vue cockpit · ${k('KeyN')} pilotage newtonien · ${k('KeyR')} revenir à la station · ${k('KeyI')} inverser la souris · molette : recul de la caméra<br>` +
      `<kbd>Échap</kbd> libère la souris, une seconde fois pour quitter · ${k('KeyH')} masquer l'aide` : `${k('KeyH')} afficher les commandes`;
  }
  // un appui bref : ±10 m/s de consigne ; maintenu : la consigne défile
  const tap = c => { if (newton) return; if (c === 'KeyW') sp = Math.min(SP_MAX, sp + 10); if (c === 'KeyS') sp = Math.max(SP_MIN, sp - 10); };
  const PILOT = ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'KeyQ', 'KeyE', 'Space', 'KeyC', 'KeyX', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
  const HANDLED = new Set([...PILOT, 'ShiftLeft', 'ShiftRight', 'KeyV', 'KeyN', 'KeyR', 'KeyH', 'KeyI', 'Escape']);
  let unlockT = -1;
  addEventListener('keydown', e => {
    if (!active || e.ctrlKey || e.metaKey || e.altKey) return;
    if (!HANDLED.has(e.code)) return;
    e.preventDefault();
    if (e.code === 'Escape') { if (document.pointerLockElement !== canvas && performance.now() - unlockT > 400) onQuit(); return; }
    if (e.repeat) { keys.add(e.code); return; }
    keys.add(e.code);
    if (PILOT.includes(e.code) && ap) cancelAp();
    tap(e.code);
    if (e.code === 'KeyV') toggleView();
    if (e.code === 'KeyN') toggleNewton();
    if (e.code === 'KeyR') goHome();
    if (e.code === 'KeyH') { hintOn = !hintOn; writeHint(); }
    if (e.code === 'KeyI') { invertY = !invertY; msg(invertY ? 'Souris : axe vertical inversé' : 'Souris : axe vertical normal'); }
  });
  addEventListener('keyup', e => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());
  const locked = () => document.pointerLockElement === canvas;
  document.addEventListener('pointerlockchange', () => { if (!locked()) unlockT = performance.now(); });
  canvas.addEventListener('click', () => { if (!active || locked()) return; try { const pr = canvas.requestPointerLock(); if (pr && pr.catch) pr.catch(() => { }); } catch (e) { } });
  const SENS = 0.0022;
  const steer = (dx, dy, k = 1) => { pendYaw -= dx * SENS * k; pendPitch += (invertY ? -dy : dy) * SENS * k; if (ap && Math.hypot(dx, dy) > 2) cancelAp(); };
  addEventListener('mousemove', e => { if (active && locked()) steer(e.movementX, e.movementY); });
  let drag = null;
  canvas.addEventListener('pointerdown', e => { if (!active || locked()) return; drag = { x: e.clientX, y: e.clientY, id: e.pointerId }; });
  addEventListener('pointermove', e => { if (!drag || e.pointerId !== drag.id || locked()) return; steer(e.clientX - drag.x, e.clientY - drag.y, 1.6); drag.x = e.clientX; drag.y = e.clientY; });
  addEventListener('pointerup', e => { if (drag && e.pointerId === drag.id) drag = null; });
  canvas.addEventListener('wheel', e => { if (!active || view !== 'chase') return; chaseD = clamp(chaseD * (e.deltaY > 0 ? 1.12 : 1 / 1.12), 16, 160); }, { passive: true });
  hud.querySelectorAll('#ftouch button').forEach(b => {
    const c = b.dataset.k, on = ev => { ev.preventDefault(); keys.add(c); tap(c); b.classList.add('on'); if (ap && c !== 'ShiftLeft') cancelAp(); }, off = () => { keys.delete(c); b.classList.remove('on'); };
    b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('pointerleave', off);
  });
  let msgT = 0;
  function msg(txt, dur = 3) { msgEl.textContent = txt; msgEl.classList.add('on'); msgT = dur; }

  // ------------------------------------------------ commandes de haut niveau
  function setLabels() {
    const bv = $('bView'), bn = $('bNewt');
    if (bv) bv.textContent = view === 'chase' ? 'Vue cockpit (V)' : 'Vue de poursuite (V)';
    if (bn) bn.textContent = newton ? 'Pilotage arcade (N)' : 'Pilotage newtonien (N)';
  }
  function toggleView() { view = view === 'chase' ? 'cockpit' : 'chase'; cam.near = NEAR[view]; cam.updateProjectionMatrix(); setLabels(); msg(view === 'chase' ? 'Vue de poursuite' : 'Vue cockpit', 1.5); }
  function toggleNewton() {
    newton = !newton; axes();
    if (!newton) { s = clamp(v.dot(fwd), SP_MIN, BOOST); sp = clamp(s, SP_MIN, SP_MAX); }
    setLabels(); msg(newton ? 'Pilotage newtonien : la vitesse se conserve, chaque poussée compte (X : annuler la vitesse)' : 'Pilotage arcade : la vitesse suit le cap', 3.5);
  }
  function goHome() {
    if (ap) { cancelAp(); return; }
    const dir = p.lengthSq() > 1e4 ? p.clone().normalize() : V3(0, -1, 0);
    if (Math.abs(dir.y) < 0.35) { dir.y = (Math.sign(dir.y) || -1) * 0.35; const h = Math.hypot(dir.x, dir.z) || 1, k2 = Math.sqrt(1 - 0.35 * 0.35) / h; dir.x *= k2; dir.z *= k2; }
    ap = { T: dir.multiplyScalar(4200), phase: 'go' };
    { const h = Math.hypot(ap.T.x, ap.T.z); if (h < 900) { const hx = h > 1 ? ap.T.x / h : 1, hz = h > 1 ? ap.T.z / h : 0; ap.T.x = hx * 900; ap.T.z = hz * 900; } } // à l'écart du câble de l'ascenseur
    msg('Autopilote : retour vers la station · une commande de pilotage pour reprendre la main', 4);
    const b = $('bHome'); if (b) b.textContent = 'Annuler le retour (R)';
  }
  function cancelAp(silent) { if (!ap) return; ap = null; axes(); sp = clamp(s, SP_MIN, SP_MAX); const b = $('bHome'); if (b) b.textContent = 'Revenir à la station (R)'; if (!silent) msg('Commandes manuelles', 1.5); }

  // évitement : premier obstacle (vaisseau, anneau) sur le segment p → T ; renvoie un point de passage
  const _w = V3();
  function waypoint(T) {
    _d.subVectors(T, p); const L2 = _d.lengthSq();
    let best = null, bu = 2;
    for (const Cl of colliders) {
      const u = clamp(_b.subVectors(Cl.C, p).dot(_d) / L2, 0, 1); if (u <= 0 || u >= bu) continue;
      _cp.copy(p).addScaledVector(_d, u); const dd = _cp.distanceTo(Cl.C);
      if (dd < Cl.rad + 250 && p.distanceTo(Cl.C) > Cl.rad * 0.6) { bu = u; best = Cl; _ln.subVectors(_cp, Cl.C); if (_ln.lengthSq() < 1) _ln.set(0, 1, 0); _ln.normalize(); }
    }
    if (best) return _w.copy(best.C).addScaledVector(_ln, best.rad + 600);
    if (extra && extra.avoid(p, T, _w)) return _w;
    for (let i = 1; i <= 24; i++) { _cp.copy(p).addScaledVector(_d, i / 24); const rh = Math.hypot(_cp.x, _cp.z);
      if (Math.hypot(rh - R, _cp.y) < r + 250 || (rh < 300 && Math.abs(_cp.y) < 400)) return _w.set(p.x, (Math.sign(T.y) || -1) * Math.max(600, Math.abs(p.y) + 300), p.z); }
    return _w.copy(T);
  }

  // ------------------------------------------------ entrée / sortie
  function enter() {
    ensureFighter(); syncFleet(); syncTargets();
    p.set(...SPAWN); lookQuat(_d.copy(p).negate(), AY, q); axes();
    sp = s = 80; v.copy(fwd).multiplyScalar(s); strafe.set(0, 0, 0); pendYaw = pendPitch = rollR = yawR = pitchR = 0; ap = null; assist = false; impact = 0; shake = 0;
    newton = false; view = 'chase'; cam.near = NEAR.chase; cam.fov = 62; cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix();
    camQ.copy(q).multiply(FLIP).multiply(TILT); placeCam(0);
    for (let i = 0; i < DUST * 3; i++) dustPos[i] = (Math.random() * 2 - 1) * DB; dustO.copy(cam.position); dust.position.copy(dustO); dustG.attributes.position.needsUpdate = true;
    fighter.visible = dust.visible = true; active = true; keys.clear(); hintOn = true; writeHint(); setLabels();
    const b = $('bHome'); if (b) b.textContent = 'Revenir à la station (R)';
    const pr = $('prompt'); if (pr) pr.textContent = 'Clic pour prendre les commandes à la souris';
    msg(matchMedia('(pointer:coarse)').matches ? 'Chasseur Taon paré · glisser sur l\u2019écran pour diriger, « Gaz + » pour accélérer' : 'Chasseur Taon paré · ' + lab('KeyW') + ' pour accélérer, clic pour piloter à la souris', 5);
  }
  function exit() {
    if (!active) return; active = false; ap = null; keys.clear(); drag = null;
    fighter.visible = dust.visible = false; alertEl.style.display = 'none'; msgEl.classList.remove('on');
    if (locked()) document.exitPointerLock();
    const pr = $('prompt'); if (pr) pr.textContent = 'Clic pour regarder autour';
  }

  // ------------------------------------------------ caméra
  const _off = V3();
  function placeCam(dt) {
    if (view === 'cockpit') { camQ.copy(q).multiply(FLIP); cam.position.copy(EYE).applyQuaternion(q).add(p); }
    else {
      _q.copy(q).multiply(FLIP).multiply(TILT); camQ.slerp(_q, dt ? 1 - Math.exp(-dt * 7) : 1);
      const D = chaseD * (1 + 0.25 * boostK);
      cam.position.copy(_off.set(0, D * 0.19, D).applyQuaternion(camQ)).add(p);
      stationContacts(cam.position, 2, 1, (n, depth) => cam.position.addScaledVector(n, depth)); // la caméra ne traverse pas la station
      if (extra) extra.contacts(cam.position, 2, (n, depth) => cam.position.addScaledVector(n, depth));
    }
    cam.quaternion.copy(camQ);
    if (shake > 0.01) cam.position.add(_off.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(shake * (view === 'cockpit' ? 0.5 : 2.5)));
    const f = 62 + 10 * boostK; if (Math.abs(cam.fov - f) > 0.01) { cam.fov = f; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld();
  }

  // ------------------------------------------------ boucle
  let hudT = 0;
  function update(dt) {
    if (!active) return;
    t += dt;
    syncFleet(); syncTargets();
    if (queue.length || job) work(4);
    axes();
    // --- rotation : souris (lissée, plafonnée), clavier (taux), roulis
    const key = c => keys.has(c) ? 1 : 0;
    const kY = key('ArrowLeft') - key('ArrowRight'), kP = (key('ArrowUp') - key('ArrowDown')) * (invertY ? -1 : 1), kR = key('KeyD') - key('KeyA');
    const ks = 1 - Math.exp(-dt * 6);
    yawR += (kY * 1.1 - yawR) * ks; pitchR += (kP * 1.1 - pitchR) * ks; rollR += (kR * 1.8 - rollR) * ks;
    const km = 1 - Math.exp(-dt * 14), MR = 2.4 * dt;
    const dyaw = clamp(pendYaw * km, -MR, MR), dpit = clamp(pendPitch * km, -MR, MR); pendYaw -= dyaw; pendPitch -= dpit;
    pendYaw = clamp(pendYaw, -1.5, 1.5); pendPitch = clamp(pendPitch, -1.5, 1.5);
    q.multiply(_q.setFromAxisAngle(AY, dyaw + yawR * dt)).multiply(_q.setFromAxisAngle(AX, dpit - pitchR * dt)).multiply(_q.setFromAxisAngle(AZ, rollR * dt)).normalize();
    // --- limite du secteur, autopilote (ils orientent le nez)
    const dist = p.length();
    assist = dist > SECTOR;
    if (assist && !ap) turnToward(_n.copy(p).negate(), 1.1 * dt);
    let apTarget = null;
    if (ap) {
      if (ap.phase === 'go') {
        const W = waypoint(ap.T), dW = W.distanceTo(p), dT = ap.T.distanceTo(p);
        turnToward(_n.subVectors(W, p), 1.8 * dt); axes();
        const al = Math.max(0, fwd.dot(_n.normalize()));
        apTarget = Math.min(BOOST, Math.max(12, Math.min(dW, dT) * 0.5)) * al * al;
        if (dT < 90) { ap.phase = 'face'; msg('Arrivée près de la station', 2.5); }
      } else {
        apTarget = 0; turnToward(_n.copy(p).negate(), 1.2 * dt); axes();
        if (fwd.dot(_n.normalize()) > 0.9995 && Math.abs(s) < 2) { cancelAp(true); sp = 0; msg('Station en vue · à vous', 2.5); }
      }
    }
    axes();
    // --- poussées
    const boosting = (keys.has('ShiftLeft') || keys.has('ShiftRight')) && !ap;
    boostK += ((boosting ? 1 : 0) - boostK) * (1 - Math.exp(-dt * 3));
    const tx = key('KeyQ') - key('KeyE'), ty = key('Space') - key('KeyC');
    let engT;
    if (!newton || ap) {
      // arcade : consigne de vitesse, la vitesse suit le cap (avec un léger dérapage)
      if (!ap) { if (keys.has('KeyW')) sp = Math.min(SP_MAX, sp + 300 * dt); if (keys.has('KeyS')) sp = Math.max(SP_MIN, sp - 300 * dt); if (keys.has('KeyX')) sp = 0; }
      const target = ap ? apTarget : boosting ? BOOST : sp, s0 = s;
      s += clamp(target - s, -(s > SP_MAX ? 900 : 260) * dt, (boosting || ap ? 520 : 160) * dt);
      if (assist) s = Math.min(s, Math.max(150, s - 200 * dt));
      strafe.x += (tx * 70 - strafe.x) * ks; strafe.y += (ty * 70 - strafe.y) * ks;
      _d.copy(fwd).multiplyScalar(s).addScaledVector(left, strafe.x).addScaledVector(up, strafe.y);
      v.lerp(_d, 1 - Math.exp(-dt * 2.4));
      engT = 0.12 + 0.3 * Math.abs(s) / BOOST + Math.max(0, (s - s0) / dt) / 350 + 0.3 * boostK;
    } else {
      // newtonien : chaque poussée est une accélération, rien ne freine sinon les tuyères
      const thr = key('KeyW') * (boosting ? 160 : 45) - key('KeyS') * 25;
      _d.copy(fwd).multiplyScalar(thr).addScaledVector(left, tx * 15).addScaledVector(up, ty * 15);
      if (keys.has('KeyX') && v.lengthSq() > 0.01) { const vl = v.length(); _d.copy(v).multiplyScalar(-Math.min(160, vl / Math.max(dt, 1e-3)) / vl); }
      if (assist) _d.addScaledVector(_n.copy(p).normalize(), -80);
      v.addScaledVector(_d, dt); if (v.length() > VMAX_N) v.setLength(VMAX_N);
      s = v.dot(fwd);
      engT = 0.08 + Math.max(0, thr) / 160 + (keys.has('KeyX') ? 0.5 : 0);
    }
    eng = clamp(engT, 0, 1); engS += (eng - engS) * (1 - Math.exp(-dt * 6));
    // --- intégration en sous-pas de 4 m maximum (aucun obstacle ne peut être traversé, même au boost)
    impact = 0;
    const n = Math.min(200, Math.max(1, Math.ceil(v.length() * dt / 4))), h = dt / n;
    for (let i = 0; i < n; i++) { prev.copy(p); p.addScaledVector(v, h); if (collide()) { if (i < n - 1 && v.length() * h < 0.5) break; } }
    // mur amorti au-delà de la limite
    const d2 = p.length();
    if (d2 > SECTOR) { _n.copy(p).divideScalar(d2); const vo = v.dot(_n); if (vo > 0) v.addScaledVector(_n, -vo * (1 - Math.exp(-dt * 6 * (d2 - SECTOR) / HARD))); }
    if (d2 > SECTOR + HARD) { p.setLength(SECTOR + HARD); const vo = v.dot(_n); if (vo > 0) v.addScaledVector(_n, -vo); }
    if (impact > 12) {
      shake = Math.min(1, Math.max(shake, impact / 150)); audio.thud && audio.thud(Math.min(1, impact / 250));
      msg(impact > 120 ? 'Choc violent ! (' + Math.round(impact) + ' m/s)' : 'Contact', 1.6);
      if (ap) cancelAp(true);
      axes(); if (!newton) { s = clamp(v.dot(fwd), SP_MIN, Math.abs(s)); if (impact > 40) sp = 0; }
    }
    shake *= Math.exp(-dt * 4);
    // --- chasseur : position, lueur des tuyères, feux
    fighter.position.copy(p); fighter.quaternion.copy(q);
    if (mGlow) {
      // le jet s'allonge depuis le col de la tuyère (z = −12,1), sans s'en détacher
      mGlow.setMatrixAt(0, _m.makeTranslation(0, 0, -12.1).multiply(_s.makeScale(1, 1, 0.55 + 1.05 * engS)).multiply(_s2.makeTranslation(0, 0, 12.1))); mGlow.instanceMatrix.needsUpdate = true;
      mGlow.material.emissiveIntensity = 0.4 + 2.8 * engS;
      const st = ((t / 1.4) % 1) < 0.05 ? 0.8 : 0; mLights.setColorAt(2, _c.setRGB(st, st, st)); mLights.instanceColor.needsUpdate = true;
    }
    placeCam(dt);
    // --- poussière : un cube de 720 m qui suit la caméra (les grains sont recyclés de l'autre côté)
    { const P = dustPos, cx = cam.position.x - dustO.x, cy = cam.position.y - dustO.y, cz = cam.position.z - dustO.z;
      for (let i = 0; i < DUST * 3; i += 3) {
        let x = P[i] - cx, y = P[i + 1] - cy, z = P[i + 2] - cz;
        if (x > DB || x < -DB) x -= Math.round(x / (2 * DB)) * 2 * DB; if (y > DB || y < -DB) y -= Math.round(y / (2 * DB)) * 2 * DB; if (z > DB || z < -DB) z -= Math.round(z / (2 * DB)) * 2 * DB;
        P[i] = x + cx; P[i + 1] = y + cy; P[i + 2] = z + cz;
      }
      dustG.attributes.position.needsUpdate = true; }
    updateHud(dt, d2);
  }

  // ------------------------------------------------ HUD
  const _pv = V3();
  function screen(P, out) { // coordonnées écran (px) + derrière ?
    _pv.copy(P).applyMatrix4(cam.matrixWorldInverse); const behind = _pv.z > 0;
    _b.copy(P).project(cam); out.x = (_b.x + 1) / 2 * innerWidth; out.y = (1 - _b.y) / 2 * innerHeight; out.behind = behind; out.cx = _pv.x; out.cy = _pv.y; return out;
  }
  const sc = {};
  function updateHud(dt, dist) {
    const W = innerWidth, H = innerHeight, txt = (hudT -= dt) <= 0; if (txt) hudT = 0.12;
    for (const T of targets) {
      const C = T.center(p), d = C.distanceTo(cam.position), el = T.el;
      if (d < T.rad * 0.9) { el.style.display = 'none'; continue; }
      el.style.display = ''; screen(C, sc);
      const on = !sc.behind && sc.x > 30 && sc.x < W - 30 && sc.y > 30 && sc.y < H - 30;
      if (on) { if (el.classList.contains('off')) el.classList.remove('off'); el.style.transform = `translate(${sc.x}px,${sc.y}px)`; }
      else {
        let dx = sc.cx, dy = -sc.cy; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
        const k = Math.min((W / 2 - 60) / Math.max(Math.abs(dx), 1e-3), (H / 2 - 60) / Math.max(Math.abs(dy), 1e-3));
        if (!el.classList.contains('off')) el.classList.add('off');
        el.style.transform = `translate(${W / 2 + dx * k}px,${H / 2 + dy * k}px)`; el.style.setProperty('--a', Math.atan2(dy, dx) + 'rad');
      }
      if (txt) { const s2 = '<b>' + T.name + '</b> · ' + fmtD(d); if (s2 !== T.last) { T.span.innerHTML = s2; T.last = s2; } }
    }
    // réticule (axe du nez, à 2 km) et vecteur vitesse
    screen(_d.copy(fwd).multiplyScalar(2000).add(p), sc); aim.style.transform = `translate(${sc.x}px,${sc.y}px)`;
    const vl = v.length();
    if (vl > 2) { screen(_d.copy(v).multiplyScalar(2000 / vl).add(p), sc); pro.style.display = sc.behind ? 'none' : 'block'; pro.style.transform = `translate(${sc.x}px,${sc.y}px)`; } else pro.style.display = 'none';
    // alerte de limite
    let al = '', crit = false;
    if (dist > SECTOR) { al = 'Hors du secteur : demi-tour assisté vers la station'; crit = true; }
    else if (dist > SECTOR * 0.9) al = 'Limite du secteur dans ' + fmtD(SECTOR - dist) + ' · faites demi-tour';
    else if (extra) { const x = extra.alert(p, v); if (x) { al = x.txt; crit = x.crit; } }
    if (al) { if (alertEl.textContent !== al) alertEl.textContent = al; alertEl.style.display = 'block'; alertEl.classList.toggle('crit', crit);
      if (t - lastBeep > (crit ? 1 : 2)) { lastBeep = t; audio.beep && audio.beep(crit); } }
    else alertEl.style.display = 'none';
    if (msgT > 0 && (msgT -= dt) <= 0) msgEl.classList.remove('on');
    if (txt) {
      // boutons tactiles et messages au-dessus de la barre d'actions (qui passe sur plusieurs lignes sur un écran étroit)
      const ia = $('iacts'), tb = ia ? ia.getBoundingClientRect() : null;
      if (tb) { const b = Math.round(H - tb.top + 10); touchEl.style.bottom = b + 'px'; msgEl.style.bottom = Math.max(b + (touchEl.offsetHeight ? touchEl.offsetHeight + 10 : 0), H * 0.14 + 40) + 'px'; }
      const rG = $('rG'), rA = $('rA');
      if (rG) rG.textContent = fmtN(vl) + ' m/s';
      if (rA) {
        const mode = ap ? 'Autopilote' : newton ? 'Newtonien' : 'Arcade · consigne ' + fmtN(sp) + ' m/s';
        rA.innerHTML = (boostK > 0.5 ? '<b style="color:#ffcf8a;font-size:13px">BOOST</b> · ' : '') + mode + '<br>Station ' + fmtD(Math.max(0, p.length())) + ' · limite ' + fmtD(Math.max(0, SECTOR - p.length()));
      }
    }
  }

  return {
    cam, enter, exit, update, warm, SECTOR,
    get active() { return active; }, get engine() { return engS; }, get boost() { return boostK; },
    resize(w, h) { cam.aspect = w / h; cam.updateProjectionMatrix(); },
    // pour les tests
    debug: {
      p, v, q, keys, colliders, get s() { return s; }, set s(x) { s = x; }, get sp() { return sp; }, set sp(x) { sp = x; }, get view() { return view; }, get newton() { return newton; }, get ap() { return ap; },
      setPose(pos, dir, speed = 0) { p.set(...pos); lookQuat(V3(...dir), AY, q); axes(); s = sp = speed; v.copy(fwd).multiplyScalar(speed); camQ.copy(q).multiply(FLIP).multiply(TILT); },
      stationContacts, shipContact, toggleView, toggleNewton, goHome, get impact() { return impact; },
    },
  };
}
