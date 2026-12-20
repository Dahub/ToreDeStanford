# ============================================================================
#  COLONIE (Ashar IV) — kit des habitats modulaires (pilote « rendu réaliste » de la colonie)
#
#  blender -b --factory-startup -P blender/colonie_habitats.py -- <dossier du projet> [dossier des rendus de contrôle]
#      COLONIE_Q (0,25 essais → 1 final) : nombre de rayons de la cuisson des sommets
#
#  Sortie : modeles/colonie/habitats.glb (Draco, sans images) : un nœud par pièce, matériaux nommés
#    · hab_*   : peinture des coques (claire, teintée par module ; foncée pour les cadres) : textures procédurales
#                modeles/colonie/materiaux/peinture_c.webp (couleur + rugosité en alpha) et peinture_n.webp (normales
#                OpenGL), 3 m par répétition (colonie_commun.peinture) ; définitions dans surface/kit-colonie.js
#    · ville_* : matériaux partagés de la ville (modeles/ville/materiaux, créés par ville/kit.js)
#    · col_*   : matériaux de la colonie (surface/materiaux.js : col_hublot → M.hublot, col_lampe → M.lampe)
#    COLOR_0 « couleur » (par coin) : R occlusion, G poussière de régolithe (recoins, faces tournées vers le ciel,
#    pied des pièces posées au sol, coulures sous les saillies), B usure (arêtes et taches)
#  Repère Blender : X le long du module, Y en travers, Z vers le haut, en mètres ; origine au centre de l'emprise,
#  au bas de la coque (la coque d'un module va de z = 0 à 4,4 ; ses pieds descendent à z = −1,5).
#  Export glTF Y-up : (x, y, z) Blender → (x, z, −y).
#
#  Pièces (nœuds du .glb) :
#    hab_A, hab_B   coques de 14 × 5 × 4,4 m : A porte en bout (+X), B porte sur le flanc (−Y) et baie technique
#    hab_pieds      longerons, traverses et six pieds à vérin (sous un module posé au sol)
#    hab_cales      cales d'empilage (sous un module posé en travers sur un autre)
#    hab_sas        sas cylindrique, palier et escalier, contre le bout +X d'un module A au sol
#    hab_sacs       sacs de régolithe du toit (trois couches)
#    hab_toit       mât d'antenne, radiateur et évent, posés sur les sacs
#    caisses        pile de caisses de fret (posée au sol, z = 0)
#    reservoir      réservoir horizontal sur berceaux (posé au sol, z = 0)
#  Chaque pièce a sa version lointaine « <nom>__loin » (colonie_commun.Piece) ; outils communs : colonie_commun.py.
# ============================================================================
import math, os, sys, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import colonie_commun as C
from colonie_commun import Piece, V3, UP, Matrix, rot_vers, decale, log
from colonie_commun import PEINT, SOMBRE, ROUILLE, SACS, GRILLE, GARDE, BANDES, PLAST, CAOUT, HUBLOT, LAMPE, ROUGE
import numpy as np

rng = random.Random(4207)

# ---------------------------------------------------------------- profils
L, W, H = 14.0, 5.0, 4.4
PROF = [(-2.35, 0.0), (2.35, 0.0), (2.5, 0.15), (2.5, 3.95), (2.05, H), (-2.05, H), (-2.5, 3.95), (-2.5, 0.15)]

BAIES = 5
XB = [-6.85 + 13.7 * i / BAIES for i in range(BAIES + 1)]          # limites des baies de la coque
CB = [(XB[i] + XB[i + 1]) / 2 for i in range(BAIES)]                # centres des baies

def hublot(P, c, n):
    """Hublot épais : cadre saillant, vitre en retrait (éclairée de l'intérieur la nuit), quatre boulons de bride."""
    n = V3(n).normalized(); c = V3(c)
    P.anneau(c, n, 0.2, 0.34, 0.1, SOMBRE)
    P.cyl(c + n * 0.01, c + n * 0.035, 0.205, HUBLOT, 20, 0.0)
    t = (n.cross(UP) if abs(n.z) < 0.9 else V3((1, 0, 0))).normalized(); bt = n.cross(t)
    for k in range(6):
        a = k * math.pi / 3 + 0.3; q = c + n * 0.1 + (t * math.cos(a) + bt * math.sin(a)) * 0.27
        P.cyl(q, q + n * 0.03, 0.025, SOMBRE, 6, 0.0)

def porte(P, c, n, t, haut=True):
    """Porte étanche : dormant, vantail, charnières, volant, hublot, lampe et bande de sécurité. c au pied, au nu du mur."""
    c, n, t = V3(c), V3(n).normalized(), V3(t).normalized()
    R = Matrix((t, n, UP)).transposed().to_4x4()                     # repère local (x = t, y = n, z = haut)
    loc = lambda x, y, z: c + t * x + n * y + UP * z
    P.boite(loc(0, 0.06, 1.45), (1.34, 0.12, 2.36), SOMBRE, 0.03, R)
    P.boite(loc(0, 0.15, 1.42), (1.0, 0.1, 1.98), PEINT, 0.035, R)
    P.boite(loc(0, 0.205, 0.62), (0.86, 0.02, 0.26), SOMBRE, 0.008, R)   # plaque de coup de pied
    for z in (0.75, 1.45, 2.15): P.cyl(loc(-0.56, 0.16, z - 0.14), loc(-0.56, 0.16, z + 0.14), 0.05, SOMBRE, 10)
    P.anneau(loc(0.22, 0.2, 1.3), n, 0.12, 0.16, 0.04, SOMBRE, 14)
    for a in range(3):
        g = a * math.pi / 3; P.cyl(loc(0.22 - 0.14 * math.cos(g), 0.22, 1.3 - 0.14 * math.sin(g)), loc(0.22 + 0.14 * math.cos(g), 0.22, 1.3 + 0.14 * math.sin(g)), 0.015, SOMBRE, 6, 0.0)
    P.anneau(loc(0, 0.2, 1.95), n, 0.09, 0.15, 0.05, SOMBRE, 16); P.cyl(loc(0, 0.2, 1.95), loc(0, 0.215, 1.95), 0.095, HUBLOT, 16, 0.0)
    if haut:
        P.boite(loc(0, 0.12, 2.82), (0.7, 0.24, 0.14), SOMBRE, 0.02, R)
        P.boite(loc(0, 0.2, 2.74), (0.56, 0.1, 0.03), LAMPE, 0.0, R)
    P.boite(loc(0, 0.07, 0.15), (1.34, 0.14, 0.1), BANDES, 0.0, R)

def coque(nom, variante):
    P = Piece(nom)
    # baies de la coque, séparées par un joint de 3 cm ; cerclages saillants sur les joints intérieurs
    for i in range(BAIES): P.prisme(PROF, XB[i] + 0.015, XB[i + 1] - 0.015, PEINT, 0.022)
    rib = decale(PROF, 0.05)
    for x in XB[1:-1]: P.prisme(rib, x - 0.09, x + 0.09, PEINT, 0.02)
    # cadres d'extrémité (creux : la cloison est en retrait de 15 cm)
    cad, cin = decale(PROF, 0.1), decale(PROF, -0.24)
    for x0, x1 in ((-7.0, -6.75), (6.75, 7.0)): P.prisme(cad, x0, x1, SOMBRE, 0.03, inner=cin)
    # cornières de levage aux quatre coins de chaque bout
    for sx in (-1, 1):
        for sy in (-1, 1):
            P.boite((sx * 6.95, sy * 2.42, 0.16), (0.2, 0.26, 0.32), SOMBRE, 0.02)
            P.boite((sx * 6.95, sy * 2.0, H - 0.1), (0.2, 0.3, 0.24), SOMBRE, 0.02)
    # bout −X : grille d'évent à lames, petit hublot, prises de service
    for k in range(7): P.boite((-6.86, 0.9, 2.1 + k * 0.13), (0.06, 1.1, 0.05), SOMBRE, 0.006, Matrix.Rotation(-0.5, 4, 'Y'))
    P.boite((-6.88, 0.9, 2.5), (0.05, 1.24, 1.06), SOMBRE, 0.01)
    hublot(P, (-6.85, -1.0, 2.9), (-1, 0, 0))
    for k, y in enumerate((-1.3, -0.95, -0.6)):
        P.cyl((-6.85, y, 1.0), (-6.95, y, 1.0), 0.07, (PLAST, SOMBRE, ROUILLE)[k], 12)
    P.boite((-6.88, -0.95, 1.0), (0.04, 1.1, 0.42), SOMBRE, 0.01)
    # toit : chemin de câbles, caillebotis de circulation, trappe
    P.boite((0, 1.35, H + 0.06), (12.8, 0.32, 0.1), SOMBRE, 0.01)
    for k in range(3): P.cyl((-6.3, 1.25 + k * 0.09, H + 0.13), (6.3, 1.25 + k * 0.09, H + 0.13), 0.028, CAOUT if k != 1 else PLAST, 6, 0.0)
    for x in np.arange(-6.0, 6.1, 1.5): P.boite((x, 1.35, H + 0.03), (0.06, 0.45, 0.06), SOMBRE, 0.0)
    P.boite((0, -1.1, H + 0.025), (12.6, 0.7, 0.04), GRILLE, 0.0)
    P.boite((-4.2, -1.1, H + 0.06), (1.0, 1.0, 0.12), SOMBRE, 0.02)
    # conduites le long du flanc +Y, sous l'avant-toit
    for k, z in enumerate((3.55, 3.7)):
        P.cyl((-6.7, 2.62 + k * 0.03, z), (6.7, 2.62 + k * 0.03, z), 0.055 - k * 0.015, (PEINT, ROUILLE)[k], 10, 0.0)
    for x in CB: P.boite((x, 2.56, 3.62), (0.08, 0.16, 0.3), SOMBRE, 0.0)
    if variante == 'A':
        porte(P, (6.85, 0, 0.0), (1, 0, 0), (0, 1, 0))
        for x in (CB[1], CB[3]): hublot(P, (x, 2.5, 2.6), (0, 1, 0))
        for x in (CB[0], CB[2], CB[4]): hublot(P, (x, -2.5, 2.6), (0, -1, 0))
        # coffret électrique à côté de la porte, conduite qui monte au toit
        P.boite((6.92, 1.55, 1.7), (0.16, 0.7, 0.9), PEINT, 0.02)
        P.cyl((6.95, 1.55, 2.15), (6.95, 1.55, H - 0.1), 0.045, SOMBRE, 8, 0.0)
        P.boite((6.88, -1.55, 2.2), (0.06, 0.55, 0.3), PLAST, 0.01)                  # plaque d'identification
    else:
        porte(P, (CB[2], -2.5, 0.0), (0, -1, 0), (-1, 0, 0))
        P.boite((CB[2], -3.05, 2.95), (1.9, 1.1, 0.08), SOMBRE, 0.015)               # auvent
        for sx in (-0.85, 0.85): P.cyl((CB[2] + sx, -2.55, 2.9), (CB[2] + sx, -3.5, 2.98), 0.03, SOMBRE, 6, 0.0)
        for x in (CB[0], CB[4]): hublot(P, (x, -2.5, 2.6), (0, -1, 0))
        for x in (CB[1], CB[2], CB[3]): hublot(P, (x, 2.5, 2.6), (0, 1, 0))
        # baie technique sur le flanc −Y : échangeur, bouteilles, coffrets
        bx = CB[0]
        P.boite((bx, -2.75, 1.1), (2.0, 0.5, 1.4), SOMBRE, 0.02)
        for k in range(8): P.boite((bx - 0.8 + k * 0.23, -3.01, 1.1), (0.04, 0.02, 1.2), PEINT, 0.0)
        for k in range(3): P.cyl((CB[4] - 0.5 + k * 0.45, -2.78, 0.2), (CB[4] - 0.5 + k * 0.45, -2.78, 1.6), 0.2, PEINT, 14, 0.02, )
        P.boite((CB[4], -2.62, 1.2), (1.5, 0.12, 0.12), SOMBRE, 0.01)
        P.boite((CB[1], -2.6, 3.3), (0.7, 0.2, 0.5), PLAST, 0.02)
    return P.finir()

def pieds():
    P = Piece('hab_pieds')
    for sy in (-1, 1):
        y = sy * 1.9
        P.boite((0, y, -0.03), (13.7, 0.32, 0.04), SOMBRE, 0.006)
        P.boite((0, y, -0.32), (13.7, 0.32, 0.04), SOMBRE, 0.006)
        P.boite((0, y, -0.175), (13.7, 0.05, 0.27), SOMBRE, 0.0)
    for x in (-6.4, -2.1, 2.1, 6.4): P.boite((x, 0, -0.16), (0.22, 3.5, 0.26), SOMBRE, 0.01)
    for x in (-6.4, 0.0, 6.4):
        for sy in (-1, 1):
            y = sy * 1.9
            P.boite((x, y, -0.36), (0.5, 0.5, 0.06), SOMBRE, 0.01)
            P.cyl((x, y, -0.38), (x, y, -0.95), 0.14, PEINT, 14)
            P.cyl((x, y, -0.95), (x, y, -1.03), 0.17, SOMBRE, 14)
            P.cyl((x, y, -1.03), (x, y, -1.42), 0.09, ROUILLE, 12)
            P.cyl((x, y, -1.42), (x, y, -1.5), 0.38, SOMBRE, 18, 0.015)
            for g in range(4):
                a = g * math.pi / 2 + math.pi / 4
                P.boite((x + math.cos(a) * 0.2, y + math.sin(a) * 0.2, -1.36), (0.26, 0.03, 0.12), SOMBRE, 0.0, Matrix.Rotation(a, 4, 'Z'))
    # contreventement en croix entre les pieds, le long des longerons
    for sy in (-1, 1):
        y = sy * 1.9
        for xa, xb in ((-6.4, 0.0), (0.0, 6.4)):
            P.cyl((xa + 0.2, y, -0.4), (xb - 0.2, y, -1.1), 0.04, SOMBRE, 6, 0.0)
            P.cyl((xa + 0.2, y, -1.1), (xb - 0.2, y, -0.4), 0.04, SOMBRE, 6, 0.0)
    return P.finir()

def cales():
    P = Piece('hab_cales')
    for sx in (-1, 1):
        for sy in (-1, 1):
            P.boite((sx * 1.8, sy * 1.8, -0.1), (0.6, 0.6, 0.2), SOMBRE, 0.02)
            P.boite((sx * 1.8, sy * 1.8, -0.1), (0.66, 0.66, 0.05), CAOUT, 0.01)
    return P.finir()

def sas():
    P = Piece('hab_sas')
    zc, r = 1.55, 1.3
    P.cyl((7.0, 0, zc), (9.7, 0, zc), r, PEINT, 28, 0.02)
    for x in (7.0, 8.35, 9.55): P.anneau((x, 0, zc), (1, 0, 0), r - 0.05, r + 0.1, 0.15, SOMBRE, 28, 0.012)
    # porte ronde du sas, volant, lampe et bande
    P.cyl((9.7, 0, zc), (9.82, 0, zc), 0.82, SOMBRE, 24, 0.02)
    P.cyl((9.82, 0, zc - 0.05), (9.92, 0, zc - 0.05), 0.68, PEINT, 24, 0.02)
    P.anneau((9.94, 0, zc - 0.05), (1, 0, 0), 0.16, 0.2, 0.05, SOMBRE, 14)
    for z in (zc - 0.45, zc + 0.35): P.cyl((9.85, -0.75, z - 0.12), (9.85, -0.75, z + 0.12), 0.05, SOMBRE, 10)
    P.anneau((9.94, 0, zc + 0.4), (1, 0, 0), 0.08, 0.13, 0.04, SOMBRE, 14); P.cyl((9.92, 0, zc + 0.4), (9.95, 0, zc + 0.4), 0.085, HUBLOT, 14, 0.0)
    P.boite((9.8, 0, zc + 1.08), (0.3, 0.7, 0.14), SOMBRE, 0.02); P.boite((9.9, 0, zc + 1.0), (0.12, 0.56, 0.03), LAMPE, 0.0)
    P.boite((9.75, 0.95, zc + 0.2), (0.12, 0.3, 0.45), PLAST, 0.015)                     # boîtier du sas
    # berceaux sous le sas
    for x in (7.6, 9.1):
        P.boite((x, 0, -0.55), (0.28, 1.8, 1.9), SOMBRE, 0.02)
        P.boite((x, 0, -1.47), (0.6, 2.2, 0.06), SOMBRE, 0.01)
    # palier en caillebotis, garde-corps
    zp = 0.28
    P.boite((10.55, 0, zp - 0.03), (1.7, 2.2, 0.06), GRILLE, 0.0)
    for sy in (-1, 1):
        P.boite((10.55, sy * 1.1, zp - 0.12), (1.7, 0.08, 0.16), SOMBRE, 0.008)
        for x in (9.75, 11.35): P.cyl((x, sy * 1.06, zp), (x, sy * 1.06, -1.5), 0.05, SOMBRE, 8)
    P.boite((11.35, 0, zp - 0.12), (0.08, 2.2, 0.16), SOMBRE, 0.008)
    for sy in (-1, 1):
        P.cyl((9.8, sy * 1.06, zp), (9.8, sy * 1.06, zp + 1.05), 0.03, SOMBRE, 8)
        P.cyl((9.8, sy * 1.06, zp + 1.05), (11.35, sy * 1.06, zp + 1.05), 0.03, SOMBRE, 8)
        P.boite((10.57, sy * 1.06, zp + 0.55), (1.5, 0.02, 0.9), GARDE, 0.0)
    P.boite((11.33, 0, zp + 0.004), (0.1, 1.0, 0.012), BANDES, 0.0)
    # escalier : 7 marches de 25 cm jusqu'au sol (z = −1,5)
    n, hm, gm = 7, (zp + 1.5) / 7, 0.28
    a = math.atan2(hm, gm)
    for k in range(n - 1):
        x = 11.35 + gm * (k + 0.5); z = zp - hm * (k + 1)
        P.boite((x, 0, z - 0.02), (gm + 0.02, 1.0, 0.04), GRILLE, 0.0)
        P.boite((x + gm / 2 - 0.01, 0, z - 0.03), (0.03, 1.0, 0.06), BANDES, 0.0)
    xa, xb = 11.35, 11.35 + gm * n
    for sy in (-1, 1):
        y = sy * 0.53
        P.boite(((xa + xb) / 2, y, (zp - 1.5) / 2 - 0.1), (math.hypot(xb - xa, zp + 1.5), 0.06, 0.22), SOMBRE, 0.008, Matrix.Rotation(a, 4, 'Y'))
        P.cyl((xa, y, zp + 0.95), (xb - 0.1, y, -1.5 + 0.95), 0.03, SOMBRE, 8)
        P.cyl((xb - 0.1, y, -1.5 + 0.95), (xb - 0.1, y, -1.5), 0.035, SOMBRE, 8)
        P.cyl((xa, y, zp), (xa, y, zp + 0.95), 0.035, SOMBRE, 8)
    P.boite((xb + 0.1, 0, -1.47), (0.5, 1.3, 0.06), SOMBRE, 0.01)
    return P.finir()

def sacs():
    """Trois couches de sacs de régolithe (sacs en tissu remplis, formes de coussins irrégulières), en quinconce."""
    P = Piece('hab_sacs')
    forme = lambda p: V3((math.copysign(abs(p.x) ** 0.45, p.x), math.copysign(abs(p.y) ** 0.6, p.y), p.z * (0.75 + 0.25 * (1 - p.x * p.x))))
    for k, (ex, ey) in enumerate(((6.55, 2.3), (6.1, 1.95), (5.2, 1.45))):
        z = H + 0.12 + k * 0.17
        ny = int(round(2 * ey / 0.46)); dy = 2 * ey / ny
        for j in range(ny):
            y = -ey + dy * (j + 0.5)
            off = 0.43 * ((j + k) % 2)
            x = -ex + off + 0.43
            while x < ex - 0.3:
                sx = rng.uniform(0.40, 0.46); sy = dy * rng.uniform(0.47, 0.53); sz = rng.uniform(0.1, 0.13)
                R = Matrix.Rotation(rng.uniform(-0.1, 0.1), 4, 'Z') @ Matrix.Rotation(rng.uniform(-0.05, 0.05), 4, 'X') @ Matrix.Rotation(rng.uniform(-0.05, 0.05), 4, 'Y')
                P.sphere((x, y, z + rng.uniform(-0.02, 0.02)), (sx, sy, sz), SACS, 8, 4, R, forme)
                x += 2 * sx * rng.uniform(0.92, 0.98)
    return P.finir()

def toit():
    P = Piece('hab_toit')
    z0 = H + 0.62
    # mât d'antenne haubané, parabole, cornet
    P.boite((3.6, 0.6, z0 + 0.04), (0.8, 0.8, 0.08), SOMBRE, 0.01)
    P.cyl((3.6, 0.6, z0), (3.6, 0.6, z0 + 2.6), 0.06, PEINT, 10)
    P.cyl((3.6, 0.6, z0 + 2.6), (3.6, 0.6, z0 + 3.4), 0.025, SOMBRE, 6, 0.0)
    for g in range(3):
        a = g * 2.094 + 0.4; P.cyl((3.6 + math.cos(a) * 1.4, 0.6 + math.sin(a) * 1.4, z0), (3.6, 0.6, z0 + 2.2), 0.008, SOMBRE, 4, 0.0)
    dn = V3((0.6, -0.3, 0.75)).normalized(); dc = V3((3.6, 0.6, z0 + 1.9)) + dn * 0.2
    P.sphere(dc + dn * 0.1, (0.7, 0.7, 0.12), PEINT, 20, 8, rot_vers(dn), lambda p: V3((p.x, p.y, p.z if p.z < 0 else p.z * 0.35)))
    P.cyl(dc, dc + dn * 0.75, 0.02, SOMBRE, 6, 0.0); P.cyl(dc + dn * 0.72, dc + dn * 0.86, 0.06, SOMBRE, 10, 0.0)
    P.cyl((3.6, 0.6, z0 + 2.65), (3.6, 0.6, z0 + 2.75), 0.07, ROUGE, 8, 0.0)
    # radiateur incliné sur bâti
    R = Matrix.Rotation(0.6, 4, 'X')
    P.boite((-2.4, -0.3, z0 + 0.95), (2.6, 1.4, 0.05), SOMBRE, 0.008, R)
    for k in range(9): P.boite((-3.5 + k * 0.275, -0.3, z0 + 0.95), (0.04, 1.42, 0.08), PEINT, 0.0, R)
    for sx in (-1.2, 1.2):
        P.cyl((-2.4 + sx, -0.85, z0), (-2.4 + sx, -0.85, z0 + 0.65), 0.04, SOMBRE, 6, 0.0)
        P.cyl((-2.4 + sx, 0.25, z0), (-2.4 + sx, 0.25, z0 + 1.3), 0.04, SOMBRE, 6, 0.0)
    # évent à chapeau et caisse technique
    P.cyl((0.8, -1.2, z0 - 0.2), (0.8, -1.2, z0 + 0.9), 0.16, PEINT, 14)
    P.cyl((0.8, -1.2, z0 + 1.0), (0.8, -1.2, z0 + 1.2), 0.3, SOMBRE, 14, 0.01, r2=0.05)
    P.boite((0.2, 1.1, z0 + 0.2), (1.0, 0.7, 0.55), PLAST, 0.03)
    return P.finir()

def caisses():
    P = Piece('caisses')
    def caisse(c, d, rz):
        R = Matrix.Rotation(rz, 4, 'Z'); c = V3(c)
        P.boite(c + V3((0, 0, d[2] / 2)), d, PLAST, 0.03, R)
        for sx in (-1, 1):
            for sy in (-1, 1):
                q = c + R.to_3x3() @ V3((sx * (d[0] / 2 - 0.04), sy * (d[1] / 2 - 0.04), d[2] / 2))
                P.boite(q, (0.1, 0.1, d[2] + 0.02), SOMBRE, 0.01, R)
        for z in (0.25, 0.75): P.boite(c + V3((0, 0, d[2] * z)), (d[0] + 0.02, d[1] + 0.02, 0.05), SOMBRE, 0.008, R)
    caisse((0, 0, 0), (1.6, 1.1, 1.0), 0.05); caisse((1.75, 0.15, 0), (1.6, 1.1, 1.0), -0.08)
    caisse((0.6, 0.05, 1.0), (1.6, 1.1, 1.0), 0.12); caisse((-0.4, 1.5, 0), (1.1, 1.0, 0.8), 0.6)
    P.boite((3.0, 1.4, 0.07), (1.2, 1.0, 0.14), ROUILLE, 0.01)                           # palette vide
    return P.finir()

def reservoir():
    P = Piece('reservoir')
    r, l = 1.05, 4.6
    P.cyl((-l / 2, 0, 1.35), (l / 2, 0, 1.35), r, PEINT, 28, 0.0, caps=False)
    for sx in (-1, 1):
        P.sphere((sx * l / 2, 0, 1.35), (r * 0.55, r, r), PEINT, 28, 14, forme=lambda p, s=sx: V3((p.x if p.x * s > 0 else 0, p.y, p.z)))
        P.anneau((sx * l / 2, 0, 1.35), (1, 0, 0), r - 0.02, r + 0.05, 0.1, SOMBRE, 28)
    for x in (-1.4, 1.4):
        P.boite((x, 0, 0.4), (0.3, 1.9, 0.8), SOMBRE, 0.02)
        P.boite((x, 0, 0.03), (0.5, 2.2, 0.06), SOMBRE, 0.01)
        P.cyl((x - 0.08, 0, 1.35), (x + 0.08, 0, 1.35), r + 0.04, CAOUT, 28, 0.0)
    P.cyl((0.5, 0, 2.38), (0.5, 0, 2.7), 0.07, SOMBRE, 10); P.cyl((0.5, 0, 2.7), (0.5, 0, 2.78), 0.16, SOMBRE, 12, 0.0)
    P.tube([(2.2, 0.7, 1.0), (2.9, 0.7, 1.0), (2.9, 0.7, 0.1)], 0.06, SOMBRE, 8)
    P.boite((-0.8, -1.06, 1.35), (0.9, 0.02, 0.45), PLAST, 0.0)                          # plaque de contenu
    return P.finir()

# ---------------------------------------------------------------- principal
NOMS = ['hab_A', 'hab_B', 'hab_pieds', 'hab_cales', 'hab_sas', 'hab_sacs', 'hab_toit', 'caisses', 'reservoir']
if __name__ == '__main__':
    C.init()
    C.peinture()
    coque('hab_A', 'A'); coque('hab_B', 'B'); pieds(); cales(); sas(); sacs(); toit(); caisses(); reservoir()
    s15, s0 = C.sol(-1.5, 'sol_bas'), C.sol(0.0, 'sol_haut')
    C.cuire_piece('hab_A', ('hab_pieds', s15), z_sol=-1.5); C.cuire_piece('hab_B', ('hab_pieds', s15), z_sol=-1.5)
    C.cuire_piece('hab_pieds', ('hab_A', s15), z_sol=-1.5); C.cuire_piece('hab_cales', ('hab_A',))
    C.cuire_piece('hab_sas', ('hab_A', 'hab_pieds', s15), z_sol=-1.5)
    C.cuire_piece('hab_sacs', ('hab_A',)); C.cuire_piece('hab_toit', ('hab_sacs',))
    C.cuire_piece('caisses', (s0,), z_sol=0.0); C.cuire_piece('reservoir', (s0,), z_sol=0.0)
    for s in (s15, s0): C.bpy.data.objects.remove(s)
    C.exporter_kit(NOMS, C.sortie('habitats.glb'))
    if C.RENDUS:
        T = lambda x, y, z, rz=0: Matrix.Translation((x, y, z)) @ Matrix.Rotation(rz, 4, 'Z')
        P = {n: C.PIECES[n][0] for n in NOMS} | {n + '__loin': C.PIECES[n][1] for n in NOMS}
        poses = [('hab_A', T(0, 0, 1.5)), ('hab_pieds', T(0, 0, 1.5)), ('hab_sas', T(0, 0, 1.5)),
                 ('hab_B', T(0, 0, 6.1, math.pi / 2)), ('hab_cales', T(0, 0, 6.1, math.pi / 2)), ('hab_sacs', T(0, 0, 6.1, math.pi / 2)),
                 ('hab_toit', T(0, 0, 6.1, math.pi / 2)), ('caisses', T(9, 6, 0, 0.3)), ('reservoir', T(-10, 8, 0, 1.2)),
                 ('hab_B__loin', T(-3, -16, 1.5, 0.2)), ('hab_pieds__loin', T(-3, -16, 1.5, 0.2)), ('hab_sacs__loin', T(-3, -16, 1.5, 0.2))]
        C.controle(P, poses, (('pile', (24, 14, 3.2), (2, 0, 4.5)), ('sas', (17, -5, 1.7), (9, 0, 2.0))), C.RENDUS)
