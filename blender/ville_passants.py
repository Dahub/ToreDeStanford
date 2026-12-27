# ============================================================================
#  Passants de l'anneau (passants.js) : dix silhouettes en tenue d'habitat spatial, version proche et version lointaine.
#  blender -b --factory-startup -P blender/ville_passants.py -- . [apercu]
#  → modeles/ville/passants/passants.glb (Draco) et passants.json
#
#  Repère : +X vers l'avant, +Y à gauche, +Z en haut, pieds à z = 0, taille 1,74 m (l'enfant est réduit par la page).
#  Pas de texture ni de squelette : tout est dans les sommets, l'animation se fait dans le nuanceur.
#    couleur   couleur de base × occlusion (blanc là où la page teinte)
#    UVMap     u : rugosité     v : jambe  0,5 + 0,5 × (côté × poids)   (+1 jambe gauche, −1 droite ; un manteau suit en partie)
#    UV1       u : teinte (0 aucune ; 0,25 haut ; 0,5 bas ; 0,75 peau ; 1 cheveux ; 1,25 liseré lumineux, teinté par la page)   v : bras  0,5 + 0,5 × (côté × poids)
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
AUCUNE, HAUT, BAS, PEAU, CHEV, LUM = 0.0, 0.25, 0.5, 0.75, 1.0, 1.25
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
    def ruban(s, G, coul=BLANC, teinte=AUCUNE, rug=0.6, jambe=0.0, bras=0.0, vers=None):
        """Bande posée sur le corps : G, liste de paires de points ; tournée vers l'extérieur (loin de l'axe `vers`, x et y)."""
        val = lambda f, p: f(*p) if callable(f) else f; R = []
        for paire in G:
            L = []
            for p in paire: s.V.append(p); s.A.append((coul, teinte, rug, val(jambe, p), val(bras, p))); L.append(len(s.V) - 1)
            R.append(L)
        for (a, b), (c, d) in zip(R, R[1:]):
            A, B, C = (V3(s.V[k]) for k in (a, b, c)); m = (B - A).cross(C - A); o = A - V3((*(vers or (0, 0)), A.z))
            s.F.append((a, b, d, c) if m.dot(o) > 0 else (c, d, b, a))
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
            ao[v.index] = 1 if s.A[v[lot]][1] == LUM else max(0.22, 1 - 1.1 * k / N)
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
def tour_tete(c, z0, z1, ep, amp, **k):
    """Bande autour du visage (lunettes, visière) : demi-tour de ± amp radians, à ep de la peau."""
    n = 12 if c.p else 5; G = []
    for i in range(n + 1): t = -amp + 2 * amp * i / n; G.append([((.0 + (.098 + ep) * math.cos(t)), (.078 + ep) * math.sin(t), z) for z in (z0, z1)])
    c.ruban(G, **k)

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
    if chapeau == 'casque':    # coque lisse qui descend sur la nuque, visière panoramique
        c.loft([(-.040, 0, 1.560, .088, .092), (-.026, 0, 1.610, .108, .099), (-.012, 0, 1.660, .122, .103), (-.010, 0, 1.705, .118, .099), (-.014, 0, 1.750, .092, .078), (-.016, 0, 1.778, .048, .042), (-.016, 0, 1.785, .014, .014)], 16, coul=H(0xe8ebec), rug=.28)
        tour_tete(c, 1.590, 1.672, .026, 1.25, coul=(.012, .018, .024), rug=.08); tour_tete(c, 1.676, 1.684, .029, 1.35, teinte=LUM)
    elif chapeau == 'capuche':
        c.loft([(-.060, 0, 1.440, .078, .104), (-.052, 0, 1.52, .080, .100), (-.040, 0, 1.60, .090, .100), (-.020, 0, 1.68, .108, .097), (-.020, 0, 1.738, .094, .078), (-.034, 0, 1.768, .048, .042), (-.034, 0, 1.776, .014, .014)], 14, teinte=HAUT, rug=.6)
    elif chapeau == 'calotte':
        c.loft([(-.012, 0, 1.668, .108, .087), (-.013, 0, 1.700, .106, .086), (-.018, 0, 1.738, .086, .070), (-.022, 0, 1.760, .046, .040), (-.022, 0, 1.766, .014, .014)], 14, teinte=HAUT, rug=.5)
    if chapeau is None or coiffure in ('long', 'carre'):
        haut = [] if chapeau else [(-.016, 0, 1.705, .100, .081), (-.022, 0, 1.735, .078, .064), (-.026, 0, 1.752, .034, .030)]
        c.loft([(-.046, 0, 1.560, .058, .066), (-.038, 0, 1.600, .074, .080), (-.028, 0, 1.645, .088, .085), (-.018, 0, 1.680, .101, .086)] + haut, 14, teinte=CHEV, rug=.7) if coiffure != 'ras' else c.loft([(-.030, 0, 1.600, .076, .078), (-.018, 0, 1.660, .090, .081), (-.014, 0, 1.705, .090, .073), (-.018, 0, 1.733, .066, .052), (-.021, 0, 1.746, .022, .020)], 14, teinte=CHEV, rug=.8)
    if coiffure == 'long':
        c.loft([(-.088, 0, 1.335, .022, .070), (-.080, 0, 1.42, .036, .098), (-.066, 0, 1.52, .050, .098), (-.045, 0, 1.62, .070, .092), (-.030, 0, 1.68, .076, .084)], 12, teinte=CHEV, rug=.65)
    if coiffure == 'carre':
        c.loft([(-.050, 0, 1.475, .058, .094), (-.046, 0, 1.54, .066, .098), (-.034, 0, 1.62, .080, .093), (-.022, 0, 1.68, .090, .086)], 12, teinte=CHEV, rug=.65)
    if coiffure == 'chignon':
        c.loft([(-.118, 0, 1.655, .022, .022), (-.122, 0, 1.680, .040, .042), (-.118, 0, 1.715, .038, .040), (-.112, 0, 1.735, .016, .018)], 10, teinte=CHEV, rug=.65)

def profil(femme=False, ample=0.0, long=0.94):
    a = ample; w = -.012 if femme else 0
    P = [(-.004, .94, .108 + a, .158 + a - w * .6), (.0, 1.04, .100 + a, .142 + a + w * 1.6), (.006, 1.14, .106 + a, .150 + a + w), (.012 if femme else .006, 1.24, .118 + a + (.010 if femme else 0), .165 + a + w), (.002, 1.33, .112 + a, .176 + a + w), (-.006, 1.390, .096 + a, .158 + a * .7 + w), (-.010, 1.432, .076 + a * .6, .112 + w), (-.010, 1.458, .062, .066)]
    if long < .93: P = [(-.004, long, .118 + a, .168 + a)] + P
    if long > .94: x, dx, dy = en(P, long); P = [(x, long, dx, dy)] + [q for q in P if q[1] > long + .01]
    return P
def en(P, z):
    """Section (x, demi-profondeur, demi-largeur) du profil P à la hauteur z."""
    if z <= P[0][1]: return P[0][0], P[0][2], P[0][3]
    for p, q in zip(P, P[1:]):
        if z <= q[1]: t = (z - p[1]) / (q[1] - p[1]); return tuple(p[k] + (q[k] - p[k]) * t for k in (0, 2, 3))
    return P[-1][0], P[-1][2], P[-1][3]
SUIT = lambda x, y, z: .35 * max(-1, min(1, y / .1)) * pas(.92, .78, z)    # le bas du vêtement suit un peu les jambes

def buste(c, femme=False, ample=0.0, long=0.94, teinte=HAUT, coul=BLANC, rug=.62):
    """Haut du corps, de `long` aux épaules. Renvoie son profil, pour y poser bandes et galons au millimètre."""
    P = profil(femme, ample, long); c.prof = P if c.p else P[:1] + P[2::2] + ([] if len(P) % 2 else P[-1:])
    c.loft([(x, 0, z, dx, dy) for x, z, dx, dy in c.prof], 18, teinte=teinte, coul=coul, rug=rug, carre=2.3, jambe=SUIT)

def bande(c, z0, z1, ep=.006, n=1, **k):
    """Ceinture ou empiècement qui épouse le buste entre z0 et z1."""
    Z = sorted({z0, z1} | {p[1] for p in c.prof if z0 < p[1] < z1}); S = [(en(c.prof, z), z) for z in Z]
    c.loft([(s[0], 0, z, s[1] + ep, s[2] + ep) for s, z in S], 18, carre=2.3, jambe=SUIT, bouts=(False, False), **k)
    for (s, z), sens in ((S[0], 1), (S[-1], -1)):   # tranche
        c.loft([(s[0], 0, z - 1e-4, s[1] + (0 if sens > 0 else ep), s[2] + (0 if sens > 0 else ep)), (s[0], 0, z, s[1] + (ep if sens > 0 else 0), s[2] + (ep if sens > 0 else 0))], 18, carre=2.3, jambe=SUIT, bouts=(False, False), **k)

def devant(c, z, y, ep, dos=False):
    """Point de la surface du buste à la hauteur z et à l'écart y de l'axe, devant ou dans le dos."""
    x, dx, dy = en(c.prof, z); dx += ep; dy += ep; t = min(.98, abs(y) / dy); f = dx * (1 - t ** 2.3) ** (1 / 2.3); return (x + (-f if dos else f), y, z)
def galon(c, L, larg=.012, ep=.005, dos=False, **k):
    """Galon le long de L = [(z, y)…] sur le devant ou le dos."""
    if not c.p and len(L) > 4: L = L[::2] + ([L[-1]] if len(L) % 2 == 0 else [])
    G = []
    for i, (z, y) in enumerate(L):
        a, b = L[max(i - 1, 0)], L[min(i + 1, len(L) - 1)]; tz, ty = b[0] - a[0], b[1] - a[1]; l = math.hypot(tz, ty) or 1; nz, ny = -ty / l * larg / 2, tz / l * larg / 2
        G.append([devant(c, z + nz, y + ny, ep, dos), devant(c, z - nz, y - ny, ep, dos)])
    c.ruban(G, jambe=SUIT, **k)
def ligne(z0, y0, z1, y1, n=8, f=None): return [(z0 + (z1 - z0) * i / n, y0 + (y1 - y0) * (f(i / n) if f else i / n)) for i in range(n + 1)]
def col(c, haut=1.515, ep=.012, ouvert=0.0, evase=0.0, **k):
    """Col montant, plus ou moins évasé."""
    k = dict(dict(teinte=HAUT, rug=.6), **k)
    c.loft([(-.010, 0, 1.425, .064, .082), (-.010, 0, 1.455, .066 + ep, .070 + ep), (-.008 - evase * .3, 0, (1.455 + haut) / 2, .061 + ep + evase * .5, .063 + ep + evase * .5), (-.008 - evase * .5, 0, haut, .060 + ep + evase, .062 + ep + evase)], 14, bouts=(False, False), **k)
    c.loft([(-.008 - evase * .5, 0, haut, .060 + ep + evase, .062 + ep + evase), (-.008, 0, haut - .03, .056, .057)], 14, bouts=(False, False), **k)   # intérieur du col

def bras(c, manche=1.0, ample=0.0, teinte=HAUT, coul=BLANC, main=True, gant=None, rug=.62, lum=None, bandes=()):
    """manche : 1 longue, 0,45 courte. gant : couleur ; lum : (z bas, z haut) d'un liseré le long du bras ; bandes : [(z0, z1, couleur, teinte)]."""
    for sg in (1, -1):
        P = BRAS = [(1.436, -.004, .112, .034, .030), (1.424, -.002, .140, .046, .042), (1.400, .000, .163, .053, .050), (1.360, .000, .178, .055, .052), (1.30, -.003, .188, .052, .049), (1.20, -.010, .198, .046, .043), (1.13, -.012, .206, .043, .040), (1.05, .010, .214, .040, .037), (.93, .048, .222, .032, .029), (.885, .062, .224, .029, .025)]
        w = lambda x, y, z, sg=sg: sg * pas(1.45, 1.36, z)
        z1 = 1.425 - manche * .54; M = [p for p in P if p[0] >= z1 - 1e-6]; r = [(x, sg * y, z, dx + ample, dy + ample) for z, x, y, dx, dy in M][::-1]
        if not c.p: r = r[::2] + ([r[-1]] if len(r) % 2 == 0 else [])
        c.loft(r, 10, teinte=teinte, coul=coul, rug=rug, bras=w)
        if manche < .9: c.loft([(x, sg * y, z, dx * .86, dy * .86) for z, x, y, dx, dy in P if z <= z1 + .10][::-1], 8, teinte=PEAU, rug=.6, bras=w)
        if main: c.loft([(.088, sg * .220, .775, .016, .008), (.086, sg * .222, .810, .032, .014), (.074, sg * .224, .850, .036, .017), (.062, sg * .224, .892, .023, .018)], 8, teinte=AUCUNE if gant else PEAU, coul=gant or BLANC, rug=.6, bras=w)
        Q = [(x, z, dx + ample, dy + ample, y) for z, x, y, dx, dy in BRAS][::-1]; coupe = lambda z: next(tuple(p[k] + (q[k] - p[k]) * (z - p[1]) / (q[1] - p[1]) for k in (0, 2, 3, 4)) for p, q in zip(Q, Q[1:]) if z <= q[1] + 1e-9)
        for z0, z1, co, te in bandes:
            Z = sorted({z0, z1} | {q[1] for q in Q if z0 < q[1] < z1}) if c.p else [z0, z1]; S = [(coupe(z), z) for z in Z]
            c.loft([(s[0], sg * s[3], z, s[1] + (.006 if c.p else .012), s[2] + (.006 if c.p else .012)) for s, z in S], 10, coul=co, teinte=te, rug=.45, bras=w)
        if lum and c.p:
            G = []
            for i in range(9): z = lum[0] + (lum[1] - lum[0]) * i / 8; s = coupe(z); G.append([(s[0] + e, sg * (s[3] + s[2] + .004), z) for e in (-.0045, .0045)])
            c.ruban(G, teinte=LUM, bras=w, vers=(0, sg * .1))

def jambes(c, ample=0.0, teinte=BAS, coul=BLANC, court=None, chaussure=(.018, .016, .015), semelle=None, botte=0, rug=.62, lum=None, bandes=(), dessous=None):
    """Pantalon ajusté et chaussures d'une pièce. court : bas du short, `dessous` étant la teinte du collant ; botte : hauteur de la tige ;
    lum : liseré extérieur (z bas, z haut) ; bandes : [(z0, z1, couleur, teinte)] (genouillères, renforts)."""
    for sg in (1, -1):
        w = lambda x, y, z, sg=sg: sg * pas(.97, .84, z)
        P = [(.085, -.014, .092, .042, .040), (.20, -.018, .092, .052, .047), (.34, -.020, .092, .060, .054), (.47, .000, .092, .057, .054), (.54, .006, .092, .062, .058), (.70, .004, .092, .076, .072), (.84, .000, .088, .090, .084), (.93, -.004, .080, .098, .082)]
        def tube(Q, te, co, am):
            r = [(x, sg * y, z, dx + am, dy + am) for z, x, y, dx, dy in Q]; r = r if c.p else r[::2] + ([r[-1]] if len(r) % 2 == 0 else [])
            c.loft(r, 12, teinte=te, coul=co, rug=rug, jambe=w)
        if court: tube([p for p in P if p[0] <= court + .08], AUCUNE if dessous else PEAU, dessous or BLANC, -.006); tube([(court, .002, .092, .078, .074)] + [p for p in P if p[0] > court], teinte, coul, ample + .008)
        else: tube(P, teinte, coul, ample)
        y = sg * .096; se = semelle if semelle and semelle != 'lum' else tuple(v * .5 for v in chaussure)
        c.loft([(.040, y, .000, .128, .044), (.040, y, .022, .132, .048), (.040, y, .026, .128, .045)], 12, coul=se, rug=.8, jambe=w, carre=2.6)
        c.loft([(.040, y, .022, .126, .044), (.034, y, .055, .116, .042), (.004, y, .085, .076, .040), (-.012, y, .115, .050, .042)] , 12, coul=chaussure, rug=.42, jambe=w, carre=2.3)
        Q = [(x, z, dx + ample, dy + ample, y_) for z, x, y_, dx, dy in P]; coupe = lambda z: next(tuple(p[k] + (q[k] - p[k]) * (z - p[1]) / (q[1] - p[1]) for k in (0, 2, 3, 4)) for p, q in zip(Q, Q[1:]) if z <= q[1] + 1e-9)
        for z0, z1, co, te in list(bandes) + ([(.0851, botte, chaussure, AUCUNE)] if botte else []):
            Z = sorted({z0, z1} | {q[1] for q in Q if z0 < q[1] < z1}) if c.p else [z0, z1]; S = [(coupe(z), z) for z in Z]; e = .007 if c.p else .014
            c.loft([(s[0], sg * s[3], z, s[1] + e, s[2] + e) for s, z in S], 12, coul=co, teinte=te, rug=.42, jambe=w)
        c.ruban([[(.040 + .130 * math.cos(t), y + .046 * math.sin(t), z) for z in (.026, .034)] for t in (math.pi * i / 8 * 2 for i in range(9))], teinte=LUM, jambe=w, vers=(.04, y)) if semelle == 'lum' and c.p else None
        if lum and c.p:
            G = []
            for i in range(11): z = lum[0] + (lum[1] - lum[0]) * i / 10; s = coupe(z); G.append([(s[0] + e, sg * (s[3] + s[2] + .004), z) for e in (-.0045, .0045)])
            c.ruban(G, teinte=LUM, jambe=w, vers=(0, sg * .09))
    c.loft([(-.006, 0, .855, .085, .130), (-.006, 0, .90, .104, .160), (-.004, 0, .97, .104, .156), (0, 0, 1.03, .096, .140)], 14, teinte=teinte, coul=coul, rug=rug, carre=2.4)   # bassin

def jupe(c, bas, evase, teinte=HAUT, coul=BLANC, haut=1.02, prof=.0, biais=0.0, taille=.146):
    n = 5 if c.p else 2; A = []
    for i in range(n + 1):
        t = i / n; z = bas + (haut - bas) * t; A.append((-.002, 0, z, .100 + prof + evase * (1 - t) ** .9, taille + prof * .6 + evase * .9 * (1 - t) ** .9))
    n0 = len(c.V); c.loft(A, 18, teinte=teinte, coul=coul, rug=.6, carre=2.2, jambe=lambda x, y, z: .52 * max(-1, min(1, y / .13)) * pas(.98, .70, z), bouts=(True, False))
    if biais:   # ourlet en biais : plus long d'un côté
        for k in range(n0, len(c.V)): x, y, z = c.V[k]; c.V[k] = (x, y, z + biais * max(-1, min(1, y / .2)) * (1 - pas(bas, haut, z)))

def dossard(c, z0, z1, ep, w, prof_, **k):
    """Module dorsal plat (énergie, air) qui suit le dos."""
    Z = [z0, z0 + .03, (z0 + z1) / 2, z1 - .03, z1]; c.loft([(en(c.prof, z)[0] - en(c.prof, z)[1] - prof_ / 2 + .006, 0, z, prof_ / 2 * f, w * f) for z, f in zip(Z, (.8, 1, 1, 1, .8))], 14, carre=4, **k)

# ---------------------------------------------------------------- les dix silhouettes
NOIR, GRIS, CLAIR = (.016, .017, .020), (.085, .090, .098), (.52, .54, .55)
def tunique(c):
    """Tunique ajustée à col montant, fermée en diagonale."""
    jambes(c, .002, chaussure=NOIR, botte=.20); buste(c, ample=.012, long=.80); bras(c, ample=.004, bandes=[(.90, .97, NOIR, AUCUNE)]); tete(c, 'court'); col(c, 1.512)
    galon(c, ligne(.82, .070, 1.20, .070, 5) + ligne(1.22, .072, 1.42, -.050, 6), .009, teinte=LUM); galon(c, ligne(.82, .084, 1.20, .084, 5) + ligne(1.22, .088, 1.42, -.030, 6), .010, coul=NOIR)
    bande(c, 1.035, 1.075, .006, coul=NOIR, rug=.4)
def manteau(c):
    """Long manteau à col entonnoir et ourlet en biais, sur une combinaison sombre."""
    jambes(c, 0, coul=NOIR, teinte=AUCUNE, chaussure=GRIS, botte=.36); jupe(c, .52, .062, prof=.026, haut=1.06, biais=.09, taille=.130); buste(c, femme=True, ample=.020, long=1.02); bras(c, ample=.012, bandes=[(.90, 1.02, BLANC, BAS)]); tete(c, 'chignon'); col(c, 1.560, .020, evase=.030)
    bande(c, 1.030, 1.085, .014, teinte=BAS, rug=.4); galon(c, ligne(1.09, .055, 1.425, .020, 8), .008, teinte=LUM); galon(c, ligne(1.09, .072, 1.425, .040, 8), .012, coul=NOIR)
def robe(c):
    """Robe courte structurée sur collant technique, plastron et épaules marquées."""
    jambes(c, -.010, teinte=BAS, chaussure=CLAIR, botte=.30, lum=(.33, .80)); jupe(c, .72, .092, haut=1.05, taille=.128); buste(c, femme=True, long=1.02); bras(c, 1.0, ample=-.004, teinte=BAS); tete(c, 'carre'); col(c, 1.500, .008, teinte=BAS)
    bande(c, 1.030, 1.062, .014, coul=NOIR, rug=.4); bande(c, 1.30, 1.40, .007, teinte=BAS)
    for sg in (1, -1): c.loft([(-.004, sg * .150, 1.370, .074, .062), (-.004, sg * .160, 1.418, .070, .060), (-.004, sg * .135, 1.460, .040, .038)], 10, teinte=HAUT, rug=.45, bras=sg * .45)
def capuche(c):
    """Coque technique à capuche relevée, module dorsal."""
    jambes(c, .008, chaussure=CLAIR, semelle='lum', bandes=[(.44, .56, NOIR, AUCUNE)]); buste(c, ample=.022, long=.88); bras(c, ample=.012, bandes=[(1.24, 1.30, NOIR, AUCUNE)], lum=(.95, 1.22)); tete(c, 'ras', chapeau='capuche'); col(c, 1.500, .024, evase=.012)
    galon(c, ligne(.90, 0, 1.43, 0, 8), .014, coul=NOIR); galon(c, ligne(1.16, .055, 1.35, .125, 5), .007, teinte=LUM); galon(c, ligne(1.16, -.055, 1.35, -.125, 5), .007, teinte=LUM)
    dossard(c, 1.03, 1.36, .0, .110, .075, coul=GRIS, rug=.35); c.ruban([[(-.225, y, z) for y in (-.006, .006)] for z in (1.10, 1.30)], teinte=LUM, vers=(0, 0)) if c.p else None
def technicien(c):
    """Combinaison de travail, casque à visière et exosquelette léger."""
    M = (.60, .62, .63); O = H(0xd9641e)
    jambes(c, .010, coul=GRIS, teinte=AUCUNE, chaussure=NOIR, botte=.26, bandes=[(.43, .57, O, AUCUNE)]); buste(c, ample=.016, long=.90, coul=GRIS, teinte=AUCUNE); bras(c, ample=.008, coul=GRIS, teinte=AUCUNE, gant=NOIR, bandes=[(1.28, 1.37, O, AUCUNE)]); tete(c, 'ras', chapeau='casque'); col(c, 1.500, .016, coul=NOIR, teinte=AUCUNE)
    bande(c, .985, 1.050, .012, coul=NOIR, rug=.4); bande(c, 1.22, 1.33, .010, coul=O, rug=.4); galon(c, ligne(1.275, -.10, 1.275, .10, 6), .012, .013, teinte=LUM)
    for sg in (1, -1):    # montants de l'exosquelette : hanche, cuisse, genou, mollet
        w = lambda x, y, z, sg=sg: sg * pas(.97, .84, z)
        for a, b in (((-.004, .186, .98), (.002, .184, .80)), ((.002, .184, .80), (.0, .166, .50)), ((.0, .166, .50), (-.016, .160, .14))): c.loft([(b[0], sg * b[1], b[2], .013, .007), (a[0], sg * a[1], a[2], .013, .007)], 6, coul=M, rug=.3, jambe=w)
        if c.p:
            for x, y, z in ((0, .186, .94), (0, .172, .50)): c.loft([(x, sg * y, z - .036, .018, .012), (x, sg * y, z, .036, .016), (x, sg * y, z + .036, .018, .012)], 8, coul=NOIR, rug=.35, jambe=w)
    dossard(c, .98, 1.38, .0, .075, .085, coul=M, rug=.35)
def combinaison(c):
    """Combinaison une pièce, flancs contrastés, liserés d'épaule."""
    jambes(c, .002, teinte=HAUT, chaussure=NOIR, botte=.18, lum=(.24, .84)); buste(c, ample=.006, long=.92); bras(c, ample=.002, bandes=[(.90, .93, NOIR, AUCUNE)], lum=(.96, 1.34)); tete(c, 'court'); col(c, 1.490, .008, teinte=BAS)
    galon(c, ligne(.96, 0, 1.43, 0, 8), .007, coul=NOIR)
    for sg in (1, -1): galon(c, ligne(1.00, sg * .125, 1.20, sg * .105, 5) + ligne(1.22, sg * .105, 1.36, sg * .118, 4), .040, .004, teinte=BAS, rug=.5); galon(c, ligne(1.00, sg * .128, 1.20, sg * .110, 5) + ligne(1.22, sg * .110, 1.36, sg * .12, 4), .040, .004, dos=True, teinte=BAS, rug=.5)
    bande(c, 1.020, 1.050, .006, teinte=BAS, rug=.4)
def sport(c):
    """Short sur collant, haut près du corps, brassard."""
    jambes(c, .010, court=.60, dessous=NOIR, chaussure=CLAIR, semelle='lum'); buste(c, femme=True, ample=.016, long=.90); bras(c, .36, bandes=[(1.03, 1.10, NOIR, AUCUNE)]); tete(c, 'chignon'); col(c, 1.470, .004)
    galon(c, ligne(.95, .02, 1.40, .10, 8), .030, teinte=BAS); galon(c, ligne(.95, .045, 1.40, .125, 8), .007, teinte=LUM)
    tour_tete(c, 1.612, 1.644, .010, 1.35, coul=(.02, .05, .06), rug=.08)
def ancien(c):
    """Longue veste sans boutons à étole, attelles d'appoint aux genoux."""
    jambes(c, .010, chaussure=GRIS, botte=.16, bandes=[(.45, .54, CLAIR, AUCUNE)]); jupe(c, .66, .040, prof=.030, haut=1.05, taille=.154); buste(c, ample=.026, long=1.01); bras(c, ample=.016); tete(c, 'court'); col(c, 1.500, .016)
    for sg in (1, -1): galon(c, ligne(1.07, sg * .050, 1.42, sg * .060, 8), .052, .008, teinte=BAS)
    galon(c, ligne(1.07, 0, 1.42, 0, 8), .010, coul=NOIR); bande(c, 1.030, 1.062, .014, coul=NOIR, rug=.4)
def cape(c):
    """Demi-cape asymétrique sur tailleur-combinaison."""
    jambes(c, -.004, chaussure=NOIR, botte=.32); buste(c, femme=True, ample=.010, long=.86, teinte=BAS); bras(c, ample=.003, teinte=BAS); tete(c, 'carre'); col(c, 1.530, .014, evase=.014)
    n0 = len(c.V); c.loft([(-.004, .0, 1.03, .172, .290), (.002, 0, 1.18, .172, .284), (.002, 0, 1.31, .160, .268), (-.002, 0, 1.375, .140, .244), (-.006, 0, 1.42, .108, .170), (-.010, 0, 1.448, .084, .108), (-.010, 0, 1.462, .072, .078)], 20, teinte=HAUT, rug=.55, carre=2.1, bouts=(False, False))
    for k in range(n0, len(c.V)):      # l'ourlet remonte vers la droite et dégage le bras droit
        x, y, z = c.V[k]; t = 1 - pas(1.03, 1.42, z); c.V[k] = (x, y, z + t * .20 * pas(.12, -.22, y))
    bande(c, 1.020, 1.050, .006, coul=NOIR, rug=.4); c.ruban([[(-.010 + .078 * math.cos(t) * k, .084 * math.sin(t) * k, z) for z, k in ((1.468, 1.0), (1.477, .985))] for t in (-1.2 + 2.4 * i / 10 for i in range(11))], teinte=LUM) if c.p else None
def parka(c):
    """Veste gonflée à segments, col anneau, lunettes de réalité augmentée."""
    jambes(c, .004, chaussure=CLAIR, botte=.24); Q = profil(False, .024, .86); tete(c, 'court'); tour_tete(c, 1.608, 1.646, .012, 1.4, coul=(.10, .05, .02), rug=.06)
    A = []; Z = [.86, .96, 1.06, 1.16, 1.26, 1.35, 1.42]
    for a, b in zip(Z, Z[1:]):
        for t, e in ((0, 0), (.25, .016), (.75, .016)) if c.p else ((0, .010),): z = a + (b - a) * t; x, dx, dy = en(Q, z); A.append((x, z, dx + e, dy + e))
    x, dx, dy = en(Q, 1.42); c.prof = A + [(x, 1.42, dx, dy), (-.010, 1.458, .07, .075)]
    c.loft([(x, 0, z, dx, dy) for x, z, dx, dy in c.prof], 18, teinte=HAUT, rug=.42, carre=2.3, jambe=SUIT)
    bras(c, ample=.020, bandes=[(.90, .94, NOIR, AUCUNE), (1.10, 1.135, NOIR, AUCUNE)])
    c.loft([(-.010, 0, 1.430, .098, .112), (-.012, 0, 1.452, .118, .124), (-.012, 0, 1.485, .122, .126), (-.012, 0, 1.512, .106, .108), (-.010, 0, 1.505, .078, .078)], 16, teinte=BAS, rug=.45, bouts=(False, False)); bande(c, .872, .892, .012, teinte=LUM)
MODELES = [tunique, manteau, robe, capuche, technicien, combinaison, sport, ancien, cape, parka]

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
    r = N.new('ShaderNodeValToRGB'); r.color_ramp.interpolation = 'CONSTANT'; E = r.color_ramp.elements; E[0].position = 0; E[0].color = (1, 1, 1, 1); E[1].position = .15; E[1].color = (.40, .43, .45, 1)
    for p, c in ((.4, (.035, .06, .075, 1)), (.65, (.45, .25, .16, 1)), (.9, (.05, .028, .016, 1))): e = E.new(p); e.color = c
    e = E.new(.99); e.color = (.05, .028, .016, 1); e.position = .9
    li = N.new('ShaderNodeMath'); li.operation = 'GREATER_THAN'; li.inputs[1].default_value = 1.12; K.new(s1.outputs[0], li.inputs[0]); K.new(li.outputs[0], P.inputs['Emission Strength']); P.inputs['Emission Color'].default_value = (.5, .85, 1, 1)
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
