# ============================================================================
#  Aménagement des toits de la ville (toitures.js) : jardins, terrasses, panneaux solaires, serres, potagers, machines.
#  blender -b --factory-startup -P blender/ville_toits.py -- . [apercu]   (VILLE_Q : 0,25 essai, 1 final)
#  → modeles/ville/toits/ : toits.glb, toits.json et les sols lames, membrane, dalles, terre (couleur _c, relief _n)
#  Repère de chaque pièce : pied au centre, z = 0 sur la dalle, longueur selon X. Les matériaux sont ceux du kit
#  (ville_commun.py), et toit_*, terrasse_feuillage, terrasse_pierre, créés par la page. Transat, parasol et pergola viennent
#  de ville_terrasses.py.
# ============================================================================
import bpy, math, os, sys, json, time, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ville_commun as VC
from ville_commun import Maillage, V3, log
import ville_terrasses as VT
from ville_terrasses import ALU, ALUS, ALL, VCL, FEU, PIE, PLA, BAC
BOIS, BCL, GOM = 'toit_bois', 'toit_beton', 'toit_gomme'      # créés par la page (toitures.js) : neufs, sans les salissures du kit
INOX, SOM = 'ville_inox', 'ville_metal_sombre'

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ROOT = argv[0] if argv else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUTDIR = os.path.abspath(os.path.join(ROOT, 'modeles', 'ville', 'toits'))
VT.PIECES.clear(); TAILLES = {}
def piece(nom, L, W, H): TAILLES[nom] = [L, W, H]; return VT.piece(Maillage(nom))

def feuilles(m, cx, cy, cz, rx, ry, rz, n, t, r, bas=-0.35):
    """Masse de feuillage : cartes de l'atlas 2 × 2, tangentes à un ellipsoïde et penchées au hasard."""
    for i in range(n):
        z = bas + (1 - bas) * (i + 0.5) / n; a = i * 2.39996 + r.uniform(-0.3, 0.3); q = math.sqrt(max(0, 1 - z * z)); k = r.uniform(0.72, 1.0)
        c = V3((cx + rx * q * math.cos(a) * k, cy + ry * q * math.sin(a) * k, cz + rz * z * k))
        nr = V3((q * math.cos(a) / rx, q * math.sin(a) / ry, z / rz + 0.25)).normalized()
        nr = (nr + V3((r.uniform(-.5, .5), r.uniform(-.5, .5), r.uniform(-.3, .5)))).normalized()
        u = nr.cross(V3((0, 0, 1))); u = u.normalized() if u.length > 1e-3 else V3((1, 0, 0)); v = nr.cross(u); b = r.uniform(0, 6.28)
        u, v = u * math.cos(b) + v * math.sin(b), v * math.cos(b) - u * math.sin(b); s = t * r.uniform(0.75, 1.25) / 2
        k4 = r.randrange(4); u0, v0 = (k4 % 2) * .5, (k4 // 2) * .5
        m.quad(c - u * s - v * s, c + u * s - v * s, c + u * s + v * s, c - u * s + v * s, FEU, [(u0, v0), (u0 + .5, v0), (u0 + .5, v0 + .5), (u0, v0 + .5)])

def solaire():
    m = piece('t_solaire', 3.5, 2.1, 1.3); a = math.radians(24); c, s = math.cos(a), math.sin(a)
    P = lambda x, t, d=0.0: V3((x, -0.95 + t * c - d * s, 0.38 + t * s + d * c))     # t le long de la pente
    for i in range(3):
        for j in range(2):
            x0, t0 = -1.7 + i * 1.14, j * 1.04
            for (xa, xb, ta, tb, d, mm) in ((x0, x0 + 1.12, t0, t0 + 1.02, 0.03, ALU), (x0 + .03, x0 + 1.09, t0 + .03, t0 + .99, 0.034, ALL)):
                m.quad(P(xa, ta, d), P(xb, ta, d), P(xb, tb, d), P(xa, tb, d), mm)
            for k in (1, 2): m.quad(P(x0 + .03, t0 + k * .34 - .005, .037), P(x0 + 1.09, t0 + k * .34 - .005, .037), P(x0 + 1.09, t0 + k * .34 + .005, .037), P(x0 + .03, t0 + k * .34 + .005, .037), ALU)
            m.quad(P(x0 + .555, t0 + .03, .037), P(x0 + .565, t0 + .03, .037), P(x0 + .565, t0 + .99, .037), P(x0 + .555, t0 + .99, .037), ALU)
    m.quad(P(1.71, 0), P(-1.7, 0), P(-1.7, 2.06), P(1.71, 2.06), SOM)
    m.quad(P(-1.7, 0), P(1.71, 0), P(1.71, 0, .03), P(-1.7, 0, .03), ALU)
    for x in (-1.4, 1.4):
        m.box(x - .12, -1.0, 0, x + .12, -.7, .14, BCL, skip=('bas',)); m.box(x - .12, .7, 0, x + .12, 1.0, .14, BCL, skip=('bas',))
        m.tube([(x, -.85, .1), P(x, .15)], .025, ALU, 4); m.tube([(x, .85, .1), P(x, 1.95)], .025, ALU, 4); m.tube([(x, .85, .15), P(x, .7)], .018, ALU, 4)

def cta():
    """Centrale de traitement d'air : caissons à panneaux, grilles, deux hélices, gaine de reprise."""
    m = piece('t_cta', 4.4, 1.9, 2.1)
    for x in (-1.6, 0, 1.6): m.box(x - .1, -.8, 0, x + .1, .8, .22, SOM, skip=('bas',))
    m.box(-2.1, -.85, .22, 1.3, .85, 1.95, 'ville_tole_alu', skip=('bas',)); m.box(-2.14, -.89, 1.93, 1.34, .89, 2.0, ALU)
    for i, x in enumerate((-1.95, -.88, .19)):
        for y, sg in ((-.86, -1), (.86, 1)):
            x1 = x + .98
            q = [(x, y, .4), (x1, y, .4), (x1, y, 1.78), (x, y, 1.78)]; m.quad(*(q if sg < 0 else q[::-1]), ALU)
            if i != 1:
                for k in range(9):
                    z = .5 + k * .135; q = [(x + .08, y + sg * .02, z), (x1 - .08, y + sg * .02, z), (x1 - .08, y + sg * .06, z + .09), (x + .08, y + sg * .06, z + .09)]; m.quad(*(q if sg < 0 else q[::-1]), ALUS)
            else: m.box(x1 - .16, y - .03, .95, x1 - .1, y + .03, 1.2, SOM)
    for x in (-1.3, .5):
        m.cyl((x, 0, 2.0), .52, .16, ALUS, n=20, caps=False); m.cyl((x, 0, 2.03), .5, .02, SOM, n=20)
        for k in range(5): a = k * 1.2566; m.quad((x, 0, 2.09), (x + .46 * math.cos(a), .46 * math.sin(a), 2.07), (x + .46 * math.cos(a + .6), .46 * math.sin(a + .6), 2.11), (x, 0, 2.1), ALU)
        for k in range(3): m.cyl((x, 0, 2.15), .14 + k * .17, .012, ALUS, n=16, caps=False)
    m.box(1.3, -.45, .7, 1.75, .45, 1.55, ALU, skip=('-x',)); m.tube([(1.75, 0, 1.12), (2.05, 0, 1.12), (2.05, 0, .0)], .3, INOX, 12)

def gaine():
    m = piece('t_gaine', 4.0, 1.5, 1.4)
    for x in (-1.9, -.65, .6): m.box(x, -.62, .35, x + 1.22, .12, .95, 'ville_tole_alu'); m.box(x - .03, -.66, .31, x + .03, .16, .99, ALU)
    for x in (-1.5, 1.4): m.box(x - .04, -.6, 0, x + .04, -.52, .35, SOM); m.box(x - .04, .02, 0, x + .04, .1, .35, SOM)
    m.tube([(-1.9, .5, .3), (1.9, .5, .3)], .09, INOX, 8); m.tube([(-1.9, .7, .22), (1.2, .7, .22), (1.2, .7, .0)], .05, PLA, 8)
    m.cyl((1.5, -.25, .95), .26, .38, INOX, n=14); m.cyl((1.5, -.25, 1.33), .36, .05, ALU, n=14)

def lanterneau():
    m = piece('t_lanterneau', 2.4, 2.4, 1.1); m.box(-1.15, -1.15, 0, 1.15, 1.15, .42, BCL, skip=('bas',)); P = [(-1.05, -1.05, .42), (1.05, -1.05, .42), (1.05, 1.05, .42), (-1.05, 1.05, .42)]; S = V3((0, 0, 1.05))
    for i in range(4):
        a, b = V3(P[i]), V3(P[(i + 1) % 4]); m.face([a, b, S], ALL); m.tube([a, S], .03, ALU, 4); m.tube([a, b], .03, ALU, 4); c = (a + b) / 2; m.tube([c, S], .018, ALU, 4)

def serre():
    """Serre maraîchère : ossature d'aluminium, vitres claires, deux planches cultivées."""
    m = piece('t_serre', 5.2, 3.2, 3.0); r = random.Random(5); L, W, he, hf = 2.5, 1.5, 2.0, 2.9
    m.box(-L, -W, 0, L, W, .3, BCL, skip=('bas', 'haut')); m.quad((-L, -W, .02), (L, -W, .02), (L, W, .02), (-L, W, .02), BCL)
    for i in range(6):
        x = -L + i * 1.0
        for sg in (-1, 1): m.tube([(x, sg * W, .3), (x, sg * W, he), (x, 0, hf)], .028, ALU, 4)
    for sg in (-1, 1):
        for z in (.3, 1.2, he): m.tube([(-L, sg * W, z), (L, sg * W, z)], .022, ALU, 4)
        m.quad(*((V3((-L, sg * W, .3)), V3((L, sg * W, .3)), V3((L, sg * W, he)), V3((-L, sg * W, he)))[::(1 if sg < 0 else -1)]), VCL)
        q = (V3((-L, sg * W, he)), V3((L, sg * W, he)), V3((L, 0, hf)), V3((-L, 0, hf))); m.quad(*q[::(1 if sg < 0 else -1)], VCL)
        for x in (sg * L,): m.face([(x, -W, .3), (x, W, .3), (x, W, he), (x, 0, hf), (x, -W, he)][::(1 if sg > 0 else -1)], VCL); m.tube([(x, -.5, .3), (x, -.5, he), (x, .5, he), (x, .5, .3)], .025, ALU, 4)
        m.box(-2.2, sg * .95 - .42, .02, 2.2, sg * .95 + .42, .62, BOIS, skip=('bas', 'haut')); m.quad((-2.18, sg * .95 - .4, .56), (2.18, sg * .95 - .4, .56), (2.18, sg * .95 + .4, .56), (-2.18, sg * .95 + .4, .56), PIE)
        for k in range(6): feuilles(m, -1.9 + k * .76, sg * .95, .7, .32, .3, .5 if k % 2 else .85, 7, .5, r)
    m.tube([(-L, 0, hf), (L, 0, hf)], .03, ALU, 4)

def potager():
    m = piece('t_potager', 2.8, 1.2, 1.0); r = random.Random(9); m.box(-1.3, -.5, 0, 1.3, .5, .42, BOIS, skip=('bas', 'haut')); m.quad((-1.26, -.46, .37), (1.26, -.46, .37), (1.26, .46, .37), (-1.26, .46, .37), PIE)
    for x in (-1.3, 1.3):
        for y in (-.5, .5): m.box(x - .04, y - .04, 0, x + .04, y + .04, .5, BOIS, skip=('bas',))
    for k in range(5):
        for y in (-.24, .24): feuilles(m, -1.05 + k * .52, y, .46, .2, .18, .2 if k < 3 else .42, 5, .36, r)
    for k in (3, 4):
        for y in (-.24, .24): m.tube([(-1.05 + k * .52, y, .37), (-1.05 + k * .52, y, 1.25)], .012, BOIS, 4)

def haie():
    m = piece('t_haie', 2.4, .75, 1.5); r = random.Random(12); m.box(-1.2, -.34, 0, 1.2, .34, .55, BCL, skip=('bas',)); m.quad((-1.14, -.28, .553), (1.14, -.28, .553), (1.14, .28, .553), (-1.14, .28, .553), PIE)
    for k in range(5): feuilles(m, -.95 + k * .475, 0, .85, .36, .32, r.uniform(.4, .62), 13, .5, r)

def arbre(nom, h, rc, graine):
    m = piece(nom, 2.0, 2.0, h + rc); r = random.Random(graine); m.cyl((0, 0, 0), .8, .6, BCL, n=20, r2=.88); m.cyl((0, 0, .58), .76, .025, PIE, n=18)
    m.tube([(0, 0, .55), (.06, .02, h * .55), (.0, .05, h * .9)], .055, BOIS, 7)
    for k in range(5): a = k * 1.2566 + .3; m.tube([(.04, .03, h * (.5 + .06 * k)), (rc * .55 * math.cos(a), rc * .55 * math.sin(a), h * .86 + .05 * k)], .022, BOIS, 5)
    feuilles(m, 0, 0, h, rc, rc, rc * .8, 58, .82, r, bas=-.6); feuilles(m, 0, 0, h, rc * .6, rc * .6, rc * .5, 16, .8, r, bas=-.8); feuilles(m, 0, 0, .66, .6, .6, .22, 12, .4, r, bas=0)

def sechoir():
    m = piece('t_sechoir', 3.4, 1.8, 2.0); r = random.Random(3)
    for x in (-1.55, 1.55):
        m.tube([(x, 0, 0), (x, 0, 1.95)], .03, SOM, 6); m.tube([(x, -.75, 1.9), (x, .75, 1.9)], .02, SOM, 5); m.box(x - .2, -.2, 0, x + .2, .2, .12, BCL, skip=('bas',))
    for y in (-.7, 0, .7):
        m.tube([(-1.55, y, 1.9), (0, y, 1.84), (1.55, y, 1.9)], .006, SOM, 3); x = -1.4 + r.uniform(0, .3)
        while x < 1.1:
            w, h = r.uniform(.35, .85), r.uniform(.45, 1.15); dy = r.uniform(-.07, .07)
            q = [(x, y + dy, 1.86 - h), (x + w, y - dy, 1.86 - h), (x + w, y, 1.86), (x, y, 1.86)]; m.quad(*q, BAC); m.quad(*q[::-1], BAC); x += w + r.uniform(.06, .4)

def tablee():
    m = piece('t_table', 2.6, 2.0, .9); m.box(-.85, -.42, .7, .85, .42, .75, BOIS)
    for x in (-.7, .7):
        for y in (-.32, .32): m.box(x - .025, y - .025, 0, x + .025, y + .025, .7, ALUS, skip=('bas', 'haut'))
    for x in (-.45, .45):
        for sg in (-1, 1):
            y = sg * .78; m.box(x - .21, y - .2, .42, x + .21, y + .2, .46, ALUS); q = [(x - .2, y + sg * .2, .5), (x + .2, y + sg * .2, .5), (x + .2, y + sg * .26, .86), (x - .2, y + sg * .26, .86)]; m.quad(*q, ALUS); m.quad(*q[::-1], ALUS)
            for a in (-.18, .18):
                for b in (-.17, .17): m.tube([(x + a, y + b, 0), (x + a, y + b, .42)], .012, ALUS, 4)

def citerne():
    m = piece('t_citerne', 2.8, 2.8, 4.4)
    for k in range(6):
        a = k * math.pi / 3; x, y = 1.05 * math.cos(a), 1.05 * math.sin(a); x2, y2 = 1.05 * math.cos(a + math.pi / 3), 1.05 * math.sin(a + math.pi / 3)
        m.tube([(x, y, 0), (x, y, 1.5)], .05, SOM, 5); m.tube([(x, y, .15), (x2, y2, 1.4)], .018, SOM, 4); m.tube([(x, y, 1.45), (x2, y2, 1.45)], .04, SOM, 5)
    m.cyl((0, 0, 1.5), 1.2, .1, SOM, n=24); m.cyl((0, 0, 1.6), 1.15, 2.2, BOIS, n=28)
    for z in (1.8, 2.3, 2.85, 3.5): m.cyl((0, 0, z), 1.165, .05, SOM, n=28, caps=False)
    m.cyl((0, 0, 3.8), 1.28, .6, ALUS, n=24, r2=.08); m.tube([(0, 0, 1.5), (0, 0, 0)], .09, INOX, 8)
    for x in (-.18, .18): m.tube([(x + 0, -1.26, 0), (x, -1.26, 3.8)], .018, ALU, 4)
    for k in range(13): m.tube([(-.18, -1.26, .25 + k * .28), (.18, -1.26, .25 + k * .28)], .011, ALU, 3)

def cuves():
    m = piece('t_cuves', 3.6, 1.5, 1.9); m.box(-1.75, -.7, 0, 1.75, .7, .15, BCL, skip=('bas',))
    for x in (-1.12, 0, 1.12):
        m.cyl((x, 0, .15), .52, 1.3, INOX, n=22); m.cyl((x, 0, 1.45), .52, .2, INOX, n=22, r2=.16); m.cyl((x, 0, 1.65), .16, .06, SOM, n=12)
        for z in (.5, .85, 1.2): m.cyl((x, 0, z), .532, .035, INOX, n=22, caps=False)
        m.tube([(x, -.5, .3), (x, -.64, .3), (x, -.64, .2)], .03, PLA, 6)
    m.tube([(-1.5, -.64, .22), (1.7, -.64, .22), (1.7, -.64, 0)], .03, PLA, 6)

def piste():
    """Plateforme des drones de livraison : disque surélevé, cercle et croix peints, balises."""
    m = piece('t_piste', 6.4, 6.4, .7); m.cyl((0, 0, 0), 3.0, .16, SOM, n=40); m.cyl((0, 0, .16), 2.96, .012, GOM, n=40)
    n = 40
    for r0, r1 in ((2.5, 2.68), (1.0, 1.12)):
        for k in range(n):
            a, b = 2 * math.pi * k / n, 2 * math.pi * (k + 1) / n; f = lambda q, t: (q * math.cos(t), q * math.sin(t), .178); m.quad(f(r0, a), f(r1, a), f(r1, b), f(r0, b), PLA)
    for a in range(4):
        c, s = math.cos(a * math.pi / 2), math.sin(a * math.pi / 2); R = lambda x, y: (x * c - y * s, x * s + y * c, .178); m.quad(R(1.3, -.09), R(2.35, -.09), R(2.35, .09), R(1.3, .09), PLA)
    for k in range(8): a = k * math.pi / 4 + .2; x, y = 2.85 * math.cos(a), 2.85 * math.sin(a); m.cyl((x, y, .17), .05, .07, 'ville_neon_cyan', n=8)
    m.box(-.55, 2.95, 0, .55, 3.2, .62, ALU, skip=('bas',)); m.box(-.4, 2.93, .42, .4, 2.945, .54, 'ville_neon_cyan')

def textures(n=1024):
    """Sols des toits, raccordables : lames (2,4 m), membrane (4 m), dalles (3 m), terre cuite (2,4 m) ; couleur et relief."""
    import numpy as np
    g = np.random.default_rng(77); f = np.fft.fftfreq(n) * n; K = np.hypot(*np.meshgrid(f, f)); yy, xx = np.mgrid[0:n, 0:n] / n
    def bruit(lo, hi, graine):   # bruit périodique dans une bande de fréquences, ramené à [0, 1]
        b = np.fft.ifft2(np.fft.fft2(np.random.default_rng(graine).normal(size=(n, n))) * np.exp(-(K / hi) ** 2) * (1 - np.exp(-(K / lo) ** 2))).real; b = (b - b.mean()) / b.std(); return np.clip(.5 + b / 5, 0, 1)
    def fil(gr):                  # veines : bruit étiré le long de x
        KX, KY = np.meshgrid(f, f); b = np.fft.ifft2(np.fft.fft2(np.random.default_rng(gr).normal(size=(n, n))) * np.exp(-(KX / 9) ** 2 - (KY / 170) ** 2)).real; b = (b - b.mean()) / b.std(); return np.clip(.5 + b / 5, 0, 1)
    def ecrire(nom, coul, h, force):
        gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * force; gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * force; l = np.sqrt(gx * gx + gy * gy + 1)
        for suf, a, esp in (('_c', np.clip(coul, 0, 1), 'sRGB'), ('_n', np.dstack([-gx / l, -gy / l, 1 / l]) * .5 + .5, 'Non-Color')):
            im = bpy.data.images.new(nom + suf, n, n); im.colorspace_settings.name = esp; px = np.ones((n, n, 4), np.float32); px[..., :3] = a; im.pixels.foreach_set(px.ravel()); im.filepath_raw = os.path.join(OUTDIR, nom + suf + '.webp'); im.file_format = 'WEBP'; im.save(quality=88)
    gris = lambda v, c: np.dstack([v * k for k in c]); joint = lambda u, m, e: np.clip(np.minimum((u * m) % 1, 1 - (u * m) % 1) / e, 0, 1)
    # lames : 17 par carreau, aboutées en quinconce
    m = 17; i = np.floor(yy * m).astype(int); dec = g.uniform(0, 1, m)[i]; k = np.floor((xx + dec) * 1).astype(int) % 2; ton = g.uniform(.80, 1.14, (m, 2))[i, k]; j = joint(yy, m, .07) * np.clip(np.minimum((xx + dec) % 1, 1 - (xx + dec) % 1) / .0015, 0, 1)
    v = fil(1); s = bruit(1, 7, 2); lu = ton * (.80 + .40 * v) * (.88 + .24 * s) * (.28 + .72 * j ** .6); ecrire('lames', gris(lu, (.60, .455, .325)) + gris((s - .5) * .10, (.7, 1, 1.25)), j * .9 + v * .10, 5)
    # membrane : lés de 1 m soudés, coulures et flaques sèches
    b = bruit(1, 5, 3); c = bruit(14, 90, 4); j = joint(yy, 4, .012); u = np.clip((b - .52) * 5, 0, 1) - np.clip((b - .60) * 6, 0, 1); lu = .80 * (.93 + .10 * c) * (.86 + .14 * j) * (1 - .10 * u) * (.94 + .12 * b); ecrire('membrane', gris(lu, (1, .995, .97)), j * .5 + c * .06, 4)
    # dalles de 50 cm sur plots
    m = 6; i, k = np.floor(yy * m).astype(int), np.floor(xx * m).astype(int); ton = g.uniform(.90, 1.08, (m, m))[i, k]; j = np.minimum(joint(yy, m, .022), joint(xx, m, .022)); c = bruit(40, 260, 5); b = bruit(1, 8, 6); lu = .60 * ton * (.86 + .28 * c) * (.90 + .20 * b) * (.35 + .65 * j); ecrire('dalles', gris(lu, (1, .975, .93)), j * .9 + c * .12, 5)
    # carreaux de terre cuite de 20 cm
    m = 12; i, k = np.floor(yy * m).astype(int), np.floor(xx * m).astype(int); ton = g.uniform(.80, 1.14, (m, m))[i, k]; ro = g.uniform(-.05, .05, (m, m))[i, k]; j = np.minimum(joint(yy, m, .05), joint(xx, m, .05)); c = bruit(30, 200, 7); b = bruit(1, 7, 8); lu = ton * (.88 + .24 * c) * (.86 + .28 * b)
    q = np.dstack([.62 * lu, (.345 + ro * .5) * lu, (.245 + ro) * lu]); J = j[..., None]; ecrire('terre', q * J + .46 * (1 - J) * (.8 + .4 * c[..., None]), j * .8 + c * .1, 5)

def apercu(objs):
    """Contrôle hors du dépôt : %TEMP%/toits.png (couleurs plates par matériau)."""
    import tempfile
    CO = {FEU: (.10, .22, .05), PIE: (.12, .08, .05), BOIS: (.35, .2, .1), BCL: (.6, .58, .54), ALU: (.6, .62, .64), ALUS: (.15, .16, .17), ALL: (.02, .03, .06), VCL: (.6, .75, .8), INOX: (.7, .7, .7), SOM: (.12, .13, .14), PLA: (.7, .68, .62), BAC: (.7, .3, .2)}
    sc = bpy.context.scene
    for m in bpy.data.materials:
        m.use_nodes = True; P = m.node_tree.nodes.get('Principled BSDF')
        if P: P.inputs['Base Color'].default_value = (*CO.get(m.name.split('.')[0], (.4, .4, .42)), 1); P.inputs['Alpha'].default_value = .25 if m.name.startswith(VCL) else 1
    x = 0
    for o in objs: L, W, _ = TAILLES.get(o.name, (3, 3, 3)); o.location = (x + L / 2, 0, 0); x += L + .8
    for i, o in enumerate(objs):
        if o.location.x > x / 2: o.location.x -= x / 2; o.location.y = 6
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.6, .66, .74, 1)
    su = bpy.data.objects.new('s', bpy.data.lights.new('s', 'SUN')); su.data.energy = 3; su.rotation_euler = (.7, .3, .6); sc.collection.objects.link(su)
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); sc.collection.objects.link(cam); sc.camera = cam; cam.data.type = 'ORTHO'; cam.data.ortho_scale = x / 2 + 3
    c = V3((x / 4, 3, 1)); cam.location = c + V3((6, -40, 26)); cam.rotation_euler = (c - cam.location).to_track_quat('-Z', 'Y').to_euler(); cam.data.clip_end = 300
    for e in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE'):
        try: sc.render.engine = e; break
        except Exception: pass
    sc.view_settings.view_transform = 'Standard'; sc.render.resolution_x, sc.render.resolution_y = 2000, 760; sc.render.filepath = os.path.join(tempfile.gettempdir(), 'toits.png'); bpy.ops.render.render(write_still=True)

if __name__ == '__main__':
    t0 = time.time(); bpy.ops.wm.read_factory_settings(use_empty=True)
    solaire(); cta(); gaine(); lanterneau(); serre(); potager(); haie(); arbre('t_arbre', 2.7, 1.25, 4); arbre('t_arbuste', 1.5, .8, 8); sechoir(); tablee(); citerne(); cuves(); piste()
    VT.p_transat(); VT.p_parasol(); VT.p_pergola(); TAILLES.update(p_transat=[2.0, .7, .9], p_parasol=[2.6, 2.6, 2.6], p_pergola=[3.4, 3.0, 3.4])
    objs = []; tris = {}
    for m, _ in VT.PIECES: m.M = [BOIS if x == 'ville_bois' else x for x in m.M] if hasattr(m, 'M') else m; o = m.build(); objs.append(o); tris[o.name] = m.tris()
    for i, o in enumerate(objs): o.location = ((i % 6) * 30, (i // 6) * 30, 0)
    VC.cuire_sommets(objs, portee=2.0, recoin=0.5)
    for o in objs: o.location = (0, 0, 0)
    os.makedirs(OUTDIR, exist_ok=True); textures(); VC.exporter(objs, os.path.join(OUTDIR, 'toits.glb'))
    json.dump({'tailles': TAILLES, 'triangles': tris, 'qualite': VC.Q}, open(os.path.join(OUTDIR, 'toits.json'), 'w', encoding='utf-8'), indent=1)
    log('toits :', tris, f'{time.time() - t0:.0f} s')
    if 'apercu' in argv: apercu(objs)
