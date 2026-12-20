# ============================================================================
#  COLONIE (Ashar IV) — kit « Industrie » : convoyeurs, usine de concassage, centrale à fusion et radiateurs
#
#  blender -b --factory-startup -P blender/colonie_industrie.py -- <dossier du projet> [dossier des rendus de contrôle]
#      COLONIE_Q (0,25 essais → 1 final) : nombre de rayons de la cuisson des sommets
#      IND_PIECES=ind_conv,ind_pyl_tete : ne construire que ces pièces (essais ; le .glb n'est alors pas écrit)
#
#  Sortie : modeles/colonie/industrie.glb (Draco, sans images) : un nœud par pièce et sa version lointaine
#  « <nom>__loin » ; matériaux nommés (hab_*, ville_*, col_* : voir colonie_commun.py ; ind_* : EXTRA de
#  surface/kit-colonie.js) ; COLOR_0 « couleur » : R occlusion, G poussière, B usure.
#  Texture propre au lot : modeles/colonie/materiaux/ind_minerai_c.webp / _n.webp (minerai concassé, 2 m par répétition).
#  Repère Blender : Z vers le haut, mètres ; export glTF Y-up : (x, y, z) → (x, z, −y). Origines : voir chaque pièce.
#
#  Pièces (nœuds du .glb) :
#    ind_conv        tronçon de galerie de convoyeur de 26 m le long de +X (x de 0 à 26), origine au milieu du dessous
#                    de la galerie : deux poutres en treillis, bande sur rouleaux sous capots ondulés, passerelle,
#                    chemin de câbles, lampe ; posé travée par travée (étiré en X à la longueur de la travée)
#    ind_pyl_tete    tête de pylône (z de −3 à 0, sous la galerie), ind_pyl_mod : module de mât de 6 m (z de 0 à 6),
#    ind_pyl_pied    socles en béton (z = 0 au sol) : pylônes empilés du sol jusqu'à la galerie
#    ind_tour_mod    module de 8 m de tour de transfert (10 × 10 m, escalier intérieur), ind_tour_pied : ses socles
#    ind_transfert   local de transfert en tête de tour (14 × 14 m, plancher à z = 0 = dessous des galeries)
#    ind_conv_tete   station de tête (entraînement, tambour, goulotte) au bout d'une ligne (origine : bout de la galerie)
#    ind_conv_queue  station de queue dans la fosse : trémie de réception, mur de déversement, rampe (origine : début)
# ============================================================================
import math, os, sys, random
from contextlib import contextmanager
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import colonie_commun as C
from colonie_commun import Piece, V3, UP, Matrix, log
from colonie_commun import PEINT, SOMBRE, GRILLE, GARDE, BANDES, PLAST, CAOUT, HUBLOT, LAMPE, ROUGE
import numpy as np
import bpy, bmesh

rng = random.Random(1001)

# ---------------------------------------------------------------- matériaux du lot
CHARP, ORANGE, MINERAI, RADIA = 'ind_charpente', 'ind_orange', 'ind_minerai', 'ind_radiateur'
BARD, CONT, BETON, BETONC = 'ville_tole_nervuree', 'ville_conteneur', 'ville_beton_sale', 'ville_beton_clair'
C.TEINTES_APERCU.update({CHARP: 0x8e9294, ORANGE: 0xb65a26, MINERAI: 0x6e5a4c, RADIA: 0x33373c, BARD: 0xd4d0c6,
                         CONT: 0xd0ccc0, BETON: 0x8f8a82, BETONC: 0xb8b2a8})

# ---------------------------------------------------------------- pièce : détails propres à une version, densité de cuisson
class PieceI(Piece):
    """Piece de colonie_commun, plus :
       · with P.seul('proche') / P.seul('loin') : primitives réservées à une version (treillis fins, rouleaux…) ;
       · dens : longueur des arêtes de la densification pour la cuisson (1 m dans colonie_commun ; plus pour les grands
         ouvrages, sinon des dizaines de milliers de triangles sur des murs plats) ;
       · poly(sommets, faces, m) : polyèdre quelconque (trémies, rampes)."""
    def __init__(s, nom, dens=1.0):
        super().__init__(nom); s.modes = []; s.mode = None; s.dens = dens
    def _sync(s): s.modes += [s.mode] * (len(s.ops) - len(s.modes))
    @contextmanager
    def seul(s, mode):
        s._sync(); avant = s.mode; s.mode = mode
        try: yield s
        finally: s._sync(); s.mode = avant
    def poly(s, vs, fs, m, bev=0.0):
        vs = [tuple(v) for v in vs]
        e = max(max(v[i] for v in vs) - min(v[i] for v in vs) for i in range(3))
        s.ops.append(('_poly', (vs, fs, m, bev), e))
    def _poly(s, vs, fs, m, bev):
        bm = s.bm(m, bev); bv = [bm.verts.new(v) for v in vs]
        for f in fs: bm.faces.new([bv[i] for i in f])
    def _construire(s, loin):
        s._sync(); tous = s.ops
        s.ops = [o for o, md in zip(tous, s.modes) if md is None or (md == 'loin') == loin]
        dens0 = C.densifier
        C.densifier = lambda bm: dens0(bm, aire=0.5 * s.dens ** 2, L=s.dens)
        try: return Piece._construire(s, loin)
        finally: s.ops = tous; C.densifier = dens0

# ---------------------------------------------------------------- aides géométriques
def repere(d, haut=UP):
    """Matrice 4×4 : x le long de d, y horizontal (perpendiculaire), z complète le trièdre (vers le haut)."""
    x = V3(d).normalized(); y = V3(haut).cross(x)
    if y.length < 1e-6: y = V3((0, 1, 0)).cross(x)
    y.normalize(); z = x.cross(y)
    return Matrix((x, y, z)).transposed().to_4x4()

def barre(P, a, b, l, h, m, bev=0.0, haut=UP):
    """Barre de section rectangulaire l × h de a à b."""
    a, b = V3(a), V3(b); d = b - a
    P.boite((a + b) / 2, (d.length, l, h), m, bev, repere(d, haut))

def poutre_h(P, a, b, h, w, m, haut=UP):
    """Profilé en H (ailes de largeur w, hauteur h) ; version lointaine : un simple caisson."""
    a, b = V3(a), V3(b); d = b - a; R = repere(d, haut); c = (a + b) / 2; L = d.length
    t = max(0.025, h * 0.08); ez = R.col[2].xyz
    with P.seul('proche'):
        P.boite(c + ez * (h / 2 - t / 2), (L, w, t), m, 0.0, R)
        P.boite(c - ez * (h / 2 - t / 2), (L, w, t), m, 0.0, R)
        P.boite(c, (L, t * 0.6, h - 2 * t), m, 0.0, R)
    with P.seul('loin'):
        P.boite(c, (L, w, h), m, 0.0, R)

def coque_arc(P, yc, zc, r, ep, a0, a1, x0, x1, m, n=14):
    """Coque cylindrique d'axe X (capot, toiture cintrée) : arc de a0 à a1 (rad, 0 = +Y), épaisseur ep vers l'extérieur."""
    ang = [a0 + (a1 - a0) * i / n for i in range(n + 1)]
    ext = [(yc + math.cos(a) * (r + ep), zc + math.sin(a) * (r + ep)) for a in ang]
    inn = [(yc + math.cos(a) * r, zc + math.sin(a) * r) for a in reversed(ang)]
    P.prisme(ext + inn, x0, x1, m, 0.0)

def tronc(P, c, b0, b1, h, m, bev=0.0):
    """Tronc de pyramide à base rectangulaire : b0 = (largeur x, largeur y) en bas, b1 en haut, hauteur h (trémies)."""
    c = V3(c); vs = []
    for (lx, ly), z in ((b0, 0.0), (b1, h)):
        vs += [c + V3((sx * lx / 2, sy * ly / 2, z)) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    P.poly(vs, [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], m, bev)

def garde_corps(P, pts, h=1.1, pas=1.8, m=CHARP, plinthe=True):
    """Garde-corps le long d'une polyligne : poteaux, lisse, sous-lisse, plinthe (version proche seulement)."""
    with P.seul('proche'):
        pts = [V3(p) for p in pts]
        for i, (a, b) in enumerate(zip(pts[:-1], pts[1:])):
            L = (b - a).length; n = max(1, round(L / pas))
            for k in range(n + (1 if i == len(pts) - 2 else 0)):
                q = a + (b - a) * (k / n); P.cyl(q, q + UP * h, 0.025, m, 6, 0.0)
            P.cyl(a + UP * h, b + UP * h, 0.028, m, 6, 0.0)
            P.cyl(a + UP * h * 0.5, b + UP * h * 0.5, 0.02, m, 6, 0.0)
            if plinthe: barre(P, a + UP * 0.06, b + UP * 0.06, 0.012, 0.12, m)

def escalier(P, a, b, larg=1.0, m=CHARP, rampes=True):
    """Volée d'escalier de a (bas, nez de la première marche) à b (palier haut) : marches en caillebotis, limons."""
    a, b = V3(a), V3(b); d = b - a; hor = V3((d.x, d.y, 0)); Lh = hor.length; u = hor.normalized()
    s = UP.cross(u).normalized(); n = max(2, round(d.z / 0.19)); R = repere(u)
    with P.seul('proche'):
        for k in range(1, n):
            q = a + hor * (k / n) + UP * (d.z * k / n)
            P.boite(q - UP * 0.02, (Lh / n + 0.04, larg, 0.04), GRILLE, 0.0, R)
    with P.seul('loin'):
        barre(P, a + UP * 0.1, b - UP * 0.1, larg, 0.12, GRILLE)
    for sy in (-1, 1):
        o = s * (sy * (larg / 2 + 0.03))
        barre(P, a + o, b + o, 0.05, 0.25, m)
        if rampes:
            with P.seul('proche'):
                P.cyl(a + o + UP * 1.0, b + o + UP * 1.0, 0.028, m, 6, 0.0)
                P.cyl(a + o, a + o + UP * 1.0, 0.03, m, 6, 0.0); P.cyl(b + o, b + o + UP * 1.0, 0.03, m, 6, 0.0)

def echelle(P, base, h, n, larg=0.45, cage=True, m=CHARP):
    """Échelle à crinoline : base au pied, n = direction vers laquelle on grimpe (dos à la structure)."""
    base = V3(base); n = V3(n).normalized(); t = UP.cross(n).normalized()
    with P.seul('proche'):
        for sy in (-1, 1): P.cyl(base + t * (sy * larg / 2), base + t * (sy * larg / 2) + UP * h, 0.025, m, 6, 0.0)
        for k in range(1, int(h / 0.3)):
            q = base + UP * (k * 0.3); P.cyl(q - t * (larg / 2), q + t * (larg / 2), 0.016, m, 5, 0.0)
        if cage and h > 3:
            c = base + n * 0.45
            for z in np.arange(2.4, h, 1.2): P.anneau(c + UP * z, UP, 0.36, 0.4, 0.04, m, 8, 0.0)
            for a in (-1.3, -0.65, 0.0, 0.65, 1.3):
                q = c + n * (0.38 * math.cos(a)) + t * (0.38 * math.sin(a))
                P.cyl(q + UP * 2.4, q + UP * h, 0.012, m, 4, 0.0)

def projecteur(P, c, d, l=0.5):
    """Projecteur : boîtier sombre, glace lumineuse tournée vers d."""
    c, d = V3(c), V3(d).normalized(); R = rot_z_vers(d)
    P.boite(c, (l, l * 0.6, 0.18), SOMBRE, 0.01, R)
    P.boite(c + d * 0.095, (l * 0.85, l * 0.5, 0.01), LAMPE, 0.0, R)

def rot_z_vers(d):
    """Matrice dont l'axe z local est d (boîte « tournée vers » d)."""
    return C.rot_vers(d)

def sol(z, s=200.0, nom='sol'):
    me = bpy.data.meshes.new(nom)
    me.from_pydata([(-s, -s, z), (s, -s, z), (s, s, z), (-s, s, z)], [], [(0, 1, 2, 3)])
    o = bpy.data.objects.new(nom, me); bpy.context.scene.collection.objects.link(o); return o

def cuire_avec(nom, voisins=(), z_sol=None, sols=(), **k):
    """Cuisson des deux versions de nom ; voisins = [(pièce, Matrix)] posés autour (leurs versions de même rang)."""
    p, l = C.PIECES[nom]; tp, tl = [], []
    for n2, M in voisins:
        for src, dst in ((C.PIECES[n2][0], tp), (C.PIECES[n2][1], tl)):
            o = src.copy(); o.matrix_world = M; bpy.context.scene.collection.objects.link(o); dst.append(o)
    C.cuire(p, tp + list(sols), z_sol, **k); C.cuire(l, tl + list(sols), z_sol, **k)
    for o in tp + tl: bpy.data.objects.remove(o)

T = lambda x=0, y=0, z=0, rz=0: Matrix.Translation((x, y, z)) @ Matrix.Rotation(rz, 4, 'Z')

# ---------------------------------------------------------------- texture : minerai concassé
def minerai(n=1024):
    """Minerai concassé, 2 m par répétition (≈ 2 mm par pixel) : cailloux anguleux de 1 à 6 cm, fines entre eux.
    Couleur (sRGB) + rugosité en alpha, normales OpenGL. Périodique."""
    r = np.random.default_rng(31)
    hau = np.zeros((n, n), np.float32); alb = np.full((n, n), 0.30, np.float32)
    teintes = [0.26, 0.31, 0.36, 0.42, 0.5]
    Y, X = np.mgrid[-16:17, -16:17].astype(np.float32)
    for k in range(16000):
        cx, cy = r.random() * n, r.random() * n; rx = r.uniform(2.5, 14 if k < 2500 else 6); ry = rx * r.uniform(0.55, 1.0)
        a = r.random() * math.pi; ca, sa = math.cos(a), math.sin(a)
        u = (X * ca + Y * sa) / rx; v = (-X * sa + Y * ca) / ry
        d = np.maximum(np.abs(u) ** 1.6 + np.abs(v) ** 1.6, 0)           # anguleux (super-ellipse)
        h = np.sqrt(np.clip(1 - d, 0, 1)) * rx * 0.7 + (u * r.normal(0, 0.6) + v * r.normal(0, 0.6)) * rx * 0.15
        m = d < 1
        iy = (int(cy) + np.arange(-16, 17)) % n; ix = (int(cx) + np.arange(-16, 17)) % n
        sub = hau[np.ix_(iy, ix)]; sa_ = alb[np.ix_(iy, ix)]
        w = m & (h > sub)
        sub[w] = h[w]; sa_[w] = teintes[r.integers(len(teintes))] * r.uniform(0.9, 1.1)
        hau[np.ix_(iy, ix)] = sub; alb[np.ix_(iy, ix)] = sa_
    # creux : plus sombres (fines et ombre), arêtes un peu plus claires
    flou = hau.copy()
    for _ in range(6): flou = (flou + np.roll(flou, 1, 0) + np.roll(flou, -1, 0) + np.roll(flou, 1, 1) + np.roll(flou, -1, 1)) / 5
    cav = np.clip((flou - hau) / 3.0, 0, 1)
    alb = alb * (1 - 0.45 * cav) * (1 + 0.04 * C._bruit(n, 30, 12))
    rug = 0.85 + 0.1 * cav
    c = np.stack([alb * 1.08, alb * 0.95, alb * 0.86, np.clip(rug, 0.2, 1)], 2)
    dx = (np.roll(hau, -1, 1) - np.roll(hau, 1, 1)) * 0.5; dy = (np.roll(hau, -1, 0) - np.roll(hau, 1, 0)) * 0.5
    k = 0.35; nx, ny, nz = -dx * k, dy * k, np.ones_like(hau); l = np.sqrt(nx * nx + ny * ny + nz * nz)
    nrm = np.stack([nx / l * 0.5 + 0.5, ny / l * 0.5 + 0.5, nz / l * 0.5 + 0.5, np.ones_like(hau)], 2)
    C._sauver(c, 'ind_minerai_c'); C._sauver(nrm, 'ind_minerai_n')


# ================================================================ convoyeurs
LT, YT, ZT = 26.0, 2.0, 2.6        # tronçon : longueur, demi-largeur (axe des poutres en treillis), hauteur des poutres
PAN = LT / 10                      # panneaux de treillis
YB, ZB = -0.75, 0.62               # axe de la bande (rouleau central)

def troncon():
    P = PieceI('ind_conv', dens=6.0)          # longues bandes de 26 m : la densification n'y apporte que des lamelles
    xs = [PAN * k for k in range(10)]
    for sy in (-1, 1):
        y = sy * YT
        P.boite((LT / 2, y, 0.11), (LT, 0.22, 0.22), CHARP, 0.0)                      # membrures
        P.boite((LT / 2, y, ZT - 0.11), (LT, 0.22, 0.22), CHARP, 0.0)
        with P.seul('proche'):
            for x in xs: P.boite((x + 0.08, y, ZT / 2), (0.16, 0.16, ZT - 0.44), CHARP, 0.0)   # montants
        for k, x in enumerate(xs):                                                     # diagonales (Warren)
            za, zb = (0.22, ZT - 0.22) if k % 2 == 0 else (ZT - 0.22, 0.22)
            barre(P, (x + 0.16, y, za), (x + PAN, y, zb), 0.12, 0.12, CHARP)
        with P.seul('proche'):                                                         # goussets
            for x in xs:
                for z in (0.3, ZT - 0.3): P.boite((x + 0.25, y, z), (0.4, 0.03, 0.3), CHARP, 0.0)
    for x in xs:
        barre(P, (x + 0.08, -YT, 0.1), (x + 0.08, YT, 0.1), 0.14, 0.18, CHARP)          # traverses basses
    for x in xs[::2]:
        barre(P, (x + 0.08, -YT, ZT - 0.1), (x + 0.08, YT, ZT - 0.1), 0.12, 0.14, CHARP)   # traverses hautes
    with P.seul('proche'):                                                             # contreventements
        for x in xs[::2]:
            barre(P, (x + 0.16, -YT + 0.1, 0.06), (x + 2 * PAN, YT - 0.1, 0.06), 0.06, 0.06, CHARP)
            barre(P, (x + 0.16, YT - 0.1, ZT - 0.06), (x + 2 * PAN, -YT + 0.1, ZT - 0.06), 0.06, 0.06, CHARP)
        # stations de rouleaux en auge tous les 2,6 m (entre les traverses), rouleaux de retour tous les 5,2 m
        for k in range(10):
            x = 1.3 + 2.6 * k
            P.boite((x, YB, 0.3), (0.1, 1.7, 0.06), SOMBRE, 0.0)
            for sy in (-1, 1): P.boite((x, YB + sy * 0.82, 0.55), (0.08, 0.06, 0.5), SOMBRE, 0.0)
            P.cyl((x, YB - 0.25, ZB), (x, YB + 0.25, ZB), 0.065, SOMBRE, 8, 0.0, caps=False)
            for sy in (-1, 1):
                a = V3((x, YB + sy * 0.27, ZB)); b = a + V3((0, sy * math.cos(0.61), math.sin(0.61))) * 0.48
                P.cyl(a, b, 0.065, SOMBRE, 8, 0.0, caps=False)
        for k in range(5):
            x = 2.6 + 5.2 * k; P.cyl((x, YB - 0.7, 0.33), (x, YB + 0.7, 0.33), 0.06, SOMBRE, 8, 0.0, caps=False)
        # bande : fond plat et deux ailes à 35°, retour à plat ; minerai sur la bande
        P.boite((LT / 2, YB, ZB + 0.075), (LT, 0.52, 0.02), CAOUT, 0.0)
        for sy in (-1, 1):
            c = V3((LT / 2, YB + sy * (0.27 + 0.24 * math.cos(0.61)), ZB + 0.075 + 0.24 * math.sin(0.61)))
            P.boite(c, (LT, 0.5, 0.02), CAOUT, 0.0, Matrix.Rotation(sy * 0.61, 4, 'X'))
        P.boite((LT / 2, YB, 0.405), (LT, 1.3, 0.015), CAOUT, 0.0)
    # capots ondulés au-dessus de la bande (proche : un capot par 2,6 m avec ses cerclages ; loin : un seul)
    with P.seul('proche'):
        for x in xs:
            coque_arc(P, YB, ZB, 1.0, 0.02, 0.0, math.pi, x + 0.03, x + PAN - 0.03, CONT, 14)
            coque_arc(P, YB, ZB, 1.02, 0.025, 0.0, math.pi, x + 0.03, x + 0.1, CONT, 14)
            for sy in (-1, 1): P.boite((x + PAN / 2, YB + sy * 1.02, ZB - 0.02), (PAN - 0.1, 0.06, 0.06), SOMBRE, 0.0)
    with P.seul('loin'):
        coque_arc(P, YB, ZB, 1.0, 0.03, 0.0, math.pi, 0.0, LT, CONT, 10)
    # passerelle en caillebotis, garde-corps côté bande, chemin de câbles et lampe
    P.boite((LT / 2, 1.12, 0.22), (LT, 1.3, 0.04), GRILLE, 0.0)
    with P.seul('proche'):
        for sy in (0.45, 1.8): P.boite((LT / 2, sy, 0.27), (LT, 0.04, 0.1), CHARP, 0.0)
        P.cyl((0, 1.88, 1.1), (LT, 1.88, 1.1), 0.028, CHARP, 6, 0.0); P.cyl((0, 1.88, 0.62), (LT, 1.88, 0.62), 0.02, CHARP, 6, 0.0)
        P.boite((LT / 2, 1.74, 1.95), (LT, 0.36, 0.07), SOMBRE, 0.0)
        for k in range(3): P.cyl((0, 1.64 + k * 0.1, 2.01), (LT, 1.64 + k * 0.1, 2.01), 0.028, CAOUT if k != 1 else PLAST, 6, 0.0)
        for x in xs[1::2]: P.boite((x, 1.74, 1.88), (0.05, 0.4, 0.1), SOMBRE, 0.0)
        P.boite((13.0, 1.0, ZT - 0.3), (0.6, 0.3, 0.16), SOMBRE, 0.0)
        P.boite((13.0, 1.0, ZT - 0.385), (0.5, 0.22, 0.01), LAMPE, 0.0)
    return P.finir()

# pylônes : x le long de la galerie, y en travers ; pieds en (±PX, ±PY)
PX, PY = 1.0, 1.7
def pyl_tete():
    P = PieceI('ind_pyl_tete', dens=6.0)
    poutre_h(P, (0, -2.5, -0.35), (0, 2.5, -0.35), 0.7, 0.42, CHARP)
    for sy in (-1, 1):
        with P.seul('proche'):
            P.boite((0, sy * YT, -0.025), (0.5, 0.42, 0.05), SOMBRE, 0.0)                    # appuis glissants
            for sx in (-1, 1): P.cyl((sx * 0.18, sy * YT + 0.14, -0.01), (sx * 0.18, sy * YT + 0.14, 0.06), 0.025, SOMBRE, 6, 0.0)
        with P.seul('proche'): poutre_h(P, (-PX - 0.2, sy * PY, -0.95), (PX + 0.2, sy * PY, -0.95), 0.5, 0.3, CHARP)
        for sx in (-1, 1):
            poutre_h(P, (sx * PX, sy * PY, -3.0), (sx * PX, sy * PY, -0.7), 0.35, 0.35, CHARP, haut=V3((0, 1, 0)))
            with P.seul('proche'):
                barre(P, (sx * PX, sy * PY, -1.9), (sx * PX * 0.2, sy * PY, -0.72), 0.1, 0.1, CHARP)   # jambes de force
                P.boite((sx * PX, sy * PY, -0.72), (0.5, 0.5, 0.03), CHARP, 0.0)
        with P.seul('proche'): barre(P, (0, sy * 2.3, -0.7), (0, sy * PY, -1.6), 0.12, 0.12, CHARP)
    with P.seul('proche'):
        for sx in (-1, 1): barre(P, (sx * PX, -PY, -2.8), (sx * PX, PY, -1.1), 0.1, 0.1, CHARP)
    return P.finir()

def pyl_mod():
    P = PieceI('ind_pyl_mod', dens=6.0)
    for sx in (-1, 1):
        for sy in (-1, 1):
            poutre_h(P, (sx * PX, sy * PY, 0.0), (sx * PX, sy * PY, 6.0), 0.35, 0.35, CHARP, haut=V3((0, 1, 0)))
    for sy in (-1, 1):
        with P.seul('proche'):
            barre(P, (-PX, sy * PY, 5.9), (PX, sy * PY, 5.9), 0.16, 0.2, CHARP)
            barre(P, (-PX, sy * PY, 0.15), (PX, sy * PY, 5.8), 0.1, 0.1, CHARP)
            barre(P, (PX, sy * PY, 0.15), (-PX, sy * PY, 5.8), 0.1, 0.1, CHARP)
    for sx in (-1, 1):
        barre(P, (sx * PX, -PY, 0.15), (sx * PX, PY, 5.8), 0.1, 0.1, CHARP)
        with P.seul('proche'):
            barre(P, (sx * PX, -PY, 5.9), (sx * PX, PY, 5.9), 0.16, 0.2, CHARP)
            for sy in (-1, 1):
                for z in (0.4, 3.0, 5.6): P.boite((sx * PX * 0.82, sy * PY * 0.9, z), (0.3, 0.3, 0.02), CHARP, 0.0)   # goussets
                P.boite((sx * PX, sy * PY, 0.05), (0.5, 0.5, 0.04), CHARP, 0.0)                                     # éclisses
            barre(P, (sx * PX, -PY, 0.15), (sx * PX, PY, 2.95), 0.1, 0.1, CHARP); barre(P, (sx * PX, -PY, 3.05), (sx * PX, PY, 5.8), 0.1, 0.1, CHARP)
            barre(P, (sx * PX, PY, 0.15), (sx * PX, -PY, 2.95), 0.1, 0.1, CHARP); barre(P, (sx * PX, PY, 3.05), (sx * PX, -PY, 5.8), 0.1, 0.1, CHARP)
            barre(P, (sx * PX, -PY, 3.0), (sx * PX, PY, 3.0), 0.12, 0.14, CHARP)
    return P.finir()

def pyl_pied():
    P = PieceI('ind_pyl_pied', dens=6.0)
    for sx in (-1, 1):
        for sy in (-1, 1):
            P.boite((sx * PX, sy * PY, -0.7), (0.9, 0.9, 1.8), BETON, 0.0)
            with P.seul('proche'):
                P.boite((sx * PX, sy * PY, 0.215), (0.55, 0.55, 0.03), SOMBRE, 0.0)
                for gx in (-1, 1):
                    for gy in (-1, 1): P.cyl((sx * PX + gx * 0.2, sy * PY + gy * 0.2, 0.2), (sx * PX + gx * 0.2, sy * PY + gy * 0.2, 0.3), 0.025, SOMBRE, 6, 0.0)
    for sy in (-1, 1): P.boite((0, sy * PY, -0.4), (2 * PX, 0.5, 0.6), BETON, 0.0)
    return P.finir()

# tour de transfert : poteaux en (±TX, ±TX), modules de 8 m
TX, TH = 5.0, 8.0
def tour_mod():
    P = PieceI('ind_tour_mod', dens=6.0)
    for sx in (-1, 1):
        for sy in (-1, 1):
            poutre_h(P, (sx * TX, sy * TX, 0), (sx * TX, sy * TX, TH), 0.6, 0.5, CHARP, haut=V3((1, 1, 0)))
    for z in (TH / 2, TH - 0.2):
        for a, b in (((-TX, -TX), (TX, -TX)), ((TX, -TX), (TX, TX)), ((TX, TX), (-TX, TX)), ((-TX, TX), (-TX, -TX))):
            with P.seul('proche' if z < TH / 2 + 1 else None): barre(P, (*a, z), (*b, z), 0.25, 0.4, CHARP)
    for f, ((ax, ay), (bx, by)) in enumerate((((-TX, -TX), (TX, -TX)), ((TX, -TX), (TX, TX)), ((TX, TX), (-TX, TX)), ((-TX, TX), (-TX, -TX)))):
        for z0, z1 in ((0.2, TH / 2 - 0.2), (TH / 2 + 0.2, TH - 0.4)):
            with P.seul('proche' if f % 2 else None): P.cyl((ax, ay, z0), (bx, by, z1), 0.09, CHARP, 8, 0.0)
            with P.seul('proche'): P.cyl((bx, by, z0), (ax, ay, z1), 0.09, CHARP, 8, 0.0)
    # escalier intérieur : deux volées par module, paliers en caillebotis
    with P.seul('proche'):
        escalier(P, (-3.6, -3.2, 0.0), (1.2, -3.2, TH / 2), 1.0)
        P.boite((2.4, -3.2 + 0.6, TH / 2 - 0.02), (2.4, 2.4, 0.05), GRILLE, 0.0)
        escalier(P, (1.2, -2.0, TH / 2), (-3.6, -2.0, TH), 1.0)
        P.boite((-4.4, -2.6, TH - 0.02), (1.6, 2.4, 0.05), GRILLE, 0.0)
    with P.seul('proche'):
        for z in (TH / 2, TH): barre(P, (-TX, -1.2, z - 0.15), (TX, -1.2, z - 0.15), 0.12, 0.25, CHARP)
        P.cyl((TX - 0.9, TX - 0.6, 0), (TX - 0.9, TX - 0.6, TH), 0.12, PEINT, 10, 0.0)     # conduite d'air comprimé
        P.boite((-TX + 0.6, TX - 0.25, TH / 2), (0.6, 0.3, TH), SOMBRE, 0.0)                # gaine de câbles
    return P.finir()

def tour_pied():
    P = PieceI('ind_tour_pied', dens=4.0)
    for sx in (-1, 1):
        for sy in (-1, 1):
            P.boite((sx * TX, sy * TX, -0.8), (1.6, 1.6, 2.2), BETON, 0.01)
            P.boite((sx * TX, sy * TX, 0.315), (0.9, 0.9, 0.03), SOMBRE, 0.0)
    P.boite((0, 0, -0.5), (2 * TX + 1, 2 * TX + 1, 0.8), BETON, 0.03)
    return P.finir()

def batiment(P, x0, x1, y0, y1, z0, z1, bard=BARD, pas=3.0, rive=SOMBRE, socle=0.0, acrotere=0.6, toit=True):
    """Bâtiment bardé : murs (tôle nervurée), couvre-joints tous les `pas` m, cornières d'angle, toiture et acrotère."""
    cx, cy, lx, ly, h = (x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0, z1 - z0
    e = 0.2
    for (a, b, n) in (((x0, y0), (x1, y0), (0, -1)), ((x1, y0), (x1, y1), (1, 0)), ((x1, y1), (x0, y1), (0, 1)), ((x0, y1), (x0, y0), (-1, 0))):
        a, b, n = V3((*a, 0)), V3((*b, 0)), V3((*n, 0)); L = (b - a).length; u = (b - a).normalized()
        c = (a + b) / 2 - n * (e / 2) + UP * (z0 + h / 2)
        P.boite(c, (L, e, h), bard, 0.0, repere(u))
        with P.seul('proche'):
            k = max(1, round(L / pas))
            for i in range(1, k):
                q = a + u * (L * i / k) + n * 0.02 + UP * (z0 + h / 2); P.boite(q, (0.08, 0.04, h - 0.1), bard, 0.0, repere(u))
            P.boite((a + b) / 2 + n * 0.03 + UP * (z0 + 0.4), (L, 0.06, 0.8), rive, 0.0, repere(u))   # bavette de pied
    for sx in (x0, x1):
        for sy in (y0, y1): P.boite((sx, sy, z0 + h / 2), (0.32, 0.32, h + 0.02), rive, 0.01)
    if toit:
        P.boite((cx, cy, z1 - 0.1), (lx, ly, 0.2), rive, 0.0)
        for (a, b) in (((x0, y0), (x1, y0)), ((x1, y0), (x1, y1)), ((x1, y1), (x0, y1)), ((x0, y1), (x0, y0))):
            a, b = V3((*a, z1 + acrotere / 2)), V3((*b, z1 + acrotere / 2)); u = (b - a).normalized()
            P.boite((a + b) / 2, ((b - a).length + 0.3, 0.3, acrotere), rive, 0.02, repere(u))
    if socle > 0: P.boite((cx, cy, z0 - socle / 2), (lx + 0.6, ly + 0.6, socle), BETON, 0.03)

def porte(P, c, n, larg=1.0, haut=2.1, lampe=True):
    """Porte de service sur un mur (c au pied, au nu du mur, n normale sortante) : cadre, vantail, lampe."""
    c, n = V3(c), V3(n).normalized(); u = UP.cross(n).normalized(); R = repere(u)
    P.boite(c + n * 0.06 + UP * (haut / 2 + 0.05), (larg + 0.24, 0.12, haut + 0.2), SOMBRE, 0.01, R)
    P.boite(c + n * 0.13 + UP * (haut / 2), (larg, 0.06, haut), PEINT, 0.01, R)
    if lampe:
        P.boite(c + n * 0.15 + UP * (haut + 0.45), (0.5, 0.3, 0.16), SOMBRE, 0.01, R)
        P.boite(c + n * 0.2 + UP * (haut + 0.37), (0.4, 0.2, 0.01), LAMPE, 0.0, R)

def fenetres(P, a, b, z, n, h=0.7, nb=None):
    """Bande de fenêtres (verre épais) sur un mur, de a à b (au nu), normale n."""
    a, b, n = V3(a), V3(b), V3(n).normalized(); u = (b - a).normalized(); L = (b - a).length; R = repere(u)
    nb = nb or max(1, int(L / 2.2))
    for k in range(nb):
        q = a + u * (L * (k + 0.5) / nb) + UP * z
        P.boite(q + n * 0.03, (min(1.6, L / nb - 0.4), 0.06, h), HUBLOT, 0.0, R)
        P.boite(q + n * 0.05, (min(1.6, L / nb - 0.4) + 0.16, 0.04, h + 0.16), SOMBRE, 0.0, R)

def transfert():
    P = PieceI('ind_transfert', dens=2.0)
    D, Hm = 7.0, 9.0
    P.boite((0, 0, -0.3), (2 * D + 0.4, 2 * D + 0.4, 0.6), BETONC, 0.03)                      # dalle
    batiment(P, -D, D, -D, D, 0.0, Hm, pas=2.4)
    P.boite((0, 0, Hm - 1.2), (2 * D + 0.06, 2 * D + 0.06, 0.5), ORANGE, 0.0)                # bandeau de repérage
    fenetres(P, (-D + 1, -D, 0), (D - 1, -D, 0), 5.2, (0, -1, 0), 0.6, 4)
    fenetres(P, (D, -D + 1, 0), (D, D - 1, 0), 5.2, (1, 0, 0), 0.6, 4)
    # palier et porte d'accès (l'escalier de la tour y arrive), lampe
    P.boite((-D - 1.2, -2.6, -0.05), (2.4, 2.6, 0.1), GRILLE, 0.0)
    garde_corps(P, [(-D, -3.9, 0), (-D - 2.4, -3.9, 0), (-D - 2.4, -1.3, 0), (-D, -1.3, 0)])
    porte(P, (-D, -2.6, 0), (-1, 0, 0))
    # toiture : dépoussiéreur (cylindre, trémie), ventilateurs, garde-corps, mât et balise
    P.cyl((3.0, 3.0, Hm), (3.0, 3.0, Hm + 4.2), 1.3, PEINT, 20, 0.02)
    P.cyl((3.0, 3.0, Hm + 4.2), (3.0, 3.0, Hm + 4.7), 1.35, SOMBRE, 20, 0.02, r2=0.4)
    P.cyl((3.0, 1.3, Hm + 2.0), (3.0, -1.5, Hm + 2.0), 0.35, PEINT, 12, 0.0)
    P.cyl((3.0, -1.5, Hm + 2.0), (3.0, -1.5, Hm), 0.35, PEINT, 12, 0.0)
    for x, y in ((-3.5, -3.5), (-3.5, 0.5)):
        P.cyl((x, y, Hm), (x, y, Hm + 0.9), 0.75, SOMBRE, 16, 0.02)
        P.cyl((x, y, Hm + 0.9), (x, y, Hm + 1.0), 0.8, CHARP, 16, 0.0)
    P.boite((-0.5, 4.5, Hm + 0.6), (2.6, 1.6, 1.2), PLAST, 0.03)
    garde_corps(P, [(-D + 0.3, -D + 0.3, Hm), (D - 0.3, -D + 0.3, Hm)])
    P.cyl((D - 0.6, D - 0.6, Hm), (D - 0.6, D - 0.6, Hm + 5.0), 0.08, CHARP, 8, 0.0)
    P.cyl((D - 0.6, D - 0.6, Hm + 5.0), (D - 0.6, D - 0.6, Hm + 5.25), 0.12, ROUGE, 8, 0.0)
    # sous le plancher : goulottes et capotages dans la tour
    with P.seul('proche'):
        tronc(P, (0, 0, -3.0), (1.2, 1.2), (2.2, 2.2), 2.4, CHARP)
        P.boite((0, 0, -3.6), (1.2, 1.2, 1.2), CHARP, 0.0)
    for (x, y) in ((-D, -D), (D, -D), (D, D), (-D, D)):
        projecteur(P, (x * 0.93, y * 0.93, Hm - 0.4), V3((x, y, -1.2)).normalized(), 0.45)
    return P.finir()

def conv_tete():
    """Station de tête : local d'entraînement au-dessus du tambour, moteur, réducteur, goulotte vers la trémie de la baie."""
    P = PieceI('ind_conv_tete', dens=1.5)
    batiment(P, -3.0, 6.0, -3.6, 3.6, 0.0, 6.2, pas=2.2)
    P.boite((1.5, 0, -0.25), (9.6, 7.6, 0.5), CHARP, 0.0)
    P.boite((1.5, 0, 5.0), (9.06, 7.26, 0.4), ORANGE, 0.0)
    # tambour de tête visible par la face avant ouverte, carter, goulotte inclinée
    P.cyl((5.2, YB - 0.9, 1.1), (5.2, YB + 0.9, 1.1), 0.62, SOMBRE, 20, 0.01)
    tronc(P, (7.4, YB, -7.0), (1.4, 1.4), (2.6, 2.4), 6.6, CHARP)
    P.boite((6.6, YB, 0.6), (1.6, 2.4, 1.6), CHARP, 0.01)
    # entraînement sur une console côté +Y : moteur, accouplement, réducteur
    P.boite((5.2, 4.6, 0.6), (2.4, 2.0, 0.12), GRILLE, 0.0)
    P.cyl((5.2, 3.7, 1.3), (5.2, 5.3, 1.3), 0.45, PEINT, 16, 0.01)
    P.boite((5.2, 4.1, 1.2), (1.0, 0.8, 1.0), SOMBRE, 0.02)
    for k in range(8): P.boite((5.2 + 0.47 * math.cos(k * 0.785), 4.8, 1.3 + 0.47 * math.sin(k * 0.785)), (0.03, 1.0, 0.03), SOMBRE, 0.0)
    garde_corps(P, [(4.0, 3.6, 0.66), (4.0, 5.6, 0.66), (6.4, 5.6, 0.66), (6.4, 3.6, 0.66)])
    porte(P, (-3.0, 1.8, 0), (-1, 0, 0))
    P.boite((-3.9, 1.8, -0.05), (1.8, 2.0, 0.1), GRILLE, 0.0)
    projecteur(P, (6.1, 3.4, 5.6), (0.4, 0.3, -1), 0.45); projecteur(P, (6.1, -3.4, 5.6), (0.4, -0.3, -1), 0.45)
    P.cyl((-2.6, 3.2, 6.2), (-2.6, 3.2, 9.5), 0.07, CHARP, 8, 0.0); P.cyl((-2.6, 3.2, 9.5), (-2.6, 3.2, 9.75), 0.12, ROUGE, 8, 0.0)
    return P.finir()

def conv_queue():
    """Station de queue au fond de la fosse : trémie de réception sur charpente, mur de déversement des tombereaux et sa
    rampe, tambour de queue. Origine : début de la galerie (le sol est à z ≈ −6)."""
    P = PieceI('ind_conv_queue', dens=2.0)
    zs = -6.0
    # tambour de queue et châssis
    P.cyl((-0.6, YB - 0.9, 0.7), (-0.6, YB + 0.9, 0.7), 0.5, SOMBRE, 18, 0.01)
    for sy in (-1, 1): P.boite((0.8, YB + sy * 1.05, 0.7), (4.0, 0.12, 0.6), CHARP, 0.0)
    # trémie de réception : tronc de pyramide sur quatre poteaux, rehausses, grille
    tronc(P, (2.5, YB, 1.8), (2.4, 2.0), (8.5, 8.5), 4.6, ORANGE, 0.02)
    P.boite((2.5, YB, 6.6), (8.9, 8.9, 0.4), CHARP, 0.0)
    with P.seul('proche'):
        for k in range(9): P.boite((2.5 - 4 + k, YB, 6.85), (0.08, 8.5, 0.12), SOMBRE, 0.0)
    for sx in (-1, 1):
        for sy in (-1, 1):
            poutre_h(P, (2.5 + sx * 3.8, YB + sy * 3.8, zs - 1.5), (2.5 + sx * 3.8, YB + sy * 3.8, 6.4), 0.5, 0.45, CHARP)
    for z in (zs + 2.5, 0.0):
        for (ax, ay), (bx, by) in (((-1, -1), (1, -1)), ((1, -1), (1, 1)), ((1, 1), (-1, 1)), ((-1, 1), (-1, -1))):
            barre(P, (2.5 + ax * 3.8, YB + ay * 3.8, z), (2.5 + bx * 3.8, YB + by * 3.8, z), 0.25, 0.35, CHARP)
    for sx in (-1, 1): P.boite((2.5 + sx * 3.8, YB + 4.6, zs + 0.2), (1.2, 1.2, 1.4), BETON, 0.02)
    # mur de déversement en béton derrière la trémie, rampe d'accès des tombereaux, butoir
    P.boite((-5.0, YB, (zs - 2.0 + 6.6) / 2), (5.0, 16.0, 6.6 - zs + 2.0), BETON, 0.04)
    L = 34.0
    vs = [(-7.5, YB - 8, 6.6), (-7.5, YB + 8, 6.6), (-7.5 - L, YB + 8, zs - 0.5), (-7.5 - L, YB - 8, zs - 0.5),
          (-7.5, YB - 8, zs - 2.0), (-7.5, YB + 8, zs - 2.0)]
    P.poly(vs, [(0, 1, 2, 3), (4, 5, 1, 0), (3, 2, 5, 4), (0, 3, 4), (1, 5, 2)], BETON, 0.0)
    P.boite((-7.3, YB, 7.0), (0.8, 12.0, 0.8), BANDES, 0.01)
    for sy in (-1, 1):
        P.boite((-7.5 - L / 2, YB + sy * 8.2, (6.6 + zs) / 2), (L + 0.6, 0.4, 1.0), BETON, 0.02, Matrix.Rotation(math.atan2(6.6 - zs, L), 4, 'Y'))
    # escalier et passerelle d'accès à la trémie, lampes
    escalier(P, (2.5, YB - 6.0, zs), (2.5 + 7.5, YB - 6.0, 0.0), 1.0)
    P.boite((2.5 + 8.6, YB - 6.0, -0.03), (2.2, 1.4, 0.06), GRILLE, 0.0)
    P.boite((2.5, YB - 4.6, -0.03), (8.0, 1.4, 0.06), GRILLE, 0.0)
    for sx in (-1, 1): projecteur(P, (2.5 + sx * 3.8, YB - 3.8, 6.3), (sx * 0.3, -0.5, -1), 0.5)
    for y in (YB - 8.4, YB + 8.4): P.cyl((-5.0, y, 6.6), (-5.0, y, 10.5), 0.1, CHARP, 8, 0.0); projecteur(P, (-5.0, y, 10.6), (-1, 0, -0.6), 0.5)
    return P.finir()


# ================================================================ usine de concassage
def galerie(P, a, b, capot=True, larg=YT, haut=ZT):
    """Galerie de convoyeur en treillis de a à b (dessous, sur l'axe), dans une pièce : membrures, montants, diagonales,
    traverses, capot cintré au-dessus de la bande, passerelle."""
    a, b = V3(a), V3(b); d = b - a; L = d.length; x = d / L
    y = UP.cross(x).normalized() if abs(x.z) < 0.999 else V3((0, 1, 0)); z = x.cross(y)
    loc = lambda u, v, w: a + x * u + y * v + z * w
    R = Matrix((x, y, z)).transposed().to_4x4()
    n = max(1, round(L / PAN)); p = L / n
    for sy in (-1, 1):
        for w in (0.11, haut - 0.11): barre(P, loc(0, sy * larg, w), loc(L, sy * larg, w), 0.22, 0.22, CHARP, haut=z)
        with P.seul('proche'):                                   # au loin : membrures, traverses et capot seulement
            for k in range(n + 1): barre(P, loc(k * p, sy * larg, 0.22), loc(k * p, sy * larg, haut - 0.22), 0.16, 0.16, CHARP, haut=y)
            for k in range(n):
                wa, wb = (0.22, haut - 0.22) if k % 2 == 0 else (haut - 0.22, 0.22)
                barre(P, loc(k * p, sy * larg, wa), loc((k + 1) * p, sy * larg, wb), 0.12, 0.12, CHARP, haut=y)
    for k in range(n + 1): barre(P, loc(k * p, -larg, 0.1), loc(k * p, larg, 0.1), 0.14, 0.18, CHARP, haut=z)
    P.boite(loc(L / 2, 1.12, 0.22), (L, 1.3, 0.04), GRILLE, 0.0, R)
    if capot:
        m = 12; ang = [math.pi * i / m for i in range(m + 1)]
        ext = [loc(0, YB + math.cos(t) * 1.03, ZB + math.sin(t) * 1.03) for t in ang]
        inn = [loc(0, YB + math.cos(t) * 1.0, ZB + math.sin(t) * 1.0) for t in reversed(ang)]
        prof = ext + inn; k = len(prof)
        vs = prof + [q + x * L for q in prof]
        fs = [(i, (i + 1) % k, k + (i + 1) % k, k + i) for i in range(k)] + [tuple(reversed(range(k))), tuple(range(k, 2 * k))]
        P.poly(vs, fs, CONT)
    return loc

def chute(P, c, l=3.2, h=3.6, n=(0, 1, 0)):
    """Capotage de transfert contre un mur (départ d'une galerie) : caisson, toit, goulotte."""
    c, n = V3(c), V3(n).normalized(); R = repere(UP.cross(n))
    P.boite(c + n * 1.6 + UP * (h / 2), (l, 3.2, h), BARD, 0.0, R)
    P.boite(c + n * 1.6 + UP * (h + 0.1), (l + 0.3, 3.5, 0.2), SOMBRE, 0.0, R)
    P.boite(c + n * 1.6 + UP * 0.25, (l + 0.06, 3.26, 0.5), ORANGE, 0.0, R)

# cotes de l'usine (repère de la pièce ind_usine : x le long de la chaîne, de l'arrivée (+x) au départ (−x))
U_ARRIVEE, U_DEPART = (44.3, -6.1, 26.0), (-36.1, 0.44, 24.0)
U_PIQUAGES = {'tas0': (-10.0, 18.0, 9.0), 'tas1': (5.0, 18.0, 9.0), 'tas2': (30.0, 10.0, 9.0), 'silos': (20.0, -16.0, 14.0)}

def usine():
    P = PieceI('ind_usine', dens=3.0)
    # ---- réception : local de tête sur une charpente (la galerie de la fosse y arrive à z = 26)
    zr = 26.0
    for x in (39.0, 51.0):
        for y in (-12.5, 0.5):
            poutre_h(P, (x, y, -1.0), (x, y, zr), 0.6, 0.5, CHARP, haut=V3((1, 0, 0)))
            P.boite((x, y, -0.6), (1.4, 1.4, 1.6), BETON, 0.03)
    for z in (6.5, 13.0, 19.5, zr - 0.3):
        for (ax, ay), (bx, by) in (((39, -12.5), (51, -12.5)), ((51, -12.5), (51, 0.5)), ((51, 0.5), (39, 0.5)), ((39, 0.5), (39, -12.5))):
            barre(P, (ax, ay, z), (bx, by, z), 0.25, 0.4, CHARP)
    for z0 in (0.3, 6.8, 13.3, 19.8):
        for (ax, ay), (bx, by) in (((39, -12.5), (51, -12.5)), ((51, 0.5), (39, 0.5)), ((39, 0.5), (39, -12.5)), ((51, -12.5), (51, 0.5))):
            P.cyl((ax, ay, z0), (bx, by, z0 + 6.0), 0.09, CHARP, 6, 0.0)
            with P.seul('proche'): P.cyl((bx, by, z0), (ax, ay, z0 + 6.0), 0.09, CHARP, 6, 0.0)
    P.boite((45, -6, zr - 0.3), (14.4, 14.4, 0.6), BETONC, 0.03)
    batiment(P, 38.0, 52.0, -13.0, 1.0, zr, zr + 8.0, pas=2.4)
    P.boite((45, -6, zr + 6.6), (14.06, 14.06, 0.5), ORANGE, 0.0)
    fenetres(P, (40, -13, 0), (50, -13, 0), zr + 4.4, (0, -1, 0), 0.6, 3)
    tronc(P, (45, -6, zr - 5.5), (1.4, 1.4), (3.0, 3.0), 5.2, CHARP)                       # goulotte vers le concasseur
    barre(P, (40.5, -6.0, zr - 4.6), (36.0, -6.0, 12.0), 1.4, 1.4, CHARP)
    for k in range(4):                                                                       # escalier extérieur, côté +Y
        z0 = k * 6.5; xa, xb = (40.0, 50.0) if k % 2 == 0 else (50.0, 40.0)
        escalier(P, (xa, 1.6, z0), (xb, 1.6, z0 + 6.5), 1.0)
        P.boite((xb + (1.0 if k % 2 == 0 else -1.0), 1.6, z0 + 6.45), (2.0, 1.2, 0.06), GRILLE, 0.0)
    porte(P, (39.0 - 0.0, 1.0, zr), (0, 1, 0), lampe=True)
    # ---- concassage primaire : grand volume bardé, lanterneau, porte de manutention
    batiment(P, 14.0, 37.0, -16.0, 10.0, 0.0, 30.0, socle=1.5, pas=2.6)
    P.boite((25.5, -3, 29.2), (23.06, 26.06, 0.9), ORANGE, 0.0)
    batiment(P, 18.0, 33.0, -6.0, 0.0, 30.0, 33.5, pas=2.5, acrotere=0.3)
    fenetres(P, (18, -6, 0), (33, -6, 0), 31.6, (0, -1, 0), 0.9, 6); fenetres(P, (18, 0, 0), (33, 0, 0), 31.6, (0, 1, 0), 0.9, 6)
    fenetres(P, (15, -16, 0), (36, -16, 0), 21.0, (0, -1, 0), 0.8, 7); fenetres(P, (37, -15, 0), (37, 9, 0), 21.0, (1, 0, 0), 0.8, 8)
    P.boite((25.5, -16.12, 4.5), (8.0, 0.24, 9.0), SOMBRE, 0.02)                             # porte de manutention
    with P.seul('proche'):
        for k in range(18): P.boite((25.5, -16.26, 0.4 + k * 0.48), (7.8, 0.05, 0.06), CHARP, 0.0)
    P.boite((25.5, -16.3, 9.3), (8.6, 0.4, 0.5), BANDES, 0.0)
    porte(P, (16.5, -16.0, 0), (0, -1, 0)); porte(P, (37.0, 6.0, 0), (1, 0, 0))
    # ---- criblage : le plus large, deux lanterneaux, dépoussiéreurs en toiture
    batiment(P, -16.0, 14.0, -22.0, 18.0, 0.0, 23.0, socle=1.5, pas=2.5)
    P.boite((-1, -2, 22.3), (30.06, 40.06, 0.9), ORANGE, 0.0)
    for y0 in (-16.0, 6.0): batiment(P, -12.0, 10.0, y0, y0 + 6.0, 23.0, 25.5, pas=2.2, acrotere=0.3)
    fenetres(P, (-15, -22, 0), (13, -22, 0), 16.0, (0, -1, 0), 0.8, 9); fenetres(P, (-15, 18, 0), (13, 18, 0), 16.0, (0, 1, 0), 0.8, 9)
    for x, y in ((-6.0, 0.0), (4.0, 0.0)):
        P.cyl((x, y, 23.0), (x, y, 28.5), 1.6, PEINT, 24, 0.02)
        P.cyl((x, y, 28.5), (x, y, 29.2), 1.7, SOMBRE, 24, 0.02, r2=0.6)
        P.cyl((x, y, 26.0), (x - 4.0, y, 26.0), 0.45, PEINT, 12, 0.0)
        P.cyl((x - 4.0, y, 26.0), (x - 4.0, y, 23.0), 0.45, PEINT, 12, 0.0)
    P.boite((-6.0, -19.0, 4.0), (10.0, 6.0, 8.0), BARD, 0.0)                                 # sas de chargement
    P.boite((-6.0, -22.12, 3.5), (7.0, 0.24, 7.0), SOMBRE, 0.02)
    porte(P, (-14.0, -22.0, 0), (0, -1, 0)); porte(P, (-16.0, 10.0, 0), (-1, 0, 0))
    # ---- concassage secondaire
    batiment(P, -30.0, -16.0, -14.0, 14.0, 0.0, 17.0, socle=1.5, pas=2.4)
    fenetres(P, (-29, 14, 0), (-17, 14, 0), 12.0, (0, 1, 0), 0.8, 4)
    P.cyl((-23.0, 8.0, 17.0), (-23.0, 8.0, 22.0), 0.5, PEINT, 12, 0.0); P.cyl((-23.0, 8.0, 22.0), (-23.0, 8.0, 22.6), 0.9, SOMBRE, 12, 0.0, r2=0.2)
    porte(P, (-30.0, 10.0, 0), (-1, 0, 0))
    # ---- tour de reprise : charpente, silo tampon, local de départ (galerie vers la ville à z = 24)
    zl = 24.0
    for x in (-42.5, -29.5):
        for y in (-11.5, 6.5):
            poutre_h(P, (x, y, -1.0), (x, y, zl), 0.6, 0.5, CHARP, haut=V3((1, 0, 0)))
            P.boite((x, y, -0.6), (1.4, 1.4, 1.6), BETON, 0.03)
    for z in (8.0, 16.0, zl - 0.3):
        for (ax, ay), (bx, by) in (((-42.5, -11.5), (-29.5, -11.5)), ((-29.5, -11.5), (-29.5, 6.5)), ((-29.5, 6.5), (-42.5, 6.5)), ((-42.5, 6.5), (-42.5, -11.5))):
            barre(P, (ax, ay, z), (bx, by, z), 0.25, 0.4, CHARP)
    for (ax, ay), (bx, by) in (((-42.5, -11.5), (-29.5, -11.5)), ((-29.5, 6.5), (-42.5, 6.5)), ((-42.5, 6.5), (-42.5, -11.5))):
        for z0 in (0.3, 8.3):
            P.cyl((ax, ay, z0), (bx, by, z0 + 7.5), 0.1, CHARP, 6, 0.0)
            with P.seul('proche'): P.cyl((bx, by, z0), (ax, ay, z0 + 7.5), 0.1, CHARP, 6, 0.0)
    P.cyl((-36.0, -2.5, 12.0), (-36.0, -2.5, 22.5), 5.0, PEINT, 32, 0.03)                    # silo tampon
    P.cyl((-36.0, -2.5, 6.0), (-36.0, -2.5, 12.0), 1.0, PEINT, 32, 0.02, r2=5.0)
    for z in (14.0, 18.0, 22.0):
        with P.seul('proche'): P.anneau((-36.0, -2.5, z), UP, 4.98, 5.12, 0.18, CHARP, 32, 0.0)
    P.boite((-36.0, -2.5, 5.0), (2.0, 2.0, 2.0), CHARP, 0.0)
    P.boite((-36.0, -2.5, zl - 0.3), (13.4, 18.4, 0.6), BETONC, 0.03)
    batiment(P, -43.0, -29.0, -12.0, 7.0, zl, zl + 8.5, pas=2.4)
    P.boite((-36.0, -2.5, zl + 7.1), (14.06, 19.06, 0.5), ORANGE, 0.0)
    fenetres(P, (-43, -11, 0), (-43, 6, 0), zl + 4.5, (-1, 0, 0), 0.6, 4)
    for k in range(3):
        z0 = k * 8.0; ya, yb = (-10.5, 5.5) if k % 2 == 0 else (5.5, -10.5)
        escalier(P, (-44.2, ya, z0), (-44.2, yb, z0 + 8.0), 1.0)
    porte(P, (-43.0, 6.0, zl), (-1, 0, 0))
    P.boite((-44.2, 6.0, zl - 0.05), (2.4, 2.4, 0.1), GRILLE, 0.0)
    # ---- galeries intérieures : primaire → criblage (G1), criblage → reprise (G2)
    chute(P, (36.0, -16.0, 0.0), 6.0, 6.0, (0, -1, 0))
    galerie(P, (36.0, -21.0, 4.5), (8.0, -26.0, 25.0))
    batiment(P, 1.0, 10.0, -30.0, -20.0, 23.0, 29.5, pas=2.2, acrotere=0.4)
    for x in (1.5, 9.5): barre(P, (x, -29.5, 23.0), (x, -22.5, 16.0), 0.25, 0.25, CHARP)
    chute(P, (2.0, -22.0, 0.0), 5.0, 4.5, (0, -1, 0))
    galerie(P, (2.0, -26.5, 3.0), (-34.0, -10.5, 24.0))
    for t in (0.33, 0.66):                                                                    # chevalets des galeries
        for a, b in (((36.0, -21.0, 4.5), (8.0, -26.0, 25.0)), ((2.0, -26.5, 3.0), (-34.0, -10.5, 24.0))):
            a, b = V3(a), V3(b); q = a + (b - a) * t
            for sy in (-1, 1):
                pq = q + V3((0, sy * 2.2, 0))
                poutre_h(P, (pq.x, pq.y, -0.5), (pq.x, pq.y, q.z - 0.1), 0.4, 0.35, CHARP, haut=V3((1, 0, 0)))
            barre(P, q + V3((0, -2.4, -0.25)), q + V3((0, 2.4, -0.25)), 0.3, 0.4, CHARP)
    # départs des galeries vers les tas et les silos (posées dans la page) : capotages sur les murs
    chute(P, (-10.0, 18.0, 9.0 - 1.2), 4.0, 4.0, (0, 1, 0)); chute(P, (5.0, 18.0, 9.0 - 1.2), 4.0, 4.0, (0, 1, 0))
    chute(P, (30.0, 10.0, 9.0 - 1.2), 4.0, 4.0, (0, 1, 0)); chute(P, (20.0, -16.0, 14.0 - 1.2), 4.0, 4.0, (0, -1, 0))
    for (x, y, z), sy in (((-10.0, 18.0, 9.0), 1), ((5.0, 18.0, 9.0), 1), ((30.0, 10.0, 9.0), 1), ((20.0, -16.0, 14.0), -1)):
        for sx in (-1.6, 1.6): barre(P, (x + sx, y, z - 4.0), (x + sx, y + sy * 3.0, z - 1.2), 0.2, 0.2, CHARP)
    # ---- atelier et bureaux, poste électrique
    batiment(P, -80.0, -52.0, -28.0, 0.0, 0.0, 12.0, socle=1.0, pas=2.6)
    for y in (-21.0, -9.0):
        P.boite((-80.12, y, 3.6), (0.24, 7.0, 7.2), SOMBRE, 0.02)
        with P.seul('proche'):
            for k in range(14): P.boite((-80.26, y, 0.4 + k * 0.5), (0.05, 6.8, 0.06), CHARP, 0.0)
        P.boite((-80.3, y, 7.45), (0.4, 7.6, 0.4), BANDES, 0.0)
    batiment(P, -80.0, -64.0, 0.0, 10.0, 0.0, 7.5, socle=1.0, pas=2.4)
    fenetres(P, (-79, 10, 0), (-65, 10, 0), 4.0, (0, 1, 0), 1.1, 6); fenetres(P, (-80, 1, 0), (-80, 9, 0), 4.0, (-1, 0, 0), 1.1, 3)
    fenetres(P, (-79, -28, 0), (-53, -28, 0), 8.5, (0, -1, 0), 0.8, 8)
    porte(P, (-72.0, 10.0, 0), (0, 1, 0)); porte(P, (-52.0, -6.0, 0), (1, 0, 0))
    for x in (-74.0, -60.0):
        P.boite((x, -14.0, 12.8), (3.0, 2.0, 1.6), PLAST, 0.03); P.cyl((x + 2.5, -14, 12.0), (x + 2.5, -14, 14.5), 0.3, PEINT, 10, 0.0)
    P.boite((-56.0, 16.0, 0.2), (14.0, 12.0, 0.4), BETONC, 0.02)                            # poste électrique
    for k, x in enumerate((-60.0, -52.0)):
        P.boite((x, 16.0, 1.9), (3.0, 2.4, 3.0), SOMBRE, 0.03)
        for j in range(6): P.boite((x - 1.25 + j * 0.5, 17.5, 1.8), (0.06, 0.6, 2.4), SOMBRE, 0.0)
        for j in range(3): P.cyl((x - 0.8 + j * 0.8, 16.0, 3.4), (x - 0.8 + j * 0.8, 16.0, 4.6), 0.12, PLAST, 8, 0.0)
    garde_corps(P, [(-63, 10.2, 0.4), (-49, 10.2, 0.4), (-49, 21.8, 0.4), (-63, 21.8, 0.4), (-63, 10.2, 0.4)], h=2.0, pas=3.0, plinthe=False)
    # ---- éclairage et balises (projecteurs aux angles hauts, feux rouges sur les points hauts)
    for (x, y, z) in U_LAMPES:
        projecteur(P, (x, y, z), V3((math.copysign(0.4, x), math.copysign(0.4, y), -1.0)), 0.55)
    for (x, y, z) in ((45.0, -6.0, 34.6), (25.5, -3.0, 33.9), (-36.0, -2.5, 33.1), (-6.0, 0.0, 29.3)):
        P.cyl((x, y, z), (x, y, z + 2.5), 0.06, CHARP, 6, 0.0); P.cyl((x, y, z + 2.5), (x, y, z + 2.75), 0.12, ROUGE, 8, 0.0)
    # ---- garde-corps de toiture (accès de maintenance)
    garde_corps(P, [(-15.5, -21.5, 23.6), (13.5, -21.5, 23.6)]); garde_corps(P, [(14.5, -15.5, 30.6), (36.5, -15.5, 30.6)])
    return P.finir()

# projecteurs de l'usine (repris par la page pour les halos de nuit : surface/colonie.js, section 1002)
U_LAMPES = [(37.3, -16.3, 28.5), (13.7, -16.3, 28.5), (37.3, 10.3, 28.5), (14.3, -22.3, 21.5), (-16.3, -22.3, 21.5),
            (14.3, 18.3, 21.5), (-16.3, 18.3, 21.5), (-80.3, -28.3, 10.5), (-51.7, -28.3, 10.5), (-30.3, 14.3, 15.5)]

def silos():
    """Quatre silos de 14 m de diamètre en file (x = −27, −9, 9, 27), jupes sur poteaux, galerie de toiture et local de
    tête côté −X (la galerie d'alimentation y arrive à (−38, 0, 30)). Origine : milieu de la file, au sol."""
    P = PieceI('ind_silos', dens=3.0)
    for xs in (-27.0, -9.0, 9.0, 27.0):
        P.cyl((xs, 0, 7.5), (xs, 0, 27.0), 7.0, PEINT, 48, 0.02, caps=False)
        P.cyl((xs, 0, 27.0), (xs, 0, 29.6), 7.1, PEINT, 48, 0.03, r2=1.4)
        P.cyl((xs, 0, 29.6), (xs, 0, 30.0), 1.4, SOMBRE, 16, 0.01)
        P.cyl((xs, 0, 4.0), (xs, 0, 7.5), 0.8, PEINT, 32, 0.02, r2=7.0)
        P.anneau((xs, 0, 7.2), UP, 6.6, 7.25, 0.7, CHARP, 48, 0.0)
        with P.seul('proche'):
            for z in np.arange(10.5, 27.0, 3.5): P.anneau((xs, 0, z), UP, 6.99, 7.1, 0.16, PEINT, 48, 0.0)
            for k in range(12):
                a = k * math.pi / 6; P.boite((xs + math.cos(a) * 7.03, math.sin(a) * 7.03, 17.2), (0.08, 0.08, 19.4), PEINT, 0.0, Matrix.Rotation(a, 4, 'Z'))
        for k in range(8):
            a = k * math.pi / 4 + math.pi / 8; q = V3((xs + math.cos(a) * 6.4, math.sin(a) * 6.4, 0))
            poutre_h(P, q + V3((0, 0, -0.8)), q + V3((0, 0, 7.0)), 0.5, 0.45, CHARP, haut=V3((math.cos(a), math.sin(a), 0)))
            P.boite(q + V3((0, 0, -0.4)), (1.2, 1.2, 1.2), BETON, 0.02)
        for k in range(8):
            a0, a1 = k * math.pi / 4 + math.pi / 8, (k + 1) * math.pi / 4 + math.pi / 8
            if k in (1, 5): continue                                                        # passage des camions
            pa, pb = V3((xs + math.cos(a0) * 6.4, math.sin(a0) * 6.4, 0)), V3((xs + math.cos(a1) * 6.4, math.sin(a1) * 6.4, 0))
            P.cyl(pa + UP * 0.4, pb + UP * 6.4, 0.08, CHARP, 6, 0.0)
            with P.seul('proche'): P.cyl(pb + UP * 0.4, pa + UP * 6.4, 0.08, CHARP, 6, 0.0)
        P.boite((xs, 0, 3.4), (1.4, 1.4, 1.2), CHARP, 0.0)                                   # vanne de vidange
        P.boite((xs, 0, 2.6), (0.7, 0.7, 0.8), ORANGE, 0.0)
        P.boite((xs, -7.2, 24.0), (4.0, 0.08, 1.2), ORANGE, 0.0)                             # bandeau de repérage
    echelle(P, (-27.0 - 7.15, 0.0, 7.6), 22.0, (-1, 0, 0))
    galerie(P, (-34.0, 0, 30.2), (34.0, 0, 30.2))
    for xs in (-27.0, -9.0, 9.0, 27.0): P.boite((xs, 0, 30.1), (1.2, 4.4, 0.2), CHARP, 0.0)
    batiment(P, -42.0, -33.0, -4.5, 4.5, 29.0, 36.0, pas=2.2, acrotere=0.4)
    P.boite((-37.5, 0, 28.8), (9.4, 9.4, 0.4), CHARP, 0.0)
    for x in (-41.5, -33.5):
        for y in (-4.0, 4.0):
            poutre_h(P, (x, y, -0.8), (x, y, 28.6), 0.5, 0.45, CHARP, haut=V3((1, 0, 0)))
            P.boite((x, y, -0.4), (1.2, 1.2, 1.2), BETON, 0.02)
    for z0 in (0.3, 9.8, 19.3):
        for (ax, ay), (bx, by) in (((-41.5, -4), (-33.5, -4)), ((-41.5, 4), (-33.5, 4)), ((-41.5, -4), (-41.5, 4))):
            P.cyl((ax, ay, z0), (bx, by, z0 + 9.0), 0.09, CHARP, 6, 0.0)
    P.cyl((-37.5, 0, 36.3), (-37.5, 0, 38.8), 0.06, CHARP, 6, 0.0); P.cyl((-37.5, 0, 38.8), (-37.5, 0, 39.05), 0.12, ROUGE, 8, 0.0)
    for x in (-27.0, 27.0): projecteur(P, (x, -7.4, 27.5), (0, -0.6, -1), 0.5)
    projecteur(P, (-42.3, -4.6, 35.5), (-0.5, -0.5, -1), 0.5)
    return P.finir()

def stock():
    """Tas de minerai conique (rayon ≈ 30 m, hauteur 20 m) : pente d'éboulement irrégulière, coulées, sommet arrondi par
    la chute de l'empileur (côté +X ici). Origine : centre, au sol."""
    P = PieceI('ind_stock', dens=3.5)
    def rayon(a, t):
        n = C.noise.noise(V3((math.cos(a) * 1.6, math.sin(a) * 1.6, t * 2.0))) * 0.08 + C.noise.noise(V3((math.cos(a) * 5, math.sin(a) * 5, 3.0))) * 0.03
        return 30.0 * (1 + n) * (1 + 0.06 * math.cos(a))
    def cone(nA, nR):
        vs, fs = [], []
        for i in range(nR + 1):
            t = i / (nR + 1)                                                             # 0 au pied, vers 1 au sommet
            for j in range(nA):
                a = 2 * math.pi * j / nA; R = rayon(a, t) * (1 - t)
                z = 20.0 * (1 - (1 - t) ** 1.15) - (0.8 if i == 0 else 0.0)
                vs.append((math.cos(a) * R, math.sin(a) * R, z))
        for i in range(nR):
            for j in range(nA):
                k, l = i * nA + j, i * nA + (j + 1) % nA
                fs.append((k, l, l + nA, k + nA))
        vs.append((0, 0, 19.6)); c = len(vs) - 1
        for j in range(nA): fs.append((nR * nA + j, nR * nA + (j + 1) % nA, c))
        P.poly(vs, fs, MINERAI)
    with P.seul('proche'): cone(112, 26)
    with P.seul('loin'): cone(28, 7)
    return P.finir()

def empileur():
    """Empileur radial : flèche en treillis de la queue (x = −40, au sol, côté usine) à la tête au-dessus du tas (x = −2,
    z = 23), chevalet sur bogie à roues, trémie de queue, goulotte. Origine : centre du tas, au sol."""
    P = PieceI('ind_empileur', dens=6.0)
    a, b = V3((-40.0, 0, 2.2)), V3((-3.0, 0, 23.0))
    loc = galerie(P, a, b, capot=False, larg=1.2, haut=1.8)
    d = (b - a).normalized()
    with P.seul('proche'):
        L = (b - a).length
        for k in range(int(L / 2.6)):
            q = a + d * (1.3 + k * 2.6); P.cyl(q + V3((0, -0.6, 1.0)), q + V3((0, 0.6, 1.0)), 0.07, SOMBRE, 8, 0.0, caps=False)
    barre(P, a + V3((0, 0, 1.15)), b + V3((0, 0, 1.15)), 1.0, 0.02, CAOUT)
    q = a + d * 22.0
    for sy in (-1, 1):                                                                       # chevalet et bogie
        P.cyl((q.x - 3.0, sy * 3.2, 1.2), (q.x, sy * 1.2, q.z - 0.2), 0.22, ORANGE, 10, 0.0)
        P.cyl((q.x + 3.0, sy * 3.2, 1.2), (q.x, sy * 1.2, q.z - 0.2), 0.22, ORANGE, 10, 0.0)
        P.boite((q.x, sy * 3.2, 1.0), (7.4, 0.6, 0.6), ORANGE, 0.02)
        with P.seul('proche'):
            for sx in (-1, 1): P.cyl((q.x + sx * 2.8, sy * 3.2 - 0.35, 0.7), (q.x + sx * 2.8, sy * 3.2 + 0.35, 0.7), 0.7, CAOUT, 16, 0.0)
    barre(P, (q.x, -3.2, 1.0), (q.x, 3.2, 1.0), 0.5, 0.5, ORANGE)
    P.boite((q.x - 1.8, 2.2, 2.4), (1.6, 1.2, 1.4), PLAST, 0.03)                               # armoire et moteur de translation
    P.boite((-41.0, 0, 1.2), (3.0, 3.0, 2.4), BETON, 0.03)                                     # pivot et trémie de queue
    tronc(P, (-39.5, 0, 3.0), (1.2, 1.2), (2.8, 2.6), 1.8, ORANGE)
    P.cyl((-3.0, -0.9, 23.6), (-3.0, 0.9, 23.6), 0.45, SOMBRE, 16, 0.0)
    tronc(P, (-1.6, 0, 19.0), (1.0, 1.0), (1.8, 1.8), 4.4, ORANGE)
    P.boite((-1.6, 0, 18.2), (1.0, 1.0, 1.6), CAOUT, 0.0)
    projecteur(P, (-4.0, 0.9, 24.6), (0.6, 0.2, -1), 0.45)
    return P.finir()

def mat():
    """Mât d'éclairage de 18 m : fût conique, échelle à crinoline, couronne de quatre projecteurs. Origine : pied."""
    P = PieceI('ind_mat', dens=2.0)
    P.boite((0, 0, -0.5), (1.4, 1.4, 1.2), BETON, 0.03)
    P.boite((0, 0, 0.12), (0.8, 0.8, 0.05), SOMBRE, 0.0)
    P.cyl((0, 0, 0.1), (0, 0, 18.0), 0.3, PEINT, 12, 0.0, r2=0.16)
    with P.seul('proche'):
        for k in range(4): P.cyl((0.28 * math.cos(k * 1.571 + 0.78), 0.28 * math.sin(k * 1.571 + 0.78), 0.14), (0.28 * math.cos(k * 1.571 + 0.78), 0.28 * math.sin(k * 1.571 + 0.78), 0.3), 0.03, SOMBRE, 6, 0.0)
        P.boite((0.31, 0, 1.3), (0.06, 0.3, 0.45), PLAST, 0.0)
    echelle(P, (-0.4, 0, 0.2), 17.6, (-1, 0, 0), cage=True)
    P.anneau((0, 0, 17.8), UP, 0.2, 1.2, 0.08, GRILLE, 16, 0.0)
    for k in range(4):
        a = k * math.pi / 2 + math.pi / 4; d = V3((math.cos(a), math.sin(a), 0))
        barre(P, (0, 0, 18.2), d * 1.05 + V3((0, 0, 18.4)), 0.08, 0.08, CHARP)
        projecteur(P, d * 1.1 + V3((0, 0, 18.3)), (d.x * 0.6, d.y * 0.6, -1), 0.55)
    garde_corps(P, [V3((math.cos(k * 0.785) * 1.15, math.sin(k * 0.785) * 1.15, 17.88)) for k in range(9)], h=1.0, pas=1.0, plinthe=False)
    return P.finir()


# ================================================================ centrale à fusion (hélium-3) et radiateurs
BETONP = 'ville_beton_panneaux'

def tore(P, c, R, r, m, nU=96, nV=16):
    """Tore d'axe Z (poly) : grand rayon R, petit rayon r."""
    c = V3(c); vs, fs = [], []
    for i in range(nU):
        u = 2 * math.pi * i / nU; cu, su = math.cos(u), math.sin(u)
        for j in range(nV):
            v = 2 * math.pi * j / nV; rr = R + r * math.cos(v)
            vs.append(c + V3((cu * rr, su * rr, r * math.sin(v))))
    for i in range(nU):
        for j in range(nV):
            a, b = i * nV + j, i * nV + (j + 1) % nV; a2, b2 = ((i + 1) % nU) * nV + j, ((i + 1) % nU) * nV + (j + 1) % nV
            fs.append((a, a2, b2, b))
    P.poly(vs, fs, m)

def reacteur():
    """Enceinte du réacteur (cylindre de 46 m de rayon, 36 m de haut, dôme surbaissé de 16 m), tore de confinement
    (R = 64 m, r = 7 m, axe à z = 12) et ses bobinages, chevalets, tuyauteries radiales, passerelles, sas et tampon
    d'équipement. Origine : centre, au sol."""
    P = PieceI('ind_reacteur', dens=4.0)
    Rc, Hc = 46.0, 36.0
    P.cyl((0, 0, -1.5), (0, 0, 1.2), Rc + 1.6, BETON, 96, 0.04)                                  # radier
    P.cyl((0, 0, 1.2), (0, 0, Hc), Rc, BETONP, 96, 0.0, caps=False)
    P.anneau((0, 0, Hc - 1.2), UP, Rc - 0.2, Rc + 1.0, 1.6, BETONC, 96, 0.02)                    # ceinture haute
    with P.seul('proche'):
        for z in np.arange(5.7, Hc - 1.5, 4.5): P.anneau((0, 0, z), UP, Rc - 0.05, Rc + 0.08, 0.12, BETONC, 96, 0.0)
    for k in range(12):                                                                          # contreforts
        a = k * math.pi / 6 + math.pi / 12; d = V3((math.cos(a), math.sin(a), 0))
        P.boite(d * (Rc + 0.6) + UP * (Hc / 2 - 0.2), (1.4, 2.4, Hc - 1.6), BETONC, 0.03, Matrix.Rotation(a, 4, 'Z'))
    dome = lambda p: V3((p.x, p.y, max(p.z, 0.0)))
    P.sphere((0, 0, Hc), (Rc + 0.3, Rc + 0.3, 16.0), PEINT, 96, 32, forme=dome)
    with P.seul('proche'):
        for k in range(24):                                                                      # nervures méridiennes
            a = k * math.pi / 12; pts = []
            for i in range(13):
                t = i / 12 * math.pi / 2; pts.append(V3((math.cos(a) * math.cos(t) * (Rc + 0.45), math.sin(a) * math.cos(t) * (Rc + 0.45), Hc + 16.15 * math.sin(t))))
            for p0, p1 in zip(pts[:-1], pts[1:]): barre(P, p0, p1, 0.35, 0.3, PEINT)
    P.cyl((0, 0, Hc + 15.6), (0, 0, Hc + 17.4), 7.0, SOMBRE, 32, 0.03)                           # couronne et évents
    for k in range(6):
        a = k * math.pi / 3; P.cyl((math.cos(a) * 4.5, math.sin(a) * 4.5, Hc + 17.4), (math.cos(a) * 4.5, math.sin(a) * 4.5, Hc + 19.0), 0.6, PEINT, 12, 0.02)
    garde_corps(P, [V3((math.cos(k * math.pi / 8) * 6.8, math.sin(k * math.pi / 8) * 6.8, Hc + 17.4)) for k in range(17)], pas=2.0, plinthe=False)
    for k in range(4):
        a = k * math.pi / 2 + 0.3; P.cyl((math.cos(a) * 5.5, math.sin(a) * 5.5, Hc + 17.4), (math.cos(a) * 5.5, math.sin(a) * 5.5, Hc + 21.0), 0.08, CHARP, 6, 0.0)
        P.cyl((math.cos(a) * 5.5, math.sin(a) * 5.5, Hc + 21.0), (math.cos(a) * 5.5, math.sin(a) * 5.5, Hc + 21.3), 0.16, ROUGE, 8, 0.0)
    # tampon d'équipement (vers +Y) et sas du personnel (vers −X) contre l'enceinte
    P.cyl((0, Rc - 0.9, 9.0), (0, Rc + 0.4, 9.0), 7.5, SOMBRE, 40, 0.02)
    P.anneau((0, Rc + 0.9, 9.0), (0, 1, 0), 5.4, 7.2, 0.4, PEINT, 40, 0.0)
    P.boite((0, Rc + 1.3, 1.5), (14.0, 3.0, 0.4), BETON, 0.02)
    batiment(P, -Rc - 9.0, -Rc + 1.0, -4.5, 4.5, 0.0, 8.0, pas=2.4, socle=0.6)            # sous le tore (r < 55), entre les tuyauteries
    porte(P, (-Rc - 9.0, -1.4, 0.0), (-1, 0, 0)); porte(P, (-Rc - 9.0, 2.2, 0.0), (-1, 0, 0), 2.2, 3.0, False)
    fenetres(P, (-Rc - 8, -4.5, 0), (-Rc - 1, -4.5, 0), 5.0, (0, -1, 0), 0.7, 3)
    # tore de confinement : coque sombre, 24 bobinages, chevalets
    R0, r0, zt = 64.0, 7.0, 12.0
    with P.seul('proche'): tore(P, (0, 0, zt), R0, r0, SOMBRE, 128, 20)
    with P.seul('loin'): tore(P, (0, 0, zt), R0, r0, SOMBRE, 64, 10)
    for k in range(24):
        a = 2 * math.pi * (k + 0.5) / 24; d = V3((math.cos(a), math.sin(a), 0)); t = V3((-d.y, d.x, 0))
        P.anneau(d * R0 + UP * zt - t * 0.9, t, r0 - 0.1, r0 + 1.4, 1.8, PEINT, 24, 0.03)
        with P.seul('proche'):
            P.boite(d * (R0 + r0 + 1.2) + UP * zt, (1.0, 2.0, 2.2), SOMBRE, 0.02, Matrix.Rotation(a, 4, 'Z'))      # boîtes de jonction
            P.cyl(d * (R0 + r0 + 1.7) + UP * zt, d * (R0 + r0 + 1.7) + UP * 0.3, 0.18, PLAST, 8, 0.0)
    for k in range(12):
        a = 2 * math.pi * k / 12; d = V3((math.cos(a), math.sin(a), 0)); t = V3((-d.y, d.x, 0))
        for s in (-1, 1):
            base = d * (R0 + s * 4.5) + V3((0, 0, -0.3)); top = d * (R0 + s * 2.0) + UP * (zt - r0 + 0.8)
            poutre_h(P, base, top, 0.8, 0.7, CHARP, haut=t)
        barre(P, d * (R0 - 3.0) + UP * (zt - r0 + 0.4), d * (R0 + 3.0) + UP * (zt - r0 + 0.4), 1.2, 0.8, CHARP)
        P.boite(d * R0 + UP * 0.2, (11.0, 3.0, 1.2), BETON, 0.03, Matrix.Rotation(a, 4, 'Z'))
    # tuyauteries radiales (fluide caloporteur) et passerelles de l'enceinte au tore
    for k in range(8):
        a = 2 * math.pi * k / 8 + math.pi / 24; d = V3((math.cos(a), math.sin(a), 0)); t = V3((-d.y, d.x, 0))
        for s in (-1, 1):
            p0, p1 = d * (Rc + 0.2) + t * (s * 1.4) + UP * (zt - 2.0), d * (R0 - r0 + 0.3) + t * (s * 1.4) + UP * (zt - 2.0)
            P.cyl(p0, p1, 0.75, PEINT, 16, 0.0)
            with P.seul('proche'):
                for f in (0.25, 0.75): P.cyl(p0.lerp(p1, f) - d * 0.12, p0.lerp(p1, f) + d * 0.12, 0.92, SOMBRE, 16, 0.0)
        q = d * ((Rc + R0 - r0) / 2)
        poutre_h(P, q + UP * -0.5, q + UP * (zt - 2.9), 0.5, 0.5, CHARP, haut=d)
        barre(P, q - t * 2.4 + UP * (zt - 2.9), q + t * 2.4 + UP * (zt - 2.9), 0.4, 0.4, CHARP)
    for k in range(4):                                                                           # passerelles et escaliers
        a = 2 * math.pi * k / 4 + math.pi / 4 - 0.12; d = V3((math.cos(a), math.sin(a), 0)); t = V3((-d.y, d.x, 0))
        zp = zt + r0 + 0.3
        p0, p1 = d * (Rc + 1.0) + UP * zp, d * (R0 + 1.0) + UP * zp
        P.boite((p0 + p1) / 2 - UP * 0.05, ((p1 - p0).length, 1.6, 0.1), GRILLE, 0.0, repere(d))
        barre(P, p0 - UP * 0.35, p1 - UP * 0.35, 1.6, 0.45, CHARP)
        garde_corps(P, [p0 + t * 0.8, p1 + t * 0.8]); garde_corps(P, [p0 - t * 0.8, p1 - t * 0.8])
        b0 = d * (R0 + r0 + 3.0) + t * 3.0; escalier(P, b0 + t * 22.0, b0 + UP * zp, 1.2)
        P.boite(d * (R0 + r0 + 3.0) + UP * (zp - 0.05), (3.0, 3.0, 0.1), GRILLE, 0.0, Matrix.Rotation(a, 4, 'Z'))
        barre(P, d * (R0 + r0 + 3.0) + UP * zp, d * (R0 + 1.5) + UP * zp, 1.4, 0.4, CHARP)
        P.boite(d * (R0 + r0 + 3.0) + UP * (zp / 2), (0.5, 0.5, zp), CHARP, 0.0)
    # collecteur annulaire au sol, sur sellettes
    Rr = 76.0
    for a0, a1 in ((30.0, 185.0), (245.0, 330.0)):
        n = int((a1 - a0) / 5); arc = [V3((math.cos(math.radians(a0 + (a1 - a0) * k / n)) * Rr, math.sin(math.radians(a0 + (a1 - a0) * k / n)) * Rr, 1.4)) for k in range(n + 1)]
        for p0, p1 in zip(arc[:-1], arc[1:]): P.cyl(p0, p1, 0.6, PEINT, 12, 0.0, caps=False)
        for p in arc[::3]: P.boite(p - UP * 0.9, (0.6, 1.6, 0.9), BETON, 0.0, Matrix.Rotation(math.atan2(p.y, p.x), 4, 'Z'))
        for p in (arc[0], arc[-1]): P.cyl(p, p * (1 - 1.2 / Rr), 0.75, SOMBRE, 12, 0.0)       # brides d'extrémité
    # éclairage : projecteurs sur la ceinture haute
    for k in range(8):
        a = 2 * math.pi * k / 8 + 0.2; d = V3((math.cos(a), math.sin(a), 0))
        projecteur(P, d * (Rc + 1.3) + UP * (Hc - 0.2), d * 0.6 + V3((0, 0, -1)), 0.7)
    return P.finir()

R_LAMPES = [(math.cos(2 * math.pi * k / 8 + 0.2) * 47.3, math.sin(2 * math.pi * k / 8 + 0.2) * 47.3, 35.8) for k in range(8)]

def turbines():
    """Hall de conversion (120 × 34 × 22 m), lanterneau, ventilations, poste de transformation et passerelle à
    tuyauteries vers le réacteur (côté −X). Origine : centre, au sol."""
    P = PieceI('ind_turbines', dens=3.0)
    batiment(P, -60.0, 60.0, -17.0, 17.0, 0.0, 22.0, socle=1.2, pas=3.0)
    P.boite((0, 0, 21.2), (120.06, 34.06, 1.0), ORANGE, 0.0)
    batiment(P, -50.0, 50.0, -3.0, 3.0, 22.0, 25.0, pas=2.5, acrotere=0.3)
    fenetres(P, (-50, -3, 0), (50, -3, 0), 23.6, (0, -1, 0), 1.0, 30); fenetres(P, (-50, 3, 0), (50, 3, 0), 23.6, (0, 1, 0), 1.0, 30)
    fenetres(P, (-59, -17, 0), (59, -17, 0), 15.5, (0, -1, 0), 1.0, 26); fenetres(P, (-59, 17, 0), (59, 17, 0), 15.5, (0, 1, 0), 1.0, 26)
    for x in (-36.0, 0.0, 36.0):                                                                 # portes de manutention
        P.boite((x, -17.12, 5.0), (9.0, 0.24, 10.0), SOMBRE, 0.02)
        with P.seul('proche'):
            for k in range(20): P.boite((x, -17.26, 0.4 + k * 0.48), (8.8, 0.05, 0.06), CHARP, 0.0)
        P.boite((x, -17.3, 10.3), (9.6, 0.4, 0.5), BANDES, 0.0)
    for x in (-52.0, -20.0, 18.0, 52.0): porte(P, (x, -17.0, 0), (0, -1, 0))
    porte(P, (60.0, 8.0, 0), (1, 0, 0))
    for k in range(8):                                                                           # centrales de ventilation
        x = -42.0 + k * 12.0
        P.boite((x, 10.0, 22.9), (5.0, 3.0, 1.8), PLAST, 0.03)
        P.cyl((x + 1.2, 10.0, 23.8), (x + 1.2, 10.0, 24.1), 0.9, SOMBRE, 16, 0.0)
        P.cyl((x - 1.2, 10.0, 23.8), (x - 1.2, 10.0, 24.1), 0.9, SOMBRE, 16, 0.0)
    for x in (-30.0, 30.0): P.cyl((x, -10.0, 22.0), (x, -10.0, 28.0), 0.8, PEINT, 16, 0.0); P.cyl((x, -10.0, 28.0), (x, -10.0, 28.4), 1.1, SOMBRE, 16, 0.0, r2=0.5)
    # poste de transformation (côté +Y) : dalle, transformateurs à radiateurs, traversées, portique, clôture
    P.boite((10.0, 28.0, 0.2), (46.0, 18.0, 0.4), BETONC, 0.02)
    for k, x in enumerate((-6.0, 10.0, 26.0)):
        P.boite((x, 26.0, 2.6), (6.0, 4.0, 4.4), SOMBRE, 0.03)
        for j in range(10):
            P.boite((x - 2.7 + j * 0.6, 28.6, 2.4), (0.08, 1.2, 3.4), SOMBRE, 0.0)
        for j in range(3):
            P.cyl((x - 1.6 + j * 1.6, 25.0, 4.8), (x - 1.6 + j * 1.6, 25.0, 6.6), 0.18, PLAST, 8, 0.0)
            with P.seul('proche'):
                for z in np.arange(5.0, 6.6, 0.3): P.cyl((x - 1.6 + j * 1.6, 25.0, z), (x - 1.6 + j * 1.6, 25.0, z + 0.1), 0.28, PLAST, 8, 0.0)
        P.boite((x, 26.0, 0.6), (7.0, 5.0, 0.4), BETON, 0.0)
    for x in (-12.0, 32.0):
        for y in (22.0, 34.0): poutre_h(P, (x, y, 0.4), (x, y, 12.0), 0.5, 0.5, CHARP)
        barre(P, (x, 22.0, 12.0), (x, 34.0, 12.0), 0.5, 0.6, CHARP)
    barre(P, (-12.0, 22.0, 12.0), (32.0, 22.0, 12.0), 0.5, 0.6, CHARP); barre(P, (-12.0, 34.0, 12.0), (32.0, 34.0, 12.0), 0.5, 0.6, CHARP)
    with P.seul('proche'):
        for x in (-6.0, 10.0, 26.0):
            for j in range(3): P.cyl((x - 1.6 + j * 1.6, 25.0, 6.6), (x - 1.6 + j * 1.6, 22.0, 11.7), 0.03, SOMBRE, 4, 0.0)
    garde_corps(P, [(-13.5, 19.2, 0.4), (-13.5, 36.8, 0.4), (33.5, 36.8, 0.4), (33.5, 19.2, 0.4)], h=2.2, pas=3.0, plinthe=False)
    # passerelle à tuyauteries vers le réacteur (côté −X)
    for x in (-62.0, -68.0, -74.0):
        for y in (-5.0, 5.0): poutre_h(P, (x, y, -0.5), (x, y, 9.4), 0.45, 0.45, CHARP)
        barre(P, (x, -5.5, 9.5), (x, 5.5, 9.5), 0.4, 0.5, CHARP)
    for k, y in enumerate((-3.0, -0.8, 1.6, 3.6)):
        r = (1.0, 1.0, 0.6, 0.4)[k]; P.cyl((-60.0, y, 10.0 + r), (-77.0, y, 10.0 + r), r, PEINT if k < 2 else SOMBRE, 16, 0.0)
    P.boite((-68.0, 0, 9.85), (14.0, 11.0, 0.3), CHARP, 0.0)
    # éclairage
    for x in (-59.0, -20.0, 20.0, 59.0):
        for y in (-17.3, 17.3): projecteur(P, (x, y, 20.0), (0, math.copysign(0.5, y), -1), 0.6)
    for (x, y, z) in ((-50.0, 0.0, 25.3), (50.0, 0.0, 25.3)):
        P.cyl((x, y, z), (x, y, z + 2.5), 0.06, CHARP, 6, 0.0); P.cyl((x, y, z + 2.5), (x, y, z + 2.75), 0.12, ROUGE, 8, 0.0)
    return P.finir()

def annexe():
    """Bâtiment de commande (60 × 30 × 14 m, deux étages de bureaux vitrés) : auvent d'entrée, équipements de toiture,
    mât d'antennes. Origine : centre, au sol."""
    P = PieceI('ind_annexe', dens=3.0)
    batiment(P, -30.0, 30.0, -15.0, 15.0, 0.0, 14.0, socle=0.8, pas=2.5)
    P.boite((0, 0, 7.2), (60.12, 30.12, 0.5), SOMBRE, 0.0)
    for z in (3.6, 10.4):
        fenetres(P, (-29, -15, 0), (29, -15, 0), z, (0, -1, 0), 1.6, 18); fenetres(P, (-29, 15, 0), (29, 15, 0), z, (0, 1, 0), 1.6, 18)
        fenetres(P, (-30, -14, 0), (-30, 14, 0), z, (-1, 0, 0), 1.6, 8); fenetres(P, (30, -14, 0), (30, 14, 0), z, (1, 0, 0), 1.6, 8)
    P.boite((0, -15.12, 1.5), (5.0, 0.24, 3.0), HUBLOT, 0.0)                                     # entrée vitrée
    P.boite((0, -18.0, 3.9), (10.0, 6.0, 0.3), SOMBRE, 0.03)
    for x in (-4.6, 4.6): P.cyl((x, -20.6, 0), (x, -20.6, 3.8), 0.15, CHARP, 10, 0.0)
    P.boite((0, -17.5, 3.68), (8.0, 0.3, 0.06), LAMPE, 0.0)
    P.boite((0, -15.15, 5.0), (12.0, 0.1, 1.2), ORANGE, 0.0)                                     # bandeau d'enseigne
    for k in range(4):
        x = -18.0 + k * 12.0; P.boite((x, 6.0, 15.0), (6.0, 4.0, 2.0), PLAST, 0.03)
        P.cyl((x - 1.5, 6.0, 16.0), (x - 1.5, 6.0, 16.3), 1.0, SOMBRE, 16, 0.0); P.cyl((x + 1.5, 6.0, 16.0), (x + 1.5, 6.0, 16.3), 1.0, SOMBRE, 16, 0.0)
    P.cyl((22.0, -8.0, 14.0), (22.0, -8.0, 26.0), 0.12, CHARP, 8, 0.0); P.cyl((22.0, -8.0, 26.0), (22.0, -8.0, 26.3), 0.15, ROUGE, 8, 0.0)
    for k in range(3):
        a = k * 2.094; P.cyl((22.0 + math.cos(a) * 4.0, -8.0 + math.sin(a) * 4.0, 14.0), (22.0, -8.0, 22.0), 0.01, SOMBRE, 4, 0.0)
    dn = V3((0.5, -0.4, 0.75)).normalized(); dc = V3((14.0, -8.0, 16.6))
    P.sphere(dc + dn * 0.1, (1.6, 1.6, 0.25), PEINT, 24, 8, C.rot_vers(dn), lambda p: V3((p.x, p.y, p.z if p.z < 0 else p.z * 0.35)))
    P.cyl((14.0, -8.0, 14.0), (14.0, -8.0, 16.4), 0.15, CHARP, 8, 0.0)
    garde_corps(P, [(-29.6, -14.6, 14.0), (29.6, -14.6, 14.0)])
    for (x, y) in ((-30.3, -15.3), (30.3, -15.3), (-30.3, 15.3), (30.3, 15.3)): projecteur(P, (x, y, 13.0), (math.copysign(0.5, x), math.copysign(0.5, y), -1), 0.5)
    return P.finir()

def sphere_res():
    """Réservoir sphérique (rayon 9 m, centre à z = 10) sur huit poteaux contreventés : échelle, plate-forme sommitale,
    trou d'homme, tuyauterie de fond. Origine : centre, au sol."""
    P = PieceI('ind_sphere', dens=2.5)
    P.sphere((0, 0, 10.0), (9.0, 9.0, 9.0), PEINT, 48, 24)
    with P.seul('proche'): P.anneau((0, 0, 9.9), UP, 8.98, 9.12, 0.2, PEINT, 48, 0.0)
    for k in range(8):
        a = k * math.pi / 4; d = V3((math.cos(a), math.sin(a), 0))
        poutre_h(P, d * 9.0 + UP * -0.6, d * 9.0 + UP * 10.0, 0.45, 0.45, CHARP, haut=d)
        P.boite(d * 9.0 + UP * -0.2, (1.1, 1.1, 1.0), BETON, 0.02)
        a1 = (k + 1) * math.pi / 4; d1 = V3((math.cos(a1), math.sin(a1), 0))
        P.cyl(d * 9.0 + UP * 0.5, d1 * 9.0 + UP * 7.0, 0.07, CHARP, 6, 0.0)
        with P.seul('proche'): P.cyl(d1 * 9.0 + UP * 0.5, d * 9.0 + UP * 7.0, 0.07, CHARP, 6, 0.0)
    P.cyl((0, 0, 1.0), (0, 0, -0.2), 0.35, SOMBRE, 12, 0.0)
    P.tube([(0, 0, 0.4), (6.0, 0, 0.4), (12.0, 0, 0.4)], 0.3, PEINT, 12)
    P.boite((3.5, 0, 0.4), (0.8, 0.8, 0.8), SOMBRE, 0.0)
    P.cyl((0, 0, 19.0), (0, 0, 19.6), 1.4, SOMBRE, 16, 0.01)
    P.anneau((0, 0, 19.5), UP, 0.0, 2.6, 0.08, GRILLE, 20, 0.0)
    garde_corps(P, [V3((math.cos(k * math.pi / 6) * 2.5, math.sin(k * math.pi / 6) * 2.5, 19.58)) for k in range(13)], h=1.0, pas=1.3, plinthe=False)
    echelle(P, (-9.6, 0, 0.0), 10.0, (-1, 0, 0))
    pts = [V3((-9.6, 0, 10.0))] + [V3((-math.cos(t) * 9.4, 0, 10.0 + math.sin(t) * 9.4)) for t in np.linspace(0.05, 1.45, 8)]
    with P.seul('proche'):
        for p0, p1 in zip(pts[:-1], pts[1:]):
            for sy in (-0.35, 0.35): P.cyl(p0 + V3((0, sy, 0)), p1 + V3((0, sy, 0)), 0.03, CHARP, 4, 0.0)
            P.cyl(p0 + V3((0, -0.35, 0.9)), p1 + V3((0, -0.35, 0.9)), 0.025, CHARP, 4, 0.0)
    P.boite((0, -9.05, 10.0), (3.0, 0.1, 1.0), ORANGE, 0.0)
    return P.finir()

def cheminee():
    """Cheminée de 70 m (évents et rejets thermiques) : fût conique en béton, plates-formes, échelle à crinoline, feux
    d'obstacle. Origine : pied."""
    P = PieceI('ind_cheminee', dens=3.0)
    P.cyl((0, 0, -1.0), (0, 0, 1.0), 6.0, BETON, 32, 0.03)
    P.cyl((0, 0, 1.0), (0, 0, 70.0), 4.0, BETONC, 40, 0.0, r2=3.0, caps=False)
    P.cyl((0, 0, 69.0), (0, 0, 70.4), 3.25, SOMBRE, 40, 0.02)
    for z in (66.5, 62.5): P.anneau((0, 0, z), UP, 3.0, 3.3, 0.8, BANDES if z > 64 else ORANGE, 40, 0.0)
    P.boite((4.5, 0, 4.0), (5.0, 4.0, 6.0), BETON, 0.03)                                       # carneau
    for z in (24.0, 48.0, 68.0):
        r = 4.0 - z / 70.0
        P.anneau((0, 0, z - 0.06), UP, r, r + 1.6, 0.12, GRILLE, 32, 0.0)
        garde_corps(P, [V3((math.cos(k * math.pi / 8) * (r + 1.55), math.sin(k * math.pi / 8) * (r + 1.55), z)) for k in range(17)], h=1.1, pas=2.0, plinthe=False)
        with P.seul('proche'):
            for k in range(8):
                a = k * math.pi / 4; d = V3((math.cos(a), math.sin(a), 0))
                barre(P, d * r + UP * (z - 1.4), d * (r + 1.5) + UP * (z - 0.1), 0.08, 0.08, CHARP)
        for k in range(4):
            a = k * math.pi / 2 + math.pi / 4; d = V3((math.cos(a), math.sin(a), 0))
            P.cyl(d * (r + 1.3) + UP * z, d * (r + 1.3) + UP * (z + 0.35), 0.15, ROUGE, 8, 0.0)
    rr = lambda z: 4.0 - z / 70.0
    for seg in ((1.0, 24.0), (24.0, 48.0), (48.0, 68.0)):
        z0, z1 = seg
        echelle(P, V3((-rr(z0) - 0.3, 0, z0)), z1 - z0, (-1, 0, 0))
    return P.finir()

def radiateur():
    """Module de radiateurs de 20 m (le long de X) : quatre panneaux verticaux de 4,9 × 12,6 m à tubes intégrés entre
    cinq poteaux, collecteurs haut et bas, nourrice au sol sur sellettes, contreventement d'extrémité. Origine : centre,
    au sol. Les modules se posent bout à bout."""
    P = PieceI('ind_radiateur', dens=6.0)
    with P.seul('loin'): P.boite((0, 0, 7.5), (19.9, 0.14, 12.6), RADIA, 0.0)
    for k in range(4):
        xc = -7.5 + 5.0 * k
        with P.seul('proche'): P.boite((xc, 0, 7.5), (4.86, 0.14, 12.6), RADIA, 0.0)
        with P.seul('proche'):
            P.boite((xc, 0, 13.9), (4.86, 0.3, 0.2), SOMBRE, 0.0)
            P.boite((xc, 0, 1.1), (4.86, 0.3, 0.2), SOMBRE, 0.0)
    for x in (-10.0, -5.0, 0.0, 5.0):                                                          # poteaux (le dernier est celui du module suivant)
        poutre_h(P, (x, 0, -0.3), (x, 0, 14.6), 0.4, 0.35, CHARP, haut=V3((1, 0, 0)))
        P.boite((x, 0, -0.3), (0.9, 1.4, 1.0), BETON, 0.0)
    P.boite((0, 0, 14.75), (20.0, 0.35, 0.3), CHARP, 0.0)
    for y in (-0.55, 0.55):
        P.cyl((-10.0, y, 14.2), (10.0, y, 14.2), 0.2, PEINT, 10, 0.0, caps=False)
        with P.seul('proche'): P.cyl((-10.0, y, 0.95), (10.0, y, 0.95), 0.16, PEINT, 8, 0.0, caps=False)
    P.cyl((-10.0, 1.6, 0.55), (10.0, 1.6, 0.55), 0.45, PEINT, 12, 0.0, caps=False)             # nourrice
    with P.seul('proche'):
        for x in (-7.5, -2.5, 2.5, 7.5):
            P.boite((x, 1.6, 0.05), (0.4, 1.2, 0.2), BETON, 0.0)
            P.cyl((x, 1.6, 0.9), (x, 0.55, 0.95), 0.12, PEINT, 8, 0.0)
            P.cyl((x, 0.55, 0.95), (x, 0.55, 14.2), 0.1, PEINT, 8, 0.0)
        P.cyl((-10.0, -1.4, 0.2), (-5.0, 1.4, 14.0), 0.06, CHARP, 4, 0.0)
        P.cyl((-10.0, 1.4, 0.2), (-5.0, -1.4, 14.0), 0.06, CHARP, 4, 0.0)
        P.boite((0, -0.24, 14.96), (20.0, 0.8, 0.04), GRILLE, 0.0)
    return P.finir()


# ---------------------------------------------------------------- principal
CONSTR = {'ind_conv': troncon, 'ind_pyl_tete': pyl_tete, 'ind_pyl_mod': pyl_mod, 'ind_pyl_pied': pyl_pied,
          'ind_tour_mod': tour_mod, 'ind_tour_pied': tour_pied, 'ind_transfert': transfert,
          'ind_conv_tete': conv_tete, 'ind_conv_queue': conv_queue,
          'ind_usine': usine, 'ind_silos': silos, 'ind_stock': stock, 'ind_empileur': empileur, 'ind_mat': mat,
          'ind_reacteur': reacteur, 'ind_turbines': turbines, 'ind_annexe': annexe, 'ind_sphere': sphere_res,
          'ind_cheminee': cheminee, 'ind_radiateur': radiateur}

def cuissons(noms):
    s0 = sol(0.0, 220, 'sol0')
    def si(n, *a, **k):
        if n in noms: cuire_avec(n, *a, **k)
    # treillis : tout y est « recoin » à 60 cm près ; recoin court, sinon la poussière des recoins les couvre entièrement
    pile = [('ind_pyl_tete', T(0, 0, 0)), ('ind_pyl_tete', T(LT, 0, 0))]
    si('ind_conv', [('ind_conv', T(-LT)), ('ind_conv', T(LT))] + [p for p in pile if 'ind_pyl_tete' in noms], recoin=0.2)
    si('ind_pyl_tete', [('ind_pyl_mod', T(0, 0, -9))] if 'ind_pyl_mod' in noms else [], recoin=0.2)
    si('ind_pyl_mod', [('ind_pyl_mod', T(0, 0, -6)), ('ind_pyl_mod', T(0, 0, 6))], recoin=0.2)
    si('ind_pyl_pied', [], 0.0, (s0,))
    si('ind_tour_mod', [('ind_tour_mod', T(0, 0, -TH)), ('ind_tour_mod', T(0, 0, TH))], recoin=0.2)
    si('ind_tour_pied', [], 0.0, (s0,))
    si('ind_transfert', [('ind_tour_mod', T(0, 0, -TH - 0.6))] if 'ind_tour_mod' in noms else [])
    si('ind_conv_tete', [])
    s6 = sol(-6.0, 220, 'sol6')
    si('ind_conv_queue', [], -6.0, (s6,))
    si('ind_usine', [], 0.0, (s0,), portee=6.0, recoin=1.0)
    si('ind_silos', [], 0.0, (s0,), portee=6.0, recoin=1.0)
    si('ind_stock', [], 0.0, (s0,), portee=6.0, recoin=1.0)
    si('ind_empileur', [('ind_stock', T())] if 'ind_stock' in noms else [], 0.0, (s0,), recoin=0.2)
    si('ind_mat', [], 0.0, (s0,))
    big = sol(0.0, 400, 'sol_grand')
    si('ind_reacteur', [], 0.0, (big,), portee=8.0, recoin=0.4)
    si('ind_turbines', [], 0.0, (big,), portee=6.0, recoin=1.0)
    si('ind_annexe', [], 0.0, (big,), portee=6.0, recoin=1.0)
    si('ind_sphere', [], 0.0, (s0,), portee=5.0)
    si('ind_cheminee', [], 0.0, (s0,), portee=5.0, recoin=0.3)
    si('ind_radiateur', [('ind_radiateur', T(-20)), ('ind_radiateur', T(20)), ('ind_radiateur', T(0, 26)), ('ind_radiateur', T(0, -26))], 0.0, (s0,), portee=5.0, recoin=0.3)
    bpy.data.objects.remove(big)
    for s in (s0, s6): bpy.data.objects.remove(s)

if __name__ == '__main__':
    C.init()
    choix = [n for n in os.environ.get('IND_PIECES', '').split(',') if n]
    noms = choix or list(CONSTR)
    if os.environ.get('IND_TEXTURES') == 'seules': minerai(); sys.exit(0)
    if not choix or os.environ.get('IND_TEXTURES'): minerai()
    for n in noms: CONSTR[n]()
    cuissons(noms)
    if not choix: C.exporter_kit(noms, C.sortie('industrie.glb'))
    elif os.environ.get('IND_SORTIE'): C.exporter_kit(noms, os.environ['IND_SORTIE'])
    if C.RENDUS:
        P = {n: C.PIECES[n][0] for n in noms} | {n + '__loin': C.PIECES[n][1] for n in noms}
        poses = []
        if 'ind_conv' in noms:
            for k in range(3): poses.append(('ind_conv', T(LT * k, 0, 7.0)))
            poses.append(('ind_conv__loin', T(LT * 3, 0, 7.0)))
            for k in range(4):
                if 'ind_pyl_tete' in noms: poses.append(('ind_pyl_tete', T(LT * k, 0, 7.0)))
                if 'ind_pyl_mod' in noms: poses.append(('ind_pyl_mod', T(LT * k, 0, -2.0)))
                if 'ind_pyl_pied' in noms: poses.append(('ind_pyl_pied', T(LT * k, 0, 0.0)))
        if 'ind_tour_mod' in noms:
            for k in range(2): poses.append(('ind_tour_mod', T(-20, 0, TH * k)))
            if 'ind_transfert' in noms: poses.append(('ind_transfert', T(-20, 0, 2 * TH + 0.6)))
            if 'ind_tour_pied' in noms: poses.append(('ind_tour_pied', T(-20, 0, 0)))
        bpy.context.scene.render.resolution_percentage = 50
        C.controle(P, poses, (('galerie', (30, -22, 9), (26, 0, 8)), ('tour', (-2, -32, 12), (-14, 0, 12)),
                              ('dessous', (20, -6, 1.5), (30, 0, 8))), C.RENDUS)
