# ============================================================================
#  Intérieur du moyeu (hub.js) : jardins, logements, panneaux, galeries, portes des rayons, nervures, coupole et cône d'accostage.
#  blender -b --factory-startup -P blender/station_moyeu.py -- . [apercu]     (VILLE_Q : 0,25 essai, 1 final)
#  → modeles/station/moyeu.glb, moyeu.json
#  Repère d'un module mural : x le long de la paroi, z = axe de la station, −y vers l'intérieur, y = 0 sur la paroi (rayon RP).
#  Un tour = 60 modules de 6° (W de large). Repère des pièces entières (mh_arche, mh_coupole, mh_cone) : origine sur l'axe,
#  y = rayon, z = hauteur vraie.
#  Matières : mh_blanc, mh_clair, mh_gris, mh_sombre, mh_orange, mh_bois, mh_vitre (atlas des intérieurs de la ville), mh_feuille
#  (tex/leaf_broad.png), mh_l_chaud, mh_l_froid, mh_l_rose. La page les ramène à six matériaux (hub.js).
# ============================================================================
import bpy, math, os, sys, json, time, random, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ville_commun as VC
from ville_commun import Maillage, V3, log
from mathutils import Matrix

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ROOT = argv[0] if argv else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUTDIR = os.path.abspath(os.path.join(ROOT, 'modeles', 'station'))
RP = 80.9; W = 2 * RP * math.tan(math.radians(3)); w = W / 2; HJ = 7.0; HM = 8.0
BL, CL, GR, SO, OR, BO, VI, FE, LC, LF, LR = ('mh_' + n for n in ('blanc', 'clair', 'gris', 'sombre', 'orange', 'bois', 'vitre', 'feuille', 'l_chaud', 'l_froid', 'l_rose'))
PIECES = []
def piece(n): m = Maillage(n); PIECES.append(m); return m
def boite(m, x0, x1, d0, d1, z0, z1, c, **k): m.box(x0, -d1, z0, x1, -d0, z1, c, **k)   # d : profondeur vers l'intérieur
def caisson(m, x0, x1, d0, d1, z0, z1, c, ch=.12, dos=False):
    """Caisson mural de d0 à d1, arêtes avant chanfreinées."""
    A = [(x0, z0), (x1, z0), (x1, z1), (x0, z1)]; B = [(x0 + ch, z0 + ch), (x1 - ch, z0 + ch), (x1 - ch, z1 - ch), (x0 + ch, z1 - ch)]; P = lambda q, d: V3((q[0], -d, q[1]))
    for i in range(4): j = (i + 1) % 4; m.quad(P(A[i], d0), P(A[j], d0), P(A[j], d1 - ch), P(A[i], d1 - ch), c); m.quad(P(A[i], d1 - ch), P(A[j], d1 - ch), P(B[j], d1), P(B[i], d1), c)
    m.quad(*[P(q, d1) for q in B], c)
def fenetre(m, x0, x1, z0, z1, d, k, cadre=SO, nx=2, creux=.18):
    """Vitre éclairée (case k de l'atlas, 0 à 15) en retrait de `creux` dans un cadre saillant."""
    u, v = (k % 4) * .25, .75 - (k // 4) * .25; e = .008; a = (x1 - x0) / (z1 - z0); du, dv = (.25, .25 / a) if a > 1 else (.25 * a, .25); u += (.25 - du) / 2; v += (.25 - dv) * .35
    m.quad((x0, -d + creux, z0), (x1, -d + creux, z0), (x1, -d + creux, z1), (x0, -d + creux, z1), VI, [(u + e, v + e), (u + du - e, v + e), (u + du - e, v + dv - e), (u + e, v + dv - e)])
    t = .11
    for a0, a1, b0, b1 in ((x0 - t, x0 + .03, z0 - t, z1 + t), (x1 - .03, x1 + t, z0 - t, z1 + t), (x0, x1, z0 - t, z0 + .03), (x0, x1, z1 - .03, z1 + t)): boite(m, a0, a1, d - creux - .02, d + .07, b0, b1, cadre)
    for i in range(1, nx): x = x0 + (x1 - x0) * i / nx; boite(m, x - .035, x + .035, d - creux, d - creux + .1, z0, z1, cadre)
def feuilles(m, R, x0, x1, z, d, n, L, retombe, larg=1.5):
    """Cartes de feuillage (atlas 2 × 2), chacune tournée et inclinée au hasard."""
    for i in range(n):
        x = x0 + (x1 - x0) * (i + R.uniform(.2, .8)) / n; l = L * R.uniform(.6, 1.1); b = larg * R.uniform(.7, 1.15) / 2; q = R.randrange(4); u, v = (q % 2) * .5, (q // 2) * .5
        a = R.uniform(-.75, .75); dx, dy = math.cos(a) * b, math.sin(a) * b; y = -d + R.uniform(-.3, .3); inc = R.uniform(.05, .45) * l; e = R.uniform(-.25, .25) * l
        if retombe: P = [(x - dx + e, y - dy - inc * .5, z - l), (x + dx + e, y + dy - inc * .5, z - l), (x + dx, y + dy, z), (x - dx, y - dy, z)]; U = [(u, v + .5), (u + .5, v + .5), (u + .5, v), (u, v)]
        else: P = [(x - dx, y - dy, z), (x + dx, y + dy, z), (x + dx + e, y + dy - inc, z + l), (x - dx + e, y - dy - inc, z + l)]; U = [(u, v), (u + .5, v), (u + .5, v + .5), (u, v + .5)]
        m.quad(*P, FE, U)

# ---------------------------------------------------------------- modules muraux, posés tous les 6°
def jardin(nom, g):
    """Deux bacs superposés sur 7 m : terre, feuillage dressé et retombant, rampe horticole sous le bac du dessus."""
    m = piece(nom); R = random.Random(g); boite(m, -w, w, 0, .18, 0, HJ, SO, skip=('+y',))
    for x in (-w * .5, 0, w * .5): boite(m, x - .05, x + .05, .18, .34, 0, HJ, GR, skip=('+y', 'haut', 'bas'))
    for z in (.35, 3.85):
        s = R.uniform(-.25, .25); d1 = 1.75 + s; wi = w - .25
        A = [(.18, z), (d1 - .35, z), (d1, z + .3), (d1, z + .95), (d1 - .16, z + .95), (d1 - .16, z + .72), (.18, z + .72)]; n = len(A)
        for i in range(n - 1): (a, b), (c, e) = A[i], A[i + 1]; m.quad((-wi, -a, b), (wi, -a, b), (wi, -c, e), (-wi, -c, e), SO if i == 5 else BL)
        for x, sg in ((-wi, -1), (wi, 1)): f = [V3((x, -a, b)) for a, b in ((.18, z), (d1 - .35, z), (d1, z + .3), (d1, z + .95), (.18, z + .95))]; m.face(f[::-1] if sg > 0 else f, GR)
        boite(m, -wi, wi, d1 - .5, d1 - .38, z - .06, z, LR, skip=('haut',)); boite(m, -wi, wi, d1 + .005, d1 + .03, z + .86, z + .92, GR, skip=('+y',))
        feuilles(m, R, -wi, wi, z + .7, .45, 8, 2.9, False, 2.6); feuilles(m, R, -wi, wi, z + .7, .85, 10, 2.2, False, 2.2); feuilles(m, R, -wi, wi, z + .72, 1.35, 12, 1.4, False, 1.7); feuilles(m, R, -wi, wi, z + 1.0, d1 + .12, 11, 1.8, True, 1.7)
        if R.random() < .6: x = R.uniform(-wi + 1, wi - 1); m.tube([(x, -.3, z + .7), (x, -.3, z + 3.3)], .035, GR, 5); feuilles(m, R, x - .5, x + .5, z + 1.6, .45, 4, 1.9, False, 1.4)
def logement(nom, g, genre):
    """Deux étages de 3,5 m, en saillie : a baies vitrées, b loggias plantées, c oriels en capsule."""
    m = piece(nom); R = random.Random(g); X = w - .32; D = 3.3 if genre != 'b' else 3.0
    boite(m, -w, w, 0, .12, 0, HJ, SO, skip=('+y',))
    for et in range(2):
        z = et * 3.5; k = [R.randrange(8) for _ in range(3)]
        if genre == 'a':
            caisson(m, -X, X, 0, D, z + .12, z + 3.38, BL, .3); fenetre(m, -X + .55, .75, z + .75, z + 2.85, D, k[0], nx=3, creux=-.03); fenetre(m, 1.35, X - .55, z + .75, z + 2.85, D, k[1], nx=2, creux=-.03)
            boite(m, -X + .4, X - .4, D, D + .3, z + 2.98, z + 3.06, OR if et else GR); boite(m, -X + .4, X - .4, D + .1, D + .2, z + 2.95, z + 2.98, LC, skip=('haut',))
        elif genre == 'b':
            for z0, z1 in ((z, z + .3), (z + 3.25, z + 3.5)): boite(m, -X, X, 0, D, z0, z1, BL)
            for x0, x1 in ((-X, -X + .22), (-.11, .11), (X - .22, X)): boite(m, x0, x1, 0, D, z + .3, z + 3.25, BL)
            for i, (x0, x1) in enumerate(((-X + .22, -.11), (.11, X - .22))):
                boite(m, x0, x1, .12, 1.2, z + .3, z + 3.25, BO, skip=('haut', 'bas')); fenetre(m, x0 + .35, x1 - .35, z + .42, z + 2.85, 1.2, k[i], nx=2, creux=-.03)
                boite(m, x0, x1, 1.2, D, z + .3, z + .34, BO, skip=('bas',)); m.tube([(x0, -D + .12, z + 1.4), (x1, -D + .12, z + 1.4)], .045, BO, 6)
                for q in range(1, 9): x = x0 + (x1 - x0) * q / 9; boite(m, x - .012, x + .012, D - .14, D - .1, z + .3, z + 1.4, SO, skip=('haut', 'bas'))
                boite(m, x0 + .3, x1 - .3, D - .75, D - .3, z + .34, z + .85, GR); feuilles(m, R, x0 + .3, x1 - .3, z + .8, D - .5, 4, 1.0, False, 1.0); boite(m, x0 + .6, x1 - .6, 1.7, 1.8, z + 3.2, z + 3.25, LC, skip=('haut',))
        else:
            caisson(m, -X, X, 0, 1.3, z + .1, z + 3.4, GR, .2)
            for i, cx in enumerate((-X / 2, X / 2)):
                L, n, zc, h = 1.55, 8, z + 1.75, 1.3; S = [(cx - L + .5 * (1 - math.cos(t)), 1.3 + 2.0 * math.sin(t)) for t in [math.pi / 2 * q / 3 for q in range(4)]]; S = S + [(2 * cx - x, d) for x, d in S[::-1]]
                for (x0, d0), (x1, d1) in zip(S[:-1], S[1:]):
                    for za, zb, mm in ((zc - h, zc - h + .5, BL), (zc + h - .5, zc + h, BL)): m.quad((x0, -d0, za), (x1, -d1, za), (x1, -d1, zb), (x0, -d0, zb), mm)
                    q = k[i]; u, v = (q % 4) * .25, .75 - (q // 4) * .25; f = lambda x: u + .02 + .21 * (x - cx + L) / (2 * L); m.quad((x0, -d0, zc - h + .5), (x1, -d1, zc - h + .5), (x1, -d1, zc + h - .5), (x0, -d0, zc + h - .5), VI, [(f(x0), v + .05), (f(x1), v + .05), (f(x1), v + .2), (f(x0), v + .2)])
                    m.tube([(x1, -d1 - .02, zc - h + .5), (x1, -d1 - .02, zc + h - .5)], .045, SO, 4)
                m.face([V3((x, -d, zc + h)) for x, d in S], BL); m.face([V3((x, -d, zc - h)) for x, d in S[::-1]], BL); boite(m, cx - 1, cx + 1, 1.5, 2.6, zc - h - .05, zc - h, LC, skip=('haut',))
            boite(m, -.2, .2, 1.3, 1.65, z + .1, z + 3.4, OR if et == 0 else SO)
def mur(nom, g, genre):
    """Bande médiane, 8 m : a panneaux techniques, b salon vitré, c réserves et conduites."""
    m = piece(nom); R = random.Random(g); boite(m, -w, w, 0, .12, 0, HM, SO, skip=('+y',)); X = w - .1
    if genre == 'a':
        z = .1
        while z < HM - .5:
            h = R.choice((1.2, 1.6, 2.0, 2.4)); h = HM - .1 - z if HM - .1 - z - h < 1 else h; n = R.choice((1, 2, 2, 3)); L = 2 * X / n
            for i in range(n):
                x0, x1 = -X + i * L + .05, -X + (i + 1) * L - .05; d = R.choice((.45, .6, .9, 1.3)); c = R.choice((BL, BL, BL, CL, CL, CL, GR, SO)); caisson(m, x0, x1, .1, d, z + .05, z + h - .05, c, .08); q = R.random(); cx, cz = (x0 + x1) / 2, z + h / 2
                if q < .25: [boite(m, x0 + .3, x1 - .3, d, d + .05, zz, zz + .07, SO) for zz in [z + .3 + .16 * j for j in range(int((h - .6) / .16))]]
                elif q < .4: caisson(m, cx - .5, cx + .5, d, d + .1, cz - .5, cz + .5, GR, .05); boite(m, cx + .25, cx + .32, d + .1, d + .16, cz - .2, cz + .2, OR)
                elif q < .55: boite(m, x0 + .25, x1 - .25, d, d + .06, z + h - .35, z + h - .25, LF)
                elif q < .65: boite(m, x0 + .2, x0 + .75, d, d + .02, z + .2, z + .32, OR)
            z += h
    elif genre == 'b':
        caisson(m, -X, X, 0, 2.6, .15, 2.0, BL, .25); caisson(m, -X, X, 0, 2.6, 6.6, HM - .15, BL, .25)
        for i in range(3): x0 = -X + .15 + i * (2 * X - .3) / 3; fenetre(m, x0 + .12, x0 + (2 * X - .3) / 3 - .12, 2.1, 6.5, 2.3, (8, 9, 10, 11)[R.randrange(4)], nx=2)
        boite(m, -X + .3, X - .3, 2.6, 2.95, 1.75, 1.87, BO); boite(m, -X + .3, X - .3, 2.6, 2.7, 6.75, 6.85, LC); boite(m, -X, X, 2.6, 2.63, .5, .75, OR)
    else:
        for i in range(2):
            for j in range(3): x0 = -X + i * X + .1; z = .25 + j * 1.55; caisson(m, x0, x0 + X - .2, .1, 1.1, z, z + 1.4, R.choice((GR, BL, BL, OR)), .1); boite(m, x0 + X / 2 - .5, x0 + X / 2 + .3, 1.1, 1.18, z + .65, z + .73, SO); boite(m, x0 + .2, x0 + .34, 1.1, 1.13, z + 1.1, z + 1.24, LF)
        for i, (r, c) in enumerate(((.28, BL), (.2, OR), (.2, GR), (.34, GR))): z = 5.35 + i * .68; m.tube([(-w, -.75, z), (w, -.75, z)], r, c, 9); [boite(m, x - .07, x + .07, .1, 1.15, z - r - .05, z + r + .05, SO) for x in (-2.6, 1.6)]
        caisson(m, 2.4, 3.9, .1, 1.5, 5.1, 7.7, GR, .12); boite(m, 2.7, 3.6, 1.5, 1.53, 6.9, 7.2, LF)
def galerie():
    """Coursive annulaire : pont, rive éclairée, garde-corps et main courante."""
    m = piece('mh_galerie'); D = 4.6; k = (RP - D) / RP; P = lambda sx, d, z: V3((sx * w * (1 - d / RP), -d, z))
    prof = [(0, 0), (D, 0), (D, .28), (D - .25, .36), (0, .36)]
    for (d0, z0), (d1, z1), c in zip(prof[:-1], prof[1:], (SO, BL, GR, BO)): m.quad(P(-1, d0, z0), P(1, d0, z0), P(1, d1, z1), P(-1, d1, z1), c)
    m.quad(P(-1, D - .9, -.05), P(1, D - .9, -.05), P(1, D - .75, -.05), P(-1, D - .75, -.05), LC); m.quad(P(-1, D - .75, -.05), P(1, D - .75, -.05), P(1, D - .75, .01), P(-1, D - .75, .01), GR)
    m.quad(P(-1, D + .01, .1), P(1, D + .01, .1), P(1, D + .01, .16), P(-1, D + .01, .16), LC)
    for z, r, c in ((1.42, .06, BO), (1.05, .018, GR), (.72, .018, GR)): m.tube([P(-1, D - .14, z), P(1, D - .14, z)], r, c, 6)
    for sx in (-.75, -.25, .25, .75): p = P(sx, D - .14, 0); m.box(p.x - .035, p.y - .05, .3, p.x + .035, p.y + .05, 1.4, SO, skip=('bas',))
    for sx in (-.5, .5): m.face([P(sx, 0, 0), P(sx, D - .5, 0), P(sx, 0, -2.2)], GR); m.face([P(sx, 0, -2.2), P(sx, D - .5, 0), P(sx, 0, 0)], GR)

# ---------------------------------------------------------------- portes des rayons
def portail():
    """Trois modules de large, 31 m de haut : façade percée d'un cercle, embrasure éclairée, deux vantaux, linteau du titre."""
    m = piece('mh_portail'); X, Z, D, r = 12.3, 15.4, 4.0, 7.9; n = 48; C = [(r * math.cos(math.tau * i / n), r * math.sin(math.tau * i / n)) for i in range(n)]
    def bord(c, s, a, b): k = min(a / max(abs(c), 1e-6), b / max(abs(s), 1e-6)); return c * k, s * k
    B = [bord(x / r, z / r, 10.6, 10.6) for x, z in C]; q = lambda p, d: V3((p[0], -d, p[1])); ro = 1.13
    for i in range(n):
        j = (i + 1) % n; o = lambda p, k: (p[0] * k, p[1] * k)
        m.quad(q(C[i], D - .5), q(o(C[i], ro), D), q(o(C[j], ro), D), q(C[j], D - .5), OR if i % 12 in (5, 6) else GR)     # lèvre chanfreinée
        m.quad(q(o(C[i], ro), D), q(B[i], D - .35), q(B[j], D - .35), q(o(C[j], ro), D), BL)
        m.quad(q(C[i], .55), q(C[i], D - .5), q(C[j], D - .5), q(C[j], .55), GR if i % 4 else SO)                        # embrasure
        m.quad(q(o(C[i], .985), 1.9), q(o(C[i], .985), 2.15), q(o(C[j], .985), 2.15), q(o(C[j], .985), 1.9), LF)
    for i in range(16): a = math.tau * (i + .5) / 16; t = Maillage('t'); t.box(-.5, -.35, 0, .5, .35, .3, SO); t.box(-.18, -.5, .1, .18, .5, .42, GR); m.extend(t, Matrix.Translation((8.55 * math.cos(a), -D + .05, 8.55 * math.sin(a))) @ Matrix.Rotation(-a, 4, 'Y') @ Matrix.Rotation(math.radians(90), 4, 'X'))
    for sg in (-1, 1):   # vantaux
        H = [(x, z) for x, z in C if x * sg > -.01]; H.sort(key=lambda p: p[1]); F = [(sg * .06, H[0][1])] + H + [(sg * .06, H[-1][1])]; f = [q(p, .7) for p in F]; m.face(f if sg > 0 else f[::-1], BL)
        for z0, z1 in ((-6.2, -3.4), (-3.1, -.5), (.5, 3.1), (3.4, 6.2)): L = math.sqrt(r * r - max(abs(z0), abs(z1)) ** 2) - .5; a, b = sorted((sg * .5, sg * L)); caisson(m, a, b, .7, 1.0, z0, z1, GR if abs(z0) > 3.3 else BL, .12)
        a, b = sorted((sg * .5, sg * 6.9)); boite(m, a, b, .7, 1.05, -.32, .32, OR); a, b = sorted((sg * .05, sg * .28)); boite(m, a, b, .7, 1.1, -7.7, 7.7, SO)
    boite(m, -.05, .05, .7, .95, -7.7, 7.7, LF)
    for sg in (-1, 1):
        a, b = sorted((sg * 10.6, sg * X)); caisson(m, a, b, 0, D - .4, -Z, Z, GR, .25)
        for z in range(-13, 14, 2): c = sorted((sg * 10.95, sg * 11.95)); caisson(m, c[0], c[1], D - .4, D - .15, z + .15, z + 1.75, BL if z % 4 else SO, .06)
        c = sorted((sg * 10.72, sg * 10.84)); boite(m, c[0], c[1], D - .4, D - .3, -Z + .6, Z - .6, LF)
        caisson(m, -10.6, 10.6, 0, D - .35, *(sorted((sg * 10.6, sg * Z))), BL, .3)
    caisson(m, -8.6, 8.6, D - .35, D + .15, 10.9, 14.9, SO, .12); boite(m, -8.3, 8.3, D + .15, D + .2, 11.05, 11.13, LF)   # linteau : le titre (hub.js) se pose ici
    for x in (-7, -3.5, 0, 3.5, 7): caisson(m, x - 1.5, x + 1.5, D - .35, D - .1, -14.6, -11.3, GR, .1)
    m.tube([(math.cos(a) * 9.75, -D - .45, math.sin(a) * 9.75) for a in [math.tau * i / 48 for i in range(49)]], .08, BO, 6)
    for i in range(12): a = math.tau * (i + .5) / 12; m.tube([(math.cos(a) * 9.75, -D + .3, math.sin(a) * 9.75), (math.cos(a) * 9.75, -D - .45, math.sin(a) * 9.75)], .05, SO, 5)

# ---------------------------------------------------------------- pièces entières, origine sur l'axe
PROFIL = [(20, -102.6), (58, -86), (81, -64), (81, 62), (87.6, 81.5), (71.5, 107.5), (40, 120), (22, 126)]
def decale(P, d):
    """Profil (rayon, z) décalé de d vers l'intérieur."""
    N = []
    for (a, b), (c, e) in zip(P[:-1], P[1:]): L = math.hypot(c - a, e - b); N.append((-(e - b) / L, (c - a) / L))
    R = []
    for i, p in enumerate(P): n0, n1 = N[max(0, i - 1)], N[min(i, len(N) - 1)]; s = (n0[0] + n1[0], n0[1] + n1[1]); L = math.hypot(*s); s = (s[0] / L, s[1] / L); k = d / max(.5, s[0] * n1[0] + s[1] * n1[1]); R.append((p[0] + s[0] * k, p[1] + s[1] * k))
    return R
def arche():
    """Nervure le long de tout le profil : âme sombre, semelle claire, filet lumineux dans la gorge."""
    m = piece('mh_arche'); P = []
    for (a, b), (c, e) in zip(PROFIL[:-1], PROFIL[1:]):
        n = max(1, round(math.hypot(c - a, e - b) / 9)); P += [(a + (c - a) * i / n, b + (e - b) * i / n) for i in range(n)]
    P.append(PROFIL[-1]); S = [(-.45, -.3, SO), (-.45, 3.3, SO), (-1.0, 3.7, GR), (-1.0, 4.5, BL), (-.7, 4.75, BL), (-.16, 4.75, SO), (-.16, 4.55, LC), (.16, 4.55, SO), (.16, 4.75, BL), (.7, 4.75, BL), (1.0, 4.5, GR), (1.0, 3.7, SO), (.45, 3.3, SO), (.45, -.3, SO)]
    D = [decale(P, d) for _, d, _ in S]
    for k in range(len(S) - 1):
        for i in range(len(P) - 1): x0, x1 = S[k][0], S[k + 1][0]; a, b, c, e = D[k][i], D[k + 1][i], D[k + 1][i + 1], D[k][i + 1]; m.quad((x0, a[0], a[1]), (x1, b[0], b[1]), (x1, c[0], c[1]), (x0, e[0], e[1]), S[k][2])
    for d, i in ((D, 0), (D, len(P) - 1)): f = [V3((S[k][0], d[k][i][0], d[k][i][1])) for k in range(len(S))]; m.face(f if i == 0 else f[::-1], SO)
def bandes(m, pts, nb, R, dv, ouvertures=(), cols=(BL, BL, CL, CL, CL, CL, BL, GR)):
    """Panneaux en relief sur une surface de révolution (profil pts, de bas en haut) : nb par tour, une rangée tous les ~dv m."""
    for (r0, z0), (r1, z1) in zip(pts[:-1], pts[1:]):
        L = math.hypot(r1 - r0, z1 - z0); n = max(1, round(L / dv)); nr, nz = -(z1 - z0) / L, (r1 - r0) / L
        for i in range(n):
            ta, tb = (i + .03) / n, (i + .97) / n; dec = R.random() * .5; pas = max(1, round(nb * min(1, .35 + .65 * (r0 + (r1 - r0) * (i + .5) / n) / 80))); k = 0
            while k < pas:
                l = min(R.choice((1, 1, 1, 2)), pas - k); a0, a1 = math.tau * (k + dec + .03) / pas, math.tau * (k + l + dec - .03) / pas; d = R.choice((.25, .4, .4, .8)); c = R.choice(cols); q = lambda t, a, e: V3(((r0 + (r1 - r0) * t + nr * e) * math.sin(a), (r0 + (r1 - r0) * t + nr * e) * math.cos(a), z0 + (z1 - z0) * t + nz * e)); s = max(1, round((a1 - a0) / math.radians(6)))
                for j in range(s):
                    b0, b1 = a0 + (a1 - a0) * j / s, a0 + (a1 - a0) * (j + 1) / s; m.quad(q(ta, b0, d), q(ta, b1, d), q(tb, b1, d), q(tb, b0, d), c); m.quad(q(ta, b0, 0), q(ta, b1, 0), q(ta, b1, d), q(ta, b0, d), c); m.quad(q(tb, b0, d), q(tb, b1, d), q(tb, b1, 0), q(tb, b0, 0), c)
                m.quad(q(ta, a0, 0), q(ta, a0, d), q(tb, a0, d), q(tb, a0, 0), c); m.quad(q(ta, a1, d), q(ta, a1, 0), q(tb, a1, 0), q(tb, a1, d), c)
                if R.random() < .12: am = (a0 + a1) / 2; e = (a1 - a0) * .25; m.quad(q(.5 / n + i / n - .06 / L * 2, am - e, d + .02), q(.5 / n + i / n - .06 / L * 2, am + e, d + .02), q(.5 / n + i / n + .06 / L * 2, am + e, d + .02), q(.5 / n + i / n + .06 / L * 2, am - e, d + .02), LF)
                k += l
def anneau(m, r, z, e, c, n=96): m.tube([(-r * math.sin(math.tau * i / n), r * math.cos(math.tau * i / n), z) for i in range(n + 1)], e, c, 6)
def disque(m, r0, r1, z0, z1, c, n=72):   # couronne vue de dessous
    q = lambda r, z, a: V3((r * math.sin(a), r * math.cos(a), z))
    for i in range(n): a0, a1 = math.tau * i / n, math.tau * (i + 1) / n; m.quad(q(r0, z0, a0), q(r0, z0, a1), q(r1, z1, a1), q(r1, z1, a0), c)
def coupole():
    """Au-dessus de la baie : ceinture, montants, panneaux de la coupole, écoutille centrale."""
    m = piece('mh_coupole'); R = random.Random(21); bandes(m, [(81, 62.4), (87.6, 81.2)], 72, R, 4.6)
    bandes(m, [(71.3, 107.6), (40, 120), (24, 125.4)], 60, R, 5.2, cols=(CL, CL, CL, BL, CL, CL, GR, GR))
    for k in range(36):   # montants de la baie
        a = math.tau * k / 36; b = .16; t = Maillage('t')
        for x0, x1, d0, d1, c in ((-b, b, -.3, .9, GR),):
            P0, P1 = (87.6, 81.5), (71.5, 107.5); L = math.hypot(P1[0] - P0[0], P1[1] - P0[1]); n = (-(P1[1] - P0[1]) / L, (P1[0] - P0[0]) / L); g = lambda x, d, p: V3((x, p[0] + n[0] * d, p[1] + n[1] * d))
            t.quad(g(x0, d1, P0), g(x1, d1, P0), g(x1, d1, P1), g(x0, d1, P1), c); t.quad(g(x0, d0, P0), g(x0, d1, P0), g(x0, d1, P1), g(x0, d0, P1), SO); t.quad(g(x1, d1, P0), g(x1, d0, P0), g(x1, d0, P1), g(x1, d1, P1), SO)
        m.extend(t, Matrix.Rotation(a, 4, 'Z'))
    for r, z, e, c in ((86.7, 81.6, .55, GR), (85.6, 81.3, .16, LC), (71.2, 107.3, .6, GR), (70, 107.2, .16, LF), (79, 94.4, .28, GR), (40, 118.9, .35, SO), (38.8, 118.6, .12, LC)): anneau(m, r, z, e, c)
    for r0, z0, r1, z1, c in ((24.5, 124.6, 22, 123.6, OR), (22, 123.6, 17, 123.6, GR), (17, 123.6, 16.4, 125, SO), (16.4, 125, 0.01, 125.4, GR)): disque(m, r0, r1, z0, z1, c)
    anneau(m, 19.5, 123.5, .14, LF, 72)
    for k in range(12): t = Maillage('t'); t.box(-.35, 3.2, 124.3, .35, 16, 125.2, SO); t.box(-1.2, 17.4, 123.1, 1.2, 21.6, 123.7, BL if k % 3 else OR); m.extend(t, Matrix.Rotation(math.tau * k / 12, 4, 'Z'))
    m.cyl((0, 0, 123.9), 3.6, 1.3, SO, n=24); m.cyl((0, 0, 123.7), 2.4, .25, LF, n=24)
def cone():
    """Du tunnel d'accostage à l'atrium : panneaux, mains courantes, casiers, balises de guidage."""
    m = piece('mh_cone'); R = random.Random(8); bandes(m, [(19, -102.7), (58, -86), (80.6, -64.4)], 66, R, 4.4)
    for r, z in ((30, -96.4), (44, -90.4), (58, -84.0), (70, -72.6)): anneau(m, r, z, .09, BO); [m.tube([(-(r) * math.sin(a), r * math.cos(a), z), (-(r + .6) * math.sin(a), (r + .6) * math.cos(a), z - 1.6)], .05, SO, 4) for a in [math.tau * i / 24 for i in range(24)]]
    anneau(m, 80.0, -62.6, .5, GR); anneau(m, 79.3, -62.3, .14, LC)
    for r0, z0, r1, z1, c in ((16.2, -103.5, 17.2, -101.6, OR), (17.2, -101.6, 19.6, -101.2, GR), (19.6, -101.2, 20.6, -101.8, SO)): disque(m, r0, r1, z0, z1, c)
    anneau(m, 18.4, -101.3, .13, LF, 72)
    for k in range(12):
        for j in range(5): r = 23 + j * 6.6; z = -101.3 + (r - 19) * 16.7 / 39 + .6; t = Maillage('t'); t.box(-.16, r - .9, z - .1, .16, r + .9, z + .1, LF); m.extend(t, Matrix.Rotation(math.tau * k / 12 + .13, 4, 'Z'))

def apercu(objs):
    sc = bpy.context.scene; C = {BL: (.8, .8, .78), CL: (.62, .63, .63), GR: (.42, .44, .46), SO: (.08, .09, .1), OR: (.7, .25, .06), BO: (.35, .2, .1), VI: (.9, .6, .3), FE: (.12, .3, .06), LC: (1, .8, .5), LF: (.6, .9, 1), LR: (1, .5, .9)}
    for m in bpy.data.materials:
        m.use_nodes = True; p = m.node_tree.nodes['Principled BSDF']; c = C.get(m.name, (.5, .5, .5)); p.inputs['Base Color'].default_value = (*c, 1)
        if '_l_' in m.name: p.inputs['Emission Color'].default_value = (*c, 1); p.inputs['Emission Strength'].default_value = 2
    x = 0
    for o in objs:
        if o.name in ('mh_arche', 'mh_coupole', 'mh_cone'): o.hide_render = True; continue
        p = o.name == 'mh_portail'; x += 13.5 if p else 4.8; o.location = (x, 0, 15.4 if p else 3); x += 13.5 if p else 4.8
    wo = bpy.data.worlds.new('w'); sc.world = wo; wo.use_nodes = True; wo.node_tree.nodes['Background'].inputs[0].default_value = (.35, .37, .4, 1); su = bpy.data.objects.new('s', bpy.data.lights.new('s', 'SUN')); su.data.energy = 3; su.rotation_euler = (.9, .2, -.4); sc.collection.objects.link(su)
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); sc.collection.objects.link(cam); sc.camera = cam; cam.data.type = 'ORTHO'; cam.data.ortho_scale = x + 4; cam.data.clip_end = 900
    for e in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE'):
        try: sc.render.engine = e; break
        except Exception: pass
    sc.view_settings.view_transform = 'Standard'; sc.render.resolution_x, sc.render.resolution_y = 2000, 640; c = V3((x / 2, 0, 14)); cam.location = c + V3((-60, -200, 50)); cam.rotation_euler = (c - cam.location).to_track_quat('-Z', 'Y').to_euler(); sc.render.filepath = os.path.join(tempfile.gettempdir(), 'moyeu1.png'); bpy.ops.render.render(write_still=True)

if __name__ == '__main__':
    t0 = time.time(); bpy.ops.wm.read_factory_settings(use_empty=True)
    for i in range(3): jardin('mh_jardin_' + 'abc'[i], 31 + i)
    for g in 'abc': logement('mh_logement_' + g, 50 + ord(g), g)
    mur('mh_mur_a', 3, 'a'); mur('mh_mur_d', 14, 'a'); mur('mh_mur_b', 5, 'b'); mur('mh_mur_c', 9, 'c'); galerie(); portail(); arche(); coupole(); cone()
    objs = []; tris = {}
    for m in PIECES: o = m.build(); objs.append(o); tris[o.name] = m.tris()
    for i, o in enumerate(objs): o.location = (i * 400, 0, 0)
    VC.cuire_sommets(objs, portee=5, recoin=.8)
    for o in objs: o.location = (0, 0, 0)
    os.makedirs(OUTDIR, exist_ok=True); VC.exporter(objs, os.path.join(OUTDIR, 'moyeu.glb'))
    json.dump({'largeur': round(W, 4), 'rayon': RP, 'hauteur_jardin': HJ, 'hauteur_mur': HM, 'triangles': tris}, open(os.path.join(OUTDIR, 'moyeu.json'), 'w', encoding='utf-8'), indent=1)
    log('moyeu :', tris, f'{os.path.getsize(os.path.join(OUTDIR, "moyeu.glb")) / 1e6:.2f} Mo, {time.time() - t0:.0f} s')
    if 'apercu' in argv: apercu(objs)
