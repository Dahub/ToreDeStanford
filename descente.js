// ============================================================================
//  DESCENTE — mode « descent » de index.html : une cabine de l'ascenseur spatial, de la gare du moyeu
//  jusqu'à 20 km au-dessus de la colonie d'Ashar IV. Durée réelle ≈ 4 h 40, montrée en ≈ 1 min 40.
//
//  const desc = createDescent({...}) ; desc.start() / desc.stop() / desc.update(dt) / desc.cam
//  À l'arrivée : o.onArrive(ctx) — voir enterSurface() dans index.html (point d'accroche du mode surface).
//
//  · trajet : brin de liaison (gare → nœud de transfert, 1,35 km), aiguillage, câble principal (4 010 km)
//  · profil réel : 0,5 m/s² jusqu'à la vitesse de croisière (≈ 900 km/h), croisière, freinage sur les 150 derniers km
//  · le temps passe pour de bon : en orbite synchrone, le ciel tourne autour de l'axe de la planète en 4 h.
//    La vitesse de croisière est choisie pour arriver au lever du soleil sur la colonie.
// ============================================================================
export function createDescent(o) {
  const { THREE, scene, elev, ELEV, canvas, sunDir, SUN0, spinAxis, sky, farScene, sunLight, sunCol, starsU, P_RAD, P_DIST, ALT_KM, MU, T_DAY, audio } = o;
  const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
  const $ = id => document.getElementById(id);
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const fmt = (v, d = 0) => v.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
  const hm = s => { const m = Math.round(s / 60); return Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0'); };

  const cam = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.5, 60000); cam.layers.enable(1);
  const cabin = elev.makeCabin(); cabin.visible = false; scene.add(cabin);
  cabin.traverse(m => { if (m.material) m.material.fog = true; });
  const fog = new THREE.FogExp2(new THREE.Color(0, 0, 0), 0);

  // ------------------------------------------------ itinéraire et profil de vitesse réel
  // quai des passagers du terminal de transbordement (1,5 km sous le moyeu) → chariot de transfert sur l'axe → sortie du terminal → câble
  const BERTH = elev.PASS.berth.clone(), AXIS = V3(0, elev.PASS.y, 0), H_CAB = ELEV.PASS_H / 2;
  const Y0 = elev.TERM_BOT - H_CAB - 30, Y_END = -(ALT_KM * 1000 - 20000), D = Y0 - Y_END, DEP = AXIS.y - Y0;
  const T_LEG = 80, T_NODE = 150, A1 = 0.5, D_DEC = 150000, V_END = 60;  // T_LEG : transfert au quai ; T_NODE : sortie lente du terminal
  const P = V3(0, -1, 0);                                     // vers le centre de la planète
  const U2 = SUN0.clone().addScaledVector(P, -SUN0.dot(P)).normalize();
  const H0 = Math.atan2(SUN0.dot(U2), SUN0.dot(P));          // angle étoile / centre de la planète (rad)
  const H_END = (90 + 12) * Math.PI / 180;                    // à l'arrivée : soleil à 12° au-dessus de l'horizon de la colonie
  const mainT = vc => vc / A1 + (D - vc * vc / (2 * A1) - D_DEC) / vc + 2 * D_DEC / (vc + V_END);
  let dH = H_END - H0; while (dH < 0) dH += 2 * Math.PI; dH += 2 * Math.PI; // plusieurs heures : un tour complet de plus
  const T_TARGET = dH / (2 * Math.PI) * T_DAY;
  let lo = 80, hi = 2000; for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (T_LEG + T_NODE + mainT(m) > T_TARGET) lo = m; else hi = m; }
  const VC = (lo + hi) / 2, tA = VC / A1, sA = VC * VC / (2 * A1), sC = D - sA - D_DEC, tC = sC / VC, A2 = (VC * VC - V_END * V_END) / (2 * D_DEC), tD = (VC - V_END) / A2;
  const T0M = T_LEG + T_NODE, T_TOT = T0M + tA + tC + tD;

  // temps d'animation τ → temps réel T : courbe monotone (Hermite) par points clés
  const KN = [[0, 0], [9, T_LEG], [12, T0M], [22, T0M + tA], [76, T0M + tA + tC], [97, T_TOT]];
  const TAU_END = KN[KN.length - 1][0];
  const slopes = (() => { const n = KN.length, d = [], m = [];
    for (let i = 0; i < n - 1; i++) d.push((KN[i + 1][1] - KN[i][1]) / (KN[i + 1][0] - KN[i][0]));
    m[0] = d[0]; m[n - 1] = d[n - 2];
    for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : 2 / (1 / d[i - 1] + 1 / d[i]); // moyenne harmonique : reste monotone
    return m; })();
  function realT(tau) {
    tau = clamp(tau, 0, TAU_END); let i = 0; while (i < KN.length - 2 && tau > KN[i + 1][0]) i++;
    const [x0, y0] = KN[i], [x1, y1] = KN[i + 1], h = x1 - x0, s = (tau - x0) / h, s2 = s * s, s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * y0 + (s3 - 2 * s2 + s) * h * slopes[i] + (-2 * s3 + 3 * s2) * y1 + (s3 - s2) * h * slopes[i + 1];
  }
  const st = { pos: V3(), v: 0, phase: 'leg', scale: 1, alt: 0, quai: 0 };
  function state(T) {
    const p = st.pos;
    if (T < T_LEG) { const x = T / T_LEG, e = x * x * (3 - 2 * x); p.lerpVectors(BERTH, AXIS, e); st.v = 0; st.phase = 'leg'; st.quai = e; }
    else if (T < T0M) { const x = (T - T_LEG) / T_NODE, e = x * x * (3 - 2 * x); p.set(0, AXIS.y - DEP * e, 0); st.v = DEP * 6 * x * (1 - x) / T_NODE; st.phase = 'node'; st.quai = 1; }
    else {
      const u = T - T0M; let s;
      if (u < tA) { s = 0.5 * A1 * u * u; st.v = A1 * u; st.phase = 'acc'; }
      else if (u < tA + tC) { s = sA + VC * (u - tA); st.v = VC; st.phase = 'cruise'; }
      else { const w = Math.min(u - tA - tC, tD); s = sA + sC + VC * w - 0.5 * A2 * w * w; st.v = VC - A2 * w; st.phase = 'dec'; }
      p.set(0, Y0 - s, 0); st.scale = 1;
    }
    st.alt = (P_DIST * 1000 + p.y) - P_RAD * 1000; // altitude au-dessus du sol (m), la station étant à l'origine
    return st;
  }

  // ------------------------------------------------ caméra : autour de la cabine (glisser, molette, flèches)
  let active = false, tau = 0, yawU = 0, pitchU = 0, dist = 95, fast = false, arrived = false, drag = null, hudT = 0, capped = {}, lastT = 0, prevPos = V3();
  const yaw0 = Math.atan2(U2.x, U2.z), yawN = Math.atan2(spinAxis.x, spinAxis.z), dYaw = Math.atan2(Math.sin(yaw0 - yawN), Math.cos(yaw0 - yawN)); // départ côté nord (quai des passagers), puis côté éclairé
  const keys = new Set();
  canvas.addEventListener('pointerdown', e => { if (!active) return; drag = { x: e.clientX, y: e.clientY, id: e.pointerId }; });
  addEventListener('pointermove', e => { if (!drag || e.pointerId !== drag.id) return; yawU -= (e.clientX - drag.x) * 0.006; pitchU += (e.clientY - drag.y) * 0.005; drag.x = e.clientX; drag.y = e.clientY; });
  addEventListener('pointerup', e => { if (drag && e.pointerId === drag.id) drag = null; });
  canvas.addEventListener('wheel', e => { if (!active) return; dist = clamp(dist * (e.deltaY > 0 ? 1.12 : 1 / 1.12), 45, 900); }, { passive: true });
  addEventListener('keydown', e => {
    if (!active || e.ctrlKey || e.metaKey || e.altKey) return;
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'ShiftLeft', 'ShiftRight'].includes(e.code)) { keys.add(e.code); e.preventDefault(); }
    if (e.code === 'Space' && !e.repeat) { e.preventDefault(); skip(); }
    if (e.code === 'Escape') { e.preventDefault(); o.onQuit(); }
  });
  addEventListener('keyup', e => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());

  // ------------------------------------------------ ciel qui tourne (le temps passe), lumière sur la cabine
  const _q = new THREE.Quaternion(), _rc = V3(), _e = new THREE.Euler();
  // repère local de la colonie : nord = axe de rotation, haut = +Y ; l'est est du côté où le soleil se lève
  // (le ciel tourne de +angle autour de spinAxis dans setSky, donc est = haut × nord)
  const EAST = V3().crossVectors(V3(0, 1, 0), spinAxis).normalize();
  const orange = new THREE.Color(1.0, 0.52, 0.26);
  function setSky(T) {
    _q.setFromAxisAngle(spinAxis, 2 * Math.PI * T / T_DAY);
    sky.quaternion.copy(_q); farScene.backgroundRotation.setFromQuaternion(_q);
    sunDir.copy(SUN0).applyQuaternion(_q);
    sunLight.position.copy(sunDir).multiplyScalar(4000).add(sunLight.target.position);
  }
  function sunAtColony() {
    const el = Math.asin(clamp(sunDir.y, -1, 1)) * 180 / Math.PI;
    const az = (Math.atan2(sunDir.dot(EAST), sunDir.dot(spinAxis)) * 180 / Math.PI + 360) % 360;
    const H = Math.atan2(sunDir.dot(U2), sunDir.dot(P)); // angle horaire depuis le centre de la planète
    const solar = ((12 + (H - Math.PI) / Math.PI * 12) % 24 + 24) % 24; // heure solaire locale, en heures « de 24 » d'un jour de 4 h
    return { el, az, solar };
  }
  function light() {
    // ombre de la planète sur la cabine, rougissement près de l'horizon dans l'atmosphère
    _rc.set(0, st.pos.y + P_DIST * 1000, 0); const tt = _rc.dot(sunDir); let lit = 1;
    if (tt < 0) { const d = Math.sqrt(Math.max(0, _rc.lengthSq() - tt * tt)); lit = smooth(P_RAD * 1000 * 0.995, P_RAD * 1000 * 1.012, d); }
    const altK = 1 - smooth(10000, 160000, st.alt), el = Math.asin(clamp(sunDir.y, -1, 1));
    sunLight.intensity = 4.6 * lit * (1 - 0.35 * altK * (1 - smooth(0.05, 0.5, el)));
    sunLight.color.copy(sunCol).lerp(orange, altK * (1 - smooth(0.0, 0.45, el)) * 0.8);
    // brume ocre dans les basses couches, étoiles pâlies de jour
    const day = smooth(-0.12, 0.2, el), fd = st.alt < 200000 ? 5.5e-5 * Math.exp(-(st.alt - 20000) / 25000) : 0;
    fog.density = fd; fog.color.setRGB(0.012 + 0.5 * day, 0.009 + 0.31 * day, 0.007 + 0.18 * day);
    scene.fog = fd > 0 ? fog : null; elev.setFog(fd, fog.color);
    starsU.uDim.value = 1 - 0.9 * day * altK;
    return lit;
  }

  // ------------------------------------------------ entrée / sortie
  function start() {
    active = true; tau = 0; arrived = false; yawU = 0; pitchU = 0; dist = 80; fast = false; capped = {}; keys.clear(); drag = null; lastT = 0;
    cabin.visible = true; elev.setTraffic(false); elev.setQuai(0, false);
    cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix();
    state(0); prevPos.copy(st.pos); update(0);
    setFast(false);
  }
  function stop() {
    if (!active) return; active = false; cabin.visible = false; elev.setTraffic(true); elev.setQuai(0, true); drag = null;
    setSky(0); sunDir.copy(SUN0); sky.quaternion.identity(); farScene.backgroundRotation.set(0, 0, 0);
    sunLight.color.copy(sunCol); sunLight.intensity = 4.6; scene.fog = null; elev.setFog(0, fog.color); starsU.uDim.value = 1;
  }
  function setFast(v) { fast = v; const b = $('bDescFast'); if (b) { b.setAttribute('aria-pressed', v); b.textContent = v ? 'Vitesse normale' : 'Accélérer ×4'; } }
  function skip() { if (!active || arrived) return; const entry = KN[4][0] - 1; tau = tau < entry - 0.5 ? entry : TAU_END; }
  function cap(key, t, s) { if (capped[key]) return; capped[key] = true; o.caption && o.caption(t, s); }

  // ------------------------------------------------ boucle
  function update(dt) {
    if (!active) return;
    const k = (fast || keys.has('ShiftLeft') || keys.has('ShiftRight')) ? 4 : 1;
    if (!arrived) tau = Math.min(TAU_END, tau + dt * k);
    const T = realT(tau); state(T);
    setSky(T);
    const lit = light();
    // la cabine
    cabin.position.copy(st.pos); cabin.rotation.y = elev.ROT; cabin.scale.setScalar(st.scale); cabin.visible = true;
    // la caméra : en dessous au départ (la station au-dessus), puis au-dessus (la planète en dessous)
    const kY = (keys.has('ArrowLeft') ? 1 : 0) - (keys.has('ArrowRight') ? 1 : 0), kP = (keys.has('ArrowUp') ? 1 : 0) - (keys.has('ArrowDown') ? 1 : 0);
    yawU += kY * dt * 1.2; pitchU += kP * dt * 0.9;
    // au départ, sous la cabine (la station au-dessus) ; ensuite au-dessus, le regard plongeant juste à l'intérieur du limbe
    const ang = Math.asin(Math.min(1, P_RAD * 1000 / (P_RAD * 1000 + st.alt)));
    const pa = -0.32 + (0.32 + Math.max(0.2, Math.PI / 2 - ang - 0.12)) * smooth(6, 16, tau);
    const pitch = clamp(pa + pitchU, -1.3, 1.3); pitchU = pitch - pa;
    // le regard plonge de « pitch » ; la cabine reste dans le haut de l'image, la planète occupe le bas
    const yaw = yawN + dYaw * smooth(9, 22, tau) + yawU + 0.035 * Math.max(0, tau - 9), dd = dist * (st.phase === 'leg' || st.phase === 'node' ? 1.6 : 1.35) * (cam.aspect < 1 ? 1 / Math.sqrt(cam.aspect) : 1), off = 0.26 * smooth(6, 16, tau), el = pitch - off;
    const hx = Math.sin(yaw), hz = Math.cos(yaw);
    cam.position.set(Math.cos(el) * hx * dd, Math.sin(el) * dd, Math.cos(el) * hz * dd).add(st.pos);
    cam.up.set(0, 1, 0); cam.lookAt(cam.position.x - hx * Math.cos(pitch), cam.position.y - Math.sin(pitch), cam.position.z - hz * Math.cos(pitch)); cam.updateMatrixWorld();
    // vitesse apparente (pour estomper les motifs du câble et les balises qui défilent trop vite)
    const app = dt > 0 ? st.pos.distanceTo(prevPos) / dt : 0; prevPos.copy(st.pos); o.apparent = app;
    o.speedAudio = Math.min(80, 8 + 16 * Math.log10(1 + st.v));
    // légendes
    if (st.phase === 'leg') cap('dep', 'Ascenseur spatial', 'Terminal de transbordement : le chariot amène la cabine de 40 m sur le câble');
    if (st.phase === 'node') cap('node', 'Départ', 'Les quatre groupes de roues motrices saisissent les rubans : 4 010 km jusqu’à l’atmosphère');
    if (st.phase === 'cruise') cap('cru', 'Croisière', fmt(VC * 3.6) + ' km/h · le temps défile ' + fmt((KN[4][1] - KN[3][1]) / (KN[4][0] - KN[3][0])) + ' fois plus vite');
    if (st.phase === 'cruise' && lit < 0.5) cap('ecl', 'Éclipse', 'L’étoile Ashar passe derrière la planète');
    if (st.alt < 140000) cap('atm', 'Entrée dans l’atmosphère', '0,3 bar de gaz carbonique et d’azote, chargé de poussière ocre');
    // tableau de bord
    if ((hudT -= dt) <= 0) {
      hudT = 0.12;
      const r = P_DIST * 1000 + st.pos.y, gApp = (MU / (r * r) - (2 * Math.PI / T_DAY) ** 2 * r) / 9.81, s = sunAtColony();
      const warp = dt > 0 ? (realT(tau + 0.05) - realT(Math.max(0, tau - 0.05))) / 0.1 * k : 0;
      $('rG').textContent = st.alt > 100000 ? fmt(st.alt / 1000) + ' km' : fmt(st.alt / 1000, 1) + ' km';
      $('rA').innerHTML = 'd’altitude · ' + fmt(st.v * 3.6) + ' km/h' + (arrived ? '' : ' · temps ×' + fmt(Math.max(1, warp))) +
        '<br>Pesanteur ' + fmt(Math.max(0, gApp), 2) + ' g · trajet ' + hm(T) + ' / ' + hm(T_TOT) +
        '<br>Soleil sur la colonie : ' + (s.el >= 0 ? '+' : '−') + fmt(Math.abs(s.el)) + '°';
      const ph = { leg: 'Transfert du quai sur le câble', node: 'Sortie du terminal de transbordement', acc: 'Câble principal · accélération', cruise: 'Câble principal · croisière', dec: st.alt < 140000 ? 'Dans l’atmosphère · freinage' : 'Câble principal · freinage' }[st.phase];
      const sub = arrived ? 'Arrivée à 20 km au-dessus de la colonie' : ph + ' · arrivée dans ' + hm(T_TOT - T);
      if ($('iS').textContent !== sub) $('iS').textContent = sub;
    }
    if (!arrived && tau >= TAU_END) { arrived = true; const s = sunAtColony();
      o.onArrive && o.onArrive({ altitude: st.alt, speed: st.v, sunElevation: s.el, sunAzimuth: s.az, solarTime: s.solar, elapsed: T_TOT, sunDir: sunDir.clone(), cabin: st.pos.clone() }); }
  }

  return {
    cam, start, stop, update, skip, setFast, get fast() { return fast; }, get active() { return active; }, get arrived() { return arrived; },
    get apparent() { return o.apparent || 0; }, get speedAudio() { return o.speedAudio || 0; }, get state() { return st; },
    resize(w, h) { cam.aspect = w / h; cam.updateProjectionMatrix(); },
    info: { VC, T_TOT, T_LEG, T_NODE, tA, tC, tD, D, H0, TAU_END },
    debug: { get tau() { return tau; }, set tau(v) { tau = v; }, realT, state },
  };
}
