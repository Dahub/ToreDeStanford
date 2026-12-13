// ============================================================================
//  Centrage de la caméra orbitale sur un vaisseau (ou sur n'importe quel point)
//
//  const F = createFocus({THREE, cam, controls});
//  F.focus(ship)                    → vol de 2,8 s vers le vaisseau, puis l'orbite tourne autour de son centre
//  F.flyTo(pos, target, {ship})     → vol vers une vue précise (coordonnées monde)
//  F.update(dt)                     → à appeler à chaque image, AVANT controls.update()
//  F.cancel()                       → interrompt le vol (ex. quand l'utilisateur saisit la caméra)
//  F.release()                      → interrompt le vol et cesse de suivre le vaisseau
//
//  Le vaisseau fournit info.focus = {center:[x,y,z] (repère du vaisseau), radius, minDist}.
//  À défaut : centre = origine du groupe, rayon = info.length / 2.
//  Pendant le suivi, si le vaisseau se déplace, caméra et cible le suivent.
// ============================================================================
export function createFocus({ THREE, cam, controls, duration = 2.8 }) {
  const smooth = x => x * x * (3 - 2 * x);
  let anim = null, follow = null;
  const _c = new THREE.Vector3(), _d = new THREE.Vector3();

  function focusInfo(ship) {
    const f = (ship.info && ship.info.focus) || {};
    const len = (ship.info && ship.info.length) || 1000;
    return { center: f.center || [0, 0, 0], radius: f.radius || len / 2, minDist: f.minDist || Math.max(10, len * 0.06) };
  }
  // centre du vaisseau en coordonnées monde
  function centerOf(ship, out = new THREE.Vector3()) {
    ship.group.updateWorldMatrix(true, false);
    return out.set(...focusInfo(ship).center).applyMatrix4(ship.group.matrixWorld);
  }
  function flyTo(pos, target, { ship = null, dur = duration, minDist } = {}) {
    anim = { t: 0, dur, p0: cam.position.clone(), q0: controls.target.clone(), p1: pos.clone(), q1: target.clone(), ship, minDist, c0: ship ? centerOf(ship) : null };
    follow = null; controls.enabled = false;
  }
  // distance par défaut : de quoi voir tout le vaisseau ; direction : celle de la vue actuelle
  function focus(ship, { distance, dir, dur } = {}) {
    const f = focusInfo(ship), C = centerOf(ship);
    const vfov = THREE.MathUtils.degToRad(cam.fov), fit = f.radius / Math.sin(Math.min(vfov, vfov * cam.aspect) / 2);
    const D = dir ? dir.clone().normalize() : _d.subVectors(cam.position, controls.target).normalize();
    flyTo(C.clone().addScaledVector(D, distance ?? fit * 0.9), C, { ship, dur, minDist: f.minDist });
  }
  function update(dt) {
    if (anim) {
      anim.t = Math.min(1, anim.t + dt / anim.dur); const e = smooth(anim.t);
      cam.position.lerpVectors(anim.p0, anim.p1, e); controls.target.lerpVectors(anim.q0, anim.q1, e);
      // un vaisseau qui se déplace pendant le vol (chasseurs) : la destination le suit
      if (anim.c0) { centerOf(anim.ship, _c).sub(anim.c0).multiplyScalar(e); cam.position.add(_c); controls.target.add(_c); }
      cam.lookAt(controls.target);
      if (anim.t >= 1) {
        if (anim.ship) { follow = { ship: anim.ship, last: centerOf(anim.ship) }; controls.minDistance = anim.minDist ?? focusInfo(anim.ship).minDist; }
        anim = null; controls.enabled = true;
      }
    } else if (follow) { // suivi d'un vaisseau en mouvement
      centerOf(follow.ship, _c); _d.subVectors(_c, follow.last);
      if (_d.lengthSq() > 1e-8) { cam.position.add(_d); controls.target.add(_d); follow.last.copy(_c); }
    }
  }
  function cancel() { if (anim) { anim = null; controls.enabled = true; } }
  // oublie le vaisseau suivi (retour sur un autre sujet) ; ne touche pas aux contrôles si aucun vol n'est en cours
  function release() { cancel(); follow = null; }
  return { focus, flyTo, update, cancel, release, centerOf, focusInfo, get busy() { return !!anim; }, get ship() { return follow ? follow.ship : anim ? anim.ship : null; } };
}
