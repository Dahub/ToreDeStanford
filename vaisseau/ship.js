// ============================================================================
//  ASTRÉE — remorqueur interplanétaire à propulsion par fusion (design original)
//  Compagnie de Transit d'Ashar · immatriculation CTA-1147
//
//  Module ES autonome : buildShip({THREE, ANISO, onProgress}) → {group, update(t), dispose()}
//  · version détaillée : modèle Blender (blender/astree.py → modeles/astree.glb), substitué par astree-modele.js ;
//    il reprend les matériaux d'ici (variant) et laisse en place feux, panache et colonne de plasma
//  · unités : mètres ; axe long = +Z (proue en +Z, tuyère en −Z) ; longueur ≈ 1 000 m
//  · origine ≈ centre de masse (réservoirs pleins)
//  · uniquement MeshStandardMaterial (PBR) ; feux, hublots, plasma en émissif HDR (bloom)
//  · géométrie fusionnée par matériau + InstancedMesh ; LOD (THREE.LOD) sur les greebles
//  · textures : photos CC0 Poly Haven (tex/*.jpg) en détail + textures procédurales (canvas)
//    pour la peinture, les panneaux, l'usure, les marquages et les hublots
// ============================================================================

import { NOEUDS } from '../rendu.js';
const VT = NOEUDS ? await import('./vaisseau-tsl.js') : null;
export const SHIP_INFO = {
  name: 'Astrée', registry: 'CTA-1147', length: 1000,
  spinRadius: 72, spinRPM: 0, // rempli plus bas
};

function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

const LABELS = ['CTA-1147', 'ASTRÉE', 'NE PAS MARCHER', 'ACCÈS EVA', 'PURGE H₂', 'ATTENTION · PRESSION', 'ANCRAGE', 'CÂBLE 400 V',
  'POINT DE LEVAGE', 'INSPECTION 2214', 'ÉVENT', '▲ AVANT', 'VANNE 12-B', 'NE PAS PERCER', 'MASSE', 'TRAPPE 7'];

export function buildShip({ THREE, ANISO = 8, onProgress = () => { }, texBase } = {}) {
  if (!THREE) throw new Error('buildShip : THREE est requis');
  const TAU = Math.PI * 2, V3 = (x, y, z) => new THREE.Vector3(x, y, z);
  const base = texBase || new URL('./tex/', import.meta.url).href;
  const rnd = mulberry32(1147);
  const pick = (r, a) => a[Math.floor(r() * a.length)];
  const own = { geo: new Set(), mat: new Set(), tex: new Set() };
  const S = 64;          // mètres par unité d'UV (matériaux tuilés)
  const DET = 16;        // répétitions du détail photo par unité d'UV (≈ 4 m)
  const progress = (p, m) => { try { onProgress(p, m); } catch (e) { } };
  progress(0.02, 'Textures procédurales');

  // ------------------------------------------------------------------ textures photo (CC0)
  const loader = new THREE.TextureLoader();
  const photo = {}, photoClones = {};
  let nLoaded = 0, resolveReady;
  const ready = new Promise(r => (resolveReady = r));
  const PHOTOS = ['hull', 'worn', 'ribbed', 'corrug'].flatMap(n => [n + '_arl', n + '_nor']);
  const group = new THREE.Group(); group.name = 'Astree'; group.visible = false;
  const onPhoto = (name) => {
    (photoClones[name] || []).forEach(t => (t.needsUpdate = true));
    nLoaded++; progress(0.6 + 0.4 * nLoaded / PHOTOS.length, 'Textures photo');
    if (nLoaded === PHOTOS.length) { group.visible = true; progress(1, 'Prêt'); resolveReady(); }
  };
  for (const n of PHOTOS) {
    const t = loader.load(base + n + '.jpg', () => onPhoto(n), undefined, (e) => { console.warn('Astrée : texture manquante', n, e); onPhoto(n); });
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = ANISO; t.colorSpace = THREE.NoColorSpace;
    photo[n] = t; photoClones[n] = []; own.tex.add(t);
  }
  const photoRep = (name, rx, ry) => { const t = photo[name].clone(); t.repeat.set(rx, ry); photoClones[name].push(t); own.tex.add(t); return t; };

  // ------------------------------------------------------------------ canvas helpers
  const cnv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const ctex = (c, srgb) => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = ANISO; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; own.tex.add(t); return t; };
  const rep = (t, rx, ry) => { const c = t.clone(); c.repeat.set(rx, ry); c.needsUpdate = true; own.tex.add(c); return c; };
  const gray = v => { const c = Math.max(0, Math.min(255, v * 255 | 0)); return `rgb(${c},${c},${c})`; };
  const css = (c, a = 1) => `rgba(${c[0] * 255 | 0},${c[1] * 255 | 0},${c[2] * 255 | 0},${a})`;

  // tileable value-noise fbm (bx, by = cellules de base ; ridged = plis)
  function fbmField(N, bx, by, oct, seed, ridged = false) {
    const r = mulberry32(seed), out = new Float32Array(N * N); let amp = 1, tot = 0;
    for (let o = 0; o < oct; o++) {
      const cx = bx << o, cy = by << o, grid = new Float32Array(cx * cy); for (let i = 0; i < grid.length; i++) grid[i] = r();
      for (let y = 0; y < N; y++) {
        const fy = y / N * cy, y0 = Math.floor(fy), ty = fy - y0, sy = ty * ty * (3 - 2 * ty), y1 = (y0 + 1) % cy;
        for (let x = 0; x < N; x++) {
          const fx = x / N * cx, x0 = Math.floor(fx), tx = fx - x0, sx = tx * tx * (3 - 2 * tx), x1 = (x0 + 1) % cx;
          const a = grid[y0 * cx + x0], b = grid[y0 * cx + x1], c = grid[y1 * cx + x0], d = grid[y1 * cx + x1];
          let v = (a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sy;
          if (ridged) v = Math.pow(1 - Math.abs(2 * v - 1), 2);
          out[y * N + x] += amp * v;
        }
      }
      tot += amp; amp *= 0.5;
    }
    for (let i = 0; i < out.length; i++) out[i] /= tot;
    return out;
  }
  // field → canvas (N+1 px, bord recopié pour un agrandissement raccordable)
  function fieldCanvas(f, N, fn) {
    const c = cnv(N + 1, N + 1), g = c.getContext('2d'), id = g.createImageData(N + 1, N + 1);
    for (let y = 0; y <= N; y++) for (let x = 0; x <= N; x++) {
      const v = f[(y % N) * N + (x % N)], o = (y * (N + 1) + x) * 4, p = fn(v);
      id.data[o] = p[0]; id.data[o + 1] = p[1]; id.data[o + 2] = p[2]; id.data[o + 3] = p[3] ?? 255;
    }
    g.putImageData(id, 0, 0); return c;
  }
  const drawField = (g, fc, N, W, H) => { g.imageSmoothingEnabled = true; g.drawImage(fc, 0.5, 0.5, N, N, 0, 0, W, H); };

  function hazard(g, x, y, w, h, step = 16) {
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    g.fillStyle = '#d9b21c'; g.fillRect(x, y, w, h); g.fillStyle = '#16161a';
    for (let s = x - h * 2; s < x + w + h; s += step * 2) { g.beginPath(); g.moveTo(s, y + h); g.lineTo(s + step, y + h); g.lineTo(s + step + h, y); g.lineTo(s + h, y); g.fill(); }
    g.restore();
  }
  function emblem(g, cx, cy, R, fg, bg) { // logo inventé : anneau, croissant, chevron
    g.save(); g.lineWidth = R * 0.11; g.strokeStyle = fg; g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.stroke();
    g.fillStyle = fg; g.beginPath(); g.arc(cx, cy, R * 0.68, 0, TAU); g.fill();
    g.fillStyle = bg; g.beginPath(); g.arc(cx + R * 0.26, cy - R * 0.12, R * 0.6, 0, TAU); g.fill();
    g.fillStyle = fg; g.beginPath(); g.moveTo(cx - R * 0.15, cy + R * 0.55); g.lineTo(cx + R * 0.62, cy - R * 0.5); g.lineTo(cx + R * 0.2, cy + R * 0.05); g.closePath(); g.fill();
    g.restore();
  }

  // ------------------------------------------------------------------ panneaux (espace 2048 px ↔ 64 m, 32 px/m)
  function makePanels(W, H, r, o = {}) {
    const U = 32, P = [], hs = o.hs || [2, 2, 3, 3, 4, 6], ws = o.ws || [2, 3, 4, 4, 5, 6, 8];
    let y = 0;
    while (y < H) {
      let h = U * pick(r, hs); if (H - (y + h) < U * 1.5) h = H - y;
      let x = 0;
      while (x < W) {
        let w = U * pick(r, ws); if (W - (x + w) < U * 1.5) w = W - x;
        const k = r(), p = {
          x, y, w, h, l: r(), l2: r(), hz: 0.42 + r() * 0.16, rivet: r() < 0.6, stripe: r() < 0.03,
          kind: k < 0.015 ? 'dark' : k < 0.035 ? 'bare' : k < 0.045 ? 'accent' : k < 0.11 ? 'fresh' : 'std',
          label: r() < (o.label ?? 0.05) ? pick(r, LABELS) : null, ports: [], leds: [],
        };
        if (w > 60 && h > 60 && r() < 0.14) { const hw = Math.min(w - 28, 34 + r() * 60), hh = Math.min(h - 28, 30 + r() * 40); p.hatch = [x + 14 + (w - 28 - hw) * r(), y + 14 + (h - 28 - hh) * r(), hw, hh]; }
        if (r() < (o.win || 0)) { // rangée de hublots
          const s = o.portS || 13, st = s * 2, yy = y + h / 2 - s / 2;
          for (let xx = x + 12; xx + s < x + w - 8; xx += st) p.ports.push([xx, yy, s, r() < (o.lit ?? 0.65) ? 0.45 + r() * 0.55 : 0, r()]);
        }
        if (r() < (o.led || 0)) p.leds.push([x + 10 + r() * (w - 20), y + 8 + r() * (h - 16), r() < 0.5 ? 0 : 1]);
        P.push(p); x += w;
      }
      y += h;
    }
    return P;
  }
  function panelRGB(p, light) {
    if (light) switch (p.kind) {
      case 'dark': return [0.40, 0.42, 0.45];
      case 'bare': return [0.58, 0.59, 0.61];
      case 'accent': return p.l < 0.5 ? [0.72, 0.42, 0.16] : [0.50, 0.21, 0.15];
      case 'fresh': return [0.88, 0.88, 0.86];
      default: { const l = 0.70 + p.l * 0.12, w = (p.l2 - 0.5) * 0.05; return [l + w, l, l - w * 1.4]; }
    }
    switch (p.kind) {
      case 'dark': return [0.08, 0.085, 0.09];
      case 'bare': return [0.42, 0.42, 0.43];
      case 'accent': return p.l < 0.6 ? [0.78, 0.58, 0.10] : [0.55, 0.18, 0.12];
      case 'fresh': return [0.30, 0.31, 0.32];
      default: { const l = 0.15 + p.l * 0.09, w = (p.l2 - 0.5) * 0.03; return [l + w, l + w * 0.3, l + 0.012]; }
    }
  }
  function panelRM(p, light) { // [rugosité, métal]
    if (light) switch (p.kind) { case 'bare': return [0.32, 0.85]; case 'dark': return [0.5, 0.2]; case 'fresh': return [0.36, 0.1]; case 'accent': return [0.5, 0.08]; default: return [0.45 + p.l2 * 0.2, 0.1 + p.l * 0.1]; }
    switch (p.kind) { case 'bare': return [0.35, 0.9]; case 'accent': return [0.5, 0.12]; case 'dark': return [0.7, 0.3]; default: return [0.48 + p.l2 * 0.22, 0.4 + p.l * 0.35]; }
  }
  function drawPanels(g, P, mode, light) {
    for (const p of P) {
      const { x, y, w, h } = p;
      if (mode === 'col') {
        g.fillStyle = css(panelRGB(p, light)); g.fillRect(x, y, w, h);
        g.strokeStyle = light ? 'rgba(70,64,56,0.10)' : 'rgba(0,0,0,0.22)'; g.lineWidth = 10; g.strokeRect(x + 5, y + 5, w - 10, h - 10);
        if (p.hatch) { const [hx, hy, hw, hh] = p.hatch; g.strokeStyle = light ? 'rgba(60,60,60,0.6)' : 'rgba(0,0,0,0.65)'; g.lineWidth = 2; g.strokeRect(hx, hy, hw, hh); g.fillStyle = light ? 'rgba(60,60,60,0.5)' : 'rgba(160,160,160,0.4)'; g.fillRect(hx + hw / 2 - 7, hy + 5, 14, 3); g.fillRect(hx + hw / 2 - 7, hy + hh - 8, 14, 3); }
        if (p.stripe) hazard(g, x + 8, y + h - 22, Math.min(w - 16, 120), 14, 8);
        if (p.label) { g.fillStyle = light ? 'rgba(38,38,40,0.78)' : 'rgba(225,205,120,0.8)'; g.font = 'bold 15px Arial, sans-serif'; g.textBaseline = 'top'; g.fillText(p.label, x + 12, y + 10, w - 24); }
        for (const [px, py, s] of p.ports) { g.fillStyle = '#2b2d30'; g.fillRect(px - 2, py - 2, s + 4, s + 4); g.fillStyle = '#0b0d10'; g.fillRect(px, py, s, s); }
        for (const [lx, ly] of p.leds) { g.fillStyle = '#222'; g.fillRect(lx - 3, ly - 3, 6, 6); }
      } else if (mode === 'bump') {
        g.fillStyle = gray(p.hz); g.fillRect(x, y, w, h);
        if (p.hatch) { const [hx, hy, hw, hh] = p.hatch; g.strokeStyle = gray(0.15); g.lineWidth = 3; g.strokeRect(hx, hy, hw, hh); }
        for (const [px, py, s] of p.ports) { g.fillStyle = gray(0.85); g.fillRect(px - 3, py - 3, s + 6, s + 6); g.fillStyle = gray(0.2); g.fillRect(px, py, s, s); }
      } else if (mode === 'rm') {
        const [ro, me] = panelRM(p, light); g.fillStyle = `rgb(0,${ro * 255 | 0},${me * 255 | 0})`; g.fillRect(x, y, w, h);
        for (const [px, py, s] of p.ports) { g.fillStyle = 'rgb(0,10,0)'; g.fillRect(px, py, s, s); }
      } else if (mode === 'emi') {
        for (const [px, py, s, b, t] of p.ports) if (b > 0) { g.fillStyle = t < 0.8 ? `rgb(${255 * b | 0},${205 * b | 0},${150 * b | 0})` : `rgb(${190 * b | 0},${220 * b | 0},${255 * b | 0})`; g.fillRect(px + 1, py + 1, s - 2, s - 2); }
        for (const [lx, ly, c] of p.leds) { g.fillStyle = c ? '#ff3020' : '#30ff60'; g.fillRect(lx - 2, ly - 2, 4, 4); }
      }
    }
    if (mode === 'emi') return;
    g.strokeStyle = mode === 'col' ? (light ? 'rgba(40,40,42,0.5)' : 'rgba(0,0,0,0.85)') : mode === 'bump' ? '#000' : 'rgb(0,235,40)';
    g.lineWidth = mode === 'bump' ? 4 : 2.5;
    for (const p of P) g.strokeRect(p.x, p.y, p.w, p.h);
    if (mode === 'rm') return;
    g.fillStyle = mode === 'col' ? (light ? 'rgba(85,85,85,0.6)' : 'rgba(130,130,130,0.35)') : gray(0.9);
    for (const p of P) if (p.rivet) for (let x = p.x + 8; x < p.x + p.w - 4; x += 12) { g.fillRect(x, p.y + 5, 2.5, 2.5); g.fillRect(x, p.y + p.h - 7.5, 2.5, 2.5); }
  }
  // salissures : bruit fbm multiplié + coulures anisotropes
  const grimeA = fieldCanvas(fbmField(256, 4, 4, 5, 77), 256, v => { const c = 255 * (0.74 + 0.26 * Math.min(1, v * 1.25)); return [c, c * 0.985, c * 0.965]; });
  const grimeB = fieldCanvas(fbmField(256, 24, 3, 3, 78), 256, v => { const c = 255 * (0.86 + 0.14 * v); return [c, c, c]; });
  function grime(g, W, H, strength = 1) {
    g.save(); g.globalCompositeOperation = 'multiply'; g.globalAlpha = strength;
    drawField(g, grimeA, 256, W, H); drawField(g, grimeB, 256, W, H); g.restore();
  }

  // tuile complète : couleur / relief / rugosité-métal / émissif
  function buildTile(light, seed, o, colSize) {
    const r = mulberry32(seed), P = makePanels(2048, 2048, r, o), out = {};
    for (const [mode, size] of [['col', colSize], ['bump', 1024], ['rm', 1024], ['emi', 1024]]) {
      const c = cnv(size, size), g = c.getContext('2d'), k = size / 2048;
      g.setTransform(k, 0, 0, k, 0, 0);
      if (mode === 'emi') { g.fillStyle = '#000'; g.fillRect(0, 0, 2048, 2048); }
      drawPanels(g, P, mode, light);
      if (mode === 'col') grime(g, 2048, 2048, light ? 1 : 0.7);
      out[mode] = ctex(c, mode === 'col' || mode === 'emi');
    }
    return out;
  }
  const tLight = buildTile(true, 11, { win: 0.06, label: 0.06 }, 2048);
  const tHab = buildTile(true, 23, { win: 0.5, lit: 0.72, label: 0.03, hs: [2, 3, 3, 4] }, 1024);
  const tDark = buildTile(false, 37, { label: 0.04, led: 0.05 }, 1024);
  progress(0.2, 'Livrée et marquages');

  // ------------------------------------------------------------------ livrée (atlas unique 2048)
  const LV = {
    cmd: [0, 0, 2048, 488],
    hab: i => [0, 496 + i * 220, 2048, 212],
    sec: i => [i * 256, 1376, 256, 128],
    tank: i => [(i % 2) * 1024, 1512 + Math.floor(i / 2) * 108, 1024, 104],
    haz: [0, 1836, 2048, 104],
    stripes: [0, 1948, 1024, 100],
    plain: [1024, 1948, 1024, 100],
  };
  const lvPanels = new Map();
  const NAVY = '#1c2838', TEAL = '#2b6672';
  function drawLivery(g, mode, k) {
    g.setTransform(k, 0, 0, k, 0, 0);
    if (mode === 'emi') { g.fillStyle = '#000'; g.fillRect(0, 0, 2048, 2048); }
    const region = (key, R, light, o, fn) => {
      if (!lvPanels.has(key)) lvPanels.set(key, makePanels(R[2], R[3], mulberry32(key.length * 977 + R[1] * 13 + R[0]), o));
      g.save(); g.beginPath(); g.rect(R[0], R[1], R[2], R[3]); g.clip(); g.translate(R[0], R[1]);
      drawPanels(g, lvPanels.get(key), mode, light);
      if (mode === 'col') grime(g, R[2], R[3], light ? 0.8 : 0.6);
      fn && fn(R[2], R[3]); g.restore();
    };
    const txt = (s, x, y, px, col, rm = 0.32) => {
      g.font = `bold ${px}px "Arial Narrow", Arial, sans-serif`; g.textBaseline = 'top';
      if (mode === 'col') { g.fillStyle = col; g.fillText(s, x, y); }
      else if (mode === 'rm') { g.fillStyle = `rgb(0,${rm * 255 | 0},20)`; g.fillText(s, x, y); }
    };
    const band = (x, y, w, h, col, ro = 0.4) => { if (mode === 'col') { g.fillStyle = col; g.fillRect(x, y, w, h); } else if (mode === 'rm') { g.fillStyle = `rgb(0,${ro * 255 | 0},20)`; g.fillRect(x, y, w, h); } };
    const haz = (x, y, w, h) => { if (mode === 'col') hazard(g, x, y, w, h); else if (mode === 'rm') { g.fillStyle = 'rgb(0,120,20)'; g.fillRect(x, y, w, h); } };
    // module de commandement : bandeau de passerelle, nom, immatriculation
    region('cmd', LV.cmd, true, { label: 0.04 }, (W, H) => {
      band(0, 18, W, 9, '#8f2e22');
      // baies de la passerelle
      for (let x = 6; x < W; x += 36) {
        if (mode === 'col') { g.fillStyle = '#2a2c30'; g.fillRect(x - 3, 34, 33, 34); g.fillStyle = '#07090c'; g.fillRect(x, 37, 27, 28); }
        else if (mode === 'bump') { g.fillStyle = gray(0.25); g.fillRect(x, 37, 27, 28); }
        else if (mode === 'rm') { g.fillStyle = 'rgb(0,8,0)'; g.fillRect(x, 37, 27, 28); }
        else { const b = (x * 7919 % 13) / 13; g.fillStyle = b < 0.15 ? '#000' : `rgb(${255 * (0.5 + b / 2) | 0},${210 * (0.5 + b / 2) | 0},${160 * (0.5 + b / 2) | 0})`; g.fillRect(x + 1, 38, 25, 26); }
      }
      for (const ox of [0, 1024]) {
        if (mode === 'col') emblem(g, ox + 150, 250, 82, NAVY, '#d6d3cb');
        txt('ASTRÉE', ox + 270, 150, 150, NAVY);
        txt('CTA-1147', ox + 280, 318, 62, NAVY);
        txt("COMPAGNIE DE TRANSIT D'ASHAR", ox + 282, 392, 26, '#3a3a3c');
      }
      haz(0, 458, W, 30);
    });
    for (let i = 0; i < 4; i++) region('hab' + i, LV.hab(i), true, { label: 0.02 }, (W, H) => {
      band(0, 12, W, 14, TEAL); band(0, H - 26, W, 14, TEAL);
      if (mode === 'col') emblem(g, 200, 106, 74, NAVY, '#d6d3cb');
      txt('ASTRÉE', 320, 52, 108, NAVY);
      txt('HABITAT ' + (i + 1), 900, 70, 76, NAVY);
      txt('CTA-1147 · GRAVITÉ 1 g · 3,2 tr/min', 1340, 92, 30, '#3a3a3c');
    });
    for (let i = 0; i < 8; i++) region('sec' + i, LV.sec(i), false, { label: 0 }, (W, H) => {
      if (mode === 'col') { g.strokeStyle = '#d9b21c'; g.lineWidth = 6; g.strokeRect(10, 10, W - 20, H - 20); }
      txt('S-' + String(SECTIONS[i] || 0).padStart(2, '0'), 44, 26, 74, '#e8e6df');
    });
    for (let i = 0; i < 6; i++) region('tank' + i, LV.tank(i), true, { label: 0 }, (W, H) => {
      band(0, 0, W, H, '#dedbd3', 0.55);
      band(0, 6, W, 9, '#2a4f8a'); band(0, H - 15, W, 9, '#2a4f8a');
      txt('H₂ LIQUIDE · RÉSERVOIR 0' + (i + 1), 54, 32, 42, '#1a1a1c');
      txt('−253 °C · NE PAS PERCER', 640, 42, 28, '#7a2420');
    });
    region('haz', LV.haz, false, { label: 0 }, (W, H) => {
      haz(0, 0, W, 24); haz(0, H - 24, W, 24); band(0, 24, W, H - 48, '#141416', 0.6);
      txt("DANGER · RÉACTEUR À FUSION · ZONE D'EXCLUSION 2 KM", 30, 34, 38, '#e8c227');
      txt("DANGER · RÉACTEUR À FUSION · ZONE D'EXCLUSION 2 KM", 1054, 34, 38, '#e8c227');
    });
    region('stripes', LV.stripes, false, { label: 0 }, (W, H) => haz(0, 0, W, H));
    region('plain', LV.plain, false, { label: 0.1 });
  }
  const SECTIONS = [10, 13, 17, 19, 0, 0, 0, 0];
  const tLiv = {};
  for (const [mode, size] of [['col', 2048], ['bump', 1024], ['rm', 1024], ['emi', 1024]]) {
    const c = cnv(size, size), g = c.getContext('2d'); drawLivery(g, mode, size / 2048); tLiv[mode] = ctex(c, mode === 'col' || mode === 'emi');
  }

  // ------------------------------------------------------------------ isolant multicouche (feuille dorée froissée)
  const foilH = fbmField(256, 6, 6, 5, 501, true);
  const foilNorC = (() => {
    const N = 256, c = cnv(N, N), g = c.getContext('2d'), id = g.createImageData(N, N), k = 3.2;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const dx = foilH[y * N + (x + 1) % N] - foilH[y * N + (x + N - 1) % N], dy = foilH[((y + 1) % N) * N + x] - foilH[((y + N - 1) % N) * N + x];
      let nx = -dx * k, ny = dy * k, nz = 1; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
      const o = (y * N + x) * 4; id.data[o] = (nx * 0.5 + 0.5) * 255; id.data[o + 1] = (ny * 0.5 + 0.5) * 255; id.data[o + 2] = (nz * 0.5 + 0.5) * 255; id.data[o + 3] = 255;
    }
    g.putImageData(id, 0, 0); return c;
  })();
  const tFoil = (() => {
    const r = mulberry32(909), col = cnv(1024, 1024), rm = cnv(512, 512), g = col.getContext('2d'), h = rm.getContext('2d');
    const P = makePanels(2048, 2048, r, { hs: [6, 8, 8, 12], ws: [8, 12, 16], label: 0 });
    g.setTransform(0.5, 0, 0, 0.5, 0, 0); h.setTransform(0.25, 0, 0, 0.25, 0, 0);
    for (const p of P) {
      const silver = p.l < 0.04, c = silver ? [0.80, 0.80, 0.82] : [0.86 + p.l2 * 0.06, 0.60 + p.l2 * 0.08, 0.26 + p.l * 0.08];
      g.fillStyle = css(c); g.fillRect(p.x, p.y, p.w, p.h);
      h.fillStyle = `rgb(0,${(0.34 + p.l * 0.2) * 255 | 0},${silver ? 200 : 140})`; h.fillRect(p.x, p.y, p.w, p.h);
    }
    g.save(); g.globalCompositeOperation = 'multiply'; drawField(g, fieldCanvas(foilH, 256, v => { const q = 255 * (0.62 + 0.38 * v); return [q, q, q]; }), 256, 2048, 2048); g.restore();
    g.strokeStyle = 'rgba(190,186,176,0.8)'; g.lineWidth = 12; h.strokeStyle = 'rgb(0,150,170)'; h.lineWidth = 22;
    for (const p of P) { g.strokeRect(p.x, p.y, p.w, p.h); h.strokeRect(p.x, p.y, p.w, p.h); }
    return { col: ctex(col, true), rm: ctex(rm, false), nor: ctex(foilNorC, false) };
  })();

  // ------------------------------------------------------------------ radiateurs (gris anthracite, chaleur résiduelle)
  const tRad = (() => {
    const col = cnv(1024, 1024), g = col.getContext('2d');
    g.fillStyle = '#26282b'; g.fillRect(0, 0, 1024, 1024);
    for (let y = 0; y < 1024; y += 16) { g.fillStyle = 'rgba(120,118,112,0.55)'; g.fillRect(0, y, 1024, 3); g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, y + 3, 1024, 2); }
    g.save(); g.globalCompositeOperation = 'multiply'; drawField(g, grimeA, 256, 1024, 1024); g.restore();
    const emi = cnv(256, 512), e = emi.getContext('2d');
    for (let x = 0; x < 256; x++) { const u = x / 255, b = Math.pow(1 - u, 1.6) * 0.95 + 0.05; e.fillStyle = `rgb(${255 * b | 0},${255 * b | 0},${255 * b | 0})`; e.fillRect(x, 0, 1, 512); }
    e.globalCompositeOperation = 'multiply'; for (let y = 0; y < 512; y += 8) { e.fillStyle = 'rgb(255,255,255)'; e.fillRect(0, y, 256, 3); e.fillStyle = 'rgb(90,90,90)'; e.fillRect(0, y + 3, 256, 5); }
    return { col: ctex(col, true), emi: ctex(emi, true) };
  })();
  // dégradé du panache
  const tPlume = (() => { const c = cnv(8, 256), g = c.getContext('2d'); for (let y = 0; y < 256; y++) { const v = 1 - y / 255, b = Math.pow(v, 2.2); g.fillStyle = `rgb(${255 * b | 0},${255 * b | 0},${255 * b | 0})`; g.fillRect(0, y, 8, 1); } const t = ctex(c, true); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t; })();
  progress(0.35, 'Matériaux');

  // ------------------------------------------------------------------ matériaux
  function shipMat(o) {
    const M = new THREE.MeshStandardMaterial({ color: o.color ?? 0xffffff, roughness: o.rough ?? 1, metalness: o.metal ?? 1, side: o.side ?? THREE.FrontSide, envMapIntensity: o.env ?? 1 });
    const mr = o.macroRep || [1, 1];
    if (o.map) M.map = rep(o.map, ...mr);
    if (o.bump) { M.bumpMap = rep(o.bump, ...mr); M.bumpScale = o.bumpScale ?? 1; }
    if (o.rm) M.roughnessMap = M.metalnessMap = rep(o.rm, ...mr);
    if (o.emi) { M.emissiveMap = rep(o.emi, ...(o.emiRep || mr)); M.emissive = new THREE.Color(...(o.emiCol || [1, 0.8, 0.58])); M.emissiveIntensity = o.emiI ?? 3; }
    else if (o.emiCol) { M.emissive = new THREE.Color(...o.emiCol); M.emissiveIntensity = o.emiI ?? 1; }
    if (o.det) { const [rx, ry] = o.detRep || [DET, DET]; M.normalMap = photoRep(o.det + '_nor', rx, ry); M.aoMap = photoRep(o.det + '_arl', rx, ry); M.aoMapIntensity = o.ao ?? 0.6; M.normalScale.set(o.ns ?? 1, o.ns ?? 1); }
    else if (o.nor) { M.normalMap = rep(o.nor, ...(o.norRep || mr)); M.normalScale.set(o.ns ?? 1, o.ns ?? 1); }
    if (o.transparent) Object.assign(M, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: true });
    // modèle Blender (modeles/astree.glb) : carte cuite sur TEXCOORD_1 (R occlusion, G crasse, B usure), lue dans le shader ;
    // elle occupe l'emplacement lightMap (canal 1, intensité nulle : n'ajoute pas de lumière) ; couleurs de sommets des détails
    if (o.lm) { M.lightMap = o.lm; M.lightMapIntensity = 0; }
    if (o.vc) M.vertexColors = true;
    const U = { uDetA: { value: o.detA ?? 0.9 }, uDetR: { value: o.detR ?? 1 }, uBk: { value: new THREE.Vector3(...(o.bk || [0.85, 0.75, 0.5])) } };
    if (NOEUDS) VT.navireNoeuds(M, U, o);   // WebGPU : les mêmes retouches en nœuds (vaisseau-tsl.js)
    else M.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, U);
      sh.fragmentShader = 'uniform float uDetA, uDetR;\nuniform vec3 uBk;\n' + sh.fragmentShader
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
#ifdef USE_AOMAP
  vec3 shipDet = texture2D( aoMap, vAoMapUv ).rgb;
  diffuseColor.rgb *= mix( 1.0, shipDet.b * 2.0, uDetA );
  roughnessFactor = clamp( roughnessFactor * mix( 1.0, 0.55 + shipDet.g * 0.9, uDetR ), 0.04, 1.0 );
#endif
#ifdef USE_LIGHTMAP
  vec3 shipBk = texture2D( lightMap, vLightMapUv ).rgb;
  diffuseColor.rgb *= mix( 1.0, shipBk.r, uBk.x );
  diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * vec3( 0.36, 0.33, 0.29 ), shipBk.g * uBk.y );
  roughnessFactor = clamp( roughnessFactor + shipBk.g * 0.18 * uBk.y, 0.04, 1.0 );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.52, 0.53, 0.55 ), shipBk.b * uBk.z );
#endif`)
        .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
#ifdef USE_LIGHTMAP
  metalnessFactor = mix( metalnessFactor, 0.85, shipBk.b * uBk.z );
#endif`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
#if defined( USE_BUMPMAP ) && defined( USE_NORMALMAP_TANGENTSPACE )
  normal = perturbNormalArb( - vViewPosition, normal, dHdxy_fwd(), faceDirection );
#endif`)
        .replace('#include <emissivemap_fragment>', o.lights ? `#include <emissivemap_fragment>
#ifdef USE_COLOR
  totalEmissiveRadiance *= vColor.rgb;
#endif` : o.soft ? `#include <emissivemap_fragment>
  totalEmissiveRadiance *= pow( abs( dot( normalize( normal ), normalize( vViewPosition ) ) ), 2.5 );` : '#include <emissivemap_fragment>');
    };
    if (!NOEUDS) M.customProgramCacheKey = () => 'astree' + (o.lights ? 'L' : '') + (o.soft ? 'S' : '') + (o.lm ? 'B' : '') + (o.vc ? 'C' : '');
    M.userData.uBk = U.uBk;   // force de la carte cuite (occlusion, crasse, usure), réglable
    M.name = o.name || '';
    own.mat.add(M); return M;
  }
  const MO = {
    paint: { name: 'peinture', map: tLight.col, bump: tLight.bump, rm: tLight.rm, emi: tLight.emi, emiI: 3.2, det: 'hull', bumpScale: 1.2 },
    hab: { name: 'habitat', map: tHab.col, bump: tHab.bump, rm: tHab.rm, emi: tHab.emi, emiI: 3.4, det: 'hull', bumpScale: 1.2 },
    dark: { name: 'machinerie', map: tDark.col, bump: tDark.bump, rm: tDark.rm, emi: tDark.emi, emiI: 4, det: 'worn', bumpScale: 1.0, detA: 0.8 },
    livery: { name: 'livree', map: tLiv.col, bump: tLiv.bump, rm: tLiv.rm, emi: tLiv.emi, emiI: 3.4, det: 'hull', detRep: [24, 24], bumpScale: 1.0, detA: 0.7 },
    foil: { name: 'isolant', map: tFoil.col, rm: tFoil.rm, nor: tFoil.nor, macroRep: [4, 4], ns: 0.9, env: 1.6 },
    rad: { name: 'radiateur', map: tRad.col, macroRep: [2, 1], det: 'ribbed', detRep: [32, 16], rough: 0.62, metal: 0.35, emi: tRad.emi, emiRep: [1, 1], emiCol: [1, 0.2, 0.05], emiI: 0.32, detA: 0.6 },
    nozzle: { name: 'tuyere', color: 0x9a948c, map: tDark.col, rm: tDark.rm, det: 'worn', side: THREE.DoubleSide, detA: 0.9, rough: 0.8 },
    hot: { name: 'plasma', color: 0x000000, rough: 1, metal: 0, emiCol: [0.55, 0.72, 1.0], emiI: 5.5, env: 0 },
    plasma: { name: 'colonne', color: 0x000000, rough: 1, metal: 0, emiCol: [0.62, 0.74, 1.0], emiI: 2, env: 0 },
    plume: { name: 'panache', color: 0x000000, rough: 1, metal: 0, emi: tPlume, emiCol: [0.45, 0.6, 1.0], emiI: 0, emiRep: [1, 1], env: 0, transparent: true, soft: true, side: THREE.DoubleSide },
    lights: { name: 'feux', color: 0x000000, rough: 1, metal: 0, emiCol: [1, 1, 1], emiI: 1, env: 0, lights: true },
    cargo: { name: 'conteneurs', det: 'corrug', detRep: [3, 3], rough: 0.75, metal: 0.25, detA: 1 },
    gPaint: { name: 'greebles', det: 'hull', detRep: [1, 1], rough: 0.7, metal: 0.25 },
    gMetal: { name: 'greebles-metal', det: 'worn', detRep: [1, 2], rough: 0.75, metal: 0.7 },
  };
  const MAT = Object.fromEntries(Object.entries(MO).map(([k, o]) => [k, shipMat(o)]));
  // variante d'un matériau pour le modèle Blender : même rendu, plus la carte cuite (lm) et/ou les couleurs de sommets (vc)
  const variants = new Map();
  function variant(key, { lm = null, vc = false } = {}) {
    const k = key + (lm ? ':lm' : '') + (vc ? ':vc' : '');
    if (!variants.has(k)) { const m = shipMat({ ...MO[key], name: MO[key].name + (lm ? '-cuit' : '') + (vc ? '-sommets' : ''), lm, vc }); m.fog = MAT[key].fog; variants.set(k, m); }
    return variants.get(k);
  }

  progress(0.42, 'Géométrie');

  // ------------------------------------------------------------------ géométrie
  const buckets = new Map(); // clé « groupe:matériau » → géométries
  const put = (key, g) => { if (!buckets.has(key)) buckets.set(key, []); buckets.get(key).push(g); return g; };
  const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _up = V3(0, 1, 0);
  const mtx = (p, r = [0, 0, 0], s = [1, 1, 1]) => new THREE.Matrix4().compose(_p.set(...p), _q.setFromEuler(_e.set(r[0], r[1], r[2])), _s.set(...(typeof s === 'number' ? [s, s, s] : s)));
  // révolution autour de Z ; profil [[rayon, z]…] dans l'ordre des z croissants (normales vers l'extérieur)
  // uv : 'tile' (mètres/S) | 'native' | rectangle de l'atlas de livrée {R, swap, flipU, flipV}
  function rev(prof, seg = 64, o = {}) {
    const phi0 = o.phi0 ?? 0, phiLen = o.phiLen ?? TAU;
    const pts = prof.map(([r, z]) => new THREE.Vector2(Math.max(r, 1e-3), z));
    const g = new THREE.LatheGeometry(pts, seg, phi0, phiLen), n = pts.length, L = [0];
    for (let j = 1; j < n; j++) L.push(L[j - 1] + pts[j].distanceTo(pts[j - 1]));
    const Rm = Math.max(...prof.map(p => p[0])), uv = g.attributes.uv, Lt = L[n - 1] || 1;
    const ou = o.uoff ?? rnd() * 8, ov = o.voff ?? rnd() * 8;
    for (let i = 0; i <= seg; i++) for (let j = 0; j < n; j++) {
      const k = i * n + j;
      if (o.region) {
        let u = i / seg, v = L[j] / Lt; if (o.flipU) u = 1 - u; if (o.flipV) v = 1 - v;
        const R = o.region; let cx, cy;
        if (!o.swap) { cx = R[0] + u * R[2]; cy = R[1] + (1 - v) * R[3]; } else { cx = R[0] + v * R[2]; cy = R[1] + (1 - u) * R[3]; }
        uv.setXY(k, cx / 2048, 1 - cy / 2048);
      } else if (o.uv === 'native') uv.setXY(k, i / seg, L[j] / Lt);
      else uv.setXY(k, ou + (i / seg) * phiLen * Rm / S, ov + L[j] / S);
    }
    g.rotateX(Math.PI / 2); // l'axe de révolution Y devient Z (Y → Z, Z → −Y)
    return g;
  }
  const latheAngle = a => a + Math.PI / 2; // angle φ de la LatheGeometry qui pointe vers (cos a, sin a) après rotation
  function box(w, h, d, uvS = S) {
    const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv, dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]], ou = rnd() * 4, ov = rnd() * 4;
    for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) { const i = f * 4 + k; uv.setXY(i, ou + uv.getX(i) * dims[f][0] / uvS, ov + uv.getY(i) * dims[f][1] / uvS); }
    return g;
  }
  function boxRegion(w, h, d, R, faces = [0, 1, 2, 3], other = LV.plain) {
    const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv;
    for (let f = 0; f < 6; f++) { const Q = faces.includes(f) ? R : other; for (let k = 0; k < 4; k++) { const i = f * 4 + k; uv.setXY(i, (Q[0] + uv.getX(i) * Q[2]) / 2048, 1 - (Q[1] + (1 - uv.getY(i)) * Q[3]) / 2048); } }
    return g;
  }
  const at = (g, p, r, s) => g.applyMatrix4(mtx(p, r, s));
  const scaleUV = (g, su, sv) => { const uv = g.attributes.uv, ou = rnd() * 4, ov = rnd() * 4; for (let i = 0; i < uv.count; i++) uv.setXY(i, ou + uv.getX(i) * su, ov + uv.getY(i) * sv); return g; };
  const torus = (R, r, rs, ts) => scaleUV(new THREE.TorusGeometry(R, r, rs, ts), TAU * R / S, TAU * r / S);
  const sphere = (r, ws, hs) => scaleUV(new THREE.SphereGeometry(r, ws, hs), TAU * r / S, Math.PI * r / S);

  // instances : struts (tubes) et greebles
  const inst = {}; // clé « groupe:section:type » → [{m, c}]
  const addI = (key, m, c) => { (inst[key] || (inst[key] = [])).push({ m, c }); };
  function strutM(a, b, r) {
    const d = new THREE.Vector3().subVectors(b, a), L = d.length();
    return new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(_up, d.normalize()), V3(r, L, r));
  }
  const strut = (a, b, r, key = 'S:main:strut', c) => addI(key, strutM(a, b, r), c);
  // boîte posée sur un cylindre d'axe Z (centre cx, cy), local Y = normale, Z = axe
  function surfBoxM(cx, cy, R, a, z, w, h, d) {
    return new THREE.Matrix4().compose(V3(cx + (R + h / 2) * Math.cos(a), cy + (R + h / 2) * Math.sin(a), z), new THREE.Quaternion().setFromEuler(_e.set(0, 0, a - Math.PI / 2)), V3(w, h, d));
  }
  const GREY = [[0.72, 0.72, 0.7], [0.6, 0.6, 0.6], [0.78, 0.77, 0.74], [0.46, 0.47, 0.49], [0.66, 0.64, 0.6], [0.7, 0.5, 0.26]];
  const METALC = [[0.35, 0.35, 0.36], [0.22, 0.22, 0.23], [0.5, 0.5, 0.5], [0.8, 0.58, 0.28], [0.28, 0.27, 0.25]];
  const colOf = (pal, r) => { const c = pick(r, pal); return new THREE.Color(c[0], c[1], c[2]); };
  function greebleRing(sec, cx, cy, R, z0, z1, n, opts = {}) {
    const r = rnd;
    for (let i = 0; i < n; i++) {
      const a = (opts.a0 ?? 0) + r() * (opts.aLen ?? TAU), z = z0 + r() * (z1 - z0);
      if (opts.skip && opts.skip(a, z)) continue;
      const metal = r() < (opts.metal ?? 0.45), w = 0.8 + r() * (opts.w ?? 4), h = 0.4 + r() * (opts.h ?? 1.8), d = 0.8 + r() * (opts.d ?? 6);
      addI(`${opts.grp || 'S'}:${sec}:${metal ? 'gMetal' : 'gPaint'}`, surfBoxM(cx, cy, R, a, z, w, h, d), colOf(metal ? METALC : GREY, r));
      if (r() < (opts.pipes ?? 0.12)) { // conduite longitudinale
        const pr = 0.25 + r() * 0.5, L = 6 + r() * 20, rr = R + pr + 0.1;
        addI(`${opts.grp || 'S'}:${sec}:pipe`, strutM(V3(cx + rr * Math.cos(a + 0.03), cy + rr * Math.sin(a + 0.03), z - L / 2), V3(cx + rr * Math.cos(a + 0.03), cy + rr * Math.sin(a + 0.03), z + L / 2), pr), colOf(METALC, r));
      }
      if (r() < (opts.rails ?? 0.2)) { // main courante
        const rr = R + 0.5, L = 2 + r() * 3, b = a + 0.06;
        addI(`${opts.grp || 'S'}:${sec}:pipe`, strutM(V3(cx + rr * Math.cos(b), cy + rr * Math.sin(b), z - L / 2), V3(cx + rr * Math.cos(b), cy + rr * Math.sin(b), z + L / 2), 0.07), new THREE.Color(0.85, 0.75, 0.2));
      }
    }
  }
  // feux : {p, c(HDR), s, mode, ph, grp}
  const LIGHTS = [];
  const light = (p, c, s = 1.2, mode = 'steady', ph = 0, grp = 'S') => LIGHTS.push({ p, c, s, mode, ph, grp });
  // lampes (boîtes émissives) : bandeaux de hangar, cockpits
  const lamp = (p, s, c, grp = 'S', r = [0, 0, 0]) => addI(`${grp}:lamp:lamp`, mtx(p, r, s), new THREE.Color(...c));

  // ======================== 1. PROUE : bouclier anti-poussières, mâts de capteurs ========================
  put('S:paint', rev([[26, 424], [40, 426.5], [60, 430], [78, 433.5], [90, 436], [90, 436], [90, 441], [90, 441], [86, 446], [76, 453], [62, 460], [46, 466.5], [28, 471.5], [12, 474.5], [0, 475.5]], 128));
  put('S:dark', rev([[88, 434.6], [91.2, 435.6], [91.2, 435.6], [91.2, 441.4], [91.2, 441.4], [88, 442.4]], 128)); // jonc de bord
  for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; strut(V3(25 * Math.cos(a), 25 * Math.sin(a), 404), V3(82 * Math.cos(a), 82 * Math.sin(a), 433.5), 0.9); }
  for (const a of [Math.PI / 2, Math.PI * 7 / 6, Math.PI * 11 / 6]) {
    const b = V3(22 * Math.cos(a), 22 * Math.sin(a), 472), t = V3(16 * Math.cos(a), 16 * Math.sin(a), 496);
    strut(b, t, 0.55); addI('S:bow:gMetal', mtx([t.x, t.y, t.z - 6], [0, 0, a], [2.2, 2.2, 4]), new THREE.Color(0.3, 0.3, 0.32));
    light([t.x, t.y, t.z + 0.8], [6, 0.35, 0.2], 0.9, 'beacon', a);
  }
  strut(V3(0, 0, 474), V3(0, 0, 506), 0.7); light([0, 0, 507], [8, 8, 8], 1.3, 'strobe', 0);
  addI('S:bow:gMetal', mtx([0, 0, 492], [0, 0, 0], [3, 3, 5]), new THREE.Color(0.25, 0.25, 0.27));
  for (let i = 0; i < 40; i++) { const a = rnd() * TAU, R = 30 + rnd() * 50, z = 427 + (R - 26) * 0.155; addI('S:bow:gMetal', mtx([R * Math.cos(a), R * Math.sin(a), z - 1.2], [0, 0, a], [1 + rnd() * 3, 1 + rnd() * 3, 1.6 + rnd() * 2]), colOf(METALC, rnd)); }
  light([90.6, 0, 438], [0.2, 6, 0.6], 1.4); light([-90.6, 0, 438], [6, 0.3, 0.15], 1.4);

  // ======================== 2. MODULE DE COMMANDEMENT ========================
  put('S:livery', rev([[24, 378], [24, 414]], 128, { region: LV.cmd }));
  put('S:paint', rev([[24, 414], [24, 414], [21, 416.5], [21, 421], [21, 421], [26, 424.2]], 96));
  put('S:dark', rev([[14, 366], [16, 370], [16, 370], [24, 375], [24, 378]], 96));
  greebleRing('cmd', 0, 0, 24, 379, 385, 80, { pipes: 0.1, rails: 0.3, w: 2.5, h: 1.2, d: 3 });
  // collerettes d'amarrage radiales
  const portAngles = [0, Math.PI, -Math.PI / 2];
  for (const a of portAngles) {
    const g = rev([[4.6, -0.5], [4.6, 3], [4.6, 3], [6, 3], [6, 3], [6, 5.2], [6, 5.2], [4.8, 5.8], [3.2, 6]], 32);
    g.applyMatrix4(new THREE.Matrix4().makeRotationY(Math.PI / 2)).applyMatrix4(new THREE.Matrix4().makeRotationZ(a)).translate(23.6 * Math.cos(a), 23.6 * Math.sin(a), 394);
    put('S:dark', g);
    light([30 * Math.cos(a) + 0, 30 * Math.sin(a), 394 + 6.5], [0.3, 5, 0.8], 0.7, 'pulse', a);
  }
  // antenne grand gain sur mât (+Y)
  {
    put('S:dark', at(rev([[1.3, 0], [1.3, 24]], 16), [0, 23, 394], [-Math.PI / 2, 0, 0]));
    put('S:dark', at(box(5, 4, 5), [0, 47, 394]));
    const dish = rev([[0.01, -0.8], [6, 0.1], [10, 1.7], [14, 4.1], [16, 5.6], [16, 5.6], [16, 6.4], [16, 6.4], [12, 3.6], [7, 1.22], [0.01, 0]], 64, { uv: 'tile' });
    const dm = new THREE.Matrix4().compose(V3(0, 52, 398), new THREE.Quaternion().setFromUnitVectors(V3(0, 0, 1), V3(0.25, 0.5, 0.83).normalize()), V3(1, 1, 1));
    put('S:paint', dish.applyMatrix4(dm));
    for (let i = 0; i < 3; i++) { const a = i / 3 * TAU; strut(V3(13 * Math.cos(a), 13 * Math.sin(a), 3.7).applyMatrix4(dm), V3(0, 0, 10).applyMatrix4(dm), 0.25); }
    put('S:dark', at(box(1.6, 1.6, 2.4), [0, 0, 0]).applyMatrix4(new THREE.Matrix4().multiplyMatrices(dm, mtx([0, 0, 10.6]))));
    light([0, 49.5, 394], [6, 0.3, 0.2], 0.9, 'beacon', 1.3);
  }

  // ======================== 3. MOYEU FIXE + CARROUSEL D'HABITAT (rotatif) ========================
  put('S:dark', rev([[12, 222], [12, 366]], 96));
  for (const z of [244, 356]) put('S:dark', rev([[12, z - 4], [15.5, z - 3], [15.5, z - 3], [15.5, z + 3], [15.5, z + 3], [12, z + 4]], 64)); // paliers
  greebleRing('hub', 0, 0, 12, 262, 340, 160, { pipes: 0.3, rails: 0.1, w: 2.5, h: 1.4, d: 5 });
  const HAB_R = 72, HAB_r = 17, OMEGA = Math.sqrt(9.81 / (HAB_R + HAB_r));
  SHIP_INFO.spinRadius = HAB_R + HAB_r; SHIP_INFO.spinRPM = +(OMEGA * 60 / TAU).toFixed(2);
  for (const z of [252, 348]) put('R:dark', rev([[15.6, z - 6], [18.5, z - 5], [18.5, z - 5], [18.5, z + 5], [18.5, z + 5], [15.6, z + 6]], 64)); // colliers tournants
  put('R:paint', torus(HAB_R, 2.2, 12, 160).translate(0, 0, 300)); // anneau de tension
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + k * Math.PI / 2, cx = HAB_R * Math.cos(a), cy = HAB_R * Math.sin(a);
    const sec = latheAngle(a) - 0.35;
    put('R:hab', rev([[0, 233], [6, 234], [11, 236.5], [14.5, 240], [16.5, 243.5], [17, 247]], 64).translate(cx, cy, 0));
    put('R:hab', rev([[17, 353], [16.5, 356.5], [14.5, 360], [11, 363.5], [6, 366], [0, 367]], 64).translate(cx, cy, 0));
    put('R:hab', rev([[17, 247], [17, 353]], 58, { phi0: sec + 0.7, phiLen: TAU - 0.7 }).translate(cx, cy, 0));
    put('R:livery', rev([[17, 247], [17, 353]], 8, { phi0: sec, phiLen: 0.7, region: LV.hab(k), swap: true, flipV: true }).translate(cx, cy, 0));
    for (const z of [262, 300, 338]) put('R:dark', rev([[17, z - 1.2], [18.6, z - 1], [18.6, z - 1], [18.6, z + 1], [18.6, z + 1], [17, z + 1.2]], 64).translate(cx, cy, 0));
    for (const z of [252, 348]) { // rayons pressurisés + haubans
      const g = rev([[3.2, 18], [3.2, HAB_R - HAB_r + 0.5]], 20).applyMatrix4(new THREE.Matrix4().makeRotationX(-Math.PI / 2)); // le long de +Y
      put('R:paint', g.applyMatrix4(new THREE.Matrix4().makeRotationZ(a - Math.PI / 2)).translate(0, 0, z));
      for (const s of [-1, 1]) strut(V3(18.5 * Math.cos(a + s * 0.25), 18.5 * Math.sin(a + s * 0.25), z), V3(56 * Math.cos(a + s * 0.07), 56 * Math.sin(a + s * 0.07), z + s * 4), 0.45, 'R:main:strut');
    }
    greebleRing('hab', cx, cy, HAB_r, 250, 350, 90, { grp: 'R', skip: (b) => { const d = Math.atan2(Math.sin(b - a), Math.cos(b - a)); return Math.abs(d) < 0.42; }, metal: 0.3, h: 1.2 });
    light([cx + (HAB_r + 1.4) * Math.cos(a), cy + (HAB_r + 1.4) * Math.sin(a), 300], [6, 3, 0.6], 1.3, 'beacon', k * 0.25, 'R');
    light([cx + (HAB_r + 1.4) * Math.cos(a), cy + (HAB_r + 1.4) * Math.sin(a), 244], [6, 6, 6], 0.8, 'steady', 0, 'R');
  }

  // ======================== 4. POUTRE STRUCTURELLE (treillis) ========================
  const TZ0 = -300, TZ1 = 228, TW = 9, NSEG = 26, dz = (TZ1 - TZ0) / NSEG;
  const corner = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
  for (const [sx, sy] of corner) strut(V3(sx * TW, sy * TW, TZ0), V3(sx * TW, sy * TW, TZ1), 0.95);
  for (let i = 0; i <= NSEG; i++) {
    const z = TZ0 + i * dz;
    for (let c = 0; c < 4; c++) { const [ax, ay] = corner[c], [bx, by] = corner[(c + 1) % 4]; strut(V3(ax * TW, ay * TW, z), V3(bx * TW, by * TW, z), 0.5); }
    if (i < NSEG) for (let c = 0; c < 4; c++) { const [ax, ay] = corner[c], [bx, by] = corner[(c + 1) % 4], f = (i + c) % 2; strut(V3(ax * TW, ay * TW, z + (f ? dz : 0)), V3(bx * TW, by * TW, z + (f ? 0 : dz)), 0.4); }
  }
  put('S:paint', rev([[3.6, TZ0 - 6], [3.6, TZ1]], 32));                       // tunnel pressurisé
  for (const [px, py] of [[5.8, 0], [-5.8, 0], [0, 5.8], [0, -5.8]]) put('S:foil', rev([[1.0, -332], [1.0, 222]], 16).translate(px, py, 0)); // lignes d'ergols
  const nodes = [124, 2, -150, -228];
  nodes.forEach((z, i) => {
    put('S:livery', at(boxRegion(24, 24, 4.5, LV.sec(i), [0, 1, 2, 3]), [0, 0, z]));
    for (const [sx, sy] of corner) light([sx * 12.4, sy * 12.4, z + 2.6], [5, 3.6, 1.2], 0.55, 'steady');
  });
  for (let z = TZ0 + 10; z < TZ1 - 10; z += 40) for (const [sx, sy] of corner) { // chemins de câbles
    if (rnd() < 0.35) continue; addI('S:spine:gMetal', mtx([sx * (TW - 1.6), sy * (TW - 1.6), z + 10], [0, 0, 0], [0.9, 0.9, 18 + rnd() * 6]), colOf(METALC, rnd));
  }

  // ======================== 5. SOUTE : berceau à conteneurs + hangar ========================
  for (const z of [132, 220]) {
    put('S:dark', torus(40, 1.4, 6, 8).rotateZ(Math.PI / 8).translate(0, 0, z));
    for (let k = 0; k < 8; k++) { const a = Math.PI / 8 + k * Math.PI / 4; strut(V3(12 * Math.cos(a), 12 * Math.sin(a), z), V3(39 * Math.cos(a), 39 * Math.sin(a), z), 0.8); }
  }
  for (let k = 0; k < 8; k++) { const a = Math.PI / 8 + k * Math.PI / 4; put('S:dark', at(box(2.4, 2.4, 88), [40 * Math.cos(a), 40 * Math.sin(a), 176], [0, 0, a])); }
  const PODC = ['#8a3b26', '#2f5d6b', '#b9b4a8', '#6d6e70', '#a8742c', '#384a63', '#7a2b2b', '#d6d2c4', '#5b6b4a'].map(h => new THREE.Color(h));
  for (let f = 0; f < 8; f++) {
    if (f === 4) continue; // face −X : hangar
    const a = f * Math.PI / 4, nx = Math.cos(a), ny = Math.sin(a), tx = -ny, ty = nx;
    for (const [rad, offs] of [[32.6, [-9.3, 0, 9.3]], [25.2, [-4.6, 4.6]]]) for (const o of offs) for (let s = 0; s < 5; s++) {
      if (rnd() < 0.12) continue;
      const z = 142 + s * 17;
      addI('S:cargo:pod', new THREE.Matrix4().compose(V3(nx * rad + tx * o, ny * rad + ty * o, z), new THREE.Quaternion().setFromEuler(_e.set(0, 0, a)), V3(7, 8.6, 16)), pick(rnd, PODC).clone().multiplyScalar(0.85 + rnd() * 0.3));
    }
  }
  { // hangar ouvert vers −X
    const z0 = 136, z1 = 216, zc = (z0 + z1) / 2, L = z1 - z0;
    put('S:paint', at(box(2, 42, L), [-14.5, 0, zc]));
    for (const s of [-1, 1]) put('S:paint', at(box(48, 2.4, L + 2), [-38, s * 21.2, zc]));
    for (const z of [z0, z1]) put('S:paint', at(box(48, 42, 2.4), [-38, 0, z]));
    for (const s of [-1, 1]) { put('S:dark', at(box(44, 1, L - 2), [-38, s * 19.6, zc])); }
    put('S:dark', at(box(1, 38, L - 2), [-16, 0, zc]));
    for (const s of [-1, 1]) put('S:livery', at(boxRegion(1.6, 2.4, L + 2, LV.stripes, [0, 1, 2, 3, 4, 5]), [-62.8, s * 21.2, zc]));
    for (const z of [z0, z1]) put('S:livery', at(boxRegion(1.6, 42, 2.4, LV.stripes, [0, 1, 2, 3, 4, 5]), [-62.8, 0, z]));
    for (let i = 0; i < 5; i++) lamp([-22 - i * 8, 18.8, zc], [1.2, 0.4, L - 10], [3.2, 2.9, 2.4]);
    for (let i = 0; i < 4; i++) lamp([-20 - i * 11, -18.9, zc], [0.8, 0.3, L - 16], [0.4, 1.6, 0.6]);
    for (const z of [z0 + 3, z1 - 3]) for (const y of [-19, 19]) light([-63.5, y, z], [0.3, 6, 0.8], 0.8, 'pulse', z * 0.01);
    put('S:dark', at(box(16, 3, 30), [-38, -18.2, zc])); // berceau
  }
  // navette (design original, ~30 m)
  function shuttle(m) {
    const add = (k, g) => put(k, g.applyMatrix4(m));
    add('S:paint', rev([[0.01, -15], [2.4, -14.6], [3.2, -13], [3.6, -10], [3.6, 6], [3.3, 9], [2.6, 11.5], [1.6, 13.3], [0.01, 14.2]], 32));
    for (const s of [-1, 1]) {
      add('S:nozzle', rev([[1.4, -18.2], [0.7, -15.8], [0.5, -15]], 16).translate(s * 1.5, 0, 0));
      add('S:dark', at(box(1.6, 1.6, 11), [s * 4.1, -0.6, -5]));
      add('S:paint', at(box(0.4, 5, 7), [s * 3.1, 3.2, -10], [0, 0, s * 0.45]));
      add('S:dark', at(box(5.5, 0.5, 6), [s * 6, -0.6, -7]));
    }
    const p = V3(0, 2.8, 10.4).applyMatrix4(m), q = new THREE.Quaternion().setFromRotationMatrix(m);
    addI('S:lamp:lamp', new THREE.Matrix4().compose(p, q, V3(2.6, 0.5, 1.6)), new THREE.Color(1.6, 1.8, 2.2));
    for (const s of [-1, 1]) { const w = V3(s * 8.8, -0.6, -7).applyMatrix4(m); light([w.x, w.y, w.z], s > 0 ? [0.2, 5, 0.6] : [5, 0.25, 0.15], 0.45); }
  }
  shuttle(mtx([-38, -12.6, 176]));
  shuttle(mtx([23.6 + 6 + 14.2, 0, 394], [0, -Math.PI / 2, 0]));

  // ======================== 6. RÉSERVOIRS D'HYDROGÈNE ========================
  for (let k = 0; k < 6; k++) {
    const a = Math.PI / 6 + k * Math.PI / 3, cx = 46 * Math.cos(a), cy = 46 * Math.sin(a), sec = latheAngle(a) - 0.26;
    put('S:foil', rev([[0.01, -140], [7, -138.8], [13, -135], [17.3, -129], [19.6, -122], [20, -120]], 64).translate(cx, cy, 0));
    put('S:foil', rev([[20, 80], [19.6, 82], [17.3, 89], [13, 95], [7, 98.8], [0.01, 100]], 64).translate(cx, cy, 0));
    put('S:foil', rev([[20, -120], [20, 80]], 60, { phi0: sec + 0.52, phiLen: TAU - 0.52 }).translate(cx, cy, 0));
    put('S:livery', rev([[20, -120], [20, 80]], 6, { phi0: sec, phiLen: 0.52, region: LV.tank(k), swap: true, flipV: true }).translate(cx, cy, 0));
    for (const z of [-108, -60, -12, 36, 72]) {
      put('S:paint', rev([[19.9, z - 1.6], [22.3, z - 1.6], [22.3, z - 1.6], [22.3, z + 1.6], [22.3, z + 1.6], [19.9, z + 1.6]], 64).translate(cx, cy, 0));
      const near = V3(cx - 22 * Math.cos(a), cy - 22 * Math.sin(a), z);
      for (const s of [-1, 1]) { const c = corner.reduce((b, q) => { const d = Math.hypot(q[0] * TW - near.x, q[1] * TW - near.y); return d < b[0] ? [d, q] : b; }, [1e9, null])[1]; strut(V3(c[0] * TW, c[1] * TW, z + s * 6), near.clone().add(V3(0, 0, s * 1.2)), 0.6); }
    }
    strut(V3(cx * 0.8, cy * 0.8, -138), V3(cx * 0.2, cy * 0.2, -148), 1.1, 'S:main:foilpipe');
    for (let i = 0; i < 6; i++) { const b = rnd() * TAU, R = 6 + rnd() * 9; addI('S:tank:gMetal', mtx([cx + R * Math.cos(b), cy + R * Math.sin(b), 99.2 - R * R / 60], [0, 0, b], [1.5 + rnd() * 2, 1.5 + rnd() * 2, 2.5 + rnd() * 2]), colOf(METALC, rnd)); }
  }
  for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3, p = [30 * Math.cos(a), 30 * Math.sin(a), 111]; put('S:paint', sphere(6.5, 32, 20).translate(...p)); strut(V3(p[0] * 0.4, p[1] * 0.4, 111), V3(p[0], p[1], 111), 0.7); } // hélium

  // ======================== 7. RADIATEURS ========================
  const RZ0 = -158, RZ1 = -298;
  function wing(a, span) {
    const root = 15, nS = Math.round(span / 25), nL = 3, sl = (span - (nS - 1)) / nS, ll = ((RZ1 - RZ0) * -1 - (nL - 1) * 1.2) / nL;
    const rot = new THREE.Matrix4().makeRotationZ(a);
    for (let i = 0; i < nS; i++) for (let j = 0; j < nL; j++) {
      const x0 = root + i * (sl + 1), zc = RZ0 - j * (ll + 1.2) - ll / 2;
      const g = new THREE.BoxGeometry(sl, 0.5, ll), pos = g.attributes.position, uv = g.attributes.uv;
      for (let v = 0; v < pos.count; v++) uv.setXY(v, (x0 - root + pos.getX(v) + sl / 2) / 128, (zc + pos.getZ(v)) / 64);
      put('S:rad', g.translate(x0 + sl / 2, 0, zc).applyMatrix4(rot));
    }
    for (let i = 1; i < nS; i++) put('S:dark', at(box(1.4, 1.1, RZ0 - RZ1 + 2), [root + i * (sl + 1) - 0.5, 0, (RZ0 + RZ1) / 2]).applyMatrix4(rot));
    put('S:dark', at(box(1.6, 1.4, RZ0 - RZ1 + 2), [root + span + 0.6, 0, (RZ0 + RZ1) / 2]).applyMatrix4(rot));
    put('S:foil', rev([[2.2, RZ1 - 4], [2.2, RZ0 + 4]], 20).translate(root - 1, 0, 0).applyMatrix4(rot));
    for (const z of [-190, -266]) for (const s of [-1, 1]) {
      const A = V3(TW, s * TW, z).applyMatrix4(rot), B = V3(root + span * 0.55, s * 0.6, z + 8).applyMatrix4(rot); strut(A, B, 0.45);
    }
    const tip = V3(root + span + 1.8, 0, (RZ0 + RZ1) / 2).applyMatrix4(rot);
    return tip;
  }
  const tipS = wing(0, 125), tipP = wing(Math.PI, 125), tipU = wing(Math.PI / 2, 80), tipD = wing(-Math.PI / 2, 80);
  light(tipS.toArray(), [0.2, 6, 0.6], 1.6); light(tipP.toArray(), [6, 0.3, 0.15], 1.6);
  light(tipS.clone().setZ(RZ1 + 2).toArray(), [8, 8, 8], 1.2, 'strobe', 0.5); light(tipP.clone().setZ(RZ1 + 2).toArray(), [8, 8, 8], 1.2, 'strobe', 0.5);
  light(tipU.toArray(), [8, 8, 8], 1.2, 'strobe', 0.25); light(tipD.toArray(), [8, 8, 8], 1.2, 'strobe', 0.25);

  // ======================== 8. RÉACTEUR + BOUCLIER RADIOLOGIQUE ========================
  put('S:dark', rev([[10, -322], [30, -316.5], [30, -316.5], [30, -311.5], [30, -311.5], [12, -304.5], [6, -301.5]], 96));
  put('S:dark', rev([[12, -374], [15, -370], [15, -340]], 96));
  put('S:livery', rev([[15, -340], [15, -333.5]], 96, { region: LV.haz }));
  put('S:dark', rev([[15, -333.5], [15, -326], [11, -322]], 96));
  for (let i = 0; i < 18; i++) { const a = i / 18 * TAU; put('S:dark', at(box(0.6, 3.2, 26), [(15 + 1.6) * Math.cos(a), (15 + 1.6) * Math.sin(a), -355.5], [0, 0, a - Math.PI / 2])); }
  for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + i * Math.PI / 4; strut(V3(13 * Math.cos(a), 13 * Math.sin(a), -328), V3(9.4 * Math.cos(a), 9.4 * Math.sin(a), -296), 1.1, 'S:main:foilpipe'); }
  for (let i = 0; i < 30; i++) { const a = rnd() * TAU, R = 12 + rnd() * 16; addI('S:stern:gMetal', mtx([R * Math.cos(a), R * Math.sin(a), -306 + (R - 12) * -0.32 + 1], [0, 0, a], [1 + rnd() * 2.5, 1 + rnd() * 2.5, 1.5 + rnd() * 2]), colOf(METALC, rnd)); }

  // ======================== 9. PROPULSION : cadre de poussée, tuyère magnétique, moteurs auxiliaires ========================
  put('S:dark', torus(36, 1.9, 8, 8).rotateZ(Math.PI / 8).translate(0, 0, -380));
  for (let k = 0; k < 8; k++) { const a = Math.PI / 8 + k * Math.PI / 4, ring = V3(36 * Math.cos(a), 36 * Math.sin(a), -380); strut(V3(13 * Math.cos(a), 13 * Math.sin(a), -372), ring, 1.1); strut(ring, V3(28 * Math.cos(a), 28 * Math.sin(a), -317), 0.9); }
  put('S:nozzle', rev([[9, -406], [12, -402], [12.5, -388], [13.5, -384], [13.5, -374]], 64));
  for (const z of [-399, -394, -389]) put('S:foil', torus(13, 1.1, 10, 64).translate(0, 0, z));
  const NR = 7, ringZ = [], ringR = [];
  for (let i = 0; i < NR; i++) { ringZ.push(-410 - i * 13.5); ringR.push(13 + 37 * Math.pow(i / (NR - 1), 0.75)); }
  for (let i = 0; i < NR; i++) {
    put('S:nozzle', torus(ringR[i], 2.1 + i * 0.12, 12, 96).translate(0, 0, ringZ[i]));
    put('S:hot', torus(ringR[i] - 2.3 - i * 0.12, 0.45, 6, 96).translate(0, 0, ringZ[i]));
  }
  for (let k = 0; k < 12; k++) { const a = k / 12 * TAU; for (let i = 0; i < NR - 1; i++) strut(V3(ringR[i] * Math.cos(a), ringR[i] * Math.sin(a), ringZ[i]), V3(ringR[i + 1] * Math.cos(a), ringR[i + 1] * Math.sin(a), ringZ[i + 1]), 0.75, 'S:main:nozstrut'); strut(V3(13.5 * Math.cos(a), 13.5 * Math.sin(a), -398), V3(ringR[0] * Math.cos(a), ringR[0] * Math.sin(a), ringZ[0]), 0.75, 'S:main:nozstrut'); }
  put('S:hot', sphere(7.2, 32, 16).translate(0, 0, -407));
  const column = new THREE.Mesh(rev([[2.2, -492], [3.4, -470], [3.4, -470], [4.2, -412]], 24, { uv: 'native' }), MAT.plasma); column.name = 'colonne-plasma';
  for (let k = 0; k < 4; k++) { // moteurs chimiques auxiliaires
    const a = Math.PI / 4 + k * Math.PI / 2, cx = 46 * Math.cos(a), cy = 46 * Math.sin(a);
    put('S:dark', rev([[3.5, -390], [6.2, -387], [6.2, -387], [6.2, -374], [6.2, -374], [4.2, -370]], 32).translate(cx, cy, 0));
    put('S:nozzle', rev([[9.2, -416], [8.2, -408], [5.8, -399], [3.4, -393], [3.0, -390]], 40).translate(cx, cy, 0));
    put('S:hot', new THREE.CircleGeometry(3.0, 24).rotateX(Math.PI).translate(cx, cy, -391));
    strut(V3(36 * Math.cos(a), 36 * Math.sin(a), -380), V3(cx * 0.94, cy * 0.94, -380), 1.3);
    light([cx * 1.2, cy * 1.2, -380], [8, 8, 8], 1.1, 'strobe', 0.75);
  }
  // panache (masqué tant que la poussée est nulle)
  const plume = new THREE.Group(); plume.name = 'panache'; plume.visible = false;
  for (const [r0, r1, L, k] of [[15, 70, 560, 0.35], [9, 36, 420, 0.6], [4.5, 14, 280, 1.0]]) {
    const pm = k === 1 ? MAT.plume : shipMat({ name: 'panache', color: 0x000000, rough: 1, metal: 0, emi: tPlume, emiCol: [0.45, 0.6, 1.0], emiI: 0, emiRep: [1, 1], env: 0, transparent: true, soft: true, side: THREE.DoubleSide });
    const m = new THREE.Mesh(rev([[r1, -492 - L], [r0, -492]], 48, { uv: 'native' }), pm); m.userData.k = k; m.renderOrder = 10; m.frustumCulled = false; plume.add(m);
  }
  // propulseurs d'attitude (RCS) : bloc + 4 cloches
  const rcsSites = [];
  for (let k = 0; k < 4; k++) { const a = Math.PI / 4 + k * Math.PI / 2; rcsSites.push(['bow', 86 * Math.cos(a), 86 * Math.sin(a), 432, a], ['stern', 31 * Math.cos(a), 31 * Math.sin(a), -342, a], ['cmd', 24.8 * Math.cos(a + 0.3), 24.8 * Math.sin(a + 0.3), 382, a + 0.3]); }
  for (const [sec, x, y, z, a] of rcsSites) {
    addI(`S:${sec}:rcs`, mtx([x, y, z], [0, 0, a], [2.6, 2.6, 2.6]), new THREE.Color(0.75, 0.74, 0.7));
    const t = V3(-Math.sin(a), Math.cos(a), 0);
    for (const d of [t, t.clone().negate(), V3(0, 0, 1), V3(0, 0, -1)]) addI(`S:${sec}:bell`, new THREE.Matrix4().compose(V3(x, y, z).addScaledVector(d, 1.9), new THREE.Quaternion().setFromUnitVectors(_up, d), V3(1, 1, 1)), new THREE.Color(0.3, 0.3, 0.3));
  }
  // feux arrière
  light([0, 37.5, -380], [6, 0.3, 0.15], 1.0, 'beacon', 0.5); light([0, -37.5, -380], [6, 0.3, 0.15], 1.0, 'beacon', 0);
  progress(0.5, 'Fusion des géométries');

  // ------------------------------------------------------------------ assemblage
  function merge(list) {
    let nv = 0, ni = 0;
    for (const g of list) { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
    let ov = 0, oi = 0;
    for (const g of list) {
      const p = g.attributes.position, n = g.attributes.normal, t = g.attributes.uv;
      pos.set(p.array.subarray(0, p.count * 3), ov * 3); nor.set(n.array.subarray(0, p.count * 3), ov * 3); if (t) uv.set(t.array.subarray(0, p.count * 2), ov * 2);
      if (g.index) { const a = g.index.array; for (let i = 0; i < a.length; i++) idx[oi + i] = a[i] + ov; oi += a.length; }
      else { for (let i = 0; i < p.count; i++) idx[oi + i] = ov + i; oi += p.count; }
      ov += p.count; g.dispose();
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    out.setIndex(new THREE.BufferAttribute(idx, 1)); out.computeBoundingSphere(); own.geo.add(out); return out;
  }
  const carousel = new THREE.Group(); carousel.name = 'carrousel';
  const structure = new THREE.Group(); structure.name = 'structure';
  group.add(structure, carousel, plume, column);
  const shadowed = m => { m.castShadow = true; m.receiveShadow = true; return m; };
  for (const [key, list] of buckets) {
    const [grp, mat] = key.split(':'), m = new THREE.Mesh(merge(list), MAT[mat]); m.name = key;
    if (mat !== 'hot') shadowed(m);
    (grp === 'R' ? carousel : structure).add(m);
  }
  // instances
  const U = {
    strut: new THREE.CylinderGeometry(1, 1, 1, 10, 1, true), box: new THREE.BoxGeometry(1, 1, 1), pipe: new THREE.CylinderGeometry(1, 1, 1, 8, 1, true),
    bell: new THREE.LatheGeometry([[0.2, -0.6], [0.3, -0.2], [0.55, 0.6]].map(([r, y]) => new THREE.Vector2(r, y)), 12),
    light: new THREE.IcosahedronGeometry(1, 2),
  };
  Object.values(U).forEach(g => own.geo.add(g));
  const instMesh = (geo, mat, list, shadow = true) => {
    const m = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((e, i) => { m.setMatrixAt(i, e.m); if (e.c) m.setColorAt(i, e.c); });
    if (!list[0].c && m.instanceColor === null) { /* pas de couleur */ }
    m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.computeBoundingSphere(); m.computeBoundingBox && m.computeBoundingBox();
    if (shadow) shadowed(m); return m;
  };
  const SECZ = { bow: 440, cmd: 396, hub: 300, hab: 300, spine: -30, cargo: 176, tank: -20, stern: -330 };
  const lods = {};
  const lodFor = (grp, sec, far) => {
    const key = grp + sec + far; if (lods[key]) return lods[key];
    const lod = new THREE.LOD(), inner = new THREE.Group(); lod.name = `lod-${sec}-${far}`; lod.position.z = SECZ[sec] ?? 0; inner.position.z = -lod.position.z;
    lod.addLevel(inner, 0); lod.addLevel(new THREE.Object3D(), far);
    (grp === 'R' ? carousel : structure).add(lod); return (lods[key] = inner);
  };
  for (const [key, list] of Object.entries(inst)) {
    if (!list.length) continue;
    const [grp, sec, type] = key.split(':'), parent = grp === 'R' ? carousel : structure;
    switch (type) {
      case 'strut': parent.add(Object.assign(instMesh(U.strut, MAT.gMetal, list.map(e => ({ m: e.m, c: e.c || new THREE.Color(0.34, 0.34, 0.35) }))), { name: key })); break;
      case 'foilpipe': parent.add(Object.assign(instMesh(U.strut, MAT.foil, list.map(e => ({ m: e.m }))), { name: key })); break;
      case 'nozstrut': parent.add(Object.assign(instMesh(U.strut, MAT.nozzle, list.map(e => ({ m: e.m }))), { name: key })); break;
      case 'pod': parent.add(Object.assign(instMesh(U.box, MAT.cargo, list), { name: key })); break;
      case 'lamp': parent.add(Object.assign(instMesh(U.box, MAT.lights, list, false), { name: key })); break;
      case 'gPaint': case 'gMetal': lodFor(grp, sec, 1400).add(Object.assign(instMesh(U.box, MAT[type], list), { name: key })); break;
      case 'pipe': lodFor(grp, sec, 1400).add(Object.assign(instMesh(U.pipe, MAT.gMetal, list), { name: key })); break;
      case 'rcs': lodFor(grp, sec, 2600).add(Object.assign(instMesh(U.box, MAT.gPaint, list), { name: key })); break;
      case 'bell': lodFor(grp, sec, 2600).add(Object.assign(instMesh(U.bell, MAT.nozzle, list), { name: key })); break;
    }
  }
  // feux : sphères proches (petites) et lointaines (grosses, pour rester visibles)
  const lightSets = [];
  for (const grp of ['S', 'R']) {
    const L = LIGHTS.filter(l => l.grp === grp); if (!L.length) continue;
    const lod = new THREE.LOD(); lod.name = 'feux-' + grp;
    const mk = k => { const m = new THREE.InstancedMesh(U.light, MAT.lights, L.length); L.forEach((l, i) => { m.setMatrixAt(i, mtx(l.p, [0, 0, 0], l.s * k)); m.setColorAt(i, new THREE.Color(...l.c)); }); m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere(); m.frustumCulled = false; return m; };
    const near = mk(1), far = mk(4.5);
    lod.addLevel(near, 0); lod.addLevel(far, 1600);
    (grp === 'R' ? carousel : structure).add(lod); lightSets.push({ L, meshes: [near, far] });
  }
  progress(0.58, 'Chargement des textures photo');

  // ------------------------------------------------------------------ statistiques (budget)
  function stats() {
    const acc = { near: { drawCalls: 0, triangles: 0 }, far: { drawCalls: 0, triangles: 0 } };
    const walk = (o, mode) => {
      if (!o.visible) return;
      if (o.isLOD) { const lv = o.levels; walk(mode === 'near' ? lv[0].object : lv[lv.length - 1].object, mode); return; }
      if (o.isMesh) { acc[mode].drawCalls++; acc[mode].triangles += triCount(o); }
      for (const c of o.children) walk(c, mode);
    };
    for (const mode of ['near', 'far']) for (const c of group.children) walk(c, mode);
    return acc;
  }
  function triCount(o) { const g = o.geometry, n = (g.index ? g.index.count : g.attributes.position.count) / 3; return Math.round(n * (o.isInstancedMesh ? o.count : 1)); }

  // ------------------------------------------------------------------ animation
  let thrust = 0;
  const _c = new THREE.Color();
  function update(t) {
    carousel.rotation.z = OMEGA * t;
    for (const { L, meshes } of lightSets) {
      L.forEach((l, i) => {
        let k = 1;
        if (l.mode === 'strobe') { const f = ((t / 1.6) + l.ph) % 1; k = (f < 0.035 || (f > 0.11 && f < 0.145)) ? 1 : 0; }
        else if (l.mode === 'beacon') { const f = ((t / 2.2) + l.ph) % 1; k = Math.pow(Math.max(0, Math.sin(f * TAU)), 6); }
        else if (l.mode === 'pulse') k = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 2.4 + l.ph * 10));
        _c.setRGB(l.c[0] * k, l.c[1] * k, l.c[2] * k);
        for (const m of meshes) m.setColorAt(i, _c);
      });
      for (const m of meshes) m.instanceColor.needsUpdate = true;
    }
    const flick = 0.92 + 0.08 * Math.sin(t * 37) * Math.sin(t * 13.3);
    MAT.plasma.emissiveIntensity = (1.6 + 4.4 * thrust) * flick;
    MAT.hot.emissiveIntensity = (4.2 + 1.8 * thrust) * flick;
    plume.visible = column.visible = thrust > 0.01;
    if (plume.visible) plume.children.forEach(m => (m.material.emissiveIntensity = 1.6 * thrust * m.userData.k * flick));
  }
  update(0);

  function dispose() {
    group.traverse(o => { if (o.isInstancedMesh) o.dispose(); });
    group.removeFromParent();
    group.traverse(o => { if (o.geometry) own.geo.add(o.geometry); });
    own.geo.forEach(g => g.dispose()); own.mat.forEach(m => m.dispose()); own.tex.forEach(t => t.dispose());
  }

  progress(0.6, 'Chargement des textures photo');
  return {
    group, update, dispose, ready,
    setThrust(x) { thrust = Math.max(0, Math.min(1, x)); },
    stats, materials: MAT, info: SHIP_INFO,
    // pour le modèle Blender (astree-modele.js) : groupes fixe et tournant, variantes de matériaux, textures à libérer avec le vaisseau
    parts: { structure, carousel }, variant, adopt(t) { own.tex.add(t); return t; },
  };
}
