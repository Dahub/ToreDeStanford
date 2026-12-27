# ============================================================================
#  Campagne de l'anneau (campagne.js) : fermes, granges, chais, serres, chalets, engins, bêtes et petit mobilier.
#  blender -b --factory-startup -P blender/campagne.py -- . [apercu]     (VILLE_Q : 0,25 essai, 1 final)
#  → modeles/campagne/ : campagne.glb, campagne.json et les textures pierre, tuile, bardage, zinc, enduit (_c, _n)
#  Repère d'une pièce : pied au centre, z = 0 au sol, façade vers −Y, longueur selon X. Les bâtiments ont un soubassement
#  qui descend sous z = 0 (terrain en pente) et une version « _loin » sans détails.
#  Matériaux camp_* créés par la page. « pal:nom » : couleur unie, toutes réunies dans camp_palette (une case par couleur).
# ============================================================================
import bpy, math, os, sys, json, time, random, tempfile
import numpy as np
from mathutils import noise
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ville_commun as VC
from ville_commun import Maillage, V3, Facade, facades, mur_perce, log

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ROOT = argv[0] if argv else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUTDIR = os.path.abspath(os.path.join(ROOT, 'modeles', 'campagne'))
PIERRE, TUILE, BARD, ZINC, ENDUIT = 'camp_pierre', 'camp_tuile', 'camp_bardage', 'camp_zinc', 'camp_enduit'
VITRE, FEU, FILM, PALM = 'camp_vitre', 'camp_feuille', 'camp_film', 'camp_palette'
PALETTE = {   # sRGB
    'bois': 0x8a6a4a, 'bois_sombre': 0x4c3a2b, 'blanc': 0xe6e2d8, 'gris': 0x8d9194, 'sombre': 0x2b2e31, 'noir': 0x121314, 'metal': 0xb4b9bc,
    'volet_bleu': 0x5f7f92, 'volet_vert': 0x55705a, 'volet_rouge': 0x8a3f33, 'engin': 0x2c6470, 'jante': 0xc9c5ba, 'jaune': 0xd9a62a, 'rouge': 0xa83226, 'orange': 0xd0702a,
    'pneu': 0x1b1b1a, 'paille': 0xb7964f, 'paille_claire': 0xc4a55f, 'paille_sombre': 0xa3823f, 'ficelle': 0xcfcaa8, 'terre': 0x5a4330, 'beton': 0xa9a59b, 'laine': 0xd9d2c0, 'robe_brune': 0x7a4a2c, 'robe_blanche': 0xdcd6cb, 'robe_noire': 0x2a2522,
    'chair': 0xb98a78, 'sabot': 0x3a322a, 'tomate': 0xc23a22, 'vert': 0x4f7a34, 'toile': 0xcdb98a, 'toile_bleue': 0x4d7690, 'cuivre': 0x9a5a34, 'phare': 0xf2efe2}
PIECES = []; TAILLES = {}; LISSES = set()

def pal(n): assert n in PALETTE, n; return 'pal:' + n
def piece(nom, L, W, H, lisse=False):
    m = Maillage(nom); PIECES.append(m); TAILLES[nom] = [L, W, H]
    if lisse: LISSES.add(nom)
    return m
_cell = random.Random(5)
def vitrage(m, F, a, b, z0, z1, d, k=None):
    """Vitre avec une pièce éclairée de l'atlas des fenêtres de la ville (deux rangées de logements)."""
    k = _cell.randrange(8) if k is None else k; u, v = (k % 4) * .25, .75 - (k // 4) * .25; e = .006
    asp = min(1.0, (b - a) / (z1 - z0)); du = .25 * asp; u += (.25 - du) / 2
    m.quad(F.p(a, z0, d), F.p(b, z0, d), F.p(b, z1, d), F.p(a, z1, d), VITRE, [(u + e, v + e), (u + du - e, v + e), (u + du - e, v + .25 - e), (u + e, v + .25 - e)])
def pave(m, F, a, b, z0, z1, d0, d1, mm):
    """Pavé collé à une façade : de d0 à d1 vers l'extérieur."""
    P = [F.p(a, z0, d1), F.p(b, z0, d1), F.p(b, z1, d1), F.p(a, z1, d1)]; Q = [F.p(a, z0, d0), F.p(b, z0, d0), F.p(b, z1, d0), F.p(a, z1, d0)]
    m.quad(*P, mm)
    for i in range(4): j = (i + 1) % 4; m.quad(P[j], P[i], Q[i], Q[j], mm)
def fenetre(m, F, o, D, cadre, volet=None, prof=.18, nx=2, nz=2):
    a, b, z0, z1 = o[:4]; vitrage(m, F, a, b, z0, z1, -prof)
    if not D: return
    e = .055
    for (p, q, r, s) in ((a, a + e, z0, z1), (b - e, b, z0, z1), (a + e, b - e, z0, z0 + e), (a + e, b - e, z1 - e, z1)): pave(m, F, p, q, r, s, -prof, -prof + .05, cadre)
    for i in range(1, nx): x = a + (b - a) * i / nx; pave(m, F, x - .02, x + .02, z0 + e, z1 - e, -prof, -prof + .04, cadre)
    for i in range(1, nz): z = z0 + (z1 - z0) * i / nz; pave(m, F, a + e, b - e, z - .015, z + .015, -prof, -prof + .035, cadre)
    if z0 > .3: pave(m, F, a - .08, b + .08, z0 - .09, z0, -prof, .07, pal('beton'))
    if volet:
        w = (b - a) / 2
        for x0 in (a - w - .03, b + .03):
            pave(m, F, x0, x0 + w, z0 - .02, z1 + .02, .015, .055, volet)
            for zz in (z0 + .18, z1 - .26): pave(m, F, x0 + .03, x0 + w - .03, zz, zz + .08, .055, .075, volet)
def porte(m, F, a, b, z1, D, coul, vit=False, prof=.2):
    m.quad(F.p(a, 0, -prof), F.p(b, 0, -prof), F.p(b, z1, -prof), F.p(a, z1, -prof), coul)
    if D:
        n = 5
        for i in range(n): x = a + (b - a) * (i + .06) / n; pave(m, F, x, x + (b - a) * .88 / n, .04, z1 - .05, -prof, -prof + .03, coul)
        pave(m, F, b - .16, b - .11, .98, 1.12, -prof + .03, -prof + .08, pal('sombre'))
    pave(m, F, a - .15, b + .15, -.02, .1, -prof, .5, pal('beton'))
    if vit: vitrage(m, F, a + .25, b - .25, z1 - .75, z1 - .2, -prof + .035)
def toit2(m, L, P, h, pente, mm, D, debord=.45, pignon=.35, ep=.14, rive=None):
    """Toit à deux pans, faîtage selon X ; h : haut des murs. Renvoie la hauteur du faîtage."""
    k = math.tan(math.radians(pente)); y1 = P / 2 + debord; x1 = L / 2 + pignon; zf = h + k * P / 2; zb = h - k * debord; Lp = math.hypot(y1, zf - zb); rive = rive or pal('bois_sombre')
    for sg in (-1, 1):
        A = [(-x1, sg * y1, zb + ep), (x1, sg * y1, zb + ep), (x1, 0, zf + ep), (-x1, 0, zf + ep)]; U = [(-x1, 0), (x1, 0), (x1, Lp), (-x1, Lp)]
        n = 6 if D else 1
        for i in range(n):
            t0, t1 = i / n, (i + 1) / n; q = lambda x, t: V3((x, sg * y1 * (1 - t), zb + ep + (zf - zb) * t))
            f = [q(-x1, t0), q(x1, t0), q(x1, t1), q(-x1, t1)]; u = [(-x1, t0 * Lp), (x1, t0 * Lp), (x1, t1 * Lp), (-x1, t1 * Lp)]
            m.face(f if sg < 0 else f[::-1], mm, u if sg < 0 else u[::-1])
        f = [V3((x, y, z - ep)) for x, y, z in A]; m.face(f[::-1] if sg < 0 else f, rive)
        f = [V3((-x1, sg * y1, zb)), V3((x1, sg * y1, zb)), V3((x1, sg * y1, zb + ep)), V3((-x1, sg * y1, zb + ep))]; m.face(f if sg < 0 else f[::-1], rive)
        for sx in (-1, 1):
            f = [V3((sx * x1, sg * y1, zb)), V3((sx * x1, sg * y1, zb + ep)), V3((sx * x1, 0, zf + ep)), V3((sx * x1, 0, zf))]; m.face(f if sg * sx > 0 else f[::-1], rive)
            if D: m.tube([(sx * (x1 + .02), sg * y1, zb + ep), (sx * (x1 + .02), 0, zf + ep)], .05, rive, 5)
        if D:
            m.tube([(-x1, sg * (y1 + .06), zb + .06), (x1, sg * (y1 + .06), zb + .06)], .07, pal('gris'), 6)
            for sx in (-1, 1): m.tube([(sx * (L / 2 - .12), sg * (y1 + .03), zb + .04), (sx * (L / 2 - .12), sg * (P / 2 + .06), zb - .25), (sx * (L / 2 - .12), sg * (P / 2 + .06), .1)], .045, pal('gris'), 5)
    if D:
        n = int(2 * x1 / .4)
        for i in range(n): x = -x1 + (i + .5) * 2 * x1 / n; m.cyl((x - .2, 0, zf + ep - .03), .1, .39, mm, n=6, axis='x', caps=False)
    return zf
def pignons(m, L, P, h, pente, mm, ouv=(), fen=None):
    k = math.tan(math.radians(pente)); zf = h + k * P / 2
    for sx in (-1, 1):
        f = [V3((sx * L / 2, -P / 2, h)), V3((sx * L / 2, P / 2, h)), V3((sx * L / 2, 0, zf))]; m.face(f if sx > 0 else f[::-1], mm)
def cheminee(m, x, y, z0, z1, mm=PIERRE):
    m.box(x - .35, y - .28, z0, x + .35, y + .28, z1, mm); m.box(x - .42, y - .35, z1, x + .42, y + .35, z1 + .1, pal('beton'))
    for dx in (-.15, .15): m.cyl((x + dx, y, z1 + .1), .1, .32, pal('cuivre'), n=8)
def lanterne(m, F, u, z):
    pave(m, F, u - .03, u + .03, z, z + .06, 0, .22, pal('sombre')); pave(m, F, u - .07, u + .07, z - .24, z, .15, .29, pal('phare'))
def soubassement(m, L, P, mm=PIERRE, h=.35, bas=-1.8, d=.06):
    m.box(-L / 2 - d, -P / 2 - d, bas, L / 2 + d, P / 2 + d, h, mm, skip=('bas',), mt=pal('beton'))

# ---------------------------------------------------------------- bâtiments
def corps(m, L, P, h, mm, travees, D, volet, cadre, etages=1, h_et=2.7, portes=(), pas=None, arriere=True):
    """Quatre murs percés : travées régulières de fenêtres, portes = [(façade, u, largeur, hauteur, couleur)]."""
    for i, F in enumerate(facades(L, P)):
        W = F.L; n = travees[i % 2]; ouv = []; Fe = []
        for e in range(etages):
            for k in range(n):
                u = W * (k + .5) / n; w = 1.0 if i % 2 == 0 else .9; z0 = .95 + e * h_et; o = (u - w / 2, u + w / 2, z0, z0 + 1.35, .2)
                if e == 0 and any(p[0] == i and abs(p[1] - u) < (p[2] + w) / 2 + .55 for p in portes): continue
                ouv.append(o); Fe.append(o)
        for (f, u, w, hp, c, *r) in portes:
            if f == i: ouv.append((u - w / 2, u + w / 2, 0, hp, .22))
        mur_perce(m, F, 0, W, 0, h, ouv, mm, pas=2.4 if D else 50)
        for o in Fe: fenetre(m, F, o, D, cadre, volet, prof=.18)
        for (f, u, w, hp, c, *r) in portes:
            if f == i:
                if r and r[0] == 'baie': fenetre(m, F, (u - w / 2, u + w / 2, .05, hp), D, cadre, None, prof=.2, nx=max(2, round(w / 1.1)), nz=1)
                else: porte(m, F, u - w / 2, u + w / 2, hp, D, c, True)
                if D: lanterne(m, F, u + w / 2 + .35, 2.25)

def longere(D):
    L, P, h, a = 18, 6.8, 2.9, 40; m = piece('c_longere' + ('' if D else '_loin'), 19, 8, 7); v = pal('volet_bleu')
    soubassement(m, L, P, h=.12); corps(m, L, P, h, PIERRE, (6, 2), D, v, pal('blanc'), portes=[(0, 6.0, 1.1, 2.2, v), (0, 12.2, 2.4, 2.25, pal('blanc'), 'baie'), (2, 9.0, 1.0, 2.15, v)])
    pignons(m, L, P, h, a, PIERRE); zf = toit2(m, L, P, h, a, TUILE, D); cheminee(m, -L / 2 + .7, 0, zf - 1.1, zf + 1.0); cheminee(m, 3.2, .2, zf - 1.1, zf + .9)
    for x in (-5.4, 0, 5.4):   # lucarnes
        yb = -P / 2 + .55; z0 = h + .15; F = Facade((x - .65, yb, 0), (1, 0, 0), (0, -1, 0), 1.3)
        mur_perce(m, F, 0, 1.3, z0, z0 + 1.35, [(.2, 1.1, z0 + .2, z0 + 1.2, .08)], ENDUIT, pas=50); fenetre(m, F, (.2, 1.1, z0 + .2, z0 + 1.2), D, pal('blanc'), None, prof=.08)
        for sx in (-1, 1):
            q = [V3((x + sx * .65, yb, z0)), V3((x + sx * .65, yb + 1.75, z0 + 1.35)), V3((x + sx * .65, yb, z0 + 1.35))]; m.face(q if sx > 0 else q[::-1], ENDUIT)
            q = [V3((x + sx * .85, yb - .2, z0 + 1.22)), V3((x + sx * .85, yb + 1.9, z0 + 1.22)), V3((x, yb + 2.5, z0 + 1.85)), V3((x, yb - .2, z0 + 1.85))]; m.face(q if sx > 0 else q[::-1], TUILE, [(0, 0), (2.1, 0), (2.1, 1), (0, 1)] if sx > 0 else [(0, 1), (2.1, 1), (2.1, 0), (0, 0)])
        m.face([V3((x - .65, yb, z0 + 1.35)), V3((x + .65, yb, z0 + 1.35)), V3((x, yb, z0 + 1.82))], ENDUIT)
    if D:   # banc et treille
        m.box(-1.2, -P / 2 - .6, .42, .6, -P / 2 - .15, .48, pal('bois'))
        for x in (-1.0, .4): m.box(x - .05, -P / 2 - .55, 0, x + .05, -P / 2 - .2, .42, pal('bois'))
        feuillage(m, 1.9, -P / 2 - .12, 1.9, 1.2, .22, 1.0, 46, .55)
def maison(D):
    L, P, h, a = 10.5, 8, 5.5, 30; m = piece('c_maison' + ('' if D else '_loin'), 11.5, 9, 8.5); v = pal('volet_vert')
    soubassement(m, L, P); corps(m, L, P, h, ENDUIT, (3, 2), D, v, pal('blanc'), etages=2, portes=[(0, L / 2, 1.1, 2.25, v), (2, L / 2, 2.6, 2.3, pal('blanc'), 'baie')])
    pignons(m, L, P, h, a, ENDUIT); zf = toit2(m, L, P, h, a, TUILE, D); cheminee(m, 2.6, 1.0, zf - 1.3, zf + .8, ENDUIT)
    if D:
        for i, F in enumerate(facades(L, P)):   # chaînes d'angle
            for z in range(14): e = .42 if (z + i) % 2 else .26; pave(m, F, 0, e, z * .39 + .02, z * .39 + .37, 0, .025, PIERRE); pave(m, F, F.L - (.68 - e), F.L, z * .39 + .02, z * .39 + .37, 0, .025, PIERRE)
    # auvent d'entrée
    for x in (-1.3, 1.3): m.box(x - .07, -P / 2 - 1.5, 0, x + .07, -P / 2 - 1.36, 2.5, pal('bois'))
    m.face([V3((-1.6, -P / 2 - 1.75, 2.5)), V3((1.6, -P / 2 - 1.75, 2.5)), V3((1.6, -P / 2, 3.05)), V3((-1.6, -P / 2, 3.05))], TUILE, [(0, 0), (3.2, 0), (3.2, 1.8), (0, 1.8)])
    m.face([V3((-1.6, -P / 2, 2.97)), V3((1.6, -P / 2, 2.97)), V3((1.6, -P / 2 - 1.75, 2.42)), V3((-1.6, -P / 2 - 1.75, 2.42))], pal('bois_sombre')); m.box(-1.6, -P / 2 - 1.8, 2.4, 1.6, -P / 2 - 1.72, 2.54, pal('bois_sombre'))
def atelier_bois(D):
    """Maison contemporaine : bardage, zinc, grande baie, panneaux solaires et terrasse."""
    L, P, h, a = 12, 6.6, 3.1, 38; m = piece('c_maison_bois' + ('' if D else '_loin'), 13, 10, 7); n = pal('sombre')
    soubassement(m, L, P, pal('beton'), h=.1); corps(m, L, P, h, BARD, (3, 1), D, None, n, portes=[(0, 7.6, 5.4, 2.55, n, 'baie'), (0, 2.0, 1.05, 2.25, n)])
    k = math.tan(math.radians(a)); pignons(m, L, P, h, a, BARD); zf = toit2(m, L, P, h, a, ZINC, D, debord=.12, pignon=.12, rive=n)
    for sx, F in ((1, facades(L, P)[1]), (-1, facades(L, P)[3])):   # triangle vitré du pignon
        f = [F.p(P / 2 - 1.5, h + .35, .02), F.p(P / 2 + 1.5, h + .35, .02), F.p(P / 2, h + .35 + 1.5 * k, .02)]; m.face(f, VITRE, [(.02, .27), (.23, .27), (.125, .47)])
    c, s = math.cos(math.radians(a)), math.sin(math.radians(a))   # solaire sur le pan avant
    for i in range(6):
        for j in range(2):
            x = -5.2 + i * 1.75; t = .9 + j * 1.1; q = lambda xx, tt, d: V3((xx, -P / 2 - .12 + tt * c - d * s, h - .09 + .14 + tt * s + d * c))
            m.quad(q(x, t, .07), q(x + 1.68, t, .07), q(x + 1.68, t + 1.03, .07), q(x, t + 1.03, .07), pal('noir'))
            if D: m.quad(q(x + .82, t, .075), q(x + .86, t, .075), q(x + .86, t + 1.03, .075), q(x + .82, t + 1.03, .075), pal('gris'))
    m.box(-L / 2 + 3.4, -P / 2 - 3.2, -.6, L / 2, -P / 2 - .06, .12, pal('bois'), skip=('bas',))
    if D:
        for i in range(20): x = -L / 2 + 3.4 + i * .43; m.box(x, -P / 2 - 3.21, .12, x + .4, -P / 2 - .06, .145, pal('bois'))
        table(m, 2.6, -P / 2 - 1.7, .145)
def grange(D):
    L, P, h, a = 22, 11, 4.6, 27; m = piece('c_grange' + ('' if D else '_loin'), 23, 12, 8); s = pal('bois_sombre')
    soubassement(m, L, P, h=.9)
    for i, F in enumerate(facades(L, P)):
        o = [(8.2, 13.8, 0, 4.1, .3)] if i == 0 else [(3.6, 7.4, 0, 3.8, .3)] if i == 1 else []; hautes = [(u, u + 1.5, 3.2, 4.0, .12) for u in ((2, 5, 15.5, 18.5) if i % 2 == 0 else ())]
        mur_perce(m, F, 0, F.L, .9 if i in (2, 3) else 0, h, o + hautes, BARD, d=.02, pas=3 if D else 50)
        for q in hautes: vitrage(m, F, *q[:4], -.1)
        for q in o:   # grande ouverture : fond sombre, deux vantaux coulissants
            w = q[1] - q[0]; m.quad(F.p(q[0], 0, -2.6), F.p(q[1], 0, -2.6), F.p(q[1], q[3], -2.6), F.p(q[0], q[3], -2.6), pal('noir'))
            m.quad(F.p(q[0], .02, 0), F.p(q[1], .02, 0), F.p(q[1], .02, -2.6), F.p(q[0], .02, -2.6), pal('terre')); m.quad(F.p(q[1], q[3], -.3), F.p(q[0], q[3], -.3), F.p(q[0], q[3], -2.6), F.p(q[1], q[3], -2.6), pal('noir'))
            for u0 in (q[0] - w * .42, q[1] - w * .08):
                pave(m, F, u0, u0 + w / 2, .08, q[3] + .05, .06, .14, pal('volet_rouge'))
                if D:
                    for (z0, z1) in ((.1, .3), (q[3] - .2, q[3]), (q[3] / 2 - .1, q[3] / 2 + .1)): pave(m, F, u0 + .05, u0 + w / 2 - .05, z0, z1, .14, .17, pal('blanc'))
                    m.tube([F.p(u0 + .1, .3, .16), F.p(u0 + w / 2 - .1, q[3] / 2 - .1, .16)], .05, pal('blanc'), 4); m.tube([F.p(u0 + .1, q[3] - .2, .16), F.p(u0 + w / 2 - .1, q[3] / 2 + .1, .16)], .05, pal('blanc'), 4)
            pave(m, F, q[0] - w * .5, q[1] + w * .5, q[3] + .06, q[3] + .16, .02, .16, pal('sombre'))
            if D and i == 0:   # foin à l'intérieur
                for k in range(4): bo = V3(F.p(q[0] + .8 + k * 1.35, .65, -2.5)); botte(m, bo.x, bo.y, bo.z, .62, 1.1)
    pignons(m, L + .04, P, h, a, BARD); zf = toit2(m, L, P, h, a, ZINC, D, debord=.6, pignon=.5)
    if D:
        for x in (-6, 0, 6): m.box(x - .5, -.5, zf + .05, x + .5, .5, zf + .55, s, mt=ZINC); m.box(x - .6, -.6, zf + .55, x + .6, .6, zf + .63, ZINC)
def hangar(D):
    L, P, h = 18, 9, 4.4; m = piece('c_hangar' + ('' if D else '_loin'), 19, 10.5, 6); a = 9; k = math.tan(math.radians(a))
    for x in (-8.8, -2.95, 2.95, 8.8):
        for y in (-4.3, 4.3):
            z = h + k * (y + 4.3) * .5; m.box(x - .13, y - .13, -.8, x + .13, y + .13, z, pal('bois')); m.box(x - .25, y - .25, -.8, x + .25, y + .25, .3, pal('beton'))
        if D:
            for y, g in ((-4.3, 1), (4.3, -1)): m.tube([(x, y, h - .9), (x, y + g * .9, h + .05)], .07, pal('bois'), 5)
        m.box(x - .1, -4.9, h - .02, x + .1, 4.9, h + .2, pal('bois'))
    F = facades(L, 8.9)[2]; mur_perce(m, F, 0, L, 0, h, [], BARD, pas=3 if D else 50)
    q = lambda x, y, e: V3((x, y, h + .2 + k * (y + 5.2) * .5 + e)); m.quad(q(-9.4, -5.2, .1), q(9.4, -5.2, .1), q(9.4, 5.2, .1), q(-9.4, 5.2, .1), ZINC, [(0, 0), (18.8, 0), (18.8, 10.4), (0, 10.4)])
    m.quad(q(-9.4, 5.2, 0), q(9.4, 5.2, 0), q(9.4, -5.2, 0), q(-9.4, -5.2, 0), pal('gris')); m.box(-9.4, -5.25, h + .18, 9.4, -5.2, h + .34, pal('gris'))
    n = 0
    for r, (nb, z) in enumerate(((5, .62), (4, 1.7), (3, 2.78))):   # bottes empilées
        for i in range(nb):
            for y in ((1.3, 2.75) if D else (2.0,)): botte(m, -8.0 + r * .63 + i * 1.27, y, z, .62, 1.35 if D else 2.7, D)
def botte(m, x, y, z, r, L, D=True, g=0):
    """Botte ronde d'axe y, de y à y + L : spires apparentes en bout, foin inégal sur le tour, trois liens."""
    if not D: m.cyl((x, y, z), r, L, pal('paille'), n=8, axis='y'); return
    R = random.Random(g * 7 + int(x * 31 + z * 17 + y * 5)); n = 30; A = [math.tau * i / n for i in range(n)]; rr = [r * R.uniform(.955, 1.015) for _ in A]; p = lambda i, q, yy: V3((x + math.cos(A[i % n]) * rr[i % n] * q, yy, z + math.sin(A[i % n]) * rr[i % n] * q)); C = [R.choice(('paille', 'paille', 'paille_claire', 'paille_sombre')) for _ in A]
    Y = [y + .05, y + L * .27, y + L * .27 + .03, y + L * .5, y + L * .5 + .03, y + L * .73, y + L * .73 + .03, y + L - .05]
    for a, b in zip(Y[:-1], Y[1:]):
        for i in range(n): m.quad(p(i + 1, 1, a), p(i, 1, a), p(i, 1, b), p(i + 1, 1, b), pal('ficelle' if b - a < .04 else C[i]))
    Q = (1, .93, .8, .66, .52, .38, .22, 0)
    for e, s in ((y, -1), (y + L, 1)):
        for k, (q0, q1) in enumerate(zip(Q[:-1], Q[1:])):
            y0 = e - s * (.05 if k == 0 else .012 * (k % 2)); y1 = e - s * .012 * ((k + 1) % 2)
            for i in range(n):
                f = [p(i, q0, y0), p(i + 1, q0, y0), p(i + 1, q1, y1), p(i, q1, y1)]; f = f if q1 else f[:3]
                m.face(f if s < 0 else f[::-1], pal(('paille_claire', 'paille_sombre', 'paille')[(k + (i + k * 5) // 15) % 3]))
def pont_bois():
    """Travée de 2 m d'une passerelle de bois de 3 m de large (+X dans l'axe) ; dessus du platelage à z = 0,15."""
    m = piece('c_pont_bois', 2, 3, 1.3); b, s = pal('bois'), pal('bois_sombre'); R = random.Random(3)
    for k in range(11): x = -1 + k * 2 / 11; m.box(x + .008, -1.42 - R.uniform(0, .05), .095, x + 2 / 11 - .008, 1.42 + R.uniform(0, .05), .15 + R.uniform(-.006, .006), b if R.random() < .7 else s)
    for y in (-1.25, 1.25): m.tube([(-1.01, y, -.12), (1.01, y, -.12)], .19, s, 9)
    for sg in (-1, 1):
        y = sg * 1.38; m.tube([(0, y, -.25), (0, y, 1.12)], .07, b, 7); m.tube([(0, y, .1), (0, sg * 1.95, .02)], .045, s, 6); m.tube([(0, sg * 1.92, 0), (0, y, .72)], .045, s, 6)
        m.tube([(-1.01, y, 1.08), (1.01, y, 1.08)], .055, b, 7); m.tube([(-1.01, y, .62), (1.01, y, .62)], .045, b, 6); m.tube([(-1, y, .17), (0, y, 1.03)], .035, s, 5)
def une_botte():
    m = piece('c_botte', 1.5, 1.3, 1.5); botte(m, 0, -.62, .7, .75, 1.24, g=5)
def silos(D):
    m = piece('c_silos' + ('' if D else '_loin'), 12, 4.6, 11); n = 24 if D else 12
    for x, r, h in ((-4, 1.9, 7.6), (0, 1.9, 7.6), (4, 1.6, 6.2)):
        m.cyl((x, 0, -.8), r + .2, 1.0, pal('beton'), n=n); m.cyl((x, 0, .2), r, h, ZINC, n=n, caps=False); m.cyl((x, 0, .2 + h), r + .06, 1.25, ZINC, n=n, r2=.25, caps=True); m.cyl((x, 0, h + 1.4), .28, .3, pal('gris'), n=10)
        if D:
            for z in range(1, int(h)): m.cyl((x, 0, z + .2), r + .025, .07, pal('metal'), n=n, caps=False)
            for sx in (-.22, .22): m.tube([(x + sx, -r - .12, .3), (x + sx, -r - .12, h + .3)], .02, pal('sombre'), 4)
            for k in range(int(h / .3)): m.tube([(x - .22, -r - .12, .5 + k * .3), (x + .22, -r - .12, .5 + k * .3)], .014, pal('sombre'), 4)
    m.tube([(-4, 0, 9.35), (4, 0, 9.35)], .14, pal('metal'), 6); m.box(5.7, -.35, 0, 6.3, .35, 9.6, pal('gris')); m.tube([(6, 0, 9.5), (4, 0, 8.0)], .12, pal('metal'), 6)
    for x in (-4, 0): m.tube([(x, 0, 9.35), (x, 0, 9.0)], .12, pal('metal'), 6)
def chai(D):
    """Chai : long corps de pierre, arcades vitrées, tuiles, terrasse et tonneaux."""
    L, P, h, a = 26, 10, 4.4, 26; m = piece('c_chai' + ('' if D else '_loin'), 27, 15, 7.5); v = pal('volet_rouge'); soubassement(m, L, P, h=.12)
    for i, F in enumerate(facades(L, P)):
        ouv = []; n = 8 if i == 0 else 6 if i == 2 else 2
        for k in range(n): u = F.L * (k + .5) / n; ouv.append((u - 1.05, u + 1.05, .02, 3.1, .35) if i == 0 else (u - .6, u + .6, 1.9, 3.2, .28))
        mur_perce(m, F, 0, F.L, 0, h, ouv, PIERRE, pas=2.4 if D else 50)
        for k, o in enumerate(ouv):
            if i == 0 and k in (3, 4): porte(m, F, o[0], o[1], o[3], D, v, prof=.33)
            else: fenetre(m, F, o, D, pal('sombre'), None, prof=.3, nx=3 if i == 0 else 2, nz=3 if i == 0 else 1)
            if i == 0:   # arc : tympan sombre au-dessus de la baie
                c = (o[0] + o[1]) / 2; pts = [F.p(c + 1.05 * math.cos(t), 3.1 + .55 * math.sin(t), .012) for t in [math.pi * j / 8 for j in range(9)]]; m.face(pts, pal('sombre'))
                if D:
                    for j in range(9): t0, t1 = math.pi * j / 9, math.pi * (j + 1) / 9; A = [F.p(c + r * math.cos(t), 3.1 + r * .54 * math.sin(t), .05) for r, t in ((1.05, t0), (1.38, t0), (1.38, t1), (1.05, t1))]; m.face(A, pal('blanc') if j == 4 else pal('beton'))
    pignons(m, L, P, h, a, PIERRE); zf = toit2(m, L, P, h, a, TUILE, D, debord=.6)
    m.box(-L / 2, -P / 2 - 4.5, -1.4, L / 2, -P / 2 - .06, .08, pal('beton'), skip=('bas',))
    if D:
        for x in (-10.5, -7.2, 7.2, 10.5): table(m, x, -P / 2 - 2.6, .08)
        for x, y in ((-3.4, -.7), (-2.7, -.7), (-3.05, -1.3), (3.2, -.7)): tonneau(m, x, -P / 2 + y, .08)
def chalet(D):
    L, P, h, a = 9, 7.5, 5.0, 34; m = piece('c_chalet' + ('' if D else '_loin'), 10.5, 10, 8.5); b = pal('bois_sombre'); soubassement(m, L, P, h=2.3, d=.12)
    for i, F in enumerate(facades(L, P)):
        bas = [(1.2, 2.3, .02, 2.1, .3), (4.2, 7.6, .5, 1.9, .3)] if i == 0 else [(F.L / 2 - .5, F.L / 2 + .5, 1.0, 1.9, .3)] if i != 2 else []
        for q in bas:   # percements feints du soubassement
            if q[2] < .1: pave(m, F, q[0], q[1], 0, q[3], .1, .17, pal('volet_rouge'))
            else:
                vitrage(m, F, *q[:4], .135)
                if D:
                    for (a0, b0, c0, d0) in ((q[0] - .08, q[0], q[2] - .08, q[3] + .08), (q[1], q[1] + .08, q[2] - .08, q[3] + .08), (q[0], q[1], q[2] - .08, q[2]), (q[0], q[1], q[3], q[3] + .08)): pave(m, F, a0, b0, c0, d0, .1, .2, b)
        n = 3 if i % 2 == 0 else 2; ouv = [(F.L * (k + .5) / n - .55, F.L * (k + .5) / n + .55, 2.6 if i == 0 else 3.2, 4.5, .15) for k in range(n)]
        mur_perce(m, F, 0, F.L, 2.3, h, ouv, BARD, pas=2.4 if D else 50)
        for o in ouv: fenetre(m, F, o, D, pal('blanc'), pal('volet_vert') if i % 2 == 0 and i else None, prof=.12)
        if D:
            for u in (0, F.L): pave(m, F, max(0, u - .12), min(F.L, u + .12), 2.3, h, 0, .06, b)
    pignons(m, L, P, h, a, BARD); zf = toit2(m, L, P, h, a, ZINC, D, debord=1.1, pignon=1.0, ep=.2); cheminee(m, 2, 1.2, zf - 1.4, zf + .9)
    m.box(-L / 2 - .5, -P / 2 - 1.5, 2.25, L / 2 + .5, -P / 2, 2.42, pal('bois'))   # balcon
    for x in (-4.4, 0, 4.4): m.box(x - .09, -P / 2 - 1.42, -.6, x + .09, -P / 2 - 1.24, 5.1 if abs(x) > 1 else 3.4, b)
    m.box(-L / 2 - .45, -P / 2 - 1.42, 3.35, L / 2 + .45, -P / 2 - 1.3, 3.43, b)
    if D:
        for k in range(48): x = -L / 2 - .4 + k * .205; m.box(x - .045, -P / 2 - 1.39, 2.42, x + .045, -P / 2 - 1.35, 3.35, pal('bois'))
        buches(m, 3.0, P / 2 + .55, 0)
def cabane_lac(D):
    """Cabane sur pilotis : plancher à z = 1,2 au-dessus de la rive, passerelle vers +Y, ponton vers −Y (le lac)."""
    m = piece('c_cabane_lac' + ('' if D else '_loin'), 8, 9, 5.5); w = pal('bois'); L, P, z0, h, a = 5.4, 4.6, 1.2, 2.5, 30
    m.box(-3.9, -4.6, z0 - .16, 3.9, 3.4, z0, w)
    for x in (-3.6, 0, 3.6):
        for y in (-4.3, -.5, 3.1): m.cyl((x, y, -3.4), .13, 3.4 + z0 - .16, pal('bois_sombre'), n=7, caps=False)
    if D:
        for k in range(26): y = -4.6 + k * .308; m.box(-3.9, y, z0, 3.9, y + .285, z0 + .025, w)
    T = Maillage('t');
    for i, F in enumerate(facades(L, P)):
        ouv = [(.7, 4.7, .05, 2.2, .12)] if i == 0 else [(F.L / 2 - .5, F.L / 2 + .5, .02, 2.1, .12)] if i == 2 else [(F.L / 2 - .7, F.L / 2 + .7, .9, 2.0, .12)]
        mur_perce(T, F, 0, F.L, 0, h, ouv, BARD, pas=2.4 if D else 50)
        for o in ouv:
            if i == 2: porte(T, F, o[0], o[1], o[3], D, pal('volet_bleu'), prof=.12)
            else: fenetre(T, F, o, D, pal('sombre'), None, prof=.1, nx=4 if i == 0 else 2, nz=1)
    pignons(T, L, P, h, a, BARD); zf = toit2(T, L, P, h, a, ZINC, D, debord=.9, pignon=.7); T.cyl((1.6, .9, zf - 1), .1, 1.7, pal('sombre'), n=8)
    from mathutils import Matrix
    m.extend(T, Matrix.Translation((0, .6, z0 + .02)))
    if D:
        for x in (-3.8, 3.8):
            for y in (-4.5, -2.5, -.5, 1.5, 3.3): m.box(x - .04, y - .04, z0, x + .04, y + .04, z0 + 1.0, w)
            for z in (.5, .97): m.tube([(x, -4.5, z0 + z), (x, 3.3, z0 + z)], .025 if z < .9 else .035, w, 5)
        for x in (-2.2, -1.0): fauteuil(m, x, -3.2, z0 + .025)
    m.box(-.75, -11.0, .32, .75, -4.6, .44, w)   # ponton bas
    for y in (-10.8, -7.8):
        for x in (-.7, .7): m.cyl((x, y, -3.4), .1, 4.2, pal('bois_sombre'), n=6)
    for k in range(4): m.box(-.6, -4.9 - .28 * k, z0 - .2 - k * .19, .6, -4.6 - .28 * k, z0 - .14 - k * .19, w)
    for y0, y1, zz in ((3.4, 8.0, z0 - .16),): m.quad((-.75, y0, z0), (.75, y0, z0), (.75, y1, .1), (-.75, y1, .1), w); m.quad((-.75, y1, 0), (.75, y1, 0), (.75, y0, z0 - .12), (-.75, y0, z0 - .12), w)

# ---------------------------------------------------------------- serre
def feuillage(m, cx, cy, cz, rx, ry, rz, n, t, r=random.Random(3)):
    for i in range(n):
        z = -.6 + 1.6 * (i + .5) / n; a = i * 2.39996; q = math.sqrt(max(0, 1 - z * z)); k = r.uniform(.6, 1)
        c = V3((cx + rx * q * math.cos(a) * k, cy + ry * q * math.sin(a) * k, cz + rz * z * k)); nr = V3((math.cos(a) * q + r.uniform(-.5, .5), math.sin(a) * q + r.uniform(-.5, .5), z + r.uniform(0, .6))).normalized()
        u = nr.cross(V3((0, 0, 1))); u = u.normalized() if u.length > 1e-3 else V3((1, 0, 0)); v = nr.cross(u); s = t * r.uniform(.7, 1.2) / 2; g = r.randrange(4); u0, v0 = (g % 2) * .5, (g // 2) * .5
        m.quad(c - u * s - v * s, c + u * s - v * s, c + u * s + v * s, c - u * s + v * s, FEU, [(u0, v0), (u0 + .5, v0), (u0 + .5, v0 + .5), (u0, v0 + .5)])
def serre(D):
    L, R = 40, 6.2; m = piece('c_serre' + ('' if D else '_loin'), 41, 12.6, 5.2); n = 14 if D else 8; H = 4.9; g = pal('metal'); r = random.Random(9)
    prof = lambda t, d=0.0: V3((0, -(R + d) * math.cos(t) * (1.0 if True else 0), (H + d) * math.sin(t) ** .82))
    T = [math.pi * i / n for i in range(n + 1)]
    for i in range(n):
        A, B = prof(T[i]), prof(T[i + 1]); m.quad(A + V3((-L / 2, 0, 0)), A + V3((L / 2, 0, 0)), B + V3((L / 2, 0, 0)), B + V3((-L / 2, 0, 0)), FILM)
    for sx in (-1, 1): f = [prof(t) + V3((sx * L / 2, 0, 0)) for t in T]; m.face(f if sx > 0 else f[::-1], FILM)
    pas = 2.0 if D else 8.0
    for k in range(int(L / pas) + 1):
        x = -L / 2 + k * pas; P = [prof(t, .03) + V3((x, 0, 0)) for t in T]; m.tube(P, .045 if D else .09, g, 5 if D else 3)
    for sy in (-1, 1): m.box(-L / 2, sy * R - .05, -.6, L / 2, sy * R + .05, .35, pal('bois_sombre'))
    if D:
        m.tube([(-L / 2, 0, H + .02), (L / 2, 0, H + .02)], .04, g, 5)
        for sx in (-1, 1):
            x = sx * L / 2; m.box(x - .04, -1.35, 0, x + .04, -1.27, 2.7, g); m.box(x - .04, 1.27, 0, x + .04, 1.35, 2.7, g); m.box(x - .04, -1.35, 2.62, x + .04, 1.35, 2.7, g); m.box(x - .03, -1.3, .05, x + .03, 1.3, 1.0, pal('blanc')); m.box(x - .04, -.03, 0, x + .04, .03, 2.65, g)
    m.box(-L / 2 + .1, -R + .2, .01, L / 2 - .1, R - .2, .05, pal('terre'), skip=('bas',))
    for i, y in enumerate((-4.3, -2.6, -.95, .95, 2.6, 4.3)):   # rangs : tomates palissées au centre, salades sur les bords
        haut = abs(y) < 3
        m.box(-L / 2 + 1.6, y - .42, .02, L / 2 - 1.6, y + .42, .22, pal('terre'), skip=('bas',))
        for k in range(30 if D else 10):
            x = -L / 2 + 2 + (k + .5) * (L - 4) / (30 if D else 10); q = 5 if D else 2
            if haut: feuillage(m, x, y, 1.15, .65 if D else 1.9, .34, .95, 9 if D else 3, .85 if D else 1.9, r)
            else: feuillage(m, x, y, .34, .6 if D else 1.8, .36, .2, 5 if D else 2, .6 if D else 1.3, r)
            if haut and D:
                for j in range(3): m.cyl((x + r.uniform(-.5, .5), y + r.choice((-.36, .36)), r.uniform(.5, 1.5)), .045, .08, pal('tomate'), n=5)

# ---------------------------------------------------------------- mobilier et engins
def table(m, x, y, z):
    w = pal('bois'); m.box(x - .9, y - .38, z + .7, x + .9, y + .38, z + .76, w)
    for s in (-1, 1): m.box(x - .9, y + s * .72 - .13, z + .42, x + .9, y + s * .72 + .13, z + .47, w); m.tube([(x + s * .65, y - .75, z + .42), (x + s * .65, y + .75, z + .42)], .035, w, 4); m.tube([(x + s * .65, y - .6, z), (x + s * .65, y - .22, z + .7)], .035, w, 4); m.tube([(x + s * .65, y + .6, z), (x + s * .65, y + .22, z + .7)], .035, w, 4)
def fauteuil(m, x, y, z):
    w = pal('blanc'); m.box(x - .3, y - .3, z + .32, x + .3, y + .25, z + .37, w); m.quad((x - .3, y + .22, z + .34), (x + .3, y + .22, z + .34), (x + .3, y + .52, z + 1.0), (x - .3, y + .52, z + 1.0), w); m.quad((x - .3, y + .56, z + 1.0), (x + .3, y + .56, z + 1.0), (x + .3, y + .27, z + .34), (x - .3, y + .27, z + .34), w)
    for s in (-1, 1): m.box(x + s * .36 - .06, y - .32, z + .54, x + s * .36 + .06, y + .34, z + .58, w); m.box(x + s * .33 - .03, y - .3, z, x + s * .33 + .03, y - .22, z + .54, w); m.box(x + s * .33 - .03, y + .2, z, x + s * .33 + .03, y + .28, z + .54, w)
def tonneau(m, x, y, z):
    R = (.24, .3, .32, .3, .24); H = .88
    for i in range(4): m.cyl((x, y, z + i * H / 4), R[i], H / 4, pal('bois'), n=14, r2=R[i + 1], caps=False)
    m.cyl((x, y, z + H - .03), .235, .01, pal('bois_sombre'), n=14)
    for f in (.08, .3, .7, .92): i = min(3, int(f * 4)); q = f * 4 - i; r = R[i] + (R[i + 1] - R[i]) * q + .008; m.cyl((x, y, z + f * H - .02), r, .04, pal('sombre'), n=14, caps=False)
def buches(m, x, y, z, L=3.0, H=1.25):
    r = random.Random(4); R = .095
    for j in range(int(H / (R * 1.75))):
        for i in range(int(L / (R * 2)) - (j % 2)): m.cyl((x - L / 2 + R + i * 2 * R + (j % 2) * R, y - .25, z + R + j * R * 1.75), R * r.uniform(.8, 1), .5, pal('bois' if r.random() < .7 else 'bois_sombre'), n=6, axis='y')
def props():
    m = piece('c_table', 1.8, 1.7, .8); table(m, 0, 0, 0)
    m = piece('c_tonneaux', 1.9, 1.3, .9); [tonneau(m, x, y, 0) for x, y in ((-.6, -.3), (.08, -.32), (-.26, .3), (.62, .2))]
    m = piece('c_buches', 3.0, .6, 1.3); buches(m, 0, 0, 0); m.box(-1.6, -.3, 0, -1.5, .3, 1.4, pal('bois_sombre')); m.box(1.5, -.3, 0, 1.6, .3, 1.4, pal('bois_sombre'))
    m = piece('c_ruches', 4.2, .7, 1.0)
    for i, c in enumerate(('blanc', 'volet_bleu', 'jaune', 'blanc', 'volet_vert')): x = -1.7 + i * .85; m.box(x - .3, -.28, .0, x + .3, .28, .22, pal('bois_sombre')); m.box(x - .25, -.25, .22, x + .25, .25, .52, pal(c)); m.box(x - .25, -.25, .54, x + .25, .25, .8 if i % 2 else .7, pal(c)); m.box(x - .29, -.29, .8 if i % 2 else .7, x + .29, .29, .86 if i % 2 else .76, ZINC); m.box(x - .12, -.27, .25, x + .12, -.25, .28, pal('noir'))
    m = piece('c_caisses', 1.8, 1.2, 1.3); r = random.Random(2)
    for (x, y, z) in ((-.5, -.2, 0), (-.5, -.2, .34), (-.5, -.2, .68), (.2, -.1, 0), (.2, -.1, .34), (.75, .2, 0)):
        for (a, b, c, d) in ((-.3, .3, -.2, -.18), (-.3, .3, .18, .2), (-.3, -.28, -.2, .2), (.28, .3, -.2, .2)):
            for k in (0, .16): m.box(x + a, y + c, z + .02 + k, x + b, y + d, z + .15 + k, pal('bois'))
        cc = pal(r.choice(('tomate', 'jaune', 'vert'))); [m.cyl((x + r.uniform(-.24, .24), y + r.uniform(-.14, .14), z + .2 + r.uniform(0, .05)), .055, .08, cc, n=6) for _ in range(16)]; m.box(x - .28, y - .18, z + .02, x + .28, y + .18, z + .2, cc)
    m = piece('c_puits', 2.0, 2.0, 3.0); m.cyl((0, 0, -.5), .95, 1.35, PIERRE, n=18, caps=False); m.cyl((0, 0, -.5), .7, 1.3, pal('noir'), n=18);
    for i in range(18): a0, a1 = i * math.pi / 9, (i + 1) * math.pi / 9; m.quad(*[(r * math.cos(a), r * math.sin(a), .85) for r, a in ((.68, a0), (1.02, a0), (1.02, a1), (.68, a1))], pal('beton'))
    for s in (-1, 1): m.box(s * .85 - .07, -.07, .8, s * .85 + .07, .07, 2.35, pal('bois_sombre'))
    m.tube([(-.95, 0, 1.75), (.95, 0, 1.75)], .07, pal('bois'), 7); m.tube([(0, 0, 1.7), (0, 0, 1.05)], .015, pal('toile'), 4); m.cyl((0, 0, .82), .15, .26, pal('gris'), n=10)
    for s in (-1, 1): f = [V3((-1.2, s * .95, 2.2)), V3((1.2, s * .95, 2.2)), V3((1.2, 0, 2.85)), V3((-1.2, 0, 2.85))]; u = [(0, 0), (2.4, 0), (2.4, 1.15), (0, 1.15)]; m.face(f if s < 0 else f[::-1], TUILE, u if s < 0 else u[::-1]); g = [p - V3((0, 0, .06)) for p in f]; m.face(g[::-1] if s < 0 else g, pal('bois_sombre'))
    m = piece('c_tente', 3.0, 2.4, 1.7)
    for s in (-1, 1): f = [V3((-1.5, s * 1.15, 0)), V3((1.5, s * 1.15, 0)), V3((1.4, 0, 1.6)), V3((-1.4, 0, 1.6))]; m.face(f if s < 0 else f[::-1], pal('toile')); m.tube([(-1.5, s * 1.2, 0), (-1.42, 0, 1.66)], .02, pal('metal'), 4); m.tube([(1.5, s * 1.2, 0), (1.42, 0, 1.66)], .02, pal('metal'), 4)
    m.face([V3((1.48, -1.1, 0)), V3((1.48, 1.1, 0)), V3((1.39, 0, 1.55))], pal('toile_bleue')); m.face([V3((-1.48, 1.1, 0)), V3((-1.48, -1.1, 0)), V3((-1.39, 0, 1.55))], pal('noir'))
    m = piece('c_panneau', .9, .2, 2.3); m.box(-.06, -.06, -.5, .06, .06, 2.3, pal('bois_sombre'))
    for z, s, c in ((1.95, 1, 'bois'), (1.65, -1, 'bois'), (1.35, 1, 'volet_vert')): m.box(min(0, s * .85) - (.05 if s > 0 else 0), -.1, z, max(0, s * .85) + (.05 if s < 0 else 0), -.06, z + .2, pal(c))
def pneu(m, x, y, r, l):
    """Roue crantée, axe Y, extérieur du côté de y."""
    s = 1 if y > 0 else -1; m.cyl((x, y - l / 2, r), r * .94, l, pal('pneu'), n=20, axis='y'); m.cyl((x, y + s * (l / 2 - .02) - (0 if s > 0 else .03), r), r * .55, .05, pal('jante'), n=16, axis='y'); m.cyl((x, y + s * (l / 2 + .02) - (0 if s > 0 else .04), r), r * .2, .06, pal('sombre'), n=10, axis='y')
    for k in range(18):
        a = k * math.pi / 9
        for g in (-1, 1):
            b = a + (0 if g > 0 else math.pi / 18); c0, c1 = V3((x + r * .93 * math.cos(b), y, r + r * .93 * math.sin(b))), V3((x + r * math.cos(b + .1), y + g * l / 2, r + r * math.sin(b + .1))); d = V3((math.cos(b), 0, math.sin(b))) * .035
            m.tube([c0 + d * .5, c1 + d * .2], .035, pal('pneu'), 4)
def tracteur():
    m = piece('c_tracteur', 4.4, 2.3, 2.9); v = pal('engin'); s = pal('sombre')
    for y in (-.85, .85): pneu(m, -.95, y, .85, .5); pneu(m, 1.45, y * .95, .55, .36)
    m.box(-1.3, -.38, .7, 1.7, .38, 1.05, s); m.tube([(1.45, -.8, .55), (1.45, .8, .55)], .07, s, 6)
    P = [(.15, .43, 1.05, 1.62), (.9, .42, 1.05, 1.6), (1.6, .38, 1.02, 1.5), (1.95, .3, .98, 1.32)]   # capot
    for (x0, w0, a0, b0), (x1, w1, a1, b1) in zip(P[:-1], P[1:]):
        A = [(x0, -w0, a0), (x0, -w0, b0 - .12), (x0, -w0 + .12, b0), (x0, w0 - .12, b0), (x0, w0, b0 - .12), (x0, w0, a0)]; B = [(x1, -w1, a1), (x1, -w1, b1 - .12), (x1, -w1 + .12, b1), (x1, w1 - .12, b1), (x1, w1, b1 - .12), (x1, w1, a1)]
        for i in range(5): m.quad(A[i], A[i + 1], B[i + 1], B[i], v)
    m.box(1.94, -.26, 1.0, 1.98, .26, 1.28, s); [m.box(1.9, y - .07, 1.3, 1.97, y + .07, 1.38, pal('blanc')) for y in (-.2, .2)]; m.box(1.7, -.3, .55, 2.15, .3, .95, s)
    for y in (-.4, .4): m.box(.35, y - .02 - .01, 1.12, 1.5, y + .04 - .01, 1.2, s)
    m.tube([(1.1, -.3, 1.55), (1.1, -.3, 2.35), (1.05, -.3, 2.5)], .05, s, 7)
    for y in (-1, 1):   # ailes
        for k in range(8): a0, a1 = math.pi * (.05 + k * .115), math.pi * (.05 + (k + 1) * .115); q = lambda a, yy: V3((-.95 + 1.0 * math.cos(a), yy, .85 + 1.0 * math.sin(a))); f = [q(a0, y * .5), q(a1, y * .5), q(a1, y * 1.12), q(a0, y * 1.12)]; m.face(f if y > 0 else f[::-1], v); m.face([p - V3((0, 0, .03)) for p in (f[::-1] if y > 0 else f)], s)
    zb, zt = 1.35, 2.72; C = [(-1.35, -.62), (.15, -.62), (.15, .62), (-1.35, .62)]; H = [(-1.25, -.58), (-.05, -.58), (-.05, .58), (-1.25, .58)]
    m.box(-1.4, -.66, 1.0, .18, .66, zb, v); m.box(-1.38, -.7, zt, .1, .7, zt + .12, v)
    for (a, b), (c, d) in zip(C, H): m.tube([(a, b, zb), (c, d, zt)], .04, s, 5)
    for i in range(4): j = (i + 1) % 4; m.quad((*C[i], zb), (*C[j], zb), (*H[j], zt), (*H[i], zt), 'camp_verre')
    m.box(-1.05, -.25, 1.35, -.6, .25, 1.5, s); m.box(-1.15, -.25, 1.4, -1.02, .25, 2.0, s); m.tube([(0, 0, 1.4), (-.25, 0, 1.85)], .03, s, 5)
    for y in (-.45, .45): m.tube([(-1.35, y, .8), (-2.05, y * 1.05, .55)], .05, s, 5)
    m.cyl((-.6, .55, zt + .12), .06, .14, pal('orange'), n=8)
def remorque():
    m = piece('c_remorque', 5.6, 2.3, 2.6); s = pal('sombre')
    for x in (-1.3, -.4):
        for y in (-.98, .98): pneu(m, x, y, .45, .3)
    m.box(-2.6, -1.1, .92, 2.2, 1.1, 1.04, pal('bois')); m.box(-2.6, -.5, .72, 2.2, -.38, .92, s); m.box(-2.6, .38, .72, 2.2, .5, .92, s); m.tube([(2.2, -.45, .8), (3.1, 0, .55)], .05, s, 5); m.tube([(2.2, .45, .8), (3.1, 0, .55)], .05, s, 5)
    for x in (-2.58, 2.14): m.box(x, -1.1, 1.04, x + .06, 1.1, 1.7, pal('volet_rouge'))
    for i in range(3):
        for y in (-.53, .53): botte(m, -2.3 + i * 1.42, y - .5, 1.66, .62, 1.0)
        if i < 2: botte(m, -1.6 + i * 1.42, -.6, 2.7, .62, 1.2)

# ---------------------------------------------------------------- bêtes : anneaux lissés
def loft(m, A, n, mm):
    """A : anneaux (centre, axe a, axe b) reliés entre eux ; les bouts sont fermés."""
    R = [[V3(c) + V3(a) * math.cos(2 * math.pi * i / n) + V3(b) * math.sin(2 * math.pi * i / n) for i in range(n)] for c, a, b in A]
    for k, (P, Q) in enumerate(zip(R[:-1], R[1:])):
        c = mm[k] if isinstance(mm, list) else mm
        for i in range(n): j = (i + 1) % n; m.quad(P[i], P[j], Q[j], Q[i], c((P[i] + Q[j]) / 2) if callable(c) else c)
    b = [mm[i] if isinstance(mm, list) else mm(V3(A[i][0])) if callable(mm) else mm for i in (0, -1)]; m.face(R[0][::-1], b[0]); m.face(R[-1], b[1])
def corps_bete(m, S, n, mm):
    if callable(mm): n = 26; k = 5; S = [tuple(a + (b - a) * j / k for a, b in zip(P, Q)) for P, Q in zip(S[:-1], S[1:]) for j in range(k)] + [S[-1]]   # robe tachetée : mailles fines
    loft(m, [((x, 0, z), (0, w, 0), (0, 0, h)) for x, z, w, h in S], n, mm)   # le long de +X
def patte(m, x, y, P, mm, sab): loft(m, [((x + dx, y, z), (0, r, 0), (r * .95, 0, 0)) if False else ((x + dx, y, z), (r * 1.1, 0, 0), (0, -r * .85, 0)) for dx, z, r in P], 7, [mm] * (len(P) - 2) + [sab])
def vache(nom, robe, tache, broute):
    m = piece(nom, 2.4, .8, 1.5, True); r, t, s = pal(robe), pal(tache), pal('sabot')
    corps_bete(m, [(-1.0, 1.12, .12, .16), (-.93, 1.08, .26, .28), (-.7, 1.03, .33, .35), (-.3, .98, .37, .39), (.1, .98, .38, .4), (.45, 1.0, .33, .38), (.68, 1.06, .24, .33), (.8, 1.1, .15, .24)], 14, lambda p: t if noise.noise(p * 1.9 + V3((len(nom) * 3.7, 1.3, .4))) > .06 else r)
    if broute: C = [((.6, 0, 1.14), .2, .27, -.35), ((.85, 0, .98), .15, .21, -.8), ((1.08, 0, .66), .12, .16, -1.1), ((1.2, 0, .44), .125, .15, -1.15), ((1.29, 0, .22), .085, .1, -1.15), ((1.33, 0, .1), .08, .075, -1.15)]
    else: C = [((.6, 0, 1.14), .2, .27, .3), ((.88, 0, 1.3), .15, .2, .4), ((1.05, 0, 1.4), .125, .17, .1), ((1.2, 0, 1.4), .13, .15, -.35), ((1.42, 0, 1.28), .09, .1, -.45), ((1.53, 0, 1.22), .08, .075, -.45)]
    loft(m, [(c, (0, w, 0), (-math.sin(a) * h, 0, math.cos(a) * h)) for c, w, h, a in C], 10, [r, r, r, t, pal('chair')])
    c = V3(C[3][0]); d = V3((math.cos(C[3][3]), 0, math.sin(C[3][3]))); u = V3((-d.z, 0, d.x))
    for g in (-1, 1): m.tube([c + V3((0, g * .1, 0)) + u * .1 - d * .08, c + V3((0, g * .3, 0)) + u * .08 - d * .1], .035, r, 5); m.tube([c + V3((0, g * .07, 0)) + u * .13 - d * .07, c + V3((0, g * .16, 0)) + u * .22 - d * .06], .02, pal('laine'), 5)
    for x, y, a in ((.52, .2, 1), (.5, -.2, 1), (-.72, .21, 0), (-.76, -.21, 0)): patte(m, x, y, [(0, .95, .13), (0 if a else -.03, .7, .1), (.0 if a else -.07, .45, .065), (0 if a else -.03, .16, .05), (.01, .07, .062), (.02, 0, .066)], r, s)
    m.cyl((-.42, 0, .5), .1, .14, pal('chair'), n=8, r2=.16); m.tube([(-1.0, 0, 1.2), (-1.09, 0, .95), (-1.08, 0, .62)], .022, r, 5); m.tube([(-1.08, 0, .64), (-1.07, 0, .45)], .045, t, 5)
def mouton(broute):
    m = piece('c_mouton' + ('_broute' if broute else ''), 1.2, .5, .85, True); l, f, s = pal('laine'), pal('robe_noire'), pal('sabot')
    corps_bete(m, [(-.5, .62, .1, .12), (-.45, .6, .2, .21), (-.25, .58, .26, .26), (.05, .57, .27, .27), (.3, .6, .24, .25), (.44, .64, .14, .18)], 12, l)
    C = [((.36, 0, .68), .13, .15, -.3), ((.52, 0, .55), .09, .11, -1.0), ((.62, 0, .32), .075, .09, -1.1), ((.68, 0, .1), .045, .05, -1.1)] if broute else [((.36, 0, .7), .13, .15, .5), ((.48, 0, .86), .09, .11, .3), ((.6, 0, .88), .075, .09, -.4), ((.76, 0, .8), .045, .05, -.5)]
    loft(m, [(c, (0, w, 0), (-math.sin(a) * h, 0, math.cos(a) * h)) for c, w, h, a in C], 8, [l, f, f]); c = V3(C[2][0])
    for g in (-1, 1): m.tube([c + V3((-.02, g * .05, .05)), c + V3((-.05, g * .17, .03))], .025, f, 5)
    for x in (.28, -.33):
        for y in (.13, -.13): patte(m, x, y, [(0, .45, .055), (0, .22, .032), (0, .05, .03), (0, 0, .035)], f, s)
def cheval():
    m = piece('c_cheval', 2.4, .6, 1.9, True); r, n, s = pal('robe_brune'), pal('robe_noire'), pal('sabot')
    corps_bete(m, [(-.86, 1.2, .1, .14), (-.78, 1.2, .24, .27), (-.5, 1.18, .29, .31), (-.1, 1.14, .28, .3), (.3, 1.15, .28, .32), (.56, 1.2, .2, .3), (.66, 1.24, .12, .2)], 14, r)
    C = [((.42, 0, 1.28), .17, .28, .75), ((.68, 0, 1.52), .12, .22, .85), ((.88, 0, 1.76), .09, .16, .7), ((1.0, 0, 1.86), .09, .14, -.3), ((1.2, 0, 1.76), .075, .11, -.6), ((1.38, 0, 1.63), .055, .065, -.6)]
    loft(m, [(c, (0, w, 0), (-math.sin(a) * h, 0, math.cos(a) * h)) for c, w, h, a in C], 10, r)
    for g in (-1, 1): m.tube([(.95, g * .05, 1.94), (.97, g * .07, 2.07)], .028, r, 5)
    for i in range(7): t = i / 6; m.box(.36 + .54 * t - .08, -.03, 1.52 + .4 * t - .12, .36 + .54 * t + .06, .03, 1.52 + .4 * t + .05, n)
    for x, y, a in ((.46, .15, 1), (.42, -.15, 1), (-.62, .16, 0), (-.68, -.16, 0)): patte(m, x, y, [(0, 1.1, .13), (0 if a else -.05, .8, .085), (.01 if a else -.1, .52, .055), (0 if a else -.05, .2, .038), (.02, .09, .05), (.05, 0, .062)], r, s)
    m.tube([(-.84, 0, 1.3), (-1.0, 0, 1.15), (-1.02, 0, .6)], .06, n, 6)

# ---------------------------------------------------------------- textures
def textures(n=1024):
    """pierre (3 m), tuile (2 m), bardage (2,4 m), zinc (3 m), enduit (3 m) ; raccordables, couleur et relief."""
    f = np.fft.fftfreq(n) * n; FX, FY = np.meshgrid(f, f); K = np.hypot(FX, FY); yy, xx = np.mgrid[0:n, 0:n] / n
    def filtre(gr, H): b = np.fft.ifft2(np.fft.fft2(np.random.default_rng(gr).normal(size=(n, n))) * H).real; return np.clip(.5 + (b - b.mean()) / b.std() / 5, 0, 1)
    bruit = lambda lo, hi, gr: filtre(gr, np.exp(-(K / hi) ** 2) * (1 - np.exp(-(K / lo) ** 2)))
    def ecrire(nom, coul, h, force):
        gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * force; gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * force; l = np.sqrt(gx * gx + gy * gy + 1)
        for suf, a, esp in (('_c', np.clip(coul, 0, 1), 'sRGB'), ('_n', np.dstack([-gx / l, -gy / l, 1 / l]) * .5 + .5, 'Non-Color')):
            im = bpy.data.images.new(nom + suf, n, n); im.colorspace_settings.name = esp; px = np.ones((n, n, 4), np.float32); px[..., :3] = a; im.pixels.foreach_set(px.ravel()); im.filepath_raw = os.path.join(OUTDIR, nom + suf + '.webp'); im.file_format = 'WEBP'; im.save(quality=88)
    g = np.random.default_rng(12); C = lambda v, c: np.dstack([v * k for k in c])
    # pierre : assises irrégulières, moellons de largeurs variées, arêtes émoussées
    wx, wy = (bruit(2, 14, 1) - .5) * .022, (bruit(2, 14, 2) - .5) * .022; X, Y = (xx + wx) % 1, (yy + wy) % 1; h = np.zeros((n, n)); ton = np.zeros((n, n)); chaud = np.zeros((n, n)); ass = g.uniform(.7, 1.35, 15); ass = np.concatenate([[0], np.cumsum(ass) / ass.sum()])
    for i in range(15):
        y0, y1 = ass[i], ass[i + 1]; M = (Y >= y0) & (Y < y1); c = g.uniform(.6, 1.8, g.integers(8, 12)); c = np.concatenate([[0], np.cumsum(c) / c.sum()]); d = g.uniform(); u = (X + d) % 1
        for a, b in zip(c[:-1], c[1:]):
            Q = M & (u >= a) & (u < b); e = np.minimum(np.minimum(u - a, b - u), np.minimum(Y - y0, y1 - Y))[Q]; s = np.clip(e / .012, 0, 1); h[Q] = s ** .5 * g.uniform(.75, 1); ton[Q] = g.uniform(.72, 1.12); chaud[Q] = g.uniform(-.05, .07)
    gr = bruit(20, 180, 3); tac = bruit(2, 12, 4); J = np.clip(h * 2.2 - .35, 0, 1); v = .62 * ton * (.8 + .4 * gr) * (.85 + .3 * tac); col = np.dstack([v * (1.03 + chaud), v * (.95 + chaud * .3), v * (.82 - chaud * .6)]); mor = C(.60 * (.85 + .3 * gr), (1, .95, .85))
    ecrire('pierre', col * J[..., None] + mor * (1 - J[..., None]), h * .8 + gr * .16, 7)
    # tuiles canal : 10 colonnes, 6 rangs
    a, b = 10, 6; i, k = np.floor(xx * a).astype(int), np.floor(yy * b).astype(int); u, v = xx * a % 1, yy * b % 1; ton = g.uniform(.84, 1.10, (b, a))[k, i]; ro = g.uniform(-.03, .05, (b, a))[k, i]; dos = np.sqrt(np.clip(1 - ((u - .5) / .36) ** 2, 0, 1)); creux = np.clip(1 - np.abs(u - .5) / .5, 0, 1); hh = np.maximum(dos, .22 * (1 - creux)) * (1 - .22 * v)
    omb = (.42 + .58 * np.clip(dos * 1.6, 0, 1)) * (1 - .45 * np.exp(-((v - .985) / .03) ** 2) - .25 * np.exp(-(v / .05) ** 2)); lic = np.clip((bruit(4, 40, 6) - .6) * 4, 0, 1); gr = bruit(30, 200, 7); w = ton * omb * (.88 + .24 * gr)
    ecrire('tuile', np.dstack([.64 * w, (.41 + ro) * w, (.30 + ro) * w]) * (1 - lic[..., None] * .4) + C(lic * .4 * omb, (.56, .55, .44)), hh, 11)
    # bardage : planches verticales grisées
    m = 14; i = np.floor(xx * m).astype(int); ton = g.uniform(.78, 1.12, m)[i]; j = np.clip(np.minimum((xx * m) % 1, 1 - (xx * m) % 1) / .06, 0, 1); vei = filtre(8, np.exp(-(FX / 170) ** 2 - (FY / 7) ** 2)); gris = bruit(1, 6, 9); w = ton * (.76 + .48 * vei) * (.25 + .75 * j ** .6)
    A = C(w, (.54, .44, .34)); B = C(w, (.51, .48, .44)); t = np.clip(gris * 1.5 - .3, 0, 1)[..., None]; ecrire('bardage', A * (1 - t) + B * t, j * .9 + vei * .16, 5)
    # zinc à joints debout, tous les 50 cm
    m = 6; u = (xx * m) % 1; j = np.exp(-((np.minimum(u, 1 - u)) / .022) ** 2); b = bruit(1, 9, 10); c = bruit(30, 160, 11); w = .54 * (.92 + .16 * b) * (.97 + .06 * c) * (1 + .12 * j - .28 * np.exp(-((u - .06) / .03) ** 2)); ecrire('zinc', C(w, (.96, 1, 1.04)), j, 8)
    # enduit à la chaux
    b = bruit(1, 7, 13); c = bruit(20, 220, 14); w = .82 * (.90 + .2 * b) * (.94 + .12 * c); ecrire('enduit', np.dstack([w, w * (.935 + .03 * b), w * (.80 + .06 * b)]), c * .3 + b * .2, 4)

def finir(m):
    """Couleurs de palette ramenées à camp_palette, uv au centre de leur case."""
    noms = list(PALETTE); N = len(noms)
    for i, mm in enumerate(m.M):
        if mm.startswith('pal:'): u = (noms.index(mm[4:]) + .5) / N; m.M[i] = PALM; m.UV[i] = [(u, .5)] * len(m.F[i])
def apercu(objs):
    CO = {PIERRE: (.5, .46, .38), TUILE: (.5, .2, .12), BARD: (.35, .26, .18), ZINC: (.4, .43, .45), ENDUIT: (.75, .7, .58), VITRE: (.12, .14, .16), FEU: (.1, .24, .05), FILM: (.8, .85, .86), 'camp_verre': (.1, .14, .16)}; sc = bpy.context.scene
    im = bpy.data.images.new('pal', len(PALETTE), 1); im.colorspace_settings.name = 'sRGB'; im.pixels.foreach_set(np.array([[(c >> 16 & 255) / 255, (c >> 8 & 255) / 255, (c & 255) / 255, 1] for c in PALETTE.values()], np.float32).ravel())
    for m in bpy.data.materials:
        m.use_nodes = True; nt = m.node_tree; P = nt.nodes.get('Principled BSDF'); P.inputs['Base Color'].default_value = (*CO.get(m.name, (.5, .5, .5)), 1); P.inputs['Roughness'].default_value = .7
        if m.name == PALM: t = nt.nodes.new('ShaderNodeTexImage'); t.image = im; t.interpolation = 'Closest'; nt.links.new(t.outputs[0], P.inputs['Base Color'])
        if m.name == FILM: P.inputs['Alpha'].default_value = .2
    x = y = 0; lig = 0; V = [o for o in objs if not o.name.endswith('_loin')]
    for o in V:
        L, W, _ = TAILLES[o.name]; L += 2
        if x + L > 92: x = 0; y += lig + 5; lig = 0
        o.location = (x + L / 2, y + W / 2, 0); x += L; lig = max(lig, W)
    for o in objs: o.hide_render = o not in V
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.6, .68, .78, 1); me = bpy.data.meshes.new('s'); me.from_pydata([(-99, -99, 0), (199, -99, 0), (199, 199, 0), (-99, 199, 0)], [], [(0, 1, 2, 3)]); sol = bpy.data.objects.new('sol', me); sc.collection.objects.link(sol)
    su = bpy.data.objects.new('s', bpy.data.lights.new('s', 'SUN')); su.data.energy = 3.2; su.rotation_euler = (.8, .2, -.6); sc.collection.objects.link(su); cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); sc.collection.objects.link(cam); sc.camera = cam
    for e in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE'):
        try: sc.render.engine = e; break
        except Exception: pass
    sc.view_settings.view_transform = 'Standard'; cam.data.clip_end = 600; cam.data.type = 'ORTHO'; sc.render.resolution_x, sc.render.resolution_y = 1800, 1000
    def vue(nom, c, taille, d=(-14, -40, 24)): cam.data.ortho_scale = taille; c = V3(c); cam.location = c + V3(d) * 3; cam.rotation_euler = (c - cam.location).to_track_quat('-Z', 'Y').to_euler(); sc.render.filepath = os.path.join(tempfile.gettempdir(), nom); bpy.ops.render.render(write_still=True)
    vue('campagne1.png', (46, y / 2 + 2, 0), 98); petits = [o for o in V if TAILLES[o.name][0] < 7]
    for o in V: o.hide_render = o not in petits
    x = 0
    for i, o in enumerate(petits): L = TAILLES[o.name][0] + .8; o.location = (x % 19 + L / 2, (x // 19) * 5.5, 0); x += L
    vue('campagne2.png', (9.5, 4.5, .5), 24)

if __name__ == '__main__':
    t0 = time.time(); bpy.ops.wm.read_factory_settings(use_empty=True)
    for f in (longere, maison, atelier_bois, grange, hangar, silos, chai, chalet, cabane_lac, serre): f(True); f(False)
    pont_bois(); une_botte(); props(); tracteur(); remorque(); vache('c_vache', 'robe_blanche', 'robe_noire', False); vache('c_vache_broute', 'robe_brune', 'robe_blanche', True); mouton(False); mouton(True); cheval()
    objs = []; tris = {}
    for m in PIECES: finir(m); o = m.build(); objs.append(o); tris[o.name] = m.tris()
    for i, o in enumerate(objs):
        o.location = ((i % 6) * 70, (i // 6) * 70, 0)
        if o.name in LISSES: o.data.polygons.foreach_set('use_smooth', [True] * len(o.data.polygons))
    VC.cuire_sommets(objs, portee=3.0, recoin=.6)
    for o in objs: o.location = (0, 0, 0)
    os.makedirs(OUTDIR, exist_ok=True)
    if 'sans_textures' not in argv: textures()
    VC.exporter(objs, os.path.join(OUTDIR, 'campagne.glb'))
    json.dump({'tailles': TAILLES, 'triangles': tris, 'noms': list(PALETTE), 'palette': ['#%06x' % c for c in PALETTE.values()], 'qualite': VC.Q}, open(os.path.join(OUTDIR, 'campagne.json'), 'w', encoding='utf-8'), indent=1)
    log('campagne :', tris, f'{time.time() - t0:.0f} s')
    if 'apercu' in argv: apercu(objs)
