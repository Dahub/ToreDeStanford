# ============================================================================
#  COLONIE (Ashar IV) — kit du tissu urbain : habitats sous talus, coques de régolithe fritté, cours encaissées,
#  plateformes techniques, ateliers et hangars, réservoirs, racks de tuyauteries, réverbères, conduites, antennes, mât
#
#  blender -b --factory-startup -P blender/colonie_urbain.py -- <dossier du projet> [dossier des rendus de contrôle]
#      COLONIE_Q (0,25 essais → 1 final) : nombre de rayons de la cuisson des sommets
#
#  Sortie : modeles/colonie/urbain.glb (Draco, sans images) : un nœud par pièce et sa version lointaine « <nom>__loin »
#    · urb_regolithe : régolithe meuble des talus (texture procédurale urb_regolithe_*.webp, 4 m par répétition)
#    · urb_fritte    : régolithe fritté imprimé par couches (urb_fritte_*.webp, 2 m) ; UV des coques : azimut × hauteur
#    · urb_orange    : peinture de signalisation orange (texture de peinture des coques, couleur fixe)
#    · hab_*, ville_*, col_* : comme les habitats (colonie_commun.py) ; définitions dans surface/kit-colonie.js (EXTRA)
#  Repère Blender : X le long de la pièce, −Y = façade d'entrée (le +z local de la page), Z vers le haut, en mètres.
#  Export glTF Y-up : (x, y, z) Blender → (x, z, −y).
#
#  Pièces (posées par surface/colonie.js, sections 1008 à 1011) — dimensions de référence, échelle à la pose :
#    urb_talus         talus de régolithe sur un habitat enterré, 26 × 26 m, 6,5 m de haut (échelle libre en plan et en hauteur ;
#                      origine : pied du talus, à 0,6 m sous le terrain)
#    urb_sas           module d'entrée des habitats enterrés et des coques : 5 × 6 × 3,6 m, porte en −Y (non mis à
#                      l'échelle ; origine au sol, au centre)
#    urb_event, urb_radiateur, urb_puits   équipements du dessus des talus (origine : le plateau du talus)
#    urb_couloir       couloir couvert de 16 m (axe X) vers la parcelle voisine
#    urb_coque         coque de régolithe fritté, rayon 9,5 m (échelle à la pose ; origine 0,3 m sous le terrain)
#    urb_cour          cour encaissée sous verrière, 26 m (échelle en plan)
#    urb_plateforme    plateforme technique 18 × 12 m : radiateurs, armoire, mât à feu rouge
#    urb_atelier_A, _B, urb_hangar_C, _D   ateliers et hangars : 20 × 12, 30 × 16, 38 × 20 m, et hangar en arc 16 × 20 m
#    urb_cuve          réservoir vertical, rayon 4,5 m, 9 m (échelle à la pose)
#    urb_rack_portique, urb_rack_tubes     rack de tuyauteries : portique (haut à z = 0, poteaux jusqu'à −4,85 : échelle
#                      verticale jusqu'au sol) et 8 m de tubes (−4 → +4 en X)
#    urb_conduite_support, urb_conduite_tubes   conduite de la centrale : support tous les 12 m, 12 m de tubes (0 → 12 en
#                      X, cisaillés à la pose pour suivre le terrain)
#    urb_reverbere     réverbère de 7 m (bras vers −Y)
#    urb_parabole      antenne parabolique (taille de référence s = 10 : socle 6 m, pied 12 m, réflecteur Ø 13,6 m)
#    urb_mat           mât radio en treillis de 120 m, balises rouges à 31, 61, 91 et 121 m
# ============================================================================
import math, os, sys, random, functools
from contextlib import contextmanager
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, bmesh
import colonie_commun as C
from colonie_commun import Piece, V3, UP, Matrix, rot_vers, log
from colonie_commun import PEINT, SOMBRE, ROUILLE, SACS, GRILLE, GARDE, BANDES, PLAST, CAOUT, HUBLOT, LAMPE, ROUGE
from mathutils import noise
import numpy as np

rng = random.Random(1009)
REGO, FRIT, ORANGE = 'urb_regolithe', 'urb_fritte', 'urb_orange'
BETON, DALLE = 'ville_beton_sale', 'ville_beton_panneaux'
TOLE, NERV, RIDEAU = 'ville_tole_ondulee', 'ville_tole_nervuree', 'ville_rideau'
VERRE, CULT, VEG, PUITS = 'col_verre', 'col_cultures', 'col_vegetal', 'col_puits'
C.VC.APERCU.update({'regolithe': 0xa87452, 'fritte': 0x8a5a40, 'orange': 0xb4561c})
TEINTES = {REGO: 0xa87452, FRIT: 0x8e5c42, ORANGE: 0xb4561c, BETON: 0x9a948a, DALLE: 0xa8a298, TOLE: 0xb8b2a6, NERV: 0xb0aaa0,
           RIDEAU: 0x8a8a84, VERRE: 0x9fb0b8, CULT: 0x3f6a2a, VEG: 0x4c6b2e, PUITS: 0x9fb4c0}

# chaque matériau d'une pièce est un maillage instancié de plus par maille : les petits se fondent dans les grands
# (près : caoutchouc, caillebotis, garde-corps, rouille, plastique ; loin : il ne reste que 2 à 4 matériaux, la
# peinture prenant la teinte de l'instance)
PROCHE_MAT = {CAOUT: SOMBRE, GRILLE: SOMBRE, GARDE: SOMBRE, ROUILLE: SOMBRE, PLAST: PEINT, NERV: TOLE, DALLE: BETON}
# au loin, un seul matériau par pièce : la peinture, teintée par instance (la page donne aux talus, coques et cours
# leur teinte de régolithe ou de béton) ; seules quelques pièces gardent un second matériau (paramètre garde)
LOIN_MAT = {m: PEINT for m in (SOMBRE, GRILLE, GARDE, CAOUT, ROUILLE, BANDES, PLAST, NERV, TOLE, BETON, DALLE, RIDEAU, ORANGE,
                               REGO, FRIT, LAMPE, HUBLOT, VERRE, CULT, VEG, PUITS, ROUGE)}
DENS0 = C.densifier

class P(Piece):
    """Pièce du lot : seuil des détails lointains et densité de cuisson propres, matériaux simplifiés au loin, nappes
    paramétriques (talus, coques, arcs) en plus des primitives communes."""
    def __init__(s, nom, seuil=1.0, dens=3.0, garde=()):
        super().__init__(nom); s.seuil = seuil; s.dens = dens; s.garde = set(garde); s.fondre = {}
    def bm(s, m, bev, lisse=True):
        m = s.fondre.get(m, m)
        if m not in s.garde: m = (LOIN_MAT if s.loin else PROCHE_MAT).get(m, m)
        return super().bm(m, bev, lisse)
    # allègement : pas de biseau sur les petits éléments, segments mesurés (près : peu de facettes sur les petits
    # cylindres ; loin : le tiers)
    def seg(s, n, mini=6): return max(mini, n // 3) if s.loin else n
    def boite(s, c, d, m, bev=0.02, R=None, lisse=True):
        super().boite(c, d, m, bev if min(d) >= 0.3 and max(d) <= 8 else 0.0, R, lisse)
    def cyl(s, a, b, r, m, n=16, bev=0.01, r2=None, caps=True):
        n = min(n, 6 if r < 0.06 else 8 if r < 0.15 else 12 if r < 0.4 else 20 if r < 1.5 else n)
        super().cyl(a, b, r, m, n, bev if 0.3 <= r < 1.5 else 0.0, r2, caps)
    def anneau(s, c, axe, r0, r1, ep, m, n=20, bev=0.008):
        super().anneau(c, axe, r0, r1, ep, m, min(n, 12 if r1 < 0.5 else 20 if r1 < 2 else n), bev if ep >= 0.08 and r1 < 0.6 else 0.0)
    # blocs : « proche » (absent de la version lointaine), « lointain » (seulement dans la version lointaine)
    @contextmanager
    def proche(s):
        n0 = len(s.ops); yield
        s.ops[n0:] = [(f, a, 0.0) for f, a, t in s.ops[n0:]]
    @contextmanager
    def lointain(s):
        n0 = len(s.ops); yield
        s.ops[n0:] = [('_loin', (f, a), 99) for f, a, t in s.ops[n0:]]
    def _loin(s, f, a):
        if s.loin: getattr(s, f)(*a)
    def loin_simple(s, f):
        """Tout ce qui est noté jusqu'ici n'est que proche ; f() note la version lointaine, à part."""
        s.ops = [(g, a, 0.0) for g, a, t in s.ops]; n0 = len(s.ops); f()
        s.ops[n0:] = [('_loin', (g, a), 99) for g, a, t in s.ops[n0:]]
    def nappe(s, f, nu, nv, m, ferme_u=True, nu_loin=None, nv_loin=None, garde=None, bev=0.0):
        """Surface paramétrée f(u, v) → (x, y, z), u, v dans [0, 1] ; ferme_u : u périodique. garde(u, v) : face gardée."""
        s.ops.append(('_nappe', (f, nu, nv, m, ferme_u, nu_loin or max(6, nu // 3), nv_loin or max(3, nv // 3), garde, bev), 99))
    def _nappe(s, f, nu, nv, m, ferme_u, nul, nvl, garde, bev):
        if s.loin: nu, nv = nul, nvl
        bm = s.bm(m, bev)
        nuu = nu if ferme_u else nu + 1
        V = [[bm.verts.new(f(i / nu, j / nv)) for i in range(nuu)] for j in range(nv + 1)]
        for j in range(nv):
            for i in range(nu):
                i2 = (i + 1) % nuu if ferme_u else i + 1
                if garde and not garde((i + 0.5) / nu, (j + 0.5) / nv): continue
                try: bm.faces.new((V[j][i], V[j][i2], V[j + 1][i2], V[j + 1][i]))
                except ValueError: pass
        for x in [x for x in bm.verts if not x.link_faces]: bm.verts.remove(x)
    def champ(s, xs, ys, f, m, garde=None, xs_loin=None, ys_loin=None):
        """Relief z = f(x, y) sur la grille xs × ys (listes croissantes) ; garde(x, y) au centre d'une maille."""
        s.ops.append(('_champ', (xs, ys, f, m, garde, xs_loin or xs, ys_loin or ys), 99))
    def _champ(s, xs, ys, f, m, garde, xl, yl):
        if s.loin: xs, ys = xl, yl
        bm = s.bm(m, 0.0)
        V = [[bm.verts.new((x, y, f(x, y))) for x in xs] for y in ys]
        for j in range(len(ys) - 1):
            for i in range(len(xs) - 1):
                if garde and not garde((xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2): continue
                bm.faces.new((V[j][i], V[j][i + 1], V[j + 1][i + 1], V[j + 1][i]))
        for x in [x for x in bm.verts if not x.link_faces]: bm.verts.remove(x)
    def finir(s):
        ancien = C.SEUIL_LOIN, C.densifier
        C.SEUIL_LOIN = s.seuil; C.densifier = functools.partial(DENS0, aire=0.5 * s.dens * s.dens, L=s.dens)
        try:
            o = super().finir()
            # un matériau qui couvre moins de 2 m² de la version proche se fond dans le sombre : un maillage instancié
            # de moins par maille ; lampes et feux gardés pour la nuit, hublots s'ils ne sont pas que celui d'une porte
            from collections import Counter
            n = Counter()
            for p in o.data.polygons: n[o.material_slots[p.material_index].name] += p.area
            petits = {m for m, k in n.items() if k < (0.2 if m == HUBLOT else 2.0) and m not in (LAMPE, ROUGE, SOMBRE) and m not in s.garde}
            if petits:
                s.fondre.update({m: SOMBRE for m in petits})
                for x in C.PIECES.pop(s.nom): bpy.data.objects.remove(x)
                o = super().finir()
        finally: C.SEUIL_LOIN, C.densifier = ancien
        proche, loin = C.PIECES[s.nom]
        for x in (proche, loin): orienter_dessus(x)
        if os.environ.get('URB_DETAIL'):
            from collections import Counter
            for x in (proche, loin):
                c = Counter()
                for p in x.data.polygons: c[x.material_slots[p.material_index].name] += len(p.vertices) - 2
                log('   ', x.name, dict(c))
        return o

def orienter_dessus(o):
    """recalc_face_normals peut retourner une nappe ouverte (talus, cour, arcs, réflecteur) : chaque îlot ouvert (qui a un
    bord libre) qui penche nettement vers le bas est retourné face au ciel ; les volumes fermés ne sont pas touchés."""
    me = o.data
    bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table()
    vu, change = set(), False
    for f0 in bm.faces:
        if f0.index in vu: continue
        ilot, pile = [], [f0]; vu.add(f0.index)
        while pile:
            f = pile.pop(); ilot.append(f)
            for e in f.edges:
                for g in e.link_faces:
                    if g.index not in vu: vu.add(g.index); pile.append(g)
        ouvert = any(e.is_boundary for f in ilot for e in f.edges)
        if ouvert and sum(f.normal.z * f.calc_area() for f in ilot) < -0.05 * sum(f.calc_area() for f in ilot):
            bmesh.ops.reverse_faces(bm, faces=ilot); change = True
    if change:
        bm.to_mesh(me); me.update()
    bm.free()

def lisse_pas(a, b, pas):
    n = max(1, int(round((b - a) / pas))); return [a + (b - a) * i / n for i in range(n + 1)]

def smooth(t): t = min(1.0, max(0.0, t)); return t * t * (3 - 2 * t)

# ---------------------------------------------------------------- textures procédurales (régolithe meuble, fritté)
def textures():
    n = 1024
    B = C._bruit
    r = np.random.default_rng(11)
    # régolithe meuble : 4 m par répétition (≈ 4 mm par pixel) : grains, gravillons, mottes, cailloux plus clairs
    large, moyen, fin, grain = B(n, 90, 21), B(n, 18, 22), B(n, 3, 23), B(n, 0.8, 24)
    Y, X = np.mgrid[0:n, 0:n]
    cail = np.zeros((n, n), np.float32); hc = np.zeros((n, n), np.float32)
    for _ in range(420):
        cx, cy, rr = r.random() * n, r.random() * n, r.uniform(2, 9) * (3 if r.random() < 0.06 else 1)
        dx = (X - cx + n / 2) % n - n / 2; dy = (Y - cy + n / 2) % n - n / 2
        d2 = (dx * dx + dy * dy) / (rr * rr)
        m = np.clip(1 - d2, 0, 1)
        cail = np.maximum(cail, (m > 0.05) * r.uniform(-0.6, 0.9)); hc = np.maximum(hc, np.sqrt(m) * rr * 0.25)
    v = 1 + 0.07 * large + 0.05 * moyen + 0.04 * fin + 0.06 * grain + 0.12 * cail
    base = np.array([0.66, 0.45, 0.315])
    c = np.stack([base[0] * v, base[1] * v * (1 - 0.02 * large), base[2] * v * (1 - 0.04 * large), np.clip(0.95 - 0.05 * cail, 0.8, 1)], 2)
    hau = 0.8 * moyen + 0.5 * fin + 0.5 * grain + hc
    C._sauver(c.astype(np.float32), 'urb_regolithe_c'); C._sauver(normales(hau, 0.5), 'urb_regolithe_n')
    # fritté : 2 m par répétition, couches d'impression de 25 mm (v = hauteur), cordons légèrement bombés, pores, nuances
    # de cuisson par couche ; textures lues avec v vers le haut
    couche = n / 80.0
    yy = np.arange(n, dtype=np.float32)
    k = np.floor(yy / couche); t = yy / couche - k
    profil = np.sin(np.pi * t) ** 0.6                                     # bourrelet de chaque cordon
    teinte = (np.sin(k * 12.9898) * 43758.5453) % 1.0                     # nuance par couche
    ond = B(n, (40, 2), 31)                                               # le cordon ondule un peu le long de la couche
    prof2 = np.sin(np.pi * np.clip(t[:, None] + 0.08 * ond, 0, 1)) ** 0.6
    pores = (B(n, 1.0, 32) > 2.3).astype(np.float32)
    tache = B(n, 50, 33)
    v = 0.92 + 0.07 * (teinte[:, None] - 0.5) + 0.05 * tache - 0.12 * (1 - prof2) - 0.25 * pores + 0.03 * B(n, 2, 34)
    base = np.array([0.56, 0.37, 0.27])
    c = np.stack([base[0] * v, base[1] * v, base[2] * v * 0.98, np.clip(0.88 + 0.06 * (1 - prof2) + 0.04 * pores, 0.7, 1)], 2)
    hau = 3.0 * prof2 - 2.0 * pores + 0.3 * B(n, 3, 35)
    # la texture est écrite de haut en bas (_sauver retourne les lignes) : la hauteur croît vers le haut de l'image
    C._sauver(c[::-1].astype(np.float32), 'urb_fritte_c'); C._sauver(normales(hau[::-1], 0.35), 'urb_fritte_n')

def normales(hau, k):
    dx = (np.roll(hau, -1, 1) - np.roll(hau, 1, 1)) * 0.5; dy = (np.roll(hau, -1, 0) - np.roll(hau, 1, 0)) * 0.5
    nx, ny, nz = -dx * k, dy * k, np.ones_like(hau); l = np.sqrt(nx * nx + ny * ny + nz * nz)
    return np.stack([nx / l * 0.5 + 0.5, ny / l * 0.5 + 0.5, nz / l * 0.5 + 0.5, np.ones_like(hau)], 2).astype(np.float32)

# ---------------------------------------------------------------- détails communs
def hublot(Pc, c, n, r=0.2, boulons=True):
    n = V3(n).normalized(); c = V3(c)
    Pc.anneau(c, n, r, r + 0.14, 0.1, SOMBRE, 16 if boulons else 12)
    Pc.cyl(c + n * 0.01, c + n * 0.035, r + 0.005, HUBLOT, 16 if boulons else 12, 0.0)
    if not boulons: return
    t = (n.cross(UP) if abs(n.z) < 0.9 else V3((1, 0, 0))).normalized(); bt = n.cross(t)
    for k in range(6):
        a = k * math.pi / 3 + 0.3; q = c + n * 0.1 + (t * math.cos(a) + bt * math.sin(a)) * (r + 0.07)
        Pc.cyl(q, q + n * 0.03, 0.025, SOMBRE, 6, 0.0)

def porte(Pc, c, n, t, haut=True, larg=1.0):
    """Porte étanche (comme les habitats) : c au pied, au nu du mur, n vers l'extérieur, t le long du mur."""
    c, n, t = V3(c), V3(n).normalized(), V3(t).normalized()
    R = Matrix((t, n, UP)).transposed().to_4x4()
    loc = lambda x, y, z: c + t * x + n * y + UP * z
    Pc.boite(loc(0, 0.06, 1.45), (1.34 * larg, 0.12, 2.36), SOMBRE, 0.03, R)
    Pc.boite(loc(0, 0.15, 1.42), (1.0 * larg, 0.1, 1.98), PEINT, 0.035, R)
    Pc.boite(loc(0, 0.205, 0.62), (0.86 * larg, 0.02, 0.26), SOMBRE, 0.008, R)
    for z in (0.75, 1.45, 2.15): Pc.cyl(loc(-0.56 * larg, 0.16, z - 0.14), loc(-0.56 * larg, 0.16, z + 0.14), 0.05, SOMBRE, 10)
    Pc.anneau(loc(0.22, 0.2, 1.3), n, 0.12, 0.16, 0.04, SOMBRE, 14)
    Pc.anneau(loc(0, 0.2, 1.95), n, 0.09, 0.15, 0.05, SOMBRE, 16); Pc.cyl(loc(0, 0.2, 1.95), loc(0, 0.215, 1.95), 0.095, HUBLOT, 16, 0.0)
    if haut:
        Pc.boite(loc(0, 0.12, 2.82), (0.7, 0.24, 0.14), SOMBRE, 0.02, R)
        Pc.boite(loc(0, 0.2, 2.74), (0.56, 0.1, 0.03), LAMPE, 0.0, R)
    Pc.boite(loc(0, 0.07, 0.15), (1.34 * larg, 0.14, 0.1), BANDES, 0.0, R)

def porte_legere(Pc, c, n, t):
    """Porte étanche simplifiée (pièces très nombreuses) : dormant, vantail, volant, hublot, bande."""
    c, n, t = V3(c), V3(n).normalized(), V3(t).normalized()
    R = Matrix((t, n, UP)).transposed().to_4x4()
    loc = lambda x, y, z: c + t * x + n * y + UP * z
    Pc.boite(loc(0, 0.06, 1.45), (1.34, 0.12, 2.36), SOMBRE, 0.03, R)
    Pc.boite(loc(0, 0.15, 1.42), (1.0, 0.1, 1.98), PEINT, 0.035, R)
    Pc.anneau(loc(0.22, 0.2, 1.3), n, 0.12, 0.16, 0.04, SOMBRE, 10)
    Pc.cyl(loc(0, 0.2, 1.95), loc(0, 0.215, 1.95), 0.12, HUBLOT, 10, 0.0)
    Pc.boite(loc(0, 0.07, 0.15), (1.34, 0.14, 0.1), BANDES, 0.0, R)

def lampe_murale(Pc, c, n, t, l=0.6):
    c, n, t = V3(c), V3(n).normalized(), V3(t).normalized()
    R = Matrix((t, n, UP)).transposed().to_4x4()
    Pc.boite(c + n * 0.12, (l + 0.14, 0.24, 0.16), SOMBRE, 0.02, R)
    Pc.boite(c + n * 0.2 - UP * 0.08, (l, 0.12, 0.03), LAMPE, 0.0, R)

def rideau(Pc, cx, y, larg, haut, n=-1):
    """Porte sectionnelle (rideau métallique) sur la façade y (normale n·Y) : cadre à bandes, caisson, butées."""
    Pc.boite((cx, y + n * 0.06, haut / 2), (larg, 0.08, haut), RIDEAU, 0.0)
    for s in (-1, 1):
        Pc.boite((cx + s * (larg / 2 + 0.15), y + n * 0.12, haut / 2), (0.3, 0.2, haut), BANDES, 0.0)
        Pc.boite((cx + s * (larg / 2 + 0.5), y + n * 0.35, 0.45), (0.3, 0.3, 0.9), BANDES, 0.01)   # chasse-roue
    Pc.boite((cx, y + n * 0.25, haut + 0.35), (larg + 0.6, 0.5, 0.7), SOMBRE, 0.02)
    Pc.boite((cx, y + n * 0.02, haut + 0.85), (larg + 0.9, 0.06, 0.3), BANDES, 0.0)
    lampe_murale(Pc, (cx, y, haut + 1.35), (0, n, 0), (1, 0, 0), min(2.4, larg * 0.35))

# ---------------------------------------------------------------- habitats enterrés
H_TALUS = 6.5
def talus(nom, W, D):
    """Talus de régolithe (tronc de pyramide aux arêtes arrondies) : pied à z = 0, plateau à 6,5 m, jupe sous le sol."""
    Pc = P(nom, seuil=1.0)
    ex, ey = W / 2, D / 2
    def f(x, y):
        dn = ((abs(x) / ex) ** 3.5 + (abs(y) / ey) ** 3.5) ** (1 / 3.5)
        u = (dn - 0.5) / 0.56
        z = H_TALUS * (1 - smooth(u)) - 0.9 * smooth((dn - 1.02) / 0.12)
        q = V3((x * 0.32, y * 0.32, 3.1))
        pente = 4 * smooth(u) * (1 - smooth(u))
        z += (0.03 + 0.35 * pente) * noise.noise(q) + 0.12 * pente * noise.noise(q * 3.1) + 0.05 * pente * noise.noise(q * 9)
        return z
    k = 1.16
    Pc.champ(lisse_pas(-ex * k, ex * k, 1.0), lisse_pas(-ey * k, ey * k, 1.0), f, REGO,
             xs_loin=lisse_pas(-ex * k, ex * k, 3.2), ys_loin=lisse_pas(-ey * k, ey * k, 3.2))
    return Pc.finir()

def sas():
    """Module d'entrée : caisson peint de 5 × 6 × 3,6 m, porte étanche en −Y sous un auvent, hublot en +X, semelle."""
    Pc = P('urb_sas')
    W, L, Hh = 5.0, 6.0, 3.6
    # caisson en trois viroles séparées par des cadres
    for i, (y0, y1) in enumerate(((-3.0, -1.0), (-1.0, 1.0), (1.0, 3.0))):
        Pc.boite((0, (y0 + y1) / 2, Hh / 2 + 0.2), (W, y1 - y0 - 0.05, Hh), PEINT, 0.05)
    for y in (-2.95, -1.0, 1.0):
        Pc.boite((0, y, Hh / 2 + 0.2), (W + 0.16, 0.18, Hh + 0.16), SOMBRE, 0.03)
    # semelle de béton et jupe sous le sol
    Pc.boite((0, 0, -0.45), (W + 1.2, L + 0.6, 1.3), BETON, 0.04)
    # porte étanche, auvent, lampe, bandes, palier en caillebotis et deux marches
    porte_legere(Pc, (0, -3.04, 0.2), (0, -1, 0), (-1, 0, 0))
    Pc.boite((0, -3.2, 2.95), (0.56, 0.16, 0.12), LAMPE, 0.0)
    Pc.boite((0, -3.75, 3.35), (2.6, 1.5, 0.1), SOMBRE, 0.015)
    for s in (-1, 1): Pc.cyl((s * 1.15, -3.05, 3.0), (s * 1.15, -4.4, 3.32), 0.035, SOMBRE, 6, 0.0)
    Pc.boite((0, -3.75, 0.17), (2.4, 1.4, 0.06), GRILLE, 0.0)
    Pc.boite((0, -3.75, 0.08), (2.4, 1.4, 0.12), SOMBRE, 0.01)
    Pc.boite((0, -4.6, 0.04), (2.0, 0.4, 0.08), BETON, 0.01)
    for s in (-1, 1):                                                        # bornes de protection
        Pc.cyl((s * 1.7, -4.4, 0.0), (s * 1.7, -4.4, 1.0), 0.11, ORANGE, 10)
        Pc.cyl((s * 1.7, -4.4, 1.0), (s * 1.7, -4.4, 1.06), 0.11, SOMBRE, 10, 0.0)
    hublot(Pc, (2.52, -1.9, 2.2), (1, 0, 0), boulons=False)
    hublot(Pc, (-2.52, -1.9, 2.2), (-1, 0, 0), boulons=False)
    # coffret, conduite qui entre dans le talus, plaque d'identification
    Pc.boite((-1.9, -3.08, 1.5), (0.6, 0.16, 0.8), PLAST, 0.02)
    Pc.cyl((-2.2, -3.0, 2.0), (-2.2, -3.0, 3.6), 0.04, SOMBRE, 6, 0.0)
    Pc.boite((1.6, -3.06, 2.5), (0.7, 0.05, 0.35), PLAST, 0.01)
    Pc.tube([(2.6, -2.2, 0.6), (2.75, -2.2, 0.6), (2.75, 2.8, 0.6)], 0.07, SOMBRE, 8)
    # toit : couche de régolithe retenue par une rive, qui rejoint le talus
    def cou(u, v):
        x = -2.4 + 4.8 * u; y = -2.7 + 6.2 * v
        b = (1 - (2 * u - 1) ** 6) * (1 - (2 * v - 1) ** 6 * (1 if v < 0.5 else 0))
        return (x, y, Hh + 0.2 + 0.55 * b ** 0.5 + 0.06 * noise.noise(V3((x, y, 3.3))))
    Pc.nappe(cou, 10, 12, REGO, ferme_u=False, nu_loin=3, nv_loin=3)
    Pc.boite((0, -2.85, Hh + 0.35), (5.1, 0.12, 0.3), SOMBRE, 0.01)
    def loin():
        Pc.boite((0, 0, Hh / 2 + 0.2), (W, L, Hh), PEINT, 0.0); Pc.boite((0, 0, -0.45), (W + 1.2, L + 0.6, 1.3), BETON, 0.0)
        Pc.boite((0, 0.1, Hh + 0.45), (W - 0.2, L - 0.4, 0.5), REGO, 0.0)
        Pc.boite((0, -3.06, 1.4), (1.3, 0.12, 2.4), SOMBRE, 0.0); Pc.boite((0, -3.2, 2.85), (0.6, 0.14, 0.12), LAMPE, 0.0)
        Pc.boite((0, -3.75, 3.35), (2.6, 1.5, 0.1), SOMBRE, 0.0)
    Pc.loin_simple(loin)
    return Pc.finir()

def event():
    Pc = P('urb_event')
    Pc.cyl((0, 0, -0.7), (0, 0, 1.9), 0.45, PEINT, 12, 0.0)
    Pc.anneau((0, 0, 0.9), (0, 0, 1), 0.43, 0.52, 0.12, SOMBRE, 12)
    Pc.cyl((0, 0, -0.05), (0, 0, 0.1), 0.75, SOMBRE, 12, 0.0)
    Pc.cyl((0, 0, 1.9), (0, 0, 2.05), 0.5, SOMBRE, 12, 0.0)
    Pc.cyl((0, 0, 2.05), (0, 0, 2.55), 0.82, SOMBRE, 12, 0.0, r2=0.12)
    for k in range(3):                                                     # haubans
        a = k * 2.094 + 0.2
        Pc.cyl((math.cos(a) * 0.45, math.sin(a) * 0.45, 1.5), (math.cos(a) * 2.2, math.sin(a) * 2.2, 0.0), 0.012, SOMBRE, 4, 0.0)
    Pc.boite((0.5, 0.0, 1.2), (0.12, 0.3, 0.4), PLAST, 0.01)
    def loin():
        Pc.cyl((0, 0, -0.7), (0, 0, 1.9), 0.45, PEINT, 6, 0.0); Pc.cyl((0, 0, 1.9), (0, 0, 2.55), 0.82, SOMBRE, 6, 0.0, r2=0.12)
    Pc.loin_simple(loin)
    return Pc.finir()

def radiateur_toit():
    Pc = P('urb_radiateur')
    R = Matrix.Rotation(0.35, 4, 'X')
    c = V3((0, 0, 1.0))
    Pc.boite(c, (5.0, 6.0, 0.06), SOMBRE, 0.01, R)
    for k in range(16): Pc.boite(c + R.to_3x3() @ V3((-2.35 + k * 0.313, 0, 0.06)), (0.05, 6.0, 0.1), PEINT, 0.0, R)
    for y in (-2.9, 2.9): Pc.boite(c + R.to_3x3() @ V3((0, y, 0.12)), (5.1, 0.16, 0.16), PEINT, 0.01, R)
    for sx in (-2.2, 0, 2.2):
        for sy in (-2.5, 2.5):
            p = c + R.to_3x3() @ V3((sx, sy, -0.05))
            Pc.cyl((p.x, p.y, -0.3), (p.x, p.y, p.z), 0.06, SOMBRE, 8, 0.0)
            Pc.boite((p.x, p.y, -0.25), (0.4, 0.4, 0.1), SOMBRE, 0.01)
    Pc.tube([(-2.6, -2.5, 0.2), (-3.0, -2.5, 0.2), (-3.0, 0, 0.2), (-3.0, 0, -0.4)], 0.08, PEINT, 10)
    def loin():
        Pc.boite(c, (5.0, 6.0, 0.16), PEINT, 0.0, R)
        for sy in (-2.5, 2.5): Pc.boite((0, sy, 0.3), (4.6, 0.12, 0.9), SOMBRE, 0.0)
    Pc.loin_simple(loin)
    return Pc.finir()

def puits():
    Pc = P('urb_puits')
    Pc.boite((0, 0, -0.3), (2.6, 2.6, 0.9), BETON, 0.04)
    Pc.boite((0, 0, 0.2), (2.3, 2.3, 0.14), SOMBRE, 0.02)
    # verrière en pyramide basse
    prof = [(-1.05, 0.0), (1.05, 0.0), (0.2, 0.55), (-0.2, 0.55)]
    Pc.prisme([(y, z) for y, z in prof], -1.05, 1.05, PUITS, 0.0)
    for x in (-1.05, 0, 1.05): Pc.cyl((x, -1.05, 0.28), (x, 0, 0.83), 0.03, SOMBRE, 6, 0.0); Pc.cyl((x, 1.05, 0.28), (x, 0, 0.83), 0.03, SOMBRE, 6, 0.0)
    Pc.cyl((-1.05, 0, 0.83), (1.05, 0, 0.83), 0.04, SOMBRE, 6, 0.0)
    Pc.boite((1.45, 0.6, 0.35), (0.3, 0.5, 0.4), PLAST, 0.02)
    def loin():
        Pc.boite((0, 0, -0.3), (2.6, 2.6, 0.9), BETON, 0.0); Pc.prisme([(y, z) for y, z in prof], -1.05, 1.05, PUITS, 0.0)
    Pc.loin_simple(loin)
    return Pc.finir()

def couloir():
    """Couloir couvert de 16 m : arc de tôle ondulée sous une couche de régolithe, cadres d'about en acier."""
    Pc = P('urb_couloir', seuil=3.0)
    L, r0, r1 = 16.0, 2.4, 3.0
    def dessus(u, v):
        a = math.pi * u; x = -L / 2 + L * v
        rr = r1 + 0.25 * noise.noise(V3((x * 0.4, a * 2, 1.7))) - 0.5 * smooth((abs(x) - (L / 2 - 1.2)) / 1.2)
        return (x, math.cos(a) * rr * 1.25, math.sin(a) * rr - 0.25)
    Pc.nappe(dessus, 16, 24, REGO, ferme_u=False, nu_loin=6, nv_loin=4)
    for x in (-L / 2, L / 2):
        s = 1 if x > 0 else -1
        Pc.anneau((x - s * 0.15, 0, 0), (1, 0, 0), r0, r0 + 0.35, 0.3, SOMBRE, 24)
        Pc.boite((x - s * 0.1, 0, r0 * 0.5), (0.1, r0 * 1.6, r0 * 0.9), TOLE, 0.0)
    Pc.boite((0, 0, -0.5), (L, 2 * r0 + 1, 1.0), BETON, 0.03)
    return Pc.finir()

# ---------------------------------------------------------------- coques de régolithe fritté
def coque(nom, R):
    Pc = P(nom, seuil=1.0, dens=3.0)
    nr = 24                                                                # nervures d'impression verticales
    def f(u, v):
        a = 2 * math.pi * u
        if v <= 0.04: z = -0.8 + (0.8) * (v / 0.04); rr = R + 0.15
        else:
            ph = (math.pi / 2) * (v - 0.04) / 0.96
            nerv = 0.12 * max(0.0, math.cos(nr * a / 2) ** 8) * (1 - smooth((ph - 0.7) / 0.5))
            rr = (R + nerv) * math.cos(ph); z = R * math.sin(ph)
            if ph > 1.45: rr = max(rr, 0.75)                                 # oculus au sommet
        return (math.cos(a) * rr, math.sin(a) * rr, z)
    Pc.nappe(f, nr * 3, 12, FRIT, nu_loin=16, nv_loin=5,
             garde=lambda u, v: v < 0.985)
    # semelle annulaire de béton
    Pc.anneau((0, 0, -0.6), (0, 0, 1), R - 0.3, R + 0.7, 0.9, BETON, 48, 0.03)
    # oculus : anneau d'acier, évent et feu
    Pc.anneau((0, 0, R - 0.05), (0, 0, 1), 0.55, 0.95, 0.25, SOMBRE, 20)
    Pc.cyl((0, 0, R - 0.5), (0, 0, R + 1.9), 0.4, PEINT, 14)
    Pc.cyl((0, 0, R + 1.9), (0, 0, R + 2.3), 0.62, SOMBRE, 14, 0.01, r2=0.1)
    # hublots (trois, aux angles des petits hublots d'origine), au tiers de la hauteur
    for j in range(3):
        al = 1.2 + j * 1.3                                                 # depuis l'entrée (−Y), vers +X
        d = V3((math.sin(al), -math.cos(al), 0))
        z = R * 0.3; rr = math.sqrt(R * R - z * z)
        n = V3((d.x * rr, d.y * rr, z)).normalized()
        hublot(Pc, V3((d.x * rr, d.y * rr, z)) + n * 0.05, n, 0.32, boulons=False)
    # conduite et coffret au pied, côté entrée
    Pc.boite((R * 0.55, -R * 0.83, 0.9), (0.8, 0.3, 1.2), PLAST, 0.02)
    o = Pc.finir()
    uv_coque(nom, R)
    return o

def uv_coque(nom, R):
    """UV du fritté : u = azimut × rayon (arrondi à un nombre entier de répétitions de 2 m), v = hauteur : les couches
    d'impression restent horizontales, en anneaux concentriques vers le sommet."""
    per = max(1, round(2 * math.pi * R / 2.0)) * 2.0
    for o in C.PIECES[nom]:
        me = o.data; uvl = me.uv_layers[0]
        idx = next((i for i, s in enumerate(o.material_slots) if s.name == FRIT), None)
        if idx is None: continue
        for p in me.polygons:
            if p.material_index != idx: continue
            ac = math.atan2(p.center.y, p.center.x)
            for li in p.loop_indices:
                co = me.vertices[me.loops[li].vertex_index].co
                a = math.atan2(co.y, co.x)
                if a - ac > math.pi: a -= 2 * math.pi
                if ac - a > math.pi: a += 2 * math.pi
                uvl.data[li].uv = (a / (2 * math.pi) * per, co.z)

# ---------------------------------------------------------------- cour encaissée
def cour():
    Pc = P('urb_cour', seuil=3.0, dens=3.0, garde=(REGO, VERRE))
    S = 26.0; e0, e1, e2 = 8.5, 10.2, 13.6                                 # nu intérieur, crête, pied
    def f(x, y):
        m = (abs(x) ** 8 + abs(y) ** 8) ** (1 / 8)
        if m <= e1: z = 5.6
        else: z = 5.6 * (1 - smooth((m - e1) / (e2 - e1))) - 0.8 * smooth((m - e2) / 0.6)
        q = V3((x * 0.3, y * 0.3, 7.7))
        return z + 0.18 * noise.noise(q) * smooth((m - e1) / 1.0) + 0.06 * noise.noise(q * 3)
    xs = lisse_pas(-14.2, -e0, 0.75)[:-1] + lisse_pas(-e0, e0, 0.85) + lisse_pas(e0, 14.2, 0.75)[1:]
    xl = [-14.2, -11.5, -e0, -4.0, 0.0, 4.0, e0, 11.5, 14.2]
    Pc.champ(xs, xs, f, REGO, garde=lambda x, y: max(abs(x), abs(y)) > e0, xs_loin=xl, ys_loin=xl)
    # murs de soutènement intérieurs (béton), couronnement
    for k in range(4):
        R = Matrix.Rotation(k * math.pi / 2, 4, 'Z')
        Pc.boite(R @ V3((0, e0 - 0.2, 2.75)), (2 * e0, 0.4, 5.9), BETON, 0.0, R)
        Pc.boite(R @ V3((0, e0 - 0.1, 5.65)), (2 * e0 + 0.4, 0.8, 0.2), SOMBRE, 0.0, R)
    # sol dallé, bacs de culture, allées, arbustes
    Pc.boite((0, 0, -0.2), (2 * e0, 2 * e0, 0.5), DALLE, 0.0)
    for sx in (-1, 1):
        for sy in (-1, 1):
            Pc.boite((sx * 4.2, sy * 4.2, 0.35), (6.2, 6.2, 0.7), BETON, 0.0)
            Pc.boite((sx * 4.2, sy * 4.2, 0.72), (5.8, 5.8, 0.08), CULT, 0.0)
            for i in range(3):
                Pc.sphere((sx * 4.2 + rng.uniform(-2, 2), sy * 4.2 + rng.uniform(-2, 2), 1.1), (0.7, 0.7, 0.55), VEG, 8, 5)
    Pc.cyl((0, 0, 0.0), (0, 0, 0.6), 1.2, BETON, 20)
    Pc.sphere((0, 0, 1.9), (1.6, 1.6, 1.5), VEG, 12, 8)
    # verrière : vitrage, cadre de poutres, poteaux aux angles
    Pc.boite((0, 0, 5.75), (2 * e0 + 0.6, 2 * e0 + 0.6, 0.06), VERRE, 0.0)
    for k in range(-3, 4):
        t = k * e0 / 3
        Pc.boite((t, 0, 5.62), (0.16, 2 * e0, 0.22), SOMBRE, 0.0)
        Pc.boite((0, t, 5.62), (2 * e0, 0.16, 0.22), SOMBRE, 0.0)
    for sx in (-1, 1):
        for sy in (-1, 1): Pc.cyl((sx * (e0 - 0.6), sy * (e0 - 0.6), 0.0), (sx * (e0 - 0.6), sy * (e0 - 0.6), 5.5), 0.14, SOMBRE, 8)
    # porte du sas d'accès dans le mur −Y, lampe
    porte(Pc, (0, -e0 + 0.02, 0.05), (0, 1, 0), (1, 0, 0))
    lampe_murale(Pc, (-3.0, -e0 + 0.02, 3.6), (0, 1, 0), (1, 0, 0))
    lampe_murale(Pc, (3.0, e0 - 0.02, 3.6), (0, -1, 0), (-1, 0, 0))
    return Pc.finir()

# ---------------------------------------------------------------- plateforme technique
def plateforme():
    Pc = P('urb_plateforme', seuil=0.6, dens=2.5, garde=(ROUGE,))
    Pc.boite((0, 0, -0.2), (18, 12, 2.0), BETON, 0.05)                     # dalle (dessus à 0,8)
    Pc.boite((0, 0, 0.82), (17.2, 11.2, 0.04), GRILLE, 0.0)
    for x in (-5, 0, 5):                                                   # panneaux radiateurs verticaux
        Pc.boite((x, 0, 3.5), (0.12, 8.0, 5.0), SOMBRE, 0.01)
        for k in range(14):
            Pc.boite((x, -3.6 + k * 0.554, 3.5), (0.32, 0.06, 4.9), PEINT, 0.0)
        Pc.boite((x, 0, 6.05), (0.3, 8.2, 0.14), SOMBRE, 0.01); Pc.boite((x, 0, 0.98), (0.4, 8.2, 0.3), SOMBRE, 0.01)
        for y in (-3.8, 3.8): Pc.cyl((x, y, 0.8), (x, y, 6.1), 0.08, SOMBRE, 8)
        Pc.tube([(x, -4.1, 6.0), (x, -4.6, 6.0), (x, -4.6, 1.2), (x + 2.5 * (1 if x < 4 else -1), -4.6, 1.2)], 0.09, ORANGE, 10)
    Pc.boite((0, -4.5, 2.0), (4.0, 2.0, 2.4), PEINT, 0.04)                 # armoire
    for k in range(3): Pc.boite((-1.3 + k * 1.3, -5.52, 2.0), (1.1, 0.04, 2.1), SOMBRE, 0.0)
    Pc.boite((0, -4.5, 3.28), (4.3, 2.3, 0.16), SOMBRE, 0.02)
    lampe_murale(Pc, (1.6, -5.5, 2.9), (0, -1, 0), (1, 0, 0), 0.4)
    # mât à feu rouge
    Pc.cyl((0, 4, 0.8), (0, 4, 14.0), 0.2, PEINT, 10)
    for z in (4, 7.5, 11): Pc.cyl((0, 4, z), (0, 4, z + 0.8), 0.22, ORANGE, 10, 0.0)
    Pc.cyl((0, 4, 14.0), (0, 4, 14.5), 0.3, ROUGE, 10, 0.0)
    for k in range(3):
        a = k * 2.094 + 0.5
        Pc.cyl((math.cos(a) * 0.2, 4 + math.sin(a) * 0.2, 10), (math.cos(a) * 3.8, 4 + math.sin(a) * 3.0, 0.85), 0.012, SOMBRE, 4, 0.0)
    # garde-corps, escalier d'accès
    for sy in (-1, 1):
        Pc.boite((0, sy * 5.9, 1.35), (17.6, 0.04, 0.9), GARDE, 0.0)
        Pc.cyl((-8.8, sy * 5.9, 1.85), (8.8, sy * 5.9, 1.85), 0.035, SOMBRE, 6, 0.0)
    for sx in (-1, 1):
        Pc.boite((sx * 8.9, 0, 1.35), (0.04, 11.6, 0.9), GARDE, 0.0)
        Pc.cyl((sx * 8.9, -5.9, 1.85), (sx * 8.9, 5.9, 1.85), 0.035, SOMBRE, 6, 0.0)
    for k in range(4): Pc.boite((9.3 + k * 0.28, -2.0, 0.65 - k * 0.2), (0.3, 1.2, 0.05), GRILLE, 0.0)
    def loin():
        Pc.boite((0, 0, -0.2), (18, 12, 2.0), BETON, 0.0)
        for x in (-5, 0, 5): Pc.boite((x, 0, 3.5), (0.4, 8.0, 5.0), PEINT, 0.0)
        Pc.boite((0, -4.5, 2.0), (4.0, 2.0, 2.4), PEINT, 0.0); Pc.cyl((0, 4, 0.8), (0, 4, 14.0), 0.2, ORANGE, 6, 0.0)
        Pc.boite((0, 4, 14.2), (0.5, 0.5, 0.5), ROUGE, 0.0)
    Pc.loin_simple(loin)
    return Pc.finir()

# ---------------------------------------------------------------- ateliers et hangars
def ossature(Pc, W, D, Hm, pas=6.0, mat=TOLE):
    """Murs de bardage sur poteaux apparents, soubassement de béton, acrotère : W en X, D en Y, Hm de haut."""
    Pc.boite((0, 0, -0.35), (W + 0.6, D + 0.6, 1.3), BETON, 0.04)          # soubassement (sous le sol à −1)
    for (cx, cy, lx, ly) in ((0, -D / 2, W, 0.2), (0, D / 2, W, 0.2), (-W / 2, 0, 0.2, D), (W / 2, 0, 0.2, D)):
        Pc.boite((cx, cy, 0.3 + (Hm - 0.3) / 2), (lx, ly, Hm - 0.3), mat, 0.02)
    n = max(1, round(W / pas))
    for i in range(n + 1):
        x = -W / 2 + W * i / n
        for sy in (-1, 1): Pc.boite((x, sy * (D / 2 + 0.12), Hm / 2), (0.3, 0.26, Hm + 0.1), SOMBRE, 0.0)
    m = max(1, round(D / pas))
    for j in range(m + 1):
        y = -D / 2 + D * j / m
        for sx in (-1, 1): Pc.boite((sx * (W / 2 + 0.12), y, Hm / 2), (0.26, 0.3, Hm + 0.1), SOMBRE, 0.0)
    for sy in (-1, 1): Pc.boite((0, sy * (D / 2 + 0.1), Hm + 0.25), (W + 0.5, 0.4, 0.5), PEINT, 0.0)
    for sx in (-1, 1): Pc.boite((sx * (W / 2 + 0.1), 0, Hm + 0.25), (0.4, D + 0.5, 0.5), PEINT, 0.0)

def toit_regolithe(Pc, W, D, z0, ep=0.9):
    """Couche de régolithe sur la toiture (protection contre les radiations), bombée, retenue par l'acrotère."""
    def f(u, v):
        x = -W / 2 + 0.2 + (W - 0.4) * u; y = -D / 2 + 0.2 + (D - 0.4) * v
        b = (1 - (2 * u - 1) ** 8) * (1 - (2 * v - 1) ** 8)
        return (x, y, z0 + ep * b ** 0.5 + 0.12 * noise.noise(V3((x * 0.3, y * 0.3, 5.3))) * b)
    Pc.nappe(f, max(4, int(W / 1.2)), max(4, int(D / 1.2)), REGO, ferme_u=False, nu_loin=4, nv_loin=3)

def atelier_A():
    Pc = P('urb_atelier_A', seuil=0.8, dens=3.0, garde=(REGO,))
    W, D, Hm = 20.0, 12.0, 7.0
    ossature(Pc, W, D, Hm, 5.0)
    toit_regolithe(Pc, W, D, Hm - 0.1)
    rideau(Pc, -3.0, -D / 2 - 0.1, 7.0, 5.5)
    porte(Pc, (5.5, -D / 2 - 0.1, 0.05), (0, -1, 0), (-1, 0, 0))
    # appentis latéral : bouteilles de gaz sous auvent
    Pc.boite((W / 2 + 1.6, 0, 3.2), (3.2, 7.0, 0.12), SOMBRE, 0.015)
    for y in (-3.3, 3.3): Pc.cyl((W / 2 + 3.0, y, 0.0), (W / 2 + 3.0, y, 3.2), 0.09, SOMBRE, 8)
    for k in range(6): Pc.cyl((W / 2 + 1.0 + (k % 2) * 0.55, -2.4 + k * 0.9, 0.0), (W / 2 + 1.0 + (k % 2) * 0.55, -2.4 + k * 0.9, 1.7), 0.24, PEINT if k % 3 else ORANGE, 12)
    Pc.boite((W / 2 + 1.3, 0, 0.05), (2.6, 6.6, 0.1), BETON, 0.01)
    # toit : extracteurs, antenne ; façade : coffret, conduites
    for x in (-6, 2): Pc.boite((x, 2.0, Hm + 0.9), (1.4, 1.4, 1.0), PEINT, 0.04); Pc.cyl((x, 2.0, Hm + 1.4), (x, 2.0, Hm + 1.55), 0.55, SOMBRE, 14, 0.0)
    Pc.cyl((8, 4, Hm + 0.5), (8, 4, Hm + 4.5), 0.05, SOMBRE, 6, 0.0)
    Pc.boite((-8.5, -D / 2 - 0.18, 2.0), (0.9, 0.3, 1.2), PLAST, 0.02)
    Pc.cyl((-9.2, -D / 2 - 0.25, 0.0), (-9.2, -D / 2 - 0.25, Hm), 0.07, SOMBRE, 8)
    def loin():
        Pc.boite((0, 0, (Hm - 1.0) / 2), (W, D, Hm + 1.0), TOLE, 0.0); Pc.boite((0, 0, Hm + 0.35), (W - 0.6, D - 0.6, 0.9), REGO, 0.0)
        Pc.boite((-3.0, -D / 2 - 0.1, 2.75), (7.0, 0.2, 5.5), RIDEAU, 0.0); Pc.boite((-3.0, -D / 2 - 0.25, 6.8), (2.2, 0.3, 0.15), LAMPE, 0.0)
        Pc.boite((W / 2 + 1.6, 0, 1.6), (3.0, 7.0, 3.2), SOMBRE, 0.0)
    Pc.loin_simple(loin)
    return Pc.finir()

def atelier_B():
    Pc = P('urb_atelier_B', seuil=0.8, dens=4.5, garde=(REGO,))
    W, D, Hm = 30.0, 16.0, 9.0
    ossature(Pc, W, D, Hm, 6.0, NERV)
    # toiture à deux pans très faibles, couverte de régolithe
    prof = [(-D / 2 - 0.3, Hm), (D / 2 + 0.3, Hm), (D / 2 + 0.3, Hm + 0.2), (0, Hm + 1.3), (-D / 2 - 0.3, Hm + 0.2)]
    Pc.prisme(prof, -W / 2 - 0.3, W / 2 + 0.3, SOMBRE, 0.0)
    def f(u, v):
        x = -W / 2 + 0.1 + (W - 0.2) * u; y = -D / 2 + (D) * v
        z = Hm + 0.2 + 1.1 * (1 - abs(2 * v - 1)) + 0.6 * (1 - (2 * u - 1) ** 8) * (1 - (2 * v - 1) ** 6) ** 0.5
        return (x, y, z + 0.1 * noise.noise(V3((x * 0.3, y * 0.3, 2.2))))
    Pc.nappe(f, 24, 12, REGO, ferme_u=False, nu_loin=5, nv_loin=4)
    for x in (-5.5, 5.5): rideau(Pc, x, -D / 2 - 0.1, 7.0, 5.5)
    porte(Pc, (-12.5, -D / 2 - 0.1, 0.05), (0, -1, 0), (-1, 0, 0))
    porte(Pc, (W / 2 + 0.1, 4.0, 0.05), (1, 0, 0), (0, 1, 0))
    # bande d'éclairage zénithal sur le flanc +Y, gaines, coffrets
    for k in range(5): Pc.boite((-12 + k * 6, D / 2 + 0.12, Hm - 1.2), (4.2, 0.1, 0.9), HUBLOT, 0.0)
    Pc.boite((0, D / 2 + 0.6, Hm - 2.4), (W - 2, 0.5, 0.5), SOMBRE, 0.02)
    Pc.boite((12.6, -D / 2 - 0.2, 2.2), (1.6, 0.4, 2.0), PEINT, 0.03)
    Pc.tube([(13.5, -D / 2 - 0.3, 3.2), (13.5, -D / 2 - 0.3, Hm + 0.4), (13.5, -D / 2 + 1.0, Hm + 1.0)], 0.1, ORANGE, 10)
    def loin():
        Pc.boite((0, 0, (Hm - 1.0) / 2), (W, D, Hm + 1.0), TOLE, 0.0)
        Pc.prisme([(-D / 2, Hm), (D / 2, Hm), (0, Hm + 1.9)], -W / 2, W / 2, REGO, 0.0)
        for x in (-5.5, 5.5): Pc.boite((x, -D / 2 - 0.1, 2.75), (7.0, 0.2, 5.5), RIDEAU, 0.0); Pc.boite((x, -D / 2 - 0.25, 6.8), (2.2, 0.3, 0.15), LAMPE, 0.0)
    Pc.loin_simple(loin)
    return Pc.finir()

def hangar_C():
    Pc = P('urb_hangar_C', seuil=0.9, dens=5.0, garde=(REGO,))
    W, D, Hm = 38.0, 20.0, 12.0
    ossature(Pc, W, D, Hm, 6.33, TOLE)
    toit_regolithe(Pc, W, D, Hm - 0.1, 1.2)
    for x in (-12.0, 0.0, 12.0): rideau(Pc, x, -D / 2 - 0.1, 8.5, 7.5)
    porte(Pc, (-17.2, -D / 2 - 0.1, 0.05), (0, -1, 0), (-1, 0, 0))
    # contreforts sur les longs pans, radiateurs de toiture, pont roulant sortant au pignon +X
    for x in (-15.8, -9.5, -3.2, 3.2, 9.5, 15.8):
        Pc.prisme([(D / 2 + 0.25, 0.0), (D / 2 + 1.6, 0.0), (D / 2 + 0.25, Hm - 1.0)], x - 0.25, x + 0.25, SOMBRE, 0.02)
    Rr = Matrix.Rotation(0.5, 4, 'X')
    for x in (-10, 0, 10):
        Pc.boite((x, 4.5, Hm + 2.0), (8.0, 4.5, 0.08), SOMBRE, 0.01, Rr)
        for k in range(16): Pc.boite((x - 3.6 + k * 0.48, 4.5, Hm + 2.0) , (0.05, 4.4, 0.16), PEINT, 0.0, Rr)
        for sx in (-3.5, 3.5): Pc.cyl((x + sx, 3.2, Hm + 0.8), (x + sx, 3.2, Hm + 1.4), 0.06, SOMBRE, 6, 0.0); Pc.cyl((x + sx, 5.9, Hm + 0.8), (x + sx, 5.9, Hm + 2.6), 0.06, SOMBRE, 6, 0.0)
    Pc.boite((W / 2 + 2.5, 0, Hm - 1.2), (5.0, 0.6, 0.8), ORANGE, 0.02)
    for y in (-2.0, 2.0): Pc.cyl((W / 2 + 4.6, y, 0.0), (W / 2 + 4.6, y, Hm - 1.6), 0.18, SOMBRE, 8)
    Pc.boite((W / 2 + 2.5, 0, Hm - 1.65), (5.0, 4.4, 0.3), SOMBRE, 0.02)
    Pc.boite((-W / 2 - 1.0, -4, 1.6), (1.6, 3.0, 3.2), PEINT, 0.04)          # groupe électrogène
    for k in range(3): Pc.boite((-W / 2 - 1.82, -5 + k, 1.8), (0.04, 0.7, 2.6), SOMBRE, 0.0)
    def loin():
        Pc.boite((0, 0, (Hm - 1.0) / 2), (W, D, Hm + 1.0), TOLE, 0.0); Pc.boite((0, 0, Hm + 0.45), (W - 0.6, D - 0.6, 1.1), REGO, 0.0)
        for x in (-12.0, 0.0, 12.0): Pc.boite((x, -D / 2 - 0.1, 3.75), (8.5, 0.2, 7.5), RIDEAU, 0.0); Pc.boite((x, -D / 2 - 0.25, 8.8), (2.4, 0.3, 0.15), LAMPE, 0.0)
        for x in (-10, 0, 10): Pc.boite((x, 4.5, Hm + 2.0), (8.0, 4.5, 0.12), PEINT, 0.0, Rr)
        Pc.boite((W / 2 + 2.5, 0, Hm - 1.4), (5.0, 4.4, 0.6), ORANGE, 0.0)
    Pc.loin_simple(loin)
    return Pc.finir()

def hangar_D():
    """Hangar en arc (tôle ondulée sur fermes cintrées), à demi couvert de régolithe, pignons en −Y et +Y."""
    Pc = P('urb_hangar_D', seuil=0.8, dens=3.0, garde=(REGO,))
    Rr, D = 8.0, 14.0
    def arc(u, v, r):
        a = math.pi * u; return (math.cos(a) * r, -D / 2 + D * v, math.sin(a) * r * 0.95)
    Pc.nappe(lambda u, v: arc(u, v, Rr), 32, 10, TOLE, ferme_u=False, nu_loin=10, nv_loin=2)
    def couv(u, v):
        x, y, z = arc(u, v, Rr + 0.6)
        b = smooth(min(u, 1 - u) / 0.25)
        k = 1 - smooth((abs(y) - (D / 2 - 2.0)) / 2.0)
        z = z * (0.55 + 0.45 * b) - 0.3 + 0.15 * noise.noise(V3((x * 0.3, y * 0.3, 9.1)))
        return (x * (1.0 + 0.12 * (1 - b)), y, z * (0.2 + 0.8 * k) + 0.3)
    Pc.nappe(couv, 24, 12, REGO, ferme_u=False, nu_loin=8, nv_loin=3, garde=lambda u, v: True)
    for k in range(5):                                                     # fermes cintrées apparentes
        y = -D / 2 + 0.2 + k * (D - 0.4) / 4
        Pc.anneau((0, y, 0), (0, 1, 0), Rr - 0.05, Rr + 0.15, 0.25, SOMBRE, 32)
    Pc.boite((0, 0, -0.5), (2 * Rr + 1.2, D + 0.8, 1.2), BETON, 0.04)
    # pignons : bandes horizontales qui suivent l'arc
    for s in (-1, 1):
        for i in range(8):
            z0, z1 = i * Rr * 0.95 / 8, (i + 1) * Rr * 0.95 / 8
            w = 2 * Rr * math.sqrt(max(0.0, 1 - ((z0 + z1) / 2 / (Rr * 0.95)) ** 2))
            Pc.boite((0, s * (D / 2 - 0.1), (z0 + z1) / 2), (w, 0.2, z1 - z0), PEINT if s < 0 else TOLE, 0.0)
    rideau(Pc, 0, -D / 2 - 0.2, 7.0, 5.5)
    porte(Pc, (5.0, -D / 2 - 0.2, 0.05), (0, -1, 0), (-1, 0, 0))
    hublot(Pc, (-5.0, -D / 2 - 0.22, 3.0), (0, -1, 0), 0.35)
    Pc.cyl((0, D / 2 + 0.2, 3.0), (0, D / 2 + 1.4, 3.0), 0.5, PEINT, 14)
    Pc.cyl((0, D / 2 + 1.4, 3.0), (0, D / 2 + 1.6, 3.0), 0.7, SOMBRE, 14, 0.01)
    def loin():
        Pc.nappe(lambda u, v: arc(u, v, Rr), 8, 1, TOLE, ferme_u=False, nu_loin=8, nv_loin=1)
        Pc.nappe(couv, 8, 3, REGO, ferme_u=False, nu_loin=8, nv_loin=3)
        for sgn in (-1, 1):
            for i in range(3):
                z0, z1 = i * Rr * 0.95 / 3, (i + 1) * Rr * 0.95 / 3
                w = 2 * Rr * math.sqrt(max(0.0, 1 - ((z0 + z1) / 2 / (Rr * 0.95)) ** 2))
                Pc.boite((0, sgn * (D / 2 - 0.1), (z0 + z1) / 2), (w, 0.2, z1 - z0), PEINT if sgn < 0 else TOLE, 0.0)
        Pc.boite((0, -D / 2 - 0.25, 2.75), (7.0, 0.2, 5.5), RIDEAU, 0.0); Pc.boite((0, -D / 2 - 0.4, 6.8), (2.2, 0.3, 0.15), LAMPE, 0.0)
    Pc.loin_simple(loin)
    return Pc.finir()

# ---------------------------------------------------------------- réservoir vertical
def cuve():
    Pc = P('urb_cuve', seuil=0.9, dens=3.5)
    R, Hh = 4.5, 9.0
    Pc.cyl((0, 0, 0.3), (0, 0, Hh), R, PEINT, 24, 0.0, caps=False)
    Pc.sphere((0, 0, Hh), (R, R, R * 0.4), PEINT, 24, 8, forme=lambda p: V3((p.x, p.y, max(p.z, 0.0))))
    for z in (2.4, 4.6, 6.8): Pc.anneau((0, 0, z), (0, 0, 1), R - 0.02, R + 0.08, 0.14, SOMBRE, 40)
    Pc.anneau((0, 0, 0.3), (0, 0, 1), R - 0.02, R + 0.12, 0.3, SOMBRE, 40)
    Pc.cyl((0, 0, -0.8), (0, 0, 0.3), R + 0.5, BETON, 40, 0.03)
    for k in range(8):                                                     # chaises d'ancrage
        a = k * math.pi / 4
        Pc.boite((math.cos(a) * (R + 0.2), math.sin(a) * (R + 0.2), 0.7), (0.4, 0.12, 0.8), SOMBRE, 0.01, Matrix.Rotation(a, 4, 'Z'))
    # échelle à crinoline jusqu'au toit, garde-corps, trou d'homme
    a0 = -2.2; d = V3((math.cos(a0), math.sin(a0), 0)); t = V3((-d.y, d.x, 0))
    for s in (-1, 1): Pc.cyl(d * (R + 0.35) + t * s * 0.25 + V3((0, 0, 0.3)), d * (R + 0.35) + t * s * 0.25 + V3((0, 0, Hh + 1.2)), 0.03, SOMBRE, 6, 0.0)
    for z in np.arange(0.6, Hh + 1.0, 0.5): Pc.cyl(d * (R + 0.35) + t * -0.25 + V3((0, 0, z)), d * (R + 0.35) + t * 0.25 + V3((0, 0, z)), 0.015, SOMBRE, 4, 0.0)
    for z in np.arange(2.6, Hh + 1.2, 1.5): Pc.anneau(d * (R + 0.7) + V3((0, 0, z)), (0, 0, 1), 0.36, 0.4, 0.04, SOMBRE, 12)
    for k in range(10):
        a = a0 + (k - 4.5) * 0.12
        p0 = V3((math.cos(a) * (R * 0.9), math.sin(a) * (R * 0.9), Hh + 0.2))
        Pc.cyl(p0, p0 + V3((0, 0, 1.0)), 0.025, SOMBRE, 4, 0.0)
    Pc.cyl((math.cos(a0 - 0.54) * R * 0.9, math.sin(a0 - 0.54) * R * 0.9, Hh + 1.2), (math.cos(a0 + 0.54) * R * 0.9, math.sin(a0 + 0.54) * R * 0.9, Hh + 1.2), 0.03, SOMBRE, 6, 0.0)
    Pc.cyl((0, 0, Hh + R * 0.38), (0, 0, Hh + R * 0.46), 0.5, SOMBRE, 14, 0.01)
    Pc.cyl((R - 0.05, 0, 1.2), (R + 0.35, 0, 1.2), 0.45, SOMBRE, 16, 0.01)
    # piquages et vannes en pied
    Pc.tube([(0, -R + 0.05, 0.8), (0, -R - 1.0, 0.8), (0, -R - 1.0, -0.4)], 0.16, PEINT, 12)
    Pc.cyl((0, -R - 0.5, 0.8), (0, -R - 0.65, 0.8), 0.26, SOMBRE, 12, 0.0)
    Pc.cyl((0, -R - 0.58, 0.8), (0, -R - 0.58, 1.3), 0.04, SOMBRE, 6, 0.0)
    Pc.cyl((-0.25, -R - 0.58, 1.3), (0.25, -R - 0.58, 1.3), 0.03, ORANGE, 6, 0.0)
    Pc.boite((1.6, -R + 0.25, 3.0), (1.4, 0.06, 0.6), PLAST, 0.0, Matrix.Rotation(-0.35, 4, 'Z'))
    def loin():
        Pc.cyl((0, 0, 0.3), (0, 0, Hh), R, PEINT, 30, 0.0, caps=False)
        Pc.sphere((0, 0, Hh), (R, R, R * 0.4), PEINT, 30, 6, forme=lambda p: V3((p.x, p.y, max(p.z, 0.0))))
        Pc.cyl((0, 0, -0.8), (0, 0, 0.3), R + 0.5, BETON, 30, 0.0)
        Pc.boite(d * (R + 0.45) + V3((0, 0, (Hh + 1.2) / 2)), (0.6, 0.6, Hh + 1.2), SOMBRE, 0.0, Matrix.Rotation(a0, 4, 'Z'))
    Pc.loin_simple(loin)
    return Pc.finir()

# ---------------------------------------------------------------- racks de tuyauteries et conduites
def rack_portique():
    Pc = P('urb_rack_portique', seuil=0.3)
    for s in (-1, 1):
        Pc.boite((0, s * 1.35, -2.45), (0.3, 0.3, 4.9), SOMBRE, 0.01)      # poteaux (du dessus de la traverse au sol)
        Pc.boite((0, s * 1.35, -4.85), (0.7, 0.7, 0.1), SOMBRE, 0.01)
        Pc.boite((0, s * 1.35, -5.15), (1.0, 1.0, 0.5), BETON, 0.02)
        Pc.cyl((0, s * 1.35, -0.9), (0, s * 0.35, -0.2), 0.05, SOMBRE, 6, 0.0)
    Pc.boite((0, 0, -0.15), (0.3, 3.3, 0.3), SOMBRE, 0.01)                 # traverse haute
    Pc.boite((0, 0, -2.25), (0.25, 3.0, 0.25), SOMBRE, 0.01)               # traverse du chemin de câbles
    def loin():
        for sgn in (-1, 1): Pc.boite((0, sgn * 1.35, -2.45), (0.3, 0.3, 4.9), SOMBRE, 0.0)
        Pc.boite((0, 0, -0.15), (0.3, 3.3, 0.3), SOMBRE, 0.0)
    Pc.loin_simple(loin)
    return Pc.finir()

def rack_tubes():
    Pc = P('urb_rack_tubes', seuil=0.5)
    for y, m in ((-0.85, PEINT), (0.0, ORANGE), (0.85, PEINT)):
        Pc.cyl((-4.0, y, 0.38), (4.0, y, 0.38), 0.35, m, 12, 0.0, caps=False)
        Pc.anneau((-3.95, y, 0.38), (1, 0, 0), 0.34, 0.47, 0.1, SOMBRE, 12)
        Pc.boite((0, y, 0.04), (0.3, 0.4, 0.1), SOMBRE, 0.0)                # patin
    Pc.boite((0, 0, -1.95), (8.0, 2.4, 0.08), GRILLE, 0.0)                # chemin de câbles
    for s in (-1, 1): Pc.boite((0, s * 1.2, -1.85), (8.0, 0.05, 0.18), SOMBRE, 0.0)
    for k in range(3): Pc.cyl((-4.0, -0.6 + k * 0.35, -1.82), (4.0, -0.6 + k * 0.35, -1.82), 0.06, CAOUT, 6, 0.0)
    def loin():
        for y, m in ((-0.85, PEINT), (0.0, ORANGE), (0.85, PEINT)): Pc.cyl((-4.0, y, 0.38), (4.0, y, 0.38), 0.35, m, 18, 0.0, caps=False)
        Pc.boite((0, 0, -1.9), (8.0, 2.4, 0.2), SOMBRE, 0.0)
    Pc.loin_simple(loin)
    return Pc.finir()

def conduite_support():
    Pc = P('urb_conduite_support', seuil=0.3)
    Pc.boite((0, 0, -0.3), (1.2, 2.6, 0.8), BETON, 0.03)
    Pc.boite((0, 0, 0.55), (0.3, 0.3, 0.9), SOMBRE, 0.01)
    Pc.boite((0, 0, 1.15), (0.4, 3.2, 0.3), SOMBRE, 0.01)
    for s in (-1, 1):
        Pc.boite((0, s * 0.8, 1.33), (0.5, 0.9, 0.06), SOMBRE, 0.0)
        Pc.cyl((0, s * 0.35, 1.3), (0, s * 1.25, 1.3), 0.05, SOMBRE, 6, 0.0)
        Pc.cyl((0, s * 1.4, 0.7), (0, s * 1.4, 1.3), 0.05, SOMBRE, 6, 0.0)
    def loin():
        Pc.boite((0, 0, 0.6), (0.4, 0.4, 1.2), SOMBRE, 0.0); Pc.boite((0, 0, 1.2), (0.4, 3.2, 0.3), SOMBRE, 0.0)
    Pc.loin_simple(loin)
    return Pc.finir()

def conduite_tubes():
    Pc = P('urb_conduite_tubes', seuil=0.5)
    for y, m in ((-0.8, PEINT), (0.8, ORANGE)):
        Pc.cyl((0.0, y, 1.9), (12.0, y, 1.9), 0.45, m, 12, 0.0, caps=False)
        Pc.anneau((0.15, y, 1.9), (1, 0, 0), 0.44, 0.58, 0.14, SOMBRE, 12)
        Pc.anneau((6.0, y, 1.9), (1, 0, 0), 0.44, 0.48, 0.1, SOMBRE, 12, 0.0)
    def loin():
        for y, m in ((-0.8, PEINT), (0.8, ORANGE)): Pc.cyl((0.0, y, 1.9), (12.0, y, 1.9), 0.45, m, 18, 0.0, caps=False)
    Pc.loin_simple(loin)
    return Pc.finir()

# ---------------------------------------------------------------- réverbère
def reverbere():
    Pc = P('urb_reverbere', seuil=0.4)
    Pc.cyl((0, 0, -0.5), (0, 0, 0.25), 0.35, BETON, 10, 0.02)
    Pc.cyl((0, 0, 0.25), (0, 0, 7.0), 0.13, PEINT, 10, 0.0, r2=0.08)
    Pc.cyl((0, 0, 0.25), (0, 0, 0.9), 0.15, BANDES, 10, 0.0)
    Pc.tube([(0, 0, 6.8), (0, -0.6, 7.25), (0, -1.3, 7.3)], 0.05, PEINT, 8)
    Pc.boite((0, -1.4, 7.25), (0.5, 0.95, 0.22), SOMBRE, 0.03)
    Pc.boite((0, -1.4, 7.13), (0.36, 0.75, 0.03), LAMPE, 0.0)
    Pc.boite((0.16, 0.0, 1.5), (0.14, 0.26, 0.5), PEINT, 0.01)
    def loin():
        Pc.cyl((0, 0, 0.0), (0, 0, 7.0), 0.13, PEINT, 6, 0.0, caps=False); Pc.boite((0, -0.7, 7.25), (0.3, 1.6, 0.2), SOMBRE, 0.0)
        Pc.boite((0, -1.4, 7.12), (0.36, 0.75, 0.04), LAMPE, 0.0)
    Pc.loin_simple(loin)
    return Pc.finir()

# ---------------------------------------------------------------- antennes
def parabole():
    Pc = P('urb_parabole', seuil=0.6)
    Pc.boite((0, 0, 0.2), (6.0, 6.0, 2.4), BETON, 0.05)                    # socle (sous le sol à −1)
    Pc.cyl((0, 0, 1.4), (0, 0, 11.0), 1.2, PEINT, 24, 0.02, r2=0.9)        # pied
    Pc.cyl((0, 0, 11.0), (0, 0, 11.6), 1.4, SOMBRE, 24, 0.02)              # couronne d'azimut
    Pc.boite((0, 0.6, 1.5), (0.9, 0.12, 2.0), SOMBRE, 0.01)
    for s in (-1, 1):                                                      # fourche d'élévation
        Pc.boite((s * 1.6, 0, 12.4), (0.35, 1.4, 2.2), PEINT, 0.03)
    el = math.radians(35); dn = V3((0, -math.cos(el), math.sin(el)))      # axe du réflecteur vers −Y, 35° de site
    Rd = rot_vers(dn); c = V3((0, 0, 12.5))
    Pc.cyl(c - V3((1.8, 0, 0)), c + V3((1.8, 0, 0)), 0.3, SOMBRE, 12)     # axe d'élévation
    Ra, f = 6.8, 5.4                                                       # rayon d'ouverture, focale
    def refl(u, v):
        """Réflecteur épais : face avant (v < 0,5) puis face arrière, jointes au bord : vu de dos, il reste plein."""
        a = 2 * math.pi * u
        if v <= 0.5: r = 0.6 + (Ra - 0.6) * v / 0.5; dz = 0.0
        else: r = Ra - (Ra - 0.6) * (v - 0.5) / 0.5; dz = -0.18
        p = V3((math.cos(a) * r, math.sin(a) * r, r * r / (4 * f) - 0.4 + dz))
        return Rd @ p + c
    Pc.nappe(refl, 48, 16, PEINT, nu_loin=20, nv_loin=4)
    Pc.anneau(Rd @ V3((0, 0, Ra * Ra / (4 * f) - 0.45)) + c, dn, Ra - 0.05, Ra + 0.12, 0.12, SOMBRE, 48)
    for k in range(12):                                                    # nervures arrière
        a = k * math.pi / 6
        Pc.cyl(Rd @ V3((math.cos(a) * 0.8, math.sin(a) * 0.8, -0.9)) + c, Rd @ V3((math.cos(a) * Ra, math.sin(a) * Ra, Ra * Ra / (4 * f) - 0.55)) + c, 0.07, SOMBRE, 6, 0.0)
    Pc.cyl(Rd @ V3((0, 0, -1.2)) + c, Rd @ V3((0, 0, 0.0)) + c, 1.0, SOMBRE, 16, 0.02)
    foc = Rd @ V3((0, 0, f - 0.4)) + c
    for k in range(4):                                                     # quadripode et sous-réflecteur
        a = k * math.pi / 2 + math.pi / 4
        Pc.cyl(Rd @ V3((math.cos(a) * (Ra - 0.3), math.sin(a) * (Ra - 0.3), (Ra - 0.3) ** 2 / (4 * f) - 0.4)) + c, foc, 0.06, SOMBRE, 6, 0.0)
    Pc.cyl(foc - dn * 0.3, foc + dn * 0.2, 0.7, PEINT, 16, 0.02)
    Pc.cyl(c + dn * 0.0, c + dn * 1.4, 0.35, SOMBRE, 12, 0.01, r2=0.2)     # cornet
    # local technique au pied, chemin de câbles
    Pc.boite((4.6, 2.0, 1.3), (2.8, 2.2, 2.6), PEINT, 0.04)
    porte(Pc, (4.6, 0.88, 0.05), (0, -1, 0), (-1, 0, 0), haut=False, larg=0.8)
    Pc.boite((2.4, 1.6, 2.2), (1.6, 0.3, 0.15), SOMBRE, 0.0)
    def loin():
        Pc.boite((0, 0, 0.2), (6.0, 6.0, 2.4), BETON, 0.0); Pc.cyl((0, 0, 1.4), (0, 0, 11.6), 1.2, PEINT, 8, 0.0, r2=0.9)
        Pc.nappe(refl, 12, 4, PEINT, nu_loin=12, nv_loin=4)
        Pc.cyl(Rd @ V3((0, 0, -1.2)) + c, Rd @ V3((0, 0, 0.0)) + c, 1.0, SOMBRE, 6, 0.0)
        Pc.cyl(c, foc, 0.15, SOMBRE, 6, 0.0); Pc.boite((4.6, 2.0, 1.3), (2.8, 2.2, 2.6), PEINT, 0.0)
    Pc.loin_simple(loin)
    return Pc.finir()

def mat():
    """Mât radio autoportant en treillis triangulaire de 120 m (rayon 6 m au pied, 1,2 m en tête), peint en bandes."""
    Pc = P('urb_mat', seuil=7.0, dens=2.0, garde=(ORANGE, ROUGE))
    Hm, r0, r1 = 120.0, 6.0, 1.2
    pied = lambda i, z: V3((math.cos(i * 2.094 + 0.3) * (r0 + (r1 - r0) * z / Hm), math.sin(i * 2.094 + 0.3) * (r0 + (r1 - r0) * z / Hm), z))
    n = 30                                                                 # panneaux de 4 m
    for k in range(n):
        z0, z1 = Hm * k / n, Hm * (k + 1) / n
        bande = ORANGE if (k // 3) % 2 == 0 else PEINT
        for i in range(3):
            rr = 0.32 - 0.2 * k / n
            Pc.cyl(pied(i, z0), pied(i, z1), rr, bande, 10, 0.0)
            j = (i + 1) % 3
            Pc.cyl(pied(i, z1), pied(j, z1), 0.07, SOMBRE, 6, 0.0)
            Pc.cyl(pied(i, z0), pied(j, z1), 0.05, SOMBRE, 6, 0.0)
            Pc.cyl(pied(j, z0), pied(i, z1), 0.05, SOMBRE, 6, 0.0)
    for i in range(3):
        p = pied(i, 0)
        Pc.cyl(p - V3((0, 0, 1.0)), p + V3((0, 0, 0.6)), 1.0, BETON, 12, 0.03)
    # plates-formes de service et antennes panneaux
    for z in (40.0, 80.0, 110.0):
        rr = r0 + (r1 - r0) * z / Hm
        Pc.cyl((0, 0, z - 0.1), (0, 0, z + 0.1), rr + 1.1, GRILLE, 12, 0.0)
        Pc.anneau((0, 0, z + 1.0), (0, 0, 1), rr + 1.0, rr + 1.1, 0.06, SOMBRE, 12)
        for k in range(3):
            a = k * 2.094 + 1.35
            Pc.boite((math.cos(a) * (rr + 0.7), math.sin(a) * (rr + 0.7), z + 2.4), (0.35, 0.7, 2.6), PLAST, 0.04, Matrix.Rotation(a, 4, 'Z'))
    for z in (60.0, 95.0):
        rr = r0 + (r1 - r0) * z / Hm; a = 0.9
        c = V3((math.cos(a) * (rr + 0.8), math.sin(a) * (rr + 0.8), z)); dn = V3((math.cos(a), math.sin(a), 0.1)).normalized()
        Pc.sphere(c + dn * 0.2, (1.3, 1.3, 0.3), PEINT, 16, 6, rot_vers(dn), lambda p: V3((p.x, p.y, p.z if p.z < 0 else p.z * 0.3)))
    # balises rouges : par trois, aux hauteurs des feux d'origine
    for z in (31.0, 61.0, 91.0):
        for i in range(3): Pc.sphere(pied(i, z) + V3((0, 0, 0.0)), (0.45, 0.45, 0.45), ROUGE, 10, 6)
    Pc.cyl((0, 0, Hm - 0.5), (0, 0, Hm + 0.8), 0.3, SOMBRE, 10)
    Pc.sphere((0, 0, Hm + 1.0), (0.9, 0.9, 0.9), ROUGE, 12, 8)
    Pc.cyl((0, 0, Hm + 1.6), (0, 0, Hm + 6.0), 0.05, SOMBRE, 6, 0.0)
    # local technique et clôture au pied
    Pc.boite((9.0, -3.0, 1.4), (4.0, 3.0, 2.8), PEINT, 0.05)
    porte(Pc, (9.0, -4.52, 0.0), (0, -1, 0), (-1, 0, 0), haut=True, larg=0.8)
    def loin():
        for i in range(3):
            for k in range(0, n, 3):
                z0, z1 = Hm * k / n, Hm * (k + 3) / n
                Pc.cyl(pied(i, z0), pied(i, z1), 0.32 - 0.2 * k / n, ORANGE if (k // 3) % 2 == 0 else PEINT, 6, 0.0, caps=False)
            for k in range(0, n + 1, 5): Pc.cyl(pied(i, Hm * k / n), pied((i + 1) % 3, Hm * k / n), 0.1, SOMBRE, 4, 0.0, caps=False)
        for z in (40.0, 80.0, 110.0):
            rr = r0 + (r1 - r0) * z / Hm; Pc.cyl((0, 0, z - 0.1), (0, 0, z + 0.1), rr + 1.1, SOMBRE, 6, 0.0)
        for z in (31.0, 61.0, 91.0): Pc.boite(pied(0, z), (0.8, 0.8, 0.8), ROUGE, 0.0)
        Pc.boite((0, 0, Hm + 1.0), (1.2, 1.2, 1.2), ROUGE, 0.0); Pc.boite((9.0, -3.0, 1.4), (4.0, 3.0, 2.8), PEINT, 0.0)
    Pc.loin_simple(loin)
    return Pc.finir()

# ---------------------------------------------------------------- principal
NOMS = ['urb_talus', 'urb_sas', 'urb_event', 'urb_radiateur', 'urb_puits', 'urb_couloir', 'urb_coque',
        'urb_cour', 'urb_plateforme', 'urb_atelier_A', 'urb_atelier_B', 'urb_hangar_C', 'urb_hangar_D', 'urb_cuve',
        'urb_rack_portique', 'urb_rack_tubes', 'urb_conduite_support', 'urb_conduite_tubes', 'urb_reverbere', 'urb_parabole', 'urb_mat']
if __name__ == '__main__':
    C.init()
    seul = os.environ.get('URB_SEUL')                                      # essais : URB_SEUL=urb_cour,urb_sas
    if not os.environ.get('URB_SANS_TEXTURES'): textures()
    FAB = {'urb_talus': lambda: talus('urb_talus', 26.0, 26.0), 'urb_sas': sas,
           'urb_event': event, 'urb_radiateur': radiateur_toit, 'urb_puits': puits, 'urb_couloir': couloir,
           'urb_coque': lambda: coque('urb_coque', 9.5), 'urb_cour': cour,
           'urb_plateforme': plateforme, 'urb_atelier_A': atelier_A, 'urb_atelier_B': atelier_B, 'urb_hangar_C': hangar_C, 'urb_hangar_D': hangar_D,
           'urb_cuve': cuve, 'urb_rack_portique': rack_portique, 'urb_rack_tubes': rack_tubes, 'urb_conduite_support': conduite_support,
           'urb_conduite_tubes': conduite_tubes, 'urb_reverbere': reverbere, 'urb_parabole': parabole, 'urb_mat': mat}
    noms = [n for n in NOMS if not seul or n in seul.split(',')]
    for n in noms: FAB[n]()
    s0, s06 = C.sol(0.0, 'sol_0'), C.sol(0.6, 'sol_talus')
    SOL06 = {'urb_talus'}
    for n in noms:
        if n in ('urb_event', 'urb_radiateur', 'urb_puits'): C.cuire_piece(n, (s0,), z_sol=0.0)
        elif n in SOL06: C.cuire_piece(n, (s06,) + (('urb_sas',) if 'urb_sas' in noms else ()), z_sol=0.6)
        elif n == 'urb_sas': C.cuire_piece(n, (s0,), z_sol=0.0)
        elif n == 'urb_rack_portique': C.cuire_piece(n, (C.sol(-4.85, 'sol_rack'),) + (('urb_rack_tubes',) if 'urb_rack_tubes' in noms else ()), z_sol=-4.85)
        elif n == 'urb_rack_tubes': C.cuire_piece(n, (('urb_rack_portique',) if 'urb_rack_portique' in noms else ()), z_sol=None)
        elif n == 'urb_conduite_tubes': C.cuire_piece(n, (s0,), z_sol=None)
        elif n == 'urb_coque': C.cuire_piece(n, (C.sol(0.3, 'sol_coque'),), z_sol=0.3)
        else: C.cuire_piece(n, (s0,), z_sol=0.0)
    for o in [o for o in bpy.data.objects if o.name.startswith(('sol', 'plateau'))]: bpy.data.objects.remove(o)
    C.exporter_kit(noms, C.sortie('urbain.glb' if not seul else 'urbain_essai.glb'))
    if C.RENDUS:
        bpy.context.scene.render.resolution_percentage = 50
        T = lambda x, y, z, rz=0, s=(1, 1, 1): Matrix.Translation((x, y, z)) @ Matrix.Rotation(rz, 4, 'Z') @ Matrix.Diagonal((*s, 1))
        Pd = {n: C.PIECES[n][0] for n in noms} | {n + '__loin': C.PIECES[n][1] for n in noms}
        poses = []
        def pose(n, M):
            if n in Pd: poses.append((n, M))
        pose('urb_talus', T(0, 0, -0.6)); pose('urb_sas', T(0, -12.0, 0)); pose('urb_event', T(-3, 1, 5.9)); pose('urb_event', T(3, 0, 5.9))
        pose('urb_radiateur', T(-5, 0, 5.9)); pose('urb_puits', T(3.5, 2.0, 5.9)); pose('urb_couloir', T(21, 0, 0))
        pose('urb_coque', T(-30, -6, -0.3)); pose('urb_sas', T(-30, -6 - 10.0, 0)); pose('urb_cour', T(0, 34, 0))
        pose('urb_atelier_A', T(34, -20, 0)); pose('urb_atelier_B', T(-6, -34, 0)); pose('urb_hangar_D', T(30, 22, 0))
        pose('urb_cuve', T(-34, 24, 0)); pose('urb_cuve', T(-34 + 10.5, 24, 0, 0, (0.8, 0.8, 0.8))); pose('urb_plateforme', T(-32, -36, 0))
        pose('urb_reverbere', T(14, -12, 0)); pose('urb_hangar_C', T(70, 0, 0, 1.2)); pose('urb_parabole', T(-70, 0, 0, -0.4))
        for k in range(4): pose('urb_rack_portique', T(-40 + k * 8, 50, 4.85)); pose('urb_rack_tubes', T(-40 + k * 8, 50, 4.85))
        for k in range(3): pose('urb_conduite_support', T(10 + k * 12, 52, 0)); pose('urb_conduite_tubes', T(10 + k * 12, 52, 0))
        C.controle(Pd, poses, (('quartier', (52, -62, 30), (0, 0, 2)), ('sas', (12, -26, 5), (0, -8, 3)), ('hangars', (-30, -70, 14), (0, -20, 4))), C.RENDUS,
                   teintes=TEINTES)
