// ============================================================================
//  Ashar IV : interface de la surface (boutons, heure, tempête, cadran d'arrivée).
//  createSurfaceUI(S, { root, onBack, arrivalCtx, stats }) → { update(dt), dispose(), el }
//  Tout est rangé sous .sfui (styles et ids préfixés) : aucun conflit avec la page hôte.
// ============================================================================
const CSS = `
.sfui{position:absolute;inset:0;pointer-events:none;color:#f1e9e1;font:15px/1.45 Sora,system-ui,sans-serif;z-index:5;
  --acc:#f0a868;--panel:rgba(18,12,9,.72);--line:#4a3427;--mute:#c9b8a8}
.sfui *{box-sizing:border-box;min-width:0}
.sfui button,.sfui select,.sfui input{pointer-events:auto}
.sfui button,.sfui select{font:inherit;font-size:13px;color:#f1e9e1;background:var(--panel);border:1px solid var(--line);border-radius:999px;padding:0 14px;min-height:40px;cursor:pointer;transition:border-color .2s,background .2s;backdrop-filter:blur(6px)}
.sfui button:hover,.sfui select:hover{border-color:var(--acc)}
.sfui button:focus-visible,.sfui select:focus-visible,.sfui input:focus-visible{outline:2px solid var(--acc);outline-offset:2px}
.sfui button[aria-pressed="true"]{background:#4a2a16;border-color:var(--acc)}
.sf-title{position:absolute;left:16px;top:calc(14px + env(safe-area-inset-top));text-shadow:0 1px 8px rgba(0,0,0,.6)}
.sf-title h1{margin:0;font-size:18px;font-weight:600}.sf-title p{margin:2px 0 0;color:var(--mute);font-size:12px}
.sf-read{position:absolute;right:16px;top:calc(14px + env(safe-area-inset-top));text-align:right;font-size:12px;color:var(--mute);font-variant-numeric:tabular-nums;text-shadow:0 1px 8px rgba(0,0,0,.6);line-height:1.55}
.sf-read b{color:#f1e9e1;font-weight:600;font-size:14px}
.sf-arr{position:absolute;left:50%;bottom:110px;transform:translateX(-50%);display:none;flex-direction:column;align-items:center;gap:10px;text-align:center}
.sf-arr .g{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:10px 18px;font-variant-numeric:tabular-nums}
.sf-arr .g b{font-size:22px;font-weight:600}.sf-arr .g span{color:var(--mute);font-size:12px;display:block}
.sfui.arriving .sf-arr{display:flex}
.sf-dock{position:absolute;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom));display:flex;flex-wrap:wrap;gap:8px;justify-content:center;align-items:center}
.sf-grp{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.sf-time{display:flex;align-items:center;gap:8px;background:var(--panel);border:1px solid var(--line);border-radius:999px;padding:0 6px 0 14px;min-height:40px;pointer-events:auto}
.sf-time label{font-size:12px;color:var(--mute);white-space:nowrap;font-variant-numeric:tabular-nums}
.sf-time input{width:120px;accent-color:var(--acc)}
.sfui .sf-time button{min-height:30px;padding:0 10px}
.sf-hint{position:absolute;left:16px;bottom:64px;color:var(--mute);font-size:12px;max-width:min(420px,60vw);text-shadow:0 1px 8px rgba(0,0,0,.7)}
.sfui:not(.has-back) .sf-back{display:none}
.sf-cross{position:absolute;left:50%;top:50%;width:6px;height:6px;margin:-3px 0 0 -3px;border-radius:50%;background:rgba(255,255,255,.85);box-shadow:0 0 0 1px rgba(0,0,0,.35);display:none}
.sf-prompt{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);background:var(--panel);border:1px solid var(--line);border-radius:999px;padding:10px 20px;font-size:14px;opacity:0;transition:opacity .4s}
.sfui.free .sf-prompt{opacity:1}.sfui.locked .sf-cross{display:block}
@media (pointer:coarse){.sf-prompt{display:none}}
@media (max-width:640px){
  .sf-title h1{font-size:15px}.sf-title p{display:none}.sf-read{font-size:11px}.sf-read b{font-size:12px}
  .sf-dock{gap:6px;left:8px;right:8px;bottom:calc(8px + env(safe-area-inset-bottom))}
  .sfui button,.sfui select{min-height:38px;padding:0 11px;font-size:12px}
  .sf-time input{width:84px}.sf-hint{display:none}
  .sf-arr{bottom:196px}.sf-arr .g b{font-size:18px}
  .sfui.walking .sf-dock{bottom:auto;top:calc(52px + env(safe-area-inset-top));justify-content:flex-start}
  .sfui.walking .sf-time,.sfui.walking .sf-read{display:none}
}`;

const HINTS = {
  arrival: 'Fin de la descente le long du câble. Clic ou glisser pour regarder autour de la cabine.',
  orbit: 'Glisser : tourner · clic droit ou deux doigts : déplacer · molette ou pincer : zoom · ZQSD/flèches : avancer · F : voler librement',
  // mêmes commandes que l'anneau de la station
  walk: 'Clic pour piloter la vue · ZQSD ou WASD pour avancer · Maj pour courir · Espace pour sauter · F pour voler · Échap pour libérer la souris',
  fly: 'Clic pour piloter la vue · ZQSD ou WASD pour avancer · Maj pour accélérer · Espace et C pour monter, descendre · F pour marcher · Échap pour libérer la souris',
};

export function createSurfaceUI(S, { root, onBack = null, arrivalCtx = null, stats = true } = {}) {
  const st = document.createElement('style'); st.textContent = CSS; document.head.append(st);
  const el = document.createElement('div'); el.className = 'sfui' + (onBack ? ' has-back' : '');
  el.innerHTML = `
    <div class="sf-title"><h1>Ashar IV · Port-Ancre</h1><p>Colonie minière au pied de l'ascenseur spatial</p></div>
    <div class="sf-read"></div>
    <div class="sf-arr"><div class="g"><b class="sf-alt">—</b><span class="sf-sub">altitude</span></div><button type="button" class="sf-skip">Passer l'arrivée</button></div>
    <div class="sf-cross"></div><div class="sf-prompt">Clic pour regarder autour</div>
    <div class="sf-hint"></div>
    <div class="sf-dock">
      <div class="sf-grp">
        <button type="button" class="sf-back">Revenir à la station</button>
        <button type="button" class="sf-walk" aria-pressed="false">Marcher (F)</button>
        <button type="button" class="sf-fly" aria-pressed="false">Voler (F)</button>
        <button type="button" class="sf-orbit" aria-pressed="false">Vue orbitale</button>
        <button type="button" class="sf-again">Revoir l'arrivée</button>
        <select class="sf-view" aria-label="Aller à">
          <option value="">Aller à…</option><option value="tour">Tour d'ancrage</option><option value="ville">Ville</option><option value="mine">Mine du cratère</option>
          <option value="astroport">Astroport</option><option value="centrale">Centrale à fusion</option><option value="ensemble">Vue d'ensemble</option>
        </select>
      </div>
      <div class="sf-time">
        <label class="sf-hlab">—</label><input class="sf-hour" type="range" min="0" max="4" step="0.01" aria-label="Heure locale">
        <button type="button" class="sf-speed" title="Vitesse du temps">×60</button>
        <button type="button" class="sf-storm" aria-pressed="false">Tempête</button>
      </div>
    </div>`;
  root.append(el);
  const q = c => el.querySelector('.sf-' + c);
  const fmt = n => Math.round(n).toLocaleString('fr-FR');
  const hh = h => { const H = Math.floor(h), m = Math.floor((h - H) * 60); return `${H} h ${String(m).padStart(2, '0')}`; };
  const phase = h => h < 0.9 || h > 3.1 ? 'nuit' : h < 1.1 ? 'aube' : h > 2.9 ? 'crépuscule' : 'jour';
  const speeds = [1, 60, 600, 0]; let si = 1, storm = false;
  q('speed').onclick = () => { si = (si + 1) % speeds.length; S.setTimeScale(speeds[si]); q('speed').textContent = speeds[si] ? '×' + speeds[si] : 'pause'; };
  q('storm').onclick = () => { storm = !storm; S.setStorm(storm); q('storm').setAttribute('aria-pressed', storm); };
  q('hour').oninput = e => S.setHour(+e.target.value);
  q('orbit').onclick = () => S.setMode('orbit');
  q('walk').onclick = () => S.setMode('walk');
  q('fly').onclick = () => S.setMode('fly');
  // le bouton cliqué rend le clavier aux déplacements (sinon Espace le rappuie), le curseur de l'heure aussi
  el.addEventListener('click', e => { const b = e.target.closest('button'); if (b) b.blur(); });
  q('hour').addEventListener('change', e => e.target.blur());
  q('again').onclick = () => arrivalCtx ? S.arriveFrom(arrivalCtx) : S.arrive();
  q('skip').onclick = () => S.skipArrival();
  q('back').onclick = () => onBack && onBack();
  q('view').onchange = e => { if (e.target.value) S.goTo(e.target.value); e.target.value = ''; e.target.blur(); };
  const onKey = e => { if (e.code === 'Enter' && S.state.mode === 'arrival') S.skipArrival(); };
  addEventListener('keydown', onKey);
  // l'aide se pose juste au-dessus de la barre du bas, qui passe sur une ou deux lignes selon la largeur
  const dock = el.querySelector('.sf-dock'), hint = q('hint');
  const placeHint = () => { hint.style.bottom = Math.max(64, el.clientHeight - dock.offsetTop + 8) + 'px'; };
  const ro = new ResizeObserver(placeHint); ro.observe(dock); ro.observe(el); placeHint();
  let fps = 60, lastMode = '', hudT = 0;
  function update(dt) {
    fps += (1 / Math.max(dt, 1e-3) - fps) * 0.05; hudT += dt;
    if (hudT < 0.15) return; hudT = 0;
    const s = S.state;
    const m = s.mode === 'walk' && s.fly ? 'fly' : s.mode;
    el.classList.toggle('locked', s.locked); el.classList.toggle('free', !s.locked && !s.flying && s.mode === 'walk');
    if (m !== lastMode) { lastMode = m; el.classList.toggle('arriving', s.mode === 'arrival'); el.classList.toggle('walking', s.mode === 'walk');
      q('orbit').setAttribute('aria-pressed', s.mode === 'orbit'); q('walk').setAttribute('aria-pressed', m === 'walk'); q('fly').setAttribute('aria-pressed', m === 'fly'); q('hint').textContent = HINTS[m] || ''; }
    if (s.arrival) { q('alt').textContent = fmt(s.alt) + ' m';
      q('sub').textContent = `altitude · ${fmt(s.speed * 3.6)} km/h${s.arrival.warp > 1.05 ? ' · temps ×' + fmt(s.arrival.warp) : ''} · arrivée dans ${Math.ceil(s.arrival.left)} s`; }
    if (document.activeElement !== q('hour')) q('hour').value = s.hour.toFixed(2);
    q('hlab').textContent = hh(s.hour) + ' · ' + phase(s.hour);
    q('read').innerHTML = `<b>${s.storm ? 'Tempête de poussière' : '−41 °C · 0,3 bar CO₂/N₂'}</b><br>gravité 0,63 g · jour de 4 h` +
      (s.mode === 'walk' ? `<br>${s.fly ? 'En vol · ' : ''}${s.alt < 2.2 ? 'Au sol' : 'Altitude ' + fmt(s.alt) + ' m'}` : '') +
      (stats ? `<br>${fmt(fps)} i/s · ${fmt(s.calls)} appels · ${(s.tris / 1e6).toFixed(2)} M tri` : '');
  }
  function dispose() { removeEventListener('keydown', onKey); ro.disconnect(); el.remove(); st.remove(); }
  return { update, dispose, el };
}
