# ============================================================================
#  COLONIE (Ashar IV) — outils communs des kits Blender de la colonie (habitats, dômes, voûtes, serres, etc.)
#
#  import colonie_commun as C ; C.init()            : scène vide, Cycles, dossiers de sortie (argv : -- <projet> [rendus])
#  · Piece(nom)          : primitives (boite, cyl, tube, sphere, anneau, prisme) regroupées par (matériau, biseau) ;
#                          finir() → (proche, loin) : la version proche est biseautée (3 segments), densifiée pour la
#                          cuisson, aux normales pondérées par l'aire ; la version lointaine (nœud « <nom>__loin ») n'a
#                          ni biseau ni détail de moins de SEUIL_LOIN m, et moitié moins de segments
#  · cuire(nom, ctx, z_sol) : COLOR_0 des deux versions : R occlusion, G poussière de régolithe, B usure
#  · peinture()          : texture procédurale de peinture des coques (modeles/colonie/materiaux/peinture_*.webp)
#  · exporter(noms, chemin), controle(poses, vues, dossier) : .glb Draco sans images ; rendu Cycles de contrôle
#  Matériaux : hab_* (peinture, surface/kit-colonie.js), ville_* (kit de la ville), col_* (surface/materiaux.js : M[…]).
#  Repère Blender : X, Y au sol, Z vers le haut, mètres ; export glTF Y-up : (x, y, z) → (x, z, −y).
#  COLONIE_Q (0,25 essais → 1 final) : nombre de rayons de la cuisson.
# ============================================================================
import bpy, bmesh, math, os, sys, time
import numpy as np
from mathutils import Vector, Matrix, noise
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import atelier as A
from atelier import log
import ville_commun as VC

V3 = Vector
UP = V3((0, 0, 1))
Q = float(os.environ.get('COLONIE_Q', 0.5))
SEUIL_LOIN = 0.35            # m : les détails plus petits disparaissent de la version lointaine
ROOT = RENDUS = OUT_MAT = None
PIECES = {}                  # nom → (proche, loin)

PEINT, SOMBRE, ROUILLE = 'hab_peinture', 'hab_sombre', 'ville_metal_rouille'
SACS, GRILLE, GARDE, BANDES = 'ville_bache', 'ville_caillebotis', 'ville_garde_corps', 'ville_bandes'
PLAST, CAOUT, HUBLOT, LAMPE, ROUGE = 'ville_plastique', 'ville_caoutchouc', 'col_hublot', 'col_lampe', 'col_rouge'
VC.APERCU.update({'peint': 0xd8d2c6, 'sombre': 0x3a3d40, 'rouille': 0x6a3a1e, 'caillebotis': 0x55585c, 'garde': 0x8a8a80,
                  'plastique': 0xc9c6bc, 'caoutchouc': 0x1c1c1e, 'hublot': 0x10161c, 'lampe': 0xffd9a0})
TEINTES_APERCU = {PEINT: 0xd9d3c6, SOMBRE: 0x3a3d40, ROUILLE: 0x6a3a1e, SACS: 0xa9805e, GRILLE: 0x4c4f52, GARDE: 0x6a6a64,
                  BANDES: 0xc9951a, PLAST: 0xc9c6bc, CAOUT: 0x1c1c1e, HUBLOT: 0x0d1216, LAMPE: 0xffe0b0, ROUGE: 0xff2010}

def init():
    global ROOT, RENDUS, OUT_MAT
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    ROOT = argv[0] if argv else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    RENDUS = argv[1] if len(argv) > 1 else None
    OUT_MAT = os.path.join(ROOT, 'modeles', 'colonie', 'materiaux')
    return A.scene_vide()

def sortie(nom): return os.path.join(ROOT, 'modeles', 'colonie', nom)

# ---------------------------------------------------------------- pièce : primitives regroupées par (matériau, biseau)
def rot_vers(d):
    """Matrice 4×4 qui amène +Z sur la direction d."""
    return V3((0, 0, 1)).rotation_difference(V3(d).normalized()).to_matrix().to_4x4()

class Piece:
    """Les primitives sont notées puis construites deux fois : version proche et version lointaine."""
    def __init__(s, nom):
        s.nom = nom; s.ops = []; s.groupes = {}; s.loin = False
    # ---- primitives (notées)
    def boite(s, c, d, m, bev=0.02, R=None, lisse=True): s.ops.append(('_boite', (c, d, m, bev, R, lisse), max(d)))
    def cyl(s, a, b, r, m, n=16, bev=0.01, r2=None, caps=True):
        s.ops.append(('_cyl', (a, b, r, m, n, bev, r2, caps), max((V3(b) - V3(a)).length, 2 * max(r, r2 or 0))))
    def tube(s, pts, r, m, n=8, bev=0.0):
        for a, b in zip(pts[:-1], pts[1:]): s.cyl(a, b, r, m, n, bev)
        for p in pts[1:-1]: s.sphere(p, (r, r, r), m, 8, 4)
    def sphere(s, c, rr, m, u=12, v=6, R=None, forme=None, bev=0.0): s.ops.append(('_sphere', (c, rr, m, u, v, R, forme, bev), 2 * max(rr)))
    def anneau(s, c, axe, r0, r1, ep, m, n=20, bev=0.008): s.ops.append(('_anneau', (c, axe, r0, r1, ep, m, n, bev), 2 * r1))
    def prisme(s, prof, x0, x1, m, bev=0.02, inner=None): s.ops.append(('_prisme', (prof, x0, x1, m, bev, inner), 99))
    # ---- construction
    def bm(s, m, bev, lisse=True):
        if s.loin: bev = 0.0
        k = (m, round(bev, 4), lisse)
        if k not in s.groupes: s.groupes[k] = bmesh.new()
        return s.groupes[k]
    def seg(s, n, mini=6): return max(mini, n // 2) if s.loin else n
    def _boite(s, c, d, m, bev, R, lisse):
        M = Matrix.Translation(V3(c)) @ (R or Matrix()) @ Matrix.Diagonal((d[0], d[1], d[2], 1))
        bmesh.ops.create_cube(s.bm(m, bev, lisse), size=1.0, matrix=M)
    def _cyl(s, a, b, r, m, n, bev, r2, caps):
        a, b = V3(a), V3(b); d = b - a; L = d.length
        M = Matrix.Translation((a + b) / 2) @ rot_vers(d)
        bmesh.ops.create_cone(s.bm(m, bev), cap_ends=caps, cap_tris=False, segments=s.seg(n), radius1=r, radius2=r if r2 is None else r2, depth=L, matrix=M)
    def _sphere(s, c, rr, m, u, v, R, forme, bev):
        bm = s.bm(m, bev); vs0 = set(bm.verts)
        bmesh.ops.create_uvsphere(bm, u_segments=s.seg(u, 4), v_segments=s.seg(v, 2), radius=1.0)
        new = [x for x in bm.verts if x not in vs0]
        M = Matrix.Translation(V3(c)) @ (R or Matrix())
        for x in new:
            p = x.co.copy()
            if forme: p = forme(p)
            x.co = M @ V3((p.x * rr[0], p.y * rr[1], p.z * rr[2]))
    def _anneau(s, c, axe, r0, r1, ep, m, n, bev):
        bm = s.bm(m, bev); axe = V3(axe).normalized(); R = rot_vers(axe); c = V3(c); n = s.seg(n)
        ring = lambda r, z: [bm.verts.new(c + R @ V3((math.cos(2 * math.pi * i / n) * r, math.sin(2 * math.pi * i / n) * r, z))) for i in range(n)]
        o0, o1, i0, i1 = ring(r1, 0), ring(r1, ep), ring(r0, 0), ring(r0, ep)
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((o0[i], o0[j], o1[j], o1[i])); bm.faces.new((i0[j], i0[i], i1[i], i1[j]))
            bm.faces.new((o1[i], o1[j], i1[j], i1[i])); bm.faces.new((o0[j], o0[i], i0[i], i0[j]))
    def _prisme(s, prof, x0, x1, m, bev, inner):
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
    def _construire(s, loin):
        s.loin = loin; s.groupes = {}
        for f, args, taille in s.ops:
            if loin and taille < SEUIL_LOIN: continue
            getattr(s, f)(*args)
        nom = s.nom + ('__loin' if loin else '')
        objs = []
        for i, ((m, bev, lisse), bm) in enumerate(s.groupes.items()):
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
            if not loin: densifier(bm)
            me = bpy.data.meshes.new(f'{nom}_{i}'); bm.to_mesh(me); bm.free()
            me.materials.append(VC.mat(m))
            o = bpy.data.objects.new(me.name, me); bpy.context.scene.collection.objects.link(o)
            if bev > 0:
                b = o.modifiers.new('biseau', 'BEVEL'); b.width = bev; b.segments = 3; b.limit_method = 'ANGLE'
                b.angle_limit = math.radians(32); b.use_clamp_overlap = True
            objs.append(o)
        s.groupes = {}
        # lisse, arêtes vives au-delà de 35° (biseaux à 3 segments de 30° : arrondis), puis normales pondérées par
        # l'aire : les grandes faces restent planes, les biseaux et les cylindres restent lisses
        o = A.merge(nom, objs, sharp=35, weld=0)
        w = o.modifiers.new('normales', 'WEIGHTED_NORMAL'); w.mode = 'FACE_AREA'; w.weight = 50; w.keep_sharp = True
        with bpy.context.temp_override(object=o, active_object=o, selected_objects=[o], selected_editable_objects=[o]):
            bpy.ops.object.modifier_apply(modifier=w.name)
        uv_metres(o)
        return o
    def finir(s):
        proche, loin = s._construire(False), s._construire(True)
        log(f'{s.nom} : {A.tri_count(proche)} triangles (loin : {A.tri_count(loin)})')
        PIECES[s.nom] = (proche, loin)
        return proche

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


def cuire_piece(nom, ctx=(), z_sol=None, **k):
    """Cuit la version proche (contexte : versions proches de ctx) et la lointaine (contexte : versions lointaines)."""
    p, l = PIECES[nom]
    cuire(p, [PIECES[c][0] if isinstance(c, str) else c for c in ctx], z_sol, **k)
    cuire(l, [PIECES[c][1] if isinstance(c, str) else c for c in ctx], z_sol, **k)

def exporter_kit(noms, chemin):
    objs = [o for n in noms for o in PIECES[n]]
    exporter(objs, chemin)
    log('triangles :', {n: (A.tri_count(PIECES[n][0]), A.tri_count(PIECES[n][1])) for n in noms})

# ---------------------------------------------------------------- rendu de contrôle (Cycles)
def controle(P, poses, vues, dossier, teintes=None):
    """Rendu Cycles des pièces posées (poses = [(nom, Matrix)]) depuis chaque vue (nom, position, cible) : couleur
    d'aperçu × occlusion cuite, poussière cuite en vert de COLOR_0. P : nom → objet."""
    sc = bpy.context.scene
    tint = {**TEINTES_APERCU, **(teintes or {})}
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
    for nom, M in poses: poser(P[nom], M)
    g = sol(0, 'sol_rendu'); gm = bpy.data.materials.new('sol')
    try: gm.use_nodes = True
    except Exception: pass
    gm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = A.lin(0xa06a48); g.data.materials.append(gm)
    for o in P.values(): o.hide_render = True
    for c in copies: c.hide_render = False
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
    for nom, pos, cible in vues:
        cam.location = pos; d = V3(cible) - V3(pos); cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = os.path.join(dossier, f'controle_{nom}.png'); bpy.ops.render.render(write_still=True)
        log('rendu de contrôle :', sc.render.filepath)

