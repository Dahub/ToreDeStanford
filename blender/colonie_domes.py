# ============================================================================
#  COLONIE (Ashar IV) — kit des dômes géodésiques de la ville et des couloirs pressurisés (lot « Dômes »)
#
#  blender -b --factory-startup -P blender/colonie_domes.py -- <dossier du projet> [dossier des rendus de contrôle]
#      COLONIE_Q (0,25 essais → 1 final) : nombre de rayons de la cuisson des sommets
#
#  Sortie : modeles/colonie/domes.glb (Draco, sans images) : un nœud par pièce, matériaux nommés (voir colonie_commun),
#  COLOR_0 « couleur » : R occlusion, G poussière, B usure. Chaque pièce a sa version lointaine « <nom>__loin ».
#  Repère Blender : Z vers le haut, mètres ; export glTF Y-up : (x, y, z) → (x, z, −y).
#
#  Les dômes ont des rayons de 62 à 90 m : les pièces « à l'échelle » sont dessinées pour un dôme de R0 = 80 m et posées
#  avec une échelle uniforme R / R0 ; les autres gardent leur taille et sont posées autour de chaque dôme.
#
#  Pièces à l'échelle (origine au centre du dôme, au niveau du plancher) :
#    dome_coque      treillis géodésique (icosaèdre de fréquence 10, demi-sphère exacte) : barres, nœuds, lisse de base
#                    et pieds d'ancrage, panneaux pleins (≈ 5 %), lanterne de ventilation et balise au sommet ;
#                    loin : barres réduites à des rubans (face extérieure), sans nœuds
#    dome_verre      vitrages : un triangle par panneau, matériau col_verre (M.verre : liseré des joints dessiné par le
#                    shader d'après l'attribut « bary », ajouté par la page) ; pas de version lointaine (même pièce)
#    dome_interieur  plancher, mât central à couronnes de lampes, jardin, trois allées vers les sas, planches de cultures
#                    sous rampes de lumière, promenade, gradins cultivés contre la paroi (coupés aux allées, escaliers),
#                    portails au bout des allées
#  Pièces en couronne (un secteur de 2π/63 à R0, posé tous les 2π/N, N = 3·round(2πR/24), étiré en travers de
#  R sin(π/N) / (R0 sin(π/63)) ; origine sur le cercle du dôme, X vers l'extérieur, z = 0 au niveau de la pose) :
#    dome_fondation  anneau de béton fritté (sous la lisse, rigole, parapet), conduite, projecteur dirigé vers la coque
#    dome_talus      talus de régolithe sous géotextile, du parapet au sol (x de 2,8 à 11,6 m)
#    dome_sacs       sacs de régolithe en haut du talus (deux couches) et ligne de lest dans la pente
#  Pièces à taille réelle :
#    dome_sas        sas d'entrée (origine sur le cercle du dôme, X vers l'extérieur) : galerie dans le talus, bâtiment
#                    haut (escaliers), sas bas à porte de fret et porte de service, murs en aile, parvis, portique
#                    du panneau « SAS · PRESSURISÉ »
#    dome_raccord    arrivée d'un couloir dans le talus (même repère) : murs en aile, manchon, berceau en béton
#    dome_couloir    tronçon de couloir pressurisé de 12 m (X de 0 à 12, axe à z = 0) : brides et joint, raidisseurs,
#                    berceaux à pieds, hublots, chemin de câbles, conduite, balise
#    dome_pavillon   pavillon octogonal à deux niveaux (vitrages éclairés la nuit), terrasse
#    dome_lampadaire réverbère de 6 m (tête à x = 1,15, z = 5,8)
#    dome_arbre_a    feuillu de 8 à 9 m ; dome_arbre_b : arbre en colonne dans une jardinière
# ============================================================================
import math, os, sys, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, bmesh
import colonie_commun as C
from colonie_commun import Piece, V3, UP, Matrix, rot_vers, decale, log
from colonie_commun import PEINT, SOMBRE, ROUILLE, SACS, GRILLE, GARDE, BANDES, PLAST, CAOUT, HUBLOT, LAMPE, ROUGE
from colonie_habitats import porte, hublot
from mathutils import noise
import numpy as np

VERRE, CULT, VEG, LAMPEB, VERT = 'col_verre', 'col_cultures', 'col_vegetal', 'col_lampeB', 'col_vert'
BETON, BETON_C, BETON_S, DALLES, BOIS = 'ville_beton_sale', 'ville_beton_clair', 'ville_beton_strie', 'ville_beton_panneaux', 'ville_bois'
C.TEINTES_APERCU.update({VERRE: 0x9fb0b8, CULT: 0x3f6a2a, VEG: 0x4c6b2e, LAMPEB: 0xc8e0ff, VERT: 0x20ff60, BETON: 0x9a8f84,
                         BETON_C: 0xd0ccc4, BETON_S: 0xb8a690, DALLES: 0xbba48e, BOIS: 0x6a5040})
R0, FREQ, N0 = 80.0, 10, 63
H0 = math.pi / N0                       # demi-angle d'un secteur de couronne
TAU = 2 * math.pi
rng = random.Random(1003)

# ---------------------------------------------------------------- outils : pièce à primitives réservées à une version,
#  polygones plats ou extrudés, solides de révolution (profil (r, z) balayé autour de Z, arêtes subdivisées au pas voulu)
class PieceD(Piece):
    def seul(s, quand, nom, *a, **k):
        """Primitive réservée à la version 'proche' ou 'loin'."""
        n0 = len(s.ops); getattr(s, nom)(*a, **k)
        nv = s.ops[n0:]; del s.ops[n0:]
        for f, args, t in nv: s.ops.append(('_seul', (quand, f, args), t if quand == 'proche' else 99))
    def _seul(s, quand, f, args):
        if (quand == 'loin') == s.loin: getattr(s, f)(*args)
    def poly(s, pts, m, ep=0.0, bev=0.0):
        pts = [V3(p) for p in pts]
        s.ops.append(('_poly', (pts, m, ep, bev), max((a - b).length for a in pts for b in pts)))
    def _poly(s, pts, m, ep, bev):
        bm = s.bm(m, bev); f = bm.faces.new([bm.verts.new(p) for p in pts])
        if ep > 0:
            nr = (pts[1] - pts[0]).cross(pts[2] - pts[0]).normalized()
            r = bmesh.ops.extrude_face_region(bm, geom=[f])
            bmesh.ops.translate(bm, vec=nr * ep, verts=[e for e in r['geom'] if isinstance(e, bmesh.types.BMVert)])
    def revol(s, prof, a0, a1, m, pas=None, n=None, bev=0.0, cx=0.0, mini=2):
        """prof : [(r, z) ou (r, z, True)] ; True : l'arête qui part de ce point est subdivisée au pas `pas` (version proche)."""
        s.ops.append(('_revol', (prof, a0, a1, m, pas, n, bev, cx, mini), 2 * max(p[0] for p in prof) * min(1.0, abs(a1 - a0))))
    def _revol(s, prof, a0, a1, m, pas, n, bev, cx, mini):
        bm = s.bm(m, bev)
        rmax = max(p[0] for p in prof)
        if n is None: n = max(mini, math.ceil(abs(a1 - a0) * rmax / (pas or 3.0)))
        plein = abs(a1 - a0) > TAU - 1e-6
        n = max(8 if plein else 2, n // 4) if s.loin else n          # loin : quatre fois moins de pans
        boucle = []
        for i, p in enumerate(prof):
            q = prof[(i + 1) % len(prof)]
            k = max(1, math.ceil(math.hypot(q[0] - p[0], q[1] - p[1]) / pas)) if (pas and len(p) > 2 and p[2] and not s.loin) else 1
            for j in range(k): boucle.append((p[0] + (q[0] - p[0]) * j / k, p[1] + (q[1] - p[1]) * j / k))
        na = n if plein else n + 1
        cer = [[bm.verts.new((cx + r * math.cos(a), r * math.sin(a), z)) for r, z in boucle]
               for a in (a0 + (a1 - a0) * i / n for i in range(na))]
        L = len(boucle)
        for i in range(n):
            A, B = cer[i], cer[(i + 1) % na]
            for j in range(L):
                jj = (j + 1) % L; bm.faces.new((A[j], A[jj], B[jj], B[j]))
        if not plein:
            bm.faces.new(list(reversed(cer[0]))); bm.faces.new(cer[-1])

PieceD.hublot_l = lambda P, c, n: hublot_l(P, c, n)

class _Ops:
    """bmesh.ops dont recalc_face_normals laisse en paix les faces isolées (rubans, vitrages) : leur sens est voulu."""
    def __getattr__(s, n): return getattr(bmesh.ops, n)
    @staticmethod
    def recalc_face_normals(bm, faces):
        f = [x for x in faces if not all(e.is_boundary for e in x.edges)]
        if f: bmesh.ops.recalc_face_normals(bm, faces=f)
class _BM:
    ops = _Ops()
    def __getattr__(s, n): return getattr(bmesh, n)
C.bmesh = _BM()

class sans_densifier:
    """Les grandes surfaces du dôme sont subdivisées à la main (pas des profils) : pas de découpe en triangles d'1 m.
    densite(L) : découpe plus lâche (triangles de L m), pour les grands volumes simples (sas, raccords)."""
    def __init__(s, L=None): s.L = L
    def __enter__(s):
        s.f = C.densifier; f, L = s.f, s.L
        C.densifier = (lambda bm, *a, **k: None) if L is None else (lambda bm, *a, **k: f(bm, L=L))
    def __exit__(s, *e): C.densifier = s.f
densite = sans_densifier

def Rz(a): return Matrix.Rotation(a, 4, 'Z')
def W(x, phi, z):
    """Point d'un secteur de couronne : x m au-delà du cercle R0, angle phi, ramené à l'origine du secteur."""
    return V3(((R0 + x) * math.cos(phi) - R0, (R0 + x) * math.sin(phi), z))

def couleur_unie(o, c=(1.0, 0.0, 0.0, 1.0)):
    me = o.data
    if 'couleur' in me.color_attributes: me.color_attributes.remove(me.color_attributes['couleur'])
    ca = me.color_attributes.new('couleur', 'BYTE_COLOR', 'CORNER'); me.color_attributes.active_color = ca
    ca.data.foreach_set('color', np.tile(np.array(c, np.float32), len(me.loops)))

def lisser_feuillage(nom):
    """Feuillages lisses : ni arêtes vives (les sphères de 8 pans dépassent les 35° de colonie_commun) ni normales
    personnalisées ; les normales sont recalculées sommet par sommet."""
    for o in C.PIECES[nom]:
        me = o.data
        if 'sharp_edge' in me.attributes: me.attributes.remove(me.attributes['sharp_edge'])
        if 'sharp_face' in me.attributes: me.attributes.remove(me.attributes['sharp_face'])
        with bpy.context.temp_override(object=o, active_object=o, selected_objects=[o], selected_editable_objects=[o]):
            try: bpy.ops.mesh.customdata_custom_splitnormals_clear()
            except Exception as e: log('normales :', e)
        me.shade_smooth()

def attenuer_poussiere(nom, k=0.3):
    """Sous la coque, pas de poussière du ciel : on garde le tiers de la poussière cuite."""
    for o in C.PIECES[nom]:
        ca = o.data.color_attributes['couleur']; c = np.empty(len(ca.data) * 4, np.float32); ca.data.foreach_get('color', c)
        c = c.reshape(-1, 4); c[:, 1] *= k; ca.data.foreach_set('color', c.ravel())

# ---------------------------------------------------------------- treillis géodésique
def geodesique(f):
    """Icosaèdre (sommet en haut) subdivisé en fréquence f paire, projeté sur la sphère unité : la demi-sphère z ≥ 0 est
    exacte (l'équateur suit une ligne de la trame). Renvoie les sommets et les triangles (sens direct vers l'extérieur)."""
    s5 = 1 / math.sqrt(5)
    top, bot = V3((0, 0, 1)), V3((0, 0, -1))
    U = [V3((2 * s5 * math.cos(TAU * k / 5), 2 * s5 * math.sin(TAU * k / 5), s5)) for k in range(5)]
    L = [V3((2 * s5 * math.cos(TAU * k / 5 + math.pi / 5), 2 * s5 * math.sin(TAU * k / 5 + math.pi / 5), -s5)) for k in range(5)]
    faces = []
    for k in range(5):
        k1 = (k + 1) % 5
        faces += [(top, U[k], U[k1]), (U[k], L[k], U[k1]), (L[k], L[k1], U[k1]), (bot, L[k1], L[k])]
    idx, pts, tris = {}, [], []
    def num(p):
        p = p.normalized(); key = (round(p.x, 5), round(p.y, 5), round(p.z, 5))
        if key not in idx: idx[key] = len(pts); pts.append(p)
        return idx[key]
    for A, B, Cc in faces:
        g = {(i, j): A + (B - A) * (i / f) + (Cc - A) * (j / f) for i in range(f + 1) for j in range(f + 1 - i)}
        for i in range(f):
            for j in range(f - i):
                ts = [(g[i, j], g[i + 1, j], g[i, j + 1])]
                if i + j < f - 1: ts.append((g[i + 1, j], g[i + 1, j + 1], g[i, j + 1]))
                for t in ts:
                    if min(p.normalized().z for p in t) < -1e-4: continue
                    a, b, c = (num(p) for p in t)
                    pa, pb, pc = pts[a], pts[b], pts[c]
                    if (pb - pa).cross(pc - pa).dot(pa + pb + pc) < 0: b, c = c, b
                    tris.append((a, b, c))
    return pts, tris

def repere(pa, pb):
    d = pb - pa; L = d.length; d = d / L
    n = ((pa + pb) / 2).normalized(); n = (n - d * n.dot(d)).normalized()
    return d, n.cross(d), n, L

def coque():
    pts, tris = geodesique(FREQ)
    V = [p * R0 for p in pts]
    aretes = sorted({tuple(sorted((t[i], t[(i + 1) % 3]))) for t in tris for i in range(3)})
    base = {i for i, p in enumerate(V) if p.z < 0.01}
    sommet = max(range(len(V)), key=lambda i: V[i].z)
    r = random.Random(31)
    # panneaux pleins : ventilation, maintenance, quelques vitrages remplacés par de la tôle (≈ 5 %)
    candidats = [t for t in tris if min(V[i].z for i in t) > 6 and sommet not in t]
    pleins = set(r.sample(candidats, len(tris) // 20))
    P = PieceD('dome_coque')
    for a, b in aretes:
        pa, pb = V[a], V[b]
        if a in base and b in base:                                   # lisse de base : poutre-caisson sur l'anneau
            d = (pb - pa).normalized(); L = (pb - pa).length; n = ((pa + pb) / 2).normalized()
            R = Matrix((d, UP.cross(d), UP)).transposed().to_4x4(); m = (pa + pb) / 2
            P.boite(m + UP * 0.4 - n * 0.2, (L + 0.5, 0.8, 0.8), SOMBRE, 0.02, R)
            P.seul('proche', 'boite', m + UP * 0.83 + n * 0.12, (L + 0.5, 0.45, 0.06), PEINT, 0.0, R)   # bavette
            continue
        d, t, n, L = repere(pa, pb); R = Matrix((d, t, n)).transposed().to_4x4(); m = (pa + pb) / 2
        P.seul('proche', 'boite', m - n * 0.17, (L - 0.6, 0.24, 0.6), PEINT, 0.0, R)                # profilé et capot serreur
        w, a0, a1 = 0.17, pa + d * 0.25 + n * 0.12, pb - d * 0.25 + n * 0.12
        P.seul('loin', 'poly', [a0 - t * w, a1 - t * w, a1 + t * w, a0 + t * w], PEINT)            # ruban
    for i, p in enumerate(V):
        n = p.normalized()
        if i in base:                                                 # pied d'ancrage
            R = Rz(math.atan2(p.y, p.x))
            P.boite(p + UP * 0.45 - n * 0.2, (1.2, 1.1, 0.9), SOMBRE, 0.03, R)
            P.seul('proche', 'boite', p + UP * 0.03 - n * 0.2, (1.7, 1.6, 0.06), SOMBRE, 0.01, R)
            for sx in (-0.65, 0.65):
                for sy in (-0.6, 0.6):
                    q = p - n * 0.2 + R.to_3x3() @ V3((sx, sy, 0)); P.seul('proche', 'cyl', q, q + UP * 0.12, 0.05, ROUILLE, 6, 0.0)
        elif i != sommet:                                             # nœud boulonné
            P.seul('proche', 'cyl', p - n * 0.5, p + n * 0.16, 0.32, SOMBRE, 8, 0.0)
    # lanterne de ventilation au sommet, mât et balise
    p = V[sommet]
    P.cyl(p - UP * 0.8, p + UP * 0.9, 2.4, SOMBRE, 24, 0.02)
    for k in range(16):
        a = TAU * k / 16; q = p + V3((math.cos(a) * 2.42, math.sin(a) * 2.42, 0.1))
        P.seul('proche', 'boite', q, (0.06, 0.5, 1.1), PEINT, 0.0, Rz(a) @ Matrix.Rotation(0.5, 4, 'Y'))
    P.cyl(p + UP * 0.9, p + UP * 1.7, 2.9, PEINT, 24, 0.02, r2=1.1)
    P.cyl(p + UP * 1.7, p + UP * 6.0, 0.09, SOMBRE, 8, 0.0)
    P.cyl(p + UP * 5.6, p + UP * 6.0, 0.2, ROUGE, 8, 0.0)
    for k in range(3):
        a = TAU * k / 3; P.seul('proche', 'cyl', p + UP * 1.4 + V3((math.cos(a) * 1.6, math.sin(a) * 1.6, 0)), p + UP * 4.8, 0.012, SOMBRE, 4, 0.0)
    # panneaux pleins : tôle (claire) ou film sombre, en retrait sous le capot
    for t in pleins:
        a, b, c = (V[i] for i in t); g = (a + b + c) / 3; nr = g.normalized()
        k = 0.94; pts = [g + (q - g) * k + nr * 0.0 for q in (a, b, c)]
        P.poly(pts, PEINT if r.random() < 0.6 else SOMBRE, 0.06)
        if r.random() < 0.5:                                          # grille de ventilation
            P.seul('proche', 'poly', [g + (q - g) * 0.4 + nr * 0.07 for q in (a, b, c)], GRILLE, 0.03)
    with sans_densifier(): P.finir()
    return V, tris, pleins

def verre(V, tris, pleins):
    P = PieceD('dome_verre')
    for t in tris:
        if t in pleins: continue
        a, b, c = (V[i] for i in t); g = (a + b + c) / 3
        r_in = (b - a).cross(c - a).length / ((b - a).length + (c - b).length + (a - c).length)
        k = (r_in - 0.07) / r_in
        P.poly([g + (q - g) * k for q in (a, b, c)], VERRE)
    with sans_densifier(): P.finir()

def escalier(P, base, run, ext, nm, hm, gm, larg, m=BETON_C):
    """Volée droite : profil en dents de scie dans le plan (run, haut) à partir de base, épaisseur larg vers ext."""
    run, ext, base = V3(run).normalized(), V3(ext).normalized(), V3(base)
    pts = [base]
    for j in range(nm): pts += [base + run * (gm * j) + UP * (hm * (j + 1)), base + run * (gm * (j + 1)) + UP * (hm * (j + 1))]
    pts.append(base + run * (gm * nm))
    if (pts[1] - pts[0]).cross(pts[2] - pts[0]).dot(ext) < 0: pts.reverse()
    P.seul('proche', 'poly', pts, m, larg)
    tri = [base, base + run * (gm * nm) + UP * (hm * nm), base + run * (gm * nm)]
    if (tri[1] - tri[0]).cross(tri[2] - tri[0]).dot(ext) < 0: tri.reverse()
    P.seul('loin', 'poly', tri, m, larg)

# ---------------------------------------------------------------- intérieur (à l'échelle R / R0 ; plancher à z = 0)
ALLEES = [TAU * k / 3 for k in range(3)]
def interieur():
    P = PieceD('dome_interieur')
    # plancher dallé en trois couronnes (pas angulaire adapté au rayon)
    for r0, r1, n in ((1.0, 20.0, 40), (20.0, 45.0, 90), (45.0, 78.8, 150)):
        P.revol([(r0, -0.6), (r1, -0.6), (r1, 0.0, True), (r0, 0.0)], 0, TAU, DALLES, pas=3.5, n=n, mini=12)
    # mât central : socle, fût, cerclages, deux couronnes de projecteurs
    P.cyl((0, 0, 0), (0, 0, 0.6), 4.5, BETON_C, 8, 0.04)
    P.cyl((0, 0, 0.6), (0, 0, 68), 1.6, PEINT, 20, 0.02)
    for z in range(8, 66, 8): P.anneau((0, 0, z), (0, 0, 1), 1.55, 1.85, 0.35, SOMBRE, 20)
    P.seul('proche', 'cyl', (1.75, 0, 0.6), (1.75, 0, 60), 0.04, SOMBRE, 6, 0.0)                 # échelle
    P.seul('proche', 'cyl', (1.75, 0.5, 0.6), (1.75, 0.5, 60), 0.04, SOMBRE, 6, 0.0)
    for zc, rc, nl in ((60.0, 7.5, 12), (36.0, 5.0, 8)):
        P.anneau((0, 0, zc), (0, 0, 1), 1.8, rc, 0.5, SOMBRE, 24)
        for k in range(nl):
            a = TAU * (k + 0.5) / nl; c = V3((math.cos(a) * (rc - 0.6), math.sin(a) * (rc - 0.6), zc - 0.2))
            P.boite(c, (1.0, 0.5, 0.35), SOMBRE, 0.02, Rz(a))
            P.boite(c - UP * 0.19, (0.8, 0.4, 0.04), LAMPE, 0.0, Rz(a))
    P.cyl((0, 0, 68), (0, 0, 69), 2.0, SOMBRE, 16, 0.02, r2=0.4)
    # jardin autour du mât, coupé par les allées ; bordures
    for th in ALLEES:
        a0, a1 = th + 0.42, th + TAU / 3 - 0.42
        P.revol([(5.5, 0.0), (15.0, 0.0), (15.0, 0.45, True), (5.5, 0.45)], a0, a1, VEG, pas=2.5, mini=4)
        P.revol([(15.0, 0.0), (15.35, 0.0), (15.35, 0.55), (15.0, 0.55)], a0, a1, BETON_C, n=24, mini=6)
        P.revol([(5.2, 0.0), (5.5, 0.0), (5.5, 0.55), (5.2, 0.55)], a0, a1, BETON_C, n=10, mini=4)
    # allées vers les sas (dallage clair, bordures)
    for th in ALLEES:
        R = Rz(th); u = V3((math.cos(th), math.sin(th), 0)); v = V3((-u.y, u.x, 0))
        for k in range(24):                                          # dalles de 3,1 m : l'occlusion cuite a des points
            r = 4.6 + (k + 0.5) * 3.1; P.boite(u * r + UP * 0.04, (3.1, 7.0, 0.08), BETON_C, 0.0, R)
        for k in range(6):
            r = 4.6 + (k + 0.5) * 12.4
            if k > 0:
                for sv in (-3.6, 3.6): P.seul('proche', 'boite', u * r + v * sv + UP * 0.08, (12.4, 0.25, 0.16), BETON, 0.0, R)
    # promenade circulaire
    P.revol([(47.5, 0.0), (51.5, 0.0), (51.5, 0.05, True), (47.5, 0.05)], 0, TAU, BETON_C, pas=4.0, n=96, mini=24)
    # planches de cultures en rayons, entre les allées, rampes de lumière au-dessus d'une planche sur deux
    for th in ALLEES:
        a, pas_a = th + 6.5 / 31, 3.4 / 31
        k = 0
        while a < th + TAU / 3 - 6.5 / 31:
            u = V3((math.cos(a), math.sin(a), 0)); R = Rz(a)
            P.boite(u * 39 + UP * 0.35, (15, 2.3, 0.7), BETON_S, 0.03, R)
            P.boite(u * 39 + UP * 0.72, (14.6, 1.9, 0.08), CULT, 0.0, R)
            if k % 2 == 0:
                for rr in (33, 45): P.seul('proche', 'cyl', u * rr + UP * 0.7, u * rr + UP * 3.3, 0.05, SOMBRE, 6, 0.0)
                P.seul('proche', 'boite', u * 39 + UP * 3.3, (13, 0.3, 0.12), SOMBRE, 0.0, R)
                P.seul('proche', 'boite', u * 39 + UP * 3.23, (12.6, 0.2, 0.03), LAMPEB, 0.0, R)
            a += pas_a; k += 1
    # bancs le long de la promenade
    for k in range(24):
        a = TAU * (k + 0.5) / 24
        if min(abs((a - th + math.pi) % TAU - math.pi) for th in ALLEES) < 0.12: continue
        u = V3((math.cos(a), math.sin(a), 0)); R = Rz(a + math.pi / 2)
        P.seul('proche', 'boite', u * 52.1 + UP * 0.45, (2.0, 0.5, 0.08), BOIS, 0.01, R)
        for s in (-0.8, 0.8): P.seul('proche', 'boite', u * 52.1 + V3((-u.y, u.x, 0)) * s + UP * 0.21, (0.08, 0.45, 0.42), SOMBRE, 0.0, R)
    # gradins cultivés contre la paroi, coupés aux allées ; escaliers dans les coupures
    for k in range(3):
        r0 = R0 * (0.66 + 0.09 * k); r1 = min(R0 * (0.66 + 0.09 * (k + 1)), R0 * 0.93); hk = 2.5 + 2.6 * k
        for th in ALLEES:
            g = 5.0 / r0; a0, a1 = th + g, th + TAU / 3 - g
            P.revol([(r0, -0.2), (r1, -0.2), (r1, hk), (r0 + 0.3, hk), (r0 + 0.3, hk + 1.0), (r0, hk + 1.0, True)], a0, a1, BETON_S, pas=3.0, mini=8)
            P.revol([(r0 + 0.3, hk), (r1, hk), (r1, hk + 0.3, True), (r0 + 0.3, hk + 0.3)], a0, a1, CULT, pas=3.5, mini=8)
            # escaliers près des coupures : le premier gradin depuis l'allée (contre le mur de coupe, vers l'extérieur),
            # les suivants depuis le gradin d'en dessous (contre le mur du gradin, le long de la paroi)
            hp = 0.0 if k == 0 else 2.5 + 2.6 * (k - 1) + 0.3
            for a, sg in ((a0, 1), (a1, -1)):
                u = V3((math.cos(a), math.sin(a), 0)); vt = V3((-u.y, u.x, 0)) * sg      # vt : vers l'intérieur du secteur
                nm = max(3, round((hk - hp) / 0.18))
                if k == 0: escalier(P, u * (r0 + 0.4) - vt * 0.03, u, -vt, nm, hk / nm, 0.3, 1.4)
                else:
                    b = V3((math.cos(a + sg * 1.6 / r0), math.sin(a + sg * 1.6 / r0), 0)) * (r0 - 0.03) + UP * hp
                    escalier(P, b, vt, -u, nm, (hk - hp) / nm, 0.3, 1.3)
    # portails au bout des allées (porte de la galerie du sas)
    for th in ALLEES:
        u = V3((math.cos(th), math.sin(th), 0)); v = V3((-u.y, u.x, 0)); R = Rz(th)
        for s in (-3.4, 3.4): P.boite(u * 77.8 + v * s + UP * 2.6, (1.2, 0.9, 5.2), BETON_C, 0.04, R)
        P.boite(u * 77.8 + UP * 5.6, (1.2, 7.7, 0.9), BETON_C, 0.04, R)
        P.boite(u * 78.3 + UP * 2.3, (0.2, 5.9, 4.6), SOMBRE, 0.02, R)
        P.seul('proche', 'boite', u * 78.18 + UP * 2.3, (0.04, 0.06, 4.4), SOMBRE, 0.0, R)
        P.boite(u * 77.15 + UP * 6.15, (0.3, 2.0, 0.15), SOMBRE, 0.02, R)
        P.boite(u * 77.15 + UP * 6.06, (0.22, 1.8, 0.03), LAMPE, 0.0, R)
        P.seul('proche', 'boite', u * 77.18 + UP * 0.15, (0.05, 5.9, 0.3), BANDES, 0.0, R)
    with sans_densifier(): P.finir()

# ---------------------------------------------------------------- couronne : fondation, talus, sacs
HS = H0 * 1.02                         # léger recouvrement entre secteurs voisins
def fondation():
    P = PieceD('dome_fondation')
    P.revol([(R0 - 1.2, -1.5), (R0 + 2.8, -1.5), (R0 + 2.8, 4.4), (R0 + 2.2, 4.4, True), (R0 + 2.2, 3.0, True), (R0 - 1.2, 3.0)],
            -HS, HS, BETON_S, pas=1.5, n=3, cx=-R0)
    P.seul('proche', 'cyl', W(1.6, -HS, 3.12), W(1.6, HS, 3.12), 0.1, CAOUT, 8, 0.0)              # gaine de câbles
    P.seul('proche', 'cyl', W(1.25, -HS, 3.1), W(1.25, HS, 3.1), 0.07, PLAST, 8, 0.0)
    P.seul('proche', 'boite', W(0.5, HS, 3.005), (1.5, 0.04, 0.012), SOMBRE, 0.0, Rz(HS))          # joint de dilatation
    q = W(1.0, 0, 3.0)                                               # projecteur dirigé vers la coque
    P.boite(q + V3((0, 0, 0.14)), (0.45, 0.5, 0.28), SOMBRE, 0.02)
    P.boite(q + V3((-0.21, 0, 0.2)), (0.03, 0.4, 0.2), LAMPE, 0.0, Matrix.Rotation(-0.5, 4, 'Y'))
    with sans_densifier(): P.finir()

def talus():
    P = PieceD('dome_talus')
    P.revol([(R0 + 2.8, -1.5), (R0 + 11.6, -1.5, True), (R0 + 5.0, 4.2, True), (R0 + 2.8, 4.2)], -HS, HS, SACS, pas=1.6, n=4, cx=-R0)
    with sans_densifier(): P.finir()

FORME_SAC = lambda p: V3((math.copysign(abs(p.x) ** 0.45, p.x), math.copysign(abs(p.y) ** 0.6, p.y), p.z * (0.75 + 0.25 * (1 - p.x * p.x))))
def sacs():
    P = PieceD('dome_sacs'); r = random.Random(77)
    for couche, (xs, z, dec) in enumerate((([3.15, 3.85, 4.55], 4.33, 0.0), ([3.5, 4.2], 4.57, 0.5))):
        for x in xs:
            arc = 2 * H0 * (R0 + x); nb = max(1, round(arc / 1.1)); pas = 2 * H0 / nb
            for j in range(nb - (1 if dec else 0)):
                phi = -H0 + pas * (j + 0.5 + dec) + r.uniform(-0.1, 0.1) * pas
                R = Rz(phi + math.pi / 2) @ Matrix.Rotation(r.uniform(-0.05, 0.05), 4, 'X') @ Matrix.Rotation(r.uniform(-0.06, 0.06), 4, 'Y')
                P.seul('proche', 'sphere', W(x + r.uniform(-0.04, 0.04), phi, z + r.uniform(-0.02, 0.02)), (0.55 * r.uniform(0.92, 1.0), 0.34, 0.13), SACS, 6, 3, R, FORME_SAC)
    P.seul('loin', 'revol', [(R0 + 2.85, 4.15), (R0 + 4.95, 4.15), (R0 + 4.85, 4.5), (R0 + 3.0, 4.62)], -HS, HS, SACS, n=2, cx=-R0, mini=2)
    with sans_densifier(): P.finir()

# ---------------------------------------------------------------- sas d'entrée et arrivée des couloirs
def hublot_l(P, c, n):
    """Hublot épais, version légère de colonie_habitats.hublot (pièces répétées le long des couloirs)."""
    n = V3(n).normalized(); c = V3(c)
    P.anneau(c, n, 0.2, 0.32, 0.1, SOMBRE, 12, 0.0)
    P.cyl(c + n * 0.01, c + n * 0.035, 0.205, HUBLOT, 12, 0.0)

def mur_aile(P, sy):
    """Mur de soutènement du talus, de part et d'autre d'une coupure (y de 3,8 à 4,3 m), profil du talus."""
    pts = [(2.8, -1.8), (11.9, -1.8), (11.9, -1.0), (5.0, 4.6), (2.8, 4.6)]
    y0, y1 = (4.3, 3.8) if sy > 0 else (-4.3, -3.8)
    seq = [(x, y0, z) for x, z in pts]
    if sy < 0: seq = list(reversed(seq))
    P.poly(seq, BETON_S, 0.5, 0.02)
    for k in range(4):                                               # sacs sur le haut du mur
        P.seul('proche', 'sphere', (3.0 + k * 0.6, sy * 4.05, 4.72), (0.3, 0.27, 0.12), SACS, 8, 3, Rz(r_sas.uniform(-0.1, 0.1)), FORME_SAC)
r_sas = random.Random(9)

def prof_sas(dy, z0, z1, ch=0.5):
    return [(-dy + 0.15, z0), (dy - 0.15, z0), (dy, z0 + 0.15), (dy, z1 - ch), (dy - ch, z1), (-dy + ch, z1), (-dy, z1 - ch), (-dy, z0 + 0.15)]

def corps(P, prof, x0, x1, n):
    """Coque en baies séparées par un joint de 3 cm, cerclages saillants sur les joints."""
    xs = [x0 + (x1 - x0) * i / n for i in range(n + 1)]
    for i in range(n): P.prisme(prof, xs[i] + 0.015, xs[i + 1] - 0.015, PEINT, 0.022)
    rib = decale(prof, 0.05)
    for x in xs[1:-1]: P.prisme(rib, x - 0.08, x + 0.08, PEINT, 0.02)

def sas():
    P = PieceD('dome_sas')
    # galerie dans le talus vers le portail du dôme (plancher du dôme à z = 3)
    PT = prof_sas(2.3, 3.0, 6.6, 0.6)
    corps(P, PT, -0.8, 3.1, 2)
    P.prisme(decale(PT, 0.12), 0.3, 0.6, SOMBRE, 0.02, inner=decale(PT, -0.02))
    # bâtiment haut (escaliers entre le plancher du dôme et le sol) puis sas bas
    PH = prof_sas(3.6, 0.35, 7.4, 0.6); PB = prof_sas(3.4, 0.35, 5.4, 0.5)
    corps(P, PH, 3.0, 7.3, 2); corps(P, PB, 7.3, 12.85, 2)
    P.prisme(decale(PB, 0.1), 12.75, 13.0, SOMBRE, 0.03, inner=decale(PB, -0.24))
    P.prisme(decale(PH, 0.08), 7.2, 7.4, SOMBRE, 0.02, inner=decale(PB, 0.06))
    P.boite((8.3, 0, -1.05), (11.4, 7.8, 2.8), BETON, 0.03)                             # semelle
    for sy in (-1, 1): mur_aile(P, sy)
    # porte de fret (vantail à raidisseurs, bandes), porte de service, feux d'état, lampe
    yf = -0.95
    P.boite((12.93, yf, 2.35), (0.2, 4.5, 4.0), SOMBRE, 0.03)
    P.boite((13.03, yf, 2.2), (0.1, 3.9, 3.6), PEINT, 0.02)
    for k in range(6): P.seul('proche', 'boite', (13.09, yf, 0.75 + k * 0.6), (0.05, 3.9, 0.08), SOMBRE, 0.0)
    P.boite((13.09, yf, 0.55), (0.03, 3.9, 0.35), BANDES, 0.0)
    for s in (-2.2, 2.2): P.seul('proche', 'boite', (13.06, yf + s, 2.2), (0.08, 0.12, 3.9), SOMBRE, 0.0)
    porte(P, (12.85, 2.2, 0.35), (1, 0, 0), (0, 1, 0))
    for k, (m, z) in enumerate(((ROUGE, 4.6), (VERT, 4.35))): P.seul('proche', 'boite', (12.96, 1.15, z), (0.08, 0.16, 0.16), m, 0.0)
    P.boite((13.05, yf, 4.62), (0.3, 1.6, 0.16), SOMBRE, 0.02); P.boite((13.12, yf, 4.53), (0.2, 1.4, 0.03), LAMPE, 0.0)
    for x in (9.4, 11.6):
        for sy in (-1, 1): hublot_l(P, (x, sy * 3.4, 3.1), (0, sy, 0))
    # toits : groupe de ventilation, évent, mât, caillebotis, chemin de câbles
    P.boite((4.6, 1.3, 7.95), (2.2, 1.6, 1.1), PLAST, 0.03)
    P.seul('proche', 'boite', (4.6, 2.11, 7.95), (1.9, 0.02, 0.8), SOMBRE, 0.0)
    P.cyl((5.9, -1.6, 7.3), (5.9, -1.6, 8.9), 0.2, PEINT, 12); P.cyl((5.9, -1.6, 8.9), (5.9, -1.6, 9.1), 0.36, SOMBRE, 12, 0.01, r2=0.08)
    P.cyl((3.7, -2.4, 7.4), (3.7, -2.4, 11.0), 0.06, SOMBRE, 8, 0.0); P.cyl((3.7, -2.4, 10.95), (3.7, -2.4, 11.15), 0.1, ROUGE, 8, 0.0)
    P.boite((10.0, 0.9, 5.42), (5.0, 0.7, 0.05), GRILLE, 0.0)
    P.boite((10.0, -1.6, 5.45), (5.2, 0.35, 0.1), SOMBRE, 0.01)
    # enseigne du bâtiment haut, au-dessus du sas bas
    P.boite((7.42, 0, 6.35), (0.06, 3.4, 0.9), PLAST, 0.01); P.boite((7.45, 0, 5.85), (0.05, 3.4, 0.1), BANDES, 0.0)
    # parvis, bornes, portique du panneau « SAS · PRESSURISÉ » (posé par la signalétique de la page à R + 14,5 m)
    P.boite((15.1, 0, -0.15), (4.2, 8.4, 1.0), BETON_C, 0.03)
    P.boite((17.15, 0, 0.36), (0.12, 8.4, 0.03), BANDES, 0.0)
    for s in (-3.5, 3.5): P.seul('proche', 'cyl', (16.8, s, 0.35), (16.8, s, 1.35), 0.12, BANDES, 10, 0.01)
    for s in (-4.75, 4.75):
        P.boite((14.25, s, 3.9), (0.3, 0.3, 8.2), SOMBRE, 0.02)
        P.seul('proche', 'boite', (14.25, s, 0.4), (0.7, 0.7, 0.1), SOMBRE, 0.01)
    P.boite((14.25, 0, 7.15), (0.35, 9.8, 0.35), SOMBRE, 0.02)
    P.boite((14.25, 0, 8.45), (0.25, 9.8, 0.2), SOMBRE, 0.02)
    with sans_densifier(): P.finir()

def raccord():
    P = PieceD('dome_raccord')
    for sy in (-1, 1): mur_aile(P, sy)
    P.cyl((-0.9, 0, 3.7), (3.25, 0, 3.7), 2.4, PEINT, 24, 0.0, caps=False)
    P.anneau((0.3, 0, 3.7), (1, 0, 0), 2.35, 3.1, 0.6, SOMBRE, 24, 0.015)
    P.anneau((3.0, 0, 3.7), (1, 0, 0), 2.3, 2.75, 0.25, SOMBRE, 24)
    P.boite((2.3, 0, -0.1), (2.0, 4.0, 2.8), BETON_C, 0.04)                             # berceau en béton
    P.boite((7.3, 0, -0.55), (9.0, 7.6, 1.8), BETON, 0.02)                              # fond de la tranchée
    P.boite((0.95, 0, 6.6), (0.35, 1.3, 0.18), SOMBRE, 0.02); P.boite((0.95, 0, 6.5), (0.25, 1.1, 0.03), LAMPE, 0.0)
    P.boite((0.5, 2.9, 4.4), (0.06, 1.2, 0.5), PLAST, 0.01)
    with densite(2.2): P.finir()

def couloir():
    P = PieceD('dome_couloir')
    for x0 in (0.0, 3.0, 6.0, 9.0): P.seul('proche', 'cyl', (x0, 0, 0), (x0 + 3.0, 0, 0), 2.4, PEINT, 24, 0.0, caps=False)
    P.seul('loin', 'cyl', (0, 0, 0), (12, 0, 0), 2.4, PEINT, 20, 0.0, caps=False)
    for x0 in (0.0, 11.75):                                          # brides boulonnées
        P.anneau((x0, 0, 0), (1, 0, 0), 2.3, 2.75, 0.25, SOMBRE, 24, 0.0)
        for k in range(8):
            a = TAU * k / 8 + 0.2; q = V3((x0 + 0.125, math.cos(a) * 2.62, math.sin(a) * 2.62))
            P.seul('proche', 'cyl', q - V3((0.17, 0, 0)), q + V3((0.17, 0, 0)), 0.035, ROUILLE, 6, 0.0)
    P.anneau((-0.02, 0, 0), (1, 0, 0), 2.38, 2.68, 0.04, CAOUT, 24, 0.0)               # joint
    for x in (3.0, 9.0):                                             # berceaux : collier, selle, pieds, semelles
        P.seul('proche', 'anneau', (x - 0.12, 0, 0), (1, 0, 0), 2.4, 2.5, 0.24, PEINT, 24, 0.0)
        P.boite((x, 0, -2.55), (0.35, 3.6, 0.3), SOMBRE, 0.0)
        for sy in (-1, 1):
            P.seul('proche', 'boite', (x, sy * 1.45, -6.2), (0.28, 0.28, 7.2), SOMBRE, 0.0)
            P.seul('proche', 'boite', (x, sy * 0.9, -2.95), (0.12, 1.2, 0.5), SOMBRE, 0.0, Matrix.Rotation(sy * 0.6, 4, 'X'))
            P.seul('proche', 'boite', (x, sy * 1.45, -3.35), (1.0, 1.0, 0.5), BETON, 0.0)
        P.seul('loin', 'boite', (x, 0, -5.0), (0.3, 3.0, 4.6), SOMBRE, 0.0)
        P.seul('proche', 'cyl', (x, -1.45, -3.0), (x, 1.45, -3.0), 0.04, SOMBRE, 6, 0.0)
    for x, sy in ((4.5, 1), (7.5, -1)): P.seul('proche', 'hublot_l', (x, sy * 2.38, 0.35), (0, sy, 0.15))   # hublots éclairés
    # chemin de câbles et conduite
    P.seul('proche', 'boite', (6.0, 1.75, 1.92), (12.0, 0.45, 0.1), SOMBRE, 0.0, Matrix.Rotation(-0.62, 4, 'X'))
    for k in range(2): P.seul('proche', 'cyl', (0, 1.68 + k * 0.12, 2.02 - k * 0.08), (12, 1.68 + k * 0.12, 2.02 - k * 0.08), 0.04, CAOUT, 6, 0.0)
    P.cyl((0, -2.75, -1.3), (12, -2.75, -1.3), 0.16, PLAST, 10, 0.0)
    for x in (3.0, 9.0): P.seul('proche', 'boite', (x, -2.55, -1.3), (0.12, 0.5, 0.12), SOMBRE, 0.0)
    P.boite((6.0, 0, 2.47), (0.5, 0.3, 0.14), SOMBRE, 0.02); P.boite((6.0, 0, 2.55), (0.36, 0.2, 0.04), LAMPE, 0.0)
    with sans_densifier(): P.finir()

# ---------------------------------------------------------------- mobilier intérieur et arbres (taille réelle)
def pavillon():
    P = PieceD('dome_pavillon')
    P.cyl((0, 0, -0.3), (0, 0, 0.35), 6.2, BETON_C, 8, 0.03)
    P.cyl((0, 0, -0.3), (0, 0, 0.17), 6.65, BETON_C, 8, 0.02)
    P.cyl((0, 0, 0.35), (0, 0, 3.6), 4.6, HUBLOT, 8, 0.0, caps=False)
    for k in range(8):
        a = TAU * k / 8; P.cyl((math.cos(a) * 4.72, math.sin(a) * 4.72, 0.35), (math.cos(a) * 4.72, math.sin(a) * 4.72, 3.6), 0.14, SOMBRE, 8, 0.0)
    P.anneau((0, 0, 2.55), (0, 0, 1), 4.55, 4.78, 0.09, SOMBRE, 8, 0.0)
    P.cyl((0, 0, 3.6), (0, 0, 4.0), 5.9, PEINT, 8, 0.03)
    P.cyl((0, 0, 4.0), (0, 0, 6.6), 3.6, PEINT, 8, 0.02)
    for k in range(8):
        a = TAU * (k + 0.5) / 8; P.boite((math.cos(a) * 3.32, math.sin(a) * 3.32, 5.3), (0.06, 1.5, 1.0), HUBLOT, 0.0, Rz(a))
    P.cyl((0, 0, 4.0), (0, 0, 5.0), 5.7, GARDE, 8, 0.0, caps=False)
    P.anneau((0, 0, 4.98), (0, 0, 1), 5.62, 5.8, 0.06, SOMBRE, 8, 0.0)
    P.cyl((0, 0, 6.6), (0, 0, 7.9), 4.6, SOMBRE, 8, 0.02, r2=1.0)
    P.cyl((0, 0, 7.9), (0, 0, 8.5), 0.5, PEINT, 10); P.cyl((0, 0, 8.5), (0, 0, 10.0), 0.05, SOMBRE, 6, 0.0)
    P.boite((4.9, 0, 1.6), (0.25, 1.9, 2.6), SOMBRE, 0.02)
    P.boite((5.4, 0, 3.0), (1.4, 2.6, 0.1), PEINT, 0.02); P.boite((5.4, 0, 2.93), (0.5, 0.8, 0.03), LAMPE, 0.0)
    for k in range(5):                                               # tables de terrasse
        a = 0.5 + k * 0.4; c = V3((math.cos(a) * 7.6, math.sin(a) * 7.6, 0))
        P.seul('proche', 'cyl', c, c + UP * 0.72, 0.04, SOMBRE, 6, 0.0); P.seul('proche', 'cyl', c + UP * 0.72, c + UP * 0.76, 0.4, PLAST, 12, 0.0)
    P.finir()

def lampadaire():
    P = PieceD('dome_lampadaire')
    P.cyl((0, 0, 0), (0, 0, 0.15), 0.25, SOMBRE, 8, 0.0)
    P.cyl((0, 0, 0.15), (0, 0, 5.9), 0.085, SOMBRE, 8, 0.0, r2=0.06)
    P.cyl((0, 0, 5.6), (1.0, 0, 5.95), 0.045, SOMBRE, 6, 0.0)
    P.boite((1.15, 0, 5.92), (0.75, 0.3, 0.16), SOMBRE, 0.02)
    P.boite((1.15, 0, 5.83), (0.6, 0.22, 0.03), LAMPE, 0.0)
    P.seul('proche', 'boite', (0.1, 0, 3.6), (0.04, 0.4, 0.9), PLAST, 0.0)
    P.finir()

def bosse(g):
    return lambda p: p * (1 + 0.14 * noise.noise(p * 1.8 + V3((g, g * 0.7, g * 1.3))))

def arbre_a():
    P = PieceD('dome_arbre_a'); r = random.Random(3)
    P.cyl((0, 0, -0.1), (0, 0, 0.4), 0.42, BOIS, 10, 0.0, r2=0.25)
    P.cyl((0, 0, 0.3), (0, 0, 3.6), 0.25, BOIS, 10, 0.0, r2=0.16)
    for k in range(5):
        a = TAU * k / 5 + 0.3; P.seul('proche', 'cyl', (0, 0, 2.5 + 0.22 * k), (math.cos(a) * 2.0, math.sin(a) * 2.0, 4.6 + 0.3 * k), 0.1, BOIS, 6, 0.0, r2=0.05)
    for k in range(7):
        a = TAU * k / 7; d = r.uniform(1.5, 2.2); rr = r.uniform(1.6, 2.2)
        P.seul('proche', 'sphere', (math.cos(a) * d, math.sin(a) * d, r.uniform(4.8, 6.0)), (rr, rr, rr * 0.8), VEG, 8, 5, None, bosse(k))
    P.seul('proche', 'sphere', (0, 0, 6.9), (2.1, 2.1, 1.6), VEG, 8, 5, None, bosse(9))
    P.seul('loin', 'sphere', (0, 0, 5.6), (3.3, 3.3, 2.4), VEG, 10, 8)
    P.seul('loin', 'sphere', (0, 0, 7.1), (2.0, 2.0, 1.4), VEG, 8, 6)
    with sans_densifier(): P.finir()

def arbre_b():
    P = PieceD('dome_arbre_b')
    P.anneau((0, 0, 0), (0, 0, 1), 1.05, 1.35, 0.55, BETON_C, 16, 0.02)
    P.cyl((0, 0, 0), (0, 0, 0.45), 1.06, VEG, 16, 0.0)
    P.cyl((0, 0, 0.4), (0, 0, 2.6), 0.18, BOIS, 8, 0.0, r2=0.13)
    for k, (z, rr) in enumerate(((3.6, (1.4, 1.4, 2.2)), (5.8, (1.2, 1.2, 2.0)), (7.6, (0.8, 0.8, 1.5)))):
        P.seul('proche', 'sphere', (0, 0, z), rr, VEG, 10, 8, None, bosse(20 + k))
    P.seul('loin', 'sphere', (0, 0, 5.6), (1.4, 1.4, 3.8), VEG, 10, 8)
    with sans_densifier(): P.finir()

# ---------------------------------------------------------------- principal
NOMS = ['dome_coque', 'dome_interieur', 'dome_fondation', 'dome_talus', 'dome_sacs', 'dome_sas', 'dome_raccord', 'dome_couloir',
        'dome_pavillon', 'dome_lampadaire', 'dome_arbre_a', 'dome_arbre_b']
if __name__ == '__main__':
    C.init()
    V, tris, pleins = coque(); verre(V, tris, pleins)
    interieur(); fondation(); talus(); sacs(); sas(); raccord(); couloir(); pavillon(); lampadaire(); arbre_a(); arbre_b()
    for n in ('dome_arbre_a', 'dome_arbre_b'): lisser_feuillage(n)
    s0, s35, s32 = C.sol(0.0, 'sol0'), C.sol(0.35, 'sol35'), C.sol(-3.2, 'sol32')
    C.cuire_piece('dome_coque', (s0,), z_sol=0.0); attenuer_poussiere('dome_coque', 0.25)
    C.cuire_piece('dome_interieur', ()); attenuer_poussiere('dome_interieur')
    C.cuire_piece('dome_fondation', ('dome_talus', 'dome_sacs', s35), z_sol=0.35)
    C.cuire_piece('dome_talus', ('dome_fondation', 'dome_sacs', s35), z_sol=0.35)
    C.cuire_piece('dome_sacs', ('dome_fondation', 'dome_talus'))
    C.cuire_piece('dome_sas', ('dome_fondation', s35), z_sol=0.35)
    C.cuire_piece('dome_raccord', ('dome_fondation', s35), z_sol=0.35)
    C.cuire_piece('dome_couloir', (s32,), z_sol=-3.2); attenuer_poussiere('dome_couloir', 0.5)
    for n in ('dome_pavillon', 'dome_lampadaire', 'dome_arbre_a', 'dome_arbre_b'):
        C.cuire_piece(n, (s0,), z_sol=0.0); attenuer_poussiere(n)
    for o in C.PIECES['dome_verre']: couleur_unie(o)
    for s in (s0, s35, s32): bpy.data.objects.remove(s)
    # le vitrage n'a qu'une version (la lointaine serait identique) : exporté seul
    vp, vl = C.PIECES['dome_verre']; bpy.data.objects.remove(vl)
    C.exporter([o for n in NOMS for o in C.PIECES[n]] + [vp], C.sortie('domes.glb'))
    log('triangles :', {n: (C.A.tri_count(C.PIECES[n][0]), C.A.tri_count(C.PIECES[n][1])) for n in NOMS}, 'dome_verre', C.A.tri_count(vp))
    if C.RENDUS:
        bpy.context.scene.render.resolution_percentage = 50
        P = {n: C.PIECES[n][0] for n in NOMS} | {n + '__loin': C.PIECES[n][1] for n in NOMS}
        T = lambda x, y, z, rz=0, s=1: Matrix.Translation((x, y, z)) @ Rz(rz) @ Matrix.Scale(s, 4)
        poses = [('dome_coque', T(0, 0, 3)), ('dome_interieur', T(0, 0, 3))]
        for j in range(N0):
            th = TAU * j / N0; M = Rz(th) @ Matrix.Translation((R0, 0, 0))
            poses.append(('dome_fondation', M))
            if j % 21 and j != 10: poses += [('dome_talus', M), ('dome_sacs', M)]
        poses += [('dome_sas', Rz(TAU * k / 3) @ Matrix.Translation((R0, 0, 0))) for k in range(3)]
        th = TAU * 10 / N0; poses.append(('dome_raccord', Rz(th) @ Matrix.Translation((R0, 0, 0))))
        for k in range(4): poses.append(('dome_couloir', Rz(th) @ Matrix.Translation((R0 + 3.25 + 12 * k, 0, 3.7))))
        poses += [('dome_pavillon', T(22.5 * math.cos(1.05), 22.5 * math.sin(1.05), 3)), ('dome_lampadaire', T(30, 4.6, 3.08, math.pi / 2))]
        for k in range(6):
            a = 0.6 + k * 0.33; poses.append(('dome_arbre_a' if k % 2 else 'dome_arbre_b', T(10.5 * math.cos(a), 10.5 * math.sin(a), 3.45 if k % 2 else 3.0, k)))
        vues = (('ensemble', (150, -150, 110), (0, 0, 20)), ('sas', (R0 + 34, -22, 6), (R0 + 8, 0, 3)),
                ('interieur', (40, -30, 8), (-20, 30, 10)), ('couloir', (R0 + 30, 40, 5), (R0 * math.cos(th), R0 * math.sin(th), 3)))
        C.controle(P, poses, vues, C.RENDUS)
