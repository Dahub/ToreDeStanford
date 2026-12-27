# ============================================================================
#  VILLE — sol des rues et mobilier urbain (lot « sol, rues et lisières », docs/ville-verre.md § 5)
#
#  blender -b --factory-startup -P blender/ville_rue.py -- <dossier du projet> [textures|modeles]
#
#  Sortie dans modeles/ville/rue/ :
#    · textures tuilables (bruits périodiques par FFT, aucune image extérieure), couleur (_c) et normales OpenGL (_n) :
#        asphalte   chaussée, granulats, 4 m de période ; city.js l'éclaircit ou l'assombrit par sommet (rapiéçages,
#                   marquages peints : couleur de sommet > 1)
#        dalles     trottoirs de la Ville : dalles de granit clair 60 × 40 cm posées à joints décalés, 2,4 m de période
#        carreaux   trottoirs des Bas-Quartiers : carrelage de 20 cm, gris, beige et rouge brique, taches, 1,2 m de période
#    · rue.glb (Draco ; matériaux ville_* remplacés par la bibliothèque du kit, comme les passerelles) : pièces de mobilier,
#      chacune en version proche, et en version lointaine (suffixe _loin, un seul matériau) quand on la voit de loin :
#        lampadaire (Ville, 8 m, lame LED)   lampadaire_double (terre-plein du monorail, 10 m)   lampadaire_bas (7 m,
#        crosse et tête ambrée)   borne   banc   jardiniere   fosse (grille d'arbre)   abribus   scooter   etal
#    · rue.json : triangles par pièce et repère.
#
#  Repère d'une pièce : +X Blender le long de la rue, +Y vers les façades (le côté opposé à la chaussée), +Z le haut ;
#  origine au pied, au centre, posée sur le dessus du trottoir. city.js la pose avec mtx(s, y, h, 1, 1, 1, rot), rot étant
#  la direction de la rue (+Y Blender → gauche de la direction).
#  Couleurs de sommets cuites sur le processeur (VILLE_Q : 0,25 essais → 1 final).
# ============================================================================
import bpy, math, os, sys, json, time
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ville_commun as VC
from ville_commun import Maillage, V3, log

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ROOT = argv[0] if argv else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
QUOI = argv[1] if len(argv) > 1 else 'tout'
OUTDIR = os.path.join(ROOT, 'modeles', 'ville', 'rue')
OUT = os.path.join(OUTDIR, 'rue.glb')
RNG = np.random.default_rng(20261220)

# ================================================================ textures
N = 1024

def bruit(n, echelle, pente=2.0, graine=None):
    """Bruit périodique (tuilable) : bruit blanc filtré en fréquence, longueur de corrélation ≈ n / echelle px."""
    g = np.random.default_rng(graine) if graine is not None else RNG
    w = g.standard_normal((n, n))
    f = np.fft.fftfreq(n)[:, None] ** 2 + np.fft.fftfreq(n)[None, :] ** 2
    k = np.exp(-f * (n / echelle) ** 2 * pente)
    r = np.real(np.fft.ifft2(np.fft.fft2(w) * k))
    return (r - r.mean()) / (r.std() + 1e-9)

def flou(a, r):
    """Flou gaussien périodique de rayon r px."""
    n = a.shape[0]; f = np.fft.fftfreq(n)[:, None] ** 2 + np.fft.fftfreq(n)[None, :] ** 2
    return np.real(np.fft.ifft2(np.fft.fft2(a) * np.exp(-f * (2 * math.pi * r) ** 2 / 2)))

def normales(h, force):
    """Normales OpenGL (+Y vers le haut de l'image) d'une hauteur périodique (en px de hauteur × force)."""
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5 * force
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5 * force
    # ligne 0 du tableau = haut de l'image ; v croît vers le haut : −dy
    n = np.stack([-dx, dy, np.ones_like(h)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n * 0.5 + 0.5

def enregistrer(nom, rgb, srgb=True):
    """rgb : (N, N, 3) dans [0, 1], ligne 0 en haut. Écrit modeles/ville/rue/<nom>.webp."""
    n = rgb.shape[0]
    img = bpy.data.images.new(nom, n, n, alpha=False, float_buffer=False)
    img.colorspace_settings.name = 'sRGB' if srgb else 'Non-Color'
    px = np.ones((n, n, 4), np.float32); px[..., :3] = np.clip(rgb, 0, 1)
    img.pixels.foreach_set(px[::-1].ravel())     # Blender : ligne 0 en bas
    path = os.path.join(OUTDIR, nom + '.webp')
    sc = bpy.context.scene; sc.render.image_settings.file_format = 'WEBP'; sc.render.image_settings.quality = 90
    sc.render.image_settings.color_mode = 'RGB'
    img.save_render(path, scene=sc)
    bpy.data.images.remove(img)
    log(f'texture {nom} : {os.path.getsize(path) / 1e3:.0f} ko')

def srgb(c):
    c = np.asarray(c, np.float32)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(np.clip(c, 0, None), 1 / 2.4) - 0.055)

def granulats(n, nb, rmin, rmax, graine):
    """Petits cailloux périodiques : hauteur (bosses) et teinte (−1 sombre … +1 clair)."""
    g = np.random.default_rng(graine)
    h = np.zeros((n, n), np.float32); t = np.zeros((n, n), np.float32)
    for _ in range(nb):
        cx, cy, r = g.uniform(0, n), g.uniform(0, n), g.uniform(rmin, rmax)
        x0, y0 = int(cx - r - 1), int(cy - r - 1); x1, y1 = int(cx + r + 2), int(cy + r + 2)
        xs = np.arange(x0, x1) % n; ys = np.arange(y0, y1) % n
        X, Y = np.meshgrid(np.arange(x0, x1), np.arange(y0, y1))
        d = np.sqrt((X - cx) ** 2 + (Y - cy) ** 2) / r
        b = np.clip(1 - d * d, 0, None)
        sub_h = h[np.ix_(ys, xs)]; sub_t = t[np.ix_(ys, xs)]
        h[np.ix_(ys, xs)] = np.maximum(sub_h, b * r * 0.5)
        tone = g.uniform(-1, 1)
        t[np.ix_(ys, xs)] = np.where(b > 0.05, tone, sub_t)
    return h, t

def tex_asphalte():
    n = N; L = 4.0                                   # 4 m → 3,9 mm par px
    h, t = granulats(n, 26000, 1.0, 3.2, 11)
    fin = bruit(n, n / 3, graine=12); moy = bruit(n, 24, graine=13); grand = bruit(n, 4, graine=14)
    base = 0.066 + 0.002 * moy + 0.001 * grand + 0.004 * fin          # liant gris noir (linéaire)
    pierre = 0.092 + 0.032 * t                                           # granulats gris, quelques clairs
    a = np.where(h > 0.15, pierre, base)
    a *= 1.0 + 0.012 * np.clip(grand, -2, 2)
    usure = np.clip(0.5 + 0.35 * grand + 0.2 * moy, 0, 1)                # lustrage de la circulation
    a = a * (0.95 + 0.1 * usure)
    rgb = np.stack([a * 0.97, a * 0.99, a * 1.03], -1)
    enregistrer('asphalte_c', srgb(rgb))
    hh = h + 0.6 * fin + 0.4 * moy
    enregistrer('asphalte_n', normales(hh, 0.35), srgb=False)

def joints_rect(n, L, lx, ly, decal, joint_m):
    """Pavage de dalles lx × ly (m) à joints décalés d'une rangée à l'autre, période L. Renvoie (joint 0..1, id de dalle,
    distance au bord en m). x = colonne (u, le long de la rue), y = ligne (v, en travers)."""
    px = L / n
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32) * px
    row = np.floor(yy / ly)
    xo = xx + (row % 2) * decal * lx
    col = np.floor(xo / lx)
    fx = xo - col * lx; fy = yy - row * ly
    e = np.minimum(np.minimum(fx, lx - fx), np.minimum(fy, ly - fy))
    joint = 1 - np.clip((e - joint_m * 0.5) / (px * 1.2), 0, 1)
    nc = int(round(L / lx)); col = col % nc
    ident = (row * 97 + col * 13).astype(np.int64)
    return joint, ident, e

def tex_dalles():
    n = N; L = 2.4                                   # 2,4 mm par px ; dalles 60 × 40 cm
    joint, ident, e = joints_rect(n, L, 0.6, 0.4, 0.5, 0.006)
    g = np.random.default_rng(21); ton = g.uniform(-1, 1, 4096)[ident % 4096]; nuance = g.uniform(-1, 1, 4096)[(ident * 7 + 3) % 4096]
    grain = bruit(n, n / 2, graine=22); grain2 = bruit(n, n / 6, graine=23); tache = bruit(n, 10, graine=24)
    # granit clair : fond gris beige, grains noirs et blancs (feldspath, mica)
    a = 0.225 + 0.022 * ton + 0.009 * tache
    a = a + 0.034 * np.clip(grain2, -2, 2) * 0.5
    noirs = (grain > 1.9).astype(np.float32); blancs = (grain < -2.0).astype(np.float32)
    a = a * (1 - 0.55 * noirs) + 0.08 * blancs
    r = a * (1.0 + 0.012 * nuance); gg = a * 0.995; b = a * (0.97 - 0.01 * nuance)
    rgb = np.stack([r, gg, b], -1)
    rgb *= (1 - 0.55 * joint)[..., None]
    sale = np.clip(0.4 + 0.5 * bruit(n, 6, graine=25), 0, 1) * 0.08
    rgb *= (1 - sale)[..., None]
    enregistrer('dalles_c', srgb(rgb))
    bord = np.clip(e / 0.004, 0, 1) ** 0.5                       # chanfrein des arêtes
    hh = bord * 2.0 - joint * 1.5 + 0.08 * grain + 0.15 * tache
    enregistrer('dalles_n', normales(hh, 1.6), srgb=False)

def tex_carreaux():
    n = N; L = 1.2                                   # 1,17 mm par px ; carreaux de 20 cm (6 × 6)
    joint, ident, e = joints_rect(n, L, 0.2, 0.2, 0.0, 0.004)
    g = np.random.default_rng(31)
    pal = np.array([[0.30, 0.29, 0.27], [0.36, 0.33, 0.29], [0.27, 0.27, 0.28], [0.33, 0.20, 0.15], [0.38, 0.36, 0.33]], np.float32)
    choix = g.choice(len(pal), 4096, p=[0.36, 0.26, 0.24, 0.05, 0.09])
    c = pal[choix[ident % 4096]]
    var = g.uniform(-1, 1, 4096)[(ident * 5 + 1) % 4096]
    grain = bruit(n, n / 3, graine=32); moy = bruit(n, 20, graine=33); grand = bruit(n, 5, graine=34)
    a = c * (1 + 0.05 * var[..., None] + 0.04 * grain[..., None] + 0.05 * moy[..., None])
    # carreaux fêlés et taches (huile, chewing-gum, eau)
    fele = g.uniform(0, 1, 4096)[(ident * 3 + 7) % 4096] < 0.06
    fissure = np.abs(bruit(n, 18, graine=35)) < 0.035
    a *= (1 - 0.5 * (fele & fissure))[..., None]
    taches = np.clip(bruit(n, 40, graine=36) - 2.3, 0, 1) * 0.5 + np.clip(grand - 0.8, 0, 1) * 0.25
    a *= (1 - taches)[..., None]
    grout = np.array([0.17, 0.165, 0.155], np.float32)
    a = a * (1 - joint)[..., None] + grout * joint[..., None]
    enregistrer('carreaux_c', srgb(a))
    bord = np.clip(e / 0.002, 0, 1) ** 0.6
    hh = bord * 1.6 - joint * 1.2 + 0.05 * grain - 1.0 * (fele & fissure)
    enregistrer('carreaux_n', normales(hh, 1.4), srgb=False)

# ================================================================ mobilier
PIECES = []    # (Maillage, proche ?)
def piece(m, proche=True): PIECES.append((m, proche)); return m

ALU, ALUS, GRAN, BOIS = 'ville_alu', 'ville_alu_sombre', 'ville_granit', 'ville_bois'
LED, AMBRE, VITRE, AFF = 'ville_neon_blanc', 'ville_neon_ambre', 'ville_vitre_claire', 'ville_neon_affiche'
CAISSE, PNEU, BACHE = 'ville_carrosserie_blanc', 'ville_caoutchouc', 'ville_bache'

def lame(m, a, b, l, e, mm):
    """Lame (pavé orienté) entre a et b dans le plan XZ décalé en y, largeur l (en y), épaisseur e (normale au segment)."""
    a, b = V3(a), V3(b); d = b - a; L = d.length
    u = d / L; s = V3((0, 1, 0)); v = u.cross(s).normalized() * (-1)
    if v.z < 0: v = -v
    c = [s * (l / 2) + v * (e / 2), -s * (l / 2) + v * (e / 2), -s * (l / 2) - v * (e / 2), s * (l / 2) - v * (e / 2)]
    for i in range(4):
        j = (i + 1) % 4
        m.quad(a + c[j], a + c[i], b + c[i], b + c[j], mm)
    m.face([b + p for p in reversed(c)], mm); m.face([a + p for p in c], mm)

def lampadaire():
    """Ville : mât effilé d'aluminium graphite, 8 m, lame LED en console au-dessus de la chaussée (−Y)."""
    H, A = 8.0, 1.7
    m = piece(Maillage('lampadaire'))
    m.cyl((0, 0, 0), 0.17, 0.06, ALUS, n=10, r2=0.16)                     # platine
    m.cyl((0, 0, 0.06), 0.11, 0.55, ALUS, n=10, r2=0.085)                 # fût bas (trappe de visite)
    m.cyl((0, 0, 0.61), 0.075, H - 0.75, ALUS, n=10, r2=0.05)             # mât effilé
    m.box(-0.012, -0.062, 2.4, 0.012, -0.052, 3.9, LED)                   # filet LED vertical, côté rue
    m.cyl((0, 0, H - 0.14), 0.052, 0.14, ALUS, n=10, r2=0.04)             # tête de mât
    lame(m, (0, -0.02, H - 0.08), (0, -A, H + 0.05), 0.2, 0.07, ALUS)     # console
    m.box(-0.17, -A - 0.62, H - 0.03, 0.17, -A + 0.05, H + 0.07, ALUS)    # boîtier de la lame
    m.box(-0.14, -A - 0.58, H - 0.045, 0.14, -A + 0.01, H - 0.03, LED, skip=('haut',))   # optique LED dessous
    f = piece(Maillage('lampadaire_loin'), False)
    f.box(-0.16, -A - 0.6, H - 0.06, 0.16, -A + 0.04, H + 0.06, LED)

def lampadaire_double():
    """Terre-plein sous le monorail : mât de 10 m, deux consoles."""
    H, A = 10.0, 2.2
    m = piece(Maillage('lampadaire_double'))
    m.cyl((0, 0, 0), 0.22, 0.08, ALUS, n=10, r2=0.2)
    m.cyl((0, 0, 0.08), 0.13, 0.7, ALUS, n=10, r2=0.1)
    m.cyl((0, 0, 0.78), 0.09, H - 0.9, ALUS, n=10, r2=0.06)
    for sg in (-1, 1):
        lame(m, (0, sg * 0.03, H - 0.1), (0, sg * A, H + 0.08), 0.22, 0.08, ALUS)
        y0, y1 = sorted((sg * (A - 0.05), sg * (A + 0.7)))
        m.box(-0.19, y0, H, 0.19, y1, H + 0.1, ALUS)
        m.box(-0.16, y0 + 0.03, H - 0.015, 0.16, y1 - 0.03, H, LED, skip=('haut',))
    m.box(-0.08, -0.012, 2.6, -0.07, 0.012, 4.6, LED); m.box(0.07, -0.012, 2.6, 0.08, 0.012, 4.6, LED)
    f = piece(Maillage('lampadaire_double_loin'), False)
    for sg in (-1, 1):
        y0, y1 = sorted((sg * (A - 0.05), sg * (A + 0.7)))
        f.box(-0.18, y0, H - 0.03, 0.18, y1, H + 0.09, LED)

def lampadaire_bas():
    """Bas-Quartiers : mât galvanisé de 7 m à crosse cintrée, tête plus massive, lumière ambrée."""
    H, A = 7.0, 1.4
    m = piece(Maillage('lampadaire_bas'))
    m.cyl((0, 0, 0), 0.12, 0.4, ALUS, n=8, r2=0.1)
    m.cyl((0, 0, 0.4), 0.075, H - 0.9, ALUS, n=8, r2=0.06)
    pts = [(0, 0, H - 0.5)]
    for k in range(1, 7):
        a = k / 6 * math.pi / 2
        pts.append((0, -0.55 * (1 - math.cos(a)) * 1.0 - 0.0, H - 0.5 + 0.55 * math.sin(a)))
    pts.append((0, -A, H + 0.08))
    m.tube(pts, 0.04, ALUS, 6)
    m.box(-0.2, -A - 0.5, H - 0.04, 0.2, -A + 0.12, H + 0.12, ALUS)
    m.box(-0.17, -A - 0.46, H - 0.06, 0.17, -A + 0.08, H - 0.04, AMBRE, skip=('haut',))
    m.box(-0.1, 0.07, 2.4, 0.1, 0.16, 2.75, ALUS)                         # boîtier électrique
    f = piece(Maillage('lampadaire_bas_loin'), False)
    f.box(-0.19, -A - 0.48, H - 0.06, 0.19, -A + 0.1, H + 0.1, AMBRE)

def borne():
    m = piece(Maillage('borne'))
    m.cyl((0, 0, 0), 0.1, 0.82, ALUS, n=10, r2=0.09)
    m.cyl((0, 0, 0.82), 0.092, 0.035, LED, n=10, caps=False)
    m.cyl((0, 0, 0.855), 0.09, 0.05, ALUS, n=10, r2=0.07)

def banc():
    """Bloc de granit et assise de lattes de bois, accoudoir d'aluminium (assise vers −Y, la rue)."""
    m = piece(Maillage('banc'))
    L, W = 2.2, 0.55
    m.box(-L / 2 + 0.15, -W / 2 + 0.05, 0, -L / 2 + 0.45, W / 2 - 0.05, 0.4, GRAN)
    m.box(L / 2 - 0.45, -W / 2 + 0.05, 0, L / 2 - 0.15, W / 2 - 0.05, 0.4, GRAN)
    for k in range(6):
        y0 = -W / 2 + k * (W / 6) + 0.01
        m.box(-L / 2, y0, 0.4, L / 2, y0 + W / 6 - 0.02, 0.45, BOIS)
    for k in range(3):   # dossier
        z0 = 0.55 + k * 0.13
        m.box(-L / 2 + 0.1, W / 2 - 0.07, z0, L / 2 - 0.1, W / 2 - 0.02, z0 + 0.1, BOIS)
    for x in (-L / 2 + 0.3, L / 2 - 0.3):
        m.box(x - 0.03, W / 2 - 0.09, 0.4, x + 0.03, W / 2 - 0.06, 0.95, ALUS)
        m.box(x - 0.025, -W / 2 + 0.06, 0.45, x + 0.025, W / 2 - 0.08, 0.62, ALU)

def jardiniere():
    """Bac de granit 2,4 × 1 m, 0,55 m de haut (les arbustes sont de flora.js, posés à 0,5 m)."""
    m = piece(Maillage('jardiniere'))
    L, W, H, e = 2.4, 1.0, 0.55, 0.08
    m.box(-L / 2, -W / 2, 0, L / 2, -W / 2 + e, H, GRAN); m.box(-L / 2, W / 2 - e, 0, L / 2, W / 2, H, GRAN)
    m.box(-L / 2, -W / 2 + e, 0, -L / 2 + e, W / 2 - e, H, GRAN); m.box(L / 2 - e, -W / 2 + e, 0, L / 2, W / 2 - e, H, GRAN)
    m.box(-L / 2 + e, -W / 2 + e, 0, L / 2 - e, W / 2 - e, H - 0.06, GRAN)          # terre (sombre par l'occlusion)
    m.box(-L / 2 - 0.02, -W / 2 - 0.02, H, L / 2 + 0.02, -W / 2 + e + 0.02, H + 0.04, ALUS)   # couvertine
    m.box(-L / 2 - 0.02, W / 2 - e - 0.02, H, L / 2 + 0.02, W / 2 + 0.02, H + 0.04, ALUS)

def fosse():
    """Grille d'arbre 1,5 × 1,5 m, cadre et barreaux en fonte (alu sombre), bordure de granit, ouverture du tronc."""
    m = piece(Maillage('fosse'))
    S, b = 0.75, 0.1
    m.box(-S - b, -S - b, -0.02, S + b, -S, 0.01, GRAN); m.box(-S - b, S, -0.02, S + b, S + b, 0.01, GRAN)
    m.box(-S - b, -S, -0.02, -S, S, 0.01, GRAN); m.box(S, -S, -0.02, S + b, S, 0.01, GRAN)
    m.box(-S, -S, -0.06, S, S, -0.04, GRAN, skip=('bas',))                      # terre
    for k in range(-6, 7):
        x = k * 0.11
        if abs(x) < 0.2:
            for y0, y1 in ((-S, -0.2), (0.2, S)): m.box(x - 0.018, y0, -0.03, x + 0.018, y1, 0.008, ALUS)
        else: m.box(x - 0.018, -S, -0.03, x + 0.018, S, 0.008, ALUS)
    m.box(-S, -S, -0.03, S, -S + 0.05, 0.01, ALUS); m.box(-S, S - 0.05, -0.03, S, S, 0.01, ALUS)
    for x0, x1 in ((-0.23, -0.2), (0.2, 0.23)): m.box(x0, -0.23, -0.03, x1, 0.23, 0.01, ALUS)
    for y0, y1 in ((-0.23, -0.2), (0.2, 0.23)): m.box(-0.2, y0, -0.03, 0.2, y1, 0.01, ALUS)

def abribus():
    """Abri vitré 4,2 × 1,7 m : poteaux et toit d'aluminium, bandeau LED, fond et joue de verre, panneau d'affichage
    lumineux, banc. Ouvert vers −Y (la chaussée)."""
    m = piece(Maillage('abribus'))
    L, W, H = 4.2, 1.7, 2.55
    for x in (-L / 2 + 0.06, L / 2 - 0.06):
        for y in (-W / 2 + 0.15, W / 2 - 0.06):
            m.box(x - 0.05, y - 0.05, 0, x + 0.05, y + 0.05, H, ALU)
    m.box(-L / 2 - 0.15, -W / 2 - 0.2, H, L / 2 + 0.15, W / 2 + 0.1, H + 0.14, ALU)            # toit
    m.box(-L / 2 - 0.12, -W / 2 - 0.2, H - 0.025, L / 2 + 0.12, -W / 2 - 0.16, H, LED, skip=('haut',))
    m.box(-L / 2 - 0.15, -W / 2 - 0.2, H + 0.14, L / 2 + 0.15, -W / 2 - 0.12, H + 0.3, ALUS)   # bandeau (ligne, horaire)
    yg = W / 2 - 0.06
    for sg in (1, -1):   # vitre du fond, deux faces
        a, b = (-L / 2 + 0.11, yg, 0.12), (L / 2 - 0.11, yg, 0.12)
        q = [V3(a), V3(b), V3((b[0], yg, H - 0.05)), V3((a[0], yg, H - 0.05))]
        m.face(q if sg > 0 else list(reversed(q)), VITRE)
    xg = L / 2 - 0.06
    for sg in (1, -1):   # joue vitrée
        q = [V3((xg, -W / 2 + 0.2, 0.12)), V3((xg, W / 2 - 0.11, 0.12)), V3((xg, W / 2 - 0.11, H - 0.05)), V3((xg, -W / 2 + 0.2, H - 0.05))]
        m.face(q if sg < 0 else list(reversed(q)), VITRE)
    xa = -L / 2 + 0.06   # panneau d'affichage (boîte lumineuse) côté −X
    m.box(xa - 0.09, -W / 2 + 0.22, 0.1, xa + 0.09, W / 2 - 0.12, 2.15, ALUS)
    for sg in (-1, 1):
        x = xa + sg * 0.091
        q = [V3((x, -W / 2 + 0.3, 0.35)), V3((x, W / 2 - 0.2, 0.35)), V3((x, W / 2 - 0.2, 2.05)), V3((x, -W / 2 + 0.3, 2.05))]
        m.face(q if sg < 0 else list(reversed(q)), AFF, [(0, 0), (1, 0), (1, 1), (0, 1)])
    for k in range(4):   # banc
        y0 = W / 2 - 0.5 + k * 0.1
        m.box(-1.0, y0, 0.44, 1.0, y0 + 0.08, 0.48, ALUS)                          # banc de lattes métalliques
    for x in (-0.8, 0.8): m.box(x - 0.03, W / 2 - 0.5, 0, x + 0.03, W / 2 - 0.12, 0.44, ALUS)
    f = piece(Maillage('abribus_loin'), False)
    f.box(-L / 2 - 0.15, -W / 2 - 0.2, H, L / 2 + 0.15, W / 2 + 0.1, H + 0.3, ALU)
    f.box(-L / 2 + 0.02, W / 2 - 0.1, 0, L / 2 - 0.02, W / 2 - 0.02, H, ALU)
    for x in (-L / 2 + 0.06, L / 2 - 0.06): f.box(x - 0.06, -W / 2 + 0.1, 0, x + 0.06, -W / 2 + 0.2, H, ALU)

def profil(m, pts, y0, y1, mm, caps=True):
    """Profil (x, z) extrudé en travers de y0 à y1 (pts dans le sens trigonométrique vu de +Y)."""
    n = len(pts)
    for k in range(n):
        (xa, za), (xb, zb) = pts[k], pts[(k + 1) % n]
        m.quad((xa, y0, za), (xb, y0, zb), (xb, y1, zb), (xa, y1, za), mm)
    if caps:
        m.face([(x, y1, z) for (x, z) in pts], mm)
        m.face([(x, y0, z) for (x, z) in reversed(pts)], mm)

def scooter():
    """Scooter garé (deux-roues à plancher plat), ~1,8 m, roue avant vers +X ; carrosserie teintée par instance."""
    m = piece(Maillage('scooter'))
    R = 0.21
    for x in (-0.6, 0.66):
        m.cyl((x, -0.05, R), R, 0.1, PNEU, n=14, axis='y')
        m.cyl((x, -0.052, R), 0.12, 0.104, ALUS, n=10, axis='y')
    # carénage arrière (coffre sous la selle), effilé vers l'arrière
    profil(m, [(-0.97, 0.44), (-0.92, 0.6), (-0.6, 0.7), (-0.2, 0.66), (-0.12, 0.46), (-0.3, 0.3), (-0.82, 0.3)], -0.19, 0.19, CAISSE)
    profil(m, [(-0.9, 0.66), (-0.86, 0.77), (-0.32, 0.79), (-0.22, 0.71), (-0.28, 0.66)], -0.155, 0.155, PNEU)   # selle
    m.box(-0.2, -0.17, 0.24, 0.44, 0.17, 0.3, CAISSE)                                   # plancher
    m.box(-0.18, -0.15, 0.3, 0.4, 0.15, 0.305, PNEU, skip=('bas',))                     # tapis
    profil(m, [(0.38, 0.26), (0.5, 0.26), (0.64, 0.96), (0.53, 0.99)], -0.23, 0.23, CAISSE)   # tablier
    profil(m, [(0.52, 0.4), (0.6, 0.47), (0.76, 0.47), (0.86, 0.4), (0.82, 0.37), (0.58, 0.37)], -0.075, 0.075, CAISSE)  # garde-boue
    m.tube([(0.62, -0.045, R), (0.6, -0.045, 0.62)], 0.022, ALUS, 6)                    # fourche
    m.tube([(0.6, 0, 0.6), (0.63, 0, 1.0)], 0.03, ALUS, 6)                              # colonne
    profil(m, [(0.53, 0.95), (0.57, 1.08), (0.75, 1.07), (0.78, 0.99), (0.67, 0.93)], -0.2, 0.2, CAISSE)   # couvre-guidon
    m.box(0.775, -0.09, 0.99, 0.785, 0.09, 1.05, ALU, skip=('bas', 'haut'))            # phare (éteint : garé)
    m.tube([(0.66, -0.38, 1.04), (0.66, -0.2, 1.05)], 0.018, PNEU, 6); m.tube([(0.66, 0.2, 1.05), (0.66, 0.38, 1.04)], 0.018, PNEU, 6)
    for sg in (-1, 1):
        m.tube([(0.64, sg * 0.22, 1.06), (0.6, sg * 0.3, 1.24)], 0.008, ALUS, 4)        # rétroviseurs
        m.box(0.57, sg * 0.3 - 0.05, 1.22, 0.61, sg * 0.3 + 0.05, 1.28, ALUS)
    m.box(-0.985, -0.07, 0.5, -0.965, 0.07, 0.56, PNEU, skip=('bas', 'haut'))           # feu arrière (éteint)
    m.box(-1.0, -0.08, 0.34, -0.98, 0.08, 0.44, ALU)                                    # plaque
    m.tube([(-0.62, -0.08, 0.2), (-0.6, -0.11, 0.24)], 0.015, ALUS, 4)                 # échappement (côté)
    m.cyl((-0.75, -0.14, 0.24), 0.045, 0.42, ALUS, n=8, axis='x')
    m.tube([(-0.3, -0.12, 0.25), (-0.12, -0.25, 0.01)], 0.012, ALUS, 4)                # béquille latérale

def etal():
    """Étal de rue : table de bois et cagettes, auvent de toile (teinté par instance), mâts, ampoule ambrée."""
    m = piece(Maillage('etal'))
    L, W = 2.0, 1.1
    m.box(-L / 2, -W / 2, 0.78, L / 2, W / 2, 0.82, BOIS)
    for x in (-L / 2 + 0.05, L / 2 - 0.05):
        for y in (-W / 2 + 0.05, W / 2 - 0.05): m.box(x - 0.025, y - 0.025, 0, x + 0.025, y + 0.025, 0.78, ALUS)
    g = np.random.default_rng(41)
    for k in range(5):   # cagettes et marchandises
        x = -L / 2 + 0.25 + k * 0.38; w = g.uniform(0.28, 0.34)
        m.box(x - w / 2, -W / 2 + 0.1, 0.82, x + w / 2, -W / 2 + 0.5, 0.82 + g.uniform(0.12, 0.2), BOIS)
        m.box(x - w / 2 + 0.03, -W / 2 + 0.13, 0.86, x + w / 2 - 0.03, -W / 2 + 0.47, 0.82 + g.uniform(0.2, 0.28), BACHE)
    m.box(-L / 2 + 0.1, 0.0, 0.82, L / 2 - 0.1, W / 2 - 0.05, 1.05, BOIS)
    m.box(-L / 2 + 0.1, -W / 2 + 0.05, 0.1, L / 2 - 0.1, W / 2 - 0.05, 0.45, BOIS)   # caisses dessous
    for x in (-L / 2 - 0.05, L / 2 + 0.05):
        m.box(x - 0.02, W / 2 - 0.02, 0, x + 0.02, W / 2 + 0.02, 2.4, ALUS)
        m.box(x - 0.02, -W / 2 - 0.42, 1.9, x + 0.02, -W / 2 - 0.38, 2.0, ALUS)
    # auvent festonné en pente vers la rue (−Y)
    z0, z1, y0, y1 = 2.4, 2.0, W / 2 + 0.05, -W / 2 - 0.5
    for sg in (1, -1):
        q = [V3((-L / 2 - 0.1, y0, z0)), V3((L / 2 + 0.1, y0, z0)), V3((L / 2 + 0.1, y1, z1)), V3((-L / 2 - 0.1, y1, z1))]
        m.face(q if sg > 0 else list(reversed(q)), BACHE)
    nf = 8
    for k in range(nf):
        xa, xb = -L / 2 - 0.1 + k * (L + 0.2) / nf, -L / 2 - 0.1 + (k + 1) * (L + 0.2) / nf
        for sg in (1, -1):
            q = [V3((xa, y1, z1)), V3((xb, y1, z1)), V3(((xa + xb) / 2, y1 - 0.01, z1 - 0.16))]
            m.face(q if sg > 0 else list(reversed(q)), BACHE)
    m.tube([(0, -0.1, 2.25), (0, -0.1, 2.05)], 0.006, ALUS, 4)
    m.cyl((0, -0.1, 1.95), 0.05, 0.1, AMBRE, n=8)

def pont():
    """Travée de 2 m d'une passerelle piétonne de 6 m de large (+X dans l'axe du pont) : platelage de bois, rives et longerons
    d'acier, garde-corps à câbles et main courante de bois, réglette lumineuse. Dessus du platelage à z = 0,15."""
    for m, D in ((piece(Maillage('pont')), True), (piece(Maillage('pont_loin'), False), False)):
        if D:
            for k in range(13): x = -1 + k * 2 / 13; m.box(x + .006, -2.62, .1, x + 2 / 13 - .006, 2.62, .15, BOIS, skip=('bas',))
        else: m.quad((-1, -2.62, .15), (1, -2.62, .15), (1, 2.62, .15), (-1, 2.62, .15), BOIS)
        for sg in (-1, 1):
            a, b = sorted((sg * 2.62, sg * 3.0)); m.box(-1, a, -.42, 1, b, .2, ALUS, skip=('-x', '+x')); y = sg * 2.9
            a, b = sorted((y - sg * .05, y + sg * .05)); m.box(-1, a, 1.06, 1, b, 1.12, BOIS, skip=('-x', '+x'))
            if not D: m.quad(*[(p[0], y, p[1]) for p in ((-1, .2), (1, .2), (1, .3), (-1, .3))], ALUS); continue
            m.box(-.03, y - .06, .2, .03, y + .06, 1.06, ALUS, skip=('bas',)); m.box(-.1, y - .09, .2, .1, y + .09, .225, ALUS, skip=('bas',))
            for k in range(5): z = .33 + k * .15; m.tube([(-1, y, z), (1, y, z)], .008, ALU, 4)
            a, b = sorted((y - sg * .06, y - sg * .035)); m.box(-1, a, 1.035, 1, b, 1.06, LED, skip=('-x', '+x', 'haut'))
        m.box(-.12, -2.62, -.32, .12, 2.62, .1, ALUS, skip=('haut', '-y', '+y'))

# ---------------------------------------------------------------- places au pied des rayons (city.js, placesRayons)
#  Repère : +Y vers l'extérieur de la place, −Y vers le rayon ; origine au rayon r0 de la pièce.
def arc(m, r0, ra, rb, a0, a1, za, zb, mm, n=6, mt=None):
    """Bloc courbe de rayon ra à rb, angle a0 à a1 (degrés), de za à zb."""
    P = lambda r, a, z: V3((r * math.sin(math.radians(a)), r * math.cos(math.radians(a)) - r0, z))
    for i in range(n):
        u, v = a0 + (a1 - a0) * i / n, a0 + (a1 - a0) * (i + 1) / n
        m.quad(P(ra, u, zb), P(ra, v, zb), P(rb, v, zb), P(rb, u, zb), mt or mm)
        m.quad(P(ra, u, za), P(ra, v, za), P(ra, v, zb), P(ra, u, zb), mm); m.quad(P(rb, v, za), P(rb, u, za), P(rb, u, zb), P(rb, v, zb), mm)
    for a, s in ((a0, 1), (a1, -1)): f = [P(rb, a, za), P(ra, a, za), P(ra, a, zb), P(rb, a, zb)]; m.face(f if s > 0 else f[::-1], mm)
def place_dalle():
    """Un vingt-quatrième du calepinage (15°), r0 = 20,5 : couronne de granit, bandes rayonnantes, balises de sol."""
    m = piece(Maillage('place_dalle')); g = piece(Maillage('place_dalle_loin'), False); r0 = 20.5
    for t in (m, g):
        for ra, rb, mm in ((11.5, 12.0, ALUS), (12.0, 15.8, GRAN), (15.8, 16.0, ALUS), (29.0, 29.6, GRAN)): arc(t, r0, ra, rb, -7.5, 7.5, -.06, .03, mm, 3)
        t.box(-.3, 16.0 - r0, -.06, .3, 29.0 - r0, .03, GRAN, skip=('bas',))
    for r in (17.2, 24.0, 28.2): m.box(-.09, r - r0 - .09, .03, .09, r - r0 + .09, .042, LED, skip=('bas',))
def place_bac():
    """Bac planté courbe (30°), r0 = 22 : murets de granit, assise de bois côté rayon, filet lumineux dessous."""
    m = piece(Maillage('place_bac')); r0 = 22
    arc(m, r0, 20.7, 20.85, -15, 15, 0, .62, GRAN, 8); arc(m, r0, 23.25, 23.4, -15, 15, 0, .62, GRAN, 8); arc(m, r0, 20.85, 23.25, -15, -14.6, 0, .62, GRAN, 1); arc(m, r0, 20.85, 23.25, 14.6, 15, 0, .62, GRAN, 1)
    arc(m, r0, 20.85, 23.25, -14.6, 14.6, 0, .5, 'ville_feuille', 8); arc(m, r0, 20.66, 20.9, -15, 15, .62, .66, ALUS, 8); arc(m, r0, 23.2, 23.44, -15, 15, .62, .66, ALUS, 8)
    for k in range(4): arc(m, r0, 20.08 + k * .15, 20.21 + k * .15, -13, 13, .41, .46, BOIS, 8)
    for a in range(-12, 13, 4): arc(m, r0, 20.15, 20.7, a - .15, a + .15, 0, .41, ALUS, 1)
    arc(m, r0, 20.6, 20.69, -13, 13, .36, .4, LED, 8)
def place_mat():
    """Mât d'éclairage de 9 m : fût d'aluminium, trois bras et disques lumineux."""
    m = piece(Maillage('place_mat')); m.box(-.3, -.3, 0, .3, .3, .35, GRAN, skip=('bas',)); m.cyl((0, 0, .35), .13, 8.6, ALUS, n=10, r2=.08); m.cyl((0, 0, 1.1), .14, .06, LED, n=10, caps=False)
    for k, z in enumerate((8.7, 7.9, 7.1)): a = k * math.tau / 3 + .3; c, s = math.cos(a), math.sin(a); m.tube([(0, 0, z - .5), (c * 1.15, s * 1.15, z)], .035, ALUS, 6); m.cyl((c * 1.35, s * 1.35, z - .03), .42, .08, ALU, n=16); m.cyl((c * 1.35, s * 1.35, z - .05), .34, .02, LED, n=16)
    g = piece(Maillage('place_mat_loin'), False); g.box(-.09, -.09, 0, .09, .09, 8.9, ALUS, skip=('bas',)); g.box(-1.4, -.3, 7.8, 1.4, .3, 7.9, LED)
def place_kiosque():
    """Kiosque de restauration, 5 × 3 m : bardage de bois, comptoir ouvert vers le rayon (−Y), toit débordant."""
    m = piece(Maillage('place_kiosque')); L, W, H = 2.5, 1.5, 2.9
    m.box(-L, -W, 0, L, W, .12, GRAN, skip=('bas',)); m.box(-L, W - .12, .12, L, W, H, BOIS)
    for sg in (-1, 1): a, b = sorted((sg * L, sg * (L - .12))); m.box(a, -W, .12, b, W - .12, H, BOIS); m.box(a - .04, -W - .05, 0, b + .04, -W + .08, H, ALUS)
    m.box(-L + .12, -W, .12, L - .12, -W + .1, 1.05, BOIS); m.box(-L + .05, -W - .38, 1.05, L - .05, -W + .3, 1.11, GRAN); m.box(-L, -W - .02, 2.45, L, -W + .1, H, ALUS)
    m.box(-L + .3, W - .55, .9, L - .3, W - .14, .95, ALU); [m.box(-L + .3, W - .42, z, L - .3, W - .13, z + .04, BOIS) for z in (1.35, 1.75, 2.15)]
    g = np.random.default_rng(12)
    for z in (.95, 1.39, 1.79, 2.19):
        x = -L + .4
        while x < L - .5: w = g.uniform(.1, .3); m.box(x, W - .4, z, x + w, W - .2, z + g.uniform(.12, .26), ('ville_caisson_rouge', ALU, BOIS, 'ville_plastique', 'ville_or')[int(g.integers(5))]); x += w + g.uniform(.04, .2)
    m.box(-L + .3, -.3, H - .06, L - .3, -.1, H - .01, AMBRE, skip=('haut',)); m.box(-L - .5, -W - 1.1, H, L + .5, W + .3, H + .16, ALUS); m.box(-L - .5, -W - 1.12, H + .03, L + .5, -W - 1.1, H + .09, AMBRE)
    for x in (-1.7, 0, 1.7): m.tube([(x, -W - .55, H), (x, -W - .55, H - .45)], .012, ALUS, 4); m.cyl((x, -W - .55, H - .62), .13, .17, AMBRE, n=10, r2=.05)
    m.box(-1.5, -W - 1.0, H + .16, 1.5, -W - .92, H + .75, ALUS); m.box(-1.35, -W - 1.02, H + .26, 1.35, -W - 1.0, H + .65, 'ville_caisson_rouge')
    for x in (-1.6, -.55, .55, 1.6): m.cyl((x, -W - .8, 0), .19, .03, ALUS, n=12); m.cyl((x, -W - .8, .03), .03, .7, ALUS, n=6); m.cyl((x, -W - .8, .73), .18, .06, BOIS, n=12)
    f = piece(Maillage('place_kiosque_loin'), False); f.box(-L, -W, 0, L, W, H, BOIS, skip=('bas',)); f.box(-L - .5, -W - 1.1, H, L + .5, W + .3, H + .16, ALUS)
def place_table():
    """Table ronde, quatre chaises et parasol (toile teintée par instance)."""
    m = piece(Maillage('place_table')); m.cyl((0, 0, 0), .28, .03, ALUS, n=14); m.cyl((0, 0, .03), .035, 2.35, ALUS, n=7); m.cyl((0, 0, .72), .48, .035, BOIS, n=18)
    n = 8; q = lambda a, r, z: V3((r * math.cos(a), r * math.sin(a), z))
    for i in range(n):
        a, b = i * math.tau / n, (i + 1) * math.tau / n
        for f in ([q(a, 1.45, 2.15), q(b, 1.45, 2.15), V3((0, 0, 2.62))], [q(b, 1.45, 2.15), q(a, 1.45, 2.15), V3((0, 0, 2.6))], [q(a, 1.45, 2.0), q(b, 1.45, 2.0), q(b, 1.45, 2.15), q(a, 1.45, 2.15)], [q(b, 1.44, 2.0), q(a, 1.44, 2.0), q(a, 1.44, 2.15), q(b, 1.44, 2.15)]): m.face(f, BACHE)
        m.tube([q(a, 1.42, 2.14), V3((0, 0, 2.58))], .012, ALUS, 3)
    from mathutils import Matrix
    for k in range(4):
        t = Maillage('t'); t.box(.62, -.2, .43, 1.02, .2, .46, BOIS); t.box(1.0, -.2, .6, 1.03, .2, .86, BOIS)
        for x in (.65, 1.0):
            for y in (-.18, .18): t.box(x - .012, y - .012, 0, x + .012, y + .012, .86 if x > .8 else .43, ALUS)
        m.extend(t, Matrix.Rotation(k * math.pi / 2 + .5, 4, 'Z'))
def place_maquette():
    """Maquette de l'anneau sur un socle : six arcs, moyeu et rayons."""
    m = piece(Maillage('place_maquette')); m.cyl((0, 0, 0), 1.5, .3, GRAN, n=32, r2=1.42); m.cyl((0, 0, .3), .34, .85, GRAN, n=16, r2=.2); arc(m, 0, 1.3, 1.36, 0, 360, .28, .315, LED, 32)
    C = (ALU, 'ville_or', 'ville_feuille', 'ville_caisson_rose', 'ville_neon_vert', 'ville_neon_bleu'); t = math.radians(28); f = lambda x, y: (x, y * math.cos(t), 1.95 + y * math.sin(t)); R = 1.15
    for k in range(6): m.tube([f(R * math.cos(a), R * math.sin(a)) for a in [math.tau * (k + .03 + .94 * i / 14) / 6 for i in range(15)]], .12, C[k] if k < 3 else ALU, 9); a = math.tau * (k + .5) / 6; m.tube([f(0, 0), f(R * math.cos(a), R * math.sin(a))], .022, ALUS, 5)
    m.tube([(0, 0, 1.1), (0, 0, 1.75)], .05, ALUS, 8); m.cyl((0, 0, 1.78), .16, .34, ALU, n=14)
def tour_fut():
    """Habillage du fût d'un rayon, 14 m de haut : panneaux d'aluminium, douze lames, collier et filet lumineux."""
    for m, D in ((piece(Maillage('tour_fut')), True), (piece(Maillage('tour_fut_loin'), False), False)):
        n = 24; P = lambda r, i, z: V3((r * math.cos(math.tau * i / n), r * math.sin(math.tau * i / n), z)); H = 14
        for i in range(n):
            if not D:
                if i % 2 == 0: m.quad(P(4.5, i, 0), P(4.5, i + 2, 0), P(4.5, i + 2, H), P(4.5, i, H), ALU)
                continue
            Z = [0, .5] + ([4.0, 7.5, 11.0] if i % 4 < 2 else [5.75, 9.25]) + [13.4]
            for a, b in zip(Z[:-1], Z[1:]):
                e = .04; r = 4.5 if (i // 2 + int(a)) % 5 else 4.43; q = lambda t, z: V3((r * math.cos(math.tau * t / n), r * math.sin(math.tau * t / n), z)); m.quad(q(i + e, a + .05), q(i + 1 - e, a + .05), q(i + 1 - e, b - .05), q(i + e, b - .05), ALU if (i * 7 + int(a) * 3) % 11 else ALUS)
            m.quad(P(4.4, i, 0), P(4.4, i + 1, 0), P(4.4, i + 1, H), P(4.4, i, H), ALUS)
            m.quad(P(4.74, i, 13.4), P(4.74, i + 1, 13.4), P(4.74, i + 1, H), P(4.74, i, H), ALUS); m.quad(P(4.74, i, H), P(4.74, i + 1, H), P(4.4, i + 1, H), P(4.4, i, H), ALUS); m.quad(P(4.4, i, 13.4), P(4.4, i + 1, 13.4), P(4.74, i + 1, 13.4), P(4.74, i, 13.4), ALUS)
            m.quad(P(4.76, i, 13.66), P(4.76, i + 1, 13.66), P(4.76, i + 1, 13.76), P(4.76, i, 13.76), LED)
        if D:
            from mathutils import Matrix
            for i in range(12):
                t = Maillage('t'); t.box(4.38, -.05, 0, 4.72, .05, 13.4, ALUS, skip=('haut', 'bas', '-x')); m.extend(t, Matrix.Rotation(math.tau * i / 12, 4, 'Z'))
        else: m.box(-4.7, -.05, 13.4, 4.7, .05, H, ALUS)

if __name__ == '__main__':
    t0 = time.time()
    os.makedirs(OUTDIR, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if QUOI in ('tout', 'textures'):
        tex_asphalte(); tex_dalles(); tex_carreaux()
    if QUOI in ('tout', 'modeles'):
        lampadaire(); lampadaire_double(); lampadaire_bas(); borne(); banc(); jardiniere(); fosse(); abribus(); scooter(); etal(); pont()
        place_dalle(); place_bac(); place_mat(); place_kiosque(); place_table(); place_maquette(); tour_fut()
        objs = []; proches = []; meta = {}
        for m, proche in PIECES:
            o = m.build(); objs.append(o); meta[o.name] = m.tris()
            if proche: proches.append(o)
        for i, o in enumerate(objs): o.location = ((i % 6) * 30, (i // 6) * 30, 0)   # espacées pour la cuisson
        VC.cuire_sommets(proches, portee=1.5, recoin=0.25)
        for o in objs: o.location = (0, 0, 0)
        VC.exporter(objs, OUT)
        info = {'triangles': meta, 'octets': os.path.getsize(OUT), 'secondes': round(time.time() - t0, 1),
                'repere': '+X le long de la rue, +Y (Blender) vers les façades, origine au pied sur le dessus du trottoir',
                'textures': {'asphalte': 4.0, 'dalles': 2.4, 'carreaux': 1.2}}
        with open(os.path.join(OUTDIR, 'rue.json'), 'w', encoding='utf-8') as f: json.dump(info, f, ensure_ascii=False, indent=1)
        log(f'rue : {len(objs)} pièces, {sum(meta.values())} triangles, {os.path.getsize(OUT) / 1e6:.2f} Mo, {time.time() - t0:.0f} s')
