// ============================================================================
//  Ashar IV : ce que l'interface commune (../interface.js) montre à la colonie : l'arrivée en cabine, puis la visite.
//  createSurfaceUI(S, { ui, onBack, arrivalCtx }) → { dispose() }
//  S : la surface (surface.js) ; ui : l'interface de la page ; onBack : revenir à la station.
//  Le dessin, les touches et les menus sont ceux de la station : rien n'est dessiné ici.
// ============================================================================
import { LIEUX_COLONIE } from './lieux.js';

const NOMS = Object.fromEntries(LIEUX_COLONIE.flatMap(g => g.sous.map(x => [x.id, x.nom])));

export function createSurfaceUI(S, { ui, onBack, arrivalCtx = null }) {
  const fmt = n => Math.round(n).toLocaleString('fr-FR');
  const phase = h => h < 0.9 || h > 3.1 ? 'nuit' : h < 1.1 ? 'aube' : h > 2.9 ? 'crépuscule' : 'jour';
  const heure = () => { const h = S.state.hour, H = Math.floor(h); return `${H} h ${String(Math.floor((h - H) * 60)).padStart(2, '0')}, ${phase(h)}`; };
  // le dernier lieu demandé, tant qu'on reste dans ses environs ; ailleurs, le nom de la colonie
  const lieu = () => { const s = S.state, p = s.lieu && S.POIS[s.lieu]; return p && (s.flying || S.camera.position.distanceTo(p.t) < p.d * 1.3 + 80) ? NOMS[s.lieu] : 'Port-Ancre'; };
  const altitude = s => s.mode === 'walk' && s.alt < 2.2 ? 'Au sol' : fmt(s.alt) + ' m';

  const arrivee = {
    cat: 'col', lieu: 'Arrivée à Port-Ancre', ici: "Revoir l'arrivée", cinema: true, viseur: true,
    mesures: () => { const s = S.state, a = s.arrival; return [[fmt(s.alt) + ' m', 'altitude'], [fmt(s.speed * 3.6) + ' km/h', a && a.warp > 1.05 ? 'temps ×' + fmt(a.warp) : 'vitesse'], [Math.ceil(a ? a.left : 0) + ' s', 'avant arrivée']]; },
    court: () => { const s = S.state; return fmt(s.alt) + ' m, arrivée dans ' + Math.ceil(s.arrival ? s.arrival.left : 0) + ' s'; },
    actions: [{ nom: 'Passer', touche: 'Espace', code: 'Space', faire: () => S.skipArrival() }],
    aide: [['Regarder autour', 'glisser'], ["Passer l'arrivée", ['Espace']]], gestes: [['Regarder autour', 'glisser']],
  };
  const visite = {
    cat: 'col', lieu, viseur: true, manettes: true,
    mesures: () => { const s = S.state; return [['0,63 g', 'pesanteur'], [altitude(s), 'altitude'], s.storm ? ['Tempête', 'de poussière'] : ['−41 °C', '0,3 bar']]; },
    court: () => { const s = S.state, a = altitude(s); return '0,63 g, ' + (a === 'Au sol' ? 'au sol' : 'altitude ' + a); },
    actions: [
      { nom: 'Voler', rang: 'Déplacement', touche: 'F', actif: () => { const s = S.state; return s.mode === 'walk' && s.fly; }, etats: ['à pied', 'en vol'], faire: () => { const s = S.state; S.setMode(s.mode === 'walk' && s.fly ? 'walk' : 'fly'); } },
      { nom: 'Vue orbitale', touche: 'V', code: 'KeyV', actif: () => S.state.mode === 'orbit', etats: ['coupée', 'active'], faire: () => S.setMode(S.state.mode === 'orbit' ? 'fly' : 'orbit') },
      { nom: heure, touche: 'N', code: 'KeyN', titre: 'Heure et météo', reglages: [
        { type: 'curseur', nom: 'Heure locale', min: 0, max: 4, pas: 0.01, lire: () => S.state.hour, ecrire: h => S.setHour(Math.min(h, 3.999)), texte: heure },
        { type: 'choix', nom: 'Temps', choix: [['Pause', 0], ['×1', 1], ['×60', 60], ['×600', 600]], lire: () => S.state.timeScale, ecrire: k => S.setTimeScale(k) },
        { type: 'bascule', nom: 'Tempête de poussière', lire: () => S.state.storm, ecrire: v => S.setStorm(v) }] }],
    message: () => { const s = S.state; return s.mode === 'walk' && !s.locked && !s.flying && !ui.doigt ? 'Cliquer dans la scène pour piloter la vue' : ''; },
    sortir: onBack,
    aide: [['Avancer, reculer', ['KeyW', 'KeyS']], ['Aller de côté', ['KeyA', 'KeyD']], ['Accélérer', ['Maj']], ['Sauter, monter', ['Espace']], ['Descendre en vol', ['KeyC']], ['Marcher ou voler', ['KeyF']]],
    gestes: [['Avancer', 'manette, à gauche'], ['Regarder', 'glisser à droite'], ['Altitude', 'Monter, Descendre']],
  };
  const lever = ui.sur(() => S.state.mode === 'arrival' ? arrivee : visite);
  return { dispose: lever, revoir: () => arrivalCtx ? S.arriveFrom(arrivalCtx) : S.arrive() };
}
