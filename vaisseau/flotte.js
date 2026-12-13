// ============================================================================
//  FLOTTE — groupe aéronaval de la Marine Confédérale d'Ashar, en formation autour de l'Inébranlable
//
//  const F = await buildFlotte({THREE, ANISO, onProgress, texBase, only})
//    → {group, ships:[{key, ship, pos, cls}], escadrille, update(t), setThrust(x), dispose(), ready, stats(), atelier}
//  · repère de la flotte : mètres, axe +Z commun à tous les bâtiments (cap de la formation), vaisseau amiral à l'origine
//  · un seul atelier (textures, matériaux) pour toute la flotte ; chaque bâtiment a sa propre géométrie
//  · construction séquentielle avec une pause entre deux bâtiments (la page reste réactive)
//  · only : liste de clés à construire (facultatif)
// ============================================================================
import { getAtelier } from './kit-mil.js';
import { buildInebranlable } from './inebranlable.js';
import { buildHallebarde } from './hallebarde.js';
import { buildRapiere } from './rapiere.js';
import { buildAbondance } from './abondance.js';
import { buildEscadrille } from './taon.js';

// formation : position du centre de chaque bâtiment dans le repère de la flotte (m ; +X = bâbord, +Y = dorsal, +Z = cap)
// les croiseurs encadrent la tête-marteau, les destroyers font écran devant et derrière, le ravitailleur reste
// sous le flanc tribord arrière ; les chasseurs patrouillent sur des ellipses de 1,2 à 3,9 km (voir taon.js)
export const FORMATION = [
  { key: 'inebranlable', cls: 'Inébranlable', build: buildInebranlable, pos: [0, 0, 0], seed: 101 },
  { key: 'hallebarde', cls: 'Hallebarde', build: buildHallebarde, pos: [1500, 250, 1300], seed: 211 },
  { key: 'pertuisane', cls: 'Hallebarde', build: buildHallebarde, pos: [-1500, -250, 1300], seed: 212 },
  { key: 'rapiere', cls: 'Rapière', build: buildRapiere, pos: [2300, -400, 2700], seed: 321 },
  { key: 'estoc', cls: 'Rapière', build: buildRapiere, pos: [-2300, 400, 2700], seed: 322 },
  { key: 'dague', cls: 'Rapière', build: buildRapiere, pos: [2000, 500, -2200], seed: 323 },
  { key: 'fleuret', cls: 'Rapière', build: buildRapiere, pos: [-2000, -500, -2200], seed: 324 },
  { key: 'abondance', cls: 'Abondance', build: buildAbondance, pos: [-1000, -800, -1600], seed: 431 },
  { key: 'taons', cls: 'Taon', build: buildEscadrille, pos: null, seed: 541 },
];

// pause d'une image entre deux bâtiments (avec repli : requestAnimationFrame est suspendu dans un onglet caché)
const frame = () => new Promise(r => { let done = false; const go = () => { if (!done) { done = true; r(); } }; if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(go, 0)); setTimeout(go, 60); });

export async function buildFlotte({ THREE, ANISO = 8, onProgress = () => { }, texBase, only = null } = {}) {
  const list = FORMATION.filter(f => !only || only.includes(f.key));
  const n = list.length + 1;
  let step = 0;
  const prog = (p, m) => { try { onProgress(Math.min(0.999, (step + p) / n), m); } catch (e) { } };
  const A = getAtelier({ THREE, ANISO, onProgress: (p, m) => prog(Math.min(p, 0.5), m), texBase });
  const group = new THREE.Group(); group.name = 'flotte-MCA';
  const ships = [];
  for (const f of list) {
    step++; prog(0, 'Construction : ' + f.cls);
    await frame();
    const t0 = performance.now();
    const ship = f.build({ THREE, ANISO, atelier: A, key: f.key, seed: f.seed, texBase });
    ship.buildMs = Math.round(performance.now() - t0);
    if (f.pos) ship.group.position.set(...f.pos);
    group.add(ship.group); if (ship.extra) group.add(ship.extra);
    ships.push({ key: f.key, cls: f.cls, ship, pos: f.pos });
  }
  A.refs--; // la flotte ne garde pas de référence propre : ce sont les vaisseaux qui tiennent l'atelier
  step = n - 1;
  const ready = A.ready.then(() => prog(1, 'Prêt'));
  let thrust = 0;
  return {
    group, ships, atelier: A, ready,
    update(t) { for (const s of ships) s.ship.update(t); },
    setThrust(x) { thrust = x; for (const s of ships) s.ship.setThrust(x); },
    get thrust() { return thrust; },
    stats() {
      const acc = { near: { drawCalls: 0, triangles: 0 }, far: { drawCalls: 0, triangles: 0 }, ships: {} };
      for (const s of ships) { const st = s.ship.stats(); acc.ships[s.key] = st; for (const m of ['near', 'far']) { acc[m].drawCalls += st[m].drawCalls; acc[m].triangles += st[m].triangles; } }
      return acc;
    },
    dispose() { for (const s of ships) s.ship.dispose(); group.removeFromParent(); },
  };
}
