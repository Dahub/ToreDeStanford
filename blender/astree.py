# ============================================================================
#  ASTRÉE — remorqueur interplanétaire à fusion (CTA-1147, ≈ 1 000 m) : modèle Blender généré par script
#
#  blender -b --factory-startup -P blender/astree.py -- <dossier du projet> [<dossier des rendus de contrôle>]
#      ASTREE_LM=1024 : essai rapide (carte de lumière 1024 au lieu de 4096, échantillons réduits)
#
#  Repère : celui de vaisseau/ship.js, en mètres : axe long +Z (proue en +Z, tuyère en −Z), origine ≈ centre de masse.
#  Export sans conversion d'axe (export_yup=False) : les coordonnées glTF sont celles du vaisseau.
#  Toutes les cotes reprennent celles de ship.js (feux, panache, colonne de plasma et centrage restent côté JS).
#
#  Sortie : modeles/astree.glb (géométrie compressée Draco) + modeles/astree-lumiere.webp
#    · « structure »            : coques fixes (une carte de lumière cuite sur TEXCOORD_1)
#    · « carrousel »            : anneau d'habitat (tourne côté JS), même carte de lumière
#    · « details_structure »    : treillis, tubes, conteneurs, greebles : couleur × occlusion cuites dans les sommets (COLOR_0)
#    · « details_carrousel »    : idem pour le carrousel
#  Matériaux : un emplacement par matériau de ship.js (paint, hab, dark, livery, foil, rad, nozzle, hot, cargo, gPaint,
#  gMetal) ; la page remplace chacun par le matériau procédural de ship.js (textures tuilées à 32 px/m, livrée, hublots)
#  et y ajoute la carte de lumière (R = occlusion, G = crasse des recoins, B = usure des arêtes).
#  TEXCOORD_0 suit les conventions d'UV de ship.js (mètres / 64, rectangles de l'atlas de livrée).
# ============================================================================
import bpy, bmesh, math, os, sys, time, random
from mathutils import Vector, Matrix, Quaternion
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))   # blender -P ne met pas le dossier du script dans sys.path
import atelier
from atelier import log, lin

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ROOT = argv[0] if argv else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PREV = argv[1] if len(argv) > 1 else None
LM = int(os.environ.get('ASTREE_LM', 4096))
Q = 0.25 if LM < 2048 else 1.0
OUT = os.path.join(ROOT, 'modeles', 'astree.glb')
OUT_LM = os.path.join(ROOT, 'modeles', 'astree-lumiere.webp')
TMP = os.path.join(ROOT, 'blender', '_cuisson'); os.makedirs(TMP, exist_ok=True)

scene, DEVICE = atelier.scene_vide()
TAU, PI = math.tau, math.pi
S = 64.0                     # mètres par unité d'UV (matériaux tuilés de ship.js)
rnd = random.Random(1147)
V3 = Vector

# ---------------------------------------------------------------- matrices (même composition que THREE : R = Rx·Ry·Rz)
def mtx(p=(0, 0, 0), r=(0, 0, 0), s=(1, 1, 1)):
    if isinstance(s, (int, float)): s = (s, s, s)
    R = Matrix.Rotation(r[0], 4, 'X') @ Matrix.Rotation(r[1], 4, 'Y') @ Matrix.Rotation(r[2], 4, 'Z')
    return Matrix.Translation(p) @ R @ Matrix.Diagonal((s[0], s[1], s[2], 1))
def look(p, d, s=(1, 1, 1)):  # repère dont l'axe Z local suit d
    q = V3((0, 0, 1)).rotation_difference(V3(d).normalized())
    return Matrix.Translation(p) @ q.to_matrix().to_4x4() @ Matrix.Diagonal((s[0], s[1], s[2], 1))
ID = Matrix.Identity(4)

# ---------------------------------------------------------------- constructeur de maillage (sommets, faces, UV, couleurs)
class Builder:
    def __init__(s, name, details=False, lightmap=False):
        s.name, s.details, s.lightmap = name, details, lightmap
        s.V, s.F, s.FM, s.FU, s.FC, s.FS, s.F1 = [], [], [], [], [], [], []
    def vert(s, p):
        s.V.append((p[0], p[1], p[2])); return len(s.V) - 1
    def face(s, idx, mat, uvs, col=None, smooth=True, uv1=None):
        if len(set(idx)) < len(idx): return
        s.F.append(tuple(idx)); s.FM.append(mat); s.FU.append(uvs); s.FC.append(col); s.FS.append(smooth); s.F1.append(uv1)
    def build(s):
        me = bpy.data.meshes.new(s.name)
        me.from_pydata(s.V, [], s.F)
        assert len(me.polygons) == len(s.F), 'faces perdues'
        mats = sorted(set(s.FM)); mi = {m: i for i, m in enumerate(mats)}
        for m in mats: me.materials.append(MATS[m])
        me.polygons.foreach_set('material_index', [mi[m] for m in s.FM])
        me.polygons.foreach_set('use_smooth', s.FS)
        # UV au sens de ship.js (THREE) : v de Blender = 1 − v (l'export glTF retourne v)
        flat = np.array([c for uvs in s.FU for uv in uvs for c in (uv[0], 1.0 - uv[1])], np.float32)
        uv = me.uv_layers.new(name='UVMap'); uv.data.foreach_set('uv', flat)
        if s.lightmap:  # dépliage de la carte de lumière, en mètres (rangé ensuite par pack_islands)
            assert all(u is not None for u in s.F1), 'face de coque sans dépliage'
            flat1 = np.array([c for uvs in s.F1 for uv in uvs for c in uv], np.float32)
            uv1 = me.uv_layers.new(name='lumiere'); uv1.data.foreach_set('uv', flat1)
        if s.details:
            cols = np.array([c for f, col in zip(s.F, s.FC) for _ in f for c in (col or (0.6, 0.6, 0.6)) + (1.0,)], np.float32)
            at = me.color_attributes.new('couleur', 'FLOAT_COLOR', 'CORNER'); at.data.foreach_set('color', cols)
        me.update()
        try: me.set_sharp_from_angle(angle=math.radians(40))
        except Exception as e: log('set_sharp_from_angle :', e)
        o = bpy.data.objects.new(s.name, me); scene.collection.objects.link(o)
        log(f'{s.name} : {len(s.F)} faces, {atelier.tri_count(o)} triangles')
        return o

HS, HR = Builder('structure', lightmap=True), Builder('carrousel', lightmap=True)
HP = Builder('radiateurs')        # panneaux des radiateurs : grandes plaques planes, sans carte de lumière
DS, DR = Builder('details_structure', True), Builder('details_carrousel', True)

# ---------------------------------------------------------------- matériaux (aperçu Blender ; remplacés côté page par ceux de ship.js)
def pmat(name, color, rough=0.6, metal=0.0, emit=None):
    m = bpy.data.materials.new(name); m.use_nodes = True
    bs = m.node_tree.nodes['Principled BSDF']
    bs.inputs['Base Color'].default_value = lin(color) if isinstance(color, int) else color
    bs.inputs['Roughness'].default_value = rough; bs.inputs['Metallic'].default_value = metal
    if emit:
        bs.inputs['Emission Color'].default_value = emit; bs.inputs['Emission Strength'].default_value = 6.0
    return m
MATS = {
    'paint': pmat('paint', 0xc9c8c2, 0.55, 0.1), 'hab': pmat('hab', 0xcfcdc6, 0.55, 0.1), 'dark': pmat('dark', 0x3b3d42, 0.6, 0.5),
    'livery': pmat('livery', 0xd6d3cb, 0.5, 0.1), 'foil': pmat('foil', 0xd09a3c, 0.35, 0.9), 'rad': pmat('rad', 0x55524f, 0.6, 0.35),
    'nozzle': pmat('nozzle', 0x9a948c, 0.7, 0.8), 'hot': pmat('hot', (0, 0, 0, 1), 1.0, 0.0, emit=(0.55, 0.72, 1.0, 1)),
    'cargo': pmat('cargo', 0xffffff, 0.75, 0.25), 'gPaint': pmat('gPaint', 0xffffff, 0.7, 0.25), 'gMetal': pmat('gMetal', 0xffffff, 0.75, 0.7),
}
GREY = [(0.72, 0.72, 0.7), (0.6, 0.6, 0.6), (0.78, 0.77, 0.74), (0.46, 0.47, 0.49), (0.66, 0.64, 0.6), (0.7, 0.5, 0.26)]
METALC = [(0.35, 0.35, 0.36), (0.22, 0.22, 0.23), (0.5, 0.5, 0.5), (0.8, 0.58, 0.28), (0.28, 0.27, 0.25)]
STRUT = (0.34, 0.34, 0.35)
def pick(a): return a[int(rnd.random() * len(a))]

# ---------------------------------------------------------------- atlas de livrée de ship.js (2048 px)
LV = {'cmd': (0, 0, 2048, 488), 'hab': lambda i: (0, 496 + i * 220, 2048, 212), 'sec': lambda i: (i * 256, 1376, 256, 128),
      'tank': lambda i: ((i % 2) * 1024, 1512 + (i // 2) * 108, 1024, 104), 'haz': (0, 1836, 2048, 104),
      'stripes': (0, 1948, 1024, 100), 'plain': (1024, 1948, 1024, 100)}
def lv_uv(R, u, v):  # (u, v) ∈ [0,1]² dans le rectangle R → UV de l'atlas (convention THREE de ship.js)
    return ((R[0] + u * R[2]) / 2048, 1 - (R[1] + (1 - v) * R[3]) / 2048)

# ---------------------------------------------------------------- primitives
def dedupe(prof):
    out = []
    for p in prof:
        if not out or abs(p[0] - out[-1][0]) > 1e-6 or abs(p[1] - out[-1][1]) > 1e-6: out.append(p)
    return out

def chamfer(prof, c=0.25, ang=35):
    """Adoucit les angles vifs d'un profil (r, z) : chaque coin devient deux points à c mètres → un chanfrein qui accroche la lumière."""
    p = dedupe(prof); out = [p[0]]
    for i in range(1, len(p) - 1):
        a, b, d = V3((*p[i - 1], 0)), V3((*p[i], 0)), V3((*p[i + 1], 0))
        u, w = (a - b), (d - b)
        if u.length < 1e-6 or w.length < 1e-6: out.append(p[i]); continue
        turn = 180 - math.degrees(u.angle(w))
        if turn < ang: out.append(p[i]); continue
        k = min(c, u.length * 0.4, w.length * 0.4)
        q1, q2 = b + u.normalized() * k, b + w.normalized() * k
        out += [(q1.x, q1.y), (q2.x, q2.y)]
    out.append(p[-1]); return out

def rev(b, prof, seg=64, mat='paint', cx=0.0, cy=0.0, phi0=0.0, philen=TAU, M=None, region=None, swap=False, flipU=False,
        flipV=False, uvmode='tile', col=None, smooth=True):
    """Révolution autour de l'axe Z (centre cx, cy), comme rev() de ship.js : profil [(r, z)…], φ de LatheGeometry
    (angle du vaisseau a = φ − π/2), UV : 'tile' (mètres / S), 'native' (0..1) ou rectangle de livrée."""
    pts = [(max(r, 1e-3), z) for r, z in dedupe(prof)]; n = len(pts)
    L = [0.0]
    for j in range(1, n): L.append(L[-1] + math.hypot(pts[j][0] - pts[j - 1][0], pts[j][1] - pts[j - 1][1]))
    Lt = L[-1] or 1.0; Rm = max(p[0] for p in pts)
    ou, ov = rnd.random() * 8, rnd.random() * 8
    idx, uvs, u1 = [], [], []
    for i in range(seg + 1):
        phi = phi0 + i / seg * philen; a = phi - PI / 2; ca, sa = math.cos(a), math.sin(a)
        ci, cu, c1 = [], [], []
        for j, (r, z) in enumerate(pts):
            c1.append(((i / seg - 0.5) * philen * r, L[j]))
            p = V3((cx + r * ca, cy + r * sa, z))
            if M is not None: p = M @ p
            ci.append(b.vert(p))
            if region:
                u, v = i / seg, L[j] / Lt
                if flipU: u = 1 - u
                if flipV: v = 1 - v
                if not swap: cu.append(lv_uv(region, u, v))   # cx = R0 + u·R2, cy = R1 + (1 − v)·R3
                else: cu.append(((region[0] + v * region[2]) / 2048, 1 - (region[1] + (1 - u) * region[3]) / 2048))
            elif uvmode == 'native': cu.append((i / seg, L[j] / Lt))
            else: cu.append((ou + (i / seg) * philen * Rm / S, ov + L[j] / S))
        idx.append(ci); uvs.append(cu); u1.append(c1)
    for i in range(seg):
        for j in range(n - 1):
            b.face((idx[i][j], idx[i + 1][j], idx[i + 1][j + 1], idx[i][j + 1]), mat,
                   (uvs[i][j], uvs[i + 1][j], uvs[i + 1][j + 1], uvs[i][j + 1]), col, smooth,
                   (u1[i][j], u1[i + 1][j], u1[i + 1][j + 1], u1[i][j + 1]))

def torus(b, R, r, rs, ts, mat='paint', M=ID, rotz=0.0, col=None, uvmode='tile'):
    idx, uvs, u1 = [], [], []
    ou, ov = rnd.random() * 4, rnd.random() * 4
    for i in range(ts + 1):
        u = rotz + i / ts * TAU; cu_, su_ = math.cos(u), math.sin(u); ci, cuv, c1 = [], [], []
        for j in range(rs + 1):
            v = j / rs * TAU; rr = R + r * math.cos(v)
            ci.append(b.vert(M @ V3((rr * cu_, rr * su_, r * math.sin(v)))))
            cuv.append((i / ts, j / rs) if uvmode == 'unit' else (ou + i / ts * TAU * R / S, ov + j / rs * TAU * r / S))
            c1.append((i / ts * TAU * R, j / rs * TAU * r))
        idx.append(ci); uvs.append(cuv); u1.append(c1)
    for i in range(ts):
        for j in range(rs):
            b.face((idx[i][j], idx[i + 1][j], idx[i + 1][j + 1], idx[i][j + 1]), mat,
                   (uvs[i][j], uvs[i + 1][j], uvs[i + 1][j + 1], uvs[i][j + 1]), col, True,
                   (u1[i][j], u1[i + 1][j], u1[i + 1][j + 1], u1[i][j + 1]))

def sphere(b, r, ws, hs, center, mat='paint', col=None):
    c = V3(center); idx, uvs, u1 = [], [], []
    ou, ov = rnd.random() * 4, rnd.random() * 4
    for i in range(ws + 1):
        ph = i / ws * TAU; ci, cuv, c1 = [], [], []
        for j in range(hs + 1):
            th = j / hs * PI
            ci.append(b.vert(c + V3((r * math.sin(th) * math.cos(ph), r * math.sin(th) * math.sin(ph), -r * math.cos(th)))))
            cuv.append((ou + i / ws * TAU * r / S, ov + j / hs * PI * r / S))
            c1.append(((i / ws - 0.5) * TAU * r * math.sin(th), th * r))
        idx.append(ci); uvs.append(cuv); u1.append(c1)
    for i in range(ws):
        for j in range(hs):
            b.face((idx[i][j], idx[i + 1][j], idx[i + 1][j + 1], idx[i][j + 1]), mat,
                   (uvs[i][j], uvs[i + 1][j], uvs[i + 1][j + 1], uvs[i][j + 1]), col, True,
                   (u1[i][j], u1[i + 1][j], u1[i + 1][j + 1], u1[i][j + 1]))

def tube(b, A, B, r, mat='gMetal', n=8, col=None, cap=False, seglen=0.0, r2=None, uvmode='unit', smooth=True):
    """Cylindre (ou tronc de cône) de A à B, découpé tous les « seglen » mètres (occlusion par sommet plus fine)."""
    A, B = V3(A), V3(B); d = B - A; Lg = d.length
    if Lg < 1e-4: return
    Mt = look(A, d)
    k = max(1, int(Lg / seglen)) if seglen else 1
    r2 = r if r2 is None else r2
    idx, uvs = [], []
    ou = rnd.random() * 4
    for s in range(k + 1):
        t = s / k; rr = r + (r2 - r) * t; ci, cuv = [], []
        for i in range(n + 1):
            a = i / n * TAU
            ci.append(b.vert(Mt @ V3((rr * math.cos(a), rr * math.sin(a), t * Lg))))
            cuv.append((i / n, t) if uvmode == 'unit' else (ou + i / n * TAU * r / S, t * Lg / S))
        idx.append(ci); uvs.append(cuv)
    for s in range(k):
        for i in range(n):
            b.face((idx[s][i], idx[s][i + 1], idx[s + 1][i + 1], idx[s + 1][i]), mat,
                   (uvs[s][i], uvs[s][i + 1], uvs[s + 1][i + 1], uvs[s + 1][i]), col, smooth)
    if cap:
        for s, rr, flip in ((0, r, True), (k, r2, False)):
            ring = idx[s][:n]; c = b.vert(Mt @ V3((0, 0, s / k * Lg)))
            for i in range(n):
                f = (ring[i], ring[(i + 1) % n], c) if not flip else (ring[(i + 1) % n], ring[i], c)
                a0, a1 = i / n * TAU, (i + 1) / n * TAU
                u = lambda a: (0.5 + 0.5 * math.cos(a), 0.5 + 0.5 * math.sin(a))
                b.face(f, mat, (u(a0), u(a1), (0.5, 0.5)) if not flip else (u(a1), u(a0), (0.5, 0.5)), col, False)

def strut(b, A, B, r, col=STRUT, mat='gMetal', n=10):
    tube(b, A, B, r, mat, n, col, seglen=4.0)

_cube = None
def cbox(b, size, M=ID, mat='paint', bevel=0.0, col=None, uvmode='box', region=None, regfaces=None, other=None):
    """Boîte (chanfreinée si bevel > 0) de dimensions size, placée par M.
    uvmode : 'box' (projection en mètres / S), 'unit' (0..1 par face, comme BoxGeometry), 'region' (atlas de livrée)."""
    sx, sy, sz = size
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)
    bv = min(bevel, 0.3 * min(sx, sy, sz))
    if bv > 0.005:
        bmesh.ops.bevel(bm, geom=bm.edges[:] + bm.verts[:], offset=bv, offset_type='OFFSET', segments=1, profile=0.5,
                        affect='EDGES', clamp_overlap=True)
    ou, ov = rnd.random() * 4, rnd.random() * 4
    vmap = {v: b.vert(M @ v.co) for v in bm.verts}
    half = (sx / 2, sy / 2, sz / 2)
    for f in bm.faces:
        nrm = f.normal; ax = max(range(3), key=lambda i: abs(nrm[i]))
        o1, o2 = [(1, 2), (0, 2), (0, 1)][ax]
        uvs = []
        for v in f.verts:
            lc = v.co
            if uvmode in ('unit', 'region'):
                u, w = (lc[o1] + half[o1]) / (2 * half[o1]), (lc[o2] + half[o2]) / (2 * half[o2])
                if uvmode == 'region':  # faces regfaces (axes de la normale locale : 0 = x, 1 = y, 2 = z) → region, les autres → other
                    uvs.append(lv_uv(region if (regfaces is None or ax in regfaces) else other, u, w))
                else: uvs.append((u, w))
            else:
                wc = M @ lc
                uvs.append((ou + wc[o1] / S, ov + wc[o2] / S))
        b.face([vmap[v] for v in f.verts], mat, uvs, col, False, [(v.co[o1], v.co[o2]) for v in f.verts])
    bm.free()

def hexbolts(b, center, axis, radius, z_off, n, size=0.14, h=0.12, col=(0.3, 0.3, 0.31), mat='gMetal', a0=0.0):
    """Couronne de boulons sur une bride : n boulons à « radius » de l'axe (axe Z local au repère center/axis)."""
    Mb = look(V3(center), V3(axis))
    for i in range(n):
        a = a0 + i / n * TAU
        p = Mb @ V3((radius * math.cos(a), radius * math.sin(a), z_off))
        d = (Mb.to_3x3() @ V3((0, 0, 1))).normalized()
        tube(b, p, p + d * h, size, mat, 6, col, cap=True)

def radial_bolts(b, cx, cy, R, z, n, size=0.14, h=0.12, col=(0.3, 0.3, 0.31), a0=0.0):
    """Boulons sur une surface cylindrique d'axe Z (tête vers l'extérieur)."""
    for i in range(n):
        a = a0 + i / n * TAU; d = V3((math.cos(a), math.sin(a), 0)); p = V3((cx, cy, z)) + d * R
        tube(b, p, p + d * h, size, 'gMetal', 6, col, cap=True)

def surf_box(b, cx, cy, R, a, z, w, h, d, mat, col, bevel=0.06, uvmode='unit'):
    """Boîte posée sur un cylindre d'axe Z : Y local = normale, Z = axe (comme surfBoxM de ship.js)."""
    M = Matrix.Translation((cx + (R + h / 2) * math.cos(a), cy + (R + h / 2) * math.sin(a), z)) @ Matrix.Rotation(a - PI / 2, 4, 'Z')
    cbox(b, (w, h, d), M, mat, bevel, col, uvmode)
    return M

def greeble_ring(b, cx, cy, R, z0, z1, n, metal=0.45, w=4, h=1.8, d=6, pipes=0.12, rails=0.2, skip=None, a0=0.0, alen=TAU):
    """Greebles de ship.js, plus fouillés : boîtes chanfreinées, parfois coiffées (vanne, bloc, capot), conduites, mains courantes."""
    for _ in range(n):
        a = a0 + rnd.random() * alen; z = z0 + rnd.random() * (z1 - z0)
        if skip and skip(a, z): continue
        met = rnd.random() < metal
        ww, hh, dd = 0.8 + rnd.random() * w, 0.4 + rnd.random() * h, 0.8 + rnd.random() * d
        col = pick(METALC if met else GREY)
        M = surf_box(b, cx, cy, R, a, z, ww, hh, dd, 'gMetal' if met else 'gPaint', col, bevel=min(0.12, hh * 0.2))
        k = rnd.random()
        if k < 0.22:   # vanne ou capteur sur le dessus
            top = M @ V3((0, hh / 2, 0)); nrm = V3((math.cos(a), math.sin(a), 0))
            rr = min(ww, dd) * (0.18 + rnd.random() * 0.15)
            tube(b, top, top + nrm * (0.3 + rnd.random() * 0.8), rr, 'gMetal', 10, pick(METALC), cap=True)
        elif k < 0.4:  # bloc plus petit empilé
            M2 = M @ Matrix.Translation((0, hh / 2 + 0.2, 0))
            cbox(b, (ww * 0.55, 0.4, dd * 0.6), M2, 'gPaint', 0.05, pick(GREY), 'unit')
        elif k < 0.5:  # ailettes
            for f in range(4):
                M3 = M @ Matrix.Translation((-ww / 2 + (f + 0.5) * ww / 4, hh / 2 + 0.18, 0))
                cbox(b, (0.08, 0.36, dd * 0.9), M3, 'gMetal', 0.0, pick(METALC), 'unit')
        if rnd.random() < pipes:  # conduite longitudinale
            pr = 0.25 + rnd.random() * 0.5; Lp = 6 + rnd.random() * 20; rr = R + pr + 0.1; bb = a + 0.03
            P = V3((cx + rr * math.cos(bb), cy + rr * math.sin(bb), z))
            tube(b, P - V3((0, 0, Lp / 2)), P + V3((0, 0, Lp / 2)), pr, 'gMetal', 10, pick(METALC), cap=True, seglen=4)
            for t in (-0.4, 0, 0.4):  # colliers
                tube(b, P + V3((0, 0, Lp * t - 0.15)), P + V3((0, 0, Lp * t + 0.15)), pr * 1.25, 'gMetal', 10, (0.25, 0.25, 0.26), cap=True)
        if rnd.random() < rails:  # main courante sur potelets
            rr = R + 0.55; bb = a + 0.06; Lr = 2 + rnd.random() * 3
            P = V3((cx + rr * math.cos(bb), cy + rr * math.sin(bb), z)); n_ = V3((math.cos(bb), math.sin(bb), 0))
            tube(b, P - V3((0, 0, Lr / 2)), P + V3((0, 0, Lr / 2)), 0.06, 'gPaint', 6, (0.85, 0.75, 0.2))
            for t in (-0.5, 0.5):
                q = P + V3((0, 0, Lr * t)); tube(b, q - n_ * 0.5, q, 0.04, 'gPaint', 6, (0.85, 0.75, 0.2))

def rcs_quad(b, x, y, z, a):
    """Bloc de propulseurs d'attitude : boîte + 4 cloches (comme ship.js), avec embase et tuyauterie."""
    M = mtx((x, y, z), (0, 0, a))
    cbox(b, (2.6, 2.6, 2.6), M, 'gPaint', 0.18, (0.75, 0.74, 0.7), 'unit')
    cbox(b, (3.2, 0.5, 3.2), M @ Matrix.Translation((0, -1.4, 0)), 'gMetal', 0.08, (0.3, 0.3, 0.32), 'unit')
    t = V3((-math.sin(a), math.cos(a), 0))
    for d in (t, -t, V3((0, 0, 1)), V3((0, 0, -1))):
        P = V3((x, y, z)) + d * 1.9
        Mb = look(P, d)
        prof = [(0.2, -0.6), (0.3, -0.2), (0.55, 0.6), (0.5, 0.6), (0.27, -0.2)]
        rev(b, prof, 12, 'nozzle', M=Mb @ Matrix.Rotation(0, 4, 'Z'), uvmode='native', col=(0.3, 0.3, 0.3))

# ======================================================================== 1. PROUE : bouclier anti-poussières, mâts de capteurs
log('proue')
BOW = [(26, 424), (40, 426.5), (60, 430), (78, 433.5), (90, 436), (90, 441), (86, 446), (76, 453), (62, 460), (46, 466.5), (28, 471.5), (12, 474.5), (0, 475.5)]
rev(HS, chamfer(BOW, 0.5), 256, 'paint')
rev(HS, chamfer([(88, 434.6), (91.2, 435.6), (91.2, 441.4), (88, 442.4)], 0.3), 256, 'dark')  # jonc de bord
# + nervures radiales et couronnes de renfort au dos du bouclier
def cone_z(R):  # z de la face arrière du bouclier au rayon R (profil BOW, partie arrière)
    back = BOW[:5]
    for (r0, z0), (r1, z1) in zip(back, back[1:]):
        if r0 <= R <= r1: return z0 + (z1 - z0) * (R - r0) / (r1 - r0)
    return back[-1][1]
for i in range(24):
    a = (i + 0.5) / 24 * TAU; ca, sa = math.cos(a), math.sin(a)
    for R0, R1 in ((27, 44), (44, 62), (62, 80), (80, 88.5)):
        P0, P1 = V3((R0 * ca, R0 * sa, cone_z(R0))), V3((R1 * ca, R1 * sa, cone_z(R1)))
        d = (P1 - P0); nrm = d.cross(V3((-sa, ca, 0))).normalized()
        if nrm.z > 0: nrm = -nrm
        C = (P0 + P1) / 2 + nrm * 0.65
        Mr = Matrix.Translation(C) @ V3((0, 0, 1)).rotation_difference(d.normalized()).to_matrix().to_4x4()
        # axe X local de la nervure : tangentiel
        xr = (Mr.to_3x3() @ V3((1, 0, 0))); t = V3((-sa, ca, 0))
        ang = math.atan2(xr.cross(t).dot(d.normalized()), xr.dot(t))
        cbox(HS, (0.7, 1.3, d.length + 0.2), Mr @ Matrix.Rotation(ang, 4, 'Z'), 'dark', 0.12)
for R in (44, 62, 80):   # couronnes de renfort (section en U ouverte vers le bouclier)
    rev(HS, [(R - 0.6, cone_z(R - 0.6) - 0.05), (R - 0.6, cone_z(R) - 1.4)], 192, 'dark')
    rev(HS, [(R - 0.6, cone_z(R) - 1.4), (R + 0.6, cone_z(R) - 1.4)], 192, 'dark')
    rev(HS, [(R + 0.6, cone_z(R) - 1.4), (R + 0.6, cone_z(R + 0.6) - 0.05)], 192, 'dark')
# 12 bras de fixation du bouclier (avec chapes aux deux bouts)
for i in range(12):
    a = i / 12 * TAU; A_, B_ = V3((25 * math.cos(a), 25 * math.sin(a), 404)), V3((82 * math.cos(a), 82 * math.sin(a), 433.5))
    strut(DS, A_, B_, 0.9)
    for P, P2 in ((A_, B_), (B_, A_)):
        d = (P2 - P).normalized(); cbox(DS, (2.2, 2.2, 2.6), look(P + d * 1.2, d), 'gMetal', 0.15, (0.28, 0.28, 0.3), 'unit')
# 3 mâts de capteurs
for a in (PI / 2, PI * 7 / 6, PI * 11 / 6):
    bb, t = V3((22 * math.cos(a), 22 * math.sin(a), 472)), V3((16 * math.cos(a), 16 * math.sin(a), 496))
    strut(DS, bb, t, 0.55)
    cbox(DS, (2.2, 2.2, 4), mtx((t.x, t.y, t.z - 6), (0, 0, a)), 'gMetal', 0.2, (0.3, 0.3, 0.32), 'unit')
    tube(DS, t - V3((0, 0, 4)), t - V3((0, 0, 3.2)), 1.5, 'gPaint', 16, (0.75, 0.74, 0.7), cap=True)   # + tête de capteur
    tube(DS, t - V3((0, 0, 3.2)), t + V3((0, 0, 0.4)), 0.35, 'gMetal', 8, (0.25, 0.25, 0.27), cap=True)
strut(DS, (0, 0, 474), (0, 0, 506), 0.7)
cbox(DS, (3, 3, 5), mtx((0, 0, 492)), 'gMetal', 0.2, (0.25, 0.25, 0.27), 'unit')
for z in (482, 498, 503):
    tube(DS, (0, 0, z), (0, 0, z + 0.6), 1.1, 'gMetal', 12, (0.4, 0.4, 0.42), cap=True)
for _ in range(40):
    a = rnd.random() * TAU; R = 30 + rnd.random() * 50; z = 427 + (R - 26) * 0.155
    cbox(DS, (1 + rnd.random() * 3, 1 + rnd.random() * 3, 1.6 + rnd.random() * 2), mtx((R * math.cos(a), R * math.sin(a), z - 1.2), (0, 0, a)),
         'gMetal', 0.12, pick(METALC), 'unit')

# ======================================================================== 2. MODULE DE COMMANDEMENT
log('module de commandement')
rev(HS, [(24, 378), (24, 414)], 192, 'livery', region=LV['cmd'])
rev(HS, chamfer([(24, 414), (21, 416.5), (21, 421), (26, 424.2)], 0.3), 160, 'paint')
rev(HS, chamfer([(14, 366), (16, 370), (24, 375), (24, 378)], 0.3), 160, 'dark')
for z in (378.2, 413.8): radial_bolts(DS, 0, 0, 24, z, 150, 0.1, 0.1)       # + boulons des brides
torus(HS, 24.15, 0.35, 8, 192, 'dark', Matrix.Translation((0, 0, 378)))
torus(HS, 24.15, 0.35, 8, 192, 'dark', Matrix.Translation((0, 0, 414)))
greeble_ring(DS, 0, 0, 24, 379, 385, 80, pipes=0.1, rails=0.3, w=2.5, h=1.2, d=3)
# collerettes d'amarrage radiales (+ porte de sas et poignées)
for a in (0, PI, -PI / 2):
    Mc = Matrix.Translation((23.6 * math.cos(a), 23.6 * math.sin(a), 394)) @ Matrix.Rotation(a, 4, 'Z') @ Matrix.Rotation(PI / 2, 4, 'Y')
    rev(HS, chamfer([(4.6, -0.5), (4.6, 3), (6, 3), (6, 5.2), (4.8, 5.8), (3.2, 6)], 0.15), 48, 'dark', M=Mc)
    rev(HS, [(3.2, 6), (2.6, 6), (0.01, 6.05)], 32, 'paint', M=Mc)                     # + porte du sas
    for k in range(8):
        b_ = k / 8 * TAU
        cbox(DS, (0.8, 0.8, 0.9), Mc @ mtx((5.4 * math.cos(b_), 5.4 * math.sin(b_), 5.6), (0, 0, b_)), 'gMetal', 0.08, (0.6, 0.48, 0.2), 'unit')
# antenne grand gain sur mât (+Y)
Mm = mtx((0, 23, 394), (-PI / 2, 0, 0))
rev(HS, [(1.3, 0), (1.3, 24)], 24, 'dark', M=Mm)
for z in (6, 12, 18): torus(HS, 1.45, 0.18, 6, 24, 'dark', Mm @ Matrix.Translation((0, 0, z)))
cbox(HS, (5, 4, 5), mtx((0, 47, 394)), 'dark', 0.25)
dm = look(V3((0, 52, 398)), V3((0.25, 0.5, 0.83)))
DISH = [(0.01, -0.8), (6, 0.1), (10, 1.7), (14, 4.1), (16, 5.6), (16, 6.4), (12, 3.6), (7, 1.22), (0.01, 0)]
rev(HS, DISH, 96, 'paint', M=dm)
for i in range(3):
    a = i / 3 * TAU; strut(DS, dm @ V3((13 * math.cos(a), 13 * math.sin(a), 3.7)), dm @ V3((0, 0, 10)), 0.25)
cbox(HS, (1.6, 1.6, 2.4), dm @ Matrix.Translation((0, 0, 10.6)), 'dark', 0.1)
rev(DS, [(0.5, 9.2), (1.1, 8.0), (0.3, 8.0)], 16, 'gMetal', M=dm, uvmode='native', col=(0.5, 0.5, 0.5))     # + cornet
for i in range(12):   # + nervures au dos du réflecteur
    a = i / 12 * TAU
    for (r0, z0), (r1, z1) in zip(DISH[:4], DISH[1:5]):
        P0 = dm @ V3((max(r0, 1.5) * math.cos(a), max(r0, 1.5) * math.sin(a), z0 - 0.35)); P1 = dm @ V3((r1 * math.cos(a), r1 * math.sin(a), z1 - 0.35))
        if r1 > 1.5: strut(DS, P0, P1, 0.18, (0.45, 0.45, 0.46))
cbox(DS, (3.0, 3.0, 2.5), dm @ Matrix.Translation((0, 0, -1.6)), 'gMetal', 0.2, (0.3, 0.3, 0.32), 'unit')   # + moteur de pointage

# ======================================================================== 3. MOYEU FIXE + CARROUSEL D'HABITAT (rotatif)
log('moyeu et carrousel')
rev(HS, [(12, 222), (12, 366)], 128, 'dark')
for z in (244, 356):
    rev(HS, chamfer([(12, z - 4), (15.5, z - 3), (15.5, z + 3), (12, z + 4)], 0.2), 96, 'dark')
    for zz in (z - 2.6, z + 2.6): radial_bolts(DS, 0, 0, 15.5, zz, 72, 0.1, 0.1)
greeble_ring(DS, 0, 0, 12, 262, 340, 160, pipes=0.3, rails=0.1, w=2.5, h=1.4, d=5)
for k in range(6):   # + chemins de câbles le long du moyeu
    a = k / 6 * TAU + 0.2
    cbox(DS, (1.6, 0.5, 120), mtx((12.3 * math.cos(a), 12.3 * math.sin(a), 300), (0, 0, a + PI / 2)), 'gMetal', 0.05, (0.32, 0.32, 0.34), 'unit')
HAB_R, HAB_r = 72, 17
for z in (252, 348):
    rev(HR, chamfer([(15.6, z - 6), (18.5, z - 5), (18.5, z + 5), (15.6, z + 6)], 0.25), 96, 'dark')
    for zz in (z - 3.5, z + 3.5): radial_bolts(DR, 0, 0, 18.5, zz, 80, 0.1, 0.1)
torus(HR, HAB_R, 2.2, 16, 256, 'paint', Matrix.Translation((0, 0, 300)))      # anneau de tension
for k in range(32): # + colliers de l'anneau de tension
    a = k / 32 * TAU; P = V3((HAB_R * math.cos(a), HAB_R * math.sin(a), 300))
    tube(DR, P - V3((-math.sin(a), math.cos(a), 0)) * 0.6, P + V3((-math.sin(a), math.cos(a), 0)) * 0.6, 2.55, 'gMetal', 16, (0.3, 0.3, 0.32), cap=True)
for k in range(4):
    a = PI / 4 + k * PI / 2; cx, cy = HAB_R * math.cos(a), HAB_R * math.sin(a)
    sec = (a + PI / 2) - 0.35
    rev(HR, [(0, 233), (6, 234), (11, 236.5), (14.5, 240), (16.5, 243.5), (17, 247)], 96, 'hab', cx, cy)
    rev(HR, [(17, 353), (16.5, 356.5), (14.5, 360), (11, 363.5), (6, 366), (0, 367)], 96, 'hab', cx, cy)
    rev(HR, [(17, 247), (17, 353)], 90, 'hab', cx, cy, phi0=sec + 0.7, philen=TAU - 0.7)
    rev(HR, [(17, 247), (17, 353)], 12, 'livery', cx, cy, phi0=sec, philen=0.7, region=LV['hab'](k), swap=True, flipV=True)
    for z in (262, 300, 338):
        rev(HR, chamfer([(17, z - 1.2), (18.6, z - 1), (18.6, z + 1), (17, z + 1.2)], 0.15), 96, 'dark', cx, cy)
    for z in (247.2, 352.8): rev(HR, chamfer([(16.9, z - 0.6), (17.5, z - 0.5), (17.5, z + 0.5), (16.9, z + 0.6)], 0.1), 96, 'dark', cx, cy)
    # + sas aux pointes des dômes, avec boulons
    for z0, s in ((233, -1), (367, 1)):
        rev(HR, chamfer([(3.2, z0 - s * 0.5), (3.2, z0 + s * 1.6), (2.4, z0 + s * 2.2)][::s], 0.1), 32, 'dark', cx, cy)
        radial_bolts(DR, cx, cy, 3.2, z0 + s * 0.6, 16, 0.08, 0.08)
    for z in (252, 348):  # rayons pressurisés + haubans
        Ms = Matrix.Rotation(a - PI / 2, 4, 'Z') @ Matrix.Rotation(-PI / 2, 4, 'X')
        rev(HR, [(3.2, 18), (3.2, HAB_R - HAB_r + 0.5)], 24, 'paint', M=Matrix.Translation((0, 0, z)) @ Ms)
        for rr in (24, 34, 44, 52):  # + bagues des rayons
            rev(HR, chamfer([(3.2, rr - 0.5), (3.6, rr - 0.4), (3.6, rr + 0.4), (3.2, rr + 0.5)], 0.08), 24, 'dark', M=Matrix.Translation((0, 0, z)) @ Ms)
        for s in (-1, 1):
            strut(DR, (18.5 * math.cos(a + s * 0.25), 18.5 * math.sin(a + s * 0.25), z), (56 * math.cos(a + s * 0.07), 56 * math.sin(a + s * 0.07), z + s * 4), 0.45)
        # + rail d'ascenseur le long du rayon
        t = V3((-math.sin(a), math.cos(a), 0))
        for s in (-1, 1):
            P0 = V3((20 * math.cos(a), 20 * math.sin(a), z)) + t * s * 3.4; P1 = V3((54 * math.cos(a), 54 * math.sin(a), z)) + t * s * 3.4
            strut(DR, P0, P1, 0.16, (0.8, 0.7, 0.2), 'gPaint', 6)
    greeble_ring(DR, cx, cy, HAB_r, 250, 350, 90, metal=0.3, h=1.2,
                 skip=lambda bb, z, a=a: abs(math.atan2(math.sin(bb - a), math.cos(bb - a))) < 0.42)
    # + mains courantes longitudinales (EVA) entre les ceintures
    for da in (-0.5, 0.5, PI - 0.3, PI + 0.3):
        bb = a + da; rr = HAB_r + 0.5; n_ = V3((math.cos(bb), math.sin(bb), 0)); P = V3((cx, cy, 0)) + n_ * rr
        for z0, z1 in ((249, 261), (263, 299), (301, 337), (339, 351)):
            tube(DR, P + V3((0, 0, z0)), P + V3((0, 0, z1)), 0.06, 'gPaint', 6, (0.85, 0.75, 0.2))
            for z in np.arange(z0 + 1, z1, 4):
                q = P + V3((0, 0, float(z))); tube(DR, q - n_ * 0.5, q, 0.04, 'gPaint', 6, (0.85, 0.75, 0.2))

# ======================================================================== 4. POUTRE STRUCTURELLE (treillis)
log('poutre')
TZ0, TZ1, TW, NSEG = -300, 228, 9, 26; dz = (TZ1 - TZ0) / NSEG
corner = [(1, 1), (-1, 1), (-1, -1), (1, -1)]
def frame(A, d, up):  # repère : Z local le long de d, Y local vers « up »
    ez = d.normalized(); ex = up.cross(ez).normalized(); ey = ez.cross(ex)
    M = Matrix((ex, ey, ez)).transposed().to_4x4(); M.translation = A; return M
def ibeam(b, A, B, up, h=1.4, w=1.0, t=0.18, col=STRUT):
    """Poutre en I de A à B (âme dans le plan de « up »)."""
    A, B = V3(A), V3(B); d = B - A; L = d.length; M = frame(A, d, V3(up)) @ Matrix.Translation((0, 0, L / 2))
    cbox(b, (t, h, L), M, 'gMetal', 0.0, col, 'unit')
    for sy in (-1, 1): cbox(b, (w, t, L), M @ Matrix.Translation((0, sy * (h - t) / 2, 0)), 'gMetal', 0.05, col, 'unit')
# longerons : caissons carrés chanfreinés entre les nœuds (Ø 1,9 m comme les tubes de ship.js)
for sx, sy in corner:
    for i in range(NSEG):
        z = TZ0 + i * dz
        cbox(DS, (1.9, 1.9, dz - 2.0), mtx((sx * TW, sy * TW, z + dz / 2), (0, 0, PI / 4 if sx * sy > 0 else -PI / 4)), 'gMetal', 0.3, STRUT, 'unit')
for i in range(NSEG + 1):
    z = TZ0 + i * dz
    for c in range(4):   # traverses : poutres en I
        (ax, ay), (bx, by) = corner[c], corner[(c + 1) % 4]
        A_, B_ = V3((ax * TW, ay * TW, z)), V3((bx * TW, by * TW, z)); dd = (B_ - A_).normalized()
        ibeam(DS, A_ + dd * 1.3, B_ - dd * 1.3, (0, 0, 1), 1.1, 0.8, 0.14)
    if i < NSEG:
        for c in range(4):   # diagonales : tubes à chapes
            (ax, ay), (bx, by) = corner[c], corner[(c + 1) % 4]; f = (i + c) % 2
            A_, B_ = V3((ax * TW, ay * TW, z + (dz if f else 0))), V3((bx * TW, by * TW, z + (0 if f else dz)))
            dd = (B_ - A_).normalized(); A_, B_ = A_ + dd * 1.6, B_ - dd * 1.6
            strut(DS, A_, B_, 0.4)
            for P, s_ in ((A_, 1), (B_, -1)):
                cbox(DS, (1.0, 1.0, 1.4), look(P + dd * s_ * 0.5, dd), 'gMetal', 0.08, (0.28, 0.28, 0.3), 'unit')
    for sx, sy in corner:   # nœuds : manchon et goussets
        tube(DS, (sx * TW, sy * TW, z - 1.0), (sx * TW, sy * TW, z + 1.0), 1.35, 'gMetal', 12, (0.3, 0.3, 0.31), cap=True)
        cbox(DS, (0.15, 2.6, 2.6), mtx((sx * TW, sy * (TW - 1.3), z)), 'gMetal', 0.0, (0.32, 0.32, 0.33), 'unit')   # gousset dans le plan x
        cbox(DS, (2.6, 0.15, 2.6), mtx((sx * (TW - 1.3), sy * TW, z)), 'gMetal', 0.0, (0.32, 0.32, 0.33), 'unit')   # gousset dans le plan y
rev(HS, [(3.6, TZ0 - 6), (3.6, TZ1)], 32, 'paint')                             # tunnel pressurisé
for z in np.arange(TZ0, TZ1, 12.0): torus(HS, 3.7, 0.18, 6, 32, 'dark', Matrix.Translation((0, 0, float(z))))   # + cerclages du tunnel
for px, py in ((5.8, 0), (-5.8, 0), (0, 5.8), (0, -5.8)):
    rev(HS, [(1.0, -332), (1.0, 222)], 16, 'foil', px, py)                     # lignes d'ergols
    for z in np.arange(-320, 220, 16.0):                                       # + colliers de fixation
        tube(DS, (px, py, float(z)), (px, py, float(z) + 0.5), 1.2, 'gMetal', 12, (0.3, 0.3, 0.31), cap=True)
for i, z in enumerate((124, 2, -150, -228)):
    cbox(HS, (24, 24, 4.5), mtx((0, 0, z)), 'livery', 0.2, uvmode='region', region=LV['sec'](i), regfaces=(0, 1), other=LV['plain'])
    for sx, sy in corner: tube(DS, (sx * 12, sy * 12, z + 2.25), (sx * 12, sy * 12, z + 2.6), 0.45, 'gMetal', 8, (0.3, 0.3, 0.3), cap=True)
for z in np.arange(TZ0 + 10, TZ1 - 10, 40.0):   # chemins de câbles
    for sx, sy in corner:
        if rnd.random() < 0.35: continue
        cbox(DS, (0.9, 0.9, 18 + rnd.random() * 6), mtx((sx * (TW - 1.6), sy * (TW - 1.6), float(z) + 10)), 'gMetal', 0.08, pick(METALC), 'unit')

# ======================================================================== 5. SOUTE : berceau à conteneurs + hangar
log('soute')
for z in (132, 220):
    torus(HS, 40, 1.4, 6, 8, 'dark', Matrix.Translation((0, 0, z)), rotz=PI / 8)
    for k in range(8):
        a = PI / 8 + k * PI / 4; strut(DS, (12 * math.cos(a), 12 * math.sin(a), z), (39 * math.cos(a), 39 * math.sin(a), z), 0.8)
for k in range(8):
    a = PI / 8 + k * PI / 4; cbox(HS, (2.4, 2.4, 88), mtx((40 * math.cos(a), 40 * math.sin(a), 176), (0, 0, a)), 'dark', 0.2)
PODC = [lin(h)[:3] for h in (0x8a3b26, 0x2f5d6b, 0xb9b4a8, 0x6d6e70, 0xa8742c, 0x384a63, 0x7a2b2b, 0xd6d2c4, 0x5b6b4a)]
PODC = [tuple(c ** (1 / 2.2) for c in p) for p in PODC]  # couleurs d'instance de ship.js (valeurs sRGB prises telles quelles par THREE.Color)
def container(b, M, col):
    """Conteneur 7 × 8,6 × 16 m : caisse, cadre aux arêtes, pièces de coin (+)."""
    cbox(b, (7, 8.6, 16), M, 'cargo', 0.06, col, 'unit')
    dark = tuple(c * 0.55 for c in col)
    for sx in (-1, 1):
        for sy in (-1, 1):
            cbox(b, (0.45, 0.45, 16.1), M @ Matrix.Translation((sx * 3.3, sy * 4.08, 0)), 'gMetal', 0.04, dark, 'unit')
            for sz in (-1, 1): cbox(b, (0.7, 0.7, 0.7), M @ Matrix.Translation((sx * 3.3, sy * 4.08, sz * 7.8)), 'gMetal', 0.06, (0.2, 0.2, 0.21), 'unit')
for f in range(8):
    if f == 4: continue
    a = f * PI / 4; nx, ny = math.cos(a), math.sin(a); tx, ty = -ny, nx
    for rad, offs in ((32.6, (-9.3, 0, 9.3)), (25.2, (-4.6, 4.6))):
        for o in offs:
            for s in range(5):
                if rnd.random() < 0.12: continue
                z = 142 + s * 17; c = pick(PODC); k = 0.85 + rnd.random() * 0.3
                container(DS, mtx((nx * rad + tx * o, ny * rad + ty * o, z), (0, 0, a)), tuple(min(1, x * k) for x in c))
# hangar ouvert vers −X
z0, z1 = 136, 216; zc, Lh = (z0 + z1) / 2, z1 - z0
cbox(HS, (2, 42, Lh), mtx((-14.5, 0, zc)), 'paint', 0.2)
for s in (-1, 1): cbox(HS, (48, 2.4, Lh + 2), mtx((-38, s * 21.2, zc)), 'paint', 0.2)
for z in (z0, z1): cbox(HS, (48, 42, 2.4), mtx((-38, 0, z)), 'paint', 0.2)
for s in (-1, 1): cbox(HS, (44, 1, Lh - 2), mtx((-38, s * 19.6, zc)), 'dark', 0.1)
cbox(HS, (1, 38, Lh - 2), mtx((-16, 0, zc)), 'dark', 0.1)
for s in (-1, 1): cbox(HS, (1.6, 2.4, Lh + 2), mtx((-62.8, s * 21.2, zc)), 'livery', 0.1, uvmode='region', region=LV['stripes'], regfaces=(0, 1, 2), other=LV['stripes'])
for z in (z0, z1): cbox(HS, (1.6, 42, 2.4), mtx((-62.8, 0, z)), 'livery', 0.1, uvmode='region', region=LV['stripes'], regfaces=(0, 1, 2), other=LV['stripes'])
cbox(HS, (16, 3, 30), mtx((-38, -18.2, zc)), 'dark', 0.2)     # berceau
for z in np.arange(z0 + 8, z1 - 4, 10.0):                     # + couples intérieurs du hangar et passerelle
    for s in (-1, 1): cbox(DS, (44, 0.8, 0.8), mtx((-38, s * 18.7, float(z))), 'gMetal', 0.05, (0.3, 0.3, 0.32), 'unit')
    cbox(DS, (0.8, 36, 0.8), mtx((-16.9, 0, float(z))), 'gMetal', 0.05, (0.3, 0.3, 0.32), 'unit')
for s in (-1, 1): cbox(DS, (2.2, 1.0, Lh - 6), mtx((-38 + s * 10, 17.6, zc)), 'gPaint', 0.08, (0.8, 0.62, 0.18), 'unit')   # rails du pont roulant
cbox(DS, (24, 1.6, 2.2), mtx((-38, 16.6, zc + 12)), 'gPaint', 0.1, (0.85, 0.66, 0.2), 'unit')                      # pont roulant
cbox(DS, (3, 3, 3), mtx((-38, 14.6, zc + 12)), 'gMetal', 0.15, (0.3, 0.3, 0.32), 'unit')

def shuttle(Mn):
    """Navette (~30 m), comme ship.js, avec hublots de cockpit, train et antennes (+)."""
    rev(HS, [(0.01, -15), (2.4, -14.6), (3.2, -13), (3.6, -10), (3.6, 6), (3.3, 9), (2.6, 11.5), (1.6, 13.3), (0.01, 14.2)], 48, 'paint', M=Mn)
    for s in (-1, 1):
        rev(HS, [(1.4, -18.2), (0.7, -15.8), (0.5, -15)], 20, 'nozzle', s * 1.5, 0, M=Mn)
        cbox(HS, (1.6, 1.6, 11), Mn @ mtx((s * 4.1, -0.6, -5)), 'dark', 0.15)
        cbox(HS, (0.4, 5, 7), Mn @ mtx((s * 3.1, 3.2, -10), (0, 0, s * 0.45)), 'paint', 0.1)
        cbox(HS, (5.5, 0.5, 6), Mn @ mtx((s * 6, -0.6, -7)), 'dark', 0.12)
        cbox(DS, (0.25, 0.25, 2.5), Mn @ mtx((s * 0.8, 3.4, 2), (0.3, 0, 0)), 'gMetal', 0.0, (0.3, 0.3, 0.3), 'unit')
    for k in range(6):  # bandes de panneaux
        rev(HS, chamfer([(3.6, -8 + k * 2.6 - 0.1), (3.66, -8 + k * 2.6 - 0.05), (3.66, -8 + k * 2.6 + 0.05), (3.6, -8 + k * 2.6 + 0.1)], 0.02), 32, 'dark', M=Mn)
shuttle(mtx((-38, -12.6, 176)))
shuttle(mtx((23.6 + 6 + 14.2, 0, 394), (0, -PI / 2, 0)))

# ======================================================================== 6. RÉSERVOIRS D'HYDROGÈNE
log('réservoirs')
for k in range(6):
    a = PI / 6 + k * PI / 3; cx, cy = 46 * math.cos(a), 46 * math.sin(a); sec = (a + PI / 2) - 0.26
    rev(HS, [(0.01, -140), (7, -138.8), (13, -135), (17.3, -129), (19.6, -122), (20, -120)], 96, 'foil', cx, cy)
    rev(HS, [(20, 80), (19.6, 82), (17.3, 89), (13, 95), (7, 98.8), (0.01, 100)], 96, 'foil', cx, cy)
    rev(HS, [(20, -120), (20, 80)], 90, 'foil', cx, cy, phi0=sec + 0.52, philen=TAU - 0.52)
    rev(HS, [(20, -120), (20, 80)], 8, 'livery', cx, cy, phi0=sec, philen=0.52, region=LV['tank'](k), swap=True, flipV=True)
    for z in (-108, -60, -12, 36, 72):
        rev(HS, chamfer([(19.9, z - 1.6), (22.3, z - 1.6), (22.3, z + 1.6), (19.9, z + 1.6)], 0.2), 96, 'paint', cx, cy)
        radial_bolts(DS, cx, cy, 22.3, z, 64, 0.12, 0.1)
        near = V3((cx - 22 * math.cos(a), cy - 22 * math.sin(a), z))
        for s in (-1, 1):
            c = min(corner, key=lambda q: math.hypot(q[0] * TW - near.x, q[1] * TW - near.y))
            strut(DS, (c[0] * TW, c[1] * TW, z + s * 6), near + V3((0, 0, s * 1.2)), 0.6)
    for z in np.arange(-116, 78, 8.0):   # + sangles de l'isolant
        if any(abs(z - zz) < 3 for zz in (-108, -60, -12, 36, 72)): continue
        rev(HS, chamfer([(20, float(z) - 0.22), (20.12, float(z) - 0.18), (20.12, float(z) + 0.18), (20, float(z) + 0.22)], 0.03), 72, 'dark', cx, cy)
    strut(DS, (cx * 0.8, cy * 0.8, -138), (cx * 0.2, cy * 0.2, -148), 1.1, (0.9, 0.7, 0.35), 'foil', 14)
    for i in range(6):   # vannes du dôme supérieur
        bb = rnd.random() * TAU; R = 6 + rnd.random() * 9; z = 99.2 - R * R / 60
        cbox(DS, (1.5 + rnd.random() * 2, 1.5 + rnd.random() * 2, 2.5 + rnd.random() * 2), mtx((cx + R * math.cos(bb), cy + R * math.sin(bb), z), (0, 0, bb)), 'gMetal', 0.15, pick(METALC), 'unit')
        if i % 2 == 0: tube(DS, (cx + R * math.cos(bb), cy + R * math.sin(bb), z + 1), (cx + R * math.cos(bb), cy + R * math.sin(bb), z + 3.2), 0.4, 'gMetal', 10, (0.6, 0.45, 0.2), cap=True)
for k in range(6):   # hélium
    a = k * PI / 3; p = V3((30 * math.cos(a), 30 * math.sin(a), 111))
    sphere(HS, 6.5, 48, 24, p, 'paint')
    torus(HS, 6.55, 0.25, 6, 48, 'dark', Matrix.Translation(p))
    strut(DS, (p.x * 0.4, p.y * 0.4, 111), p, 0.7)

# ======================================================================== 7. RADIATEURS
log('radiateurs')
RZ0, RZ1 = -158, -298
def wing(a, span):
    root, nS, nL = 15, round(span / 25), 3
    sl = (span - (nS - 1)) / nS; ll = ((RZ1 - RZ0) * -1 - (nL - 1) * 1.2) / nL
    Rz = Matrix.Rotation(a, 4, 'Z')
    for i in range(nS):
        for j in range(nL):
            x0 = root + i * (sl + 1); zc = RZ0 - j * (ll + 1.2) - ll / 2
            # panneau : UV comme ship.js (u = distance à l'emplanture / 128, v = z / 64)
            bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0); bmesh.ops.scale(bm, vec=(sl, 0.5, ll), verts=bm.verts)
            vm = {}
            for v in bm.verts:
                p = V3((v.co.x + x0 + sl / 2, v.co.y, v.co.z + zc)); vm[v] = (HP.vert(Rz @ p), ((x0 - root + v.co.x + sl / 2) / 128, (zc + v.co.z) / 64))
            for f in bm.faces: HP.face([vm[v][0] for v in f.verts], 'rad', [vm[v][1] for v in f.verts], None, False)
            bm.free()
            # + cadre du panneau
            for zz in (zc - ll / 2, zc + ll / 2):
                cbox(HS, (sl, 0.8, 0.5), Rz @ mtx((x0 + sl / 2, 0, zz)), 'dark', 0.08)
    for i in range(1, nS): cbox(HS, (1.4, 1.1, RZ0 - RZ1 + 2), Rz @ mtx((root + i * (sl + 1) - 0.5, 0, (RZ0 + RZ1) / 2)), 'dark', 0.15)
    cbox(HS, (1.6, 1.4, RZ0 - RZ1 + 2), Rz @ mtx((root + span + 0.6, 0, (RZ0 + RZ1) / 2)), 'dark', 0.15)
    rev(HS, [(2.2, RZ1 - 4), (2.2, RZ0 + 4)], 24, 'foil', root - 1, 0, M=Rz)
    for zz in np.arange(RZ1, RZ0, 10.0):  # + piquages du collecteur vers les panneaux
        tube(DS, Rz @ V3((root - 1, 0, float(zz))), Rz @ V3((root + 1.2, 0, float(zz))), 0.35, 'gMetal', 8, (0.5, 0.38, 0.2), cap=True)
        tube(DS, Rz @ V3((root - 1, 0, float(zz) - 0.4)), Rz @ V3((root - 1, 0, float(zz) + 0.4)), 2.5, 'gMetal', 16, (0.3, 0.3, 0.31), cap=True)
    for z in (-190, -266):
        for s in (-1, 1):
            strut(DS, Rz @ V3((TW, s * TW, z)), Rz @ V3((root + span * 0.55, s * 0.6, z + 8)), 0.45)
    # + articulation à l'emplanture
    for z in (RZ0 + 6, RZ1 - 6): tube(DS, Rz @ V3((root - 4, 0, z - 1.5)), Rz @ V3((root - 4, 0, z + 1.5)), 2.0, 'gMetal', 16, (0.28, 0.28, 0.3), cap=True)
wing(0, 125); wing(PI, 125); wing(PI / 2, 80); wing(-PI / 2, 80)

# ======================================================================== 8. RÉACTEUR + BOUCLIER RADIOLOGIQUE
log('réacteur')
rev(HS, chamfer([(10, -322), (30, -316.5), (30, -311.5), (12, -304.5), (6, -301.5)], 0.35), 128, 'dark')
rev(HS, chamfer([(12, -374), (15, -370), (15, -340)], 0.3), 128, 'dark')
rev(HS, [(15, -340), (15, -333.5)], 128, 'livery', region=LV['haz'])
rev(HS, chamfer([(15, -333.5), (15, -326), (11, -322)], 0.3), 128, 'dark')
for z in (-340, -333.5): torus(HS, 15.05, 0.22, 6, 128, 'dark', Matrix.Translation((0, 0, z)))
for i in range(18):   # ailettes de refroidissement
    a = i / 18 * TAU; cbox(HS, (0.6, 3.2, 26), mtx(((15 + 1.6) * math.cos(a), (15 + 1.6) * math.sin(a), -355.5), (0, 0, a - PI / 2)), 'dark', 0.1)
radial_bolts(DS, 0, 0, 30, -314, 120, 0.14, 0.12)
for i in range(8):
    a = PI / 8 + i * PI / 4; strut(DS, (13 * math.cos(a), 13 * math.sin(a), -328), (9.4 * math.cos(a), 9.4 * math.sin(a), -296), 1.1, (0.9, 0.7, 0.35), 'foil', 14)
for _ in range(30):
    a = rnd.random() * TAU; R = 12 + rnd.random() * 16
    cbox(DS, (1 + rnd.random() * 2.5, 1 + rnd.random() * 2.5, 1.5 + rnd.random() * 2), mtx((R * math.cos(a), R * math.sin(a), -306 + (R - 12) * -0.32 + 1), (0, 0, a)), 'gMetal', 0.12, pick(METALC), 'unit')

# ======================================================================== 9. PROPULSION : cadre de poussée, tuyère magnétique, moteurs auxiliaires
log('propulsion')
torus(HS, 36, 1.9, 8, 8, 'dark', Matrix.Translation((0, 0, -380)), rotz=PI / 8)
for k in range(8):
    a = PI / 8 + k * PI / 4; ring = V3((36 * math.cos(a), 36 * math.sin(a), -380))
    strut(DS, (13 * math.cos(a), 13 * math.sin(a), -372), ring, 1.1); strut(DS, ring, (28 * math.cos(a), 28 * math.sin(a), -317), 0.9)
    cbox(DS, (3.2, 3.2, 3.2), mtx(ring, (0, 0, a)), 'gMetal', 0.2, (0.3, 0.3, 0.32), 'unit')   # + nœuds du cadre
rev(HS, chamfer([(9, -406), (12, -402), (12.5, -388), (13.5, -384), (13.5, -374)], 0.2), 96, 'nozzle')
for z in (-399, -394, -389): torus(HS, 13, 1.1, 12, 96, 'foil', Matrix.Translation((0, 0, z)))
NR = 7; ringZ = [-410 - i * 13.5 for i in range(NR)]; ringR = [13 + 37 * (i / (NR - 1)) ** 0.75 for i in range(NR)]
for i in range(NR):
    torus(HS, ringR[i], 2.1 + i * 0.12, 16, 160, 'nozzle', Matrix.Translation((0, 0, ringZ[i])))
    torus(HS, ringR[i] - 2.3 - i * 0.12, 0.45, 8, 160, 'hot', Matrix.Translation((0, 0, ringZ[i])))
    for k in range(12):  # + blocs de serrage des bobines
        a = (k + 0.5) / 12 * TAU; rr = ringR[i] + 2.1 + i * 0.12
        cbox(DS, (2.4, 1.2, 3.4 + i * 0.2), mtx((rr * math.cos(a), rr * math.sin(a), ringZ[i]), (0, 0, a - PI / 2)), 'gMetal', 0.15, (0.3, 0.3, 0.32), 'unit')
for k in range(12):
    a = k / 12 * TAU
    for i in range(NR - 1):
        tube(DS, (ringR[i] * math.cos(a), ringR[i] * math.sin(a), ringZ[i]), (ringR[i + 1] * math.cos(a), ringR[i + 1] * math.sin(a), ringZ[i + 1]), 0.75, 'nozzle', 10, (0.6, 0.58, 0.55), seglen=4)
    tube(DS, (13.5 * math.cos(a), 13.5 * math.sin(a), -398), (ringR[0] * math.cos(a), ringR[0] * math.sin(a), ringZ[0]), 0.75, 'nozzle', 10, (0.6, 0.58, 0.55), seglen=4)
sphere(HS, 7.2, 48, 24, (0, 0, -407), 'hot')
for k in range(4):   # moteurs chimiques auxiliaires
    a = PI / 4 + k * PI / 2; cx, cy = 46 * math.cos(a), 46 * math.sin(a)
    rev(HS, chamfer([(3.5, -390), (6.2, -387), (6.2, -374), (4.2, -370)], 0.2), 48, 'dark', cx, cy)
    rev(HS, chamfer([(9.2, -416), (8.2, -408), (5.8, -399), (3.4, -393), (3.0, -390)], 0.1), 64, 'nozzle', cx, cy)
    rev(HS, [(9.2, -416), (9.5, -416.3), (9.5, -415.6), (9.0, -415.2)], 64, 'nozzle', cx, cy)    # + lèvre de sortie
    rev(HS, [(3.0, -391), (0.01, -391)], 24, 'hot', cx, cy)
    strut(DS, (36 * math.cos(a), 36 * math.sin(a), -380), (cx * 0.94, cy * 0.94, -380), 1.3)
    for j in range(24):  # + tubes de refroidissement régénératif sur la cloche
        b_ = j / 24 * TAU; P0 = V3((cx + 3.25 * math.cos(b_), cy + 3.25 * math.sin(b_), -392)); P1 = V3((cx + 9.0 * math.cos(b_), cy + 9.0 * math.sin(b_), -414))
        tube(DS, P0, P1, 0.13, 'nozzle', 6, (0.55, 0.42, 0.3), seglen=3)
    for s in (-1, 1):    # + turbopompes
        t = V3((-math.sin(a), math.cos(a), 0)); P = V3((cx, cy, -381)) + t * s * 7.4
        tube(DS, P - V3((0, 0, 3)), P + V3((0, 0, 3)), 1.3, 'gMetal', 16, (0.4, 0.4, 0.42), cap=True, seglen=1.5)
        tube(DS, P + V3((0, 0, 3)), V3((cx, cy, -372)) + t * s * 4.6, 0.35, 'gMetal', 8, (0.5, 0.38, 0.2))
# propulseurs d'attitude
for k in range(4):
    a = PI / 4 + k * PI / 2
    rcs_quad(DS, 86 * math.cos(a), 86 * math.sin(a), 432, a)
    rcs_quad(DS, 31 * math.cos(a), 31 * math.sin(a), -342, a)
    rcs_quad(DS, 24.8 * math.cos(a + 0.3), 24.8 * math.sin(a + 0.3), 382, a + 0.3)

# ======================================================================== objets
log('construction des maillages')
hull = [HS.build(), HR.build()]
det = [DS.build(), DR.build()]
panels = [HP.build()]
TRI = {o.name: atelier.tri_count(o) for o in hull + det + panels}
log('triangles :', TRI, 'total', sum(TRI.values()))
SURF = sum(p.area for o in hull for p in o.data.polygons)
log(f'surface des coques (carte de lumière) : {SURF:,.0f} m² → {LM / math.sqrt(SURF):.1f} px/m au mieux sur {LM}²')

# ---------------------------------------------------------------- carte de lumière : dépliage commun des deux coques (TEXCOORD_1)
log('dépliage de la carte de lumière')
bpy.ops.object.select_all(action='DESELECT')
for o in hull: o.select_set(True)
bpy.context.view_layer.objects.active = hull[0]
for o in hull: o.data.uv_layers.active = o.data.uv_layers['lumiere']
t = time.time()
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.select_all(action='SELECT')
try: bpy.ops.uv.pack_islands(margin=3.0 / LM, rotate=True, margin_method='FRACTION', shape_method='CONCAVE')
except TypeError: bpy.ops.uv.pack_islands(margin=3.0 / LM, rotate=True)
bpy.ops.object.mode_set(mode='OBJECT')
log(f'dépliage : {time.time() - t:.0f} s')

# ---------------------------------------------------------------- cuisson
scene.world = bpy.data.worlds.new('monde'); scene.world.use_nodes = True
scene.world.node_tree.nodes['Background'].inputs['Color'].default_value = (1, 1, 1, 1)
scene.render.bake.margin = 6; scene.render.bake.use_clear = True
lm = bpy.data.images.new('astree_lumiere', LM, LM, alpha=False, float_buffer=False); lm.colorspace_settings.name = 'Non-Color'

def bake_material():
    m = bpy.data.materials.new('cuisson'); m.use_nodes = True; nt = m.node_tree; N, L = nt.nodes, nt.links; N.clear()
    out = N.new('ShaderNodeOutputMaterial'); em = N.new('ShaderNodeEmission'); L.new(em.outputs[0], out.inputs['Surface'])
    def math_(op, a, b=None, clamp=False):
        n = N.new('ShaderNodeMath'); n.operation = op; n.use_clamp = clamp
        for i, x in enumerate([a, b]):
            if x is None: continue
            if isinstance(x, (int, float)): n.inputs[i].default_value = x
            else: L.new(x, n.inputs[i])
        return n.outputs[0]
    aoL = N.new('ShaderNodeAmbientOcclusion'); aoL.inputs['Distance'].default_value = 14.0; aoL.samples = 16
    aoS = N.new('ShaderNodeAmbientOcclusion'); aoS.inputs['Distance'].default_value = 1.6; aoS.samples = 16
    tc = N.new('ShaderNodeTexCoord')
    nz = N.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 0.06; nz.inputs['Detail'].default_value = 8; L.new(tc.outputs['Object'], nz.inputs['Vector'])
    nz2 = N.new('ShaderNodeTexNoise'); nz2.inputs['Scale'].default_value = 0.9; nz2.inputs['Detail'].default_value = 4; L.new(tc.outputs['Object'], nz2.inputs['Vector'])
    bev = N.new('ShaderNodeBevel'); bev.inputs['Radius'].default_value = 0.12; bev.samples = 8
    geo = N.new('ShaderNodeNewGeometry')
    dot = N.new('ShaderNodeVectorMath'); dot.operation = 'DOT_PRODUCT'; L.new(bev.outputs[0], dot.inputs[0]); L.new(geo.outputs['Normal'], dot.inputs[1])
    edge = math_('MULTIPLY', math_('SUBTRACT', 1.0, dot.outputs['Value']), 9.0, clamp=True)
    wear = math_('MULTIPLY', edge, math_('GREATER_THAN', nz2.outputs['Fac'], 0.45))
    cav = math_('POWER', math_('SUBTRACT', 1.0, aoS.outputs['AO'], clamp=True), 1.2)
    grime = math_('ADD', math_('MULTIPLY', cav, 1.25), math_('MULTIPLY', math_('SUBTRACT', nz.outputs['Fac'], 0.47, clamp=True), 1.6), clamp=True)
    comb = N.new('ShaderNodeCombineColor')
    L.new(aoL.outputs['AO'], comb.inputs[0]); L.new(grime, comb.inputs[1]); L.new(wear, comb.inputs[2])
    L.new(comb.outputs[0], em.inputs['Color'])
    img = N.new('ShaderNodeTexImage'); img.image = lm; N.active = img
    return m
BAKE = bake_material()
saved = {o.name: [s.material for s in o.material_slots] for o in hull}
for o in hull:
    for s in o.material_slots: s.material = BAKE
scene.cycles.samples = max(16, int(128 * Q))
bpy.ops.object.select_all(action='DESELECT')
for o in hull: o.select_set(True)
bpy.context.view_layer.objects.active = hull[0]
t = time.time()
bpy.ops.object.bake(type='EMIT')
T_LM = time.time() - t; log(f'cuisson carte de lumière {LM}² : {T_LM:.0f} s')
for o in hull:
    for s, m in zip(o.material_slots, saved[o.name]): s.material = m
    o.data.uv_layers.active = o.data.uv_layers['UVMap']
LM_PX = np.empty(LM * LM * 4, np.float32); lm.pixels.foreach_get(LM_PX)   # copie : l'image cuite ne survit pas toujours à un enregistrement
def save_img(path, fmt, quality=90):
    im = bpy.data.images.new('sortie', LM, LM, alpha=False); im.colorspace_settings.name = 'Non-Color'
    im.pixels.foreach_set(LM_PX); im.filepath_raw = path; im.file_format = fmt
    scene.render.image_settings.quality = quality
    try: im.save(filepath=path, quality=quality)
    except TypeError: im.save()
    bpy.data.images.remove(im)
save_img(os.path.join(TMP, 'astree_lumiere.png'), 'PNG')

# occlusion par sommet des détails (multipliée dans leur couleur)
log('occlusion des détails (sommets)')
scene.world.light_settings.distance = 3.0
scene.cycles.samples = max(32, int(256 * Q))
T_VC = 0.0
for o in det:
    me = o.data
    ao = me.color_attributes.new('ao', 'FLOAT_COLOR', 'CORNER')
    try: me.color_attributes.active_color = ao
    except Exception: me.attributes.active_color = ao
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    t = time.time()
    try:
        bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
        T_VC += time.time() - t
        n = len(me.loops); a = np.empty(n * 4, np.float32); c = np.empty(n * 4, np.float32)
        ao.data.foreach_get('color', a); me.color_attributes['couleur'].data.foreach_get('color', c)
        a = a.reshape(n, 4); c = c.reshape(n, 4); k = 0.28 + 0.72 * a[:, :1]
        c[:, :3] *= k; me.color_attributes['couleur'].data.foreach_set('color', c.ravel())
    except Exception as e:
        log('occlusion par sommet impossible, couleurs seules :', e)
    me.color_attributes.remove(me.color_attributes['ao'])
    try: me.color_attributes.active_color = me.color_attributes['couleur']
    except Exception: me.attributes.active_color = me.color_attributes['couleur']
log(f'cuisson occlusion des sommets : {T_VC:.0f} s')

# ---------------------------------------------------------------- export : .glb (Draco) + carte de lumière en WebP
for o in hull + det + panels: atelier.triangulate(o)
TRI = {o.name: atelier.tri_count(o) for o in hull + det + panels}
atelier.export_glb(hull + det + panels, OUT, draco=True, image_format='NONE', yup=False,
                   export_vertex_color='ACTIVE', export_active_vertex_color_when_no_material=True, export_all_vertex_colors=False,
                   export_materials='EXPORT', export_attributes=False, export_draco_position_quantization=16)
save_img(OUT_LM, 'WEBP', 90)
log('carte de lumière :', OUT_LM, f'{os.path.getsize(OUT_LM) / 1e6:.2f} Mo')
log('BILAN', {'device': DEVICE, 'triangles': TRI, 'total': sum(TRI.values()), 'cuisson_lumiere_s': round(T_LM), 'cuisson_sommets_s': round(T_VC),
              'glb_mo': round(os.path.getsize(OUT) / 1e6, 2), 'lumiere_mo': round(os.path.getsize(OUT_LM) / 1e6, 2), 'surface_m2': round(SURF)})

# ---------------------------------------------------------------- rendus de contrôle (aperçu : couleur × carte de lumière)
if PREV:
    os.makedirs(PREV, exist_ok=True)
    lmv = bpy.data.images.load(os.path.join(TMP, 'astree_lumiere.png')); lmv.colorspace_settings.name = 'Non-Color'
    for name, m in MATS.items():
        nt = m.node_tree; N, L = nt.nodes, nt.links; bs = N['Principled BSDF']
        base = tuple(bs.inputs['Base Color'].default_value)
        if name in ('cargo', 'gPaint', 'gMetal'):
            ca = N.new('ShaderNodeVertexColor'); ca.layer_name = 'couleur'; L.new(ca.outputs[0], bs.inputs['Base Color'])
        elif name != 'hot':
            uvn = N.new('ShaderNodeUVMap'); uvn.uv_map = 'lumiere'
            im = N.new('ShaderNodeTexImage'); im.image = lmv; L.new(uvn.outputs[0], im.inputs[0])
            sp = N.new('ShaderNodeSeparateColor'); L.new(im.outputs[0], sp.inputs[0])
            mx = N.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'
            mx.inputs['Factor'].default_value = 1.0
            mx.inputs[6].default_value = base
            g = N.new('ShaderNodeMath'); g.operation = 'MULTIPLY_ADD'; L.new(sp.outputs[0], g.inputs[0]); g.inputs[1].default_value = 0.8; g.inputs[2].default_value = 0.2
            cg = N.new('ShaderNodeCombineColor'); L.new(g.outputs[0], cg.inputs[0]); L.new(g.outputs[0], cg.inputs[1]); L.new(g.outputs[0], cg.inputs[2])
            L.new(cg.outputs[0], mx.inputs[7]); L.new(mx.outputs[2], bs.inputs['Base Color'])
    scene.world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.003, 0.004, 0.006, 1)
    sun = bpy.data.lights.new('soleil', 'SUN'); sun.energy = 4.0; sun.angle = math.radians(0.6)
    so = bpy.data.objects.new('soleil', sun); scene.collection.objects.link(so); so.rotation_euler = (math.radians(50), math.radians(-30), math.radians(40))
    cam = bpy.data.cameras.new('cam'); cam.clip_start = 0.5; cam.clip_end = 20000
    co = bpy.data.objects.new('cam', cam); scene.collection.objects.link(co); scene.camera = co
    scene.render.resolution_x, scene.render.resolution_y = 1280, 800
    scene.cycles.samples = max(16, int(64 * Q)); scene.cycles.use_denoising = True
    scene.view_settings.view_transform = 'AgX'
    def shot(name, loc, tgt, lens=35):
        co.location = loc; d = V3(tgt) - V3(loc); co.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler(); cam.lens = lens
        scene.render.filepath = os.path.join(PREV, name + '.png'); t = time.time(); bpy.ops.render.render(write_still=True); log(f'rendu {name} : {time.time() - t:.0f} s')
    shot('vue', (760, 380, 620), (0, 0, 0), 28)
    shot('proue', (130, 55, 440), (0, 0, 392), 28)
    shot('reservoirs', (120, 60, 150), (30, 0, 60), 28)
    shot('poupe', (150, 90, -470), (0, 0, -380), 28)
log('terminé')
