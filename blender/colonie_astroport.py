# ============================================================================
#  COLONIE (Ashar IV) — kit de l'astroport : aires de posé, navettes, terminal, tour de contrôle, hangars, réservoirs,
#  balisage de piste (lot « Astroport » du rendu réaliste de la colonie, docs/colonie-realiste.md)
#
#  blender -b --factory-startup -P blender/colonie_astroport.py -- <dossier du projet> [dossier des rendus de contrôle]
#      COLONIE_Q (0,25 essais → 1 final) : nombre de rayons de la cuisson des sommets
#
#  Sortie : modeles/colonie/astroport.glb (Draco, sans images) : un nœud par pièce et sa version lointaine
#  « <nom>__loin » ; matériaux nommés (hab_*, ville_*, col_*, port_orange : surface/kit-colonie.js, EXTRA).
#  Repère Blender : Z vers le haut, en mètres ; export glTF Y-up : (x, y, z) Blender → (x, z, −y) dans la page.
#  Outils communs : colonie_commun.py (Piece, cuisson, export).
#
#  Pièces (origine au sol, z = 0) :
#    port_mur          panneau préfabriqué du mur pare-souffle des aires (régolithe fritté, 6,6 m de corde, 9 m de haut) :
#                      contrefort côté −Y (dehors), déflecteur d'acier incliné vers +Y (vers le centre de l'aire) ;
#                      origine au pied du panneau, sur le cercle de 54 m
#    port_aire         équipement d'une aire, origine au centre : 8 feux encastrés à 38 m (bleus et verts), trappes de
#                      service, poste d'avitaillement, 3 mâts d'éclairage de 16 m (à 47 m, angles 0 et ±120° autour de +X)
#    port_navette      navette posée : propulsion (5 tuyères, bouclier), 4 trains, coque en viroles, hublots, cabine,
#                      échelle et sas côté +X, porte de soute côté −X, propulseurs d'attitude, feu rouge au sommet ;
#                      sortie des tuyères à z = 3,2 m
#    port_terminal     travée de 20 m du terminal (X le long du bâtiment, −Y côté aires) : verrière inclinée, portiques,
#                      talus de régolithe au dos, toiture technique
#    port_terminal_o / port_terminal_e : pignons ouest (−X) et est (+X), 5 m, sas de véhicules
#    port_passerelle   passerelle d'embarquement (vers −Y depuis la façade) : rotonde, deux tunnels, bogie, cabine
#    port_tour         tour de contrôle : fût fritté, escalier, étage technique, vigie vitrée, radar, mât et feu (55 m)
#    port_hangar       hangar en arche de 70 × 48 m (X le long), portes coulissantes aux deux bouts, talus latéraux
#    port_reservoir    sphère de 20 m sur huit pieds, échelle, passerelle sommitale, tuyauterie
#    port_feu_b / port_feu_v / port_feu_r : feux de bord de piste (blanc-bleu), de seuil (vert) et de fin (rouge)
# ============================================================================
import math, os, sys, random
from contextlib import contextmanager
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import colonie_commun as C
from colonie_commun import Piece, V3, UP, Matrix, rot_vers, log
from colonie_commun import PEINT, SOMBRE, ROUILLE, SACS, GRILLE, GARDE, BANDES, PLAST, CAOUT, HUBLOT, LAMPE, ROUGE
import numpy as np

rng = random.Random(1017)
STRIE, BETON, TOLE_OND, TOLE_NERV, VITRE = 'ville_beton_strie', 'ville_beton_sale', 'ville_tole_ondulee', 'ville_tole_nervuree', 'ville_vitre'
METAL = 'ville_metal_peint'
ORANGE, LAMPEB, VERT, VITRE_COL = 'port_orange', 'col_lampeB', 'col_vert', 'col_vitre'
TEINTES = {ORANGE: 0xc0642a, STRIE: 0xb39278, BETON: 0x9a8f84, TOLE_OND: 0xb8b4aa, TOLE_NERV: 0x9aa0a4, VITRE: 0x1b242b,
           METAL: 0xa8a8a0, LAMPEB: 0xc8e0ff, VERT: 0x30ff60, VITRE_COL: 0x1c242c}

def Rz(a): return Matrix.Rotation(a, 4, 'Z')
def Rx(a): return Matrix.Rotation(a, 4, 'X')
def Ry(a): return Matrix.Rotation(a, 4, 'Y')
def pol(r, a, z=0.0): return V3((r * math.cos(a), r * math.sin(a), z))

def ann(P, c, axe, r0, r1, ep, m, n=20):
    """Anneau sans biseau (un anneau biseauté coûte des milliers de triangles)."""
    P.anneau(c, axe, r0, r1, ep, m, n, 0.0)

@contextmanager
def reglages(maille=None, seuil=None):
    """Maille de la densification (m, 1 par défaut) et seuil des détails de la version lointaine, pour une pièce :
    les grands ouvrages ont une maille plus lâche, les petits feux gardent tout au loin."""
    d0, s0 = C.densifier, C.SEUIL_LOIN
    if maille: C.densifier = lambda bm, aire=0.5, L=1.0: d0(bm, aire, maille)
    if seuil is not None: C.SEUIL_LOIN = seuil
    try: yield
    finally: C.densifier, C.SEUIL_LOIN = d0, s0

def garde_corps(P, pts, h=1.05, r=0.03):
    """Main courante et montants le long d'une polyligne (au niveau du plancher)."""
    for a, b in zip(pts[:-1], pts[1:]):
        a, b = V3(a), V3(b)
        P.cyl(a + UP * h, b + UP * h, r, SOMBRE, 8, 0.0)
        P.cyl(a + UP * h * 0.5, b + UP * h * 0.5, r * 0.7, SOMBRE, 6, 0.0)
        n = max(1, int((b - a).length / 1.6))
        for k in range(n + 1): q = a.lerp(b, k / n); P.cyl(q, q + UP * h, r, SOMBRE, 6, 0.0)

def echelle(P, a, b, larg=0.5, pas=0.32, m=SOMBRE):
    """Échelle droite de a à b (pieds), barreaux tous les `pas` m."""
    a, b = V3(a), V3(b); d = b - a; L = d.length
    t = d.cross(UP).normalized() if abs(d.normalized().z) < 0.95 else V3((0, 1, 0))
    for s in (-1, 1): P.cyl(a + t * s * larg / 2, b + t * s * larg / 2, 0.035, m, 8, 0.0)
    for k in range(1, int(L / pas)):
        q = a + d * (k * pas / L); P.cyl(q - t * larg / 2, q + t * larg / 2, 0.018, m, 6, 0.0)

# ================================================================ aires de posé
R_MUR, N_MUR = 54.0, 40

def mur():
    """Panneau du mur pare-souffle : régolithe fritté imprimé, déflecteur d'acier au sommet, contrefort au dos."""
    P = Piece('port_mur')
    L = 2 * R_MUR * math.sin(5.0 / N_MUR / 2) - 0.16           # corde d'un pas (5 rad en 40 panneaux), moins le joint
    P.boite((0, 0, -0.25), (L + 0.16, 1.8, 0.5), BETON, 0.02)  # semelle
    P.boite((0, 0, 3.75), (L, 0.7, 8.0), STRIE, 0.04)           # voile (z de −0,25 à 7,75)
    P.boite((L / 2 + 0.08, 0, 3.75), (0.16, 0.5, 8.0), CAOUT, 0.0)   # joint souple vers le panneau voisin
    # déflecteur : tôle épaisse inclinée vers l'aire (+Y), sur consoles
    P.prisme([(-0.35, 7.75), (0.35, 7.75), (1.75, 8.75), (1.75, 9.05), (-0.35, 8.25)], -L / 2, L / 2, SOMBRE, 0.02)
    for x in (-L / 2 + 0.6, 0.0, L / 2 - 0.6):
        P.prisme([(0.35, 7.3), (0.35, 7.75), (1.5, 8.6), (1.5, 8.45)], x - 0.06, x + 0.06, SOMBRE, 0.0)
    # contrefort au dos (−Y) et sa semelle
    P.prisme([(-0.35, 0.0), (-0.35, 6.6), (-3.3, 0.0)], -0.32, 0.32, STRIE, 0.03)
    P.boite((0, -2.0, 0.12), (1.3, 3.6, 0.36), BETON, 0.02)
    # côté aire : fente de drainage, plaque d'usure en acier au pied, ancres de levage au sommet
    P.boite((0, 0.37, 0.3), (1.4, 0.06, 0.32), SOMBRE, 0.008)
    P.boite((0, 0.38, 0.95), (L - 0.3, 0.06, 0.5), SOMBRE, 0.01)
    for x in (-L / 4, L / 4): P.cyl((x, 0.0, 7.7), (x, 0.0, 7.95), 0.09, ROUILLE, 8, 0.0)
    # dos : plaque de repérage, boulons de liaison au contrefort
    P.boite((L / 2 - 0.9, -0.37, 2.2), (0.6, 0.04, 0.4), PLAST, 0.005)
    for z in (1.2, 3.0, 4.8): P.cyl((0.42, -0.35, z), (0.42, -0.45, z), 0.05, ROUILLE, 6, 0.0); P.cyl((-0.42, -0.35, z), (-0.42, -0.45, z), 0.05, ROUILLE, 6, 0.0)
    return P.finir()

def aire():
    P = Piece('port_aire')
    # feux encastrés à 38 m (k impair : blanc-bleu, k pair : vert), comme le balisage d'origine
    for k in range(8):
        a = -k * math.pi / 4; c = pol(38, a)                 # page : angle k·π/4 ⇒ Blender −k·π/4
        P.cyl(c + V3((0, 0, -0.1)), c + V3((0, 0, 0.12)), 0.6, BETON, 16, 0.02)
        ann(P, c + V3((0, 0, 0.12)), (0, 0, 1), 0.36, 0.48, 0.06, SOMBRE, 16)
        P.sphere(c + V3((0, 0, 0.12)), (0.42, 0.42, 0.2), LAMPEB if k % 2 else VERT, 14, 6)
    # trappes de service (avitaillement, énergie, données) entre les feux
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2; c = pol(27, a); R = Rz(a)
        P.boite(c + V3((0, 0, 0.0)), (1.9, 1.3, 0.12), BETON, 0.02, R)
        P.boite(c + V3((0, 0, 0.07)), (1.5, 0.95, 0.06), SOMBRE, 0.01, R)
        P.boite(c + R.to_3x3() @ V3((0, 0.62, 0.07)), (1.5, 0.12, 0.05), BANDES, 0.0, R)
    # poste d'avitaillement près de l'ouverture du mur (page −X)
    c, R = V3((-22, 0, 0)), Rz(0)
    P.boite(c + V3((0, 0, 0.15)), (3.2, 4.4, 0.3), BETON, 0.03)
    P.boite(c + V3((0, -0.9, 1.1)), (1.4, 1.2, 1.6), PEINT, 0.03)
    P.boite(c + V3((0.71, -0.9, 1.3)), (0.03, 0.9, 0.9), PLAST, 0.005)
    P.boite(c + V3((0, -0.9, 1.95)), (1.6, 1.4, 0.1), SOMBRE, 0.015)
    for k, y in enumerate((0.5, 1.3)):                       # dévidoirs des flexibles
        P.cyl(c + V3((-0.6, y, 1.0)), c + V3((0.6, y, 1.0)), 0.6, SOMBRE, 18, 0.015)
        P.cyl(c + V3((-0.45, y, 1.0)), c + V3((0.45, y, 1.0)), 0.66, CAOUT if k else ORANGE, 18, 0.0)
        for s in (-0.65, 0.65): P.boite(c + V3((s, y, 0.6)), (0.08, 0.3, 1.0), SOMBRE, 0.0)
    for s in (-1.4, 1.4):                                     # bornes de protection
        P.cyl(c + V3((1.6, s * 1.4, 0.3)), c + V3((1.6, s * 1.4, 1.3)), 0.16, ORANGE, 12, 0.02)
    P.boite(c + V3((0, 0, 0.31)), (3.2, 0.12, 0.02), BANDES, 0.0)
    # mâts d'éclairage (16 m) : fût conique, crinoline, rampe de trois projecteurs tournés vers le centre
    for a in (0.0, 2.1, -2.1):
        c = pol(47, a); R = Rz(a + math.pi); d = R.to_3x3()
        P.cyl(c + V3((0, 0, -0.2)), c + V3((0, 0, 0.4)), 0.9, BETON, 16, 0.03)
        P.cyl(c + V3((0, 0, 0.4)), c + V3((0, 0, 16)), 0.34, PEINT, 14, 0.01, r2=0.2)
        P.boite(c + V3((0, 0, 1.0)), (0.5, 0.5, 0.9), SOMBRE, 0.02, R)          # coffret
        P.boite(c + V3((0, 0, 16.1)), (0.5, 3.0, 0.25), SOMBRE, 0.02, R)
        for s in (-1.0, 0.0, 1.0):
            q = c + d @ V3((0.35, s, 15.75))
            P.boite(q, (0.35, 0.8, 0.55), SOMBRE, 0.02, R @ Ry(0.5))
            P.boite(q + d @ V3((0.17, 0, -0.1)), (0.05, 0.7, 0.42), LAMPE, 0.0, R @ Ry(0.5))
        echelle(P, c + d @ V3((-0.4, 0, 0.4)), c + d @ V3((-0.27, 0, 15.6)), 0.42)
        P.cyl(c + V3((0, 0, 16.3)), c + V3((0, 0, 17.4)), 0.03, SOMBRE, 6, 0.0)
        P.sphere(c + V3((0, 0, 17.5)), (0.2, 0.2, 0.2), ROUGE, 8, 4)
    # caniveau à câbles du poste vers le centre (dalle de couverture)
    P.boite((-11, 0, 0.04), (19, 0.9, 0.08), BETON, 0.01)
    return P.finir()

# ================================================================ navette
ZB = 6.2           # bas de la coque (bouclier thermique)
RN = 6.0           # rayon de la coque

def navette():
    P = Piece('port_navette')
    # ---- propulsion : bouclier, jupe, 1 + 4 tuyères en cloche
    P.cyl((0, 0, ZB - 0.25), (0, 0, ZB), RN - 0.3, CAOUT, 40, 0.02)
    P.cyl((0, 0, ZB), (0, 0, 7.4), RN - 0.15, SOMBRE, 40, 0.0, r2=RN)
    def tuyere(c, r0, r1, h):
        c = V3(c)
        P.cyl(c + V3((0, 0, -0.1)), c + V3((0, 0, 0.5)), r0 * 1.2, SOMBRE, 14, 0.0)                  # col et cardan
        P.cyl(c, c - V3((0, 0, h * 0.25)), r0, SOMBRE, 20, 0.0, r2=r0 * 1.35, caps=False)
        P.cyl(c - V3((0, 0, h * 0.25)), c - V3((0, 0, h)), r0 * 1.35, SOMBRE, 24, 0.0, r2=r1, caps=False)   # divergent
        ann(P, c - V3((0, 0, h)), (0, 0, 1), r1 - 0.06, r1 + 0.03, 0.12, METAL, 24)                # lèvre
        P.cyl(c - V3((0, 0, h - 0.05)), c - V3((0, 0, h - 0.2)), r1 - 0.08, CAOUT, 20, 0.0)         # fond sombre
        for k in range(2):                                                                         # vérins d'orientation
            a = k * math.pi / 2 + 0.4
            P.cyl(c + pol(r0 * 1.6, a, 0.3), c + pol(r0 * 1.45, a, -h * 0.35), 0.05, METAL, 8, 0.0)
    tuyere((0, 0, ZB - 0.2), 0.55, 1.35, 3.0)
    for k in range(4): tuyere(pol(3.1, k * math.pi / 2, ZB - 0.2), 0.42, 1.0, 2.3)
    # ---- coque : viroles, cerclages, bande orange, sections peintes
    P.cyl((0, 0, 7.4), (0, 0, 9.6), RN, ORANGE, 40, 0.0)
    for z0, z1 in ((9.6, 14.2), (14.2, 18.8), (18.8, 21.0)): P.cyl((0, 0, z0), (0, 0, z1), RN, PEINT, 40, 0.0)
    for z in (7.4, 9.6, 14.2, 18.8): ann(P, (0, 0, z - 0.06), (0, 0, 1), RN - 0.05, RN + 0.06, 0.12, SOMBRE, 40)
    # cabine et nez : troncs de cône successifs (ogive), pointe orange, sas d'amarrage, feu rouge
    pr = [(21.0, RN), (23.2, 5.65), (25.4, 4.9), (27.4, 3.6), (28.9, 2.0), (29.7, 0.9)]
    for k, ((z0, r0), (z1, r1)) in enumerate(zip(pr[:-1], pr[1:])):
        P.cyl((0, 0, z0), (0, 0, z1), r0, ORANGE if k >= 3 else PEINT, 40, 0.0, r2=r1)
    ann(P, (0, 0, 20.95), (0, 0, 1), RN - 0.05, RN + 0.06, 0.12, SOMBRE, 40)
    P.cyl((0, 0, 29.65), (0, 0, 30.1), 0.95, SOMBRE, 20, 0.02)
    ann(P, (0, 0, 30.05), (0, 0, 1), 0.6, 0.85, 0.12, METAL, 20)
    P.sphere((0, 0, 30.6), (0.53, 0.53, 0.53), ROUGE, 10, 6)          # ≥ 1,05 m : reste au loin
    # rayures de repérage du roulis (peintes : tôle sombre affleurante) et carénages de câbles
    for a in (math.pi / 2, -math.pi / 2):
        P.boite(pol(RN + 0.18, a, 14.2), (0.45, 0.6, 13.2), PEINT, 0.03, Rz(a))
    for a in (math.pi * 0.75, -math.pi * 0.25):
        P.boite(pol(RN + 0.02, a, 16.5), (0.1, 1.6, 4.4), SOMBRE, 0.0, Rz(a))
    # ---- hublots passagers (z 12,6), vitres de pilotage (z 22), sas et échelle côté +X
    for k in range(20):
        a = k * 2 * math.pi / 20 + math.pi / 20
        if abs(math.cos(a) - 1) < 0.08: continue
        n = pol(1, a)
        ann(P, pol(RN - 0.02, a, 12.6), n, 0.22, 0.34, 0.1, SOMBRE, 10)
        P.cyl(pol(RN - 0.05, a, 12.6), pol(RN + 0.04, a, 12.6), 0.23, HUBLOT, 10, 0.0)
    for k in range(5):
        a = (k - 2) * 0.24; R = Rz(a) @ Ry(-0.22)
        P.boite(pol(5.86, a, 22.1), (0.3, 0.95, 0.85), SOMBRE, 0.03, R)
        P.boite(pol(5.98, a, 22.1), (0.12, 0.8, 0.7), HUBLOT, 0.0, R)
    # sas : dormant, vantail, volant, lampe, marquage
    P.boite((RN + 0.08, 0, 11.3), (0.3, 1.7, 2.5), SOMBRE, 0.04)
    P.boite((RN + 0.2, 0, 11.25), (0.16, 1.3, 2.15), PEINT, 0.04)
    ann(P, (RN + 0.29, 0.2, 11.2), (1, 0, 0), 0.12, 0.17, 0.04, SOMBRE, 14)
    P.cyl((RN + 0.27, -0.2, 11.85), (RN + 0.33, -0.2, 11.85), 0.15, HUBLOT, 14, 0.0)
    P.boite((RN + 0.15, 0, 12.75), (0.3, 0.8, 0.14), SOMBRE, 0.02); P.boite((RN + 0.29, 0, 12.7), (0.03, 0.6, 0.06), LAMPE, 0.0)
    P.boite((RN + 0.1, 0, 10.0), (0.2, 1.8, 0.14), BANDES, 0.0)
    P.boite((RN + 0.25, 0, 9.92), (0.7, 1.5, 0.08), GRILLE, 0.0)                                  # seuil
    # échelle verticale jusqu'au sol, entretoisée sur la coque, crinoline dans le haut
    x0 = RN + 0.45
    echelle(P, (x0, 0, 0.0), (x0, 0, 10.0), 0.5)
    for z in (7.8, 9.2): P.cyl((RN, -0.25, z), (x0, -0.25, z), 0.04, SOMBRE, 6, 0.0); P.cyl((RN, 0.25, z), (x0, 0.25, z), 0.04, SOMBRE, 6, 0.0)
    for z in np.arange(3.0, 10.1, 1.4): ann(P, (x0 + 0.35, 0, z), (0, 0, 1), 0.46, 0.5, 0.04, SOMBRE, 10)
    for k in range(3):
        a = k * math.pi / 2 - math.pi / 2
        P.cyl((x0 + 0.35 + 0.48 * math.cos(a), 0.48 * math.sin(a), 3.0), (x0 + 0.35 + 0.48 * math.cos(a), 0.48 * math.sin(a), 10.0), 0.02, SOMBRE, 4, 0.0)
    # porte de soute côté −X : cadre, charnières, verrous
    a0 = math.pi
    for s in (-1, 1):
        a = a0 + s * 0.34; P.boite(pol(RN + 0.04, a, 16.4), (0.12, 0.16, 3.9), SOMBRE, 0.01, Rz(a))
    for z in (14.5, 18.3):
        for k in range(5):
            a = a0 + (k - 2) * 0.136; P.boite(pol(RN + 0.04, a, z), (0.12, 0.84, 0.16), SOMBRE, 0.01, Rz(a))
    for z in (15.2, 16.4, 17.6): P.cyl(pol(RN + 0.02, a0 + 0.36, z - 0.2), pol(RN + 0.02, a0 + 0.36, z + 0.2), 0.08, METAL, 8, 0.0)
    P.boite(pol(RN + 0.06, a0, 13.4), (0.2, 2.2, 0.5), PLAST, 0.01, Rz(a0))                      # plaque d'immatriculation
    # propulseurs d'attitude (quatre blocs à z 23)
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2; R = Rz(a); d = R.to_3x3()
        c = pol(5.55, a, 23.0)
        P.boite(c, (0.7, 0.9, 1.0), SOMBRE, 0.04, R)
        for v in (V3((0.4, 0, 0)), V3((0, 0.5, 0)), V3((0, -0.5, 0)), V3((0, 0, 0.55))):
            P.cyl(c + d @ v * 0.8, c + d @ v * 1.25, 0.09, METAL, 8, 0.0, r2=0.14)
    # antennes : lame, plaque, petit mât
    P.boite(pol(RN + 0.25, 0.9, 19.6), (0.5, 0.06, 0.8), SOMBRE, 0.01, Rz(0.9))
    P.boite(pol(RN + 0.02, -1.4, 20.0), (0.05, 1.0, 1.0), PLAST, 0.01, Rz(-1.4))
    # ---- trains : jambe principale à amortisseur, deux bielles, patin articulé (à 45°, rayon 10,5 m)
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2; d = pol(1, a); t = V3((-d.y, d.x, 0))
        haut, pied = pol(RN + 0.15, a, 8.6), pol(10.4, a, 0.75)
        P.boite(pol(RN + 0.1, a, 8.6), (0.5, 1.2, 1.4), SOMBRE, 0.03, Rz(a))                     # ferrure
        mi = haut.lerp(pied, 0.5)
        P.cyl(haut, mi, 0.42, SOMBRE, 14, 0.0)                                                  # fût de l'amortisseur
        P.cyl(mi - (pied - haut).normalized() * 0.3, pied, 0.26, METAL, 12, 0.0)                # tige
        ann(P, mi, pied - haut, 0.26, 0.48, 0.14, SOMBRE, 14)
        for s in (-1, 1):
            P.cyl(pol(RN - 0.2, a, ZB + 0.6) + t * s * 1.6, pied + V3((0, 0, 0.1)), 0.17, SOMBRE, 8, 0.0)
        P.sphere(pied, (0.36, 0.36, 0.36), SOMBRE, 12, 6)
        P.cyl(pied - V3((0, 0, 0.35)), pied - V3((0, 0, 0.75)), 1.2, SOMBRE, 18, 0.02, r2=1.45)
        P.boite(pol(RN + 0.03, a, 7.0), (0.08, 0.9, 0.5), BANDES, 0.0, Rz(a))                     # marquage de train
    return P.finir()

# ================================================================ terminal
# X le long du bâtiment, −Y côté aires, travée de 20 m ; dalle à z 0,8, verrière inclinée de y −13 (pied) à −15 (tête)
TRAVEE = 20.0
PROF_HALL = [(-12.5, 0.8), (16.0, 0.8), (16.0, 12.5), (13.0, 15.0), (-12.5, 15.0)]

def verriere(P, x0, x1, colonnes):
    """Verrière inclinée sur toute la hauteur : vitres sombres (quelques-unes éclairées de l'intérieur), meneaux, traverses."""
    HV = 14.2; a = math.atan2(2.0, HV); R = Rx(a)          # de z 0,8 à 15, la tête penche vers −Y
    def sur(y_bas, z, x): return V3((x, -13.0 - (z - 0.8) * math.tan(a), z))
    w = (x1 - x0) / colonnes; rangs = 4; hr = HV / rangs
    for i in range(colonnes):
        for j in range(rangs):
            z = 0.8 + hr * (j + 0.5); x = x0 + w * (i + 0.5)
            m = HUBLOT if (i * 3 + j * 2) % 7 == 0 and 0 < j < 3 else VITRE
            P.boite(sur(0, z, x) + V3((0, 0.04, 0)), (w - 0.08, 0.06, hr - 0.08), m, 0.0, R)
    for i in range(colonnes + 1):
        x = x0 + w * i; P.boite(sur(0, 0.8 + HV / 2, x), (0.14, 0.3, HV / math.cos(a)), SOMBRE, 0.01, R)
    for j in range(rangs + 1):
        z = 0.8 + hr * j; P.boite(sur(0, z, (x0 + x1) / 2), (x1 - x0, 0.3, 0.16), SOMBRE, 0.01, R)

def hall(P, x0, x1, toit=True):
    P.prisme(PROF_HALL, x0, x1, PEINT, 0.03)
    P.boite(((x0 + x1) / 2, -15.6, 0.4), (x1 - x0, 6.2, 0.8), BETON, 0.0)                          # dalle devant la verrière
    P.prisme([(16.0, 0.8), (22.0, 0.8), (16.0, 10.5)], x0, x1, STRIE, 0.04)                       # talus de régolithe au dos
    P.boite(((x0 + x1) / 2, -15.45, 15.35), (x1 - x0, 5.9, 0.5), SOMBRE, 0.03)                    # auvent
    for x in np.arange(x0 + 2.5, x1, 5.0): P.boite((x, -17.6, 15.02), (0.9, 0.35, 0.12), LAMPE, 0.0)   # appliques sous l'auvent
    P.boite(((x0 + x1) / 2, -13.6, 1.1), (x1 - x0, 1.4, 0.6), BETON, 0.02)                        # soubassement de la verrière

def portique(P, x):
    """Portique d'acier extérieur (exosquelette) : poteau de façade, arbalétrier, poteau arrière."""
    P.boite((x, -16.6, 8.0), (0.6, 0.8, 14.4), SOMBRE, 0.03)
    P.boite((x, 0.0, 15.75), (0.6, 33.6, 0.9), SOMBRE, 0.03)
    P.boite((x, 16.4, 8.6), (0.6, 0.8, 15.6), SOMBRE, 0.03)
    P.cyl((x, -16.6, 13.5), (x, -11.5, 15.3), 0.12, SOMBRE, 8, 0.0)
    P.boite((x, -16.6, 0.6), (1.2, 1.4, 1.2), BETON, 0.03)

def terminal():
    P = Piece('port_terminal')
    x0, x1 = -TRAVEE / 2, TRAVEE / 2
    hall(P, x0, x1); verriere(P, x0, x1, 8); portique(P, x1 - 0.3)
    # toiture technique : centrale de traitement d'air, ventilateurs, radiateur incliné, lanterneau
    P.boite((-4.5, 6.0, 16.0), (5.0, 3.2, 2.0), PLAST, 0.04)
    for k in range(2):
        P.cyl((-6.0 + k * 3.0, 6.0, 17.0), (-6.0 + k * 3.0, 6.0, 17.4), 1.1, SOMBRE, 20, 0.02)
        P.cyl((-6.0 + k * 3.0, 6.0, 17.35), (-6.0 + k * 3.0, 6.0, 17.45), 0.95, GRILLE, 20, 0.0)
    R = Rx(0.55)
    P.boite((4.5, 9.0, 16.8), (6.0, 2.6, 0.06), SOMBRE, 0.01, R)
    for k in range(11): P.boite((1.75 + k * 0.55, 9.0, 16.8), (0.06, 2.62, 0.09), PEINT, 0.0, R)
    for x in (2.0, 7.0): P.cyl((x, 8.2, 15.0), (x, 8.2, 16.3), 0.06, SOMBRE, 6, 0.0); P.cyl((x, 9.8, 15.0), (x, 9.8, 17.3), 0.06, SOMBRE, 6, 0.0)
    P.prisme([(-3.0, 15.0), (-1.0, 15.0), (-1.0, 16.1), (-3.0, 15.6)], -8.5, 8.5, HUBLOT, 0.0)    # lanterneau (éclairé de l'intérieur)
    for x in np.arange(-8.5, 8.6, 1.7): P.boite((x, -2.0, 15.55), (0.1, 2.1, 1.2), SOMBRE, 0.0)
    P.boite((0, 3.2, 15.1), (19.6, 0.5, 0.2), SOMBRE, 0.01)                                        # chemin de câbles
    for k in range(3): P.cyl((-9.8, 3.05 + k * 0.15, 15.28), (9.8, 3.05 + k * 0.15, 15.28), 0.05, CAOUT, 6, 0.0)
    P.boite((6.0, -5.0, 15.06), (6.0, 1.0, 0.04), GRILLE, 0.0)
    # gaines qui sortent du talus, regards au pied
    for x in (-6.0, 5.0):
        P.cyl((x, 19.0, 3.5), (x, 19.0, 6.0), 0.35, PEINT, 14, 0.02); P.cyl((x, 19.0, 6.0), (x, 19.0, 6.35), 0.55, SOMBRE, 14, 0.01, r2=0.2)
    return P.finir()

def pignon(nom, s):
    """Pignon du terminal, 5 m, vers −X (s = −1, ouest) ou +X (s = +1, est) : mur plein, sas de véhicules, escalier."""
    P = Piece(nom)
    xa, xb = (0.0, 5.0) if s > 0 else (-5.0, 0.0)
    hall(P, xa, xb); verriere(P, xa, xb, 2)
    xe = xb if s > 0 else xa                                   # nu du pignon
    P.boite((xe + s * 0.25, 0.4, 7.9), (0.5, 31.2, 14.2), PEINT, 0.04)
    for y in np.arange(-11.0, 15.1, 2.6): P.boite((xe + s * 0.53, y, 7.6), (0.08, 0.14, 13.4), SOMBRE, 0.0)
    portique(P, xe - s * 0.3)
    # sas de véhicules : caisson saillant, porte sectionnelle, bandes, feu, lampes
    c = xe + s * 2.4
    P.boite((c, 4.0, 3.9), (4.8, 9.6, 6.6), PEINT, 0.05)
    P.boite((c + s * 2.43, 4.0, 3.0), (0.12, 7.0, 4.6), TOLE_NERV, 0.02)
    for z in np.arange(1.2, 5.3, 0.58): P.boite((c + s * 2.5, 4.0, z), (0.04, 6.9, 0.06), SOMBRE, 0.0)
    for y in (0.4, 7.6): P.boite((c + s * 2.48, y, 3.0), (0.1, 0.35, 4.7), BANDES, 0.0)
    P.boite((c + s * 2.5, 4.0, 5.65), (0.3, 3.0, 0.3), SOMBRE, 0.02); P.boite((c + s * 2.64, 4.0, 5.55), (0.03, 2.6, 0.12), LAMPE, 0.0)
    P.sphere((c + s * 2.5, 7.9, 6.0), (0.22, 0.22, 0.22), ROUGE, 8, 4)
    P.boite((c + s * 5.4, 4.0, 0.4), (6.0, 8.0, 0.8), BETON, 0.04)                                 # rampe
    # porte de service et escalier, enseigne (plaque claire), ventouses
    P.boite((xe + s * 0.55, -6.0, 2.0), (0.15, 1.2, 2.3), SOMBRE, 0.02)
    P.boite((xe + s * 0.6, -6.0, 2.0), (0.06, 0.95, 2.05), PEINT, 0.02)
    P.boite((xe + s * 0.62, -6.0, 3.4), (0.2, 0.7, 0.12), LAMPE, 0.0)
    for k in range(4): P.boite((xe + s * 1.3, -6.0, 0.1 + k * 0.2), (1.2, 1.4 - k * 0.0, 0.2), GRILLE, 0.0)
    P.boite((xe + s * 0.58, -2.0, 11.0), (0.1, 9.0, 1.6), PLAST, 0.02)
    for y in (-10.0, 12.0): P.cyl((xe + s * 0.5, y, 13.0), (xe + s * 1.4, y, 13.0), 0.3, SOMBRE, 12, 0.01)
    return P.finir()

def passerelle():
    """Passerelle d'embarquement des véhicules pressurisés : de la façade (y = 0) vers −Y, plancher à 4,2 m."""
    P = Piece('port_passerelle')
    zf = 4.2
    P.boite((0, -0.9, zf + 1.5), (3.6, 1.8, 3.4), SOMBRE, 0.04)                                     # collerette sur la façade
    P.cyl((0, -3.8, 0.0), (0, -3.8, zf - 0.2), 0.7, SOMBRE, 16, 0.02)                               # rotonde sur fût
    P.cyl((0, -3.8, zf - 0.2), (0, -3.8, zf + 3.3), 2.3, PEINT, 24, 0.03)
    P.cyl((0, -3.8, zf + 3.3), (0, -3.8, zf + 3.6), 2.4, SOMBRE, 24, 0.02)
    P.cyl((0, -3.8, -0.1), (0, -3.8, 0.25), 1.4, BETON, 16, 0.03)
    def tunnel(y0, y1, w, h, z):
        L = y0 - y1; c = (y0 + y1) / 2
        P.boite((0, c, z), (w, L, h), PEINT, 0.05)
        for x in (-w / 2, w / 2):
            P.boite((x, c, z + 0.25), (0.08, L - 0.8, 0.55), HUBLOT, 0.0)
            P.boite((x * 1.01, c, z - h / 2 + 0.25), (0.06, L, 0.2), SOMBRE, 0.0)
        for y in np.arange(y1 + 0.6, y0, 2.4): P.boite((0, y, z), (w + 0.1, 0.16, h + 0.1), SOMBRE, 0.0)
    tunnel(-5.8, -19.5, 3.3, 3.1, zf + 1.55)
    tunnel(-19.0, -32.0, 2.9, 2.7, zf + 1.45)
    # bogie : deux poteaux, traverse, roues, vérin
    yb = -28.0
    for x in (-1.0, 1.0): P.cyl((x, yb, zf + 0.1), (x * 1.3, yb, 1.3), 0.18, SOMBRE, 10, 0.01)
    P.boite((0, yb, 1.2), (3.6, 1.5, 0.7), PEINT, 0.04)
    for x in (-1.5, 1.5):
        for y in (-0.55, 0.55): P.cyl((x - 0.2, yb + y, 0.55), (x + 0.2, yb + y, 0.55), 0.55, CAOUT, 18, 0.03)
    P.boite((0, yb, 0.9), (0.5, 0.5, 0.6), ORANGE, 0.02)
    P.cyl((0, yb + 0.6, zf - 0.1), (0, yb + 0.6, 1.6), 0.1, METAL, 8, 0.0)
    # cabine, soufflet, auvent de raccord, poste de conduite vitré, projecteur
    P.boite((0, -34.0, zf + 1.6), (3.8, 4.0, 3.3), SOMBRE, 0.05)
    P.boite((0, -36.25, zf + 1.6), (4.0, 0.5, 3.6), CAOUT, 0.06)
    for k in range(4): P.boite((0, -36.0 - k * 0.12, zf + 1.6), (4.1, 0.06, 3.7), CAOUT, 0.0)
    P.boite((1.95, -34.4, zf + 2.2), (0.1, 2.4, 1.0), HUBLOT, 0.0)
    P.boite((0, -34.0, zf + 3.4), (4.0, 4.6, 0.2), PEINT, 0.02)
    P.boite((-1.0, -36.3, zf + 3.55), (0.5, 0.4, 0.3), SOMBRE, 0.02); P.boite((-1.0, -36.52, zf + 3.5), (0.4, 0.04, 0.22), LAMPE, 0.0)
    P.boite((0, -35.9, zf - 0.05), (3.6, 0.2, 0.3), BANDES, 0.0)
    # escalier de service jusqu'au sol, le long de la cabine
    n, hm = 14, zf / 14; g = 0.27
    for k in range(n):
        P.boite((2.6, -32.2 + g * k, zf - hm * (k + 1) + 0.02), (0.9, g + 0.02, 0.05), GRILLE, 0.0)
    for x in (2.15, 3.05):
        P.cyl((x, -32.2, zf), (x, -32.2 + g * n, 0.0), 0.04, SOMBRE, 6, 0.0)
        P.cyl((x, -32.2, zf + 1.0), (x, -32.2 + g * n, 1.0), 0.03, SOMBRE, 6, 0.0)
    P.boite((2.6, -32.9, zf - 0.03), (1.0, 1.4, 0.06), GRILLE, 0.0)
    return P.finir()

# ================================================================ tour de contrôle
def tour():
    P = Piece('port_tour')
    # bâtiment technique au pied (côté +Y : à l'opposé des aires), fût fritté, cage d'escalier
    P.boite((0, 7.0, 2.6), (14.0, 9.0, 5.2), PEINT, 0.05)
    P.boite((0, 7.0, 5.35), (14.4, 9.4, 0.3), SOMBRE, 0.02)
    P.boite((-4.0, 7.0, 6.1), (3.0, 2.4, 1.2), PLAST, 0.03)
    for k in range(4): P.boite((-1.0 + k * 1.8, 2.45, 3.4), (1.0, 0.12, 0.7), HUBLOT, 0.0)
    P.boite((5.0, 2.45, 1.3), (1.4, 0.2, 2.4), SOMBRE, 0.02); P.boite((5.0, 2.32, 2.8), (0.8, 0.2, 0.15), LAMPE, 0.0)
    P.cyl((0, 0, 0.0), (0, 0, 39.0), 3.6, STRIE, 28, 0.0)
    P.cyl((0, 0, -0.2), (0, 0, 0.6), 4.6, BETON, 36, 0.04)
    for z in np.arange(6.0, 37.0, 6.0): ann(P, (0, 0, z), (0, 0, 1), 3.55, 3.7, 0.18, SOMBRE, 28)
    P.boite((3.9, 0, 18.8), (2.8, 3.0, 37.6), PEINT, 0.05)                                          # cage d'escalier
    for z in np.arange(3.0, 36.0, 3.2): P.boite((5.32, 0, z), (0.1, 0.5, 0.8), HUBLOT, 0.0)
    for z in np.arange(1.0, 37.0, 3.2): P.boite((5.32, 0.9, z), (0.06, 0.18, 0.18), SOMBRE, 0.0)
    P.cyl((-3.7, 0, 0.5), (-3.7, 0, 36.0), 0.2, SOMBRE, 10, 0.0)                                  # gaine montante
    # étage technique, vigie octogonale vitrée et inclinée, toiture débordante
    P.cyl((0, 0, 35.5), (0, 0, 39.0), 5.4, PEINT, 32, 0.04)
    for k in range(16):
        a = k * math.pi / 8; P.boite(pol(5.42, a, 37.2), (0.05, 1.2, 1.6), SOMBRE, 0.0, Rz(a))
    P.cyl((0, 0, 39.0), (0, 0, 39.6), 6.6, SOMBRE, 40, 0.04)
    P.cyl((0, 0, 39.6), (0, 0, 44.6), 6.1, HUBLOT, 40, 0.0, r2=7.0)
    for k in range(12):
        a = k * math.pi / 6; P.cyl(pol(6.17, a, 39.6), pol(7.07, a, 44.6), 0.1, SOMBRE, 6, 0.0)
    ann(P, (0, 0, 41.9), (0, 0, 1), 6.45, 6.62, 0.12, SOMBRE, 40)
    P.cyl((0, 0, 44.6), (0, 0, 45.5), 7.6, SOMBRE, 40, 0.05)
    P.cyl((0, 0, 45.5), (0, 0, 46.3), 4.5, PEINT, 24, 0.03)
    # toit : radar sur piédestal, mât d'antennes haubané, feux d'obstacle, garde-corps
    P.cyl((2.5, 0, 46.3), (2.5, 0, 47.6), 0.5, SOMBRE, 14, 0.02)
    P.boite((2.5, 0, 48.1), (0.6, 4.2, 0.9), PEINT, 0.04, Rz(0.4))
    P.cyl((-1.5, 1.0, 46.3), (-1.5, 1.0, 55.0), 0.16, PEINT, 10, 0.0)
    for z, l in ((50.0, 1.2), (52.5, 0.9)): P.cyl((-1.5 - l, 1.0, z), (-1.5 + l, 1.0, z), 0.05, SOMBRE, 6, 0.0)
    for k in range(3):
        a = k * 2.094 + 0.3; P.cyl((-1.5 + math.cos(a) * 3.2, 1.0 + math.sin(a) * 3.2, 46.3), (-1.5, 1.0, 53.0), 0.015, SOMBRE, 4, 0.0)
    P.sphere((-1.5, 1.0, 55.4), (0.53, 0.53, 0.53), ROUGE, 10, 6)
    for a in (0.0, math.pi): P.sphere(pol(7.5, a, 45.75), (0.53, 0.53, 0.53), ROUGE, 8, 4)
    oct = [pol(7.25, k * math.pi / 6, 45.5) for k in range(13)]
    garde_corps(P, oct, 1.0, 0.03)
    dn = V3((-0.6, -0.4, 0.7)).normalized(); dc = V3((-2.6, -1.8, 47.3))
    P.sphere(dc, (0.9, 0.9, 0.16), PEINT, 18, 6, rot_vers(dn), lambda p: V3((p.x, p.y, p.z if p.z < 0 else p.z * 0.35)))
    P.cyl((-2.6, -1.8, 46.3), dc, 0.08, SOMBRE, 6, 0.0)
    return P.finir()

# ================================================================ hangar en arche
RH, LH, NS = 24.0, 70.0, 18

def hangar():
    P = Piece('port_hangar')
    da = math.pi / NS; corde = 2 * RH * math.sin(da / 2)
    # peau en tôle ondulée (24 lés), cerclages extérieurs tous les 7 m, lanterneaux d'évent au faîte
    for i in range(NS):
        t = da * (i + 0.5)
        P.boite((0, RH * math.cos(t), RH * math.sin(t)), (LH - 0.6, corde + 0.02, 0.25), TOLE_OND, 0.0, Rx(t - math.pi / 2))
        for x in np.arange(-LH / 2 + 0.3, LH / 2, 10.0):
            r = RH + 0.3
            P.boite((x, r * math.cos(t), r * math.sin(t)), (0.45, 2 * r * math.sin(da / 2) + 0.02, 0.4), SOMBRE, 0.0, Rx(t - math.pi / 2))
    for x in (-21.0, 0.0, 21.0):
        P.cyl((x, 0, RH), (x, 0, RH + 1.1), 0.7, PEINT, 16, 0.02); P.cyl((x, 0, RH + 1.1), (x, 0, RH + 1.4), 1.0, SOMBRE, 16, 0.02, r2=0.3)
    # longrines et talus de régolithe le long des flancs
    for s in (-1, 1):
        P.boite((0, s * RH, 0.5), (LH, 1.2, 1.4), BETON, 0.03)
        P.prisme([(s * (RH + 0.5), 0.0), (s * (RH + 5.0), 0.0), (s * (RH + 0.5), 3.4)], -LH / 2 + 1.0, LH / 2 - 1.0, STRIE, 0.05)
    # pignons : remplissage en lés verticaux, portes coulissantes sur rail, porte de service, lampes
    for sx in (-1, 1):
        xe = sx * (LH / 2 - 0.2)
        hy = lambda y: math.sqrt(max(0.0, (RH - 0.12) ** 2 - y * y))
        for y0 in np.arange(-RH + 0.12, RH - 0.2, 2.0):
            y1 = min(y0 + 2.0, RH - 0.12); zb = 17.2 if max(abs(y0), abs(y1)) <= 14.01 else 0.0
            P.prisme([(y0, zb), (y1, zb), (y1, hy(y1)), (y0, hy(y0))], xe - 0.15, xe + 0.15, TOLE_NERV, 0.0)
        for y in (-14.3, 14.3): P.boite((xe, y, 8.6), (0.6, 0.6, 17.2), SOMBRE, 0.03)
        P.boite((xe + sx * 0.35, 0, 16.9), (0.5, 30.0, 0.6), SOMBRE, 0.03)                       # rail haut
        P.boite((xe + sx * 0.3, 0, 0.08), (0.4, 30.0, 0.16), SOMBRE, 0.0)                         # rail bas
        for k, y in enumerate((-10.5, -3.5, 3.5, 10.5)):
            dx = sx * (0.45 + 0.22 * (k % 2))
            P.boite((xe + dx, y, 8.45), (0.2, 6.96, 16.5), PEINT, 0.04)
            for z in np.arange(2.0, 16.0, 2.75): P.boite((xe + dx + sx * 0.11, y, z), (0.04, 6.9, 0.14), SOMBRE, 0.0)
            P.boite((xe + dx + sx * 0.11, y, 0.45), (0.04, 6.9, 0.5), BANDES, 0.0)
        P.boite((xe + sx * 0.69, 3.5, 1.15), (0.06, 1.0, 2.1), SOMBRE, 0.01)                      # porte de service
        for y in (-12.0, 12.0):
            P.boite((xe + sx * 0.6, y, 18.6), (0.8, 1.4, 0.4), SOMBRE, 0.03, Ry(sx * 0.3))
            P.boite((xe + sx * 0.92, y, 18.45), (0.05, 1.2, 0.3), LAMPE, 0.0, Ry(sx * 0.3))
        P.sphere((xe + sx * 0.3, 0, RH - 0.2), (0.3, 0.3, 0.3), ROUGE, 8, 4)
        P.boite((xe + sx * 6.0, 0, 0.12), (12.0, 32.0, 0.24), BETON, 0.03)                        # parvis
    return P.finir()

# ================================================================ réservoir sphérique
def reservoir():
    P = Piece('port_reservoir')
    zc, r = 12.0, 10.0
    P.sphere((0, 0, zc), (r, r, r), PEINT, 40, 20)
    ann(P, (0, 0, zc - 0.25), (0, 0, 1), r - 0.05, r + 0.3, 0.5, SOMBRE, 40)
    for k in range(8):
        a = k * math.pi / 4 + math.pi / 8; c = pol(r - 0.15, a)
        P.cyl(c + V3((0, 0, 0.6)), c + V3((0, 0, zc)), 0.42, PEINT, 14, 0.01)
        P.cyl(c + V3((0, 0, -0.2)), c + V3((0, 0, 0.6)), 0.9, BETON, 14, 0.03)
        P.boite(c + V3((0, 0, 0.68)), (1.1, 1.1, 0.12), SOMBRE, 0.01, Rz(a))
        n = pol(r - 0.15, a + math.pi / 4)
        P.cyl(c + V3((0, 0, 1.2)), n + V3((0, 0, 7.5)), 0.07, SOMBRE, 6, 0.0)
        P.cyl(c + V3((0, 0, 7.5)), n + V3((0, 0, 1.2)), 0.07, SOMBRE, 6, 0.0)
    # tuyauterie au fond : descente, coude, vanne, bride, départ vers +X
    P.tube([(0, 0, zc - r + 0.2), (0, 0, 1.0), (4.0, 0, 1.0), (13.0, 0, 1.0)], 0.3, SOMBRE, 14)
    for x in (5.5, 8.0): ann(P, (x, 0, 1.0), (1, 0, 0), 0.28, 0.48, 0.15, SOMBRE, 14)
    P.cyl((6.75, 0, 1.0), (6.75, 0, 2.1), 0.12, SOMBRE, 8, 0.0); ann(P, (6.75, 0, 2.1), (0, 0, 1), 0.2, 0.4, 0.06, ORANGE, 14)
    for x in (2.5, 10.0): P.boite((x, 0, 0.45), (0.5, 0.8, 0.9), BETON, 0.02)
    # échelle à crinoline jusqu'à l'équateur, escalier sur la calotte, plate-forme au sommet
    a0 = 0.0; c = pol(r + 0.9, a0)
    echelle(P, c, c + V3((0, 0, zc - 0.2)), 0.5)
    for z in np.arange(3.0, zc - 0.5, 1.0): ann(P, c + V3((0.4, 0, z)), (0, 0, 1), 0.46, 0.5, 0.04, SOMBRE, 12)
    P.boite(pol(r + 0.6, a0, zc + 0.05), (1.6, 1.6, 0.08), GRILLE, 0.0)
    pas = 22; prev = None; main = []
    for k in range(pas):
        t = (k + 0.5) / pas * (math.pi / 2 - 0.16); p = V3((math.cos(t) * (r + 0.12), 0, zc + math.sin(t) * (r + 0.12)))
        P.boite(p, (0.32, 1.0, 0.05), GRILLE, 0.0, Ry(-t)); main.append(p + V3((0, 0.55, 1.0)))
    P.tube(main[::3] + [main[-1]], 0.03, SOMBRE, 6)
    P.cyl((0, 0, zc + r - 0.1), (0, 0, zc + r + 0.25), 1.7, GRILLE, 20, 0.0)
    garde_corps(P, [pol(1.7, k * math.pi / 4, zc + r + 0.25) for k in range(9)], 1.0, 0.03)
    P.cyl((0.6, 0.6, zc + r + 0.2), (0.6, 0.6, zc + r + 1.4), 0.15, SOMBRE, 10, 0.0)              # soupape
    P.boite(pol(r + 0.02, math.pi, zc + 3.0), (0.06, 2.4, 0.8), PLAST, 0.01, Rz(math.pi))         # plaque de contenu
    return P.finir()

# ================================================================ feux de piste
def feu(nom, verre):
    """Feu de piste sur socle béton : mât frangible, boîtier, optique (≥ 0,4 m pour rester visible au loin)."""
    P = Piece(nom)
    P.boite((0, 0, 0.1), (0.8, 0.8, 0.3), BETON, 0.0)
    P.cyl((0, 0, 0.25), (0, 0, 0.55), 0.07, ORANGE, 6, 0.0)
    P.cyl((0, 0, 0.55), (0, 0, 0.72), 0.24, SOMBRE, 10, 0.0)
    P.cyl((0, 0, 0.72), (0, 0, 0.92), 0.21, verre, 10, 0.0, r2=0.16)
    return P.finir()

# ---------------------------------------------------------------- principal
NOMS = ['port_mur', 'port_aire', 'port_navette', 'port_terminal', 'port_terminal_o', 'port_terminal_e', 'port_passerelle',
        'port_tour', 'port_hangar', 'port_reservoir', 'port_feu_b', 'port_feu_v', 'port_feu_r']

def copie(nom, M, loin=False):
    """Copie posée d'une pièce (même maillage), pour servir de contexte de cuisson."""
    o = C.PIECES[nom][1 if loin else 0]; c = o.copy(); c.matrix_world = M; C.bpy.context.scene.collection.objects.link(c); return c

if __name__ == '__main__':
    C.init()
    with reglages(maille=2.5): mur()
    with reglages(seuil=0.8): aire()
    with reglages(maille=2.0, seuil=1.05): navette()
    with reglages(maille=2.5):
        terminal(); pignon('port_terminal_o', -1); pignon('port_terminal_e', 1)
    with reglages(maille=2.0): passerelle()
    with reglages(maille=3.0, seuil=1.05): tour()
    with reglages(maille=5.0): hangar()
    with reglages(maille=1.5, seuil=1.05): reservoir()
    with reglages(seuil=0.1):
        feu('port_feu_b', LAMPEB); feu('port_feu_v', VERT); feu('port_feu_r', ROUGE)
    s0 = C.sol(0.0, 'sol')
    T = lambda x, y, z=0.0, rz=0.0: Matrix.Translation((x, y, z)) @ Rz(rz)
    # contexte : panneaux voisins du mur, travées voisines du terminal
    for loin in (False, True):
        k = 'L' if loin else 'P'
        i = 1 if loin else 0; d = 5.0 / N_MUR
        voisins = [copie('port_mur', T(R_MUR * math.sin(s * d), R_MUR * (1 - math.cos(s * d)), 0, s * d), loin) for s in (-1, 1)]
        tv = [copie('port_terminal', T(s * TRAVEE, 0), loin) for s in (-1, 1)]
        po, pe = copie('port_terminal', T(TRAVEE / 2, 0), loin), copie('port_terminal', T(-TRAVEE / 2, 0), loin)
        C.cuire(C.PIECES['port_mur'][i], voisins + [s0], 0.0)
        C.cuire(C.PIECES['port_terminal'][i], tv + [s0], 0.0)
        C.cuire(C.PIECES['port_terminal_o'][i], [po, s0], 0.0)
        C.cuire(C.PIECES['port_terminal_e'][i], [pe, s0], 0.0)
        for o in voisins + tv + [po, pe]: C.bpy.data.objects.remove(o)
    for n in ('port_aire', 'port_navette', 'port_passerelle', 'port_tour', 'port_hangar', 'port_reservoir', 'port_feu_b', 'port_feu_v', 'port_feu_r'):
        C.cuire_piece(n, (s0,), z_sol=0.0)
    C.bpy.data.objects.remove(s0)
    C.exporter_kit(NOMS, C.sortie('astroport.glb'))
    if C.RENDUS:
        C.bpy.context.scene.render.resolution_percentage = 45
        P = {n: C.PIECES[n][0] for n in NOMS} | {n + '__loin': C.PIECES[n][1] for n in NOMS}
        poses = [('port_navette', T(0, 0)), ('port_aire', T(0, 0))]
        for i in range(N_MUR):
            phi = -2.458 + (i + 0.5) * 5.0 / N_MUR; a = -phi             # angle page → Blender
            poses.append(('port_mur', Matrix.Translation(pol(R_MUR, a)) @ Rz(a + math.pi / 2)))
        poses += [('port_terminal', T(80 + k * TRAVEE, 60)) for k in range(3)]
        poses += [('port_terminal_o', T(70, 60)), ('port_terminal_e', T(80 + 2.5 * TRAVEE, 60)), ('port_passerelle', T(90, 44))]
        poses += [('port_tour', T(150, 0)), ('port_hangar', T(-90, 70)), ('port_reservoir', T(-60, -40))]
        poses += [('port_feu_b', T(20 + 6 * k, -70)) for k in range(3)] + [('port_navette__loin', T(-30, -90, 0, 1.0))]
        vues = (('navette', (22, -26, 9), (0, 0, 12)), ('aire', (60, -95, 40), (0, 0, 5)),
                ('terminal', (110, 15, 14), (110, 55, 8)), ('tour', (130, -40, 30), (150, 0, 30)), ('hangar', (-40, 20, 20), (-90, 70, 10)))
        C.controle(P, poses, vues, C.RENDUS, TEINTES)
