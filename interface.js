// ============================================================================
//  INTERFACE — la même coque dans tous les modes : station, anneau, moyeu, vol, descente, colonie.
//  En haut, où je suis : le lieu (qui ouvre le menu des lieux) et ses mesures ; à droite, son, fiche technique, aide.
//  En bas, ce que je peux faire : l'action proposée, les messages, la barre d'actions.
//  Sur un téléphone, la barre et les menus deviennent des feuilles qui montent du bas de l'écran.
//
//  const ui = createInterface({ canvas, lieux, son, fiche })
//    lieux()  → [{ id, nom, groups: [{ nom, items: [{ nom, touche?, go() }] }] }], relu à chaque ouverture du menu
//    son      → { lire(), basculer() } ; fiche : <template> de la fiche technique
//  ui.tick(() => mode)      à chaque image : « mode » décrit l'endroit où l'on est (voir plus bas). Ne touche la page que si un texte change.
//  ui.sur(mode | () => mode) → lever() : passe devant le mode de la page (la colonie), jusqu'à lever()
//  ui.message(texte, secondes, titre?) ; ui.alerte(texte | '', critique) ; ui.rafraichir() ; ui.touches(codes)
//
//  Un mode est un objet fixe dont les valeurs changeantes sont des fonctions :
//    { cat, lieu, ici?       catégorie du menu, nom du lieu, nom de son entrée dans le menu (par défaut : lieu)
//      mesures               [[valeur, libellé], ...], trois au plus ; court : la même chose en une ligne (téléphone)
//      actions               [{ nom, touche?, code?, faire, actif?, etats?, reglages? }]
//                            touche : libellé affiché ; code : touche écoutée ici (sans code, un autre module l'écoute déjà)
//                            actif : c'est une bascule ; rang, etats : son nom et ses états [arrêt, marche] dans la feuille du téléphone
//                            reglages : ouvre un panneau au lieu d'agir [{ type: 'curseur' | 'choix' | 'bascule', ... }]
//      offre                 { nom, faire } | null : l'action proposée, touche E
//      message               consigne affichée tant qu'il n'y a pas d'autre message
//      sortir                « Revenir en orbite », touche Échap ; cinema : pas de sortie, Échap et Entrée passent la scène
//      raccourcis            { code: fonction } pour ce qui n'a pas de bouton dans la barre
//      aide, gestes          [[quoi, [codes] | 'geste'], ...] au clavier et à la souris, au doigt
//      viseur                point au centre de l'écran quand la souris est capturée }
//
//  Le clavier passe par une seule écoute, en phase de capture : une touche prise ici n'arrive pas aux autres modules.
// ============================================================================
const CSS = `
#ui{--fond:rgba(17,19,23,.92);--plein:rgba(17,19,23,.96);--encre:#f3efe6;--doux:#bfc3c9;--noir:#14161a;--choix:rgba(255,255,255,.16);--survol:rgba(255,255,255,.12);--ambre:#ffb454;--barre:56px;
  --g:max(20px,env(safe-area-inset-left));--d:max(20px,env(safe-area-inset-right));--h:max(20px,env(safe-area-inset-top));--b:max(20px,env(safe-area-inset-bottom));
  position:fixed;inset:0;z-index:10;pointer-events:none;color:var(--encre);font:14px/20px Sora,system-ui,sans-serif}
body.charge #ui{display:none}
#ui *{box-sizing:border-box;min-width:0}
#ui [hidden]{display:none!important}
#ui button{font:inherit;color:inherit;background:transparent;border:0;margin:0;padding:0;border-radius:8px;cursor:pointer;text-align:left;touch-action:manipulation}
#ui button:disabled{opacity:.5;cursor:default}
#ui button[aria-expanded="true"],#ui button[aria-pressed="true"]{background:var(--choix)}
#ui button.ui-clair{background:var(--encre);color:var(--noir)}
#ui button:focus-visible,#ui summary:focus-visible,#ui input:focus-visible{outline:2px solid var(--ambre);outline-offset:2px}
@media(hover:hover){#ui button:not(:disabled):hover{background:var(--survol)}#ui button.ui-clair:hover{background:#fff}}
#ui kbd{font:600 12px/18px Sora,system-ui,sans-serif;border:1px solid currentColor;border-radius:4px;padding:0 5px;opacity:.8;white-space:nowrap}
#ui h2{margin:0;font-size:16px;line-height:24px;font-weight:600}
.ui-bloc{pointer-events:auto;display:flex;align-items:center;background:var(--fond);border-radius:12px;padding:4px}
.ui-haut{position:absolute;left:var(--g);right:var(--d);top:var(--h);display:flex;justify-content:space-between;align-items:flex-start;gap:16px}
#ui .ui-lieu{display:flex;align-items:center;gap:12px;min-height:48px;padding:0 12px}
.ui-lieu svg{flex:none}
.ui-noms{display:flex;flex-direction:column}
.ui-noms b{font-weight:600;font-size:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ui-noms span,.ui-mes small{font-size:12px;line-height:16px;color:var(--doux);white-space:nowrap}
.ui-mes{display:flex;gap:24px;padding:0 16px 0 12px;margin-left:4px;border-left:1px solid var(--choix)}
.ui-mes>span{display:flex;flex-direction:column;font-variant-numeric:tabular-nums;white-space:nowrap}
.ui-mes b{font-weight:600}
.ui-outils{gap:4px}
#ui .ui-rond{width:48px;height:48px;display:grid;place-items:center}
.ui-bas{position:absolute;left:var(--g);right:var(--d);bottom:var(--b);display:flex;flex-direction:column;align-items:center;gap:12px}
.ui-barre{flex-wrap:wrap;justify-content:center;gap:4px}
#ui .ui-act{display:flex;align-items:center;gap:10px;min-height:48px;padding:0 16px;white-space:nowrap}
.ui-act i{width:8px;height:8px;border-radius:4px;border:1.5px solid var(--doux)}
.ui-act[aria-pressed="true"] i{background:var(--ambre);border-color:var(--ambre)}
#ui .ui-sortie{margin-left:9px;position:relative}
.ui-sortie:before{content:'';position:absolute;left:-7px;top:8px;bottom:8px;width:1px;background:rgba(255,255,255,.22)}
#ui .ui-sortie:first-child{margin-left:0}.ui-sortie:first-child:before{display:none}
#ui .ui-offre{pointer-events:auto;display:flex;align-items:center;gap:10px;min-height:48px;padding:6px 20px;border-radius:12px;font-weight:600}
.ui-msg{max-width:min(640px,100%);padding:8px 16px;border-radius:12px;background:var(--fond);text-align:center;text-wrap:balance}
.ui-msg b{font-weight:600;margin-right:8px}
.ui-alerte{position:absolute;left:50%;top:calc(var(--h) + 68px);transform:translateX(-50%);width:max-content;max-width:calc(100% - 40px);padding:8px 16px;border-radius:12px;background:#4a2a06;color:#ffe2b8;font-weight:600;text-align:center}
.ui-alerte.crit{background:#6d1210;color:#ffe3df}
.ui-viseur{position:absolute;left:50%;top:50%;width:6px;height:6px;margin:-3px 0 0 -3px;border-radius:50%;background:rgba(255,255,255,.85);box-shadow:0 0 0 1px rgba(0,0,0,.35)}
.ui-panneau{position:absolute;pointer-events:auto;overflow:auto;overscroll-behavior:contain;background:var(--plein);border-radius:12px;top:calc(var(--h) + 64px);max-height:calc(100% - var(--h) - var(--b) - var(--barre) - 76px);animation:ui-entre .14s ease-out;outline:none}
@keyframes ui-entre{from{opacity:0;transform:translateY(-4px)}}
.ui-panneau.p-lieux{left:var(--g);width:min(912px,calc(100% - var(--g) - var(--d)));display:flex}
.ui-panneau.p-aide,.ui-panneau.p-fiche{right:var(--d);width:360px;padding:20px}
.ui-panneau.p-fiche{width:420px;padding:12px 20px}
.ui-panneau.p-reglages{left:50%;margin-left:-200px;width:400px;top:auto;bottom:calc(var(--b) + var(--barre) + 12px);padding:16px 20px 12px}
.ui-cats{flex:0 0 208px;padding:12px;display:flex;flex-direction:column;gap:4px;border-right:1px solid var(--survol)}
#ui .ui-cats button{min-height:44px;padding:0 12px}#ui .ui-cats button[aria-pressed="true"]{font-weight:600}
.ui-groupes{flex:1;padding:16px 16px 8px;columns:3;column-gap:8px}
.ui-groupe{break-inside:avoid;padding-bottom:16px}
.ui-groupe>p{margin:0;padding:0 12px 4px;font-size:12px;color:var(--doux)}
#ui .ui-item{width:100%;min-height:36px;padding:4px 12px;display:flex;align-items:center;justify-content:space-between;gap:8px}
.ui-touche{display:flex;justify-content:space-between;align-items:center;gap:16px;min-height:32px}
.ui-touche>span:last-child{display:flex;gap:4px;color:var(--doux);text-align:right}
.ui-touche kbd{color:var(--encre)}
#ui .p-aide h2{margin-bottom:8px}#ui .p-aide .ui-touche+h2{margin-top:20px}
#ui summary{cursor:pointer;font-weight:600;font-size:16px;line-height:44px}
#ui dl{margin:0 0 12px;display:grid;grid-template-columns:128px 1fr;gap:6px 12px}
#ui dt{color:var(--doux)}#ui dd{margin:0}
.ui-panneau.p-fiche>p{margin:8px 0;font-size:12px;line-height:18px;color:var(--doux)}
.ui-regl{display:flex;flex-direction:column;gap:8px}
.ui-regl label,.ui-regl>div{display:flex;align-items:center;justify-content:space-between;gap:4px}
.ui-regl b{font-weight:600}.ui-regl output{font-variant-numeric:tabular-nums}
.ui-regl input[type=range]{width:100%;margin:4px 0;accent-color:var(--encre)}
.ui-regl input[type=checkbox]{width:20px;height:20px;margin:0 8px;accent-color:var(--encre)}
.ui-regl .ui-gris{color:var(--doux);margin-right:auto}.ui-regl label.ui-gris{min-height:40px;margin:0;width:100%;cursor:pointer}
#ui .ui-regl button{min-height:36px;padding:0 12px}
.ui-voile,.ui-tete,#ui .ui-points,#ui .ui-ouvre{display:none}
@media(pointer:coarse){#ui kbd{display:none}#ui .ui-item{min-height:44px}}
@media(max-width:1000px){.ui-mes>span:nth-child(3){display:none}.ui-groupes{columns:2}}

/* téléphone : mêmes éléments, en feuilles du bas */
#ui.tel{--g:max(12px,env(safe-area-inset-left));--d:max(12px,env(safe-area-inset-right));--h:max(12px,env(safe-area-inset-top));font-size:15px}
.tel kbd,.tel .ui-mes,.tel .ui-outils>:not(.ui-points),.tel .ui-barre{display:none!important}
.tel .ui-haut{gap:8px}
.tel .ui-bloc{padding:0;background:rgba(17,19,23,.94)}
.tel .ui-ou{flex:1}
#ui.tel .ui-lieu{width:100%;min-height:56px;padding:0 14px;border-radius:12px}
.tel .ui-noms span{font-size:13px;line-height:18px;font-variant-numeric:tabular-nums;overflow:hidden;text-overflow:ellipsis}
#ui.tel .ui-points{display:grid;width:56px;height:56px;border-radius:12px}
#ui.tel .ui-ouvre{display:block;pointer-events:auto;width:112px;min-height:52px;border-radius:12px;text-align:center;font-weight:600;background:rgba(17,19,23,.94)}
#ui.tel .ui-offre{min-width:232px;min-height:52px;justify-content:center;text-align:center}
.tel.manettes .ui-msg{margin-bottom:72px}
.tel .ui-alerte{top:calc(var(--h) + 64px)}
.tel .ui-voile{display:block;position:absolute;inset:0;pointer-events:auto;background:rgba(0,0,0,.45)}
#ui.tel .ui-panneau{left:0;right:0;top:auto;bottom:0;width:auto;margin:0;max-height:85%;display:block;padding:12px 12px max(20px,env(safe-area-inset-bottom));background:#111317;border-radius:16px 16px 0 0;animation-name:ui-monte}
@keyframes ui-monte{from{transform:translateY(24px);opacity:0}}
.tel .ui-tete{display:flex;align-items:center;justify-content:space-between;padding-left:12px}
#ui.tel .ui-tete h2{margin:0;font-size:18px}
#ui.tel .ui-rang{width:100%;min-height:52px;padding:0 12px;display:flex;align-items:center;justify-content:space-between;gap:12px;border-radius:0;border-top:1px solid var(--survol);background:transparent}
#ui.tel .ui-rang>span:last-child:not(:first-child){font-size:13px;color:var(--doux)}
#ui.tel .ui-fort{font-weight:600}
.tel .ui-groupe{padding-bottom:12px}.tel .ui-groupe>p{padding:4px 12px;font-size:13px}
.tel .ui-groupe>div{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px}
#ui.tel .ui-item{min-height:48px;font-size:14px;line-height:18px;background:rgba(255,255,255,.07)}
#ui.tel .ui-item.ui-clair{background:var(--encre)}
.tel .ui-touche{min-height:48px;padding:0 12px;border-top:1px solid var(--survol)}
.tel .p-aide h2:not(.ui-tete h2){display:none}
.tel details{padding:0 12px;border-top:1px solid var(--survol)}
#ui.tel summary{line-height:52px}
.tel .ui-panneau.p-fiche>p{padding:0 12px}
.tel .ui-regl{padding:12px;border-top:1px solid var(--survol)}
#ui.tel .ui-regl button{min-height:44px}
@media(prefers-reduced-motion:reduce){#ui .ui-panneau{animation:none}}

/* commandes au doigt du chasseur et de la colonie (vol.js, surface/controles.js) */
.ui-manette{position:absolute;bottom:max(20px,env(safe-area-inset-bottom));display:flex;flex-direction:column;gap:8px}
.ui-manette.gauche{left:max(12px,env(safe-area-inset-left))}.ui-manette.droite{right:max(12px,env(safe-area-inset-right))}
.ui-manette button{width:96px;min-height:56px;padding:0;border:0;border-radius:12px;background:rgba(17,19,23,.88);color:#f3efe6;font:600 14px/20px Sora,system-ui,sans-serif;text-align:center;pointer-events:auto;touch-action:none;user-select:none;-webkit-user-select:none}
.ui-manette button.on{background:#f3efe6;color:#14161a}
@media(min-width:701px) and (min-height:501px){.ui-manette{bottom:96px}}
body.ui-feuille .ui-manette,body.ui-feuille .surf-joy{visibility:hidden}`;

const svg = (d, plus = '') => `<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${plus}<path d="${d}"></path></svg>`;
const ICONES = {
  roue: svg('M10 2v6M10 12v6M3.1 6l5.2 3M11.7 11l5.2 3M3.1 14l5.2-3M11.7 9l5.2-3', '<circle cx="10" cy="10" r="8"></circle><circle cx="10" cy="10" r="2"></circle>'),
  son: svg('M13 7.5a3.5 3.5 0 0 1 0 5M15.2 5a7 7 0 0 1 0 10', '<path d="M3 7.5h3L10 4v12l-4-3.5H3z"></path>'),
  muet: svg('M13 8l4 4M17 8l-4 4', '<path d="M3 7.5h3L10 4v12l-4-3.5H3z"></path>'),
  fiche: svg('M7 7h6M7 10h6M7 13h4', '<rect x="4" y="2.5" width="12" height="15" rx="1.5"></rect>'),
  aide: svg('M7.8 7.8a2.3 2.3 0 1 1 3.2 2.1c-.7.3-1 .8-1 1.5M10 14.2v.1', '<circle cx="10" cy="10" r="8"></circle>'),
  points: '<svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><circle cx="4" cy="10" r="1.6"></circle><circle cx="10" cy="10" r="1.6"></circle><circle cx="16" cy="10" r="1.6"></circle></svg>',
  croix: svg('M5 5l10 10M15 5L5 15'), bas: svg('M5 8l5 5 5-5'), haut: svg('M5 12l5-5 5 5'),
};
const TITRES = { lieux: 'Lieux', aide: 'Aide', fiche: 'Fiche technique', actions: 'Actions', outils: 'Réglages', reglages: 'Réglages' };
// touches communes à tous les modes ; V, N et E ne sont montrées que là où elles servent
const PARTOUT = [['Ouvrir les lieux', ['M']], ['Action proposée', ['E']], ['Changer de vue', ['V']], ['Jour, nuit, heure', ['N']], ['Aide', ['H']], ['Un cran en arrière', ['Échap']]];

export function createInterface({ canvas, lieux, son, fiche }) {
  const style = document.createElement('style'); style.textContent = CSS; document.head.append(style);
  const lire = v => typeof v === 'function' ? v() : v;
  const el = (balise, classe, texte) => { const n = document.createElement(balise); if (classe) n.className = classe; if (balise === 'button') n.type = 'button'; if (texte != null) n.textContent = texte; return n; };
  const ecrire = (n, v) => { if (n.textContent !== v) n.textContent = v; };
  const attr = (n, a, v) => { v = String(v); if (n.getAttribute(a) !== v) n.setAttribute(a, v); };
  const montrer = (n, oui) => { if (n.hidden === !!oui) n.hidden = !oui; };

  const root = el('div'); root.id = 'ui';
  root.innerHTML = `<div class="ui-viseur" hidden></div>
    <header class="ui-haut"><div class="ui-bloc ui-ou"><button type="button" class="ui-lieu" aria-haspopup="true" aria-expanded="false">${ICONES.roue}<span class="ui-noms"><b></b><span></span></span><kbd>M</kbd></button><div class="ui-mes"></div></div>
      <div class="ui-bloc ui-outils"><button type="button" class="ui-rond" data-o="son"></button><button type="button" class="ui-rond" data-o="fiche" aria-label="Fiche technique" title="Fiche technique">${ICONES.fiche}</button>
      <button type="button" class="ui-rond" data-o="aide" aria-label="Aide et touches (H)" title="Aide et touches (H)">${ICONES.aide}</button><button type="button" class="ui-rond ui-points" data-o="outils" aria-label="Son, aide et fiche technique">${ICONES.points}</button></div></header>
    <div class="ui-alerte" role="status" hidden></div>
    <footer class="ui-bas"><button type="button" class="ui-offre ui-clair" hidden><kbd>E</kbd><span></span></button><div class="ui-msg" role="status" hidden><b></b><span></span></div>
      <div class="ui-bloc ui-barre" role="toolbar" aria-label="Actions"></div><button type="button" class="ui-ouvre">Actions</button></footer>`;
  document.body.append(root);
  const q = c => root.querySelector(c), bLieu = q('.ui-lieu'), nom = q('.ui-noms b'), sous = q('.ui-noms span'), mes = q('.ui-mes'), offre = q('.ui-offre'), msg = q('.ui-msg'), barre = q('.ui-barre'), bOuvre = q('.ui-ouvre'), alerteEl = q('.ui-alerte'), viseur = q('.ui-viseur'), bas = q('.ui-bas');
  const outil = Object.fromEntries([...root.querySelectorAll('[data-o]')].map(b => [b.dataset.o, b]));
  const colonnes = [0, 1, 2].map(() => { const s = el('span'), v = el('b'), l = el('small'); s.append(v, l); mes.append(s); return { s, v, l }; });

  // ------------------------------------------------ écran : ordinateur ou téléphone, doigt ou souris
  const mTel = matchMedia('(max-width:700px),(pointer:coarse) and (max-height:500px)'), mDoigt = matchMedia('(pointer:coarse)');
  const tel = () => mTel.matches;
  const ecran = () => { fermer(); root.classList.toggle('tel', tel()); rafraichir(); };

  // ------------------------------------------------ noms des touches selon le clavier (Z Q S D ou W A S D)
  const AZERTY = { KeyW: 'Z', KeyA: 'Q', KeyQ: 'A', KeyZ: 'W' }; let plan = null;
  navigator.keyboard?.getLayoutMap?.().then(m => { plan = m; }).catch(() => { });
  function touches(codes) { return codes.map(c => !/^Key[A-Z]$/.test(c) ? c : (plan?.get(c) || (/^fr/i.test(navigator.language) && AZERTY[c]) || c.slice(3)).toUpperCase()); }

  // ------------------------------------------------ mode courant
  let page = null, dessus = null, mode = null, dernier = -1e9, vivants = [], barreVive = [], panneau = null, ouvreur = null, cat = null;
  const actions = () => mode?.actions || [], capturee = () => document.pointerLockElement === canvas;
  function courant() { return lire(dessus || page); }
  function tick(m) { page = m; const c = courant(); if (c === mode && performance.now() - dernier < 120) return; rafraichir(); }
  function sur(m) { dessus = m; rafraichir(); return () => { if (dessus === m) { dessus = null; rafraichir(); } }; }

  // un bouton d'action, dans la barre ou dans la feuille du téléphone ; rend la fonction qui le met à jour
  function bouton(a, rang) {
    const b = el('button', rang ? 'ui-rang' : 'ui-act'), n = el('span'), e = el('span');
    if (rang) b.append(n, e); else { if (a.actif) b.append(el('i')); b.append(n); if (a.touche) b.append(el('kbd', '', a.touche)); }
    b.onclick = () => agir(a);
    return [b, () => {
      ecrire(n, lire(rang && a.rang || a.nom)); const on = a.actif ? !!a.actif() : null;
      if (on !== null) attr(b, 'aria-pressed', on); else if (a.reglages) attr(b, 'aria-expanded', panneau?.nom === 'reglages');
      if (rang) ecrire(e, on === null ? '' : (a.etats || ['coupé', 'activé'])[+on]);
    }];
  }
  function agir(a) {
    if (a.reglages) { basculer('reglages'); return; }
    if (!(a.actif && panneau?.nom === 'actions')) fermer();   // sur un téléphone, une bascule laisse la feuille ouverte : on voit son état changer
    a.faire(); rafraichir();
  }
  function sortir() { fermer(); mode?.sortir?.(); rafraichir(); }

  function changer(m) {
    mode = m; if (panneau && ['actions', 'reglages', 'aide'].includes(panneau.nom)) fermer();
    barre.replaceChildren(); barreVive = [];
    for (const a of actions()) { const [b, maj] = bouton(a, false); barre.append(b); barreVive.push(maj); }
    if (m?.sortir) { const b = el('button', 'ui-act ui-sortie', 'Revenir en orbite'); b.append(el('kbd', '', 'Échap')); b.onclick = sortir; barre.append(b); }
    root.classList.toggle('manettes', !!m?.manettes && mDoigt.matches);
  }

  let msgFin = 0;
  function rafraichir() {
    const m = courant(); if (!m || document.body.classList.contains('charge')) return;
    dernier = performance.now(); if (m !== mode) changer(m);
    const T = tel(), lieu = lire(m.lieu), M = lire(m.mesures) || [];
    ecrire(nom, lieu); ecrire(sous, T ? lire(m.court) || M.slice(0, 2).map(x => x.join(' ')).join(', ') : lire(m.parent) || CATS[lire(m.cat)] || '');
    montrer(mes, M.length); colonnes.forEach((c, i) => { montrer(c.s, M[i]); if (M[i]) { ecrire(c.v, M[i][0]); ecrire(c.l, M[i][1]); } });
    attr(bLieu, 'aria-expanded', panneau?.nom === 'lieux');
    for (const o of ['fiche', 'aide', 'outils']) attr(outil[o], 'aria-expanded', panneau?.nom === o);
    { const on = son.lire(), t = on ? 'Couper le son' : 'Activer le son'; if (outil.son.title !== t) { outil.son.title = t; outil.son.setAttribute('aria-label', t); outil.son.innerHTML = on ? ICONES.son : ICONES.muet; } }
    const O = panneau ? null : lire(m.offre); montrer(offre, O); offre.action = O; if (O) ecrire(offre.lastChild, O.nom);
    const passager = performance.now() < msgFin, consigne = panneau || passager ? '' : lire(m.message) || '';
    if (!passager) { ecrire(msg.firstChild, ''); montrer(msg.firstChild, false); ecrire(msg.lastChild, consigne); }
    montrer(msg, passager ? !(panneau && T) : consigne);
    montrer(viseur, m.viseur && capturee());
    for (const f of barreVive) f(); for (const f of vivants) f();
    montrer(barre, barre.childElementCount); montrer(bOuvre, !panneau && barre.childElementCount);
    ecrire(bOuvre, actions().length === 1 && !m.sortir ? lire(actions()[0].nom) : 'Actions');
    const h = Math.round(barre.offsetHeight || 56) + 'px'; if (root.style.getPropertyValue('--barre') !== h) root.style.setProperty('--barre', h);
  }

  // ------------------------------------------------ messages
  function message(texte, duree = 3.8, titre = '') {
    msgFin = texte ? performance.now() + duree * 1000 : 0;
    ecrire(msg.firstChild, titre); montrer(msg.firstChild, titre); ecrire(msg.lastChild, texte || ''); rafraichir();
  }
  function alerte(texte, critique) { if (texte) ecrire(alerteEl, texte); montrer(alerteEl, texte); alerteEl.classList.toggle('crit', !!critique); }

  // ------------------------------------------------ panneaux : un seul ouvert à la fois
  const CATS = { ext: 'Station, extérieur', int: 'Station, intérieur', flotte: 'Flotte', asc: 'Ascenseur spatial', col: 'Colonie' };
  function fermer(rendre) {
    if (!panneau) return;
    const dedans = panneau.el.contains(document.activeElement); panneau.el.remove(); panneau.voile?.remove(); panneau = null; vivants = []; document.body.classList.remove('ui-feuille');
    if (rendre && ouvreur?.isConnected) ouvreur.focus(); else if (dedans) canvas.focus({ preventScroll: true });
    ouvreur = null; rafraichir();
  }
  function basculer(n, depuis = null) { if (panneau?.nom === n) fermer(); else ouvrir(n, depuis); }
  function ouvrir(n, depuis = null) {
    fermer(); if (document.pointerLockElement) document.exitPointerLock();
    const T = tel(), P = el(n === 'lieux' ? 'nav' : 'section', 'ui-panneau p-' + n); P.tabIndex = -1; cat = lire(mode.cat);
    const a = n === 'reglages' ? actions().find(x => x.reglages) : null, titre = a?.titre || TITRES[n]; P.setAttribute('aria-label', titre);
    panneau = { nom: n, el: P }; vivants = []; ouvreur = depuis;
    if (T) { panneau.voile = el('div', 'ui-voile'); panneau.voile.onclick = () => fermer(); root.append(panneau.voile); document.body.classList.add('ui-feuille');
      const t = el('div', 'ui-tete'), x = el('button', 'ui-rond'); x.innerHTML = ICONES.croix; x.setAttribute('aria-label', 'Fermer'); x.onclick = () => fermer(true); t.append(el('h2', '', titre), x); P.append(t); }
    ({ lieux: pLieux, aide: pAide, fiche: pFiche, actions: pActions, outils: pOutils, reglages: p => p.append(reglages(a.reglages)) })[n](P, T);
    root.append(P); if (T || n !== 'reglages') P.focus({ preventScroll: true }); rafraichir();
  }

  function pLieux(P, T) {
    const L = lieux(), corps = el('div', T ? '' : 'ui-groupes'), gauche = T ? null : el('div', 'ui-cats');
    const groupes = (c, dans) => { for (const g of c.groups) { const G = el('div', 'ui-groupe'), I = el('div'); if (g.nom) G.append(el('p', '', g.nom)); G.append(I); dans.append(G);
      for (const i of g.items) { const b = el('button', 'ui-item'); b.append(el('span', '', i.nom)); if (i.touche) b.append(el('kbd', '', i.touche)); b.disabled = !i.go; b.onclick = () => { fermer(); i.go(); rafraichir(); }; I.append(b);
        vivants.push(() => { const ici = lire(mode.cat) === c.id && (lire(mode.ici) || lire(mode.lieu)) === i.nom; b.classList.toggle('ui-clair', ici); if (ici) attr(b, 'aria-current', 'true'); else b.removeAttribute('aria-current'); }); } } };
    const dessiner = () => {
      vivants = []; corps.replaceChildren();
      if (T) for (const c of L) { const D = el('div'), b = el('button', 'ui-rang ui-fort'), on = c.id === cat; b.append(el('span', '', c.nom)); b.insertAdjacentHTML('beforeend', on ? ICONES.haut : ICONES.bas); b.setAttribute('aria-expanded', on);
          b.onclick = () => { cat = on ? null : c.id; dessiner(); rafraichir(); corps.children[L.indexOf(c)].firstChild.focus({ preventScroll: true }); }; D.append(b); if (on) groupes(c, D); corps.append(D); }
      else { for (const b of gauche.children) b.setAttribute('aria-pressed', b.dataset.c === cat); const c = L.find(x => x.id === cat) || L[0]; groupes(c, corps); }
    };
    if (gauche) for (const c of L) { const b = el('button', '', c.nom); b.dataset.c = c.id; b.onclick = () => { cat = c.id; dessiner(); rafraichir(); }; gauche.append(b); }
    if (gauche) P.append(gauche); P.append(corps); dessiner();
  }
  function pAide(P) {
    const liste = (titre, L) => { if (!L.length) return; P.append(el('h2', '', titre)); for (const [quoi, k] of L) { const d = el('div', 'ui-touche'), v = el('span'); d.append(el('span', '', quoi), v);
      if (typeof k === 'string') v.textContent = k; else for (const t of touches(k)) v.append(el('kbd', '', t)); P.append(d); } };
    if (mDoigt.matches || tel()) { liste('Ici', mode.gestes || []); return; }
    const sert = { V: 'KeyV', N: 'KeyN' };
    liste('Ici', mode.aide || []);
    liste('Partout', PARTOUT.filter(([, [t]]) => t === 'E' ? 'offre' in mode : !sert[t] || actions().some(a => a.code === sert[t])));
  }
  function pFiche(P) { P.append(fiche.content.cloneNode(true)); }
  function pActions(P) {
    for (const a of actions()) { if (a.reglages) { P.append(reglages(a.reglages)); continue; } const [b, maj] = bouton(a, true); P.append(b); vivants.push(maj); }
    if (mode.sortir) { const b = el('button', 'ui-rang ui-fort', 'Revenir en orbite'); b.onclick = sortir; P.append(b); }
  }
  function pOutils(P) {
    const rang = (n, etat, f) => { const b = el('button', 'ui-rang'), e = el('span'); b.append(el('span', '', n), e); b.onclick = f; P.append(b); vivants.push(() => ecrire(e, lire(etat))); };
    rang('Son', () => son.lire() ? 'activé' : 'coupé', () => { son.basculer(); rafraichir(); });
    rang('Aide', 'gestes de ce mode', () => ouvrir('aide')); rang('Fiche technique', '', () => ouvrir('fiche'));
  }
  function reglages(R) {
    const d = el('div', 'ui-regl');
    for (const r of R) {
      if (r.type === 'curseur') { const l = el('label'), v = el('output'), i = el('input'); Object.assign(i, { type: 'range', min: r.min, max: r.max, step: r.pas }); i.setAttribute('aria-label', r.nom); let tient = false;
        l.append(el('b', '', r.nom), v); d.append(l, i); i.oninput = () => { tient = true; r.ecrire(+i.value); rafraichir(); }; i.onchange = () => { tient = false; i.blur(); };
        vivants.push(() => { ecrire(v, r.texte()); if (!tient) i.value = r.lire(); }); }
      if (r.type === 'choix') { const c = el('div'); c.setAttribute('role', 'group'); c.setAttribute('aria-label', r.nom); c.append(el('span', 'ui-gris', r.nom)); d.append(c);
        for (const [n, v] of r.choix) { const b = el('button', '', n); b.onclick = () => { r.ecrire(v); rafraichir(); }; c.append(b); vivants.push(() => { const on = r.lire() === v; attr(b, 'aria-pressed', on); b.classList.toggle('ui-clair', on); }); } }
      if (r.type === 'bascule') { const l = el('label', 'ui-gris', r.nom), i = el('input'); i.type = 'checkbox'; l.append(i); d.append(l); i.onchange = () => { r.ecrire(i.checked); i.blur(); rafraichir(); }; vivants.push(() => { i.checked = r.lire(); }); }
    }
    return d;
  }

  // ------------------------------------------------ souris et doigt
  bLieu.onclick = e => basculer('lieux', e.detail ? null : bLieu);
  outil.son.onclick = () => { son.basculer(); rafraichir(); };
  for (const o of ['fiche', 'aide', 'outils']) outil[o].onclick = e => basculer(o, e.detail ? null : outil[o]);
  offre.onclick = () => { const a = offre.action; if (a) { a.faire(); rafraichir(); } };
  bOuvre.onclick = () => { if (actions().length === 1 && !mode.sortir) agir(actions()[0]); else ouvrir('actions'); };
  // un clic rend le clavier à la scène (sinon Espace rappuie sur le bouton) ; au clavier, le bouton garde le focus
  root.addEventListener('click', e => { if (e.detail && !panneau) canvas.focus({ preventScroll: true }); });
  canvas.addEventListener('pointerdown', () => { if (panneau && panneau.nom !== 'reglages') fermer(); });

  // ------------------------------------------------ clavier
  let libere = -1e9; const prises = new Set();
  document.addEventListener('pointerlockchange', () => { if (!capturee()) libere = performance.now(); rafraichir(); });
  // la touche appuyée fait-elle quelque chose ici ? rend ce qu'il faut faire, ou null
  function pour(e) {
    const dedans = root.contains(e.target);
    if (e.code === 'Escape') {
      if (panneau) return () => fermer(true);
      if (capturee() || performance.now() - libere < 400) return null;   // le navigateur a pris cet appui pour libérer la souris
      return mode.sortir ? sortir : mode.cinema ? () => agir(actions()[0]) : null;
    }
    if (dedans && ['Space', 'Enter', 'NumpadEnter'].includes(e.code)) return null;   // le bouton ou le réglage qui a le focus
    if (e.key.toLowerCase() === 'm') return () => basculer('lieux');
    if (e.code === 'KeyH') return () => basculer('aide');
    if (e.code === 'KeyE' && offre.action) return () => { const a = offre.action; fermer(); a.faire(); rafraichir(); };
    if (e.code === 'Enter' && mode.cinema) return () => agir(actions()[0]);
    const a = actions().find(x => x.code === e.code); if (a) return () => agir(a);
    const r = mode.raccourcis?.[e.code]; return r ? () => { fermer(); r(); rafraichir(); } : null;
  }
  addEventListener('keydown', e => {
    if (!mode || document.body.classList.contains('charge') || e.isComposing) return;
    const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    // une touche prise reste prise jusqu'à ce qu'on la lâche : Espace pour passer une arrivée ne doit pas devenir un saut
    if (e.repeat) { if (prises.has(e.code)) stop(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const f = pour(e); if (!f) return;
    prises.add(e.code); stop(); f();
  }, true);
  addEventListener('keyup', e => prises.delete(e.code), true);
  addEventListener('blur', () => prises.clear());
  // dans un panneau, le clavier parcourt le panneau ; sur un bouton de la barre, Espace et Entrée l'actionnent
  root.addEventListener('keydown', e => { if (panneau?.el.contains(e.target) || ['Space', 'Enter', 'NumpadEnter'].includes(e.code)) e.stopPropagation(); });

  mTel.addEventListener('change', ecran); root.classList.toggle('tel', tel());
  addEventListener('resize', () => rafraichir());
  return { el: root, tick, sur, message, alerte, rafraichir, touches, fermer, ouvrir, get doigt() { return mDoigt.matches; }, get panneau() { return panneau?.nom || null; }, get mode() { return mode; } };
}
