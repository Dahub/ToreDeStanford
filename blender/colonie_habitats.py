# ============================================================================
#  COLONIE (Ashar IV) — kit des habitats modulaires (pilote « rendu réaliste » de la colonie)
#
#  blender -b --factory-startup -P blender/colonie_habitats.py -- <dossier du projet> [dossier des rendus de contrôle]
#      COLONIE_Q (0,25 essais → 1 final) : nombre de rayons de la cuisson des sommets
#
#  Sortie : modeles/colonie/habitats.glb (Draco, sans images) : un nœud par pièce, matériaux nommés
#    · hab_*   : peinture des coques (claire, teintée par module ; foncée pour les cadres) : textures procédurales
#                modeles/colonie/materiaux/peinture_c.webp (couleur + rugosité en alpha) et peinture_n.webp (normales
#                OpenGL), 3 m par répétition ; définitions dans surface/habitats.js (EXTRA)
#    · ville_* : matériaux partagés de la ville (modeles/ville/materiaux, créés par ville/kit.js)
#    · col_*   : matériaux de la colonie (surface/materiaux.js : col_hublot → M.hublot, col_lampe → M.lampe)
#    COLOR_0 « couleur » (par coin) : R occlusion, G poussière de régolithe (recoins, faces tournées vers le ciel,
#    pied des pièces posées au sol, coulures sous les saillies), B usure (arêtes et taches)
#  Repère Blender : X le long du module, Y en travers, Z vers le haut, en mètres ; origine au centre de l'emprise,
#  au bas de la coque (la coque d'un module va de z = 0 à 4,4 ; ses pieds descendent à z = −1,5).
#  Export glTF Y-up : (x, y, z) Blender → (x, z, −y).
#
#  Pièces (nœuds du .glb) :
#    hab_A, hab_B   coques de 14 × 5 × 4,4 m : A porte en bout (+X), B porte sur le flanc (−Y) et baie technique
#    hab_pieds      longerons, traverses et six pieds à vérin (sous un module posé au sol)
#    hab_cales      cales d'empilage (sous un module posé en travers sur un autre)
#    hab_sas        sas cylindrique, palier et escalier, contre le bout +X d'un module A au sol
#    hab_sacs       sacs de régolithe du toit (trois couches)
#    hab_toit       mât d'antenne, radiateur et évent, posés sur les sacs
#    caisses        pile de caisses de fret (posée au sol, z = 0)
#    reservoir      réservoir horizontal sur berceaux (posé au sol, z = 0)
#  Les biseaux sont de vraies arêtes arrondies (modificateur Bevel, normales pondérées par l'aire) : elles accrochent la lumière.
# ============================================================================
import bpy, bmesh, math, os, sys, time, random
import numpy as np
from mathutils import Vector, Matrix, noise
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import atelier as A
from atelier import log
import ville_commun as VC

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ROOT = argv[0] if argv else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RENDUS = argv[1] if len(argv) > 1 else None
OUT = os.path.join(ROOT, 'modeles', 'colonie', 'habitats.glb')
OUT_MAT = os.path.join(ROOT, 'modeles', 'colonie', 'materiaux')
Q = float(os.environ.get('COLONIE_Q', 0.5))
V3 = Vector
UP = V3((0, 0, 1))
rng = random.Random(4207)

PEINT, SOMBRE, ROUILLE = 'hab_peinture', 'hab_sombre', 'ville_metal_rouille'
SACS, GRILLE, GARDE, BANDES = 'ville_bache', 'ville_caillebotis', 'ville_garde_corps', 'ville_bandes'
PLAST, CAOUT, HUBLOT, LAMPE = 'ville_plastique', 'ville_caoutchouc', 'col_hublot', 'col_lampe'
VC.APERCU.update({'peint': 0xd8d2c6, 'sombre': 0x3a3d40, 'rouille': 0x6a3a1e, 'caillebotis': 0x55585c, 'garde': 0x8a8a80,
                  'plastique': 0xc9c6bc, 'caoutchouc': 0x1c1c1e, 'hublot': 0x10161c, 'lampe': 0xffd9a0})

# ---------------------------------------------------------------- pièce : primitives regroupées par (matériau, biseau)
def rot_vers(d):
    """Matrice 4×4 qui amène +Z sur la direction d."""
    return V3((0, 0, 1)).rotation_difference(V3(d).normalized()).to_matrix().to_4x4()

class Piece:
    def __init__(s, nom):
        s.nom = nom; s.groupes = {}
    def bm(s, m, bev, lisse=True):
        k = (m, round(bev, 4), lisse)
        if k not in s.groupes: s.groupes[k] = bmesh.new()
        return s.groupes[k]
    def boite(s, c, d, m, bev=0.02, R=None, lisse=True):
        """Pavé de centre c et de dimensions d, tourné par la matrice R (4×4) autour de son centre."""
        M = Matrix.Translation(V3(c)) @ (R or Matrix()) @ Matrix.Diagonal((d[0], d[1], d[2], 1))
        bmesh.ops.create_cube(s.bm(m, bev, lisse), size=1.0, matrix=M)
    def cyl(s, a, b, r, m, n=16, bev=0.01, r2=None, caps=True):
        """Cylindre (ou tronc de cône) de l'extrémité a à l'extrémité b."""
        a, b = V3(a), V3(b); d = b - a; L = d.length
        M = Matrix.Translation((a + b) / 2) @ rot_vers(d)
        bmesh.ops.create_cone(s.bm(m, bev), cap_ends=caps, cap_tris=False, segments=n, radius1=r, radius2=r if r2 is None else r2, depth=L, matrix=M)
    def tube(s, pts, r, m, n=8, bev=0.0):
        for a, b in zip(pts[:-1], pts[1:]): s.cyl(a, b, r, m, n, bev)
        for p in pts[1:-1]: s.sphere(p, (r, r, r), m, 8, 4)
    def sphere(s, c, rr, m, u=12, v=6, R=None, forme=None, bev=0.0):
        bm = s.bm(m, bev); vs0 = set(bm.verts)
        bmesh.ops.create_uvsphere(bm, u_segments=u, v_segments=v, radius=1.0)
        new = [x for x in bm.verts if x not in vs0]
        M = Matrix.Translation(V3(c)) @ (R or Matrix())
        for x in new:
            p = x.co.copy()
            if forme: p = forme(p)
            x.co = M @ V3((p.x * rr[0], p.y * rr[1], p.z * rr[2]))
    def anneau(s, c, axe, r0, r1, ep, m, n=20, bev=0.008):
        """Couronne (cadre de hublot, bride) de rayons r0 < r1, d'épaisseur ep, posée en c, normale axe."""
        bm = s.bm(m, bev); axe = V3(axe).normalized(); R = rot_vers(axe); c = V3(c)
        ring = lambda r, z: [bm.verts.new(c + R @ V3((math.cos(2 * math.pi * i / n) * r, math.sin(2 * math.pi * i / n) * r, z))) for i in range(n)]
        o0, o1, i0, i1 = ring(r1, 0), ring(r1, ep), ring(r0, 0), ring(r0, ep)
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((o0[i], o0[j], o1[j], o1[i])); bm.faces.new((i0[j], i0[i], i1[i], i1[j]))
            bm.faces.new((o1[i], o1[j], i1[j], i1[i])); bm.faces.new((o0[j], o0[i], i0[i], i0[j]))
    def prisme(s, prof, x0, x1, m, bev=0.02, inner=None):
        """Profil convexe (y, z) extrudé le long de X ; inner : profil intérieur (anneau creux)."""
        bm = s.bm(m, bev)
        A0 = [bm.verts.new((x0, y, z)) for y, z in prof]; A1 = [bm.verts.new((x1, y, z)) for y, z in prof]
        n = len(prof)
        for i in range(n):
            j = (i + 1) % n; bm.faces.new((A0[i], A0[j], A1[j], A1[i]))
        if inner is None:
            bm.faces.new(list(reversed(A0))); bm.faces.new(A1)
        else:
            B0 = [bm.verts.new((x0, y, z)) for y, z in inner]; B1 = [bm.verts.new((x1, y, z)) for y, z in inner]
            for i in range(n):
                j = (i + 1) % n
                bm.faces.new((B0[j], B0[i], B1[i], B1[j]))
                bm.faces.new((A0[j], A0[i], B0[i], B0[j])); bm.faces.new((A1[i], A1[j], B1[j], B1[i]))
    def finir(s):
        """Un objet par groupe, biseauté (normales durcies), puis un seul maillage pour la pièce."""
        objs = []
        for i, ((m, bev, lisse), bm) in enumerate(s.groupes.items()):
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
            densifier(bm)
            me = bpy.data.meshes.new(f'{s.nom}_{i}'); bm.to_mesh(me); bm.free()
            me.materials.append(VC.mat(m))
            o = bpy.data.objects.new(me.name, me); bpy.context.scene.collection.objects.link(o)
            if bev > 0:
                b = o.modifiers.new('biseau', 'BEVEL'); b.width = bev; b.segments = 3; b.limit_method = 'ANGLE'
                b.angle_limit = math.radians(32); b.use_clamp_overlap = True
            objs.append(o)
        s.groupes = {}
        # lisse, arêtes vives au-delà de 35° (biseaux à 3 segments de 30° : arrondis), puis normales pondérées par
        # l'aire : les grandes faces restent planes, les biseaux et les cylindres restent lisses
        o = A.merge(s.nom, objs, sharp=35, weld=0)
        w = o.modifiers.new('normales', 'WEIGHTED_NORMAL'); w.mode = 'FACE_AREA'; w.weight = 50; w.keep_sharp = True
        with bpy.context.temp_override(object=o, active_object=o, selected_objects=[o], selected_editable_objects=[o]):
            bpy.ops.object.modifier_apply(modifier=w.name)
        uv_metres(o)
        log(f'{s.nom} : {A.tri_count(o)} triangles')
        return o

def densifier(bm, aire=0.5, L=1.0):
    """Grandes faces planes découpées en triangles d'au plus L m de côté : la cuisson par sommet (occlusion, poussière
    du pied) a besoin de points à l'intérieur des faces, pas seulement à leurs coins. Avant le biseau (arêtes à 0°)."""
    grandes = [f for f in bm.faces if f.calc_area() > aire and f.calc_area() / f.calc_perimeter() > 0.22]   # ni bandes ni flancs de cylindres
    if not grandes: return
    faces = bmesh.ops.triangulate(bm, faces=grandes)['faces']
    for _ in range(8):
        faces = [f for f in faces if f.is_valid]
        longues = {e for f in faces for e in f.edges if e.calc_length() > L}
        if not longues: break
        r = bmesh.ops.subdivide_edges(bm, edges=list(longues), cuts=1, use_grid_fill=False)
        touchees = {f for e in r['geom_split'] if isinstance(e, bmesh.types.BMEdge) for f in e.link_faces}
        touchees |= {f for f in faces if f.is_valid and len(f.verts) > 3}
        faces = bmesh.ops.triangulate(bm, faces=[f for f in touchees if f.is_valid and len(f.verts) > 3])['faces'] + [f for f in faces if f.is_valid and len(f.verts) == 3]

def uv_metres(o):
    """UV en mètres par projection selon l'axe dominant de la normale de la face (comme ville_commun._uvbox)."""
    me = o.data
    uv = me.uv_layers.new(name='UVMap') if not me.uv_layers else me.uv_layers[0]
    vi = np.empty(len(me.loops), np.int32); me.loops.foreach_get('vertex_index', vi)
    out = np.zeros((len(me.loops), 2), np.float32)
    for p in me.polygons:
        for li in p.loop_indices: out[li] = VC._uvbox(me.vertices[vi[li]].co, p.normal)
    uv.data.foreach_set('uv', out.ravel())

# ---------------------------------------------------------------- profils
L, W, H = 14.0, 5.0, 4.4
PROF = [(-2.35, 0.0), (2.35, 0.0), (2.5, 0.15), (2.5, 3.95), (2.05, H), (-2.05, H), (-2.5, 3.95), (-2.5, 0.15)]

def decale(prof, d):
    """Profil convexe (sens trigonométrique) décalé de d vers l'extérieur."""
    n = len(prof); out = []
    for i in range(n):
        a, b, c = V3((*prof[i - 1], 0)), V3((*prof[i], 0)), V3((*prof[(i + 1) % n], 0))
        t1 = (b - a).normalized(); t2 = (c - b).normalized()
        n1 = V3((t1.y, -t1.x, 0)); n2 = V3((t2.y, -t2.x, 0))
        k = d / (1 + n1.dot(n2)); p = b + (n1 + n2) * k
        out.append((p.x, p.y))
    return out

BAIES = 5
XB = [-6.85 + 13.7 * i / BAIES for i in range(BAIES + 1)]          # limites des baies de la coque
CB = [(XB[i] + XB[i + 1]) / 2 for i in range(BAIES)]                # centres des baies

def hublot(P, c, n):
    """Hublot épais : cadre saillant, vitre en retrait (éclairée de l'intérieur la nuit), quatre boulons de bride."""
    n = V3(n).normalized(); c = V3(c)
    P.anneau(c, n, 0.2, 0.34, 0.1, SOMBRE)
    P.cyl(c + n * 0.01, c + n * 0.035, 0.205, HUBLOT, 20, 0.0)
    t = (n.cross(UP) if abs(n.z) < 0.9 else V3((1, 0, 0))).normalized(); bt = n.cross(t)
    for k in range(6):
        a = k * math.pi / 3 + 0.3; q = c + n * 0.1 + (t * math.cos(a) + bt * math.sin(a)) * 0.27
        P.cyl(q, q + n * 0.03, 0.025, SOMBRE, 6, 0.0)

def porte(P, c, n, t, haut=True):
    """Porte étanche : dormant, vantail, charnières, volant, hublot, lampe et bande de sécurité. c au pied, au nu du mur."""
    c, n, t = V3(c), V3(n).normalized(), V3(t).normalized()
    R = Matrix((t, n, UP)).transposed().to_4x4()                     # repère local (x = t, y = n, z = haut)
    loc = lambda x, y, z: c + t * x + n * y + UP * z
    P.boite(loc(0, 0.06, 1.45), (1.34, 0.12, 2.36), SOMBRE, 0.03, R)
    P.boite(loc(0, 0.15, 1.42), (1.0, 0.1, 1.98), PEINT, 0.035, R)
    P.boite(loc(0, 0.205, 0.62), (0.86, 0.02, 0.26), SOMBRE, 0.008, R)   # plaque de coup de pied
    for z in (0.75, 1.45, 2.15): P.cyl(loc(-0.56, 0.16, z - 0.14), loc(-0.56, 0.16, z + 0.14), 0.05, SOMBRE, 10)
    P.anneau(loc(0.22, 0.2, 1.3), n, 0.12, 0.16, 0.04, SOMBRE, 14)
    for a in range(3):
        g = a * math.pi / 3; P.cyl(loc(0.22 - 0.14 * math.cos(g), 0.22, 1.3 - 0.14 * math.sin(g)), loc(0.22 + 0.14 * math.cos(g), 0.22, 1.3 + 0.14 * math.sin(g)), 0.015, SOMBRE, 6, 0.0)
    P.anneau(loc(0, 0.2, 1.95), n, 0.09, 0.15, 0.05, SOMBRE, 16); P.cyl(loc(0, 0.2, 1.95), loc(0, 0.215, 1.95), 0.095, HUBLOT, 16, 0.0)
    if haut:
        P.boite(loc(0, 0.12, 2.82), (0.7, 0.24, 0.14), SOMBRE, 0.02, R)
        P.boite(loc(0, 0.2, 2.74), (0.56, 0.1, 0.03), LAMPE, 0.0, R)
    P.boite(loc(0, 0.07, 0.15), (1.34, 0.14, 0.1), BANDES, 0.0, R)

def coque(nom, variante):
    P = Piece(nom)
    # baies de la coque, séparées par un joint de 3 cm ; cerclages saillants sur les joints intérieurs
    for i in range(BAIES): P.prisme(PROF, XB[i] + 0.015, XB[i + 1] - 0.015, PEINT, 0.022)
    rib = decale(PROF, 0.05)
    for x in XB[1:-1]: P.prisme(rib, x - 0.09, x + 0.09, PEINT, 0.02)
    # cadres d'extrémité (creux : la cloison est en retrait de 15 cm)
    cad, cin = decale(PROF, 0.1), decale(PROF, -0.24)
    for x0, x1 in ((-7.0, -6.75), (6.75, 7.0)): P.prisme(cad, x0, x1, SOMBRE, 0.03, inner=cin)
    # cornières de levage aux quatre coins de chaque bout
    for sx in (-1, 1):
        for sy in (-1, 1):
            P.boite((sx * 6.95, sy * 2.42, 0.16), (0.2, 0.26, 0.32), SOMBRE, 0.02)
            P.boite((sx * 6.95, sy * 2.0, H - 0.1), (0.2, 0.3, 0.24), SOMBRE, 0.02)
    # bout −X : grille d'évent à lames, petit hublot, prises de service
    for k in range(7): P.boite((-6.86, 0.9, 2.1 + k * 0.13), (0.06, 1.1, 0.05), SOMBRE, 0.006, Matrix.Rotation(-0.5, 4, 'Y'))
    P.boite((-6.88, 0.9, 2.5), (0.05, 1.24, 1.06), SOMBRE, 0.01)
    hublot(P, (-6.85, -1.0, 2.9), (-1, 0, 0))
    for k, y in enumerate((-1.3, -0.95, -0.6)):
        P.cyl((-6.85, y, 1.0), (-6.95, y, 1.0), 0.07, (PLAST, SOMBRE, ROUILLE)[k], 12)
    P.boite((-6.88, -0.95, 1.0), (0.04, 1.1, 0.42), SOMBRE, 0.01)
    # toit : chemin de câbles, caillebotis de circulation, trappe
    P.boite((0, 1.35, H + 0.06), (12.8, 0.32, 0.1), SOMBRE, 0.01)
    for k in range(3): P.cyl((-6.3, 1.25 + k * 0.09, H + 0.13), (6.3, 1.25 + k * 0.09, H + 0.13), 0.028, CAOUT if k != 1 else PLAST, 6, 0.0)
    for x in np.arange(-6.0, 6.1, 1.5): P.boite((x, 1.35, H + 0.03), (0.06, 0.45, 0.06), SOMBRE, 0.0)
    P.boite((0, -1.1, H + 0.025), (12.6, 0.7, 0.04), GRILLE, 0.0)
    P.boite((-4.2, -1.1, H + 0.06), (1.0, 1.0, 0.12), SOMBRE, 0.02)
    # conduites le long du flanc +Y, sous l'avant-toit
    for k, z in enumerate((3.55, 3.7)):
        P.cyl((-6.7, 2.62 + k * 0.03, z), (6.7, 2.62 + k * 0.03, z), 0.055 - k * 0.015, (PEINT, ROUILLE)[k], 10, 0.0)
    for x in CB: P.boite((x, 2.56, 3.62), (0.08, 0.16, 0.3), SOMBRE, 0.0)
    if variante == 'A':
        porte(P, (6.85, 0, 0.0), (1, 0, 0), (0, 1, 0))
        for x in (CB[1], CB[3]): hublot(P, (x, 2.5, 2.6), (0, 1, 0))
        for x in (CB[0], CB[2], CB[4]): hublot(P, (x, -2.5, 2.6), (0, -1, 0))
        # coffret électrique à côté de la porte, conduite qui monte au toit
        P.boite((6.92, 1.55, 1.7), (0.16, 0.7, 0.9), PEINT, 0.02)
        P.cyl((6.95, 1.55, 2.15), (6.95, 1.55, H - 0.1), 0.045, SOMBRE, 8, 0.0)
        P.boite((6.88, -1.55, 2.2), (0.06, 0.55, 0.3), PLAST, 0.01)                  # plaque d'identification
    else:
        porte(P, (CB[2], -2.5, 0.0), (0, -1, 0), (-1, 0, 0))
        P.boite((CB[2], -3.05, 2.95), (1.9, 1.1, 0.08), SOMBRE, 0.015)               # auvent
        for sx in (-0.85, 0.85): P.cyl((CB[2] + sx, -2.55, 2.9), (CB[2] + sx, -3.5, 2.98), 0.03, SOMBRE, 6, 0.0)
        for x in (CB[0], CB[4]): hublot(P, (x, -2.5, 2.6), (0, -1, 0))
        for x in (CB[1], CB[2], CB[3]): hublot(P, (x, 2.5, 2.6), (0, 1, 0))
        # baie technique sur le flanc −Y : échangeur, bouteilles, coffrets
        bx = CB[0]
        P.boite((bx, -2.75, 1.1), (2.0, 0.5, 1.4), SOMBRE, 0.02)
        for k in range(8): P.boite((bx - 0.8 + k * 0.23, -3.01, 1.1), (0.04, 0.02, 1.2), PEINT, 0.0)
        for k in range(3): P.cyl((CB[4] - 0.5 + k * 0.45, -2.78, 0.2), (CB[4] - 0.5 + k * 0.45, -2.78, 1.6), 0.2, PEINT, 14, 0.02, )
        P.boite((CB[4], -2.62, 1.2), (1.5, 0.12, 0.12), SOMBRE, 0.01)
        P.boite((CB[1], -2.6, 3.3), (0.7, 0.2, 0.5), PLAST, 0.02)
    return P.finir()

def pieds():
    P = Piece('hab_pieds')
    for sy in (-1, 1):
        y = sy * 1.9
        P.boite((0, y, -0.03), (13.7, 0.32, 0.04), SOMBRE, 0.006)
        P.boite((0, y, -0.32), (13.7, 0.32, 0.04), SOMBRE, 0.006)
        P.boite((0, y, -0.175), (13.7, 0.05, 0.27), SOMBRE, 0.0)
    for x in (-6.4, -2.1, 2.1, 6.4): P.boite((x, 0, -0.16), (0.22, 3.5, 0.26), SOMBRE, 0.01)
    for x in (-6.4, 0.0, 6.4):
        for sy in (-1, 1):
            y = sy * 1.9
            P.boite((x, y, -0.36), (0.5, 0.5, 0.06), SOMBRE, 0.01)
            P.cyl((x, y, -0.38), (x, y, -0.95), 0.14, PEINT, 14)
            P.cyl((x, y, -0.95), (x, y, -1.03), 0.17, SOMBRE, 14)
            P.cyl((x, y, -1.03), (x, y, -1.42), 0.09, ROUILLE, 12)
            P.cyl((x, y, -1.42), (x, y, -1.5), 0.38, SOMBRE, 18, 0.015)
            for g in range(4):
                a = g * math.pi / 2 + math.pi / 4
                P.boite((x + math.cos(a) * 0.2, y + math.sin(a) * 0.2, -1.36), (0.26, 0.03, 0.12), SOMBRE, 0.0, Matrix.Rotation(a, 4, 'Z'))
    # contreventement en croix entre les pieds, le long des longerons
    for sy in (-1, 1):
        y = sy * 1.9
        for xa, xb in ((-6.4, 0.0), (0.0, 6.4)):
            P.cyl((xa + 0.2, y, -0.4), (xb - 0.2, y, -1.1), 0.04, SOMBRE, 6, 0.0)
            P.cyl((xa + 0.2, y, -1.1), (xb - 0.2, y, -0.4), 0.04, SOMBRE, 6, 0.0)
    return P.finir()

def cales():
    P = Piece('hab_cales')
    for sx in (-1, 1):
        for sy in (-1, 1):
            P.boite((sx * 1.8, sy * 1.8, -0.1), (0.6, 0.6, 0.2), SOMBRE, 0.02)
            P.boite((sx * 1.8, sy * 1.8, -0.1), (0.66, 0.66, 0.05), CAOUT, 0.01)
    return P.finir()

def sas():
    P = Piece('hab_sas')
    zc, r = 1.55, 1.3
    P.cyl((7.0, 0, zc), (9.7, 0, zc), r, PEINT, 28, 0.02)
    for x in (7.0, 8.35, 9.55): P.anneau((x, 0, zc), (1, 0, 0), r - 0.05, r + 0.1, 0.15, SOMBRE, 28, 0.012)
    # porte ronde du sas, volant, lampe et bande
    P.cyl((9.7, 0, zc), (9.82, 0, zc), 0.82, SOMBRE, 24, 0.02)
    P.cyl((9.82, 0, zc - 0.05), (9.92, 0, zc - 0.05), 0.68, PEINT, 24, 0.02)
    P.anneau((9.94, 0, zc - 0.05), (1, 0, 0), 0.16, 0.2, 0.05, SOMBRE, 14)
    for z in (zc - 0.45, zc + 0.35): P.cyl((9.85, -0.75, z - 0.12), (9.85, -0.75, z + 0.12), 0.05, SOMBRE, 10)
    P.anneau((9.94, 0, zc + 0.4), (1, 0, 0), 0.08, 0.13, 0.04, SOMBRE, 14); P.cyl((9.92, 0, zc + 0.4), (9.95, 0, zc + 0.4), 0.085, HUBLOT, 14, 0.0)
    P.boite((9.8, 0, zc + 1.08), (0.3, 0.7, 0.14), SOMBRE, 0.02); P.boite((9.9, 0, zc + 1.0), (0.12, 0.56, 0.03), LAMPE, 0.0)
    P.boite((9.75, 0.95, zc + 0.2), (0.12, 0.3, 0.45), PLAST, 0.015)                     # boîtier du sas
    # berceaux sous le sas
    for x in (7.6, 9.1):
        P.boite((x, 0, -0.55), (0.28, 1.8, 1.9), SOMBRE, 0.02)
        P.boite((x, 0, -1.47), (0.6, 2.2, 0.06), SOMBRE, 0.01)
    # palier en caillebotis, garde-corps
    zp = 0.28
    P.boite((10.55, 0, zp - 0.03), (1.7, 2.2, 0.06), GRILLE, 0.0)
    for sy in (-1, 1):
        P.boite((10.55, sy * 1.1, zp - 0.12), (1.7, 0.08, 0.16), SOMBRE, 0.008)
        for x in (9.75, 11.35): P.cyl((x, sy * 1.06, zp), (x, sy * 1.06, -1.5), 0.05, SOMBRE, 8)
    P.boite((11.35, 0, zp - 0.12), (0.08, 2.2, 0.16), SOMBRE, 0.008)
    for sy in (-1, 1):
        P.cyl((9.8, sy * 1.06, zp), (9.8, sy * 1.06, zp + 1.05), 0.03, SOMBRE, 8)
        P.cyl((9.8, sy * 1.06, zp + 1.05), (11.35, sy * 1.06, zp + 1.05), 0.03, SOMBRE, 8)
        P.boite((10.57, sy * 1.06, zp + 0.55), (1.5, 0.02, 0.9), GARDE, 0.0)
    P.boite((11.33, 0, zp + 0.004), (0.1, 1.0, 0.012), BANDES, 0.0)
    # escalier : 7 marches de 25 cm jusqu'au sol (z = −1,5)
    n, hm, gm = 7, (zp + 1.5) / 7, 0.28
    a = math.atan2(hm, gm)
    for k in range(n - 1):
        x = 11.35 + gm * (k + 0.5); z = zp - hm * (k + 1)
        P.boite((x, 0, z - 0.02), (gm + 0.02, 1.0, 0.04), GRILLE, 0.0)
        P.boite((x + gm / 2 - 0.01, 0, z - 0.03), (0.03, 1.0, 0.06), BANDES, 0.0)
    xa, xb = 11.35, 11.35 + gm * n
    for sy in (-1, 1):
        y = sy * 0.53
        P.boite(((xa + xb) / 2, y, (zp - 1.5) / 2 - 0.1), (math.hypot(xb - xa, zp + 1.5), 0.06, 0.22), SOMBRE, 0.008, Matrix.Rotation(a, 4, 'Y'))
        P.cyl((xa, y, zp + 0.95), (xb - 0.1, y, -1.5 + 0.95), 0.03, SOMBRE, 8)
        P.cyl((xb - 0.1, y, -1.5 + 0.95), (xb - 0.1, y, -1.5), 0.035, SOMBRE, 8)
        P.cyl((xa, y, zp), (xa, y, zp + 0.95), 0.035, SOMBRE, 8)
    P.boite((xb + 0.1, 0, -1.47), (0.5, 1.3, 0.06), SOMBRE, 0.01)
    return P.finir()

def sacs():
    """Trois couches de sacs de régolithe (sacs en tissu remplis, formes de coussins irrégulières), en quinconce."""
    P = Piece('hab_sacs')
    forme = lambda p: V3((math.copysign(abs(p.x) ** 0.45, p.x), math.copysign(abs(p.y) ** 0.6, p.y), p.z * (0.75 + 0.25 * (1 - p.x * p.x))))
    for k, (ex, ey) in enumerate(((6.55, 2.3), (6.1, 1.95), (5.2, 1.45))):
        z = H + 0.12 + k * 0.17
        ny = int(round(2 * ey / 0.46)); dy = 2 * ey / ny
        for j in range(ny):
            y = -ey + dy * (j + 0.5)
            off = 0.43 * ((j + k) % 2)
            x = -ex + off + 0.43
            while x < ex - 0.3:
                sx = rng.uniform(0.40, 0.46); sy = dy * rng.uniform(0.47, 0.53); sz = rng.uniform(0.1, 0.13)
                R = Matrix.Rotation(rng.uniform(-0.1, 0.1), 4, 'Z') @ Matrix.Rotation(rng.uniform(-0.05, 0.05), 4, 'X') @ Matrix.Rotation(rng.uniform(-0.05, 0.05), 4, 'Y')
                P.sphere((x, y, z + rng.uniform(-0.02, 0.02)), (sx, sy, sz), SACS, 8, 4, R, forme)
                x += 2 * sx * rng.uniform(0.92, 0.98)
    return P.finir()

def toit():
    P = Piece('hab_toit')
    z0 = H + 0.62
    # mât d'antenne haubané, parabole, cornet
    P.boite((3.6, 0.6, z0 + 0.04), (0.8, 0.8, 0.08), SOMBRE, 0.01)
    P.cyl((3.6, 0.6, z0), (3.6, 0.6, z0 + 2.6), 0.06, PEINT, 10)
    P.cyl((3.6, 0.6, z0 + 2.6), (3.6, 0.6, z0 + 3.4), 0.025, SOMBRE, 6, 0.0)
    for g in range(3):
        a = g * 2.094 + 0.4; P.cyl((3.6 + math.cos(a) * 1.4, 0.6 + math.sin(a) * 1.4, z0), (3.6, 0.6, z0 + 2.2), 0.008, SOMBRE, 4, 0.0)
    dn = V3((0.6, -0.3, 0.75)).normalized(); dc = V3((3.6, 0.6, z0 + 1.9)) + dn * 0.2
    P.sphere(dc + dn * 0.1, (0.7, 0.7, 0.12), PEINT, 20, 8, rot_vers(dn), lambda p: V3((p.x, p.y, p.z if p.z < 0 else p.z * 0.35)))
    P.cyl(dc, dc + dn * 0.75, 0.02, SOMBRE, 6, 0.0); P.cyl(dc + dn * 0.72, dc + dn * 0.86, 0.06, SOMBRE, 10, 0.0)
    P.cyl((3.6, 0.6, z0 + 2.65), (3.6, 0.6, z0 + 2.75), 0.07, 'col_rouge', 8, 0.0)
    # radiateur incliné sur bâti
    R = Matrix.Rotation(0.6, 4, 'X')
    P.boite((-2.4, -0.3, z0 + 0.95), (2.6, 1.4, 0.05), SOMBRE, 0.008, R)
    for k in range(9): P.boite((-3.5 + k * 0.275, -0.3, z0 + 0.95), (0.04, 1.42, 0.08), PEINT, 0.0, R)
    for sx in (-1.2, 1.2):
        P.cyl((-2.4 + sx, -0.85, z0), (-2.4 + sx, -0.85, z0 + 0.65), 0.04, SOMBRE, 6, 0.0)
        P.cyl((-2.4 + sx, 0.25, z0), (-2.4 + sx, 0.25, z0 + 1.3), 0.04, SOMBRE, 6, 0.0)
    # évent à chapeau et caisse technique
    P.cyl((0.8, -1.2, z0 - 0.2), (0.8, -1.2, z0 + 0.9), 0.16, PEINT, 14)
    P.cyl((0.8, -1.2, z0 + 1.0), (0.8, -1.2, z0 + 1.2), 0.3, SOMBRE, 14, 0.01, r2=0.05)
    P.boite((0.2, 1.1, z0 + 0.2), (1.0, 0.7, 0.55), PLAST, 0.03)
    return P.finir()

def caisses():
    P = Piece('caisses')
    def caisse(c, d, rz):
        R = Matrix.Rotation(rz, 4, 'Z'); c = V3(c)
        P.boite(c + V3((0, 0, d[2] / 2)), d, PLAST, 0.03, R)
        for sx in (-1, 1):
            for sy in (-1, 1):
                q = c + R.to_3x3() @ V3((sx * (d[0] / 2 - 0.04), sy * (d[1] / 2 - 0.04), d[2] / 2))
                P.boite(q, (0.1, 0.1, d[2] + 0.02), SOMBRE, 0.01, R)
        for z in (0.25, 0.75): P.boite(c + V3((0, 0, d[2] * z)), (d[0] + 0.02, d[1] + 0.02, 0.05), SOMBRE, 0.008, R)
    caisse((0, 0, 0), (1.6, 1.1, 1.0), 0.05); caisse((1.75, 0.15, 0), (1.6, 1.1, 1.0), -0.08)
    caisse((0.6, 0.05, 1.0), (1.6, 1.1, 1.0), 0.12); caisse((-0.4, 1.5, 0), (1.1, 1.0, 0.8), 0.6)
    P.boite((3.0, 1.4, 0.07), (1.2, 1.0, 0.14), ROUILLE, 0.01)                           # palette vide
    return P.finir()

def reservoir():
    P = Piece('reservoir')
    r, l = 1.05, 4.6
    P.cyl((-l / 2, 0, 1.35), (l / 2, 0, 1.35), r, PEINT, 28, 0.0, caps=False)
    for sx in (-1, 1):
        P.sphere((sx * l / 2, 0, 1.35), (r * 0.55, r, r), PEINT, 28, 14, forme=lambda p, s=sx: V3((p.x if p.x * s > 0 else 0, p.y, p.z)))
        P.anneau((sx * l / 2, 0, 1.35), (1, 0, 0), r - 0.02, r + 0.05, 0.1, SOMBRE, 28)
    for x in (-1.4, 1.4):
        P.boite((x, 0, 0.4), (0.3, 1.9, 0.8), SOMBRE, 0.02)
        P.boite((x, 0, 0.03), (0.5, 2.2, 0.06), SOMBRE, 0.01)
        P.cyl((x - 0.08, 0, 1.35), (x + 0.08, 0, 1.35), r + 0.04, CAOUT, 28, 0.0)
    P.cyl((0.5, 0, 2.38), (0.5, 0, 2.7), 0.07, SOMBRE, 10); P.cyl((0.5, 0, 2.7), (0.5, 0, 2.78), 0.16, SOMBRE, 12, 0.0)
    P.tube([(2.2, 0.7, 1.0), (2.9, 0.7, 1.0), (2.9, 0.7, 0.1)], 0.06, SOMBRE, 8)
    P.boite((-0.8, -1.06, 1.35), (0.9, 0.02, 0.45), PLAST, 0.0)                          # plaque de contenu
    return P.finir()

# ---------------------------------------------------------------- peinture des coques (texture procédurale, périodique)
def _bruit(n, sigma, seed):
    """Bruit blanc filtré (FFT) : périodique, écart type ramené à 1. sigma en pixels (tuple : x, y)."""
    sx, sy = sigma if isinstance(sigma, tuple) else (sigma, sigma)
    a = np.random.default_rng(seed).standard_normal((n, n)).astype(np.float32)
    fy = np.fft.fftfreq(n)[:, None]; fx = np.fft.fftfreq(n)[None, :]
    a = np.real(np.fft.ifft2(np.fft.fft2(a) * np.exp(-2 * math.pi ** 2 * ((fx * sx) ** 2 + (fy * sy) ** 2)))).astype(np.float32)
    return (a - a.mean()) / (a.std() + 1e-6)

def _sauver(arr, nom, qualite=88):
    h, w = arr.shape[:2]
    im = bpy.data.images.new(nom, w, h, alpha=True, float_buffer=False); im.colorspace_settings.name = 'Non-Color'
    im.pixels.foreach_set(np.clip(arr[::-1], 0, 1).astype(np.float32).ravel())
    os.makedirs(OUT_MAT, exist_ok=True); path = os.path.join(OUT_MAT, nom + '.webp')
    im.filepath_raw = path; im.file_format = 'WEBP'; bpy.context.scene.render.image_settings.quality = qualite
    try: im.save(filepath=path, quality=qualite)
    except TypeError: im.save()
    bpy.data.images.remove(im); log('écrit', nom + '.webp', f'{w}×{h}', f'{os.path.getsize(path) / 1024:.0f} Ko')

def peinture(n=1024):
    """Peinture industrielle sur tôle, 3 m par répétition (≈ 3 mm par pixel) : nuances larges, peau d'orange, rayures,
    éclats où l'acier apparaît, traces verticales très légères. Couleur presque blanche (la teinte du module la colore)."""
    r = np.random.default_rng(77)
    large, moyen, fin = _bruit(n, 60, 1), _bruit(n, 14, 2), _bruit(n, 1.2, 3)
    traces = _bruit(n, (3, 70), 4)
    alb = 0.86 * (1 + 0.028 * large + 0.012 * moyen + 0.01 * fin - 0.008 * np.clip(traces, 0, None))
    rug = 0.52 + 0.06 * large + 0.03 * moyen
    hau = 0.35 * fin + 1.5 * _bruit(n, 90, 5)
    eclat = np.zeros((n, n), np.float32); rayure = np.zeros((n, n), np.float32)
    Y, X = np.mgrid[0:n, 0:n]
    for _ in range(170):                                         # rayures : segments fins, surtout horizontaux
        x0, y0 = r.random() * n, r.random() * n; L = r.uniform(10, 70); a = r.normal(0, 0.5) + (math.pi / 2 if r.random() < 0.2 else 0)
        for t in np.linspace(0, 1, int(L * 1.5)):
            x = int(x0 + math.cos(a) * L * t) % n; y = int(y0 + math.sin(a) * L * t) % n
            rayure[y, x] = max(rayure[y, x], r.uniform(0.5, 1.0))
    taches = _bruit(n, 2.5, 6)
    for _ in range(45):                                          # éclats : petites taches irrégulières
        cx, cy, rr = r.random() * n, r.random() * n, r.uniform(1.5, 6)
        dx = (X - cx + n / 2) % n - n / 2; dy = (Y - cy + n / 2) % n - n / 2
        d = np.sqrt(dx * dx + dy * dy) / rr + 0.35 * taches
        eclat = np.maximum(eclat, (d < 1).astype(np.float32))
    alb = alb * (1 - 0.1 * rayure)
    alb = alb * (1 - eclat) + 0.46 * eclat
    rug = rug * (1 - 0.3 * rayure); rug = rug * (1 - eclat) + 0.42 * eclat
    hau = hau - 1.2 * rayure - 2.5 * eclat
    c = np.stack([alb, alb * 0.995, alb * 0.985, np.clip(rug, 0.2, 1)], 2)
    dx = (np.roll(hau, -1, 1) - np.roll(hau, 1, 1)) * 0.5; dy = (np.roll(hau, -1, 0) - np.roll(hau, 1, 0)) * 0.5
    k = 0.6; nx, ny, nz = -dx * k, dy * k, np.ones_like(hau); l = np.sqrt(nx * nx + ny * ny + nz * nz)
    nrm = np.stack([nx / l * 0.5 + 0.5, ny / l * 0.5 + 0.5, nz / l * 0.5 + 0.5, np.ones_like(hau)], 2)
    _sauver(c, 'peinture_c'); _sauver(nrm, 'peinture_n')

# ---------------------------------------------------------------- cuisson des couleurs de sommets
def _directions(n):
    out = []; ga = math.pi * (3 - math.sqrt(5))
    for i in range(n):
        u = (i + 0.5) / n; rr = math.sqrt(u); a = i * ga
        out.append(V3((rr * math.cos(a), rr * math.sin(a), math.sqrt(max(0.0, 1 - u)))))
    return out

def sol(z, nom='sol'):
    me = bpy.data.meshes.new(nom); s = 60
    me.from_pydata([(-s, -s, z), (s, -s, z), (s, s, z), (-s, s, z)], [], [(0, 1, 2, 3)])
    o = bpy.data.objects.new(nom, me); bpy.context.scene.collection.objects.link(o); return o

def cuire(o, ctx=(), z_sol=None, portee=3.5, recoin=0.6):
    """R occlusion, G poussière, B usure, par coin, dans l'attribut « couleur » (actif, exporté en COLOR_0)."""
    from mathutils.bvhtree import BVHTree
    bm = bmesh.new()
    for x in (o, *ctx):
        t = x.data.copy(); t.transform(x.matrix_world); bm.from_mesh(t); bpy.data.meshes.remove(t)
    tree = BVHTree.FromBMesh(bm); bm.free()
    NR = max(12, int(48 * Q)); dirs = _directions(NR)
    me = o.data
    if 'couleur' in me.color_attributes: me.color_attributes.remove(me.color_attributes['couleur'])
    ca = me.color_attributes.new('couleur', 'BYTE_COLOR', 'CORNER'); me.color_attributes.active_color = ca
    try: me.attributes.default_color_name = 'couleur'
    except Exception: pass
    n = len(me.loops); c = np.ones((n, 4), np.float32)
    vi = np.empty(n, np.int32); me.loops.foreach_get('vertex_index', vi)
    co = [v.co.copy() for v in me.vertices]
    t0 = time.time()
    for p in me.polygons:
        nr = p.normal.copy(); ctr = p.center.copy()
        tg = (UP if abs(nr.z) < 0.9 else V3((1, 0, 0))).cross(nr).normalized(); bt = nr.cross(tg)
        D = [tg * d.x + bt * d.y + nr * d.z for d in dirs]
        arete = p.area < 0.03 and max(abs(nr.x), abs(nr.y), abs(nr.z)) < 0.97
        for li in p.loop_indices:
            v = co[vi[li]]; dv = ctr - v; Ld = dv.length
            # point d'échantillon rentré vers le centre de la face ; s'il est enfoui dans une autre pièce (sommet sous un
            # cerclage, une cornière…), on le rentre davantage, jusqu'au centre : un coin enfoui sortirait noir
            for k in (0.25, 0.6, 1.2, 99):
                q = v + dv * (min(k, Ld * (0.45 if k < 99 else 1.0)) / Ld if Ld > 1e-6 else 0) + nr * 0.01
                h = tree.ray_cast(q, nr, 1.0)
                if h[0] is None or h[1].dot(nr) < 0: break
            occ = cav = 0.0
            for d in D:
                h = tree.ray_cast(q, d, portee)
                if h[0] is not None:
                    occ += 1.0 - (h[3] / portee) ** 0.8
                    if h[3] < recoin: cav += 1.0
            ao = 1.0 - occ / NR
            g = (cav / NR) ** 0.9 * 0.9
            if nr.z > 0.3:                                  # poussière déposée sur ce qui regarde le ciel, sauf sous abri
                h = tree.ray_cast(q, UP, 30.0)
                g += 0.75 * nr.z ** 1.5 * (0.35 if h[0] is not None else 1.0)
            elif abs(nr.z) < 0.5:                           # coulures sous les saillies (larges d'au moins 30 cm)
                h = tree.ray_cast(q + nr * 0.3, UP, 1.5)
                if h[0] is not None: g += 0.3 * (1.0 - h[3] / 1.5) ** 0.7
            if z_sol is not None:                           # poussière soulevée au pied
                g += 0.7 * max(0.0, 1.0 - (q.z - z_sol) / 1.6) ** 1.4
            g += max(0.0, noise.noise(q * 0.45) * 0.5 + 0.0) * 0.3
            us = max(0.0, noise.noise(q * 1.3 + V3((7.1, 3.3, 1.7))) * 0.6 - 0.05) + (0.6 if arete else 0.0)
            c[li, 0] = ao; c[li, 1] = min(1.0, g); c[li, 2] = min(1.0, us)
    lisser(me, c)
    ca.data.foreach_set('color', c.ravel())
    log(f'{o.name} : cuisson {len(me.loops)} coins × {NR} rayons, {time.time() - t0:.0f} s')

def lisser(me, c, tours=1):
    """Un sommet a une valeur par coin (chaque triangle l'échantillonne à part) : on la moyenne entre les coins d'un même
    plan (sommet, normale à 0,1 près), sinon les triangles d'une même face se voient en dents de scie ; puis un tour de
    lissage avec les sommets voisins du même plan."""
    from collections import defaultdict
    vi = np.empty(len(me.loops), np.int32); me.loops.foreach_get('vertex_index', vi)
    cle = np.empty(len(me.loops), np.int64); groupes = {}
    for p in me.polygons:
        k = (round(p.normal.x * 5), round(p.normal.y * 5), round(p.normal.z * 5))
        for li in p.loop_indices: cle[li] = groupes.setdefault((int(vi[li]),) + k, len(groupes))
    n = len(groupes); som = np.zeros((n, 3), np.float64); cnt = np.zeros(n)
    np.add.at(som, cle, c[:, :3]); np.add.at(cnt, cle, 1); val = som / cnt[:, None]
    voisins = defaultdict(set)   # groupes reliés par une arête d'une face du même plan
    for p in me.polygons:
        g = [cle[li] for li in p.loop_indices]
        for i in range(len(g)): voisins[g[i]].add(g[i - 1]); voisins[g[i - 1]].add(g[i])
    for _ in range(tours):
        nv = val.copy()
        for g, vs in voisins.items(): nv[g] = 0.5 * val[g] + 0.5 * np.mean([val[x] for x in vs], 0)
        val = nv
    c[:, :3] = val[cle]

def exporter(objs, path):
    """.glb Draco, sans images : matériaux remplacés à la page d'après leur nom ; COLOR_0 = « couleur »."""
    return A.export_glb(objs, path, draco=True, image_format='NONE', yup=True,
                        export_vertex_color='ACTIVE', export_active_vertex_color_when_no_material=True,
                        export_all_vertex_colors=False, export_materials='EXPORT', export_attributes=False,
                        export_draco_position_quantization=14, export_draco_texcoord_quantization=14,
                        export_draco_normal_quantization=10, export_extras=False, export_normals=True)

# ---------------------------------------------------------------- rendu de contrôle (Cycles) : une pile, son sas, sacs et toit
def controle(P, dossier):
    import shutil
    sc = bpy.context.scene
    tint = {PEINT: 0xd9d3c6, SOMBRE: 0x3a3d40, ROUILLE: 0x6a3a1e, SACS: 0xa9805e, GRILLE: 0x4c4f52, GARDE: 0x6a6a64, BANDES: 0xc9951a,
            PLAST: 0xc9c6bc, CAOUT: 0x1c1c1e, HUBLOT: 0x0d1216, LAMPE: 0xffe0b0, 'col_rouge': 0xff2010}
    for m in bpy.data.materials:
        try: m.use_nodes = True
        except Exception: pass
        nt = m.node_tree; b = nt.nodes.get('Principled BSDF') or nt.nodes.new('ShaderNodeBsdfPrincipled')
        out = nt.nodes.get('Material Output') or nt.nodes.new('ShaderNodeOutputMaterial')
        nt.links.new(b.outputs[0], out.inputs[0])
        col = A.lin(tint.get(m.name, 0x8a8780))
        at = nt.nodes.new('ShaderNodeVertexColor'); at.layer_name = 'couleur'
        sep = nt.nodes.new('ShaderNodeSeparateColor'); nt.links.new(at.outputs[0], sep.inputs[0])
        def mixc(blend='MIX'):
            x = nt.nodes.new('ShaderNodeMix'); x.data_type = 'RGBA'; x.blend_type = blend
            I = lambda nm, ty: next(i for i in x.inputs if i.name == nm and i.type == ty)
            return x, I('Factor', 'VALUE'), I('A', 'RGBA'), I('B', 'RGBA'), next(o for o in x.outputs if o.type == 'RGBA')
        mix, mf, ma, mb, mo = mixc(); ma.default_value = col; mb.default_value = A.lin(0xb07a55)
        nt.links.new(sep.outputs[1], mf)
        mul, uf, ua, ub, uo = mixc('MULTIPLY'); uf.default_value = 1.0
        nt.links.new(mo, ua); nt.links.new(sep.outputs[0], ub)
        nt.links.new(uo, b.inputs['Base Color'])
        b.inputs['Roughness'].default_value = 0.6; b.inputs['Metallic'].default_value = 0.2 if m.name in (PEINT, SOMBRE) else 0.0
        if m.name in (LAMPE, 'col_rouge'): b.inputs['Emission Color'].default_value = col; b.inputs['Emission Strength'].default_value = 4
    copies = []
    def poser(o, M):
        c = o.copy(); c.data = o.data; c.matrix_world = M; sc.collection.objects.link(c); copies.append(c); return c
    T = lambda x, y, z, rz=0: Matrix.Translation((x, y, z)) @ Matrix.Rotation(rz, 4, 'Z')
    poser(P['hab_A'], T(0, 0, 1.5)); poser(P['hab_pieds'], T(0, 0, 1.5)); poser(P['hab_sas'], T(0, 0, 1.5))
    poser(P['hab_B'], T(0, 0, 6.1, math.pi / 2)); poser(P['hab_cales'], T(0, 0, 6.1, math.pi / 2))
    poser(P['hab_sacs'], T(0, 0, 6.1, math.pi / 2)); poser(P['hab_toit'], T(0, 0, 6.1, math.pi / 2))
    poser(P['hab_B'], T(-3, -16, 1.5, 0.2)); poser(P['hab_pieds'], T(-3, -16, 1.5, 0.2)); poser(P['hab_sacs'], T(-3, -16, 1.5, 0.2))
    poser(P['caisses'], T(9, 6, 0, 0.3)); poser(P['reservoir'], T(-10, 8, 0, 1.2))
    g = sol(0, 'sol_rendu'); gm = bpy.data.materials.new('sol')
    try: gm.use_nodes = True
    except Exception: pass
    gm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = A.lin(0xa06a48); g.data.materials.append(gm)
    for o in P.values(): o.hide_render = True
    sun = bpy.data.objects.new('soleil', bpy.data.lights.new('soleil', 'SUN')); sc.collection.objects.link(sun)
    sun.data.energy = 4.0; sun.data.angle = math.radians(1.0); sun.rotation_euler = (math.radians(55), 0, math.radians(-35))
    w = bpy.data.worlds.new('ciel'); sc.world = w
    try: w.use_nodes = True
    except Exception: pass
    w.node_tree.nodes['Background'].inputs[0].default_value = A.lin(0xd8a070); w.node_tree.nodes['Background'].inputs[1].default_value = 0.6
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.lens = 28
    sc.render.resolution_x, sc.render.resolution_y = 1280, 720; sc.cycles.samples = 64; sc.cycles.use_denoising = True
    sc.view_settings.view_transform = 'AgX'
    os.makedirs(dossier, exist_ok=True)
    for nom, pos, cible in (('pile', (24, 14, 3.2), (2, 0, 4.5)), ('sas', (17, -5, 1.7), (9, 0, 2.0))):
        cam.location = pos; d = V3(cible) - V3(pos); cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = os.path.join(dossier, f'controle_{nom}.png'); bpy.ops.render.render(write_still=True)
        log('rendu de contrôle :', sc.render.filepath)

# ---------------------------------------------------------------- principal
if __name__ == '__main__':
    scene, device = A.scene_vide()
    peinture()
    P = {}
    P['hab_A'] = coque('hab_A', 'A'); P['hab_B'] = coque('hab_B', 'B')
    P['hab_pieds'] = pieds(); P['hab_cales'] = cales(); P['hab_sas'] = sas()
    P['hab_sacs'] = sacs(); P['hab_toit'] = toit(); P['caisses'] = caisses(); P['reservoir'] = reservoir()
    s15, s0 = sol(-1.5, 'sol_bas'), sol(0.0, 'sol_haut')
    cuire(P['hab_A'], (P['hab_pieds'], s15), z_sol=-1.5); cuire(P['hab_B'], (P['hab_pieds'], s15), z_sol=-1.5)
    cuire(P['hab_pieds'], (P['hab_A'], s15), z_sol=-1.5); cuire(P['hab_cales'], (P['hab_A'],))
    cuire(P['hab_sas'], (P['hab_A'], P['hab_pieds'], s15), z_sol=-1.5)
    cuire(P['hab_sacs'], (P['hab_A'],)); cuire(P['hab_toit'], (P['hab_sacs'],))
    cuire(P['caisses'], (s0,), z_sol=0.0); cuire(P['reservoir'], (s0,), z_sol=0.0)
    for s in (s15, s0): bpy.data.objects.remove(s)
    exporter(list(P.values()), OUT)
    log('triangles :', {k: A.tri_count(o) for k, o in P.items()})
    if RENDUS: controle(P, RENDUS)
