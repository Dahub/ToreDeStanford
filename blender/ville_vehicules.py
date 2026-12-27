# ============================================================================
#  VILLE — véhicules des rues (docs/ville-verre.md § 6)
#
#  blender -b --factory-startup -P blender/ville_vehicules.py -- <dossier du projet> [apercu]
#
#  Sortie : modeles/ville/vehicules/vehicules.glb (Draco, un maillage par pièce, un seul matériau) et vehicules.json.
#    citadine   berline   taxi   fourgon   bus   scooter (avec son conducteur)   roue   — chacun (sauf la roue) aussi en
#    version lointaine, suffixe _loin, roues comprises.
#
#  Un véhicule = un seul appel de dessin : tout ce qui distingue ses matières est porté par les sommets.
#    COLOR_0   couleur propre × occlusion cuite            UV0 = (rugosité, métal)
#    UV1       u : part de la teinte de carrosserie (0–1)  v : lueur (0 rien ; 0,4 phares et enseignes ; 0,8 feux arrière)
#  Repère Blender : +X l'avant, +Y la gauche, +Z le haut, origine au sol sous le centre. vehicules.js pose les roues.
#
#  La carrosserie est une cage de sections le long de X, lissée par subdivision ; vitrages encastrés dans leurs montants,
#  passages de roue découpés, phares, calandre, joints de porte et poignées projetés sur la tôle.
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
    'enseigne': ((1.0, 0.72, 0.22), 0.35, 0.0, 0.0, 0.4),
    'lisere':   ((0.10, 0.75, 0.80), 0.3, 0.0, 0.0, 0.4),
    'blanc':    ((0.72, 0.73, 0.74), 0.4, 0.0, 0.0, 0.0),
    'peau':     ((0.42, 0.24, 0.16), 0.6, 0.0, 0.0, 0.0),
    'veste':    ((0.05, 0.07, 0.10), 0.8, 0.0, 0.0, 0.0),
    'jean':     ((0.035, 0.05, 0.09), 0.85, 0.0, 0.0, 0.0),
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

# ---------------------------------------------------------------- carrosserie par sections
def lisse(x, P):
    """Interpolation monotone douce des points P = [(x, valeur)…] (x décroissant ou croissant)."""
    P = sorted(P)
    if x <= P[0][0]: return P[0][1]
    for (a, va), (b, vb) in zip(P, P[1:]):
        if x <= b:
            t = (x - a) / (b - a); return va + (vb - va) * t
    return P[-1][1]

def carrosserie(nom, X, F, vitres, niveaux=2, encastre=0.035, prof=0.012, noirs=None):
    """X : stations de l'avant vers l'arrière. F(x) → liste de 9 points (y, z) du dessous au toit (demi-section).
    vitres(i, r) → numéro de vitrage de la cellule (station i, rang r) ou None ; mat de base d'après le rang."""
    bm = bmesh.new(); n = 9; crL = bm.edges.layers.float.new('crease_edge'); crV = bm.verts.layers.float.new('crease_vert')
    G = [[[bm.verts.new((x, sg * y, z)) if not (sg < 0 and y < 1e-6) else None for y, z in F(x)] for x in X] for sg in (1, -1)]
    for i in range(len(X)):
        for r in range(n):
            if G[1][i][r] is None: G[1][i][r] = G[0][i][r]
    groupes = {}
    for c, sg in enumerate((1, -1)):
        for i in range(len(X) - 1):
            for r in range(n - 1):
                q = [G[c][i][r], G[c][i + 1][r], G[c][i + 1][r + 1], G[c][i][r + 1]]
                q = list(dict.fromkeys(q))
                if len(q) < 3: continue
                f = bm.faces.new(q if sg < 0 else q[::-1]); f.smooth = True
                f.material_index = ID['plast'] if r < 2 else ID['cadre'] if noirs and noirs(i, r) else ID['tole']
                v = vitres(i, r)
                if v is not None: groupes.setdefault((v, sg if v not in ('av', 'ar') else 0), []).append(f)
    for i, bout in ((0, 1), (len(X) - 1, -1)):   # faces avant et arrière
        for r in range(n // 2):
            pass
        g = [G[0][i][r] for r in range(n)] + [G[1][i][r] for r in range(n - 2, 0, -1)]
        for r in range(1, n - 2):    # bandes horizontales entre les deux flancs
            q = [G[0][i][r], G[0][i][r + 1], G[1][i][r + 1], G[1][i][r]]
            f = bm.faces.new(q if bout > 0 else q[::-1]); f.smooth = True; f.material_index = ID['plast'] if r < 2 else ID['tole']
        for r in (0, n - 2):
            q = [G[0][i][r], G[0][i][r + 1], G[1][i][r + 1]] if r == 0 else [G[0][i][r], G[0][i][r + 1], G[1][i][r]]
            f = bm.faces.new(q if bout > 0 else q[::-1]); f.smooth = True; f.material_index = ID['plast'] if r == 0 else ID['tole']
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for (v, sg), fs in groupes.items():
        res = bmesh.ops.inset_region(bm, faces=fs, thickness=encastre, depth=-prof, use_even_offset=True, use_boundary=True)
        for f in res['faces']: f.material_index = ID['cadre']
        for f in fs: f.material_index = ID['vitre']
    # contours nets des vitrages et des montants ; leurs coins sont retenus, sinon la subdivision en fait des hublots
    def contour(A, B):
        L = [e for e in bm.edges if len(e.link_faces) == 2 and tuple(sorted(f.material_index for f in e.link_faces)) == tuple(sorted((ID[A], ID[B])))]
        par = {}
        for e in L:
            e[crL] = 1.0
            for v_ in e.verts: par.setdefault(v_, []).append(e)
        for v_, E2 in par.items():
            if len(E2) == 2:
                d0, d1 = [(e.other_vert(v_).co - v_.co).normalized() for e in E2]
                if d0.dot(d1) > -0.90: v_[crV] = max(v_[crV], 0.72)
            elif len(E2) > 2: v_[crV] = 1.0
    contour('cadre', 'vitre'); contour('tole', 'cadre'); contour('tole', 'vitre')
    for e in bm.edges:     # bas de caisse net
        if len(e.link_faces) == 2 and {f.material_index for f in e.link_faces} == {ID['plast'], ID['tole']}: e[crL] = 0.8
    o = objet(nom, bm)
    if niveaux:
        m = o.modifiers.new('s', 'SUBSURF'); m.levels = m.render_levels = niveaux; m.boundary_smooth = 'PRESERVE_CORNERS'
        appliquer(o)
    return o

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
    def plaque(s, axe, sg, a0, a1, b0, b1, m, na=6, nb=3, ep=0.006, arrondi=0.0, bis=None):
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

def roue(nom='roue', n=28, detail=True):
    """Roue de rayon 0,32 m, largeur 0,20 m, face extérieure vers +Y."""
    L = [tour('pneu', [(0.215, -0.095), (0.295, -0.10), (0.316, -0.075), (0.32, -0.03), (0.32, 0.03), (0.316, 0.075), (0.295, 0.10), (0.215, 0.092)], 'pneu', n)]
    if not detail:
        L.append(tour('disque', [(0.215, 0.085), (0.12, 0.07), (0.001, 0.075)], 'jante', n)); return joindre(nom, L)
    L.append(tour('jante', [(0.218, 0.094), (0.205, 0.098), (0.196, 0.085), (0.19, 0.0), (0.05, -0.02), (0.001, -0.02)], 'jante', n,
                  mats=['jante', 'jante', 'plast', 'joint', 'joint']))
    for k in range(5):
        a = 2 * math.pi * k / 5
        for da in (-0.16, 0.16):
            b = boite('rayon', 0.03, 0.202, -0.014, 0.014, 0.0, 0.018, 'jante', 0.004, 1)
            b.data.transform(Matrix.Rotation(a + da, 4, 'Y') @ Matrix.Rotation(da * 0.9, 4, 'Z') @ Matrix.Translation((0, 0.066, 0)))
            # la branche est dans le plan XZ : la boîte (x radial, z tangentiel)
            L.append(b)
    L.append(tour('moyeu', [(0.048, 0.055), (0.045, 0.092), (0.03, 0.097), (0.001, 0.097)], 'jante', 14))
    return joindre(nom, L)

def joindre(nom, objs):
    bm = bmesh.new()
    for o in objs:
        me = o.data; bm2 = bmesh.new(); bm2.from_mesh(me); bm2.transform(o.matrix_world)
        t = bpy.data.meshes.new('t'); bm2.to_mesh(t); bm2.free(); bm.from_mesh(t); bpy.data.meshes.remove(t); bpy.data.objects.remove(o)
    return objet(nom, bm)

def copie(o, M):
    c = o.copy(); c.data = o.data.copy(); c.data.transform(M); bpy.context.scene.collection.objects.link(c); return c

def poser_roues(obj, spec, r0=0.32, n=12):
    """Roues fixes (version lointaine)."""
    L = [obj]
    for x, y, r in spec:
        w = roue('r', n, False); k = r / r0
        w.data.transform(Matrix.Translation((x, y, r)) @ Matrix.Diagonal((k, 1 if y > 0 else -1, k, 1)))
        if y < 0: w.data.flip_normals()
        L.append(w)
    return L

# ---------------------------------------------------------------- voitures
def voiture(nom, L, W, H, emp, rr, capot, pare, toit, lunette, zcap, zbelt, zc=0.17, coffre=None, taxi=False, lg_toit=0.60, proche=True, portes=((0.42, -0.62), (-0.62, -1.42))):
    """L longueur, W largeur, H hauteur ; emp = (x essieu avant, x essieu arrière) ; abscisses du bas de pare-brise (capot),
    haut de pare-brise (pare), arrière du toit (toit), bas de lunette (lunette) ; zcap hauteur du capot, zbelt ceinture."""
    a, b = L / 2, -L / 2; w = W / 2
    X = [a, a - 0.10, a - 0.32, a - 0.70, capot + 0.12, capot, (capot + pare) / 2, pare, pare - 0.10]
    mil = (pare + toit) / 2 - 0.06
    X += [mil + 0.05, mil - 0.05, toit + 0.10, toit, (toit + lunette) / 2, lunette]
    if coffre: X += [lunette - 0.10, b + 0.22]
    X += [b + 0.10, b]
    X = sorted(set(round(x, 3) for x in X), reverse=True)
    Zb = [(b, 0.36), (b + 0.10, 0.26), (b + 0.45, zc + 0.02), (a - 0.45, zc + 0.02), (a - 0.10, 0.22), (a, 0.30)]
    Wd = [(b, w * 0.80), (b + 0.10, w * 0.93), (b + 0.45, w * 0.99), (emp[1] + 0.2, w), (emp[0] - 0.2, w * 0.995), (a - 0.32, w * 0.93), (a - 0.10, w * 0.83), (a, w * 0.68)]
    zar = zbelt + 0.05
    Zs = [(b, zar - 0.10), (b + 0.10, zar - 0.02), (lunette, zar), (toit, zbelt + 0.03), (pare, zbelt), (capot, zbelt - 0.02), (a - 0.70, zcap - 0.05), (a - 0.32, zcap - 0.10), (a - 0.10, zcap - 0.19), (a, zcap - 0.27)]
    Zt = [(b, zar - 0.05), (b + 0.10, zar + 0.03), (lunette, zar + 0.045), (toit, H - 0.045), (toit + 0.10, H - 0.02), (mil, H), (pare - 0.10, H - 0.03), (pare, H - 0.06), (capot, zcap + 0.05), (capot + 0.12, zcap + 0.035), (a - 0.70, zcap), (a - 0.32, zcap - 0.05), (a - 0.10, zcap - 0.14), (a, zcap - 0.22)]
    Wt = [(lunette, w * 0.80), (toit, w * lg_toit * 1.06), (pare, w * lg_toit * 1.10), (capot, w * 0.82)]
    def F(x):
        zb, wd, zs, zt = lisse(x, Zb), lisse(x, Wd), lisse(x, Zs), lisse(x, Zt)
        cab = 1.0 if capot > x > lunette else 0.0
        if cab: wt = lisse(x, Wt); ze = zt - 0.055 * min(1, (zt - zs) / 0.4); e5 = (wd * 0.945, zs + 0.03)
        else: wt = wd * 0.80; ze = zt - 0.012; e5 = (wd * 0.93, zs + 0.025)
        zm = zb + (zs - zb) * 0.52
        return [(0, zb), (wd * 0.80, zb), (wd * 0.965, zb + 0.075), (wd * 1.0, zm), (wd * 0.975, zs), e5, (wt, max(ze, e5[1] + 0.004)), (wt * 0.6, zt - 0.004), (0, zt + 0.006)]
    ix = {round(x, 3): i for i, x in enumerate(X)}
    iC, iP, iT, iL = ix[round(capot, 3)], ix[round(pare, 3)], ix[round(toit, 3)], ix[round(lunette, 3)]
    iB = ix[round(mil + 0.05, 3)]
    def vitres(i, r):
        if r in (6, 7) and iC <= i < iP: return 'av'
        if r in (6, 7) and iT <= i < iL: return 'ar'
        if r == 5:
            if iC < i < iB: return 'lat1'
            if iB + 1 <= i < iT + (1 if (toit - lunette) > 0.45 else 0): return 'lat2'
        return None
    o = carrosserie(nom, X, F, vitres, 2 if proche else 1, 0.026, noirs=lambda i, r: r == 5 and i == iB)
    percer(o, [(x, rr, rr + 0.055, sg * (w - 0.27), sg * (w + 0.2)) for x in emp for sg in (1, -1)])
    p = Pose(o); q = 1 if proche else 0
    # face avant : bandeau lumineux, prises d'air, plaque
    zf = zcap - 0.235
    p.deux(w * 0.26, w * 0.86, zf, zf + 0.055, 'phare', sg=1, na=8, nb=2, ep=0.008, arrondi=0.25, bis=lambda u: 0.03 * u)
    p.plaque('x', 1, -w * 0.26, w * 0.26, zf + 0.018, zf + 0.034, 'phare', na=6, nb=1, ep=0.007)
    p.plaque('x', 1, -w * 0.62, w * 0.62, 0.35, 0.455, 'cadre', na=10, nb=3, ep=0.006, arrondi=0.15)
    p.plaque('x', 1, -0.26, 0.26, 0.49, 0.585, 'plaque', na=4, nb=1, ep=0.012)
    # face arrière : barre de feux, plaque, bavette
    zr = zar - 0.17
    p.deux(w * 0.30, w * 0.90, zr, zr + 0.06, 'feu', sg=-1, na=8, nb=2, ep=0.008, arrondi=0.2)
    p.plaque('x', -1, -w * 0.30, w * 0.30, zr + 0.022, zr + 0.040, 'feu', na=6, nb=1, ep=0.007)
    p.plaque('x', -1, -0.26, 0.26, 0.50, 0.60, 'plaque', na=4, nb=1, ep=0.012)
    p.plaque('x', -1, -w * 0.66, w * 0.66, 0.34, 0.44, 'cadre', na=10, nb=3, ep=0.006, arrondi=0.15)
    if q:
        xs = sorted({x for d in portes for x in d})
        for x in xs: p.deux(x - 0.005, x + 0.005, 0.27, zbelt + 0.005, 'joint', axe='y', na=1, nb=12, ep=0.002)
        for x0, x1 in portes: p.deux(x1 + 0.09, x1 + 0.27, zbelt - 0.115, zbelt - 0.085, 'chrome', axe='y', na=4, nb=1, ep=0.014, arrondi=0.3)
        p.plaque('z', 1, capot - 0.01, a - 0.42, -w * 0.70, -w * 0.695, 'joint', na=12, nb=1, ep=0.002); p.plaque('z', 1, capot - 0.01, a - 0.42, w * 0.695, w * 0.70, 'joint', na=12, nb=1, ep=0.002)
        p.deux(emp[1] + rr + 0.10, emp[0] - rr - 0.10, 0.215, 0.235, 'chrome', axe='y', na=8, nb=1, ep=0.006)
    parts = [o, p.fin('pose')]
    for sg in (1, -1):    # rétroviseurs
        xm = pare + (capot - pare) * 0.62
        m = boule('retro', (xm, sg * (w + 0.055), zbelt + 0.10), 0.1, 'tole', (0.62, 1.0, 0.62), 10, 7) if proche else boite('retro', xm - 0.05, xm + 0.05, sg * w + min(0, sg * 0.14), sg * w + max(0, sg * 0.14), zbelt + 0.05, zbelt + 0.15, 'tole', 0)
        parts.append(m)
        if q: parts.append(tuyau('bras', [(xm, sg * (w - 0.07), zbelt + 0.02), (xm, sg * (w + 0.03), zbelt + 0.075)], 0.02, 'cadre', 6))
    if taxi: 
        parts.append(boite('lumineux', pare - 0.62, pare - 0.46, -0.30, 0.30, H + 0.005, H + 0.145, 'enseigne', 0.03 if q else 0))
        parts.append(boite('socle', pare - 0.64, pare - 0.44, -0.32, 0.32, H - 0.01, H + 0.02, 'cadre', 0.005 if q else 0, 1))
    return joindre(nom, parts)

# ---------------------------------------------------------------- caisses (fourgon, bus)
def caisse(nom, X, F, vitres, trous, proche, niveaux=None, enc=0.03, noirs=None):
    o = carrosserie(nom, X, F, vitres, (2 if proche else 1) if niveaux is None else niveaux, enc, 0.008, noirs); percer(o, trous); return o

def fourgon(nom, proche=True):
    a, b, w, H, rr = 2.62, -2.62, 1.0, 2.32, 0.35; q = proche
    emp = (1.72, -1.62)
    X = [a, a - 0.08, a - 0.38, 1.98, 1.55, 1.28, 0.98, 0.42, 0.34, 0.20, -1.0, -2.2, b + 0.12, b + 0.03, b]
    Zt = [(b, H - 0.10), (b + 0.03, H - 0.04), (b + 0.12, H), (0.20, H), (0.98, H - 0.01), (1.28, H - 0.07), (1.98, 1.30), (a - 0.38, 1.13), (a - 0.08, 0.98), (a, 0.86)]
    Zs = [(b, 1.15), (0.98, 1.17), (1.98, 1.14), (a - 0.38, 1.02), (a - 0.08, 0.90), (a, 0.80)]
    Wd = [(b, w * 0.985), (1.4, w), (a - 0.38, w * 0.94), (a - 0.08, w * 0.83), (a, w * 0.70)]
    def F(x):
        wd, zs, zt = lisse(x, Wd), lisse(x, Zs), lisse(x, Zt); zb = 0.24 if a - 0.1 > x > b + 0.02 else 0.32
        wt = wd * lisse(x, [(b, 0.93), (0.98, 0.92), (1.28, 0.86), (1.98, 0.86), (a, 0.86)])
        return [(0, zb), (wd * 0.85, zb), (wd * 0.985, zb + 0.09), (wd, (zb + zs) / 2), (wd * 0.99, zs), (wd * 0.975, min(zs + 0.05, zt - 0.03)), (wt, max(zt - 0.07, zs + 0.055)), (wt * 0.72, zt - 0.005), (0, zt + 0.01)]
    def vitres(i, r):
        if r in (6, 7) and 3 <= i < 5: return 'av'
        if r == 5 and 4 <= i < 7: return 'lat'
        return None
    o = caisse(nom, X, F, vitres, [(x, rr, rr + 0.06, sg * 0.72, sg * 1.2) for x in emp for sg in (1, -1)], proche)
    p = Pose(o)
    p.deux(0.40, 0.84, 0.84, 0.91, 'phare', sg=1, na=6, nb=2, ep=0.01, arrondi=0.25)
    p.plaque('x', 1, -0.62, 0.62, 0.42, 0.62, 'cadre', na=8, nb=3, ep=0.008, arrondi=0.12); p.plaque('x', 1, -0.26, 0.26, 0.66, 0.76, 'plaque', na=3, nb=1, ep=0.014)
    p.deux(0.80, 0.94, 0.95, 1.55, 'feu', sg=-1, na=1, nb=6, ep=0.01); p.plaque('x', -1, -0.26, 0.26, 0.62, 0.72, 'plaque', na=3, nb=1, ep=0.014)
    p.deux(0.07, 0.72, 1.32, 1.92, 'vitre', sg=-1, na=3, nb=3, ep=0.006)
    if q:
        p.plaque('x', -1, -0.006, 0.006, 0.42, 2.18, 'joint', na=1, nb=10, ep=0.003)
        for x in (1.42, 0.36, -0.72): p.deux(x - 0.006, x + 0.006, 0.34, 2.12 if x < 1 else 1.2, 'joint', axe='y', na=1, nb=12, ep=0.003)
        p.deux(-2.25, 0.36, 1.185, 1.20, 'joint', axe='y', na=14, nb=1, ep=0.003)
        p.deux(0.48, 0.66, 1.03, 1.06, 'cadre', axe='y', na=3, nb=1, ep=0.016); p.deux(0.10, 0.28, 1.03, 1.06, 'cadre', axe='y', na=3, nb=1, ep=0.016)
        p.deux(-2.0, -0.95, 1.42, 1.92, 'lisere', axe='y', na=2, nb=1, ep=0.004); p.deux(-1.97, -0.98, 1.45, 1.89, 'blanc', axe='y', na=2, nb=1, ep=0.006)
        for k, l in enumerate((0.72, 0.5, 0.62)): p.deux(-1.88, -1.88 + l, 1.76 - k * 0.11, 1.805 - k * 0.11, 'veste', axe='y', na=2, nb=1, ep=0.008)
    parts = [o, p.fin('pose')]
    for sg in (1, -1):
        parts.append(boite('retro', 1.50, 1.60, sg * 1.02 + min(0, sg * 0.18), sg * 1.02 + max(0, sg * 0.18), 1.22, 1.50, 'cadre', 0.035 if q else 0))
    return joindre(nom, parts)

def bus(nom, proche=True):
    L, w, H = 10.8, 1.25, 3.05; a, b = L / 2, -L / 2; rr = 0.46; emp = (a - 2.55, b + 2.75); q = proche
    n = 6; bay = [a - 0.55 - k * (L - 1.0) / n for k in range(n + 1)]
    X = [a, a - 0.06, a - 0.28]
    for k in range(n): X += [bay[k], bay[k + 1] + 0.07]
    X = sorted(set(round(x, 3) for x in X + [b + 0.16, b + 0.04, b]), reverse=True)
    def F(x):
        d = min(a - x, x - b); k = min(1.0, d / 0.28) ** 0.5 if a - x < 0.3 else min(1.0, 0.72 + d * 2)
        wd = w * (0.86 + 0.14 * k); zt = H - 0.16 * (1 - k); zb = 0.30 + 0.05 * (1 - k); zs = 1.06
        return [(0, zb), (wd * 0.88, zb), (wd * 0.99, zb + 0.08), (wd, 0.72), (wd, zs), (wd, zs + 0.05), (wd * 0.985, zt - 0.50), (wd * 0.93, zt - 0.05), (0, zt)]
    bs = [round(x, 3) for x in bay]
    def vitres(i, r):
        if r == 5 and 2 <= i < len(X) - 3:
            x = X[i]; k = next((k for k in range(n) if bs[k] + 1e-6 >= x > bs[k + 1] + 0.08), None)
            return None if k is None else 'v%d' % k
        return None
    o = caisse(nom, X, F, vitres, [(x, rr, rr + 0.07, sg * 0.90, sg * 1.5) for x in emp for sg in (1, -1)], proche, 2 if proche else 0, 0.012, noirs=lambda i, r: r == 5 and 2 <= i < len(X) - 3)
    p = Pose(o)
    p.plaque('x', 1, -1.06, 1.06, 1.02, 2.50, 'vitre', na=12, nb=5, ep=0.012); p.plaque('x', 1, -0.84, 0.84, 2.56, 2.80, 'cadre', na=8, nb=1, ep=0.012)
    p.plaque('x', 1, -0.74, 0.74, 2.60, 2.76, 'enseigne', na=8, nb=1, ep=0.018)
    p.deux(0.52, 1.02, 0.70, 0.79, 'phare', sg=1, na=6, nb=2, ep=0.012, arrondi=0.25); p.plaque('x', 1, -1.0, 1.0, 0.90, 0.92, 'lisere', na=8, nb=1, ep=0.012)
    p.plaque('x', 1, -0.27, 0.27, 0.44, 0.55, 'plaque', na=3, nb=1, ep=0.014)
    p.deux(0.86, 1.08, 0.95, 1.50, 'feu', sg=-1, na=2, nb=4, ep=0.012); p.plaque('x', -1, -0.85, 0.85, 1.65, 2.40, 'vitre', na=6, nb=3, ep=0.012); p.plaque('x', -1, -0.27, 0.27, 0.62, 0.73, 'plaque', na=3, nb=1, ep=0.014)
    p.plaque('x', -1, -0.8, 0.8, 0.95, 1.40, 'cadre', na=6, nb=1, ep=0.010)
    # portes à droite (−Y) : deux vantaux vitrés
    for x0, x1 in ((a - 1.75, a - 0.62), (-0.62, 0.62)):
        p.plaque('y', -1, x0, x1, 0.42, 2.45, 'cadre', na=4, nb=5, ep=0.014)
        for k in range(2): 
            c0 = x0 + 0.05 + k * (x1 - x0 - 0.05) / 2; p.plaque('y', -1, c0, c0 + (x1 - x0 - 0.15) / 2, 0.52, 2.38, 'vitre', na=2, nb=5, ep=0.022)
    p.deux(b + 0.5, a - 0.5, 0.985, 1.005, 'lisere', axe='y', na=20, nb=1, ep=0.005)
    parts = [o, p.fin('pose')]
    parts.append(boite('batteries', b + 0.9, b + 4.2, -0.85, 0.85, H - 0.03, H + 0.24, 'blanc', 0.08 if q else 0, 3)); parts.append(boite('clim', a - 4.4, a - 2.0, -0.78, 0.78, H - 0.03, H + 0.18, 'blanc', 0.07 if q else 0, 3))
    if q:
        for k in range(5): parts.append(boite('ouie', b + 1.1 + k * 0.6, b + 1.5 + k * 0.6, -0.7, 0.7, H + 0.235, H + 0.25, 'cadre', 0.004, 1))
    for sg in (1, -1):
        parts.append(tuyau('bras', [(a - 0.25, sg * 1.12, 2.62), (a + 0.12, sg * 1.30, 2.60), (a + 0.16, sg * 1.34, 2.40)], 0.025, 'cadre', 6)); parts.append(boite('retro', a + 0.10, a + 0.20, sg * 1.34 - 0.11, sg * 1.34 + 0.11, 1.98, 2.42, 'cadre', 0.03 if q else 0))
    return joindre(nom, parts)

def scooter(nom, proche=True, conducteur=True):
    """Scooter électrique et son conducteur casqué. Roues de rayon 0,21 m comprises (trop petites pour qu'on les voie tourner)."""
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
    if not conducteur:   # garé : béquille latérale
        L.append(tuyau('bequille', [(-0.18, 0.06, 0.26), (-0.12, 0.20, 0.10), (-0.10, 0.27, 0.01)], 0.014, 'chrome', 5)); return joindre(nom, L)
    # conducteur : bassin, buste, bras, jambes, casque
    L.append(tuyau('buste', [(-0.27, 0, 0.84), (-0.25, 0, 0.98), (-0.19, 0, 1.18), (-0.13, 0, 1.36), (-0.10, 0, 1.45)], [0.155, 0.16, 0.185, 0.165, 0.07], 'veste', n + 2))
    for sg in (1, -1):
        L.append(tuyau('bras', [(-0.13, sg * 0.17, 1.37), (0.02, sg * 0.27, 1.17), (0.22, sg * 0.29, 1.07), (0.42, sg * 0.27, 1.05)], [0.07, 0.056, 0.046, 0.034], 'veste', n)); L.append(boule('main', (0.44, sg * 0.27, 1.05), 0.045, 'cadre', (1.2, 0.9, 0.9), 8, 6))
        L.append(tuyau('jambe', [(-0.26, sg * 0.10, 0.87), (0.02, sg * 0.165, 0.88), (0.20, sg * 0.17, 0.83), (0.22, sg * 0.15, 0.60), (0.16, sg * 0.13, 0.38)], [0.095, 0.085, 0.07, 0.058, 0.045], 'jean', n)); L.append(boite('chaussure', 0.10, 0.37, sg * 0.13 - 0.05, sg * 0.13 + 0.05, 0.30, 0.39, 'cadre', 0.03 if proche else 0))
    L.append(boule('casque', (-0.05, 0, 1.60), 0.145, 'tole', (1.08, 0.92, 1.0), 16 if proche else 8, 12 if proche else 6)); L.append(boule('visiere', (0.005, 0, 1.592), 0.125, 'vitre', (0.98, 0.90, 0.62), 14 if proche else 8, 8 if proche else 5)); L.append(tuyau('cou', [(-0.10, 0, 1.42), (-0.07, 0, 1.52)], 0.055, 'peau', 8))
    return joindre(nom, L)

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
def deux_versions(nom, f, roues, L, W, H, cible):
    a = finir(f(nom, True)); log(nom, len(a.data.polygons), 'triangles')
    b = f(nom + '_loin', False); b = joindre(nom + '_loin', poser_roues(b, roues)) if roues else b
    b = finir(b, rayons=16, reduire=cible); log(nom + '_loin', len(b.data.polygons), 'triangles')
    FICHES[nom] = dict(longueur=L, largeur=W, hauteur=H, roues=[[x, y, r] for x, y, r in roues], tris=[len(a.data.polygons), len(b.data.polygons)])
    return [a, b]

def main():
    atelier.scene_vide(); O = []
    essieux = lambda emp, w, r: [(x, sg * w, r) for x in emp for sg in (1, -1)]
    cit = dict(L=3.95, W=1.76, H=1.52, emp=(1.26, -1.24), rr=0.32, capot=1.06, pare=0.42, toit=-1.38, lunette=-1.80, zcap=0.96, zbelt=0.98, lg_toit=0.70, portes=((0.72, -0.42), (-0.42, -1.12)))
    ber = dict(L=4.72, W=1.86, H=1.44, emp=(1.44, -1.42), rr=0.34, capot=1.02, pare=0.30, toit=-1.02, lunette=-1.78, zcap=0.90, zbelt=0.94, coffre=True, lg_toit=0.68, portes=((0.78, -0.36), (-0.36, -1.22)))
    O += deux_versions('citadine', lambda n, p: voiture(n, proche=p, **cit), essieux(cit['emp'], 0.775, 0.32), 3.95, 1.76, 1.52, 620)
    O += deux_versions('berline', lambda n, p: voiture(n, proche=p, **ber), essieux(ber['emp'], 0.825, 0.34), 4.72, 1.86, 1.44, 620)
    O += deux_versions('taxi', lambda n, p: voiture(n, proche=p, taxi=True, **ber), essieux(ber['emp'], 0.825, 0.34), 4.72, 1.86, 1.58, 640)
    O += deux_versions('fourgon', fourgon, essieux((1.72, -1.62), 0.89, 0.35), 5.24, 2.0, 2.32, 560)
    O += deux_versions('bus', bus, essieux((10.8 / 2 - 2.55, -10.8 / 2 + 2.75), 1.12, 0.46), 10.8, 2.5, 3.29, 700)
    O += deux_versions('scooter', scooter, [], 1.95, 0.7, 1.75, 520)
    O += deux_versions('scooter_gare', lambda n, p: scooter(n, p, False), [], 1.95, 0.7, 1.3, 330)
    O.append(finir(roue(), sol=False)); log('roue', len(O[-1].data.polygons), 'triangles')
    os.makedirs(OUTDIR, exist_ok=True)
    if APERCU: apercu(O)
    atelier.export_glb(O, os.path.join(OUTDIR, 'vehicules.glb'), draco=True, image_format='NONE', yup=True, export_vertex_color='ACTIVE',
                       export_all_vertex_colors=False, export_materials='EXPORT', export_normals=True, export_draco_position_quantization=14, export_draco_texcoord_quantization=10,
                       export_draco_normal_quantization=10, export_draco_color_quantization=10)
    json.dump(FICHES, open(os.path.join(OUTDIR, 'vehicules.json'), 'w'), indent=1)

def apercu(O):
    """Planche de contrôle (Eevee) hors du dépôt : %TEMP%/vehicules_*.png."""
    import tempfile
    sc = bpy.context.scene; m = bpy.data.materials['vehicule']; m.use_nodes = True; N = m.node_tree.nodes; K = m.node_tree.links; P = N['Principled BSDF']
    col = N.new('ShaderNodeVertexColor'); col.layer_name = 'couleur'; u0 = N.new('ShaderNodeUVMap'); u0.uv_map = 'UVMap'; u1 = N.new('ShaderNodeUVMap'); u1.uv_map = 'UV1'
    s0 = N.new('ShaderNodeSeparateXYZ'); s1 = N.new('ShaderNodeSeparateXYZ'); K.new(u0.outputs[0], s0.inputs[0]); K.new(u1.outputs[0], s1.inputs[0])
    mx = N.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.inputs[6].default_value = (1, 1, 1, 1); mx.inputs[7].default_value = (0.10, 0.22, 0.42, 1); K.new(s1.outputs[0], mx.inputs[0])
    mu = N.new('ShaderNodeMix'); mu.data_type = 'RGBA'; mu.blend_type = 'MULTIPLY'; mu.inputs[0].default_value = 1; K.new(col.outputs[0], mu.inputs[6]); K.new(mx.outputs[2], mu.inputs[7])
    K.new(mu.outputs[2], P.inputs['Base Color']); K.new(s0.outputs[0], P.inputs['Roughness']); K.new(s0.outputs[1], P.inputs['Metallic'])
    K.new(col.outputs[0], P.inputs['Emission Color']); K.new(s1.outputs[1], P.inputs['Emission Strength'])
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (0.55, 0.62, 0.72, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 0.8
    su = bpy.data.objects.new('s', bpy.data.lights.new('s', 'SUN')); su.data.energy = 3.5; su.rotation_euler = (0.7, 0.2, 0.6); sc.collection.objects.link(su)
    bpy.ops.mesh.primitive_plane_add(size=80); sol = bpy.context.object; ms = bpy.data.materials.new('sol'); ms.use_nodes = True; ms.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.12, 0.12, 0.13, 1); sol.data.materials.append(ms)
    noms = ['citadine', 'berline', 'taxi', 'fourgon', 'bus', 'scooter']; D = {o.name: o for o in O}; extra = []
    for i, n in enumerate(noms):
        for suf, dy in (('', 0), ('_loin', 60)):
            o = D[n + suf]; o.location = (0, 0, 0); o['xy'] = (i, dy)
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); sc.collection.objects.link(cam); sc.camera = cam; cam.data.lens = 50
    for e in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE'):
        try: sc.render.engine = e; break
        except Exception: pass
    sc.render.resolution_x = 760; sc.render.resolution_y = 480; sc.view_settings.view_transform = 'Standard'
    for o in O: o.hide_render = True
    for n in noms:
        o = D[n]; o.hide_render = False; W = []
        for x, y, r in FICHES[n]['roues']:
            c = D['roue'].copy(); c.hide_render = False; c.location = (x, y, r); k = r / 0.32; c.scale = (k, 1 if y > 0 else -1, k); sc.collection.objects.link(c); W.append(c)
        R = FICHES[n]['longueur'] * 1.35 + 1.6
        for v, (ax, ay, az) in {'av': (0.80, 0.75, 0.36), 'ar': (-0.85, -0.70, 0.42)}.items():
            cam.location = V3((ax, ay, az)) * R + V3((0, 0, 0.5)); d = V3((0, 0, FICHES[n]['hauteur'] * 0.45)) - cam.location; cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
            sc.render.filepath = os.path.join(tempfile.gettempdir(), f'vehicules_{n}_{v}.png'); bpy.ops.render.render(write_still=True)
        o.hide_render = True
        for c in W: bpy.data.objects.remove(c)

main()
