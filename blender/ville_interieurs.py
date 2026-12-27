# ============================================================================
#  VILLE — intérieurs derrière les vitres : boutiques, logements, bureaux, modélisés puis rendus par Cycles
#
#  blender -b --factory-startup -P blender/ville_interieurs.py -- <dossier du projet> [vitrines|fenetres]
#
#  Sortie dans modeles/ville/materiaux/ : vitrines_c.webp et fenetres_c.webp, atlas de 4 × 4 pièces lus par le kit
#  (ville/kit.js, emission 'fenetre'). RVB : la pièce éclairée ; alpha : sa lumière (ce qui brille la nuit).
#    vitrines   16 commerces
#    fenetres   rangs 0 et 1 logements, rang 2 bureaux, rang 3 divers (salon télé, club, aquariums, atelier)
#  Une pièce : 3 m de large et de haut, x ∈ [−1,5 ; 1,5], z ∈ [0 ; 3], la vitre en y = 0, le fond en y = P. La caméra est sur
#  le trottoir d'en face et cadre exactement la vitre. Aucune image extérieure, aucune marque.
#  VILLE_Q : 0,25 essais → 1 final (échantillons et taille).
# ============================================================================
import bpy, bmesh, math, os, sys, tempfile
import numpy as np
from mathutils import Vector as V3, Matrix
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import atelier
from atelier import log

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ROOT = argv[0] if argv else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
QUOI = argv[1] if len(argv) > 1 else 'tout'
OUT = os.path.join(ROOT, 'modeles', 'ville', 'materiaux')
Q = float(os.environ.get('VILLE_Q', 1))
PX = 512 if Q > 0.5 else 256

def srgb(h):
    c = [((h >> s) & 255) / 255 for s in (16, 8, 0)]
    return tuple(x / 12.92 if x < 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)

MAT = {}
def mat(coul, rug=0.6, met=0.0, lum=0.0):
    k = (coul, rug, met, lum)
    if k in MAT: return MAT[k]
    m = bpy.data.materials.new('m'); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']; c = (*srgb(coul), 1)
    b.inputs['Base Color'].default_value = c; b.inputs['Roughness'].default_value = rug; b.inputs['Metallic'].default_value = met
    if lum: b.inputs['Emission Color'].default_value = c; b.inputs['Emission Strength'].default_value = lum
    MAT[k] = m; return m

class Piece:
    def __init__(s, graine, P=3.4, mur=0xd8d4cc, sol=0x6a5a4a, plafond=0xe8e6e0, fond=None, plinthe=True):
        s.r = np.random.default_rng(graine); s.P = P
        s.b(-1.5, 1.5, 0, P, -0.05, 0, sol, rug=0.35); s.b(-1.5, 1.5, 0, P, 3.0, 3.05, plafond)
        s.b(-1.55, -1.5, 0, P, 0, 3, mur); s.b(1.5, 1.55, 0, P, 0, 3, mur); s.b(-1.5, 1.5, P, P + 0.05, 0, 3, fond or mur)
        if plinthe: s.b(-1.5, 1.5, P - 0.02, P, 0, 0.1, 0x3a3632)
    def u(s, a, b): return float(s.r.uniform(a, b))
    def ch(s, L): return L[int(s.r.integers(len(L)))]
    def _obj(s, bm, m, lisse=False):
        me = bpy.data.meshes.new('p'); bm.to_mesh(me); bm.free(); me.materials.append(m)
        if lisse:
            for p in me.polygons: p.use_smooth = True
        o = bpy.data.objects.new('p', me); bpy.context.scene.collection.objects.link(o); return o
    def b(s, x0, x1, y0, y1, z0, z1, coul, rug=0.6, met=0.0, lum=0.0, bis=0.0, rz=0.0):
        bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
        bm.transform(Matrix.Translation(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)) @ Matrix.Rotation(rz, 4, 'Z') @ Matrix.Diagonal((max(1e-4, x1 - x0), max(1e-4, y1 - y0), max(1e-4, z1 - z0), 1)))
        if bis: bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bis, segments=2, affect='EDGES')
        return s._obj(bm, mat(coul, rug, met, lum))
    def c(s, x, y, z0, z1, r, coul, r2=None, rug=0.5, met=0.0, lum=0.0, n=16, axe='z'):
        bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=n, radius1=r, radius2=r if r2 is None else r2, depth=z1 - z0)
        if axe == 'y': bm.transform(Matrix.Translation((x, y, (z0 + z1) / 2)) @ Matrix.Rotation(math.pi / 2, 4, 'X'))
        else: bm.transform(Matrix.Translation((x, y, (z0 + z1) / 2)))
        return s._obj(bm, mat(coul, rug, met, lum), True)
    def disque(s, x, y, z, r, e, coul, **k):   # cylindre d'axe y (hublot, cadran)
        bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=24, radius1=r, radius2=r, depth=e)
        bm.transform(Matrix.Translation((x, y, z)) @ Matrix.Rotation(math.pi / 2, 4, 'X')); return s._obj(bm, mat(coul, k.get('rug', .4), k.get('met', 0), k.get('lum', 0)))
    def s(s, x, y, z, r, coul, e=(1, 1, 1), rug=0.6, lum=0.0, met=0.0, n=14):
        bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=n, v_segments=max(6, n // 2 + 1), radius=r); bm.transform(Matrix.Translation((x, y, z)) @ Matrix.Diagonal((*e, 1)))
        return s_obj(s, bm, mat(coul, rug, met, lum))
    # ---- ensembles
    def rampe(s, x, y0, y1, l=0.09, coul=0xfff4e2, lum=9, z=2.96): s.b(x - l, x + l, y0, y1, z - 0.02, z + 0.02, coul, lum=lum)
    def spots(s, n, y, coul=0xffe2b8, lum=30):
        for k in range(n): x = -1.2 + 2.4 * (k + 0.5) / n; s.c(x, y, 2.9, 2.985, 0.06, 0x202020, n=12); s.c(x, y, 2.885, 2.9, 0.045, coul, lum=lum, n=12)
    def suspension(s, x, y, z, coul=0xffd9a0, r=0.13, abat=0x202225, lum=14):
        s.c(x, y, z + r, 3.0, 0.006, 0x151515, n=6); s.c(x, y, z, z + r * 1.1, r * 1.25, abat, r2=r * 0.3, n=20); s.s(x, y, z + 0.01, r * 0.55, coul, lum=lum)
    def etagere(s, x0, x1, y, p, niv, z0=0.25, z1=2.4, bois=0xb08a60, fonds=None, remplir='boites', pal=None, montants=True):
        """Rayonnage : planches et marchandises."""
        pal = pal or [0xc8402f, 0xe0b030, 0x2f6fae, 0x3f9a5a, 0xe8e0d0, 0xb05a80, 0xd87a28, 0x5a4a8a, 0xf0f0ea, 0x7a4a2a]
        if fonds: s.b(x0, x1, y + p - 0.02, y + p, z0 - 0.1, z1 + 0.35, fonds)
        if montants:
            for x in (x0, x1): s.b(x - 0.018, x + 0.018, y, y + p, 0, z1 + 0.35, bois)
        for k in range(niv):
            z = z0 + (z1 - z0) * k / max(1, niv - 1); s.b(x0, x1, y, y + p, z - 0.025, z, bois); H = (z1 - z0) / max(1, niv - 1) - 0.09 if niv > 1 else 0.4
            x = x0 + 0.03
            while x < x1 - 0.06:
                if remplir == 'livres':
                    w = s.u(0.018, 0.045); h = min(H, s.u(0.17, 0.27))
                    if s.u(0, 1) < 0.95: s.b(x, x + w, y + 0.03, y + p * 0.8, z, z + h, s.ch(pal), rug=.7)
                    x += w + 0.002
                elif remplir == 'bouteilles':
                    r = s.u(0.03, 0.042); h = min(H, s.u(0.22, 0.32)); c = s.ch(pal)
                    for q in range(2): s.c(x + r, y + 0.07 + q * 0.11, z, z + h * 0.62, r, c, rug=.12, n=10); s.c(x + r, y + 0.07 + q * 0.11, z + h * 0.62, z + h, r, c, r2=r * 0.35, rug=.12, n=10)
                    x += 2 * r + 0.018
                elif remplir == 'plies':
                    w = s.u(0.24, 0.3); c = s.ch(pal)
                    for q in range(int(s.r.integers(2, 6))): s.b(x, x + w, y + 0.03, y + p * 0.9, z + q * 0.04, z + q * 0.04 + 0.036, c if s.u(0, 1) < .6 else s.ch(pal), bis=0.012, rug=.9)
                    x += w + 0.05
                elif remplir == 'pots':
                    r = s.u(0.05, 0.09); s.c(x + r, y + p * 0.5, z, z + r * 1.6, r * 0.8, s.ch([0xb0603a, 0xd8d2c4, 0x4a5a60]), r2=r, n=14); s.plante(x + r, y + p * 0.5, z + r * 1.6, min(H - r * 1.6, 0.24)); x += 2 * r + s.u(0.04, 0.12)
                else:
                    w = s.u(0.06, 0.17); h = min(H, s.u(0.10, 0.34)); c = s.ch(pal)
                    if s.u(0, 1) < 0.3: s.c(x + w / 2, y + 0.1, z, z + min(h, 0.2), min(w / 2, 0.055), c, rug=.3, n=12); s.c(x + w / 2, y + 0.24, z, z + min(h, 0.2), min(w / 2, 0.055), c, rug=.3, n=12)
                    elif s.u(0, 1) < 0.93:
                        s.b(x, x + w, y + 0.03, y + p * 0.9, z, z + h, c); s.b(x + w * .12, x + w * .88, y + 0.026, y + 0.031, z + h * .45, z + h * .8, s.ch([0xf4f0e6, 0xe8c040, 0x202428]))
                    x += w + 0.008
    def plante(s, x, y, z, h, coul=None, n=26):
        for k in range(n):
            a, e = s.u(0, 6.28), s.u(0.2, 1.0); r = h * 0.45 * e; c = coul or s.ch([0x2f5a2a, 0x3f7a38, 0x54883e, 0x244a26])
            s.s(x + math.cos(a) * r, y + math.sin(a) * r, z + h * s.u(0.15, 0.95), h * s.u(0.08, 0.17), c, e=(1.2, 1.2, 0.55), n=8)
    def personne(s, x, y, assis=False, dos=False):
        h = s.u(1.62, 1.82) - (0.42 if assis else 0); v = s.ch([0x2a3448, 0x5a2f2a, 0xc8c4b8, 0x2f4a3a, 0x24262a, 0x8a6a40, 0x5a6a80]); p = s.ch([0x1f2430, 0x3a3a3c, 0x4a4030]); peau = s.ch([0xc89878, 0x8a5a3c, 0xe0b494, 0x5a3824]); ch = s.ch([0x18120e, 0x3a2414, 0x6a4a2a, 0x8a8480])
        if not assis:
            for d in (-0.085, 0.085): s.c(x + d, y, 0, h * 0.48, 0.065, p, r2=0.085, n=12)
        z0 = h * 0.46 if not assis else 0.45
        s.s(x, y, (z0 + h * 0.82) / 2 + 0.02, 0.2, v, e=(0.98, 0.62, (h * 0.82 - z0) / 0.38), n=18)
        for d in (-1, 1): s.c(x + d * 0.215, y - 0.03, h * 0.46, h * 0.79, 0.042, v, r2=0.055, n=10); s.s(x + d * 0.215, y - 0.03, h * 0.45, 0.045, peau, n=8)
        s.c(x, y, h * 0.8, h * 0.88, 0.05, peau, n=10); s.s(x, y, h * 0.925, 0.095, peau, e=(0.88, 1, 1.18)); s.s(x, y + (0.02 if not dos else -0.02), h * 0.945, 0.102, ch, e=(0.93, 0.98, 1.08))
    def chaise(s, x, y, coul=0x8a5a34, h=0.45, rz=0.0):
        for a in (-0.17, 0.17):
            for b in (-0.17, 0.17): s.c(x + a, y + b, 0, h, 0.014, 0x202224, n=8)
        s.b(x - 0.2, x + 0.2, y - 0.2, y + 0.2, h, h + 0.035, coul, bis=0.012); s.b(x - 0.19, x + 0.19, y + 0.17, y + 0.2, h + 0.1, h + 0.42, coul, bis=0.012)
    def table(s, x, y, r=0.34, z=0.74, coul=0xd8d2c6): s.c(x, y, 0, z, 0.025, 0x202224, n=10); s.c(x, y, 0, 0.02, 0.2, 0x202224, n=20); s.c(x, y, z, z + 0.03, r, coul, n=28)
    def tabouret(s, x, y, coul=0xb05a2a, z=0.72): s.c(x, y, 0, z, 0.02, 0x9a9ca0, met=.9, n=10); s.c(x, y, 0, 0.02, 0.17, 0x9a9ca0, met=.9, n=20); s.c(x, y, z, z + 0.07, 0.17, coul, n=20)
    def cadre(s, x, z, w, h, y=None, coul=None):
        y = s.P if y is None else y; s.b(x - w / 2, x + w / 2, y - 0.03, y, z - h / 2, z + h / 2, 0x1c1a18); s.b(x - w / 2 + 0.025, x + w / 2 - 0.025, y - 0.034, y - 0.028, z - h / 2 + 0.025, z + h / 2 - 0.025, 0xf0ece2)
        for k in range(4):
            a, b = sorted((s.u(-.4, .4), s.u(-.4, .4))); c, d = sorted((s.u(-.4, .4), s.u(-.4, .4))); s.b(x + a * w, x + b * w, y - 0.036 - k * 0.001, y - 0.033, z + c * h, z + d * h, coul or s.ch([0xb84a34, 0x2f5a7a, 0xd8a840, 0x3a3a3a, 0x7a9a80, 0xe0c8a8]))
    def lignes(s, x0, x1, z0, z1, y, n, coul=0x2a2420):
        for k in range(n):
            z = z1 - (z1 - z0) * (k + .5) / n; s.b(x0, x0 + (x1 - x0) * s.u(.45, .95), y - 0.004, y, z - 0.012, z + 0.012, coul)
    def rideaux(s, coul, g, d, trame=None):
        for a, b in ((-1.5, -1.5 + g), (1.5 - d, 1.5)):
            n = max(2, int((b - a) / 0.075))
            for k in range(n): x = a + (b - a) * (k + .5) / n; s.c(x, 0.12 + 0.02 * (k % 2), 0.03, 2.93, (b - a) / n * 0.62, coul, rug=.9, n=10)
        s.c(0, 0.12, -1.5 + 1.5, 0.001, 0.001, coul)
    def store(s, h, coul):
        n = int(h / 0.055)
        for k in range(n): z = 2.95 - k * 0.055; s.b(-1.48, 1.48, 0.06, 0.10, z - 0.03, z - 0.022, coul, rug=.5)

def s_obj(s, bm, m): return s._obj(bm, m, True)

# ---------------------------------------------------------------- commerces
FRUITS = [0xd83a20, 0xf08a18, 0xe8c830, 0x6aa030, 0x7a2a4a, 0xc8d850]
def epicerie(g, mur, bois):
    p = Piece(g, 3.6, mur, 0x8a8478); p.rampe(-0.7, 0.4, 3.2); p.rampe(0.7, 0.4, 3.2)
    p.etagere(-1.45, 1.45, 3.15, 0.4, 5, 0.3, 2.3, bois, fonds=0xcfc8b8); p.etagere(-1.45, -0.98, 1.5, 0.45, 5, 0.3, 2.1, bois); p.etagere(1.0, 1.45, 1.7, 0.45, 5, 0.3, 2.1, bois)
    for k in range(5):      # cageots en gradin derrière la vitre
        x = -1.38 + k * 0.56; p.b(x, x + 0.5, 0.28, 0.72, 0.42, 0.62, 0xb98a54); p.b(x + .02, x + .48, 0.3, 0.7, 0.55, 0.64, 0x3a2a1c); c = p.ch(FRUITS)
        for i in range(6):
            for j in range(4): p.s(x + 0.07 + i * 0.075, 0.34 + j * 0.1, 0.66 + 0.02 * p.u(0, 1), 0.042, c, rug=.35, n=8)
        p.b(x + .15, x + .35, 0.262, 0.275, 0.5, 0.6, 0xf4f0e2)
    p.b(-1.45, 1.35, 0.3, 0.75, 0, 0.42, 0x4a3c30); p.personne(p.u(-.3, .5), 2.2); return p
def nouilles(g, mur):
    p = Piece(g, 3.2, mur, 0x4a3a30, 0x2a2220, fond=0x5a2f22); p.b(-1.5, 1.5, 1.7, 2.15, 0, 1.02, 0x6a4426, rug=.4); p.b(-1.5, 1.5, 1.6, 2.2, 1.02, 1.07, 0xb98652, rug=.25)
    for k in range(4): x = -1.1 + k * 0.72; p.tabouret(x, 1.25, 0xa03020)
    for k in range(5): x = -1.2 + k * .6; p.b(x - .25, x + .25, 3.14, 3.18, 2.1, 2.62, 0xf6e6c0, lum=1.6); p.lignes(x - .2, x + .2, 2.14, 2.58, 3.138, 5)
    for k in range(4): x = -1.1 + k * .74; p.s(x, 0.8, 2.45, 0.17, 0xe0341c, e=(1, 1, .82), lum=2.6); p.c(x, .8, 2.60, 3.0, .006, 0x101010, n=6); p.c(x, .8, 2.27, 2.31, .06, 0xd8b040)
    for k in range(3): x = -1.0 + k * .8 + p.u(-.1, .1); p.c(x, 1.9, 1.07, 1.15, .06, 0xf0ece4, r2=.11, n=20)
    p.c(.9, 2.7, .9, 1.25, .2, 0xb8babd, met=.9, rug=.25); p.c(.3, 2.7, .9, 1.15, .17, 0xb8babd, met=.9, rug=.25); p.b(-.1, 1.4, 2.45, 3.0, 0, .9, 0x8a8c90, met=.8, rug=.3)
    for x in (-.8, .55): p.suspension(x, 1.85, 1.95, 0xffc070)
    p.personne(.15, 2.45); p.personne(-1.1, 1.22, assis=True, dos=True); return p
def electronique(g):
    p = Piece(g, 3.0, 0x2a2e34, 0x3a3c40, 0x202226); p.rampe(0, .3, 2.8, .05, 0xdfeaff, 7)
    for i in range(4):
        for j in range(3):
            x, z, w, h = -1.1 + i * .73, .95 + j * .62, .66, .4; c = p.ch([0x3a7ad0, 0x38b0a0, 0xd05a90, 0xe8a030, 0x6a58c8, 0xc8d8e8]); p.b(x - w / 2, x + w / 2, 2.9, 2.96, z - h / 2, z + h / 2, 0x0c0c0e, rug=.2); p.b(x - w / 2 + .015, x + w / 2 - .015, 2.89, 2.9, z - h / 2 + .02, z + h / 2 - .02, c, lum=1.5)
            p.s(x + p.u(-.15, .15), 2.9, z - .05, .1, p.ch([0xf4f4f0, 0x202a50, 0xf0c850]), e=(1.4, .02, .8), lum=1.4)
    p.b(-1.3, 1.3, .7, 1.25, 0, .86, 0xe4e6e8, rug=.3); p.b(-1.32, 1.32, .68, 1.27, .86, .89, 0x1c1e22, rug=.15)
    for k in range(7): x = -1.12 + k * .37; p.b(x, x + .16, .85, 1.1, .89, .905, 0x15171a, rug=.1); p.b(x + .008, x + .152, .86, 1.09, .905, .907, p.ch([0x58a0f0, 0x70d8c0, 0xf080a0, 0xf4f4f4]), lum=1.2)
    p.personne(.7, 1.9); return p
def pharmacie(g):
    p = Piece(g, 3.2, 0xf0f2ee, 0xc8ccc8, 0xf6f6f4); p.rampe(-.75, .3, 3, .16, 0xf4f8ff, 6); p.rampe(.75, .3, 3, .16, 0xf4f8ff, 6)
    p.etagere(-1.45, 1.45, 2.85, .3, 6, .5, 2.35, 0xf4f4f2, fonds=0xe4ece6, pal=[0xf6f6f4, 0xbfe0d0, 0x4aa880, 0xe0e4f0, 0xf0d8d0, 0x5a90c0, 0xf6f6f4]); p.b(-1.2, .9, 1.9, 2.4, 0, .95, 0xf4f6f4, rug=.25); p.b(-1.2, .9, 1.88, 1.9, .3, .5, 0x3aa070, lum=1)
    p.b(-.09, .09, .2, .24, 2.1, 2.7, 0x28d070, lum=5); p.b(-.3, .3, .2, .24, 2.31, 2.49, 0x28d070, lum=5); p.etagere(-1.45, -1.1, .6, .9, 4, .3, 1.7, 0xf0f0ee, pal=[0xf6f6f4, 0xa8d8c8, 0xf0c8c0]); p.personne(.2, 2.62); p.plante(1.2, .7, .5, .6); p.c(1.2, .7, 0, .5, .14, 0xe8e6e0, r2=.18); return p
def fripes(g, mur):
    p = Piece(g, 3.4, mur, 0x9a7a58); p.spots(5, .9); p.spots(5, 2.2); V = [0xb83a34, 0x2f4a80, 0xe8e0d0, 0x26282c, 0xd8a838, 0x4f7a48, 0x8a5a90, 0xc87a50, 0x7a8a98]
    for y, x0, x1 in ((3.0, -1.35, .2), (1.9, .45, 1.4)):
        p.c((x0 + x1) / 2, y, 0, .001, .001, 0); p.b(x0, x1, y - .012, y + .012, 1.6, 1.625, 0x2a2c2e, met=.8); [p.c(x, y, 0, 1.62, .014, 0x2a2c2e, met=.8, n=8) for x in (x0, x1)]; x = x0 + .05
        while x < x1 - .05:
            c = p.ch(V); h = p.u(.6, 1.0); p.b(x, x + .035, y - .22, y + .22, 1.52 - h, 1.52, c, rug=.95, bis=.015); x += p.u(.045, .07)
    p.etagere(.4, 1.42, 3.05, .3, 4, .5, 2.2, 0xc09a68, remplir='plies', pal=V)
    for x, c in ((-1.0, p.ch(V)), (-.25, p.ch(V))):  # mannequins en vitrine
        p.c(x, .6, 0, .9, .015, 0x909298, met=.9, n=8); p.c(x, .6, 0, .02, .18, 0x909298, met=.9, n=22); p.s(x, .6, 1.2, .2, c, e=(.95, .6, 1.75), rug=.95, n=18); p.c(x, .6, .62, 1.05, .3, p.ch(V), r2=.17, rug=.95, n=20); p.c(x, .6, 1.5, 1.62, .045, 0xe8e2d8, n=10); p.s(x, .6, 1.72, .09, 0xe8e2d8, e=(.85, 1, 1.2))
    p.b(.65, 1.35, .5, .95, 0, .5, 0xe8e0d0); [p.b(.7 + k * .22, .88 + k * .22, .55, .85, .5, .58, p.ch(V), bis=.02) for k in range(3)]; return p
def atelier_velo(g):
    p = Piece(g, 3.2, 0x8a7a68, 0x5a5652, fond=0x3f5560); p.rampe(-.4, .6, 2.9, .06); p.rampe(.6, .6, 2.9, .06); p.b(-1.4, 1.4, 2.6, 3.15, .82, .88, 0xb08850); [p.b(x, x + .08, 2.65, 3.1, 0, .82, 0x4a3a28) for x in (-1.38, -.1, 1.3)]
    for k in range(16): x = -1.3 + k * .17; p.b(x, x + .03, 3.15, 3.18, 1.75 - p.u(.1, .4), 1.8, p.ch([0xb0b4b8, 0xb83a28, 0xe0a020, 0x25282c]), met=.4)
    for k in range(6): x = -1.2 + k * .42; p.b(x, x + .2, 2.75, 3.0, .88, .88 + p.u(.08, .22), p.ch([0xb83a28, 0x2f5a90, 0x6a6c70, 0xd8a030]))
    def velo(x, y, z, c):
        for d in (-.5, .5):
            bm = bmesh.new(); n = 28; L = [[bm.verts.new((x + d + (0.33 + .02 * math.cos(b)) * math.cos(a), y + .02 * math.sin(b), z + .33 + (0.33 + .02 * math.cos(b)) * math.sin(a))) for b in (0, 2.1, 4.2)] for a in [2 * math.pi * k / n for k in range(n)]]
            for i in range(n):
                for j in range(3): bm.faces.new([L[i][j], L[(i + 1) % n][j], L[(i + 1) % n][(j + 1) % 3], L[i][(j + 1) % 3]])
            p._obj(bm, mat(0x121214, .8))
            for k in range(8): a = math.pi * k / 8; barre(x + d - .32 * math.cos(a), z + .33 - .32 * math.sin(a), x + d + .32 * math.cos(a), z + .33 + .32 * math.sin(a), y, .003, 0xc0c2c6)
        for q in ((-.5, .33, -.12, .32), (-.12, .32, -.2, .82), (-.5, .33, -.18, .72), (-.18, .72, .36, .8), (-.12, .32, .36, .72), (.33, .92, .5, .33)): barre(x + q[0], z + q[1], x + q[2], z + q[3], y, .017, c)
        p.b(x - .32, x - .08, y - .05, y + .05, z + .84, z + .88, 0x151517, bis=.01); p.b(x + .28, x + .36, y - .25, y + .25, z + .95, z + .98, 0x151517)
    def barre(x0, z0, x1, z1, y, r, c):
        L = math.hypot(x1 - x0, z1 - z0); bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=8, radius1=r, radius2=r, depth=L); bm.transform(Matrix.Translation(((x0 + x1) / 2, y, (z0 + z1) / 2)) @ Matrix.Rotation(math.atan2(x1 - x0, z1 - z0), 4, 'Y')); p._obj(bm, mat(c, .3, .3), True)
    velo(-.55, .7, 0, 0xc83a24); velo(.75, 1.3, 0, 0x2f7a70); velo(.1, 2.2, 1.75, 0xe0b030); p.personne(-.3, 2.1); return p
def laverie(g):
    p = Piece(g, 2.8, 0xdce6ea, 0x9ab0b8, 0xf2f4f4, fond=0x3a8a98); p.rampe(-.6, .3, 2.6, .12, 0xeef6ff, 6); p.rampe(.6, .3, 2.6, .12, 0xeef6ff, 6)
    for k in range(4):
        for z in (0, .95): x = -1.12 + k * .74; p.b(x - .33, x + .33, 2.1, 2.75, z + .02, z + .92, 0xf2f3f4, rug=.25, bis=.02); p.disque(x, 2.08, z + .42, .23, .06, 0xc0c4c8, met=.9, rug=.2); p.disque(x, 2.05, z + .42, .18, .03, p.ch([0x18242c, 0x2f5a80, 0x7a4a60, 0x202428]), rug=.08); p.b(x - .28, x + .28, 2.085, 2.1, z + .76, z + .88, 0x2a3238); p.b(x + .12, x + .24, 2.08, 2.086, z + .79, z + .85, 0x50e0b0, lum=2.5)
    p.b(-1.0, .9, .9, 1.3, .42, .48, 0xd8a850); [p.b(x, x + .05, .95, 1.25, 0, .42, 0x4a4c50) for x in (-.95, .8)]; p.s(.4, 1.1, .6, .2, 0xe8eef4, e=(1.1, .8, .7)); p.personne(-.5, 1.12, assis=True); return p
def bar(g, neon):
    p = Piece(g, 3.2, 0x2a2228, 0x3a2a22, 0x181418, fond=0x33242c); p.b(-1.3, 1.3, 3.13, 3.17, 2.42, 2.46, neon, lum=14); p.etagere(-1.3, 1.3, 2.95, .22, 3, 1.25, 2.05, 0x3a2820, remplir='bouteilles', pal=[0x3f7a48, 0xb87a28, 0xd8d8d0, 0x6a2a20, 0x4060a0, 0xe0b860], montants=False); p.b(-1.3, 1.3, 3.16, 3.18, 1.1, 2.4, 0xffb060, lum=.8)
    p.b(-1.3, 1.3, 1.9, 2.3, 0, 1.05, 0x3f2618, rug=.35); p.b(-1.35, 1.35, 1.82, 2.35, 1.05, 1.1, 0x8a5a34, rug=.15); [p.tabouret(-1.05 + k * .7, 1.5, 0x5a2420, .76) for k in range(4)]
    [p.suspension(-.9 + k * .9, 2.05, 1.95, 0xffb868, .11, 0xb87a30) for k in range(3)]; [p.c(-.9 + k * .45, 2.05, 1.1, 1.24, .03, 0xe8b060, rug=.1, n=12) for k in range(5)]
    p.personne(.3, 2.62); p.personne(-1.05, 1.45, assis=True, dos=True); p.personne(.4, 1.45, assis=True, dos=True); p.table(1.0, .7, .28, .74, 0x5a3a24); return p
def boulangerie(g):
    p = Piece(g, 3.0, 0xe8dcc4, 0xb09a80, fond=0x8a5f3c); p.spots(4, 1.0); p.rampe(0, 1.8, 2.8, .1, 0xffe8c4, 7); p.etagere(-1.4, 1.4, 2.65, .32, 4, .95, 2.2, 0x9a6a3c)
    for z in (.62, .92): p.b(-1.3, 1.1, .55, 1.15, z, z + .02, 0xdfe6e8, rug=.1)
    p.b(-1.35, 1.15, .5, 1.2, 0, .55, 0xf0e8da, rug=.35); p.b(-1.35, 1.15, .5, 1.2, 1.2, 1.24, 0xe8dcc8)
    for z in (.64, .94):
        for k in range(9):
            x = -1.17 + k * .27; c = p.ch([0xc88238, 0xd89a4c, 0xa8642a, 0xe8c890, 0x5a2a1a]); t = p.u(0, 1)
            if t < .5: [p.s(x + p.u(-.03, .03), .7 + q * .15, z + .055, .07, c, e=(1.25, .8, .8), n=10) for q in range(3)]
            else: [p.c(x, .7 + q * .15, z, z + .06, .06, c, n=14) or p.s(x, .7 + q * .15, z + .08, .035, p.ch([0xd82a3a, 0xf4ece0, 0x4a2414])) for q in range(3)]
    for k in range(9): x = .55 + k * .09; p.c(x, 2.5, 1.0, 1.65, .035, 0xc88a44, n=8)
    p.personne(-.3, 2.05); return p
def cafe(g, mur):
    p = Piece(g, 3.6, mur, 0x9a7450, fond=0x2f4a42); [p.suspension(x, y, 2.0, 0xffcf90, .14, c) for x, y, c in ((-.8, 1.0, 0xc87a34), (.65, 1.5, 0x203a34), (-.2, 2.5, 0xc87a34))]
    for x, y in ((-.8, .95), (.7, 1.45)): p.table(x, y); p.chaise(x - .5, y + .05); p.chaise(x + .48, y + .1); p.c(x + .1, y - .05, .77, .84, .04, 0xf4f0e8, n=14)
    p.b(-1.4, .6, 2.7, 3.1, 0, 1.05, 0xb88a58); p.b(-1.45, .65, 2.65, 3.15, 1.05, 1.1, 0xe8e4da, rug=.2); p.b(-1.1, -.5, 2.75, 3.05, 1.1, 1.55, 0xb0b4b8, met=.9, rug=.2, bis=.03); p.b(-1.3, 1.3, 3.55, 3.58, 1.9, 2.6, 0x1c2220); p.lignes(-1.2, -.2, 1.95, 2.55, 3.545, 6, 0xe8e4d8); p.lignes(.1, 1.2, 1.95, 2.55, 3.545, 6, 0xe8e4d8)
    p.c(1.2, .6, 0, .35, .15, 0xc8c0b0, r2=.19); p.plante(1.2, .6, .35, 1.1, n=60); p.personne(-.6, 3.25); p.personne(-1.3, 1.0, assis=True); p.personne(1.2, 1.55, assis=True); p.spots(4, 3.2); return p
def librairie(g):
    p = Piece(g, 3.4, 0xe0d4bc, 0x7a5436, fond=0x5a3f2c); p.rampe(0, .5, 3.1, .08, 0xffe4b8, 11); L = [0x7a2f28, 0x2a4a68, 0xd8c8a0, 0x2f5a44, 0xc87a30, 0xe8e2d0, 0x3a3038, 0xa84a50, 0x6a7a88]
    p.etagere(-1.45, 1.45, 3.05, .32, 7, .15, 2.5, 0x8a5f38, remplir='livres', pal=L); p.etagere(-1.47, -1.15, 1.2, .9, 6, .15, 2.1, 0x8a5f38, pal=L); p.b(-.9, .9, .5, 1.1, 0, .72, 0x9a6a40); p.b(-.95, .95, .45, 1.15, .72, .76, 0xb88654)
    for k in range(8): x = -.85 + k * .22; n = int(p.r.integers(1, 6)); [p.b(x, x + .16, .55, .78, .76 + q * .03, .787 + q * .03, p.ch(L)) for q in range(n)]; p.b(x, x + .15, .92, .95, .76, .98, p.ch(L))
    p.personne(.9, 2.3, dos=True); p.suspension(-.4, .9, 2.0, 0xffd090, .16, 0x2f4a3a); return p
def fleuriste(g):
    p = Piece(g, 3.0, 0xd8dcd0, 0x8a8a80, fond=0x4a5a48); p.spots(5, .9, lum=36); p.spots(5, 2.1); F = [0xe04a6a, 0xf0c0c8, 0xf4f0e4, 0xe8b030, 0x9a5ab0, 0xd83028, 0xf08a50, 0x6a80d0]
    for r_, y, z in ((0, .5, 0), (1, .95, .32), (2, 1.4, .64)):
        p.b(-1.45, 1.0, y - .2, y + .22, z - .32 if z else -.01, z, 0x8a6a48)
        for k in range(6):
            x = -1.25 + k * .42 + p.u(-.04, .04); p.c(x, y, z, z + .26, .1, p.ch([0x9aa0a0, 0x4a5a5c, 0xd8d4c8]), r2=.125, n=18); c = p.ch(F); p.plante(x, y, z + .2, .22, n=9)
            for q in range(16): a = p.u(0, 6.28); d = p.u(0, .15); p.s(x + math.cos(a) * d, y + math.sin(a) * d, z + .4 + p.u(0, .16), p.u(.026, .045), c, n=8)
    p.etagere(-1.4, 1.4, 2.6, .35, 3, 1.3, 2.3, 0x6a5038, remplir='pots', montants=False); [p.plante(x, 1.6, 2.35, .5, n=34) for x in (-.7, .5)]; p.personne(1.15, 1.7); return p
def galerie(g):
    p = Piece(g, 3.6, 0xf4f2ee, 0xa8a49c, 0xf6f6f4); [p.spots(4, y, 0xfff2de, 34) for y in (1.4, 2.6)]
    p.cadre(-.75, 1.6, 1.1, 1.3); p.cadre(.7, 1.65, .95, 1.0); p.b(-.35, .15, 1.0, 1.5, 0, 1.0, 0xf6f5f2)
    for k in range(7): a = k * .7; p.s(-.1 + .13 * math.cos(a), 1.25 + .1 * math.sin(a), 1.1 + k * .085, .11 - k * .006, 0xb87a40, met=.9, rug=.2)
    p.personne(.65, 2.4, dos=True); p.b(.3, 1.2, 1.5, 1.9, .4, .46, 0x2a2826); return p
def coiffeur(g):
    p = Piece(g, 3.0, 0xe0d8d0, 0x4a4844, fond=0x2f5560); p.rampe(0, .4, 2.6, .07)
    for k in range(3):
        x = -1.0 + k; p.disque(x, 2.96, 1.55, .38, .03, 0xe8f0f4, met=1, rug=.03); [p.s(x + .44 * math.cos(a), 2.94, 1.55 + .44 * math.sin(a), .03, 0xffe6bc, lum=16, n=10) for a in [i * math.pi / 5 for i in range(10)]]; p.b(x - .38, x + .38, 2.65, 2.95, .82, .87, 0xd8c8b0); [p.c(x - .25 + q * .1, 2.8, .87, .87 + p.u(.1, .22), .028, p.ch([0xc83a50, 0x3a90a0, 0xf0e8d8, 0x2a2a2a]), n=10) for q in range(5)]
        p.c(x, 1.8, 0, .48, .05, 0xc0c4c8, met=.9); p.c(x, 1.8, 0, .03, .26, 0xc0c4c8, met=.9, n=24); p.b(x - .26, x + .26, 1.55, 2.02, .48, .6, 0x8a2f28, bis=.04, rug=.3); p.b(x - .24, x + .24, 1.5, 1.6, .6, 1.12, 0x8a2f28, bis=.04, rug=.3)
    p.personne(0, 1.78, assis=True, dos=True); p.personne(.4, 1.45, dos=True); return p
def agence(g):
    p = Piece(g, 3.6, 0xe4e6e4, 0x7a8084, 0xeceeee, fond=0x3a6a88); p.rampe(-.7, .4, 3.3, .15, 0xf2f6ff, 6); p.rampe(.7, .4, 3.3, .15, 0xf2f6ff, 6)
    for x, y in ((-.75, 1.3), (.7, 2.2)): bureau(p, x, y)
    for k in range(6): p.b(-1.25 + k * .45, -.88 + k * .45, .25, .27, 1.2 + (k % 2) * .5, 1.62 + (k % 2) * .5, 0xf6f6f2, lum=.7); p.b(-1.22 + k * .45, -.91 + k * .45, .245, .25, 1.36 + (k % 2) * .5, 1.59 + (k % 2) * .5, p.ch([0x5a90b8, 0x7aa868, 0xd8a060, 0xb87060]))
    p.c(1.25, .7, 0, .4, .15, 0xf0eee8, r2=.18); p.plante(1.25, .7, .4, .9, n=44); return p
def bureau(p, x, y, seul=True):
    p.b(x - .6, x + .6, y, y + .65, .71, .74, p.ch([0xe8e4da, 0xc8a478, 0xf0f0ee])); [p.b(x + d - .02, x + d + .02, y + .05, y + .6, 0, .71, 0x3a3c40) for d in (-.56, .56)]
    for d in ((-.28, .26) if p.u(0, 1) < .5 else (0,)): p.b(x + d - .25, x + d + .25, y + .2, y + .23, .9, 1.2, 0x111214, rug=.3); p.b(x + d - .235, x + d + .235, y + .23, y + .232, .915, 1.185, 0x8ab8e8, lum=1.6); p.b(x + d - .02, x + d + .02, y + .2, y + .23, .74, .9, 0x202224)
    if p.u(0, 1) < .75: p.personne(x, y + .85, assis=True)
    else: p.chaise(x, y + .9, 0x26292e)
COMMERCES = [lambda: epicerie(1, 0xe0dccc, 0xc0a078), lambda: nouilles(2, 0x8a3f2a), lambda: electronique(3), lambda: pharmacie(4), lambda: fripes(5, 0xd8c4b0), lambda: atelier_velo(6), lambda: laverie(7), lambda: bar(8, 0xff50a8),
             lambda: boulangerie(9), lambda: cafe(10, 0xc8b89c), lambda: librairie(11), lambda: fleuriste(12), lambda: galerie(13), lambda: coiffeur(14), lambda: bar(15, 0x40d8f0), lambda: agence(16)]

# ---------------------------------------------------------------- logements, bureaux, divers
def logement(g):
    r = np.random.default_rng(g); mur = [0xd8c4a4, 0xc8b0a0, 0xa8b0a4, 0xe0d8c8, 0xb88a70, 0x9aa8b0, 0xd0b888, 0xc8c8c0][g % 8]; p = Piece(g, 3.6, mur, [0x8a6240, 0xa88058, 0x6a4a34][g % 3]); chaud = p.ch([0xffc888, 0xffb870, 0xffd8a8])
    t = g % 4
    if t in (0, 2):   # salon : canapé, lampadaire, cadres, étagère
        c = p.ch([0x4a5a68, 0x8a4a3a, 0x6a7a58, 0xb8a890, 0x3a3f4a]); p.b(-1.0, .7, 2.5, 3.3, .12, .45, c, bis=.05, rug=.95); p.b(-1.0, .7, 3.1, 3.4, .4, .92, c, bis=.07, rug=.95); [p.b(x, x + .2, 2.5, 3.3, .12, .62, c, bis=.05, rug=.95) for x in (-1.15, .65)]; [p.b(x, x + .38, 2.95, 3.12, .46, .8, p.ch([0xd8a040, 0xe8e0d0, 0xb85a40]), bis=.05) for x in (-.85, .2)]
        p.c(1.2, 3.1, 0, 1.55, .014, 0x2a2826, n=8); p.c(1.2, 3.1, 1.5, 1.8, .2, chaud, r2=.14, lum=7, n=24); p.cadre(-.5, 1.7, .7, .55); p.cadre(.25, 1.75, .45, .6); p.b(-.6, .3, 1.7, 2.2, .32, .36, 0x6a4a30); p.etagere(-1.47, -1.2, 1.2, .8, 5, .2, 1.9, 0x8a6a48, pal=[0x7a2f28, 0x2a4a68, 0xd8c8a0, 0x2f5a44])
    elif t == 1:      # cuisine
        p.b(-1.45, 1.45, 3.0, 3.58, 0, .88, p.ch([0xe8e4da, 0x5a7a70, 0x3a4a58]), rug=.4); p.b(-1.47, 1.47, 2.96, 3.6, .88, .93, 0xc8a070, rug=.3); [p.b(-1.4 + k * .72, -.75 + k * .72, 3.25, 3.58, 1.55, 2.3, p.ch([0xe8e4da, 0xdcd6c8]), rug=.4) for k in (0, 1, 3)]; p.b(-1.4, 1.4, 3.2, 3.24, 1.5, 1.52, chaud, lum=10); p.b(.05, .7, 3.1, 3.5, 1.9, 2.0, 0xb0b4b8, met=.9)
        [p.c(-1.1 + k * .32, 3.3, .93, .93 + p.u(.1, .28), .05, p.ch([0xc84030, 0xe8e0d0, 0x4a7a60, 0xb8babd]), n=14) for k in range(7)]; p.table(-.2, 1.6, .5, .74, 0xb88a58); p.chaise(-.8, 1.7); p.chaise(.4, 1.75); p.suspension(-.2, 1.6, 1.85, chaud, .2, p.ch([0xc83a28, 0x2f5a60, 0xe8e0d0])); p.personne(.7, 2.7, dos=True)
    else:             # chambre ou coin lecture
        p.b(-1.3, .5, 1.8, 3.4, .2, .5, 0x8a6a48); p.b(-1.3, .5, 1.75, 3.3, .45, .68, p.ch([0xe8e8e4, 0x6a88a0, 0xc88a78]), bis=.07, rug=.95); p.b(-1.35, .55, 3.42, 3.5, .2, 1.2, 0x6a4a30); [p.b(x, x + .6, 2.95, 3.35, .66, .84, 0xf4f2ec, bis=.07) for x in (-1.15, -.3)]; p.b(.75, 1.2, 3.1, 3.5, 0, .5, 0x8a6a48); p.c(.97, 3.3, .5, .72, .03, 0xc8a060); p.c(.97, 3.3, .7, .95, .17, chaud, r2=.11, lum=8, n=20); p.cadre(-.4, 1.85, 1.0, .5); p.b(.7, 1.45, .9, 1.3, 0, 1.9, 0xb89468); p.c(-.2, 1.8, 2.8, 2.97, .22, 0xf8ecd8, lum=2.2, n=24)
    p.c(-1.25, .7, 0, .3, .13, 0xc8bca8, r2=.17); p.plante(-1.25, .7, .3, p.u(.5, 1.0), n=40); p.c(0, 1.7, 2.93, 2.98, .16, chaud, lum=6, n=24)
    k = g % 5; cr = [0xe8e0d0, 0xc87a50, 0x5a7088, 0xd8c8a0, 0x8a9a78][g % 5]
    if k in (0, 1, 3): p.rideaux(cr, p.u(.25, .7), p.u(.25, .6))
    elif k == 2: p.store(p.u(.5, 1.5), 0xe4e0d6)
    if g % 3 == 0: p.personne(.5, 1.7)
    return p
def bureaux(g):
    p = Piece(g, 4.6, [0xe0e4e4, 0xd0d8dc, 0xe8e4dc, 0xc8d0d4][g % 4], [0x5a6268, 0x7a7468][g % 2], 0xe8eaea, fond=[0x4a6a78, 0xd0d4d4, 0xc87a48, 0x6a7a68][g % 4]); [p.b(x - .3, x + .3, y, y + 1.0, 2.965, 2.985, 0xf4f8ff, lum=4.5) for x in (-.75, .75) for y in (.5, 2.0, 3.4)]
    if g % 4 == 3:   # salle de réunion
        p.b(-1.0, 1.0, 1.4, 3.2, .71, .75, 0xc8a478); p.b(-.1, .1, 1.7, 2.9, 0, .71, 0x3a3c40); [p.personne(x, y, assis=True) for x, y in ((-1.15, 1.8), (1.15, 2.4), (-1.1, 2.8))]; p.b(-.8, .8, 4.5, 4.55, 1.0, 1.95, 0x101214); p.b(-.77, .77, 4.49, 4.5, 1.03, 1.92, 0x78a8d8, lum=1.6); p.suspension(0, 2.2, 2.0)
    else:
        for y in (1.0, 2.5): [bureau(p, x + p.u(-.05, .05), y) for x in (-.8, .75)]
        p.etagere(-1.4, 1.4, 4.2, .35, 4, .3, 1.8, 0xd8d8d4, pal=[0x3a5a78, 0xe8e8e4, 0xc8a040, 0x8a9094, 0xb85a48], montants=False); p.personne(p.u(-.2, .2), 3.6)
    p.c(1.3, .5, 0, .4, .14, 0xf0eee8, r2=.17); p.plante(1.3, .5, .4, .8, n=36)
    if g % 2: p.store(p.u(.3, .8), 0xc8ccce)
    return p
def divers(k):
    if k == 0:
        p = Piece(70, 3.4, 0x5a6070, 0x3a3028, 0x4a4c54); p.b(-.9, .7, 3.32, 3.36, 1.0, 1.95, 0x08090a); p.b(-.87, .67, 3.31, 3.32, 1.03, 1.92, 0x4a80f0, lum=5); p.b(-.4, .1, 3.3, 3.312, 1.2, 1.6, 0xd8e8ff, lum=5); p.b(-1.1, .9, 3.0, 3.35, .2, .55, 0x2a2420); p.b(-1.0, .6, 1.6, 2.3, .1, .45, 0x4a4038, bis=.06); p.b(-1.0, .6, 1.5, 1.75, .4, .9, 0x4a4038, bis=.07); p.personne(-.5, 1.85, assis=True, dos=True); p.personne(.1, 1.85, assis=True, dos=True); return p
    if k == 1:
        p = Piece(71, 3.4, 0x3a2030, 0x2a1a20, 0x1c1018); p.b(-1.4, 1.4, 3.35, 3.38, 2.3, 2.36, 0xff3f98, lum=22); p.b(-1.46, -1.42, .5, 3.2, 2.3, 2.36, 0xff3f98, lum=22); p.b(-1.3, 1.3, 2.7, 3.3, .1, .45, 0x7a2040, bis=.06); p.b(-1.3, 1.3, 3.1, 3.35, .4, 1.1, 0x7a2040, bis=.07); p.table(-.4, 2.0, .3, .55, 0x2a2226); p.table(.7, 2.1, .3, .55, 0x2a2226); p.personne(-.8, 2.75, assis=True); p.personne(.4, 2.75, assis=True); p.suspension(.1, 1.9, 1.9, 0xffb080); return p
    if k == 2:
        p = Piece(72, 2.6, 0x2a3a40, 0x3a4448, 0x1c2428)
        for z in (.75, 1.65): p.b(-1.3, 1.3, 2.0, 2.4, z, z + .62, 0x2ab8b0, lum=1.5); p.b(-1.35, 1.35, 1.95, 2.45, z - .06, z, 0x15181a); p.b(-1.35, 1.35, 1.95, 2.45, z + .62, z + .68, 0x15181a); [p.s(p.u(-1.2, 1.2), 1.98, z + p.u(.12, .52), .05, p.ch([0xff7a20, 0xf8d040, 0xe8f0f4, 0xe03a50]), e=(1.5, .3, .8), lum=1.5, n=10) for _ in range(12)]; [p.plante(-1.1 + q * .5, 1.98, z, .28, 0x2f8a50, 10) for q in range(5)]
        p.b(-1.3, 1.3, 2.0, 2.4, 0, .69, 0x2a2420); p.personne(.6, 1.3, dos=True); return p
    p = Piece(73, 3.6, 0xb8a890, 0x8a8078, fond=0x7a5a48); p.rampe(0, .5, 3.2, .1); p.b(-1.3, .9, 2.2, 2.9, .84, .9, 0xb08850); [p.c(x, y, 0, .84, .03, 0x4a4038) for x in (-1.2, .8) for y in (2.3, 2.8)]
    for x in (-1.0, -.2, .8): p.b(x - .3, x + .3, 1.5, 1.53, 1.0, 1.75, 0xf4f0e6); [p.b(x + p.u(-.28, .05), x + p.u(.05, .28), 1.49, 1.5, 1.05 + q * .16, 1.16 + q * .16, p.ch([0xb84a34, 0x2f5a7a, 0xd8a840, 0x7a9a80])) for q in range(4)]; [p.b(x + d, x + d + .025, 1.5, 1.55, 0, 1.9, 0x9a7448) for d in (-.2, .18)]
    p.personne(.35, 1.15, dos=True); [p.c(-1.1 + q * .2, 2.5, .9, .9 + p.u(.08, .2), .045, p.ch(FRUITS), n=12) for q in range(8)]; return p

# ---------------------------------------------------------------- rendu
def rendre(sc, f, i):
    for o in list(bpy.data.objects):
        if o.name.startswith('p'): bpy.data.meshes.remove(o.data)
    f(); path = os.path.join(tempfile.gettempdir(), f'interieur_{QUOI}_{i}.exr'); sc.render.filepath = path; bpy.ops.render.render(write_still=True)
    im = bpy.data.images.load(path); a = np.empty(PX * PX * 4, np.float32); im.pixels.foreach_get(a); bpy.data.images.remove(im); os.remove(path)
    c = a.reshape(PX, PX, 4)[::-1, :, :3]; L = c @ np.array([.3, .59, .11], np.float32)
    c = c * (0.42 / max(0.08, np.percentile(L, 60))) ** 0.55          # expositions rapprochées d'une pièce à l'autre
    c = 1 - np.exp(-1.25 * np.clip(c, 0, None)); L = c @ np.array([.3, .59, .11], np.float32)
    s = np.where(c < 0.0031308, c * 12.92, 1.055 * np.power(np.clip(c, 1e-6, 1), 1 / 2.4) - 0.055)
    return np.concatenate([np.clip(s, 0, 1), np.clip(0.12 + 0.95 * L ** 0.8, 0, 1)[..., None]], 2)

def atlas(sc, nom, F):
    A = np.zeros((4 * PX, 4 * PX, 4), np.float32)
    for i, f in enumerate(F): A[i // 4 * PX:(i // 4 + 1) * PX, i % 4 * PX:(i % 4 + 1) * PX] = rendre(sc, f, i)
    h = 4 * PX; im = bpy.data.images.new(nom, h, h, alpha=True, float_buffer=False); im.colorspace_settings.name = 'Non-Color'; im.alpha_mode = 'CHANNEL_PACKED'
    im.pixels.foreach_set(A[::-1].ravel()); p = os.path.join(OUT, nom + '.webp'); im.filepath_raw = p; im.file_format = 'WEBP'; im.save(filepath=p, quality=88); log('écrit', nom, h, os.path.getsize(p) // 1024, 'Ko')

def main():
    sc, _ = atelier.scene_vide(); sc.cycles.samples = max(24, int(96 * Q)); sc.cycles.use_denoising = True; sc.cycles.max_bounces = 6; sc.cycles.sample_clamp_indirect = 4
    sc.render.resolution_x = sc.render.resolution_y = PX; sc.render.image_settings.file_format = 'OPEN_EXR'; sc.render.image_settings.color_depth = '16'; sc.render.use_persistent_data = False
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam; d = 4.6; cam.location = (0, -d, 1.5); cam.rotation_euler = (math.pi / 2, 0, 0); cam.data.angle = 2 * math.atan(1.5 / d)
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.55, .65, .8, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 0.12
    if QUOI in ('tout', 'vitrines'): atlas(sc, 'vitrines_c', COMMERCES)
    if QUOI in ('tout', 'fenetres'): atlas(sc, 'fenetres_c', [lambda g=g: logement(20 + g) for g in range(8)] + [lambda g=g: bureaux(40 + g) for g in range(4)] + [lambda k=k: divers(k) for k in range(4)])
main()
