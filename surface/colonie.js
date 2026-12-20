// ============================================================================
//  Ashar IV : la colonie (tour d'ancrage, quais du minerai, ville, centrale,
//  mine à ciel ouvert, convoyeurs, astroport, véhicules, cabines de l'ascenseur).
//  Tout est fusionné par matériau et par quartier ; ce qui se répète est instancié.
// ============================================================================
import { heightAt, SITE, ROADS, polyAt, polyLength, mulberry32, roadDist } from './site.js';
import { Batch, boxParts, geoDome } from './materiaux.js';
import { ANCH, PAX_BAY, BAYS } from './ancrage.js';
import { NOEUDS } from '../rendu.js';
const SN = NOEUDS ? await import('./surface-tsl.js') : null;   // WebGPU : shaders de la surface en TSL


// câble : faisceau de nanotubes de 20 m de large (comme côté station), plan x-y, centré sur l'axe ;
// deux voies de grimpeurs, une sur chaque face du faisceau : A (côté nord, montées) et B (côté sud, cabine d'arrivée)

export function buildColony(THREE, M, own, lowEnd, plan0 = null, kit = null) {
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
  // un hasard par section (section(graine) au début de chacune) : réécrire une section ne déplace rien dans les suivantes
  let rnd = mulberry32(2207);
  const section = (graine) => { rnd = mulberry32(graine); };
  const plan = plan0 || { lights: [], pads: [], marks: [], disturb: [], tracks: [], obst: [] };
  const root = new THREE.Group(); root.name = 'colonie';
  const anim = [];             // fonctions d'animation (t, simT, night)
  const H = (x, z) => heightAt(x, z);
  const footY = (x, z, r) => Math.min(H(x, z), H(x + r, z), H(x - r, z), H(x, z + r), H(x, z - r));
  const circle = (x, z, r) => plan.obst.push({ ax: x, az: z, bx: x, bz: z, r });
  const capsule = (ax, az, bx, bz, r) => plan.obst.push({ ax, az, bx, bz, r });
  const light = (x, z, r, i) => plan.lights.push({ x, z, r, i });
  // géométries de base réutilisées
  const G = {
    box: new THREE.BoxGeometry(1, 1, 1), cyl8: new THREE.CylinderGeometry(1, 1, 1, 8), cyl16: new THREE.CylinderGeometry(1, 1, 1, 16), cyl24: new THREE.CylinderGeometry(1, 1, 1, 24),
    sph: new THREE.SphereGeometry(1, 16, 10), lamp: new THREE.SphereGeometry(1, 8, 6), cone: new THREE.ConeGeometry(1, 1, 16),
  };
  Object.values(G).forEach(g => own.geo.add(g));
  // poutre entre deux points
  const up = V3(0, 1, 0), q = new THREE.Quaternion(), m4 = new THREE.Matrix4();
  const strut = (b, key, a, c, r, geo = G.cyl8) => {
    const d = c.clone().sub(a), L = d.length(); q.setFromUnitVectors(up, d.normalize());
    m4.compose(a.clone().add(c).multiplyScalar(0.5), q, V3(r, L, r)); b.addM(key, geo, m4);
  };
  const box = (b, key, x, y, z, w, h, d, ry = 0, rx = 0, rz = 0) => b.add(key, G.box, x, y, z, ry, rx, rz, w, h, d);
  const cyl = (b, key, x, y, z, r, h, seg = 16, ry = 0, rx = 0, rz = 0) => b.add(key, seg <= 8 ? G.cyl8 : seg <= 16 ? G.cyl16 : G.cyl24, x, y, z, ry, rx, rz, r, h, r);
  // bâtiment à façades vitrées : murs « fenêtres », toit « blanc »
  const facade = (b, x, y, z, w, h, d, ry = 0, roof = 'blanc', wall = 'panneaux') => {
    const p = boxParts(THREE, w, h, d); b.add(wall, p.sides, x, y + h / 2, z, ry); b.add(roof, p.caps, x, y + h / 2, z, ry); p.sides.dispose(); p.caps.dispose();
  };
  const tiles = { fritte: 4, beton: 6, fenetres: 16, fenetresB: 16, panneaux: 8, dalles: 5, betonmur: 10, cultures: 3, blanc: 5, gris: 4, tole: 4, regolithe: 9, orange: 4, jaune: 4, sombre: 3, radiateur: 3, bandes: 2 };
  const kitPoses = [];   // pièces du kit Blender (surface/kit-colonie.js) : { groupe, piece, matrice, teinte }, instanciées à la fin
  const lampPts = [], people = [];   // têtes de lampadaires (halos de nuit), trajets des piétons
  const ports = [];   // hublots (petits, épais) : [x, y, z, azimut de la normale]
  const porthole = (x, y, z, a) => ports.push([x, y, z, a]);
  // module pressurisé enterré sous un talus de régolithe (tronc de pyramide), avec sas d'entrée, hublots, cheminées
  const frustum = new THREE.CylinderGeometry(0.62, 1, 1, 4, 1); frustum.rotateY(Math.PI / 4); own.geo.add(frustum);
  const mound = (b, x, z, w, d, h, ry) => {
    const y = footY(x, z, Math.max(w, d) / 2);
    b.add('regolithe', frustum, x, y + h / 2 - 0.6, z, ry, 0, 0, w / 1.414, h, d / 1.414);
    const c = Math.cos(ry), s = Math.sin(ry), fx = Math.sin(ry), fz = Math.cos(ry);          // façade d'entrée : côté +z local
    const ex = x + fx * (d / 2 - 1), ez = z + fz * (d / 2 - 1), eg = H(ex, ez);
    facade(b, ex, eg, ez, 5, 3.6, 6, ry, 'blanc', 'blanc'); box(b, 'bandes', ex + fx * 3.05, eg + 1.5, ez + fz * 3.05, 2.4, 2.8, 0.15, ry);
    box(b, 'lampe', ex + fx * 3.1, eg + 3.4, ez + fz * 3.1, 1.6, 0.25, 0.25, ry); porthole(ex + c * 2.55, eg + 2.2, ez - s * 2.55, ry + Math.PI / 2);
    for (let k = 0; k < 1 + Math.floor(rnd() * 3); k++) { const o = (rnd() - 0.5) * w * 0.5, px = x + c * o, pz = z - s * o; cyl(b, 'gris', px, y + h + 0.6, pz, 0.45, 2.6, 8); b.add('sombre', G.cone, px, y + h + 2.2, pz, 0, 0, 0, 0.8, 0.6, 0.8); }
    if (rnd() < 0.4) box(b, 'radiateur', x - c * w * 0.2, y + h + 0.8, z + s * w * 0.2, w * 0.3, 0.2, d * 0.35, ry);
    if (rnd() < 0.5) box(b, 'puits', x + c * w * 0.15, y + h - 0.3, z - s * w * 0.15, 2.2, 0.8, 2.2, ry);
    return y;
  };

  // ================================================================ convoyeurs (fosse → usine → silos)
  section(1001);
  const conv = new Batch(THREE, M, own);
  const conveyor = (pts, clear) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], c = pts[i + 1], L = Math.hypot(c[0] - a[0], c[2] - a[2]), n = Math.max(1, Math.round(L / 26));
      let prev = null;
      for (let k = 0; k <= n; k++) {
        const t = k / n, x = a[0] + (c[0] - a[0]) * t, z = a[2] + (c[2] - a[2]) * t, g = H(x, z);
        const y = Math.max(a[1] + (c[1] - a[1]) * t, g + clear), p = V3(x, y, z);
        if (prev) strut(conv, 'tole', prev, p, 1.6, G.box);
        if (y - g > 1) { conv.add('gris', G.box, x, (y + g) / 2 - 1, z, Math.atan2(c[0] - a[0], c[2] - a[2]), 0, 0, 0.8, y - g, 0.8); conv.add('gris', G.box, x, (y + g) / 2 - 1, z, Math.atan2(c[0] - a[0], c[2] - a[2]) + Math.PI / 2, 0, 0, 0.8, y - g, 0.8); }
        if (k % 3 === 0) conv.add('lampe', G.lamp, x, y + 2, z, 0, 0, 0, 0.35, 0.35, 0.35);
        prev = p;
      }
      capsule(a[0], a[2], c[0], c[2], 2.5);
    }
  };
  const pl = SITE.plant, plY = H(pl.x, pl.z), pit = SITE.pit, pitBot = H(pit.x, pit.z);
  // lignes : points de passage (les coudes sont des tours de transfert), garde au sol ; debut / fin : ce qui les termine
  const IND_LIGNES = [
    { pts: [[pit.x - 60, pitBot + 6, pit.z + 30], [pl.x + 40, plY + 26, pl.z - 20]], clear: 5, debut: 'queue', fin: 'usine' },
    { pts: [[pl.x - 30, plY + 24, pl.z + 20], [900, 34, -700], [330, 40, -390], [62, 44, -322]], clear: 7, debut: 'usine', fin: 'tete' },   // vers la baie de chargement nord
    { pts: [[900, 34, -700], [420, 40, -60], [322, 44, -20]], clear: 7, debut: 'jonction', fin: 'tete' },                                            // vers la baie est
  ];
  // ---- version Blender (blender/colonie_industrie.py) : galeries en treillis capotées posées travée par travée sur le
  // même profil que les formes simples (un point tous les ~26 m, garde au sol), pylônes empilés du sol à la galerie,
  // tours de transfert aux coudes, station de queue dans la fosse, stations de tête aux baies de chargement
  const IND = { LT: 26, tete: 3, mod: 6, tour: 8, dalle: 0.6, maison: 6.5, chunk: 260 };   // cotes des pièces Blender
  const indM = (p, ry) => new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromAxisAngle(up, ry), V3(1, 1, 1));
  const indPose = (groupe, piece, matrice, teinte = null) => kitPoses.push({ groupe, piece, matrice, teinte });
  const indAzimut = (a, b) => Math.atan2(-(b.z - a.z), b.x - a.x);   // ry qui envoie +X local de a vers b
  // travée de a à b : +X local le long de la travée (pente comprise), étiré à sa longueur ; Y local au plus près de la verticale
  const indTravee = (a, b) => {
    const d = b.clone().sub(a), L = d.length(), x = d.divideScalar(L), y = up.clone().addScaledVector(x, -x.y).normalize();
    return new THREE.Matrix4().makeBasis(x.clone().multiplyScalar(L / IND.LT), y, new THREE.Vector3().crossVectors(x, y)).setPosition(a);
  };
  // pylône : tête sous la galerie (p), modules de mât jusque sous le sol, socles au sol
  const indPylone = (groupe, p, ry) => {
    const sol = footY(p.x, p.z, 2.2), haut = p.y - IND.tete, n = Math.max(0, Math.ceil((haut - sol) / IND.mod));
    indPose(groupe, 'ind_pyl_tete', indM(p, ry));
    for (let k = 1; k <= n; k++) indPose(groupe, 'ind_pyl_mod', indM(V3(p.x, haut - k * IND.mod, p.z), ry));
    indPose(groupe, 'ind_pyl_pied', indM(V3(p.x, sol, p.z), ry));
  };
  // tour de transfert : local à plancher p.y, modules de 8 m jusque sous le sol, socles
  const TEINTE_IND = new THREE.Color(0xd8d3c8);
  const indTour = (groupe, p, ry) => {
    const sol = footY(p.x, p.z, 7), haut = p.y - IND.dalle, n = Math.max(1, Math.ceil((haut - sol) / IND.tour));
    indPose(groupe, 'ind_transfert', indM(p, ry), TEINTE_IND);
    for (let k = 1; k <= n; k++) indPose(groupe, 'ind_tour_mod', indM(V3(p.x, haut - k * IND.tour, p.z), ry), TEINTE_IND);
    indPose(groupe, 'ind_tour_pied', indM(V3(p.x, sol, p.z), ry));
    const m = indM(p, ry); for (const [x, z] of [[-6.5, -6.5], [6.5, -6.5], [6.5, 6.5], [-6.5, 6.5]]) { const q = V3(x, 8.6, z).applyMatrix4(m); lampPts.push([q.x, q.y, q.z, 0.7]); }
    circle(p.x, p.z, 8); light(p.x, p.z, 40, 0.5);
  };
  // profil d'une ligne : les mêmes points que les formes simples (n = round(L / 26) travées par segment)
  const indProfil = (pts, clear) => {
    const out = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], c = pts[i + 1], L = Math.hypot(c[0] - a[0], c[2] - a[2]), n = Math.max(1, Math.round(L / 26));
      for (let k = i ? 1 : 0; k <= n; k++) {
        const t = k / n, x = a[0] + (c[0] - a[0]) * t, z = a[2] + (c[2] - a[2]) * t, g = H(x, z);
        out.push({ p: V3(x, Math.max(a[1] + (c[1] - a[1]) * t, g + clear), z), coude: k === n && i < pts.length - 2 });
      }
    }
    return out;
  };
  const indGalerie = (nom, pts, clear, debut, fin, teinte = TEINTE_IND) => {
    const P = indProfil(pts, clear); let s = 0;
    const grp = () => `ind-${nom}-${Math.floor(s / IND.chunk)}`;
    const tours = new Set(P.map((q, i) => (q.coude || (i === 0 && debut === 'jonction')) ? i : -1).filter(i => i >= 0));
    for (let i = 0; i < P.length - 1; i++) {
      let a = P[i].p.clone(), b = P[i + 1].p.clone(); const d = b.clone().sub(a).normalize();
      if (tours.has(i)) a.addScaledVector(d, IND.maison); if (tours.has(i + 1)) b.addScaledVector(d, -IND.maison);   // jusqu'au mur du local
      const m = indTravee(a, b); indPose(grp(), 'ind_conv', m, teinte);
      if (i % 2 === 0) { const q = V3(13, 2.21, -1.0).applyMatrix4(m); lampPts.push([q.x, q.y, q.z, 0.45]); }
      s += P[i].p.distanceTo(P[i + 1].p);
      // appuis : pylône à chaque point intérieur qui n'est pas une tour ; bouts selon la ligne
      const j = i + 1, ry = indAzimut(P[i].p, P[j].p);
      if (tours.has(j)) indTour(grp(), P[j].p, ry);
      else if (j < P.length - 1) indPylone(grp(), P[j].p, ry);
    }
    const a0 = P[0].p, r0 = indAzimut(a0, P[1].p), n = P.length - 1, an = P[n].p, rn = indAzimut(P[n - 1].p, an);
    s = 0;
    if (debut === 'queue') {   // (une ligne qui part d'une jonction trouve sa tour posée par l'autre ligne)
      indPose(grp(), 'ind_conv_queue', indM(a0, r0), TEINTE_IND);
      const m = indM(a0, r0); for (const [x, y, z] of [[6.3, 6.3, 4.55], [-1.3, 6.3, 4.55], [-5, 10.6, 9.15], [-5, 10.6, -7.65]]) { const q = V3(x, y, z).applyMatrix4(m); lampPts.push([q.x, q.y, q.z, 0.8]); }
      circle(a0.x, a0.z, 9); light(a0.x, a0.z, 50, 0.6);
    }
    const gFin = `ind-${nom}-fin`;
    if (fin === 'tete') {
      indPose(gFin, 'ind_conv_tete', indM(an, rn), TEINTE_IND);
      indPylone(gFin, an.clone().add(V3(Math.cos(rn) * 1.5, 0, -Math.sin(rn) * 1.5)), rn);
      const m = indM(an, rn); for (const z of [-3.4, 3.4]) { const q = V3(6.1, 5.5, z).applyMatrix4(m); lampPts.push([q.x, q.y, q.z, 0.7]); }
    }
    for (let i = 0; i < pts.length - 1; i++) capsule(pts[i][0], pts[i][2], pts[i + 1][0], pts[i + 1][2], 2.5);
  };
  if (kit?.a('ind_conv')) IND_LIGNES.forEach((l, i) => indGalerie('c' + i, l.pts, l.clear, l.debut, l.fin));
  else {
    for (const l of IND_LIGNES) conveyor(l.pts, l.clear);
    root.add(conv.build('convoyeurs', tiles));
  }

  // ================================================================ usine de concassage sur la lèvre du cratère
  section(1002);
  if (kit?.a('ind_usine')) {
    // version Blender : chaîne réception → concassage primaire → criblage → concassage secondaire → tour de reprise, le
    // long du x local (tourné de 0,6) ; la galerie de la fosse arrive à (44,3 ; 26 ; 6,1), celle de la ville part de
    // (−36,1 ; 24 ; −0,44) (repère de la page, local) ; silos, tas de minerai et empileurs alimentés par leurs galeries
    const x = pl.x, z = pl.z, y = footY(x, z, 40), mU = indM(V3(x, y, z), 0.6), G = 'ind-usine';
    const loc = (bx, by, bz, m = mU) => V3(bx, bz, -by).applyMatrix4(m);   // point du repère Blender d'une pièce → page
    indPose(G, 'ind_usine', mU, TEINTE_IND);
    for (const [lx, ly, lz] of [[37.3, -16.3, 28.5], [13.7, -16.3, 28.5], [37.3, 10.3, 28.5], [14.3, -22.3, 21.5], [-16.3, -22.3, 21.5],
      [14.3, 18.3, 21.5], [-16.3, 18.3, 21.5], [-80.3, -28.3, 10.5], [-51.7, -28.3, 10.5], [-30.3, 14.3, 15.5]]) { const q = loc(lx, ly, lz); lampPts.push([q.x, q.y, q.z, 0.9]); }
    { const a = loc(-70, -6, 0), c = loc(45, -6, 0); capsule(a.x, a.z, c.x, c.z, 26); }
    // silos : même file que les formes simples (x + 70, z + 30 … z + 84), +X local vers +z
    const sx = x + 70, sz = z + 57, mS = indM(V3(sx, footY(sx, sz, 30), sz), -Math.PI / 2);
    indPose(G, 'ind_silos', mS, new THREE.Color(0xe2ddd2)); capsule(sx, sz - 42, sx, sz + 34, 8);
    for (const [lx, ly, lz] of [[-27, -7.4, 27.5], [27, -7.4, 27.5], [-42.3, -4.6, 35.5]]) { const q = loc(lx, ly, lz, mS); lampPts.push([q.x, q.y, q.z, 0.8]); }
    const vers = (a, b) => [[a.x, a.y, a.z], [b.x, b.y, b.z]];
    indGalerie('silos', vers(loc(20, -16, 14), loc(-38, 0, 30, mS)), 2, 'usine', 'usine');
    // tas de minerai et empileurs radiaux (côté +y local), alimentés depuis les murs du criblage et du primaire
    const hz = mulberry32(1002), TAS = [[-20, 95, 'tas0'], [25, 92, 'tas1'], [68, 70, 'tas2']], PIQ = { tas0: [-10, 18, 9], tas1: [5, 18, 9], tas2: [30, 10, 9] };
    for (const [bx, by, pq] of TAS) {
      const c = loc(bx, by, 0); c.y = footY(c.x, c.z, 20);
      const dx = x - c.x, dz = z - c.z, dl = Math.hypot(dx, dz), ry = Math.atan2(dz / dl, -dx / dl);   // −X local vers l'usine
      const s = 0.9 + hz() * 0.15, mT = new THREE.Matrix4().compose(c, new THREE.Quaternion().setFromAxisAngle(up, hz() * 6.283), V3(s, 0.85 + hz() * 0.2, s));
      indPose(G, 'ind_stock', mT, new THREE.Color().setHSL(0.07, 0.25, 0.5 + hz() * 0.12));
      const mE = indM(c, ry); indPose(G, 'ind_empileur', mE, TEINTE_IND);
      const q = V3(-4, 24.6, -0.9).applyMatrix4(mE); lampPts.push([q.x, q.y, q.z, 0.8]);
      const queue = V3(-40, 2.2, 0).applyMatrix4(mE); queue.y = H(queue.x, queue.z) + 2.2;
      indGalerie(pq, vers(loc(...PIQ[pq]), queue), 2, 'usine', 'usine');
      circle(c.x, c.z, 30 * s); capsule(queue.x, queue.z, c.x, c.z, 3);
    }
    // mâts d'éclairage autour de l'usine (aux places des formes simples)
    for (let k = 0; k < 6; k++) { const a = k / 6 * 6.283, px = x + Math.cos(a) * 110, pz = z + Math.sin(a) * 110, py = H(px, pz);
      indPose(G, 'ind_mat', indM(V3(px, py, pz), a), null); lampPts.push([px, py + 18.3, pz, 1.1]); circle(px, pz, 1); }
    light(x, z, 180, 0.7); plan.pads.push({ x, z, w: 260, d: 180, a: 0.6 }); plan.disturb.push({ x, z, rx: 320, rz: 260, a: 0.6 });
  } else {
    const b = new Batch(THREE, M, own), x = pl.x, z = pl.z, y = footY(x, z, 40);
    facade(b, x, y, z, 70, 30, 44, 0.6, 'blanc', 'tole'); facade(b, x - 45, y, z + 40, 40, 16, 26, 0.6);
    box(b, 'orange', x + 20, y + 40, z - 10, 16, 20, 16, 0.6);
    for (let k = 0; k < 3; k++) { const px = x - 60 + k * 50, pz = z - 90 + k * 12; b.add('regolithe', G.cone, px, H(px, pz) + 9, pz, 0, 0, 0, 34, 22, 34); circle(px, pz, 34); }
    for (let k = 0; k < 4; k++) { const px = x + 70, pz = z + 30 + k * 18; cyl(b, 'blanc', px, H(px, pz) + 10, pz, 7, 20, 16); b.add('blanc', G.sph, px, H(px, pz) + 20, pz, 0, 0, 0, 7, 3, 7); }
    for (let k = 0; k < 6; k++) { const a = k / 6 * 6.283; const px = x + Math.cos(a) * 110, pz = z + Math.sin(a) * 110; cyl(b, 'gris', px, H(px, pz) + 9, pz, 0.4, 18, 8); box(b, 'lampe', px, H(px, pz) + 18, pz, 1.5, 0.5, 1.5); }
    root.add(b.build('usine', tiles));
    circle(x, z, 50); light(x, z, 180, 0.7); plan.pads.push({ x, z, w: 260, d: 180, a: 0.6 }); plan.disturb.push({ x, z, rx: 320, rz: 260, a: 0.6 });
  }

  // ================================================================ la ville
  section(1003);
  const city = new Batch(THREE, M, own), cityVeg = [];
  const domes = [[-220, 480, 90], [-650, 100, 85], [-560, 780, 70], [-1000, 450, 68], [180, 640, 62]];
  const domeG = {}; const getDome = R => { if (!domeG[R]) { domeG[R] = geoDome(THREE, R, R > 75 ? 4 : 3); own.geo.add(domeG[R]); } return domeG[R]; };
  // dômes géodésiques en pièces Blender (blender/colonie_domes.py) si le kit les a ; sinon les formes simples ci-dessous.
  // Pièces « à l'échelle » (coque, vitrages, intérieur) dessinées pour R0 = 80 m et posées à l'échelle R / 80 ; couronne de
  // N secteurs (fondation, talus, sacs) ; sas, arrivées des couloirs, pavillons, réverbères et arbres à taille réelle.
  // Angles de page : un point d'angle a est en (x + cos a · r, z + sin a · r) ; une pièce tournée de ry = −a a son +X vers a.
  // Le sas 0 de chaque dôme est à l'angle 0,4 + i (sous le panneau « SAS · PRESSURISÉ » de la signalétique), les deux autres
  // à ±120° ; les allées de l'intérieur mènent à ces trois sas ; les couloirs arrivent sur les secteurs libres les plus proches.
  // Le hasard des arbres et des teintes est propre (mulberry32) ; les piétons gardent leurs tirages de rnd().
  const liaisons = [[0, 2], [0, 4], [1, 3], [2, 3], [0, -1], [1, -1]];   // couloirs (section suivante) : −1 = la tour
  const domesKit = !!kit?.a('dome_coque'), bouts = liaisons.map(() => [null, null]);
  const domesBlender = () => {
    // vitrages : M.verre dessine le joint des panneaux d'après des coordonnées barycentriques (attribut « bary »)
    if (!kit.verreBary) {
      for (const p of kit.pieces.get('dome_verre') || []) {
        const g = p.geometrie.index ? p.geometrie.toNonIndexed() : p.geometrie, n = g.attributes.position.count, b = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) b[i * 3 + (i % 3)] = 1;
        g.setAttribute('bary', new THREE.BufferAttribute(b, 3)); if (g !== p.geometrie) p.geometrie.dispose(); p.geometrie = g;
      }
      kit.verreBary = true;
    }
    const Yax = V3(0, 1, 0), qy = a => new THREE.Quaternion().setFromAxisAngle(Yax, a);
    const mat = (x, y, z, ry, s = 1) => new THREE.Matrix4().compose(V3(x, y, z), qy(ry), V3(s, s, s));
    const surCercle = (x, y, z, a, R) => mat(x, y, z, -a).multiply(new THREE.Matrix4().makeTranslation(R, 0, 0));
    const pose = (groupe, piece, matrice, teinte = null) => kitPoses.push({ groupe, piece, matrice, teinte: teinte === null ? null : new THREE.Color(teinte) });
    const pt = (m, x, y, z) => V3(x, y, z).applyMatrix4(m);        // point du repère glTF d'une pièce : Blender (x, y, z) → (x, z, −y)
    const S63 = 80 * Math.sin(Math.PI / 63), TAU = Math.PI * 2, ALLEES = [0, TAU / 3, 2 * TAU / 3];
    domes.forEach(([x, z, R], i) => {
      const y = footY(x, z, R * 0.7) - 0.5, s = R / 80, g = 'dome' + i, hr = mulberry32(5300 + i);
      const N = 3 * Math.round(TAU * R / 24), dA = TAU / N, th0 = 0.4 + i;
      const ang = j => th0 + j * dA, idx = a => ((Math.round((a - th0) / dA) % N) + N) % N;
      const dist = (j, k) => { const d = Math.abs(j - k) % N; return Math.min(d, N - d); };
      const pris = new Set([0, N / 3, 2 * N / 3]), interdit = i === 0 ? [idx(Math.PI / 2)] : [];   // FORUM : sur les sacs au sud du dôme 0
      const libre = j => [...pris, ...interdit].every(k => dist(j, k) > 2);
      const proche = j0 => { for (let d = 0; d < N; d++) for (const j of [j0 + d, j0 - d]) { const jj = ((j % N) + N) % N; if (libre(jj)) return jj; } return j0; };
      // arrivées des couloirs
      liaisons.forEach((l, li) => {
        const e = l.indexOf(i); if (e < 0) return;
        const o = l[1 - e], [bx, bz] = o < 0 ? [0, 0] : domes[o], j = proche(idx(Math.atan2(bz - z, bx - x))); pris.add(j);
        const m = surCercle(x, y, z, ang(j), R); pose(g, 'dome_raccord', m, 0xe2ddd2);
        bouts[li][e] = pt(m, 3.25, 3.7, 0);
        const lp = pt(m, 0.95, 6.45, 0); lampPts.push([lp.x, lp.y, lp.z, 0.6]);
      });
      // sas d'entrée : bâtiment, parvis, portique ; piétons en combinaison qui en sortent
      [0, N / 3, 2 * N / 3].forEach(j => {
        const a = ang(j), m = surCercle(x, y, z, a, R); pose(g, 'dome_sas', m, hr() < 0.3 ? 0xc89a3e : 0xe4dfd4);
        const lp = pt(m, 13.12, 4.5, 0.95); lampPts.push([lp.x, lp.y, lp.z, 1]);
        const e0 = pt(m, 3, 0, 0), e1 = pt(m, 17.2, 0, 0), o = pt(m, 18, 0, 0);
        capsule(e0.x, e0.z, e1.x, e1.z, 4.4); light(o.x, o.z, 24, 0.5);
        people.push({ a: [o.x, o.z], b: [o.x + Math.cos(a + 0.6) * 30, o.z + Math.sin(a + 0.6) * 30], suit: true });
      });
      // couronne : anneau de fondation partout, talus et sacs hors des coupures (sas, couloirs)
      const k = R * Math.sin(Math.PI / N) / S63, etire = new THREE.Matrix4().makeScale(1, 1, k);
      for (let j = 0; j < N; j++) {
        const m = surCercle(x, y, z, ang(j), R).multiply(etire);
        pose(g, 'dome_fondation', m, 0xcdb9a0);
        if (!pris.has(j)) { pose(g, 'dome_talus', m, 0xc8a888); pose(g, 'dome_sacs', m, 0xd9c4a8); }
        if (j % 3 === 0) { const lp = pt(m, 0.8, 3.25, 0); lampPts.push([lp.x, lp.y, lp.z, 0.35]); }
      }
      // coque, vitrages, intérieur : à l'échelle, tournés pour que les allées (0, 120°, 240° du modèle) mènent aux sas
      const mi = mat(x, y + 3, z, -th0, s), sol = (bx, by, bz = 0) => pt(mi, bx, bz, -by);
      pose(g, 'dome_coque', mi, 0xd8d8d2); pose(g, 'dome_verre', mi); pose(g, 'dome_interieur', mi, 0xe8e2d8);
      const piece = (nom, bx, by, bz, psi, t, ech = 1) => {   // pièce à taille réelle sur le plancher, +X vers l'angle psi du modèle
        const p = sol(bx, by, bz), m = new THREE.Matrix4().compose(p, qy(psi - th0), V3(ech, ech, ech)); pose(g, nom, m, t); return m; };
      for (let k = 0; k < 4; k++) { const a = TAU * (k + 0.5) / 4, p = sol(6.9 * Math.cos(a), 6.9 * Math.sin(a), 59.6); lampPts.push([p.x, p.y, p.z, 1.6]); }
      for (const phi of R > 80 ? [Math.PI / 3, Math.PI] : [Math.PI / 3]) {
        const m = piece('dome_pavillon', 22.5 * Math.cos(phi), 22.5 * Math.sin(phi), 0, phi, 0xe4dfd4);
        const lp = pt(m, 5.4, 2.9, 0); lampPts.push([lp.x, lp.y, lp.z, 0.6]);
      }
      for (const phi of ALLEES) {
        const c = Math.cos(phi), sn = Math.sin(phi);
        for (const r of [22, 30, 40, 49.5]) for (const sv of [-1, 1]) {   // réverbères le long des allées, tête vers l'allée
          const m = piece('dome_lampadaire', r * c - sv * 4.4 * sn, r * sn + sv * 4.4 * c, 0, Math.atan2(-sv * c, sv * sn), 0x4a4e52);
          const lp = pt(m, 1.15, 5.8, 0); lampPts.push([lp.x, lp.y, lp.z, 0.8]);
        }
        for (let k = 0; k < 4; k++) { const a = phi + 0.5 + hr() * (TAU / 3 - 1.0), r = 7.5 + hr() * 6;   // jardin
          piece('dome_arbre_a', r * Math.cos(a), r * Math.sin(a), 0.45, hr() * TAU, null, 0.75 + hr() * 0.4); }
        for (const r of [18, 26]) for (const sv of [-1, 1])                 // jardinières le long des allées
          piece('dome_arbre_b', r * c - sv * 5.4 * sn, r * sn + sv * 5.4 * c, 0, hr() * TAU, null, 0.85 + hr() * 0.3);
        for (let k = 0; k < 2; k++) { const a = phi + 0.35 + hr() * (TAU / 3 - 0.7), r = 54.5 + hr() * 4;   // premier gradin
          piece('dome_arbre_a', r * Math.cos(a), r * Math.sin(a), 2.8, hr() * TAU, null, 0.8 + hr() * 0.3); }
      }
      for (let k = 0; k < Math.round(R / 7); k++) { const a = rnd() * 6.283, d = R * (0.2 + rnd() * 0.45), b2 = a + (rnd() - 0.5) * 1.2, L = 8 + rnd() * 20; people.push({ a: [x + Math.cos(a) * d, z + Math.sin(a) * d], b: [x + Math.cos(a) * d + Math.cos(b2) * L, z + Math.sin(a) * d + Math.sin(b2) * L], y: y + 3, suit: false }); }
      circle(x, z, R + 11); light(x, z, R * 1.7, 0.75); plan.pads.push({ x, z, r: R + 14 });
    });
  };
  if (domesKit) {
    domesBlender();
    // le lot « verre » de la ville (serres) a besoin de l'attribut « bary », jusqu'ici apporté par les formes simples des dômes :
    // un minuscule triangle enfoui le garde (sinon M.verre lirait un attribut absent : verre opaque en WebGL)
    const b = geoDome(THREE, 0.01, 0); city.add('verre', b, domes[0][0], -60, domes[0][1]); b.dispose();
  }
  else for (const [x, z, R] of domes) {
    const y = footY(x, z, R * 0.7) - 0.5;
    city.add('verre', getDome(R), x, y + 3, z); city.add('verre', getDome(R), x, y + 3, z, 0.31, 0, 0, 0.965, 0.965, 0.965);   // double paroi
    const bag = new THREE.CylinderGeometry(R + 4, R + 9, 6, 48, 1, true); city.add('regolithe', bag, x, y + 2, z); bag.dispose();   // talus de sacs de régolithe au pied
    const ring = new THREE.CylinderGeometry(R + 1.5, R + 3, 4, 48, 1, true); city.add('beton', ring, x, y + 1.5, z); ring.dispose();
    // intérieur : place dallée, allées, jardin central, planches de cultures sous lumière de croissance,
    // pavillon, réverbères, et une couronne d'immeubles en terrasses
    city.add('dalles', G.cyl24, x, y + 2.4, z, 0, 0, 0, R * 0.98, 1.2, R * 0.98);
    city.add('vegetal', G.sph, x, y + 3, z, 0, 0, 0, R * 0.26, R * 0.07, R * 0.26);
    for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + 0.4; city.add('beton', G.box, x + Math.cos(a) * R * 0.45, y + 3.05, z + Math.sin(a) * R * 0.45, -a, 0, 0, R * 0.6, 0.1, 4); }
    const nbed = Math.round(R / 3.2);
    for (let k = 0; k < nbed; k++) { const a = k / nbed * 6.283, d = R * (0.36 + (k % 2) * 0.08); if (Math.abs(((a - 0.4) % (Math.PI / 2) + Math.PI / 2) % (Math.PI / 2) - Math.PI / 4) > 0.62) continue;
      city.add('cultures', G.box, x + Math.cos(a) * d, y + 3.4, z + Math.sin(a) * d, -a, 0, 0, 3, 0.9, 7); }
    cyl(city, 'panneaux', x, y + 5.5, z, 7, 5, 16); city.add('blanc', G.cone, x, y + 9.5, z, 0, 0, 0, 9, 3, 9);
    for (let k = 0; k < 8; k++) { const a = k / 8 * 6.283 + 0.2, px = x + Math.cos(a) * R * 0.58, pz = z + Math.sin(a) * R * 0.58; cyl(city, 'gris', px, y + 5.5, pz, 0.15, 5, 8); lampPts.push([px, y + 8.2, pz, 0.8]); }
    // gradins cultivés contre la paroi (amphithéâtre de serres), murets de béton
    for (let k = 0; k < 3; k++) { const r0 = R * (0.66 + k * 0.09), r1 = R * (0.66 + (k + 1) * 0.09), hk = 2.5 + k * 2.6;
      const wall = new THREE.CylinderGeometry(r0, r0, hk, 48, 1, true); city.add('betonmur', wall, x, y + 3 + hk / 2, z); wall.dispose();
      const top = new THREE.RingGeometry(r0, Math.min(r1, R * 0.93), 48, 1); top.rotateX(-Math.PI / 2); city.add('cultures', top, x, y + 3 + hk + 0.05, z); top.dispose(); }
    cyl(city, 'blanc', x, y + R * 0.45, z, 2.2, R * 0.9, 16);
    for (let k = 0; k < Math.round(R * 0.7); k++) { const a = rnd() * 6.283, d = R * (0.12 + 0.55 * Math.sqrt(rnd())); cityVeg.push([x + Math.cos(a) * d, y + 3.2, z + Math.sin(a) * d, 1.5 + rnd() * 2.5]); }
    for (let k = 0; k < Math.round(R / 7); k++) { const a = rnd() * 6.283, d = R * (0.2 + rnd() * 0.45), b2 = a + (rnd() - 0.5) * 1.2, L = 8 + rnd() * 20; people.push({ a: [x + Math.cos(a) * d, z + Math.sin(a) * d], b: [x + Math.cos(a) * d + Math.cos(b2) * L, z + Math.sin(a) * d + Math.sin(b2) * L], y: y + 3, suit: false }); }
    // sas et quais d'entrée
    for (let k = 0; k < 3; k++) { const a = k * 2.094 + x * 0.01, px = x + Math.cos(a) * (R + 7), pz = z + Math.sin(a) * (R + 7);
      facade(city, px, H(px, pz), pz, 10, 6, 14, -a, 'blanc', 'blanc'); box(city, 'bandes', px + Math.cos(a) * 7.2, H(px, pz) + 3, pz + Math.sin(a) * 7.2, 0.3, 5, 6, -a);
      box(city, 'lampe', px + Math.cos(a) * 7.3, H(px, pz) + 6.4, pz + Math.sin(a) * 7.3, 0.3, 0.4, 3, -a); lampPts.push([px + Math.cos(a) * 8, H(px, pz) + 6.4, pz + Math.sin(a) * 8, 1]);
      const ox = px + Math.cos(a) * 9, oz = pz + Math.sin(a) * 9; people.push({ a: [ox, oz], b: [ox + Math.cos(a + 0.6) * 30, oz + Math.sin(a + 0.6) * 30], suit: true }); }
    circle(x, z, R + 6); light(x, z, R * 1.7, 0.75); plan.pads.push({ x, z, r: R + 14 });
  }
  // couloirs pressurisés entre les dômes et vers la tour : pièces Blender si le kit les a, cylindres sinon
  section(1004);
  const tube = (ax, az, bx, bz) => { const ya = H(ax, az) + 2.6, yb = H(bx, bz) + 2.6; const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(L / 40));
    for (let k = 0; k < n; k++) { const t0 = k / n, t1 = (k + 1) / n; const p0 = V3(ax + (bx - ax) * t0, 0, az + (bz - az) * t0), p1 = V3(ax + (bx - ax) * t1, 0, az + (bz - az) * t1); p0.y = H(p0.x, p0.z) + 2.6; p1.y = H(p1.x, p1.z) + 2.6;
      strut(city, 'blanc', p0, p1, 2.4, G.cyl16); city.add('gris', G.cyl16, p1.x, p1.y, p1.z, Math.atan2(bx - ax, bz - az), Math.PI / 2, 0, 2.8, 1.2, 2.8); }
    capsule(ax, az, bx, bz, 3.2); void ya; void yb; };
  const nearEdge = (a, b, ra, rb) => { const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz); return [a[0] + dx / l * ra, a[1] + dz / l * ra, b[0] - dx / l * rb, b[1] - dz / l * rb]; };
  // version Blender : tronçons de 12 m (brides, berceaux, hublots) d'une arrivée de dôme à l'autre, suivant le relief
  const couloirsBlender = () => {
    liaisons.forEach(([i, j], li) => {
      const A = bouts[li][0];
      let B = bouts[li][1];
      if (j < 0) { const [x, z] = domes[i], l = Math.hypot(x, z), bx = x / l * 162, bz = z / l * 162; B = V3(bx, H(bx, bz) + 3.2, bz); }
      const L = Math.hypot(B.x - A.x, B.z - A.z), n = Math.max(1, Math.round(L / 12)), pts = [];
      for (let k = 0; k <= n; k++) { const t = k / n, x = A.x + (B.x - A.x) * t, z = A.z + (B.z - A.z) * t; pts.push(V3(x, k === 0 ? A.y : k === n ? B.y : H(x, z) + 3.2, z)); }
      for (let k = 1; k < n; k++) { const p = pts[k]; p.y = Math.max((pts[k - 1].y + 2 * p.y + pts[k + 1].y) / 4, H(p.x, p.z) + 2.9); }
      const up = V3(0, 1, 0);
      for (let k = 0; k < n; k++) {
        const g = 'couloir' + li + '-' + Math.floor(k / 4);   // paquets de 4 tronçons : seuls les proches sont détaillés
        const p0 = pts[k], d = pts[k + 1].clone().sub(p0), len = d.length(); d.divideScalar(len);
        const u = up.clone().addScaledVector(d, -d.y).normalize(), w = d.clone().cross(u);
        const m = new THREE.Matrix4().makeBasis(d.clone().multiplyScalar(len / 12), u, w).setPosition(p0);
        kitPoses.push({ groupe: g, piece: 'dome_couloir', matrice: m, teinte: new THREE.Color(0xe4dfd4) });
        if (k % 2 === 1) { const lp = V3(6, 2.6, 0).applyMatrix4(m); lampPts.push([lp.x, lp.y, lp.z, 0.45]); }
      }
      capsule(A.x, A.z, B.x, B.z, 3.2);
    });
  };
  if (domesKit) couloirsBlender();
  else {
    for (const [i, j] of [[0, 2], [0, 4], [1, 3], [2, 3]]) { const e = nearEdge(domes[i], domes[j], domes[i][2] + 4, domes[j][2] + 4); tube(...e); }
    { const e = nearEdge(domes[0], [0, 0], domes[0][2] + 4, 162); tube(...e); const f = nearEdge(domes[1], [0, 0], domes[1][2] + 4, 162); tube(...f); }
  }
  // quartiers semi-enterrés : voûtes couvertes de régolithe (pièces Blender voute_* si le kit les a, formes simples sinon)
  section(1005);
  const vouteM = (x, y, z, ry) => new THREE.Matrix4().compose(V3(x, y, z), new THREE.Quaternion().setFromAxisAngle(V3(0, 1, 0), ry), V3(1, 1, 1));
  // points éclairés des pièces (repère Blender : x, y, z → page x, z, −y), halos de nuit : colonie_voutes.py, LUMIERES
  const VOUTE_LUM = {
    voute_pignon_A: [[0.5, -4.5, 2.3, 0.25], [0.5, 4.5, 2.3, 0.25], [0.5, -2.6, 4.3, 0.25], [0.5, 2.6, 4.3, 0.25], [0.6, 0, 3.85, 0.7], [4.1, 0, 2.74, 0.6]],
    voute_pignon_B: [[0.5, -4.6, 2.4, 0.25], [0.5, -6.1, 1.2, 0.25], [0.9, 0, 4.4, 1.0], [0.3, 5.0, 2.74, 0.6]],
    voute_serre_bout: [[3.46, 0, 3.24, 0.6], [0.6, 0, 4.12, 0.7], [1.6, 1.9, 2.2, 0.25]],
    voute_serre_tech: [[6.15, -1.6, 3.09, 0.7]],
  };
  const vouteLampes = (piece, m) => { for (const [lx, ly, lz, sz] of VOUTE_LUM[piece] || []) { const p = V3(lx, lz, -ly).applyMatrix4(m); lampPts.push([p.x, p.y, p.z, sz]); } };
  const TEINTES_V = { talus: [0xffffff, 0xf4eee6, 0xebe3d8, 0xf8f2ea], sas: [0xe4dfd4, 0xdcd6ca, 0xd2ccbf, 0xc0642a, 0xc89a3e, 0xb6bec2] };
  // version Blender : tronçons de talus de 7 m (A ou B, retournés au hasard), puits de lumière un tronçon sur deux, évents,
  // pignon (sas piétons A ou porte d'engins B) et mur de sacs aux deux bouts ; longueur ramenée à un nombre de tronçons
  const vaultsKit = (cx, cz, n, L, ang) => {
    const c = Math.cos(ang), s = Math.sin(ang), ry = ang - Math.PI / 2, g = 'voute' + cx;   // +X local → axe (sin ang, cos ang)
    const vr = mulberry32(Math.round(cx * 7 + cz * 13) >>> 0), ns = Math.max(3, Math.round(L / 7)), Lr = ns * 7;
    const pick = (a) => new THREE.Color(a[Math.floor(vr() * a.length)]);
    for (let k = 0; k < n; k++) {
      const off = (k - (n - 1) / 2) * 26, x = cx + c * off, z = cz - s * off, y0 = footY(x, z, 20);
      const tt = pick(TEINTES_V.talus);
      for (let i = 0; i < ns; i++) {
        const r = -Lr / 2 + 7 * (i + 0.5), px = x + s * r, pz = z + c * r;
        kitPoses.push({ groupe: g, piece: vr() < 0.5 ? 'voute_talus_A' : 'voute_talus_B', matrice: vouteM(px, y0, pz, ry + (vr() < 0.5 ? Math.PI : 0)), teinte: tt });
        if (i === 0 || i === ns - 1) continue;
        if (i % 2 === 1) kitPoses.push({ groupe: g, piece: 'voute_puits', matrice: vouteM(px, y0, pz, ry), teinte: null });
        else if (vr() < 0.6) kitPoses.push({ groupe: g, piece: 'voute_events', matrice: vouteM(px, y0, pz, ry + (vr() < 0.5 ? Math.PI : 0)), teinte: null });
      }
      for (const e of [-1, 1]) {
        const ex = x + s * e * Lr / 2, ez = z + c * e * Lr / 2, m = vouteM(ex, y0, ez, ry + (e > 0 ? 0 : Math.PI));
        const piece = vr() < 0.35 ? 'voute_pignon_B' : 'voute_pignon_A';
        kitPoses.push({ groupe: g, piece, matrice: m, teinte: pick(TEINTES_V.sas) });
        kitPoses.push({ groupe: g, piece: 'voute_sacs', matrice: m, teinte: new THREE.Color(0xc9a98c) });
        vouteLampes(piece, m); light(ex + s * e * 8, ez + c * e * 8, 26, 0.6);
        if (piece === 'voute_pignon_A') {
          capsule(ex, ez, ex + s * e * 4, ez + c * e * 4, 2.1);
          if (vr() < 0.5) { const ox = ex + s * e * 5, oz = ez + c * e * 5, a = ang + (e > 0 ? 0 : Math.PI) + (vr() - 0.5) * 1.6; people.push({ a: [ox, oz], b: [ox + Math.sin(a) * 30, oz + Math.cos(a) * 30], suit: true }); }
        }
      }
      capsule(x - s * Lr / 2, z - c * Lr / 2, x + s * Lr / 2, z + c * Lr / 2, 12);
    }
    plan.disturb.push({ x: cx, z: cz, rx: n * 18, rz: Lr * 0.8, a: -ang });
  };
  const vaults = (cx, cz, n, L, ang) => kit?.a('voute_talus_A') ? vaultsKit(cx, cz, n, L, ang) : vaultsSimples(cx, cz, n, L, ang);
  const vaultsSimples = (cx, cz, n, L, ang) => {
    const c = Math.cos(ang), s = Math.sin(ang);
    for (let k = 0; k < n; k++) {
      const off = (k - (n - 1) / 2) * 26, x = cx + c * off, z = cz - s * off, y = footY(x, z, 20) - 2.5;
      const v = new THREE.CylinderGeometry(9, 9, L, 20, 1, false, 0, Math.PI); v.rotateZ(Math.PI / 2); v.rotateY(Math.PI / 2);
      city.add('regolithe', v, x, y, z, ang); v.dispose();
      const berm = new THREE.CylinderGeometry(9, 13, L + 6, 4, 1); berm.rotateX(Math.PI / 2); city.add('regolithe', berm, x, y - 4, z, ang, 0, 0, 1, 0.5, 1); berm.dispose();
      for (const e of [-1, 1]) { const ex = x + s * e * L / 2, ez = z + c * e * L / 2;
        const wall = new THREE.CircleGeometry(8.6, 16, 0, Math.PI); city.add('betonmur', wall, ex, y, ez, ang + (e > 0 ? 0 : Math.PI)); wall.dispose();
        for (const o of [-4.5, 4.5]) porthole(ex + c * o + s * e * 0.1, y + 3.4, ez - s * o + c * e * 0.1, ang + (e > 0 ? 0 : Math.PI));
        facade(city, ex + s * e * 4, H(ex, ez), ez + c * e * 4, 6, 4.5, 6, ang, 'blanc', 'blanc'); light(ex + s * e * 8, ez + c * e * 8, 26, 0.6); }
      for (let m = -1; m <= 1; m++) { const mx = x + s * m * L * 0.3, mz = z + c * m * L * 0.3; box(city, 'gris', mx, y + 9.5, mz, 2, 2, 2, ang); cyl(city, 'sombre', mx, y + 11, mz, 0.6, 3, 8); }
      // puits de lumière le long du faîte
      for (let r = -L / 2 + 6; r <= L / 2 - 6; r += 7) { const sx = x + s * r, sz = z + c * r; box(city, 'puits', sx, y + 9.1, sz, 2.6, 0.8, 3.4, ang); box(city, 'gris', sx, y + 8.8, sz, 3.2, 0.5, 4, ang); }
      capsule(x - s * L / 2, z - c * L / 2, x + s * L / 2, z + c * L / 2, 12);
    }
    plan.disturb.push({ x: cx, z: cz, rx: n * 18, rz: L * 0.8, a: -ang });
  };
  vaults(-600, -150, 6, 70, 0.6); vaults(470, 130, 4, 50, -0.5); vaults(-1150, 650, 5, 56, 0.9);
  // serres éclairées (lumière de croissance) : pièces Blender voute_serre* si le kit les a, formes simples sinon
  section(1006);
  const ribs = [];
  // version Blender : tronçons de 10 m (arceaux, coussins de membrane, socle, conduites), groupe de ventilation sur
  // certains tronçons, bout à sas d'un côté et bout technique de l'autre ; longueur ramenée à un nombre de tronçons
  const greenhousesKit = (cx, cz, n, L, ang) => {
    const c = Math.cos(ang), s = Math.sin(ang), ry = ang - Math.PI / 2, g = 'serre' + cx;
    const gr = mulberry32(Math.round(cx * 5 + cz * 17) >>> 0), ns = Math.max(2, Math.round(L / 10)), Lr = ns * 10;
    for (let k = 0; k < n; k++) {
      const off = (k - (n - 1) / 2) * 22, x = cx + c * off, z = cz - s * off, y = footY(x, z, 12) - 0.5;
      const t = new THREE.Color(TEINTES_V.sas[Math.floor(gr() * 3)]);
      for (let i = 0; i < ns; i++) {
        const r = -Lr / 2 + 10 * (i + 0.5), m = vouteM(x + s * r, y, z + c * r, ry);
        kitPoses.push({ groupe: g, piece: 'voute_serre', matrice: m, teinte: t });
        if (gr() < 0.3) kitPoses.push({ groupe: g, piece: 'voute_serre_ventil', matrice: m, teinte: t });
      }
      const sasPlus = gr() < 0.5;
      for (const e of [-1, 1]) {
        const ex = x + s * e * Lr / 2, ez = z + c * e * Lr / 2, m = vouteM(ex, y, ez, ry + (e > 0 ? 0 : Math.PI));
        const piece = (e > 0) === sasPlus ? 'voute_serre_bout' : 'voute_serre_tech';
        kitPoses.push({ groupe: g, piece, matrice: m, teinte: t }); vouteLampes(piece, m);
        capsule(ex, ez, ex + s * e * (piece === 'voute_serre_tech' ? 5.5 : 3), ez + c * e * (piece === 'voute_serre_tech' ? 5.5 : 3), piece === 'voute_serre_tech' ? 3.8 : 1.9);
      }
      capsule(x - s * Lr / 2, z - c * Lr / 2, x + s * Lr / 2, z + c * Lr / 2, 9);
    }
    light(cx, cz, n * 20 + 40, 0.45); plan.pads.push({ x: cx, z: cz, w: n * 22 + 20, d: Lr + 30, a: -ang });
  };
  const greenhouses = (cx, cz, n, L, ang) => kit?.a('voute_serre') ? greenhousesKit(cx, cz, n, L, ang) : greenhousesSimples(cx, cz, n, L, ang);
  const greenhousesSimples = (cx, cz, n, L, ang) => {
    const c = Math.cos(ang), s = Math.sin(ang);
    for (let k = 0; k < n; k++) {
      const off = (k - (n - 1) / 2) * 22, x = cx + c * off, z = cz - s * off, y = footY(x, z, 12) - 0.5;
      const v = new THREE.CylinderGeometry(8, 8, L, 18, 1, true, 0, Math.PI); v.rotateZ(Math.PI / 2); v.rotateY(Math.PI / 2); city.add('serre', v, x, y + 1.2, z, ang); v.dispose();
      for (const e of [-1, 1]) { const w = new THREE.CircleGeometry(8, 16, 0, Math.PI); city.add('serre', w, x + s * e * L / 2, y + 1.2, z + c * e * L / 2, ang + (e > 0 ? 0 : Math.PI)); w.dispose(); }
      box(city, 'beton', x, y + 0.6, z, 17, 1.6, L + 1, ang);
      for (let r = 0; r <= L; r += 6) ribs.push([x + s * (r - L / 2), y + 1.2, z + c * (r - L / 2), ang]);
      capsule(x - s * L / 2, z - c * L / 2, x + s * L / 2, z + c * L / 2, 9);
    }
    light(cx, cz, n * 20 + 40, 0.45); plan.pads.push({ x: cx, z: cz, w: n * 22 + 20, d: L + 30, a: -ang });
  };
  greenhouses(-150, 1010, 8, 80, 0.15); greenhouses(-900, -100, 6, 60, 0.4); greenhouses(820, 520, 5, 70, -0.9);
  // habitats modulaires empilés : pièces Blender (surface/kit-colonie.js) si le kit est chargé, boîtes sinon
  section(1007);
  const modules = (cx, cz, n) => kit?.a('hab_A') ? modulesKit(cx, cz, n) : modulesSimples(cx, cz, n);
  const modulesSimples = (cx, cz, n) => {
    for (let k = 0; k < n; k++) {
      const a = rnd() * 6.283, d = 10 + rnd() * 55, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d, y = footY(x, z, 8), ry = Math.round(rnd() * 4) * Math.PI / 2 + 0.2;
      const lv = 1 + Math.floor(rnd() * 3);
      for (let l = 0; l < lv; l++) { const rr = ry + (l % 2) * Math.PI / 2; facade(city, x, y + 1.5 + l * 4.6, z, 14, 4.4, 5, rr, 'blanc', l === 0 && rnd() < 0.4 ? 'orange' : 'panneaux');
        porthole(x + Math.sin(rr) * 2.55, y + 3.8 + l * 4.6, z + Math.cos(rr) * 2.55, rr); }
      box(city, 'regolithe', x, y + 1.5 + lv * 4.6 + 0.6, z, 13, 1.2, 4.6, ry + ((lv - 1) % 2) * Math.PI / 2);   // sacs de régolithe sur le toit
      for (const sx of [-5, 5]) cyl(city, 'gris', x + Math.cos(ry) * sx, y + 0.8, z - Math.sin(ry) * sx, 0.5, 1.8, 8);
      if (rnd() < 0.5) { const dsh = new THREE.SphereGeometry(2, 12, 6, 0, 6.283, 0, 1.0); city.add('blanc', dsh, x, y + 1.5 + lv * 4.6 + 1, z, 0, 0.6, 0); dsh.dispose(); }
    }
    circle(cx, cz, 70); light(cx, cz, 120, 0.55); plan.disturb.push({ x: cx, z: cz, rx: 110, rz: 100 }); plan.pads.push({ x: cx, z: cz, r: 75 });
  };
  // version Blender : piles posées sur une trame commune (orientation 0,2 rad + quarts de tour) sans chevauchement,
  // sas et escalier au pied des modules A, sacs de régolithe sur le dernier niveau, caisses et réservoirs entre les piles.
  // Les tirages de rnd() sont ceux de modulesSimples (le reste de la colonie ne bouge pas) ; la disposition a son propre hasard.
  const TEINTES = { blanc: [0xe4dfd4, 0xdcd6ca, 0xd2ccbf, 0xc9c6be], accent: [0xc0642a, 0xc89a3e, 0xb6bec2, 0x9a6a4a] };
  const modulesKit = (cx, cz, n) => {
    const hr = mulberry32(Math.round(cx * 7 + cz * 13) >>> 0), A0 = 0.2, ca = Math.cos(A0), sa = Math.sin(A0);
    const toGrid = (x, z) => [(x - cx) * ca - (z - cz) * sa, (x - cx) * sa + (z - cz) * ca];   // repère de la trame
    const pris = [];                       // emprises déjà prises dans le repère de la trame : [u0, u1, v0, v1]
    const libre = (r) => pris.every(q => r[1] + 3 < q[0] || q[1] + 3 < r[0] || r[3] + 3 < q[2] || q[3] + 3 < r[2]);
    const mat4 = (x, y, z, ry) => new THREE.Matrix4().compose(V3(x, y, z), new THREE.Quaternion().setFromAxisAngle(V3(0, 1, 0), ry), V3(1, 1, 1));
    const teinte = (k) => new THREE.Color(hr() < 0.15 ? TEINTES.accent[k % 4] : TEINTES.blanc[Math.floor(hr() * 4)]);
    for (let k = 0; k < n; k++) {
      // mêmes tirages que modulesSimples
      rnd(); rnd(); const q4 = Math.round(rnd() * 4), lv = 1 + Math.floor(rnd() * 3), orange = rnd() < 0.4, mat = rnd() < 0.5;
      let pose = null;
      for (let essai = 0; essai < 40 && !pose; essai++) {
        const a = hr() * 6.283, d = 8 + hr() * 62, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
        const ry = (q4 + Math.floor(hr() * 2)) * Math.PI / 2 + A0, axe = Math.round((ry - A0) / (Math.PI / 2)) % 2;   // 0 : le module du bas suit u
        const sas = hr() < 0.6, [u, v] = toGrid(x, z);
        const du = axe ? (lv > 1 ? 7.5 : 2.7) : 7.5, dv = axe ? 7.5 : (lv > 1 ? 7.5 : 2.7);
        // sas : prolonge le module du bas de 6,5 m vers son +X local
        const sx = Math.cos(ry), sz = -Math.sin(ry), [su, sv] = [sx * ca - sz * sa, sx * sa + sz * ca];
        const r = [u - du + Math.min(0, su * 6.5 * (sas ? 1 : 0)), u + du + Math.max(0, su * 6.5 * (sas ? 1 : 0)), v - dv + Math.min(0, sv * 6.5 * (sas ? 1 : 0)), v + dv + Math.max(0, sv * 6.5 * (sas ? 1 : 0))];
        if (libre(r)) pose = { x, z, ry, sas, r };
      }
      if (!pose) continue;
      pris.push(pose.r);
      const { x, z, ry } = pose, y = footY(x, z, 8);
      for (let l = 0; l < lv; l++) {
        const rr = ry + (l % 2) * Math.PI / 2, yb = y + 1.5 + l * 4.6, m = mat4(x, yb, z, rr);
        const variante = l === 0 && pose.sas ? 'hab_A' : hr() < 0.5 ? 'hab_A' : 'hab_B';
        const t = l === 0 && orange && hr() < 0.35 ? new THREE.Color(TEINTES.accent[0]) : teinte(k + l);
        kitPoses.push({ groupe: cx, piece: variante, matrice: m, teinte: t });
        kitPoses.push({ groupe: cx, piece: l === 0 ? 'hab_pieds' : 'hab_cales', matrice: m, teinte: t });
        if (l === 0 && pose.sas) {
          kitPoses.push({ groupe: cx, piece: 'hab_sas', matrice: m, teinte: t });
          const lp = V3(9.95, 2.55, 0).applyMatrix4(m); lampPts.push([lp.x, lp.y, lp.z, 0.6]);
          const e = V3(13.6, 0, 0).applyMatrix4(m); capsule(x + Math.cos(rr) * 7, z - Math.sin(rr) * 7, e.x, e.z, 1.4);
          const pp = V3(14.4, 0, 0).applyMatrix4(m); people.push({ a: [pp.x, pp.z], b: [pp.x + Math.cos(rr + 0.5) * 25, pp.z - Math.sin(rr + 0.5) * 25], suit: true });
        }
        if (l === 0) capsule(x - Math.cos(rr) * 7, z + Math.sin(rr) * 7, x + Math.cos(rr) * 7, z - Math.sin(rr) * 7, 2.8);
        if (l === lv - 1) {
          kitPoses.push({ groupe: cx, piece: 'hab_sacs', matrice: m, teinte: new THREE.Color(0xd9c4a8) });
          if (mat) kitPoses.push({ groupe: cx, piece: 'hab_toit', matrice: m, teinte: t });
        }
      }
    }
    // caisses de fret et réservoirs entre les piles
    for (let k = 0; k < Math.round(n * 0.6); k++) {
      const piece = k % 3 === 2 ? 'reservoir' : 'caisses', a = hr() * 6.283, d = 10 + hr() * 60, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      const [u, v] = toGrid(x, z), e = piece === 'reservoir' ? 3.6 : 2.6, r = [u - e, u + e, v - e, v + e];
      if (!libre(r)) continue;
      pris.push(r); const ry = Math.floor(hr() * 4) * Math.PI / 2 + A0 + (hr() - 0.5) * 0.3;
      kitPoses.push({ groupe: cx, piece, matrice: mat4(x, footY(x, z, e * 0.6), z, ry), teinte: new THREE.Color(piece === 'caisses' ? TEINTES.accent[Math.floor(hr() * 4)] : TEINTES.blanc[0]) });
      circle(x, z, e * 0.8);
    }
    light(cx, cz, 120, 0.55); plan.disturb.push({ x: cx, z: cz, rx: 110, rz: 100 }); plan.pads.push({ x: cx, z: cz, r: 75 });
  };
  modules(150, 420, lowEnd ? 10 : 16); modules(700, 820, lowEnd ? 10 : 14); modules(-1300, 300, lowEnd ? 8 : 12);
  // antennes et mât de communication ; pièces Blender du lot Urbain (blender/colonie_urbain.py → modeles/colonie/urbain.glb)
  // si le kit les a, formes simples sinon. Aides de pose communes aux sections 1008 à 1011 : matrice (repère de la page :
  // (x, y, z) Blender → (x, z, −y)), groupe = maille de 300 m (bascule proche/lointain et mise hors champ par maille) ; au loin, une pièce n'a
  // plus qu'un matériau, la peinture teintée par instance : talus, coques et cours reçoivent donc leur teinte de régolithe
  section(1008);
  const UY = V3(0, 1, 0), UC = 300;
  const uMat = (x, y, z, ry, sx = 1, sy = 1, sz = 1) => new THREE.Matrix4().compose(V3(x, y, z), new THREE.Quaternion().setFromAxisAngle(UY, ry), V3(sx, sy, sz));
  // petites pièces (version proche légère) : mailles de 420 m (rayon ≤ 300 m), moins de maillages instanciés pour la même ville
  const UC_PIECE = { urb_event: 420, urb_radiateur: 420, urb_puits: 420, urb_couloir: 420, urb_rack_portique: 420, urb_rack_tubes: 420,
    urb_reverbere: 420, urb_conduite_support: 420, urb_conduite_tubes: 420, urb_parabole: 420 };
  const uPose = (piece, m, teinte = null) => { const p = V3(0, 0, 0).setFromMatrixPosition(m), L = UC_PIECE[piece] || UC;
    kitPoses.push({ groupe: 'urb' + L + ':' + Math.floor(p.x / L) + ',' + Math.floor(p.z / L), piece, matrice: m, teinte }); };
  const uLoc = (m, bx, by, bz) => V3(bx, bz, -by).applyMatrix4(m);           // point du repère Blender de la pièce → monde
  const uHalo = (m, bx, by, bz, s) => { const p = uLoc(m, bx, by, bz); lampPts.push([p.x, p.y, p.z, s]); };
  const uCouleur = (c) => new THREE.Color(c);
  const uTard = [];   // obstacles des pièces du kit absentes des formes simples : ajoutés après le tissu urbain (même trame)
  const dish = new THREE.SphereGeometry(1, 20, 6, 0, 6.283, 0, 0.75); own.geo.add(dish);
  const KA = kit?.a('urb_mat');
  for (const [x, z, s] of [[-1050, -450, 9], [-1000, -520, 6], [-1110, -520, 6], [-2350, 1450, 7], [-250, -330, 14]]) {
    const y = H(x, z), az = rnd() * 6;
    if (KA) uPose('urb_parabole', uMat(x, footY(x, z, s * 0.3), z, az, s / 10, s / 10, s / 10), uCouleur(0xe2ddd2));
    else { cyl(city, 'gris', x, y + s * 0.6, z, s * 0.12, s * 1.2, 8); city.add('blanc', dish, x, y + s * 1.25, z, az, -1.0, 0, s, s * 0.5, s);
      box(city, 'gris', x, y + 1, z, s * 0.6, 2, s * 0.6); }
    circle(x, z, s * 0.7);
  }
  { const x = -260, z = -180, y = H(x, z), Hm = 120;
    if (KA) { const m = uMat(x, footY(x, z, 6), z, 0); uPose('urb_mat', m, null); uHalo(m, 9.0, -4.9, 2.6, 0.4); uTard.push({ ax: x + 9, az: z + 3, bx: x + 9, bz: z + 3, r: 3 }); }
    else { for (let i = 0; i < 3; i++) { const a = i * 2.094; strut(city, 'gris', V3(x + Math.cos(a) * 6, y, z + Math.sin(a) * 6), V3(x + Math.cos(a) * 1.2, y + Hm, z + Math.sin(a) * 1.2), 0.45); }
      for (let k = 1; k <= 4; k++) city.add('rouge', G.lamp, x, y + Hm * k / 4 + 1, z, 0, 0, 0, 0.9, 0.9, 0.9); }
    circle(x, z, 8); }
  // tissu urbain : blocs d'habitat, hangars, réservoirs, racks de tuyaux, entre les routes et les grands ouvrages
  // (pièces Blender si le kit les a : les tirages de rnd() restent ceux des formes simples, les variantes et les teintes ont
  // leur propre hasard ; obstacles, lumières au sol et halos suivent ce qui est posé)
  section(1009);
  {
    const okSpot = (x, z, r) => {
      for (const rd of ROADS) if (roadDist(x, z, rd.pts) < rd.w / 2 + r + 3) return false;
      for (const o of plan.obst) { const dx = o.bx - o.ax, dz = o.bz - o.az, l2 = dx * dx + dz * dz; let t = l2 ? ((x - o.ax) * dx + (z - o.az) * dz) / l2 : 0; t = Math.max(0, Math.min(1, t));
        if (Math.hypot(x - o.ax - dx * t, z - o.az - dz * t) < o.r + r + (o.blk ? 0.5 : 4)) return false; }
      return true;
    };
    const zones = [[-500, 420, 760, 5], [0, 0, 360, 2], [520, 700, 360, 2], [1880, -1450, 220, 0.6]];
    // îlots alignés sur une trame (orientée comme la route de l'astroport), comme une ville planifiée
    const cells = [], TH = 0.69, ct = Math.cos(TH), stt = Math.sin(TH), SP = 34;
    zones.forEach(([zx, zz, zr, w], zi) => { const n = Math.ceil(zr / SP);
      for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) { const u = i * SP, v = j * SP * 1.35; if (u * u + v * v > zr * zr) continue;
        if ((i % 4 === 0) || (j % 3 === 0 && rnd() < 0.7)) continue;                    // rues
        cells.push([zx + u * ct - v * stt, zz + u * stt + v * ct, zi]); }
      // rues de la trame, tracées au sol (chaussée compactée)
      if (zi < 3) { for (let i = -n; i <= n; i += 4) { const u = i * SP, h = Math.sqrt(Math.max(0, zr * zr - u * u)); if (h < 40) continue;
          plan.tracks.push({ pts: [[zx + u * ct + h * stt, zz + u * stt - h * ct], [zx + u * ct - h * stt, zz + u * stt + h * ct]], w: 9, a: 0.85 }); }
        for (let j = -n; j <= n; j += 3) { const v = j * SP * 1.35, h = Math.sqrt(Math.max(0, zr * zr - v * v)); if (h < 40) continue;
          plan.tracks.push({ pts: [[zx - h * ct - v * stt, zz - h * stt + v * ct], [zx + h * ct - v * stt, zz + h * stt + v * ct]], w: 6, a: 0.6 }); } } });
    for (let i = cells.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [cells[i], cells[j]] = [cells[j], cells[i]]; }
    const N = lowEnd ? 360 : 820; let placed = 0;
    // kit Blender : variantes et teintes tirées à part (hu), sans toucher à la suite de rnd()
    const KU = kit?.a('urb_talus'), hu = mulberry32(19091);
    const T_TOLE = [0xd9d4c8, 0xcfccc4, 0xc2c4c4, 0xc9b48a, 0xa9b2b8, 0xd8d0be], T_SAS = [0xe2ddd2, 0xd8d2c6, 0xcdc8bc, 0xc0642a];
    const teinte = (l) => uCouleur(l[Math.floor(hu() * l.length)]);
    const T_REGO = uCouleur(0xc4855e), T_FRIT = [0xd49870, 0xcc9068, 0xc28a64], T_BETON = uCouleur(0xb4aa9a);
    // sas d'entrée (habitats enterrés, coques) : hublots et lampe de porte en halos
    const sasKit = (ex, ez, ry) => { const m = uMat(ex, H(ex, ez), ez, ry); uPose('urb_sas', m, hu() < 0.12 ? uCouleur(T_SAS[3]) : teinte(T_SAS.slice(0, 3)));
      uHalo(m, 2.62, -1.9, 2.2, 0.25); uHalo(m, -2.62, -1.9, 2.2, 0.25); uHalo(m, 0, -3.3, 2.8, 0.35); };
    // habitat enterré : talus (mis à l'échelle de la parcelle), sas, équipements du plateau. Mêmes tirages que mound()
    const talusKit = (x, z, w, dd, h, ry) => {
      const y = footY(x, z, Math.max(w, dd) / 2) - 0.6;
      uPose('urb_talus', uMat(x, y, z, ry, w / 26, h / 6.5, dd / 26), T_REGO);
      sasKit(x + Math.sin(ry) * (dd / 2 - 1), z + Math.cos(ry) * (dd / 2 - 1), ry);
      const c = Math.cos(ry), s = Math.sin(ry), top = y + h;
      for (let k = 0; k < 1 + Math.floor(rnd() * 3); k++) { const o = (rnd() - 0.5) * w * 0.42; uPose('urb_event', uMat(x + c * o, top, z - s * o, ry + hu() * 6.283), uCouleur(0x9c9890)); }
      if (rnd() < 0.4) uPose('urb_radiateur', uMat(x - c * w * 0.13, top, z + s * w * 0.13, ry), uCouleur(0xd0ccc2));
      if (rnd() < 0.5) uPose('urb_puits', uMat(x + c * w * 0.15, top, z - s * w * 0.15, ry), T_BETON);
    };
    // ateliers et hangars : variante d'après la longueur tirée ; portes (Blender : x, hauteur) pour les halos
    const HANGARS = { urb_atelier_A: [20, 12, [[-3, 5.5]]], urb_atelier_B: [30, 16, [[-5.5, 5.5], [5.5, 5.5]]], urb_hangar_C: [38, 20, [[-12, 7.5], [0, 7.5], [12, 7.5]]], urb_hangar_D: [16, 14, [[0, 5.5]]] };
    for (const [cx, cz, zi] of cells) {
      if (placed >= N) break;
      const x = cx + (rnd() - 0.5) * 4, z = cz + (rnd() - 0.5) * 4;
      const k = rnd(), ry = -TH;
      const blkObst = (w, dd) => { const lx = w >= dd ? Math.cos(ry) * (w - dd) / 2 : Math.sin(ry) * (dd - w) / 2, lz = w >= dd ? -Math.sin(ry) * (w - dd) / 2 : Math.cos(ry) * (dd - w) / 2;
        plan.obst.push({ ax: x - lx, az: z - lz, bx: x + lx, bz: z + lz, r: Math.min(w, dd) * 0.5, blk: 1 }); };
      if (k < 0.34) { // habitat enterré sous talus de régolithe, relié à la rue par un sas
        const w = 22 + rnd() * 8, dd = 18 + rnd() * 18, h = 5 + rnd() * 3; if (!okSpot(x, z, Math.max(w, dd) / 2)) continue;
        if (KU) talusKit(x, z, w, dd, h, ry); else mound(city, x, z, w, dd, h, ry);
        blkObst(w, dd); if (rnd() < 0.6) light(x, z, 26, 0.4);
        // couloir couvert vers la parcelle voisine
        if (rnd() < 0.35) { const L = 16, cx2 = x + Math.cos(ry) * (w / 2 + L / 2), cz2 = z - Math.sin(ry) * (w / 2 + L / 2), g = H(cx2, cz2);
          if (KU) { uPose('urb_couloir', uMat(cx2, footY(cx2, cz2, 3), cz2, ry), T_REGO); uTard.push({ ax: cx2 - Math.cos(ry) * L / 2, az: cz2 + Math.sin(ry) * L / 2, bx: cx2 + Math.cos(ry) * L / 2, bz: cz2 - Math.sin(ry) * L / 2, r: 3 }); }
          else { const v = new THREE.CylinderGeometry(2.4, 2.4, L, 12, 1, false, 0, Math.PI); v.rotateZ(Math.PI / 2); city.add('regolithe', v, cx2, g, cz2, ry); v.dispose(); } }
      } else if (k < 0.50) { // coque de régolithe fritté imprimée sur place
        const r = 7 + rnd() * 5; if (!okSpot(x, z, r + 3)) continue; const y = footY(x, z, r) - 0.3;
        if (KU) {
          const sy = 0.82 + rnd() * 0.3, R0 = 9.5, f = r / R0, m = uMat(x, y, z, ry, f, sy * f, f);
          uPose('urb_coque', m, teinte(T_FRIT));
          for (let j = 0; j < 3; j++) { const al = 1.2 + j * 1.3, zz = R0 * 0.3, rr = Math.sqrt(R0 * R0 - zz * zz) + 0.25; uHalo(m, Math.sin(al) * rr, -Math.cos(al) * rr, zz, 0.25); }
          sasKit(x + Math.sin(ry) * (r + 0.5), z + Math.cos(ry) * (r + 0.5), ry);
        } else {
          const sh = new THREE.SphereGeometry(r, 28, 12, 0, 6.283, 0, Math.PI / 2); city.add('fritte', sh, x, y, z, 0, 0, 0, 1, 0.82 + rnd() * 0.3, 1); sh.dispose();
          const ex = x + Math.sin(ry) * (r + 1.5), ez = z + Math.cos(ry) * (r + 1.5); facade(city, ex, H(ex, ez), ez, 4, 3.2, 4, ry, 'blanc', 'blanc');
          box(city, 'bandes', ex + Math.sin(ry) * 2.05, H(ex, ez) + 1.4, ez + Math.cos(ry) * 2.05, 2, 2.6, 0.12, ry); box(city, 'lampe', ex + Math.sin(ry) * 2.1, H(ex, ez) + 3.1, ez + Math.cos(ry) * 2.1, 1.2, 0.2, 0.2, ry);
          for (let j = 0; j < 3; j++) { const a = ry + 1.2 + j * 1.3; porthole(x + Math.sin(a) * r * 0.96, y + r * 0.3, z + Math.cos(a) * r * 0.96, a); }
          cyl(city, 'gris', x, y + r * 0.85 + 1, z, 0.4, 2.4, 8);
        }
        circle(x, z, r + 1);
      } else if (k < 0.58) { // cour encaissée : jardin sous verrière au fond d'une enceinte de talus
        const s = 22 + rnd() * 8; if (!okSpot(x, z, s / 2 + 2)) continue; const y = footY(x, z, s / 2);
        if (KU) { const m = uMat(x, y, z, ry, s / 26, 1, s / 26); uPose('urb_cour', m, T_BETON); uHalo(m, -3.0, -8.2, 3.5, 0.3); uHalo(m, 3.0, 8.2, 3.5, 0.3); }
        else { for (let e = 0; e < 4; e++) { const a = ry + e * Math.PI / 2, mx = x + Math.sin(a) * (s / 2 - 2), mz = z + Math.cos(a) * (s / 2 - 2);
            city.add('regolithe', frustum, mx, y + 2.6, mz, a, 0, 0, s / 1.414, 5.6, 5 / 1.414); }
          box(city, 'cultures', x, y + 0.4, z, s - 9, 0.8, s - 9, ry); box(city, 'dalles', x, y + 0.2, z, s - 8, 0.4, s - 8, ry);
          box(city, 'verre', x, y + 5.4, z, s - 8, 0.2, s - 8, ry); }
        light(x, z, s * 0.9, 0.6); circle(x, z, s / 2);
      } else if (k < 0.62) { // plateforme technique : radiateurs, mât, armoire
        if (!okSpot(x, z, 10)) continue; const y = H(x, z);
        if (KU) { const m = uMat(x, y, z, ry); uPose('urb_plateforme', m, uCouleur(0xd6d1c6)); uHalo(m, 1.6, -5.7, 2.8, 0.3); }
        else { box(city, 'beton', x, y + 0.4, z, 18, 0.8, 12, ry); for (let j = -1; j <= 1; j++) box(city, 'radiateur', x + Math.cos(ry) * j * 5, y + 3.5, z - Math.sin(ry) * j * 5, 0.3, 5, 8, ry);
          box(city, 'gris', x + Math.sin(ry) * 4.5, y + 1.6, z + Math.cos(ry) * 4.5, 4, 2.4, 2, ry); cyl(city, 'gris', x - Math.sin(ry) * 4, y + 7, z - Math.cos(ry) * 4, 0.2, 14, 8);
          city.add('rouge', G.lamp, x - Math.sin(ry) * 4, y + 14.2, z - Math.cos(ry) * 4, 0, 0, 0, 0.35, 0.35, 0.35); }
        circle(x, z, 9);
      } else if (k < 0.86) { // atelier, entrepôt ou garage d'engins, sans fenêtres
        const w = 18 + rnd() * 22, dd = 12 + rnd() * 8, h = 7 + rnd() * 6; if (!okSpot(x, z, w / 2)) continue;
        const y = footY(x, z, w / 2) - 0.5, mur = rnd() < 0.5 ? 'tole' : 'panneaux';
        if (KU) {
          // la plus grande variante qui tient dans la parcelle tirée (l'obstacle reste celui de la parcelle)
          const v = w >= 36.5 && dd >= 18.5 ? 'urb_hangar_C' : w >= 28.5 && dd >= 14.5 ? 'urb_atelier_B' : w >= 21.5 && hu() < 0.6 ? 'urb_atelier_A' : 'urb_hangar_D';
          const [, D, portes] = HANGARS[v], m = uMat(x, H(x, z) - 0.15, z, ry);
          uPose(v, m, teinte(mur === 'tole' ? T_TOLE.slice(2) : T_TOLE.slice(0, 3)));
          for (const [px, ph] of portes) uHalo(m, px, -D / 2 - 0.5, ph + 1.25, 0.5);
          light(x + Math.sin(ry) * (dd / 2 + 8), z + Math.cos(ry) * (dd / 2 + 8), 22, 0.7); blkObst(w, dd);
        } else {
          facade(city, x, y, z, w, h, dd, ry, 'regolithe', mur);
          const nd = Math.max(1, Math.floor(w / 12)); for (let j = 0; j < nd; j++) { const o = (j - (nd - 1) / 2) * 11, px = x + Math.cos(ry) * o + Math.sin(ry) * (dd / 2 + 0.1), pz = z - Math.sin(ry) * o + Math.cos(ry) * (dd / 2 + 0.1);
            box(city, 'bandes', px, y + 3, pz, 7, 5.5, 0.2, ry); box(city, 'lampe', px + Math.sin(ry) * 0.3, y + 6.3, pz + Math.cos(ry) * 0.3, 3, 0.3, 0.4, ry); }
          light(x + Math.sin(ry) * (dd / 2 + 8), z + Math.cos(ry) * (dd / 2 + 8), 22, 0.7); blkObst(w, dd);
        }
      } else if (k < 0.94) { // réservoirs
        const n = 1 + Math.floor(rnd() * 3), r = 3 + rnd() * 3; if (!okSpot(x, z, r * n)) continue;
        for (let j = 0; j < n; j++) { const px = x + Math.cos(ry) * j * (r * 2.3), pz = z - Math.sin(ry) * j * (r * 2.3), y = H(px, pz), h = 6 + rnd() * 6;
          if (KU) uPose('urb_cuve', uMat(px, y, pz, ry + j * 2.1 + 0.6, r / 4.5, h / 9, r / 4.5), uCouleur(j % 2 ? 0xdcd7cc : 0xa8a49c));
          else { cyl(city, j % 2 ? 'blanc' : 'gris', px, y + h / 2, pz, r, h, 16); city.add('blanc', G.sph, px, y + h, pz, 0, 0, 0, r, r * 0.4, r); } }
        circle(x + Math.cos(ry) * (n - 1) * r * 1.15, z - Math.sin(ry) * (n - 1) * r * 1.15, r * n * 1.2);
      } else { // rack de tuyauteries et de câbles
        const L = 30 + rnd() * 40; if (!okSpot(x, z, L / 2)) continue; const y = H(x, z);
        if (KU) { const Y = y + 4.85;   // dessus des traverses ; les poteaux descendent jusqu'au sol de chaque portique
          for (let j = -L / 2; j <= L / 2; j += 8) { const px = x + Math.cos(ry) * j, pz = z - Math.sin(ry) * j, g = H(px, pz);
            uPose('urb_rack_portique', uMat(px, Y, pz, ry, 1, Math.max(0.4, (Y - g) / 4.85), 1), null); uPose('urb_rack_tubes', uMat(px, Y, pz, ry), uCouleur(0xe2ddd2)); } }
        else { for (let j = -L / 2; j <= L / 2; j += 8) { const px = x + Math.cos(ry) * j, pz = z - Math.sin(ry) * j; box(city, 'gris', px, H(px, pz) + 2.5, pz, 0.4, 5, 3, ry); }
          for (const o of [-0.8, 0, 0.8]) city.add(o ? 'blanc' : 'orange', G.cyl8, x - Math.sin(ry) * o, y + 5.2, z - Math.cos(ry) * o, ry, 0, Math.PI / 2, 0.35, L, 0.35); }
        capsule(x - Math.cos(ry) * L / 2, z + Math.sin(ry) * L / 2, x + Math.cos(ry) * L / 2, z - Math.sin(ry) * L / 2, 2);
      }
      placed++;
    }
    plan.obst.push(...uTard);
  }
  // réverbères des rues de la trame, piétons sur les trottoirs
  section(1010);
  { const TH = 0.69, ct = Math.cos(TH), stt = Math.sin(TH), SP = 34, KR = kit?.a('urb_reverbere'), aR = Math.atan2(-ct, -stt);   // bras vers l'axe de la rue
    for (const [zx, zz, zr] of [[-500, 420, 760], [520, 700, 340]]) { const n = Math.ceil(zr / SP);
      for (let i = -n; i <= n; i += 4) for (let j = -n; j <= n; j += 2) { const u = i * SP + 4, v = j * SP * 1.35; if (u * u + v * v > zr * zr) continue;
        const x = zx + u * ct - v * stt, z = zz + u * stt + v * ct;
        if (plan.obst.some(o => { const dx = o.bx - o.ax, dz = o.bz - o.az, l2 = dx * dx + dz * dz; let t = l2 ? ((x - o.ax) * dx + (z - o.az) * dz) / l2 : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(x - o.ax - dx * t, z - o.az - dz * t) < o.r + 1.5; })) continue;
        const y = H(x, z);
        if (KR) { const m = uMat(x, y, z, aR); uPose('urb_reverbere', m, uCouleur(0x8e8c86)); uHalo(m, 0, -1.4, 7.05, 1); }
        else { cyl(city, 'gris', x, y + 3.5, z, 0.14, 7, 8); box(city, 'lampe', x, y + 7.1, z, 0.9, 0.25, 0.5, -TH); lampPts.push([x, y + 7, z, 1]); }
        light(x, z, 16, 0.55);
        if (rnd() < 0.35) { const L = 20 + rnd() * 40, dir = rnd() < 0.5 ? [ct, stt] : [-stt, ct]; people.push({ a: [x + 3, z + 3], b: [x + 3 + dir[0] * L, z + 3 + dir[1] * L], suit: true }); } } } }
  // conduites entre la centrale et la ville (sur supports bas) ; kit : supports tous les 12 m, tubes cisaillés d'un support
  // au suivant (ils suivent le terrain, les supports restent d'aplomb)
  section(1011);
  { const pts = [[-1180, -760], [-900, -560], [-700, -330], [-520, -60]], KC = kit?.a('urb_conduite_tubes');
    for (let i = 0; i < pts.length - 1; i++) { const [ax, az] = pts[i], [bx, bz] = pts[i + 1], L = Math.hypot(bx - ax, bz - az), n = Math.round(L / 12), a = Math.atan2(bx - ax, bz - az);
      if (KC) { const dx = (bx - ax) / L, dz = (bz - az) / L, ry = Math.atan2(-dz, dx);
        for (let k = i ? 1 : 0; k <= n; k++) { const x = ax + (bx - ax) * k / n, z = az + (bz - az) * k / n; uPose('urb_conduite_support', uMat(x, H(x, z), z, ry), null); }
        for (let k = 0; k < n; k++) { const x0 = ax + (bx - ax) * k / n, z0 = az + (bz - az) * k / n, x1 = ax + (bx - ax) * (k + 1) / n, z1 = az + (bz - az) * (k + 1) / n, y0 = H(x0, z0), y1 = H(x1, z1);
          const m = new THREE.Matrix4().set((x1 - x0) / 12, 0, -dz, x0, (y1 - y0) / 12, 1, 0, y0, (z1 - z0) / 12, 0, dx, z0, 0, 0, 0, 1);
          uPose('urb_conduite_tubes', m, uCouleur(0xe2ddd2)); } }
      else {
        for (let k = 0; k <= n; k++) { const x = ax + (bx - ax) * k / n, z = az + (bz - az) * k / n, y = H(x, z); box(city, 'gris', x, y + 1.2, z, 3.2, 0.4, 0.6, a); box(city, 'gris', x, y + 0.6, z, 0.4, 1.2, 0.4, a); }
        for (const o of [-0.8, 0.8]) { const ox = Math.cos(a) * o, oz = -Math.sin(a) * o;
          for (let k = 0; k < n; k++) { const x0 = ax + (bx - ax) * k / n + ox, z0 = az + (bz - az) * k / n + oz, x1 = ax + (bx - ax) * (k + 1) / n + ox, z1 = az + (bz - az) * (k + 1) / n + oz;
            strut(city, o < 0 ? 'blanc' : 'orange', V3(x0, H(x0, z0) + 1.9, z0), V3(x1, H(x1, z1) + 1.9, z1), 0.45); } } }
      capsule(ax, az, bx, bz, 2.5); } }
  plan.disturb.push({ x: -500, z: 420, rx: 820, rz: 700 });
  root.add(city.build('ville', tiles));
  // ---------------------------------------------------------------- signalétique (atlas de textes)
  section(1012);
  { const pos = [], nor = [], uv = [], idx = [];
    const sign = (row, x, y, z, w, ry) => { const h = w / 8 * 1.0, c = Math.cos(ry), s = Math.sin(ry), base = pos.length / 3, v0 = 1 - (row + 1) / 8, v1 = 1 - row / 8;
      for (const [u, v, tu, tv] of [[-0.5, 0, 0, v0], [0.5, 0, 1, v0], [0.5, 1, 1, v1], [-0.5, 1, 0, v1]]) { pos.push(x + c * u * w, y + v * h, z - s * u * w); nor.push(s, 0, c); uv.push(tu, tv); }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3); };
    const D = ANCH.deck;
    sign(0, 0, D - 18, ANCH.plat * 0.93 + 0.5, 70, 0);                                   // PORT-ANCRE, flanc sud de la plateforme
    sign(0, -ANCH.plat * 0.66 - 0.5, D - 18, ANCH.plat * 0.66 + 0.5, 54, -Math.PI / 4);
    sign(1, PAX_BAY.x, D + 22, PAX_BAY.z + 76, 60, 0);
    sign(2, BAYS[0].x + 0.5, D + 150, BAYS[0].z - 60, 22, Math.PI);
    sign(3, BAYS[1].x + 60, D + 150, BAYS[1].z + 0.5, 22, Math.PI / 2);
    const fx = domes[0][0], fz = domes[0][1], fR = domes[0][2]; sign(4, fx, H(fx, fz + fR + 4) + 4.6, fz + fR + 3.8, 18, 0);
    sign(5, -150 + 0.5, H(-150, 1010 - 50) + 9, 1010 - 56, 30, Math.PI);
    sign(7, SITE.power.x + 120, H(SITE.power.x + 120, SITE.power.z - 3) + 23, SITE.power.z - 2.8, 34, 0);
    domes.forEach(([x, z, R], i) => { const a = 0.4 + i; sign(6, x + Math.cos(a) * (R + 14.5), H(x, z) + 6.8, z + Math.sin(a) * (R + 14.5), 9, Math.PI / 2 - a); });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    own.geo.add(g); const m = new THREE.Mesh(g, M.signes); m.name = 'signalétique'; m.material.side = THREE.DoubleSide; root.add(m); }
  // ---------------------------------------------------------------- silhouettes en combinaison
  section(1013);
  { const D = ANCH.deck;
    for (let k = 0; k < 18; k++) { const a = rnd() * 6.283, d = 60 + rnd() * 80, b2 = a + (rnd() - 0.5) * 2; people.push({ a: [Math.cos(a) * d, Math.sin(a) * d], b: [Math.cos(a) * d + Math.cos(b2) * 25, Math.sin(a) * d + Math.sin(b2) * 25], y: D + 1, suit: true }); }
    for (let k = 0; k < 14; k++) { const x = PAX_BAY.x + (rnd() - 0.5) * 50, z = PAX_BAY.z + (rnd() - 0.5) * 40; people.push({ a: [x, z], b: [x + (rnd() - 0.5) * 30, z + (rnd() - 0.5) * 30], y: D + 0.8, suit: true }); }
    const max = lowEnd ? 90 : 260; if (people.length > max) people.length = max;
    const bb = new Batch(THREE, M, own);
    bb.add('combi', G.box, -0.14, 0.45, 0, 0, 0, 0, 0.2, 0.9, 0.24); bb.add('combi', G.box, 0.14, 0.45, 0, 0, 0, 0, 0.2, 0.9, 0.24);
    bb.add('combi', G.box, 0, 1.25, 0, 0, 0, 0, 0.56, 0.72, 0.34); bb.add('combi', G.box, -0.36, 1.2, 0, 0, 0, 0.12, 0.14, 0.65, 0.16); bb.add('combi', G.box, 0.36, 1.2, 0, 0, 0, -0.12, 0.14, 0.65, 0.16);
    bb.add('combi', G.sph, 0, 1.75, 0, 0, 0, 0, 0.19, 0.2, 0.19); bb.add('visiere', G.box, 0, 1.76, -0.14, 0, 0, 0, 0.26, 0.12, 0.1);
    bb.add('orange', G.box, 0, 1.3, 0.24, 0, 0, 0, 0.42, 0.55, 0.16);
    const proto = bb.build('piéton', tiles), fig = [];
    for (const ch of proto.children) { const im = new THREE.InstancedMesh(ch.geometry, ch.material, people.length); im.castShadow = ch.material !== M.visiere; im.frustumCulled = false; im.name = 'piétons:' + ch.material.userData.key; root.add(im); fig.push(im); }
    people.forEach(p => { p.L = Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]) || 1; p.v = 0.9 + rnd() * 0.7; p.ph = rnd() * 100; p.y0 = p.y; });
    const pm = new THREE.Matrix4(), pq = new THREE.Quaternion(), pp = V3(), ps = V3(1, 1, 1), yax = V3(0, 1, 0);
    anim.push((t) => {
      for (let i = 0; i < people.length; i++) { const p = people[i], s = (t * p.v + p.ph) % (2 * p.L), f = s < p.L ? s / p.L : 2 - s / p.L, back = s >= p.L;
        const x = p.a[0] + (p.b[0] - p.a[0]) * f, z = p.a[1] + (p.b[1] - p.a[1]) * f, y = (p.y0 ?? H(x, z)) + Math.abs(Math.sin(t * p.v * 3.4 + p.ph)) * 0.08;
        pq.setFromAxisAngle(yax, Math.atan2(p.b[0] - p.a[0], p.b[1] - p.a[1]) + (back ? 0 : Math.PI)); pp.set(x, y, z); pm.compose(pp, pq, ps); for (const im of fig) im.setMatrixAt(i, pm); }
      for (const im of fig) im.instanceMatrix.needsUpdate = true; }); }
  // arbres des dômes, nervures des serres : instanciés
  {
    const mm = new THREE.Matrix4();
    if (cityVeg.length) {   // formes simples des dômes (sans le kit Blender : ses arbres sont posés avec les dômes)
      const tg = new THREE.IcosahedronGeometry(1, 1); own.geo.add(tg);
      const trees = new THREE.InstancedMesh(tg, M.vegetal, cityVeg.length);
      cityVeg.forEach((v, i) => { mm.compose(V3(v[0], v[1] + v[3], v[2]), new THREE.Quaternion(), V3(v[3], v[3] * 1.3, v[3])); trees.setMatrixAt(i, mm); });
      trees.castShadow = true; trees.name = 'arbres'; trees.computeBoundingSphere(); root.add(trees);
    }
    if (ribs.length) {   // nervures des serres en formes simples (les arceaux du kit sont dans les pièces voute_serre)
      const rg = new THREE.TorusGeometry(8.1, 0.22, 4, 14, Math.PI); own.geo.add(rg);
      const rib = new THREE.InstancedMesh(rg, M.blanc, ribs.length); const e = new THREE.Euler();
      ribs.forEach((r, i) => { e.set(0, r[3] + Math.PI / 2, 0); mm.compose(V3(r[0], r[1], r[2]), new THREE.Quaternion().setFromEuler(e), V3(1, 1, 1)); rib.setMatrixAt(i, mm); });
      rib.castShadow = true; rib.name = 'nervures'; rib.computeBoundingSphere(); root.add(rib);
    }
  }

  // ================================================================ centrale à fusion (hélium-3) et radiateurs
  section(1014);
  if (kit?.a('ind_reacteur')) {
    // version Blender : enceinte et tore de confinement, hall de conversion (déplacé à +140 m, hors du tore), bâtiment de
    // commande, sphères, cheminée, mâts d'éclairage ; champs de radiateurs en modules de 20 m bout à bout
    const P = SITE.power, y = footY(P.x, P.z, 50), G = 'ind-centrale', mR = indM(V3(P.x, y, P.z), 0);
    const loc = (bx, by, bz, m) => V3(bx, bz, -by).applyMatrix4(m);
    indPose(G, 'ind_reacteur', mR, new THREE.Color(0xe6e1d6));
    for (let k = 0; k < 8; k++) { const a = 2 * Math.PI * k / 8 + 0.2, q = loc(Math.cos(a) * 47.3, Math.sin(a) * 47.3, 35.8, mR); lampPts.push([q.x, q.y, q.z, 1.0]); }
    const tx = P.x + 140, tz = P.z + 5, mT = indM(V3(tx, footY(tx, tz, 40), tz), 0.1);
    indPose(G, 'ind_turbines', mT, TEINTE_IND);
    for (const lx of [-59, -20, 20, 59]) for (const ly of [-17.3, 17.3]) { const q = loc(lx, ly, 20, mT); lampPts.push([q.x, q.y, q.z, 0.8]); }
    const ax = P.x - 90, az = P.z + 60, mA = indM(V3(ax, footY(ax, az, 30), az), 0.1);
    indPose(G, 'ind_annexe', mA, new THREE.Color(0xcfcac0));
    for (const [lx, ly] of [[-30.3, -15.3], [30.3, -15.3], [-30.3, 15.3], [30.3, 15.3], [0, -17.5]]) { const q = loc(lx, ly, lx ? 13 : 3.7, mA); lampPts.push([q.x, q.y, q.z, 0.7]); }
    for (let k = 0; k < 6; k++) { const px = P.x - 140 + (k % 3) * 22, pz = P.z - 80 + Math.floor(k / 3) * 22;
      indPose(G, 'ind_sphere', indM(V3(px, footY(px, pz, 10), pz), Math.PI / 2 + k * 0.3), new THREE.Color(0xe8e4da)); circle(px, pz, 10); }
    const cx = P.x + 60, cz = P.z + 70; indPose(G, 'ind_cheminee', indM(V3(cx, H(cx, cz), cz), 0), null); circle(cx, cz, 6);
    for (let k = 0; k < 10; k++) { const a = k / 10 * 6.283, px = P.x + Math.cos(a) * 200, pz = P.z + Math.sin(a) * 160, py = H(px, pz);
      indPose(G, 'ind_mat', indM(V3(px, py, pz), a), null); lampPts.push([px, py + 18.3, pz, 1.1]); circle(px, pz, 1); }
    // radiateurs : 6 rangées de 7 modules le long de x (z = +150 … +280), 4 rangées de 5 modules le long de z (x = +150 … +222)
    for (let r = 0; r < 6; r++) for (let c = 0; c < 7; c++) { const px = P.x - 60 + c * 20, pz = P.z + 150 + r * 26; indPose('ind-radiateurs-1', 'ind_radiateur', indM(V3(px, footY(px, pz, 10), pz), 0)); }
    for (let r = 0; r < 4; r++) for (let c = 0; c < 5; c++) { const px = P.x + 150 + r * 24, pz = P.z - 130 + c * 20; indPose('ind-radiateurs-2', 'ind_radiateur', indM(V3(px, footY(px, pz, 10), pz), Math.PI / 2)); }
    circle(P.x, P.z, 75); capsule(tx - 60, tz - 6, tx + 60, tz + 6, 20); capsule(ax - 30, az + 3, ax + 30, az - 3, 16);
    for (let r = 0; r < 6; r++) capsule(P.x - 70, P.z + 150 + r * 26, P.x + 70, P.z + 150 + r * 26, 2.2);
    for (let r = 0; r < 4; r++) capsule(P.x + 150 + r * 24, P.z - 140, P.x + 150 + r * 24, P.z - 40, 2.2);
    light(P.x, P.z, 300, 0.55); plan.pads.push({ x: P.x, z: P.z, w: 560, d: 420, a: -0.1 }); plan.disturb.push({ x: P.x, z: P.z, rx: 400, rz: 330 });
  } else {
    const b = new Batch(THREE, M, own), P = SITE.power, y = footY(P.x, P.z, 50);
    cyl(b, 'blanc', P.x, y + 18, P.z, 46, 36, 24); b.add('blanc', G.sph, P.x, y + 36, P.z, 0, 0, 0, 46, 16, 46);
    const tor = new THREE.TorusGeometry(64, 7, 12, 48); tor.rotateX(Math.PI / 2); b.add('sombre', tor, P.x, y + 12, P.z); tor.dispose();
    for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; box(b, 'gris', P.x + Math.cos(a) * 64, y + 6, P.z + Math.sin(a) * 64, 4, 12, 4); }
    facade(b, P.x + 120, y, P.z - 20, 120, 22, 34, 0.1, 'blanc', 'tole'); facade(b, P.x - 90, y, P.z + 60, 60, 14, 30, 0.1);
    for (let k = 0; k < 6; k++) { const px = P.x - 140 + (k % 3) * 22, pz = P.z - 80 + Math.floor(k / 3) * 22; b.add('blanc', G.sph, px, y + 10, pz, 0, 0, 0, 9, 9, 9); for (const s of [[-6, 0], [6, 0], [0, 6], [0, -6]]) cyl(b, 'gris', px + s[0], y + 3, pz + s[1], 0.5, 6, 8); }
    cyl(b, 'gris', P.x + 60, y + 35, P.z + 70, 4, 70, 16); b.add('rouge', G.lamp, P.x + 60, y + 71, P.z + 70, 0, 0, 0, 1, 1, 1);
    for (let k = 0; k < 10; k++) { const a = k / 10 * 6.283; const px = P.x + Math.cos(a) * 200, pz = P.z + Math.sin(a) * 160; cyl(b, 'gris', px, H(px, pz) + 9, pz, 0.4, 18, 8); box(b, 'lampe', px, H(px, pz) + 18, pz, 1.5, 0.5, 1.5); }
    root.add(b.build('centrale', tiles));
    // champ de radiateurs : ailettes verticales
    const fins = [], fm = new THREE.Matrix4();
    for (let r = 0; r < 6; r++) for (let c = 0; c < 14; c++) { const x = P.x - 60 + c * 9, z = P.z + 150 + r * 26; fins.push([x, H(x, z), z]); }
    for (let r = 0; r < 4; r++) for (let c = 0; c < 10; c++) { const x = P.x + 150 + r * 24, z = P.z - 120 + c * 9; fins.push([x, H(x, z), z, 1]); }
    const fin = new THREE.InstancedMesh(G.box, M.radiateur, fins.length);
    fins.forEach((f, i) => { fm.compose(V3(f[0], f[1] + 8, f[2]), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, f[3] ? 0 : Math.PI / 2, 0)), V3(0.5, 14, 20)); fin.setMatrixAt(i, fm); });
    fin.castShadow = fin.receiveShadow = true; fin.name = 'radiateurs'; fin.computeBoundingSphere(); root.add(fin);
    circle(P.x, P.z, 75); circle(P.x + 120, P.z - 20, 60); capsule(P.x - 60, P.z + 150, P.x + 60, P.z + 280, 15); capsule(P.x + 150, P.z - 120, P.x + 225, P.z - 40, 15);
    light(P.x, P.z, 300, 0.55); plan.pads.push({ x: P.x, z: P.z, w: 560, d: 420, a: -0.1 }); plan.disturb.push({ x: P.x, z: P.z, rx: 400, rz: 330 });
  }

  // ================================================================ mine : engins dans la fosse
  // pièces Blender du lot « Engins » (blender/colonie_engins.py → modeles/colonie/engins.glb) si le kit les a : pelles
  // électriques à câbles, foreuses de tir, un tombereau en chargement à côté de chaque pelle ; boîtes sinon.
  // Repère des pièces : +X Blender vers l'avant (flèche de la pelle) ; les roues sont des pièces à part (elles tournent
  // sur les véhicules de la section 1020) : ROUES_ENGINS reprend les positions de ROUES dans colonie_engins.py.
  section(1015);
  const ROUES_ENGINS = {
    engin_tombereau: { roue: 'engin_roue_tombereau', r: 1.75, pos: [[3.7, 3.05], [-2.4, 2.0], [-2.4, 3.0]] },
    engin_rover: { roue: 'engin_roue_rover', r: 0.75, pos: [[2.5, 1.7], [0, 1.7], [-2.5, 1.7]] },
    engin_porteur: { roue: 'engin_roue_rover', r: 0.75, pos: [[6.4, 1.3], [3.4, 1.3], [2.0, 1.3], [-5.0, 1.3], [-6.4, 1.3]] },
  };
  // roues d'un engin : [{ t (position dans le repère de l'engin, page), mir (roue retournée du côté droit) }]
  const rouesEngin = (nom) => ROUES_ENGINS[nom].pos.flatMap(([x, y]) => [1, -1].map(s => ({
    t: new THREE.Matrix4().makeTranslation(x, ROUES_ENGINS[nom].r, -s * y), mir: new THREE.Matrix4().makeRotationY(s < 0 ? Math.PI : 0) })));
  const ENGINS = { pelle: 0xc89a3e, foreuse: 0xc0642a, tombereau: [0xcf9f3a, 0xc89a3e, 0xd2a64a, 0xbf8f34], rover: [0xe4dfd4, 0xdcd6ca, 0xd2ccbf], porteur: [0xb6bec2, 0xd2ccbf, 0x9aa4aa] };
  {
    const b = new Batch(THREE, M, own), P = SITE.pit;
    const benchPos = (k, a, f = 0.3) => { const d = P.R - (k + f) * P.bench / P.k; return [P.x + Math.cos(a) * d, P.z + Math.sin(a) * d, d]; };
    const PELLES = [[2, 0.4], [5, 2.2], [8, 4.0], [3, 5.3], [10, 1.2]], FOREUSES = [[1, 3.1], [4, 0.9], [6, 5.8], [9, 2.9]];
    if (kit?.a('engin_pelle')) {
      // la banquette fait 23 m de large (f de 0 au pied du front de taille à 0,62 à la crête) : pelle à f = 0,2, flèche vers
      // le front, tombereau en chargement à son côté ; la piste des tombereaux de la fosse passe à f = 0,56 (section 1020)
      const mat4 = (x, y, z, ry) => new THREE.Matrix4().compose(V3(x, y, z), new THREE.Quaternion().setFromAxisAngle(V3(0, 1, 0), ry), V3(1, 1, 1));
      const local = (m, x, y, z) => V3(x, z, -y).applyMatrix4(m);              // point du repère Blender de la pièce → page
      const halo = (m, x, y, z, s) => { const p = local(m, x, y, z); lampPts.push([p.x, p.y, p.z, s]); };
      const hr = mulberry32(10150);
      PELLES.forEach(([k, a], i) => {
        const [x, z] = benchPos(k, a, 0.2), ry = -a, m = mat4(x, footY(x, z, 7), z, ry), g = 'pelle' + i;
        kitPoses.push({ groupe: g, piece: 'engin_pelle', matrice: m, teinte: new THREE.Color(ENGINS.pelle) });
        for (const [lx, ly, lz] of [[4.9, 2.6, 8.4], [4.9, 4.0, 8.4], [2.4, -3.6, 9.6], [2.4, -1.6, 9.6], [-6.6, 4.0, 9.6], [-6.6, -4.0, 9.6]]) halo(m, lx, ly, lz, 0.7);
        halo(m, 10.6, -0.95, 13.6, 0.8);
        const a0 = local(m, -8, 0, 0), a1 = local(m, 13, 0, 0); capsule(a0.x, a0.z, a1.x, a1.z, 7);
        light(x, z, 60, 0.7);
        // tombereau en chargement, garé le long du front à gauche de la pelle (côté +Y) : il ne prend que ±3,8 m de la
        // banquette, la moitié côté crête reste libre pour la piste des tombereaux (section 1020) ; plein une fois sur deux
        const tp = local(m, 0, 17, 0), mt = mat4(tp.x, footY(tp.x, tp.z, 5), tp.z, ry + Math.PI / 2 + (hr() - 0.5) * 0.1), ct = new THREE.Color(ENGINS.tombereau[i % 4]);
        kitPoses.push({ groupe: g, piece: 'engin_tombereau', matrice: mt, teinte: ct });
        if (i % 2 === 0) kitPoses.push({ groupe: g, piece: 'engin_charge', matrice: mt, teinte: null });
        for (const w of rouesEngin('engin_tombereau')) kitPoses.push({ groupe: g, piece: 'engin_roue_tombereau', matrice: mt.clone().multiply(w.t).multiply(w.mir), teinte: ct });
        for (const [lx, ly] of [[6.5, -2.6], [6.5, 2.6]]) halo(mt, lx, ly, 4.05, 0.45);
        const t0 = local(mt, -6.6, 0, 0), t1 = local(mt, 6.6, 0, 0); capsule(t0.x, t0.z, t1.x, t1.z, 4);
      });
      FOREUSES.forEach(([k, a], i) => {
        const [x, z] = benchPos(k, a, 0.25), ry = -a - Math.PI / 2 + (i % 2) * Math.PI, m = mat4(x, footY(x, z, 5), z, ry);
        kitPoses.push({ groupe: 'foreuse' + i, piece: 'engin_foreuse', matrice: m, teinte: new THREE.Color(ENGINS.foreuse) });
        halo(m, 3.3, 0, 9, 0.6); halo(m, 3.3, 0, 17, 0.6); halo(m, 2.7, 1.5, 4.3, 0.4);
        const a0 = local(m, -5, 0, 0), a1 = local(m, 5, 0, 0); capsule(a0.x, a0.z, a1.x, a1.z, 3);
        light(x, z, 40, 0.6);
      });
    }
    else {
    for (const [k, a] of PELLES) {
      const [x, z] = benchPos(k, a), y = H(x, z), ry = -a;
      box(b, 'jaune', x, y + 5, z, 10, 6, 13, ry); box(b, 'sombre', x, y + 1.3, z, 12, 2.6, 15, ry);
      const bx = x + Math.cos(a) * 14, bz = z + Math.sin(a) * 14; strut(b, 'jaune', V3(x, y + 7, z), V3(bx, y + 22, bz), 1.1); strut(b, 'sombre', V3(bx, y + 22, bz), V3(bx + Math.cos(a) * 6, y + 6, bz + Math.sin(a) * 6), 0.3);
      box(b, 'jaune', bx + Math.cos(a) * 6, y + 4, bz + Math.sin(a) * 6, 5, 4, 5, ry);
      box(b, 'lampe', x, y + 9, z, 1.5, 0.5, 1.5); light(x, z, 60, 0.7);
    }
    for (const [k, a] of FOREUSES) { const [x, z] = benchPos(k, a), y = H(x, z); box(b, 'orange', x, y + 2, z, 6, 3, 9, -a); strut(b, 'orange', V3(x, y + 3, z), V3(x, y + 24, z), 0.5); box(b, 'lampe', x, y + 24, z, 1, 0.6, 1); }
    root.add(b.build('mine', tiles));
    }
    plan.disturb.push({ x: P.x, z: P.z, rx: P.R * 1.25, rz: P.R * 1.25 });
    for (let k = 0; k < 40; k++) { const a = rnd() * 6.283, d = SITE.crater.R * (0.3 + rnd() * 0.8); const pts = []; let x = SITE.crater.x + Math.cos(a) * d, z = SITE.crater.z + Math.sin(a) * d, h = rnd() * 6.283;
      for (let s = 0; s < 8; s++) { pts.push([x, z]); h += (rnd() - 0.5) * 0.6; x += Math.cos(h) * 60; z += Math.sin(h) * 60; } plan.tracks.push({ pts, w: 5, a: 0.35 }); }
  }
  section(1016);
  for (let k = 0; k < 50; k++) { const a = rnd() * 6.283, d = 300 + rnd() * 2500; const pts = []; let x = Math.cos(a) * d - 300, z = Math.sin(a) * d, h = rnd() * 6.283;
    for (let s = 0; s < 10; s++) { pts.push([x, z]); h += (rnd() - 0.5) * 0.5; x += Math.cos(h) * 50; z += Math.sin(h) * 50; } plan.tracks.push({ pts, w: 3, a: 0.22 }); }

  // ================================================================ astroport
  // version Blender (blender/colonie_astroport.py → modeles/colonie/astroport.glb, pièces port_*) : murs pare-souffle en
  // panneaux préfabriqués, équipement des aires, terminal en travées avec passerelles, tour de contrôle, hangars en arche,
  // réservoirs sphériques, feux de piste ; chaque pièce absente du kit garde sa forme simple d'origine (repli).
  // Repère des pièces : Blender (x, y, z) → page (x, z, −y) ; une rotation ry envoie le +X local vers (cos ry, 0, −sin ry).
  section(1017);
  const portPads = [];
  const portKit = (nom) => !!kit?.a(nom);
  const poseM = (x, y, z, ry = 0) => new THREE.Matrix4().compose(V3(x, y, z), new THREE.Quaternion().setFromAxisAngle(V3(0, 1, 0), ry), V3(1, 1, 1));
  {
    const b = new Batch(THREE, M, own), P = SITE.port;
    plan.pads.push({ x: P.x, z: P.z - 250, w: 760, d: 260 }); plan.pads.push({ x: -2700, z: 2500, w: 3000, d: 70 });
    plan.marks.push({ x: -2700, z: 2500, dash: 30, len: 2900, lw: 1.2 });
    for (const s of [-1, 1]) plan.marks.push({ x: -2700, z: 2500 + s * 31, w: 2960, d: 1.2 });
    for (let k = 0; k < 6; k++) { plan.marks.push({ x: -2700 - 1440, z: 2500 - 25 + k * 10, w: 40, d: 3 }); plan.marks.push({ x: -2700 + 1440, z: 2500 - 25 + k * 10, w: 40, d: 3 }); }
    // aires de posé : mur pare-souffle de 54 m de rayon ouvert vers −x (angles −2,458 → 2,542 rad), feux à 38 m
    const kMur = portKit('port_mur') && portKit('port_aire');
    for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) {
      const x = P.x - 350 + c * 350, z = P.z + 50 + r * 250, y = H(x, z); portPads.push([x, y, z]);
      plan.pads.push({ x, z, r: 44 }); plan.marks.push({ x, z, ring: 36, lw: 2.2, cross: true }); plan.marks.push({ x, z, ring: 41, lw: 0.8 });
      if (kMur) {
        const groupe = 'port_aire' + portPads.length, beton = new THREE.Color(0xd2b49a);
        for (let j = 0; j < 40; j++) {
          const f = -2.458 + (j + 0.5) * 0.125, px = x + Math.cos(f) * 54, pz = z + Math.sin(f) * 54;
          kitPoses.push({ groupe, piece: 'port_mur', matrice: poseM(px, Math.min(y, H(px, pz)), pz, Math.PI / 2 - f), teinte: beton });
        }
        for (let j = 0; j < 10; j++) { const f0 = -2.458 + j * 0.5, f1 = f0 + 0.5; capsule(x + Math.cos(f0) * 54.5, z + Math.sin(f0) * 54.5, x + Math.cos(f1) * 54.5, z + Math.sin(f1) * 54.5, 2.6); }
        kitPoses.push({ groupe, piece: 'port_aire', matrice: poseM(x, y, z), teinte: new THREE.Color(0xe2ddd2) });
        for (const a of [0, 2.1, -2.1]) { lampPts.push([x + Math.cos(a) * 46.6, y + 15.6, z - Math.sin(a) * 46.6, 1.6]); circle(x + Math.cos(a) * 47, z - Math.sin(a) * 47, 1.2); }
        for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; lampPts.push([x + Math.cos(a) * 38, y + 0.3, z + Math.sin(a) * 38, 0.35]); }
        circle(x - 22, z, 2.5);
      } else {
        const wall = new THREE.CylinderGeometry(54, 54, 8, 40, 1, true, 0.6, 5.0); b.add('beton', wall, x, y + 3.5, z, -Math.PI / 2); wall.dispose();
        for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; b.add(k % 2 ? 'lampeB' : 'vert', G.lamp, x + Math.cos(a) * 38, y + 0.4, z + Math.sin(a) * 38, 0, 0, 0, 0.5, 0.3, 0.5); }
      }
      light(x, z, 70, kMur ? 0.55 : 0.45); circle(x, z, 4);
    }
    // terminal : 8 travées de 20 m entre deux pignons (170 m), verrière vers les aires (+z), trois passerelles
    { const zc = P.z - 330, y = H(P.x, zc);
      if (portKit('port_terminal')) {
        const groupe = 'port_terminal', t = new THREE.Color(0xe0dbd0);
        for (let k = 0; k < 8; k++) kitPoses.push({ groupe, piece: 'port_terminal', matrice: poseM(P.x - 70 + k * 20, y, zc), teinte: t });
        kitPoses.push({ groupe, piece: 'port_terminal_o', matrice: poseM(P.x - 80, y, zc), teinte: t });
        kitPoses.push({ groupe, piece: 'port_terminal_e', matrice: poseM(P.x + 80, y, zc), teinte: t });
        for (const dx of [-50, -10, 30]) {
          kitPoses.push({ groupe, piece: 'port_passerelle', matrice: poseM(P.x + dx, y, zc + 16), teinte: new THREE.Color(0xd8d3c8) });
          capsule(P.x + dx, zc + 18, P.x + dx, zc + 52, 2.4); lampPts.push([P.x + dx - 1, y + 7.7, zc + 52.5, 0.7]);
        }
        for (let k = 0; k < 9; k++) lampPts.push([P.x - 80 + k * 20, y + 14.9, zc + 17.6, 0.5]);
        for (const s of [-1, 1]) lampPts.push([P.x + s * 85.2, y + 5.6, zc - 4, 0.8]);
        light(P.x, zc + 30, 130, 0.35);
      } else { facade(b, P.x, y, zc, 170, 16, 40); box(b, 'vitre', P.x, y + 16.5, zc, 172, 1, 42); }
      circle(P.x - 40, zc, 50); circle(P.x + 40, zc, 50); }
    // tour de contrôle
    { const x = P.x + 330, z = P.z - 300, y = H(x, z);
      if (portKit('port_tour')) {
        kitPoses.push({ groupe: 'port_tour', piece: 'port_tour', matrice: poseM(x, y, z), teinte: new THREE.Color(0xe4e0d6) });
        lampPts.push([x - 1.5, y + 55.35, z - 1, 1.0]); for (const s of [-1, 1]) lampPts.push([x + s * 7.5, y + 45.75, z, 0.6]);
        capsule(x - 7, z - 7, x + 7, z - 7, 5);
      } else { cyl(b, 'blanc', x, y + 20, z, 5, 40, 16); cyl(b, 'vitre', x, y + 43, z, 9, 6, 16); cyl(b, 'blanc', x, y + 46.5, z, 10, 1.2, 16); b.add('rouge', G.lamp, x, y + 50, z, 0, 0, 0, 0.9, 0.9, 0.9); }
      circle(x, z, 10); }
    // hangars en arche (axe le long de x, portes aux deux bouts)
    for (let k = 0; k < 3; k++) { const x = P.x - 520, z = P.z - 380 + k * 60, y = H(x, z);
      if (portKit('port_hangar')) {
        kitPoses.push({ groupe: 'port_hangars', piece: 'port_hangar', matrice: poseM(x, y, z), teinte: new THREE.Color([0xd8d4ca, 0xcfcac0, 0xdcd8ce][k]) });
        for (const s of [-1, 1]) for (const w of [-12, 12]) lampPts.push([x + s * 35.9, y + 18.4, z + w, 0.7]);
        light(x, z, 60, 0.3);
      } else { const hg = new THREE.CylinderGeometry(24, 24, 70, 24, 1, false, 0, Math.PI); hg.rotateZ(Math.PI / 2); b.add('tole', hg, x, y, z); hg.dispose(); }
      capsule(x - 35, z, x + 35, z, 25); }
    // réservoirs sphériques
    for (let k = 0; k < 4; k++) { const x = P.x + 420 + (k % 2) * 26, z = P.z - 420 + Math.floor(k / 2) * 26, y = H(x, z);
      if (portKit('port_reservoir')) kitPoses.push({ groupe: 'port_reservoirs', piece: 'port_reservoir', matrice: poseM(x, y, z), teinte: new THREE.Color(0xe6e2da) });
      else { b.add('blanc', G.sph, x, y + 12, z, 0, 0, 0, 10, 10, 10); cyl(b, 'gris', x, y + 2, z, 6, 4, 16); }
      circle(x, z, 11); }
    // balisage de la piste : feux de bord (blanc-bleu), de seuil (vert, ouest) et de fin (rouge, est)
    const kFeux = portKit('port_feu_b') && portKit('port_feu_v') && portKit('port_feu_r');
    const feu = (piece, x, z, cle) => kFeux ? (kitPoses.push({ groupe: 'port_piste' + Math.floor((x + 4205) / 600), piece, matrice: poseM(x, H(x, z), z), teinte: null }), lampPts.push([x, H(x, z) + 0.85, z, 0.3]))
      : b.add(cle, G.lamp, x, H(x, z) + 0.4, z, 0, 0, 0, cle === 'lampeB' ? 0.45 : 0.5, 0.35, cle === 'lampeB' ? 0.45 : 0.5);
    for (let x = -4180; x <= -1220; x += 74) for (const s of [-1, 1]) { const z = 2500 + s * 38; feu('port_feu_b', x, z, 'lampeB'); light(x, z, 9, 0.5); }
    for (let k = -6; k <= 6; k++) for (const [ex, key, piece] of [[-4205, 'vert', 'port_feu_v'], [-1195, 'rouge', 'port_feu_r']]) feu(piece, ex, 2500 + k * 5.5, key);
    root.add(b.build('astroport', tiles));
    light(P.x, P.z - 300, 380, 0.35); plan.disturb.push({ x: P.x, z: P.z, rx: 720, rz: 520 });
  }
  // navettes (posées + une qui se pose et repart) ; version Blender : port_navette (sortie des tuyères à 3 m du sol)
  section(1018);
  const navKit = portKit('port_navette');
  const shuttleModel = navKit ? null : (() => {
    const b = new Batch(THREE, M, own);
    cyl(b, 'blanc', 0, 13, 0, 6, 14, 24); b.add('blanc', G.cone, 0, 24, 0, 0, 0, 0, 6, 8, 6); cyl(b, 'vitre', 0, 18.5, 0, 6.05, 1.4, 24);
    cyl(b, 'orange', 0, 8, 0, 6.08, 2, 24); b.add('sombre', G.cone, 0, 4, 0, 0, Math.PI, 0, 4, 4, 4);
    for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + Math.PI / 4; strut(b, 'sombre', V3(Math.cos(a) * 5, 9, Math.sin(a) * 5), V3(Math.cos(a) * 11, 0.3, Math.sin(a) * 11), 0.45); cyl(b, 'gris', Math.cos(a) * 11, 0.2, Math.sin(a) * 11, 1.6, 0.4, 16); }
    for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2; box(b, 'blanc', Math.cos(a) * 6.5, 12, Math.sin(a) * 6.5, 0.6, 9, 4, -a); }
    b.add('rouge', G.lamp, 0, 28.3, 0, 0, 0, 0, 0.5, 0.5, 0.5);
    return b.build('navette', tiles);
  })();
  const shuttles = new THREE.Group(); shuttles.name = 'navettes'; root.add(shuttles);
  const navTeintes = [0xe6e2d8, 0xdcd8cc, 0xe2ddd0];
  for (const i of [0, 2, 4]) {
    if (navKit) kitPoses.push({ groupe: 'port_aire' + (i + 1), piece: 'port_navette', matrice: poseM(portPads[i][0], portPads[i][1], portPads[i][2], i), teinte: new THREE.Color(navTeintes[i / 2]) });
    else { const s = shuttleModel.clone(); s.position.set(...portPads[i]); s.rotation.y = i; shuttles.add(s); }
    circle(portPads[i][0], portPads[i][2], 12);
  }
  // navette active : pas instanciée avec les autres (elle bouge) ; avec le kit, un groupe de maillages à une instance
  // (même chemin de shader que les pièces posées), version proche à moins de 700 m, lointaine au-delà
  const navVersions = [];
  const active = navKit ? (() => {
    const g = new THREE.Group(), id = new THREE.Matrix4(), teinte = new THREE.Color(0xe8e4da);
    for (const nom of ['port_navette', 'port_navette__loin']) {
      const v = new THREE.Group(); v.name = nom; g.add(v); navVersions.push(v);
      for (const { geometrie, materiau } of kit.pieces.get(nom) || []) {
        const col = materiau.startsWith('col_'), mat = col ? M[materiau.slice(4)] : kit.kit.materiaux.get(materiau);
        if (!mat) continue;
        const im = new THREE.InstancedMesh(geometrie, mat, 1); im.name = `navette:${materiau}`; im.setMatrixAt(0, id);
        if (!col) im.setColorAt(0, teinte);
        im.computeBoundingSphere(); const lum = col && materiau !== 'col_hublot'; im.castShadow = !lum; im.receiveShadow = !lum; v.add(im);
      }
    }
    return g;
  })() : shuttleModel.clone();
  active.name = 'navette-active'; shuttles.add(active);
  const flameG = new THREE.ConeGeometry(3.2, 26, 16, 1, true); flameG.rotateX(Math.PI); flameG.translate(0, -13, 0); own.geo.add(flameG);
  const flame = new THREE.Mesh(flameG, M.flamme); flame.position.y = navKit ? 3.0 : 2; flame.userData.noAO = true; active.add(flame);
  const shuttleLight = new THREE.PointLight(0xffc890, 0, 260, 1.6); root.add(shuttleLight); // hors du groupe : une lumière masquée recompilerait les shaders
  const padA = portPads[5];
  anim.push((t, simT, night, dt, cam) => {
    const T = 170, u = (t % T) / T; let alt, thrust;
    if (u < 0.3) { const k = u / 0.3; alt = 2600 * Math.pow(1 - k, 2.4); thrust = 0.6 + 0.4 * (1 - k); }       // descente propulsée
    else if (u < 0.6) { alt = 0; thrust = 0; }                                                                   // au sol
    else if (u < 0.92) { const k = (u - 0.6) / 0.32; alt = 2600 * Math.pow(k, 2.2); thrust = 1; }               // décollage
    else { alt = 1e5; thrust = 0; }
    active.visible = alt < 5e4; active.position.set(padA[0], padA[1] + alt, padA[2]); active.rotation.y = 1;
    if (navVersions.length === 2 && cam) { const pres = cam.position.distanceTo(active.position) < 700; navVersions[0].visible = pres; navVersions[1].visible = !pres; }
    const on = thrust > 0 && active.visible; flame.visible = on; flame.scale.set(1, on ? thrust * (0.9 + 0.1 * Math.sin(t * 40)) : 1, 1);
    shuttleLight.position.set(padA[0], padA[1] + alt - 4, padA[2]); shuttleLight.intensity = on ? 9000 * thrust * (alt < 300 ? 1 : 0.4) : 0;
  });

  // ================================================================ éclairage des routes
  section(1019);
  {
    const pts = [];
    ROADS.forEach((r, ri) => { if (ri === 6) return; const L = polyLength(r.pts); for (let s = 20, k = 0; s < L; s += 46, k++) {
      const [x, z, a] = polyAt(r.pts, s), off = (k % 2 ? 1 : -1) * (r.w / 2 + 3), lx = x + Math.cos(a) * off, lz = z - Math.sin(a) * off;
      if (Math.hypot(lx, lz) > 3400) continue; if (plan.obst.some(o => Math.hypot(lx - o.ax, lz - o.az) < o.r + 3 && o.ax === o.bx)) continue;
      pts.push([lx, H(lx, lz), lz]); lampPts.push([lx, H(lx, lz) + 10, lz, 1.2]); light(lx, lz, 24, 0.55); } });
    const pole = new THREE.InstancedMesh(G.cyl8, M.gris, pts.length), head = new THREE.InstancedMesh(G.box, M.lampe, pts.length), mm = new THREE.Matrix4(), Q0 = new THREE.Quaternion();
    pts.forEach((p, i) => { mm.compose(V3(p[0], p[1] + 5, p[2]), Q0, V3(0.18, 10, 0.18)); pole.setMatrixAt(i, mm); mm.compose(V3(p[0], p[1] + 10, p[2]), Q0, V3(0.9, 0.3, 0.9)); head.setMatrixAt(i, mm); });
    pole.castShadow = true; pole.name = 'lampadaires'; head.name = 'lampes'; pole.computeBoundingSphere(); head.computeBoundingSphere(); root.add(pole, head);
  }

  // ================================================================ véhicules (instanciés, animés)
  section(1020);
  const vehicles = [];
  const vModel = (kind) => {
    const b = new Batch(THREE, M, own);
    if (kind === 'rover') {
      box(b, 'blanc', 0, 2.1, 0, 3.2, 2.2, 7.5); box(b, 'vitre', 0, 2.5, 3.0, 3.0, 1.2, 1.6); box(b, 'orange', 0, 3.4, -1.5, 2.6, 0.4, 3);
      for (const z of [-2.6, 0, 2.6]) for (const x of [-1.8, 1.8]) b.add('sombre', G.cyl16, x, 0.75, z, 0, 0, Math.PI / 2, 0.75, 0.6, 0.75);
      box(b, 'lampe', -1.1, 2.0, 3.8, 0.5, 0.25, 0.1); box(b, 'lampe', 1.1, 2.0, 3.8, 0.5, 0.25, 0.1); box(b, 'rouge', 0, 3.7, -3.6, 0.3, 0.2, 0.2);
    } else {
      box(b, 'jaune', 0, 4.2, -1.5, 6.8, 3.2, 9); box(b, 'jaune', 0, 4.5, 4.4, 6, 3.5, 2.8); box(b, 'vitre', 1.6, 5.4, 5.85, 2.4, 1.2, 0.1); box(b, 'sombre', 0, 2.4, 0, 5.4, 1.2, 13);
      for (const z of [-4, -1, 4.2]) for (const x of [-2.9, 2.9]) b.add('sombre', G.cyl16, x, 1.6, z, 0, 0, Math.PI / 2, 1.6, 1.3, 1.6);
      box(b, 'regolithe', 0, 6.1, -1.5, 6, 1.2, 8); box(b, 'lampe', -2.4, 5.2, 5.9, 0.6, 0.3, 0.1); box(b, 'lampe', 2.4, 5.2, 5.9, 0.6, 0.3, 0.1); box(b, 'orange', 0, 6.6, 5, 0.4, 0.3, 0.4);
    }
    return b.build(kind, tiles);
  };
  const fleets = {};
  const mkFleet = (kind, n) => { const g = vModel(kind), list = [];
    for (const ch of g.children) { const im = new THREE.InstancedMesh(ch.geometry, ch.material, n); im.castShadow = ch.castShadow; im.name = kind + ':' + ch.material.userData.key; im.frustumCulled = false; root.add(im); list.push(im); }
    fleets[kind] = list; };
  // kit Blender (lot « Engins ») : tombereaux miniers, rovers pressurisés à six roues et porte-conteneurs (routes de la
  // mine et de l'astroport, un sur deux) ; mêmes tirages de rnd() que les formes simples
  const KITV = !!(kit?.a('engin_tombereau') && kit.a('engin_rover') && kit.a('engin_porteur'));
  const genre = (ri, k) => ri === 6 ? 'camion' : !KITV ? (ri === 0 ? 'camion' : 'rover') : ri === 0 ? (k % 2 ? 'porteur' : 'camion') : ri === 1 && k % 2 ? 'porteur' : 'rover';
  ROADS.forEach((r, ri) => { const L = polyLength(r.pts), closed = ri === 6, n = Math.max(1, Math.round(L / (closed ? 420 : 520)));
    for (let k = 0; k < n; k++) vehicles.push({ kind: genre(ri, k), pts: r.pts, L, s: rnd() * L, v: (closed || ri === 0 ? 7 : 11) + rnd() * 4, dir: rnd() < 0.5 ? 1 : -1, closed, lane: 3 }); });
  const P = SITE.pit;
  // tombereaux de la fosse : sur les banquettes ; avec le kit, côté crête (f = 0,56), où ils passent derrière les pelles
  for (let k = 0; k < (lowEnd ? 6 : 10); k++) { const bench = 1 + (k * 3) % 11, d = P.R - (bench + (KITV ? 0.56 : 0.3)) * P.bench / P.k; vehicles.push({ kind: 'camion', circ: [P.x, P.z, d], s: rnd() * 6.283, v: 6 + rnd() * 3, dir: k % 2 ? 1 : -1 }); }
  const nK = { rover: 0, camion: 0, porteur: 0 }; vehicles.forEach(v => { v.i = nK[v.kind]++; });
  // flottes du kit : une InstancedMesh par pièce, par version (proche, lointaine) et par matériau ; à chaque image, chaque
  // véhicule est écrit en tête de la version qui le montre (proche à moins de 320 m de la caméra), roues en rotation
  const flotteKit = (() => {
    if (!KITV) return null;
    const PRES = 320, BLANC = new THREE.Color(1, 1, 1), hv = mulberry32(10200);
    const fixe = new THREE.Matrix4().makeRotationY(-Math.PI / 2);        // +X des modèles → +Z, l'avant des véhicules ici
    const UN = [{ t: new THREE.Matrix4(), mir: null }];
    const meshes = (nom, n) => kit.pieces.get(nom).map(({ geometrie, materiau }) => {
      const col = materiau.startsWith('col_'), mat = col ? M[materiau.slice(4)] : kit.kit.materiaux.get(materiau);
      if (!mat) { console.warn('colonie : matériau inconnu', materiau); return null; }
      const im = new THREE.InstancedMesh(geometrie, mat, n); im.name = `${nom}:${materiau}`; im.frustumCulled = false; im.count = 0;
      const lumiere = col && materiau !== 'col_hublot' && materiau !== 'col_regolithe';
      im.castShadow = !lumiere && !mat.transparent; im.receiveShadow = !lumiere;
      if (!col) for (let i = 0; i < n; i++) im.setColorAt(i, BLANC);   // avant le premier rendu (WebGPU : attribut fixé une fois)
      im.userData.col = col; im.userData.gyro = materiau === 'ville_neon_ambre';
      own.geo.add(geometrie); root.add(im); return im;
    }).filter(Boolean);
    const genres = { camion: 'engin_tombereau', rover: 'engin_rover', porteur: 'engin_porteur' }, F = {};
    for (const [kind, nom] of Object.entries(genres)) {
      const n = nK[kind]; if (!n) continue;
      const R = ROUES_ENGINS[nom], parts = [{ nom, offs: UN }, { nom: R.roue, offs: rouesEngin(nom), r: R.r }];
      if (kind === 'camion') parts.splice(1, 0, { nom: 'engin_charge', offs: UN, charge: true });
      for (const p of parts) { p.proche = meshes(p.nom, n * p.offs.length); p.loin = meshes(p.nom + '__loin', n * p.offs.length); }
      F[kind] = parts;
    }
    vehicles.forEach(v => { const pal = ENGINS[{ camion: 'tombereau', rover: 'rover', porteur: 'porteur' }[v.kind]]; v.teinte = new THREE.Color(pal[Math.floor(hv() * pal.length)]); v.roule = hv() * 10; v.pres = false; });
    const m = new THREE.Matrix4(), base = new THREE.Matrix4(), spin = new THREE.Matrix4(), cnt = new Map();
    const champ = new THREE.Frustum(), pv = new THREE.Matrix4(), sph = new THREE.Sphere(new THREE.Vector3(), 14);
    return {
      debut(cam) { cnt.clear(); if (cam) champ.setFromProjectionMatrix(pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); },
      ecrire(v, vm, cam, dt) {
        const d = cam ? cam.position.distanceTo(vp) : 1e9;
        v.pres = v.pres ? d < PRES + 40 : d < PRES;                       // hystérésis : pas de va-et-vient à la limite
        v.roule += v.v * dt;
        sph.center.copy(vp); if (cam && !champ.intersectsSphere(sph)) return;   // hors champ (marge de 14 m : ombres au bord)
        const charge = v.circ ? v.i % 2 === 0 : v.closed ? v.i % 2 === 1 : v.dir > 0;   // plein à l'aller, vide au retour
        base.multiplyMatrices(vm, fixe);
        for (const p of F[v.kind]) {
          if (p.charge && !charge) continue;
          const liste = v.pres ? p.proche : p.loin;
          let i = cnt.get(liste) || 0;
          if (p.r) spin.makeRotationZ(-v.roule / p.r);
          for (const o of p.offs) {
            m.multiplyMatrices(base, o.t); if (p.r) m.multiply(spin); if (o.mir) m.multiply(o.mir);
            for (const im of liste) { im.setMatrixAt(i, m); if (!im.userData.col) im.setColorAt(i, v.teinte); }
            i++;
          }
          cnt.set(liste, i);
        }
      },
      fin(t) {
        const gyro = (t * 1.6) % 1 < 0.5;
        for (const parts of Object.values(F)) for (const p of parts) for (const liste of [p.proche, p.loin]) {
          const n = cnt.get(liste) || 0;
          for (const im of liste) { im.count = n; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; if (im.userData.gyro) im.visible = gyro; }
        }
      },
    };
  })();
  if (!flotteKit) { mkFleet('rover', nK.rover); mkFleet('camion', nK.camion); }
  const vm = new THREE.Matrix4(), vq = new THREE.Quaternion(), ve = new THREE.Euler(), vp = new THREE.Vector3(), vs = new THREE.Vector3(1, 1, 1);
  anim.push((t, simT, night, dt, cam) => {
    flotteKit?.debut(cam);
    for (const v of vehicles) {
      let x, z, a;
      if (v.circ) { v.s += v.dir * v.v / v.circ[2] * dt; x = v.circ[0] + Math.cos(v.s) * v.circ[2]; z = v.circ[1] + Math.sin(v.s) * v.circ[2]; a = Math.atan2(-Math.sin(v.s) * v.dir, Math.cos(v.s) * v.dir); }
      else {
        v.s += v.dir * v.v * dt;
        if (v.closed) v.s = ((v.s % v.L) + v.L) % v.L; else if (v.s > v.L - 5 || v.s < 5) { v.dir *= -1; v.s = Math.min(v.L - 5, Math.max(5, v.s)); }
        const p = polyAt(v.pts, v.s); a = p[2] + (v.dir < 0 ? Math.PI : 0); x = p[0] + Math.cos(a) * v.lane; z = p[1] - Math.sin(a) * v.lane;
      }
      const y = H(x, z), y2 = H(x + Math.sin(a) * 4, z + Math.cos(a) * 4);
      ve.set(-Math.atan2(y2 - y, 4), a, 0, 'YXZ'); vq.setFromEuler(ve); vp.set(x, y, z); vm.compose(vp, vq, vs);
      if (flotteKit) flotteKit.ecrire(v, vm, cam, dt);
      else for (const im of fleets[v.kind]) im.setMatrixAt(v.i, vm);
    }
    flotteKit?.fin(t);
    for (const k in fleets) for (const im of fleets[k]) im.instanceMatrix.needsUpdate = true;
  });

  // ---------------------------------------------------------------- pièces du kit Blender : versions proches et lointaines, groupe par groupe
  if (kitPoses.length) {
    const k = kit.instancier(kitPoses, M, own); root.add(k.group);
    anim.push((t, simT, night, dt, cam) => { if (cam) k.maj(cam); });
  }
  // ---------------------------------------------------------------- hublots (petits, épais, éclairés de l'intérieur)
  { const pg = new THREE.CylinderGeometry(0.42, 0.42, 0.3, 12); pg.rotateX(Math.PI / 2); own.geo.add(pg);
    const fr = new THREE.TorusGeometry(0.5, 0.1, 6, 14); own.geo.add(fr);
    const glass = new THREE.InstancedMesh(pg, M.hublot, ports.length), rim = new THREE.InstancedMesh(fr, M.gris, ports.length), m = new THREE.Matrix4(), q = new THREE.Quaternion(), yax = V3(0, 1, 0), one = V3(1, 1, 1);
    ports.forEach((p, i) => { q.setFromAxisAngle(yax, p[3]); m.compose(V3(p[0], p[1], p[2]), q, one); glass.setMatrixAt(i, m); rim.setMatrixAt(i, m); });
    glass.name = 'hublots'; rim.name = 'hublots-cadres'; glass.computeBoundingSphere(); rim.computeBoundingSphere(); root.add(glass, rim);
    ports.forEach(p => lampPts.push([p[0] + Math.sin(p[3]) * 0.4, p[1], p[2] + Math.cos(p[3]) * 0.4, 0.25])); }
  // ---------------------------------------------------------------- halos des éclairages (nuit, brume)
  { const pos = new Float32Array(lampPts.length * 3), sz = new Float32Array(lampPts.length); lampPts.forEach((p, i) => { pos.set([p[0], p[1], p[2]], i * 3); sz[i] = p[3]; });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aS', new THREE.BufferAttribute(sz, 1)); own.geo.add(g);
    const halo = NOEUDS ? SN.halos(pos, sz) : null, mat = halo ? halo.material : new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uN: { value: 0 }, uPx: { value: 800 } },
      vertexShader: `attribute float aS; uniform float uPx; varying float vF; void main(){ vec4 mv=modelViewMatrix*vec4(position,1.0); gl_Position=projectionMatrix*mv; float d=-mv.z; vF=smoothstep(2500.0,300.0,d); gl_PointSize=clamp(uPx*7.0*aS/d,2.0,90.0); }`,
      fragmentShader: `uniform float uN; varying float vF; void main(){ vec2 c=gl_PointCoord-0.5; float r=length(c)*2.0; float a=exp(-r*r*5.0)*0.55+exp(-r*r*40.0)*0.6; gl_FragColor=vec4(vec3(1.0,0.78,0.5)*a*uN*vF,1.0); }` });
    own.mat.add(mat); const halos = halo || new THREE.Points(g, mat); halos.frustumCulled = false; halos.userData.noAO = true; halos.name = 'halos'; root.add(halos);
    anim.push((t, simT, night) => { mat.uniforms.uN.value = night * 0.9; mat.uniforms.uPx.value = innerHeight; halos.visible = night > 0.02; }); }
  return { group: root, plan, anim, portPads, domes };
}

// fusion simple de géométries non indexées (sans dépendre d'un import)
function mergeSimple(THREE, list) {
  const gs = list.map(g => g.index ? g.toNonIndexed() : g); let n = 0; gs.forEach(g => n += g.attributes.position.count);
  const p = new Float32Array(n * 3), no = new Float32Array(n * 3); let o = 0;
  gs.forEach(g => { p.set(g.attributes.position.array, o * 3); no.set(g.attributes.normal.array, o * 3); o += g.attributes.position.count; });
  const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.BufferAttribute(p, 3)); out.setAttribute('normal', new THREE.BufferAttribute(no, 3)); return out;
}
// petit assembleur pour les objets mobiles (géométrie en repère local)
class BatchLite {
  constructor(THREE, M, own) { this.b = new Batch(THREE, M, own); this.T = THREE; this.G = { box: new THREE.BoxGeometry(1, 1, 1), c16: new THREE.CylinderGeometry(1, 1, 1, 16), c24: new THREE.CylinderGeometry(1, 1, 1, 24), c32: new THREE.CylinderGeometry(1, 1, 1, 32), cone: new THREE.ConeGeometry(1, 1, 24), sph: new THREE.SphereGeometry(1, 10, 8) }; }
  box(k, x, y, z, w, h, d, ry = 0) { this.b.add(k, this.G.box, x, y, z, ry, 0, 0, w, h, d); }
  cyl(k, x, y, z, r, h, seg, open) { const g = open ? (this.G.o32 ||= new this.T.CylinderGeometry(1, 1, 1, 32, 1, true)) : seg >= 32 ? this.G.c32 : seg >= 24 ? this.G.c24 : this.G.c16; this.b.add(k, g, x, y, z, 0, 0, 0, r, h, r); }
  cone(k, x, y, z, r, h, rx) { this.b.add(k, this.G.cone, x, y, z, 0, rx, 0, r, h, r); }
  sph(k, x, y, z, r) { this.b.add(k, this.G.sph, x, y, z, 0, 0, 0, r, r, r); }
  build(name) { const g = this.b.build(name, { blanc: 3, gris: 2, sombre: 2, orange: 2, tole: 3 }); Object.values(this.G).forEach(x => x.dispose()); return g; }
}
