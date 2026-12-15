# ============================================================================
#  VILLE — rajouts communs à tous les styles (docs/ville-cyberpunk.md § 4) et enseignes
#
#  blender -b --factory-startup -P blender/ville_rajouts.py -- <dossier du projet>
#
#  Sortie : modeles/ville/batiments/rajouts.glb (Draco), modeles/ville/materiaux/affiches_c.webp (réclames, rendues
#  ici avec Cycles sur le processeur) et l'entrée « rajouts » de modeles/ville/catalogue.json.
#  Repère d'un rajout : origine au point d'accroche, face avant vers −Y Blender (+Z glTF : la normale de la prise),
#  haut +Z. ville/kit.js pose chaque rajout sur une prise du même type dont il tient dans les dimensions (l, h, r).
#    clim · cage · tuyau (1 m, étiré à la hauteur d'étage) · linge · auvent · cables · toit (citernes, antennes,
#    paraboles, groupes froids, cabanons) · enseigne_h (bandeaux de boutique) · enseigne_v (enseignes drapeau) ·
#    enseigne_g (grandes réclames et lettres géantes)
#  Textes : tous inventés (français, sigles, et une écriture inventée faite de traits).
# ============================================================================
import bpy, math, os, sys, json, random, time
import numpy as np
from mathutils import Vector, Matrix
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ville_commun as VC
from ville_commun import Maillage, Facade, V3, UP, log, mat
import atelier as ATL

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ROOT = argv[0] if argv else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'modeles', 'ville', 'batiments', 'rajouts.glb')
CAT = os.path.join(ROOT, 'modeles', 'ville', 'catalogue.json')
MATDIR = os.path.join(ROOT, 'modeles', 'ville', 'materiaux')
R = random.Random(4242)
NEONS = ['rose', 'cyan', 'ambre', 'vert', 'violet', 'rouge', 'blanc', 'bleu', 'jaune']
MOTS_H = ['NOUILLES', 'SOUDURE', 'PIÈCES', 'RÉPARATIONS', 'PHARMACIE', 'BAINS', 'DORTOIR', 'KARAOKÉ', 'CLINIQUE',
          'IMPLANTS', 'PRÊTEUR', 'ÉPICERIE', 'LAVERIE', 'TATOUAGE', 'BOUILLON', 'OPTIQUE', 'CÂBLES', 'OCCASION',
          'MÉCANO', 'GRILLADES', 'DENTISTE', 'CHANGE', 'THÉ NOIR', 'SX-41', 'K7 BAR', 'NÉO-RIZ', 'ORBITE', 'JEUX']
MOTS_V = ['HÔTEL', 'BAR', 'BAINS', 'JEUX', 'THÉ', 'CAFÉ', 'NUIT', 'SOINS']

RAJ = []    # (Maillage, méta)
def ajout(m, typ, **meta): RAJ.append((m, dict(type=typ, **meta)))

def mrot(ang):   # rotation autour de Z
    return Matrix.Rotation(ang, 4, 'Z')

# ---------------------------------------------------------------- climatiseurs
def clim(var):
    m = Maillage(f'raj_clim_{var}')
    if var == 'a':      # unité murale sur équerres, ventilateur grillagé
        w, h, d = 0.82, 0.56, 0.3
        m.box(-w / 2, -0.12 - d, 0.0, w / 2, -0.12, h, 'ville_plastique')
        F = Facade((-w / 2, -0.12 - d, 0), (1, 0, 0), (0, -1, 0), w)
        VC.mur_perce(m, F, 0, w, 0, h, [], 'ville_plastique', pas=1, pasz=1)
        m.cyl((0.12, -0.12 - d - 0.005, h / 2), 0.22, 0.01, 'ville_metal_sombre', n=10, axis='y', caps=False)
        m.face([V3((0.12 + math.cos(a) * 0.21, -0.12 - d - 0.012, h / 2 + math.sin(a) * 0.21)) for a in [i * math.pi / 5 for i in range(10)]], 'ville_grillage')
        for x in (-w / 2 + 0.08, w / 2 - 0.08):
            m.box(x - 0.02, -0.5, -0.05, x + 0.02, 0, -0.0, 'ville_metal_rouille')
            m.box(x - 0.02, -0.04, -0.4, x + 0.02, 0, 0.0, 'ville_metal_rouille')
        m.tube([(-w / 2 + 0.1, -0.2, 0.05), (-w / 2 + 0.1, -0.2, -0.6)], 0.012, 'ville_caoutchouc', n=4)
        m.tube([(w / 2 - 0.15, -0.13, h * 0.7), (w / 2 + 0.2, -0.05, h * 0.7), (w / 2 + 0.2, -0.05, -1.2)], 0.02, 'ville_caoutchouc', n=4)
        ajout(m, 'clim', l=1.0)
    elif var == 'b':    # deux unités empilées sur un bâti
        for k in range(2):
            z = k * 0.62
            m.box(-0.42, -0.42, z, 0.42, -0.1, z + 0.55, 'ville_plastique')
            m.face([V3((0.1 + math.cos(a) * 0.2, -0.425, z + 0.27 + math.sin(a) * 0.2)) for a in [i * math.pi / 4 for i in range(8)]], 'ville_grillage')
        for x in (-0.44, 0.44):
            m.box(x - 0.02, -0.46, -0.05, x + 0.02, 0, 1.25, 'ville_metal_rouille', skip=('bas',))
        m.tube([(0.3, -0.1, 0.3), (0.3, -0.02, 0.3), (0.3, -0.02, -1.5)], 0.02, 'ville_caoutchouc', n=4)
        ajout(m, 'clim', l=1.0)
    else:               # climatiseur de fenêtre avec auvent de tôle
        m.box(-0.36, -0.45, 0, 0.36, 0.05, 0.42, 'ville_plastique')
        VC.bande(m, [V3((-0.34, -0.452, 0.05)), V3((0.34, -0.452, 0.05)), V3((0.34, -0.452, 0.37)), V3((-0.34, -0.452, 0.37))], 0, longueur=0.68)
        m.quad(V3((-0.45, 0.02, 0.62)), V3((0.45, 0.02, 0.62)), V3((0.45, -0.6, 0.48)), V3((-0.45, -0.6, 0.48)), 'ville_tole_rouillee')
        m.quad(V3((-0.45, -0.6, 0.48)), V3((0.45, -0.6, 0.48)), V3((0.45, 0.02, 0.62)), V3((-0.45, 0.02, 0.62)), 'ville_tole_rouillee')
        ajout(m, 'clim', l=1.0)

# ---------------------------------------------------------------- cages de balcon
def cage(l, h=1.7, d=0.8, var=0):
    m = Maillage(f'raj_cage_{int(l * 10)}_{var}')
    w = l / 2
    m.quad(V3((-w, 0, 0)), V3((w, 0, 0)), V3((w, -d, 0)), V3((-w, -d, 0)), 'ville_caillebotis', [(-w, 0), (w, 0), (w, -d), (-w, -d)])
    m.quad(V3((-w, -d, -0.01)), V3((w, -d, -0.01)), V3((w, 0, -0.01)), V3((-w, 0, -0.01)), 'ville_caillebotis', [(-w, -d), (w, -d), (w, 0), (-w, 0)])
    F = Facade((-w, -d, 0), (1, 0, 0), (0, -1, 0), l)
    VC.grille_plane(m, F, 0, l, 0, h, 0, 'ville_grillage')
    for x, s in ((-w, -1), (w, 1)):
        pts = [V3((x, 0, 0)), V3((x, -d, 0)), V3((x, -d, h)), V3((x, 0, h))]
        m.face(pts if s > 0 else list(reversed(pts)), 'ville_grillage', [(0, 0), (d, 0), (d, h), (0, h)])
    m.quad(V3((-w, 0, h)), V3((-w, -d, h)), V3((w, -d, h)), V3((w, 0, h)), 'ville_grillage', [(0, 0), (d, 0), (d, l), (0, l)])
    for (x, y) in ((-w, -d), (w, -d), (-w, 0), (w, 0)):
        m.box(x - 0.025, y - 0.025, -0.08, x + 0.025, y + 0.025, h, 'ville_metal_rouille')
    m.box(-w, -d - 0.03, -0.12, w, -d + 0.03, -0.0, 'ville_metal_rouille')
    r = random.Random(var * 7 + int(l * 10))
    for _ in range(r.randint(1, 3)):   # bric-à-brac : caisses, bidons, plantes
        x = r.uniform(-w + 0.3, w - 0.4); s = r.uniform(0.25, 0.45)
        if r.random() < 0.5: m.box(x, -d + 0.1, 0, x + s, -d + 0.1 + s * 0.8, s, r.choice(['ville_bois', 'ville_plastique', 'ville_metal_peint']))
        else: m.cyl((x + 0.15, -d / 2, 0), 0.15, s * 1.6, r.choice(['ville_metal_peint', 'ville_plastique']), n=6)
    if var == 1:   # bâche tendue sur le dessus
        m.quad(V3((-w - 0.05, 0.02, h + 0.15)), V3((w + 0.05, 0.02, h + 0.15)), V3((w + 0.05, -d - 0.15, h - 0.05)), V3((-w - 0.05, -d - 0.15, h - 0.05)), 'ville_bache')
        m.quad(V3((-w - 0.05, -d - 0.15, h - 0.05)), V3((w + 0.05, -d - 0.15, h - 0.05)), V3((w + 0.05, 0.02, h + 0.15)), V3((-w - 0.05, 0.02, h + 0.15)), 'ville_bache')
    ajout(m, 'cage', l=l, h=h, teintes=['#c8c0b0', '#3a5a8a', '#8a3a2a', '#4a6a3a', '#b8a040'])

# ---------------------------------------------------------------- tuyaux et échelles (segment de 1 m, étiré)
def tuyau(var):
    m = Maillage(f'raj_tuyau_{var}')
    if var == 'a':
        m.tube([(0, -0.18, 0), (0, -0.18, 1.0)], 0.11, 'ville_metal_peint', n=8)
        m.box(-0.14, -0.3, 0.45, 0.14, 0, 0.52, 'ville_metal_rouille')
    elif var == 'b':
        m.tube([(-0.12, -0.12, 0), (-0.12, -0.12, 1.0)], 0.06, 'ville_metal_rouille', n=6)
        m.tube([(0.1, -0.15, 0), (0.1, -0.15, 1.0)], 0.085, 'ville_metal_peint', n=6)
        m.tube([(0.3, -0.06, 0), (0.3, -0.06, 1.0)], 0.035, 'ville_caoutchouc', n=4)
        m.tube([(0.36, -0.06, 0), (0.36, -0.06, 1.0)], 0.025, 'ville_caoutchouc', n=4)
        m.box(-0.2, -0.26, 0.6, 0.42, 0, 0.66, 'ville_metal_rouille')
    else:   # échelle à crinoline
        for x in (-0.22, 0.22): m.box(x - 0.02, -0.24, 0, x + 0.02, -0.2, 1.0, 'ville_metal_sombre', skip=('bas', 'haut'))
        for z in (0.15, 0.45, 0.75): m.box(-0.22, -0.23, z, 0.22, -0.21, z + 0.025, 'ville_metal_sombre')
        for a in range(5):
            ang = math.pi * (a / 4)
            x, y = math.cos(ang) * 0.35, -0.22 - math.sin(ang) * 0.35
            m.box(x - 0.015, y - 0.015, 0, x + 0.015, y + 0.015, 1.0, 'ville_metal_sombre', skip=('bas', 'haut'))
    ajout(m, 'tuyau', h=1.0)

# ---------------------------------------------------------------- linge, auvents, câbles
def linge(l, var):
    m = Maillage(f'raj_linge_{int(l * 10)}_{var}')
    r = random.Random(var * 31 + int(l * 10))
    w = l / 2
    for x in (-w, w): m.box(x - 0.015, -0.9, -0.03, x + 0.015, 0, 0.0, 'ville_metal_rouille')
    for k, y in enumerate((-0.35, -0.75)):
        x = -w + 0.1
        while x < w - 0.3:
            cw = r.uniform(0.25, 0.6); ch = r.uniform(0.35, 0.8)
            if x + cw > w - 0.05: break
            m.quad(V3((x, y, -ch)), V3((x + cw, y, -ch)), V3((x + cw, y, 0)), V3((x, y, 0)), 'ville_bache')
            m.quad(V3((x + cw, y, -ch)), V3((x, y, -ch)), V3((x, y, 0)), V3((x + cw, y, 0)), 'ville_bache')
            x += cw + r.uniform(0.05, 0.3)
    ajout(m, 'linge', l=l, teintes=['#d84a4a', '#4a7ad8', '#e8e0d0', '#d8b040', '#5aa060', '#a050c0', '#303030'])

def auvent(l, var):
    m = Maillage(f'raj_auvent_{int(l * 10)}_{var}')
    w = l / 2; d = 1.2 if var == 0 else 1.6; drop = 0.55
    a, b, c, e = V3((-w, 0, 0)), V3((w, 0, 0)), V3((w, -d, -drop)), V3((-w, -d, -drop))
    m.quad(a, b, c, e, 'ville_bache', [(0, 0), (l, 0), (l, d), (0, d)]); m.quad(e, c, b, a, 'ville_bache', [(0, d), (l, d), (l, 0), (0, 0)])
    if var == 0:   # lambrequin
        f0, f1 = V3((-w, -d, -drop - 0.3)), V3((w, -d, -drop - 0.3))
        m.quad(f0, f1, c, e, 'ville_bache'); m.quad(e, c, f1, f0, 'ville_bache')
    for x in (-w + 0.05, w - 0.05):
        m.tube([(x, 0, -0.6), (x, -d * 0.95, -drop + 0.02)], 0.02, 'ville_metal_sombre', n=4)
    ajout(m, 'auvent', l=l, teintes=['#c83a3a', '#2a5a8a', '#3a7a4a', '#d8a838', '#e8e4d8', '#7a3a8a', '#e06a2a'])

def cables(var):
    """Faisceau de câbles qui pend le long de la façade sur 8 m (accroché au bandeau des boutiques)."""
    m = Maillage(f'raj_cables_{var}')
    r = random.Random(var + 99)
    for k in range(r.randint(3, 6)):
        y = -0.15 - k * 0.06; z0 = r.uniform(-0.1, 0.3); sag = r.uniform(0.4, 1.2); rr = r.uniform(0.01, 0.025)
        pts = [V3((-4 + 8 * t / 8, y, z0 - sag * 4 * (t / 8) * (1 - t / 8))) for t in range(9)]
        m.tube(pts, rr, 'ville_caoutchouc', n=4)
    for x in (-4, 4): m.box(x - 0.04, -0.4, -0.05, x + 0.04, 0, 0.05, 'ville_metal_rouille')
    ajout(m, 'cables', l=8.0)

# ---------------------------------------------------------------- équipements de toit (prise « toit », r = rayon libre)
def toit_citerne(var):
    m = Maillage(f'raj_toit_citerne_{var}')
    hpied = 1.4 if var == 0 else 0.6
    for (x, y) in ((-0.6, -0.6), (0.6, -0.6), (-0.6, 0.6), (0.6, 0.6)):
        m.box(x - 0.05, y - 0.05, 0, x + 0.05, y + 0.05, hpied, 'ville_metal_rouille', skip=('bas',))
    m.box(-0.75, -0.75, hpied - 0.1, 0.75, 0.75, hpied, 'ville_metal_rouille')
    if var == 0: m.cyl((0, 0, hpied), 0.72, 1.5, 'ville_metal_peint', n=12, r2=0.72)
    else: m.cyl((0, 0, hpied), 0.7, 1.9, 'ville_plastique', n=12)
    m.cyl((0, 0, hpied + (1.5 if var == 0 else 1.9)), 0.72 if var == 0 else 0.7, 0.25, 'ville_metal_sombre', n=12, r2=0.15)
    m.tube([(0.6, 0, hpied + 0.2), (0.9, 0, hpied + 0.2), (0.9, 0, 0.05), (1.4, 0, 0.05)], 0.05, 'ville_metal_peint', n=5)
    ajout(m, 'toit', r=1.5, loin=True)

def toit_antenne(var):
    m = Maillage(f'raj_toit_antenne_{var}')
    r = random.Random(var + 7)
    h = r.uniform(4, 8)
    m.cyl((0, 0, 0), 0.06, h, 'ville_metal_sombre', n=5, r2=0.03)
    m.box(-0.3, -0.3, 0, 0.3, 0.3, 0.15, 'ville_beton_sale')
    for k in range(r.randint(2, 5)):
        z = h * r.uniform(0.4, 0.95); L = r.uniform(0.6, 1.6); a = r.uniform(0, math.pi)
        dx, dy = math.cos(a) * L / 2, math.sin(a) * L / 2
        m.tube([(-dx, -dy, z), (dx, dy, z)], 0.015, 'ville_metal_sombre', n=3)
    for a in (0, 2.1, 4.2):   # haubans
        m.tube([(0, 0, h * 0.7), (math.cos(a) * 1.3, math.sin(a) * 1.3, 0.05)], 0.008, 'ville_caoutchouc', n=3)
    VC_neon = 'ville_neon_rouge'
    m.box(-0.06, -0.06, h, 0.06, 0.06, h + 0.12, VC_neon)
    ajout(m, 'toit', r=1.5, loin=False)

def toit_parabole(var):
    m = Maillage(f'raj_toit_parabole_{var}')
    rr = 0.6 if var == 0 else 0.9
    m.box(-0.25, -0.25, 0, 0.25, 0.25, 0.1, 'ville_beton_sale')
    m.cyl((0, 0, 0.1), 0.05, 1.0, 'ville_metal_sombre', n=5)
    # coupe parabolique (anneaux) orientée vers −Y et le haut
    T = Matrix.Translation((0, 0, 1.2)) @ Matrix.Rotation(math.radians(-55), 4, 'X')
    sub = Maillage('tmp'); n = 10
    rings = [(0.0, 0.0), (rr * 0.5, 0.06), (rr, 0.24)]
    for (r0, z0), (r1, z1) in zip(rings[:-1], rings[1:]):
        for i in range(n):
            a0, a1 = 2 * math.pi * i / n, 2 * math.pi * (i + 1) / n
            p = lambda a, r_, z: V3((math.cos(a) * r_, math.sin(a) * r_, z))
            sub.quad(p(a0, r0, z0), p(a1, r0, z0), p(a1, r1, z1), p(a0, r1, z1), 'ville_plastique')
            sub.quad(p(a0, r1, z1), p(a1, r1, z1), p(a1, r0, z0), p(a0, r0, z0), 'ville_plastique')
    sub.tube([(0, 0, 0.02), (0, 0, rr * 0.8)], 0.02, 'ville_metal_sombre', n=4)
    m.extend(sub, T)
    ajout(m, 'toit', r=1.2, loin=False)

def toit_groupe_froid(var):
    m = Maillage(f'raj_toit_froid_{var}')
    L = 2.4 if var == 0 else 1.6
    m.box(-L / 2, -0.6, 0.15, L / 2, 0.6, 1.25, 'ville_metal_peint')
    for x in ((-L / 4, L / 4) if var == 0 else (0,)):
        m.cyl((x, 0, 1.25), 0.42, 0.18, 'ville_metal_sombre', n=10, caps=False)
        m.face([V3((x + math.cos(a) * 0.41, math.sin(a) * 0.41, 1.4)) for a in [i * math.pi / 5 for i in range(10)]], 'ville_grillage')
    for x in (-L / 2 + 0.1, L / 2 - 0.1): m.box(x - 0.05, -0.6, 0, x + 0.05, 0.6, 0.15, 'ville_metal_rouille')
    VC.bande(m, [V3((-L / 2 + 0.1, -0.602, 0.3)), V3((L / 2 - 0.1, -0.602, 0.3)), V3((L / 2 - 0.1, -0.602, 1.1)), V3((-L / 2 + 0.1, -0.602, 1.1))], 0, longueur=L - 0.2)
    m.tube([(L / 2, 0.3, 0.8), (L / 2 + 0.6, 0.3, 0.8), (L / 2 + 0.6, 0.3, 0.1)], 0.08, 'ville_metal_rouille', n=6)
    ajout(m, 'toit', r=1.5, loin=True)

def toit_cabanon(var):
    m = Maillage(f'raj_toit_cabanon_{var}')
    r = random.Random(var * 3 + 1)
    mt = r.choice(['ville_tole_rouillee', 'ville_tole_ondulee', 'ville_bois'])
    m.box(-1.0, -0.7, 0, 1.0, 0.7, 2.0, mt, skip=('bas', 'haut', '-y'))
    F = Facade((-1.0, -0.7, 0), (1, 0, 0), (0, -1, 0), 2.0)
    VC.mur_perce(m, F, 0, 2.0, 0, 2.0, [(0.3, 1.1, 0, 1.9, 0.04)], mt, pas=4, pasz=4)
    m.quad(F.p(0.3, 0, -0.04), F.p(1.1, 0, -0.04), F.p(1.1, 1.9, -0.04), F.p(0.3, 1.9, -0.04), 'ville_metal_peint')
    m.quad(V3((-1.2, -0.9, 2.25)), V3((1.2, -0.9, 2.25)), V3((1.2, 0.9, 1.95)), V3((-1.2, 0.9, 1.95)), 'ville_tole_ondulee')
    m.quad(V3((-1.2, 0.9, 1.95)), V3((1.2, 0.9, 1.95)), V3((1.2, -0.9, 2.25)), V3((-1.2, -0.9, 2.25)), 'ville_tole_rouillee')
    m.face([V3((-1, -0.7, 2.0)), V3((-1, 0.7, 2.0)), V3((-1, -0.7, 2.25))], mt); m.face([V3((1, 0.7, 2.0)), V3((1, -0.7, 2.0)), V3((1, -0.7, 2.25))], mt)
    ajout(m, 'toit', r=1.5, loin=True)

# ---------------------------------------------------------------- texte en relief et écriture inventée
def texte(m, s, M, taille, ext, matl, larg_max=None, haut_max=None):
    """Lettres en relief (police intégrée de Blender), centrées, posées dans le plan transformé par M
    (repère local : x = sens de lecture, y = haut, z = vers le lecteur). Renvoie (largeur, hauteur)."""
    cu = bpy.data.curves.new('txt', 'FONT'); cu.body = s; cu.size = taille; cu.extrude = ext; cu.resolution_u = 2
    cu.align_x = 'CENTER'; cu.align_y = 'CENTER'
    o = bpy.data.objects.new('txt', cu); bpy.context.scene.collection.objects.link(o)
    dg = bpy.context.evaluated_depsgraph_get(); me = o.evaluated_get(dg).to_mesh()
    vs = [v.co.copy() for v in me.vertices]
    if not vs: return (0, 0)
    xs = [v.x for v in vs]; ys = [v.y for v in vs]
    w, h = max(xs) - min(xs), max(ys) - min(ys); cx, cy = (max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2
    k = 1.0
    if larg_max and w > larg_max: k = larg_max / w
    if haut_max and h * k > haut_max: k = haut_max / h
    S = M @ Matrix.Diagonal((k, k, 1, 1)) @ Matrix.Translation((-cx, -cy, ext))
    for p in me.polygons:
        pts = [S @ vs[i] for i in p.vertices]
        m.face(pts, matl, [(q.x, q.z) for q in pts])
    o.evaluated_get(dg).to_mesh_clear(); bpy.data.objects.remove(o); bpy.data.curves.remove(cu)
    return (w * k, h * k)

SEGS = [((0, 0), (1, 0)), ((0, 1), (1, 1)), ((0, 2), (1, 2)), ((0, 0), (0, 1)), ((0, 1), (0, 2)), ((1, 0), (1, 1)), ((1, 1), (1, 2)),
        ((0, 0), (1, 1)), ((1, 0), (0, 1)), ((0, 1), (1, 2)), ((0.5, 0), (0.5, 2)), ((0, 2), (1, 0))]
def glyphe(m, M, taille, r, matl, e=0.05):
    """Un caractère d'une écriture inventée : 3 à 5 traits pris sur une grille 2×3."""
    segs = r.sample(SEGS, r.randint(3, 5))
    for (a, b) in segs:
        pa = M @ V3(((a[0] - 0.5) * taille * 0.6, (a[1] - 1) * taille * 0.5, e)); pb = M @ V3(((b[0] - 0.5) * taille * 0.6, (b[1] - 1) * taille * 0.5, e))
        m.tube([pa, pb], taille * 0.045, matl, n=4)

FACE_AV = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))   # repère du texte → plan XZ, lecteur côté −Y
def face_x(sgn):   # repère du texte → plan YZ, lecteur côté sgn·X
    return Matrix(((0, 0, sgn, 0), (sgn, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1)))

# ---------------------------------------------------------------- enseignes de boutique (bandeau)
def enseigne_h(k, mot, l, h):
    m = Maillage(f'raj_ens_h_{k}')
    r = random.Random(k * 17 + 3)
    n1, n2 = 'ville_neon_' + r.choice(NEONS), 'ville_neon_' + r.choice(NEONS)
    caisson = r.random() < 0.4
    d0 = 0.12
    m.box(-l / 2, -d0 - 0.14, -h / 2, l / 2, -d0, h / 2, 'ville_metal_sombre' if not caisson else 'ville_plastique')
    for x in (-l / 2 + 0.2, l / 2 - 0.2): m.box(x - 0.03, -d0, -0.05, x + 0.03, 0, 0.05, 'ville_metal_rouille')
    yF = -d0 - 0.14
    if caisson:   # caisson lumineux : face éclairée, lettres sombres
        m.quad(V3((-l / 2 + 0.05, yF - 0.005, -h / 2 + 0.05)), V3((l / 2 - 0.05, yF - 0.005, -h / 2 + 0.05)), V3((l / 2 - 0.05, yF - 0.005, h / 2 - 0.05)), V3((-l / 2 + 0.05, yF - 0.005, h / 2 - 0.05)), 'ville_neon_panneau')
        texte(m, mot, Matrix.Translation((0, yF - 0.01, 0)) @ FACE_AV, 1.0, 0.012, r.choice(['ville_metal_sombre', 'ville_neon_rouge', 'ville_neon_bleu']), larg_max=l * 0.86, haut_max=h * 0.62)
    else:         # lettres lumineuses sur fond sombre, liseré de néon
        texte(m, mot, Matrix.Translation((0, yF - 0.005, 0)) @ FACE_AV, 1.0, 0.025, n1, larg_max=l * 0.86, haut_max=h * 0.62)
        for (a, b) in (((-l / 2, -h / 2), (l / 2, -h / 2)), ((-l / 2, h / 2), (l / 2, h / 2))):
            m.box(a[0], yF - 0.04, a[1] - 0.02, b[0], yF, a[1] + 0.02, n2)
    ajout(m, 'enseigne_h', l=l, h=h)

# ---------------------------------------------------------------- enseignes drapeau (perpendiculaires à la façade)
def enseigne_v(k, mot, hz, inventee):
    m = Maillage(f'raj_ens_v_{k}')
    r = random.Random(k * 23 + 5)
    n1, n2 = 'ville_neon_' + r.choice(NEONS), 'ville_neon_' + r.choice(NEONS)
    wy, ex = 0.75, 0.16     # largeur (en saillie), épaisseur
    y0, y1 = -0.35, -0.35 - wy
    m.box(-ex / 2, y1, -hz, ex / 2, y0, 0, 'ville_metal_sombre')
    for z in (-0.3, -hz + 0.3): m.box(-0.03, y0, z - 0.03, 0.03, 0, z + 0.03, 'ville_metal_rouille')
    lettres = list(mot) if not inventee else [None] * max(3, int(hz / 0.8))
    pas = hz / (len(lettres) + 0.3)
    for sgn in (-1, 1):
        for i, c in enumerate(lettres):
            zc = -pas * (i + 0.65)
            M = Matrix.Translation((sgn * ex / 2, (y0 + y1) / 2, zc)) @ face_x(sgn)
            if c is None: glyphe(m, M, min(pas * 0.8, wy * 0.9), r, n1)
            elif c.strip(): texte(m, c, M, 1.0, 0.02, n1, larg_max=wy * 0.72, haut_max=pas * 0.78)
        # liseré
        for z in (0, -hz): m.box(sgn * ex / 2 - 0.02, y1, z - 0.02, sgn * ex / 2 + 0.02, y0, z + 0.02, n2)
        m.box(sgn * ex / 2 - 0.02, y1 - 0.02, -hz, sgn * ex / 2 + 0.02, y1 + 0.02, 0, n2)
    ajout(m, 'enseigne_v', h=hz)

# ---------------------------------------------------------------- réclames : atlas rendu (Cycles, processeur) et panneaux
AFF = [('NÉO-RIZ', 'nourrit le tore', 0xff4a8a, 0x1a0a30), ('SOMMEIL GARANTI', 'capsules 8 h', 0x40e0ff, 0x081830),
       ('TORE-FM 98,4', 'la voix de l\'anneau', 0xffc040, 0x301008), ('IMPLANTS ORBITE', 'voir plus loin', 0x80ff90, 0x08201a),
       ('CRÉDIT ÉCLAIR', 'sans questions', 0xff6030, 0x200808), ('KAÏ-7', 'boisson de veille', 0xb070ff, 0x100828),
       ('VOYAGES MARS', 'départ chaque cycle', 0xff8050, 0x101830), ('ZÉRO-G', 'salle de jeux', 0x50ffe0, 0x201028)]
def atlas_affiches():
    """8 réclames 2:1 (atlas 4×2, 2048×512) : fond dégradé, formes, slogan inventé, rendues en émission seule."""
    sc = bpy.data.scenes.new('affiches'); win = bpy.context.window
    sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 16; sc.cycles.use_denoising = False
    sc.cycles.max_bounces = 0
    sc.render.resolution_x, sc.render.resolution_y = 2048, 512
    sc.view_settings.view_transform = 'Standard'; sc.render.film_transparent = False
    sc.world = bpy.data.worlds.new('noir'); sc.world.use_nodes = True; sc.world.node_tree.nodes['Background'].inputs['Color'].default_value = (0, 0, 0, 1)
    def emi(name, col, k=1.0):
        mm = bpy.data.materials.new(name); mm.use_nodes = True; nt = mm.node_tree; nt.nodes.clear()
        e = nt.nodes.new('ShaderNodeEmission'); e.inputs['Color'].default_value = col; e.inputs['Strength'].default_value = k
        o = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(e.outputs[0], o.inputs[0]); return mm
    def plan(x0, y0, x1, y1, z, mm):
        me = bpy.data.meshes.new('p'); me.from_pydata([(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)], [], [(0, 1, 2, 3)]); me.materials.append(mm)
        o = bpy.data.objects.new('p', me); sc.collection.objects.link(o); return o
    r = random.Random(808)
    for i, (t1, t2, c1, c2) in enumerate(AFF):
        cx, cy = (i % 4) * 2 + 1, 1 - (i // 4) * 1 + 0.5 - 0.5 + 0.5   # cellule de 2 × 1
        x0, y0 = (i % 4) * 2, (1 - i // 4) * 1
        A, B = lin(c1), lin(c2)
        for k in range(6):   # dégradé en bandes
            t = k / 5; col = tuple(B[j] * (1 - t * 0.6) + A[j] * t * 0.35 for j in range(3)) + (1,)
            plan(x0, y0 + k / 6, x0 + 2, y0 + (k + 1) / 6, 0, emi(f'f{i}{k}', col))
        for k in range(r.randint(2, 4)):   # formes : disques et barres
            if r.random() < 0.5:
                bpy.ops.mesh.primitive_circle_add(vertices=24, radius=r.uniform(0.1, 0.35), fill_type='NGON', location=(x0 + r.uniform(0.2, 1.8), y0 + r.uniform(0.2, 0.8), 0.01))
                o = bpy.context.active_object
                if o.users_collection and o.users_collection[0] != sc.collection: pass
            else:
                o = plan(x0 + r.uniform(0, 1.2), y0 + r.uniform(0.1, 0.7), 0, 0, 0.01, emi(f's{i}{k}', A)); o.data.vertices[1].co.x = o.data.vertices[0].co.x + r.uniform(0.4, 0.9); o.data.vertices[2].co.x = o.data.vertices[1].co.x
                o.data.vertices[2].co.y = o.data.vertices[3].co.y = o.data.vertices[0].co.y + r.uniform(0.03, 0.08); o.data.vertices[3].co.x = o.data.vertices[0].co.x
                continue
            o.data.materials.append(emi(f'c{i}{k}', tuple(min(1, a * 0.6) for a in A[:3]) + (1,)))
            if o.name not in sc.collection.objects:
                for c in list(o.users_collection): c.objects.unlink(o)
                sc.collection.objects.link(o)
        for s, size, yy, col in ((t1, 0.26, 0.55, A), (t2, 0.1, 0.25, (0.9, 0.9, 0.9, 1))):
            cu = bpy.data.curves.new('t', 'FONT'); cu.body = s; cu.size = size; cu.align_x = 'CENTER'; cu.align_y = 'CENTER'
            o = bpy.data.objects.new('t', cu); sc.collection.objects.link(o); o.location = (x0 + 1, y0 + yy, 0.02)
            o.data.materials.append(emi(f't{i}{s}', tuple(col[:3]) + (1,), 2.2 if size > 0.2 else 1.0))
            cu.size = min(size, 1.8 / max(1, len(s) * 0.62))
    cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'; cam.ortho_scale = 8
    co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); co.location = (4, 1, 5); sc.camera = co
    path = os.path.join(VC_TMP, 'affiches.png'); sc.render.filepath = path
    t = time.time()
    with bpy.context.temp_override(scene=sc): bpy.ops.render.render(write_still=True, scene=sc.name)
    log(f'atlas des réclames rendu : {time.time() - t:.0f} s')
    im = bpy.data.images.load(path); im.colorspace_settings.name = 'Non-Color'
    a = np.empty(im.size[0] * im.size[1] * 4, np.float32); im.pixels.foreach_get(a); bpy.data.images.remove(im)
    a = a.reshape(512, 2048, 4); a[..., 3] = 1.0
    out = bpy.data.images.new("affiches_c", 2048, 512, alpha=True); out.colorspace_settings.name = 'Non-Color'
    out.pixels.foreach_set(a.ravel()); p = os.path.join(MATDIR, 'affiches_c.webp'); out.filepath_raw = p; out.file_format = 'WEBP'
    try: out.save(filepath=p, quality=88)
    except TypeError: out.save()
    log('écrit', p, f'{os.path.getsize(p) / 1024:.0f} Ko')

def lin(h):
    c = [((h >> s) & 255) / 255 for s in (16, 8, 0)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (1.0,)

def reclame(k, cell, l, h):
    """Grand panneau de réclame (cellule `cell` de l'atlas), cadre et passerelle d'entretien."""
    m = Maillage(f'raj_ens_g_{k}')
    d0 = 0.3; yF = -d0 - 0.25
    m.box(-l / 2 - 0.15, yF, -0.15, l / 2 + 0.15, -d0, h + 0.15, 'ville_metal_sombre')
    cx, cy = cell % 4, cell // 4
    u0, u1 = cx / 4 + 0.003, (cx + 1) / 4 - 0.003
    vm = 1 - (cy + 0.5) / 2; hv = min(0.5, (h / l) * 2 * 0.5) / 2 * 0.98   # même rapport, rogné au centre de la cellule
    m.quad(V3((-l / 2, yF - 0.01, 0)), V3((l / 2, yF - 0.01, 0)), V3((l / 2, yF - 0.01, h)), V3((-l / 2, yF - 0.01, h)), 'ville_neon_affiche',
           [(u0, vm - hv), (u1, vm - hv), (u1, vm + hv), (u0, vm + hv)])
    for x in (-l / 2 + 0.5, l / 2 - 0.5, 0):
        m.box(x - 0.06, -d0, h * 0.2, x + 0.06, 0, h * 0.2 + 0.12, 'ville_metal_rouille'); m.box(x - 0.06, -d0, h * 0.8, x + 0.06, 0, h * 0.8 + 0.12, 'ville_metal_rouille')
    m.quad(V3((-l / 2, yF, -0.2)), V3((l / 2, yF, -0.2)), V3((l / 2, yF - 0.7, -0.2)), V3((-l / 2, yF - 0.7, -0.2)), 'ville_caillebotis', [(0, 0), (l, 0), (l, 0.7), (0, 0.7)])
    m.quad(V3((-l / 2, yF - 0.7, -0.21)), V3((l / 2, yF - 0.7, -0.21)), V3((l / 2, yF, -0.21)), V3((-l / 2, yF, -0.21)), 'ville_caillebotis', [(0, 0.7), (l, 0.7), (l, 0), (0, 0)])
    F = Facade((-l / 2, yF - 0.7, -0.2), (1, 0, 0), (0, -1, 0), l)
    m.quad(F.p(0, 0, 0), F.p(l, 0, 0), F.p(l, 1.0, 0), F.p(0, 1.0, 0), 'ville_garde_corps', [(0, 0), (l, 0), (l, 1), (0, 1)])
    for x in (-l / 2 + 0.3, l / 2 - 0.3):   # projecteurs
        m.tube([(x, yF - 0.7, -0.2), (x, yF - 1.0, 0.3)], 0.03, 'ville_metal_sombre', n=4)
        m.box(x - 0.12, yF - 1.1, 0.25, x + 0.12, yF - 0.9, 0.42, 'ville_neon_blanc')
    ajout(m, 'enseigne_g', l=l + 0.3, h=h + 0.3, loin=True)

def lettres_geantes(k, mot, l, h):
    m = Maillage(f'raj_ens_g_txt_{k}')
    r = random.Random(k + 404)
    n1 = 'ville_neon_' + r.choice(NEONS)
    m.box(-l / 2, -0.5, -0.1, l / 2, -0.3, 0.05, 'ville_metal_sombre')
    for x in [-l / 2 + i * l / 4 for i in range(5)]:
        m.box(x - 0.04, -0.5, 0, x + 0.04, -0.42, h * 0.9, 'ville_metal_sombre')
        m.box(x - 0.04, -0.3, 0, x + 0.04, 0, 0.08, 'ville_metal_rouille')
    texte(m, mot, Matrix.Translation((0, -0.55, h / 2)) @ FACE_AV, 1.0, 0.08, n1, larg_max=l * 0.95, haut_max=h * 0.9)
    ajout(m, 'enseigne_g', l=l, h=h, loin=True)

# ================================================================ génération
if __name__ == '__main__':
    t0 = time.time()
    scene, dev = ATL.scene_vide()
    VC_TMP = os.path.join(ROOT, 'blender', '_cuisson'); os.makedirs(VC_TMP, exist_ok=True)
    if os.environ.get('VILLE_AFFICHES', '1') == '1': atlas_affiches()
    for v in 'abc': clim(v)
    for l in (1.9, 2.8): cage(l, var=0); cage(l, var=1)
    for v in 'abc': tuyau(v)
    for l in (1.2, 1.6): linge(l, 0); linge(l, 1)
    for l in (2.4, 3.2): auvent(l, 0); auvent(l, 1)
    for v in range(3): cables(v)
    for v in range(2): toit_citerne(v)
    for v in range(3): toit_antenne(v)
    for v in range(2): toit_parabole(v)
    for v in range(2): toit_groupe_froid(v)
    for v in range(2): toit_cabanon(v)
    mots = MOTS_H[:]; R.shuffle(mots)
    for k, mot in enumerate(mots[:20]):
        l = R.choice([1.6, 2.2, 2.6, 3.0, 3.2]); h = R.choice([0.55, 0.7, 0.8])
        enseigne_h(k, mot, l, h)
    for k, mot in enumerate(MOTS_V):
        enseigne_v(k, mot, R.choice([2.6, 3.4, 4.2, 5.0]), False)
    for k in range(4): enseigne_v(len(MOTS_V) + k, '', R.choice([3.0, 4.0, 5.0]), True)
    for k, (l, h) in enumerate([(7.0, 3.5), (5.0, 2.5), (10.0, 3.6), (6.0, 3.0), (12.0, 3.6), (4.0, 2.0), (8.0, 2.6), (9.0, 3.4)]):
        reclame(k, k, l, h)
    for k, (mot, l, h) in enumerate([('ORBITE', 9.0, 2.2), ('NÉO', 5.0, 2.4), ('HÔTEL', 6.0, 1.6), ('SX-41', 4.0, 1.0), ('BAR', 3.0, 0.9)]):
        lettres_geantes(k, mot, l, h)
    objs = []; meta = []
    for m, me in RAJ:
        o = m.build(); objs.append(o); meta.append(dict(nom=o.name, tris=m.tris(), **me))
    # placement espacé pour la cuisson, puis retour à l'origine
    for i, o in enumerate(objs): o.location = ((i % 10) * 20, (i // 10) * 20, 0)
    tb = VC.cuire_sommets(objs)
    for o in objs: o.location = (0, 0, 0)
    VC.exporter(objs, OUT)
    cat = json.load(open(CAT, encoding='utf-8')) if os.path.exists(CAT) else {'version': 1, 'styles': []}
    cat['rajouts'] = dict(fichier='batiments/rajouts.glb', modeles=meta, octets=os.path.getsize(OUT), secondes=round(time.time() - t0, 1),
                          repere='origine au point d\'accroche, face avant +Z (normale de la prise), haut +Y')
    with open(CAT, 'w', encoding='utf-8') as f: json.dump(cat, f, ensure_ascii=False, indent=1)
    log(f'rajouts : {len(objs)} modèles, {sum(x["tris"] for x in meta)} triangles, {os.path.getsize(OUT) / 1e6:.2f} Mo, {time.time() - t0:.0f} s')
