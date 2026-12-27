// ============================================================================
//  Ashar IV : déplacements. Trois modes :
//   'arrival' : assis dans la cabine (clic ou glisser pour regarder autour)
//   'walk'    : déplacement libre, avec les commandes et les allures de l'anneau de la station (walker.js) : clic pour piloter
//               la vue (ou glisser), ZQSD/WASD ou flèches, Maj pour courir, Espace pour sauter, F pour voler ou marcher ;
//               en vol, Espace et C montent et descendent, et l'allure croît avec la hauteur (le site fait des kilomètres).
//               Tactile : manette à gauche, regard à droite, boutons Sauter ou Monter / Descendre. C'est le mode par défaut
//               une fois arrivé, et à l'arrivée sur un lieu (flyTo), sauf si l'orbite a été choisie.
//   'orbit'   : orbite libre (souris : tourner / clic droit : déplacer / molette : zoom vers le curseur ;
//               tactile : un doigt tourne, deux doigts zooment et déplacent ; ZQSD/WASD ou flèches déplacent le point visé)
//  Souris et touches ne sont écoutées que si le module est actif (setActive, faux au départ) : pas de conflit avec la station.
// ============================================================================
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { G as GRAV } from './site.js';

export function createControls({ THREE, camera, dom, container, heightAt, obst }) {
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
  const orbit = new OrbitControls(camera, dom);
  Object.assign(orbit, { enableDamping: true, dampingFactor: 0.08, rotateSpeed: 0.5, zoomSpeed: 1.1, panSpeed: 0.9, minDistance: 8, maxDistance: 45000, maxPolarAngle: Math.PI * 0.497, zoomToCursor: true, screenSpacePanning: false, enabled: false });
  const coarse = matchMedia('(pointer: coarse)').matches;
  let mode = 'arrival', active = false, libre = true;   // libre : l'orbite n'a pas été choisie
  const look = { yaw: 0, pitch: -0.25 };
  const walk = { pos: V3(0, 0, 0), vel: V3(), vy: 0, ground: true, bob: 0, vole: false };
  const EYE = 1.72, SENS = 0.0022, RAYON = 12000, PLAFOND = 7000;
  const keys = new Set();
  let fly = null;            // animation de déplacement de la caméra en orbite
  let jumpReq = false;

  // ---------------------------------------------------------------- manette tactile
  const ui = document.createElement('div');
  ui.className = 'surf-touch';
  ui.innerHTML = `<div class="surf-joy"><div class="surf-knob"></div></div><button type="button" class="surf-jump" aria-label="Sauter">Sauter</button><button type="button" class="surf-jump surf-down">Descendre</button>`;
  const st = document.createElement('style');
  st.textContent = `.surf-touch{position:absolute;inset:0;pointer-events:none;display:none;z-index:5}
    .surf-joy{position:absolute;left:24px;bottom:28px;width:120px;height:120px;border-radius:50%;border:1.5px solid rgba(255,235,215,.45);background:rgba(20,14,10,.25)}
    .surf-knob{position:absolute;left:38px;top:38px;width:44px;height:44px;border-radius:50%;background:rgba(255,235,215,.55)}
    .surf-jump{position:absolute;right:24px;bottom:40px;width:76px;height:76px;border-radius:50%;border:1.5px solid rgba(255,235,215,.5);background:rgba(20,14,10,.35);color:#f3e6d8;font:600 12px system-ui,sans-serif;padding:0;pointer-events:auto;touch-action:none}
    .surf-touch.vole .surf-jump{bottom:128px}.surf-touch .surf-down{bottom:40px!important;display:none}.surf-touch.vole .surf-down{display:block}`;
  (container || document.body).append(st, ui);
  const knob = ui.querySelector('.surf-knob'), joyEl = ui.querySelector('.surf-joy'), jumpBtn = ui.querySelector('.surf-jump'), downBtn = ui.querySelector('.surf-down');
  for (const [b, c] of [[jumpBtn, 'Space'], [downBtn, 'KeyC']]) {
    b.addEventListener('pointerdown', e => { e.preventDefault(); keys.add(c); if (c === 'Space') jumpReq = true; });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, () => keys.delete(c));
  }
  const joy = { id: null, x: 0, y: 0, cx: 0, cy: 0 };
  const showTouch = () => { ui.style.display = coarse && mode === 'walk' && active ? 'block' : 'none'; ui.classList.toggle('vole', walk.vole); jumpBtn.textContent = walk.vole ? 'Monter' : 'Sauter'; jumpBtn.setAttribute('aria-label', jumpBtn.textContent); };

  // ---------------------------------------------------------------- regard (souris capturée par un clic, ou glisser)
  const locked = () => document.pointerLockElement === dom;
  const unlock = () => { if (active && locked()) document.exitPointerLock(); };
  const tourner = (dx, dy) => { look.yaw -= dx * SENS; look.pitch = Math.max(-1.5, Math.min(1.5, look.pitch - dy * SENS)); look.touched = true; };
  const onClick = e => { if (!active || mode === 'orbit' || locked() || e.pointerType === 'touch') return; try { const r = dom.requestPointerLock(); if (r && r.catch) r.catch(() => { }); } catch (_) { } };
  const onMouse = e => { if (active && locked() && !fly) tourner(e.movementX, e.movementY); };
  dom.addEventListener('click', onClick); window.addEventListener('mousemove', onMouse);
  let drag = null;
  const onDown = e => {
    if (!active || mode === 'orbit' || fly || locked()) return;
    const r = dom.getBoundingClientRect();
    if (e.pointerType === 'touch' && mode === 'walk' && e.clientX - r.left < r.width * 0.45 && joy.id === null) {
      const jr = joyEl.getBoundingClientRect(); joy.id = e.pointerId; joy.cx = jr.left + jr.width / 2; joy.cy = jr.top + jr.height / 2; onJoy(e);
    } else if (!drag) drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    try { dom.setPointerCapture(e.pointerId); } catch (_) { }
  };
  const onJoy = e => { let dx = (e.clientX - joy.cx) / 46, dy = (e.clientY - joy.cy) / 46; const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; }
    joy.x = dx; joy.y = dy; knob.style.transform = `translate(${dx * 38}px,${dy * 38}px)`; };
  const onMove = e => {
    if (e.pointerId === joy.id) { onJoy(e); return; }
    if (!drag || e.pointerId !== drag.id || locked()) return;
    const k = e.pointerType === 'touch' ? 2.7 : 1.4;   // 1,4 : comme l'anneau
    tourner((e.clientX - drag.x) * k, (e.clientY - drag.y) * k);
    drag.x = e.clientX; drag.y = e.clientY;
  };
  const onUp = e => { if (e.pointerId === joy.id) { joy.id = null; joy.x = joy.y = 0; knob.style.transform = ''; } if (drag && e.pointerId === drag.id) drag = null; };
  dom.addEventListener('pointerdown', onDown); window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp); window.addEventListener('pointercancel', onUp);
  const CODES = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight', 'Space', 'KeyC', 'ControlLeft'];
  const typing = e => { const t = e.target; return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable); };
  const onKey = e => {
    if (e.type === 'keyup') { keys.delete(e.code); return; }
    if (!active || typing(e) || e.metaKey || e.altKey || (e.ctrlKey && e.code !== 'ControlLeft')) return;
    if (e.code === 'KeyF' && mode !== 'arrival') { e.preventDefault(); if (!e.repeat) basculerVol(); return; }
    if (CODES.includes(e.code)) { keys.add(e.code); if (e.code === 'Space') { if (!e.repeat) jumpReq = true; e.preventDefault(); } if (e.code.startsWith('Arrow')) e.preventDefault(); } };
  window.addEventListener('keydown', onKey); window.addEventListener('keyup', onKey);
  const onBlur = () => keys.clear(); window.addEventListener('blur', onBlur);

  const axis = () => {
    let f = 0, s = 0; // AZERTY : e.code donne la position physique (Z = KeyW, Q = KeyA)
    if (keys.has('KeyW') || keys.has('ArrowUp')) f += 1; if (keys.has('KeyS') || keys.has('ArrowDown')) f -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) s += 1; if (keys.has('KeyA') || keys.has('ArrowLeft')) s -= 1;
    f -= joy.y; s += joy.x; const l = Math.hypot(f, s); if (l > 1) { f /= l; s /= l; } return [f, s];
  };
  const run = () => keys.has('ShiftLeft') || keys.has('ShiftRight');

  // collisions : capsules (x1,z1)-(x2,z2) de rayon r
  function pushOut(p, rad) {
    for (const o of obst) {
      const dx = o.bx - o.ax, dz = o.bz - o.az, l2 = dx * dx + dz * dz; let t = l2 > 0 ? ((p.x - o.ax) * dx + (p.z - o.az) * dz) / l2 : 0; t = Math.max(0, Math.min(1, t));
      const cx = o.ax + dx * t, cz = o.az + dz * t, ex = p.x - cx, ez = p.z - cz, d = Math.hypot(ex, ez), R = o.r + rad;
      if (d < R) { if (d < 1e-4) { p.x += R; continue; } p.x = cx + ex / d * R; p.z = cz + ez / d * R; }
    }
  }

  function setLookFromCamera() { const d = new THREE.Vector3(); camera.getWorldDirection(d); look.yaw = Math.atan2(-d.x, -d.z); look.pitch = Math.asin(Math.max(-1, Math.min(1, d.y))); }
  function applyLook(pos) { camera.position.copy(pos); camera.rotation.set(look.pitch, look.yaw, 0, 'YXZ'); }

  function setMode(m, opts = {}) {
    if (m === mode && !opts.force) return;
    const prev = mode; mode = m; fly = null; jumpReq = false;
    orbit.enabled = active && m === 'orbit'; libre = m !== 'orbit'; if (m === 'orbit') unlock();
    if (m === 'walk' && opts.vole) poserEnVol();
    else if (m === 'walk') {
      let p; walk.vole = false;
      if (opts.at) p = opts.at.clone(); else if (prev === 'orbit') { p = orbit.target.clone(); } else p = camera.position.clone();
      pushOut(p, 1.2); walk.pos.set(p.x, heightAt(p.x, p.z), p.z); walk.vel.set(0, 0, 0); walk.vy = 0;
      if (prev === 'orbit') { const d = new THREE.Vector3(); camera.getWorldDirection(d); look.yaw = Math.atan2(-d.x, -d.z); look.pitch = -0.05; } else setLookFromCamera();
    }
    if (m === 'orbit' && prev !== 'orbit') {
      const d = new THREE.Vector3(); camera.getWorldDirection(d);
      const tgt = camera.position.clone().addScaledVector(d, prev === 'walk' ? 25 : 120); tgt.y = heightAt(tgt.x, tgt.z) + 2; orbit.target.copy(tgt);
      if (prev === 'walk') camera.position.addScaledVector(d, -12).add(V3(0, 6, 0));
      orbit.update();
    }
    showTouch();
  }

  // vol libre depuis la caméra, sans à-coup
  function poserEnVol() {
    setLookFromCamera(); walk.pos.copy(camera.position); walk.pos.y -= EYE; walk.vel.set(0, 0, 0); walk.vy = 0; walk.vole = true; walk.ground = false; walk.bob = 0;
  }
  // F : voler ou marcher (en vol, « marcher » laisse retomber, comme dans l'anneau)
  function voler(on) {
    if (mode !== 'walk') { setMode('walk', { vole: on }); return; }
    if (fly) { fly = null; poserEnVol(); }
    // de très haut (les lieux s'ouvrent à des centaines de mètres), on est posé tout de suite : la chute durerait jusqu'à 40 s
    if (!on && walk.vole && walk.pos.y - heightAt(walk.pos.x, walk.pos.z) > 150) { setMode('walk', { force: true }); look.pitch = -0.05; return; }
    if (on !== walk.vole) { walk.vole = on; walk.ground = false; jumpReq = false; if (on) walk.vy += 2; }
    showTouch();
  }
  const basculerVol = () => voler(mode === 'walk' ? !walk.vole : true);

  // vol animé vers un point de vue : cible, distance, élévation, azimut ; on y arrive en vol libre, ou en orbite si elle a été choisie
  function flyTo(target, dist, elev = 0.45, azim = null, dur = 2.6) {
    if (mode === 'arrival') { mode = libre ? 'walk' : 'orbit'; }
    if (mode === 'walk') walk.vole = true;
    const fromT = mode === 'orbit' ? orbit.target.clone() : camera.position.clone().addScaledVector(camera.getWorldDirection(new THREE.Vector3()), 60), fromP = camera.position.clone();
    const az = azim ?? Math.atan2(fromP.x - target.x, fromP.z - target.z);
    const toP = target.clone().add(V3(Math.sin(az) * Math.cos(elev) * dist, Math.sin(elev) * dist, Math.cos(az) * Math.cos(elev) * dist));
    fly = { t: 0, dur, fromT, fromP, toT: target.clone(), toP };
    orbit.enabled = false; showTouch();
  }

  const tmp = V3(), fwd = V3(), right = V3();
  function update(dt) {
    // une touche de déplacement reprend la main pendant le vol animé
    if (fly && mode === 'walk') { const [f, s] = axis(); if (f || s || keys.has('Space') || keys.has('KeyC')) { fly = null; poserEnVol(); } }
    if (fly || mode === 'orbit') {
      if (fly) {
        fly.t += dt; const k = Math.min(1, fly.t / fly.dur), e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
        orbit.target.lerpVectors(fly.fromT, fly.toT, e);
        // arc : on prend de la hauteur pendant le trajet
        tmp.lerpVectors(fly.fromP, fly.toP, e); tmp.y += Math.sin(Math.PI * e) * fly.fromP.distanceTo(fly.toP) * 0.25;
        camera.position.copy(tmp); camera.lookAt(orbit.target);
        if (k >= 1) { fly = null; if (mode === 'walk') poserEnVol(); else { orbit.enabled = active; orbit.update(); } }
        return;
      }
      // ZQSD : déplace le point visé (vitesse proportionnelle à la distance)
      const [f, s] = axis();
      if (f || s) { const dist = camera.position.distanceTo(orbit.target); camera.getWorldDirection(fwd); fwd.y = 0; fwd.normalize(); right.crossVectors(fwd, V3(0, 1, 0));
        tmp.copy(fwd).multiplyScalar(f).addScaledVector(right, s).multiplyScalar(dist * 0.6 * dt * (run() ? 3 : 1)); orbit.target.add(tmp); camera.position.add(tmp); }
      orbit.update();
      // la cible suit le relief, la caméra ne passe jamais sous le sol
      const gT = heightAt(orbit.target.x, orbit.target.z), dyT = (gT - orbit.target.y) * Math.min(1, dt * 1.5);
      if (Math.abs(orbit.target.x) < 140000) { orbit.target.y += dyT; camera.position.y += dyT; }
      const gC = heightAt(camera.position.x, camera.position.z) + 2.5; if (camera.position.y < gC) camera.position.y = gC;
      return;
    }
    if (mode === 'walk') {
      const [f, s] = axis();
      if (walk.vole) {   // vol : on avance dans l'axe du regard, sans pesanteur ; les bâtiments ne bloquent pas (leurs obstacles n'ont pas de hauteur)
        const g0 = heightAt(walk.pos.x, walk.pos.z), spd = (run() ? 75 : 18) * Math.max(1, Math.min(6, (walk.pos.y - g0) / 60)), cp = Math.cos(look.pitch);
        tmp.set(-Math.sin(look.yaw) * cp, Math.sin(look.pitch), -Math.cos(look.yaw) * cp).multiplyScalar(f); right.set(Math.cos(look.yaw), 0, -Math.sin(look.yaw)); tmp.addScaledVector(right, s);
        tmp.y += (keys.has('Space') ? 1 : 0) - (keys.has('KeyC') || keys.has('ControlLeft') ? 1 : 0);
        const l = tmp.length(); if (l > 1) tmp.divideScalar(l); tmp.multiplyScalar(spd);
        const k = 1 - Math.exp(-dt * 3.5); walk.vel.x += (tmp.x - walk.vel.x) * k; walk.vel.z += (tmp.z - walk.vel.z) * k; walk.vy += (tmp.y - walk.vy) * k;
        walk.pos.x += walk.vel.x * dt; walk.pos.z += walk.vel.z * dt; walk.pos.y += walk.vy * dt; jumpReq = false;
        const d = Math.hypot(walk.pos.x, walk.pos.z); if (d > RAYON) { walk.pos.x *= RAYON / d; walk.pos.z *= RAYON / d; }
        const g = heightAt(walk.pos.x, walk.pos.z); if (walk.pos.y < g) { walk.pos.y = g; walk.vy = Math.max(0, walk.vy); } if (walk.pos.y > g + PLAFOND) { walk.pos.y = g + PLAFOND; walk.vy = Math.min(0, walk.vy); }
        applyLook(tmp.set(walk.pos.x, walk.pos.y + EYE, walk.pos.z));
        return;
      }
      const spd = run() ? 11 : 4.6;
      fwd.set(-Math.sin(look.yaw), 0, -Math.cos(look.yaw)); right.set(Math.cos(look.yaw), 0, -Math.sin(look.yaw));
      tmp.copy(fwd).multiplyScalar(f * spd).addScaledVector(right, s * spd);
      const k = 1 - Math.exp(-dt * (walk.ground ? 11 : 0.8)); walk.vel.x += (tmp.x - walk.vel.x) * k; walk.vel.z += (tmp.z - walk.vel.z) * k;
      walk.pos.x += walk.vel.x * dt; walk.pos.z += walk.vel.z * dt;
      // au-dessus d'un bâtiment (retombée après un vol, à moins de 70 m du sol) : on glisse vers son bord au lieu d'y sauter d'un coup
      tmp.copy(walk.pos); pushOut(tmp, 0.6); const dp = tmp.distanceTo(walk.pos), haut = walk.pos.y - heightAt(walk.pos.x, walk.pos.z);
      if (dp > 0 && haut < 70) walk.pos.lerp(tmp, haut > 3 ? Math.min(1, 40 * dt / dp) : 1);
      const g = heightAt(walk.pos.x, walk.pos.z);
      if (jumpReq && walk.ground) { walk.vy = 5.2; walk.ground = false; } jumpReq = false;
      walk.vy -= GRAV * dt; walk.pos.y += walk.vy * dt;
      if (walk.pos.y <= g) { walk.pos.y = g; walk.vy = 0; walk.ground = true; } else if (walk.pos.y > g + 0.05) walk.ground = false;
      const sp = Math.hypot(walk.vel.x, walk.vel.z); walk.bob += sp * dt * 2.2;
      tmp.set(walk.pos.x, walk.pos.y + EYE + (walk.ground ? Math.sin(walk.bob * 2) * 0.03 * Math.min(1, sp / 2) : 0), walk.pos.z);
      applyLook(tmp);
      return;
    }
    jumpReq = false;
  }
  function setActive(a) { if (!a) unlock(); active = a; if (!a) { keys.clear(); drag = null; joy.id = null; } orbit.enabled = a && mode === 'orbit' && !fly; showTouch(); }
  function dispose() {
    unlock(); active = false; dom.removeEventListener('click', onClick); window.removeEventListener('mousemove', onMouse);
    orbit.dispose(); dom.removeEventListener('pointerdown', onDown); window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); window.removeEventListener('pointercancel', onUp);
    window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onKey); window.removeEventListener('blur', onBlur); ui.remove(); st.remove();
  }
  return { orbit, look, walk, setMode, voler, flyTo, update, setActive, dispose, applyLook, get mode() { return mode; }, get flying() { return !!fly; }, get vole() { return mode === 'walk' && walk.vole; }, get locked() { return locked(); }, speed: () => Math.hypot(walk.vel.x, walk.vel.z, walk.vole ? walk.vy : 0) };
}
