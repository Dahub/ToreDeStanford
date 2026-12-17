// ============================================================================
//  Boîte à outils commune aux vaisseaux Pèlerin et Martinet
//  (même procédé que l'Astrée : ship.js reste autonome et n'importe pas ce fichier)
//
//  makeKit({THREE, ANISO, onProgress, texBase, seed, name, labels}) → K
//  · textures photo CC0 Poly Haven (tex/*.jpg) en détail, textures procédurales (canvas)
//  · matériaux MeshStandardMaterial à deux échelles (macro procédurale + détail photo)
//  · révolutions, boîtes, instances (struts, greebles, feux), fusion par matériau, LOD
//  Aucun état partagé entre deux appels : chaque vaisseau a son propre générateur aléatoire.
// ============================================================================

import { NOEUDS } from '../rendu.js';
const VT = NOEUDS ? await import('./vaisseau-tsl.js') : null;
export function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

export function makeKit({ THREE, ANISO = 8, onProgress = () => { }, texBase, seed = 1, name = 'vaisseau', labels = ['ÉVENT'] } = {}) {
  if (!THREE) throw new Error(name + ' : THREE est requis');
  const TAU = Math.PI * 2, V3 = (x, y, z) => new THREE.Vector3(x, y, z);
  const base = texBase || new URL('./tex/', import.meta.url).href;
  const rnd = mulberry32(seed);
  const pick = (r, a) => a[Math.floor(r() * a.length)];
  const own = { geo: new Set(), mat: new Set(), tex: new Set() };
  const S = 64, DET = 16;
  const progress = (p, m) => { try { onProgress(p, m); } catch (e) { } };

  // ------------------------------------------------------------------ textures photo (CC0)
  const loader = new THREE.TextureLoader();
  const photo = {}, photoClones = {};
  let nLoaded = 0, resolveReady;
  const ready = new Promise(r => (resolveReady = r));
  const PHOTOS = ['hull', 'worn', 'ribbed', 'corrug'].flatMap(n => [n + '_arl', n + '_nor']);
  const group = new THREE.Group(); group.name = name; group.visible = false;
  const onPhoto = (n) => {
    (photoClones[n] || []).forEach(t => (t.needsUpdate = true));
    nLoaded++; progress(0.6 + 0.4 * nLoaded / PHOTOS.length, 'Textures photo');
    if (nLoaded === PHOTOS.length) { group.visible = true; progress(1, 'Prêt'); resolveReady(); }
  };
  for (const n of PHOTOS) {
    const t = loader.load(base + n + '.jpg', () => onPhoto(n), undefined, (e) => { console.warn(name + ' : texture manquante', n, e); onPhoto(n); });
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = ANISO; t.colorSpace = THREE.NoColorSpace;
    photo[n] = t; photoClones[n] = []; own.tex.add(t);
  }
  const photoRep = (n, rx, ry) => { const t = photo[n].clone(); t.repeat.set(rx, ry); photoClones[n].push(t); own.tex.add(t); return t; };

  // ------------------------------------------------------------------ canvas
  const cnv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const ctex = (c, srgb) => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = ANISO; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; own.tex.add(t); return t; };
  const rep = (t, rx, ry) => { const c = t.clone(); c.repeat.set(rx, ry); c.needsUpdate = true; own.tex.add(c); return c; };
  const gray = v => { const c = Math.max(0, Math.min(255, v * 255 | 0)); return `rgb(${c},${c},${c})`; };
  const css = (c, a = 1) => `rgba(${c[0] * 255 | 0},${c[1] * 255 | 0},${c[2] * 255 | 0},${a})`;

  function fbmField(N, bx, by, oct, sd, ridged = false) {
    const r = mulberry32(sd), out = new Float32Array(N * N); let amp = 1, tot = 0;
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
  function fieldCanvas(f, N, fn) {
    const c = cnv(N + 1, N + 1), g = c.getContext('2d'), id = g.createImageData(N + 1, N + 1);
    for (let y = 0; y <= N; y++) for (let x = 0; x <= N; x++) {
      const v = f[(y % N) * N + (x % N)], o = (y * (N + 1) + x) * 4, p = fn(v);
      id.data[o] = p[0]; id.data[o + 1] = p[1]; id.data[o + 2] = p[2]; id.data[o + 3] = p[3] ?? 255;
    }
    g.putImageData(id, 0, 0); return c;
  }
  const drawField = (g, fc, N, W, H) => { g.imageSmoothingEnabled = true; g.drawImage(fc, 0.5, 0.5, N, N, 0, 0, W, H); };
  // champ de hauteur → carte de normales (canvas N×N, raccordable)
  function normalCanvas(f, N, k) {
    const c = cnv(N, N), g = c.getContext('2d'), id = g.createImageData(N, N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const dx = f[y * N + (x + 1) % N] - f[y * N + (x + N - 1) % N], dy = f[((y + 1) % N) * N + x] - f[((y + N - 1) % N) * N + x];
      let nx = -dx * k, ny = dy * k, nz = 1; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
      const o = (y * N + x) * 4; id.data[o] = (nx * 0.5 + 0.5) * 255; id.data[o + 1] = (ny * 0.5 + 0.5) * 255; id.data[o + 2] = (nz * 0.5 + 0.5) * 255; id.data[o + 3] = 255;
    }
    g.putImageData(id, 0, 0); return c;
  }

  function hazard(g, x, y, w, h, step = 16, c1 = '#d9b21c', c2 = '#16161a') {
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    g.fillStyle = c1; g.fillRect(x, y, w, h); g.fillStyle = c2;
    for (let s = x - h * 2; s < x + w + h; s += step * 2) { g.beginPath(); g.moveTo(s, y + h); g.lineTo(s + step, y + h); g.lineTo(s + step + h, y); g.lineTo(s + h, y); g.fill(); }
    g.restore();
  }

  // ------------------------------------------------------------------ panneaux (espace 2048 px ↔ 64 m)
  function makePanels(W, H, r, o = {}) {
    const U = 32, P = [], hs = o.hs || [2, 2, 3, 3, 4, 6], ws = o.ws || [2, 3, 4, 4, 5, 6, 8];
    let y = 0;
    while (y < H) {
      let h = U * pick(r, hs); if (H - (y + h) < U * 1.5) h = H - y;
      let x = 0;
      while (x < W) {
        let w = U * pick(r, ws); if (W - (x + w) < U * 1.5) w = W - x;
        const k = r(), p = {
          x, y, w, h, l: r(), l2: r(), hz: 0.42 + r() * 0.16, rivet: r() < 0.6, stripe: r() < (o.stripe ?? 0.03),
          kind: k < 0.015 ? 'dark' : k < 0.035 ? 'bare' : k < 0.045 ? 'accent' : k < 0.11 ? 'fresh' : 'std',
          label: r() < (o.label ?? 0.05) ? pick(r, labels) : null, ports: [], leds: [],
        };
        if (w > 60 && h > 60 && r() < 0.14) { const hw = Math.min(w - 28, 34 + r() * 60), hh = Math.min(h - 28, 30 + r() * 40); p.hatch = [x + 14 + (w - 28 - hw) * r(), y + 14 + (h - 28 - hh) * r(), hw, hh]; }
        if (r() < (o.win || 0)) {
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
  // pal : {std:[r,g,b], accent:[[r,g,b],[r,g,b]]} — teinte de base de la coque
  function panelRGB(p, light, pal) {
    if (pal && p.kind === 'std') { const b = pal.std, l = 0.86 + p.l * 0.18, w = (p.l2 - 0.5) * (light ? 0.05 : 0.025); return [b[0] * l + w, b[1] * l, b[2] * l - w * 1.4]; }
    if (pal && p.kind === 'accent' && pal.accent) return p.l < 0.5 ? pal.accent[0] : pal.accent[1];
    if (light) switch (p.kind) {
      case 'dark': return [0.40, 0.42, 0.45];
      case 'bare': return [0.58, 0.59, 0.61];
      case 'accent': return p.l < 0.5 ? [0.72, 0.42, 0.16] : [0.50, 0.21, 0.15];
      case 'fresh': return pal ? pal.std.map(c => Math.min(1, c * 1.14)) : [0.88, 0.88, 0.86];
      default: { const l = 0.70 + p.l * 0.12, w = (p.l2 - 0.5) * 0.05; return [l + w, l, l - w * 1.4]; }
    }
    switch (p.kind) {
      case 'dark': return [0.08, 0.085, 0.09];
      case 'bare': return [0.42, 0.42, 0.43];
      case 'accent': return p.l < 0.6 ? [0.78, 0.58, 0.10] : [0.55, 0.18, 0.12];
      case 'fresh': return pal ? pal.std.map(c => c * 1.5) : [0.30, 0.31, 0.32];
      default: { const l = 0.15 + p.l * 0.09, w = (p.l2 - 0.5) * 0.03; return [l + w, l + w * 0.3, l + 0.012]; }
    }
  }
  function panelRM(p, light) {
    if (light) switch (p.kind) { case 'bare': return [0.32, 0.85]; case 'dark': return [0.5, 0.2]; case 'fresh': return [0.36, 0.1]; case 'accent': return [0.5, 0.08]; default: return [0.45 + p.l2 * 0.2, 0.1 + p.l * 0.1]; }
    switch (p.kind) { case 'bare': return [0.35, 0.9]; case 'accent': return [0.5, 0.12]; case 'dark': return [0.7, 0.3]; default: return [0.48 + p.l2 * 0.22, 0.4 + p.l * 0.35]; }
  }
  function drawPanels(g, P, mode, light, pal) {
    for (const p of P) {
      const { x, y, w, h } = p;
      if (mode === 'col') {
        g.fillStyle = css(panelRGB(p, light, pal)); g.fillRect(x, y, w, h);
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
  const grimeA = fieldCanvas(fbmField(256, 4, 4, 5, seed + 77), 256, v => { const c = 255 * (0.74 + 0.26 * Math.min(1, v * 1.25)); return [c, c * 0.985, c * 0.965]; });
  const grimeB = fieldCanvas(fbmField(256, 24, 3, 3, seed + 78), 256, v => { const c = 255 * (0.86 + 0.14 * v); return [c, c, c]; });
  function grime(g, W, H, strength = 1) {
    g.save(); g.globalCompositeOperation = 'multiply'; g.globalAlpha = strength;
    drawField(g, grimeA, 256, W, H); drawField(g, grimeB, 256, W, H); g.restore();
  }
  // tuile complète : couleur / relief / rugosité-métal / émissif
  function buildTile(light, sd, o, colSize, pal) {
    const r = mulberry32(sd), P = makePanels(2048, 2048, r, o), out = {};
    for (const [mode, size] of [['col', colSize], ['bump', 1024], ['rm', 1024], ['emi', 1024]]) {
      const c = cnv(size, size), g = c.getContext('2d'), k = size / 2048;
      g.setTransform(k, 0, 0, k, 0, 0);
      if (mode === 'emi') { g.fillStyle = '#000'; g.fillRect(0, 0, 2048, 2048); }
      drawPanels(g, P, mode, light, pal);
      if (mode === 'col') grime(g, 2048, 2048, (light ? 1 : 0.7) * (o.grime ?? 1));
      out[mode] = ctex(c, mode === 'col' || mode === 'emi');
    }
    return out;
  }

  // ------------------------------------------------------------------ atlas de livrée (2048) : draw(L) avec des aides de dessin
  function liveryAtlas(draw) {
    const cache = new Map(), out = {};
    for (const [mode, size] of [['col', 2048], ['bump', 1024], ['rm', 1024], ['emi', 1024]]) {
      const c = cnv(size, size), g = c.getContext('2d'), k = size / 2048;
      g.setTransform(k, 0, 0, k, 0, 0);
      if (mode === 'emi') { g.fillStyle = '#000'; g.fillRect(0, 0, 2048, 2048); }
      const L = {
        g, mode,
        region(key, R, light, o, fn, pal) {
          if (!cache.has(key)) cache.set(key, makePanels(R[2], R[3], mulberry32(key.length * 977 + R[1] * 13 + R[0] + seed), o));
          g.save(); g.beginPath(); g.rect(R[0], R[1], R[2], R[3]); g.clip(); g.translate(R[0], R[1]);
          drawPanels(g, cache.get(key), mode, light, pal);
          if (mode === 'col') grime(g, R[2], R[3], light ? 0.8 : 0.6);
          fn && fn(R[2], R[3]); g.restore();
        },
        txt(s, x, y, px, col, rm = 0.32) {
          g.font = `bold ${px}px "Arial Narrow", Arial, sans-serif`; g.textBaseline = 'top';
          if (mode === 'col') { g.fillStyle = col; g.fillText(s, x, y); }
          else if (mode === 'rm') { g.fillStyle = `rgb(0,${rm * 255 | 0},20)`; g.fillText(s, x, y); }
        },
        band(x, y, w, h, col, ro = 0.4) { if (mode === 'col') { g.fillStyle = col; g.fillRect(x, y, w, h); } else if (mode === 'rm') { g.fillStyle = `rgb(0,${ro * 255 | 0},20)`; g.fillRect(x, y, w, h); } },
        haz(x, y, w, h, c1, c2) { if (mode === 'col') hazard(g, x, y, w, h, 16, c1, c2); else if (mode === 'rm') { g.fillStyle = 'rgb(0,120,20)'; g.fillRect(x, y, w, h); } },
        // rangée de baies vitrées éclairées
        windows(x0, x1, y, w, h, step, lit = 0.85) {
          for (let x = x0; x + w <= x1; x += step) {
            if (mode === 'col') { g.fillStyle = '#2a2c30'; g.fillRect(x - 3, y - 3, w + 6, h + 6); g.fillStyle = '#07090c'; g.fillRect(x, y, w, h); }
            else if (mode === 'bump') { g.fillStyle = gray(0.25); g.fillRect(x, y, w, h); }
            else if (mode === 'rm') { g.fillStyle = 'rgb(0,8,0)'; g.fillRect(x, y, w, h); }
            else { const b = ((x * 7919 + y * 31) % 13) / 13; if (b < 1 - lit) continue; const q = 0.45 + 0.55 * b; g.fillStyle = `rgb(${255 * q | 0},${210 * q | 0},${160 * q | 0})`; g.fillRect(x + 1, y + 1, w - 2, h - 2); }
          }
        },
        paint(fn) { if (mode === 'col') fn(g); },
      };
      draw(L);
      out[mode] = ctex(c, mode === 'col' || mode === 'emi');
    }
    return out;
  }

  // ------------------------------------------------------------------ isolant multicouche, radiateurs, dégradé de panache
  function foilTex(gold = true) {
    const H = fbmField(256, 6, 6, 5, seed + 501, true), nor = normalCanvas(H, 256, 3.2);
    const r = mulberry32(seed + 909), col = cnv(1024, 1024), rm = cnv(512, 512), g = col.getContext('2d'), h = rm.getContext('2d');
    const P = makePanels(2048, 2048, r, { hs: [6, 8, 8, 12], ws: [8, 12, 16], label: 0 });
    g.setTransform(0.5, 0, 0, 0.5, 0, 0); h.setTransform(0.25, 0, 0, 0.25, 0, 0);
    for (const p of P) {
      const silver = gold ? p.l < 0.04 : p.l < 0.9, c = silver ? [0.80 + p.l2 * 0.06, 0.80 + p.l2 * 0.06, 0.82 + p.l2 * 0.05] : [0.86 + p.l2 * 0.06, 0.60 + p.l2 * 0.08, 0.26 + p.l * 0.08];
      g.fillStyle = css(c); g.fillRect(p.x, p.y, p.w, p.h);
      h.fillStyle = `rgb(0,${(0.34 + p.l * 0.2) * 255 | 0},${silver ? 200 : 140})`; h.fillRect(p.x, p.y, p.w, p.h);
    }
    g.save(); g.globalCompositeOperation = 'multiply'; drawField(g, fieldCanvas(H, 256, v => { const q = 255 * (0.62 + 0.38 * v); return [q, q, q]; }), 256, 2048, 2048); g.restore();
    g.strokeStyle = 'rgba(190,186,176,0.8)'; g.lineWidth = 12; h.strokeStyle = 'rgb(0,150,170)'; h.lineWidth = 22;
    for (const p of P) { g.strokeRect(p.x, p.y, p.w, p.h); h.strokeRect(p.x, p.y, p.w, p.h); }
    return { col: ctex(col, true), rm: ctex(rm, false), nor: ctex(nor, false) };
  }
  function radTex(base = '#26282b') {
    const col = cnv(1024, 1024), g = col.getContext('2d');
    g.fillStyle = base; g.fillRect(0, 0, 1024, 1024);
    for (let y = 0; y < 1024; y += 16) { g.fillStyle = 'rgba(120,118,112,0.55)'; g.fillRect(0, y, 1024, 3); g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, y + 3, 1024, 2); }
    g.save(); g.globalCompositeOperation = 'multiply'; drawField(g, grimeA, 256, 1024, 1024); g.restore();
    const emi = cnv(256, 512), e = emi.getContext('2d');
    for (let x = 0; x < 256; x++) { const u = x / 255, b = Math.pow(1 - u, 1.6) * 0.95 + 0.05; e.fillStyle = `rgb(${255 * b | 0},${255 * b | 0},${255 * b | 0})`; e.fillRect(x, 0, 1, 512); }
    e.globalCompositeOperation = 'multiply'; for (let y = 0; y < 512; y += 8) { e.fillStyle = 'rgb(255,255,255)'; e.fillRect(0, y, 256, 3); e.fillStyle = 'rgb(90,90,90)'; e.fillRect(0, y + 3, 256, 5); }
    return { col: ctex(col, true), emi: ctex(emi, true) };
  }
  function plumeTex(pow = 2.2) { const c = cnv(8, 256), g = c.getContext('2d'); for (let y = 0; y < 256; y++) { const v = 1 - y / 255, b = Math.pow(v, pow); g.fillStyle = `rgb(${255 * b | 0},${255 * b | 0},${255 * b | 0})`; g.fillRect(0, y, 8, 1); } const t = ctex(c, true); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t; }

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
    if (o.transparent) Object.assign(M, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: true, color: new THREE.Color(0, 0, 0), metalness: 1, envMapIntensity: 0 }); // pas de reflet du soleil : seulement l'émission
    const U = { uDetA: { value: o.detA ?? 0.9 }, uDetR: { value: o.detR ?? 1 } };
    if (NOEUDS) VT.navireNoeuds(M, U, o);   // WebGPU : les mêmes retouches en nœuds (vaisseau-tsl.js)
    else M.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, U);
      sh.fragmentShader = 'uniform float uDetA, uDetR;\n' + sh.fragmentShader
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
#ifdef USE_AOMAP
  vec3 shipDet = texture2D( aoMap, vAoMapUv ).rgb;
  diffuseColor.rgb *= mix( 1.0, shipDet.b * 2.0, uDetA );
  roughnessFactor = clamp( roughnessFactor * mix( 1.0, 0.55 + shipDet.g * 0.9, uDetR ), 0.04, 1.0 );
#endif`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
#if defined( USE_BUMPMAP ) && defined( USE_NORMALMAP_TANGENTSPACE )
  normal = perturbNormalArb( - vViewPosition, normal, dHdxy_fwd(), faceDirection );
#endif`)
        .replace('#include <emissivemap_fragment>', o.lights ? `#include <emissivemap_fragment>
#ifdef USE_COLOR
  totalEmissiveRadiance *= vColor.rgb;
#endif` : o.soft ? `#include <emissivemap_fragment>
  totalEmissiveRadiance *= pow( abs( dot( normalize( normal ), normalize( vViewPosition ) ) ), ${(o.softPow ?? 2.5).toFixed(2)} );` : '#include <emissivemap_fragment>');
    };
    // même code injecté que l'Astrée pour une même clé : les programmes peuvent être partagés sans risque
    if (!NOEUDS) M.customProgramCacheKey = () => 'shipkit' + (o.lights ? 'L' : '') + (o.soft ? 'S' + (o.softPow ?? 2.5) : '');
    M.name = o.name || '';
    own.mat.add(M); return M;
  }

  // ------------------------------------------------------------------ géométrie
  const buckets = new Map();
  const put = (key, g) => { if (!buckets.has(key)) buckets.set(key, []); buckets.get(key).push(g); return g; };
  const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _up = V3(0, 1, 0);
  const mtx = (p, r = [0, 0, 0], s = [1, 1, 1]) => new THREE.Matrix4().compose(_p.set(...p), _q.setFromEuler(_e.set(r[0], r[1], r[2])), _s.set(...(typeof s === 'number' ? [s, s, s] : s)));
  // révolution autour de Z ; profil [[rayon, z]…] en z croissants (normales vers l'extérieur)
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
    g.rotateX(Math.PI / 2);
    return g;
  }
  const latheAngle = a => a + Math.PI / 2;
  function box(w, h, d, uvS = S) {
    const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv, dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]], ou = rnd() * 4, ov = rnd() * 4;
    for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) { const i = f * 4 + k; uv.setXY(i, ou + uv.getX(i) * dims[f][0] / uvS, ov + uv.getY(i) * dims[f][1] / uvS); }
    return g;
  }
  function boxRegion(w, h, d, R, faces = [0, 1, 2, 3], other = R) {
    const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv;
    for (let f = 0; f < 6; f++) { const Q = faces.includes(f) ? R : other; for (let k = 0; k < 4; k++) { const i = f * 4 + k; uv.setXY(i, (Q[0] + uv.getX(i) * Q[2]) / 2048, 1 - (Q[1] + (1 - uv.getY(i)) * Q[3]) / 2048); } }
    return g;
  }
  const at = (g, p, r, s) => g.applyMatrix4(mtx(p, r, s));
  const scaleUV = (g, su, sv) => { const uv = g.attributes.uv, ou = rnd() * 4, ov = rnd() * 4; for (let i = 0; i < uv.count; i++) uv.setXY(i, ou + uv.getX(i) * su, ov + uv.getY(i) * sv); return g; };
  const torus = (R, r, rs, ts) => scaleUV(new THREE.TorusGeometry(R, r, rs, ts), TAU * R / S, TAU * r / S);
  const sphere = (r, ws, hs) => scaleUV(new THREE.SphereGeometry(r, ws, hs), TAU * r / S, Math.PI * r / S);
  // segment de tube (cylindre) entre deux points, UV en mètres
  function tube(a, b, r, seg = 12) {
    const d = V3().subVectors(b, a), L = d.length();
    const g = scaleUV(new THREE.CylinderGeometry(r, r, L, seg, 1, true), TAU * r / S, L / S);
    g.applyMatrix4(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(_up, d.normalize()), V3(1, 1, 1)));
    return g;
  }

  // ------------------------------------------------------------------ instances
  const inst = {};
  const addI = (key, m, c) => { (inst[key] || (inst[key] = [])).push({ m, c }); };
  function strutM(a, b, r) {
    const d = new THREE.Vector3().subVectors(b, a), L = d.length();
    return new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(_up, d.normalize()), V3(r, L, r));
  }
  const strut = (a, b, r, key = 'S:main:strut', c) => addI(key, strutM(a, b, r), c);
  function surfBoxM(cx, cy, R, a, z, w, h, d) {
    return new THREE.Matrix4().compose(V3(cx + (R + h / 2) * Math.cos(a), cy + (R + h / 2) * Math.sin(a), z), new THREE.Quaternion().setFromEuler(_e.set(0, 0, a - Math.PI / 2)), V3(w, h, d));
  }
  const GREY = [[0.72, 0.72, 0.7], [0.6, 0.6, 0.6], [0.78, 0.77, 0.74], [0.46, 0.47, 0.49], [0.66, 0.64, 0.6], [0.7, 0.5, 0.26]];
  const METALC = [[0.35, 0.35, 0.36], [0.22, 0.22, 0.23], [0.5, 0.5, 0.5], [0.8, 0.58, 0.28], [0.28, 0.27, 0.25]];
  const colOf = (pal, r) => { const c = pick(r, pal); return new THREE.Color(c[0], c[1], c[2]); };
  function greebleRing(sec, cx, cy, R, z0, z1, n, opts = {}) {
    const r = rnd, grp = opts.grp || 'S', pal = opts.pal || GREY;
    for (let i = 0; i < n; i++) {
      const a = (opts.a0 ?? 0) + r() * (opts.aLen ?? TAU), z = z0 + r() * (z1 - z0);
      if (opts.skip && opts.skip(a, z)) continue;
      const metal = r() < (opts.metal ?? 0.45), w = 0.8 + r() * (opts.w ?? 4), h = 0.4 + r() * (opts.h ?? 1.8), d = 0.8 + r() * (opts.d ?? 6);
      addI(`${grp}:${sec}:${metal ? 'gMetal' : 'gPaint'}`, surfBoxM(cx, cy, R, a, z, w, h, d), colOf(metal ? METALC : pal, r));
      if (r() < (opts.pipes ?? 0.12)) {
        const pr = 0.25 + r() * 0.5, L = 6 + r() * 20, rr = R + pr + 0.1;
        addI(`${grp}:${sec}:pipe`, strutM(V3(cx + rr * Math.cos(a + 0.03), cy + rr * Math.sin(a + 0.03), z - L / 2), V3(cx + rr * Math.cos(a + 0.03), cy + rr * Math.sin(a + 0.03), z + L / 2), pr), colOf(METALC, r));
      }
      if (r() < (opts.rails ?? 0.2)) {
        const rr = R + 0.5, L = 2 + r() * 3, b = a + 0.06;
        addI(`${grp}:${sec}:pipe`, strutM(V3(cx + rr * Math.cos(b), cy + rr * Math.sin(b), z - L / 2), V3(cx + rr * Math.cos(b), cy + rr * Math.sin(b), z + L / 2), 0.07), new THREE.Color(0.85, 0.75, 0.2));
      }
    }
  }
  // treillis triangulaire ou carré le long de Z (membrures + cadres + diagonales)
  function truss(sides, rad, z0, z1, nseg, rc, rf, rd, key = 'S:main:strut', a0 = Math.PI / 2, cx = 0, cy = 0) {
    const C = []; for (let i = 0; i < sides; i++) { const a = a0 + i / sides * TAU; C.push([cx + rad * Math.cos(a), cy + rad * Math.sin(a)]); }
    const dz = (z1 - z0) / nseg;
    for (const [x, y] of C) strut(V3(x, y, z0), V3(x, y, z1), rc, key);
    for (let i = 0; i <= nseg; i++) {
      const z = z0 + i * dz;
      for (let c = 0; c < sides; c++) { const A = C[c], B = C[(c + 1) % sides]; strut(V3(A[0], A[1], z), V3(B[0], B[1], z), rf, key); }
      if (i < nseg) for (let c = 0; c < sides; c++) { const A = C[c], B = C[(c + 1) % sides], f = (i + c) % 2; strut(V3(A[0], A[1], z + (f ? dz : 0)), V3(B[0], B[1], z + (f ? 0 : dz)), rd, key); }
    }
    return C;
  }
  const LIGHTS = [];
  const light = (p, c, s = 1.2, mode = 'steady', ph = 0, grp = 'S') => LIGHTS.push({ p, c, s, mode, ph, grp });
  const lamp = (p, s, c, grp = 'S', r = [0, 0, 0]) => addI(`${grp}:lamp:lamp`, mtx(p, r, s), new THREE.Color(...c));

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
  const shadowed = m => { m.castShadow = true; m.receiveShadow = true; return m; };
  const U = {
    strut: new THREE.CylinderGeometry(1, 1, 1, 10, 1, true), box: new THREE.BoxGeometry(1, 1, 1), pipe: new THREE.CylinderGeometry(1, 1, 1, 8, 1, true),
    bell: new THREE.LatheGeometry([[0.2, -0.6], [0.3, -0.2], [0.55, 0.6]].map(([r, y]) => new THREE.Vector2(r, y)), 12),
    light: new THREE.IcosahedronGeometry(1, 2),
  };
  Object.values(U).forEach(g => own.geo.add(g));
  const instMesh = (geo, mat, list, shadow = true) => {
    const m = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((e, i) => { m.setMatrixAt(i, e.m); if (e.c) m.setColorAt(i, e.c); });
    m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.computeBoundingSphere();
    if (shadow) shadowed(m); return m;
  };
  // parents : {S: Group, R: Group, …} ; secZ : position de chaque section (pivot du LOD)
  // lod : distances {greeble, rcs, light} ; types : instances propres au vaisseau {type: {geo, mat, lod?, shadow?}}
  function slantBack(g, zAt, zFront) { // g : BoxGeometry déjà translatée ; recule les sommets arrière sur la diagonale
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getZ(i) < zFront - 1e-3) p.setZ(i, zAt(p.getX(i)));
    g.computeVertexNormals(); return g;
  }
  const lightSets = [];
  function assemble({ MAT, parents, secZ = {}, lod = {}, types = {}, noShadow = ['hot', 'lights'] }) {
    const dG = lod.greeble ?? 1400, dR = lod.rcs ?? 2600, dL = lod.light ?? 1600, farK = lod.lightScale ?? 4.5;
    const parentOf = grp => parents[grp] || parents.S;
    for (const [key, list] of buckets) {
      const [grp, mat] = key.split(':');
      if (!MAT[mat]) throw new Error(name + ' : matériau inconnu ' + mat);
      const m = new THREE.Mesh(merge(list), MAT[mat]); m.name = key;
      if (!noShadow.includes(mat)) shadowed(m);
      parentOf(grp).add(m);
    }
    buckets.clear();
    const lods = {};
    const lodFor = (grp, sec, far) => {
      const key = grp + sec + far; if (lods[key]) return lods[key];
      const l = new THREE.LOD(), inner = new THREE.Group(); l.name = `lod-${sec}-${far}`; l.position.z = secZ[sec] ?? 0; inner.position.z = -l.position.z;
      l.addLevel(inner, 0); l.addLevel(new THREE.Object3D(), far);
      parentOf(grp).add(l); return (lods[key] = inner);
    };
    const T = {
      strut: { geo: U.strut, mat: MAT.gMetal, defCol: new THREE.Color(0.34, 0.34, 0.35) },
      foilpipe: { geo: U.strut, mat: MAT.foil, noCol: true },
      nozstrut: { geo: U.strut, mat: MAT.nozzle, noCol: true },
      pod: { geo: U.box, mat: MAT.cargo },
      lamp: { geo: U.box, mat: MAT.lights, shadow: false },
      gPaint: { geo: U.box, mat: MAT.gPaint, lod: dG },
      gMetal: { geo: U.box, mat: MAT.gMetal, lod: dG },
      pipe: { geo: U.pipe, mat: MAT.gMetal, lod: dG },
      rcs: { geo: U.box, mat: MAT.gPaint, lod: dR },
      bell: { geo: U.bell, mat: MAT.nozzle, lod: dR },
      ...types,
    };
    for (const [key, list] of Object.entries(inst)) {
      if (!list.length) continue;
      const [grp, sec, type] = key.split(':'), t = T[type];
      if (!t) throw new Error(name + ' : type d\'instance inconnu ' + type);
      const L = t.noCol ? list.map(e => ({ m: e.m })) : t.defCol ? list.map(e => ({ m: e.m, c: e.c || t.defCol })) : list;
      const m = Object.assign(instMesh(t.geo, t.mat, L, t.shadow ?? true), { name: key });
      (t.lod ? lodFor(grp, sec, t.lod) : parentOf(grp)).add(m);
    }
    for (const grp of Object.keys(parents)) {
      const L = LIGHTS.filter(l => l.grp === grp); if (!L.length) continue;
      const lo = new THREE.LOD(); lo.name = 'feux-' + grp;
      const mk = k => { const m = new THREE.InstancedMesh(U.light, MAT.lights, L.length); L.forEach((l, i) => { m.setMatrixAt(i, mtx(l.p, [0, 0, 0], l.s * k)); m.setColorAt(i, new THREE.Color(...l.c)); }); m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere(); m.frustumCulled = false; return m; };
      const near = mk(1), far = mk(farK);
      lo.addLevel(near, 0); lo.addLevel(far, dL);
      parentOf(grp).add(lo); lightSets.push({ L, meshes: [near, far] });
    }
  }
  const _c = new THREE.Color();
  function updateLights(t) {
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
  }
  const triCount = o => { const g = o.geometry, n = (g.index ? g.index.count : g.attributes.position.count) / 3; return Math.round(n * (o.isInstancedMesh ? o.count : 1)); };
  function stats() {
    const acc = { near: { drawCalls: 0, triangles: 0 }, far: { drawCalls: 0, triangles: 0 } };
    const walk = (o, mode, lvl = false) => { // un niveau de LOD compte même s'il est masqué à l'instant
      if (!o.visible && !lvl) return;
      if (o.isLOD) { const lv = o.levels; walk(mode === 'near' ? lv[0].object : lv[lv.length - 1].object, mode, true); return; }
      if (o.isMesh) { acc[mode].drawCalls++; acc[mode].triangles += triCount(o); }
      for (const c of o.children) walk(c, mode);
    };
    for (const mode of ['near', 'far']) for (const c of group.children) walk(c, mode);
    return acc;
  }
  function dispose() {
    group.traverse(o => { if (o.isInstancedMesh) o.dispose(); });
    group.removeFromParent();
    group.traverse(o => { if (o.geometry) own.geo.add(o.geometry); });
    own.geo.forEach(g => g.dispose()); own.mat.forEach(m => m.dispose()); own.tex.forEach(t => t.dispose());
  }

  return {
    THREE, TAU, V3, rnd, pick, S, DET, progress, group, ready, own, mulberry32,
    cnv, ctex, rep, gray, css, fbmField, fieldCanvas, drawField, normalCanvas, hazard, makePanels, drawPanels, grime, grimeA, buildTile, liveryAtlas, foilTex, radTex, plumeTex,
    shipMat, photoRep,
    put, mtx, rev, latheAngle, box, boxRegion, at, scaleUV, torus, sphere, tube, slantBack,
    addI, strutM, strut, surfBoxM, greebleRing, truss, light, lamp, colOf, GREY, METALC, U,
    merge, assemble, updateLights, stats, dispose, shadowed,
  };
}
