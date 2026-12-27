# ============================================================================
#  Coque de la station, vue de l'espace (coque.js) : texture à grande échelle et équipements extérieurs.
#  blender -b --factory-startup -P blender/station_coque.py -- . [apercu]     (VILLE_Q : 0,25 essai, 1 final)
#  → modeles/station/ : coque.glb, coque.json, coque_macro.webp
#  Repère d'une pièce : x le long de l'anneau, y le long de la section, z vers l'espace, z = 0 sur la coque. cq_cadre épouse
#  la section : son origine est l'axe du tube (rayon TUBE). Une seule matière, st_palette (une case par couleur) + COLOR_0.
# ============================================================================
import bpy, math, os, sys, json, time, random, tempfile
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ville_commun as VC
from ville_commun import Maillage, V3, log
from mathutils import Matrix

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ROOT = argv[0] if argv else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUTDIR = os.path.abspath(os.path.join(ROOT, 'modeles', 'station')); TUBE = 201.0; PALM = 'st_palette'
PALETTE = {'blanc': 0xb9b8b2, 'clair': 0x9a9c9b, 'gris': 0x74797c, 'acier': 0x5c6266, 'sombre': 0x34393d, 'noir': 0x17191b, 'orange': 0xb4581f, 'ocre': 0xa8843c, 'bleu': 0x3f5a70, 'rouille': 0x7a4632, 'dore': 0x9c7a3e, 'radiateur': 0x4a4644,
    'l_chaud': 0x40352a, 'l_froid': 0x2e3a42, 'l_rouge': 0x401410, 'l_vert': 0x123a1c}
LUEURS = {'l_chaud': 0xffc887, 'l_froid': 0xbfe4ff, 'l_rouge': 0xff3a20, 'l_vert': 0x4dff7a}
PIECES = []; TAILLES = {}
def pal(n): assert n in PALETTE, n; return 'pal:' + n
def piece(n, L, W): m = Maillage(n); PIECES.append(m); TAILLES[n] = [L, W]; return m
def bloc(m, x, y, z, l, w, h, c, ch=.0, ct=None):
    """Caisson posé, bords supérieurs chanfreinés."""
    c = pal(c); ct = pal(ct) if ct else c; X, Y = l / 2, w / 2; b = ch or min(l, w, h) * .12
    A = [(x - X, y - Y), (x + X, y - Y), (x + X, y + Y), (x - X, y + Y)]; B = [(x - X + b, y - Y + b), (x + X - b, y - Y + b), (x + X - b, y + Y - b), (x - X + b, y + Y - b)]
    for i in range(4): j = (i + 1) % 4; m.quad((*A[i], z), (*A[j], z), (*A[j], z + h - b), (*A[i], z + h - b), c); m.quad((*A[i], z + h - b), (*A[j], z + h - b), (*B[j], z + h), (*B[i], z + h), c)
    m.quad(*[(*p, z + h) for p in B], ct)
def lampe(m, x, y, z, c='l_chaud', s=.5): m.box(x - s, y - s, z, x + s, y + s, z + s, pal(c))
def fenetres(m, x0, x1, y, z, n, sens=-1, c='l_chaud', r=random.Random(1)):
    for i in range(n):
        if r.random() < .3: continue
        a = x0 + (x1 - x0) * (i + .15) / n; b = x0 + (x1 - x0) * (i + .85) / n; q = [(a, y, z), (b, y, z), (b, y, z + .9), (a, y, z + .9)]; m.quad(*(q if sens < 0 else q[::-1]), pal(c))
def tuyau(m, pts, r, c, n=8): m.tube(pts, r, pal(c), n)

def cadre():
    m = piece('cq_cadre', 8, 0); N = 72; A = [math.radians(-108 + 216 * i / N) for i in range(N + 1)]
    pr = lambda a, x, d: V3((x, (TUBE + d) * math.sin(a), (TUBE + d) * math.cos(a)))
    S = [(-3.4, .1), (-3.4, .8), (-1.5, 1.3), (-1.5, 3.4), (1.5, 3.4), (1.5, 1.3), (3.4, .8), (3.4, .1)]
    for i in range(N):
        for k in range(7): (x0, d0), (x1, d1) = S[k], S[k + 1]; m.quad(pr(A[i], x0, d0), pr(A[i], x1, d1), pr(A[i + 1], x1, d1), pr(A[i + 1], x0, d0), pal('acier' if k in (0, 1, 5, 6) else 'gris'))
    for g in range(-104, 105, 8):
        a = math.radians(g); M = Matrix.Rotation(-a, 4, 'X') @ Matrix.Translation((0, 0, TUBE)); t = Maillage('t'); bloc(t, 0, 0, .1, 5.4, 3.0, 4.1, 'sombre' if g % 16 else 'ocre')
        if g % 24 == 0: lampe(t, 0, 0, 4.2, 'l_froid', .4)
        m.extend(t, M)
def conduite():
    m = piece('cq_conduite', 122, 12); X = 61
    for y, r, c in ((-4.2, 1.15, 'clair'), (-1.5, .8, 'dore'), (.6, .8, 'gris'), (3.4, 1.4, 'blanc')):
        tuyau(m, [(-X, y, 2.0), (X, y, 2.0)], r, c, 10)
        for x in range(-50, 51, 20): m.cyl((x, y, 2.0), r * 1.22, .8, pal('sombre'), n=10, axis='x')
    for x in range(-55, 56, 11): bloc(m, x, 0, 0, 1.2, 11.4, 1.1, 'acier'); m.box(x - .3, -5.7, 1.1, x + .3, -5.4, 3.4, pal('acier')); m.box(x - .3, 5.2, 1.1, x + .3, 5.5, 3.6, pal('acier'))
    bloc(m, 24, 0, 0, 9, 12.5, 5, 'gris', 1.0); bloc(m, 24, 0, 5, 5, 6, 1.5, 'sombre'); lampe(m, 24, -6.4, 3, 'l_vert', .35); tuyau(m, [(-38, 3.4, 2), (-38, 3.4, 5.2), (-32, .6, 5.2), (-32, .6, 2)], .55, 'orange', 7)
def radiateur():
    m = piece('cq_radiateur', 78, 40)
    for y in (-15, -5, 5, 15):
        for i in range(6):
            x = -33 + i * 12; m.box(x, y - .22, 2.6, x + 11.2, y + .22, 21.5, pal('radiateur'))
            for z in (6, 11, 16, 21): m.box(x - .1, y - .4, z, x + 11.3, y + .4, z + .35, pal('clair'))
        tuyau(m, [(-37, y, 1.8), (39, y, 1.8)], .8, 'clair', 8); m.box(-36.5, y - .5, 0, -35.5, y + .5, 22.6, pal('acier')); m.box(39, y - .5, 0, 40, y + .5, 22.6, pal('acier'))
        for x in (-23, 1, 25): bloc(m, x, y, 0, 1.6, 3.4, 2.4, 'acier')
    for x in (-37, 39): tuyau(m, [(x, -17, 1.6), (x, 17, 1.6)], 1.2, 'dore', 8)
    bloc(m, -41, 0, 0, 7, 20, 6, 'gris', 1.1, 'clair'); fenetres(m, -44, -38, -10.02, 3, 4); lampe(m, 39.5, 15, 22.6, 'l_rouge', .5); lampe(m, 39.5, -15, 22.6, 'l_rouge', .5)
def cuves():
    m = piece('cq_cuves', 66, 42)
    for j, y in enumerate((-13.5, -4.5, 4.5, 13.5)):
        for i, x in enumerate((-16, 16)):
            c = ('blanc', 'clair', 'blanc', 'dore')[(i * 2 + j) % 4]; R = 4.0; P = [(-14.5, .4), (-14, 1.8), (-12.6, 3.2), (-10.5, R), (10.5, R), (12.6, 3.2), (14, 1.8), (14.5, .4)]
            for (a, r0), (b, r1) in zip(P[:-1], P[1:]): m.cyl((x + a, y, 5.4), r0, b - a, pal(c), n=16, caps=False, axis='x', r2=r1)
            m.cyl((x - 14.6, y, 5.4), .5, .3, pal('sombre'), n=8, axis='x'); m.cyl((x + 14.3, y, 5.4), .5, .3, pal('sombre'), n=8, axis='x')
            for q in (-7.5, 7.5): m.cyl((x + q - .4, y, 5.4), R + .1, .8, pal('orange' if j == 1 else 'sombre'), n=16, axis='x'); bloc(m, x + q, y, 0, 1.6, 7, 2.8, 'acier')
    for y in (-13.5, -4.5, 4.5, 13.5): tuyau(m, [(-1.6, y, 5.4), (1.6, y, 5.4)], .5, 'gris', 7)
    tuyau(m, [(0, -19, 5.4), (0, 19, 5.4)], 1.0, 'dore', 9); bloc(m, 0, -19, 0, 7, 4, 7, 'gris', 0, 'clair'); bloc(m, 0, 19, 0, 7, 4, 7, 'gris', 0, 'clair'); m.box(-32, -.5, 9.6, 32, .5, 10, pal('ocre')); [m.box(x - .2, -.4, 0, x + .2, .4, 9.6, pal('acier')) for x in (-31, 0, 31)]
    for x in (-31, 31): lampe(m, x, 0, 10, 'l_froid', .5)
def sas():
    m = piece('cq_sas', 46, 42)
    bloc(m, 0, 0, 0, 40, 34, 4, 'gris', 1.6, 'acier'); m.cyl((0, 0, 4), 11.5, 7, pal('clair'), n=28, r2=10); m.cyl((0, 0, 11), 10, 2.2, pal('sombre'), n=28, caps=False); m.cyl((0, 0, 12.2), 7.2, .3, pal('noir'), n=28); m.cyl((0, 0, 11), 7.4, 2.4, pal('orange'), n=28, caps=False)
    for i in range(28): a0, a1 = i * math.tau / 28, (i + 1) * math.tau / 28; m.quad(*[(r * math.cos(a), r * math.sin(a), 13.2) for r, a in ((7.4, a0), (10, a0), (10, a1), (7.4, a1))], pal('gris'))
    for i in range(12): a = i * math.tau / 12; lampe(m, 8.7 * math.cos(a), 8.7 * math.sin(a), 13.2, 'l_froid' if i % 3 else 'l_vert', .35)
    for sx in (-1, 1):
        bloc(m, sx * 16.5, 0, 4, 5, 22, 5.5, 'blanc', .9); fenetres(m, sx * 16.5 - 2.2, sx * 16.5 + 2.2, -11.03, 6, 3); m.box(sx * 13.2 - .4, -.4, 4, sx * 13.2 + .4, .4, 17, pal('ocre')); m.tube([(sx * 13.2, 0, 16.5), (sx * 9, 0, 16.5)], .5, pal('ocre'), 6); lampe(m, sx * 13.2, 0, 17, 'l_rouge', .4)
        for y in (-13, 13): bloc(m, sx * 9, y, 4, 8, 5, 3, 'sombre'); tuyau(m, [(sx * 9, y, 6), (sx * 9, y * .8, 9), (sx * 8, y * .62, 9)], .7, 'dore', 7)
def parabole(m, x, y, z, R, inc, az, c='blanc'):
    t = Maillage('t'); n = 20; P = [(R * q, R * .32 * q * q) for q in (0.05, .4, .7, 1)]
    for (r0, h0), (r1, h1) in zip(P[:-1], P[1:]):
        for i in range(n):
            a0, a1 = i * math.tau / n, (i + 1) * math.tau / n; f = [(r0 * math.cos(a0), r0 * math.sin(a0), h0), (r1 * math.cos(a0), r1 * math.sin(a0), h1), (r1 * math.cos(a1), r1 * math.sin(a1), h1), (r0 * math.cos(a1), r0 * math.sin(a1), h0)]; t.quad(*f, pal(c)); t.quad(*[(p[0], p[1], p[2] - .12) for p in f[::-1]], pal('gris'))
    for i in range(3): a = i * math.tau / 3; t.tube([(R * .8 * math.cos(a), R * .8 * math.sin(a), R * .2), (0, 0, R * .75)], .1 + R * .012, pal('sombre'), 4)
    t.cyl((0, 0, R * .7), R * .07, R * .12, pal('ocre'), n=8); t.cyl((0, 0, -R * .2), R * .16, R * .22, pal('acier'), n=10)
    m.extend(t, Matrix.Translation((x, y, z + R * .5)) @ Matrix.Rotation(az, 4, 'Z') @ Matrix.Rotation(inc, 4, 'Y')); m.cyl((x, y, 0), R * .13, z + R * .42, pal('acier'), n=10); m.cyl((x, y, 0), R * .3, z * .5, pal('sombre'), n=12)
def antennes():
    m = piece('cq_antennes', 62, 40); bloc(m, 0, 0, 0, 56, 30, 1.6, 'acier', .5); parabole(m, -15, 1, 4, 11, .6, .4); parabole(m, 9, -6, 3, 6.5, .9, 2.2); parabole(m, 10, 8, 3, 5, .3, 4, 'clair')
    for x, h in ((21, 26), (24, 18), (19.5, 14)): m.cyl((x, 3, 1.6), .45, h, pal('clair'), n=7, r2=.12); [m.box(x - 1.6, 2.9, z, x + 1.6, 3.1, z + .2, pal('gris')) for z in range(6, int(h), 4)]; lampe(m, x, 3, h + 1.6, 'l_rouge', .4)
    bloc(m, 23, -9, 1.6, 9, 8, 5, 'gris', .8, 'clair'); fenetres(m, 19, 27, -13.03, 4, 5)
def hangar():
    m = piece('cq_hangar', 92, 46); bloc(m, 0, 0, 0, 86, 42, 3, 'gris', 1.2, 'acier'); X, Y = 34, 15
    for (x, y, l, w) in ((0, -Y - 2.5, 74, 5), (0, Y + 2.5, 74, 5), (-X - 2.5, 0, 5, 30), (X + 2.5, 0, 5, 30)): bloc(m, x, y, 3, l, w, 5, 'clair', .9)
    m.box(-X, -Y, 3.02, X, Y, 3.1, pal('noir'), skip=('bas',))
    for i in range(6):   # vantaux, un entrouvert
        x0 = -X + i * 2 * X / 6
        if i == 2: [lampe(m, x0 + 1.5 + k * 4, y, 3.1, 'l_chaud', .8) for k in range(3) for y in (-10, 0, 10)]; continue
        m.box(x0 + .25, -Y, 3.1, x0 + 2 * X / 6 - .25, Y, 5.4, pal('sombre'), mt=pal('gris' if i % 2 else 'acier'))
        for y in range(-12, 13, 6): m.box(x0 + 1, y - .3, 5.4, x0 + 2 * X / 6 - 1, y + .3, 6.0, pal('sombre'))
    for i in range(18): x = -36 + i * 4.1; m.box(x, -Y - .5, 8.0, x + 2, -Y - .05, 8.08, pal('ocre')); m.box(x, Y + .05, 8.0, x + 2, Y + .5, 8.08, pal('ocre'))
    for x in (-39, 39):
        for y in (-18, 18): bloc(m, x, y, 3, 6, 5, 9, 'blanc', .8); lampe(m, x, y, 12, 'l_rouge' if x < 0 else 'l_vert', .6)
    fenetres(m, -30, 30, -20.03, 5, 16)
def machines(nom, g):
    r = random.Random(g); m = piece(nom, 74, 42); bloc(m, 0, 0, 0, 70, 38, 1.8, 'acier', .6, 'gris'); x = -33
    while x < 30:
        l = r.uniform(7, 15); y = -17
        while y < 13:
            w = r.uniform(6, 13); w = min(w, 18 - y); h = r.choice((2.5, 4, 5.5, 8, 11)) * r.uniform(.8, 1.2); c = r.choice(('gris', 'clair', 'blanc', 'acier', 'gris', 'sombre', 'bleu', 'rouille')); bloc(m, x + l / 2, y + w / 2, 1.8, l - 1, w - 1, h, c, 0, r.choice((None, 'sombre', 'clair')))
            k = r.random(); cx, cy, z = x + l / 2, y + w / 2, 1.8 + h
            if k < .28 and min(l, w) > 6: m.cyl((cx, cy, z), min(l, w) * .32, 1.2, pal('sombre'), n=14); m.cyl((cx, cy, z + 1.2), min(l, w) * .1, .5, pal('clair'), n=8)
            elif k < .5: [m.box(cx - l * .35, cy - w * .3 + q * w * .15, z, cx + l * .35, cy - w * .3 + q * w * .15 + .4, z + .7, pal('sombre')) for q in range(5)]
            elif k < .65: tuyau(m, [(cx, cy, z - .5), (cx, cy, z + 2), (cx + l * .7, cy, z + 2), (cx + l * .7, cy, 2)], .6, 'dore', 7)
            elif k < .75: m.cyl((cx, cy, z), .3, r.uniform(5, 11), pal('clair'), n=6, r2=.1)
            if h > 5: fenetres(m, x + 1, x + l - 2, y + .48, 1.8 + h * .5, int(l / 2), r=r)
            y += w
        x += l
def dome():
    m = piece('cq_dome', 44, 40); m.cyl((0, 0, 0), 17, 3.2, pal('gris'), n=32, r2=15.5); m.cyl((0, 0, 3.2), 13.4, 2.4, pal('blanc'), n=32); R = 12.5; n = 20; K = 5
    for k in range(K):
        a0, a1 = k * math.pi / 2 / K, (k + 1) * math.pi / 2 / K
        for i in range(n):
            q = lambda a, t, d=0: ((R + d) * math.cos(a) * math.cos(t), (R + d) * math.cos(a) * math.sin(t), 5.6 + (R + d) * .62 * math.sin(a)); t0, t1 = i * math.tau / n, (i + 1) * math.tau / n
            m.face([q(a0, t0), q(a0, t1), q(a1, t1), q(a1, t0)] if k < K - 1 else [q(a0, t0), q(a0, t1), (0, 0, 5.6 + R * .62)], pal('l_chaud' if (i * 7 + k * 3) % 5 == 0 else 'sombre' if (i + k) % 3 else 'bleu'))
            if i % 2 == 0 and k < K - 1: m.tube([q(a0, t0, .1), q(a1, t0, .1)], .22, pal('clair'), 4)
        if k: m.tube([((R + .1) * math.cos(a0) * math.cos(t), (R + .1) * math.cos(a0) * math.sin(t), 5.6 + R * .62 * math.sin(a0)) for t in [i * math.tau / n for i in range(n + 1)]], .2, pal('clair'), 4)
    for a in range(0, 360, 60): c, s = math.cos(math.radians(a)), math.sin(math.radians(a)); bloc(m, 17.5 * c, 17.5 * s, 0, 4, 4, 4.4, 'sombre'); lampe(m, 17.5 * c, 17.5 * s, 4.4, 'l_froid', .35)
def conteneurs():
    m = piece('cq_conteneurs', 80, 34); r = random.Random(8); bloc(m, 0, 0, 0, 78, 30, 1.2, 'sombre', .4, 'acier')
    for i in range(6):
        for j in range(4):
            for k in range(r.choice((0, 1, 2, 2))): x, y, z = -32 + i * 12.8, -10.6 + j * 7.1, 1.3 + k * 5.1; m.box(x - 5.9, y - 2.5, z, x + 5.9, y + 2.5, z + 4.9, pal(r.choice(('orange', 'bleu', 'clair', 'blanc', 'rouille', 'ocre', 'gris')))); [m.box(x + q - .15, y - 2.6, z, x + q + .15, y + 2.6, z + 5.0, pal('sombre')) for q in (-5.7, 5.7)]
    for y in (-14.4, 14.4): m.box(-38, y - .5, 1.2, 38, y + .5, 2.2, pal('ocre'))
    for x in (14, 17): [m.box(x - .5, y - .5, 1.2, x + .5, y + .5, 15, pal('ocre')) for y in (-14.4, 14.4)]; m.box(x - .6, -15, 15, x + .6, 15, 16.2, pal('ocre'))
    bloc(m, 15.5, 3, 12.5, 4.6, 5, 3, 'sombre'); lampe(m, 15.5, -15, 16.2, 'l_rouge', .5); lampe(m, 15.5, 15, 16.2, 'l_rouge', .5)

def macro(n=2048):
    """Grandes plaques de la coque : 1/16 de l'anneau (982 m) × la section (772 m) ; huit travées entre les nervures. Multiplie la texture fine."""
    f = np.fft.fftfreq(n) * n; FX, FY = np.meshgrid(f, f)
    def filtre(g, H): b = np.fft.ifft2(np.fft.fft2(np.random.default_rng(g).normal(size=(n, n))) * H).real; return np.clip(.5 + (b - b.mean()) / b.std() / 5, 0, 1)
    g = np.random.default_rng(77); C = np.zeros((n, n, 3)); px = n / 982.; py = n / 772.; base = np.array([.66, .67, .665]); L = np.ones((n, n))
    def rect(x0, y0, x1, y1, c): C[int(y0):int(y1), int(x0):int(x1)] = c
    for t in range(8):
        X0, X1 = t * n / 8, (t + 1) * n / 8; y = 0; zone = g.uniform(.88, 1.08)
        while y < n:
            h = g.choice((18, 26, 36, 52)) * py; k = int(g.choice((1, 1, 2, 3, 4))); w = (X1 - X0) / k; rang = g.uniform(.86, 1.1)
            for i in range(k):
                v = zone * rang * g.uniform(.82, 1.12); q = g.random(); c = base * v * np.array([1 + g.uniform(-.02, .035), 1, 1 + g.uniform(-.035, .025)])
                if q < .09: c = np.array([.36, .385, .41]) * g.uniform(.85, 1.15)
                elif q < .115: c = np.array([.66, .40, .22]) * g.uniform(.85, 1.05)
                elif q < .15: c = np.array([.82, .82, .80])
                rect(X0 + i * w, y, X0 + (i + 1) * w, min(n, y + h), c); a, b = int(X0 + i * w), int(X0 + (i + 1) * w); L[int(y):int(min(n, y + h)), a:min(n, a + 3)] *= .55
                if g.random() < .35 and h > 60:   # trappe ou cadre peint
                    m = 10; s = g.uniform(.25, .6); x0 = a + m; x1 = a + m + (b - a - 2 * m) * s; y0 = y + m; y1 = min(n - 1, y + h - m); L[int(y0):int(y0) + 2, int(x0):int(x1)] *= .6; L[int(y1):int(y1) + 2, int(x0):int(x1)] *= .6; L[int(y0):int(y1), int(x0):int(x0) + 2] *= .6; L[int(y0):int(y1), int(x1):int(x1) + 2] *= .6
            L[int(y):int(y) + 3] [:, int(X0):int(X1)] *= .55; y += h
        L[:, int(X0):int(X0) + int(9 * px)] *= .62
    V = (np.arange(n) + .5) / n; m = lambda a, b: np.where((V >= a) & (V < b))[0]   # bandes le long de l'anneau
    for a, b, c in ((.482, .518, (.33, .35, .37)), (.4775, .482, (.70, .42, .2)), (.518, .5225, (.70, .42, .2)), (.32, .334, (.4, .42, .44)), (.666, .68, (.4, .42, .44)), (0, .045, (.34, .36, .38)), (.955, 1, (.34, .36, .38)), (.045, .049, (.70, .42, .2)), (.951, .955, (.70, .42, .2))): C[m(a, b)] = c
    sal = filtre(5, np.exp(-(FX / 130) ** 2 - (FY / 6) ** 2) * (1 - np.exp(-(np.hypot(FX, FY) / 3) ** 2))); nuage = filtre(6, np.exp(-(np.hypot(FX, FY) / 9) ** 2)); fin = filtre(7, np.exp(-(np.hypot(FX, FY) / 260) ** 2)); w = L * (.80 + .4 * sal) * (.84 + .32 * nuage) * (.95 + .1 * fin)
    im = bpy.data.images.new('macro', n, n); im.colorspace_settings.name = 'sRGB'; p = np.ones((n, n, 4), np.float32); p[..., :3] = np.clip(C * w[..., None], .04, 1); im.pixels.foreach_set(p.ravel()); im.filepath_raw = os.path.join(OUTDIR, 'coque_macro.webp'); im.file_format = 'WEBP'; im.save(quality=88)

def finir(m):
    N = list(PALETTE)
    for i, mm in enumerate(m.M): u = (N.index(mm[4:]) + .5) / len(N); m.M[i] = PALM; m.UV[i] = [(u, .5)] * len(m.F[i])
def apercu(objs):
    sc = bpy.context.scene; im = bpy.data.images.new('pal', len(PALETTE), 1); im.pixels.foreach_set(np.array([[(c >> 16 & 255) / 255, (c >> 8 & 255) / 255, (c & 255) / 255, 1] for c in PALETTE.values()], np.float32).ravel())
    for m in bpy.data.materials: m.use_nodes = True; nt = m.node_tree; t = nt.nodes.new('ShaderNodeTexImage'); t.image = im; t.interpolation = 'Closest'; nt.links.new(t.outputs[0], nt.nodes['Principled BSDF'].inputs['Base Color'])
    x = y = 0
    for o in objs:
        if o.name == 'cq_cadre': o.hide_render = True; continue
        L = TAILLES[o.name][0] + 12
        if x + L > 290: x = 0; y += 58
        o.location = (x + L / 2, y, 0); x += L
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.12, .13, .15, 1); su = bpy.data.objects.new('s', bpy.data.lights.new('s', 'SUN')); su.data.energy = 4; su.rotation_euler = (.7, .3, -.6); sc.collection.objects.link(su)
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); sc.collection.objects.link(cam); sc.camera = cam; cam.data.type = 'ORTHO'; cam.data.ortho_scale = 300; cam.data.clip_end = 3000
    for e in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE'):
        try: sc.render.engine = e; break
        except Exception: pass
    sc.view_settings.view_transform = 'Standard'; sc.render.resolution_x, sc.render.resolution_y = 1800, 1100; c = V3((145, y / 2, 0)); cam.location = c + V3((-120, -420, 420)); cam.rotation_euler = (c - cam.location).to_track_quat('-Z', 'Y').to_euler(); sc.render.filepath = os.path.join(tempfile.gettempdir(), 'coque1.png'); bpy.ops.render.render(write_still=True)

if __name__ == '__main__':
    t0 = time.time(); bpy.ops.wm.read_factory_settings(use_empty=True); cadre(); conduite(); radiateur(); cuves(); sas(); antennes(); hangar(); machines('cq_machines_a', 3); machines('cq_machines_b', 11); dome(); conteneurs()
    objs = []; tris = {}
    for m in PIECES: finir(m); o = m.build(); objs.append(o); tris[o.name] = m.tris()
    for i, o in enumerate(objs): o.location = (i * 600, 0, 0)
    VC.cuire_sommets(objs, portee=14, recoin=3)
    for o in objs: o.location = (0, 0, 0)
    os.makedirs(OUTDIR, exist_ok=True); macro(); VC.exporter(objs, os.path.join(OUTDIR, 'coque.glb'))
    json.dump({'tailles': TAILLES, 'triangles': tris, 'noms': list(PALETTE), 'palette': ['#%06x' % c for c in PALETTE.values()], 'lueurs': ['#%06x' % LUEURS.get(k, 0) for k in PALETTE]}, open(os.path.join(OUTDIR, 'coque.json'), 'w', encoding='utf-8'), indent=1)
    log('coque :', tris, f'{time.time() - t0:.0f} s')
    if 'apercu' in argv: apercu(objs)
