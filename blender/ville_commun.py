# ============================================================================
#  VILLE — outils communs du kit de bâtiments (importé par ville_batiments.py et ville_rajouts.py)
#
#  Repère Blender du kit : +X → +s (le long de l'anneau), +Y → +y (axial, à rot = 0 ; corrige le § 2), +Z → haut,
#  en mètres ; origine d'un module au centre de son emprise, à sa base. Export glTF Y-up : (x, y, z) Blender → (x, z, −y) ;
#  le +Z glTF est le +Z local de mtx()/frameAt (interior.js), qui pointe vers −y station à rot = 0.
#
#  · Maillage(nom)              : constructeur (faces, matériaux ville_*, UV en mètres par projection, UV explicites)
#  · Façade                     : repère d'une façade (origine, tangente, normale sortante) pour poser murs et baies
#  · mur_percé(…)               : mur découpé autour d'ouvertures, tableaux, vitres (atlas des fenêtres) et appuis
#  · cuire_sommets(objets, …)   : occlusion (R), crasse et coulures (G), usure des arêtes (B) dans COLOR_0
#  · VILLE_Q (0,25 essais → 1 final) : échantillons de cuisson
# ============================================================================
import bpy, bmesh, math, os, sys, json, time
import numpy as np
from mathutils import Vector, Matrix
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import atelier
from atelier import log, lin

Q = float(os.environ.get('VILLE_Q', 0.25))
V3 = Vector
UP = V3((0, 0, 1))

# ---------------------------------------------------------------- matériaux : emplacements nommés (remplacés par ville/kit.js)
APERCU = {   # couleur d'aperçu dans Blender seulement
    'beton': 0x8a8780, 'tole': 0x7a5a40, 'metal': 0x4a5058, 'vitre': 0x1a2430, 'fenetre': 0x302a24, 'neon': 0xff40a0,
    'brique': 0x7a4a38, 'enduit': 0xb0a890, 'bois': 0x6a6050, 'bache': 0xc8c0b0, 'bitume': 0x303030, 'conteneur': 0x8a4030}
def mat(name):
    m = bpy.data.materials.get(name)
    if m: return m
    m = bpy.data.materials.new(name)
    key = next((k for k in APERCU if k in name), 'beton')
    m.diffuse_color = lin(APERCU[key])
    return m

# ---------------------------------------------------------------- constructeur de maillage
def _uvbox(p, n):
    """UV en mètres par projection selon l'axe dominant de la normale (murs : u horizontal, v = hauteur)."""
    ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
    if az >= ax and az >= ay: return (p.x, p.y if n.z >= 0 else -p.y)
    if ax >= ay: return ((p.y if n.x >= 0 else -p.y), p.z)
    return ((-p.x if n.y >= 0 else p.x), p.z)

class Maillage:
    def __init__(s, name):
        s.name = name; s.V = []; s.F = []; s.M = []; s.UV = []
    def face(s, pts, m, uv=None):
        pts = [V3(p) for p in pts]
        if len(pts) < 3: return
        n = (pts[1] - pts[0]).cross(pts[2] - pts[0])
        if len(pts) == 4: n = n + (pts[2] - pts[0]).cross(pts[3] - pts[0])
        if n.length < 1e-9: return
        n.normalize()
        base = len(s.V); s.V.extend(tuple(p) for p in pts)
        s.F.append(tuple(range(base, base + len(pts)))); s.M.append(m)
        s.UV.append(uv if uv is not None else [_uvbox(p, n) for p in pts])
    def quad(s, a, b, c, d, m, uv=None): s.face([a, b, c, d], m, uv)
    def box(s, x0, y0, z0, x1, y1, z1, m, skip=(), mt=None, mb=None):
        """Pavé aligné. skip ⊂ {'haut','bas','+x','-x','+y','-y'} ; mt / mb : matériaux du dessus / dessous."""
        P = lambda x, y, z: V3((x, y, z))
        if x0 > x1 + 1e-6 or y0 > y1 + 1e-6 or z0 > z1 + 1e-6:   # garde-fou des petites emprises (dimension négative)
            raise ValueError(f'{s.name} : pavé retourné {(x0, y0, z0)} → {(x1, y1, z1)}')
        if '-y' not in skip: s.quad(P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1), m)
        if '+y' not in skip: s.quad(P(x1, y1, z0), P(x0, y1, z0), P(x0, y1, z1), P(x1, y1, z1), m)
        if '+x' not in skip: s.quad(P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1), P(x1, y0, z1), m)
        if '-x' not in skip: s.quad(P(x0, y1, z0), P(x0, y0, z0), P(x0, y0, z1), P(x0, y1, z1), m)
        if 'haut' not in skip: s.quad(P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1), mt or m)
        if 'bas' not in skip: s.quad(P(x0, y1, z0), P(x1, y1, z0), P(x1, y0, z0), P(x0, y0, z0), mb or m)
    def boxc(s, c, d, m, **k):
        s.box(c[0] - d[0] / 2, c[1] - d[1] / 2, c[2], c[0] + d[0] / 2, c[1] + d[1] / 2, c[2] + d[2], m, **k)
    def cyl(s, c, r, h, m, n=8, caps=True, axis='z', r2=None):
        """Cylindre (ou tronc de cône si r2) de base c, d'axe z (ou 'x', 'y')."""
        r2 = r if r2 is None else r2
        def P(a, rr, z):
            u, v = math.cos(a) * rr, math.sin(a) * rr
            if axis == 'z': return V3((c[0] + u, c[1] + v, c[2] + z))
            if axis == 'x': return V3((c[0] + z, c[1] + u, c[2] + v))
            return V3((c[0] + v, c[1] + z, c[2] + u))
        L = 2 * math.pi * r
        for i in range(n):
            a0, a1 = 2 * math.pi * i / n, 2 * math.pi * (i + 1) / n
            uv = [(L * i / n, 0), (L * (i + 1) / n, 0), (L * (i + 1) / n, h), (L * i / n, h)]
            if axis == 'z': s.quad(P(a0, r, 0), P(a1, r, 0), P(a1, r2, h), P(a0, r2, h), m, uv)
            else: s.quad(P(a0, r, 0), P(a0, r2, h), P(a1, r2, h), P(a1, r, 0), m, [uv[0], uv[3], uv[2], uv[1]])
        if caps:
            top = [P(2 * math.pi * i / n, r2, h) for i in range(n)]
            bot = [P(2 * math.pi * i / n, r, 0) for i in reversed(range(n))]
            if axis == 'z': s.face(top, m); s.face(bot, m)
            else: s.face(list(reversed(top)), m); s.face(list(reversed(bot)), m)
    def tube(s, pts, r, m, n=6):
        """Tuyau le long d'une polyligne (sections orientées par le segment)."""
        for a, b in zip(pts[:-1], pts[1:]):
            a, b = V3(a), V3(b); d = b - a; L = d.length
            if L < 1e-6: continue
            q = V3((0, 0, 1)).rotation_difference(d.normalized())
            ring = [q @ V3((math.cos(2 * math.pi * i / n) * r, math.sin(2 * math.pi * i / n) * r, 0)) for i in range(n)]
            C = 2 * math.pi * r
            for i in range(n):
                j = (i + 1) % n
                s.quad(a + ring[i], a + ring[j], b + ring[j], b + ring[i], m,
                       [(C * i / n, 0), (C * (i + 1) / n, 0), (C * (i + 1) / n, L), (C * i / n, L)])
    def extend(s, other, M=None):
        """Ajoute un autre maillage (transformé par la matrice M)."""
        for f, m, uv in zip(other.F, other.M, other.UV):
            pts = [V3(other.V[i]) for i in f]
            if M is not None: pts = [M @ p for p in pts]
            base = len(s.V); s.V.extend(tuple(p) for p in pts); s.F.append(tuple(range(base, base + len(pts)))); s.M.append(m); s.UV.append(uv)
    def tris(s): return sum(len(f) - 2 for f in s.F)
    def build(s, weld=0.002):
        me = bpy.data.meshes.new(s.name)
        me.from_pydata(s.V, [], s.F)
        mats = sorted(set(s.M)); mi = {m: i for i, m in enumerate(mats)}
        for m in mats: me.materials.append(mat(m))
        me.polygons.foreach_set('material_index', [mi[m] for m in s.M])
        flat = np.array([c for uvs in s.UV for uv in uvs for c in uv], np.float32)
        uv = me.uv_layers.new(name='UVMap'); uv.data.foreach_set('uv', flat)
        me.validate(); me.update()
        o = bpy.data.objects.new(s.name, me); bpy.context.scene.collection.objects.link(o)
        bm = bmesh.new(); bm.from_mesh(me)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=weld)
        bm.to_mesh(me); bm.free()
        for p in me.polygons: p.use_smooth = False
        return o

# ---------------------------------------------------------------- façades
class Facade:
    """Repère d'une façade : origine (coin gauche vu de l'extérieur, au pied), tangente t (vers la droite), normale n sortante."""
    def __init__(s, o, t, n, L):
        s.o, s.t, s.n, s.L = V3(o), V3(t).normalized(), V3(n).normalized(), L
    def p(s, u, z, d=0.0):  # u le long, z hauteur, d vers l'extérieur
        return s.o + s.t * u + s.n * d + UP * z
    def rot(s):  # angle (rad) autour de Z qui amène −Y sur n (pour les objets dont la face avant regarde −Y)
        return math.atan2(s.n.x, -s.n.y)

def facades(W, D, inset=0.0):
    """Les quatre façades d'une emprise W (X) × D (Y), centrée ; inset = retrait du plan de mur."""
    w, d = W / 2 - inset, D / 2 - inset
    return [Facade((-w, -d, 0), (1, 0, 0), (0, -1, 0), 2 * w),   # face −Y Blender = +Z glTF (vers −y station à rot = 0) : façade principale
            Facade((w, -d, 0), (0, 1, 0), (1, 0, 0), 2 * d),     # face +X
            Facade((w, d, 0), (-1, 0, 0), (0, 1, 0), 2 * w),     # face +Y
            Facade((-w, d, 0), (0, -1, 0), (-1, 0, 0), 2 * d)]   # face −X

def _cuts(a, b, step):
    n = max(1, int(round((b - a) / step)))
    return [a + (b - a) * i / n for i in range(n + 1)]

class Fenetres:
    """Numérotation des vitres d'un module (u de l'atlas = numéro + u local) : la page allume chaque vitre au hasard."""
    def __init__(s): s.k = 0
    def uv(s, ccw=True):
        k = s.k; s.k += 1
        return [(k + 0.02, 0.02), (k + 0.98, 0.02), (k + 0.98, 0.98), (k + 0.02, 0.98)]

def vitre(m, F, u0, u1, z0, z1, d, matv, fen):
    m.quad(F.p(u0, z0, d), F.p(u1, z0, d), F.p(u1, z1, d), F.p(u0, z1, d), matv, fen.uv())

def mur_perce(m, F, u0, u1, z0, z1, ouvertures, mm, d=0.0, pas=2.0, tableau=None, pasz=None):
    """Mur plan de [u0,u1]×[z0,z1] à la distance d du plan de façade, découpé autour des ouvertures
    (u0,u1,z0,z1, profondeur) ; tableaux (côtés de l'ouverture) en matériau `tableau` (défaut mm).
    La grille de découpe (pas en mètres) densifie les sommets pour la cuisson."""
    us = set(_cuts(u0, u1, pas)); zs = set(_cuts(z0, z1, pasz or pas))
    for o in ouvertures: us.update((o[0], o[1])); zs.update((o[2], o[3]))
    us = sorted(x for x in us if u0 - 1e-6 <= x <= u1 + 1e-6); zs = sorted(z for z in zs if z0 - 1e-6 <= z <= z1 + 1e-6)
    def hole(uc, zc):
        for o in ouvertures:
            if o[0] < uc < o[1] and o[2] < zc < o[3]: return True
        return False
    for i in range(len(us) - 1):
        for j in range(len(zs) - 1):
            a, b, c, e = us[i], us[i + 1], zs[j], zs[j + 1]
            if b - a < 1e-5 or e - c < 1e-5 or hole((a + b) / 2, (c + e) / 2): continue
            m.quad(F.p(a, c, d), F.p(b, c, d), F.p(b, e, d), F.p(a, e, d), mm)
    tb = tableau or mm
    for o in ouvertures:
        a, b, c, e, prof = o[:5]
        if prof <= 0: continue
        m.quad(F.p(a, c, d), F.p(a, e, d), F.p(a, e, d - prof), F.p(a, c, d - prof), tb)          # gauche
        m.quad(F.p(b, e, d), F.p(b, c, d), F.p(b, c, d - prof), F.p(b, e, d - prof), tb)          # droite
        m.quad(F.p(a, e, d), F.p(b, e, d), F.p(b, e, d - prof), F.p(a, e, d - prof), tb)          # linteau
        m.quad(F.p(b, c, d), F.p(a, c, d), F.p(a, c, d - prof), F.p(b, c, d - prof), tb)          # appui

def appui(m, F, u0, u1, z, d, mm, saillie=0.12, h=0.06):
    """Appui de fenêtre saillant (pavé) sous une ouverture."""
    a, b = F.p(u0 - 0.05, z - h, d), F.p(u1 + 0.05, z - h, d)
    pts = [a, b, b + F.n * saillie, a + F.n * saillie]
    top = [p + UP * h for p in pts]
    m.quad(pts[0], pts[1], top[1], top[0], mm) if False else None
    m.quad(pts[1], pts[2], top[2], top[1], mm); m.quad(pts[3], pts[0], top[0], top[3], mm)
    m.quad(pts[2], pts[3], top[3], top[2], mm); m.quad(top[0], top[1], top[2], top[3], mm); m.quad(pts[3], pts[2], pts[1], pts[0], mm)

def dalle(m, W, D, z0, z1, mm, debord=0.0, mt=None, mb=None):
    w, d = W / 2 + debord, D / 2 + debord
    m.box(-w, -d, z0, w, d, z1, mm, mt=mt, mb=mb)

def grille_plane(m, F, u0, u1, z0, z1, d, mm):
    """Plan à découpe (grillage, garde-corps) : UV en mètres, visible des deux côtés (matériau double face côté page)."""
    m.quad(F.p(u0, z0, d), F.p(u1, z0, d), F.p(u1, z1, d), F.p(u0, z1, d), mm, [(u0, 0), (u1, 0), (u1, z1 - z0), (u0, z1 - z0)])

def bande(m, pts, k, mm='ville_bandes', longueur=None, v0=0.0, v1=1.0):
    """Quadrilatère texturé par la bande k (0..7) de la feuille de bandes ; u en mètres / 8."""
    a, b, c, d = [V3(p) for p in pts]
    L = longueur or (b - a).length
    top, bot = 1 - k / 8 - v0 / 8, 1 - k / 8 - v1 / 8
    m.quad(a, b, c, d, mm, [(0, bot), (L / 8, bot), (L / 8, top), (0, top)])

# ---------------------------------------------------------------- points d'attache et prises
class Points:
    """Ancres de passerelles et prises de rajouts d'un module, dans le repère Blender."""
    def __init__(s): s.ancres = []; s.prises = []
    def ancre(s, p, n): s.ancres.append((V3(p), V3(n).normalized()))
    def prise(s, typ, p, n=(0, 0, 1), **k): s.prises.append(dict(type=typ, p=V3(p), n=V3(n).normalized(), **k))

def gl(p):   # Blender → glTF / repère station local (x, z, −y)
    return [round(p.x, 3), round(p.z, 3), round(-p.y, 3)]

def creer_ancres(o, pts, prefix):
    """Objets vides ancre_<n> enfants du module ; leur −Y local = normale sortante."""
    out = []
    for i, (p, n) in enumerate(pts.ancres):
        e = bpy.data.objects.new(f'ancre_{i}__{prefix}', None); e.empty_display_size = 0.6; e.empty_display_type = 'SINGLE_ARROW'
        bpy.context.scene.collection.objects.link(e)
        e.rotation_euler = (0, 0, math.atan2(n.x, -n.y))
        e.location = p; e.parent = o
        out.append(e)
    return out

# ---------------------------------------------------------------- cuisson des couleurs de sommets (lancer de rayons, processeur)
#  Une occlusion évaluée exactement aux sommets tombe toujours dans les angles (un grand quad n'a que ses coins) :
#  chaque coin est donc évalué en un point rentré vers le centre de sa face (0,4 m au plus), décalé de 2 cm.
#  Aucune carte graphique : les autres sessions gardent la RTX pour leurs cuissons.
def _directions(n):
    """n directions de l'hémisphère +Z, réparties en spirale, pondérées en cosinus."""
    out = []
    ga = math.pi * (3 - math.sqrt(5))
    for i in range(n):
        u = (i + 0.5) / n; r = math.sqrt(u); a = i * ga
        out.append(V3((r * math.cos(a), r * math.sin(a), math.sqrt(max(0.0, 1 - u)))))
    return out

def _arbre(o, others):
    from mathutils.bvhtree import BVHTree
    bm = bmesh.new()
    for x in others:
        me_tmp = x.data.copy(); me_tmp.transform(Matrix.Translation(x.location - o.location))
        bm.from_mesh(me_tmp); bpy.data.meshes.remove(me_tmp)
    tree = BVHTree.FromBMesh(bm); bm.free()
    return tree

def cuire_sommets(objs, contexte=None, pied=None, portee=4.0, recoin=0.9):
    """COLOR_0 (attribut « couleur », par coin) : R occlusion (rayons sur `portee` m), G crasse (recoins à moins de
    `recoin` m, coulures sous les saillies, taches, pied des rez-de-chaussée), B usure (taches d'usure, arêtes saillantes).
    `contexte` : objets occultants seulement (étages voisins), reconnus à leur position x, y identique à celle du module.
    `pied` : modules posés au sol (éclaboussures sur 1,4 m). VILLE_Q règle le nombre de rayons (12 → 48)."""
    from mathutils import noise
    contexte = list(contexte or []); pied = set(pied or [])
    NR = max(12, int(48 * Q)); dirs = _directions(NR)
    t = time.time(); nrays = 0
    for o in objs:
        others = [x for x in objs + contexte if abs(x.location.x - o.location.x) < 1e-3 and abs(x.location.y - o.location.y) < 1e-3]
        tree = _arbre(o, others)
        me = o.data
        if 'couleur' in me.color_attributes: me.color_attributes.remove(me.color_attributes['couleur'])
        ca = me.color_attributes.new('couleur', 'BYTE_COLOR', 'CORNER')
        me.color_attributes.active_color = ca
        try: me.attributes.default_color_name = 'couleur'
        except Exception: pass
        n = len(me.loops); c = np.ones((n, 4), np.float32)
        vi = np.empty(n, np.int32); me.loops.foreach_get('vertex_index', vi)
        co = [v.co.copy() for v in me.vertices]
        sol = o in pied
        for p in me.polygons:
            nr = p.normal.copy(); ctr = p.center.copy()
            tg = (V3((0, 0, 1)) if abs(nr.z) < 0.9 else V3((1, 0, 0))).cross(nr).normalized(); bt = nr.cross(tg)
            D = [tg * d.x + bt * d.y + nr * d.z for d in dirs]
            for li in p.loop_indices:
                v = co[vi[li]]; dv = ctr - v; L = dv.length
                q = v + dv * (min(0.4, L * 0.45) / L if L > 1e-6 else 0) + nr * 0.02
                occ = cav = 0.0
                for d in D:
                    h = tree.ray_cast(q, d, portee)
                    if h[0] is not None:
                        occ += 1.0 - (h[3] / portee) ** 0.8
                        if h[3] < recoin: cav += 1.0
                nrays += NR
                ao = 1.0 - occ / NR
                g = (cav / NR) ** 0.9 * 1.1
                if abs(nr.z) < 0.5:   # coulures sous les saillies : rayon vertical
                    h = tree.ray_cast(q + nr * 0.01, UP, 3.0)
                    if h[0] is not None: g += 0.7 * (1.0 - h[3] / 3.0) ** 0.7
                wq = q + o.location
                g += max(0.0, noise.noise(wq * 0.3) * 0.5 + 0.1) * 0.5
                if sol: g += 0.55 * max(0.0, 1.0 - q.z / 1.4)
                us = max(0.0, noise.noise(wq * 0.9 + V3((7.1, 3.3, 1.7))) * 0.8 + 0.25)
                c[li, 0] = ao; c[li, 1] = min(1.0, g); c[li, 2] = min(1.0, us)
        ca.data.foreach_set('color', c.ravel())
    dt = time.time() - t
    log(f'occlusion des sommets : {len(objs)} modules, {nrays / 1e6:.2f} M rayons, {dt:.0f} s')
    return dt

# ---------------------------------------------------------------- export
def exporter(objs, path):
    """.glb Draco, sans images (matériaux remplacés par ville/kit.js d'après leur nom), COLOR_0 = « couleur »."""
    sel = list(objs) + [c for o in objs for c in o.children]
    for o in objs: atelier.triangulate(o)
    return atelier.export_glb(sel, path, draco=True, image_format='NONE', yup=True,
                              export_vertex_color='ACTIVE', export_active_vertex_color_when_no_material=True,
                              export_all_vertex_colors=False, export_materials='EXPORT', export_attributes=False,
                              export_draco_position_quantization=14, export_draco_texcoord_quantization=14,
                              export_draco_normal_quantization=10, export_extras=False, export_normals=True)
