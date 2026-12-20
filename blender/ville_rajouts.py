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
          'MÉCANO', 'GRILLADES', 'DENTISTE', 'CHANGE', 'THÉ NOIR', 'SX-41', 'K7 BAR', 'NÉO-RIZ', 'ORBITE', 'JEUX',
          # vague 2
          'RAVIOLIS', 'SOUDEUR', 'BATTERIES', 'FRIPES', 'MASSAGES', 'BOUQUINS', 'PUCES', 'MANDATS', 'HERBORISTE', 'FRITURE',
          'PNEUS', 'VEILLEUR', 'TAPIS-77', 'PRÊT SUR GAGES', 'DORTOIR 24H', 'CHARCUTERIE', 'ANTENNES', 'GLACES', 'OCCAZ', 'VR-PARK',
          'BOUILLON 3', 'COIFFEUR', 'MÉMOIRES', 'ÉLECTRO']
MOTS_V = ['HÔTEL', 'BAR', 'BAINS', 'JEUX', 'THÉ', 'CAFÉ', 'NUIT', 'SOINS', 'PARKING', 'CAPSULES', 'RELAIS', 'SOUK', 'P', 'DORMIR']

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
       ('VOYAGES MARS', 'départ chaque cycle', 0xff8050, 0x101830), ('ZÉRO-G', 'salle de jeux', 0x50ffe0, 0x201028),
       # vague 2 : écrans des galeries et des tours
       ('MÉGA-SOUK', 'tout l\'anneau sous un toit', 0xffd040, 0x281008), ('CAPS-8', 'dormez empilés', 0x60c0ff, 0x0a1428),
       ('ŒIL NEUF', 'greffes oculaires', 0xff50c0, 0x180820), ('RIZ BLEU', 'cultivé au secteur 3', 0x50a0ff, 0x081420),
       ('ANNEAU-LOTO', 'tirage à minuit', 0xffe060, 0x201808), ('GRAVITÉ PLUS', 'semelles lestées', 0xa0ff60, 0x102008),
       ('NUIT ÉTERNELLE', 'club ouvert 30 h', 0xc060ff, 0x0c0418), ('CLONE-MOI', 'sauvegarde de souvenirs', 0x40ffd0, 0x081814)]
NA = 4   # rangées de l'atlas (4 cases de 2:1 par rangée)
def atlas_affiches():
    """16 réclames 2:1 (atlas 4×4, 2048×1024) : fond dégradé, formes, slogan inventé, rendues en émission seule."""
    sc = bpy.data.scenes.new('affiches'); win = bpy.context.window
    sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 16; sc.cycles.use_denoising = False
    sc.cycles.max_bounces = 0
    sc.render.resolution_x, sc.render.resolution_y = 2048, 512 * NA // 2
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
        x0, y0 = (i % 4) * 2, (NA - 1 - i // 4) * 1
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
    co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); co.location = (4, NA / 2, 5); sc.camera = co
    path = os.path.join(VC_TMP, 'affiches.png'); sc.render.filepath = path
    t = time.time()
    with bpy.context.temp_override(scene=sc): bpy.ops.render.render(write_still=True, scene=sc.name)
    log(f'atlas des réclames rendu : {time.time() - t:.0f} s')
    im = bpy.data.images.load(path); im.colorspace_settings.name = 'Non-Color'
    a = np.empty(im.size[0] * im.size[1] * 4, np.float32); im.pixels.foreach_get(a); bpy.data.images.remove(im)
    a = a.reshape(512 * NA // 2, 2048, 4); a[..., 3] = 1.0
    out = bpy.data.images.new("affiches_c", 2048, 512 * NA // 2, alpha=True); out.colorspace_settings.name = 'Non-Color'
    out.pixels.foreach_set(a.ravel()); p = os.path.join(MATDIR, 'affiches_c.webp'); out.filepath_raw = p; out.file_format = 'WEBP'
    try: out.save(filepath=p, quality=88)
    except TypeError: out.save()
    log('écrit', p, f'{os.path.getsize(p) / 1024:.0f} Ko')

def lin(h):
    c = [((h >> s) & 255) / 255 for s in (16, 8, 0)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (1.0,)

def uv_case(cell, l, h):
    """UV d'un panneau l×h dans la case `cell` de l'atlas (cases 2:1), même rapport, rogné au centre de la case."""
    cx, cy = cell % 4, cell // 4
    uc, vc = (cx + 0.5) / 4, 1 - (cy + 0.5) / NA
    k = (l / h) / 2   # > 1 : plus large que la case → on rogne en hauteur
    hu, hv = 0.5 / 4 * min(1, k) * 0.985, 0.5 / NA * min(1, 1 / k) * 0.985
    return [(uc - hu, vc - hv), (uc + hu, vc - hv), (uc + hu, vc + hv), (uc - hu, vc + hv)]

def reclame(k, cell, l, h):
    """Grand panneau de réclame (cellule `cell` de l'atlas), cadre et passerelle d'entretien."""
    m = Maillage(f'raj_ens_g_{k}')
    d0 = 0.3; yF = -d0 - 0.25
    m.box(-l / 2 - 0.15, yF, -0.15, l / 2 + 0.15, -d0, h + 0.15, 'ville_metal_sombre')
    m.quad(V3((-l / 2, yF - 0.01, 0)), V3((l / 2, yF - 0.01, 0)), V3((l / 2, yF - 0.01, h)), V3((-l / 2, yF - 0.01, h)), 'ville_neon_affiche', uv_case(cell, l, h))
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

# ================================================================ rajouts de la vague 2
def ecran(k, cell, l, h):
    """Écran géant (prise « ecran » des galeries) : cadre épais, dalle lumineuse (case de l'atlas), caissons d'alimentation
    et passerelle d'entretien. Les deux plus petits portent une bordure de diodes."""
    m = Maillage(f'raj_ecran_{k}')
    r = random.Random(k * 13 + 77)
    d0, ep = 0.25, 0.35; yF = -d0 - ep
    m.box(-l / 2 - 0.25, yF, -0.25, l / 2 + 0.25, -d0, h + 0.25, 'ville_metal_sombre')
    m.quad(V3((-l / 2, yF - 0.01, 0)), V3((l / 2, yF - 0.01, 0)), V3((l / 2, yF - 0.01, h)), V3((-l / 2, yF - 0.01, h)), 'ville_neon_affiche', uv_case(cell, l, h))
    for x in [-l / 2 + 0.6 + i * (l - 1.2) / max(1, int(l // 4)) for i in range(int(l // 4) + 1)]:
        m.box(x - 0.08, -d0, h * 0.25, x + 0.08, 0, h * 0.25 + 0.16, 'ville_metal_rouille'); m.box(x - 0.08, -d0, h * 0.75, x + 0.08, 0, h * 0.75 + 0.16, 'ville_metal_rouille')
    for x in (-l / 2 + 0.4, l / 2 - 1.0):   # caissons d'alimentation au dos
        m.box(x, -d0 + 0.02, -0.9, x + 0.6, -0.02, -0.25, 'ville_metal_peint')
    m.tube([(l / 2 - 0.7, -0.15, -0.9), (l / 2 - 0.7, -0.15, -2.5)], 0.05, 'ville_caoutchouc', n=4)
    if l <= 6:
        nb = r.choice(['ville_neon_cyan', 'ville_neon_rose', 'ville_neon_ambre'])
        for (a, b) in (((-l / 2 - 0.25, -0.25), (l / 2 + 0.25, -0.25)), ((-l / 2 - 0.25, h + 0.25), (l / 2 + 0.25, h + 0.25))):
            m.box(a[0], yF - 0.05, a[1] - 0.04, b[0], yF, a[1] + 0.04, nb)
    else:
        m.quad(V3((-l / 2, yF, -0.35)), V3((l / 2, yF, -0.35)), V3((l / 2, yF - 0.8, -0.35)), V3((-l / 2, yF - 0.8, -0.35)), 'ville_caillebotis', [(0, 0), (l, 0), (l, 0.8), (0, 0.8)])
        m.quad(V3((-l / 2, yF - 0.8, -0.36)), V3((l / 2, yF - 0.8, -0.36)), V3((l / 2, yF, -0.36)), V3((-l / 2, yF, -0.36)), 'ville_caillebotis', [(0, 0.8), (l, 0.8), (l, 0), (0, 0)])
    ajout(m, 'ecran', l=l + 0.5, h=h + 0.5, loin=True)

def relais(var):
    """Antennes de relais (prise « relais » des tours d'antennes) : panneaux sectoriels, faisceau hertzien, boîtier."""
    m = Maillage(f'raj_relais_{var}')
    if var == 0:      # trois panneaux sectoriels sur un mât court
        m.box(-0.05, -0.6, -0.05, 0.05, 0, 0.05, 'ville_metal_sombre')
        m.cyl((0, -0.6, -0.9), 0.05, 2.0, 'ville_metal_sombre', n=5)
        for a in (-0.6, 0.0, 0.6):
            c = V3((math.sin(a) * 0.35, -0.6 - math.cos(a) * 0.35, 0.1))
            sub = Maillage('t'); sub.box(-0.16, -0.06, -0.7, 0.16, 0.06, 0.7, 'ville_plastique')
            m.extend(sub, Matrix.Translation(c) @ Matrix.Rotation(-a, 4, 'Z'))
    elif var == 1:    # faisceau hertzien : tambour fermé tourné vers l'extérieur
        m.box(-0.05, -0.5, -0.05, 0.05, 0, 0.05, 'ville_metal_sombre')
        m.cyl((0, -0.5, -0.6), 0.05, 1.3, 'ville_metal_sombre', n=5)
        m.cyl((0, -0.55, 0.2), 0.42, 0.3, 'ville_plastique', n=12, axis='y', r2=0.45)
        m.cyl((0, -0.85, 0.2), 0.45, 0.02, 'ville_bache', n=12, axis='y')
    elif var == 2:    # deux petits tambours et un boîtier d'alimentation
        m.box(-0.3, -0.35, -0.5, 0.3, 0, 0.3, 'ville_metal_peint')
        VC.bande(m, [V3((-0.28, -0.352, -0.45)), V3((0.28, -0.352, -0.45)), V3((0.28, -0.352, 0.25)), V3((-0.28, -0.352, 0.25))], 5, longueur=0.56)
        for x in (-0.25, 0.25):
            m.cyl((x, -0.4, 0.7), 0.22, 0.2, 'ville_plastique', n=10, axis='y', r2=0.24)
        m.box(-0.45, -0.3, 0.3, 0.45, -0.2, 0.4, 'ville_metal_sombre')
    else:             # panneau unique et câbles qui retombent
        m.box(-0.04, -0.4, -0.04, 0.04, 0, 0.04, 'ville_metal_sombre')
        m.box(-0.18, -0.55, -0.6, 0.18, -0.4, 1.1, 'ville_plastique')
        for x in (-0.1, 0.0, 0.1): m.tube([(x, -0.45, -0.6), (x, -0.3, -1.2), (x, -0.05, -1.8)], 0.015, 'ville_caoutchouc', n=4)
        m.box(-0.05, -0.6, 1.1, 0.05, -0.5, 1.2, 'ville_neon_rouge')
    ajout(m, 'relais', h=2.0)

def trottoir(var):
    """Encombrement du pied des façades (prise « trottoir », l = 1,6 m) : poubelles, benne, caisses, distributeur, sacs, scooter."""
    m = Maillage(f'raj_trottoir_{var}')
    r = random.Random(var * 5 + 3)
    teintes = None
    if var == 0:      # deux poubelles à roulettes
        for x in (-0.4, 0.35):
            m.box(x - 0.3, -0.75, 0.05, x + 0.3, -0.1, 1.0, 'ville_plastique', skip=('bas',))
            m.quad(V3((x - 0.32, -0.8, 1.0)), V3((x + 0.32, -0.8, 1.0)), V3((x + 0.32, -0.05, 1.12)), V3((x - 0.32, -0.05, 1.12)), 'ville_caoutchouc')
        teintes = ['#3a6a3a', '#2a4a7a', '#6a6a6a', '#8a7a2a']
    elif var == 1:    # benne métallique
        m.box(-0.75, -1.15, 0.15, 0.75, -0.1, 1.25, 'ville_metal_peint', skip=('haut',))
        m.quad(V3((-0.78, -1.2, 1.25)), V3((0.78, -1.2, 1.25)), V3((0.78, -0.05, 1.4)), V3((-0.78, -0.05, 1.4)), 'ville_metal_rouille')
        m.quad(V3((-0.7, -1.1, 1.0)), V3((0.7, -1.1, 1.0)), V3((0.7, -0.15, 1.0)), V3((-0.7, -0.15, 1.0)), 'ville_bache')
        for x in (-0.6, 0.6): m.box(x - 0.06, -1.0, 0, x + 0.06, -0.25, 0.15, 'ville_caoutchouc')
        teintes = ['#4a6a4a', '#6a4a2a', '#3a4a6a', '#7a2a2a']
    elif var == 2:    # caisses et cageots empilés
        z = 0.0
        for k in range(r.randint(3, 5)):
            w = r.uniform(0.45, 0.7); x = r.uniform(-0.7, 0.7 - w); y = -r.uniform(0.15, 0.4) - w
            m.box(x, y, 0 if k < 2 else 0.5, x + w, y + w * 0.8, (0 if k < 2 else 0.5) + r.uniform(0.3, 0.5), r.choice(['ville_bois', 'ville_plastique', 'ville_bois']))
    elif var == 3:    # distributeur lumineux
        m.box(-0.45, -0.8, 0, 0.45, -0.05, 1.9, 'ville_plastique', skip=('bas',))
        m.quad(V3((-0.38, -0.805, 0.85)), V3((0.38, -0.805, 0.85)), V3((0.38, -0.805, 1.8)), V3((-0.38, -0.805, 1.8)), 'ville_neon_panneau')
        m.box(-0.42, -0.83, 0.7, 0.42, -0.8, 0.76, 'ville_neon_' + r.choice(['cyan', 'rose', 'vert', 'ambre']))
        m.box(-0.3, -0.84, 0.25, 0.3, -0.8, 0.55, 'ville_metal_sombre')
        teintes = ['#c83a3a', '#2a5a9a', '#e8e4d8', '#d8a838', '#3a8a5a']
    elif var == 4:    # sacs poubelle
        for k in range(r.randint(4, 7)):
            x, y, w = r.uniform(-0.7, 0.5), -r.uniform(0.2, 0.9), r.uniform(0.35, 0.55)
            m.cyl((x, y, 0), w / 2, w * 0.9, 'ville_caoutchouc', n=6, r2=w * 0.25)
    else:             # scooter
        m.box(-0.75, -0.62, 0.25, 0.55, -0.42, 0.45, 'ville_metal_peint')
        m.box(-0.75, -0.66, 0.45, -0.05, -0.38, 0.75, 'ville_metal_peint')
        m.box(-0.65, -0.64, 0.75, -0.1, -0.4, 0.85, 'ville_caoutchouc')
        m.box(0.45, -0.6, 0.45, 0.6, -0.44, 1.05, 'ville_metal_peint')
        m.box(0.48, -0.85, 1.0, 0.58, -0.19, 1.05, 'ville_metal_sombre')
        for x in (-0.6, 0.55): m.cyl((x, -0.6, 0.22), 0.22, 0.12, 'ville_caoutchouc', n=8, axis='y')
        m.box(0.6, -0.56, 0.85, 0.65, -0.48, 0.95, 'ville_neon_blanc')
        teintes = ['#c83a3a', '#2a5a9a', '#e8e4d8', '#3a3a3a', '#d8a838']
    ajout(m, 'trottoir', l=1.6, **({'teintes': teintes} if teintes else {}))

def clim_d():
    """Groupe extérieur de climatisation double, sur console, condensats qui coulent."""
    m = Maillage('raj_clim_d')
    m.box(-0.95, -0.5, 0, 0.95, -0.12, 0.7, 'ville_plastique')
    for x in (-0.45, 0.45):
        m.face([V3((x + math.cos(a) * 0.27, -0.505, 0.35 + math.sin(a) * 0.27)) for a in [i * math.pi / 5 for i in range(10)]], 'ville_grillage')
    for x in (-0.85, 0.85):
        m.box(x - 0.025, -0.55, -0.06, x + 0.025, 0, 0.0, 'ville_metal_rouille'); m.box(x - 0.025, -0.04, -0.5, x + 0.025, 0, 0.0, 'ville_metal_rouille')
    m.tube([(0.9, -0.2, 0.2), (1.05, -0.08, 0.2), (1.05, -0.08, -1.6)], 0.022, 'ville_caoutchouc', n=4)
    ajout(m, 'clim', l=2.0)

def enseigne_h_glyphes(k, l, h):
    """Bandeau en écriture inventée : glyphes de néon sur plaque sombre, sigle latin à côté."""
    m = Maillage(f'raj_ens_h_g{k}')
    r = random.Random(k * 41 + 9)
    n1, n2 = 'ville_neon_' + r.choice(NEONS), 'ville_neon_' + r.choice(NEONS)
    d0 = 0.12; yF = -d0 - 0.12
    m.box(-l / 2, yF, -h / 2, l / 2, -d0, h / 2, 'ville_metal_sombre')
    for x in (-l / 2 + 0.2, l / 2 - 0.2): m.box(x - 0.03, -d0, -0.05, x + 0.03, 0, 0.05, 'ville_metal_rouille')
    ng = max(2, int((l * 0.7) / (h * 0.75)))
    for i in range(ng):
        x = -l / 2 + h * 0.5 + i * (l * 0.7 - h * 0.2) / ng
        glyphe(m, Matrix.Translation((x, yF - 0.01, 0)) @ FACE_AV, h * 0.8, r, n1)
    texte(m, r.choice(['24H', 'N°7', 'K-9', 'Z3', 'OK!', 'Ω2']), Matrix.Translation((l / 2 - l * 0.13, yF - 0.005, 0)) @ FACE_AV, 1.0, 0.02, n2, larg_max=l * 0.22, haut_max=h * 0.6)
    m.box(-l / 2, yF - 0.04, -h / 2 - 0.02, l / 2, yF, -h / 2 + 0.02, n2)
    ajout(m, 'enseigne_h', l=l, h=h)

def enseigne_v_fleche(k, hz):
    """Enseigne drapeau en flèche de néon (chevrons qui descendent vers la porte)."""
    m = Maillage(f'raj_ens_v_fl{k}')
    r = random.Random(k * 7 + 2)
    n1 = 'ville_neon_' + r.choice(NEONS)
    wy = 0.8; y0, y1 = -0.35, -0.35 - wy
    m.box(-0.06, y1, -hz, 0.06, y0, 0, 'ville_metal_sombre')
    for z in (-0.3, -hz + 0.3): m.box(-0.03, y0, z - 0.03, 0.03, 0, z + 0.03, 'ville_metal_rouille')
    nc = max(3, int(hz / 0.6))
    for sgn in (-1, 1):
        for i in range(nc):
            zc = -hz * (i + 0.6) / nc
            for (a, b) in ((((y0 + y1) / 2 - wy * 0.35, zc + 0.15), ((y0 + y1) / 2, zc - 0.1)), (((y0 + y1) / 2, zc - 0.1), ((y0 + y1) / 2 + wy * 0.35, zc + 0.15))):
                m.tube([V3((sgn * 0.065, a[0], a[1])), V3((sgn * 0.065, b[0], b[1]))], 0.03, n1, n=4)
    ajout(m, 'enseigne_v', h=hz)

# ================================================================ Bas-Quartiers (photo de référence de David)
#  Rajouts des styles bq_* (blender/ville_batiments.py), sur des prises qu'eux seuls posent : les autres styles gardent
#  leurs tirages. Les types qui commencent par « enseigne » sont dosés par la méta `enseignes` du style (ville/kit.js).
#    enseigne_caisson (caissons lumineux verticaux en drapeau : rose, blanc, rouge) · enseigne_doree (enseignes noires à
#    lettres dorées, textes inventés) · enseigne_lanterne (lanternes rouges sous les auvents) · bq_cables (câbles en
#    grappes) · bq_scooters (scooters garés serrés) · bq_plantes (pots dans les cages) · bq_linge (linge dans les cages)
#  Hasard propre (RB) : les tirages de R (4242), qui fixent les enseignes de toute la ville, ne bougent pas.
RB = random.Random(5150)
MOTS_OR = ['MAISON TIAN', 'THÉ DES NUAGES', 'SOIERIES LIN', 'RAVIOLIS DU PONT', 'HERBES ET RACINES', 'QIPAO 7', 'LAQUES',
           'NOUILLES FINES', 'ORFÈVRE WEN', 'PÂTISSERIE LUNE', 'ACUPUNCTURE', 'THÉ FUMÉ', 'BOUILLON MEI', 'PAPETERIE',
           'GRAINES & ÉPICES', 'HORLOGER']

def caisson(k, hz, face, lettres):
    """Caisson lumineux vertical en drapeau : coffre d'aluminium, deux faces éclairées (rose, blanc ou rouge), colonne de
    caractères inventés de chaque côté, bras de fixation, projecteur sur le dessus. Pend de l'origine vers le bas."""
    m = Maillage(f'raj_bq_caisson_{k}')
    r = random.Random(k * 19 + 7)
    ex, y0, y1 = 0.2, -0.22, -0.22 - r.choice([0.55, 0.65, 0.75])
    m.box(-ex / 2, y1, -hz, ex / 2, y0, 0, 'ville_alu', skip=('+x', '-x'))
    for sg in (-1, 1):   # faces éclairées, en léger retrait du cadre
        x = sg * (ex / 2 - 0.015)
        pts = [V3((x, y0 - 0.04, -hz + 0.04)), V3((x, y1 + 0.04, -hz + 0.04)), V3((x, y1 + 0.04, -0.04)), V3((x, y0 - 0.04, -0.04))]
        m.face(pts if sg < 0 else list(reversed(pts)), face)
        for (ya, yb, za, zb) in ((y0, y1, -hz, -hz + 0.04), (y0, y1, -0.04, 0), (y0, y0 - 0.04, -hz, 0), (y1 + 0.04, y1, -hz, 0)):   # cadre
            q = [V3((sg * ex / 2, ya, za)), V3((sg * ex / 2, yb, za)), V3((sg * ex / 2, yb, zb)), V3((sg * ex / 2, ya, zb))]
            m.face(q if sg < 0 else list(reversed(q)), 'ville_alu')
        nl = max(3, int(hz / 0.62)); pas = (hz - 0.2) / nl
        rg = random.Random(k * 3 + 1)   # mêmes caractères des deux côtés
        for i in range(nl):
            zc = -0.1 - pas * (i + 0.5)
            Mt = Matrix.Translation((sg * (ex / 2 - 0.01), (y0 + y1) / 2, zc)) @ face_x(sg)
            glyphe(m, Mt, min(pas * 0.85, abs(y1 - y0) * 0.85), rg, lettres, e=0.012)
    for z in (-0.25, -hz + 0.25):   # bras
        m.box(-0.03, y0, z - 0.03, 0.03, 0, z + 0.03, 'ville_metal_sombre')
    m.box(-0.06, (y0 + y1) / 2 - 0.08, 0.0, 0.06, (y0 + y1) / 2 + 0.08, 0.06, 'ville_metal_sombre')   # projecteur
    m.box(-0.05, (y0 + y1) / 2 - 0.07, 0.06, 0.05, (y0 + y1) / 2 + 0.07, 0.14, 'ville_neon_blanc')
    ajout(m, 'enseigne_caisson', h=hz)

def enseigne_doree(k, mot, l, h):
    """Enseigne noire laquée à lettres dorées en relief : filet d'or, une ligne de texte inventé, parfois une ligne de
    caractères inventés au-dessus ; bras de fixation qui reviennent au mur (0,68 m)."""
    m = Maillage(f'raj_bq_doree_{k}')
    r = random.Random(k * 29 + 11)
    yF, yB = -0.1, -0.03
    m.box(-l / 2, yF, -h / 2, l / 2, yB, h / 2, 'ville_laque_noire')
    for (a, b) in (((-l / 2 + 0.05, -h / 2 + 0.05), (l / 2 - 0.05, -h / 2 + 0.07)), ((-l / 2 + 0.05, h / 2 - 0.07), (l / 2 - 0.05, h / 2 - 0.05))):
        m.box(a[0], yF - 0.008, a[1], b[0], yF, b[1], 'ville_or')
    for x in (-l / 2 + 0.05, l / 2 - 0.07):
        m.box(x, yF - 0.008, -h / 2 + 0.05, x + 0.02, yF, h / 2 - 0.05, 'ville_or')
    deux = h >= 0.75 and r.random() < 0.6
    zt = -h * 0.14 if deux else 0.0
    texte(m, mot, Matrix.Translation((0, yF - 0.004, zt)) @ FACE_AV, 1.0, 0.006, 'ville_or', larg_max=l * 0.84, haut_max=h * (0.36 if deux else 0.5))
    if deux:
        ng = max(2, min(6, int(l / 0.5)))
        for i in range(ng):
            glyphe(m, Matrix.Translation(((i - (ng - 1) / 2) * l * 0.7 / ng, yF - 0.006, h * 0.24)) @ FACE_AV, h * 0.3, r, 'ville_or', e=0.008)
    for x in (-l / 2 + 0.3, l / 2 - 0.3):
        m.box(x - 0.025, yB, -0.03, x + 0.025, 0.68, 0.03, 'ville_metal_sombre')
    ajout(m, 'enseigne_doree', l=l, h=h)

def lanterne(k):
    """Lanterne de papier rouge (tendue sur fil : émission rouge), coiffes dorées, glands ; pend de l'origine."""
    m = Maillage(f'raj_bq_lanterne_{k}')
    r = random.Random(k + 61)
    R0, Hh = r.choice([(0.16, 0.36), (0.2, 0.42), (0.13, 0.5)])
    z0 = -0.2
    m.tube([(0, 0, 0), (0, 0, z0)], 0.006, 'ville_caoutchouc', n=3)
    m.cyl((0, 0, z0 - 0.04), R0 * 0.45, 0.04, 'ville_or', n=8)
    prof = [(0.0, 0.62), (0.25, 0.92), (0.5, 1.0), (0.75, 0.92), (1.0, 0.62)]
    for (ta, ra), (tb, rb) in zip(prof[:-1], prof[1:]):
        m.cyl((0, 0, z0 - 0.04 - Hh * tb), R0 * rb, Hh * (tb - ta), 'ville_neon_rouge', n=10, caps=False, r2=R0 * ra)
    zb = z0 - 0.04 - Hh
    m.cyl((0, 0, zb - 0.04), R0 * 0.45, 0.04, 'ville_or', n=8)
    m.cyl((0, 0, zb - 0.28), 0.02, 0.24, 'ville_neon_jaune', n=4, r2=0.035)
    ajout(m, 'enseigne_lanterne')

def cables_bq(k, L):
    """Câbles en grappes : 4 à 8 câbles de sections variées qui pendent le long de la façade sur L m, colliers,
    boîtier de raccordement, et une descente verticale jusqu'au sol à un bout."""
    m = Maillage(f'raj_bq_cables_{k}')
    r = random.Random(k * 13 + 5)
    nc = r.randint(4, 8); xs = sorted(r.uniform(-L / 2 + 0.5, L / 2 - 0.5) for _ in range(max(2, int(L / 3))))
    pts_fix = [-L / 2] + xs + [L / 2]
    for c in range(nc):
        y = -0.06 - c * 0.035; rr = r.choice([0.008, 0.012, 0.018, 0.025]); z0 = r.uniform(-0.15, 0.1)
        for a, b in zip(pts_fix[:-1], pts_fix[1:]):
            sag = (b - a) * r.uniform(0.04, 0.12); ns = 6
            pts = [V3((a + (b - a) * t / ns, y, z0 - sag * 4 * (t / ns) * (1 - t / ns))) for t in range(ns + 1)]
            m.tube(pts, rr, 'ville_caoutchouc', n=3)
    for x in pts_fix[1:-1]:
        m.box(x - 0.03, -0.06 - nc * 0.035 - 0.02, -0.04, x + 0.03, 0, 0.04, 'ville_metal_rouille')
    xb = r.choice([-L / 2 + 0.4, L / 2 - 0.4])
    m.box(xb - 0.18, -0.14, -0.6, xb + 0.18, 0, -0.15, 'ville_metal_peint')
    for c in range(r.randint(2, 4)):
        xx = xb + (c - 1.5) * 0.05
        m.tube([V3((xx, -0.06 - c * 0.03, -0.6)), V3((xx, -0.06 - c * 0.03, -3.9))], 0.012 + 0.006 * c, 'ville_caoutchouc', n=3)
    ajout(m, 'bq_cables', l=L)

def scooter(m, x, rot, r):
    """Un scooter (≈ 1,8 m), avant vers −Y ; rot : léger braquage du garage en épi."""
    sub = Maillage('t')
    corps = r.choice(['ville_metal_peint', 'ville_plastique'])
    for yw in (-0.62, 0.6):   # roues
        sub.cyl((-0.05, yw, 0.25), 0.25, 0.1, 'ville_caoutchouc', n=10, axis='x')
        sub.cyl((-0.06, yw, 0.25), 0.11, 0.12, 'ville_metal_sombre', n=6, axis='x')
    sub.box(-0.17, -0.2, 0.3, 0.17, 0.75, 0.62, corps)                       # carrosserie arrière
    sub.box(-0.15, -0.05, 0.62, 0.15, 0.7, 0.75, 'ville_caoutchouc')         # selle
    sub.box(-0.14, -0.42, 0.22, 0.14, -0.05, 0.3, 'ville_metal_sombre')      # plancher
    sub.quad(V3((-0.2, -0.5, 0.3)), V3((0.2, -0.5, 0.3)), V3((0.17, -0.6, 1.0)), V3((-0.17, -0.6, 1.0)), corps)   # tablier
    sub.quad(V3((0.2, -0.42, 0.3)), V3((-0.2, -0.42, 0.3)), V3((-0.17, -0.5, 1.0)), V3((0.17, -0.5, 1.0)), corps)
    sub.box(-0.2, -0.6, 0.95, 0.2, -0.48, 1.05, corps)
    sub.tube([(-0.36, -0.55, 1.08), (0.36, -0.55, 1.08)], 0.016, 'ville_metal_sombre', n=4)   # guidon
    for sx in (-1, 1): sub.box(sx * 0.3 - 0.04, -0.57, 1.25, sx * 0.3 + 0.04, -0.55, 1.31, 'ville_metal_sombre')   # rétroviseurs
    for sx in (-1, 1): sub.tube([(sx * 0.27, -0.55, 1.08), (sx * 0.3, -0.56, 1.25)], 0.008, 'ville_metal_sombre', n=3)
    sub.box(-0.08, -0.62, 0.88, 0.08, -0.6, 0.96, 'ville_alu')              # phare (éteint)
    sub.box(-0.1, 0.76, 0.5, 0.1, 0.78, 0.56, 'ville_caoutchouc')           # feu arrière (éteint)
    sub.box(-0.09, 0.78, 0.3, 0.09, 0.8, 0.42, 'ville_alu')                  # plaque
    m.extend(sub, Matrix.Translation((x, 0, 0)) @ Matrix.Rotation(rot, 4, 'Z'))

def scooters(k, n):
    m = Maillage(f'raj_bq_scooters_{k}')
    r = random.Random(k * 7 + 3)
    L = n * 0.78
    for i in range(n):
        scooter(m, -L / 2 + 0.39 + i * 0.78 + r.uniform(-0.05, 0.05), math.pi + r.uniform(-0.25, 0.25), r)   # garés l'avant vers la façade
    ajout(m, 'bq_scooters', l=round(L + 0.1, 2), teintes=['#c8c4bc', '#a03028', '#2a4a78', '#e0ddd4', '#3a3c40', '#6a8a9a', '#c0a040'])

def plantes(k, l):
    """Pots et plantes dans une cage : pots de plastique, feuillages en touffes (octaèdres irréguliers)."""
    m = Maillage(f'raj_bq_plantes_{k}')
    r = random.Random(k * 37 + 2)
    n = max(1, int(l / 0.4)); x = -l / 2 + 0.2
    for i in range(n):
        rp = r.uniform(0.1, 0.17); hp = r.uniform(0.18, 0.35)
        m.cyl((x, 0, 0), rp * 0.8, hp, 'ville_plastique', n=7, r2=rp, caps=False)
        for j in range(r.randint(2, 4)):   # touffes
            c = V3((x + r.uniform(-0.12, 0.12), r.uniform(-0.1, 0.1), hp + r.uniform(0.05, 0.45)))
            s = r.uniform(0.14, 0.28)
            P = [c + V3((s * r.uniform(0.8, 1.2), 0, 0)), c + V3((0, s * r.uniform(0.8, 1.2), 0)), c + V3((-s * r.uniform(0.8, 1.2), 0, 0)),
                 c + V3((0, -s * r.uniform(0.8, 1.2), 0)), c + V3((0, 0, s * r.uniform(0.9, 1.5))), c + V3((0, 0, -s * 0.6))]
            for a, b in ((0, 1), (1, 2), (2, 3), (3, 0)):
                m.face([P[a], P[b], P[4]], 'ville_feuille'); m.face([P[b], P[a], P[5]], 'ville_feuille')
        x += l / n
    ajout(m, 'bq_plantes', l=l, teintes=['#b0583a', '#4a6a8a', '#d8d4c8', '#6a8a4a', '#3a3a3a'])

def linge_cage(k, l):
    """Linge sur une tringle sous l'auvent d'une cage (à 0,3 m du mur) : pièces de tailles variées, des deux faces."""
    m = Maillage(f'raj_bq_linge_{k}')
    r = random.Random(k * 43 + 9)
    w = l / 2; y = -0.32
    m.tube([(-w, y, 0), (w, y, 0)], 0.01, 'ville_inox', n=3)
    for x in (-w, w): m.box(x - 0.01, y, -0.01, x + 0.01, 0, 0.01, 'ville_inox')
    x = -w + 0.08
    while x < w - 0.25:
        cw = r.uniform(0.22, 0.55); ch = r.uniform(0.3, 0.75)
        if x + cw > w - 0.05: break
        yy = y + r.uniform(-0.03, 0.03)
        q = [V3((x, yy, -ch)), V3((x + cw, yy, -ch)), V3((x + cw, yy, 0)), V3((x, yy, 0))]
        m.face(q, 'ville_bache'); m.face(list(reversed(q)), 'ville_bache')
        x += cw + r.uniform(0.04, 0.2)
    ajout(m, 'bq_linge', l=l, teintes=['#d84a4a', '#4a7ad8', '#e8e0d0', '#d8b040', '#5aa060', '#a050c0', '#303030', '#f0ece4'])

def rajouts_bas_quartiers():
    for k, (hz, face) in enumerate([(1.8, 'ville_caisson_rose'), (2.4, 'ville_neon_panneau'), (2.8, 'ville_caisson_rouge'),
                                    (2.4, 'ville_caisson_rose'), (3.6, 'ville_caisson_rose'), (4.4, 'ville_neon_panneau'),
                                    (3.6, 'ville_caisson_rouge'), (4.4, 'ville_caisson_rose')]):
        lettres = {'ville_caisson_rose': 'ville_laque_noire', 'ville_neon_panneau': 'ville_neon_rouge', 'ville_caisson_rouge': 'ville_neon_jaune'}[face]
        caisson(k, hz, face, lettres)
    mots = MOTS_OR[:]; RB.shuffle(mots)
    for k, mot in enumerate(mots):
        enseigne_doree(k, mot, RB.choice([2.2, 2.6, 2.9, 3.2]), RB.choice([0.6, 0.8, 0.95]))
    for k in range(3): lanterne(k)
    for k, L in enumerate([6.0, 8.0, 11.0, 15.0, 7.0]): cables_bq(k, L)
    for k, n in enumerate([2, 3, 4, 4, 3]): scooters(k, n)
    for k, l in enumerate([0.5, 0.8, 1.1]): plantes(k, l)
    for k, l in enumerate([1.0, 1.4, 1.8, 2.2]): linge_cage(k, l)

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
    for k in range(4): enseigne_v(len(MOTS_V) + 4 + k, '', R.choice([2.0, 6.0, 7.0]), True)   # vague 2 : tailles extrêmes
    for k in range(3): enseigne_v_fleche(k, [2.4, 3.6, 5.0][k])
    for k in range(6): enseigne_h_glyphes(k, R.choice([1.8, 2.4, 3.0, 3.6]), R.choice([0.55, 0.7, 0.85]))
    for k, (l, h) in enumerate([(7.0, 3.5), (5.0, 2.5), (10.0, 3.6), (6.0, 3.0), (12.0, 3.6), (4.0, 2.0), (8.0, 2.6), (9.0, 3.4)]):
        reclame(k, k, l, h)
    for k, (l, h) in enumerate([(14.0, 4.5), (3.0, 1.6), (5.5, 2.8), (11.0, 2.4)]):
        reclame(8 + k, 12 + k, l, h)
    for k, (mot, l, h) in enumerate([('ORBITE', 9.0, 2.2), ('NÉO', 5.0, 2.4), ('HÔTEL', 6.0, 1.6), ('SX-41', 4.0, 1.0), ('BAR', 3.0, 0.9),
                                     ('CAPSULES', 8.0, 1.8), ('PARKING', 7.0, 1.6), ('MÉGA-SOUK', 12.0, 3.0), ('NUIT', 4.0, 2.2), ('RELAIS 9', 6.0, 1.4)]):
        lettres_geantes(k, mot, l, h)
    for k, (cell, l, h) in enumerate([(8, 14.0, 3.8), (9, 12.0, 3.8), (10, 10.0, 3.8), (11, 8.0, 3.8), (12, 6.4, 3.6), (13, 5.0, 2.8), (14, 4.0, 3.6), (15, 3.0, 1.8),
                                      (0, 12.0, 3.0), (5, 7.0, 3.6)]):
        ecran(k, cell, l, h)
    for v in range(4): relais(v)
    for v in range(6): trottoir(v)
    clim_d(); cage(3.6, var=0); cage(3.6, var=1)
    rajouts_bas_quartiers()   # Bas-Quartiers (photo de référence), hasard propre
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
    with open(CAT, 'w', encoding='utf-8') as f: json.dump(cat, f, ensure_ascii=False, separators=(',', ':'))   # compact : le catalogue est chargé par la page
    log(f'rajouts : {len(objs)} modèles, {sum(x["tris"] for x in meta)} triangles, {os.path.getsize(OUT) / 1e6:.2f} Mo, {time.time() - t0:.0f} s')
