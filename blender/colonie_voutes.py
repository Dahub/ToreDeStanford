# ============================================================================
#  COLONIE (Ashar IV) — lot « voûtes et serres » : quartiers semi-enterrés et serres hydroponiques
#
#  blender -b --factory-startup -P blender/colonie_voutes.py -- <dossier du projet> [dossier des rendus de contrôle]
#      COLONIE_Q (0,25 essais → 1 final) : nombre de rayons de la cuisson des sommets
#
#  Sortie : modeles/colonie/voutes.glb (Draco, sans images), un nœud par pièce (et « <nom>__loin »), et la texture
#  procédurale du talus modeles/colonie/materiaux/voute_regolithe_c.webp (couleur + rugosité en alpha) / _n.webp.
#  Matériaux : hab_peinture, hab_sombre (coques, cadres) ; ville_* ; col_hublot, col_lampe, col_rouge, col_serre (vitrages
#  des serres : lumière de croissance), col_puits (verrières des voûtes) ; nouveaux (surface/kit-colonie.js, EXTRA) :
#  voute_regolithe (talus de régolithe tassé) et voute_fritte (béton de régolithe fritté, texture beton_sale de la ville).
#  COLOR_0 « couleur » : R occlusion, G poussière, B usure (colonie_commun.cuire).
#  Repère Blender : X le long de l'ouvrage, Y en travers, Z vers le haut ; export glTF Y-up : (x, y, z) → (x, z, −y).
#
#  Voûtes (origine sur l'axe, z = 0 au sol nominal ; dans la page, axe de la voûte à footY − 2,5 → z = 0 à footY) :
#    voute_talus_A, _B  tronçon de 7 m (x de −3,5 à 3,5) du talus de régolithe qui couvre la voûte : faîte à z = 7,8,
#                       flancs à 38°, base à z = −2,5 (|y| = 16,5) ; raccords identiques : les tronçons s'enchaînent dans
#                       n'importe quel ordre, retournés ou non
#    voute_pignon_A     bout de la voûte (plan x = 0, vers +X) : arc d'éléments préfabriqués en béton fritté, mur de
#                       pignon, sas piétons en tôle peinte, hublots, lampes, parvis, conduites et armoire
#    voute_pignon_B     idem avec une porte d'engins (rideau métallique) et une porte de service
#    voute_sacs         mur de sacs de régolithe qui retient le talus au bout de la voûte (avec un pignon)
#    voute_puits        puits de lumière sur le faîte (x = 0, y = 0)
#    voute_events       cheminées, évent et radiateur sur le talus
#  Serres (origine sur l'axe, z = 0 à footY − 0,5 ; sol vers z = 0,5) :
#    voute_serre        tronçon de 10 m (x de −5 à 5) : socle en béton, 4 arceaux (x = −5, −2,5, 0, 2,5 ; celui de
#                       x = 5 est au tronçon suivant ou au bout), 12 facettes de coussins de membrane par travée, pannes,
#                       chéneaux, faîtière ventilée, conduites le long du socle (côté +Y)
#    voute_serre_ventil groupe de ventilation contre le socle (côté −Y), à poser sur certains tronçons
#    voute_serre_bout   bout de serre (plan x = 0, vers +X) : pignon vitré, sas, cuve, groupe froid, parvis
#    voute_serre_tech   bout technique : local en tôle ondulée, cuves, armoires
#  Points éclairés (pour les halos de la page, repère local) : voir LUMIERES ci-dessous.
# ============================================================================
import math, os, sys, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import colonie_commun as C
from colonie_commun import Piece, V3, UP, Matrix, decale, log, noise
from colonie_commun import PEINT, SOMBRE, ROUILLE, SACS, GRILLE, GARDE, BANDES, PLAST, CAOUT, HUBLOT, LAMPE, ROUGE
import numpy as np

REGO, FRIT = 'voute_regolithe', 'voute_fritte'
BETON, RIDEAU, ONDUL = 'ville_beton_sale', 'ville_rideau', 'ville_tole_ondulee'
SERRE, PUITS = 'col_serre', 'col_puits'
C.TEINTES_APERCU.update({REGO: 0xb98a66, FRIT: 0xa88a72, BETON: 0x9a9690, RIDEAU: 0x8a8a84, ONDUL: 0xa0a09a,
                         SERRE: 0xff58c8, PUITS: 0xffe0b0})
rng = random.Random(1005)

# densification pour la cuisson plus lâche que celle des habitats (triangles de 1,8 m) : les voûtes et les serres sont
# posées par dizaines et vues surtout de loin ; le dégradé de poussière au pied reste lisible
_densifier = C.densifier
C.densifier = lambda bm: _densifier(bm, aire=1.0, L=1.8)

def porte(P, c, n, t, haut=True):
    """Porte étanche (comme celle des habitats, allégée : posée par dizaines) : dormant, vantail, charnières, volant,
    hublot, lampe et bande de sécurité. c au pied, au nu du mur ; n vers l'extérieur, t le long du mur."""
    c, n, t = V3(c), V3(n).normalized(), V3(t).normalized()
    R = Matrix((t, n, UP)).transposed().to_4x4()
    loc = lambda x, y, z: c + t * x + n * y + UP * z
    P.boite(loc(0, 0.06, 1.45), (1.34, 0.12, 2.36), SOMBRE, 0.025, R)
    P.boite(loc(0, 0.15, 1.42), (1.0, 0.1, 1.98), PEINT, 0.025, R)
    P.boite(loc(0, 0.205, 0.62), (0.86, 0.02, 0.26), SOMBRE, 0.0, R)
    for z in (0.75, 2.15): P.cyl(loc(-0.56, 0.16, z - 0.14), loc(-0.56, 0.16, z + 0.14), 0.05, SOMBRE, 8, 0.0)
    P.anneau(loc(0.22, 0.2, 1.3), n, 0.12, 0.16, 0.04, SOMBRE, 10, 0.0)
    P.cyl(loc(0.1, 0.22, 1.3), loc(0.34, 0.22, 1.3), 0.015, SOMBRE, 4, 0.0)
    P.anneau(loc(0, 0.2, 1.95), n, 0.09, 0.15, 0.05, SOMBRE, 12, 0.0); P.cyl(loc(0, 0.2, 1.95), loc(0, 0.215, 1.95), 0.095, HUBLOT, 12, 0.0)
    if haut:
        P.boite(loc(0, 0.12, 2.82), (0.7, 0.24, 0.14), SOMBRE, 0.0, R)
        P.boite(loc(0, 0.2, 2.74), (0.56, 0.1, 0.03), LAMPE, 0.0, R)
    P.boite(loc(0, 0.07, 0.15), (1.34, 0.14, 0.1), BANDES, 0.0, R)

def hublot(P, c, n):
    """Hublot épais, plus léger que celui des habitats (posé par centaines) : cadre, vitre en retrait, quatre boulons."""
    n = V3(n).normalized(); c = V3(c)
    P.anneau(c, n, 0.2, 0.34, 0.1, SOMBRE, 14, 0.0)
    P.cyl(c + n * 0.01, c + n * 0.035, 0.205, HUBLOT, 14, 0.0)
    t = (n.cross(UP) if abs(n.z) < 0.9 else V3((1, 0, 0))).normalized(); bt = n.cross(t)
    for k in range(4):
        a = k * math.pi / 2 + 0.6; q = c + n * 0.1 + (t * math.cos(a) + bt * math.sin(a)) * 0.27
        P.cyl(q, q + n * 0.03, 0.025, SOMBRE, 6, 0.0)

class PieceV(Piece):
    """Piece avec une nappe (surface z = f(x, y) en grille) et des primitives réservées à l'une des deux versions."""
    def nappe(s, f, x0, x1, y0, y1, nx, ny, m, nxl, nyl):
        s.ops.append(('_nappe', (f, x0, x1, y0, y1, nx, ny, m, nxl, nyl), 99))
    def _nappe(s, f, x0, x1, y0, y1, nx, ny, m, nxl, nyl):
        if s.loin: nx, ny = nxl, nyl
        bm = s.bm(m, 0.0)
        vs = [[bm.verts.new(f(x0 + (x1 - x0) * i / nx, y0 + (y1 - y0) * j / ny)) for j in range(ny + 1)] for i in range(nx + 1)]
        for i in range(nx):
            for j in range(ny): bm.faces.new((vs[i][j], vs[i + 1][j], vs[i + 1][j + 1], vs[i][j + 1]))
    def coussin(s, A, B, Cc, D, n, bulge, m, nu=4, nv=2):
        """Coussin de membrane sur le quadrilatère ABCD (A→B le long de u), gonflé de bulge selon n."""
        s.ops.append(('_coussin', (A, B, Cc, D, V3(n), bulge, m, nu, nv), 1.0))
    def _coussin(s, A, B, Cc, D, n, bulge, m, nu, nv):
        if s.loin: nu = nv = 1; bulge = 0
        bm = s.bm(m, 0.0)
        A, B, Cc, D = V3(A), V3(B), V3(Cc), V3(D)
        P = lambda u, v: A.lerp(B, u).lerp(D.lerp(Cc, u), v) + n * bulge * math.sin(math.pi * u) * math.sin(math.pi * v)
        vs = [[bm.verts.new(P(i / nu, j / nv)) for j in range(nv + 1)] for i in range(nu + 1)]
        for i in range(nu):
            for j in range(nv): bm.faces.new((vs[i][j], vs[i + 1][j], vs[i + 1][j + 1], vs[i][j + 1]))
    def seul(s, quand, depuis):
        """Les primitives notées depuis l'indice `depuis` ne vont que dans la version 'proche' ou 'loin'."""
        for i in range(depuis, len(s.ops)):
            f, a, t = s.ops[i]; s.ops[i] = ('_si', (quand, f, a), t if quand == 'proche' else 99)
    def _si(s, quand, f, a):
        if (quand == 'proche') != s.loin: getattr(s, f)(*a)

def Rx(a): return Matrix.Rotation(a, 4, 'X')
def Rz(a): return Matrix.Rotation(a, 4, 'Z')

def poutre(P, a, b, sec, m, bev=0.01, rot=0.0):
    """Poutre de section sec = (largeur, hauteur) entre a et b (repère : X le long, Z vers le haut autant que possible)."""
    a, b = V3(a), V3(b); d = b - a; L = d.length; x = d.normalized()
    z0 = UP if abs(x.dot(UP)) < 0.95 else V3((1, 0, 0))
    y = z0.cross(x).normalized(); z = x.cross(y)
    R = Matrix((x, y, z)).transposed().to_4x4() @ Matrix.Rotation(rot, 4, 'X')
    P.boite((a + b) / 2, (L, sec[0], sec[1]), m, bev, R)

# ================================================================ voûtes
ZT, A2, Y1, PENTE, ZB = 7.8, 0.06, 6.5, 0.78, -2.5
Z1 = ZT - A2 * Y1 * Y1
def talus_z(y):
    y = abs(y)
    return ZT - A2 * y * y if y <= Y1 else Z1 - PENTE * (y - Y1)
def talus_y(z):
    return math.sqrt(max(0.0, (ZT - z) / A2)) if z >= Z1 else Y1 + (Z1 - z) / PENTE
YB = talus_y(ZB)
SEG = 7.0
ZC, RI, RO = -2.0, 7.6, 8.4                      # arc des éléments préfabriqués : centre, rayons intérieur et extérieur

def bord(y):
    """Relief commun à tous les raccords (x = ±3,5) : symétrique en y."""
    y = abs(y); return 0.07 * math.sin(y * 1.3) + 0.05 * math.sin(y * 0.55 + 1.0)

def relief(graine):
    def f(x, y):
        w = math.sin(math.pi * (x + SEG / 2) / SEG) ** 2
        q = V3((x * 0.32, y * 0.32, graine))
        n = 0.22 * noise.noise(q) + 0.1 * noise.noise(q * 2.7 + V3((3.1, 1.7, 0))) + 0.04 * noise.noise(q * 7.0)
        n *= min(1.0, (abs(y) + 0.5) / 3.0) ** 0.5 if abs(y) < 2.5 else 1.0      # faîte plus régulier (puits, évents)
        return V3((x, y, talus_z(y) + bord(y) + w * n))
    return f

def talus(nom, graine):
    P = PieceV(nom)
    P.nappe(relief(graine), -SEG / 2, SEG / 2, -YB, YB, 10, 48, REGO, 3, 16)
    return P.finir()

def voussoirs(P, x0, x1):
    """Arc de 11 éléments préfabriqués (joints de 3 cm), pieds enterrés à z = −1 ; semelles."""
    a0 = math.asin((-1.0 - ZC) / RO); n = 11
    for i in range(n):
        ta = a0 + (math.pi - 2 * a0) * i / n + 0.002; tb = a0 + (math.pi - 2 * a0) * (i + 1) / n - 0.002
        ts = [ta + (tb - ta) * k / 3 for k in range(4)]
        prof = [(RI * math.cos(t), ZC + RI * math.sin(t)) for t in ts] + [(RO * math.cos(t), ZC + RO * math.sin(t)) for t in reversed(ts)]
        P.prisme(prof, x0, x1, FRIT, 0.035)
    for sy in (-1, 1): P.boite((-0.1, sy * (RI + RO) / 2, -1.8), (1.0, 1.2, 1.6), FRIT, 0.03)

def mur_pignon(P, x0, x1):
    """Mur du pignon (demi-disque sous l'arc, coupé à z = −1) et fond de régolithe derrière les sacs."""
    a0 = math.asin((-1.0 - ZC) / RI); n = 20
    prof = [(RI * 1.005 * math.cos(a0 + (math.pi - 2 * a0) * k / n), ZC + RI * 1.005 * math.sin(a0 + (math.pi - 2 * a0) * k / n)) for k in range(n + 1)]
    P.prisme(list(reversed(prof)), x0, x1, FRIT, 0.0)
    # fond : bandes de 40 cm (une grande face serait densifiée pour la cuisson : 12 000 triangles cachés) ; loin : une face
    n0 = len(P.ops); nb = int(2 * YB / 0.4)
    for k in range(nb):
        y = -YB + (k + 0.5) * 2 * YB / nb; zt = talus_z(y) + bord(y) - 0.05
        if zt > ZB + 0.1: P.boite((-0.355, y, (ZB + zt) / 2), (0.05, 2 * YB / nb + 0.01, zt - ZB), REGO, 0.0)
    P.seul('proche', n0); n0 = len(P.ops)
    fond = [(-YB + 2 * YB * k / 40, talus_z(-YB + 2 * YB * k / 40) + bord(-YB + 2 * YB * k / 40) - 0.05) for k in range(41)]
    P.prisme(list(reversed(fond)), -0.38, -0.33, REGO, 0.0)
    P.seul('loin', n0)

def grille_evt(P, c, larg, haut):
    c = V3(c)
    P.boite(c, (0.08, larg + 0.12, haut + 0.12), SOMBRE, 0.01)
    for k in range(int(haut / 0.12)):
        P.boite(c + V3((0.06, 0, -haut / 2 + 0.06 + k * 0.12)), (0.05, larg, 0.04), SOMBRE, 0.0, Matrix.Rotation(-0.6, 4, 'Y'))

def conduites(P, y, z, n=2):
    for k in range(n):
        yy = y - k * 0.32 * (1 if y > 0 else -1)
        P.tube([(0.1, yy, z), (0.75, yy, z), (0.75, yy, -0.8)], 0.09 - k * 0.02, (SOMBRE, PLAST)[k % 2], 10)
        P.boite((0.15, yy, z), (0.12, 0.3, 0.3), SOMBRE, 0.01)                       # bride de traversée
    P.boite((0.75, y, 0.3), (0.3, 0.9, 0.08), SOMBRE, 0.0)                           # collier au pied

def pignon(nom, variante):
    P = PieceV(nom)
    voussoirs(P, -0.3, 0.45)
    mur_pignon(P, -0.3, 0.1)
    xw = 0.1
    if variante == 'A':
        # sas piétons : caisson de tôle peinte, cerclages, cadre, porte étanche, hublot de flanc, feu
        PS = [(-1.9, 0.0), (1.9, 0.0), (1.9, 2.9), (1.5, 3.3), (-1.5, 3.3), (-1.9, 2.9)]
        P.prisme(PS, xw, 3.8, PEINT, 0.025)
        for x in (1.3, 2.5): P.prisme(decale(PS, 0.05), x - 0.08, x + 0.08, PEINT, 0.02)
        P.prisme(decale(PS, 0.08), 3.7, 3.88, SOMBRE, 0.02, inner=decale(PS, -0.25))
        P.prisme(decale(PS, 0.08), xw, xw + 0.2, SOMBRE, 0.02, inner=decale(PS, -0.1))
        porte(P, (3.85, 0, 0.0), (1, 0, 0), (0, 1, 0))
        hublot(P, (2.0, -1.9, 2.0), (0, -1, 0)); hublot(P, (2.0, 1.9, 2.0), (0, 1, 0))
        P.cyl((3.3, 1.2, 3.3), (3.3, 1.2, 3.42), 0.09, SOMBRE, 10, 0.0); P.cyl((3.3, 1.2, 3.42), (3.3, 1.2, 3.55), 0.07, ROUGE, 10, 0.0)
        P.boite((1.9, 0, 3.36), (2.6, 0.5, 0.08), SOMBRE, 0.01)                      # chemin de câbles sur le toit du sas
        P.boite((3.2, -1.45, 1.6), (0.9, 0.12, 0.5), PLAST, 0.01)                    # plaque du sas
        # mur : hublots, grille d'évent, lampe au-dessus du sas, conduites, armoire
        for y, z in ((-4.5, 2.3), (4.5, 2.3), (-2.6, 4.3), (2.6, 4.3)): hublot(P, (xw, y, z), (1, 0, 0))
        grille_evt(P, (xw + 0.05, 0, 4.85), 1.5, 0.5)
        P.boite((xw + 0.2, 0, 3.95), (0.4, 1.5, 0.16), SOMBRE, 0.02); P.boite((xw + 0.36, 0, 3.88), (0.06, 1.2, 0.05), LAMPE, 0.0)
        conduites(P, -5.8, 1.2)
        P.boite((xw + 0.25, 5.6, 1.0), (0.5, 0.9, 1.3), PLAST, 0.03); P.boite((xw + 0.52, 5.6, 1.0), (0.04, 0.7, 1.1), SOMBRE, 0.0)
        P.cyl((xw + 0.2, 5.3, 1.65), (xw + 0.2, 5.3, 3.4), 0.035, SOMBRE, 6, 0.0)
        P.boite((3.9, 0, -0.98), (7.6, 9.0, 2.04), BETON, 0.04)                      # parvis
        for sy in (-1, 1):
            P.cyl((6.2, sy * 2.2, 0.04), (6.2, sy * 2.2, 1.0), 0.11, BANDES, 12, 0.01)   # bornes
        P.boite((7.5, 0, 0.045), (0.25, 3.0, 0.01), BANDES, 0.0)
    else:
        # porte d'engins : portique, rideau métallique, caisson d'enroulement, bandes ; porte de service à côté
        yo, ho = 3.0, 4.3
        P.boite((xw + 0.12, 0, ho / 2), (0.14, 2 * yo, ho), RIDEAU, 0.0)
        for sy in (-1, 1):
            P.boite((xw + 0.3, sy * (yo + 0.2), ho / 2), (0.5, 0.4, ho + 0.1), SOMBRE, 0.02)
            P.boite((xw + 0.56, sy * (yo + 0.2), 1.2), (0.03, 0.36, 2.4), BANDES, 0.0)
        P.boite((xw + 0.35, 0, ho + 0.35), (0.7, 2 * yo + 0.8, 0.7), PEINT, 0.03)
        P.boite((xw + 0.66, 0, ho + 0.08), (0.08, 2 * yo - 0.5, 0.06), LAMPE, 0.0)
        P.boite((xw + 0.3, 0, 0.04), (0.6, 2 * yo, 0.08), SOMBRE, 0.0)
        porte(P, (xw, 5.0, 0.0), (1, 0, 0), (0, 1, 0))
        for y, z in ((-4.6, 2.4), (-6.1, 1.2)): hublot(P, (xw, y, z), (1, 0, 0))
        conduites(P, -6.8, 0.9)
        P.boite((xw + 0.25, 6.4, 0.85), (0.5, 0.8, 1.1), PLAST, 0.03)
        P.boite((4.6, 0, -0.98), (9.0, 12.0, 2.04), BETON, 0.04)                     # aire de manœuvre
        for sy in (-1, 1):
            P.boite((4.6, sy * 1.6, 0.043), (8.6, 0.6, 0.012), CAOUT, 0.0)           # traces de roues (caoutchouc)
            P.cyl((0.9, sy * (yo + 0.75), 0.04), (0.9, sy * (yo + 0.75), 1.1), 0.13, BANDES, 12, 0.01)
    return P.finir()

def forme_sac(p):
    """Sphère à 4 segments tournée de 45° puis gonflée aux coins : un coussin à section carrée de 16 triangles."""
    p = V3(((p.x - p.y) * 0.7071, (p.x + p.y) * 0.7071, p.z))
    return V3((math.copysign(abs(p.x) ** 0.6, p.x) * 1.15, math.copysign(abs(p.y) ** 0.45, p.y) * 1.1, p.z * (0.8 + 0.2 * (1 - p.y * p.y))))

def sacs():
    P = PieceV('voute_sacs')
    xf = lambda z: 0.64 - 0.07 * (z + 0.6)                     # nu du mur de sacs (fruit : il recule en montant)
    def bande(z):
        yo = talus_y(z) + 0.2
        yi = math.sqrt(RO * RO - (z - ZC) ** 2) + 0.06 if abs(z - ZC) < RO else 0.0
        return yi, yo
    n0 = len(P.ops)
    r, z = 0, -0.6
    while z < ZT - 0.02:
        yi, yo = bande(z)
        for sy in ((-1, 1) if yi > 0 else (1,)):
            y = (yi if yi > 0 else -yo) + (0.31 if r % 2 else 0.0)
            fin = yo
            while y < fin - 0.15:
                L = rng.uniform(0.29, 0.33); h = rng.uniform(0.12, 0.14)
                R = Rz(rng.uniform(-0.08, 0.08)) @ Rx(rng.uniform(-0.06, 0.06)) @ Matrix.Rotation(-0.07 + rng.uniform(-0.05, 0.05), 4, 'Y')
                P.sphere((xf(z) - 0.2 + rng.uniform(-0.03, 0.03), sy * (y + L), z + rng.uniform(-0.015, 0.015)), (0.21, L, h), SACS, 4, 3, R, forme_sac)
                y += 2 * L * rng.uniform(0.93, 0.98)
        r += 1; z += 0.25
    P.seul('proche', n0)
    n0 = len(P.ops)
    z = -0.6
    while z < ZT - 0.02:                                           # version lointaine : un bloc par rang, coupé tous les 4 m
        yi, yo = bande(z)
        for sy in ((-1, 1) if yi > 0 else (0,)):
            a, b = (yi, yo) if sy else (-yo, yo)
            k = max(1, round((b - a) / 4.0)); d = (b - a) / k
            for i in range(k):
                if d > 0.3: P.boite((xf(z) - 0.2, (sy or 1) * (a + d * (i + 0.5)), z), (0.42, d - 0.04, 0.25), SACS, 0.0)
        z += 0.25
    P.seul('loin', n0)
    return P.finir()

def puits():
    P = PieceV('voute_puits')
    lx, ly, z0, z1 = 3.4, 2.6, 6.9, 8.35
    for sx in (-1, 1): P.boite((sx * (lx / 2 - 0.13), 0, (z0 + z1) / 2), (0.26, ly, z1 - z0), FRIT, 0.015)
    for sy in (-1, 1): P.boite((0, sy * (ly / 2 - 0.13), (z0 + z1) / 2), (lx - 0.52, 0.26, z1 - z0), FRIT, 0.015)
    P.prisme([(-1.2, z1), (1.2, z1), (0, z1 + 0.5)], -1.6, 1.6, PUITS, 0.0)
    for sy in (-1, 1): P.boite((0, sy * 1.2, z1 + 0.03), (3.3, 0.1, 0.08), SOMBRE, 0.008)
    for sx in (-1, 1): P.boite((sx * 1.62, 0, z1 + 0.03), (0.08, 2.5, 0.08), SOMBRE, 0.008)
    P.boite((0, 0, z1 + 0.52), (3.3, 0.1, 0.08), SOMBRE, 0.008)
    for x in (-1.6, 0.0, 1.6):
        for sy in (-1, 1): poutre(P, (x, sy * 1.2, z1 + 0.05), (x, 0, z1 + 0.54), (0.06, 0.06), SOMBRE, 0.0)
    P.boite((2.05, 0, 7.6), (0.5, 0.6, 0.5), PLAST, 0.02)                                                # boîtier d'aération
    return P.finir()

def events():
    P = PieceV('voute_events')
    for (x, y, r, h) in ((-1.2, 2.8, 0.32, 9.6), (0.6, 3.5, 0.24, 8.9)):
        P.boite((x, y, 6.9), (1.0, 1.0, 1.0), FRIT, 0.03)
        P.cyl((x, y, 7.0), (x, y, h), r, PEINT, 14)
        P.anneau((x, y, 7.6), (0, 0, 1), r, r + 0.05, 0.1, SOMBRE, 14)
        P.cyl((x, y, h + 0.15), (x, y, h + 0.4), r + 0.25, SOMBRE, 14, 0.01, r2=0.06)
        for g in range(3):
            a = g * 2.094; P.cyl((x + math.cos(a) * r * 0.8, y + math.sin(a) * r * 0.8, h - 0.05), (x + math.cos(a) * r * 0.8, y + math.sin(a) * r * 0.8, h + 0.18), 0.02, SOMBRE, 4, 0.0)
            P.cyl((x + math.cos(a + 0.5) * 1.6, y + math.sin(a + 0.5) * 1.6, talus_z(y + math.sin(a + 0.5) * 1.6) - 0.1), (x, y, h - 0.6), 0.008, SOMBRE, 4, 0.0)
    P.cyl((-1.2, 2.8, 9.62), (-1.2, 2.8, 9.72), 0.06, ROUGE, 8, 0.0)
    # évent à lames
    P.boite((1.6, -2.4, 7.55), (1.6, 1.2, 1.1), PEINT, 0.03)
    P.boite((1.6, -2.4, 8.13), (1.7, 1.3, 0.06), SOMBRE, 0.01)
    # radiateur incliné sur bâti
    R = Rx(0.5)
    P.boite((-1.8, -2.6, 8.0), (2.4, 1.4, 0.05), SOMBRE, 0.008, R)
    n0 = len(P.ops)
    for k in range(6): P.boite((2.43, -2.4, 7.3 + k * 0.12), (0.05, 1.0, 0.04), SOMBRE, 0.0, Matrix.Rotation(-0.6, 4, 'Y'))
    for k in range(8): P.boite((-2.85 + k * 0.3, -2.6, 8.0), (0.04, 1.42, 0.08), PEINT, 0.0, R)
    P.seul('proche', n0)
    for sx in (-1, 1):
        P.cyl((-1.8 + sx * 1.0, -3.15, 7.0), (-1.8 + sx * 1.0, -3.15, 7.7), 0.04, SOMBRE, 6, 0.0)
        P.cyl((-1.8 + sx * 1.0, -2.0, 7.0), (-1.8 + sx * 1.0, -2.0, 8.3), 0.04, SOMBRE, 6, 0.0)
    P.tube([(-0.5, -2.2, 7.4), (0.7, -2.2, 7.4), (0.8, -2.4, 7.4)], 0.06, SOMBRE, 8)
    return P.finir()

# ================================================================ serres
R, ZA, NF = 8.0, 1.4, 12
TH = [math.pi * k / NF for k in range(NF + 1)]
SEGS = 10.0
def arc(r, t): return (r * math.cos(t), ZA + r * math.sin(t))

def arceau(P, x, ep=0.08, ro=R + 0.24, ri=R + 0.02, m=PEINT, bev=0.02):
    out = [arc(ro, t) for t in TH] + [(-ro, ZA - 0.25), (ro, ZA - 0.25)]
    inn = [arc(ri, t) for t in TH] + [(-ri, ZA - 0.05), (ri, ZA - 0.05)]
    P.prisme(out, x - ep, x + ep, m, bev, inner=inn)

def socle(P, x0, x1):
    L = x1 - x0; xc = (x0 + x1) / 2
    for sy in (-1, 1):
        P.boite((xc, sy * (R - 0.03), -0.05), (L, 0.95, 2.9), BETON, 0.03)             # mur bahut (z de −1,5 à 1,4)
        P.boite((xc, sy * (R + 0.75), 0.35), (L, 0.6, 0.4), BETON, 0.0)                # semelle débordante
        P.boite((xc, sy * (R + 0.33), ZA + 0.06), (L, 0.22, 0.12), SOMBRE, 0.0)        # chéneau
    for k in range(int(L / 2.5)):
        for sy in (-1, 1): P.boite((x0 + 2.5 * k, sy * (R + 0.13), ZA + 0.04), (0.36, 0.42, 0.08), SOMBRE, 0.0)   # platines

def serre():
    P = PieceV('voute_serre')
    socle(P, -5, 5)
    for x in (-5, -2.5, 0, 2.5): arceau(P, x, bev=0.0)
    n0 = len(P.ops)
    for k, t in enumerate(TH):                                                          # pannes
        y, z = arc(R + 0.05, t); P.boite((0, y, z), (SEGS, 0.08, 0.08), SOMBRE, 0.0, Rx(t))
    for j in range(4):
        xa, xb = -5 + 2.5 * j + 0.09, -5 + 2.5 * (j + 1) - 0.09
        for k in range(NF):
            ya, za = arc(R, TH[k]); yb, zb = arc(R, TH[k + 1]); tm = (TH[k] + TH[k + 1]) / 2
            P.coussin((xa, ya, za), (xb, ya, za), (xb, yb, zb), (xa, yb, zb), (0, math.cos(tm), math.sin(tm)), 0.11, SERRE)
    P.seul('proche', n0)
    n0 = len(P.ops)
    for k in range(NF):
        ya, za = arc(R, TH[k]); yb, zb = arc(R, TH[k + 1])
        P.coussin((-5, ya, za), (5, ya, za), (5, yb, zb), (-5, yb, zb), (0, 0, 1), 0.0, SERRE)
    P.seul('loin', n0)
    # faîtière ventilée
    P.boite((0, 0, ZA + R + 0.3), (SEGS, 0.9, 0.22), PEINT, 0.02)
    for x in np.arange(-4.6, 4.7, 0.5):
        for sy in (-1, 1): P.boite((x, sy * 0.47, ZA + R + 0.17), (0.3, 0.04, 0.14), SOMBRE, 0.0)
    # conduites d'eau et de solution nutritive le long du socle (côté +Y), sur consoles ; chemin de câbles
    n0 = len(P.ops)
    yc = R + 0.5
    for x in (-3.75, -1.25, 1.25, 3.75):
        P.boite((x, yc + 0.05, 0.75), (0.1, 0.55, 0.06), SOMBRE, 0.0); P.boite((x, yc + 0.05, 1.08), (0.1, 0.55, 0.06), SOMBRE, 0.0)
        P.boite((x, R + 0.47, 0.9), (0.12, 0.06, 0.5), SOMBRE, 0.0)
    for k, (y, z, r, m) in enumerate(((yc + 0.12, 0.84, 0.085, PEINT), (yc + 0.32, 0.84, 0.06, PLAST), (yc + 0.2, 1.16, 0.05, SOMBRE))):
        P.cyl((-5, y, z), (5, y, z), r, m, 10, 0.0)
    P.boite((0, yc + 0.18, 0.69), (SEGS, 0.4, 0.05), GRILLE, 0.0)
    P.seul('proche', n0)
    return P.finir()

def ventil():
    P = PieceV('voute_serre_ventil')
    y0 = -(R + 0.5)
    P.boite((0, y0 - 0.75, 0.2), (3.6, 1.8, 0.3), BETON, 0.03)
    P.boite((0, y0 - 0.75, 1.15), (3.0, 1.4, 1.6), PEINT, 0.03)
    n0 = len(P.ops)
    for sx in (-0.75, 0.75):
        P.anneau((sx, y0 - 0.75, 1.96), (0, 0, 1), 0.48, 0.58, 0.08, SOMBRE, 18, 0.0)
        P.cyl((sx, y0 - 0.75, 1.9), (sx, y0 - 0.75, 1.98), 0.48, GRILLE, 18, 0.0)
        P.cyl((sx, y0 - 0.75, 1.9), (sx, y0 - 0.75, 2.0), 0.08, SOMBRE, 8, 0.0)
    for k in range(9): P.boite((-1.2 + k * 0.3, y0 - 1.46, 1.15), (0.04, 0.03, 1.3), SOMBRE, 0.0)
    P.seul('proche', n0)
    P.tube([(-0.9, y0 - 0.05, 1.3), (-0.9, -(R - 0.5), 1.3)], 0.16, SOMBRE, 12)
    P.tube([(0.9, y0 - 0.05, 1.0), (0.9, -(R - 0.5), 1.0)], 0.12, PEINT, 12)
    P.boite((1.2, y0 - 1.47, 1.7), (0.5, 0.04, 0.3), PLAST, 0.0)
    return P.finir()

def pignon_serre(P):
    """Bout de serre au plan x = 0 : arceau de rive renforcé, vitrage vertical à meneaux, mur bahut transversal."""
    arceau(P, 0.0, 0.14, R + 0.32, R - 0.02, SOMBRE, 0.0)
    prof = [arc(R - 0.05, t) for t in TH]
    P.prisme(list(reversed(prof)), -0.06, -0.02, SERRE, 0.0)
    P.boite((0.0, 0, -0.05), (0.5, 2 * R + 0.9, 2.9), BETON, 0.03)
    for y in (-6.4, -4.2, -1.8, 1.8, 4.2, 6.4):
        top = ZA + math.sqrt(max(0.0, (R - 0.1) ** 2 - y * y))
        P.boite((0.03, y, (ZA + top) / 2), (0.12, 0.12, top - ZA), SOMBRE, 0.0)
    for z in (ZA + 3.2, ZA + 5.9):
        w = math.sqrt(max(0.0, (R - 0.1) ** 2 - (z - ZA) ** 2))
        P.boite((0.03, 0, z), (0.12, 2 * w, 0.1), SOMBRE, 0.0)

def sas_serre(P, x0=0.25):
    PS = [(-1.6, 0.5), (1.6, 0.5), (1.6, 3.2), (1.3, 3.5), (-1.3, 3.5), (-1.6, 3.2)]
    P.prisme(PS, x0, 3.2, PEINT, 0.025)
    P.prisme(decale(PS, 0.07), 3.1, 3.28, SOMBRE, 0.02, inner=decale(PS, -0.22))
    P.prisme(decale(PS, 0.05), 1.7, 1.86, PEINT, 0.02)
    porte(P, (3.26, 0, 0.5), (1, 0, 0), (0, 1, 0))
    hublot(P, (1.6, 1.6, 2.2), (0, 1, 0))
    P.boite((2.4, -1.63, 2.3), (0.9, 0.04, 0.4), PLAST, 0.0)                          # plaque « hydroponie »

def serre_bout():
    P = PieceV('voute_serre_bout')
    pignon_serre(P); sas_serre(P)
    P.boite((2.6, 0, -0.45), (5.0, 14.0, 2.0), BETON, 0.04)                             # parvis (dessus à 0,55)
    # cuve d'eau sur berceau, conduite vers le socle
    P.cyl((1.6, 5.0, 0.6), (1.6, 5.0, 3.6), 0.95, PEINT, 24, 0.02)
    P.sphere((1.6, 5.0, 3.6), (0.95, 0.95, 0.3), PEINT, 24, 6, forme=lambda p: V3((p.x, p.y, max(p.z, 0))))
    for z in (1.2, 2.4): P.anneau((1.6, 5.0, z), (0, 0, 1), 0.95, 1.0, 0.08, SOMBRE, 24, 0.0)
    P.tube([(1.6, 4.0, 0.9), (1.6, 3.3, 0.9), (0.4, 3.3, 0.9), (0.4, 3.3, 1.2)], 0.08, SOMBRE, 10)
    P.cyl((1.6, 5.0, 3.75), (1.6, 5.0, 4.05), 0.18, SOMBRE, 10)
    # groupe froid : caisson, deux ventilateurs, grille
    P.boite((1.7, -5.0, 1.35), (2.2, 1.6, 1.6), SOMBRE, 0.03)
    for sy in (-0.4, 0.4):
        P.anneau((1.7, -5.0 + sy, 2.16), (0, 0, 1), 0.3, 0.38, 0.06, PEINT, 16, 0.0); P.cyl((1.7, -5.0 + sy, 2.1), (1.7, -5.0 + sy, 2.17), 0.3, GRILLE, 16, 0.0)
    for k in range(7): P.boite((2.82, -5.6 + k * 0.2, 1.35), (0.03, 0.04, 1.3), PEINT, 0.0)
    P.tube([(0.9, -5.0, 1.0), (0.4, -5.0, 1.0), (0.4, -5.0, 1.7)], 0.1, PLAST, 10)
    # lampe au-dessus du sas (sur l'arceau de rive), armoire électrique
    P.boite((0.35, 0, 4.2), (0.5, 1.6, 0.18), SOMBRE, 0.02); P.boite((0.55, 0, 4.12), (0.06, 1.3, 0.05), LAMPE, 0.0)
    P.boite((0.4, -2.6, 1.3), (0.45, 0.8, 1.4), PLAST, 0.03)
    return P.finir()

def serre_tech():
    P = PieceV('voute_serre_tech')
    pignon_serre(P)
    # local technique en tôle ondulée : x de 0,3 à 5,8, y de −3,5 à 3,5, toit à une pente
    P.boite((3.05, 0, -0.45), (6.5, 9.0, 2.0), BETON, 0.04)
    P.prisme([(-3.5, 0.55), (3.5, 0.55), (3.5, 3.6), (-3.5, 4.1)], 0.3, 5.8, ONDUL, 0.02)
    P.prisme([(-3.65, 3.95), (3.65, 3.45), (3.65, 3.62), (-3.65, 4.25)], 0.2, 5.95, SOMBRE, 0.02)
    for x in (0.35, 5.75):
        for sy in (-1, 1): P.boite((x, sy * 3.48, 2.2), (0.12, 0.12, 3.4), SOMBRE, 0.0)
    porte(P, (5.82, -1.6, 0.55), (1, 0, 0), (0, 1, 0))
    grille_evt(P, (5.82, 1.5, 2.3), 1.4, 1.0)
    # cuves de solution nutritive le long du flanc +Y
    for k, x in enumerate((1.4, 3.2)):
        P.cyl((x, 4.6, 0.55), (x, 4.6, 2.9), 0.75, (PEINT, PLAST)[k], 20, 0.02)
        P.cyl((x, 4.6, 2.9), (x, 4.6, 3.05), 0.6, SOMBRE, 20, 0.01)
        P.tube([(x, 3.85, 0.9), (x, 3.5, 0.9)], 0.06, SOMBRE, 8)
    P.boite((2.3, 4.6, 0.6), (3.2, 1.8, 0.1), SOMBRE, 0.01)
    # unité de toiture, conduit vers la serre, lampe sur la porte
    P.boite((3.4, 0, 4.15), (1.6, 1.4, 0.8), PEINT, 0.03)
    P.tube([(2.6, 0.3, 4.2), (0.6, 0.3, 4.2), (0.6, 0.3, 5.2), (0.1, 0.3, 5.2)], 0.2, SOMBRE, 12)
    P.boite((6.0, -1.6, 3.15), (0.3, 0.9, 0.12), SOMBRE, 0.01); P.boite((6.12, -1.6, 3.09), (0.05, 0.7, 0.04), LAMPE, 0.0)
    P.boite((6.0, 2.8, 1.4), (0.4, 0.7, 1.2), PLAST, 0.03)
    return P.finir()

# ---------------------------------------------------------------- points éclairés (repère local Blender) pour la page
LUMIERES = {
    'voute_pignon_A': [(0.5, -4.5, 2.3, 0.25), (0.5, 4.5, 2.3, 0.25), (0.5, -2.6, 4.3, 0.25), (0.5, 2.6, 4.3, 0.25), (0.6, 0, 3.85, 0.7), (4.1, 0, 2.74, 0.6)],
    'voute_pignon_B': [(0.5, -4.6, 2.4, 0.25), (0.5, -6.1, 1.2, 0.25), (0.9, 0, 4.4, 1.0), (0.3, 5.0, 2.74, 0.6)],
    'voute_serre_bout': [(3.46, 0, 3.24, 0.6), (0.6, 0, 4.12, 0.7), (1.6, 1.9, 2.2, 0.25)],
    'voute_serre_tech': [(6.15, -1.6, 3.09, 0.7)],
}   # recopiés dans surface/colonie.js (VOUTE_LUM) : à garder en accord si les pièces bougent

# ---------------------------------------------------------------- texture du talus (procédurale, périodique)
def regolithe(n=1024):
    """Régolithe tassé, 4 m par répétition (4 mm par pixel) : marbrures larges, grain, cailloux clairs et sombres en relief,
    rides de vent très légères. Presque neutre : la couleur vient du matériau (EXTRA) et de la teinte d'instance."""
    r = np.random.default_rng(1005)
    B = C._bruit
    large, moyen, fin, grain, rides = B(n, 90, 21), B(n, 20, 22), B(n, 3.5, 23), B(n, 0.8, 24), B(n, (2.5, 40), 25)
    alb = 0.82 * (1 + 0.06 * large + 0.05 * moyen + 0.04 * fin + 0.035 * grain)
    hau = 0.9 * moyen + 0.6 * fin + 0.35 * grain + 0.5 * rides
    teinte = np.zeros((n, n, 3), np.float32)
    for _ in range(2600):
        cx, cy = r.random() * n, r.random() * n; rr = r.uniform(1.2, 4.0) if r.random() < 0.85 else r.uniform(4, 11)
        k = int(rr) + 2; xs = (np.arange(int(cx) - k, int(cx) + k + 1)) % n; ys = (np.arange(int(cy) - k, int(cy) + k + 1)) % n
        dx = (np.arange(int(cx) - k, int(cx) + k + 1) - cx)[None, :]; dy = (np.arange(int(cy) - k, int(cy) + k + 1) - cy)[:, None]
        e = r.uniform(0.6, 1.0); a = r.uniform(0, math.pi)
        u = (dx * math.cos(a) + dy * math.sin(a)) / rr; v = (-dx * math.sin(a) + dy * math.cos(a)) / (rr * e)
        d = np.sqrt(u * u + v * v); m = np.clip(1 - d, 0, 1)
        sub = np.ix_(ys, xs)
        hau[sub] = np.maximum(hau[sub], 2.2 * np.sqrt(m) * rr / 3 + hau[sub] * (m <= 0))
        ton = r.choice([0.62, 0.75, 1.12, 1.2]); tc = np.array([1.0, 0.97, 0.93]) if ton > 1 else np.array([0.92, 0.9, 0.9])
        w = (m > 0).astype(np.float32)
        alb[sub] = alb[sub] * (1 - w) + w * alb[sub] * ton
        teinte[sub] = teinte[sub] * (1 - w[..., None]) + w[..., None] * (tc - 1)
    c = np.stack([alb * (1 + teinte[..., 0]), alb * 0.985 * (1 + teinte[..., 1]), alb * 0.96 * (1 + teinte[..., 2]),
                  np.clip(0.92 + 0.04 * moyen - 0.1 * (hau > 1.5), 0.6, 1)], 2)
    dx = (np.roll(hau, -1, 1) - np.roll(hau, 1, 1)) * 0.5; dy = (np.roll(hau, -1, 0) - np.roll(hau, 1, 0)) * 0.5
    k = 0.5; nx, ny, nz = -dx * k, dy * k, np.ones_like(hau); l = np.sqrt(nx * nx + ny * ny + nz * nz)
    nrm = np.stack([nx / l * 0.5 + 0.5, ny / l * 0.5 + 0.5, nz / l * 0.5 + 0.5, np.ones_like(hau)], 2)
    C._sauver(c, 'voute_regolithe_c'); C._sauver(nrm, 'voute_regolithe_n')

# ---------------------------------------------------------------- cuisson : contextes posés (copies liées)
def copie(nom, M, loin=False):
    o0 = C.PIECES[nom][1 if loin else 0]; o = o0.copy(); o.data = o0.data; o.matrix_world = M
    C.bpy.context.scene.collection.objects.link(o); return o

def T(x, y, z, rz=0.0): return Matrix.Translation((x, y, z)) @ Rz(rz)

def cuire(nom, ctx, z_sol=None):
    """ctx : [(nom, matrice) ou objet] ; versions proches pour la proche, lointaines pour la lointaine."""
    for loin in (False, True):
        objs, tmp = [], []
        for c in ctx:
            if isinstance(c, tuple): o = copie(c[0], c[1], loin); objs.append(o); tmp.append(o)
            else: objs.append(c)
        C.cuire(C.PIECES[nom][1 if loin else 0], objs, z_sol)
        for o in tmp: C.bpy.data.objects.remove(o)

# ---------------------------------------------------------------- principal
NOMS = ['voute_talus_A', 'voute_talus_B', 'voute_pignon_A', 'voute_pignon_B', 'voute_sacs', 'voute_puits', 'voute_events',
        'voute_serre', 'voute_serre_ventil', 'voute_serre_bout', 'voute_serre_tech']
if __name__ == '__main__':
    C.init()
    if os.environ.get('COLONIE_TEX', '1') != '0': regolithe()
    talus('voute_talus_A', 3.7); talus('voute_talus_B', 11.3)
    pignon('voute_pignon_A', 'A'); pignon('voute_pignon_B', 'B'); sacs(); puits(); events()
    serre(); ventil(); serre_bout(); serre_tech()
    s0, s5 = C.sol(0.0, 'sol0'), C.sol(0.5, 'sol05')
    voisins = [('voute_talus_B', T(x, y, 0)) for x in (-7, 7) for y in (0, -26, 26)] + [('voute_talus_A', T(0, y, 0)) for y in (-26, 26)]
    cuire('voute_talus_A', voisins + [s0], 0.0)
    cuire('voute_talus_B', [('voute_talus_A', T(x, y, 0)) for x in (-7, 7) for y in (0, -26, 26)] + [('voute_talus_B', T(0, y, 0)) for y in (-26, 26)] + [s0], 0.0)
    bout = [('voute_talus_A', T(-3.5, 0, 0)), ('voute_talus_B', T(-10.5, 0, 0)), ('voute_talus_A', T(-3.5, 26, 0)), ('voute_talus_A', T(-3.5, -26, 0)), s0]
    cuire('voute_pignon_A', bout + [('voute_sacs', T(0, 0, 0))], 0.0)
    cuire('voute_pignon_B', bout + [('voute_sacs', T(0, 0, 0))], 0.0)
    cuire('voute_sacs', bout + [('voute_pignon_A', T(0, 0, 0)), ('voute_sacs', T(0, 26, 0)), ('voute_sacs', T(0, -26, 0))], 0.0)
    cuire('voute_puits', [('voute_talus_A', T(0, 0, 0))])
    cuire('voute_events', [('voute_talus_A', T(0, 0, 0))])
    cuire('voute_serre', [('voute_serre', T(-10, 0, 0)), ('voute_serre', T(10, 0, 0)), s5], 0.5)
    cuire('voute_serre_ventil', [('voute_serre', T(0, 0, 0)), s5], 0.5)
    cuire('voute_serre_bout', [('voute_serre', T(-5, 0, 0)), s5], 0.5)
    cuire('voute_serre_tech', [('voute_serre', T(-5, 0, 0)), s5], 0.5)
    for s in (s0, s5): C.bpy.data.objects.remove(s)
    C.exporter_kit(NOMS, C.sortie('voutes.glb'))
    if C.RENDUS:
        C.bpy.context.scene.render.resolution_percentage = 50
        P = {n: C.PIECES[n][0] for n in NOMS} | {n + '__loin': C.PIECES[n][1] for n in NOMS}
        poses = []
        for y in (0, 26):
            for k in range(4): poses.append(('voute_talus_' + 'AB'[k % 2], T(-3.5 - 7 * k, y, 0, math.pi * (k // 2))))
            poses += [('voute_pignon_' + ('A' if y == 0 else 'B'), T(0, y, 0)), ('voute_sacs', T(0, y, 0)), ('voute_puits', T(-10.5, y, 0)), ('voute_events', T(-17.5, y, 0))]
        for y in (-40, -62):
            poses += [('voute_serre', T(-5 - 10 * k, y, -0.5)) for k in range(3)] + [('voute_serre_bout', T(0, y, -0.5)), ('voute_serre_ventil', T(-15, y, -0.5))]
        poses += [('voute_serre_tech', T(-30, -62, -0.5, math.pi))]
        C.controle(P, poses, (('voutes', (30, 18, 9), (-6, 8, 3)), ('serres', (26, -28, 8), (-8, -52, 3)), ('pignon', (14, -4, 2.5), (0, 1, 2.5))), C.RENDUS)
