# ============================================================================
#  Grimpeur passagers de l'ascenseur spatial (40 m) : modèle Blender généré par script, textures cuites, export .glb
#
#  blender -b --factory-startup -P blender/grimpeur_passagers.py -- <dossier du projet> [<dossier des rendus de contrôle>]
#
#  Repère Blender : Z vers le haut, mètres. Le câble passe au centre : 4 rubans plats de 5 m de large (épaisseur 0,35 m)
#  au milieu des côtés d'un carré de 20 m (x = ±10 et y = ±10). À l'export glTF, Z devient +Y (repère de la station).
#  Sortie : modeles/grimpeur-passagers.json (glTF 2.0, tampon et textures intégrés en base64 : un seul fichier JSON)
#    · « coque »     : tout l'opaque, en un seul maillage, textures cuites (couleur, ORM = occlusion/rugosité/métal, normales)
#    · « vitrage »   : la verrière (matériau remplacé côté station)
#    · « interieur » : les bandeaux lumineux des plafonds (émissif)
#    · « feux »      : feux de position rouge et vert, projecteurs
#    · « flash »     : flashs blancs du sommet (clignotent côté station)
# ============================================================================
import bpy, bmesh, math, os, sys, time
from mathutils import Vector, Matrix
import numpy as np

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ROOT = argv[0] if argv else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PREV = argv[1] if len(argv) > 1 else None
OUT = os.path.join(ROOT, 'modeles', 'grimpeur-passagers.json')   # glTF à données intégrées (les artifacts ne servent pas les .glb)
TEX = int(os.environ.get('GRIMPEUR_TEX', 2048))          # essai rapide : GRIMPEUR_TEX=256
Q = 0.125 if TEX < 1024 else 1.0                        # échantillons réduits pour l'essai rapide
T0 = time.time()
def log(*a): print(f'[{time.time() - T0:6.1f} s]', *a, flush=True)

# ---------------------------------------------------------------- scène vide
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'

def lin(h):  # couleur hexadécimale sRGB → linéaire
    c = [((h >> s) & 255) / 255 for s in (16, 8, 0)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (1.0,)

# ---------------------------------------------------------------- matériaux « de cuisson » : couleur, crasse des recoins, usure des arêtes, joints de panneaux
def bake_mat(name, color, rough, metal, seams=2.4, wear=1.0, grime=1.0, bare=0x8a9096):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; N, L = nt.nodes, nt.links; N.clear()
    out = N.new('ShaderNodeOutputMaterial'); bs = N.new('ShaderNodeBsdfPrincipled')
    L.new(bs.outputs[0], out.inputs['Surface'])
    tc = N.new('ShaderNodeTexCoord')
    def val(v): n = N.new('ShaderNodeValue'); n.outputs[0].default_value = v; return n.outputs[0]
    def math_(op, a, b=None, clamp=False):
        n = N.new('ShaderNodeMath'); n.operation = op; n.use_clamp = clamp
        for i, x in enumerate([a, b]):
            if x is None: continue
            if isinstance(x, (int, float)): n.inputs[i].default_value = x
            else: L.new(x, n.inputs[i])
        return n.outputs[0]
    # joints : quadrillage 3D (pas « seams » m) recoupé par la surface → panneaux rectilignes
    sep = N.new('ShaderNodeSeparateXYZ'); L.new(tc.outputs['Object'], sep.inputs[0])
    dist = None
    if seams:
        for ax in ('X', 'Y', 'Z'):
            f = math_('FRACT', math_('DIVIDE', sep.outputs[ax], seams))
            d = math_('MINIMUM', f, math_('SUBTRACT', 1.0, f))
            dist = d if dist is None else math_('MINIMUM', dist, d)
        seam = math_('SUBTRACT', 1.0, math_('DIVIDE', dist, 0.04 / seams), clamp=True)  # 1 sur le joint (≈ 4 cm, lisible dans la texture)
    else:
        seam = val(0.0)
    vm = N.new('ShaderNodeVectorMath'); vm.operation = 'DIVIDE'; L.new(tc.outputs['Object'], vm.inputs[0]); vm.inputs[1].default_value = (seams or 1.0,) * 3
    fl = N.new('ShaderNodeVectorMath'); fl.operation = 'FLOOR'; L.new(vm.outputs[0], fl.inputs[0])
    wn = N.new('ShaderNodeTexWhiteNoise'); wn.noise_dimensions = '3D'; L.new(fl.outputs[0], wn.inputs['Vector'])
    panel = math_('MULTIPLY', wn.outputs['Value'], 0.55 if seams else 0.0)
    # traînées verticales (bruit étiré le long de Z)
    mp = N.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (1.6, 1.6, 0.12); L.new(tc.outputs['Object'], mp.inputs['Vector'])
    nz3 = N.new('ShaderNodeTexNoise'); nz3.inputs['Scale'].default_value = 3.0; nz3.inputs['Detail'].default_value = 6; L.new(mp.outputs[0], nz3.inputs['Vector'])
    streak = math_('MULTIPLY', math_('SUBTRACT', nz3.outputs['Fac'], 0.55, clamp=True), 2.2, clamp=True)
    # bruits : taches de crasse, grain
    nz = N.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 0.35; nz.inputs['Detail'].default_value = 8
    L.new(tc.outputs['Object'], nz.inputs['Vector'])
    nz2 = N.new('ShaderNodeTexNoise'); nz2.inputs['Scale'].default_value = 6.0; nz2.inputs['Detail'].default_value = 4
    L.new(tc.outputs['Object'], nz2.inputs['Vector'])
    # occlusion des recoins (Cycles) et arêtes (écart entre la normale biseautée et la normale vraie)
    ao = N.new('ShaderNodeAmbientOcclusion'); ao.inputs['Distance'].default_value = 1.2; ao.samples = 16
    bev = N.new('ShaderNodeBevel'); bev.inputs['Radius'].default_value = 0.1; bev.samples = 8
    geo = N.new('ShaderNodeNewGeometry')
    dot = N.new('ShaderNodeVectorMath'); dot.operation = 'DOT_PRODUCT'
    L.new(bev.outputs[0], dot.inputs[0]); L.new(geo.outputs['Normal'], dot.inputs[1])
    edge = math_('MULTIPLY', math_('SUBTRACT', 1.0, dot.outputs['Value']), 10.0, clamp=True)
    edgeW = math_('MULTIPLY', math_('MULTIPLY', edge, math_('GREATER_THAN', nz2.outputs['Fac'], 0.42)), wear, clamp=True)
    cav = math_('POWER', math_('SUBTRACT', 1.0, ao.outputs['AO'], clamp=True), 1.3)
    dirt = math_('ADD', math_('ADD', math_('MULTIPLY', cav, 1.1), math_('MULTIPLY', math_('SUBTRACT', nz.outputs['Fac'], 0.42, clamp=True), 0.9)), math_('MULTIPLY', streak, 0.35))
    dirt = math_('MULTIPLY', dirt, grime, clamp=True)
    # couleur : base → crasse (gris brun) → usure (métal nu) → joints (sombres)
    def sock(L_, ident): return next(x for x in L_ if x.identifier == ident)
    def mix(fac, a, b):
        n = N.new('ShaderNodeMix'); n.data_type = 'RGBA'
        L.new(fac, sock(n.inputs, 'Factor_Float'))
        for ident, x in (('A_Color', a), ('B_Color', b)):
            if isinstance(x, tuple): sock(n.inputs, ident).default_value = x
            else: L.new(x, sock(n.inputs, ident))
        return sock(n.outputs, 'Result_Color')
    c0 = mix(panel, lin(color), tuple(x * 0.8 for x in lin(color)[:3]) + (1.0,))
    c1 = mix(math_('MULTIPLY', dirt, 0.8), c0, lin(0x4a443c))
    c2 = mix(edgeW, c1, lin(bare))
    c3 = mix(math_('MULTIPLY', seam, 0.55), c2, lin(0x1c1e21))
    L.new(c3, bs.inputs['Base Color'])
    # rugosité, métal
    r = math_('ADD', math_('ADD', rough, math_('MULTIPLY', math_('SUBTRACT', nz2.outputs['Fac'], 0.5), 0.16)), math_('MULTIPLY', dirt, 0.18))
    r = math_('SUBTRACT', r, math_('MULTIPLY', edgeW, 0.15), clamp=True)
    L.new(r, bs.inputs['Roughness'])
    mt = math_('ADD', metal, math_('MULTIPLY', edgeW, 0.85 - metal), clamp=True)
    L.new(mt, bs.inputs['Metallic'])
    # relief : joints en creux, léger grain, sur la normale biseautée
    h = math_('ADD', math_('MULTIPLY', seam, -1.0), math_('MULTIPLY', nz2.outputs['Fac'], 0.15))
    bump = N.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = 0.35; bump.inputs['Distance'].default_value = 0.01
    L.new(h, bump.inputs['Height']); L.new(bev.outputs[0], bump.inputs['Normal']); L.new(bump.outputs[0], bs.inputs['Normal'])
    # sortie « métal » pour la cuisson (émission = valeur de métal)
    em = N.new('ShaderNodeEmission'); em.name = 'EMIT_METAL'; L.new(mt, em.inputs['Color'])
    m['bake'] = True
    return m

def flat_mat(name, color, strength=0.0, alpha=1.0, rough=0.1, metal=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    bs = m.node_tree.nodes['Principled BSDF']
    bs.inputs['Base Color'].default_value = lin(color) if isinstance(color, int) else color
    bs.inputs['Roughness'].default_value = rough; bs.inputs['Metallic'].default_value = metal
    if strength:
        bs.inputs['Emission Color'].default_value = lin(color) if isinstance(color, int) else color
        bs.inputs['Emission Strength'].default_value = strength
    if alpha < 1:
        bs.inputs['Alpha'].default_value = alpha
        try: m.surface_render_method = 'BLENDED'
        except Exception: pass
    return m

MAT = {
    'blanc':   bake_mat('peinture_blanche', 0xd9dcdf, 0.42, 0.08),
    'cassé':   bake_mat('peinture_cassee', 0xc4c9ce, 0.5, 0.08),
    'orange':  bake_mat('peinture_orange', 0xd9601c, 0.45, 0.05, wear=1.4),
    'gris':    bake_mat('metal_gris', 0x7d848b, 0.36, 0.7, seams=0, wear=0.5),
    'sombre':  bake_mat('metal_sombre', 0x2b3036, 0.48, 0.45, seams=0, wear=0.6, bare=0x6c7279),
    'pneu':    bake_mat('bandage', 0x16181b, 0.85, 0.0, seams=0, wear=0.0, grime=0.4),
    'noir':    bake_mat('marquage_noir', 0x141618, 0.55, 0.05, seams=0, wear=0.8),
    'jaune':   bake_mat('peinture_jaune', 0xc9a21c, 0.5, 0.05, seams=0, wear=1.2),
    'pv':      bake_mat('cellules', 0x1c2740, 0.22, 0.3, seams=0.9, wear=0.0, grime=0.3, bare=0x1c2740),
    'siege':   bake_mat('sieges', 0x55708e, 0.78, 0.0, seams=0, wear=0.0, grime=0.25),
    'sol':     bake_mat('sol_cabine', 0x6e6a64, 0.6, 0.05, seams=1.2, wear=0.0, grime=0.5),
}
GLASS = flat_mat('vitrage', (0.55, 0.66, 0.72, 1), alpha=0.22, rough=0.04, metal=0.6)
GLOW = flat_mat('eclairage_interieur', (1.0, 0.8, 0.56, 1), strength=6.0)
RED = flat_mat('feu_rouge', (1.0, 0.08, 0.03, 1), strength=40.0)
GREEN = flat_mat('feu_vert', (0.1, 1.0, 0.3, 1), strength=30.0)
SPOT = flat_mat('projecteur', (1.0, 0.92, 0.8, 1), strength=25.0)
FLASH = flat_mat('flash', (1.0, 1.0, 1.0, 1), strength=50.0)

# ---------------------------------------------------------------- primitives
parts = {'coque': [], 'vitrage': [], 'interieur': [], 'feux': [], 'flash': []}
def _obj(name, me, mat, group='coque', bevel=0.0, seg=2):
    o = bpy.data.objects.new(name, me); scene.collection.objects.link(o)
    o.data.materials.append(mat)
    if bevel:
        b = o.modifiers.new('biseau', 'BEVEL'); b.width = bevel; b.segments = seg; b.limit_method = 'ANGLE'; b.angle_limit = math.radians(35)
    parts[group].append(o); return o

def box(sx, sy, sz, loc, mat, bevel=0.06, rot=(0, 0, 0), group='coque', name='boite', seg=2):
    me = bpy.data.meshes.new(name); bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0); bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)
    bm.to_mesh(me); bm.free()
    o = _obj(name, me, mat, group, bevel if min(sx, sy, sz) > bevel * 2.5 else 0, seg)
    o.rotation_euler = rot; o.location = loc; return o

def cyl(r, depth, loc, mat, axis='Z', n=24, bevel=0.03, group='coque', r2=None, name='cylindre'):
    me = bpy.data.meshes.new(name); bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=n, radius1=r, radius2=r if r2 is None else r2, depth=depth)
    bm.to_mesh(me); bm.free()
    o = _obj(name, me, mat, group, bevel if r > bevel * 3 and depth > bevel * 3 else 0)
    o.rotation_euler = {'X': (math.pi / 2, 0, 0), 'Y': (0, math.pi / 2, 0), 'Z': (0, 0, 0)}[axis] if isinstance(axis, str) else axis
    o.location = loc; return o

def sphere(r, loc, mat, group, n=12):
    me = bpy.data.meshes.new('sphere'); bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=n, v_segments=n // 2 + 1, radius=r); bm.to_mesh(me); bm.free()
    o = _obj('sphere', me, mat, group); o.location = loc; return o

def strut(a, b, r, mat, n=10, group='coque'):
    a, b = Vector(a), Vector(b); d = b - a
    o = cyl(r, d.length, (a + b) / 2, mat, axis=(0, 0, 0), n=n, bevel=0, group=group)
    o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d.normalized()); return o

def oct_solid(profile, mat, seg=8, off=math.pi / 8, group='coque', bevel=0.0, name='anneau'):
    """Solide de révolution octogonal : profil fermé (rayon au sommet, z), sens trigonométrique dans le plan (r, z)."""
    me = bpy.data.meshes.new(name); bm = bmesh.new(); ring = []
    for k in range(seg):
        a = off + k * 2 * math.pi / seg; c, s = math.cos(a), math.sin(a)
        ring.append([bm.verts.new((r * c, r * s, z)) for r, z in profile])
    n = len(profile)
    for k in range(seg):
        A, B = ring[k], ring[(k + 1) % seg]
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((A[i], A[j], B[j], B[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free()
    return _obj(name, me, mat, group, bevel)

def rotZ(o, ang):  # copie tournée autour de l'axe (pour les 4 rubans)
    c = o.copy(); c.data = o.data.copy(); scene.collection.objects.link(c)
    c.matrix_world = Matrix.Rotation(ang, 4, 'Z') @ o.matrix_basis  # matrix_world n'est pas encore à jour
    for g, L in parts.items():
        if o in L: L.append(c)
    return c

def text(s, size, loc, rot, mat, group='coque', extrude=0.0):
    cu = bpy.data.curves.new('texte', 'FONT'); cu.body = s; cu.size = size; cu.extrude = extrude; cu.align_x = 'CENTER'; cu.align_y = 'CENTER'
    o = bpy.data.objects.new('texte', cu); scene.collection.objects.link(o)
    o.data.materials.append(mat); o.location = loc; o.rotation_euler = rot; parts[group].append(o); return o

C8 = math.cos(math.pi / 8)  # apothème / rayon au sommet d'un octogone
H = 20.0                     # demi-hauteur du grimpeur
SQ, RW, RT = 10.0, 5.0, 0.35 # câble

# ---------------------------------------------------------------- anneau passagers (octogone, faces planes face aux rubans)
log('anneau passagers')
R_IN, R_OUT = 14.0, 22.6
oct_solid([(R_IN, -8.6), (21.4, -8.6), (R_OUT, -7.2), (R_OUT, -4.4), (R_IN, -4.4)], MAT['blanc'], bevel=0.08, name='coque_basse')
oct_solid([(R_OUT + 0.06, -6.95), (R_OUT + 0.06, -6.05), (R_OUT - 0.4, -6.05), (R_OUT - 0.4, -6.95)][::-1], MAT['orange'], name='bande_orange')
oct_solid([(R_IN, 5.0), (R_OUT, 5.0), (R_OUT, 6.0), (21.6, 7.4), (R_IN, 8.0)][::-1], MAT['blanc'], bevel=0.08, name='coque_haute')
oct_solid([(R_OUT + 0.05, 5.45), (R_OUT + 0.05, 5.85), (R_OUT - 0.4, 5.85), (R_OUT - 0.4, 5.45)][::-1], MAT['orange'], name='filet_orange')
oct_solid([(R_IN, -4.4), (R_IN + 0.5, -4.4), (R_IN + 0.5, 5.0), (R_IN, 5.0)][::-1], MAT['cassé'], name='paroi_interieure')
oct_solid([(R_IN + 0.5, 0.3), (R_OUT - 0.25, 0.3), (R_OUT - 0.25, 0.8), (R_IN + 0.5, 0.8)][::-1], MAT['sol'], name='pont_haut')
oct_solid([(R_OUT - 0.25, 0.25), (R_OUT - 0.05, 0.25), (R_OUT - 0.05, 0.85), (R_OUT - 0.25, 0.85)][::-1], MAT['orange'], name='nez_pont')
# verrière (sommets à 22,45 m) et menuiseries : montants, traverse à hauteur du pont
oct_solid([(R_OUT - 0.15, -4.4), (R_OUT - 0.1, -4.4), (R_OUT - 0.1, 5.0), (R_OUT - 0.15, 5.0)][::-1], GLASS, group='vitrage', name='verriere')
for k in range(8):
    a0 = math.pi / 8 + k * math.pi / 4; a1 = a0 + math.pi / 4
    P0 = Vector((math.cos(a0), math.sin(a0), 0)) * (R_OUT - 0.05); P1 = Vector((math.cos(a1), math.sin(a1), 0)) * (R_OUT - 0.05)
    for i in range(7):
        P = P0.lerp(P1, i / 6); ang = math.atan2((P1 - P0).y, (P1 - P0).x)
        box(0.22 if i % 6 else 0.5, 0.32, 9.4, (P.x, P.y, 0.3), MAT['gris'], bevel=0.03, rot=(0, 0, ang), name='montant')
    M = (P0 + P1) / 2; ang = math.atan2((P1 - P0).y, (P1 - P0).x)
    box((P1 - P0).length, 0.36, 0.3, (M.x, M.y, 0.55), MAT['gris'], bevel=0.03, rot=(0, 0, ang), name='traverse')
    # intérieur : sièges tournés vers la vue, deux ponts ; bandeaux lumineux au plafond
    nrm = Vector((math.cos(a0 + math.pi / 8), math.sin(a0 + math.pi / 8), 0)); tg = Vector((-nrm.y, nrm.x, 0)); yaw = math.atan2(nrm.y, nrm.x)
    for zf in (-4.4, 0.8):
        for row in range(2):
            for i in range(5):
                c = nrm * (17.6 + row * 2.1) + tg * ((i - 2) * 1.6)
                if zf < 0:  # pont bas : vu seulement de loin, à travers la verrière
                    box(0.55, 0.5, 0.45, (c.x, c.y, zf + 0.42), MAT['siege'], bevel=0, rot=(0, 0, yaw), name='assise')
                    b = c - nrm * 0.3; box(0.12, 0.5, 0.85, (b.x, b.y, zf + 0.95), MAT['siege'], bevel=0, rot=(0, -0.18, yaw), name='dossier')
                    continue
                # pont haut (celui du visiteur à l'arrivée dans la colonie) : pied central, coussin, dossier incliné, appui-tête, accoudoirs
                cyl(0.07, 0.32, (c.x, c.y, zf + 0.16), MAT['gris'], n=8, bevel=0, name='pied')
                box(0.62, 0.62, 0.05, (c.x, c.y, zf + 0.02), MAT['gris'], bevel=0, rot=(0, 0, yaw), name='platine')
                box(0.52, 0.5, 0.13, (c.x, c.y, zf + 0.4), MAT['siege'], bevel=0.04, seg=1, rot=(0, 0, yaw), name='coussin')
                b = c - nrm * 0.29; box(0.1, 0.5, 0.62, (b.x, b.y, zf + 0.75), MAT['siege'], bevel=0.035, seg=1, rot=(0, -0.22, yaw), name='dossier')
                h = c - nrm * 0.37; box(0.09, 0.3, 0.17, (h.x, h.y, zf + 1.16), MAT['siege'], bevel=0.03, seg=1, rot=(0, -0.22, yaw), name='appui_tete')
                for sd in (1, -1):
                    a_ = c + tg * (sd * 0.29); box(0.44, 0.06, 0.05, (a_.x, a_.y, zf + 0.62), MAT['gris'], bevel=0, rot=(0, 0, yaw), name='accoudoir')
                    a2 = c + tg * (sd * 0.29) + nrm * 0.12; box(0.04, 0.04, 0.2, (a2.x, a2.y, zf + 0.5), MAT['gris'], bevel=0, rot=(0, 0, yaw), name='montant_accoudoir')
        for rr in (16.0, 19.0):
            c = nrm * rr; box(0.5, 6.5, 0.06, (c.x, c.y, zf + 4.1 if zf < 0 else 4.95), GLOW, bevel=0, rot=(0, 0, yaw), group='interieur', name='bandeau')
    # sol du pont bas (dessus de la coque basse) : rien à ajouter ; marquages extérieurs sur la bande basse
    if k % 2 == 0:
        c = nrm * (R_OUT * C8 + 0.02)
        text('ASHAR · LIAISON ORBITALE', 0.62, (c.x, c.y, -5.25), (math.pi / 2, 0, yaw + math.pi / 2), MAT['noir'])
    else:
        c = nrm * (R_OUT * C8 + 0.02) + tg * 2.5
        text('P·02', 1.0, (c.x, c.y, -5.3), (math.pi / 2, 0, yaw + math.pi / 2), MAT['noir'])
        # sas d'embarquement : porte cerclée de bandes jaunes et noires
        d = nrm * (R_OUT * C8 + 0.03) - tg * 3.2
        box(0.08, 2.6, 2.6, (d.x, d.y, -5.8), MAT['jaune'], bevel=0, rot=(0, 0, yaw), name='cadre_sas')
        d2 = nrm * (R_OUT * C8 + 0.06) - tg * 3.2
        box(0.08, 2.0, 2.0, (d2.x, d2.y, -5.8), MAT['cassé'], bevel=0, rot=(0, 0, yaw), name='porte_sas')
        d3 = nrm * (R_OUT * C8 + 0.045) - tg * 3.2
        box(0.08, 2.25, 2.25, (d3.x, d3.y, -5.8), MAT['noir'], bevel=0, rot=(0, 0, yaw), name='liseré_sas')
        hd = nrm * (R_OUT * C8 + 0.09) - tg * 2.45
        box(0.12, 0.18, 0.7, (hd.x, hd.y, -5.8), MAT['gris'], bevel=0.02, rot=(0, 0, yaw), name='poignee')

# ---------------------------------------------------------------- groupes de roues motrices (un par ruban), au-dessus de l'anneau
log('groupes de roues')
def drive_unit():
    objs = []
    add = lambda o: objs.append(o) or o
    # roues : intérieures à x = 8,825, extérieures à x = 11,175 (rayon 1 m, elles pincent le ruban de 0,35 m)
    XI, XO = SQ - RT / 2 - 1.0, SQ + RT / 2 + 1.0
    # carter extérieur (au-delà des roues), bande orange, ailettes de radiateur et collecteurs
    add(box(4.2, 7.2, 11.0, (14.3, 0, 14.0), MAT['blanc'], bevel=0.14, name='carter_ext'))
    add(box(4.3, 7.3, 1.3, (14.3, 0, 16.9), MAT['orange'], bevel=0.05, name='bande_carter'))
    for y in (-2.4, -1.2, 0.0, 1.2, 2.4):
        add(box(1.4, 0.1, 7.5, (17.05, y, 12.6), MAT['cassé'], bevel=0, name='ailette'))
    for z in (16.5, 8.7): add(box(1.6, 7.0, 0.25, (17.0, 0, z), MAT['gris'], bevel=0.02, name='collecteur'))
    # carter intérieur (en deçà des roues), flasques latérales hors du ruban (|y| > 2,5), joues du pont supérieur
    add(box(1.7, 5.2, 10.0, (6.6, 0, 14.0), MAT['gris'], bevel=0.08, name='carter_int'))
    for s in (1, -1):
        add(box(10.6, 0.8, 11.6, (11.1, s * 3.2, 14.2), MAT['gris'], bevel=0.08, name='flasque'))
        add(box(10.4, 0.9, 1.1, (11.1, s * 3.2, 19.9), MAT['sombre'], bevel=0.05, name='joue'))
    # paires de roues (bandage sombre, moyeu métal), axes traversant les flasques, moteurs à l'extérieur
    for z in (10.5, 13.6, 16.7):
        for x in (XI, XO):
            add(cyl(1.0, 4.2, (x, 0, z), MAT['pneu'], axis=(math.pi / 2, 0, 0), n=22, bevel=0.06, name='roue'))
            add(cyl(0.55, 7.4, (x, 0, z), MAT['gris'], axis=(math.pi / 2, 0, 0), n=16, bevel=0.03, name='axe'))
            for s in (1, -1): add(cyl(0.62, 1.1, (x, s * 4.15, z), MAT['sombre'], axis=(math.pi / 2, 0, 0), n=16, bevel=0.04, name='moteur'))
        # vérins de pincement (carter extérieur → palier de l'axe extérieur), de part et d'autre
        for s in (1, -1): add(strut((12.25, s * 4.4, z + 0.6), (XO + 0.3, s * 4.4, z), 0.18, MAT['gris'], n=8))
    # pylône de fixation sur le toit de l'anneau
    add(box(2.6, 5.4, 1.2, (14.4, 0, 8.2), MAT['sombre'], bevel=0.06, name='pylone'))
    # guides inférieurs (sous l'anneau) : carters de part et d'autre des galets, flasques, bras
    GI, GO = SQ - RT / 2 - 0.75, SQ + RT / 2 + 0.75
    add(box(2.8, 4.8, 5.0, (13.2, 0, -16.9), MAT['blanc'], bevel=0.1, name='guide_ext'))
    add(box(2.9, 4.9, 0.8, (13.2, 0, -15.2), MAT['orange'], bevel=0.04, name='bande_guide'))
    add(box(1.0, 3.6, 4.2, (7.6, 0, -16.9), MAT['gris'], bevel=0.06, name='guide_int'))
    for s in (1, -1): add(box(7.5, 0.6, 5.0, (10.85, s * 2.85, -16.9), MAT['gris'], bevel=0.05, name='flasque_guide'))
    for z in (-18.2, -15.9):
        for x in (GI, GO):
            add(cyl(0.75, 3.0, (x, 0, z), MAT['pneu'], axis=(math.pi / 2, 0, 0), n=20, bevel=0.05, name='galet'))
    add(box(1.0, 4.0, 6.6, (13.8, 0, -11.6), MAT['sombre'], bevel=0.05, name='bras_guide'))
    # marquage : numéro du ruban
    return objs
unit = drive_unit()
for k in range(1, 4):
    for o in unit: rotZ(o, k * math.pi / 2)
for k in range(4):  # numéros sur la face extérieure des carters
    a = k * math.pi / 2; c = Vector((math.cos(a), math.sin(a), 0)) * 16.43
    text(str(k + 1), 2.2, (c.x, c.y, 11.0), (math.pi / 2, 0, a + math.pi / 2), MAT['noir'])

# ---------------------------------------------------------------- couronne supérieure : cadre carré, mâts, antenne
log('couronne, récepteur, feux')
for k in range(4):
    a = k * math.pi / 2; R = Matrix.Rotation(a, 4, 'Z')
    o = box(2.0, 27.2, 1.2, (12.6, 0, 20.4), MAT['blanc'], bevel=0.08, name='cadre'); o.matrix_world = R @ o.matrix_basis
    o = box(2.05, 27.25, 0.35, (12.6, 0, 20.75), MAT['orange'], bevel=0.0, name='liseré'); o.matrix_world = R @ o.matrix_basis
for sx in (1, -1):
    for sy in (1, -1):
        cyl(0.7, 2.6, (sx * 12.6, sy * 12.6, 22.3), MAT['gris'], n=16, name='mat')
        cyl(1.1, 0.4, (sx * 12.6, sy * 12.6, 21.1), MAT['sombre'], n=16, name='embase')
        # treillis de raidissement du cadre vers l'anneau
        strut((sx * 12.6, sy * 12.6, 20.0), (sx * 13.2, sy * 13.2, 7.85), 0.22, MAT['gris'])
sphere(0.55, (12.6, 12.6, 23.9), FLASH, 'flash'); sphere(0.55, (-12.6, -12.6, 23.9), FLASH, 'flash')
cyl(0.12, 7.0, (12.6, -12.6, 27.0), MAT['gris'], n=8, bevel=0, name='antenne')
cyl(1.2, 0.3, (12.6, -12.6, 25.2), MAT['cassé'], n=20, r2=0.2, name='parabole')
# ---------------------------------------------------------------- dessous : récepteur du faisceau laser (énergie envoyée du sol), jambes, projecteurs
oct_solid([(13.6, -19.9), (20.6, -19.9), (20.6, -19.5), (13.6, -19.5)][::-1], MAT['pv'], name='recepteur')
oct_solid([(20.6, -20.0), (21.0, -20.0), (21.0, -19.3), (20.6, -19.3)][::-1], MAT['gris'], name='cerclage')
oct_solid([(13.2, -20.0), (13.6, -20.0), (13.6, -19.3), (13.2, -19.3)][::-1], MAT['gris'], name='cerclage_int')
for k in range(8):
    a = math.pi / 8 + k * math.pi / 4; c, s = math.cos(a), math.sin(a)
    strut((c * 20.4, s * 20.4, -19.4), (c * 21.2, s * 21.2, -8.7), 0.3, MAT['gris'])
    strut((c * 14.2, s * 14.2, -19.4), (c * 14.6, s * 14.6, -8.7), 0.3, MAT['gris'])
    strut((c * 14.4, s * 14.4, -19.0), (c * 20.9, s * 20.9, -9.2), 0.16, MAT['gris'], n=6)
    a2 = a + math.pi / 8
    box(0.9, 0.9, 0.5, (math.cos(a2) * 18.0, math.sin(a2) * 18.0, -8.85), MAT['sombre'], bevel=0.05, name='projecteur_boitier')
    cyl(0.32, 0.06, (math.cos(a2) * 18.0, math.sin(a2) * 18.0, -9.12), SPOT, n=12, bevel=0, group='feux', name='projecteur')
# tuyères de contrôle d'attitude aux quatre coins de l'anneau
for k in range(4):
    a = k * math.pi / 2 + math.pi / 8; c, s = math.cos(a), math.sin(a)
    P = Vector((c, s, 0)) * (R_OUT + 0.3)
    o = box(1.0, 1.2, 1.2, (P.x, P.y, 6.4), MAT['sombre'], bevel=0.08, rot=(0, 0, a), name='rcs')
    for dz in (0.75, -0.75): cyl(0.22, 0.5, (P.x, P.y, 6.4 + dz), MAT['gris'], n=10, bevel=0, r2=0.32, name='tuyere')
# feux de position : rouge à l'ouest (−x), vert à l'est (+x), haut et bas de l'anneau
for z in (5.55, -7.55):
    sphere(0.42, (-(R_OUT * C8 + 0.3), 0, z), RED, 'feux'); sphere(0.42, (R_OUT * C8 + 0.3, 0, z), GREEN, 'feux')
    for sgn in (1, -1): box(0.35, 1.0, 0.25, (sgn * (R_OUT * C8 + 0.12), 0, z - 0.55), MAT['sombre'], bevel=0.02, name='support_feu')

# ---------------------------------------------------------------- assemblage : un maillage par groupe, modificateurs appliqués
log('assemblage')
def merge(name, objs):
    objs = [o for o in objs if o.name in bpy.data.objects]
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    with bpy.context.temp_override(active_object=objs[0], selected_objects=objs, selected_editable_objects=objs):
        bpy.ops.object.convert(target='MESH')
    objs = [o for o in bpy.context.selected_objects]
    bpy.context.view_layer.objects.active = objs[0]
    with bpy.context.temp_override(active_object=objs[0], selected_objects=objs, selected_editable_objects=objs):
        bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active; o.name = name; o.data.name = name
    with bpy.context.temp_override(active_object=o, selected_objects=[o], selected_editable_objects=[o]):
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    me = o.data
    me.shade_smooth()
    try: me.set_sharp_from_angle(angle=math.radians(48))
    except Exception as e: log('set_sharp_from_angle indisponible :', e)
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0005); bm.to_mesh(me); bm.free()
    return o
groups = {g: merge(g, L) for g, L in parts.items() if L}
body = groups['coque']
for o in groups.values():
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.triangulate(bm, faces=bm.faces[:]); bm.to_mesh(o.data); bm.free()
log('triangles :', {g: sum(len(p.vertices) - 2 for p in o.data.polygons) for g, o in groups.items()})

# ---------------------------------------------------------------- dépliage UV de la coque
log('dépliage UV')
bpy.ops.object.select_all(action='DESELECT'); body.select_set(True); bpy.context.view_layer.objects.active = body
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.0015, area_weight=0.0, scale_to_bounds=False)
try: bpy.ops.uv.pack_islands(margin=0.0012, rotate=True)
except Exception as e: log('pack_islands :', e)
bpy.ops.object.mode_set(mode='OBJECT')

# ---------------------------------------------------------------- cuisson : couleur, rugosité, occlusion, métal, normales
TMP = os.path.join(ROOT, 'blender', '_cuisson'); os.makedirs(TMP, exist_ok=True)
scene.cycles.samples = max(4, int(64 * Q)); scene.render.bake.margin = 8; scene.render.bake.use_clear = True
scene.world = bpy.data.worlds.new('monde'); scene.world.use_nodes = True
scene.world.node_tree.nodes['Background'].inputs['Color'].default_value = (1, 1, 1, 1)
def new_img(name, noncolor=False):
    im = bpy.data.images.new(name, TEX, TEX, alpha=False, float_buffer=False)
    if noncolor: im.colorspace_settings.name = 'Non-Color'
    return im
def set_target(im):
    for m in body.data.materials:
        nt = m.node_tree; n = nt.nodes.get('CIBLE') or nt.nodes.new('ShaderNodeTexImage'); n.name = 'CIBLE'; n.image = im
        nt.nodes.active = n
def bake(kind, im, **kw):
    set_target(im); t = time.time()
    bpy.ops.object.bake(type=kind, **kw); log(f'cuisson {kind} : {time.time() - t:.0f} s')
    im.filepath_raw = os.path.join(TMP, im.name + '.png'); im.file_format = 'PNG'; im.save()

imC = new_img('grimpeur_couleur'); bake('DIFFUSE', imC, pass_filter={'COLOR'})
imR = new_img('grimpeur_rugosite', True); bake('ROUGHNESS', imR)
scene.cycles.samples = max(4, int(96 * Q)); scene.world.light_settings.distance = 2.5
imA = new_img('grimpeur_ao', True); bake('AO', imA)
scene.cycles.samples = max(2, int(16 * Q))
for m in body.data.materials:  # métal : sortie émission
    nt = m.node_tree; nt.links.new(nt.nodes['EMIT_METAL'].outputs[0], nt.nodes['Material Output'].inputs['Surface'])
imM = new_img('grimpeur_metal', True); bake('EMIT', imM)
for m in body.data.materials:
    nt = m.node_tree; nt.links.new(nt.nodes['Principled BSDF'].outputs[0], nt.nodes['Material Output'].inputs['Surface'])
scene.cycles.samples = max(4, int(32 * Q))
imN = new_img('grimpeur_normales', True); bake('NORMAL', imN, normal_space='TANGENT')

# ORM (R = occlusion, G = rugosité, B = métal)
log('ORM')
def px(im):
    a = np.empty(TEX * TEX * 4, np.float32); im.pixels.foreach_get(a); return a.reshape(TEX, TEX, 4)
A, Rg, Mt = px(imA), px(imR), px(imM)
orm = np.ones((TEX, TEX, 4), np.float32); orm[..., 0] = 0.25 + 0.75 * A[..., 0]; orm[..., 1] = Rg[..., 0]; orm[..., 2] = Mt[..., 0]
imO = new_img('grimpeur_orm', True); imO.pixels.foreach_set(orm.ravel()); imO.filepath_raw = os.path.join(TMP, 'grimpeur_orm.png'); imO.file_format = 'PNG'; imO.save()

# ---------------------------------------------------------------- matériau final de la coque (glTF : couleur, ORM, normales)
fin = bpy.data.materials.new('coque'); fin.use_nodes = True; nt = fin.node_tree; N, L = nt.nodes, nt.links
bs = N['Principled BSDF']
tC = N.new('ShaderNodeTexImage'); tC.image = imC; L.new(tC.outputs[0], bs.inputs['Base Color'])
tO = N.new('ShaderNodeTexImage'); tO.image = imO; sp = N.new('ShaderNodeSeparateColor'); L.new(tO.outputs[0], sp.inputs[0])
L.new(sp.outputs[1], bs.inputs['Roughness']); L.new(sp.outputs[2], bs.inputs['Metallic'])
tN = N.new('ShaderNodeTexImage'); tN.image = imN; nm = N.new('ShaderNodeNormalMap'); L.new(tN.outputs[0], nm.inputs['Color']); L.new(nm.outputs[0], bs.inputs['Normal'])
grp = bpy.data.node_groups.get('glTF Material Output') or bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree')
if not any(s.name == 'Occlusion' for s in grp.interface.items_tree):
    grp.interface.new_socket(name='Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
gn = N.new('ShaderNodeGroup'); gn.node_tree = grp; L.new(sp.outputs[0], gn.inputs['Occlusion'])
body.data.materials.clear(); body.data.materials.append(fin)
for p in body.data.polygons: p.material_index = 0

# ---------------------------------------------------------------- export
os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.object.select_all(action='DESELECT')
for o in groups.values(): o.select_set(True)
GLB = os.path.join(TMP, 'grimpeur-passagers.glb')
kw = dict(filepath=GLB, export_format='GLB', use_selection=True, export_apply=True, export_yup=True, export_tangents=True,
          export_image_format='JPEG', export_jpeg_quality=88, export_cameras=False, export_lights=False)
try: bpy.ops.export_scene.gltf(**kw)
except TypeError as e:
    log('export : option refusée, nouvel essai sans qualité JPEG :', e); kw.pop('export_jpeg_quality'); bpy.ops.export_scene.gltf(**kw)
# .glb → glTF JSON : le tampon binaire (géométrie et images) devient une donnée base64 dans le JSON
import json, struct, base64
with open(GLB, 'rb') as f: raw = f.read()
assert raw[:4] == b'glTF'
off, doc, binc = 12, None, b''
while off < len(raw):
    ln, typ = struct.unpack_from('<I4s', raw, off); chunk = raw[off + 8: off + 8 + ln]; off += 8 + ln
    if typ == b'JSON': doc = json.loads(chunk)
    elif typ == b'BIN\x00': binc = chunk
doc['buffers'][0]['uri'] = 'data:application/octet-stream;base64,' + base64.b64encode(binc).decode('ascii')
with open(OUT, 'w', encoding='utf-8') as f: json.dump(doc, f, separators=(',', ':'))
log('exporté :', OUT, f'{os.path.getsize(OUT) / 1e6:.2f} Mo (glb : {len(raw) / 1e6:.2f} Mo)')

# ---------------------------------------------------------------- rendus de contrôle (rubans du câble ajoutés pour le contexte, non exportés)
if PREV:
    os.makedirs(PREV, exist_ok=True)
    rib = flat_mat('ruban', 0x3a3f46, rough=0.4, metal=0.3)
    for k in range(4):
        a = k * math.pi / 2; o = box(RT, RW, 160, (SQ, 0, 0), rib, bevel=0, group='coque', name='ruban'); o.matrix_world = Matrix.Rotation(a, 4, 'Z') @ o.matrix_basis
    scene.world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.004, 0.005, 0.008, 1)
    sun = bpy.data.lights.new('soleil', 'SUN'); sun.energy = 4.5; sun.angle = math.radians(0.6)
    so = bpy.data.objects.new('soleil', sun); scene.collection.objects.link(so); so.rotation_euler = (math.radians(62), 0, math.radians(35))
    fill = bpy.data.lights.new('planete', 'SUN'); fill.energy = 0.35; fill.color = (1.0, 0.62, 0.4)
    fo = bpy.data.objects.new('planete', fill); scene.collection.objects.link(fo); fo.rotation_euler = (math.radians(175), 0, 0)
    cam = bpy.data.cameras.new('cam'); co = bpy.data.objects.new('cam', cam); scene.collection.objects.link(co); scene.camera = co
    scene.render.resolution_x, scene.render.resolution_y = 1280, 800
    scene.cycles.samples = max(8, int(96 * Q)); scene.cycles.use_denoising = True
    scene.view_settings.view_transform = 'AgX'
    def shot(name, loc, tgt, lens=35):
        co.location = loc; d = Vector(tgt) - Vector(loc); co.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler(); cam.lens = lens
        scene.render.filepath = os.path.join(PREV, name + '.png'); t = time.time(); bpy.ops.render.render(write_still=True); log(f'rendu {name} : {time.time() - t:.0f} s')
    shot('trois-quarts', (52, -44, 26), (0, 0, 2), 35)
    shot('dessous', (40, -30, -38), (0, 0, -6), 32)
    shot('roues', (24, -12, 22), (12, 0, 14), 40)
log('terminé')
