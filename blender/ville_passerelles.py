# ============================================================================
#  VILLE — passerelles, tubes, ponts, liaisons de fortune et escaliers entre les bâtiments (docs/ville-cyberpunk.md § 1, § 7)
#
#  blender -b --factory-startup -P blender/ville_passerelles.py -- <dossier du projet>
#
#  Sortie : modeles/ville/passerelles/passerelles.glb (Draco, matériaux ville_* remplacés par ceux de la bibliothèque du kit)
#  et modeles/ville/passerelles/pieces.json (dimensions nominales que city.js lit pour répéter et étirer les pièces).
#
#  Pièces modulaires, une par type de plan.liens, chacune en version proche et lointaine (suffixe _loin) :
#    passerelle_seg (couverte, 4 m × 3 m)   tube_seg (tube vitré, 4 × 3,6 m)   pont_seg (pont en treillis, 4 × 4,5 m)
#    fortune_seg_a / _b (planches, 2 × 1,6 m)   escalier_volee (5 marches, 1,35 m de long pour 1 m de haut, 1,4 m de large)
#    passerelle_bout, tube_bout, pont_bout (cadre et console contre la façade)   pilier (10 m, étiré à la hauteur)
#  city.js répète un segment n = round(L / long) fois sur la portée L, l'étire de L / (n · long) et met sa largeur à
#  celle du lien ; une volée d'escalier est répétée de même sur la pente (≈ 36°, celle du plan).
#
#  Repère d'une pièce : +X Blender le long de la portée, +Z le haut, Y en travers ; origine au milieu du segment, au
#  niveau du dessus du tablier (z = 0) ; volée : origine au nez de la première marche, en bas ; bout : origine au point
#  d'accroche sur la façade, la pièce s'étend vers +X (dans la portée) ; pilier : origine au pied.
#  Textures : celles de la bibliothèque partagée (Poly Haven, CC0, voir ville_materiaux.py) ; aucune image ici.
#  Couleurs de sommets cuites sur le processeur (VILLE_Q : 0,25 essais → 1 final).
# ============================================================================
import bpy, math, os, sys, json, time
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ville_commun as VC
from ville_commun import Maillage, V3, log

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ROOT = argv[0] if argv else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUTDIR = os.path.join(ROOT, 'modeles', 'ville', 'passerelles')
OUT = os.path.join(OUTDIR, 'passerelles.glb')

PIECES = []    # (Maillage, proche ?)
def piece(m, proche=True): PIECES.append((m, proche)); return m

def prisme(m, pts, x0, x1, mm, caps=True):
    """Profil (y, z) fermé, extrudé de x0 à x1 (faces latérales et bouchons)."""
    n = len(pts)
    for i in range(n):
        (ya, za), (yb, zb) = pts[i], pts[(i + 1) % n]
        m.quad((x0, ya, za), (x1, ya, za), (x1, yb, zb), (x0, yb, zb), mm)
    if caps:
        m.face([(x1, y, z) for (y, z) in pts], mm)
        m.face([(x0, y, z) for (y, z) in reversed(pts)], mm)

def barre(m, a, b, e, mm):
    """Barre de section carrée e entre deux points du plan XZ décalés en y (a, b : (x, y, z))."""
    a, b = V3(a), V3(b); d = b - a; L = d.length
    if L < 1e-6: return
    u = d / L; s = V3((0, 1, 0)); v = u.cross(s).normalized(); h = e / 2
    c = [s * h + v * h, -s * h + v * h, -s * h - v * h, s * h - v * h]
    for i in range(4):
        j = (i + 1) % 4
        m.quad(a + c[i], a + c[j], b + c[j], b + c[i], mm)
    m.face([b + p for p in c], mm); m.face([a + p for p in reversed(c)], mm)

# ---------------------------------------------------------------- passerelle couverte
def passerelle():
    L, W = 4.0, 3.0; x0, x1, w = -L / 2, L / 2, W / 2
    m = piece(Maillage('passerelle_seg'))
    m.box(x0, -w, -0.32, x1, w, 0.0, 'ville_beton_sale')                                   # tablier
    for sg in (-1, 1):
        m.box(x0, sg * w - 0.09, -0.62, x1, sg * w + 0.09, -0.3, 'ville_metal_sombre')      # longerons
        y0, y1 = sorted((sg * (w - 0.14), sg * w))
        m.box(x0, y0, 0.0, x1, y1, 0.95, 'ville_beton_sale')                                 # muret
        m.box(x0, y0 - 0.02, 0.95, x1, y1 + 0.02, 1.02, 'ville_metal_sombre')                # lisse
        yg = sg * (w - 0.07)
        m.quad((x0, yg, 1.02), (x1, yg, 1.02), (x1, yg, 2.15), (x0, yg, 2.15), 'ville_grillage', [(x0, 1.02), (x1, 1.02), (x1, 2.15), (x0, 2.15)])
        m.quad((x1, yg, 1.02), (x0, yg, 1.02), (x0, yg, 2.15), (x1, yg, 2.15), 'ville_grillage', [(x1, 1.02), (x0, 1.02), (x0, 2.15), (x1, 2.15)])
        m.box(-0.08, sg * w - 0.16, 0.0, 0.08, sg * w, 2.72, 'ville_metal_sombre')          # poteau
    m.box(-0.1, -w - 0.1, 2.62, 0.1, w + 0.1, 2.78, 'ville_metal_sombre')                     # traverse
    # toit en tôle ondulée à une pente, débordant
    m.quad((x0, -w - 0.3, 2.78), (x1, -w - 0.3, 2.78), (x1, w + 0.3, 2.98), (x0, w + 0.3, 2.98), 'ville_tole_ondulee')
    m.quad((x0, w + 0.3, 2.94), (x1, w + 0.3, 2.94), (x1, -w - 0.3, 2.74), (x0, -w - 0.3, 2.74), 'ville_tole_ondulee')
    m.box(x0, -0.07, 2.6, x1, 0.07, 2.66, 'ville_neon_ambre')                                # bandeau lumineux
    m.tube([(x0, w - 0.35, 2.55), (-0.6, w - 0.35, 2.4), (0.6, w - 0.35, 2.45), (x1, w - 0.35, 2.55)], 0.05, 'ville_metal_sombre', 5)   # câbles
    m.tube([(x0, w - 0.5, 2.5), (0.0, w - 0.5, 2.32), (x1, w - 0.5, 2.5)], 0.035, 'ville_metal_rouille', 5)
    f = piece(Maillage('passerelle_seg_loin'), False)
    f.box(x0, -w, -0.5, x1, w, 0.0, 'ville_beton_sale')
    for sg in (-1, 1):
        y0, y1 = sorted((sg * (w - 0.1), sg * w)); f.box(x0, y0, 0.0, x1, y1, 1.0, 'ville_beton_sale')
    f.box(x0, -w - 0.3, 2.76, x1, w + 0.3, 2.96, 'ville_tole_ondulee', skip=('-x', '+x'))
    f.box(x0, -0.07, 2.6, x1, 0.07, 2.66, 'ville_neon_ambre', skip=('-x', '+x', 'haut'))
    b = piece(Maillage('passerelle_bout'))
    for sg in (-1, 1): b.box(0.0, sg * (w + 0.05) - 0.12, -0.32, 0.24, sg * (w + 0.05) + 0.12, 3.0, 'ville_metal_peint')
    b.box(0.0, -w - 0.2, 2.8, 0.24, w + 0.2, 3.1, 'ville_metal_peint')
    for sg in (-1, 1): barre(b, (0.05, sg * (w - 0.3), -1.6), (1.2, sg * (w - 0.3), -0.34), 0.14, 'ville_metal_sombre')   # consoles
    b.box(0.0, -w + 0.2, -1.7, 0.1, w - 0.2, -0.32, 'ville_metal_sombre')
    b.box(0.25, -0.5, 3.12, 0.33, 0.5, 3.5, 'ville_neon_rose')                                # petite enseigne

# ---------------------------------------------------------------- tube vitré
def tube():
    L, W = 4.0, 3.6; x0, x1, w = -L / 2, L / 2, W / 2
    prof = [(-w, 0.0), (w, 0.0), (w, 2.3), (w - 0.6, 3.15), (-w + 0.6, 3.15), (-w, 2.3)]
    m = piece(Maillage('tube_seg'))
    m.box(x0, -w, -0.36, x1, w, -0.02, 'ville_metal_sombre')                                  # plancher porteur
    m.quad((x0, -w + 0.1, 0.0), (x1, -w + 0.1, 0.0), (x1, w - 0.1, 0.0), (x0, w - 0.1, 0.0), 'ville_caillebotis', [(x0, -w), (x1, -w), (x1, w), (x0, w)])
    for i in range(1, len(prof)):     # coque vitrée (hors plancher), vue de l'extérieur et de l'intérieur
        (ya, za), (yb, zb) = prof[i], prof[(i + 1) % len(prof)]
        m.quad((x0, ya, za), (x1, ya, za), (x1, yb, zb), (x0, yb, zb), 'ville_vitre')
        m.quad((x1, ya, za), (x0, ya, za), (x0, yb, zb), (x1, yb, zb), 'ville_vitre')
    if True:    # cadre tous les 4 m
        m.box(-0.08, -w - 0.08, -0.4, 0.08, -w + 0.06, 2.35, 'ville_metal_sombre')
        m.box(-0.08, w - 0.06, -0.4, 0.08, w + 0.08, 2.35, 'ville_metal_sombre')
        m.box(-0.08, -w + 0.5, 3.12, 0.08, w - 0.5, 3.26, 'ville_metal_sombre')
        for sg in (-1, 1): barre(m, (0.0, sg * (w + 0.02), 2.3), (0.0, sg * (w - 0.58), 3.2), 0.15, 'ville_metal_sombre')
    for sg in (-1, 1):
        m.box(x0, sg * (w - 0.12) - 0.04, 0.02, x1, sg * (w - 0.12) + 0.04, 0.08, 'ville_neon_cyan')   # liserés au sol
        m.tube([(x0, sg * (w - 0.18), 1.0), (x1, sg * (w - 0.18), 1.0)], 0.035, 'ville_metal_peint', 6)   # main courante
    m.box(x0, -0.1, -0.7, x1, 0.1, -0.36, 'ville_metal_sombre')                                # poutre sous le plancher
    f = piece(Maillage('tube_seg_loin'), False)
    f.box(x0, -w, -0.4, x1, w, 0.0, 'ville_metal_sombre', skip=('-x', '+x'))
    for i in range(1, len(prof)):
        (ya, za), (yb, zb) = prof[i], prof[(i + 1) % len(prof)]
        f.quad((x0, ya, za), (x1, ya, za), (x1, yb, zb), (x0, yb, zb), 'ville_vitre')
    for sg in (-1, 1): f.box(x0, sg * (w - 0.12) - 0.04, 0.02, x1, sg * (w - 0.12) + 0.04, 0.08, 'ville_neon_cyan', skip=('-x', '+x'))
    b = piece(Maillage('tube_bout'))
    rb = [(y * 1.1, z * 1.05 - 0.08) for (y, z) in prof]
    prisme(b, rb, 0.0, 0.35, 'ville_metal_peint', caps=False)
    prisme(b, [(y * 1.0, z) for (y, z) in prof][::-1], 0.0, 0.35, 'ville_metal_sombre', caps=False)
    for sg in (-1, 1): barre(b, (0.05, sg * (w - 0.4), -1.8), (1.4, sg * (w - 0.4), -0.4), 0.16, 'ville_metal_sombre')
    b.box(0.0, -w + 0.3, -1.9, 0.12, w - 0.3, -0.36, 'ville_metal_sombre')

# ---------------------------------------------------------------- pont métallique en treillis
def pont():
    L, W = 4.0, 4.5; x0, x1, w = -L / 2, L / 2, W / 2
    m = piece(Maillage('pont_seg'))
    m.box(x0, -w + 0.15, -0.22, x1, w - 0.15, 0.0, 'ville_tole_nervuree', mt='ville_bitume')
    for sg in (-1, 1):
        yc = sg * (w - 0.6)
        m.box(x0, yc - 0.12, -0.95, x1, yc + 0.12, -0.22, 'ville_metal_rouille')           # poutres
        yt = sg * w
        m.box(x0, yt - 0.11, -0.15, x1, yt + 0.11, 0.08, 'ville_metal_peint')              # membrure basse
        m.box(x0, yt - 0.11, 1.28, x1, yt + 0.11, 1.45, 'ville_metal_peint')               # membrure haute
        barre(m, (x0, yt, 0.0), (0.0, yt, 1.36), 0.12, 'ville_metal_peint')                # treillis de Warren
        barre(m, (0.0, yt, 1.36), (x1, yt, 0.0), 0.12, 'ville_metal_peint')
        m.box(-0.07, yt - 0.08, 0.0, 0.07, yt + 0.08, 1.36, 'ville_metal_peint')
        yg = sg * (w - 0.16)
        m.quad((x0, yg, 0.05), (x1, yg, 0.05), (x1, yg, 1.1), (x0, yg, 1.1), 'ville_grillage', [(x0, 0), (x1, 0), (x1, 1.05), (x0, 1.05)])
        m.quad((x1, yg, 0.05), (x0, yg, 0.05), (x0, yg, 1.1), (x1, yg, 1.1), 'ville_grillage', [(x1, 0), (x0, 0), (x0, 1.05), (x1, 1.05)])
    m.box(-0.06, -w, -0.9, 0.06, w, -0.75, 'ville_metal_rouille')                              # entretoise
    m.box(-0.12, w - 0.25, 1.45, 0.12, w - 0.05, 1.62, 'ville_metal_sombre')                   # lanterne
    m.box(-0.1, w - 0.23, 1.38, 0.1, w - 0.07, 1.45, 'ville_neon_blanc')
    f = piece(Maillage('pont_seg_loin'), False)
    f.box(x0, -w, -0.9, x1, w, 0.0, 'ville_tole_nervuree', mt='ville_bitume', skip=('-x', '+x'))
    for sg in (-1, 1):
        yt = sg * w; f.quad((x0, yt, 0.0), (x1, yt, 0.0), (x1, yt, 1.45), (x0, yt, 1.45), 'ville_garde_corps', [(x0, 0), (x1, 0), (x1, 1.45), (x0, 1.45)])
        f.quad((x1, yt, 0.0), (x0, yt, 0.0), (x0, yt, 1.45), (x1, yt, 1.45), 'ville_garde_corps', [(x1, 0), (x0, 0), (x0, 1.45), (x1, 1.45)])
    b = piece(Maillage('pont_bout'))
    b.box(0.0, -w - 0.2, -1.2, 0.5, w + 0.2, 0.0, 'ville_beton_sale', mt='ville_bitume')     # culée contre la façade
    for sg in (-1, 1): b.box(0.0, sg * w - 0.15, 0.0, 0.3, sg * w + 0.15, 1.6, 'ville_metal_peint')

# ---------------------------------------------------------------- liaison de fortune
def fortune(var):
    L, W = 2.0, 1.6; x0, x1, w = -L / 2, L / 2, W / 2
    m = piece(Maillage(f'fortune_seg_{var}'))
    ys = [-0.78, -0.4, -0.02, 0.36] if var == 'a' else [-0.75, -0.33, 0.06, 0.42]
    for k, y in enumerate(ys):   # planches, un peu de jeu
        dz = [0.0, -0.025, 0.01, -0.015][k]; dx = [0.0, 0.06, -0.04, 0.03][k]
        mm = 'ville_tole_rouillee' if (var == 'b' and k == 2) else 'ville_bois'
        m.box(x0 + dx, y, -0.07 + dz, x1 + dx * 0.5, y + 0.34, dz, mm)
    for sg in (-1, 1): m.box(x0, sg * 0.55 - 0.05, -0.22, x1, sg * 0.55 + 0.05, -0.07, 'ville_metal_rouille')   # rails porteurs
    sides = (1,) if var == 'a' else (-1, 1)
    for sg in sides:
        m.box(-0.04, sg * w - 0.04, -0.07, 0.04, sg * w + 0.04, 1.05, 'ville_metal_rouille')     # piquet
        m.tube([(x0, sg * w, 0.98), (0.0, sg * w, 1.02), (x1, sg * w, 0.98)], 0.022, 'ville_metal_sombre', 5)   # câble tendu
        m.tube([(x0, sg * w, 0.52), (x1, sg * w, 0.5)], 0.016, 'ville_metal_sombre', 4)
    if var == 'b':   # bâche nouée au câble
        m.quad((-0.5, w, 0.98), (0.45, w, 0.98), (0.4, w, 0.35), (-0.45, w, 0.42), 'ville_bache')
        m.quad((0.45, w, 0.98), (-0.5, w, 0.98), (-0.45, w, 0.42), (0.4, w, 0.35), 'ville_bache')
    f = piece(Maillage(f'fortune_seg_{var}_loin'), False)
    f.box(x0, -w + 0.02, -0.22, x1, ys[-1] + 0.34, 0.0, 'ville_bois', skip=('-x', '+x'))

# ---------------------------------------------------------------- escalier extérieur
RUN, RISE, NM = 1.35, 1.0, 5
def escalier():
    W = 1.4; w = W / 2; tr, rs = RUN / NM, RISE / NM
    m = piece(Maillage('escalier_volee'))
    for k in range(NM):
        x0, x1, z = k * tr, (k + 1) * tr + 0.03, (k + 1) * rs
        m.box(x0, -w + 0.06, z - 0.05, x1, w - 0.06, z, 'ville_metal_sombre')               # marche (tôle pliée)
        m.box(x0, -w + 0.06, z - rs, x0 + 0.02, w - 0.06, z - 0.05, 'ville_metal_sombre', skip=('haut', 'bas'))
    for sg in (-1, 1):   # limons et main courante
        y0, y1 = sorted((sg * w, sg * (w - 0.08)))
        for y in (y0, y1):
            a, b, c, d = (0.0, y, -0.25), (RUN, y, RISE - 0.25), (RUN, y, RISE + 0.12), (0.0, y, 0.12)
            if y == y1: m.quad(a, b, c, d, 'ville_metal_peint')
            else: m.quad(b, a, d, c, 'ville_metal_peint')
        m.quad((0.0, y0, 0.12), (0.0, y1, 0.12), (RUN, y1, RISE + 0.12), (RUN, y0, RISE + 0.12), 'ville_metal_peint')
        m.quad((0.0, y1, -0.25), (0.0, y0, -0.25), (RUN, y0, RISE - 0.25), (RUN, y1, RISE - 0.25), 'ville_metal_peint')
        yr = sg * (w + 0.03)
        m.box(0.02, yr - 0.025, 0.1, 0.07, yr + 0.025, 1.05, 'ville_metal_sombre')
        m.tube([(0.0, yr, 1.0), (RUN, yr, RISE + 1.0)], 0.025, 'ville_metal_sombre', 6)
        m.tube([(0.0, yr, 0.55), (RUN, yr, RISE + 0.55)], 0.015, 'ville_metal_sombre', 4)
    f = piece(Maillage('escalier_volee_loin'), False)
    f.quad((0.0, -w, 0.0), (RUN, -w, RISE), (RUN, w, RISE), (0.0, w, 0.0), 'ville_metal_sombre')
    f.quad((0.0, w, -0.25), (RUN, w, RISE - 0.25), (RUN, -w, RISE - 0.25), (0.0, -w, -0.25), 'ville_metal_peint')

# ---------------------------------------------------------------- pilier sous les grandes portées
def pilier():
    m = piece(Maillage('pilier'))
    m.box(-0.6, -0.6, 0.0, 0.6, 0.6, 0.25, 'ville_beton_sale')
    m.box(-0.35, -0.35, 0.25, 0.35, 0.35, 9.7, 'ville_beton_sale')
    m.box(-0.55, -0.55, 9.7, 0.55, 0.55, 10.0, 'ville_metal_sombre')
    m.box(-0.38, 0.33, 1.5, 0.38, 0.37, 3.2, 'ville_bache')                                     # affiche déchirée
    m.tube([(0.36, -0.2, 0.3), (0.38, -0.2, 9.7)], 0.05, 'ville_metal_rouille', 5)             # descente d'eau

if __name__ == '__main__':
    t0 = time.time()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    passerelle(); tube(); pont(); fortune('a'); fortune('b'); escalier(); pilier()
    objs = []; proches = []; meta = {}
    for m, proche in PIECES:
        o = m.build(); objs.append(o); meta[o.name] = m.tris()
        if proche: proches.append(o)
    for i, o in enumerate(objs): o.location = ((i % 6) * 30, (i // 6) * 30, 0)   # espacées pour la cuisson
    VC.cuire_sommets(proches, portee=2.5, recoin=0.5)
    for o in objs: o.location = (0, 0, 0)
    os.makedirs(OUTDIR, exist_ok=True)
    VC.exporter(objs, OUT)
    pieces = {
        'passerelle': dict(seg='passerelle_seg', long=4.0, larg=3.0, ep=0.62, bout='passerelle_bout'),
        'tube': dict(seg='tube_seg', long=4.0, larg=3.6, ep=0.7, bout='tube_bout'),
        'pont': dict(seg='pont_seg', long=4.0, larg=4.5, ep=0.95, bout='pont_bout'),
        'fortune': dict(seg=['fortune_seg_a', 'fortune_seg_b'], long=2.0, larg=1.6, ep=0.22),
        'escalier': dict(volee='escalier_volee', run=RUN, rise=RISE, larg=1.4),
        'pilier': dict(nom='pilier', haut=10.0),
        'triangles': meta, 'octets': os.path.getsize(OUT), 'secondes': round(time.time() - t0, 1),
        'repere': '+X le long de la portée, +Y haut (glTF), origine au milieu du segment au niveau du tablier ; volée : nez de la première marche ; bout : point d\'accroche, vers +X',
    }
    with open(os.path.join(OUTDIR, 'pieces.json'), 'w', encoding='utf-8') as f: json.dump(pieces, f, ensure_ascii=False, indent=1)
    log(f'passerelles : {len(objs)} pièces, {sum(meta.values())} triangles, {os.path.getsize(OUT) / 1e6:.2f} Mo, {time.time() - t0:.0f} s')
