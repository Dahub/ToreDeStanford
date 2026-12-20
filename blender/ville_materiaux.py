# ============================================================================
#  VILLE — bibliothèque de matériaux partagée du kit de bâtiments (docs/ville-cyberpunk.md § 5)
#
#  blender -b --factory-startup -P blender/ville_materiaux.py -- <dossier du projet>
#      VILLE_TEX_MAX=1024 : plafonne la résolution (essais) ; par défaut 2048 pour les grandes surfaces, 1024 sinon
#
#  Sortie : modeles/ville/materiaux/
#    · <carte>_c.webp : couleur (sRGB) + rugosité dans l'alpha       · <carte>_n.webp : normales (convention OpenGL)
#    · materiaux.json : définition de chaque matériau ville_* (carte, échelle en mètres par répétition, rugosité,
#      métal, part teintable, émission) ; ville/kit.js crée les matériaux Three.js à partir de ce fichier.
#  Les maillages du kit portent des UV en mètres (1 unité = 1 m) : la répétition vaut 1 / échelle.
#
#  Textures photo : Poly Haven (https://polyhaven.com), licence CC0, téléchargées en 1k/2k (diffuse, nor_gl, rough)
#  et mises en cache dans blender/_cuisson/polyhaven (ignoré par git). Sources : table PHOTO ci-dessous.
#  Textures procédurales (générées ici, numpy) : fenêtres de nuit, feuille de bandes, grilles, bâche, coulures.
# ============================================================================
import bpy, os, sys, json, math, time, urllib.request
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from atelier import log

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ROOT = argv[0] if argv else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'modeles', 'ville', 'materiaux')
CACHE = os.path.join(ROOT, 'blender', '_cuisson', 'polyhaven')
TEXMAX = int(os.environ.get('VILLE_TEX_MAX', 2048))
os.makedirs(OUT, exist_ok=True); os.makedirs(CACHE, exist_ok=True)
rng = np.random.default_rng(2077)

# ---------------------------------------------------------------- photos CC0 (Poly Haven) : carte → (identifiant, résolution)
PHOTO = {
    'beton_sale':      ('concrete_wall_006', 2048),      # béton taché, 2 m
    'beton_panneaux':  ('concrete_panels', 2048),        # panneaux préfabriqués, 8 m
    'beton_strie':     ('ribbed_concrete_wall', 1024),   # béton strié, 2 m
    'tole_rouillee':   ('rusty_corrugated_iron', 2048),  # tôle ondulée rouillée, 2 m
    'tole_ondulee':    ('corrugated_iron_02', 1024),     # tôle ondulée galvanisée, 2,7 m (teintable)
    'tole_nervuree':   ('box_profile_metal_sheet', 1024),# bac acier nervuré, 2 m (teintable)
    'conteneur':       ('container_side', 1024),         # flanc de conteneur, 1,94 m (teintable)
    'metal_peint':     ('rusty_painted_metal', 1024),    # métal peint écaillé, 2,2 m (teintable)
    'metal_rouille':   ('rusty_metal_02', 1024),         # métal rouillé, 1 m
    'rideau':          ('rusty_metal_shutter', 1024),    # rideau de fer, 1,9 m
    'carrelage':       ('square_tiled_wall', 1024),      # carrelage de façade, 2 m
    'brique':          ('red_bricks_02', 1024),          # briques sales, 2,5 m
    'enduit':          ('worn_plaster_wall', 1024),      # enduit usé, 1,8 m (teintable)
    'enduit_ecaille':  ('peeling_painted_wall', 1024),   # peinture qui s'écaille, 1,8 m (teintable)
    'bois':            ('weathered_planks', 1024),       # planches grises, 2 m
    'bitume':          ('asphalt_03', 1024),             # toitures-terrasses, 2 m
}

UA = {'User-Agent': 'Mozilla/5.0 (texture-fetch)'}   # client générique : l'agent par défaut de urllib reçoit un 403
def _get(url, timeout):
    return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout)

# matériaux teintés (par bâtiment ou par variante) dont la photo est franchement colorée : part de neutralisation, gris visé
NEUTRE = {'conteneur': (1.0, 0xbdb9b2), 'tole_nervuree': (1.0, 0xc4c2bc), 'metal_peint': (0.8, 0xbab6ae), 'enduit_ecaille': (0.75, 0xd6d0c4),
          'enduit': (0.5, 0xd8d2c8)}

def fetch(asset, kind, res):
    """Télécharge (une fois) la carte 'Diffuse' | 'nor_gl' | 'Rough' d'un asset Poly Haven, en jpg."""
    k = '1k' if res <= 1024 else '2k'
    path = os.path.join(CACHE, f'{asset}_{kind}_{k}.jpg')
    if os.path.exists(path) and os.path.getsize(path) > 1000: return path
    if os.environ.get('VILLE_TELECHARGER') != '1': return None   # hors ligne : repli sur les textures du dépôt / procédurales
    if not hasattr(fetch, 'files'): fetch.files = {}
    if asset not in fetch.files:
        with _get(f'https://api.polyhaven.com/files/{asset}', 60) as r:
            fetch.files[asset] = json.loads(r.read().decode('utf-8'))
    url = fetch.files[asset][kind][k]['jpg']['url']
    assert url.startswith('https://dl.polyhaven.org/'), url
    log('téléchargement', url)
    with _get(url, 120) as r, open(path + '.part', 'wb') as f: f.write(r.read())
    os.replace(path + '.part', path)
    return path

# ---------------------------------------------------------------- images : numpy (lignes du haut vers le bas, RGBA 0..1) ↔ Blender
def load_np(path, size):
    im = bpy.data.images.load(path)
    im.colorspace_settings.name = 'Non-Color'   # valeurs brutes (pas de linéarisation)
    if im.size[0] != size: im.scale(size, size)
    a = np.empty(size * size * 4, np.float32); im.pixels.foreach_get(a)
    bpy.data.images.remove(im)
    return a.reshape(size, size, 4)[::-1].copy()

SIZES = {}
def save_np(arr, name, quality=86):
    h, w = arr.shape[:2]
    if arr.shape[2] == 3: arr = np.concatenate([arr, np.ones((h, w, 1), np.float32)], 2)
    im = bpy.data.images.new(name, w, h, alpha=True, float_buffer=False)
    im.colorspace_settings.name = 'Non-Color'
    im.pixels.foreach_set(np.clip(arr[::-1], 0, 1).astype(np.float32).ravel())
    path = os.path.join(OUT, name + '.webp')
    im.filepath_raw = path; im.file_format = 'WEBP'
    bpy.context.scene.render.image_settings.quality = quality
    try: im.save(filepath=path, quality=quality)
    except TypeError: im.save()
    bpy.data.images.remove(im)
    SIZES[name] = os.path.getsize(path)
    log('écrit', name + '.webp', f'{w}×{h}', f'{SIZES[name] / 1024:.0f} Ko')

# ---------------------------------------------------------------- outils procéduraux (périodiques : tout se répète sans couture)
def vnoise(n, g, seed=None):
    """Bruit de valeur périodique n×n, grille g×g, interpolation cosinus."""
    r = np.random.default_rng(seed) if seed is not None else rng
    G = r.random((g, g)).astype(np.float32)
    x = np.arange(n) * g / n; i0 = np.floor(x).astype(int); f = x - i0; f = (1 - np.cos(f * math.pi)) / 2
    i1 = (i0 + 1) % g; i0 %= g
    a = G[i0][:, i0] * (1 - f)[None, :] + G[i0][:, i1] * f[None, :]
    b = G[i1][:, i0] * (1 - f)[None, :] + G[i1][:, i1] * f[None, :]
    return a * (1 - f)[:, None] + b * f[:, None]

def fbm(n, g=4, oct=5, seed=None):
    out = np.zeros((n, n), np.float32); amp, tot = 1.0, 0.0
    for o in range(oct):
        gg = g * 2 ** o
        if gg > n: break
        out += amp * vnoise(n, gg, None if seed is None else seed + o); tot += amp; amp *= 0.5
    return out / tot

def blur(a, sx, sy=None):
    """Flou gaussien périodique (FFT), écarts en pixels (sx horizontal, sy vertical)."""
    sy = sx if sy is None else sy
    h, w = a.shape[:2]
    fy = np.fft.fftfreq(h)[:, None]; fx = np.fft.fftfreq(w)[None, :]
    k = np.exp(-2 * (math.pi ** 2) * ((fx * sx) ** 2 + (fy * sy) ** 2))
    if a.ndim == 2: return np.real(np.fft.ifft2(np.fft.fft2(a) * k)).astype(np.float32)
    return np.stack([blur(a[..., c], sx, sy) for c in range(a.shape[2])], 2)

def normal_from_height(hgt, strength):
    """Hauteur (lignes du haut vers le bas) → normales OpenGL (vert vers le haut de l'image)."""
    dx = (np.roll(hgt, -1, 1) - np.roll(hgt, 1, 1)) * 0.5
    dy = (np.roll(hgt, -1, 0) - np.roll(hgt, 1, 0)) * 0.5
    nx, ny, nz = -dx * strength, dy * strength, np.ones_like(hgt)
    l = np.sqrt(nx * nx + ny * ny + nz * nz)
    return np.stack([nx / l * 0.5 + 0.5, ny / l * 0.5 + 0.5, nz / l * 0.5 + 0.5], 2)

def srgb(h): return np.array([((h >> s) & 255) / 255 for s in (16, 8, 0)], np.float32)
def rect(a, x0, y0, x1, y1, col, alpha=None):
    """Remplit un rectangle (coordonnées 0..1, y vers le bas) d'une couleur, avec mélange facultatif."""
    h, w = a.shape[:2]
    X0, X1 = int(round(x0 * w)), int(round(x1 * w)); Y0, Y1 = int(round(y0 * h)), int(round(y1 * h))
    if X1 <= X0 or Y1 <= Y0: return
    c = np.asarray(col, np.float32)
    if alpha is None: a[Y0:Y1, X0:X1, :len(c)] = c
    else: a[Y0:Y1, X0:X1, :len(c)] = a[Y0:Y1, X0:X1, :len(c)] * (1 - alpha) + c * alpha

# ---------------------------------------------------------------- 1 bis. repli sans téléchargement : textures CC0 du dépôt + procédural
#  tex/f, tex/g : photos Poly Haven (CC0) déjà publiées avec le diorama ; le reste est généré ici.
SOURCES = {}
def _repo(rel, N): return load_np(os.path.join(ROOT, rel), N)[..., :3]
def _lum(c): return c[..., 0] * 0.3 + c[..., 1] * 0.59 + c[..., 2] * 0.11
def _mix(a, b, t):
    t = t[..., None] if np.ndim(t) == 2 else t
    return a * (1 - t) + b * t
def _col(h, N=None): return srgb(h)[None, None, :]
def _rgba(c, rough): return np.concatenate([np.clip(c, 0, 1), np.broadcast_to(np.asarray(rough, np.float32), c.shape[:2])[..., None]], 2)
def _streaks(N, count, seed, lmin=60, lmax=700, w=1.5):
    r = np.random.default_rng(seed); s = np.zeros((N, N), np.float32)
    for _ in range(count):
        x = r.integers(0, N); y = r.integers(0, N); L = int(r.uniform(lmin, lmax)); a = r.uniform(0.2, 1)
        s[(y + np.arange(L)) % N, x] += (1 - np.arange(L) / L) ** 1.5 * a
    return np.clip(blur(s, w, 4) * 5, 0, 1)
def _uv(N):
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float32) / N
    return xx, yy
def _rouille(N, seed):
    a, b, c = fbm(N, 8, 5, seed), fbm(N, 32, 4, seed + 1), fbm(N, 96, 2, seed + 2)
    col = _mix(_col(0x2e1a10), _col(0x7a3c1a), np.clip(a * 1.6 - 0.3, 0, 1))
    col = _mix(col, _col(0xa8602a), np.clip((b - 0.55) * 4, 0, 1))
    col = col * (0.75 + 0.5 * c[..., None])
    pits = np.clip((c - 0.5) * 3, 0, 1) + 0.4 * b
    return col, pits
def _hp(h, s=6):   # passe-haut (relief à partir de la luminance d'une photo)
    return h - blur(h, s)

def r_tole(N, base, pitch, rust, seed, profil='sin', sens='v', amp=1.0):
    xx, yy = _uv(N)
    t = (xx if sens == 'v' else yy) * pitch
    f = t % 1
    if profil == 'sin': h = 0.5 + 0.5 * np.sin(2 * math.pi * t)
    elif profil == 'trap': h = np.clip(np.minimum(f, 1 - f) * 5 - 0.6, 0, 1)
    else: h = np.clip(1 - np.abs(f - 0.5) * 6, 0, 1)   # nervure étroite (bac acier)
    rc, pits = _rouille(N, seed)
    st = _streaks(N, 500, seed + 5)
    m = np.clip((fbm(N, 6, 5, seed + 9) - 0.5) * 3 * rust + st * rust * 1.1 + (1 - h) * 0.15 * rust, 0, 1)
    if sens == 'v': m = np.clip(m + np.clip(yy - 0.75, 0, 1) * 2 * rust, 0, 1)
    sp = fbm(N, 48, 3, seed + 3)
    c = _col(base) * (0.85 + 0.25 * sp[..., None])
    c = _mix(c, rc, m) * (0.82 + 0.18 * h[..., None])
    c = c * (1 - 0.25 * st[..., None])
    rough = 0.45 + 0.45 * m
    hh = h * amp * 9 + pits * m * 0.6
    return _rgba(c, rough), normal_from_height(blur(hh, 0.7), 2.2)

def r_metal_peint(N, seed=300, base=0xc4c2bc, chips=1.0):
    xx, yy = _uv(N)
    rc, pits = _rouille(N, seed)
    lo, hi = fbm(N, 4, 4, seed + 1), fbm(N, 40, 4, seed + 2)
    chip = np.clip(((hi * 0.6 + lo * 0.6) - 0.68) * 12 * chips, 0, 1)
    st = _streaks(N, 350, seed + 4)
    seam = ((np.abs(((xx * 2) % 1) - 0.5) > 0.494) | (np.abs(((yy * 1) % 1) - 0.5) > 0.494)).astype(np.float32)
    c = _col(base) * (0.88 + 0.2 * fbm(N, 12, 4, seed + 6)[..., None])
    c = _mix(c, rc, chip); c = _mix(c, c * _col(0x7a4a30) * 1.4, st * 0.6)
    c = c * (1 - 0.35 * seam[..., None])
    rough = 0.5 + 0.4 * chip
    h = (1 - chip) * 0.4 + pits * chip * 0.3 - seam * 0.5
    return _rgba(c, rough), normal_from_height(blur(h, 0.8), 3)

def r_rouille(N, seed=400):
    rc, pits = _rouille(N, seed)
    sc = fbm(N, 3, 4, seed + 7)
    c = rc * (0.8 + 0.4 * sc[..., None])
    return _rgba(c, 0.85 + 0.1 * pits), normal_from_height(blur(pits + sc * 0.5, 0.8), 4)

def r_rideau(N, seed=500):
    xx, yy = _uv(N)
    t = (yy * 19) % 1
    h = np.where(t < 0.8, np.sin(t / 0.8 * math.pi), -0.3)
    rc, pits = _rouille(N, seed)
    st = _streaks(N, 400, seed + 1)
    m = np.clip((fbm(N, 6, 5, seed + 2) - 0.55) * 3 + st * 0.8 + np.clip(yy - 0.8, 0, 1) * 3, 0, 1)
    c = _col(0x9a9c98) * (0.85 + 0.2 * fbm(N, 40, 3, seed + 3)[..., None])
    c = _mix(c, rc, m) * (0.7 + 0.3 * (h[..., None] + 0.3) / 1.3)
    return _rgba(c, 0.5 + 0.4 * m), normal_from_height(blur(h * 6 + pits * m * 0.5, 0.7), 2)

def r_beton(N, seed=600, joints=None, stries=0, taches=1.0, src='tex/g/grey_plaster_02_diff.jpg', rep=1):
    base = _repo(src, N // rep)
    if rep > 1: base = np.tile(base, (rep, rep, 1))
    nrm = _repo(src.replace('_diff', '_nor_gl'), N // rep)
    if rep > 1: nrm = np.tile(nrm, (rep, rep, 1))
    xx, yy = _uv(N)
    l = _lum(base); c = (l / max(l.mean(), 1e-3))[..., None] * _col(0x8d8a84)
    st = _streaks(N, 700, seed + 1)
    blot = np.clip((fbm(N, 5, 6, seed + 2) - 0.45) * 2.2, 0, 1) * taches
    c = c * (1 - 0.35 * blot[..., None]) * (1 - 0.3 * st[..., None])
    c = _mix(c, c * _col(0x6a5a40) * 1.5, np.clip(blot - 0.3, 0, 1) * 0.5)
    h = np.zeros((N, N), np.float32)
    if stries:
        f = (xx * stries) % 1; h += np.clip(1 - np.abs(f - 0.5) * 3.2, 0, 1) * 1.2
        c = c * (0.8 + 0.25 * h[..., None] / 1.2)
    if joints:
        jx, jy = joints
        j = ((np.abs(((xx * jx) % 1) - 0.5) > 0.495) | (np.abs(((yy * jy) % 1) - 0.5) > 0.493)).astype(np.float32)
        holes = np.zeros((N, N), np.float32)
        for hx in (0.15, 0.5, 0.85):
            for hy in (0.2, 0.8):
                d = np.sqrt(((xx * jx) % 1 - hx) ** 2 * (jy / jx) ** -2 + ((yy * jy) % 1 - hy) ** 2)
                holes = np.maximum(holes, np.clip(1 - d / 0.02, 0, 1))
        c = c * (1 - 0.55 * j[..., None]) * (1 - 0.5 * holes[..., None])
        c = c * (1 - 0.18 * blur(j, 3)[..., None])   # coulures au joint
        h -= j * 1.5 + holes
    n2 = normal_from_height(blur(h, 0.8), 3)
    nrm = np.clip((nrm - 0.5) * 0.8 + (n2 - 0.5), -0.5, 0.5) + 0.5
    return _rgba(c, 0.92), nrm

def r_photo(N, src, tint=None, neutre=0.0, relief=4.0, seed=700, crasse=0.6, rough=0.88):
    c = _repo(src, N)
    l = _lum(c)
    if neutre: c = _mix(c, (l / max(l.mean(), 1e-3))[..., None] * _col(tint or 0xd8d2c8), neutre)
    st = _streaks(N, 500, seed)
    blot = np.clip((fbm(N, 5, 6, seed + 1) - 0.45) * 2.2, 0, 1)
    c = c * (1 - crasse * (0.4 * st + 0.35 * blot)[..., None])
    h = _hp(l, 5)
    return _rgba(c, rough), normal_from_height(blur(h, 0.6), relief * 6)

def r_ecaille(N, seed=800):
    base, nb = r_photo(N, 'tex/f/painted_plaster_wall.jpg', neutre=1.0, tint=0xdcd6cc, seed=seed)
    sous = _repo('tex/f/red_brick_03.jpg', N) * 0.85
    m = np.clip((fbm(N, 6, 6, seed + 3) * 0.7 + fbm(N, 40, 3, seed + 4) * 0.5 - 0.62) * 9, 0, 1)
    c = _mix(base[..., :3], sous, m)
    edge = np.clip(blur(m, 1.5) - m, 0, 1) * 3
    c = c * (1 - 0.4 * edge[..., None])
    h = (1 - m) * 0.6 + _hp(_lum(sous), 4) * m
    return _rgba(c, 0.9), normal_from_height(blur(h, 0.7), 5)

def r_bitume(N, seed=900):
    xx, yy = _uv(N)
    g = fbm(N, 128, 2, seed); g2 = fbm(N, 8, 5, seed + 1)
    seam = (np.abs(((yy * 2) % 1) - 0.5) > 0.485).astype(np.float32)
    patch = np.clip((fbm(N, 3, 4, seed + 2) - 0.6) * 6, 0, 1)
    c = _col(0x2a2a2a) * (0.7 + 0.6 * g[..., None]) * (0.85 + 0.3 * g2[..., None])
    c = _mix(c, _col(0x3a3630), patch * 0.7)
    c = c * (1 - 0.3 * seam[..., None])
    h = g * 0.5 + seam * 0.8 + patch * 0.3
    return _rgba(c, 0.95 - 0.15 * patch), normal_from_height(blur(h, 0.6), 4)

REPLI = {
    'beton_sale':     lambda N: r_beton(N, 600),
    'beton_panneaux': lambda N: r_beton(2048, 610, joints=(2, 2), src='tex/g/grey_plaster_02_diff.jpg', rep=2),
    'beton_strie':    lambda N: r_beton(N, 620, stries=20, taches=0.7),
    'tole_rouillee':  lambda N: r_tole(N, 0x8e8c86, 26, 1.0, 100),
    'tole_ondulee':   lambda N: r_tole(N, 0xb8b8b2, 36, 0.35, 110),
    'tole_nervuree':  lambda N: r_tole(N, 0xc8c6c0, 8, 0.3, 120, profil='bac', amp=0.8),
    'conteneur':      lambda N: r_tole(N, 0xc0bcb4, 7, 0.45, 130, profil='trap', amp=0.7),
    'metal_peint':    lambda N: r_metal_peint(N),
    'metal_rouille':  lambda N: r_rouille(N),
    'rideau':         lambda N: r_rideau(N),
    'carrelage':      lambda N: r_photo(N, 'tex/f/rectangular_facade_tiles.jpg', neutre=0.6, tint=0xd8d4cc, seed=710, crasse=0.7, rough=0.6),
    'brique':         lambda N: r_photo(N, 'tex/f/red_brick_03.jpg', seed=720, crasse=0.8),
    'enduit':         lambda N: r_photo(N, 'tex/f/painted_plaster_wall.jpg', neutre=1.0, tint=0xdcd6cc, seed=730),
    'enduit_ecaille': lambda N: r_ecaille(N),
    'bois':           lambda N: r_photo(N, 'tex/f/hinoki_planks.jpg', neutre=0.7, tint=0x9a9488, seed=740, crasse=0.9),
    'bitume':         lambda N: r_bitume(N),
}
REPLI_SRC = {k: 'procédural' for k in REPLI}
REPLI_SRC.update({'beton_sale': 'Poly Haven « grey_plaster_02 » (CC0, tex/g) + procédural', 'beton_panneaux': 'Poly Haven « grey_plaster_02 » (CC0, tex/g) + joints procéduraux',
                  'beton_strie': 'Poly Haven « grey_plaster_02 » (CC0, tex/g) + stries procédurales', 'carrelage': 'Poly Haven « rectangular_facade_tiles » (CC0, tex/f) + crasse',
                  'brique': 'Poly Haven « red_brick_03 » (CC0, tex/f) + crasse', 'enduit': 'Poly Haven « painted_plaster_wall » (CC0, tex/f), désaturé',
                  'enduit_ecaille': 'Poly Haven « painted_plaster_wall » + « red_brick_03 » (CC0, tex/f) + écaillage procédural',
                  'bois': 'Poly Haven « hinoki_planks » (CC0, tex/f), vieilli'})

# ---------------------------------------------------------------- 1. textures photo
def photos():
    for carte, (asset, res) in PHOTO.items():
        res = min(res, TEXMAX)
        t = time.time()
        paths = [fetch(asset, k, res) for k in ('Diffuse', 'Rough', 'nor_gl')]
        if not all(paths):
            c, n = REPLI[carte](1024)
            save_np(c, carte + '_c', 84); save_np(n, carte + '_n', 80); SOURCES[carte] = REPLI_SRC[carte]
            log(f'{carte} : repli ({REPLI_SRC[carte]}) {time.time() - t:.1f} s'); continue
        SOURCES[carte] = f'Poly Haven « {asset} » (CC0)'
        d = load_np(paths[0], res)
        if carte in NEUTRE:   # photo colorée d'un matériau teinté : ramenée vers un gris clair, détail conservé
            k, base = NEUTRE[carte]; l = _lum(d)
            d[..., :3] = _mix(d[..., :3], (l / max(float(l.mean()), 1e-3))[..., None] * _col(base), k)
            SOURCES[carte] += f', neutralisée à {int(k * 100)} %'
        r = load_np(paths[1], res)
        n = load_np(paths[2], res)
        c = d.copy(); c[..., 3] = r[..., 0]
        save_np(c, carte + '_c', 84)
        save_np(n[..., :3], carte + '_n', 80)
        log(f'{carte} ({asset}) : {time.time() - t:.1f} s')

# ---------------------------------------------------------------- 2. fenêtres de nuit : atlas 4×4 de pièces vues de face
#  lignes 0-1 : logements (lumière chaude, rideaux, stores) · ligne 2 : bureaux (néons froids) · ligne 3 : divers (télé,
#  néon rose, aquarium, atelier). RGB = intérieur, alpha = part émise la nuit (la lampe et ses reflets).
def fenetres():
    N = 1024; C = N // 4
    atlas = np.zeros((N, N, 4), np.float32)
    yy, xx = np.mgrid[0:C, 0:C].astype(np.float32) / C
    for row in range(4):
        for col in range(4):
            r = np.random.default_rng(100 + row * 4 + col)
            cell = np.zeros((C, C, 4), np.float32)
            if row < 2:     # logement
                wall = srgb(int(r.choice([0xb8916a, 0xc9a47a, 0xa86f5a, 0x8f8a6e, 0xc4b59a, 0x9c6b4e, 0xb58a8a, 0x7f8f86])))
                lamp = srgb(int(r.choice([0xffc77a, 0xffb060, 0xffd9a0, 0xff9c5a])))
                lx, ly = r.uniform(0.25, 0.75), r.uniform(0.15, 0.45)
                glow = np.exp(-(((xx - lx) / 0.35) ** 2 + ((yy - ly) / 0.45) ** 2))
                base = wall[None, None] * (0.35 + 0.65 * glow[..., None])
                floor = yy > 0.8
                base[floor] = base[floor] * 0.55
                cell[..., :3] = base; cell[..., 3] = 0.35 + 0.65 * glow
                # meubles : silhouettes sombres
                for _ in range(r.integers(1, 4)):
                    x0 = r.uniform(0.0, 0.8); w = r.uniform(0.12, 0.35); y0 = r.uniform(0.45, 0.7)
                    rect(cell, x0, y0, x0 + w, 0.86, (0.06, 0.05, 0.05, 0.1))
                if r.random() < 0.5:   # plante
                    cx, cy = r.uniform(0.1, 0.9), r.uniform(0.5, 0.65)
                    m = ((xx - cx) / 0.09) ** 2 + ((yy - cy) / 0.14) ** 2 < 1
                    cell[m, :3] = (0.05, 0.09, 0.04); cell[m, 3] = 0.05
                # rideaux sur les côtés, ou store en haut
                cc = srgb(int(r.choice([0xd8c8a8, 0x8a3b3b, 0x4a5f7a, 0xe0d6c0, 0x6a7a4a, 0xc07040, 0xe8e0d8])))
                if r.random() < 0.6:
                    for side in (0, 1):
                        w = r.uniform(0.12, 0.42)
                        m = (xx < w) if side == 0 else (xx > 1 - w)
                        folds = 0.75 + 0.25 * np.sin(xx * r.uniform(40, 70) + r.uniform(0, 6))
                        trans = 0.55 + 0.45 * glow
                        cell[m, :3] = (cc[None, :] * folds[m][:, None] * trans[m][:, None])
                        cell[m, 3] = 0.45 + 0.4 * glow[m]
                else:
                    h = r.uniform(0.2, 0.75)
                    m = yy < h
                    slats = 0.7 + 0.3 * (np.sin(yy * 180) > -0.2)
                    cell[m, :3] = cc[None, :] * (slats[m][:, None]) * (0.6 + 0.4 * glow[m][:, None])
                    cell[m, 3] = 0.5 + 0.4 * glow[m]
            elif row == 2:  # bureau
                wall = srgb(int(r.choice([0xbfc8cc, 0xaab4b8, 0xd0d4cc, 0x9aa8b0])))
                cell[..., :3] = wall * (0.55 + 0.25 * (1 - yy))[..., None]
                cell[..., 3] = 0.55
                # plafond et rampes lumineuses
                rect(cell, 0, 0, 1, 0.12, (0.75, 0.8, 0.82, 0.6))
                for k in range(r.integers(1, 3)):
                    y = 0.03 + k * 0.05
                    rect(cell, 0.05, y, 0.95, y + 0.018, (1.0, 1.0, 0.98, 1.0))
                # cloisons et bureaux
                rect(cell, 0, 0.62, 1, 0.66, (0.2, 0.22, 0.24, 0.3))
                for k in range(r.integers(2, 5)):
                    x0 = r.uniform(0, 0.85)
                    rect(cell, x0, 0.66, x0 + 0.14, 1.0, (0.1, 0.1, 0.11, 0.2))
                    rect(cell, x0 + 0.02, 0.52, x0 + 0.1, 0.61, (0.35, 0.55, 0.75, 0.9))   # écran
                if r.random() < 0.4:   # lamelles verticales
                    m = np.sin(xx * 120) > 0.5
                    cell[m, :3] *= 0.6
            else:           # divers : télé bleue, salon rose, aquarium, atelier
                kind = col
                if kind == 0:
                    cell[..., :3] = srgb(0x2a3040) * 0.5; cell[..., 3] = 0.2
                    g = np.exp(-(((xx - 0.5) / 0.4) ** 2 + ((yy - 0.6) / 0.35) ** 2))
                    cell[..., :3] += srgb(0x5a8cff)[None, None] * g[..., None] * 0.9; cell[..., 3] += 0.8 * g
                    rect(cell, 0.35, 0.5, 0.65, 0.7, (0.5, 0.7, 1.0, 1.0))
                elif kind == 1:
                    g = np.exp(-(((xx - 0.5) / 0.6) ** 2 + ((yy - 0.3) / 0.5) ** 2))
                    cell[..., :3] = srgb(0xd04a90)[None, None] * (0.3 + 0.7 * g[..., None]); cell[..., 3] = 0.5 + 0.5 * g
                    rect(cell, 0.1, 0.6, 0.9, 0.9, (0.08, 0.03, 0.06, 0.1))
                elif kind == 2:
                    cell[..., :3] = srgb(0x1a3a38) * 0.6; cell[..., 3] = 0.25
                    rect(cell, 0.15, 0.4, 0.85, 0.78, (0.2, 0.75, 0.65, 1.0))
                    rect(cell, 0.15, 0.78, 0.85, 0.82, (0.05, 0.05, 0.05, 0.1))
                else:
                    cell[..., :3] = srgb(0x7a6a50) * (0.5 + 0.5 * (1 - yy))[..., None]; cell[..., 3] = 0.6
                    rect(cell, 0.45, 0.0, 0.55, 0.05, (1.0, 0.95, 0.8, 1.0))
                    for k in range(4):
                        x0 = r.uniform(0, 0.8); rect(cell, x0, r.uniform(0.3, 0.6), x0 + r.uniform(0.05, 0.2), 1.0, (0.08, 0.07, 0.06, 0.1))
            # cadre intérieur sombre, vitre légèrement sale
            e = np.minimum(np.minimum(xx, 1 - xx), np.minimum(yy, 1 - yy))
            cell[..., :3] *= np.clip(e / 0.04, 0.35, 1)[..., None]
            cell[..., :3] *= (0.9 + 0.1 * vnoise(C, 8, 7 + row * 4 + col))[..., None]
            atlas[row * C:(row + 1) * C, col * C:(col + 1) * C] = cell
    save_np(atlas, 'fenetres_c', 88)

# ---------------------------------------------------------------- 2 bis. vitrines (vague 2) : intérieurs de boutiques, atlas 4×4 (alpha = lumière)
#  Remplace l'atlas « divers » des fenêtres derrière les devantures : étagères chargées, comptoirs, lanternes, écrans,
#  machines à laver, portants de fripes… lisibles à 10 m au lieu d'aplats de couleur.
def vitrines():
    N = 1024; C = N // 4
    atlas = np.zeros((N, N, 4), np.float32)
    yy, xx = np.mgrid[0:C, 0:C].astype(np.float32) / C
    KINDS = ['epicerie', 'nouilles', 'electronique', 'pharmacie', 'fripes', 'reparation', 'laverie', 'bar',
             'epicerie', 'nouilles', 'electronique', 'fripes', 'bar', 'epicerie', 'reparation', 'laverie']
    for i, kind in enumerate(KINDS):
        r = np.random.default_rng(900 + i)
        cell = np.zeros((C, C, 4), np.float32)
        def fond(col, lum, lx=0.5, ly=0.0, sx=0.7, sy=0.9):
            g = np.exp(-(((xx - lx) / sx) ** 2 + ((yy - ly) / sy) ** 2))
            cell[..., :3] = srgb(col)[None, None] * (0.3 + 0.7 * g)[..., None]; cell[..., 3] = lum * (0.35 + 0.65 * g)
            return g
        def etageres(n, y0=0.12, y1=0.78, dense=1.0, pal=None):
            pal = pal or [0xd84a3a, 0xe8c040, 0x3a8ad8, 0x40b060, 0xe8e0d0, 0xd070a0, 0xf09030, 0x8050c0]
            for k in range(n):
                y = y0 + (y1 - y0) * (k + 1) / n
                rect(cell, 0.0, y, 1.0, y + 0.018, (0.12, 0.11, 0.1, 0.1))
                x = r.uniform(0, 0.03)
                while x < 0.97:
                    w = r.uniform(0.025, 0.06); h = r.uniform(0.05, (y1 - y0) / n * 0.85)
                    if r.random() < 0.85 * dense:
                        c = srgb(int(r.choice(pal))) * r.uniform(0.6, 1.0)
                        rect(cell, x, y - h, min(0.99, x + w), y, tuple(c) + (0.55,))
                    x += w + r.uniform(0.003, 0.012)
        def plafonnier(y=0.02, col=(1.0, 0.98, 0.92)):
            for k in range(r.integers(1, 3)):
                x0 = r.uniform(0.05, 0.4); rect(cell, x0, y, x0 + r.uniform(0.3, 0.5), y + 0.02, col + (1.0,))
        def comptoir(y=0.8, col=0x3a3430):
            rect(cell, 0.0, y, 1.0, 1.0, tuple(srgb(col) * 0.6) + (0.1,)); rect(cell, 0.0, y, 1.0, y + 0.02, tuple(srgb(col)) + (0.3,))
        def silhouette(cx, y1=1.0, h=0.45, w=0.09):
            m = (np.abs(xx - cx) < w / 2) & (yy > y1 - h) & (yy < y1)
            m |= ((xx - cx) / (w * 0.45)) ** 2 + ((yy - (y1 - h - w * 0.4)) / (w * 0.5)) ** 2 < 1
            cell[m, :3] = 0.03; cell[m, 3] = 0.02
        if kind == 'epicerie':
            fond(int(r.choice([0xd8d4c8, 0xc8d0c8, 0xe0d4b8])), 0.55); plafonnier(); etageres(int(r.integers(3, 5)))
            comptoir(0.86, 0x5a5048)
        elif kind == 'nouilles':
            fond(int(r.choice([0xb86a3a, 0xa8503a, 0xc8884a])), 0.6, ly=0.3)
            rect(cell, 0.05, 0.12, 0.95, 0.3, (0.12, 0.08, 0.06, 0.2))
            for k in range(int(r.integers(3, 6))):   # tableau des plats
                x0 = 0.08 + k * 0.17; rect(cell, x0, 0.15, x0 + 0.13, 0.27, (0.95, 0.85, 0.6, 0.9))
                for j in range(3): rect(cell, x0 + 0.02, 0.17 + j * 0.03, x0 + 0.11, 0.18 + j * 0.03, (0.3, 0.15, 0.1, 0.5))
            for k in range(int(r.integers(2, 5))):   # lanternes
                cx, cy = r.uniform(0.1, 0.9), r.uniform(0.35, 0.45)
                m = ((xx - cx) / 0.045) ** 2 + ((yy - cy) / 0.06) ** 2 < 1
                cell[m, :3] = (1.0, 0.3, 0.15); cell[m, 3] = 1.0
            comptoir(0.7, 0x6a4a30)
            for cx in r.uniform(0.1, 0.9, int(r.integers(1, 4))): silhouette(cx, 0.72, 0.3)
        elif kind == 'electronique':
            fond(0x1c2228, 0.25)
            for k in range(int(r.integers(12, 22))):   # mur d'écrans et de pièces détachées
                x0, y0 = r.uniform(0, 0.9), r.uniform(0.05, 0.7); w, h = r.uniform(0.06, 0.16), r.uniform(0.05, 0.12)
                c = srgb(int(r.choice([0x50a0ff, 0x60ffc0, 0xffffff, 0xff60a0, 0x80c0ff])))
                rect(cell, x0, y0, x0 + w, y0 + h, (0.05, 0.05, 0.06, 0.1)); rect(cell, x0 + 0.008, y0 + 0.008, x0 + w - 0.008, y0 + h - 0.008, tuple(c * r.uniform(0.5, 1)) + (1.0,))
            comptoir(0.8, 0x2a2c30)
        elif kind == 'pharmacie':
            fond(0xe8f0ec, 0.5); plafonnier(); etageres(4, dense=0.7, pal=[0xffffff, 0xd0e8e0, 0x40b080, 0xe0e0f0])
            rect(cell, 0.42, 0.05, 0.58, 0.11, (0.2, 0.9, 0.4, 1.0)); rect(cell, 0.47, 0.02, 0.53, 0.14, (0.2, 0.9, 0.4, 1.0))
            comptoir(0.84, 0xd8dcd8)
        elif kind == 'fripes':
            fond(int(r.choice([0xc8b8a8, 0xb8a8b8])), 0.5); plafonnier()
            for y in (0.15, 0.5):
                rect(cell, 0.0, y, 1.0, y + 0.012, (0.2, 0.2, 0.2, 0.2))
                x = 0.01
                while x < 0.97:
                    w = r.uniform(0.02, 0.05); c = srgb(int(r.choice([0xc83a3a, 0x3a5a9a, 0xe8e0d0, 0x303030, 0xd8a838, 0x5a8a4a, 0xa050c0])))
                    rect(cell, x, y + 0.012, x + w, y + r.uniform(0.18, 0.3), tuple(c * r.uniform(0.6, 1)) + (0.45,)); x += w + 0.004
        elif kind == 'reparation':
            g = fond(0x5a4a3a, 0.4, lx=r.uniform(0.3, 0.7), ly=0.35, sx=0.3, sy=0.35)
            rect(cell, 0.0, 0.62, 1.0, 0.68, (0.35, 0.3, 0.25, 0.3))   # établi
            for k in range(int(r.integers(6, 12))):   # outils pendus
                x0 = r.uniform(0.05, 0.92); rect(cell, x0, r.uniform(0.15, 0.3), x0 + 0.012, r.uniform(0.35, 0.5), (0.1, 0.1, 0.1, 0.1))
            for k in range(int(r.integers(2, 5))):
                x0 = r.uniform(0, 0.85); rect(cell, x0, r.uniform(0.45, 0.58), x0 + r.uniform(0.06, 0.15), 0.62, (0.15, 0.13, 0.12, 0.2))
            silhouette(r.uniform(0.3, 0.7), 1.0, 0.5, 0.11)
        elif kind == 'laverie':
            fond(0xd0dce8, 0.5); plafonnier()
            for k in range(5):
                cx = 0.1 + k * 0.2; rect(cell, cx - 0.09, 0.45, cx + 0.09, 0.85, (0.85, 0.86, 0.88, 0.6))
                m = ((xx - cx) / 0.065) ** 2 + ((yy - 0.63) / 0.065) ** 2 < 1
                cell[m, :3] = srgb(int(r.choice([0x304050, 0x5070a0, 0x806070]))); cell[m, 3] = 0.4
            rect(cell, 0.0, 0.85, 1.0, 1.0, (0.4, 0.42, 0.45, 0.3))
        else:   # bar
            fond(int(r.choice([0x3a1a3a, 0x2a1a30, 0x3a2020])), 0.3, ly=0.6)
            neon = srgb(int(r.choice([0xff40a0, 0x40e0ff, 0xb060ff, 0xff6040])))
            rect(cell, 0.05, 0.1, 0.95, 0.125, tuple(neon) + (1.0,))
            for y in (0.3, 0.45):
                rect(cell, 0.1, y, 0.9, y + 0.012, (0.15, 0.1, 0.12, 0.2))
                for x in np.arange(0.12, 0.88, 0.03):
                    c = srgb(int(r.choice([0x60c060, 0xc09040, 0x8080e0, 0xe0e0e0]))); rect(cell, x, y - r.uniform(0.04, 0.08), x + 0.014, y, tuple(c * 0.8) + (0.7,))
            comptoir(0.74, 0x2a1810)
            for cx in r.uniform(0.1, 0.9, int(r.integers(2, 4))): silhouette(cx, 0.78, 0.32)
        # profondeur : bas de la vitrine plus sombre, cadre intérieur, poussière
        cell[..., :3] *= (1.0 - 0.35 * np.clip((yy - 0.75) / 0.25, 0, 1))[..., None]
        e = np.minimum(np.minimum(xx, 1 - xx), np.minimum(yy, 1 - yy))
        cell[..., :3] *= np.clip(e / 0.03, 0.4, 1)[..., None]
        cell[..., :3] *= (0.88 + 0.12 * vnoise(C, 8, 50 + i))[..., None]
        row, col = i // 4, i % 4
        atlas[row * C:(row + 1) * C, col * C:(col + 1) * C] = cell
    save_np(atlas, 'vitrines_c', 88)

# ---------------------------------------------------------------- 3. coulures : R traînées verticales, G taches, B grain (périodique, 1024)
def coulures():
    N = 1024
    s = np.zeros((N, N), np.float32)
    for _ in range(900):   # traînées : départ, longueur, largeur, intensité
        x = rng.integers(0, N); y = rng.integers(0, N); L = int(rng.uniform(40, 600)); w = rng.uniform(1, 6); a = rng.uniform(0.2, 1)
        ys = (y + np.arange(L)) % N
        fade = (1 - np.arange(L) / L) ** 1.5 * a
        s[ys, x] += fade
    s = blur(s, 1.6, 6) * 6
    s = np.clip(s * (0.6 + 0.8 * fbm(N, 8, 4, 31)), 0, 1)
    g = np.clip((fbm(N, 4, 6, 41) - 0.35) * 2.2, 0, 1)
    b = fbm(N, 64, 3, 51)
    save_np(np.stack([s, g, b, np.ones_like(s)], 2), 'coulures', 85)

# ---------------------------------------------------------------- 4. grilles à découpe (alpha) : grillage, caillebotis, garde-corps — 512, 1 m par répétition
def grilles():
    N = 512
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float32) / N
    rust = fbm(N, 8, 4, 61)
    metal = np.stack([0.32 + 0.2 * rust, 0.3 + 0.12 * rust, 0.28 + 0.05 * rust], 2)
    # grillage losangé (maille 10 cm)
    u, v = (xx + yy) * 10, (xx - yy) * 10
    d = np.minimum(np.abs(u - np.round(u)), np.abs(v - np.round(v)))
    a = (d < 0.07).astype(np.float32)
    c = np.concatenate([metal, (0.45 + 0.4 * rust)[..., None]], 2); c[..., 3] = 0.55 + 0.4 * rust
    out = c.copy(); out[..., 3] = a
    hgt = np.clip(1 - d / 0.07, 0, 1)
    save_np(np.concatenate([out[..., :3], a[..., None]], 2), 'grillage_c', 90)
    save_np(normal_from_height(blur(hgt, 1.2), 6), 'grillage_n', 85)
    # caillebotis (plats porteurs 3 cm tous les 3,3 cm, entretoises tous les 10 cm)
    fx = np.abs(((xx * 30) % 1) - 0.5) > 0.36; fy = np.abs(((yy * 10) % 1) - 0.5) > 0.44
    a2 = (fx | fy).astype(np.float32)
    save_np(np.concatenate([metal * (0.8 + 0.2 * fx[..., None]), a2[..., None]], 2), 'caillebotis_c', 90)
    save_np(normal_from_height(blur(fx.astype(np.float32) * 0.7 + fy * 0.4, 1.0), 4), 'caillebotis_n', 85)
    # garde-corps : main courante en haut (v 0..0.06), lisse basse (0.92..1), barreaux tous les 12,5 cm
    bars = np.abs(((xx * 8) % 1) - 0.5) > 0.44
    a3 = (bars | (yy < 0.06) | (yy > 0.93)).astype(np.float32)
    paint = np.stack([0.18 + 0.1 * rust, 0.19 + 0.06 * rust, 0.2 + 0.02 * rust], 2)
    save_np(np.concatenate([paint, a3[..., None]], 2), 'garde_corps_c', 90)
    hb = np.cos((((xx * 8) % 1) - 0.5) / 0.06 * math.pi / 2).clip(0) * bars
    save_np(normal_from_height(blur(hb.astype(np.float32), 0.8), 5), 'garde_corps_n', 85)

# ---------------------------------------------------------------- 5. bâche (teintable : blanc cassé sale) — 1024, 3 m
def bache():
    N = 1024
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float32) / N
    weave = 0.5 + 0.25 * np.sin(xx * N * math.pi / 2) * np.sin(yy * N * math.pi / 2)
    folds = fbm(N, 3, 4, 71)
    stains = np.clip((fbm(N, 6, 5, 72) - 0.45) * 3, 0, 1)
    base = 0.82 - 0.25 * stains - 0.08 * weave
    seam = (np.abs(((xx * 3) % 1) - 0.5) > 0.49).astype(np.float32)
    col = np.stack([base * 0.98, base * 0.96, base * 0.9], 2) * (1 - 0.3 * seam[..., None])
    save_np(np.concatenate([col, (0.75 + 0.15 * stains)[..., None]], 2), 'bache_c', 84)
    save_np(normal_from_height(folds * 25 + weave * 0.15 + seam * 0.5, 2.5), 'bache_n', 80)

# ---------------------------------------------------------------- 6. feuille de bandes (trim sheet) 1024 : 8 bandes horizontales de 128 px
#  0 persiennes · 1 tôle rivetée · 2 rayures de danger · 3 joint et boulons · 4 tôle à pointes de diamant · 5 boîtiers et
#  autocollants (écriture inventée) · 6 bardage nervuré · 7 soudures et plaques. Chaque bande fait 1 m de haut, 8 m de long.
def bandes():
    N = 1024; B = 128
    col = np.zeros((N, N, 4), np.float32); hgt = np.zeros((N, N), np.float32)
    yy, xx = np.mgrid[0:B, 0:N].astype(np.float32)
    v = yy / B; u = xx / N
    grime = lambda k: fbm(N, 8, 5, 90 + k)[:B]
    def put(k, c, h, rough):
        col[k * B:(k + 1) * B, :, :3] = c; col[k * B:(k + 1) * B, :, 3] = rough; hgt[k * B:(k + 1) * B] = h
    gr = grime(0)
    # 0 persiennes
    s = (v * 10) % 1
    h = np.where(s < 0.7, s / 0.7, 1 - (s - 0.7) / 0.3)
    c = np.stack([0.42 + 0.1 * gr, 0.43 + 0.1 * gr, 0.42 + 0.08 * gr], 2) * (0.55 + 0.45 * h)[..., None]
    put(0, c, h * 0.6, 0.6)
    # 1 tôle rivetée (rivets tous les 12,5 cm, deux rangs)
    gr = grime(1)
    rv = np.zeros_like(v)
    for vy in (0.15, 0.85):
        d = np.sqrt(((u * 64) % 1 - 0.5) ** 2 * (1 / 64 * N / B) ** 2 + (v - vy) ** 2)
        rv = np.maximum(rv, np.clip(1 - d / 0.05, 0, 1))
    c = np.stack([0.38 + 0.12 * gr, 0.36 + 0.08 * gr, 0.33 + 0.04 * gr], 2) * (0.8 + 0.3 * rv)[..., None]
    put(1, c, rv * 0.8 + 0.1 * (np.abs(v - 0.5) < 0.48), 0.55)
    # 2 rayures de danger jaune/noir usées
    gr = grime(2)
    st = ((u * 8 * N / B + v) % 1) < 0.5
    wear = fbm(N, 24, 4, 95)[:B] > 0.62
    yel = np.array([0.85, 0.62, 0.08]); blk = np.array([0.06, 0.06, 0.06])
    c = np.where(st[..., None], yel, blk) * (0.75 + 0.25 * gr[..., None])
    c = np.where(wear[..., None], np.array([0.35, 0.3, 0.27]) * (0.7 + 0.3 * gr[..., None]), c)
    put(2, c, wear * 0.1, 0.65)
    # 3 joint caoutchouc et boulons
    gr = grime(3)
    bolt = np.clip(1 - np.sqrt(((u * 16) % 1 - 0.5) ** 2 * (N / 16 / B) ** 2 + (v - 0.5) ** 2) / 0.09, 0, 1)
    c = np.stack([0.08 + 0.05 * gr] * 3, 2) + bolt[..., None] * 0.35
    put(3, c, 0.3 * (np.abs(v - 0.5) < 0.3) + bolt * 0.6, 0.8)
    # 4 tôle à pointes de diamant
    gr = grime(4)
    a, b = (u * N / B * 12 + v * 12), (u * N / B * 12 - v * 12)
    dd = np.minimum(np.abs((a % 1) - 0.5), np.abs((b % 1) - 0.5))
    h = np.clip(1 - dd / 0.12, 0, 1) * ((np.floor(a) + np.floor(b)) % 2 < 1)
    c = np.stack([0.45 + 0.15 * gr, 0.45 + 0.13 * gr, 0.44 + 0.1 * gr], 2) * (0.8 + 0.2 * h)[..., None]
    put(4, c, h * 0.5, 0.45)
    # 5 boîtiers électriques, autocollants, glyphes inventés
    gr = grime(5)
    c = np.stack([0.3 + 0.1 * gr, 0.31 + 0.1 * gr, 0.3 + 0.08 * gr], 2); h = np.zeros_like(v)
    r = np.random.default_rng(55); x = 0.0
    while x < 0.97:
        w = r.uniform(0.02, 0.08); top = r.uniform(0.05, 0.35); bot = r.uniform(0.6, 0.95)
        m = (u > x) & (u < x + w) & (v > top) & (v < bot)
        pc = srgb(int(r.choice([0x8a8f88, 0x4f6a7a, 0xb8b2a0, 0x6a3a30, 0xc8c0a0, 0x3a3f44])))
        c[m] = pc * (0.75 + 0.25 * gr[m][:, None]); h[m] = 0.7
        if r.random() < 0.6:   # glyphes : petits traits d'une écriture inventée
            gx = x + w * 0.2
            for g in range(r.integers(2, 5)):
                gy = top + (bot - top) * (0.2 + 0.15 * g)
                for st_ in range(3):
                    if r.random() < 0.6:
                        ox, oy = r.uniform(0, w * 0.5), r.uniform(0, 0.05)
                        mm = (u > gx + ox) & (u < gx + ox + w * r.uniform(0.1, 0.4)) & (v > gy + oy) & (v < gy + oy + 0.012)
                        c[mm] = (0.08, 0.08, 0.08)
        x += w + r.uniform(0.005, 0.05)
    put(5, c, h, 0.6)
    # 6 bardage nervuré
    gr = grime(6)
    s = (u * N / B * 4) % 1
    h = np.clip(np.where(s < 0.2, s / 0.2, np.where(s < 0.5, 1, np.where(s < 0.7, 1 - (s - 0.5) / 0.2, 0))), 0, 1)
    c = np.stack([0.5 + 0.1 * gr, 0.52 + 0.1 * gr, 0.52 + 0.08 * gr], 2) * (0.75 + 0.25 * h)[..., None]
    put(6, c, h * 0.8, 0.5)
    # 7 plaques soudées
    gr = grime(7)
    seam = (np.abs(((u * N / B * 1.5) % 1) - 0.5) > 0.485) | (np.abs(v - 0.5) < 0.012)
    c = np.stack([0.36 + 0.14 * gr, 0.33 + 0.1 * gr, 0.3 + 0.06 * gr], 2)
    c[seam] *= 0.55
    put(7, c, seam * 0.4, 0.55)
    # crasse générale et coulures légères
    cg = fbm(N, 8, 5, 99)
    col[..., :3] *= (0.8 + 0.25 * cg)[..., None]
    save_np(col, 'bandes_c', 86)
    save_np(normal_from_height(blur(hgt, 0.8), 3), 'bandes_n', 82)

# ---------------------------------------------------------------- définitions des matériaux (ville/kit.js lit ce fichier)
#  carte : préfixe des fichiers (<carte>_c.webp, <carte>_n.webp) · echelle : mètres par répétition (UV en mètres)
#  couleur : multiplie la carte (sRGB hex) · teinte : part de la teinte par bâtiment (0 aucune, 1 complète)
#  rugo : facteur de rugosité (multiplie l'alpha de la carte) · metal · normale : intensité du relief
#  emission : 'neon' (couleur pleine, réglée par la nuit) | 'fenetre' (atlas de pièces, allumées au hasard)
#  decoupe : seuil alpha (grilles) · rangs : lignes de l'atlas des fenêtres utilisées [début, nombre]
# ---------------------------------------------------------------- pilote « ville de métal et de verre » : aluminium brossé
#  Tôle d'aluminium anodisé : brossage horizontal (stries très étirées), légères ondulations de planéité, voile de
#  crasse en pied ; rugosité plus faible sur les stries polies. Teintable (anodisation champagne, bronze, graphite).
def r_alu(N, seed=1200):
    rs = np.random.default_rng(seed)
    stri = blur(rs.random((N, N)).astype(np.float32), N / 6, 0.6)          # stries de brossage (le long de x)
    stri = (stri - stri.mean()) / (stri.std() + 1e-6)
    fines = blur(rs.random((N, N)).astype(np.float32), N / 20, 0.35); fines = (fines - fines.mean()) / (fines.std() + 1e-6)
    ond = fbm(N, 3, 3, seed + 1)                                            # planéité de la tôle (reflets ondulés)
    tache = fbm(N, 6, 4, seed + 2)
    c = _col(0xc6c8ca) * (0.93 + 0.035 * stri[..., None] + 0.02 * fines[..., None] + 0.05 * (tache[..., None] - 0.5))
    rough = np.clip(0.42 + 0.06 * stri + 0.04 * fines + 0.12 * np.clip(tache - 0.55, 0, 1), 0.2, 0.8)
    h = 0.12 * stri + 0.05 * fines + 1.2 * ond
    return _rgba(c, rough), normal_from_height(blur(h, 0.6), 1.6)

# Résille d'aluminium déployé (parkings du secteur Ville) : losanges de 25 × 10 cm, brins de 18 mm inclinés (l'expansion
# les vrille : une face sur deux des brins renvoie plus de lumière), découpée (alpha) ; carreau de 1 m.
def r_resille(N, seed=1300):
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float32) / N
    a, b = xx * 4 + yy * 10, xx * 4 - yy * 10                    # deux familles de brins : losanges de 0,25 × 0,1 m
    fa, fb = a - np.round(a), b - np.round(b)
    da, db = np.abs(fa), np.abs(fb)
    w = 0.16                                                     # demi-largeur du brin (en fraction de période)
    brin = np.minimum(da, db) < w
    tache = fbm(N, 6, 4, seed)
    pente = np.where(da < db, np.sign(fa), np.sign(fb))          # vrille du brin : clair d'un côté, sombre de l'autre
    c = _col(0xc8ccd0) * (0.88 + 0.08 * pente[..., None] + 0.06 * (tache[..., None] - 0.5))
    rough = np.clip(0.38 + 0.1 * tache, 0.2, 0.7)
    out = _rgba(c, rough); out[..., 3] = brin.astype(np.float32)
    h = np.clip(1 - np.minimum(da, db) / w, 0, 1) + 0.3 * pente * brin
    return out, normal_from_height(blur(h.astype(np.float32), 0.8), 4)

# Granit flammé gris anthracite (socles, piles, sols des passerelles) : grain fin de feldspath, quartz et mica, sans motif
# lisible à 3 m ; carreau de 1 m (grain d'environ 3 mm à 1024 px).
def r_granit(N, seed=1400):
    rs = np.random.default_rng(seed)
    g1 = blur(rs.random((N, N)).astype(np.float32), 0.8); g2 = blur(rs.random((N, N)).astype(np.float32), 2.0)
    g1 = (g1 - g1.mean()) / (g1.std() + 1e-6); g2 = (g2 - g2.mean()) / (g2.std() + 1e-6)
    mica = (rs.random((N, N)) > 0.985).astype(np.float32)
    clair = (g2 > 1.1).astype(np.float32) * 0.5 + (g1 > 1.6).astype(np.float32) * 0.5
    v = 0.30 + 0.05 * g1 + 0.04 * g2 + 0.22 * clair - 0.1 * (g1 < -1.4)
    c = np.stack([v * 1.0, v * 1.0, v * 1.04], 2)
    rough = np.clip(0.55 - 0.25 * mica + 0.05 * g1, 0.2, 0.8)
    return _rgba(np.clip(c, 0, 1), rough), normal_from_height(blur(0.3 * g1 + 0.2 * g2, 0.6), 1.2)

def verre():
    N = min(1024, TEXMAX)
    c, n = r_granit(N); save_np(c, 'granit_c'); save_np(n, 'granit_n')
    SOURCES['granit'] = 'procédural (ville_materiaux.py, r_granit)'
    c, n = r_alu(N); save_np(c, 'alu_brosse_c'); save_np(n, 'alu_brosse_n')
    SOURCES['alu_brosse'] = 'procédural (ville_materiaux.py, r_alu)'
    c, n = r_resille(min(512, TEXMAX)); save_np(c, 'resille_c', 90); save_np(n, 'resille_n', 85)
    SOURCES['resille'] = 'procédural (ville_materiaux.py, r_resille)'

def P(carte, echelle, **k): return dict(carte=carte, echelle=echelle, **k)
DIMS = {'beton_sale': 2.0, 'beton_panneaux': 8.0, 'beton_strie': 2.0, 'tole_rouillee': 2.0, 'tole_ondulee': 2.7, 'tole_nervuree': 2.0,
        'conteneur': 1.94, 'metal_peint': 2.2, 'metal_rouille': 1.0, 'rideau': 1.9, 'carrelage': 2.0, 'brique': 2.5, 'enduit': 1.8,
        'enduit_ecaille': 1.8, 'bois': 2.0, 'bitume': 2.0}
MATERIAUX = {
    'ville_beton_sale':       P('beton_sale', 2.0, rugo=1.0, teinte=0.25),
    'ville_beton_clair':      P('beton_sale', 2.0, rugo=1.0, teinte=0.2, couleur='#d8d4cc'),
    'ville_beton_panneaux':   P('beton_panneaux', 8.0, rugo=1.0, teinte=0.2),
    'ville_beton_strie':      P('beton_strie', 2.0, rugo=1.0, teinte=0.2),
    'ville_tole_rouillee':    P('tole_rouillee', 2.0, rugo=1.0, metal=0.35, teinte=0.0),
    'ville_tole_ondulee':     P('tole_ondulee', 2.7, rugo=1.0, metal=0.5, teinte=0.8),
    'ville_tole_nervuree':    P('tole_nervuree', 2.0, rugo=1.0, metal=0.45, teinte=0.9),
    'ville_conteneur':        P('conteneur', 1.94, rugo=1.0, metal=0.4, teinte=1.0),
    'ville_metal_peint':      P('metal_peint', 2.2, rugo=1.0, metal=0.3, teinte=1.0),
    'ville_metal_sombre':     P('metal_peint', 2.2, rugo=0.9, metal=0.5, teinte=0.15, couleur='#3a3d40'),
    'ville_metal_rouille':    P('metal_rouille', 1.0, rugo=1.0, metal=0.4, teinte=0.0),
    'ville_rideau':           P('rideau', 1.9, rugo=1.0, metal=0.4, teinte=0.5),
    'ville_carrelage':        P('carrelage', 2.0, rugo=0.9, teinte=0.6),
    'ville_brique':           P('brique', 2.5, rugo=1.0, teinte=0.2),
    'ville_enduit':           P('enduit', 1.8, rugo=1.0, teinte=1.0),
    'ville_enduit_ecaille':   P('enduit_ecaille', 1.8, rugo=1.0, teinte=0.9),
    'ville_bois':             P('bois', 2.0, rugo=1.0, teinte=0.3),
    'ville_bitume':           P('bitume', 2.0, rugo=1.0, teinte=0.0),
    'ville_plastique':        dict(couleur='#c9c6bc', rugo=0.55, metal=0.0, teinte=0.6),
    'ville_caoutchouc':       dict(couleur='#1c1c1e', rugo=0.85, metal=0.0, teinte=0.0),
    'ville_vitre':            dict(couleur='#1b242b', rugo=0.08, metal=0.9, teinte=0.35, vitre=True),
    # vague 3 : verre transparent (tubes des passerelles, verrières) ; transparence = opacité de face, le reflet rasant la monte
    'ville_vitre_claire':     dict(couleur='#9fbcc6', rugo=0.04, metal=0.0, teinte=0.0, vitre=True, transparence=0.2),
    'ville_bandes':           P('bandes', 1.0, rugo=1.0, metal=0.35, teinte=0.0, bandes=True),
    'ville_grillage':         P('grillage', 1.0, rugo=0.7, metal=0.5, teinte=0.0, decoupe=0.5),
    'ville_caillebotis':      P('caillebotis', 1.0, rugo=0.7, metal=0.5, teinte=0.0, decoupe=0.5),
    'ville_garde_corps':      P('garde_corps', 1.0, rugo=0.7, metal=0.4, teinte=0.6, decoupe=0.5),
    'ville_bache':            P('bache', 3.0, rugo=1.0, teinte=1.0),
    'ville_fenetre_logement': dict(carte='fenetres', echelle=1.0, rangs=[0, 2], emission='fenetre', rugo=0.12, metal=0.1, allumees=0.55),
    'ville_fenetre_bureau':   dict(carte='fenetres', echelle=1.0, rangs=[2, 1], emission='fenetre', rugo=0.1, metal=0.1, allumees=0.75),
    'ville_fenetre_divers':   dict(carte='fenetres', echelle=1.0, rangs=[3, 1], emission='fenetre', rugo=0.12, metal=0.1, allumees=0.6),
    'ville_fenetre_mixte':    dict(carte='fenetres', echelle=1.0, rangs=[0, 4], emission='fenetre', rugo=0.12, metal=0.1, allumees=0.55),
    'ville_fenetre_boutique': dict(carte='vitrines', echelle=1.0, rangs=[0, 4], emission='fenetre', rugo=0.1, metal=0.1, allumees=0.85),   # vague 2
}
for k, c in {'rouge': '#9a3a2a', 'bleu': '#2f5878', 'vert': '#456a42', 'jaune': '#c09a30', 'blanc': '#d0ccc0', 'orange': '#b8602c', 'gris': '#7a7e80'}.items():
    MATERIAUX['ville_conteneur_' + k] = P('conteneur', 1.94, rugo=1.0, metal=0.4, teinte=0.12, couleur=c)
MATERIAUX['ville_toit_laque_rouge'] = P('tole_nervuree', 2.0, rugo=0.8, metal=0.3, teinte=0.1, couleur='#8a2a20')
MATERIAUX['ville_toit_laque_vert'] = P('tole_nervuree', 2.0, rugo=0.8, metal=0.3, teinte=0.1, couleur='#2e5a48')
MATERIAUX['ville_bois_laque'] = P('bois', 2.0, rugo=0.7, teinte=0.1, couleur='#a0402e')
# vague 2 : carrosseries des voitures (parking-silo), sans carte : peinture métallisée sale
for k, c in {'rouge': '#8a2420', 'bleu': '#24405e', 'blanc': '#c8c6c0', 'noir': '#1e2024', 'jaune': '#b89428', 'gris': '#6a6e72'}.items():
    MATERIAUX['ville_carrosserie_' + k] = dict(couleur=c, rugo=0.45, metal=0.55, teinte=0.0)
NEONS = {'rose': '#ff2d8a', 'cyan': '#18e0ff', 'ambre': '#ffaa22', 'vert': '#36ff7a', 'violet': '#9a4dff', 'rouge': '#ff2a2a',
         'blanc': '#f4f0ff', 'bleu': '#2a6bff', 'jaune': '#ffe83a'}
for k, c in NEONS.items(): MATERIAUX['ville_neon_' + k] = dict(couleur=c, emission='neon', rugo=0.4, metal=0.0, teinte=0.0)
# pilote « ville de métal et de verre » (blender/ville_batiments.py, styles verre, exo, lames, podium, halle, resille, temple)
#  usure : couleur des marques d'usure du kit (rouille par défaut sur le métal, beige clair sinon) : l'aluminium ne rouille
#  pas et le granit ne blanchit pas, d'où une usure neutre propre à chaque matériau.
MATERIAUX['ville_alu'] = P('alu_brosse', 2.0, rugo=0.75, metal=1.0, teinte=0.35, couleur='#c4c8cc', usure='#9a9ca0')          # meneaux, capots, cassettes
MATERIAUX['ville_alu_sombre'] = P('alu_brosse', 2.0, rugo=0.7, metal=0.95, teinte=0.15, couleur='#34383c', usure='#26282c')   # graphite : structure, ailettes
MATERIAUX['ville_allege'] = dict(couleur='#20272d', rugo=0.1, metal=0.7, teinte=0.25, vitre=True)              # verre émaillé des allèges
MATERIAUX['ville_granit'] = P('granit', 1.0, rugo=1.0, teinte=0.0, couleur='#b4b4b8', usure='#303034')                      # socles, piles
MATERIAUX['ville_tole_alu'] = P('tole_nervuree', 2.0, rugo=0.7, metal=0.35, teinte=0.8, usure='#8a8c90')         # bardage laqué des halles
MATERIAUX['ville_resille'] = P('resille', 1.0, rugo=0.45, metal=0.8, teinte=0.3, decoupe=0.5, usure='#8a8c90')                  # parkings : métal déployé
# mur-rideau : verre à couche réfléchissante (ville/kit.js : reflet), pièces derrière l'atlas des fenêtres de bureau
MATERIAUX['ville_fenetre_rideau'] = dict(carte='fenetres', echelle=1.0, rangs=[2, 1], emission='fenetre', rugo=0.04, metal=0.88,
                                         allumees=0.4, couleur='#8c9aa6', reflet=1.0)
MATERIAUX['ville_neon_affiche'] = dict(carte='affiches', echelle=1.0, emission='affiche', rugo=0.5, metal=0.0, teinte=0.0, intensite=0.45)   # réclames (atlas rendu par ville_rajouts.py)
MATERIAUX['ville_neon_panneau'] = dict(couleur='#f2ece0', emission='neon', rugo=0.5, metal=0.0, teinte=0.0, intensite=0.32)   # caissons lumineux (grandes surfaces)   # réclames (atlas rendu par ville_rajouts.py)

# Bas-Quartiers
#  Styles bq_* de blender/ville_batiments.py (photo de référence de David) et leurs rajouts. Textures procédurales (numpy) :
#  · mosaique : carrelage de façade de 5 cm (40 × 40 carreaux sur 2 m), joints creux, carreaux un peu inégaux, quelques
#    carreaux remplacés ; gris clair neutre, teinté gris ou beige par bâtiment (teinte du style) ;
#  · inox : acier inoxydable brossé dans le sens des barreaux (vertical), reflets francs ;
#  · toile : quatre toiles d'auvent dans une carte (bandes horizontales de 256 px : bordeaux, brun-rouge, bleu-vert
#    passé, rayures rouge et crème), trame tissée, taches et coulures ; l'auvent choisit sa bande par ses UV.
def r_mosaique(N, seed=1300, carreaux=40):
    rs = np.random.default_rng(seed)
    p = N / carreaux; yy, xx = np.mgrid[0:N, 0:N].astype(np.float32)
    fx, fy = (xx % p) / p, (yy % p) / p; ix, iy = (xx // p).astype(int), (yy // p).astype(int)
    tv = rs.random((carreaux, carreaux)).astype(np.float32); tv2 = rs.random((carreaux, carreaux)).astype(np.float32)
    rempl = (rs.random((carreaux, carreaux)) < 0.012).astype(np.float32)
    v, v2, rp = tv[iy, ix], tv2[iy, ix], rempl[iy, ix]
    j = 0.032   # demi-largeur du joint (part du pas) : joint de 3 mm
    ex = np.minimum(fx, 1 - fx); ey = np.minimum(fy, 1 - fy); e = np.minimum(ex, ey)
    joint = 1 - np.clip((e - j) / 0.018, 0, 1)                      # 1 dans le joint, fondu sur le bord émaillé
    bomb = np.clip(e / 0.25, 0, 1) ** 0.5                            # carreau légèrement bombé
    grain = fbm(N, 64, 3, seed + 1); crasse = fbm(N, 6, 5, seed + 2)
    base = _col(0xe2e0da) * (0.93 + 0.1 * v[..., None]) * (1 + 0.03 * (v2[..., None] - 0.5) * np.array([1.0, 0.6, -0.8], np.float32))
    base = _mix(base, _col(0xc4c8c8), rp * 0.8)                       # carreaux remplacés, d'un autre lot
    col = _mix(base, _col(0x96948c) * (0.85 + 0.3 * crasse[..., None]), joint * 0.9)
    col = col * (0.96 + 0.06 * grain[..., None]) * (1 - 0.12 * np.clip(crasse - 0.55, 0, 1)[..., None])
    rough = np.clip(0.32 + 0.1 * v2 + 0.55 * joint + 0.2 * np.clip(crasse - 0.5, 0, 1), 0.2, 1.0)
    h = bomb * 0.6 * (1 - joint) - joint * 0.4 + 0.04 * grain
    return _rgba(col, rough), normal_from_height(blur(h, 0.7), 4.0)

def r_inox(N, seed=1310):
    rs = np.random.default_rng(seed)
    stri = blur(rs.random((N, N)).astype(np.float32), 0.5, N / 5)    # brossage vertical (le long des barreaux)
    stri = (stri - stri.mean()) / (stri.std() + 1e-6)
    tache = fbm(N, 4, 4, seed + 1)
    c = _col(0xc9ccd0) * (0.94 + 0.03 * stri[..., None] + 0.06 * (tache[..., None] - 0.5))
    rough = np.clip(0.3 + 0.05 * stri + 0.18 * np.clip(tache - 0.5, 0, 1), 0.15, 0.7)
    return _rgba(c, rough), normal_from_height(blur(0.1 * stri + 0.4 * tache, 0.6), 1.2)

def r_toile(N, seed=1320):
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float32)
    trame = 0.5 + 0.5 * np.sin(xx * math.pi / 1.5) * np.sin(yy * math.pi / 1.5)
    taches = np.clip((fbm(N, 8, 5, seed) - 0.5) * 2.5, 0, 1); passe = fbm(N, 3, 3, seed + 1)
    coul = _streaks(N, 160, seed + 2, 40, 300, 1.0)
    bandes = [0x7a1e20, 0x6a3424, 0x2f5654, None]   # bordeaux, brun-rouge, bleu-vert passé, rayures
    col = np.zeros((N, N, 3), np.float32); bh = N // 4
    for k, c in enumerate(bandes):
        sl = slice(k * bh, (k + 1) * bh)
        if c is None:
            ray = ((xx[sl] // (N / 8)) % 2).astype(np.float32)   # rayures de 12,5 cm (u en mètres, carte de 1 m)
            col[sl] = _mix(np.broadcast_to(_col(0xe6dcc4), (bh, N, 3)), np.broadcast_to(_col(0x9a2622), (bh, N, 3)), ray)
        else:
            col[sl] = _col(c)
    col = col * (0.9 + 0.12 * trame[..., None]) * (0.85 + 0.3 * passe[..., None])
    col = col * (1 - 0.3 * taches[..., None]) * (1 - 0.25 * coul[..., None])
    col = _mix(col, col * 0.7 + 0.15, 0.25 * np.clip(passe - 0.4, 0, 1))   # toile décolorée par endroits
    rough = 0.85 + 0.1 * taches
    return _rgba(col, rough), normal_from_height(0.3 * trame + 3 * fbm(N, 6, 3, seed + 3), 1.5)

def bas_quartiers():
    c, n = r_mosaique(min(2048, TEXMAX)); save_np(c, 'mosaique_c', 88); save_np(n, 'mosaique_n', 84)
    c, n = r_inox(512); save_np(c, 'inox_c'); save_np(n, 'inox_n')
    c, n = r_toile(1024); save_np(c, 'toile_c', 86); save_np(n, 'toile_n', 82)
    for k in ('mosaique', 'inox', 'toile'): SOURCES[k] = 'procédural (ville_materiaux.py, Bas-Quartiers)'

MATERIAUX['ville_mosaique'] = P('mosaique', 2.0, rugo=1.0, teinte=0.85, normale=1.0)   # façades : mosaïque de 5 cm
MATERIAUX['ville_inox'] = P('inox', 1.0, rugo=1.0, metal=1.0, teinte=0.0, ombre=False)   # cages de fenêtre (barreaux fins : pas d'ombre portée, coûteuse surtout en WebGL)
MATERIAUX['ville_toile'] = P('toile', 1.0, rugo=1.0, teinte=0.0)                         # auvents de toile (4 toiles)
MATERIAUX['ville_or'] = dict(couleur='#c9a04c', rugo=0.32, metal=1.0, teinte=0.0)       # lettres dorées des enseignes noires
MATERIAUX['ville_laque_noire'] = dict(couleur='#141416', rugo=0.25, metal=0.0, teinte=0.0)   # fonds d'enseignes laqués
MATERIAUX['ville_feuille'] = dict(couleur='#4a6c34', rugo=0.8, metal=0.0, teinte=0.35)  # plantes en pot des cages
# caissons lumineux en drapeau (grandes faces éclairées : intensité réduite, comme ville_neon_panneau)
MATERIAUX['ville_caisson_rose'] = dict(couleur='#ff4aa8', emission='neon', rugo=0.5, metal=0.0, teinte=0.0, intensite=0.4)
MATERIAUX['ville_caisson_rouge'] = dict(couleur='#ff3a2a', emission='neon', rugo=0.5, metal=0.0, teinte=0.0, intensite=0.4)

if __name__ == '__main__':
    t0 = time.time()
    only = os.environ.get('VILLE_MAT_SEUL', '')   # ex. « fenetres,bandes » pour ne refaire que celles-là
    jobs = {'photos': photos, 'fenetres': fenetres, 'vitrines': vitrines, 'coulures': coulures, 'grilles': grilles, 'bache': bache, 'bandes': bandes, 'verre': verre,
            'bas_quartiers': bas_quartiers}
    for k, f in jobs.items():
        if not only or k in only.split(','): f()
    srcf = os.path.join(OUT, 'materiaux.json')
    if os.path.exists(srcf):
        old = json.load(open(srcf, encoding='utf-8')).get('sources', {})
        for k, v in old.items(): SOURCES.setdefault(k, v)
    doc = {'version': 1, 'sources': SOURCES,
           'coulures': 'coulures.webp', 'materiaux': MATERIAUX}
    with open(os.path.join(OUT, 'materiaux.json'), 'w', encoding='utf-8') as f: json.dump(doc, f, ensure_ascii=False, indent=1)
    tot = sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT))
    log(f'matériaux : {len(MATERIAUX)} définitions, {len(os.listdir(OUT))} fichiers, {tot / 1e6:.2f} Mo, {time.time() - t0:.0f} s')
