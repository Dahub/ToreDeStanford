# ============================================================================
#  Passants de l'anneau (passants.js) : dix silhouettes habillées, version proche et version lointaine.
#  blender -b --factory-startup -P blender/ville_passants.py -- . [apercu]
#  → modeles/ville/passants/passants.glb (Draco) et passants.json
#
#  Repère : +X vers l'avant, +Y à gauche, +Z en haut, pieds à z = 0, taille 1,74 m (l'enfant est réduit par la page).
#  Pas de texture ni de squelette : tout est dans les sommets, l'animation se fait dans le nuanceur.
#    couleur   couleur de base × occlusion (blanc là où la page teinte)
#    UVMap     u : rugosité     v : jambe  0,5 + 0,5 × (côté × poids)   (+1 jambe gauche, −1 droite ; un manteau suit en partie)
#    UV1       u : teinte (0 aucune ; 0,25 haut ; 0,5 bas ; 0,75 peau ; 1 cheveux)   v : bras  0,5 + 0,5 × (côté × poids)
#  Pivots connus de la page : hanche 0,92 m, genou 0,49 m, épaule 1,41 m, coude 1,13 m.
# ============================================================================
import bpy, bmesh, math, os, sys, json
from mathutils import Vector as V3
from mathutils.bvhtree import BVHTree
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import atelier
from atelier import log, lin

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ROOT = argv[0] if argv else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUTDIR = os.path.join(ROOT, 'modeles', 'ville', 'passants')
AUCUNE, HAUT, BAS, PEAU, CHEV = 0.0, 0.25, 0.5, 0.75, 1.0
BLANC = (1, 1, 1)
def pas(a, b, x): t = min(1, max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t)
def H(h): return lin(h)[:3]

class Corps:
    def __init__(s, nom, proche): s.nom = nom; s.p = proche; s.V = []; s.F = []; s.A = []
    def loft(s, A, n, coul=BLANC, teinte=AUCUNE, rug=0.85, jambe=0.0, bras=0.0, carre=2.0, bouts=(True, True)):
        """A : anneaux (x, y, z, demi-profondeur, demi-largeur) de bas en haut. jambe, bras : nombre ou f(x, y, z)."""
        if not s.p: n = max(4, n // 2)
        val = lambda f, p: f(*p) if callable(f) else f
        def som(p): s.V.append(p); s.A.append((coul(*p) if callable(coul) else coul, teinte, rug, val(jambe, p), val(bras, p))); return len(s.V) - 1
        R = []
        for x, y, z, dx, dy in A:
            L = []
            for k in range(n):
                a = 2 * math.pi * (k + 0.5) / n; c, q = math.cos(a), math.sin(a); e = 2 / carre
                L.append(som((x + dx * math.copysign(abs(c) ** e, c), y + dy * math.copysign(abs(q) ** e, q), z)))
            R.append(L)
        for a, b in zip(R, R[1:]):
            for k in range(n): s.F.append((a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]))
        for i, (x, y, z, dx, dy) in ((0, A[0]), (-1, A[-1])):
            if not bouts[i]: continue
            L = R[i]; c = som((x, y, z)); 
            for k in range(n): s.F.append((L[(k + 1) % n], L[k], c) if i == 0 else (L[k], L[(k + 1) % n], c))
    def boite(s, x0, x1, y0, y1, z0, z1, **k): 
        c = 0.012; s.loft([((x0 + x1) / 2, (y0 + y1) / 2, z, (x1 - x0) / 2 * f, (y1 - y0) / 2 * f) for z, f in ((z0, .9), (z0 + c, 1), (z1 - c, 1), (z1, .9))], 12, carre=8, **k)
    def objet(s):
        me = bpy.data.meshes.new(s.nom); me.from_pydata(s.V, [], s.F); bm = bmesh.new(); bm.from_mesh(me)
        lot = bm.verts.layers.int.new('i'); bm.verts.ensure_lookup_table()
        for v in bm.verts: v[lot] = v.index
        bmesh.ops.triangulate(bm, faces=bm.faces); bm.normal_update(); ob = bm.copy()
        q = [ob.verts.new(p) for p in ((-3, -3, 0), (3, -3, 0), (3, 3, 0), (-3, 3, 0))]; ob.faces.new(q); T = BVHTree.FromBMesh(ob); ob.free()
        N = 48 if s.p else 20; ga = math.pi * (3 - math.sqrt(5)); D = [(math.sqrt((i + .5) / N) * math.cos(i * ga), math.sqrt((i + .5) / N) * math.sin(i * ga), math.sqrt(1 - (i + .5) / N)) for i in range(N)]
        ao = {}
        for v in bm.verts:
            nr = v.normal; t = nr.orthogonal().normalized(); b = nr.cross(t); o = v.co + nr * 0.012; k = 0
            for x, y, z in D:
                h = T.ray_cast(o, t * x + b * y + nr * z, 0.5)
                if h[0] is not None: k += 1 - (h[3] / 0.5) ** 0.5
            ao[v.index] = max(0.22, 1 - 1.1 * k / N)
        u0 = bm.loops.layers.uv.new('UVMap'); u1 = bm.loops.layers.uv.new('UV1'); cl = bm.loops.layers.float_color.new('couleur')
        for f in bm.faces:
            f.smooth = True
            for l in f.loops:
                c, te, ru, ja, br = s.A[l.vert[lot]]; a = ao[l.vert.index]
                l[cl] = (c[0] * a, c[1] * a, c[2] * a, 1); l[u0].uv = (ru, .5 + .5 * ja); l[u1].uv = (te, .5 + .5 * br)
        bm.verts.layers.int.remove(lot); bm.to_mesh(me); bm.free()
        for n in ('UVMap', 'UV1'): pass
        m = bpy.data.materials.get('passant') or bpy.data.materials.new('passant'); me.materials.append(m)
        me.color_attributes.active_color = me.color_attributes['couleur']; me.attributes.default_color_name = 'couleur'
        o = bpy.data.objects.new(s.nom, me); bpy.context.scene.collection.objects.link(o); return o

# ---------------------------------------------------------------- parties du corps
def tete(c, coiffure='court', chapeau=None):
    c.loft([(-.012, 0, 1.40, .056, .060), (-.004, 0, 1.47, .050, .052), (.004, 0, 1.54, .052, .052)], 10, teinte=PEAU, rug=.6, bouts=(False, False))   # cou
    # tête : menton, mâchoire, joues, tempes, front, sommet
    P = [(.040, 1.505, .030, .026), (.026, 1.520, .062, .044), (.014, 1.548, .083, .060), (.006, 1.585, .094, .069), (.001, 1.625, .098, .074), (-.004, 1.665, .098, .076), (-.010, 1.700, .090, .070), (-.016, 1.728, .064, .050), (-.020, 1.740, .022, .018)]
    c.loft([(x, 0, z, dx, dy) for x, z, dx, dy in (P if c.p else P[1::2])], 16, teinte=PEAU, rug=.55)
    if c.p:
        c.loft([(.098, 0, 1.578, .012, .013), (.104, 0, 1.590, .017, .015), (.100, 0, 1.612, .010, .008), (.094, 0, 1.632, .006, .006)], 6, teinte=PEAU, rug=.55)   # nez
        c.loft([(.087, 0, 1.548, .008, .021), (.090, 0, 1.553, .009, .022), (.088, 0, 1.559, .008, .018)], 8, coul=(.55, .30, .27), teinte=PEAU, rug=.5)             # bouche
        for sg in (1, -1):
            c.loft([(.088, sg * .030, 1.622, .005, .010), (.0905, sg * .030, 1.627, .006, .014), (.088, sg * .030, 1.632, .005, .010)], 8, coul=(.012, .010, .010), rug=.2)  # yeux
            c.loft([(.090, sg * .031, 1.641, .006, .016), (.090, sg * .031, 1.646, .006, .015)], 6, teinte=CHEV, rug=.8)                                                # sourcils
            c.loft([(-.004, sg * .074, 1.585, .012, .006), (-.008, sg * .080, 1.610, .019, .009), (-.010, sg * .079, 1.635, .015, .007)], 6, teinte=PEAU, rug=.6)        # oreilles
    if chapeau == 'casque':
        c.loft([(-.004, 0, 1.655, .125, .104), (-.006, 0, 1.690, .118, .098), (-.010, 0, 1.735, .098, .082), (-.012, 0, 1.765, .056, .048), (-.012, 0, 1.775, .015, .015)], 14, coul=H(0xf2b21c), rug=.35)
        c.loft([(.020, 0, 1.652, .150, .108), (.020, 0, 1.660, .148, .106)], 14, coul=H(0xf2b21c), rug=.35)
    elif chapeau == 'feutre':
        c.loft([(-.004, 0, 1.672, .165, .145), (-.004, 0, 1.680, .163, .143)], 18, teinte=HAUT, rug=.9)
        c.loft([(-.006, 0, 1.678, .106, .084), (-.008, 0, 1.725, .102, .080), (-.010, 0, 1.775, .085, .060), (-.010, 0, 1.783, .060, .040)], 14, teinte=HAUT, rug=.9)
        c.loft([(-.006, 0, 1.682, .109, .087), (-.007, 0, 1.704, .106, .084)], 14, coul=(.02, .018, .016), rug=.7)
    elif chapeau == 'bonnet':
        c.loft([(-.012, 0, 1.655, .108, .087), (-.012, 0, 1.690, .110, .090), (-.018, 0, 1.735, .092, .076), (-.024, 0, 1.768, .050, .044), (-.026, 0, 1.778, .014, .014)], 14, teinte=HAUT, rug=.95)
    if chapeau is None or coiffure in ('long', 'carre'):
        haut = [] if chapeau else [(-.016, 0, 1.705, .100, .081), (-.022, 0, 1.735, .078, .064), (-.026, 0, 1.752, .034, .030)]
        c.loft([(-.046, 0, 1.560, .058, .066), (-.038, 0, 1.600, .074, .080), (-.028, 0, 1.645, .088, .085), (-.018, 0, 1.680, .101, .086)] + haut, 14, teinte=CHEV, rug=.7)
    if coiffure == 'long':
        c.loft([(-.088, 0, 1.335, .022, .070), (-.080, 0, 1.42, .036, .098), (-.066, 0, 1.52, .050, .098), (-.045, 0, 1.62, .070, .092), (-.030, 0, 1.68, .076, .084)], 12, teinte=CHEV, rug=.65)
    if coiffure == 'carre':
        c.loft([(-.050, 0, 1.475, .058, .094), (-.046, 0, 1.54, .066, .098), (-.034, 0, 1.62, .080, .093), (-.022, 0, 1.68, .090, .086)], 12, teinte=CHEV, rug=.65)
    if coiffure == 'chignon':
        c.loft([(-.118, 0, 1.655, .022, .022), (-.122, 0, 1.680, .040, .042), (-.118, 0, 1.715, .038, .040), (-.112, 0, 1.735, .016, .018)], 10, teinte=CHEV, rug=.65)

def buste(c, femme=False, ample=0.0, long=0.94, teinte=HAUT, coul=BLANC):
    """Haut du corps, de `long` aux épaules."""
    a = ample; w = -.012 if femme else 0
    P = [(-.004, .94, .108 + a, .158 + a - w * .6), (.0, 1.04, .100 + a, .142 + a + w * 1.6), (.006, 1.14, .106 + a, .150 + a + w), (.012 if femme else .006, 1.24, .118 + a + (.010 if femme else 0), .165 + a + w), (.002, 1.33, .112 + a, .176 + a + w), (-.006, 1.390, .096 + a, .158 + a * .7 + w), (-.010, 1.432, .076 + a * .6, .112 + w), (-.010, 1.458, .062, .066)]
    P = [(x, 0, z, dx, dy) for x, z, dx, dy in P]
    if long < .93: P = [(-.004, 0, long, .118 + a, .168 + a)] + P
    c.loft(P if c.p else P[:1] + P[2::2] + ([] if len(P) % 2 else P[-1:]), 18, teinte=teinte, coul=coul, rug=.88, carre=2.3, jambe=lambda x, y, z: .35 * max(-1, min(1, y / .1)) * pas(.92, .78, z))

def bras(c, manche=1.0, ample=0.0, teinte=HAUT, coul=BLANC, main=True):
    """manche : 1 longue, 0,45 courte."""
    for sg in (1, -1):
        P = [(1.436, -.004, .112, .034, .030), (1.424, -.002, .140, .046, .042), (1.400, .000, .163, .053, .050), (1.360, .000, .178, .055, .052), (1.30, -.003, .188, .052, .049), (1.20, -.010, .198, .046, .043), (1.13, -.012, .206, .043, .040), (1.05, .010, .214, .040, .037), (.93, .048, .222, .032, .029), (.885, .062, .224, .029, .025)]
        w = lambda x, y, z, sg=sg: sg * pas(1.45, 1.36, z)
        z1 = 1.425 - manche * .54; M = [p for p in P if p[0] >= z1 - 1e-6]; r = [(x, sg * y, z, dx + ample, dy + ample) for z, x, y, dx, dy in M][::-1]
        if not c.p: r = r[::2] + ([r[-1]] if len(r) % 2 == 0 else [])
        c.loft(r, 10, teinte=teinte, coul=coul, rug=.88, bras=w)
        if manche < .9: c.loft([(x, sg * y, z, dx * .86, dy * .86) for z, x, y, dx, dy in P if z <= z1 + .10][::-1], 8, teinte=PEAU, rug=.6, bras=w)
        if main: c.loft([(.088, sg * .220, .775, .016, .008), (.086, sg * .222, .810, .032, .014), (.074, sg * .224, .850, .036, .017), (.062, sg * .224, .892, .023, .018)], 8, teinte=PEAU, rug=.6, bras=w)

def jambes(c, ample=0.0, teinte=BAS, coul=BLANC, court=None, chaussure=(.018, .016, .015), semelle=None, botte=False):
    """Pantalon (ou jambes nues sous une robe : teinte PEAU) et chaussures. court : hauteur du bas du short."""
    for sg in (1, -1):
        w = lambda x, y, z, sg=sg: sg * pas(.97, .84, z)
        P = [(.085, -.014, .092, .042, .040), (.20, -.018, .092, .052, .047), (.34, -.020, .092, .060, .054), (.47, .000, .092, .057, .054), (.54, .006, .092, .062, .058), (.70, .004, .092, .076, .072), (.84, .000, .088, .090, .084), (.93, -.004, .080, .098, .082)]
        def tube(Q, te, co, am):
            r = [(x, sg * y, z, dx + am, dy + am) for z, x, y, dx, dy in Q]; r = r if c.p else r[::2] + ([r[-1]] if len(r) % 2 == 0 else [])
            c.loft(r, 12, teinte=te, coul=co, rug=.88 if te != PEAU else .6, jambe=w)
        if court: tube([p for p in P if p[0] <= court + .08], PEAU, BLANC, -.008); tube([(court, .002, .092, .078, .074)] + [p for p in P if p[0] > court], teinte, coul, ample + .008)
        else: tube(P, teinte, coul, ample)
        y = sg * .096; se = semelle or tuple(v * .5 for v in chaussure)
        c.loft([(.040, y, .000, .128, .044), (.040, y, .022, .132, .048), (.040, y, .026, .128, .045)], 12, coul=se, rug=.8, jambe=w, carre=2.6)
        c.loft([(.040, y, .022, .126, .044), (.034, y, .055, .116, .042), (.004, y, .085, .076, .040), (-.012, y, .115, .050, .042)] + ([(-.018, y, .17, .064, .060), (-.018, y, .27, .070, .064)] if botte else []), 12, coul=chaussure, rug=.45, jambe=w, carre=2.3)
    c.loft([(-.006, 0, .855, .085, .130), (-.006, 0, .90, .104, .160), (-.004, 0, .97, .104, .156), (0, 0, 1.03, .096, .140)], 14, teinte=teinte if not court or True else BAS, coul=coul, rug=.88, carre=2.4)   # bassin

def jupe(c, bas, evase, teinte=HAUT, coul=BLANC, haut=1.02, prof=.0):
    n = 5 if c.p else 2; A = []
    for i in range(n + 1):
        t = i / n; z = bas + (haut - bas) * t; A.append((-.002, 0, z, .100 + prof + evase * (1 - t) ** .9, .146 + prof * .6 + evase * .9 * (1 - t) ** .9))
    c.loft(A, 18, teinte=teinte, coul=coul, rug=.9, carre=2.2, jambe=lambda x, y, z: .52 * max(-1, min(1, y / .13)) * pas(.98, .70, z), bouts=(True, False))

def boutons(c, x, z0, z1, n, coul):
    if c.p:
        for i in range(n): z = z0 + (z1 - z0) * i / max(1, n - 1); c.loft([(x, .012, z - .008, .006, .008), (x + .003, .012, z, .007, .011), (x, .012, z + .008, .006, .008)], 6, coul=coul, rug=.35)

# ---------------------------------------------------------------- les dix silhouettes
def costume(c):
    jambes(c, .006); buste(c, ample=.014, long=.80); bras(c, ample=.006); tete(c)
    c.loft([(.086, 0, 1.19, .040, .010), (.088, 0, 1.30, .038, .046), (.062, 0, 1.42, .030, .056)], 8, coul=(.72, .72, .70), rug=.8)      # chemise
    c.loft([(.124, 0, 1.17, .006, .012), (.126, 0, 1.30, .006, .020), (.094, 0, 1.425, .006, .012)], 6, coul=H(0x7a2430), rug=.6)
    c.loft([(.075, -.222, .70, .055, .010), (.075, -.222, .785, .048, .010)], 8, coul=(.030, .018, .012), rug=.5, bras=-1); c.boite(-.07, .22, -.262, -.182, .44, .72, coul=(.030, .018, .012), rug=.5, bras=-1)                                                  # serviette
def manteau(c):
    jambes(c, 0, coul=(.10, .10, .11), teinte=AUCUNE, botte=True); jupe(c, .50, .055, prof=.030, haut=1.06); buste(c, femme=True, ample=.022, long=.95); bras(c, ample=.012); tete(c, 'long')
    c.loft([(-.004, 0, 1.395, .098, .118), (.002, 0, 1.430, .098, .104), (.0, 0, 1.475, .084, .082)], 12, coul=H(0xc9b79a), rug=.95)       # écharpe
    c.loft([(0, 0, 1.028, .144, .178), (0, 0, 1.066, .140, .176)], 18, coul=(.05, .035, .025), rug=.5, carre=2.3); boutons(c, .134, .80, 1.26, 4, (.03, .025, .02))
def robe(c):
    jambes(c, -.012, teinte=PEAU, chaussure=H(0xb8a48c)); jupe(c, .56, .105, haut=1.05); buste(c, femme=True, long=.97); bras(c, .42); tete(c, 'chignon')
    c.loft([(0, 0, 1.032, .116, .150), (0, 0, 1.064, .113, .146)], 18, coul=(.35, .28, .20), rug=.6, carre=2.3)
    c.loft([(-.01, -.232, .80, .068, .030), (-.01, -.232, .95, .075, .034), (-.01, -.228, 1.00, .058, .024)], 10, coul=H(0xa8794a), rug=.55, bras=lambda *p: -.25)   # sac à main
def sweat(c):
    jambes(c, .012, coul=BLANC, chaussure=(.70, .70, .68), semelle=(.80, .80, .78)); buste(c, ample=.026, long=.88); bras(c, ample=.014); tete(c)
    c.loft([(-.075, 0, 1.375, .040, .092), (-.074, 0, 1.43, .056, .100), (-.052, 0, 1.485, .058, .088), (-.040, 0, 1.51, .046, .070)], 12, teinte=HAUT, rug=.92)     # capuche
    c.loft([(-.170, 0, 1.00, .062, .115), (-.185, 0, 1.06, .082, .140), (-.180, 0, 1.24, .080, .138), (-.160, 0, 1.38, .058, .112), (-.148, 0, 1.41, .030, .070)], 12, coul=H(0x2c3440), rug=.7, carre=3)   # sac à dos
    if c.p:
        for sg in (1, -1): c.loft([(.128, sg * .095, 1.12, .010, .018), (.140, sg * .096, 1.26, .010, .018), (.108, sg * .098, 1.39, .012, .018), (-.01, sg * .096, 1.45, .014, .018)], 6, coul=H(0x20262e), rug=.7)
def ouvrier(c):
    jambes(c, .014, coul=H(0x36424f), teinte=AUCUNE, chaussure=H(0x5a3c22), botte=True); buste(c, ample=.018, long=.90, coul=H(0xe8641c), teinte=AUCUNE); bras(c, ample=.010); tete(c, chapeau='casque')
    for z in (1.06, 1.20): c.loft([(0, 0, z - .018, .124, .166), (0, 0, z + .018, .125, .168)], 18, coul=(.80, .82, .70), rug=.3, carre=2.3)
    c.loft([(.075, -.222, .68, .060, .012), (.075, -.222, .785, .052, .012)], 8, coul=(.05, .05, .05), rug=.4, bras=-1); c.boite(-.10, .25, -.290, -.160, .50, .69, coul=H(0xa82a20), rug=.4, bras=-1)                                                          # caisse à outils
def tshirt(c):
    jambes(c, .004, chaussure=(.55, .55, .54), semelle=(.8, .8, .78)); buste(c, ample=.012, long=.90); bras(c, .42, ample=.008); tete(c)
def short(c):
    jambes(c, .014, court=.56, chaussure=H(0xc23a2c), semelle=(.8, .8, .78)); buste(c, femme=True, ample=.004, long=.92); bras(c, .36); tete(c, 'carre')
    c.loft([(.03, .215, 1.02, .090, .022), (.03, .218, 1.05, .098, .028), (.03, .216, 1.19, .094, .026), (.03, .212, 1.22, .05, .014)], 10, coul=H(0x3f6a58), rug=.7, bras=lambda *p: .15)
def ancien(c):
    jambes(c, .012, chaussure=(.05, .032, .022)); buste(c, ample=.030, long=.84); bras(c, ample=.012); tete(c, chapeau='feutre'); boutons(c, .138, .92, 1.24, 4, (.05, .04, .03))
    c.loft([(.11, -.224, .02, .010, .010), (.10, -.224, .80, .011, .011)], 6, coul=(.08, .045, .025), rug=.4, bras=-1)
    c.loft([(.10, -.224, .80, .050, .013), (.10, -.224, .825, .052, .013)], 8, coul=(.08, .045, .025), rug=.4, bras=-1)
def tailleur(c):
    jambes(c, -.010, coul=(.05, .05, .055), teinte=AUCUNE, chaussure=(.02, .02, .022)); jupe(c, .52, .012, teinte=BAS, haut=1.04); buste(c, femme=True, ample=.012, long=.86); bras(c, ample=.004); tete(c, 'carre')
    c.loft([(.092, 0, 1.17, .040, .010), (.098, 0, 1.28, .034, .042), (.062, 0, 1.42, .030, .052)], 8, coul=(.75, .73, .70), rug=.8)
def hiver(c):
    jambes(c, .008, chaussure=(.10, .07, .05), botte=True); buste(c, ample=.040, long=.86); bras(c, ample=.024); tete(c, 'long', chapeau='bonnet')
    if c.p:
        for z in (.96, 1.06, 1.16, 1.26, 1.34): c.loft([(.002, 0, z - .006, .150, .196), (.002, 0, z + .006, .150, .196)], 18, coul=(.35, .35, .36), teinte=HAUT, rug=.6, carre=2.3)
MODELES = [costume, manteau, robe, sweat, ouvrier, tshirt, short, ancien, tailleur, hiver]

def main():
    atelier.scene_vide(); O = []; F = {}
    for f in MODELES:
        t = []
        for pr in (True, False):
            c = Corps(f.__name__ + ('' if pr else '_loin'), pr); f(c); o = c.objet(); O.append(o); t.append(len(o.data.polygons))
        F[f.__name__] = dict(tris=t); log(f.__name__, *t, 'triangles')
    os.makedirs(OUTDIR, exist_ok=True)
    if 'apercu' in argv: apercu(O)
    atelier.export_glb(O, os.path.join(OUTDIR, 'passants.glb'), draco=True, image_format='NONE', yup=True, export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_materials='EXPORT',
                       export_normals=True, export_draco_position_quantization=13, export_draco_texcoord_quantization=10, export_draco_normal_quantization=10, export_draco_color_quantization=10)
    json.dump(F, open(os.path.join(OUTDIR, 'passants.json'), 'w'), indent=1)

def apercu(O):
    """Planche de contrôle hors du dépôt : %TEMP%/passants_*.png."""
    import tempfile
    sc = bpy.context.scene; m = bpy.data.materials['passant']; m.use_nodes = True; N = m.node_tree.nodes; K = m.node_tree.links; P = N['Principled BSDF']
    col = N.new('ShaderNodeVertexColor'); col.layer_name = 'couleur'; u1 = N.new('ShaderNodeUVMap'); u1.uv_map = 'UV1'; s1 = N.new('ShaderNodeSeparateXYZ'); K.new(u1.outputs[0], s1.inputs[0])
    r = N.new('ShaderNodeValToRGB'); r.color_ramp.interpolation = 'CONSTANT'; E = r.color_ramp.elements; E[0].position = 0; E[0].color = (1, 1, 1, 1); E[1].position = .15; E[1].color = (.10, .19, .30, 1)
    for p, c in ((.4, (.05, .06, .09, 1)), (.65, (.45, .25, .16, 1)), (.9, (.05, .028, .016, 1))): e = E.new(p); e.color = c
    K.new(s1.outputs[0], r.inputs[0]); mu = N.new('ShaderNodeMix'); mu.data_type = 'RGBA'; mu.blend_type = 'MULTIPLY'; mu.inputs[0].default_value = 1; K.new(col.outputs[0], mu.inputs[6]); K.new(r.outputs[0], mu.inputs[7]); K.new(mu.outputs[2], P.inputs['Base Color']); P.inputs['Roughness'].default_value = .8
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.6, .66, .74, 1)
    su = bpy.data.objects.new('s', bpy.data.lights.new('s', 'SUN')); su.data.energy = 3; su.rotation_euler = (.7, .3, .6); sc.collection.objects.link(su)
    for i, o in enumerate(O): o.location = (0 if i % 2 == 0 else -2.2, (i // 2 - 4.5) * -.85, 0); o.rotation_euler = (0, 0, -.45)
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); sc.collection.objects.link(cam); sc.camera = cam; cam.data.type = 'ORTHO'
    for e in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE'):
        try: sc.render.engine = e; break
        except Exception: pass
    sc.view_settings.view_transform = 'Standard'
    for n, loc, cible, ech, res in (('tous', (9, 0, 2.6), (-1, 0, .95), 9, (1800, 620)), ('tetes', (9, 1.7, 1.75), (0, 1.7, 1.45), 5.0, (1800, 420)), ('dos', (-9, 0, 2.2), (0, 0, .95), 9, (1800, 520))):
        cam.location = loc; cam.data.ortho_scale = ech; cam.rotation_euler = (V3(cible) - V3(loc)).to_track_quat('-Z', 'Y').to_euler(); sc.render.resolution_x, sc.render.resolution_y = res
        sc.render.filepath = os.path.join(tempfile.gettempdir(), f'passants_{n}.png'); bpy.ops.render.render(write_still=True)
    for o in O: o.location = (0, 0, 0); o.rotation_euler = (0, 0, 0)

main()
