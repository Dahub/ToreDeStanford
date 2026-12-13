// ============================================================================
//  Navigation par lieux : un menu déroulant par lieu (station extérieur, intérieur, flotte, ascenseur, colonie),
//  chacun avec ses sous-lieux ; sur petit écran, un seul menu groupé par lieu.
//
//  createNav({ places, parent }) → { el, refresh(places), setCurrent(id) }
//    places = [{ id, nom, court?, groups: [{ nom|null, items: [{ nom, go() }] }] }]
//  Choisir une entrée appelle son go() ; le menu revient ensuite sur le nom du lieu.
// ============================================================================
const CSS = `
#nav{position:fixed;right:20px;top:74px;z-index:45;display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;max-width:calc(100vw - 40px);
  opacity:0;pointer-events:none;transition:opacity 1.2s .6s}
body.free #nav{opacity:1;pointer-events:auto}
body.inside #nav{top:140px}body.inside.m-descent #nav{top:170px}body.inside.m-fly #nav{top:156px}body.inside.m-descent.sf-on #nav,body.sf-on #nav{top:84px}
#nav select{font:inherit;font-size:13px;color:var(--ink,#e8eef3);background:var(--panel,rgba(6,12,18,.72));border:1px solid #24394a;border-radius:999px;
  padding:0 30px 0 14px;min-height:40px;cursor:pointer;max-width:220px;appearance:none;-webkit-appearance:none;
  background-image:linear-gradient(45deg,transparent 50%,#9fb3c3 50%),linear-gradient(135deg,#9fb3c3 50%,transparent 50%);
  background-position:calc(100% - 17px) 52%,calc(100% - 12px) 52%;background-size:5px 5px,5px 5px;background-repeat:no-repeat}
#nav select:hover{border-color:var(--acc,#5fd0e8)}#nav select:focus-visible{outline:2px solid var(--acc,#5fd0e8);outline-offset:2px}
#nav select.on{background-color:#0d3442;border-color:var(--acc,#5fd0e8)}
#nav select.per{width:132px}
#nav select option,#nav select optgroup{background:#0b1620;color:#e8eef3}
#nav .one{display:none}
@media(max-width:900px){#nav .per{display:none}#nav .one{display:block;max-width:none;width:100%}#nav{left:12px;right:12px;max-width:none}}
@media(max-width:700px){#nav .one{min-height:44px;font-size:14px}}
/* the colony moves its own bar to the top when walking on a phone (surface/interface.js) */
@media(max-width:640px){body.sf-on:has(.sfui.walking) #nav{top:142px}}`;

export function createNav({ places, parent = document.body }) {
  const st = document.createElement('style'); st.textContent = CSS; document.head.append(st);
  const el = document.createElement('nav'); el.id = 'nav'; el.setAttribute('aria-label', 'Lieux'); parent.append(el);
  let P = places, cur = null, one = null, per = [];
  const opt = (v, t) => { const o = document.createElement('option'); o.value = v; o.textContent = t; return o; };
  function pick(pi, gi, ii) { const it = P[pi] && P[pi].groups[gi] && P[pi].groups[gi].items[ii]; if (it) it.go(); }
  function onChange(e) { const v = e.target.value; e.target.value = ''; e.target.blur(); if (!v) return; const [pi, gi, ii] = v.split('.').map(Number); pick(pi, gi, ii); }
  function build() {
    el.textContent = ''; per = [];
    // grand écran : un menu par lieu
    P.forEach((p, pi) => {
      const s = document.createElement('select'); s.className = 'per'; s.dataset.id = p.id;
      s.setAttribute('aria-label', p.nom + ' : choisir un lieu'); s.append(opt('', p.court || p.nom));
      p.groups.forEach((g, gi) => {
        const box = g.nom ? document.createElement('optgroup') : s; if (g.nom) { box.label = g.nom; s.append(box); }
        g.items.forEach((it, ii) => box.append(opt(`${pi}.${gi}.${ii}`, it.nom)));
      });
      s.onchange = onChange; el.append(s); per.push(s);
    });
    // petit écran : un seul menu, groupé par lieu
    one = document.createElement('select'); one.className = 'one'; one.setAttribute('aria-label', 'Aller à un lieu');
    one.append(opt('', 'Lieux…'));
    P.forEach((p, pi) => p.groups.forEach((g, gi) => {
      const og = document.createElement('optgroup'); og.label = g.nom ? p.nom + ' · ' + g.nom : p.nom; one.append(og);
      g.items.forEach((it, ii) => og.append(opt(`${pi}.${gi}.${ii}`, it.nom)));
    }));
    one.onchange = onChange; el.append(one);
    setCurrent(cur, true);
  }
  function setCurrent(id, force = false) {
    if (id === cur && !force) return; cur = id;
    per.forEach(s => s.classList.toggle('on', s.dataset.id === id));
    const p = P.find(p => p.id === id); one.options[0].textContent = p ? 'Lieux · ' + p.nom : 'Lieux…';
  }
  build();
  return { el, refresh(places) { P = places; build(); }, setCurrent };
}
