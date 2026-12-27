// ============================================================================
//  Ashar IV : branchement sur la station (« Tore de Stanford »), sans modifier la station.
//
//  Dans la station (une ligne, après le chargement) :
//    import('./surface/brancher.js').then(m => window.__tore.setSurfaceHandler(m.surfaceHandler()));
//  ou, depuis n'importe quel module chargé avec la station :
//    window.__tore.setSurfaceHandler((await import('./surface/brancher.js')).surfaceHandler());
//
//  Ce que fait le gestionnaire fn(ctx, api) appelé par enterSurface(ctx), cabine à 20 km :
//   · construit la surface sur le même renderer (api.renderer) et reprend l'arrivée depuis ctx
//     (altitude, vitesse, élévation et azimut du soleil) ;
//   · masque le HUD de la station, pose sa propre interface (avec « Revenir à la station ») ;
//   · dessine dans sa propre boucle requestAnimationFrame, juste APRÈS celle de la station : l'image de
//     la surface remplace celle de la station. La station reste en mode 'descent' et continue de calculer
//     et de dessiner sa vue en dessous (coût doublé). Pour l'éviter, une ligne dans frame() de la station :
//       if (window.__surfaceOn) { requestAnimationFrame(frame); return; }   (le module pose window.__surfaceOn)
//   · Échap (une première fois pour libérer la souris si elle est capturée), « Revenir à la station » ou tout changement de mode de la station → dispose() puis api.back().
//  Options : surfaceHandler({ preload: true, THREE, renderer }) construit la surface dès l'appel de surfaceHandler()
//  (au chargement de la station), pour que l'arrivée à 20 km ne fige pas l'image pendant la construction.
// ============================================================================
import { buildSurface } from './surface.js';
export { fichiersColonie } from './surface.js';
import { createSurfaceUI } from './interface.js';

const HIDE = `body.sf-on #hud,body.sf-on #ihud,body.sf-on #cap,body.sf-on #bSnd,body.sf-on #tload,body.sf-on .lb,body.sf-on #skip{display:none!important}`;

// Une seule surface à la fois. La construction prend plusieurs secondes (bien plus quand la page tourne en arrière-plan) :
// une arrivée demandée pendant ce temps lance une autre construction, et l'ancienne finissait APRÈS la nouvelle. Elle
// s'activait quand même : deux colonies dessinaient sur le même renderer, avec deux interfaces, et « Revenir à la station »
// ne fermait que la dernière. Chaque appel du gestionnaire prend un numéro ; une surface dont le numéro n'est plus le dernier
// se libère au lieu de s'activer, et une surface active cède la place dès qu'une arrivée plus récente commence.
// (Les deux constructions compilaient aussi en même temps : voir compilerPasse dans rendu.js.)
let derniere = 0;

export function surfaceHandler({ preload = false, THREE: T0 = null, renderer: R0 = null } = {}) {
  let pre = null;
  if (preload && T0 && R0) pre = buildSurface({ THREE: T0, renderer: R0, ANISO: (R0.capabilities?.getMaxAnisotropy?.() ?? R0.getMaxAnisotropy()), autoArrival: false }).then(S => { S.setActive(false); return S; });
  let used = false;
  const handler = async function (ctx, api) {
    used = true;
    const num = ++derniere;
    const root = document.createElement('div'); root.style.cssText = 'position:fixed;inset:0;z-index:40;pointer-events:none';
    const style = document.createElement('style'); style.textContent = HIDE;
    const msg = document.createElement('div'); msg.textContent = 'Arrivée sur Ashar IV…';
    msg.style.cssText = 'position:absolute;left:50%;bottom:120px;transform:translateX(-50%);color:#f1e9e1;font:14px Sora,system-ui,sans-serif;background:rgba(18,12,9,.72);border-radius:999px;padding:8px 16px';
    root.append(msg); document.head.append(style); document.body.append(root); document.body.classList.add('sf-on');
    let S;
    try {
      S = pre ? await pre : await buildSurface({ THREE: api.THREE, renderer: api.renderer, ANISO: (api.renderer.capabilities?.getMaxAnisotropy?.() ?? api.renderer.getMaxAnisotropy()), container: root, autoArrival: false });
    } catch (e) { console.warn('surface', e); root.remove(); style.remove(); if (num === derniere) { document.body.classList.remove('sf-on'); api.back(); } return; }
    // dépassée par une arrivée plus récente, ou la station a quitté la descente pendant la construction : on libère sans s'activer
    if (num !== derniere || (window.__tore && window.__tore.mode !== 'descent')) {
      S.setActive(false); S.dispose(); root.remove(); style.remove();
      if (num === derniere) document.body.classList.remove('sf-on');
      return;
    }
    msg.remove();
    S.arriveFrom(ctx || {});
    // arrivée directe sur un lieu (menu Lieux de la station) : on saute la fin de la descente
    if (ctx && ctx.goto) { S.skipArrival(); S.goTo(ctx.goto, 0.01); }
    let alive = true, last = performance.now();
    const ui = createSurfaceUI(S, { root, onBack: () => quit(true), arrivalCtx: ctx, stats: false });
    const onResize = () => S.resize(innerWidth, innerHeight); addEventListener('resize', onResize); onResize();
    // souris capturée : Échap la libère seulement (comme en vol, vol.js) ; en phase de capture, avant la station, qui traite aussi Échap (retour)
    let unlockT = -1e9; const onLock = () => { if (!document.pointerLockElement) unlockT = performance.now(); }; document.addEventListener('pointerlockchange', onLock);
    const onKey = e => { if (e.code !== 'Escape') return; if (document.pointerLockElement || performance.now() - unlockT < 400) { e.stopImmediatePropagation(); return; } quit(false); };
    addEventListener('keydown', onKey, true);
    window.__surfaceOn = true; S.setActive(true);
    // accès pour le menu Lieux pendant qu'on est au sol
    window.__surface = { goTo: id => { S.skipArrival(); S.goTo(id); }, back: () => quit(true), S };   // S : mise au point (heure, captures)
    function quit(callBack) {
      if (!alive) return; alive = false;
      const proprio = num === derniere;   // sinon l'état global (pause de la station, menu Lieux, HUD masqué) est à la surface plus récente
      if (proprio) { window.__surfaceOn = false; window.__surface = null; }
      removeEventListener('resize', onResize); removeEventListener('keydown', onKey, true); document.removeEventListener('pointerlockchange', onLock);
      ui.dispose(); S.setActive(false); S.dispose(); root.remove(); style.remove();
      if (proprio) document.body.classList.remove('sf-on');
      if (callBack && proprio) api.back();
    }
    function frame(now) {
      if (!alive) return;
      if (window.__tore && window.__tore.mode !== 'descent') { quit(false); return; }   // la station a repris la main
      if (num !== derniere) { quit(false); return; }   // une arrivée plus récente a commencé
      const dt = Math.min(0.1, (now - last) / 1000); last = now;
      S.update(now / 1000, dt); S.render(dt); ui.update(dt);
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  };
  // libère une surface préconstruite qui n'a pas servi (descente abandonnée avant l'arrivée)
  handler.dispose = () => { if (pre && !used) { used = true; pre.then(S => S.dispose(), () => {}); } };
  return handler;
}
