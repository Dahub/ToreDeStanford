// ============================================================================
//  Ashar IV : déplacements. Trois modes :
//   'arrival' : assis dans la cabine (glisser pour regarder autour)
//   'orbit'   : orbite libre (souris : tourner / clic droit : déplacer / molette : zoom vers le curseur ;
//               tactile : un doigt tourne, deux doigts zooment et déplacent ; ZQSD/WASD ou flèches déplacent le point visé)
//   'walk'    : marche en combinaison (glisser pour regarder, ZQSD/WASD ou flèches, Maj pour courir,
//               Espace pour sauter ; tactile : manette virtuelle à gauche, regard à droite, bouton Sauter)
//  Les touches ne sont écoutées que si le module est actif (setActive) : pas de conflit avec la station.
// ============================================================================
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { G as GRAV } from './site.js';

export function createControls({ THREE, camera, dom, container, heightAt, obst }) {
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
  const orbit = new OrbitControls(camera, dom);
  Object.assign(orbit, { enableDamping: true, dampingFactor: 0.08, rotateSpeed: 0.5, zoomSpeed: 1.1, panSpeed: 0.9, minDistance: 8, maxDistance: 45000, maxPolarAngle: Math.PI * 0.497, zoomToCursor: true, screenSpacePanning: false, enabled: false });
  const coarse = matchMedia('(pointer: coarse)').matches;
  let mode = 'arrival', active = true;
  const look = { yaw: 0, pitch: -0.25 };
  const walk = { pos: V3(0, 0, 0), vel: V3(), vy: 0, ground: true, bob: 0 };
  const keys = new Set();
  let fly = null;            // animation de déplacement de la caméra en orbite
  let jumpReq = false;

  // ---------------------------------------------------------------- manette tactile
  const ui = document.createElement('div');
  ui.className = 'surf-touch';
  ui.innerHTML = `<div class="surf-joy"><div class="surf-knob"></div></div><button type="button" class="surf-jump" aria-label="Sauter">Sauter</button>`;
  const st = document.createElement('style');
  st.textContent = `.surf-touch{position:absolute;inset:0;pointer-events:none;display:none;z-index:5}
    .surf-joy{position:absolute;left:24px;bottom:28px;width:120px;height:120px;border-radius:50%;border:1.5px solid rgba(255,235,215,.45);background:rgba(20,14,10,.25)}
    .surf-knob{position:absolute;left:38px;top:38px;width:44px;height:44px;border-radius:50%;background:rgba(255,235,215,.55)}
    .surf-jump{position:absolute;right:24px;bottom:40px;width:76px;height:76px;border-radius:50%;border:1.5px solid rgba(255,235,215,.5);background:rgba(20,14,10,.35);color:#f3e6d8;font:600 13px system-ui,sans-serif;pointer-events:auto}`;
  (container || document.body).append(st, ui);
  const knob = ui.querySelector('.surf-knob'), joyEl = ui.querySelector('.surf-joy'), jumpBtn = ui.querySelector('.surf-jump');
  jumpBtn.addEventListener('pointerdown', e => { e.preventDefault(); jumpReq = true; });
  const joy = { id: null, x: 0, y: 0, cx: 0, cy: 0 };
  const showTouch = () => { ui.style.display = coarse && mode === 'walk' && active ? 'block' : 'none'; };

  // ---------------------------------------------------------------- regard (glisser)
  let drag = null;
  const onDown = e => {
    if (!active || mode === 'orbit' || fly) return;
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
    if (!drag || e.pointerId !== drag.id) return;
    const k = e.pointerType === 'touch' ? 0.006 : 0.0038;
    look.yaw -= (e.clientX - drag.x) * k; look.pitch -= (e.clientY - drag.y) * k; look.touched = true; look.pitch = Math.max(-1.45, Math.min(1.45, look.pitch));
    drag.x = e.clientX; drag.y = e.clientY;
  };
  const onUp = e => { if (e.pointerId === joy.id) { joy.id = null; joy.x = joy.y = 0; knob.style.transform = ''; } if (drag && e.pointerId === drag.id) drag = null; };
  dom.addEventListener('pointerdown', onDown); window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp); window.addEventListener('pointercancel', onUp);
  const CODES = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight', 'Space'];
  const typing = e => { const t = e.target; return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable); };
  const onKey = e => { if (!active || typing(e)) return; if (!CODES.includes(e.code)) return;
    if (e.type === 'keydown') { keys.add(e.code); if (e.code === 'Space') { jumpReq = true; e.preventDefault(); } if (e.code.startsWith('Arrow')) e.preventDefault(); } else keys.delete(e.code); };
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
    const prev = mode; mode = m; fly = null;
    orbit.enabled = m === 'orbit';
    if (m === 'walk') {
      let p;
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

  // vol animé vers un point de vue : cible, distance, élévation, azimut
  function flyTo(target, dist, elev = 0.45, azim = null, dur = 2.6) {
    if (mode !== 'orbit') setMode('orbit');
    const fromT = orbit.target.clone(), fromP = camera.position.clone();
    const az = azim ?? Math.atan2(fromP.x - target.x, fromP.z - target.z);
    const toP = target.clone().add(V3(Math.sin(az) * Math.cos(elev) * dist, Math.sin(elev) * dist, Math.cos(az) * Math.cos(elev) * dist));
    fly = { t: 0, dur, fromT, fromP, toT: target.clone(), toP };
    orbit.enabled = false;
  }

  const tmp = V3(), fwd = V3(), right = V3();
  function update(dt) {
    if (mode === 'orbit') {
      if (fly) {
        fly.t += dt; const k = Math.min(1, fly.t / fly.dur), e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
        orbit.target.lerpVectors(fly.fromT, fly.toT, e);
        // arc : on prend de la hauteur pendant le trajet
        tmp.lerpVectors(fly.fromP, fly.toP, e); tmp.y += Math.sin(Math.PI * e) * fly.fromP.distanceTo(fly.toP) * 0.25;
        camera.position.copy(tmp); camera.lookAt(orbit.target);
        if (k >= 1) { fly = null; orbit.enabled = true; orbit.update(); }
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
      const [f, s] = axis(); const spd = run() ? 5.2 : 2.3;
      fwd.set(-Math.sin(look.yaw), 0, -Math.cos(look.yaw)); right.set(Math.cos(look.yaw), 0, -Math.sin(look.yaw));
      tmp.copy(fwd).multiplyScalar(f * spd).addScaledVector(right, s * spd);
      // adhérence réduite (0,63 g) : on accélère et on freine plus mollement
      const k = Math.min(1, dt * (walk.ground ? 6 : 1.2)); walk.vel.x += (tmp.x - walk.vel.x) * k; walk.vel.z += (tmp.z - walk.vel.z) * k;
      walk.pos.x += walk.vel.x * dt; walk.pos.z += walk.vel.z * dt; pushOut(walk.pos, 0.6);
      const g = heightAt(walk.pos.x, walk.pos.z);
      if (jumpReq && walk.ground) { walk.vy = 3.6; walk.ground = false; } jumpReq = false;
      walk.vy -= GRAV * dt; walk.pos.y += walk.vy * dt;
      if (walk.pos.y <= g) { walk.pos.y = g; walk.vy = 0; walk.ground = true; } else if (walk.pos.y > g + 0.05) walk.ground = false;
      const sp = Math.hypot(walk.vel.x, walk.vel.z); walk.bob += sp * dt * 2.2;
      tmp.set(walk.pos.x, walk.pos.y + 1.72 + (walk.ground ? Math.sin(walk.bob * 2) * 0.03 * Math.min(1, sp / 2) : 0), walk.pos.z);
      applyLook(tmp);
      return;
    }
    jumpReq = false;
  }
  function setActive(a) { active = a; if (!a) { keys.clear(); drag = null; joy.id = null; } orbit.enabled = a && mode === 'orbit' && !fly; showTouch(); }
  function dispose() {
    orbit.dispose(); dom.removeEventListener('pointerdown', onDown); window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); window.removeEventListener('pointercancel', onUp);
    window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onKey); window.removeEventListener('blur', onBlur); ui.remove(); st.remove();
  }
  return { orbit, look, walk, setMode, flyTo, update, setActive, dispose, applyLook, get mode() { return mode; }, get flying() { return !!fly; }, speed: () => Math.hypot(walk.vel.x, walk.vel.z) };
}
