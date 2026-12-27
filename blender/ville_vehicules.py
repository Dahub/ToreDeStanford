# ============================================================================
#  VILLE — véhicules autonomes des rues et recharge (docs/ville-verre.md § 6)
#
#  blender -b --factory-startup -P blender/ville_vehicules.py -- <dossier du projet> [apercu]
#
#  Sortie : modeles/ville/vehicules/vehicules.glb (Draco, un maillage par pièce, un seul matériau) et vehicules.json.
#    voiture   camion   scooter_gare   roue   — chacun (sauf la roue) aussi en version lointaine, suffixe _loin, roues comprises
#    borne (de trottoir)   station (travée de deux places sous une aile solaire)   — aussi en _loin
#    borne_cable, station_cable_g, station_cable_d : câbles des véhicules branchés, dans le repère de la borne ou de la station
#
#  Un véhicule = un seul appel de dessin : tout ce qui distingue ses matières est porté par les sommets.
#    COLOR_0   couleur propre × occlusion cuite            UV0 = (rugosité, métal)
#    UV1       u : part de la teinte de carrosserie (0–1)  v : lueur (0 rien ; 0,4 phares et liserés ; 0,8 feux arrière ;
#              1 lumière permanente des bornes). L'export glTF retourne v : la page lit métal et lueur en 1 − v.
#  Repère Blender : +X l'avant, +Y la gauche, +Z le haut, origine au sol sous le centre. vehicules.js pose les roues.
#
#  Voiture et proue du camion sont des « galets » : des colonnes de points montent du bas au sommet et s'arrêtent sur les
#  courbes de ceinture et de toit, d'où des vitrages aux bords nets ; feux, joints et témoins sont projetés sur la tôle.
# ============================================================================
import bpy, bmesh, math, os, sys, json
import numpy as np
from mathutils import Vector as V3, Matrix
from mathutils.bvhtree import BVHTree
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import atelier
from atelier import log

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ROOT = argv[0] if argv else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APERCU = 'apercu' in argv
OUTDIR = os.path.join(ROOT, 'modeles', 'ville', 'vehicules')

# matières : couleur linéaire, rugosité, métal, teinte, lueur
MATS = {
    'tole':     ((1.0, 1.0, 1.0), 0.22, 0.25, 1.0, 0.0),
    'toit':     ((0.012, 0.013, 0.015), 0.16, 0.0, 0.0, 0.0),
    'vitre':    ((0.010, 0.014, 0.018), 0.05, 0.0, 0.0, 0.0),
    'cadre':    ((0.010, 0.010, 0.011), 0.42, 0.0, 0.0, 0.0),
    'plast':    ((0.022, 0.023, 0.025), 0.62, 0.0, 0.0, 0.0),
    'joint':    ((0.004, 0.004, 0.004), 0.8, 0.0, 0.0, 0.0),
    'pneu':     ((0.012, 0.012, 0.012), 0.88, 0.0, 0.0, 0.0),
    'jante':    ((0.55, 0.56, 0.58), 0.28, 0.9, 0.0, 0.0),
    'chrome':   ((0.72, 0.73, 0.75), 0.14, 1.0, 0.0, 0.0),
    'plaque':   ((0.75, 0.74, 0.68), 0.5, 0.0, 0.0, 0.0),
    'phare':    ((0.92, 0.95, 1.0), 0.12, 0.0, 0.0, 0.4),
    'feu':      ((0.62, 0.012, 0.010), 0.15, 0.0, 0.0, 0.8),
    'ambre':    ((0.9, 0.32, 0.03), 0.2, 0.0, 0.0, 0.4),
    'lisere':   ((0.10, 0.75, 0.80), 0.3, 0.0, 0.0, 0.4),
    'blanc':    ((0.72, 0.73, 0.74), 0.4, 0.0, 0.0, 0.0),
    'dalle':    ((0.115, 0.118, 0.122), 0.82, 0.0, 0.0, 0.0),
    'marque':   ((0.62, 0.63, 0.62), 0.6, 0.0, 0.0, 0.0),
    'vertp':    ((0.03, 0.42, 0.24), 0.6, 0.0, 0.0, 0.0),
    'solaire':  ((0.008, 0.014, 0.040), 0.12, 0.3, 0.0, 0.0),
    'charge':   ((0.06, 0.62, 0.34), 0.3, 0.0, 0.0, 1.0),
    'charge_b': ((0.62, 0.60, 0.54), 0.3, 0.0, 0.0, 1.0),
}
NOMS = list(MATS); ID = {n: i for i, n in enumerate(NOMS)}

def objet(nom, bm):
    me = bpy.data.meshes.new(nom); bm.to_mesh(me); bm.free()
    for n in NOMS:
        me.materials.append(bpy.data.materials.get(n) or bpy.data.materials.new(n))
    o = bpy.data.objects.new(nom, me); bpy.context.scene.collection.objects.link(o); return o

def appliquer(o):
    dg = bpy.context.evaluated_depsgraph_get(); me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
    old = o.data; o.modifiers.clear(); o.data = me; bpy.data.meshes.remove(old); return o

# ---------------------------------------------------------------- outils
def percer(o, trous):
    """Passages de roue : cylindres d'axe Y (x, z, rayon, y0, y1)."""
    for x, z, r, y0, y1 in trous:
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=28, radius1=r, radius2=r, depth=abs(y1 - y0),
                              matrix=Matrix.Translation((x, (y0 + y1) / 2, z)) @ Matrix.Rotation(math.pi / 2, 4, 'X'))
        for f in bm.faces: f.material_index = ID['joint']
        c = objet('trou', bm); m = o.modifiers.new('b', 'BOOLEAN'); m.operation = 'DIFFERENCE'; m.object = c; m.solver = 'EXACT'
        appliquer(o); bpy.data.objects.remove(c)
    return o

class Pose:
    """Pièces projetées sur une carrosserie (phares, joints, poignées…)."""
    def __init__(s, o):
        s.bm = bmesh.new(); s.t = BVHTree.FromObject(o, bpy.context.evaluated_depsgraph_get())
    def plaque(s, axe, sg, a0, a1, b0, b1, m, na=6, nb=3, ep=0.006, arrondi=0.0, bis=None, incl=0.0):
        """Grille projetée le long de axe ('x' : a = y, b = z ; 'y' : a = x, b = z ; 'z' : a = x, b = y) depuis sg."""
        G = []
        for i in range(na + 1):
            L = []
            for j in range(nb + 1):
                u, v = i / na, j / nb; a = a0 + (a1 - a0) * u; b = b0 + (b1 - b0) * v
                if arrondi:   # bouts arrondis
                    d = (abs(u - 0.5) * 2); k = math.sqrt(max(0.0, 1 - max(0.0, (d - 1 + arrondi) / arrondi) ** 2)) if d > 1 - arrondi else 1
                    b = (b0 + b1) / 2 + (b - (b0 + b1) / 2) * max(0.25, k)
                if bis: b += bis(u)
                a += incl * abs(v)
                if axe == 'x': q, d, = V3((sg * 20, a, b)), V3((-sg, 0, 0))
                elif axe == 'y': q, d = V3((a, sg * 5, b)), V3((0, -sg, 0))
                else: q, d = V3((a, b, sg * 8)), V3((0, 0, -sg))
                h = s.t.ray_cast(q, d)
                L.append(None if h[0] is None else s.bm.verts.new(h[0] - d * ep))
            G.append(L)
        for i in range(na):
            for j in range(nb):
                q = [G[i][j], G[i + 1][j], G[i + 1][j + 1], G[i][j + 1]]
                if any(v is None for v in q): continue
                f = s.bm.faces.new(q); f.normal_update(); ref = {'x': V3((sg, 0, 0)), 'y': V3((0, sg, 0)), 'z': V3((0, 0, sg))}[axe]
                if f.normal.dot(ref) < 0: f.normal_flip()
                f.material_index = ID[m]; f.smooth = True
    def deux(s, a0, a1, b0, b1, m, axe='x', sg=1, **k):
        """Même plaque à gauche et à droite (axe x : symétrie de y ; axe y : les deux flancs)."""
        if axe == 'x': s.plaque('x', sg, a0, a1, b0, b1, m, **k); s.plaque('x', sg, -a0, -a1, b0, b1, m, **k)
        else: s.plaque('y', 1, a0, a1, b0, b1, m, **k); s.plaque('y', -1, a0, a1, b0, b1, m, **k)
    def fin(s, nom): return objet(nom, s.bm)

def boite(nom, x0, x1, y0, y1, z0, z1, m, biseau=0.02, seg=2, rot=None):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    M = Matrix.Translation(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)) @ (rot or Matrix.Identity(4)) @ Matrix.Diagonal((x1 - x0, y1 - y0, z1 - z0, 1))
    bm.transform(M)
    b = min(biseau, 0.45 * min(x1 - x0, y1 - y0, z1 - z0))
    if b > 0: bmesh.ops.bevel(bm, geom=list(bm.edges), offset=b, segments=seg, profile=0.5, affect='EDGES')
    for f in bm.faces: f.material_index = ID[m]; f.smooth = True
    return objet(nom, bm)

def tuyau(nom, pts, r, m, n=8):
    """Tube arrondi le long de points ; r : rayon ou liste."""
    pts = [V3(p) for p in pts]; R = r if isinstance(r, (list, tuple)) else [r] * len(pts)
    bm = bmesh.new(); an = []
    for i, p in enumerate(pts):
        d = ((pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)])).normalized()
        a = d.cross(V3((0, 1, 0)) if abs(d.y) < 0.9 else V3((1, 0, 0))).normalized(); b = d.cross(a)
        an.append([bm.verts.new(p + (a * math.cos(2 * math.pi * k / n) + b * math.sin(2 * math.pi * k / n)) * R[i]) for k in range(n)])
    for i in range(len(pts) - 1):
        for k in range(n): bm.faces.new([an[i][k], an[i][(k + 1) % n], an[i + 1][(k + 1) % n], an[i + 1][k]])
    bm.faces.new(an[0][::-1]); bm.faces.new(an[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces: f.material_index = ID[m]; f.smooth = True
    return objet(nom, bm)

def boule(nom, c, r, m, e=(1, 1, 1), u=12, v=8):
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=u, v_segments=v, radius=r, matrix=Matrix.Translation(c) @ Matrix.Diagonal((*e, 1)))
    for f in bm.faces: f.material_index = ID[m]; f.smooth = True
    return objet(nom, bm)

def tour(nom, prof, m, n, y=0.0, mats=None):
    """Solide de révolution d'axe Y : profil [(rayon, y)…]."""
    bm = bmesh.new(); A = [[bm.verts.new((r * math.cos(2 * math.pi * k / n), y + yy, r * math.sin(2 * math.pi * k / n))) for k in range(n)] for r, yy in prof]
    for i in range(len(prof) - 1):
        for k in range(n):
            f = bm.faces.new([A[i][k], A[i][(k + 1) % n], A[i + 1][(k + 1) % n], A[i + 1][k]]); f.smooth = True; f.material_index = ID[mats[i] if mats else m]
    for L in (A[0], A[-1]):
        if (L[0].co - L[n // 2].co).length > 1e-3: f = bm.faces.new(L); f.material_index = ID[mats[0] if mats else m]
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); return objet(nom, bm)

def roue(nom='roue', n=36, detail=True):
    """Roue pleine de rayon 0,32 m, largeur 0,20 m, face extérieure vers +Y : disque affleurant, anneau de lumière, trois fentes."""
    L = [tour('pneu', [(0.225, -0.095), (0.295, -0.10), (0.316, -0.075), (0.32, -0.03), (0.32, 0.03), (0.316, 0.075), (0.300, 0.10), (0.262, 0.100)] if detail else [(0.29, -0.10), (0.32, -0.05), (0.32, 0.05), (0.262, 0.10)], 'pneu', n)]
    if not detail: L.append(tour('disque', [(0.262, 0.100), (0.12, 0.112), (0.001, 0.115)], 'plast', n)); return joindre(nom, L)
    L.append(tour('disque', [(0.262, 0.100), (0.255, 0.094), (0.243, 0.094), (0.236, 0.102), (0.13, 0.114), (0.075, 0.116), (0.070, 0.110), (0.001, 0.112)], 'plast', n, mats=['cadre', 'lisere', 'cadre', 'plast', 'jante', 'cadre', 'jante']))
    for k in range(3):
        b = boite('fente', 0.10, 0.215, 0.100, 0.1155, -0.011, 0.011, 'jante', 0.003, 1); b.data.transform(Matrix.Rotation(2 * math.pi * k / 3, 4, 'Y')); L.append(b)
    return joindre(nom, L)

def joindre(nom, objs):
    bm = bmesh.new()
    for o in objs:
        me = o.data; bm2 = bmesh.new(); bm2.from_mesh(me); bm2.transform(o.matrix_world)
        t = bpy.data.meshes.new('t'); bm2.to_mesh(t); bm2.free(); bm.from_mesh(t); bpy.data.meshes.remove(t); bpy.data.objects.remove(o)
    return objet(nom, bm)

def poser_roues(obj, spec, r0=0.32, n=12):
    """Roues fixes (version lointaine)."""
    L = [obj]
    for x, y, r in spec:
        w = roue('r', n, False); k = r / r0
        w.data.transform(Matrix.Translation((x, y, r)) @ Matrix.Diagonal((k, 1 if y > 0 else -1, k, 1)))
        if y < 0: w.data.flip_normals()
        L.append(w)
    return L

# ---------------------------------------------------------------- véhicules autonomes : galets montés par colonnes
def courbe(P, t):
    """Catmull-Rom sur des points équirépartis (listes de même longueur), t dans [0, 1]."""
    n = len(P) - 1; u = min(max(t, 0), 1) * n; i = min(int(u), n - 1); f = u - i
    a, b, c, d = P[max(i - 1, 0)], P[i], P[i + 1], P[min(i + 2, n)]
    return [0.5 * (2 * q + (r - p) * f + (2 * p - 5 * q + 4 * r - s) * f * f + (3 * q - p - 3 * r + s) * f ** 3) for p, q, r, s in zip(a, b, c, d)]

def galet(nom, profils, demi, zones, n=72, carre=2.7, forme=None, x0=0.0):
    """Coque fermée. profils : (avant, flanc, arrière), listes de (r, z) du bas au sommet ; demi : (demi-longueur avant, arrière,
    demi-largeur) ; zones : [(matière, fin(θ) dans [0, 1], divisions, retrait)] du bas vers le haut, θ = 0 à l'avant.
    Les limites de zones suivent exactement les courbes demandées : vitrages et joints ont des bords nets."""
    bm = bmesh.new(); av, fl, ar = profils; la, lr, w = demi
    def pt(th, p):
        c, q = math.cos(th), math.sin(th); kf = max(0, c) ** 2; kr = max(0, -c) ** 2; ks = 1 - kf - kr
        A = [courbe(P, p) for P in (av, fl, ar)]; r = A[0][0] * kf + A[1][0] * ks + A[2][0] * kr; z = A[0][1] * kf + A[1][1] * ks + A[2][1] * kr
        e = 2 / (carre + (2.15 - carre) * max(0, p - 0.6) / 0.4)
        v = V3((x0 + (la if c > 0 else lr) * math.copysign(abs(c) ** e, c) * r, w * math.copysign(abs(q) ** e, q) * r, z))
        return forme(v) if forme else v
    def nrm(th, p):
        h = 2e-3; a = pt(th + h, p) - pt(th - h, p); b = pt(th, min(0.985, p + h)) - pt(th, min(0.985, p + h) - 2 * h); m = a.cross(b); return m.normalized() if m.length > 1e-12 else V3((0, 0, 1))
    cols = []; mats = []
    for k in range(n):
        th = 2 * math.pi * k / n; L = []; mats = []; p0 = 0.0
        for iz, (mat, fin, div, ret) in enumerate(zones):
            p1 = max(p0, min(1, fin(th) if callable(fin) else fin)); larg = p1 - p0; q = min(1, larg / 0.05)
            for j in range(div + 1):
                t = j / div
                if iz == len(zones) - 1 and j == div: break
                a = p0 + larg * t; L.append(pt(th, a) - nrm(th, a) * ret * q); mats.append(mat if j < div else 'cadre')
            p0 = p1
        cols.append([bm.verts.new(v) for v in L])
    haut = bm.verts.new(sum((pt(2 * math.pi * k / 8, 1) for k in range(8)), V3()) / 8); bas = bm.verts.new((x0, 0, min(v.co.z for v in cols[0])))
    m = len(cols[0])
    for k in range(n):
        A, B = cols[k], cols[(k + 1) % n]
        for j in range(m - 1): f = bm.faces.new((A[j], B[j], B[j + 1], A[j + 1])); f.material_index = ID[mats[j]]; f.smooth = True
        f = bm.faces.new((A[-1], B[-1], haut)); f.material_index = ID[mats[-1]]; f.smooth = True
        f = bm.faces.new((B[0], A[0], bas)); f.material_index = ID['joint']
    bmesh.ops.dissolve_degenerate(bm, dist=2e-4, edges=bm.edges); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return objet(nom, bm)

def cloche(x, c, l): t = min(1, abs(x - c) / l); return (1 - t * t) ** 2

def voiture(nom, proche=True):
    """Voiture : un galet sans avant ni arrière marqués. Une bulle de verre continue descend dans les flancs (portes), un toit en
    feuille part de la poupe et s'affine vers l'avant ; roues prises dans quatre renflements, fente de lumière au ras du bas."""
    E = 1.27; n = 88 if proche else 26; d = (lambda a: a) if proche else (lambda a: max(1, a // 3))
    av = [(0.90, .21), (0.985, .30), (1.0, .46), (0.985, .64), (0.93, .84), (0.82, 1.06), (0.68, 1.27), (0.50, 1.45), (0.27, 1.575), (0, 1.62)]
    fl = [(0.90, .21), (0.97, .30), (1.0, .46), (0.995, .66), (0.965, .88), (0.90, 1.10), (0.80, 1.31), (0.63, 1.49), (0.36, 1.60), (0, 1.62)]
    ar = [(0.90, .21), (0.985, .32), (1.0, .50), (1.0, .72), (0.975, .94), (0.90, 1.16), (0.78, 1.36), (0.60, 1.52), (0.34, 1.61), (0, 1.62)]
    def forme(v):
        g = (cloche(v.x, E, .74) + cloche(v.x, -E, .74)) * cloche(v.z, .44, .62); t = cloche(v.x, 0, .95) * cloche(v.z, .42, .45)
        return V3((v.x, v.y * (1 + 0.105 * g - 0.075 * t), v.z))
    def ceinture(th):   # creusée aux portes, remontée jusqu'au toit à la poupe
        c = math.cos(th); u = min(1, abs(c + .04) / .80); k = min(1, max(0, (-c - .66) / .30)); return .455 - .135 * (0.5 + 0.5 * math.cos(math.pi * u)) + .30 * k * k * (3 - 2 * k)
    vit = lambda th: min(1, max(0, toit(th) - ceinture(th)) / .06)
    def toit(th):
        c = math.cos(th); return 0.735 + 0.185 * max(0, c) ** 1.5
    o = galet(nom, (av, fl, ar), (2.05, 2.05, 0.90), [('plast', .085, d(2), 0), ('lisere', .105, 1, .004), ('tole', ceinture, d(10), 0), ('cadre', lambda t: ceinture(t) + .008 * vit(t), 1, .010), ('vitre', lambda t: max(ceinture(t) + .008 * vit(t), toit(t)), d(9), .007), ('cadre', lambda t: max(ceinture(t) + .008 * vit(t), toit(t)) + .008 * vit(t), 1, .010), ('tole', 1, d(7), 0)], n, 3.7, forme)
    percer(o, [(x, .36, .40, sg * .62, sg * 1.3) for x in (E, -E) for sg in (1, -1)])
    p = Pose(o); q = proche
    # signature : une ligne de lumière d'un bord à l'autre, deux « regards » ; à l'arrière la même en rouge
    p.plaque('x', 1, -.70, .70, .600, .622, 'phare', na=20 if q else 6, nb=1, ep=.007)
    for sg in (1, -1):
        p.plaque('x', 1, sg * .40, sg * .68, .535, .600, 'phare', na=6 if q else 2, nb=1, ep=.007, arrondi=.4); p.plaque('x', -1, sg * .40, sg * .70, .670, .735, 'feu', na=6 if q else 2, nb=1, ep=.007, arrondi=.4)
    p.plaque('x', -1, -.70, .70, .735, .757, 'feu', na=20 if q else 6, nb=1, ep=.007)
    if q:
        p.plaque('x', 1, -.42, .42, .36, .43, 'cadre', na=12, nb=2, ep=.005, arrondi=.3); p.plaque('x', -1, -.42, .42, .36, .43, 'cadre', na=12, nb=2, ep=.005, arrondi=.3)
        for x in (.80, -.02, -.84): p.deux(x - .004, x + .004, .30, 1.17, 'joint', axe='y', na=1, nb=22, ep=.003)       # portes coulissantes opposées
        p.deux(.06, .20, .735, .750, 'lisere', axe='y', na=4, nb=1, ep=.012)                                              # témoin d'ouverture
        for sg in (1, -1): p.plaque('z', 1, .62, -1.10, sg * .30, sg * .306, 'joint', na=16, nb=1, ep=.002)
    # prises de charge, à droite et à gauche derrière la roue arrière (PRISE)
    p.deux(PRISE[0] - .055, PRISE[0] + .055, PRISE[2] - .055, PRISE[2] + .055, 'cadre', axe='y', na=4 if q else 1, nb=4 if q else 1, ep=.006, arrondi=.6)
    parts = [o, p.fin('pose')]
    # couronne de détection au sommet et capteurs d'angle
    parts.append(tour_z('lidar', [(.115, 1.60), (.115, 1.665), (.095, 1.70), (.001, 1.705)], ['cadre', 'cadre', 'toit'], 20 if q else 8, .30))
    if q: parts.append(tour_z('anneau', [(.117, 1.633), (.117, 1.641)], ['lisere'], 20, .30))
    return joindre(nom, parts)

def tour_z(nom, prof, mats, n, x=0.0, y=0.0):
    """Solide de révolution d'axe Z : profil [(rayon, z)…] du bas vers le haut."""
    bm = bmesh.new(); A = [[bm.verts.new((x + r * math.cos(2 * math.pi * k / n), y + r * math.sin(2 * math.pi * k / n), z)) for k in range(n)] for r, z in prof]
    for i in range(len(prof) - 1):
        for k in range(n): f = bm.faces.new((A[i][k], A[i][(k + 1) % n], A[i + 1][(k + 1) % n], A[i + 1][k])); f.smooth = True; f.material_index = ID[mats[min(i, len(mats) - 1)]]
    return objet(nom, bm)

def module(nom, x0, x1, w, z0, z1, proche, ch=0.42, mat='tole'):
    """Module de fret : section octogonale aux arêtes adoucies, bouts rentrés, nervures creuses en chevron."""
    P = [(w, z0 + .10), (w, z1 - ch), (w - ch * .62, z1), (-w + ch * .62, z1), (-w, z1 - ch), (-w, z0 + .10), (-w + .10, z0), (w - .10, z0)]
    bm = bmesh.new(); zc = (z0 + z1) / 2; S = [(x0, .93), (x0 + .05, .985), (x0 + .12, 1), (x1 - .12, 1), (x1 - .05, .985), (x1, .93)]
    A = [[bm.verts.new((x, y * k, zc + (z - zc) * k)) for y, z in P] for x, k in S]
    for a, b in zip(A, A[1:]):
        for k in range(8): bm.faces.new((a[k], a[(k + 1) % 8], b[(k + 1) % 8], b[k]))
    bm.faces.new(A[0]); bm.faces.new(A[-1]); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if proche: bmesh.ops.bevel(bm, geom=[e for e in bm.edges if abs((e.verts[0].co - e.verts[1].co).normalized().x) > .8], offset=.05, segments=3, profile=.5, affect='EDGES')
    for f in bm.faces: f.material_index = ID[mat]; f.smooth = True
    return objet(nom, bm)

def camion(nom, proche=True):
    """Camion : pas de cabine. Une proue aveugle en goutte, ceinte d'un bandeau de capteurs, et deux modules de fret échangeables
    posés sur un châssis plat à six roues ; anneaux de lumière entre les modules."""
    q = proche; n = 64 if q else 20; d = (lambda a: a) if q else (lambda a: max(1, a // 3)); parts = []
    pr = [(0.94, .26), (0.99, .32), (1.0, .42), (0.99, .54), (0.95, .62), (0.90, .66), (0, .66)]
    ch = galet('chassis', (pr, pr, pr), (3.20, 3.20, 1.0), [('plast', .30, d(2), 0), ('lisere', .345, 1, .004), ('plast', 1, d(5), 0)], n, 5.5)
    percer(ch, [(x, .42, .465, sg * .68, sg * 1.3) for x in ROUES_C for sg in (1, -1)])
    p = Pose(ch)
    for sg in (1, -1): p.plaque('x', -1, sg * .38, sg * .62, .47, .53, 'feu', na=6 if q else 2, nb=1, ep=.008)
    parts += [ch, p.fin('pose_c')]
    # proue : dos plat contre le premier module, front bombé qui avance vers le bas
    av = [(0.93, .60), (1.0, .74), (1.0, .98), (0.96, 1.26), (0.885, 1.56), (0.775, 1.86), (0.62, 2.14), (0.40, 2.35), (0.18, 2.44), (0, 2.46)]
    fl = [(0.96, .60), (1.0, .72), (1.0, .98), (1.0, 1.28), (0.985, 1.58), (0.95, 1.88), (0.87, 2.14), (0.70, 2.34), (0.38, 2.44), (0, 2.46)]
    ar = [(0.96, .60), (1.0, .72), (1.0, .98), (1.0, 1.28), (1.0, 1.58), (0.99, 1.88), (0.95, 2.16), (0.80, 2.36), (0.42, 2.45), (0, 2.46)]
    recul = lambda th, v, r=.9: v if math.cos(th) > -.2 else r
    b0 = lambda th: .60 + .05 * (1 - max(0, math.cos(th))); b1 = lambda th: b0(th) + .040 * max(0, min(1, (math.cos(th) + .45) / .3))
    pr = galet('proue', (av, fl, ar), (1.46, .50, 1.04), [('tole', b0, d(8), 0), ('cadre', lambda t: b0(t) + .006, 1, .010), ('vitre', lambda t: b0(t) + .006 + max(0, b1(t) - b0(t)), 1, .012), ('cadre', lambda t: b0(t) + .012 + max(0, b1(t) - b0(t)), 1, .010), ('tole', 1, d(8), 0)], n, 3.4, None, 1.72)
    percer(pr, [(ROUES_C[0], .42, .465, sg * .68, sg * 1.3) for sg in (1, -1)])
    p = Pose(pr)
    p.plaque('x', 1, -.86, .86, .905, .930, 'phare', na=22 if q else 6, nb=1, ep=.008)
    for sg in (1, -1): p.plaque('x', 1, sg * .60, sg * .86, .80, .905, 'phare', na=6 if q else 2, nb=2, ep=.008, arrondi=.4)
    # quille : une lame de capteurs verticale bordée de lumière, du bas au sommet de la proue
    p.plaque('x', 1, -.085, .085, 1.02, 2.16, 'vitre', na=3 if q else 1, nb=16 if q else 5, ep=.010)
    for sg in (1, -1): p.plaque('x', 1, sg * .088, sg * .104, 1.02, 2.16, 'lisere', na=1, nb=16 if q else 5, ep=.012)
    if q:
        for sg in (1, -1):
            for k in range(3): p.plaque('x', 1, sg * (.40 + k * .13) - .03, sg * (.40 + k * .13) + .03, 1.10, 1.16, 'cadre', na=2, nb=2, ep=.006, arrondi=.6)   # radars
        p.plaque('x', 1, -.55, .55, .70, .77, 'cadre', na=12, nb=1, ep=.005, arrondi=.3)
        p.deux(1.60, 1.606, .72, 2.1, 'joint', axe='y', na=1, nb=16, ep=.003)
    parts += [pr, p.fin('pose_p')]
    parts.append(tour_z('lidar', [(.15, 2.42), (.15, 2.50), (.12, 2.54), (.001, 2.545)], ['cadre', 'cadre', 'toit'], 20 if q else 8, 1.86))
    # deux modules de fret
    for k, (x0, x1) in enumerate(((-.90, 1.28), (-3.18, -1.00))):
        m = module('module', x0, x1, 1.05, .70, 2.62, q, mat='tole' if k == 0 else 'blanc'); p = Pose(m)
        if q:
            for i in range(4):   # chevrons
                for a, b in ((.95, 1.55), (2.15, 1.55)):
                    X = x0 + .42 + i * .20; p.deux(X, X + .028, a, b, 'joint', axe='y', na=1, nb=8, ep=.004, incl=.34)
            p.deux(x1 - .42, x1 - .14, 1.86, 1.98, 'cadre', axe='y', na=2, nb=1, ep=.006); p.deux(x1 - .40, x1 - .24, 1.905, 1.935, 'lisere', axe='y', na=2, nb=1, ep=.010)
            p.plaque('z', 1, x0 + .3, x1 - .3, -.34, .34, 'cadre', na=6, nb=2, ep=.006)
        parts += [m, p.fin('pose_m')]
    for x in (-.95, 1.36): parts.append(boite('soufflet', x - .09, x + .09, -.90, .90, .66, 2.36, 'cadre', .05 if q else 0))
    if q:
        for sg in (1, -1): parts.append(boite('filet', -.965, -.935, sg * .905 - .012, sg * .905 + .012, .85, 2.0, 'lisere', .004, 1))
    # poupe : portes et feux verticaux
    p = Pose([o for o in parts if o.name.startswith('module')][1])
    for sg in (1, -1): p.plaque('x', -1, sg * .80, sg * .86, .95, 2.05, 'feu', na=1, nb=10 if q else 2, ep=.008)
    if q:
        p.plaque('x', -1, -.004, .004, .85, 2.45, 'joint', na=1, nb=10, ep=.004)
        for z in (.98, 2.02): p.plaque('x', -1, -.70, .70, z - .006, z + .006, 'joint', na=8, nb=1, ep=.004)
        p.plaque('x', -1, -.26, .26, 1.44, 1.56, 'cadre', na=3, nb=1, ep=.008); p.plaque('x', -1, -.20, .20, 1.49, 1.51, 'lisere', na=3, nb=1, ep=.012)
    parts.append(p.fin('pose_ar'))
    p = Pose(ch); p.deux(PRISE_C[0] - .06, PRISE_C[0] + .06, PRISE_C[2] - .05, PRISE_C[2] + .05, 'blanc', axe='y', na=2, nb=1, ep=.008, arrondi=.6); parts.append(p.fin('prise'))
    return joindre(nom, parts)

# ---------------------------------------------------------------- recharge
PRISE = (-0.60, 0.87, 0.56); ROUES_C = (2.18, -1.10, -2.28); PRISE_C = (0.55, 1.0, 0.52)   # prises : abscisse, demi-largeur, hauteur
BORNE_Y, STATION_X = 1.42, 2.42    # de l'axe du véhicule à la borne de trottoir ; du bord de la station au centre de la voiture
def cable(nom, a, b, creux, n=14, r=.017):
    """Câble souple de a à b (repère de la pièce), fiche au bout b."""
    a, b = V3(a), V3(b); P = [a.lerp(b, t) + V3((0, 0, -creux * 4 * t * (1 - t))) for t in (i / n for i in range(n + 1))]
    d = (P[-1] - P[-2]).normalized(); return [tuyau('cable', P, r, 'cadre', 7), tuyau('fiche', [b - d * .10, b - d * .03, b + d * .05], [.024, .036, .034], 'blanc', 9), tuyau('voyant', [b - d * .112, b - d * .098], .030, 'charge', 9)]

def borne(nom, proche=True):
    """Borne de trottoir : une lame courbée de 1,45 m, au pied étroit, anneau de lumière en tête. +X le long de la rue, chaussée vers −Y."""
    q = proche; n = 12 if q else 6; H = [(0, .0, .085, .055), (.02, .30, .075, .048), (.03, .75, .085, .046), (.01, 1.10, .115, .050), (-.03, 1.36, .125, .048), (-.055, 1.45, .10, .035)]
    bm = bmesh.new(); A = [[bm.verts.new((w * math.copysign(abs(math.cos(t)) ** .6, math.cos(t)), y + e * math.copysign(abs(math.sin(t)) ** .6, math.sin(t)), z)) for t in (2 * math.pi * (k + .5) / n for k in range(n))] for y, z, w, e in H]
    for a, b in zip(A, A[1:]):
        for k in range(n): bm.faces.new((a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]))
    bm.faces.new(A[-1]); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces: f.smooth = True; f.material_index = ID['blanc']
    o = objet('lame', bm); p = Pose(o); p.plaque('y', -1, -.07, .07, .98, 1.30, 'vitre', na=4, nb=4, ep=.006, arrondi=.3); p.plaque('y', -1, -.055, .055, 1.325, 1.345, 'charge', na=4, nb=1, ep=.008)
    p.plaque('y', 1, -.05, .05, .35, 1.25, 'cadre', na=2, nb=6, ep=.005)
    if q: p.plaque('y', -1, -.03, .03, 1.10, 1.16, 'charge', na=2, nb=1, ep=.010)
    L = [o, p.fin('pose'), boite('socle', -.14, .14, -.10, .10, 0, .035, 'cadre', .012 if q else 0, 1)]
    if q: L += [tuyau('boucle', [(.10, .02, .92), (.15, .0, .70), (.13, -.01, .42), (.05, -.05, .34), (-.05, -.05, .36), (-.11, -.02, .52), (-.09, .0, .80)], .015, 'cadre', 6), boite('etui', .07, .13, -.03, .05, .88, .99, 'cadre', .015)]
    return joindre(nom, L)

SP, SL = 2.75, 5.70    # largeur d'une place, profondeur
def station(nom, proche=True):
    """Travée d'une station de recharge : deux places perpendiculaires à la rue. +X de la rue vers le fond, Y le long de la rue,
    origine au milieu du bord côté rue. Un mât en Y porte une aile solaire ; la borne double est dans le pied du mât."""
    q = proche; L = [boite('dalle', 0, SL, -SP, SP, -.25, .055, 'dalle', .012 if q else 0, 1)]
    for y in (-SP, 0, SP):
        for sg in ((1,) if y < 0 else (-1,) if y > 0 else (0,)): L.append(boite('ligne', .35, SL - .55, y + sg * .05 - .05, y + sg * .05 + .05, .05, .0585, 'marque', 0))
    for sg in (1, -1):
        y = sg * SP / 2; L.append(boite('butee', 4.86, 4.98, y - .75, y + .75, .05, .15, 'cadre', .03 if q else 0))
        if q:    # éclair peint et liseré de place
            for a, b in (((1.05, .16), (.62, -.04)), ((.62, -.04), (.80, .05)), ((.80, .05), (.36, -.16))):
                d = V3((b[0] - a[0], b[1] - a[1], 0)); l = d.length; m = boite('eclair', -l / 2, l / 2, -.035, .035, .05, .0590, 'vertp', 0); m.data.transform(Matrix.Translation(((a[0] + b[0]) / 2, y + (a[1] + b[1]) / 2, 0)) @ Matrix.Rotation(math.atan2(d.y, d.x), 4, 'Z')); L.append(m)
            L.append(boite('seuil', .30, .36, y - 1.05, y + 1.05, .05, .064, 'charge', 0))
    # mât : fût qui s'évase, puis deux bras ; aile gauchie, relevée vers la rue
    n = 12 if q else 6
    L.append(tuyau('mat', [(5.30, 0, .04), (5.32, 0, 1.0), (5.22, 0, 1.9), (4.70, 0, 2.62), (3.9, 0, 2.98)], [.17, .13, .11, .10, .07], 'blanc', n))
    for sg in (1, -1): L.append(tuyau('bras', [(5.22, 0, 1.95), (4.95, sg * .55, 2.45), (4.2, sg * 1.45, 2.88), (3.5, sg * 1.9, 3.02)], [.09, .075, .06, .045], 'blanc', max(5, n - 4)))
    aile = lambda u, v: V3((5.55 - 5.2 * u, (SP - .02) * v, 2.80 + .42 * u ** 1.3 + .16 * v * v))
    nu, nv = (12, 10) if q else (3, 4)
    for dz, m in ((.05, 'solaire'), (0, 'blanc')):
        bm = bmesh.new(); G = [[bm.verts.new(aile(i / nu, j / nv * 2 - 1) + V3((0, 0, dz))) for j in range(nv + 1)] for i in range(nu + 1)]
        for i in range(nu):
            for j in range(nv):
                f = bm.faces.new((G[i][j], G[i + 1][j], G[i + 1][j + 1], G[i][j + 1])); f.normal_update(); f.smooth = True
                if (f.normal.z > 0) != (dz > 0): f.normal_flip()
                f.material_index = ID['blanc' if dz and (i in (0, nu - 1)) and q else m]
        L.append(objet('aile', bm))
    bords = [[aile(u, v) + V3((0, 0, .025)) for u, v in S] for S in ([(1, v / 5 - 1) for v in range(11)], [(0, v / 5 - 1) for v in range(11)], [(u / 6, 1) for u in range(7)], [(u / 6, -1) for u in range(7)])]
    if q:
        for S in bords: L.append(tuyau('chant', S, .032, 'blanc', 6))
        for i in range(1, 6): L.append(tuyau('nerf', [aile(.06 + .88 * k / 6, i / 3 - 1) + V3((0, 0, .055)) for k in range(7)], .008, 'jante', 4))
        for sg in (1, -1): L.append(tuyau('reglette', [aile(u, sg * .5) - V3((0, 0, .012)) for u in (.22, .4, .6, .78)], .018, 'charge_b', 6))
    # borne double au pied du mât
    L.append(boite('borne', 5.06, 5.30, -.19, .19, .055, 1.42, 'cadre', .05 if q else 0, 3)); L.append(boite('ecran', 5.05, 5.065, -.13, .13, 1.06, 1.30, 'vitre', 0)); L.append(boite('voyant', 5.045, 5.07, -.15, .15, 1.345, 1.362, 'charge', 0))
    if q:
        for sg in (1, -1): L += [boite('etui', 5.12, 5.22, sg * .20 - .035, sg * .20 + .035, .92, 1.08, 'blanc', .02), tuyau('boucle', [(5.17, sg * .215, .95), (5.12, sg * .25, .62), (5.15, sg * .26, .34), (5.22, sg * .25, .30), (5.27, sg * .23, .46), (5.24, sg * .19, .70)], .015, 'cadre', 6)]
    return joindre(nom, L)

def scooter(nom, proche=True):
    """Scooter électrique garé, sur sa béquille. Roues de rayon 0,21 m comprises."""
    n = 10 if proche else 5; L = []
    for x in (0.62, -0.58):
        w = roue('r', 18 if proche else 9, False); w.data.transform(Matrix.Translation((x, 0, 0.21)) @ Matrix.Diagonal((0.656, 0.62, 0.656, 1))); L.append(w)
        w = roue('r', 18 if proche else 9, False); w.data.transform(Matrix.Translation((x, 0, 0.21)) @ Matrix.Diagonal((0.656, -0.62, 0.656, 1))); w.data.flip_normals(); L.append(w)
    sec = lambda nm, P, m: carrosserie_simple(nm, P, m, 2 if proche else 1)
    # tablier avant, plancher, coque arrière et selle : lofts (x, z, demi-largeur, demi-hauteur, inclinaison)
    L.append(sec('tablier', [((0.60, 0, 0.98), 0.10, 0.05), ((0.60, 0, 0.86), 0.17, 0.07), ((0.55, 0, 0.62), 0.20, 0.06), ((0.42, 0, 0.36), 0.19, 0.06), ((0.30, 0, 0.27), 0.17, 0.05)], 'tole'))
    L.append(sec('plancher', [((0.36, 0, 0.27), 0.16, 0.045), ((0.05, 0, 0.255), 0.17, 0.045), ((-0.22, 0, 0.28), 0.16, 0.05)], 'plast'))
    L.append(sec('coque', [((-0.10, 0, 0.36), 0.12, 0.10), ((-0.22, 0, 0.52), 0.17, 0.16), ((-0.50, 0, 0.62), 0.18, 0.13), ((-0.80, 0, 0.70), 0.13, 0.08), ((-0.96, 0, 0.74), 0.07, 0.04)], 'tole'))
    L.append(sec('selle', [((-0.06, 0, 0.76), 0.10, 0.045), ((-0.30, 0, 0.79), 0.15, 0.055), ((-0.62, 0, 0.84), 0.15, 0.055), ((-0.86, 0, 0.85), 0.09, 0.035)], 'cadre'))
    L.append(sec('garde', [((0.80, 0, 0.36), 0.05, 0.02), ((0.66, 0, 0.455), 0.075, 0.025), ((0.48, 0, 0.40), 0.06, 0.02)], 'tole'))
    L.append(tuyau('fourche', [(0.62, 0, 0.21), (0.60, 0.09, 0.40), (0.56, 0.05, 0.62)], 0.022, 'chrome', 6)); L.append(tuyau('fourche', [(0.62, 0, 0.21), (0.60, -0.09, 0.40), (0.56, -0.05, 0.62)], 0.022, 'chrome', 6))
    L.append(tuyau('guidon', [(0.44, -0.33, 1.03), (0.50, -0.14, 1.04), (0.52, 0, 1.0), (0.50, 0.14, 1.04), (0.44, 0.33, 1.03)], 0.018, 'cadre', 6))
    L.append(boule('phare', (0.655, 0, 0.88), 0.07, 'phare', (0.5, 1.3, 0.8), 10, 6)); L.append(boite('feu', -0.985, -0.94, -0.06, 0.06, 0.70, 0.75, 'feu', 0.01 if proche else 0))
    for sg in (1, -1):
        L.append(tuyau('retro', [(0.47, sg * 0.22, 1.04), (0.46, sg * 0.30, 1.18)], 0.007, 'cadre', 5)); L.append(boule('miroir', (0.455, sg * 0.31, 1.21), 0.05, 'cadre', (0.35, 1.2, 0.8), 8, 5))
    L.append(tuyau('bras_ar', [(-0.58, 0.085, 0.21), (-0.36, 0.09, 0.30), (-0.16, 0.07, 0.34)], 0.03, 'cadre', 6)); L.append(tuyau('bras_ar', [(-0.58, -0.085, 0.21), (-0.36, -0.09, 0.30), (-0.16, -0.07, 0.34)], 0.03, 'cadre', 6)); L.append(tuyau('amorto', [(-0.56, 0.10, 0.24), (-0.52, 0.10, 0.56)], 0.022, 'chrome', 6))
    L.append(sec('garde_ar', [((-0.36, 0, 0.44), 0.07, 0.015), ((-0.62, 0, 0.475), 0.075, 0.015), ((-0.86, 0, 0.36), 0.065, 0.012)], 'cadre'))
    # coffre de livraison
    L.append(boite('coffre', -1.10, -0.66, -0.22, 0.22, 0.90, 1.32, 'tole', 0.04 if proche else 0, 3)); L.append(boite('bande', -1.105, -0.655, -0.225, 0.225, 1.19, 1.21, 'cadre', 0.002 if proche else 0, 1))
    L.append(tuyau('bequille', [(-0.18, 0.06, 0.26), (-0.12, 0.20, 0.10), (-0.10, 0.27, 0.01)], 0.014, 'chrome', 5)); return joindre(nom, L)

def carrosserie_simple(nom, P, m, niv):
    """Loft de sections elliptiques carrées le long d'une ligne du plan XZ, lissé."""
    bm = bmesh.new(); A = []
    C = [V3(p[0]) for p in P]
    for i, (c, wy, h) in enumerate(P):
        d = (C[min(i + 1, len(C) - 1)] - C[max(i - 1, 0)]).normalized(); nz = V3((-d.z, 0, d.x))
        A.append([bm.verts.new(C[i] + V3((0, wy * a, 0)) + nz * h * b) for a, b in ((1, .5), (.55, 1), (-.55, 1), (-1, .5), (-1, -.5), (-.55, -1), (.55, -1), (1, -.5))])
    for i in range(len(P) - 1):
        for k in range(8): bm.faces.new([A[i][k], A[i][(k + 1) % 8], A[i + 1][(k + 1) % 8], A[i + 1][k]])
    bm.faces.new(A[0]); bm.faces.new(A[-1]); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces: f.material_index = ID[m]; f.smooth = True
    o = objet(nom, bm); mo = o.modifiers.new('s', 'SUBSURF'); mo.levels = niv; return appliquer(o)

# ---------------------------------------------------------------- finition : attributs de sommet, occlusion
def finir(o, sol=True, rayons=40, reduire=None):
    me = o.data
    if reduire:
        m = o.modifiers.new('d', 'DECIMATE'); m.ratio = min(1, reduire / max(1, sum(len(p.vertices) - 2 for p in me.polygons))); appliquer(o); me = o.data
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.normal_update()
    for e in bm.edges:
        e.smooth = not (len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(38))
    for f in bm.faces: f.smooth = True
    ob = bm.copy()
    if sol:
        s = 9; q = [ob.verts.new(p) for p in ((-s, -s, 0), (s, -s, 0), (s, s, 0), (-s, s, 0))]; ob.faces.new(q)
    arbre = BVHTree.FromBMesh(ob); ob.free()
    ga = math.pi * (3 - math.sqrt(5)); D = []
    for i in range(rayons):
        r = math.sqrt((i + .5) / rayons); D.append((r * math.cos(i * ga), r * math.sin(i * ga), math.sqrt(1 - r * r)))
    ao = {}
    for v in bm.verts:
        nr = v.normal; t = nr.orthogonal().normalized(); b = nr.cross(t); q = v.co + nr * 0.012; k = 0.0
        for x, y, z in D:
            h = arbre.ray_cast(q, t * x + b * y + nr * z, 1.6)
            if h[0] is not None: k += 1 - (h[3] / 1.6) ** 0.6
        ao[v.index] = max(0.06, 1 - k / rayons)
    u0 = bm.loops.layers.uv.new('UVMap'); u1 = bm.loops.layers.uv.new('UV1'); cl = bm.loops.layers.float_color.new('couleur')
    for f in bm.faces:
        c, ru, mt, te, lu = MATS[NOMS[f.material_index]]
        for l in f.loops:
            a = 1.0 if lu else ao[l.vert.index]; l[cl] = (c[0] * a, c[1] * a, c[2] * a, 1); l[u0].uv = (ru, mt); l[u1].uv = (te, lu)
        f.material_index = 0
    bm.to_mesh(me); bm.free(); me.validate(); me.materials.clear(); me.materials.append(bpy.data.materials.get('vehicule') or bpy.data.materials.new('vehicule'))
    me.color_attributes.active_color = me.color_attributes['couleur']; me.attributes.default_color_name = 'couleur'
    return o

FICHES = {}
def deux_versions(nom, f, roues, L, W, H, cible, fiche=True):
    a = finir(f(nom, True)); log(nom, len(a.data.polygons), 'triangles')
    b = f(nom + '_loin', False); b = joindre(nom + '_loin', poser_roues(b, roues)) if roues else b
    b = finir(b, rayons=16, reduire=cible); log(nom + '_loin', len(b.data.polygons), 'triangles')
    if fiche: FICHES[nom] = dict(longueur=L, largeur=W, hauteur=H, roues=[[x, y, r] for x, y, r in roues], tris=[len(a.data.polygons), len(b.data.polygons)])
    return [a, b]

def main():
    atelier.scene_vide(); O = []
    essieux = lambda emp, w, r: [(x, sg * w, r) for x in emp for sg in (1, -1)]
    O += deux_versions('voiture', voiture, essieux((1.27, -1.27), 0.83, 0.36), 4.10, 1.96, 1.70, 720)
    O += deux_versions('camion', camion, essieux(ROUES_C, 0.90, 0.42), 6.40, 2.10, 2.62, 760)
    O += deux_versions('scooter_gare', scooter, [], 1.95, 0.7, 1.3, 330)
    O.append(finir(roue(), sol=False)); log('roue', len(O[-1].data.polygons), 'triangles')
    O += deux_versions('borne', borne, [], 0, 0, 0, 90, False)
    O += deux_versions('station', station, [], 0, 0, 0, 240, False)
    # câbles : borne de trottoir à droite du véhicule, à BORNE_Y de son axe ; station, voiture garée l'arrière vers la borne
    for nom, a, b, c in (('borne_cable', (.10, .0, .93), (0, -BORNE_Y + PRISE[1] + .02, PRISE[2] - .08), .20),
                         ('station_cable_g', (5.17, .215, .98), (STATION_X - PRISE[0], SP / 2 - PRISE[1] - .02, PRISE[2]), .30), ('station_cable_d', (5.17, -.215, .98), (STATION_X - PRISE[0], -SP / 2 + PRISE[1] + .02, PRISE[2]), .30)):
        O.append(finir(joindre(nom, cable('c', a, b, c)), rayons=12)); log(nom, len(O[-1].data.polygons), 'triangles')
    os.makedirs(OUTDIR, exist_ok=True)
    if APERCU: apercu(O)
    atelier.export_glb(O, os.path.join(OUTDIR, 'vehicules.glb'), draco=True, image_format='NONE', yup=True, export_vertex_color='ACTIVE',
                       export_all_vertex_colors=False, export_materials='EXPORT', export_normals=True, export_draco_position_quantization=14, export_draco_texcoord_quantization=10,
                       export_draco_normal_quantization=10, export_draco_color_quantization=10)
    FICHES['recharge'] = dict(borneY=BORNE_Y, stationX=STATION_X, largeur=SP * 2, profondeur=SL)
    json.dump(FICHES, open(os.path.join(OUTDIR, 'vehicules.json'), 'w'), indent=1)

def apercu(O):
    """Planche de contrôle (Eevee) hors du dépôt : %TEMP%/vehicules_*.png."""
    import tempfile
    sc = bpy.context.scene; m = bpy.data.materials['vehicule']; m.use_nodes = True; N = m.node_tree.nodes; K = m.node_tree.links; P = N['Principled BSDF']
    col = N.new('ShaderNodeVertexColor'); col.layer_name = 'couleur'; u0 = N.new('ShaderNodeUVMap'); u0.uv_map = 'UVMap'; u1 = N.new('ShaderNodeUVMap'); u1.uv_map = 'UV1'
    s0 = N.new('ShaderNodeSeparateXYZ'); s1 = N.new('ShaderNodeSeparateXYZ'); K.new(u0.outputs[0], s0.inputs[0]); K.new(u1.outputs[0], s1.inputs[0])
    mx = N.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.inputs[6].default_value = (1, 1, 1, 1); mx.inputs[7].default_value = (0.50, 0.56, 0.58, 1); K.new(s1.outputs[0], mx.inputs[0])
    mu = N.new('ShaderNodeMix'); mu.data_type = 'RGBA'; mu.blend_type = 'MULTIPLY'; mu.inputs[0].default_value = 1; K.new(col.outputs[0], mu.inputs[6]); K.new(mx.outputs[2], mu.inputs[7])
    K.new(mu.outputs[2], P.inputs['Base Color']); K.new(s0.outputs[0], P.inputs['Roughness']); K.new(s0.outputs[1], P.inputs['Metallic'])
    K.new(col.outputs[0], P.inputs['Emission Color']); K.new(s1.outputs[1], P.inputs['Emission Strength'])
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (0.55, 0.62, 0.72, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 0.8
    su = bpy.data.objects.new('s', bpy.data.lights.new('s', 'SUN')); su.data.energy = 3.5; su.rotation_euler = (0.7, 0.2, 0.6); sc.collection.objects.link(su)
    bpy.ops.mesh.primitive_plane_add(size=80); sol = bpy.context.object; ms = bpy.data.materials.new('sol'); ms.use_nodes = True; ms.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.12, 0.12, 0.13, 1); sol.data.materials.append(ms)
    D = {o.name: o for o in O}
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); sc.collection.objects.link(cam); sc.camera = cam; cam.data.lens = 50
    for e in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE'):
        try: sc.render.engine = e; break
        except Exception: pass
    sc.render.resolution_x = 760; sc.render.resolution_y = 480; sc.view_settings.view_transform = 'Standard'
    for o in O: o.hide_render = True
    def poser(nom, x, y, rot, W, loin=False):
        M = Matrix.Translation((x, y, 0)) @ Matrix.Rotation(rot, 4, 'Z'); L = [(nom, M)]
        if nom in FICHES and not loin:
            for a, b, r in FICHES[nom]['roues']: k = r / 0.32; L.append(('roue', M @ Matrix.Translation((a, b, r)) @ Matrix.Rotation(0 if b > 0 else math.pi, 4, 'Z') @ Matrix.Diagonal((k, 1, k, 1))))
        for n, T in L: c = D[n].copy(); c.hide_render = False; c.matrix_world = T; sc.collection.objects.link(c); W.append(c)
    vue = lambda R, h, cotes: {k: (V3(d) * R + V3((0, 0, h)), V3((0, 0, h))) for k, d in cotes.items()}
    C = {'av': (0.80, 0.75, 0.36), 'ar': (-0.85, -0.70, 0.42), 'cote': (0.05, -1.1, 0.12)}
    SC = [('voiture', [('voiture', 0, 0, 0)], vue(7.2, .7, C)), ('camion', [('camion', 0, 0, 0)], vue(10.4, 1.2, C)), ('loin', [('voiture_loin', 1.2, 2.2, 0), ('camion_loin', 0, -1.2, 0)], vue(10.5, .8, {'av': C['av']})),
          ('station', [('station', 0, -SP, 0), ('station', 0, SP, 0), ('voiture', STATION_X, -SP * 1.5, math.pi), ('voiture', STATION_X, SP * .5, math.pi), ('station_cable_d', 0, SP, 0), ('station_cable_d', 0, -SP, 0)], {'av': (V3((-8.5, -7.5, 3.2)), V3((2.6, 0, 1.2))), 'fond': (V3((1.2, -1.6, 1.9)), V3((5.2, 1.6, .7)))}),
          ('borne', [('borne', PRISE[0], -BORNE_Y, math.pi), ('borne_cable', PRISE[0], -BORNE_Y, math.pi), ('voiture', 0, 0, 0)], {'av': (V3((-3.4, -4.6, 1.7)), V3((-.4, -1, .7)))})]
    for nom, L, V in SC:
        W = []
        for n, x, y, r in L: poser(n, x, y, r, W)
        for v, (pos, but) in V.items():
            cam.location = pos; cam.rotation_euler = (but - pos).to_track_quat('-Z', 'Y').to_euler(); sc.render.filepath = os.path.join(tempfile.gettempdir(), f'vehicules_{nom}_{v}.png'); bpy.ops.render.render(write_still=True)
        for c in W: bpy.data.objects.remove(c)

main()
