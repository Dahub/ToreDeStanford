# ============================================================================
#  COLONIE (Ashar IV) — kit des engins de la mine et des véhicules (lot « Engins »)
#
#  blender -b --factory-startup -P blender/colonie_engins.py -- <dossier du projet> [dossier des rendus de contrôle]
#      COLONIE_Q (0,25 essais → 1 final) : nombre de rayons de la cuisson des sommets
#
#  Sortie : modeles/colonie/engins.glb (Draco, sans images) : un nœud par pièce et sa version lointaine « <nom>__loin »
#    Matériaux : hab_peinture (tôle peinte, teintée par instance : ocre des tombereaux, orange des foreuses, blanc des
#    rovers…), hab_sombre, ville_* (caoutchouc, caillebotis, garde-corps, bandes, vitre, conteneurs, néon ambre des
#    gyrophares), col_* (col_lampe phares, col_rouge feux arrière, col_hublot, col_regolithe chargement des bennes).
#    COLOR_0 « couleur » : R occlusion, G poussière (bas de caisse, dessus, recoins), B usure — comme les habitats.
#  Repère Blender : X vers l'avant (flèche de la pelle, sens de marche des véhicules), Y à gauche, Z vers le haut ;
#  origine au sol (bas des chenilles, contact des pneus), au centre de l'engin. Export glTF Y-up : (x, y, z) → (x, z, −y).
#
#  Pièces :
#    engin_pelle        pelle électrique à câbles : chenilles, plateforme tournante, salle des machines, cabine, portique,
#                       flèche, balancier et godet levé, câble d'alimentation traînant au sol (≈ 32 × 11 × 24 m)
#    engin_foreuse      foreuse de tir sur chenilles : groupe moteur, cabine, mât en treillis de 25 m, vérins de calage
#    engin_tombereau    tombereau minier électrique, sans ses roues : châssis, plateforme avant, escalier, cabine,
#                       benne à auvent (13,3 × 7,2 × 7 m)
#    engin_charge       chargement de régolithe de la benne (posé avec le tombereau quand il est plein)
#    engin_rover        rover pressurisé à six roues, sans ses roues : coque, poste vitré, sas arrière (7,6 × 3,9 × 3,3 m)
#    engin_porteur      porte-conteneurs routier, sans ses roues : cabine avancée, plateau, deux conteneurs de 6 m
#    engin_roue_tombereau, engin_roue_rover   roues (pneu à crampons, jante), axe selon Y, flanc extérieur vers +Y,
#                       centrées à l'origine : la page les pose (ROUES ci-dessous, mêmes positions dans
#                       surface/colonie.js) et les fait tourner
#  Outils communs : colonie_commun.py (rien n'y est changé).
# ============================================================================
import math, os, sys, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, bmesh
import numpy as np
import colonie_commun as C
from colonie_commun import Piece, V3, UP, Matrix, rot_vers, decale, log
from colonie_commun import PEINT, SOMBRE, ROUILLE, SACS, GRILLE, GARDE, BANDES, PLAST, CAOUT, HUBLOT, LAMPE, ROUGE

rng = random.Random(1520)
VITRE, GYRO, REGO = 'ville_vitre', 'ville_neon_ambre', 'col_regolithe'
CONT_A, CONT_B = 'ville_conteneur_bleu', 'ville_conteneur_orange'
C.TEINTES_APERCU.update({VITRE: 0x1b242b, GYRO: 0xffaa22, REGO: 0xa06a48, CONT_A: 0x2f5878, CONT_B: 0xb8602c})

# roues : (pièce, x, y, z) en repère Blender de l'engin ; y < 0 : roue retournée (rotation de π autour de Z)
RT, RR = 1.75, 0.75                        # rayons des roues du tombereau et du rover/porteur
ROUES = {
    'engin_tombereau': [('engin_roue_tombereau', x, s * y, RT) for x, y in ((3.7, 3.05), (-2.4, 2.0), (-2.4, 3.0)) for s in (1, -1)],
    'engin_rover': [('engin_roue_rover', x, s * 1.7, RR) for x in (2.5, 0.0, -2.5) for s in (1, -1)],
    'engin_porteur': [('engin_roue_rover', x, s * 1.3, RR) for x in (6.4, 3.4, 2.0, -5.0, -6.4) for s in (1, -1)],
}

def Ry(a): return Matrix.Rotation(a, 4, 'Y')
def Rx(a): return Matrix.Rotation(a, 4, 'X')
def Rz(a): return Matrix.Rotation(a, 4, 'Z')

class PieceE(Piece):
    """Piece + prisme extrudé selon Y (profil (x, z)), et opérations réservées à l'une des deux versions :
    proche_seul(n0) : les opérations notées depuis n0 n'existent que de près (taille 0 < SEUIL_LOIN) ;
    loin_seul(n0)   : elles n'existent que de loin (silhouette simple qui remplace un détail fin).
    L : pas de la densification des grandes faces (colonie_commun.densifier, 1 m par défaut) ; 2 m sur un très grand
    engin, où des triangles de 1 m sur des dizaines de m² de tôle coûtent plus qu'ils n'apportent à la cuisson."""
    def __init__(s, nom, L=1.0):
        super().__init__(nom); s.L = L
    def _construire(s, loin):
        d0 = C.densifier
        C.densifier = lambda bm: d0(bm, aire=0.5 * s.L * s.L, L=s.L)
        try: return super()._construire(loin)
        finally: C.densifier = d0
    def prisme_y(s, prof, y0, y1, m, bev=0.02): s.ops.append(('_prisme_y', (prof, y0, y1, m, bev), 99))
    def _prisme_y(s, prof, y0, y1, m, bev):
        bm = s.bm(m, bev)
        A0 = [bm.verts.new((x, y0, z)) for x, z in prof]; A1 = [bm.verts.new((x, y1, z)) for x, z in prof]
        n = len(prof)
        for i in range(n):
            j = (i + 1) % n; bm.faces.new((A0[i], A0[j], A1[j], A1[i]))
        bm.faces.new(list(reversed(A0))); bm.faces.new(A1)
    def proche_seul(s, n0):
        s.ops[n0:] = [(f, a, 0.0) for f, a, t in s.ops[n0:]]
    def loin_seul(s, n0):
        s.ops[n0:] = [('_si_loin', (f, a), 99) for f, a, t in s.ops[n0:]]
    def _si_loin(s, f, a):
        if s.loin: getattr(s, f)(*a)
    # ---- aides
    def poutre(s, a, b, l, h, m, bev=0.02, haut=UP):
        """Poutre rectangulaire de a à b : largeur l (perpendiculaire, dans le plan horizontal), hauteur h."""
        a, b = V3(a), V3(b); d = b - a; L = d.length; x = d / L
        y = haut.cross(x); y = y.normalized() if y.length > 1e-6 else V3((0, 1, 0)); z = x.cross(y)
        R = Matrix((x, y, z)).transposed().to_4x4()
        s.boite((a + b) / 2, (L, l, h), m, bev, R)
    def lampe(s, c, n, l=0.4, h=0.25, m=LAMPE):
        """Projecteur : boîtier sombre, glace lumineuse tournée vers n (horizontale)."""
        c, n = V3(c), V3(n).normalized(); t = UP.cross(n).normalized()
        R = Matrix((n, t, n.cross(t))).transposed().to_4x4()
        s.boite(c, (0.22, l + 0.1, h + 0.1), SOMBRE, 0.02, R)
        s.boite(c + n * 0.115, (0.02, l, h), m, 0.0, R)
    def garde_corps(s, pts, z0, h=1.05, m=PEINT):
        """Garde-corps le long d'une polyligne (x, y) à la cote z0 : montants, lisse, sous-lisse, panneau ajouré."""
        for (xa, ya), (xb, yb) in zip(pts[:-1], pts[1:]):
            L = math.hypot(xb - xa, yb - ya); n = max(1, round(L / 1.6))
            for k in range(n + 1):
                x, y = xa + (xb - xa) * k / n, ya + (yb - ya) * k / n
                s.cyl((x, y, z0), (x, y, z0 + h), 0.03, m, 6, 0.0)
            s.cyl((xa, ya, z0 + h), (xb, yb, z0 + h), 0.035, m, 6, 0.0)
            s.cyl((xa, ya, z0 + h * 0.5), (xb, yb, z0 + h * 0.5), 0.025, m, 6, 0.0)
    def escalier(s, a, b, larg, m_marche=GRILLE, m_lim=SOMBRE):
        """Escalier droit de a (bas) à b (haut) : marches en caillebotis, limons, main courante d'un côté."""
        a, b = V3(a), V3(b); d = b - a; hz = d.z; hor = V3((d.x, d.y, 0)); Lh = hor.length; u = hor / Lh
        n = max(2, round(hz / 0.24)); t = UP.cross(u).normalized()
        R = Matrix((u, t, UP)).transposed().to_4x4()
        for k in range(1, n):
            p = a + u * (Lh * k / n) + UP * (hz * k / n)
            s.boite(p, (Lh / n + 0.03, larg, 0.04), m_marche, 0.0, R)
            s.boite(p + u * (Lh / n / 2), (0.03, larg, 0.06), BANDES, 0.0, R)
        for sg in (-1, 1):
            o = t * (sg * (larg / 2 + 0.04))
            s.poutre(a + o + UP * 0.05, b + o + UP * 0.05, 0.05, 0.22, m_lim, 0.006)
        o = t * (larg / 2 + 0.06)
        s.cyl(a + o + UP * 0.95, b + o + UP * 0.95, 0.03, PEINT, 6, 0.0)
        s.cyl(a + o, a + o + UP * 0.95, 0.03, PEINT, 6, 0.0); s.cyl(b + o, b + o + UP * 0.95, 0.03, PEINT, 6, 0.0)
    def gyrophare(s, c):
        c = V3(c)
        s.cyl(c, c + UP * 0.08, 0.16, SOMBRE, 12, 0.0)
        s.cyl(c + UP * 0.08, c + UP * 0.3, 0.12, GYRO, 12, 0.0)
        s.cyl(c + UP * 0.3, c + UP * 0.34, 0.13, SOMBRE, 12, 0.0)
    def hublot(s, c, n, r=0.18):
        n = V3(n).normalized(); c = V3(c)
        s.anneau(c, n, r, r + 0.08, 0.06, SOMBRE, 14)
        s.cyl(c, c + n * 0.03, r + 0.005, HUBLOT, 14, 0.0)

# ---------------------------------------------------------------- roues
def roue(nom, r, w, n, jante):
    """Pneu à crampons en chevrons (axe Y, centré), jante pleine du côté +Y, moyeu et boulons."""
    P = PieceE(nom)
    P.cyl((0, -w / 2, 0), (0, w / 2, 0), r - 0.07, CAOUT, 24, min(0.12, w * 0.12))
    n0 = len(P.ops)
    lg, ep = 2 * math.pi * r / n * 0.48, 0.1 * r / 1.75 + 0.04
    for i in range(n):
        for sg in (-1, 1):
            a = 2 * math.pi * (i + (0.5 if sg > 0 else 0)) / n
            c = V3((math.cos(a) * (r - ep / 2), sg * w * 0.24, math.sin(a) * (r - ep / 2)))
            P.boite(c, (ep, w * 0.44, lg), CAOUT, 0.0, Ry(-a) @ Rx(sg * 0.4))
    P.proche_seul(n0)
    # flancs : bourrelet ; jante extérieure et intérieure
    ns = 24 if r > 1 else 18
    for sg in (-1, 1): P.anneau((0, sg * (w / 2 - 0.02), 0), (0, sg, 0), jante + 0.05, r - 0.2, 0.04, CAOUT, ns, 0.0)
    P.anneau((0, w / 2 - 0.04, 0), (0, 1, 0), jante * 0.86, jante, 0.03, SOMBRE, ns, 0.0)
    P.cyl((0, w / 2 - 0.2, 0), (0, w / 2 - 0.04, 0), jante, PEINT, ns, 0.02)
    P.cyl((0, w / 2 - 0.06, 0), (0, w / 2 + 0.05, 0), jante * 0.42, SOMBRE, 12, 0.02)
    n0 = len(P.ops)
    P.cyl((0, -w / 2 + 0.04, 0), (0, -w / 2 + 0.16, 0), jante * 0.9, SOMBRE, 12, 0.0)
    for k in range(10 if r > 1 else 6):
        a = 2 * math.pi * k / (10 if r > 1 else 6); q = V3((math.cos(a) * jante * 0.6, w / 2 - 0.05, math.sin(a) * jante * 0.6))
        P.cyl(q, q + V3((0, 0.06, 0)), 0.035 * r / 1.75 + 0.015, SOMBRE, 6, 0.0)
    P.cyl((0, w / 2 + 0.05, 0), (0, w / 2 + 0.12, 0), jante * 0.2, PLAST, 12, 0.0)
    P.proche_seul(n0)
    return P.finir()

# ---------------------------------------------------------------- tombereau
def tombereau():
    P = PieceE('engin_tombereau', L=1.5)
    xf, xr = 3.7, -2.4
    # châssis : longerons, traverses, essieu arrière (moteurs-roues), suspensions
    for sy in (-1, 1): P.boite((0.4, sy * 0.85, 2.05), (11.6, 0.5, 0.9), SOMBRE, 0.03)
    for x in (-5.0, -0.8, 2.2, 5.4): P.cyl((x, -0.85, 2.05), (x, 0.85, 2.05), 0.22, SOMBRE, 12, 0.0)
    P.cyl((xr, -1.5, RT), (xr, 1.5, RT), 0.55, SOMBRE, 18, 0.02)
    P.sphere((xr, 0, RT), (0.9, 0.75, 0.8), SOMBRE, 14, 8)
    for sy in (-1, 1):
        P.cyl((xr, sy * 1.45, RT), (xr, sy * 1.55, RT), 0.75, SOMBRE, 18, 0.02)        # carter du moteur-roue
        P.boite((xf, sy * 2.3, RT), (0.7, 0.55, 1.0), SOMBRE, 0.03)                      # fusée
        P.cyl((xf, sy * 2.3, 2.3), (xf, sy * 2.15, 3.05), 0.13, PLAST, 10, 0.0)          # tige du vérin de suspension
        P.cyl((xf, sy * 2.15, 3.0), (xf, sy * 2.0, 4.15), 0.26, SOMBRE, 14, 0.02)        # corps du vérin
        P.cyl((xr + 0.4, sy * 1.15, 2.2), (xr + 1.7, sy * 0.95, 3.1), 0.2, SOMBRE, 12, 0.02)
        P.cyl((xf - 0.3, sy * 0.3, 1.9), (xf + 0.3, sy * 2.2, 1.9), 0.09, SOMBRE, 8, 0.0)  # biellette de direction
    # module avant (électronique de puissance, échangeurs), calandre, pare-chocs
    P.boite((5.0, 0, 3.15), (2.6, 3.2, 2.3), PEINT, 0.06)
    P.boite((6.33, 0, 3.2), (0.1, 2.7, 1.9), SOMBRE, 0.01)
    n0 = len(P.ops)
    for k in range(9): P.boite((6.4, 0, 2.4 + k * 0.2), (0.05, 2.6, 0.07), PEINT, 0.0, Ry(0.35))
    P.proche_seul(n0)
    P.boite((6.3, 0, 1.75), (0.55, 4.4, 0.65), SOMBRE, 0.04)
    P.boite((6.585, 0, 1.75), (0.02, 4.2, 0.36), BANDES, 0.0)
    # plateforme avant en caillebotis, cadre, contrefiches
    P.boite((4.9, 0, 4.44), (3.0, 7.1, 0.06), GRILLE, 0.0)
    for sy in (-1, 1):
        P.boite((4.9, sy * 3.56, 4.3), (3.0, 0.12, 0.24), SOMBRE, 0.01)
        P.cyl((4.4, sy * 1.6, 3.0), (4.4, sy * 3.45, 4.2), 0.1, SOMBRE, 8, 0.0)
        P.cyl((5.8, sy * 1.6, 3.0), (5.8, sy * 3.45, 4.2), 0.1, SOMBRE, 8, 0.0)
    for x in (3.45, 6.35): P.boite((x, 0, 4.3), (0.12, 7.2, 0.24), SOMBRE, 0.01)
    # garde-corps de la plateforme (avant et côté droit), panneaux ajourés
    P.garde_corps([(3.5, -3.56), (6.38, -3.56), (6.38, 0.6)], 4.47)
    P.garde_corps([(6.38, 1.35), (6.38, 3.56), (5.9, 3.56)], 4.47)
    # escalier en travers de la calandre, échelle jusqu'au sol
    P.escalier((6.85, -3.25, 2.1), (6.85, 0.95, 4.44), 0.7)
    P.boite((6.85, -3.62, 2.08), (0.8, 0.75, 0.05), GRILLE, 0.0)
    n0 = len(P.ops)
    for sy in (-3.9, -3.35): P.cyl((6.9, sy, 0.55), (6.9, sy, 2.1), 0.03, SOMBRE, 6, 0.0)
    for z in np.arange(0.7, 2.05, 0.3): P.cyl((6.9, -3.9, z), (6.9, -3.35, z), 0.025, SOMBRE, 6, 0.0)
    P.proche_seul(n0)
    # cabine (côté gauche) : vitrages, rétroviseurs, gyrophare
    P.boite((5.2, 2.35, 5.55), (1.95, 1.9, 2.2), PEINT, 0.06)
    P.boite((6.2, 2.35, 5.95), (0.04, 1.65, 1.0), VITRE, 0.0, Ry(-0.12))
    for sy in (1, -1): P.boite((5.3, 2.35 + sy * 0.96, 5.95), (1.5, 0.04, 0.95), VITRE, 0.0)
    P.boite((5.2, 2.35, 6.7), (2.05, 2.0, 0.1), SOMBRE, 0.02)
    P.gyrophare((6.35, 3.3, 7.07))
    n0 = len(P.ops)
    for sy in (-1, 1):
        P.cyl((6.3, sy * 3.5, 5.0), (6.55, sy * 3.85, 5.6), 0.03, SOMBRE, 6, 0.0)
        P.boite((6.55, sy * 3.85, 5.75), (0.08, 0.35, 0.55), SOMBRE, 0.01)
    P.proche_seul(n0)
    # coffret des résistances de freinage, derrière la calandre (côté droit), grilles
    P.boite((5.2, -1.7, 5.15), (1.8, 2.4, 1.3), PEINT, 0.04)
    n0 = len(P.ops)
    for k in range(8): P.boite((5.2, -2.45 + k * 0.215, 5.81), (1.6, 0.08, 0.04), SOMBRE, 0.0)
    P.proche_seul(n0)
    # phares : quatre sous la plateforme, deux sur le pare-chocs
    for y in (-2.9, -2.3, 2.3, 2.9): P.lampe((6.45, y, 4.05), (1, 0, 0), 0.38, 0.22)
    for y in (-1.6, 1.6): P.lampe((6.62, y, 2.2), (1, 0, 0), 0.3, 0.16)
    # réservoir hydraulique (gauche) et armoire électrique (droite), entre les roues
    P.boite((0.6, 2.75, 2.35), (2.0, 1.0, 1.7), PEINT, 0.05)
    P.boite((0.6, -2.75, 2.35), (2.0, 1.0, 1.7), SOMBRE, 0.04)
    n0 = len(P.ops)
    P.boite((0.6, -3.26, 2.35), (1.5, 0.03, 1.2), PLAST, 0.0)
    P.cyl((0.0, 3.26, 2.8), (0.0, 3.36, 2.8), 0.12, SOMBRE, 10, 0.0)
    P.proche_seul(n0)
    # benne : fond incliné (bec arrière relevé), ridelles, tablier avant, auvent au-dessus de la cabine
    zf, zr, xa, xb = 3.55, 4.25, 3.9, -6.2
    pente = math.atan2(zr - zf, xa - xb)
    P.prisme_y([(xa, zf), (xa, zf + 0.25), (xb, zr + 0.25), (xb - 0.7, zr + 0.75), (xb - 0.8, zr + 0.55), (xb, zr)], -3.45, 3.45, PEINT, 0.03)
    for sy in (-1, 1):
        y0, y1 = sorted((sy * 3.45, sy * 3.62))
        P.prisme_y([(xa, zf), (xa, 6.75), (-4.6, 6.75), (xb - 0.75, zr + 1.2), (xb - 0.8, zr + 0.55), (xb, zr)], y0, y1, PEINT, 0.03)
        P.boite((-0.35, sy * 3.66, 6.65), (8.9, 0.28, 0.26), PEINT, 0.03)               # lisse haute (caisson)
        for x in (-4.4, -2.4, -0.4, 1.6, 3.4):
            zb = zf + (xa - x) * math.tan(pente)
            P.boite((x, sy * 3.7, (zb + 6.55) / 2), (0.2, 0.2, 6.55 - zb), PEINT, 0.02)  # raidisseurs
        P.cyl((-5.6, sy * 1.0, 3.75), (-5.6, sy * 1.45, 3.75), 0.22, SOMBRE, 12, 0.0)     # articulation de la benne
        P.boite((-0.9, sy * 1.0, zf + (xa + 0.9) * math.tan(pente) - 0.25), (9.4, 0.35, 0.55), SOMBRE, 0.02, Ry(-pente))   # longrines
        P.cyl((1.7, sy * 1.35, 2.5), (1.2, sy * 1.35, 3.4), 0.22, SOMBRE, 12, 0.02)       # vérins de levage (rentrés)
        P.cyl((1.2, sy * 1.35, 3.4), (1.0, sy * 1.35, 3.7), 0.15, PLAST, 10, 0.0)
    P.boite((xa + 0.08, 0, 5.2), (0.16, 7.2, 3.3), PEINT, 0.03)
    P.boite((5.2, 0, 7.0), (2.7, 7.3, 0.14), PEINT, 0.03)                                 # auvent
    n0 = len(P.ops)
    for y in (-2.4, -0.8, 0.8, 2.4): P.boite((5.15, y, 6.86), (2.6, 0.14, 0.16), SOMBRE, 0.0)
    P.proche_seul(n0)
    # feux arrière, bande de signalisation arrière
    for sy in (-1, 1): P.boite((-5.22, sy * 0.85, 2.25), (0.06, 0.32, 0.18), ROUGE, 0.0)
    P.boite((-5.2, 0, 1.9), (0.06, 2.1, 0.22), BANDES, 0.0)
    return P.finir()

def charge():
    P = PieceE('engin_charge')
    from mathutils import noise
    def forme(p):                                     # tas bosselé, plus haut vers l'avant de la benne (godets successifs)
        b = 1 + 0.22 * noise.noise(V3((p.x * 2.2, p.y * 2.2, 0.5))) + 0.12 * noise.noise(V3((p.x * 6, p.y * 6, 2.0))) + 0.12 * p.x
        return V3((p.x, p.y, (p.z * b if p.z > 0 else p.z * 0.3)))
    P.sphere((-1.0, 0, 5.7), (4.8, 3.35, 1.55), REGO, 32, 14, forme=forme)
    n0 = len(P.ops)
    for k in range(34):
        x, y = rng.uniform(-4.5, 2.6), rng.uniform(-2.6, 2.6)
        q = (x + 1.0) / 4.8, y / 3.35; h = 1.55 * math.sqrt(max(0.0, 1 - q[0] ** 2 - q[1] ** 2))
        rr = rng.uniform(0.18, 0.55)
        P.sphere((x, y, 5.7 + h * 0.95 - rr * 0.35), (rr, rr * 0.8, rr * 0.7), REGO, 6, 4, Rz(rng.uniform(0, 3)) @ Rx(rng.uniform(-0.4, 0.4)))
    P.proche_seul(n0)
    return P.finir()

# ---------------------------------------------------------------- rover pressurisé
def rover():
    P = PieceE('engin_rover')
    # châssis, bras de suspension, moteurs-roues, garde-boue
    P.boite((0, 0, 0.95), (6.6, 1.5, 0.35), SOMBRE, 0.03)
    for x in (2.5, 0.0, -2.5):
        for sy in (-1, 1):
            P.cyl((x - 0.55, sy * 0.7, 1.0), (x, sy * 1.3, RR), 0.08, SOMBRE, 8, 0.0)
            P.cyl((x, sy * 1.25, RR), (x, sy * 1.4, RR), 0.3, SOMBRE, 14, 0.01)
            P.cyl((x + 0.25, sy * 1.15, 0.85), (x + 0.4, sy * 1.0, 1.45), 0.06, PLAST, 8, 0.0)
            P.boite((x, sy * 1.68, 1.6), (1.75, 0.72, 0.07), PEINT, 0.015)
            for dx in (-1, 1): P.boite((x + dx * 0.92, sy * 1.68, 1.35), (0.07, 0.72, 0.5), PEINT, 0.01, Ry(dx * 0.5))
            P.boite((x, sy * 1.3, 1.45), (0.3, 0.12, 0.3), SOMBRE, 0.0)
    # coque pressurisée : trois viroles, cerclages
    prof = [(-1.05, 1.1), (1.05, 1.1), (1.25, 1.3), (1.25, 2.7), (0.95, 3.05), (-0.95, 3.05), (-1.25, 2.7), (-1.25, 1.3)]
    xs = [-3.45, -1.5, 0.45, 2.25]
    for i in range(3): P.prisme(prof, xs[i] + 0.012, xs[i + 1] - 0.012, PEINT, 0.025)
    rib = decale(prof, 0.04)
    for x in xs[1:-1]: P.prisme(rib, x - 0.07, x + 0.07, PEINT, 0.02)
    P.prisme(decale(prof, 0.06), -3.5, -3.38, SOMBRE, 0.02, inner=decale(prof, -0.2))
    # poste de pilotage vitré à l'avant
    P.prisme_y([(2.2, 1.1), (3.55, 1.1), (3.78, 1.55), (3.2, 2.85), (2.7, 3.05), (2.2, 3.05)], -1.22, 1.22, PEINT, 0.04)
    a = math.atan2(2.85 - 1.65, 3.2 - 3.72)
    mid = V3(((3.72 + 3.2) / 2, 0, (1.65 + 2.85) / 2)); nn = V3((math.sin(a), 0, -math.cos(a)))
    if nn.x < 0: nn = -nn
    P.boite(mid + nn * 0.025, (1.18, 2.1, 0.04), VITRE, 0.0, Ry(-a))
    P.boite(mid + nn * 0.05, (1.2, 0.08, 0.06), SOMBRE, 0.0, Ry(-a))
    for sy in (-1, 1): P.boite((2.85, sy * 1.235, 2.35), (0.8, 0.03, 0.55), VITRE, 0.0)
    # sas arrière : bride, porte ronde, volant, lampe
    P.anneau((-3.5, 0, 2.05), (-1, 0, 0), 0.55, 0.72, 0.1, SOMBRE, 24)
    P.cyl((-3.5, 0, 2.05), (-3.62, 0, 2.05), 0.56, PEINT, 24, 0.02)
    P.anneau((-3.63, 0, 2.05), (-1, 0, 0), 0.13, 0.17, 0.04, SOMBRE, 12)
    P.lampe((-3.55, 0, 2.9), (-1, 0, 0), 0.4, 0.1)
    # hublots, coffres latéraux, bande
    for x in (-2.5, -0.55, 1.35):
        for sy in (-1, 1): P.hublot((x, sy * 1.25, 2.35), (0, sy, 0))
    for sy in (-1, 1):
        P.boite((-0.5, sy * 1.28, 1.45), (5.4, 0.06, 0.1), BANDES, 0.0)
    # toit : galerie, radiateur, rampe de phares, gyrophare, antennes, petite parabole
    for sy in (-1, 1): P.boite((-0.6, sy * 0.75, 3.15), (4.4, 0.08, 0.12), SOMBRE, 0.0)
    P.boite((-1.4, 0, 3.22), (2.2, 1.3, 0.06), SOMBRE, 0.0)
    P.boite((2.55, 0, 3.12), (0.2, 1.6, 0.14), SOMBRE, 0.01)
    P.boite((2.66, 0, 3.12), (0.02, 1.4, 0.08), LAMPE, 0.0)
    P.gyrophare((0.4, 0.55, 3.05))
    n0 = len(P.ops)
    P.cyl((-2.9, -0.6, 3.05), (-2.9, -0.6, 4.3), 0.02, SOMBRE, 6, 0.0)
    P.cyl((-2.6, 0.6, 3.05), (-2.6, 0.6, 3.6), 0.04, SOMBRE, 6, 0.0)
    dn = V3((-0.4, 0.3, 0.85)).normalized()
    P.sphere(V3((-2.6, 0.6, 3.75)), (0.35, 0.35, 0.07), PEINT, 14, 6, rot_vers(dn), lambda p: V3((p.x, p.y, p.z if p.z < 0 else p.z * 0.3)))
    P.proche_seul(n0)
    # phares, feux, pare-chocs
    for sy in (-1, 1):
        P.lampe((3.75, sy * 0.85, 1.4), (1, 0, 0), 0.3, 0.14)
        P.boite((-3.42, sy * 1.0, 1.35), (0.05, 0.25, 0.14), ROUGE, 0.0)
    P.boite((3.6, 0, 1.0), (0.35, 2.3, 0.3), SOMBRE, 0.03); P.boite((-3.45, 0, 1.0), (0.3, 2.3, 0.3), SOMBRE, 0.03)
    return P.finir()

# ---------------------------------------------------------------- porte-conteneurs
def porteur():
    P = PieceE('engin_porteur')
    # châssis, plateau, verrous tournants
    for sy in (-1, 1): P.boite((-0.1, sy * 0.55, 1.6), (15.6, 0.3, 0.45), SOMBRE, 0.0)
    P.boite((-1.35, 0, 1.95), (13.1, 2.6, 0.22), SOMBRE, 0.03)
    for sy in (-1, 1): P.boite((-1.35, sy * 1.3, 1.9), (13.1, 0.1, 0.34), PEINT, 0.01)
    # conteneurs de 6 m (fret de l'astroport), pièces de coin
    for xc, m in ((-4.5, CONT_A), (1.8, CONT_B)):
        P.boite((xc, 0, 2.06 + 1.295), (6.06, 2.44, 2.59), m, 0.02)
        n0 = len(P.ops)
        for sx in (-1, 1):
            for sy in (-1, 1):
                for z in (2.12, 4.6): P.boite((xc + sx * 2.98, sy * 1.17, z), (0.18, 0.16, 0.14), SOMBRE, 0.0)
        P.proche_seul(n0)
        for k in range(4): P.cyl((xc - 3.05, -0.9 + k * 0.6, 2.25), (xc - 3.05, -0.9 + k * 0.6, 4.5), 0.03, SOMBRE, 6, 0.0)   # barres de porte
        for sx in (-1, 1):
            for sy in (-1, 1): P.boite((xc + sx * 2.95, sy * 1.14, 3.35), (0.16, 0.16, 2.5), SOMBRE, 0.0)             # montants d'angle
    # cabine avancée pressurisée, vitrage, gyrophare, phares
    P.prisme_y([(5.6, 1.7), (7.7, 1.7), (7.9, 2.1), (7.6, 3.7), (7.2, 4.1), (5.6, 4.1)], -1.3, 1.3, PEINT, 0.05)
    a = math.atan2(3.7 - 2.1, 7.6 - 7.9)
    mid = V3(((7.9 + 7.6) / 2, 0, (2.1 + 3.7) / 2)); nn = V3((math.sin(a), 0, -math.cos(a)))
    if nn.x < 0: nn = -nn
    P.boite(mid + nn * 0.025 + V3((0, 0, 0.25)), (0.85, 2.3, 0.04), VITRE, 0.0, Ry(-a))
    for sy in (-1, 1): P.boite((6.9, sy * 1.305, 3.2), (1.1, 0.03, 0.7), VITRE, 0.0)
    P.boite((5.25, 0, 3.0), (0.6, 2.4, 1.8), SOMBRE, 0.03)                         # batteries derrière la cabine
    P.gyrophare((6.4, 0.6, 4.1))
    for sy in (-1, 1): P.lampe((7.95, sy * 0.95, 1.5), (1, 0, 0), 0.3, 0.14)
    P.boite((7.85, 0, 1.2), (0.35, 2.6, 0.35), SOMBRE, 0.03)
    P.boite((8.03, 0, 1.2), (0.02, 2.4, 0.2), BANDES, 0.0)
    # garde-boue, feux, pare-chocs arrière
    for x in (6.4, 2.7, -5.7):
        for sy in (-1, 1):
            w = 1.75 if x == 6.4 else 3.1
            P.boite((x, sy * 1.3, 1.62), (w, 0.62, 0.06), SOMBRE, 0.01)
    for sy in (-1, 1): P.boite((-7.97, sy * 1.0, 1.55), (0.05, 0.3, 0.14), ROUGE, 0.0)
    P.boite((-7.95, 0, 1.2), (0.25, 2.5, 0.25), SOMBRE, 0.02)
    P.boite((-8.09, 0, 1.2), (0.02, 2.3, 0.16), BANDES, 0.0)
    return P.finir()

# ---------------------------------------------------------------- chenilles (pelle, foreuse)
def chenille(P, y, L, l, h, r_bout):
    """Chenille le long de X centrée en y : longeron, barbotin et roue folle, galets, patins ; de loin, un bloc."""
    x0, x1 = -L / 2 + r_bout, L / 2 - r_bout; zc = r_bout
    P.boite((0, y, h * 0.55), (L - 2 * r_bout, l * 0.7, h * 0.55), SOMBRE, 0.04)
    for x in (x0, x1): P.cyl((x, y - l * 0.38, zc), (x, y + l * 0.38, zc), r_bout * 0.9, SOMBRE, 16, 0.02)
    n0 = len(P.ops)
    pas = 0.32 * (r_bout / 0.8) ** 0.5
    n = max(4, round((x1 - x0) / pas))
    for k in range(n + 1):
        x = x0 + (x1 - x0) * k / n
        for z in (0.06 * r_bout / 0.8 + 0.04, 2 * r_bout - 0.07):
            P.boite((x, y, z), (pas * 0.86, l, 0.1 * r_bout / 0.8 + 0.06), SOMBRE, 0.0)
    for x, sg in ((x0, -1), (x1, 1)):
        for k in range(1, 8):
            a = (math.pi / 2 + k * math.pi / 8) if sg < 0 else (-math.pi / 2 + k * math.pi / 8)
            c = V3((x + math.cos(a) * (r_bout - 0.05), y, zc + math.sin(a) * (r_bout - 0.05)))
            P.boite(c, (0.12, l, pas * 0.86), SOMBRE, 0.0, Ry(-a))
    for k in range(5): P.cyl((x0 + (x1 - x0) * (k + 0.5) / 5, y - l * 0.3, 0.38), (x0 + (x1 - x0) * (k + 0.5) / 5, y + l * 0.3, 0.38), 0.3, SOMBRE, 12, 0.0)
    P.proche_seul(n0)
    n0 = len(P.ops)
    P.boite((0, y, r_bout), (L, l, 2 * r_bout), SOMBRE, 0.0)
    P.loin_seul(n0)

# ---------------------------------------------------------------- pelle électrique à câbles
def pelle():
    P = PieceE('engin_pelle', L=2.0)
    for sy in (-1, 1): chenille(P, sy * 4.3, 12.5, 2.0, 2.6, 1.3)
    P.boite((0, 0, 1.9), (5.0, 6.6, 1.6), SOMBRE, 0.05)
    P.cyl((0, 0, 2.6), (0, 0, 3.4), 3.4, SOMBRE, 32, 0.03)
    # plateforme tournante, contrepoids
    P.boite((-1.2, 0, 3.7), (13.4, 10.2, 0.6), SOMBRE, 0.04)
    P.boite((-7.4, 0, 5.4), (1.8, 8.4, 3.4), SOMBRE, 0.08)
    # salle des machines : caisson, joints de panneaux, grilles d'aération, portes
    P.boite((-2.4, 0, 6.6), (9.2, 8.6, 5.2), PEINT, 0.06)
    n0 = len(P.ops)
    for x in np.arange(-6.2, 2.2, 1.55):
        for sy in (-1, 1): P.boite((x, sy * 4.31, 6.6), (0.07, 0.03, 5.0), SOMBRE, 0.0)
    P.proche_seul(n0)
    for sy in (-1, 1):
        for x in (-5.0, -1.2):
            P.boite((x, sy * 4.32, 7.6), (2.2, 0.06, 1.6), SOMBRE, 0.01)
            n0 = len(P.ops)
            for k in range(7): P.boite((x, sy * 4.36, 6.95 + k * 0.21), (2.0, 0.05, 0.06), PEINT, 0.0, Rx(sy * 0.5))
            P.proche_seul(n0)
        P.boite((1.0, sy * 4.33, 5.3), (1.0, 0.07, 2.2), PEINT, 0.02)
        P.boite((1.0, sy * 4.37, 5.3), (0.8, 0.02, 0.06), SOMBRE, 0.0)
    P.boite((-7.0, 0, 7.0), (0.06, 6.0, 2.6), SOMBRE, 0.01)
    # toit : caillebotis, garde-corps, évents, transformateur
    P.boite((-2.4, 0, 9.24), (9.0, 8.4, 0.06), GRILLE, 0.0)
    P.garde_corps([(-6.9, -4.2), (2.1, -4.2), (2.1, 4.2), (-6.9, 4.2), (-6.9, -4.2)], 9.27)
    for x, y in ((-5.0, -2.0), (-3.0, -2.0), (-5.0, 2.0)):
        P.cyl((x, y, 9.2), (x, y, 10.0), 0.6, SOMBRE, 16, 0.02)
        P.cyl((x, y, 10.0), (x, y, 10.1), 0.7, SOMBRE, 16, 0.0)
    P.boite((-0.5, 2.6, 9.8), (1.8, 1.6, 1.1), PEINT, 0.04)
    # cabine sur l'avant gauche : socle, vitrages, phares, gyrophare
    P.boite((3.5, 3.3, 4.6), (2.0, 2.0, 1.2), SOMBRE, 0.03)
    P.boite((3.5, 3.3, 6.6), (2.6, 2.4, 2.8), PEINT, 0.06)
    P.boite((4.82, 3.3, 7.0), (0.04, 2.1, 1.4), VITRE, 0.0, Ry(-0.1))
    P.boite((3.6, 4.52, 7.0), (2.0, 0.04, 1.3), VITRE, 0.0)
    P.boite((3.5, 3.3, 8.05), (2.9, 2.7, 0.12), SOMBRE, 0.02)
    P.gyrophare((3.0, 3.9, 8.1))
    for y in (2.6, 4.0): P.lampe((4.75, y, 8.4), (1, 0, 0), 0.45, 0.3)
    for y in (-3.6, -1.6): P.lampe((2.2, y, 9.6), (1, 0, 0), 0.5, 0.32)
    for sy in (-1, 1): P.lampe((-6.4, sy * 4.0, 9.6), (-1, 0, 0), 0.4, 0.28)
    # passerelles du pont, garde-corps, escalier d'accès depuis le sol (côté gauche, vers l'arrière)
    P.boite((3.0, -2.3, 4.03), (2.6, 5.0, 0.06), GRILLE, 0.0)
    P.garde_corps([(4.3, -1.5), (4.3, -4.9), (-7.0, -4.9)], 4.06)
    P.garde_corps([(2.2, 4.9), (-4.0, 4.9)], 4.06)
    P.escalier((-8.6, 5.75, 0.0), (-4.3, 5.75, 4.0), 0.8)
    P.boite((-4.0, 5.3, 4.0), (0.8, 1.2, 0.06), GRILLE, 0.0)
    # portique (chevalement en A) et suspentes de la flèche
    apex = V3((-1.6, 0, 17.0))
    for sy in (-1, 1):
        P.cyl((1.6, sy * 3.6, 9.2), apex + V3((0, sy * 1.2, 0)), 0.32, PEINT, 12, 0.02)
        P.cyl((-5.8, sy * 3.6, 9.2), apex + V3((0, sy * 1.2, 0)), 0.32, PEINT, 12, 0.02)
    P.cyl(apex + V3((0, -1.5, 0)), apex + V3((0, 1.5, 0)), 0.42, SOMBRE, 14, 0.02)
    foot, tip = V3((4.2, 0, 4.6)), V3((15.2, 0, 19.8))
    for sy in (-1, 1): P.cyl(apex + V3((0, sy * 0.9, 0)), tip + V3((-0.5, sy * 0.6, 0.7)), 0.06, SOMBRE, 6, 0.0)
    # flèche : poutre-caisson effilée, poulies de tête, pied articulé
    d = (tip - foot).normalized(); nz = V3((-d.z, 0, d.x))
    for sy in (-1, 1):
        y0, y1 = sorted((sy * 0.95, sy * 0.7))
        P.prisme_y([(foot - nz * 0.9).xz, (tip - nz * 0.5).xz, (tip + nz * 0.5).xz, (foot + nz * 0.9).xz], y0, y1, PEINT, 0.03)
    for t in np.linspace(0.06, 0.94, 7):
        p = foot + (tip - foot) * t; hh = 0.9 + (0.5 - 0.9) * t
        P.boite(p - nz * (hh - 0.08), (0.25, 1.65, 0.1), PEINT, 0.0, Ry(-math.atan2(d.z, d.x)))
        P.boite(p + nz * (hh - 0.08), (0.25, 1.65, 0.1), PEINT, 0.0, Ry(-math.atan2(d.z, d.x)))
    P.poutre(foot - nz * 0.82 + d * 0.3, tip - nz * 0.42, 1.5, 0.08, PEINT, 0.0, haut=nz)
    P.poutre(foot + nz * 0.82 + d * 0.3, tip + nz * 0.42, 1.5, 0.08, PEINT, 0.0, haut=nz)
    P.cyl(foot + V3((0, -1.3, 0)), foot + V3((0, 1.3, 0)), 0.4, SOMBRE, 14, 0.02)
    for sy in (-1, 1): P.boite((3.9, sy * 1.3, 4.3), (1.4, 0.3, 1.2), SOMBRE, 0.02)
    for sy in (-0.45, 0.45): P.cyl(tip + V3((0, sy - 0.13, 0)), tip + V3((0, sy + 0.13, 0)), 1.45, SOMBRE, 24, 0.02)
    P.cyl(tip + V3((0, -0.75, 0)), tip + V3((0, 0.75, 0)), 0.2, SOMBRE, 10, 0.0)
    P.lampe(foot + (tip - foot) * 0.55 - nz * 0.95, (0.7, 0, -0.7), 0.5, 0.3)
    # balancier (bras du godet) traversant la selle, à mi-flèche
    selle = foot + (tip - foot) * 0.48
    dip = V3((12.6, 0, 8.4))                                   # godet levé, au-dessus du pied du front de taille
    u = (dip - selle).normalized(); h0 = selle - u * 3.2
    for sy in (-1, 1): P.poutre(h0 + V3((0, sy * 0.5, 0)), dip - u * 0.8 + V3((0, sy * 0.5, 0)), 0.38, 0.75, PEINT, 0.02, haut=V3((0, 0, 1)))
    P.boite(selle, (1.6, 1.5, 1.5), SOMBRE, 0.04, Ry(-math.atan2(u.z, u.x)))
    P.cyl(selle + V3((0, -1.0, 0)), selle + V3((0, 1.0, 0)), 0.35, SOMBRE, 12, 0.0)
    # godet : caisse, lèvre, dents, porte de fond, anse et câbles de levage
    ux = V3((u.x, 0, u.z)).normalized(); uz = V3((-ux.z, 0, ux.x))
    if uz.z < 0: uz = -uz
    ang = -math.atan2(u.z, u.x)
    c = dip + ux * 0.8 - uz * 0.6
    P.boite(c, (2.8, 3.6, 3.2), PEINT, 0.06, Ry(ang))
    P.boite(c - ux * 1.5, (0.3, 3.8, 3.3), SOMBRE, 0.03, Ry(ang))
    P.boite(c + ux * 0.2 - uz * 1.7, (3.0, 3.75, 0.3), SOMBRE, 0.03, Ry(ang))
    n0 = len(P.ops)
    for k in range(5):
        q = c + ux * 1.45 - uz * 1.75 + V3((0, -1.5 + k * 0.75, 0))
        P.boite(q + ux * 0.25, (0.6, 0.3, 0.26), ROUILLE, 0.02, Ry(ang))
    P.proche_seul(n0)
    bail = c + uz * 2.2 + ux * 0.4
    for sy in (-1, 1): P.cyl(c + uz * 1.4 + V3((0, sy * 1.6, 0)), bail + V3((0, sy * 0.3, 0)), 0.08, SOMBRE, 6, 0.0)
    for sy in (-0.45, 0.45): P.cyl(tip + V3((0.9, sy, -0.9)), bail + V3((0, sy, 0)), 0.06, SOMBRE, 6, 0.0)
    # câble d'alimentation traînant au sol, depuis l'arrière du châssis
    pts = [V3((-3.2, -2.0, 1.2)), V3((-6.5, -2.4, 0.4)), V3((-8.8, -3.8, 0.12)), V3((-9.4, -8.0, 0.12)), V3((-9.0, -13.0, 0.12)), V3((-9.5, -19.0, 0.12))]
    P.tube(pts, 0.1, CAOUT, 8)
    return P.finir()

# ---------------------------------------------------------------- foreuse de tir
def foreuse():
    P = PieceE('engin_foreuse', L=1.5)
    for sy in (-1, 1): chenille(P, sy * 1.75, 8.4, 1.0, 1.4, 0.7)
    P.boite((0, 0, 1.65), (9.6, 3.9, 0.5), SOMBRE, 0.04)
    # groupe moteur (compresseur, pompes) à l'arrière : caisson, grilles, radiateur
    P.boite((-2.6, 0, 3.15), (4.2, 3.6, 2.5), PEINT, 0.06)
    for sy in (-1, 1):
        P.boite((-2.6, sy * 1.81, 3.4), (2.6, 0.05, 1.2), SOMBRE, 0.01)
        n0 = len(P.ops)
        for k in range(6): P.boite((-2.6, sy * 1.85, 2.95 + k * 0.19), (2.4, 0.04, 0.05), PEINT, 0.0, Rx(sy * 0.5))
        P.proche_seul(n0)
    P.boite((-4.72, 0, 3.15), (0.06, 3.0, 2.0), SOMBRE, 0.01)
    P.cyl((-1.6, 0.9, 4.4), (-1.6, 0.9, 5.4), 0.15, SOMBRE, 10, 0.0)
    # cabine (côté gauche, à côté du mât)
    P.boite((1.5, 1.0, 3.2), (2.0, 1.8, 2.6), PEINT, 0.06)
    P.boite((2.52, 1.0, 3.5), (0.04, 1.5, 1.2), VITRE, 0.0)
    P.boite((1.5, 1.92, 3.5), (1.6, 0.04, 1.1), VITRE, 0.0)
    P.boite((1.5, 1.0, 4.55), (2.2, 2.0, 0.1), SOMBRE, 0.02)
    P.gyrophare((1.0, 1.5, 4.6))
    P.lampe((2.55, 1.5, 4.3), (1, 0, 0), 0.4, 0.25)
    # pont du mât, garde-corps
    P.boite((0.9, -1.0, 1.93), (2.6, 1.8, 0.06), GRILLE, 0.0)
    P.garde_corps([(-0.4, -1.95), (2.3, -1.95)], 1.96)
    # mât en treillis : membrures, entretoises (de près), bloc plein (de loin)
    mx, z0, z1, ax, ay = 3.9, 1.9, 25.5, 0.5, 0.6
    for sx in (-1, 1):
        for sy in (-1, 1): P.cyl((mx + sx * ax, sy * ay, z0), (mx + sx * ax, sy * ay, z1), 0.1, PEINT, 8, 0.0)
    n0 = len(P.ops)
    n = 20
    for k in range(n):
        za, zb = z0 + (z1 - z0) * k / n, z0 + (z1 - z0) * (k + 1) / n
        for sx in (-1, 1): P.cyl((mx + sx * ax, -ay if k % 2 else ay, za), (mx + sx * ax, ay if k % 2 else -ay, zb), 0.045, PEINT, 6, 0.0)
        for sy in (-1, 1): P.cyl((mx - ax if k % 2 else mx + ax, sy * ay, za), (mx + ax if k % 2 else mx - ax, sy * ay, zb), 0.045, PEINT, 6, 0.0)
        P.boite((mx, 0, za), (2 * ax, 2 * ay, 0.06), SOMBRE, 0.0) if k % 4 == 0 else None
    P.proche_seul(n0)
    n0 = len(P.ops)
    P.boite((mx, 0, (z0 + z1) / 2), (2 * ax + 0.1, 2 * ay + 0.1, z1 - z0), PEINT, 0.0)
    P.loin_seul(n0)
    P.cyl((mx, 0, 0.0), (mx, 0, z1), 0.13, SOMBRE, 10, 0.0)                  # train de tiges
    P.boite((mx, 0, 13.5), (1.3, 1.5, 1.4), SOMBRE, 0.03)                     # tête de rotation
    P.boite((mx, 0, z1 + 0.4), (1.4, 1.5, 0.8), SOMBRE, 0.03)                 # moufle de tête
    P.cyl((mx, 0, z1 + 0.8), (mx, 0, z1 + 1.0), 0.12, ROUGE, 8, 0.0)          # feu d'obstacle
    for z in (9.0, 17.0): P.lampe((mx - 0.6, 0, z), (-0.6, 0, -0.8), 0.4, 0.25)
    # vérins de relevage du mât, râtelier de tiges, jupe à poussière
    for sy in (-1, 1):
        P.cyl((2.9, sy * 1.3, 2.0), (3.4, sy * 0.65, 8.5), 0.15, SOMBRE, 10, 0.02)
        P.cyl((3.4, sy * 0.65, 8.5), (3.5, sy * 0.62, 9.0), 0.09, PLAST, 8, 0.0)
    for k in range(5): P.cyl((mx - 0.2 + (k % 2) * 0.25, -1.05 - (k // 2) * 0.22, 3.0), (mx - 0.2 + (k % 2) * 0.25, -1.05 - (k // 2) * 0.22, 13.5), 0.09, SOMBRE, 8, 0.0)
    P.cyl((mx, 0, 0.0), (mx, 0, 0.9), 0.75, CAOUT, 18, 0.03)
    # vérins de calage aux quatre coins
    for sx, x in ((-1, -4.6), (1, 4.6)):
        for sy in (-1, 1):
            P.cyl((x, sy * 1.6, 0.25), (x, sy * 1.6, 1.9), 0.17, SOMBRE, 10, 0.02)
            P.boite((x, sy * 1.6, 0.1), (0.7, 0.7, 0.2), SOMBRE, 0.02)
    return P.finir()

# ---------------------------------------------------------------- cuisson
def poser(nom, M):
    o = C.PIECES[nom][0].copy(); o.matrix_world = M; bpy.context.scene.collection.objects.link(o); return o

def roues_posees(nom):
    return [poser(r, Matrix.Translation((x, y, z)) @ (Rz(math.pi) if y < 0 else Matrix())) for r, x, y, z in ROUES[nom]]

def poussiere_uniforme(nom, g=0.18):
    """Roues : elles tournent, la poussière ne peut dépendre ni du haut ni du bas : une couche uniforme (G constant)."""
    for o in C.PIECES[nom]:
        ca = o.data.color_attributes['couleur']; c = np.empty(len(ca.data) * 4, np.float32); ca.data.foreach_get('color', c)
        c = c.reshape(-1, 4); c[:, 1] = g; ca.data.foreach_set('color', c.ravel())

def uv_echelle(nom, k):
    for o in C.PIECES[nom]:
        uv = o.data.uv_layers[0]; a = np.empty(len(uv.data) * 2, np.float32); uv.data.foreach_get('uv', a); uv.data.foreach_set('uv', a * k)

NOMS = ['engin_pelle', 'engin_foreuse', 'engin_tombereau', 'engin_charge', 'engin_rover', 'engin_porteur', 'engin_roue_tombereau', 'engin_roue_rover']
if __name__ == '__main__':
    C.init()
    roue('engin_roue_tombereau', RT, 0.95, 22, 1.05); roue('engin_roue_rover', RR, 0.55, 18, 0.42)
    tombereau(); charge(); rover(); porteur(); pelle(); foreuse()
    s0 = C.sol(0.0, 'sol')
    for nom in ('engin_tombereau', 'engin_rover', 'engin_porteur'):
        rp = roues_posees(nom)
        C.cuire_piece(nom, (*rp, s0), z_sol=0.0)
        for o in rp: bpy.data.objects.remove(o)
    C.cuire_piece('engin_charge', ('engin_tombereau',))
    uv_echelle('engin_charge', 0.25)
    C.cuire_piece('engin_pelle', (s0,), z_sol=0.0); C.cuire_piece('engin_foreuse', (s0,), z_sol=0.0)
    for r in ('engin_roue_tombereau', 'engin_roue_rover'):
        C.cuire_piece(r); poussiere_uniforme(r)
    bpy.data.objects.remove(s0)
    C.exporter_kit(NOMS, C.sortie('engins.glb'))
    if C.RENDUS:
        T = lambda x, y, z, rz=0: Matrix.Translation((x, y, z)) @ Rz(rz)
        P = {n: C.PIECES[n][0] for n in NOMS} | {n + '__loin': C.PIECES[n][1] for n in NOMS}
        poses = [('engin_pelle', T(0, 0, 0)), ('engin_foreuse', T(-14, 18, 0, 0.4)),
                 ('engin_tombereau', T(-2, -16, 0)), ('engin_charge', T(-2, -16, 0)),
                 ('engin_rover', T(-30, -6, 0, 0.6)), ('engin_porteur', T(-34, 10, 0, -0.3)),
                 ('engin_tombereau__loin', T(14, -20, 0, 0.5))]
        for veh, M in (('engin_tombereau', T(-2, -16, 0)), ('engin_rover', T(-30, -6, 0, 0.6)), ('engin_porteur', T(-34, 10, 0, -0.3))):
            for r, x, y, z in ROUES[veh]: poses.append((r, M @ Matrix.Translation((x, y, z)) @ (Rz(math.pi) if y < 0 else Matrix())))
        C.bpy.context.scene.render.resolution_percentage = 50          # une seule carte graphique pour toutes les sessions
        C.controle(P, poses, (('fosse', (30, -34, 14), (0, -2, 6)), ('vehicules', (-16, -12, 5), (-31, 2, 2.0)),
                              ('tombereau', (8, -26, 5), (-2, -16, 3.5))), C.RENDUS)
