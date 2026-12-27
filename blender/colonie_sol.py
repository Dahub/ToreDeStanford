# ============================================================================
#  Sol d'Ashar IV (surface/terrain.js) : textures à grande échelle et roches.
#  blender -b --factory-startup -P blender/colonie_sol.py -- . [textures | pierre | roches] [apercu]
#  → modeles/colonie/ : roches.glb ; materiaux/sol_geo.webp (R nappes de basalte, G traînées de vent, B poussière claire),
#    materiaux/sol_relief.webp (R, G pente du relief fin : petits cratères et rides ; B hauteur)
#    materiaux/sol_roche_c.webp, _n : pierre volcanique des roches
#  Toutes les textures se répètent sans couture. Roches : rayon ≈ 1 m, posées à z = 0, COLOR_0 : R occlusion, G poussière.
# ============================================================================
import bpy, bmesh, math, os, sys, time, random, tempfile
import numpy as np
from mathutils import Vector as V3, noise, Matrix
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ville_commun as VC
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ROOT = argv[0] if argv else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.abspath(os.path.join(ROOT, 'modeles', 'colonie')); MAT = os.path.join(OUT, 'materiaux')
bpy.ops.wm.read_factory_settings(use_empty=True)

# ---------------------------------------------------------------- textures (bruit filtré dans l'espace des fréquences : répétable)
N = 1024
def champ(seed, beta, f0=1, f1=N / 2, etire=1.0, ang=0.0):
    """Bruit en 1/f^beta entre f0 et f1 cycles ; etire > 1 : allongé dans la direction ang. Rendu uniforme entre 0 et 1."""
    F = np.fft.fft2(np.random.default_rng(seed).standard_normal((N, N))); k = np.fft.fftfreq(N) * N; KX, KY = np.meshgrid(k, k)
    u = KX * math.cos(ang) + KY * math.sin(ang); v = -KX * math.sin(ang) + KY * math.cos(ang); K = np.hypot(u * etire, v); K[0, 0] = 1
    A = K ** (-beta) * (1 / (1 + (f0 / K) ** 6)) * (1 / (1 + (K / f1) ** 6)); A[0, 0] = 0
    return np.fft.ifft2(F * A).real
def uni(a): r = np.empty(a.size); r[np.argsort(a, axis=None)] = np.linspace(0, 1, a.size); return r.reshape(a.shape)
def st(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def decale(a, dx, dy):
    """Échantillonne a en se déplaçant de (dx, dy) pixels (déformation, répétable)."""
    Y, X = np.mgrid[0:N, 0:N]; return a[(Y + dy).astype(int) % N, (X + dx).astype(int) % N]
def ecrire(nom, C, q=92):
    im = bpy.data.images.new(nom, N, N); im.colorspace_settings.name = 'Non-Color'; p = np.ones((N, N, 4), np.float32); p[..., :3] = np.clip(C, 0, 1)
    im.pixels.foreach_set(p.ravel()); im.filepath_raw = os.path.join(MAT, nom + '.webp'); im.file_format = 'WEBP'; im.save(quality=q)

def textures():
    wx, wy = champ(1, 1.8, 2, 40), champ(2, 1.8, 2, 40); wx *= 26 / wx.std(); wy *= 26 / wy.std()
    bas = uni(decale(champ(3, 1.55, 2, 300), wx, wy)); vent = uni(decale(champ(4, 1.0, 5, 200, 7, .35), wx * .35, wy * .35))
    # les nappes s'effilochent dans le sens du vent
    R = np.clip(uni(bas + .22 * vent + .05 * uni(champ(5, .6, 40, 400))), 0, 1); B = uni(decale(champ(6, 1.35, 3, 220), wx * .8, -wy * .8) * 1.0)
    ecrire('sol_geo', np.stack([R, vent, B], -1))
    # relief fin (carreau de 190 m) : cratères de 2 à 40 m, rides éoliennes par plages, grain
    H = champ(7, 1.7, 2, 300); H *= .55 / H.std(); m = 190 / N; rg = np.random.default_rng(12); Y, X = np.mgrid[0:N, 0:N]
    for i in range(420):
        r = min(9, 1.0 * (1 - rg.random()) ** (-1 / 1.7)) / m; cx, cy = rg.random(2) * N; age = rg.uniform(.35, 1)
        dx = (X - cx + N / 2) % N - N / 2; dy = (Y - cy + N / 2) % N - N / 2; q = np.hypot(dx, dy) / r
        H += age * r * m * .24 * np.where(q < 1, -(1 - q * q) + .22 * q ** 6, .22 * np.exp(-(q - 1) / .32))
    ph = (X * math.cos(.35 + math.pi / 2) + Y * math.sin(.35 + math.pi / 2)) / N
    a, b = round(38 * math.cos(.35 + math.pi / 2)), round(38 * math.sin(.35 + math.pi / 2)); P = (X * a + Y * b) / N + wx * .035
    f = P % 1; rides = np.where(f < .72, f / .72, (1 - f) / .28); H += .16 * rides * st(.5, .8, uni(champ(8, 1.6, 2, 30)))
    gx = (np.roll(H, -1, 1) - np.roll(H, 1, 1)) / (2 * m); gy = (np.roll(H, -1, 0) - np.roll(H, 1, 0)) / (2 * m)
    big = champ(7, 1.7, 2, 6); h = H - 0; h = (h - h.mean()) / (6 * h.std()) + .5
    ecrire('sol_relief', np.stack([.5 - gx * .5, .5 - gy * .5, h], -1), 95)

def texture_roche():
    """Roche volcanique sèche (une répétition ≈ 2,2 rayons) : bancs discrets, grain, fissures, croûte claire."""
    wx, wy = champ(31, 1.7, 2, 40), champ(32, 1.7, 2, 40); wx *= 22 / wx.std(); wy *= 22 / wy.std(); gros = uni(champ(33, 1.4, 3, 60)); grain = uni(champ(34, .7, 20, 500)); bancs = uni(decale(champ(35, .9, 4, 90, 9, 0), wx * .4, wy))
    f = np.abs(decale(champ(36, 1.5, 4, 50), wx, wy)); f /= f.std(); fis = 1 - st(.0, .07, f); fis *= st(.45, .7, uni(champ(37, 1.5, 2, 8)))
    trous = st(.93, .985, uni(champ(38, .2, 30, 90))); H = 1.0 * gros + .5 * bancs + .22 * grain - .55 * fis - .3 * trous
    lum = (.62 + .5 * gros + .25 * (bancs - .5) + .35 * (grain - .5)) * (1 - .6 * fis) * (1 - .4 * trous); croute = st(.6, .85, uni(gros + .5 * grain + .5 * bancs))[..., None]
    C = lum[..., None] * ((1 - croute) * np.array([.150, .112, .092]) + croute * np.array([.235, .160, .112])); ecrire('sol_roche_c', np.where(C < .0031308, C * 12.92, 1.055 * np.clip(C, 1e-6, 1) ** (1 / 2.4) - .055), 90)
    k = 9; gx = (np.roll(H, -1, 1) - np.roll(H, 1, 1)) * k; gy = (np.roll(H, -1, 0) - np.roll(H, 1, 0)) * k; n = np.sqrt(gx * gx + gy * gy + 1)
    ecrire('sol_roche_n', np.stack([.5 - gx / n / 2, .5 - gy / n / 2, .5 + .5 / n], -1), 93)

# ---------------------------------------------------------------- roches
def roche(seed, sub=4, ech=(1, 1, .7), plans=14, prof=(.55, .9), grain=.05, strates=0, tris=320):
    """Bloc : sphère taillée par des plans, grain, strates horizontales éventuelles ; maillage simplifié à tris triangles."""
    r = random.Random(seed); bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1)
    P = [(V3((r.gauss(0, 1), r.gauss(0, 1), r.gauss(0, .8))).normalized(), r.uniform(*prof)) for _ in range(plans)]; o = V3((seed * 3.1, seed * 1.7, seed))
    for v in bm.verts:
        p = v.co.copy()
        for n, d in P:
            e = p.dot(n) - d
            if e > 0: p -= n * e
        p *= 1 + grain * 2.2 * noise.fractal(p * 1.6 + o, 1, 2, 3) + grain * .8 * noise.noise(p * 7 + o)
        if strates: k = math.sin(p.z * strates + noise.noise(p * 1.2 + o) * 1.2); p.x *= 1 + .09 * k; p.y *= 1 + .09 * k
        v.co = (p.x * ech[0], p.y * ech[1], p.z * ech[2])
    me = bpy.data.meshes.new('r'); bm.to_mesh(me); bm.free(); ob = bpy.data.objects.new('r', me); bpy.context.collection.objects.link(ob)
    mo = ob.modifiers.new('d', 'DECIMATE'); mo.ratio = tris / len(me.polygons); dg = bpy.context.evaluated_depsgraph_get(); m2 = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    bpy.data.objects.remove(ob); V = [v.co.copy() for v in m2.vertices]; F = [tuple(p.vertices) for p in m2.polygons]; return V, F
def assembler(nom, blocs):
    """blocs : [(sommets, faces, position, rotation z, échelle, inclinaison)] → un objet posé, UV en boîte, COLOR_0."""
    V, F = [], []
    for (v, f, pos, rz, e, inc) in blocs:
        M = Matrix.Translation(pos) @ Matrix.Rotation(rz, 4, 'Z') @ Matrix.Rotation(inc, 4, 'X') @ Matrix.Scale(e, 4); b = len(V); V += [M @ p for p in v]; F += [tuple(b + i for i in q) for q in f]
    # sous le sol : on ne garde que les faces qui dépassent
    F = [f for f in F if max(V[i].z for i in f) > -.22]
    ut = sorted({i for f in F for i in f}); ix = {a: k for k, a in enumerate(ut)}; V = [V[i] for i in ut]; F = [tuple(ix[i] for i in f) for f in F]
    me = bpy.data.meshes.new(nom); me.from_pydata([tuple(v) for v in V], [], F); me.update(); me.shade_smooth()
    me.set_sharp_from_angle(angle=math.radians(38)); ob = bpy.data.objects.new(nom, me); bpy.context.collection.objects.link(ob)
    uv = me.uv_layers.new(name='UVMap'); 
    for p in me.polygons:
        n = p.normal; k = max(range(3), key=lambda i: abs(n[i])); a, b = [(1, 2), (0, 2), (0, 1)][k]
        for li in p.loop_indices: q = me.vertices[me.loops[li].vertex_index].co; uv.data[li].uv = (q[a] * .45, q[b] * .45)
    from mathutils.bvhtree import BVHTree
    T = BVHTree.FromPolygons([tuple(v) for v in V], F); D = [V3((math.cos(a) * c, math.sin(a) * c, s)) for s, c in ((.25, .97), (.6, .8), (.92, .39)) for a in [i * math.pi / 4 for i in range(8)]]
    col = me.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
    for i, v in enumerate(me.vertices):
        n = v.normal; t = w = 0
        for d in D:
            c = max(0, d.dot(n) * .7 + .3); w += c; t += c * (0 if T.ray_cast(v.co + n * .02, d, 1.6)[0] else 1)
        oc = (t / max(w, 1e-3)) * (.45 + .55 * min(1, max(0, v.co.z + .05) / .35)); dep = max(0, n.z - .55) / .45 * (.55 + .6 * noise.noise(v.co * 2.3)) + max(0, .16 - v.co.z) * 3
        col.data[i].color = (min(1, oc), min(1, max(0, dep)), 0, 1)
    m = bpy.data.materials.get('col_roche') or bpy.data.materials.new('col_roche'); me.materials.append(m); return ob
def roches():
    O = []; r = random.Random(5); R = lambda s, **k: roche(s, **k)
    O.append(assembler('roc_bloc_a', [(*R(11), V3((0, 0, .32)), 0, 1, .15)])); O.append(assembler('roc_bloc_b', [(*R(23, ech=(1.15, .75, .85), plans=9, prof=(.5, .8), grain=.03), V3((0, 0, .38)), 0, 1, -.2)]))
    O.append(assembler('roc_petit', [(*R(31, sub=3, plans=10, tris=70), V3((0, 0, .3)), 0, 1, .1)]))
    s = [(*R(40 + i, ech=(1.05 - .17 * i, .8 - .12 * i, .17), plans=11, prof=(.62, .92), grain=.04, tris=190), V3((.12 * i, -.08 * i, .06 + .2 * i)), .5 * i, 1, .04) for i in range(4)]; O.append(assembler('roc_dalle', s))
    O.append(assembler('roc_eperon', [(*R(51, ech=(.72, .55, 1.25), plans=12, grain=.05, strates=9, tris=420), V3((0, 0, .75)), 0, 1, .12), (*R(52, ech=(.5, .45, .8), strates=9, tris=220), V3((.62, .2, .35)), 1, 1, -.1), (*R(53, tris=110), V3((-.6, -.35, .1)), 2, .38, .3)]))
    A = [(*R(61, tris=230), V3((0, 0, .36)), 0, .75, .3), (*R(62, plans=9, tris=170), V3((.75, .2, .2)), 1.2, .5, -.3), (*R(63, tris=150), V3((-.55, .5, .16)), 2.1, .42, .4)]
    for i in range(9): a, d = r.random() * 6.28, r.uniform(.7, 1.25); A.append((*R(70 + i, sub=2, plans=8, tris=36), V3((math.cos(a) * d, math.sin(a) * d, .03)), a, r.uniform(.08, .2), .2))
    O.append(assembler('roc_amas', A)); G = []
    for i in range(16): a, d = r.random() * 6.28, r.random() ** .6; G.append((*R(90 + i, sub=2, plans=7, tris=26), V3((math.cos(a) * d, math.sin(a) * d, .015)), a, r.uniform(.05, .17), .2))
    O.append(assembler('roc_galets', G)); return O
t0 = time.time()
if 'roches' not in argv and 'pierre' not in argv: textures()
if 'roches' not in argv: texture_roche(); print('textures', round(time.time() - t0, 1), 's')
if 'textures' in argv or 'pierre' in argv: sys.exit(0)
O = roches(); print({o.name: len(o.data.polygons) for o in O}, round(time.time() - t0, 1), 's')
for o in bpy.data.objects: o.select_set(o in O)
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'roches.glb'), export_format='GLB', use_selection=True, export_yup=True, export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6, export_draco_position_quantization=13, export_materials='EXPORT', export_vertex_color='ACTIVE', export_all_vertex_colors=True, export_normals=True, export_texcoords=True)
if 'apercu' in argv:
    sc = bpy.context.scene
    for i, o in enumerate(O): o.location.x = (i % 4) * 2.8; o.location.y = -(i // 4) * 2.8
    m = bpy.data.materials['col_roche']; m.use_nodes = True; nt = m.node_tree; vc = nt.nodes.new('ShaderNodeVertexColor'); vc.layer_name = 'Color'; se = nt.nodes.new('ShaderNodeSeparateColor'); mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'
    nt.links.new(vc.outputs[0], se.inputs[0]); mx.inputs[6].default_value = (.16, .10, .07, 1); mx.inputs[7].default_value = (.42, .25, .15, 1); nt.links.new(se.outputs[1], mx.inputs[0]); nt.links.new(mx.outputs[2], nt.nodes['Principled BSDF'].inputs[0])
    bpy.ops.mesh.primitive_plane_add(size=60); su = bpy.data.lights.new('s', 'SUN'); su.energy = 4; so = bpy.data.objects.new('s', su); so.rotation_euler = (.9, .2, .6); sc.collection.objects.link(so)
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.5, .4, .33, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .5
    ca = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', ca); co.location = (4.2, -12.5, 6.5); co.rotation_euler = (1.08, 0, 0); ca.lens = 40; sc.collection.objects.link(co); sc.camera = co
    sc.render.engine = 'CYCLES'; sc.cycles.samples = 24; sc.render.resolution_x = 1300; sc.render.resolution_y = 700; sc.render.filepath = os.path.join(tempfile.gettempdir(), 'colonie_roches.png'); bpy.ops.render.render(write_still=True)
