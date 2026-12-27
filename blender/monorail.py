# ============================================================================
#  Monorail de l'anneau : voie, pylônes, rames et gares, en style propre et net
#  (le contrepoint de la ville sale, voir docs/ville-cyberpunk.md § 1 et § 7).
#
#  blender -b --factory-startup -P blender/monorail.py -- <racine du dépôt> [dossier de rendus]
#      MONO_Q=bas (défaut) : occlusion cuite à 8 échantillons, pour itérer ; MONO_Q=complet : 128 échantillons.
#
#  Sorties (modeles/ville/monorail/, glTF binaire Draco, sans image) :
#    voie.glb           poutre (tronçon de C/316 m entre deux pylônes), pylone_pied, pylone_fut (hauteur 1, étiré),
#                       pylone_tete
#    rame.glb           rame_tete (nez vers +X), rame_milieu, rame_soufflet, rame_tete_loin, rame_milieu_loin
#    gare_ville.glb     gare_ville, gare_ville_loin, gare_ville_esplanade
#    gare_campagne.glb  gare_campagne, gare_campagne_loin
#
#  Repère : +X Blender = +s (le long de l'anneau), +Z = haut, +Y Blender = +y. L'export glTF (Y en haut) donne
#  le repère de mtx() dans life.js, dont le +Z local pointe vers −y. Unité : le mètre ; origine sur l'axe de la voie,
#  au niveau du sol (z = 0), sauf les voitures (origine au sommet de la poutre, comme dans life.js).
#  Hauteurs de life.js conservées : poutre de 26 à 27,2 m, demi-largeur 0,62 ; voitures posées à 27,24 m.
#
#  Matériaux : les noms sont la clé des matériaux de life.js, qui les remplace. Les surfaces ordinaires
#  s'appellent mono_<nom>. Elles sont distinctes des ville_<nom> de la bibliothèque du kit, car le monorail
#  doit rester propre. Les émissifs s'appellent ville_neon_<couleur> ou ville_fenetre_<variante> (§ 5).
#  Usure : occlusion ambiante cuite dans les couleurs de sommets ('couleur'), atténuée (propre mais pas plat).
#  UV en mètres (life.js règle la répétition des textures) ; la signalétique pointe dans une planche de
#  2 × 4 cases (1024 × 128 px chacune) que life.js dessine pour chaque gare :
#    (0,0) nom de la gare   (1,0) logo et nom de la ligne   (0,1) prochaine gare   (1,1) sorties et ascenseurs
#    (0,2) plan de la ligne (1,2) numéro de quai            (0,3) consigne de sécurité (1,3) nom court + secteur
# ============================================================================
import bpy, bmesh, math, os, sys, time
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import atelier as A
log, lin = A.log, A.lin

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ROOT = os.path.abspath(argv[0]) if argv else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PREV = argv[1] if len(argv) > 1 else None
Q = os.environ.get('MONO_Q', 'bas')
AO_SAMPLES = 128 if Q == 'complet' else 8
OUT = os.path.join(ROOT, 'modeles', 'ville', 'monorail')
os.makedirs(OUT, exist_ok=True)

scene, DEVICE = A.scene_vide()
if not scene.world: scene.world = bpy.data.worlds.new('monde')
TAU, PI = math.tau, math.pi
V3 = Vector
FLOOR = 2421.0
C = TAU * FLOOR
LSEG = C / 316               # un tronçon de poutre entre deux pylônes (48,14 m)
HB, TOP = 26.0, 27.2         # dessous et dessus de la poutre
W2 = 0.62                    # demi-largeur de la poutre
CAR_Z = TOP + 0.04           # origine des voitures (life.js : top+0.04)
LC, NOSE, CAR_SP = 13.2, 3.4, 14.1
PLAT = 27.45                 # dessus des quais (plancher des voitures : 27,49)
EDGE = 1.58                  # bord des quais (caisse : ±1,54)
DOORS = [-24.35, -17.95, -10.25, -3.85, 3.85, 10.25, 17.95, 24.35]   # portes d'une rame arrêtée (x en gare)

# ---------------------------------------------------------------- matériaux (aperçu Blender ; remplacés dans life.js)
MATS = {}
def pmat(name, color, rough=0.5, metal=0.0, emit=None, alpha=1.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; bs = nt.nodes['Principled BSDF']
    col = lin(color) if isinstance(color, int) else color
    bs.inputs['Roughness'].default_value = rough; bs.inputs['Metallic'].default_value = metal
    if emit is not None:
        bs.inputs['Base Color'].default_value = (0.02, 0.02, 0.02, 1)
        bs.inputs['Emission Color'].default_value = col; bs.inputs['Emission Strength'].default_value = emit
    else:
        vc = nt.nodes.new('ShaderNodeVertexColor'); vc.layer_name = 'couleur'
        mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs['Factor'].default_value = 1.0
        mx.inputs[6].default_value = col
        nt.links.new(vc.outputs[0], mx.inputs[7]); nt.links.new(mx.outputs[2], bs.inputs['Base Color'])
    if alpha < 1:
        bs.inputs['Alpha'].default_value = alpha
        try: m.surface_render_method = 'BLENDED'
        except Exception: pass
    MATS[name] = m
    return m

for args in [
    ('mono_beton', 0xdcd9d2, 0.7), ('mono_acier_blanc', 0xeceeee, 0.35, 0.3), ('mono_acier_gris', 0x5b6268, 0.4, 0.6),
    ('mono_alu', 0xc8ccd0, 0.25, 0.85), ('mono_sol_quai', 0xcfccc5, 0.55), ('mono_dalle', 0xc4c1ba, 0.8),
    ('mono_podotactile', 0xe2cf7c, 0.6), ('mono_rame_caisse', 0xf2f3f3, 0.25, 0.2), ('mono_rame_noir', 0x1b2025, 0.4, 0.3),
    ('mono_rame_accent', 0x1aa6c8, 0.3, 0.2), ('mono_rame_interieur', 0xdfe2e3, 0.5), ('mono_rame_sol', 0x56616b, 0.7),
    ('mono_rame_siege', 0x2c5d85, 0.8), ('mono_caoutchouc', 0x2a2e32, 0.9),
]: pmat(*args)
pmat('mono_vitre', 0xbcd6de, 0.05, 0.0, alpha=0.25)
pmat('mono_vitre_rame', 0x27353d, 0.05, 0.0, alpha=0.45)
pmat('mono_vitre_toit', 0xdfe9ec, 0.2, 0.0, alpha=0.4)
for name, col, k in [('ville_neon_blanc', (1, 0.96, 0.9, 1), 6), ('ville_neon_cyan', (0.25, 0.85, 1, 1), 6),
                     ('ville_neon_rouge', (1, 0.08, 0.05, 1), 6), ('ville_neon_ambre', (1, 0.55, 0.12, 1), 5),
                     ('ville_neon_signaletique', (0.9, 0.95, 1, 1), 2), ('ville_fenetre_rame', (1, 0.92, 0.8, 1), 4),
                     ('ville_fenetre_rame_loin', (1, 0.9, 0.75, 1), 1.5), ('ville_fenetre_ascenseur', (1, 0.95, 0.88, 1), 3)]:
    pmat(name, col, emit=k)
EMIT = {n for n in MATS if n.startswith('ville_')}
GLASS = {'mono_vitre', 'mono_vitre_rame', 'mono_vitre_toit'}

# ---------------------------------------------------------------- constructeur de maillage
I4 = Matrix.Identity(4)
def T(x=0, y=0, z=0): return Matrix.Translation((x, y, z))
def RZ(a): return Matrix.Rotation(a, 4, 'Z')
def RX(a): return Matrix.Rotation(a, 4, 'X')
def RY(a): return Matrix.Rotation(a, 4, 'Y')

class Mesh:
    def __init__(s, name):
        s.name = name; s.V = []; s.F = []
    def face(s, pts, mat, uvs=None, tint=1.0, M=None):
        if M is not None: pts = [M @ V3(p) for p in pts]
        pts = [V3(p) for p in pts]
        if uvs is None: uvs = planar_uv(pts)
        base = len(s.V); s.V.extend(tuple(p) for p in pts)
        s.F.append((tuple(range(base, base + len(pts))), mat, uvs, tint))
    def build(s, smooth_angle=32, weld=True):
        me = bpy.data.meshes.new(s.name)
        me.from_pydata(s.V, [], [f[0] for f in s.F])
        mats = sorted({f[1] for f in s.F}); mi = {m: i for i, m in enumerate(mats)}
        for m in mats: me.materials.append(MATS[m])
        me.polygons.foreach_set('material_index', [mi[f[1]] for f in s.F])
        uv = me.uv_layers.new(name='UVMap')
        uv.data.foreach_set('uv', [c for f in s.F for p in f[2] for c in p])
        col = me.color_attributes.new('couleur', 'FLOAT_COLOR', 'CORNER')
        col.data.foreach_set('color', [c for f in s.F for _ in f[0] for c in (f[3], f[3], f[3], 1.0)])
        me.update()
        o = bpy.data.objects.new(s.name, me); scene.collection.objects.link(o)
        if weld:
            bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4); bm.to_mesh(me); bm.free()
        me.shade_smooth()
        try: me.set_sharp_from_angle(angle=math.radians(smooth_angle))
        except Exception as e: log('set_sharp_from_angle :', e)
        return o

def planar_uv(pts):
    n = V3((0, 0, 0))
    for i in range(len(pts)):   # Newell
        a, b = pts[i], pts[(i + 1) % len(pts)]
        n.x += (a.y - b.y) * (a.z + b.z); n.y += (a.z - b.z) * (a.x + b.x); n.z += (a.x - b.x) * (a.y + b.y)
    ax = max(range(3), key=lambda i: abs(n[i]))
    if ax == 0: return [(p.y * (1 if n.x > 0 else -1), p.z) for p in pts]
    if ax == 1: return [(p.x * (-1 if n.y > 0 else 1), p.z) for p in pts]
    return [(p.x, p.y) for p in pts]

def loft(m, rings, mats, caps=(True, True), M=I4, tint=1.0, capmat=None):
    """rings : [(x, [(y, z)…])…], profils parcourus dans le sens trigonométrique vu depuis +X ;
    mats : un matériau par arête du profil (ou un seul). UV : (x, périmètre) en mètres."""
    n = len(rings[0][1])
    if isinstance(mats, str): mats = [mats] * n
    per = [0.0]
    p0 = rings[0][1]
    for j in range(n): per.append(per[-1] + math.dist(p0[j], p0[(j + 1) % n]))
    for i in range(len(rings) - 1):
        (xa, ra), (xb, rb) = rings[i], rings[i + 1]
        for j in range(n):
            k = (j + 1) % n
            if mats[j] is None: continue
            pts = [(xa, *ra[j]), (xa, *ra[k]), (xb, *rb[k]), (xb, *rb[j])]
            m.face(pts, mats[j], uvs=[(xa, per[j]), (xa, per[j + 1]), (xb, per[j + 1]), (xb, per[j])], tint=tint, M=M)
    cm = capmat or (mats[0] if isinstance(mats, list) else mats)
    if caps[0]: m.face([(rings[0][0], *p) for p in reversed(rings[0][1])], cm, tint=tint, M=M)
    if caps[1]: m.face([(rings[-1][0], *p) for p in rings[-1][1]], cm, tint=tint, M=M)

def prism(m, prof, x0, x1, mats, nseg=1, caps=(True, True), M=I4, tint=1.0, capmat=None):
    xs = [x0 + (x1 - x0) * i / nseg for i in range(nseg + 1)]
    loft(m, [(x, prof) for x in xs], mats, caps, M, tint, capmat)

def box(m, c, d, mat, M=I4, tint=1.0, nseg=1, caps=(True, True)):
    """Boîte centrée en c, dimensions d, dans le repère M."""
    hy, hz = d[1] / 2, d[2] / 2
    prof = [(c[1] - hy, c[2] - hz), (c[1] + hy, c[2] - hz), (c[1] + hy, c[2] + hz), (c[1] - hy, c[2] + hz)]
    prism(m, prof, c[0] - d[0] / 2, c[0] + d[0] / 2, mat, nseg, caps, M, tint)

def box2(m, x0, x1, y0, y1, z0, z1, mat, M=I4, tint=1.0, nseg=1):
    box(m, ((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), (x1 - x0, y1 - y0, z1 - z0), mat, M, tint, nseg)

def rrect(w, h, r, k=3, cy=0.0, cz=0.0):
    """Rectangle arrondi (demi-côtés w, h, rayon r), sens trigonométrique."""
    P = []
    for cx_, cz_, a0 in [(w - r, -h + r, -PI / 2), (w - r, h - r, 0), (-w + r, h - r, PI / 2), (-w + r, -h + r, PI)]:
        for i in range(k + 1):
            a = a0 + (PI / 2) * i / k; P.append((cy + cx_ + r * math.cos(a), cz + cz_ + r * math.sin(a)))
    return P

def circle(r, n, cy=0.0, cz=0.0): return [(cy + r * math.cos(TAU * i / n), cz + r * math.sin(TAU * i / n)) for i in range(n)]

def cyl(m, a, b, r, mat, n=10, caps=(True, True), tint=1.0, r2=None):
    """Cylindre (ou tronc de cône) de a vers b."""
    a, b = V3(a), V3(b); d = b - a; L = d.length
    q = V3((1, 0, 0)).rotation_difference(d.normalized())
    M = T(*a) @ q.to_matrix().to_4x4()
    r2 = r if r2 is None else r2
    loft(m, [(0, circle(r, n)), (L, circle(r2, n))], mat, caps, M, tint)

def quad_sign(m, center, w, h, normal, cell, rot=False, mat='ville_neon_signaletique', back='mono_acier_gris', depth=0.08):
    """Panneau de signalétique : face avant pointant vers `normal` (horizontal), case (c, r) de la planche."""
    n = V3(normal).normalized(); up = V3((0, 0, 1)); right = (-n).cross(up).normalized()
    c = V3(center)
    if rot: right, up = up, -right   # texte vertical (lu de bas en haut)
    cu, cv = cell
    u0, u1 = cu / 2, (cu + 1) / 2; v0, v1 = 1 - (cv + 1) / 4, 1 - cv / 4
    hw, hh = w / 2, h / 2
    f = c + n * (depth / 2 + 0.003)
    pts = [f - right * hw - up * hh, f + right * hw - up * hh, f + right * hw + up * hh, f - right * hw + up * hh]
    m.face(pts, mat, uvs=[(u0, v0), (u1, v0), (u1, v1), (u0, v1)])
    if back:   # caisson
        b = c - n * (depth / 2)
        P = [b - right * (hw + 0.04) - up * (hh + 0.04), b + right * (hw + 0.04) - up * (hh + 0.04),
             b + right * (hw + 0.04) + up * (hh + 0.04), b - right * (hw + 0.04) + up * (hh + 0.04)]
        F = [p + n * depth for p in P]
        m.face(list(reversed(P)), back)
        for i in range(4):
            j = (i + 1) % 4; m.face([P[i], P[j], F[j], F[i]], back)

# ---------------------------------------------------------------- occlusion cuite dans les couleurs de sommets
def bake_ao(o, occluders=(), dist=2.0, lo=0.55, grime=None):
    """Occlusion ambiante → 'couleur' ×= lo + (1−lo)·ao (sauf émissifs et vitres). grime(z) : facteur d'usure par hauteur."""
    if lo >= 1.0 and grime is None: return
    t = time.time()
    for ob in scene.objects: ob.hide_render = ob is not o and ob not in occluders
    scene.world.light_settings.distance = dist
    scene.cycles.samples = AO_SAMPLES
    me = o.data
    ao = me.color_attributes.new('ao', 'FLOAT_COLOR', 'CORNER')
    try: me.color_attributes.active_color = ao
    except Exception: me.attributes.active_color = ao
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    ok = True
    try: bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
    except Exception as e: log('occlusion impossible :', o.name, e); ok = False
    n = len(me.loops)
    a = [0.0] * (n * 4); c = [0.0] * (n * 4)
    ao.data.foreach_get('color', a); me.color_attributes['couleur'].data.foreach_get('color', c)
    lmat = [0] * len(me.polygons); me.polygons.foreach_get('material_index', lmat)
    names = [s.material.name for s in o.material_slots]
    for p in me.polygons:
        nm = names[p.material_index]
        if nm in EMIT or nm in GLASS:
            for li in p.loop_indices: c[li * 4: li * 4 + 3] = [1.0, 1.0, 1.0]
            continue
        for li in p.loop_indices:
            k = lo + (1 - lo) * (a[li * 4] if ok else 1.0)
            if grime: k *= grime(me.vertices[me.loops[li].vertex_index].co)
            for j in range(3): c[li * 4 + j] *= k
    me.color_attributes['couleur'].data.foreach_set('color', c)
    me.color_attributes.remove(me.color_attributes['ao'])
    try: me.color_attributes.active_color = me.color_attributes['couleur']
    except Exception: me.attributes.active_color = me.color_attributes['couleur']
    for ob in scene.objects: ob.hide_render = False
    log(f'occlusion {o.name} : {time.time() - t:.1f} s')

STATS = {}
def finish(objs, path):
    for o in objs: A.triangulate(o); STATS[o.name] = A.tri_count(o)
    A.export_glb(objs, path, draco=True, image_format='NONE', yup=True,
                 export_vertex_color='ACTIVE', export_active_vertex_color_when_no_material=True, export_all_vertex_colors=False,
                 export_materials='EXPORT', export_attributes=False, export_draco_position_quantization=16)
    STATS[os.path.basename(path)] = round(os.path.getsize(path) / 1e3, 1)

# ============================================================================ 1. VOIE
T_START = time.time()
def beam_profile():
    c = 0.06
    return [(-W2 + c, HB), (W2 - c, HB), (W2, HB + c), (W2, TOP - c), (W2 - c, TOP), (-W2 + c, TOP), (-W2, TOP - c), (-W2, HB + c)]

def build_voie():
    m = Mesh('poutre'); L2 = LSEG / 2 - 0.03
    prism(m, beam_profile(), -L2, L2, 'mono_beton', nseg=8)
    for sg in (-1, 1):   # rails d'alimentation (tôle sombre) sur isolateurs
        y0 = sg * (W2 + 0.02); y1 = sg * (W2 + 0.09)
        prof = [(min(y0, y1), 26.36), (max(y0, y1), 26.36), (max(y0, y1), 26.54), (min(y0, y1), 26.54)]
        prism(m, prof, -L2, L2, 'mono_acier_gris', nseg=8)
        for k in range(-9, 10):
            x = k * 2.4
            box(m, (x, sg * (W2 + 0.012), 26.45), (0.14, 0.024, 0.24), 'mono_alu')
        # liseré de bord en relief, en haut de la poutre (pièce propre, régulière)
        prism(m, [(sg * W2 - 0.012 if sg > 0 else sg * W2, TOP - 0.16), (sg * W2 if sg > 0 else sg * W2 + 0.012, TOP - 0.16),
                  (sg * W2 if sg > 0 else sg * W2 + 0.012, TOP - 0.10), (sg * W2 - 0.012 if sg > 0 else sg * W2, TOP - 0.10)],
              -L2, L2, 'mono_alu', nseg=8, caps=(False, False))
    for sx in (-1, 1):   # joints de dilatation (peigne d'acier) aux deux bouts
        box(m, (sx * (L2 - 0.08), 0, TOP + 0.006), (0.16, 2 * W2 - 0.1, 0.012), 'mono_acier_gris')
    poutre = m.build()

    # pylône : semelle et bas du fût (fixes), fût étiré (hauteur 1), chapiteau (fixe, sous la poutre)
    s0 = rrect(0.65, 0.5, 0.22, 3); s1 = rrect(0.53, 0.43, 0.2, 3)
    m = Mesh('pylone_pied')
    box2(m, -1.3, 1.3, -1.3, 1.3, -1.6, 0.2, 'mono_beton')
    m.face([(-1.3, -1.3, 0.2), (1.3, -1.3, 0.2), (1.1, -1.1, 0.38), (-1.1, -1.1, 0.38)], 'mono_beton')
    m.face([(1.3, -1.3, 0.2), (1.3, 1.3, 0.2), (1.1, 1.1, 0.38), (1.1, -1.1, 0.38)], 'mono_beton')
    m.face([(1.3, 1.3, 0.2), (-1.3, 1.3, 0.2), (-1.1, 1.1, 0.38), (1.1, 1.1, 0.38)], 'mono_beton')
    m.face([(-1.3, 1.3, 0.2), (-1.3, -1.3, 0.2), (-1.1, -1.1, 0.38), (-1.1, 1.1, 0.38)], 'mono_beton')
    m.face([(-1.1, -1.1, 0.38), (1.1, -1.1, 0.38), (1.1, 1.1, 0.38), (-1.1, 1.1, 0.38)], 'mono_beton')
    up = RY(-PI / 2)   # le profil (y, z) du loft devient une section horizontale (x, y) ; on monte le long de +Z
    hz = lambda P: [(y, -x) for (x, y) in P]   # section horizontale (x, y) → profil du loft tourné (X du loft = +Z)
    # bas du fût, avec une bague lumineuse cyan en creux à 3 m
    sb = [(x * 1.0, y) for (x, y) in s0]; sbi = [(x * 0.97, y * 0.96) for (x, y) in s0]
    rings = [(0.38, sb), (2.95, sb), (2.95, sbi), (3.12, sbi), (3.12, sb), (3.6, sb)]
    for (za, pa), (zb, pb) in zip(rings[:-1], rings[1:]):
        mat = 'ville_neon_cyan' if (za, zb) == (2.95, 3.12) and pa is sbi else 'mono_beton'
        loft(m, [(za, hz(pa)), (zb, hz(pb))], mat, caps=(False, False), M=up)
    pied = m.build(smooth_angle=40)

    m = Mesh('pylone_fut')
    loft(m, [(0.0, hz(s0)), (1.0, hz(s1))], 'mono_beton', caps=(False, False), M=up)
    fut = m.build(smooth_angle=40)

    m = Mesh('pylone_tete')
    H0 = 23.4
    rings = [(H0, s1), (24.4, rrect(0.62, 0.62, 0.22, 3)), (25.2, rrect(1.25, 0.95, 0.25, 3)), (25.86, rrect(1.25, 0.95, 0.25, 3))]
    loft(m, [(z, hz(P)) for z, P in rings], 'mono_beton', caps=(False, True), M=up)
    for sx in (-1, 1):   # appareils d'appui (acier) sous chaque bout de poutre
        box(m, (sx * 0.55, 0, 25.93), (0.5, 0.9, 0.14), 'mono_acier_gris')
    box(m, (0, -0.66, 24.2), (0.22, 0.12, 1.1), 'mono_acier_gris')   # boîtier de raccordement
    cyl(m, (0, -0.62, 23.4), (0, -0.62, 23.65), 0.04, 'mono_acier_gris', 6)
    tete = m.build(smooth_angle=40)
    # occlusion : le chapiteau sous la poutre ; la semelle avec le bas du fût
    tete_occ = poutre.copy(); tete_occ.data = poutre.data.copy(); scene.collection.objects.link(tete_occ)
    for o in (tete_occ,): o.location.x = LSEG / 2; o.name = 'occ'
    tete_occ2 = poutre.copy(); tete_occ2.data = tete_occ.data; scene.collection.objects.link(tete_occ2); tete_occ2.location.x = -LSEG / 2
    bake_ao(poutre, dist=1.0, lo=0.7)
    bake_ao(tete, occluders=(tete_occ, tete_occ2), dist=1.5, lo=0.6)
    bake_ao(pied, dist=1.5, lo=0.6, grime=lambda co: 0.82 + 0.18 * min(1.0, max(0.0, (co.z - 0.2) / 1.6)))
    bake_ao(fut, dist=0.5, lo=1.0)
    for o in (tete_occ, tete_occ2): bpy.data.objects.remove(o)
    finish([poutre, pied, fut, tete], os.path.join(OUT, 'voie.glb'))
    return [poutre, pied, fut, tete]

# ============================================================================ 2. RAMES
# profil extérieur (demi, côté +y), du haut de l'échancrure jusqu'au faîte ; z = 0 au sommet de la poutre (+0,04)
HALF = [(0.0, -0.02), (0.68, -0.02), (0.68, -1.10), (0.73, -1.15), (1.32, -1.15), (1.46, -1.02), (1.52, -0.72),
        (1.53, 0.60), (1.535, 0.62), (1.535, 0.74), (1.54, 0.76), (1.54, 0.92), (1.54, 0.96), (1.50, 1.00),
        (1.44, 2.15), (1.40, 2.25), (1.30, 2.60), (1.10, 2.94), (0.78, 3.14), (0.40, 3.24), (0.0, 3.27)]
# matériau de chaque arête du demi-profil
HM = ['mono_rame_noir', 'mono_rame_noir', 'mono_rame_noir', 'mono_rame_noir', 'mono_rame_noir', 'mono_rame_noir',
      'mono_rame_caisse', 'mono_rame_caisse', 'mono_rame_accent', 'mono_rame_caisse', 'mono_rame_caisse', 'ville_neon_cyan',
      'mono_rame_noir', 'GLASS', 'mono_rame_noir', 'mono_rame_caisse', 'mono_rame_caisse', 'mono_rame_caisse',
      'mono_rame_caisse', 'mono_rame_caisse']
def full_profile(half, hm, glass):
    """Profil complet trigonométrique (vu de +X : y vers la droite) : demi-profil +y montant, puis −y descendant."""
    right = half[:]                               # de (0,-0.02) au faîte (0, 3.27), côté +y
    left = [(-y, z) for (y, z) in reversed(half[1:-1])]
    P = right + left
    mr = [glass if x == 'GLASS' else x for x in hm]
    M = mr + list(reversed(mr))
    return P, M

def car_shape(t):
    """Section du nez à la fraction t (0 : caisse pleine, 1 : bout du nez)."""
    P = []
    for (y, z) in HALF:
        if z > 0.3:
            zz = 0.3 + (z - 0.3) * (1 - 0.56 * t ** 1.7)
            yy = y * (1 - 0.30 * t ** 1.5) if y > 0.75 else y * (1 - 0.30 * t ** 1.5)
        else:
            zz = z if z > -0.5 else z + 0.25 * t ** 2   # le bas du nez se relève un peu
            yy = y if y <= 0.73 else 0.73 + (y - 0.73) * (1 - 0.28 * t ** 1.5)
        P.append((yy, zz))
    return P

def build_car(name, end, far=False):
    m = Mesh(name)
    glass = 'ville_fenetre_rame_loin' if far else 'mono_vitre_rame'
    x0 = -LC / 2; x1 = LC / 2 - (NOSE if end else 0)
    Pf, Mf = full_profile(HALF, HM, glass)
    nseg = 2 if far else 8
    loft(m, [(x0 + (x1 - x0) * i / nseg, Pf) for i in range(nseg + 1)], Mf, caps=(True, not end), capmat='mono_rame_caisse')
    if end:
        k = 6 if far else 12
        rings = []
        for i in range(k + 1):
            t = i / k; x = x1 + NOSE * t
            P, _ = full_profile(car_shape(t), HM, glass); rings.append((x, P))
        Pn, Mn = full_profile(HALF, HM, 'mono_vitre_rame' if not far else 'mono_rame_noir')
        loft(m, rings, Mn, caps=(False, True), capmat='mono_rame_caisse')
        # feux : blanc (avant) et rouge (arrière) — life.js allume l'un ou l'autre selon le sens de marche
        xf = LC / 2 + 0.012
        # pare-brise teinté et girouette (bandeau de destination ambre) sur la face avant
        m.face([(xf - 0.004, -0.86, 0.6), (xf - 0.004, 0.86, 0.6), (xf - 0.004, 0.8, 1.1), (xf - 0.004, -0.8, 1.1)], 'mono_rame_noir')
        m.face([(xf, -0.5, 1.17), (xf, 0.5, 1.17), (xf, 0.5, 1.37), (xf, -0.5, 1.37)], 'ville_neon_ambre')
        m.face([(xf - 0.002, -0.55, 1.13), (xf - 0.002, 0.55, 1.13), (xf - 0.002, 0.55, 1.41), (xf - 0.002, -0.55, 1.41)], 'mono_rame_noir')
        for sg in (-1, 1):
            m.face([(xf, sg * 0.42 - 0.17, 0.30), (xf, sg * 0.42 + 0.17, 0.30), (xf, sg * 0.42 + 0.17, 0.42), (xf, sg * 0.42 - 0.17, 0.42)],
                   'ville_neon_blanc')
            m.face([(xf, sg * 0.70 - 0.06, 0.30), (xf, sg * 0.70 + 0.06, 0.30), (xf, sg * 0.70 + 0.06, 0.42), (xf, sg * 0.70 - 0.06, 0.42)],
                   'ville_neon_rouge')
    if far:
        return m.build()

    # --- détails extérieurs : montants de fenêtres, joints de portes, équipements de toit
    def on_glass(z):   # point du flanc vitré à la hauteur z (côté +y)
        t = (z - 1.0) / 1.15; return 1.50 + (1.44 - 1.50) * t
    doors = [-3.2, 3.2]
    for sg in (-1, 1):
        x = x0 + 0.9
        while x < x1 - 0.4:
            if all(abs(x - d) > 0.85 for d in doors):
                for (za, zb) in [(1.0, 2.15)]:
                    ya, yb = on_glass(za) + 0.012, on_glass(zb) + 0.012
                    pts = [(x - 0.06, sg * ya, za), (x + 0.06, sg * ya, za), (x + 0.06, sg * yb, zb), (x - 0.06, sg * yb, zb)]
                    if sg > 0: pts = list(reversed(pts))
                    m.face(pts, 'mono_rame_noir')
            x += 1.55
        for d in doors:   # joints des vantaux (deux battants), poignées
            for xe in (d - 0.7, d, d + 0.7):
                pts = [(xe - 0.012, sg * 1.546, -0.6), (xe + 0.012, sg * 1.546, -0.6), (xe + 0.012, sg * 1.546, 0.95), (xe - 0.012, sg * 1.546, 0.95)]
                if sg > 0: pts = list(reversed(pts))
                m.face(pts, 'mono_rame_noir')
            pts = [(d - 0.7, sg * 1.547, 0.93), (d + 0.7, sg * 1.547, 0.93), (d + 0.7, sg * 1.547, 0.95), (d - 0.7, sg * 1.547, 0.95)]
            if sg > 0: pts = list(reversed(pts))
            m.face(pts, 'mono_rame_noir')
    # trappes de visite de la jupe (joints fins entre les portes)
    for sg in (-1, 1):
        for xe in (-5.6, -1.2, 1.2, 5.6):
            if not (x0 + 0.3 < xe < x1 - 0.3): continue
            pts = [(xe - 0.01, sg * 1.528, -0.66), (xe + 0.01, sg * 1.528, -0.66), (xe + 0.01, sg * 1.532, 0.5), (xe - 0.01, sg * 1.532, 0.5)]
            if sg > 0: pts = list(reversed(pts))
            m.face(pts, 'mono_rame_noir')
    # toit : deux carénages de climatisation, propres
    for xc in ((-3.6, 2.6) if not end else (-3.0,)):
        box(m, (xc, 0, 3.27 + 0.11), (2.6, 1.3, 0.22), 'mono_rame_caisse')
        for g in range(5):
            box(m, (xc - 0.9 + g * 0.45, 0, 3.27 + 0.225), (0.3, 1.0, 0.012), 'mono_acier_gris')

    # --- intérieur
    xi0, xi1 = x0 + 0.15, (x1 - 0.2) if end else LC / 2 - 0.15
    box2(m, xi0, xi1, -1.44, 1.44, 0.05, 0.25, 'mono_rame_sol')   # passe sous les parois basses (±1,42) : pas de jour au plancher
    for sg in (-1, 1):   # parois basses, gorges de plafond
        pts = [(xi0, sg * 1.42, 0.25), (xi1, sg * 1.42, 0.25), (xi1, sg * 1.42, 1.0), (xi0, sg * 1.42, 1.0)]
        if sg < 0: pts = list(reversed(pts))
        m.face(pts, 'mono_rame_interieur')
        pts = [(xi0, sg * 1.36, 2.18), (xi1, sg * 1.36, 2.18), (xi1, sg * 1.15, 2.42), (xi0, sg * 1.15, 2.42)]
        if sg < 0: pts = list(reversed(pts))
        m.face(pts, 'mono_rame_interieur')
        # bancs longitudinaux entre les portes
        for (a, b) in [(xi0 + 0.3, -3.2 - 0.95), (-3.2 + 0.95, 3.2 - 0.95), (3.2 + 0.95, xi1 - 0.3)]:
            if b - a < 0.8: continue
            box2(m, a, b, sg * 1.05 if sg > 0 else -1.38, 1.38 if sg > 0 else -1.05, 0.25, 0.68, 'mono_rame_siege')
            box2(m, a, b, sg * 1.28 if sg > 0 else -1.40, 1.40 if sg > 0 else -1.28, 0.68, 1.12, 'mono_rame_siege')
        # main courante au plafond
        cyl(m, (xi0 + 0.2, sg * 0.72, 2.12), (xi1 - 0.2, sg * 0.72, 2.12), 0.018, 'mono_alu', 6, caps=(False, False))
    m.face([(xi0, -1.15, 2.42), (xi1, -1.15, 2.42), (xi1, 1.15, 2.42), (xi0, 1.15, 2.42)][::-1], 'mono_rame_interieur')
    for sg in (-1, 1):   # deux rampes lumineuses
        m.face([(xi0 + 0.1, sg * 0.5 - 0.09, 2.415), (xi1 - 0.1, sg * 0.5 - 0.09, 2.415), (xi1 - 0.1, sg * 0.5 + 0.09, 2.415),
                (xi0 + 0.1, sg * 0.5 + 0.09, 2.415)][::-1], 'ville_fenetre_rame')
    for xp in (-3.2, 3.2):   # barres de maintien face aux portes
        for sg in (-1, 1): cyl(m, (xp, sg * 0.55, 0.25), (xp, sg * 0.55, 2.42), 0.02, 'mono_alu', 6, caps=(False, False))
    for xw in ([xi0] + ([] if end else [xi1])):   # cloisons d'about (passage d'intercirculation)
        sgn = 1 if xw == xi0 else -1
        for (ya, yb) in [(-1.4, -0.55), (0.55, 1.4)]:
            pts = [(xw, ya, 0.25), (xw, yb, 0.25), (xw, yb, 2.42), (xw, ya, 2.42)]
            if sgn < 0: pts = list(reversed(pts))
            m.face(pts, 'mono_rame_interieur')
        pts = [(xw, -0.55, 2.1), (xw, 0.55, 2.1), (xw, 0.55, 2.42), (xw, -0.55, 2.42)]
        if sgn < 0: pts = list(reversed(pts))
        m.face(pts, 'mono_rame_interieur')
    if end:   # cabine : cloison et pupitre
        xw = xi1
        for (ya, yb) in [(-1.4, -0.45), (0.45, 1.4)]:
            m.face([(xw, ya, 0.25), (xw, yb, 0.25), (xw, yb, 2.42), (xw, ya, 2.42)][::-1], 'mono_rame_interieur')
        m.face([(xw, -0.45, 2.0), (xw, 0.45, 2.0), (xw, 0.45, 2.42), (xw, -0.45, 2.42)][::-1], 'mono_rame_interieur')
        box2(m, xw + 0.3, xw + 1.6, -0.9, 0.9, 0.05, 0.95, 'mono_rame_noir')
        box2(m, xw + 1.2, xw + 1.7, -0.8, 0.8, 0.9, 1.0, 'ville_neon_cyan')
        box2(m, xw + 0.4, xw + 0.9, -0.3, 0.3, 0.25, 0.75, 'mono_rame_siege')
    return m.build()

def build_bellows():
    m = Mesh('rame_soufflet')
    w = 0.45
    for i in range(7):
        x = -w + 2 * w * i / 6
        r = rrect(1.22 if i % 2 else 1.28, 1.36 if i % 2 else 1.4, 0.35, 3, 0, 1.25)
        if i < 6:
            r2 = rrect(1.28 if i % 2 else 1.22, 1.4 if i % 2 else 1.36, 0.35, 3, 0, 1.25)
            loft(m, [(x, r), (x + 2 * w / 6, r2)], 'mono_caoutchouc', caps=(False, False))
    return m.build(smooth_angle=60)

def build_rames():
    tete = build_car('rame_tete', True); mil = build_car('rame_milieu', False); souf = build_bellows()
    tl = build_car('rame_tete_loin', True, far=True); ml = build_car('rame_milieu_loin', False, far=True)
    for o in (tl, ml): o.location.y = 50   # hors du champ des cuissons
    bake_ao(tete, dist=1.2, lo=0.5)
    bake_ao(mil, dist=1.2, lo=0.5)
    bake_ao(souf, dist=0.5, lo=0.6)
    for o in (tl, ml): o.location.y = 0
    for o in (tl, ml): bake_ao(o, dist=0.2, lo=1.0)
    finish([tete, mil, souf, tl, ml], os.path.join(OUT, 'rame.glb'))
    return [tete, mil, souf, tl, ml]

# ============================================================================ 3. GARES
def stair_flight(m, x0, y0, y1, z0, nr, rise, run, dirx=1, mat='mono_beton', tread='mono_sol_quai'):
    """Volée droite montant vers dirx·X : nr marches."""
    for i in range(nr):
        xa = x0 + dirx * i * run; xb = xa + dirx * run
        za = z0 + i * rise
        box2(m, min(xa, xb), max(xa, xb), y0, y1, za, za + rise, tread)
    # limon sous la volée (dalle inclinée)
    xa, xb = x0, x0 + dirx * nr * run
    for (ya, yb) in [(y0, y1)]:
        p = [(xa, ya, z0 - 0.15), (xb, ya, z0 + nr * rise - 0.15), (xb, yb, z0 + nr * rise - 0.15), (xa, yb, z0 - 0.15)]
        m.face(p if dirx < 0 else list(reversed(p)), mat)

def glass_rail(m, a, b, z, h=1.1, post=1.5):
    """Garde-corps vitré de a à b (points au sol (x, y)), main courante en aluminium."""
    a, b = V3((a[0], a[1], z)), V3((b[0], b[1], z)); d = b - a; L = d.length
    n = V3((-d.y, d.x, 0)).normalized() * 0.006
    up = V3((0, 0, h))
    m.face([a + n, b + n, b + n + up, a + n + up], 'mono_vitre')
    m.face([b - n, a - n, a - n + up, b - n + up], 'mono_vitre')
    cyl(m, a + up, b + up, 0.028, 'mono_alu', 6, caps=(False, False))
    k = max(1, int(L / post))
    for i in range(k + 1):
        p = a + d * (i / k); cyl(m, p, p + up, 0.022, 'mono_alu', 6, caps=(False, True))

def tower(m, x0, x1, y0, y1, z_top, levels, nlifts, z_roof):
    """Tour d'accès vitrée : escalier à volées alternées du sol jusqu'à levels[-2] (ou levels[-1]), ascenseurs."""
    # ossature
    for (x, y) in [(x0, y0), (x1, y0), (x0, y1), (x1, y1)]:
        box2(m, x - 0.18, x + 0.18, y - 0.18, y + 0.18, -1.0, z_roof, 'mono_acier_blanc')
    z = 0.0
    while z < z_roof - 1:   # ceintures horizontales tous les 4,5 m
        for (a, b, c_, d) in [(x0, x1, y0, y0), (x0, x1, y1, y1), (x0, x0, y0, y1), (x1, x1, y0, y1)]:
            box2(m, min(a, b) - 0.15, max(a, b) + 0.15, min(c_, d) - 0.12, max(c_, d) + 0.12, z + 3.9, z + 4.1, 'mono_acier_blanc')
        z += 4.5
    # façades vitrées (sauf le côté de la gare, y1, ouvert sur la salle et le quai)
    for (pa, pb) in [((x0, y0), (x1, y0)), ((x1, y0), (x1, y1)), ((x0, y1), (x0, y0))]:
        a = V3((*pa, -1.0)); b = V3((*pb, -1.0)); up = V3((0, 0, z_roof + 0.8))
        n = (b - a).cross(V3((0, 0, 1))).normalized() * 0.01
        m.face([a + n, b + n, b + n + up, a + n + up], 'mono_vitre')
        m.face([b - n, a - n, a - n + up, b - n + up], 'mono_vitre')
    box2(m, x0 - 0.25, x1 + 0.25, y0 - 0.25, y1 + 0.25, z_roof, z_roof + 0.4, 'mono_acier_blanc')   # toit
    box2(m, x0 + 0.3, x1 - 0.3, y0 + 0.3, y1 - 0.3, z_roof - 0.02, z_roof, 'ville_neon_blanc')
    # dalles des paliers d'arrivée
    for zl in levels:
        box2(m, x0, x1, y1 - 3.2, y1, zl - 0.3, zl, 'mono_sol_quai')
    # escalier : volées de 12 marches, deux rangées (y), paliers aux deux bouts (x)
    zs = levels[-2] if len(levels) > 2 else levels[-1]
    nfl = max(2, round(zs / (12 * 0.165))); rise = zs / (nfl * 12); run = 0.28
    ya0, ya1 = y0 + 0.25, y0 + 1.65; yb0, yb1 = y0 + 1.75, y0 + 3.15
    xs0 = x0 + 1.5; xs1 = xs0 + 12 * run
    for f in range(nfl):
        zf = f * 12 * rise
        if f % 2 == 0: stair_flight(m, xs0, ya0, ya1, zf, 12, rise, run, 1)
        else: stair_flight(m, xs1, yb0, yb1, zf, 12, rise, run, -1)
        zl = zf + 12 * rise
        xl = (xs1, xs1 + 1.4) if f % 2 == 0 else (xs0 - 1.4, xs0)
        box2(m, xl[0], xl[1], ya0, yb1, zl - 0.25, zl, 'mono_sol_quai')
    # garde-corps central de l'escalier
    for f in range(nfl):
        zf = f * 12 * rise
        box2(m, xs0, xs1, ya1 + 0.02, yb0 - 0.02, zf + 0.9, zf + 0.9 + 12 * rise, 'mono_alu')
    # ascenseurs : gaines vitrées et cabines éclairées
    lw = 1.9
    for i in range(nlifts):
        lx0 = x1 - 0.3 - (i + 1) * (lw + 0.2); lx1 = lx0 + lw; ly1 = y1 - 3.3; ly0 = ly1 - lw
        for (x, y) in [(lx0, ly0), (lx1, ly0), (lx0, ly1), (lx1, ly1)]:
            box2(m, x - 0.06, x + 0.06, y - 0.06, y + 0.06, 0.0, z_top + 2.6, 'mono_alu')
        zc = levels[(i + 1) % len(levels)]
        box2(m, lx0 + 0.1, lx1 - 0.1, ly0 + 0.1, ly1 - 0.1, zc, zc + 0.12, 'mono_acier_gris')
        box2(m, lx0 + 0.1, lx1 - 0.1, ly0 + 0.1, ly1 - 0.1, zc + 2.3, zc + 2.45, 'ville_fenetre_ascenseur')
        for (pa, pb) in [((lx0, ly0), (lx1, ly0)), ((lx1, ly0), (lx1, ly1)), ((lx0, ly1), (lx0, ly0))]:
            a = V3((*pa, 0.0)); b = V3((*pb, 0.0)); up = V3((0, 0, z_top + 2.6))
            m.face([a, b, b + up, a + up], 'mono_vitre'); m.face([b, a, a + up, b + up], 'mono_vitre')
        box2(m, lx0 - 0.08, lx1 + 0.08, ly0 - 0.08, ly1 + 0.08, z_top + 2.6, z_top + 2.9, 'mono_acier_blanc')
    return nfl

def build_gare(kind):
    city = kind == 'ville'
    m = Mesh('gare_' + kind)
    X = 34.0 if city else 30.0
    # ---------------- quais
    sides = (-1, 1) if city else (-1,)
    hole = {1: (-14.4, -2.4), -1: (6.0, 18.0)} if city else {}
    for sg in sides:
        ya, yb = sorted((sg * EDGE, sg * 6.0))
        segs = [(-X, X)]
        if sg in hole:
            h0, h1 = hole[sg]
            segs = [(-X, h0), (h1, X)]
            ye = sorted((sg * EDGE, sg * 3.45))   # bande de quai le long de la trémie
            box2(m, h0, h1, ye[0], ye[1], PLAT - 0.5, PLAT, 'mono_sol_quai', nseg=4)
            # garde-corps autour de la trémie
            glass_rail(m, (h0, sg * 3.5), (h1, sg * 3.5), PLAT)
        for (a, b) in segs:
            box2(m, a, b, ya, yb, PLAT - 0.5, PLAT, 'mono_sol_quai', nseg=max(1, int((b - a) / 4)))
        # bande d'éveil de vigilance et liseré lumineux de bord de quai
        yt = sorted((sg * (EDGE + 0.15), sg * (EDGE + 0.6)))
        box2(m, -X, X, yt[0], yt[1], PLAT, PLAT + 0.006, 'mono_podotactile', nseg=8)
        ye = sg * (EDGE - 0.004)
        p = [(-X, ye, PLAT - 0.17), (X, ye, PLAT - 0.17), (X, ye, PLAT - 0.09), (-X, ye, PLAT - 0.09)]
        m.face(p if sg < 0 else list(reversed(p)), 'ville_neon_cyan')
        # façades de quai (vitrées, mi-hauteur) avec ouvertures aux portes des voitures
        yb_ = sg * (EDGE + 0.12)
        cuts = sorted([(d - 1.1, d + 1.1) for d in DOORS])
        xs = [-X + 0.5] + [c for ab in cuts for c in ab] + [X - 0.5]
        for i in range(0, len(xs), 2):
            a, b = xs[i], xs[i + 1]
            glass_rail(m, (a, yb_), (b, yb_), PLAT, h=1.25, post=2.2)
            for xe in (a, b):   # potelets lumineux
                box2(m, xe - 0.07, xe + 0.07, yb_ - 0.07, yb_ + 0.07, PLAT, PLAT + 1.35, 'mono_acier_blanc')
                box2(m, xe - 0.072, xe + 0.072, yb_ - 0.072, yb_ + 0.072, PLAT + 1.2, PLAT + 1.3, 'ville_neon_cyan')
        # garde-corps arrière (vitré)
        ybk = sg * 5.55
        segs_b = [(-X, X)] if not sg < 0 else [(-X, -4.6), (4.6, X)]
        for (a, b) in segs_b: glass_rail(m, (a, ybk), (b, ybk), PLAT, h=1.2, post=2.0)
        for xe in (-X, X):   # bouts de quai
            glass_rail(m, (xe, sg * (EDGE + 0.15)), (xe, sg * 5.55), PLAT, h=1.2)
        # poutres longitudinales sous les quais
        for yy in (sg * 2.0, sg * 5.2):
            box2(m, -X, X, yy - 0.18, yy + 0.18, HB, PLAT - 0.5, 'mono_acier_blanc', nseg=6)
        # bancs
        for xb in ([-26, -14, 14, 26] if city else [-20, -4, 12]):
            if sg in hole and hole[sg][0] - 1 < xb < hole[sg][1] + 1: continue
            yy = sg * 4.85
            box2(m, xb - 1.0, xb + 1.0, yy - 0.25, yy + 0.25, PLAT + 0.42, PLAT + 0.48, 'mono_alu')
            for xl in (xb - 0.8, xb + 0.8):
                box2(m, xl - 0.04, xl + 0.04, yy - 0.2, yy + 0.2, PLAT, PLAT + 0.42, 'mono_acier_gris')
            box2(m, xb - 1.0, xb + 1.0, sg * 5.08 - 0.03, sg * 5.08 + 0.03, PLAT + 0.48, PLAT + 0.9, 'mono_alu')
    # ---------------- ossature : traverses sous la poutre, poteaux
    ymax = 6.6 if city else 6.2
    y_lo = -ymax; y_hi = ymax if city else -0.5
    for x in range(-int(X) + 2, int(X) - 1, 8):
        box2(m, x - 0.2, x + 0.2, (y_lo if city else -6.2), (y_hi if city else -1.2), HB - 0.65, HB, 'mono_acier_blanc')
    colx = [-24, -8, 8, 24] if city else [-24, -12, 0, 12, 24]
    coly = (-6.4, 6.4) if city else (-6.0,)
    for x in colx:
        for y in coly:
            cyl(m, (x, y, -3.0), (x, y, HB - 0.65), 0.36, 'mono_acier_blanc', 14)
            cyl(m, (x, y, 0.0), (x, y, 0.5), 0.46, 'mono_beton', 14)
            cyl(m, (x, y, 2.4), (x, y, 2.55), 0.37, 'ville_neon_cyan', 14, caps=(False, False))
    if not city:   # consoles sous le quai unique
        for x in colx:
            box2(m, x - 0.2, x + 0.2, -6.2, -1.6, HB - 0.65, PLAT - 0.5, 'mono_acier_blanc')
    # ---------------- auvent
    if city:
        R0, Z0, Z1 = 6.9, 30.4, 33.4   # demi-portée, naissance et faîte de la voûte
        arc = [(R0 * math.cos(PI * (1 - i / 12)), Z0 + (Z1 - Z0) * math.sin(PI * i / 12)) for i in range(13)]
        xs = list(range(-32, 33, 8))
        for x in xs:   # arcs (fermes) et poteaux
            for i in range(12):
                (ya, za), (yb, zb) = arc[i], arc[i + 1]
                d = V3((0, yb - ya, zb - za)).normalized(); nrm = V3((0, -d.z, d.y))
                box_seg = [V3((x, ya, za)), V3((x, yb, zb))]
                cyl(m, box_seg[0] - nrm * 0.12, box_seg[1] - nrm * 0.12, 0.13, 'mono_acier_blanc', 6, caps=(False, False))
                # réglette lumineuse sous l'arc
                a, b = box_seg[0] - nrm * 0.26, box_seg[1] - nrm * 0.26
                m.face([a + V3((-0.05, 0, 0)), b + V3((-0.05, 0, 0)), b + V3((0.05, 0, 0)), a + V3((0.05, 0, 0))], 'ville_neon_blanc')
            for sg in (-1, 1):
                if not (sg < 0 and abs(x) < 5):
                    cyl(m, (x, sg * 5.8, PLAT), (x, sg * 5.8, Z0), 0.14, 'mono_acier_blanc', 10)
        # couverture vitrée (dépolie) et rives pleines
        for i in range(12):
            (ya, za), (yb, zb) = arc[i], arc[i + 1]
            m.face([(-35, ya, za), (-35, yb, zb), (35, yb, zb), (35, ya, za)][::-1], 'mono_vitre_toit')
        arcz = lambda y: Z0 + (Z1 - Z0) * math.sqrt(max(0.0, 1 - (y / R0) ** 2))
        for sg in (-1, 1):   # bandeaux de rive (porte-enseignes) et éclairage des quais
            ys = sg * 7.0
            box2(m, -35.3, 35.3, ys - 0.25, ys + 0.25, Z0 - 0.75, Z0 + 0.35, 'mono_acier_blanc', nseg=8)
            box2(m, -35.0, 35.0, sg * 6.0 - 0.12, sg * 6.0 + 0.12, Z0 - 0.5, Z0 - 0.38, 'mono_acier_blanc', nseg=8)
            p = [(-35, sg * 6.0 - 0.1, Z0 - 0.505), (35, sg * 6.0 - 0.1, Z0 - 0.505), (35, sg * 6.0 + 0.1, Z0 - 0.505), (-35, sg * 6.0 + 0.1, Z0 - 0.505)]
            m.face(p[::-1], 'ville_neon_blanc')
            for xc in (-17.5, 17.5):   # nom de la gare sur les rives, côté rue
                quad_sign(m, (xc, sg * 7.29, Z0 - 0.2), 8.0, 1.0, (0, sg, 0), (0, 0), back=None)
        for xe in (-35.0, 35.0):   # rives des pignons
            for i in range(12):
                (ya, za), (yb, zb) = arc[i], arc[i + 1]
                cyl(m, (xe, ya, za), (xe, yb, zb), 0.16, 'mono_acier_blanc', 6, caps=(False, False))
        # panneaux suspendus
        for sg in (-1, 1):
            for xc in (-24, 24) + ((0,) if sg < 0 else (8,)):
                quad_sign(m, (xc, sg * 5.25, 29.6), 4.8, 0.6, (0, -sg, 0), (0, 0))
                for dx in (-2.0, 2.0):
                    cyl(m, (xc + dx, sg * 5.25, 29.95), (xc + dx, sg * 5.25, arcz(5.25) - 0.25), 0.012, 'mono_alu', 4, caps=(False, False))
            for xc, cell in ((-31.5, (0, 1)), (31.5, (1, 0)), (-16.5 if sg > 0 else 16.5, (1, 1))):
                for dn in (-1, 1):
                    quad_sign(m, (xc + dn * 0.05, sg * 3.6, 30.0), 3.2, 0.4, (dn, 0, 0), cell, depth=0.04, back='mono_acier_gris' if dn > 0 else None)
                for dy in (-1.4, 1.4):
                    cyl(m, (xc, sg * 3.6 + dy, 30.2), (xc, sg * 3.6 + dy, arcz(3.6 + dy * sg) - 0.25), 0.012, 'mono_alu', 4, caps=(False, False))
            quad_sign(m, (-21 if sg > 0 else 21, sg * 5.5, PLAT + 1.65), 3.6, 0.45, (0, -sg, 0), (0, 2), depth=0.04)
    else:
        # auvent simple au-dessus du quai : toiture plate légèrement inclinée, poteaux, rive porte-enseigne
        Za, Zb = 31.0, 30.75
        for x in range(-30, 31, 6):
            cyl(m, (x, -5.75, PLAT), (x, -5.75, Za - 0.2), 0.12, 'mono_acier_blanc', 10)
            box2(m, x - 0.1, x + 0.1, -6.2, -1.9, Zb - 0.35, Za - 0.05, 'mono_acier_blanc')
        box2(m, -31, 31, -6.3, -1.8, Za - 0.05, Za + 0.15, 'mono_acier_blanc', nseg=8)
        p = [(-31, -6.3, Za - 0.055), (31, -6.3, Za - 0.055), (31, -1.8, Za - 0.055), (-31, -1.8, Za - 0.055)]
        m.face(p[::-1], 'mono_acier_blanc')
        p = [(-30.5, -3.8, Za - 0.06), (30.5, -3.8, Za - 0.06), (30.5, -3.6, Za - 0.06), (-30.5, -3.6, Za - 0.06)]
        m.face(p[::-1], 'ville_neon_blanc')
        for sg in (-1, 1):
            quad_sign(m, (0, -6.33 if sg < 0 else -1.77, Za + 0.05), 6.4, 0.8, (0, sg, 0), (0, 0), back=None)
        for xc in (-15, 15):
            quad_sign(m, (xc, -4.2, 29.7), 4.0, 0.5, (0, 1, 0), (0, 0))
            for dx in (-1.7, 1.7):
                cyl(m, (xc + dx, -4.2, 30.0), (xc + dx, -4.2, Za - 0.06), 0.012, 'mono_alu', 4, caps=(False, False))
        # paroi coupe-vent vitrée à l'arrière du quai
        for x in range(-30, 30, 6):
            a = V3((x, -5.62, PLAT)); b = V3((x + 6, -5.62, PLAT)); up = V3((0, 0, Za - 0.3 - PLAT))
            m.face([a, b, b + up, a + up], 'mono_vitre'); m.face([b, a, a + up, b + up], 'mono_vitre')
        quad_sign(m, (-8, -5.5, PLAT + 1.65), 3.6, 0.45, (0, 1, 0), (0, 2), depth=0.04)
        quad_sign(m, (8, -5.5, PLAT + 1.65), 3.6, 0.45, (0, 1, 0), (0, 1), depth=0.04)
    # ---------------- salle d'échanges (ville) et tour d'accès (côté −y)
    if city:
        ZM = 21.8
        cx0, cx1, cy0, cy1 = -16.0, 16.0, -6.6, 6.6
        box2(m, cx0, cx1, cy0, cy1, ZM - 0.45, ZM, 'mono_sol_quai', nseg=8)                    # plancher
        box2(m, cx0, cx1, cy0, cy1, HB - 0.95, HB - 0.7, 'mono_acier_blanc', nseg=8)           # plafond
        box2(m, cx0 + 0.5, cx1 - 0.5, cy0 + 0.5, cy1 - 0.5, HB - 0.97, HB - 0.95, 'mono_acier_blanc', nseg=4)
        for yl in (-3.5, 0.0, 3.5):
            box2(m, cx0 + 1, cx1 - 1, yl - 0.08, yl + 0.08, HB - 0.99, HB - 0.97, 'ville_neon_blanc')
        for (pa, pb) in [((cx0, cy0), (cx0, cy1)), ((cx1, cy1), (cx1, cy0)), ((cx0, cy1), (cx1, cy1)),
                         ((cx1, cy0), (4.6, cy0)), ((-4.6, cy0), (cx0, cy0))]:
            a = V3((*pa, ZM)); b = V3((*pb, ZM)); d = b - a
            n = d.cross(V3((0, 0, 1))).normalized()
            up = V3((0, 0, HB - 0.95 - ZM))
            m.face([a + n * 0.01, b + n * 0.01, b + n * 0.01 + up, a + n * 0.01 + up], 'mono_vitre')
            m.face([b - n * 0.01, a - n * 0.01, a - n * 0.01 + up, b - n * 0.01 + up], 'mono_vitre')
            k = max(1, int(d.length / 2.0))
            for i in range(k + 1):
                p = a + d * (i / k); box2(m, p.x - 0.05, p.x + 0.05, p.y - 0.05, p.y + 0.05, ZM, HB - 0.95, 'mono_alu')
            # soubassement plein
            m.face([a + n * 0.02, b + n * 0.02, b + n * 0.02 + V3((0, 0, 0.6)), a + n * 0.02 + V3((0, 0, 0.6))], 'mono_acier_blanc')
        # sous-face de la salle : bandeau lumineux de rive
        for sg in (-1, 1):
            p = [(cx0, sg * 6.55, ZM - 0.46), (cx1, sg * 6.55, ZM - 0.46), (cx1, sg * 6.25, ZM - 0.46), (cx0, sg * 6.25, ZM - 0.46)]
            m.face(p if sg > 0 else p[::-1], 'ville_neon_cyan')
        # portillons de contrôle
        for i in range(13):
            yg = -5.4 + i * 0.9
            box2(m, -0.5, 0.5, yg - 0.1, yg + 0.1, ZM, ZM + 1.0, 'mono_acier_gris')
            box2(m, 0.48, 0.52, yg - 0.08, yg + 0.08, ZM + 0.85, ZM + 0.95, 'ville_neon_cyan')
        # escaliers de la salle vers les quais (trémies)
        for sg in (-1, 1):
            h0, h1 = hole[sg]
            nr = 32; rise = (PLAT - ZM) / nr; run = (h1 - h0 - 2.4) / nr
            ys = sorted((sg * 3.6, sg * 5.45))
            if sg > 0: stair_flight(m, h0 + 2.4, ys[0], ys[1], ZM, nr, rise, run, 1)
            else: stair_flight(m, h1 - 2.4, ys[0], ys[1], ZM, nr, rise, run, -1)
            # ascenseur salle → quai, au pied de la trémie
            lx = (h0 + 0.2, h0 + 2.1) if sg > 0 else (h1 - 2.1, h1 - 0.2)
            for (x, y) in [(lx[0], ys[0]), (lx[1], ys[0]), (lx[0], ys[1]), (lx[1], ys[1])]:
                box2(m, x - 0.05, x + 0.05, y - 0.05, y + 0.05, ZM, PLAT + 2.6, 'mono_alu')
            for (pa, pb) in [((lx[0], ys[0]), (lx[1], ys[0])), ((lx[1], ys[1]), (lx[0], ys[1]))]:
                a = V3((*pa, ZM)); b = V3((*pb, ZM)); up = V3((0, 0, PLAT + 2.6 - ZM))
                m.face([a, b, b + up, a + up], 'mono_vitre'); m.face([b, a, a + up, b + up], 'mono_vitre')
            box2(m, lx[0], lx[1], ys[0], ys[1], PLAT + 2.6, PLAT + 2.8, 'mono_acier_blanc')
            box2(m, lx[0] + 0.1, lx[1] - 0.1, ys[0] + 0.1, ys[1] - 0.1, PLAT + 2.3, PLAT + 2.42, 'ville_fenetre_ascenseur')
        quad_sign(m, (0, -6.65, ZM + 2.9), 6.4, 0.8, (0, -1, 0), (0, 0), back=None)
        quad_sign(m, (0, 6.65, ZM + 2.9), 6.4, 0.8, (0, 1, 0), (0, 0), back=None)
        quad_sign(m, (cx0 - 0.02, 0, ZM + 2.9), 4.0, 0.5, (-1, 0, 0), (1, 0), back=None)
        quad_sign(m, (cx1 + 0.02, 0, ZM + 2.9), 4.0, 0.5, (1, 0, 0), (1, 0), back=None)
        # tour d'accès
        tx0, tx1, ty0, ty1 = -4.5, 4.5, -16.5, -6.6
        nfl = tower(m, tx0, tx1, ty0, ty1, PLAT, [0.0, ZM, PLAT], 2, PLAT + 3.2)
        box2(m, tx0, tx1, -6.6, -5.55, PLAT - 0.5, PLAT, 'mono_sol_quai')   # passerelle tour → quai
        quad_sign(m, (tx1 + 0.03, -10.4, 9.0), 4.8, 0.6, (1, 0, 0), (1, 0), back=None)
        quad_sign(m, (tx0 - 0.03, -10.4, 9.0), 4.8, 0.6, (-1, 0, 0), (1, 0), back=None)
    else:
        tx0, tx1, ty0, ty1 = -3.5, 3.5, -15.4, -6.4
        nfl = tower(m, tx0, tx1, ty0, ty1, PLAT, [0.0, PLAT, PLAT], 1, PLAT + 3.0)
        box2(m, tx0, tx1, -6.4, -5.55, PLAT - 0.5, PLAT, 'mono_sol_quai')
        quad_sign(m, (tx1 + 0.03, -9.5, 9.0), 4.0, 0.5, (1, 0, 0), (1, 0), back=None)
    # entrée de la tour (marquise, enseigne) : pièce à part, origine au pied de la façade (0, ty0, 0), que life.js pose
    # à la hauteur du terrain (la gare, elle, reste calée sur la voie : à Sous-Bois le sol monte de 1,7 à 4,6 m sous la tour)
    e = Mesh(f'gare_{kind}_entree')
    W, D, H = (3.5, 3.0, 3.6) if city else (3.0, 2.5, 3.4)
    box2(e, -W, W, -D, 0.0, H, H + 0.25, 'mono_acier_blanc')
    box2(e, -W + 0.2, W - 0.2, -D + 0.2, -0.2, H - 0.02, H, 'ville_neon_blanc')
    for x in (-W + 0.2, W - 0.2): cyl(e, (x, -D + 0.2, -0.5), (x, -D + 0.2, H), 0.09, 'mono_acier_blanc', 8)
    quad_sign(e, (0, -0.05, H + 2.0), 6.4 if city else 4.8, 0.8 if city else 0.6, (0, -1, 0), (0, 0), back=None)
    box2(e, -1.6, 1.6, -0.12, 0.0, 0.0, 2.6, 'mono_alu')        # portes vitrées : cadre
    box2(e, -1.5, 1.5, -0.14, -0.12, 0.05, 2.5, 'mono_rame_noir')
    return m.build(smooth_angle=30), e.build(smooth_angle=30), ty0

def build_esplanade():
    m = Mesh('gare_ville_esplanade')
    X0, X1, Y0, Y1 = -60.0, 60.0, -40.0, 7.0
    # dallage en carreaux de 4 m (sommets assez serrés pour l'occlusion de la tour)
    nx, ny = 30, 12
    for i in range(nx):
        for j in range(ny):
            xa = X0 + (X1 - X0) * i / nx; xb = X0 + (X1 - X0) * (i + 1) / nx
            ya = Y0 + (Y1 - Y0) * j / ny; yb = Y0 + (Y1 - Y0) * (j + 1) / ny
            m.face([(xa, ya, 0.06), (xb, ya, 0.06), (xb, yb, 0.06), (xa, yb, 0.06)], 'mono_dalle')
    for (a, b, c_, d) in [((X0, Y0), (X1, Y0), 1, 0), ((X1, Y1), (X0, Y1), 1, 0), ((X0, Y1), (X0, Y0), 1, 0), ((X1, Y0), (X1, Y1), 1, 0)]:
        m.face([(a[0], a[1], -0.6), (b[0], b[1], -0.6), (b[0], b[1], 0.06), (a[0], a[1], 0.06)], 'mono_beton')
    # lignes lumineuses incrustées menant à l'entrée de la tour
    for xl in (-2.6, 2.6):
        m.face([(xl - 0.06, Y0 + 0.5, 0.065), (xl + 0.06, Y0 + 0.5, 0.065), (xl + 0.06, -19.8, 0.065), (xl - 0.06, -19.8, 0.065)], 'ville_neon_cyan')
    for yl in (-24.0, -34.0):
        m.face([(X0 + 4, yl - 0.05, 0.065), (X1 - 4, yl - 0.05, 0.065), (X1 - 4, yl + 0.05, 0.065), (X0 + 4, yl + 0.05, 0.065)], 'ville_neon_cyan')
    # candélabres
    for x in range(-52, 53, 16):
        for y in (-20.0, -36.0):
            if abs(x) < 6 and y > -22: continue
            cyl(m, (x, y, 0.06), (x, y, 6.5), 0.08, 'mono_acier_blanc', 8, r2=0.06)
            box2(m, x - 0.7, x + 0.7, y - 0.12, y + 0.12, 6.5, 6.62, 'mono_acier_blanc')
            box2(m, x - 0.65, x + 0.65, y - 0.09, y + 0.09, 6.48, 6.5, 'ville_neon_blanc')
            cyl(m, (x, y, 0.06), (x, y, 0.5), 0.2, 'mono_beton', 10)
    # bancs de pierre et bornes
    for x in (-40, -24, 24, 40):
        for y in (-28.0,):
            box2(m, x - 2.5, x + 2.5, y - 0.4, y + 0.4, 0.06, 0.5, 'mono_beton')
    for x in range(-58, 59, 4):
        cyl(m, (x, Y0 + 0.4, 0.06), (x, Y0 + 0.4, 0.95), 0.1, 'mono_acier_blanc', 8)
        cyl(m, (x, Y0 + 0.4, 0.8), (x, Y0 + 0.4, 0.86), 0.102, 'ville_neon_cyan', 8, caps=(False, False))
    # totem (nom vertical)
    tx, ty = 9.0, -21.0
    box2(m, tx - 0.6, tx + 0.6, ty - 0.35, ty + 0.35, 0.06, 7.0, 'mono_acier_blanc')
    for sg in (-1, 1):
        quad_sign(m, (tx, ty + sg * 0.36, 3.6), 5.6, 0.7, (0, sg, 0), (0, 0), rot=True, back=None, depth=0.0)
    return m.build(smooth_angle=30)

def build_gare_far(kind, src):
    """Version lointaine : volumes simples (quais, auvent, tour, salle), mêmes matériaux."""
    city = kind == 'ville'
    m = Mesh(src.name + '_loin')
    X = 34.0 if city else 30.0
    for sg in ((-1, 1) if city else (-1,)):
        ya, yb = sorted((sg * EDGE, sg * 5.6))
        box2(m, -X, X, ya, yb, PLAT - 0.5, PLAT, 'mono_sol_quai')
        p = [(-X, sg * (EDGE - 0.004), PLAT - 0.17), (X, sg * (EDGE - 0.004), PLAT - 0.17), (X, sg * (EDGE - 0.004), PLAT - 0.09), (-X, sg * (EDGE - 0.004), PLAT - 0.09)]
        m.face(p if sg < 0 else p[::-1], 'ville_neon_cyan')
        box2(m, -X, X, sg * 5.5 - 0.02, sg * 5.5 + 0.02, PLAT, PLAT + 1.2, 'mono_vitre')
    for x in ([-24, -8, 8, 24] if city else [-24, -12, 0, 12, 24]):
        for y in ((-6.4, 6.4) if city else (-6.0,)):
            box2(m, x - 0.35, x + 0.35, y - 0.35, y + 0.35, -3.0, HB - 0.65, 'mono_acier_blanc')
    if city:
        box2(m, -35, 35, -7.2, 7.2, 30.2, 31.2, 'mono_acier_blanc')
        loft(m, [(-35, [(-6.9, 31.2), (6.9, 31.2), (0, 33.4)]), (35, [(-6.9, 31.2), (6.9, 31.2), (0, 33.4)])], 'mono_vitre_toit')
        box2(m, -16, 16, -6.6, 6.6, 21.35, 25.3, 'mono_vitre')
        box2(m, -16, 16, -6.6, 6.6, 21.35, 21.8, 'mono_acier_blanc')
        box2(m, -4.5, 4.5, -16.5, -6.6, 0, PLAT + 3.6, 'mono_vitre')
        box2(m, -4.6, 4.6, -16.6, -6.5, PLAT + 3.2, PLAT + 3.6, 'mono_acier_blanc')
        for sg in (-1, 1):
            quad_sign(m, (0, sg * 7.29, 30.2), 8.0, 1.0, (0, sg, 0), (0, 0), back=None)
    else:
        box2(m, -31, 31, -6.3, -1.8, 30.95, 31.15, 'mono_acier_blanc')
        box2(m, -3.5, 3.5, -15.4, -6.4, 0, PLAT + 3.4, 'mono_vitre')
        box2(m, -3.6, 3.6, -15.5, -6.3, PLAT + 3.0, PLAT + 3.4, 'mono_acier_blanc')
        for x in range(-30, 31, 6): box2(m, x - 0.1, x + 0.1, -5.85, -5.65, PLAT, 31.0, 'mono_acier_blanc')
    return m.build(smooth_angle=30)

ENTREE = {}
def build_gares():
    out = []
    for kind in ('ville', 'campagne'):
        g, ent, ty0 = build_gare(kind)
        ENTREE[kind] = ty0
        objs = [g, ent]
        if kind == 'ville':
            e = build_esplanade(); objs.append(e)
        far = build_gare_far(kind, g)
        far.location.y = 400
        # la poutre traverse la gare : elle participe à l'occlusion
        occ = []
        m = Mesh('occ'); prism(m, beam_profile(), -40, 40, 'mono_beton', nseg=1); po = m.build()
        occ.append(po)
        bake_ao(g, occluders=tuple(occ), dist=3.0, lo=0.55)
        ent.location.y = ty0; bake_ao(ent, occluders=(g,), dist=2.0, lo=0.6); ent.location.y = 0
        if kind == 'ville':
            bake_ao(e, occluders=(g,), dist=12.0, lo=0.6)
        far.location.y = 0
        bake_ao(far, dist=0.1, lo=1.0)
        bpy.data.objects.remove(po)
        finish(objs + [far], os.path.join(OUT, f'gare_{kind}.glb'))
        out += objs + [far]
    return out

# ============================================================================ exécution
TIMES = {}
t = time.time(); VOIE = build_voie(); TIMES['voie'] = round(time.time() - t, 1)
t = time.time(); RAMES = build_rames(); TIMES['rames'] = round(time.time() - t, 1)
t = time.time(); GARES = build_gares(); TIMES['gares'] = round(time.time() - t, 1)
log('BILAN', {'device': DEVICE, 'qualite': Q, 'triangles': {k: v for k, v in STATS.items() if not k.endswith('.glb')},
              'poids_ko': {k: v for k, v in STATS.items() if k.endswith('.glb')}, 'temps_s': TIMES,
              'total_s': round(time.time() - T_START, 1)})

# ---------------------------------------------------------------- rendus de contrôle
if PREV:
    os.makedirs(PREV, exist_ok=True)
    for o in scene.objects: o.hide_render = o.name.endswith('_loin')
    # une scène d'exposition : gare de ville, voie de part et d'autre, une rame à quai, une rame en ligne
    poutre, pied, fut, tete = VOIE
    for k in range(-4, 5):
        p = poutre.copy(); scene.collection.objects.link(p); p.location.x = k * LSEG + LSEG / 2
        xs = k * LSEG
        if abs(xs) > 40:
            for src in (pied, tete):
                o = src.copy(); scene.collection.objects.link(o); o.location = (xs, 0, 0)
            f = fut.copy(); scene.collection.objects.link(f); f.location = (xs, 0, 3.6); f.scale.z = 23.4 - 3.6
    for o in (poutre, pied, tete, fut): o.hide_render = True
    tete_c, mil_c, souf_c = RAMES[0], RAMES[1], RAMES[2]
    def train_at(x0, y=0.0):
        for c in range(4):
            xc = x0 - (c - 1.5) * CAR_SP
            src = tete_c if c in (0, 3) else mil_c
            o = src.copy(); scene.collection.objects.link(o); o.location = (xc, y, CAR_Z)
            if c == 3: o.rotation_euler.z = PI
            if c < 3:
                s_ = souf_c.copy(); scene.collection.objects.link(s_); s_.location = (xc - CAR_SP / 2, y, CAR_Z)
    train_at(0.0)
    train_at(-150.0)
    for o in (tete_c, mil_c, souf_c): o.hide_render = True
    for o in GARES:
        if o.name.startswith('gare_campagne'): o.location.x = 400
        if o.name.endswith('_entree'): o.location.y = ENTREE[o.name.split('_')[1]]
    try: scene.world.use_nodes = True
    except Exception: pass
    wn = scene.world.node_tree.nodes
    bg = wn.get('Background') or wn.new('ShaderNodeBackground')
    if not any(l.to_node.type == 'OUTPUT_WORLD' for l in scene.world.node_tree.links):
        out = wn.get('World Output') or wn.new('ShaderNodeOutputWorld'); scene.world.node_tree.links.new(bg.outputs[0], out.inputs[0])
    bg.inputs['Color'].default_value = (0.35, 0.38, 0.42, 1); bg.inputs['Strength'].default_value = 0.6
    sun = bpy.data.lights.new('soleil', 'SUN'); sun.energy = 3.5; sun.angle = math.radians(2)
    so = bpy.data.objects.new('soleil', sun); scene.collection.objects.link(so); so.rotation_euler = (math.radians(40), math.radians(20), math.radians(130))
    gnd = bpy.data.meshes.new('sol'); gnd.from_pydata([(-600, -300, -0.01), (600, -300, -0.01), (600, 300, -0.01), (-600, 300, -0.01)], [], [(0, 1, 2, 3)])
    go = bpy.data.objects.new('sol', gnd); scene.collection.objects.link(go)
    gm = bpy.data.materials.new('sol'); gm.use_nodes = True; gm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.18, 0.18, 0.17, 1); gnd.materials.append(gm)
    cam = bpy.data.cameras.new('cam'); cam.clip_start = 0.1; cam.clip_end = 3000
    co = bpy.data.objects.new('cam', cam); scene.collection.objects.link(co); scene.camera = co
    scene.render.resolution_x, scene.render.resolution_y = (960, 600) if Q != 'complet' else (1440, 900)
    scene.cycles.samples = 24 if Q != 'complet' else 96; scene.cycles.use_denoising = True
    scene.view_settings.view_transform = 'AgX'
    def shot(name, loc, tgt, lens=28):
        co.location = loc; d = V3(tgt) - V3(loc); co.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler(); cam.lens = lens
        scene.render.filepath = os.path.join(PREV, name + '.png'); t = time.time(); bpy.ops.render.render(write_still=True); log(f'rendu {name} : {time.time() - t:.0f} s')
    shot('gare_ville', (-48, -46, 14), (0, -4, 26), 24)
    shot('gare_quai', (-30, 4.6, PLAT + 1.65), (10, 2.0, PLAT + 1.2), 22)
    shot('rame', (-160, -14, 31), (-140, 0, 28.5), 30)
    shot('rame_interieur', (-138.5, 6, CAR_Z + 1.6), (-141, 0, CAR_Z + 1.3), 24)
    shot('voie', (-250, -60, 18), (-80, 0, 24), 35)
    shot('gare_campagne', (360, -40, 12), (400, -4, 27), 26)
log('terminé')
