# ============================================================================
#  Monorail de l'anneau : voie, pylônes, rames et gares, en style propre et net
#  (le contrepoint de la ville sale, voir docs/ville-cyberpunk.md § 1 et § 7).
#
#  blender -b --factory-startup -P blender/monorail.py -- <racine du dépôt> [dossier de rendus]
#      MONO_Q=bas (défaut) : occlusion cuite à 8 échantillons, pour itérer ; MONO_Q=complet : 128 échantillons.
#      MONO_SEUL=voie|rame|gares : ne construit et n'exporte que cette partie (les rendus montrent ce qui existe).
#
#  Sorties (modeles/ville/monorail/, glTF binaire Draco, sans image) :
#    voie.glb           poutre (tronçon de C/316 m entre deux pylônes), pylone_pied, pylone_fut (hauteur 1, étiré),
#                       pylone_tete
#    rame.glb           rame_tete (nez vers +X), rame_milieu, rame_soufflet, rame_porte (un vantail), quai_portillon,
#                       rame_tete_loin, rame_milieu_loin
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
DOORS = [-17.95, -10.25, -3.85, 3.85, 10.25, 17.95]   # portes d'une rame arrêtée (x en gare)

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
    ('mono_podotactile', 0xe2cf7c, 0.6), ('mono_rame_caisse', 0xc9cfd2, 0.28, 0.3), ('mono_rame_noir', 0x1b2025, 0.4, 0.3),
    ('mono_rame_accent', 0x14525f, 0.35, 0.3), ('mono_rame_interieur', 0xdfe2e3, 0.5), ('mono_rame_sol', 0x56616b, 0.7),
    ('mono_rame_siege', 0x2f6f7d, 0.85), ('mono_caoutchouc', 0x2a2e32, 0.9), ('mono_bois', 0xb98a5a, 0.55), ('mono_feuille', 0x4f7a35, 0.7),
]: pmat(*args)
pmat('mono_vitre', 0xbcd6de, 0.05, 0.0, alpha=0.25)
pmat('mono_vitre_rame', 0x27353d, 0.05, 0.0, alpha=0.45)
pmat('mono_vitre_toit', 0xdfe9ec, 0.2, 0.0, alpha=0.4)
for name, col, k in [('ville_neon_blanc', (1, 0.96, 0.9, 1), 6), ('ville_neon_cyan', (0.25, 0.85, 1, 1), 6),
                     ('ville_neon_rouge', (1, 0.08, 0.05, 1), 6), ('ville_neon_ambre', (1, 0.55, 0.12, 1), 5),
                     ('ville_neon_signaletique', (0.9, 0.95, 1, 1), 2), ('ville_neon_ecran', (0.2, 0.6, 0.8, 1), 1.5), ('ville_neon_horaire', (0.9, 0.6, 0.2, 1), 1.0), ('ville_fenetre_rame', (1, 0.92, 0.8, 1), 4),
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
    if cell is None: u0, u1, v0, v1 = 0, 1, 0, 1   # planche entière (tableau des départs)
    else: cu, cv = cell; u0, u1 = cu / 2, (cu + 1) / 2; v0, v1 = 1 - (cv + 1) / 4, 1 - cv / 4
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
# Rame automatique (sans cabine) : le nez est un salon panoramique. Baies de portes découpées dans la caisse ; les vantaux
# (rame_porte) sont des pièces à part que life.js fait coulisser. z = 0 au sommet de la poutre (+0,04) ; plancher à 0,25.
PORTES = [-3.2, 3.2]                 # milieu des baies d'une voiture ; une tête n'a que la première
DEMI_BAIE, LINTEAU, PLANCHER = 0.7, 2.30, 0.25
# demi-profil (côté +y) jusqu'au bas des vitres, et matériau de chaque arête
BAS = [(0.0, -0.02), (0.68, -0.02), (0.68, -1.10), (0.73, -1.15), (1.32, -1.15), (1.45, -1.02), (1.515, -0.70), (1.53, 0.24),
       (1.535, 0.50), (1.54, 0.78), (1.54, 0.84), (1.54, 0.90), (1.515, 0.98)]
BAS_M = ['mono_rame_noir'] * 6 + ['mono_rame_accent', 'mono_rame_accent', 'mono_rame_caisse', 'mono_rame_caisse', 'ville_neon_cyan', 'mono_rame_noir']
I_SEUIL = 7
VITRE_HAUT = (1.445, 2.14)
TOIT = [(1.40 * max(0.0, math.cos(a)) ** (2 / 2.35), LINTEAU + 0.97 * math.sin(a) ** (2 / 2.35)) for a in [PI / 2 * i / 28 for i in range(29)]]
HAUT = [BAS[-1], VITRE_HAUT] + TOIT
HAUT_L = [0.0]
for _a, _b in zip(HAUT, HAUT[1:]): HAUT_L.append(HAUT_L[-1] + math.dist(_a, _b))
U_VIT, U_LIN, U_FIN = HAUT_L[1], HAUT_L[2], HAUT_L[-1]
def sur_haut(u):
    for i in range(len(HAUT) - 1):
        if u <= HAUT_L[i + 1] + 1e-9:
            k = (u - HAUT_L[i]) / (HAUT_L[i + 1] - HAUT_L[i]); a, b = HAUT[i], HAUT[i + 1]
            return (a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k)
    return HAUT[-1]
def adouci(a, b, x): x = min(1, max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x)
NG, NR = 4, 7                        # arêtes du vitrage et du toit
Z_NEZ = 0.36                         # hauteur de la pointe
FY = lambda t: math.sqrt(max(0.0, 1 - t ** 3.0)); FZ = lambda t: max(0.0, 1 - t ** 2.3) ** 0.62

def section(t=0.0, dedans=0.0):
    """Demi-section à la fraction t du nez (0 : caisse). Sur le nez, le vitrage remonte vers le toit en visière."""
    uv = U_VIT + (U_FIN * 0.86 - U_VIT) * adouci(0.0, 0.62, t); ul = uv + (U_LIN - U_VIT)
    P = list(BAS) + [sur_haut(uv * i / NG) for i in range(1, NG + 1)] + [sur_haut(ul)] + [sur_haut(ul + (U_FIN - ul) * i / NR) for i in range(1, NR + 1)]
    if t > 0:
        fy, fz = FY(t), FZ(t); jupe = max(0.0, 1 - (t / 0.75) ** 2); out = []
        for i, (y, z) in enumerate(P):
            if 1 < i < 7: z = -0.02 + (z + 0.02) * jupe
            y = y * fy if i not in (1, 2, 3) else y * (1 if t <= 0.75 else fy / FY(0.75))
            out.append((y, Z_NEZ + (z - Z_NEZ) * fz))
        P = out
    if dedans: P = [(y * (1 - dedans), Z_NEZ + (z - Z_NEZ) * (1 - dedans)) for y, z in P]
    return P
N_BAS = len(BAS) - 1                 # arêtes : N_BAS basses, NG de vitre, 1 de linteau, NR de toit
def matiere(j, vitre): return BAS_M[j] if j < N_BAS else vitre if j < N_BAS + NG else 'mono_rame_noir' if j == N_BAS + NG else 'mono_rame_caisse'

def coque(m, anneaux, matf, envers=False):
    """Peau entre des demi-sections successives, des deux côtés. matf(i, j) : matériau, ou None pour un jour."""
    for i, ((xa, A_), (xb, B_)) in enumerate(zip(anneaux, anneaux[1:])):
        per = 0.0
        for j in range(len(A_) - 1):
            q = per + math.dist(A_[j], A_[j + 1]); mat = matf(i, j)
            if mat:
                uvs = [(xa, per), (xa, q), (xb, q), (xb, per)]
                D = [(xa, *A_[j]), (xa, *A_[j + 1]), (xb, *B_[j + 1]), (xb, *B_[j])]; G = [(x, -y, z) for x, y, z in D]
                m.face(D[::-1] if envers else D, mat, uvs[::-1] if envers else uvs); m.face(G if envers else G[::-1], mat, uvs if envers else uvs[::-1])
            per = q

def flanc(z):
    """y du flanc extérieur à la hauteur z (du seuil au linteau)."""
    L = BAS[I_SEUIL:] + [VITRE_HAUT, (1.40, LINTEAU)]
    for a, b in zip(L, L[1:]):
        if z <= b[1]: return a[0] + (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1])
    return L[-1][0]
def bande(m, xa, xb, za, zb, mat, sg, d=0.008, deux=False, uvs=None):
    """Applique posée sur le flanc, à d de la caisse ; deux : visible aussi de l'intérieur."""
    Z = [za] + [z for _, z in BAS[I_SEUIL:] + [VITRE_HAUT] if za + 1e-3 < z < zb - 1e-3] + [zb]
    for a, b in zip(Z, Z[1:]):
        for s in ((d, -d) if deux else (d,)):
            p = [(xa, sg * (flanc(a) + s), a), (xb, sg * (flanc(a) + s), a), (xb, sg * (flanc(b) + s), b), (xa, sg * (flanc(b) + s), b)]
            if uvs and sg > 0: p = [p[1], p[0], p[3], p[2]]; m.face(p, mat, uvs)
            elif uvs: m.face(p, mat, uvs)
            else: m.face(p[::-1] if (sg > 0) == (s > 0) else p, mat)

def ecran(cu, r, rows=2):
    """Case de la planche des écrans de bord (life.js) : ligne r, entre cu[0] et cu[1] en largeur."""
    return [(cu[0], 1 - (r + 1) / rows), (cu[1], 1 - (r + 1) / rows), (cu[1], 1 - r / rows), (cu[0], 1 - r / rows)]

def cloison(m, x, vers, mat='mono_rame_interieur', dehors=False):
    """Bout de voiture : toute la section, percée du passage d'intercirculation (±0,62, jusqu'à 2,20)."""
    P = section(); tour = [P[1]] + P[I_SEUIL - 1:]; tour = tour + [(-y, z) for y, z in reversed(tour[:-1])]
    def perce(p):
        c = (0.0, 1.22); dy, dz = p[0] - c[0], p[1] - c[1]; k = min(0.62 / abs(dy) if abs(dy) > 1e-6 else 1e9, 0.98 / abs(dz) if abs(dz) > 1e-6 else 1e9)
        return (c[0] + dy * k, c[1] + dz * k)
    n = len(tour)
    for i in range(n):
        a, b = tour[i], tour[(i + 1) % n]; q = [(x, *a), (x, *b), (x, *perce(b)), (x, *perce(a))]
        m.face(q if vers > 0 else q[::-1], mat)
    if dehors:
        for sg in (-1, 1):
            q = [(x, sg * y, z) for y, z in (P[1], P[2], P[3], P[4], P[5], P[6])]
            m.face(q if (sg > 0) == (vers > 0) else q[::-1], 'mono_rame_noir')

def siege(m, x, sg, teinte):
    """Place assise : coque moulée d'un seul tenant, assise à 0,45 m du plancher."""
    P = [(1.405, 1.15), (1.365, 1.18), (1.315, 1.14), (1.255, 0.82), (1.205, 0.725), (1.06, 0.70), (0.97, 0.70), (0.935, 0.675), (0.955, 0.64), (1.10, 0.635),
         (1.25, 0.64), (1.335, 0.73), (1.40, 1.08)]
    if sg < 0: P = [(-y, z) for y, z in reversed(P)]
    c = (sum(p[0] for p in P) / len(P), sum(p[1] for p in P) / len(P)); r = lambda k: [(c[0] + (y - c[0]) * k, c[1] + (z - c[1]) * k) for y, z in P]
    loft(m, [(x - 0.24, r(0.93)), (x - 0.215, P), (x + 0.215, P), (x + 0.24, r(0.93))], 'mono_rame_siege', tint=teinte)

PLAFOND = [(1.40, 2.12), (1.345, 2.28), (1.24, 2.37), (1.06, 2.44), (0.82, 2.48), (0.68, 2.49), (0.54, 2.49), (0.32, 2.455), (0.0, 2.445)]
PLAF_M = ['mono_rame_interieur'] * 5 + ['ville_fenetre_rame', 'mono_rame_interieur', 'mono_bois']

def build_car(name, end, far=False):
    m = Mesh(name)
    vitre = 'ville_fenetre_rame_loin' if far else 'mono_vitre_rame'
    x0 = -LC / 2; x1 = LC / 2 - (NOSE if end else 0); portes = PORTES[:1] if end else PORTES
    # ---- caisse : les travées de porte restent ouvertes du seuil au linteau
    coupes = sorted({x0, x1} | {d + s * DEMI_BAIE for d in portes for s in (-1, 1)}); X = []
    for a, b in zip(coupes, coupes[1:]):
        n = 1 if far else max(1, round((b - a) / 1.4)); X += [a + (b - a) * i / n for i in range(n)]
    X.append(x1); S = section()
    baie = lambda i: not far and any(abs((X[i] + X[i + 1]) / 2 - d) < DEMI_BAIE for d in portes)
    coque(m, [(x, S) for x in X], lambda i, j: None if baie(i) and I_SEUIL <= j <= N_BAS + NG else matiere(j, vitre))
    T_ = [0.985 * math.sin(PI / 2 * i / (6 if far else 18)) for i in range((6 if far else 18) + 1)]
    nez = [(x1 + NOSE * t, section(t)) for t in T_]
    if end:
        # nez : visière vitrée continue ; le jonc lumineux devient blanc, et une ligne rouge le double (life.js allume l'un ou l'autre)
        def mn(i, j):
            t = (T_[i] + T_[i + 1]) / 2
            if t > 0.42 and j == 9: return 'ville_neon_rouge'
            if t > 0.42 and j == 10: return 'ville_neon_blanc'
            v = 'mono_rame_noir' if far or t > 0.95 else vitre
            return matiere(j, v) if j < N_BAS + NG or t < 0.36 else 'mono_rame_noir' if t < T_BR else v
        T_BR = next(t for t in T_ if t > 0.40); coque(m, nez, mn)
        xb, P = nez[-1]; bout = P + [(-y, z) for y, z in reversed(P[1:-1])]; m.face([(xb, *p) for p in bout], 'mono_rame_noir')
    if far:
        for x, v in ([(x0, -1)] if end else [(x0, -1), (x1, 1)]):
            P = S + [(-y, z) for y, z in reversed(S[1:-1])]; q = [(x, *p) for p in P]; m.face(q if v > 0 else q[::-1], 'mono_rame_caisse')
        return m.build()
    for x, v in ([(x0, -1)] if end else [(x0, -1), (x1, 1)]): cloison(m, x, v, 'mono_rame_noir', dehors=True); cloison(m, x - v * 0.10, -v)

    # ---- dehors : meneaux, encadrements de porte, afficheurs, joints de jupe, toit
    for sg in (-1, 1):
        for a, b in [(x0 + 0.02, portes[0] - DEMI_BAIE)] + ([(portes[0] + DEMI_BAIE, x1)] if end else [(portes[0] + DEMI_BAIE, portes[1] - DEMI_BAIE), (portes[1] + DEMI_BAIE, x1 - 0.02)]):
            n = max(1, round((b - a) / 1.55))
            for i in range(1, n): xm = a + (b - a) * i / n; bande(m, xm - 0.03, xm + 0.03, 0.98, 2.14, 'mono_rame_noir', sg, deux=True)
            for xm in (a + 0.10, b - 0.10) if not (end and b == x1) else (a + 0.10,): bande(m, xm - 0.10, xm + 0.10, 0.98, 2.14, 'mono_rame_noir', sg, deux=True)
        for d in portes:
            for s in (-1, 1):   # montants de la baie : tranche de la caisse
                xe = d + s * DEMI_BAIE; Z = [z for _, z in BAS[I_SEUIL:]] + [2.14, LINTEAU]
                for za, zb in zip(Z, Z[1:]):
                    q = [(xe, sg * flanc(za), za), (xe, sg * (flanc(za) - 0.12), za), (xe, sg * (flanc(zb) - 0.12), zb), (xe, sg * flanc(zb), zb)]
                    m.face(q if (s < 0) == (sg > 0) else q[::-1], 'mono_rame_noir')
                bande(m, xe + (0 if s > 0 else -0.05), xe + (0.05 if s > 0 else 0), 0.24, LINTEAU, 'mono_rame_noir', sg, 0.006)
                box(m, (xe + s * 0.17, sg * 1.545, 1.06 - 0.28), (0.07, 0.02, 0.10), 'ville_neon_cyan')            # bouton d'ouverture
            q = [(d - DEMI_BAIE, sg * 1.40, LINTEAU), (d + DEMI_BAIE, sg * 1.40, LINTEAU), (d + DEMI_BAIE, sg * 1.28, LINTEAU), (d - DEMI_BAIE, sg * 1.28, LINTEAU)]
            m.face(q if sg > 0 else q[::-1], 'mono_rame_noir')
            q = [(d - DEMI_BAIE, sg * 1.56, 0.245), (d + DEMI_BAIE, sg * 1.56, 0.245), (d + DEMI_BAIE, sg * 1.40, 0.252), (d - DEMI_BAIE, sg * 1.40, 0.252)]
            m.face(q[::-1] if sg > 0 else q, 'mono_alu')                                                           # seuil
            bande(m, d + 0.95, d + 2.25, 1.90, 2.10, 'ville_neon_ecran', sg, 0.012, uvs=ecran((0.0, 1.0), 1, 2))      # destination
        x = x0 + 0.55
        while x < x1 - 0.3:   # panneaux de jupe
            if all(abs(x - d) > DEMI_BAIE + 0.1 for d in portes):
                q = [(x - 0.008, sg * 1.519, -0.70), (x + 0.008, sg * 1.519, -0.70), (x + 0.008, sg * 1.534, 0.22), (x - 0.008, sg * 1.534, 0.22)]
                m.face(q[::-1] if sg > 0 else q, 'mono_rame_noir')
            x += 1.1
        for k in range(6):    # ouïes de ventilation
            xq = x0 + 0.75 + k * 0.11; q = [(xq, sg * 1.525, -0.45), (xq + 0.05, sg * 1.525, -0.45), (xq + 0.05, sg * 1.529, -0.05), (xq, sg * 1.529, -0.05)]
            m.face(q[::-1] if sg > 0 else q, 'mono_rame_noir')
    # carénage de toit : une seule forme fuselée, dessus noir et ouïes
    xa, xb = x0 + 0.35, (x1 + 0.2) if end else x1 - 0.35
    def car(k, h): return [(-0.80 * k, 3.02), (0.80 * k, 3.02), (0.76 * k, 3.02 + 0.40 * h), (0.60 * k, 3.02 + 0.49 * h), (-0.60 * k, 3.02 + 0.49 * h), (-0.76 * k, 3.02 + 0.40 * h)]
    R = [(xa, car(0.86, 0.45)), (xa + 0.5, car(0.98, 0.9)), (xa + 1.0, car(1, 1)), (xb - (2.4 if end else 1.0), car(1, 1)), (xb - (1.2 if end else 0.5), car(0.95, 0.86)), (xb, car(0.80, 0.42))]
    loft(m, R, ['mono_rame_caisse', 'mono_rame_caisse', 'mono_rame_caisse', 'mono_rame_noir', 'mono_rame_caisse', 'mono_rame_caisse'], capmat='mono_rame_caisse')
    for xc in ((-3.4, 3.0) if not end else (-3.4,)):
        for g in range(9): box(m, (xc - 0.8 + g * 0.2, 0, 3.515), (0.06, 1.0, 0.02), 'mono_acier_gris')

    # ---- dedans
    xi0, xi1 = x0 + 0.10, x1 if end else x1 - 0.10
    box2(m, xi0, xi1, -1.47, 1.47, 0.10, PLANCHER, 'mono_rame_sol', nseg=6)
    for d in portes:   # plateformes : sol clair et seuil contrasté
        m.face([(d - 0.95, -1.38, 0.254), (d + 0.95, -1.38, 0.254), (d + 0.95, 1.38, 0.254), (d - 0.95, 1.38, 0.254)], 'mono_rame_interieur', tint=0.42)
        for sg in (-1, 1): box2(m, d - 0.68, d + 0.68, sg * 1.30 - 0.05, sg * 1.30 + 0.05, 0.254, 0.259, 'mono_podotactile')
    XI = [x for x in X if xi0 < x < xi1]; XI = [xi0] + XI + [xi1]
    porte_en = lambda i: any(abs((XI[i] + XI[i + 1]) / 2 - d) < DEMI_BAIE for d in portes)
    ch = [(x, PLAFOND) for x in XI]
    coque(m, ch, lambda i, j: None if j == 0 and porte_en(i) else PLAF_M[j], envers=True)
    mur = [(1.46, PLANCHER), (1.46, 0.86), (1.505, 0.965)]
    coque(m, [(x, mur) for x in XI], lambda i, j: None if porte_en(i) else 'mono_rame_interieur', envers=True)
    libres = [(xi0 + 0.20, portes[0] - 1.0)] + ([(portes[0] + 1.0, x1 - 0.95)] if end else [(portes[0] + 1.0, portes[1] - 1.0), (portes[1] + 1.0, xi1 - 0.20)])
    k = 0
    for a, b in libres:
        n = int((b - a) / 0.52); xs = [(a + b) / 2 + (i - (n - 1) / 2) * 0.52 for i in range(n)]
        for sg in (-1, 1):
            for x in xs: siege(m, x, sg, (1.0, 0.72, 0.86)[(k := k + 1) % 3])
            y = sg * 1.30; box2(m, xs[0] - 0.24, xs[-1] + 0.24, y - 0.10, y + 0.10, 0.50, 0.635, 'mono_alu')
            box2(m, xs[0] - 0.24, xs[-1] + 0.24, sg * 1.42 - 0.03, sg * 1.42 + 0.03, 0.27, 0.50, 'mono_rame_noir')
            cyl(m, (a - 0.1, sg * 0.70, 2.12), (b + 0.1, sg * 0.70, 2.12), 0.017, 'mono_alu', 8)       # main courante et poignées
            for xh in (a, (a + b) / 2, b): cyl(m, (xh, sg * 0.70, 2.12), (xh, sg * 0.74, 2.49), 0.012, 'mono_alu', 6, caps=(False, False))
            for i, x in enumerate(xs):
                if i % 2: continue
                box(m, (x, sg * 0.70, 2.02), (0.028, 0.008, 0.22), 'mono_rame_noir')
                for dx, dz, lx, lz in ((0, 0.055, 0.11, 0.018), (0, -0.055, 0.13, 0.022), (-0.055, 0, 0.018, 0.11), (0.055, 0, 0.018, 0.11)): box(m, (x + dx, sg * 0.70, 1.86 + dz), (lx, 0.018, lz), 'mono_acier_blanc')
    for d in portes:   # barre centrale et paravents vitrés au bord des places
        cyl(m, (d, 0, PLANCHER), (d, 0, 2.45), 0.019, 'mono_alu', 10, caps=(False, False)); cyl(m, (d, 0, PLANCHER), (d, 0, PLANCHER + 0.03), 0.05, 'mono_alu', 10)
        for s in (-1, 1):
            for sg in (-1, 1):
                x = d + s * 0.93; cyl(m, (x, sg * 0.90, PLANCHER), (x, sg * 0.90, 2.47), 0.017, 'mono_alu', 8, caps=(False, False))
                m.face([(x, sg * 0.92, 0.42), (x, sg * 1.45, 0.42), (x, sg * 1.45, 1.62), (x, sg * 0.92, 1.62)], 'mono_vitre')
                for z in (0.42, 1.62): cyl(m, (x, sg * 0.90, z), (x, sg * 1.45, z), 0.010, 'mono_alu', 6, caps=(False, False))
        for sg in (-1, 1):   # plan de ligne au-dessus de la porte
            a, b = (1.325, 2.275), (1.10, 2.405); q = [(d + 0.62, sg * a[0], a[1]), (d - 0.62, sg * a[0], a[1]), (d - 0.62, sg * b[0], b[1]), (d + 0.62, sg * b[0], b[1])]
            q = [(x, y - sg * 0.02, z - 0.012) for x, y, z in q]
            if sg < 0: q = [q[1], q[0], q[3], q[2]]
            m.face(q, 'ville_neon_ecran', ecran((0, 1), 0, 2))
    if end:   # salon panoramique : doublage du nez, plancher, tablette de proue
        D = [(x1 + NOSE * t, section(t, 0.035)) for t in T_]; f = next(i for i, t in enumerate(T_) if t > 0.90)
        coque(m, D[:f + 1], lambda i, j: None if j < I_SEUIL or N_BAS <= j < N_BAS + NG or (j >= N_BAS and T_[i] > T_BR - 0.01) else 'mono_rame_interieur', envers=True)
        for sg in (-1, 1): box2(m, x1 - 0.05, x1 + 0.05, sg * 1.475 - 0.035, sg * 1.475 + 0.035, PLANCHER, 0.99, 'mono_rame_noir'); box2(m, x1 - 0.05, x1 + 0.05, sg * 1.385 - 0.06, sg * 1.385 + 0.06, 0.99, 2.36, 'mono_rame_noir')
        H = section(0, 0.035)[N_BAS + NG + 1:]; C_ = PLAFOND[1:]   # retombée entre le plafond et le nez
        for (a, b), (c, e) in zip(zip(C_, C_[1:]), zip(H, H[1:])):
            for sg in (-1, 1): q = [(x1, sg * a[0], a[1]), (x1, sg * b[0], b[1]), (x1, sg * e[0], e[1]), (x1, sg * c[0], c[1])]; m.face(q if sg < 0 else q[::-1], 'mono_rame_interieur')
        g = next(i for i, t in enumerate(T_) if t > 0.76); Y = [p[1][I_SEUIL][0] for p in D]
        for i in range(g): m.face([(D[i][0], -Y[i], PLANCHER), (D[i + 1][0], -Y[i + 1], PLANCHER), (D[i + 1][0], Y[i + 1], PLANCHER), (D[i][0], Y[i], PLANCHER)], 'mono_rame_sol')
        zt = D[g][1][N_BAS][1] - 0.02; yg = D[g][1][N_BAS][0]
        m.face([(D[g][0], yg, PLANCHER), (D[g][0], -yg, PLANCHER), (D[g][0], -yg, zt), (D[g][0], yg, zt)], 'mono_rame_interieur')
        for i in range(g, f): ya, yb = D[i][1][N_BAS][0], D[i + 1][1][N_BAS][0]; m.face([(D[i][0], -ya, zt), (D[i + 1][0], -yb, zt), (D[i + 1][0], yb, zt), (D[i][0], ya, zt)], 'mono_bois')
        cyl(m, (D[g][0] - 0.12, -yg * 0.9, 1.02), (D[g][0] - 0.12, yg * 0.9, 1.02), 0.018, 'mono_alu', 8)
        for sg in (-1, 0, 1): cyl(m, (D[g][0] - 0.12, sg * yg * 0.85, PLANCHER), (D[g][0] - 0.12, sg * yg * 0.85, 1.02), 0.014, 'mono_alu', 6, caps=(False, False))
    return m.build()

def build_porte():
    """Un vantail (côté +y), centré en x : life.js en pose deux par baie, tournés d'un demi-tour de l'autre côté."""
    m = Mesh('rame_porte'); W, e = 0.346, 0.042
    Z = [0.262, 0.50, 0.78, 0.84, 0.90, 0.98, 2.10, 2.292]; M = ['mono_rame_accent', 'mono_rame_caisse', 'mono_rame_caisse', 'ville_neon_cyan', 'mono_rame_noir', 'V', 'mono_rame_noir']
    Y = [flanc(z) + 0.012 for z in Z]
    for i, mat in enumerate(M):
        (ya, za), (yb, zb) = (Y[i], Z[i]), (Y[i + 1], Z[i + 1])
        for xa, xb, mt in ([(-W, -W + 0.075, 'mono_rame_noir'), (-W + 0.075, W - 0.075, 'mono_vitre_rame'), (W - 0.075, W, 'mono_rame_noir')] if mat == 'V' else [(-W, W, mat)]):
            m.face([(xb, ya, za), (xa, ya, za), (xa, yb, zb), (xb, yb, zb)], mt)
            if mt != 'mono_vitre_rame': m.face([(xa, ya - e, za), (xb, ya - e, za), (xb, yb - e, zb), (xa, yb - e, zb)], 'mono_rame_interieur' if mat != 'V' else mt)
        for x, s in ((-W, -1), (W, 1)):
            q = [(x, ya, za), (x, ya - e, za), (x, yb - e, zb), (x, yb, zb)]; m.face(q if s < 0 else q[::-1], 'mono_rame_noir')
    m.face([(-W, Y[-1], Z[-1]), (-W, Y[-1] - e, Z[-1]), (W, Y[-1] - e, Z[-1]), (W, Y[-1], Z[-1])], 'mono_rame_noir')
    return m.build()

def build_portillon():
    """Portillon de quai (un vantail de 1,10 m), dans le plan y = 0 ; coulisse derrière la façade fixe."""
    m = Mesh('quai_portillon'); W = 0.545
    m.face([(W, 0, 0.12), (-W, 0, 0.12), (-W, 0, 1.12), (W, 0, 1.12)], 'mono_vitre')
    box2(m, -W, W, -0.018, 0.018, 0.03, 0.14, 'mono_alu'); box2(m, -W, W, -0.022, 0.022, 1.10, 1.17, 'mono_alu')
    for s in (-1, 1): box2(m, s * W - 0.02, s * W + 0.02, -0.018, 0.018, 0.03, 1.17, 'mono_alu')
    box2(m, -W, W, -0.024, 0.024, 1.125, 1.145, 'ville_neon_cyan')
    return m.build()

def build_bellows():
    m = Mesh('rame_soufflet')
    w = 0.47
    for i in range(10):
        x = -w + 2 * w * i / 10; r = lambda k: rrect(1.34 if k % 2 else 1.42, 1.44 if k % 2 else 1.50, 0.40, 4, 0, 1.52)
        loft(m, [(x, r(i)), (x + 2 * w / 10, r(i + 1))], 'mono_caoutchouc', caps=(False, False))
    loft(m, [(-w, rrect(0.66, 1.0, 0.1, 2, 0, 1.22)), (w, rrect(0.66, 1.0, 0.1, 2, 0, 1.22))], 'mono_caoutchouc', caps=(False, False))   # couloir
    box2(m, -w - 0.06, w + 0.06, -0.60, 0.60, 0.235, 0.255, 'mono_rame_sol')
    return m.build(smooth_angle=30)

def build_rames():
    tete = build_car('rame_tete', True); mil = build_car('rame_milieu', False); souf = build_bellows(); po = build_porte(); pq = build_portillon()
    tl = build_car('rame_tete_loin', True, far=True); ml = build_car('rame_milieu_loin', False, far=True)
    objs = [tete, mil, souf, po, pq, tl, ml]
    for i, o in enumerate(objs): o.location.y = 50 * i   # hors du champ des cuissons
    bake_ao(tete, dist=1.2, lo=0.45)
    bake_ao(mil, dist=1.2, lo=0.45)
    bake_ao(souf, dist=0.5, lo=0.6)
    for o in (po, pq): bake_ao(o, dist=0.2, lo=0.8)
    for o in (tl, ml): bake_ao(o, dist=0.2, lo=1.0)
    for o in objs: o.location.y = 0
    finish(objs, os.path.join(OUT, 'rame.glb'))
    return objs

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
    if zs == z_top:   # l'escalier débouche au niveau du quai : passage entre son palier et celui de la gare
        box2(m, x0 + 0.1, xs0, yb1, y1 - 3.2, zs - 0.3, zs, 'mono_sol_quai'); glass_rail(m, (xs0, yb1), (xs0, y1 - 3.2), zs, h=1.1)
    else:             # ville : passerelle entre le dernier palier (côté xs1) et la salle, à gauche des ascenseurs
        xp = x0 + 4.2; yp = yb1 + 1.35
        box2(m, x0 + 0.1, xs1 + 1.4, yb1, yp, zs - 0.3, zs, 'mono_sol_quai'); box2(m, x0 + 0.1, xp, yp, y1 - 3.2, zs - 0.3, zs, 'mono_sol_quai')
        glass_rail(m, (xs1 + 1.4, y0 + 0.25), (xs1 + 1.4, yp), zs, h=1.1); glass_rail(m, (xs1 + 1.4, yp), (xp, yp), zs, h=1.1); glass_rail(m, (xs1, yb1), (x0 + 0.1, yb1), zs, h=1.1)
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
        if i == 0:          # rez-de-chaussée : accès au sous-sol, opaque, ouvert côté gare ; les voyageurs y passent (voyageurs.js)
            for (xa, xb, ya, yb) in [(lx0 - 0.08, lx0 + 0.08, ly0 - 0.08, ly1), (lx1 - 0.08, lx1 + 0.08, ly0 - 0.08, ly1), (lx0 - 0.08, lx1 + 0.08, ly0 - 0.08, ly0 + 0.08)]:
                box2(m, xa, xb, ya, yb, 0.0, 2.75, 'mono_acier_gris')
            box2(m, lx0 - 0.08, lx1 + 0.08, ly0 - 0.08, ly1, 2.75, 2.95, 'mono_acier_gris')
            box2(m, lx0 + 0.1, lx1 - 0.1, ly1 - 0.02, ly1 + 0.03, 2.45, 2.55, 'ville_neon_cyan')
        for zl in (levels[1:] if i == 0 else levels):   # portes palières
            box2(m, lx0 + 0.06, lx1 - 0.06, ly1 - 0.05, ly1 + 0.05, zl, zl + 2.5, 'mono_acier_gris')
            for s_ in (-1, 1): xm = (lx0 + lx1) / 2 + s_ * 0.31; box2(m, xm - 0.30, xm + 0.30, ly1 + 0.05, ly1 + 0.07, zl + 0.02, zl + 2.15, 'mono_alu')
            box2(m, (lx0 + lx1) / 2 - 0.3, (lx0 + lx1) / 2 + 0.3, ly1 + 0.05, ly1 + 0.07, zl + 2.25, zl + 2.33, 'ville_neon_cyan')
        zc = levels[(i + 1) % len(levels)]
        box2(m, lx0 + 0.1, lx1 - 0.1, ly0 + 0.1, ly1 - 0.1, zc, zc + 0.12, 'mono_acier_gris')
        box2(m, lx0 + 0.1, lx1 - 0.1, ly0 + 0.1, ly1 - 0.1, zc + 2.3, zc + 2.45, 'ville_fenetre_ascenseur')
        for (pa, pb) in [((lx0, ly0), (lx1, ly0)), ((lx1, ly0), (lx1, ly1)), ((lx0, ly1), (lx0, ly0))]:
            a = V3((*pa, 0.0)); b = V3((*pb, 0.0)); up = V3((0, 0, z_top + 2.6))
            m.face([a, b, b + up, a + up], 'mono_vitre'); m.face([b, a, a + up, b + up], 'mono_vitre')
        box2(m, lx0 - 0.08, lx1 + 0.08, ly0 - 0.08, ly1 + 0.08, z_top + 2.6, z_top + 2.9, 'mono_acier_blanc')
    return nfl

import random
def plante(m, x, y, z, r, h, n, graine):
    """Touffe de longues feuilles arquées (géométrie, sans texture ; matériau à deux faces)."""
    al = random.Random(graine)
    for _ in range(n):
        a = al.uniform(0, TAU); rb = r * 0.45 * al.random() ** 0.5; b = al.uniform(0, TAU); H = h * al.uniform(0.55, 1.0); d = r * al.uniform(0.35, 1.15); w = al.uniform(0.022, 0.05) * (0.6 + h)
        o = V3((x + rb * math.cos(b), y + rb * math.sin(b), z)); dr = V3((math.cos(a), math.sin(a), 0)); la = V3((-dr.y, dr.x, 0)); t = al.uniform(0.55, 1.25)
        P = [(o + dr * d * k ** 1.7 + V3((0, 0, H * math.sin(min(1.0, k) * PI * 0.62) / math.sin(PI * 0.5))), w * wk) for k, wk in ((0, 0.6), (0.35, 1.0), (0.7, 0.8), (1.0, 0.06))]
        for (p, wp), (q, wq) in zip(P, P[1:]): m.face([p - la * wp, p + la * wp, q + la * wq, q - la * wq], 'mono_feuille', tint=t)

def jardiniere(m, x, y, z, lx, ly, h, graine, haut=0.75):
    up = RY(-PI / 2); f = lambda a, b, r: [(q, -p) for (p, q) in rrect(a, b, r, 4)]; M = T(x, y, 0) @ up
    A_, B_ = f(lx / 2 - 0.05, ly / 2 - 0.05, 0.12), f(lx / 2, ly / 2, 0.16)
    loft(m, [(z, A_), (z + 0.06, A_), (z + 0.07, B_), (z + h, B_)], 'mono_acier_gris', caps=(False, False), M=M)
    C_ = f(lx / 2 - 0.05, ly / 2 - 0.05, 0.12); loft(m, [(z + h, B_), (z + h + 0.001, C_), (z + h - 0.06, C_)], 'mono_alu', caps=(False, False), M=M)
    loft(m, [(z + h - 0.07, C_), (z + h - 0.06, C_)], 'mono_rame_sol', caps=(False, True), M=M, tint=0.45)
    n = max(1, round(lx / 0.55))
    for i in range(n): plante(m, x + (i - (n - 1) / 2) * lx / n, y, z + h - 0.06, min(ly, 0.8) * 0.62, haut * (0.8 + 0.4 * ((i * 7 + graine) % 5) / 4), 30, graine * 31 + i)

def banc(m, x, y, z, sg, L=2.0):
    """Banc à lattes de bois, dossier du côté sg, piètement d'aluminium."""
    for k in range(5): yy = y - sg * (0.21 - k * 0.095); box2(m, x - L / 2, x + L / 2, yy - 0.04, yy + 0.04, z + 0.425 - 0.006 * k, z + 0.455 - 0.006 * k, 'mono_bois', tint=(1, 0.86, 0.95, 0.8, 0.92)[k])
    for k in range(3): zz = z + 0.58 + k * 0.105; yy = y + sg * (0.255 + k * 0.03); box2(m, x - L / 2, x + L / 2, yy - 0.014, yy + 0.014, zz - 0.043, zz + 0.043, 'mono_bois', tint=(0.9, 1, 0.84)[k])
    for xl in (x - L / 2 + 0.3, x + L / 2 - 0.3):
        a = [(xl, y - sg * 0.2, z), (xl, y - sg * 0.22, z + 0.41), (xl, y + sg * 0.2, z + 0.40), (xl, y + sg * 0.33, z + 0.86)]
        for p, q in zip(a, a[1:]): cyl(m, p, q, 0.022, 'mono_alu', 8)
        cyl(m, (xl, y + sg * 0.2, z), a[2], 0.022, 'mono_alu', 8)
    for xa in (x - L / 2 + 0.02, x + L / 2 - 0.02, x): box2(m, xa - 0.015, xa + 0.015, y - 0.2, y + 0.24, z + 0.60, z + 0.625, 'mono_alu'); cyl(m, (xa, y - sg * 0.18, z + 0.45), (xa, y - sg * 0.18, z + 0.61), 0.012, 'mono_alu', 6, caps=(False, False))

def totem(m, x, y, z, sg):
    """Borne d'information du quai : plan de ligne et départs, tournée vers la voie ; bouton d'appel."""
    box2(m, x - 0.36, x + 0.36, y - 0.06, y + 0.06, z, z + 2.15, 'mono_rame_noir'); box2(m, x - 0.40, x - 0.36, y - 0.07, y + 0.07, z, z + 2.2, 'mono_alu'); box2(m, x + 0.36, x + 0.40, y - 0.07, y + 0.07, z, z + 2.2, 'mono_alu')
    quad_sign(m, (x, y - sg * 0.065, z + 1.78), 0.66, 0.165, (0, -sg, 0), None, mat='ville_neon_horaire', back=None, depth=0)
    quad_sign(m, (x, y - sg * 0.065, z + 1.50), 0.66, 0.0825, (0, -sg, 0), (0, 2), back=None, depth=0)
    quad_sign(m, (x, y - sg * 0.065, z + 1.36), 0.66, 0.0825, (0, -sg, 0), (1, 3), back=None, depth=0)
    box2(m, x - 0.05, x + 0.05, y - sg * 0.07 - 0.012, y - sg * 0.07 + 0.012, z + 1.05, z + 1.15, 'ville_neon_ambre'); box2(m, x - 0.36, x + 0.36, y - 0.065, y + 0.065, z + 2.08, z + 2.11, 'ville_neon_cyan')

def corbeille(m, x, y, z): cyl(m, (x, y, z + 0.04), (x, y, z + 0.82), 0.19, 'mono_acier_gris', 16); cyl(m, (x, y, z + 0.82), (x, y, z + 0.86), 0.20, 'mono_alu', 16); cyl(m, (x, y, z + 0.861), (x, y, z + 0.865), 0.11, 'mono_rame_noir', 12); cyl(m, (x, y, z), (x, y, z + 0.04), 0.15, 'mono_rame_noir', 12)

# mobilier du quai, repris par voyageurs.js (BANCS) : abscisses des bancs, jardinières, bornes et corbeilles, par genre et par côté
MOBILIER = {('ville', -1): ([-26, -13, 26], [-30.5, -20, -8.6, 21.5, 30.5], [-17, 23.8], [-10.6, 28]), ('ville', 1): ([-26, 13, 26], [-30.5, -20, 8.6, 20, 30.5], [-17.5, 17], [-28, 10.6]),
            ('campagne', -1): ([-20, -9, 12], [-26.5, -14.5, 7.4, 18, 26.5], [-5.6, 21], [-11, 14])}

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
        # façades de quai (vitrées, mi-hauteur) ; les portillons mobiles (quai_portillon) sont posés par life.js
        yb_ = sg * (EDGE + 0.12)
        cuts = sorted([(d - 1.1, d + 1.1) for d in DOORS])
        xs = [-X + 0.5] + [c for ab in cuts for c in ab] + [X - 0.5]
        for i in range(0, len(xs), 2):
            a, b = xs[i], xs[i + 1]
            glass_rail(m, (a, yb_), (b, yb_), PLAT, h=1.25, post=2.2)
            box2(m, a, b, yb_ - 0.03, yb_ + 0.03, PLAT, PLAT + 0.10, 'mono_alu', nseg=max(1, int((b - a) / 4)))
            for xe in (a, b):   # montants lumineux
                if abs(xe) > X - 1: continue
                P = rrect(0.055, 0.075, 0.03, 2); up = T(xe, yb_, PLAT) @ RY(-PI / 2); H_ = [(q, -p) for p, q in P]
                loft(m, [(0, H_), (1.24, H_)], 'mono_alu', caps=(False, False), M=up); loft(m, [(1.24, H_), (1.32, H_)], 'ville_neon_cyan', caps=(False, False), M=up); loft(m, [(1.32, H_), (1.35, H_)], 'mono_alu', caps=(False, True), M=up)
        # sol : bande sombre au fond, frise le long de la voie, marquages d'attente (on monte sur les côtés, on descend au milieu)
        zs = PLAT + 0.004
        def plat(P, mat, tint=1.0): P = [(x, sg * y, zs) for x, y in P]; m.face(P if sg > 0 else P[::-1], mat, tint=tint)
        for x in range(-int(X), int(X), 4):
            if sg in hole and hole[sg][0] - 4 < x < hole[sg][1]: continue
            plat([(x + 0.01, 4.35), (x + 3.99, 4.35), (x + 3.99, 5.5), (x + 0.01, 5.5)], 'mono_sol_quai', 0.55)
        for d in DOORS:
            plat([(d - 1.35, 2.22), (d + 1.35, 2.22), (d + 1.35, 3.35), (d - 1.35, 3.35)], 'mono_sol_quai', 0.72); zs += 0.003
            for s_ in (-1, 1):
                plat(sorted([(d + s_ * 0.72, 2.3), (d + s_ * 0.76, 2.3)]) + sorted([(d + s_ * 0.76, 3.25), (d + s_ * 0.72, 3.25)], reverse=True), 'mono_acier_blanc')
                q = [(d + s_ * 1.02, 2.45), (d + s_ * 1.18, 2.72), (d + s_ * 1.02, 2.66), (d + s_ * 0.86, 2.72)]; plat(q if s_ > 0 else q[::-1], 'mono_acier_blanc')   # on monte
            plat([(d, 3.1), (d - 0.18, 2.8), (d, 2.87), (d + 0.18, 2.8)], 'ville_neon_cyan'); zs -= 0.003                                            # on descend
        bx, jx, tx_, cx_ = MOBILIER[(kind, sg)]
        for xb in bx: banc(m, xb, sg * 4.85, PLAT, sg)
        for i, xb in enumerate(jx): jardiniere(m, xb, sg * 5.0, PLAT, 1.7, 0.62, 0.52, 7 + i * 3 + (sg > 0))
        for xb in tx_: totem(m, xb, sg * 5.05, PLAT, sg)
        for xb in cx_: corbeille(m, xb, sg * 5.05, PLAT)
        # garde-corps arrière (vitré)
        ybk = sg * 5.55
        segs_b = [(-X, X)] if not sg < 0 else [(-X, -4.6), (4.6, X)]
        for (a, b) in segs_b: glass_rail(m, (a, ybk), (b, ybk), PLAT, h=1.2, post=2.0)
        for xe in (-X, X):   # bouts de quai
            glass_rail(m, (xe, sg * (EDGE + 0.15)), (xe, sg * 5.55), PLAT, h=1.2)
        # poutres longitudinales sous les quais
        for yy in (sg * 2.0, sg * 5.2):
            box2(m, -X, X, yy - 0.18, yy + 0.18, HB, PLAT - 0.5, 'mono_acier_blanc', nseg=6)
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
        NA = 22; pt = lambda k, e=0.0: (-(R0 - e) * math.cos(PI * k / NA), Z0 + (Z1 - Z0 - e) * math.sin(PI * k / NA))
        arcz = lambda y: Z0 + (Z1 - Z0) * math.sqrt(max(0.0, 1 - (y / R0) ** 2))
        for x in range(-32, 33, 8):   # fermes : caissons cintrés, épais aux naissances et fins au faîte ; filet de lumière en sous-face
            for k in range(NA):
                e0, e1 = (0.16 + 0.30 * abs(1 - 2 * q / NA) ** 1.6 for q in (k, k + 1)); A0, A1, B0, B1 = pt(k), pt(k + 1), pt(k, e0), pt(k + 1, e1); w = 0.09
                for q, mat in (([(x - w, *A0), (x - w, *A1), (x + w, *A1), (x + w, *A0)], 'mono_acier_blanc'), ([(x - w, *B0), (x + w, *B0), (x + w, *B1), (x - w, *B1)], 'mono_acier_blanc'),
                               ([(x + w, *A0), (x + w, *A1), (x + w, *B1), (x + w, *B0)], 'mono_acier_blanc'), ([(x - w, *A1), (x - w, *A0), (x - w, *B0), (x - w, *B1)], 'mono_acier_blanc')): m.face(q[::-1], mat)
                if 3 <= k < NA - 3: C0, C1 = pt(k, e0 + 0.006), pt(k + 1, e1 + 0.006); m.face([(x - 0.022, *C0), (x + 0.022, *C0), (x + 0.022, *C1), (x - 0.022, *C1)][::-1], 'ville_neon_blanc')
            for sg in (-1, 1):
                if not (sg < 0 and abs(x) < 5): cyl(m, (x, sg * 5.8, PLAT), (x, sg * 5.8, Z0 - 0.3), 0.12, 'mono_acier_blanc', 14); cyl(m, (x, sg * 5.8, PLAT), (x, sg * 5.8, PLAT + 0.12), 0.17, 'mono_alu', 14); cyl(m, (x, sg * 5.8, Z0 - 1.0), (x, sg * 6.3, Z0 - 0.1), 0.08, 'mono_acier_blanc', 10)
        for k in range(NA):   # couverture vitrée, pannes fines
            m.face([(-35, *pt(k)), (-35, *pt(k + 1)), (35, *pt(k + 1)), (35, *pt(k))][::-1], 'mono_vitre_toit')
            if k and k % 2 == 0: cyl(m, (-35, *pt(k, 0.05)), (35, *pt(k, 0.05)), 0.028, 'mono_alu', 6, caps=(True, True))
        for sg in (-1, 1):   # rives : chéneau mince, sous-face en lames de bois, ligne de lumière
            L_ = sorted((sg * 6.72, sg * 7.12)); box2(m, -35.3, 35.3, *L_, Z0 - 0.22, Z0 + 0.22, 'mono_acier_blanc', nseg=8); L_ = sorted((sg * 7.10, sg * 7.15)); box2(m, -35.3, 35.3, *L_, Z0 - 0.26, Z0 - 0.20, 'ville_neon_cyan', nseg=8)
            for i in range(9): y = sg * (4.72 + i * 0.235); box2(m, -34.8, 34.8, y - 0.095, y + 0.095, Z0 - 0.36 - 0.015 * (i % 2), Z0 - 0.32, 'mono_bois', nseg=8, tint=(1, 0.86, 0.94, 0.8)[i % 4])
            for xa in range(-32, 33, 8): box2(m, xa - 0.06, xa + 0.06, *sorted((sg * 4.6, sg * 6.8)), Z0 - 0.32, Z0 - 0.2, 'mono_acier_gris')
            y = sg * 4.52; box2(m, -34.8, 34.8, y - 0.045, y + 0.045, Z0 - 0.40, Z0 - 0.30, 'mono_acier_gris', nseg=8); p = [(-34.7, y - 0.03, Z0 - 0.403), (34.7, y - 0.03, Z0 - 0.403), (34.7, y + 0.03, Z0 - 0.403), (-34.7, y + 0.03, Z0 - 0.403)]; m.face(p[::-1], 'ville_neon_blanc')
            for xc in (-17.5, 17.5): quad_sign(m, (xc, sg * 7.24, Z0 + 0.05), 8.0, 1.0, (0, sg, 0), (0, 0), back='mono_rame_noir')   # nom de la gare, côté rue
        for xe in (-35.0, 35.0):   # pignons
            for k in range(NA): cyl(m, (xe, *pt(k)), (xe, *pt(k + 1)), 0.11, 'mono_acier_blanc', 8, caps=(False, False))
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
            for xc in (-6, 14) if sg < 0 else (6, -20):   # tableau des départs, suspendu en travers du quai
                for dn in (-1, 1): quad_sign(m, (xc + dn * 0.05, sg * 3.55, 30.2), 1.8, 0.45, (dn, 0, 0), None, mat='ville_neon_horaire', depth=0.06, back='mono_rame_noir')
                for dy in (-0.8, 0.8): cyl(m, (xc, sg * 3.55 + dy, 30.43), (xc, sg * 3.55 + dy, arcz(3.55 + 0.8) - 0.1), 0.012, 'mono_alu', 6, caps=(False, False))
    else:
        # auvent de bois : consoles lamellées, sous-face en lames, toit planté
        Za, Zb = 31.0, 30.75
        for x in range(-30, 31, 6):
            cyl(m, (x, -5.75, PLAT), (x, -5.75, Za - 0.5), 0.10, 'mono_acier_blanc', 12); cyl(m, (x, -5.75, PLAT), (x, -5.75, PLAT + 0.12), 0.15, 'mono_alu', 12)
            q = [(-6.35, Za - 0.10), (-5.85, Za - 0.62), (-5.55, Za - 0.62), (-1.75, Za - 0.24), (-1.75, Za - 0.08)]; prism(m, q, x - 0.09, x + 0.09, 'mono_bois', tint=0.78)
        for i in range(18): y = -6.22 + i * 0.255; box2(m, -31, 31, y - 0.11, y + 0.11, Za - 0.10 - 0.012 * (i % 2), Za - 0.06, 'mono_bois', nseg=10, tint=(1, 0.88, 0.95, 0.82)[i % 4])
        box2(m, -31, 31, -6.4, -1.7, Za - 0.06, Za + 0.02, 'mono_acier_gris', nseg=8)
        for y in (-6.4, -1.7): box2(m, -31.05, 31.05, y - 0.03, y + 0.03, Za - 0.12, Za + 0.22, 'mono_alu', nseg=8)
        for x in (-31, 31): box2(m, x - 0.03, x + 0.03, -6.4, -1.7, Za - 0.12, Za + 0.22, 'mono_alu')
        for i in range(31): xa = -31 + 2 * i; m.face([(xa, -6.37, Za + 0.12), (xa + 2, -6.37, Za + 0.12), (xa + 2, -1.73, Za + 0.12), (xa, -1.73, Za + 0.12)], 'mono_feuille', tint=0.55 + 0.35 * ((i * 7) % 5) / 4)
        al = random.Random(5)
        for i in range(70): plante(m, al.uniform(-30.5, 30.5), al.uniform(-6.0, -2.1), Za + 0.1, 0.30, al.uniform(0.18, 0.42), 9, 900 + i)
        p = [(-30.5, -3.74, Za - 0.118), (30.5, -3.74, Za - 0.118), (30.5, -3.66, Za - 0.118), (-30.5, -3.66, Za - 0.118)]
        m.face(p[::-1], 'ville_neon_blanc')
        for sg in (-1, 1):
            quad_sign(m, (0, -6.50 if sg < 0 else -1.62, Za + 0.12), 6.4, 0.8, (0, sg, 0), (0, 0), back='mono_rame_noir')
        for xc in (-15, 15):
            quad_sign(m, (xc, -4.2, 29.7), 4.0, 0.5, (0, 1, 0), (0, 0))
            for dx in (-1.7, 1.7):
                cyl(m, (xc + dx, -4.2, 30.0), (xc + dx, -4.2, Za - 0.1), 0.012, 'mono_alu', 4, caps=(False, False))
        for dn in (-1, 1): quad_sign(m, (5.2 + dn * 0.05, -3.4, 30.15), 1.8, 0.45, (dn, 0, 0), None, mat='ville_neon_horaire', depth=0.06, back='mono_rame_noir')
        for dy in (-0.8, 0.8): cyl(m, (5.2, -3.4 + dy, 30.38), (5.2, -3.4 + dy, Za - 0.1), 0.012, 'mono_alu', 6, caps=(False, False))
        # paroi coupe-vent vitrée à l'arrière du quai
        for x in range(-30, 30, 6):
            if x == 0 or x == -6: continue   # passage vers la tour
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
    for i, (x, y) in enumerate(((-32, -14), (-16, -14), (16, -14), (32, -14), (-32, -31), (32, -31), (-14, -31), (14, -31))):
        jardiniere(m, x, y, 0.06, 4.4, 1.5, 0.55, 40 + i, 1.15)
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
        for sg in (-1, 1): box2(m, -35.3, 35.3, *sorted((sg * 4.6, sg * 7.12)), 30.05, 30.6, 'mono_acier_blanc')
        V_ = [(6.9 * math.cos(PI * i / 8), 30.4 + 3 * math.sin(PI * i / 8)) for i in range(9)]
        for (ya, za), (yb, zb) in zip(V_, V_[1:]): m.face([(-35, ya, za), (35, ya, za), (35, yb, zb), (-35, yb, zb)], 'mono_vitre_toit')
        for x in range(-32, 33, 8):
            for (ya, za), (yb, zb) in zip(V_, V_[1:]): m.face([(x - 0.12, ya, za + 0.03), (x + 0.12, ya, za + 0.03), (x + 0.12, yb, zb + 0.03), (x - 0.12, yb, zb + 0.03)], 'mono_acier_blanc')
        box2(m, -16, 16, -6.6, 6.6, 21.35, 25.3, 'mono_vitre')
        box2(m, -16, 16, -6.6, 6.6, 21.35, 21.8, 'mono_acier_blanc')
        box2(m, -4.5, 4.5, -16.5, -6.6, 0, PLAT + 3.6, 'mono_vitre')
        box2(m, -4.6, 4.6, -16.6, -6.5, PLAT + 3.2, PLAT + 3.6, 'mono_acier_blanc')
        for sg in (-1, 1):
            quad_sign(m, (0, sg * 7.29, 30.2), 8.0, 1.0, (0, sg, 0), (0, 0), back=None)
    else:
        box2(m, -31, 31, -6.4, -1.7, 30.88, 31.1, 'mono_bois'); m.face([(-31, -6.4, 31.13), (31, -6.4, 31.13), (31, -1.7, 31.13), (-31, -1.7, 31.13)], 'mono_feuille', tint=0.75)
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
SEUL = os.environ.get('MONO_SEUL', ''); VOIE = RAMES = GARES = None
for nom, f in (('voie', build_voie), ('rame', build_rames), ('gares', build_gares)):
    if SEUL and SEUL != nom: continue
    t = time.time(); r = f(); TIMES[nom] = round(time.time() - t, 1)
    if nom == 'voie': VOIE = r
    elif nom == 'rame': RAMES = r
    else: GARES = r
log('BILAN', {'device': DEVICE, 'qualite': Q, 'triangles': {k: v for k, v in STATS.items() if not k.endswith('.glb')},
              'poids_ko': {k: v for k, v in STATS.items() if k.endswith('.glb')}, 'temps_s': TIMES,
              'total_s': round(time.time() - T_START, 1)})

# ---------------------------------------------------------------- rendus de contrôle
if PREV:
    os.makedirs(PREV, exist_ok=True)
    for o in scene.objects: o.hide_render = o.name.endswith('_loin')
    # une scène d'exposition : gare de ville, voie de part et d'autre, une rame à quai, une rame en ligne
    if VOIE:
        poutre, pied, fut, tete = VOIE
        for k in range(-4, 5):
            p = poutre.copy(); scene.collection.objects.link(p); p.location.x = k * LSEG + LSEG / 2
            xs = k * LSEG
            if abs(xs) > 40:
                for src in (pied, tete):
                    o = src.copy(); scene.collection.objects.link(o); o.location = (xs, 0, 0)
                f = fut.copy(); scene.collection.objects.link(f); f.location = (xs, 0, 3.6); f.scale.z = 23.4 - 3.6
        for o in (poutre, pied, tete, fut): o.hide_render = True
    if RAMES:
        tete_c, mil_c, souf_c, porte_c, port_c = RAMES[:5]
        def pose(src, x, y=0.0, z=CAR_Z, rz=0.0):
            o = src.copy(); scene.collection.objects.link(o); o.location = (x, y, z); o.rotation_euler.z = rz
        def train_at(x0, ouvert=0.0):
            for c in range(4):
                xc = x0 - (c - 1.5) * CAR_SP; pose(tete_c if c in (0, 3) else mil_c, xc, rz=PI if c == 3 else 0)
                if c < 3: pose(souf_c, xc - CAR_SP / 2)
            for d in DOORS:
                for sg in (-1, 1):
                    k = ouvert if sg < 0 else 0
                    for s in (-1, 1): pose(porte_c, x0 + d + s * (0.35 + 0.69 * k), sg * 0.05 * min(1, k * 4), rz=0 if sg > 0 else PI)
        train_at(0.0, 1.0)
        train_at(-150.0)
        for o in RAMES: o.hide_render = True
        if GARES:
            for d in DOORS:
                for s in (-1, 1): pose(port_c, d + s * 1.6, -(EDGE + 0.18), PLAT)
    if GARES:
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
    if RAMES:
        shot('rame', (-108, -13, 30.5), (-124, 0, 28.2), 30)
        shot('rame_flanc', (-160, -8, 28.6), (-148, 0, 28.6), 26)
        shot('rame_porte', (-12.5, -5.0, 29.2), (-9.6, 0, 28.5), 22)
        shot('rame_interieur', (-151.6, 0.35, CAR_Z + 1.9), (-160, -0.1, CAR_Z + 1.2), 18)
        shot('rame_salon', (-127.4, 0.3, CAR_Z + 1.9), (-120, 0, CAR_Z + 1.2), 18)
    if GARES:
        shot('gare_ville', (-48, -46, 14), (0, -4, 26), 24)
        shot('gare_quai', (-30, -4.6, PLAT + 1.65), (-10, -3.4, PLAT + 1.2), 20)
        shot('gare_quai_milieu', (9, -2.6, PLAT + 1.65), (-3, -5, PLAT + 1.1), 18)
        shot('gare_campagne', (360, -40, 12), (400, -4, 27), 26)
        shot('gare_campagne_quai', (380, -4.6, PLAT + 1.65), (400, -3.2, PLAT + 1.2), 20)
    if VOIE: shot('voie', (-250, -60, 18), (-80, 0, 24), 35)
log('terminé')
