# ============================================================================
#  VILLE — murs en terrasses du tore (docs/ville-verre.md § 5, lot « Murs en terrasses »)
#
#  blender -b --factory-startup -P blender/ville_terrasses.py -- <dossier du projet>
#
#  Sortie : modeles/ville/terrasses/terrasses.glb (Draco, matériaux ville_* remplacés par ceux de la bibliothèque du kit,
#  terrasse_feuillage remplacé par la page) et modeles/ville/terrasses/terrasses.json (dimensions, liste des modules).
#
#  Les terrasses des murs (|y| > 148 m) sont des gradins de 6 m de haut et 3 m de profondeur : à chaque niveau, une
#  façade de 6 m (deux étages de 3 m) porte sur son toit la terrasse du niveau suivant. terrasses.js pose ces modules
#  en instances, une « travée » de 3 m de large (étirée de ±25 % pour tomber juste) après l'autre, le long de chaque
#  logement du plan (interior.js, terraceHomes) ; version proche (BatchedMesh par matériau et par tronçon) et
#  lointaine (géométrie fusionnée par matériau et par tronçon), suffixe _loin.
#
#  Repère d'une travée : +X le long de l'anneau, −Y vers la ville (façade principale), +Z le haut ; origine au milieu
#  de la travée, au pied de la façade, plan de façade en y = 0 ; garde-corps du toit-terrasse de 6,0 à 7,05 m.
#    Secteur Ville (métal et verre) : v_rideau, v_sombre, v_lames, v_loggia, v_hall (rez-de-chaussée)
#    Têtes de façade (toit-terrasse, de 6,0 à 7,05 m, omises aux arrivées d'escalier) : g_verre, g_verre_sombre
#      (garde-corps de verre et LED), g_bac (jardin suspendu), g_acrotere (Bas-Quartiers), g_haie (lisières)
#    Bas-Quartiers (photo de référence : carrelage, cages de fenêtre, auvents, climatiseurs, linge, caissons lumineux) :
#      b_cages, b_cage_bas, b_simple, b_boutique (rez-de-chaussée) ; accessoires b_linge, b_plantes,
#      b_enseigne_rose / b_enseigne_blanc
#    Lisières (fin progressive de la ville) : j_mur (mur de soutènement en pierre sèche, retombées de feuillage)
#    Communs : v_refend (refend d'alu entre deux immeubles), v_toit (toit d'une avancée, 1 × 1 m étiré),
#      v_boutique (rez-de-chaussée commerçant), v_pilier et v_sousface (immeubles-ponts au-dessus de la rue du pied des
#      murs), p_banquette (banc rond autour d'un arbre) et p_pergola (placettes et toits),
#      v_retour_d / v_retour_g (joue d'une avancée, 1 m étiré), p_bac (jardinière), p_transat, p_parasol
#  Textures : celles de la bibliothèque partagée du kit ; terrasse_feuillage (tex/leaf_broad.png, atlas 2 × 2) et
#  terrasse_pierre (tex/f/stacked_stone_wall.jpg, comme les terrasses agricoles) sont créés par la page.
#  Couleurs de sommets cuites sur le processeur (VILLE_Q : 0,25 essais → 1 final).
# ============================================================================
import bpy, math, os, sys, json, time
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ville_commun as VC
from ville_commun import Maillage, V3, log

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ROOT = argv[0] if argv else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUTDIR = os.path.join(ROOT, 'modeles', 'ville', 'terrasses')
OUT = os.path.join(OUTDIR, 'terrasses.glb')

U, H, GC = 3.0, 6.0, 7.05          # largeur d'une travée, hauteur d'un niveau, haut du garde-corps
u = U / 2
PIECES = []                        # (Maillage, proche ?)
def piece(m, proche=True): PIECES.append((m, proche)); return m

ALU, ALUS, ALL, RID, VCL = 'ville_alu', 'ville_alu_sombre', 'ville_allege', 'ville_fenetre_rideau', 'ville_vitre_claire'
GRA, FEU, CAR, LOG, VIT = 'ville_granit', 'terrasse_feuillage', 'ville_carrelage', 'ville_fenetre_logement', 'ville_allege'
PIE, BCL = 'terrasse_pierre', 'ville_beton_clair'
TOL, PLA, BAC, BOU, RDF = 'ville_tole_ondulee', 'ville_plastique', 'ville_bache', 'ville_fenetre_boutique', 'ville_alu'

def F(): return VC.Fenetres()

def vitre(m, x0, x1, z0, z1, y, mm, fen=None):
    """Vitre plane tournée vers −Y ; fenêtre allumable (numéro d'atlas) si fen."""
    m.quad((x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1), mm, fen.uv() if fen else None)

def nez_dalle(m, mm, z=H, ep=0.45, sail=0.3, led=None):
    """Nez de dalle chanfreiné en tête de façade (z − ep → z), saillant de `sail` ; filet de LED dessous si led."""
    c = 0.06
    m.quad((-u, -sail, z - ep), (u, -sail, z - ep), (u, -sail, z - c), (-u, -sail, z - c), mm)          # face
    m.quad((-u, -sail, z - c), (u, -sail, z - c), (u, -sail + c, z), (-u, -sail + c, z), mm)            # chanfrein
    m.quad((-u, -sail + c, z), (u, -sail + c, z), (u, 0.0, z), (-u, 0.0, z), mm)                       # dessus
    m.quad((-u, 0.0, z - ep), (u, 0.0, z - ep), (u, -sail, z - ep), (-u, -sail, z - ep), mm)            # sous-face
    if led: m.box(-u, -sail + 0.04, z - ep - 0.04, u, -sail + 0.09, z - ep, led, skip=('-x', '+x', 'haut'))

def garde_corps_verre(m, cadre, y=0.06, led=None):
    """Garde-corps de verre du toit-terrasse : vitrage, sabot, poteau, main courante (et liseré de LED)."""
    vitre(m, -u, u, H + 0.08, GC - 0.06, y, VCL)
    m.box(-u, y - 0.05, H, u, y + 0.05, H + 0.09, cadre, skip=('-x', '+x', 'bas'))
    m.box(-u, y - 0.06, GC - 0.06, u, y + 0.06, GC, cadre, skip=('-x', '+x'))
    m.box(-u, y - 0.025, H, -u + 0.05, y + 0.025, GC - 0.06, cadre, skip=('bas', 'haut'))
    if led: m.box(-u, y - 0.07, GC - 0.075, u, y - 0.055, GC - 0.045, led, skip=('-x', '+x'))

def meneaux(m, xs, z0, z1, mm, sail=0.12, ep=0.07, prof=0.1):
    for x in xs: m.box(x - ep / 2, -sail, z0, x + ep / 2, prof, z1, mm, skip=('bas', 'haut'))

def traverse(m, z0, z1, mm, sail=0.1):
    m.box(-u, -sail, z0, u, 0.05, z1, mm, skip=('-x', '+x'))

def fond(m, mm=ALUS, y=0.12):
    """Arrière de la travée (jamais vu de face) : ferme le volume derrière les vitres pour la cuisson."""
    m.quad((u, 3.0, 0.0), (-u, 3.0, 0.0), (-u, 3.0, H), (u, 3.0, H), mm)

# ---------------------------------------------------------------- secteur Ville : métal et verre
def v_rideau():
    """Mur-rideau à deux étages : deux vitres par étage, l'étage haut allumable, allège émaillée, LED sous le nez de dalle."""
    m = piece(Maillage('v_rideau')); f = F()
    for z0, z1 in ((0.05, 2.78), (3.32, 5.5)): vitre(m, -u, 0, z0, z1, 0.06, RID, f); vitre(m, 0, u, z0, z1, 0.06, RID, f)
    m.box(-u, -0.02, 2.78, u, 0.06, 3.32, ALL, skip=('-x', '+x'))                    # bandeau d'allège
    traverse(m, 2.74, 2.82, ALU); traverse(m, 3.28, 3.36, ALU)
    meneaux(m, (-u + 0.035, 0.0), 0.0, 5.55, ALU)
    nez_dalle(m, ALU, led='ville_neon_blanc')
    g = piece(Maillage('v_rideau_loin'), False); f = F()
    vitre(g, -u, 0, 0.0, 2.78, 0.0, RID, f); vitre(g, 0, u, 0.0, 2.78, 0.0, RID, f); vitre(g, -u, 0, 3.32, 5.55, 0.0, RID, f); vitre(g, 0, u, 3.32, 5.55, 0.0, RID, f)
    g.quad((-u, -0.01, 2.78), (u, -0.01, 2.78), (u, -0.01, 3.32), (-u, -0.01, 3.32), ALU)
    g.box(-u, -0.3, 5.55, u, 0.0, H, ALU, skip=('-x', '+x', 'bas'))
    g.box(-u, -0.27, 5.51, u, -0.22, 5.55, 'ville_neon_blanc', skip=('-x', '+x', 'haut', '+y'))

def v_sombre():
    """Verre fumé graphite, cadres sombres ; une vitre allumable par travée, filet de LED sous le nez de dalle."""
    m = piece(Maillage('v_sombre')); f = F()
    vitre(m, -u, u, 0.05, 2.8, 0.08, ALL); vitre(m, -u, 0, 3.3, 5.5, 0.08, ALL); vitre(m, 0, u, 3.3, 5.5, 0.08, RID, f)
    traverse(m, 2.8, 3.3, ALUS, sail=0.06)
    meneaux(m, (-u + 0.045, -0.5, 0.5), 0.0, 5.55, ALUS, sail=0.2, ep=0.05)
    nez_dalle(m, ALUS, ep=0.5, sail=0.35, led='ville_neon_blanc')
    g = piece(Maillage('v_sombre_loin'), False); f = F()
    vitre(g, -u, u, 0.0, 3.3, 0.0, ALL); vitre(g, -u, 0, 3.3, 5.5, 0.0, ALL); vitre(g, 0, u, 3.3, 5.5, 0.0, RID, f)
    g.box(-u, -0.32, 5.46, u, -0.27, 5.5, 'ville_neon_blanc', skip=('-x', '+x', 'haut', '+y'))
    g.box(-u, -0.35, 5.5, u, 0.0, H, ALUS, skip=('-x', '+x', 'bas'))

def v_lames():
    """Bardage de lames verticales d'aluminium devant un vitrage allumable."""
    m = piece(Maillage('v_lames')); f = F()
    for z0, z1 in ((0.05, 2.8), (3.3, 5.5)):
        vitre(m, -u, 0, z0, z1, 0.1, RID, f); vitre(m, 0, u, z0, z1, 0.1, RID, f)
    traverse(m, 2.8, 3.3, ALUS, sail=0.0)
    for i in range(6):
        x = -u + 0.25 + i * 0.5
        m.box(x - 0.03, -0.42, 0.0, x + 0.03, -0.04, 5.5, ALU)
    m.box(-u, -0.45, 2.95, u, 0.0, 3.1, ALU, skip=('-x', '+x'))
    nez_dalle(m, ALUS, sail=0.45)
    g = piece(Maillage('v_lames_loin'), False); f = F()
    for z0, z1 in ((0.0, 2.8), (3.3, 5.5)): vitre(g, -u, 0, z0, z1, 0.1, RID, f); vitre(g, 0, u, z0, z1, 0.1, RID, f)
    for i in range(3):
        x = -u + 0.5 + i * 1.0
        g.box(x - 0.04, -0.42, 0.0, x + 0.04, -0.04, 5.5, ALU, skip=('bas', 'haut', '+y'))
    g.box(-u, -0.45, 5.5, u, 0.0, H, ALUS, skip=('-x', '+x', 'bas'))

def v_loggia():
    """Loggia : vitrage en retrait de 1,2 m, joues et plafond d'aluminium, sol de granit, vitre allumable."""
    m = piece(Maillage('v_loggia')); f = F(); r = 1.2
    vitre(m, -u + 0.15, u - 0.15, 0.05, 2.75, r, RID, f); vitre(m, -u + 0.15, u - 0.15, 3.3, 5.45, r, RID, f)
    m.box(-u, 0.0, 2.75, u, r, 3.3, ALU, skip=('-x', '+x'))                         # dalle intermédiaire
    m.box(-u, -0.05, 0.0, -u + 0.15, r, 5.55, ALU, skip=('bas',)); m.box(u - 0.15, -0.05, 0.0, u, r, 5.55, ALU, skip=('bas',))
    m.quad((-u + 0.15, 0.0, 0.01), (u - 0.15, 0.0, 0.01), (u - 0.15, r, 0.01), (-u + 0.15, r, 0.01), GRA)
    vitre(m, -u + 0.15, u - 0.15, 3.3, 4.35, 0.02, VCL)                             # garde-corps de l'étage
    m.box(-u + 0.15, -0.03, 4.33, u - 0.15, 0.06, 4.38, ALU, skip=('-x', '+x'))
    meneaux(m, (0.0,), 0.05, 5.45, ALUS, sail=-r + 0.06, prof=r + 0.05)
    nez_dalle(m, ALU, sail=0.2)
    g = piece(Maillage('v_loggia_loin'), False); f = F()
    vitre(g, -u, u, 0.0, 2.75, 0.6, RID, f); vitre(g, -u, u, 3.3, 5.5, 0.6, RID, f)
    g.box(-u, 0.0, 2.75, u, 0.6, 3.3, ALU, skip=('-x', '+x', '+y', 'bas'))
    g.box(-u, -0.2, 5.5, u, 0.0, H, ALU, skip=('-x', '+x', 'bas'))
    for x0 in (-u, u - 0.15): g.box(x0, -0.05, 0.0, x0 + 0.15, 0.6, 5.5, ALU, skip=('bas', 'haut', '+y'))

def feuillage(m, x0, x1, z_haut, long, y, n=3, retombe=True, sens=-1.0):
    """Cartes de feuillage (atlas 2 × 2) : retombées sous une jardinière (retombe) ou touffes dressées."""
    w = (x1 - x0) / n
    for i in range(n):
        xa, xb = x0 + i * w - 0.15, x0 + (i + 1) * w + 0.15
        q = (i * 7 + int(abs(x0) * 3)) % 4; u0, v0 = (q % 2) * 0.5, (q // 2) * 0.5
        dl = long * (0.75 + 0.25 * ((i * 5 + 3) % 4) / 3)
        za, zb = (z_haut - dl, z_haut) if retombe else (z_haut, z_haut + dl)
        yy = y + sens * 0.06 * (i % 2)
        uvs = [(u0, v0 + 0.5), (u0 + 0.5, v0 + 0.5), (u0 + 0.5, v0 + 0.08), (u0, v0 + 0.08)] if retombe else \
              [(u0, v0 + 0.02), (u0 + 0.5, v0 + 0.02), (u0 + 0.5, v0 + 0.5), (u0, v0 + 0.5)]
        m.quad((xa, yy, za), (xb, yy, za), (xb, yy, zb), (xa, yy, zb), FEU, uvs)

def g_bac():
    """Jardin suspendu : bac planté en bord de terrasse (tient lieu de garde-corps), retombées de feuillage sur le nez
    de dalle de la façade dessous, touffes dans le bac."""
    m = piece(Maillage('g_bac'))
    m.box(-u, -0.38, H, u, 0.55, H + 0.85, BCL, skip=('-x', '+x', 'bas'))            # bac
    m.quad((-u, -0.3, H + 0.78), (u, -0.3, H + 0.78), (u, 0.47, H + 0.78), (-u, 0.47, H + 0.78), PIE)   # terre
    m.box(-u, -0.4, H + 0.85, u, -0.3, GC, ALU, skip=('-x', '+x'))                   # lisse au-dessus du bac
    m.box(-u, -0.42, H + 0.02, u, -0.38, H + 0.06, 'ville_neon_blanc', skip=('-x', '+x', 'haut'))   # liseré sous la lèvre du bac
    m.box(-u + 0.025, -0.37, H + 0.85, -u + 0.075, -0.33, GC, ALU, skip=('bas', 'haut'))
    feuillage(m, -u, u, H + 0.7, 3.6, -0.45, n=3)                                     # retombées
    feuillage(m, -u + 0.7, u - 0.4, H + 0.6, 2.2, -0.55, n=2)
    feuillage(m, -u, u, H + 0.8, 1.1, 0.08, n=2, retombe=False, sens=1.0)              # touffes du bac
    g = piece(Maillage('g_bac_loin'), False)
    g.box(-u, -0.38, H, u, 0.55, H + 0.85, BCL, skip=('-x', '+x', 'bas', '+y'))
    feuillage(g, -u, u, H + 0.7, 3.4, -0.45, n=1); feuillage(g, -u, u, H + 0.8, 1.0, 0.08, n=1, retombe=False)

def g_verre(nom, cadre, led):
    m = piece(Maillage(nom)); garde_corps_verre(m, cadre, led=led)
    g = piece(Maillage(nom + '_loin'), False)
    g.quad((-u, 0.06, H), (u, 0.06, H), (u, 0.06, GC), (-u, 0.06, GC), VCL)
    g.box(-u, 0.0, GC - 0.06, u, 0.12, GC, cadre, skip=('-x', '+x', 'bas', '+y'))
    if led: g.box(-u, -0.01, GC - 0.075, u, 0.01, GC - 0.045, led, skip=('-x', '+x', '+y'))

def g_acrotere():
    """Acrotère carrelé et couvertine (Bas-Quartiers), garde-corps tubulaire au-dessus."""
    m = piece(Maillage('g_acrotere'))
    m.box(-u, 0.0, H, u, 0.18, H + 0.8, CAR, skip=('-x', '+x', 'bas'))
    m.box(-u, -0.03, H + 0.8, u, 0.21, H + 0.86, ALU, skip=('-x', '+x'))
    m.tube([(-u, 0.09, GC - 0.03), (u, 0.09, GC - 0.03)], 0.025, ALU, 5)
    m.box(-u + 0.05, 0.07, H + 0.86, -u + 0.09, 0.11, GC - 0.03, ALU, skip=('bas', 'haut'))
    g = piece(Maillage('g_acrotere_loin'), False)
    g.box(-u, 0.0, H, u, 0.18, H + 0.86, CAR, skip=('-x', '+x', 'bas', '+y'))

def g_haie():
    """Haie basse et lisse d'aluminium en tête d'un mur de soutènement planté."""
    m = piece(Maillage('g_haie'))
    feuillage(m, -u, u, H, 1.2, 0.5, n=3, retombe=False, sens=1.0)
    m.box(-u, 0.9, H + 0.95, u, 0.96, H + 1.0, ALU, skip=('-x', '+x'))
    m.box(-u + 0.05, 0.9, H, -u + 0.1, 0.96, H + 0.95, ALU, skip=('bas', 'haut'))
    g = piece(Maillage('g_haie_loin'), False)
    feuillage(g, -u, u, H, 1.1, 0.5, n=1, retombe=False)

def v_hall():
    """Rez-de-chaussée sur rue : hall vitré double hauteur, socle de granit, auvent d'aluminium à liseré de LED."""
    m = piece(Maillage('v_hall')); f = F()
    m.box(-u, -0.1, 0.0, u, 0.1, 0.45, GRA, skip=('-x', '+x'))
    vitre(m, -u, 0, 0.45, 4.2, 0.12, RID, f); vitre(m, 0, u, 0.45, 4.2, 0.12, RID, f)
    vitre(m, -u, u, 4.6, 5.5, 0.12, ALL)
    meneaux(m, (-u + 0.04, 0.0), 0.45, 5.5, ALU, sail=0.15, ep=0.08)
    m.box(-u, -2.2, 4.2, u, 0.0, 4.6, ALU, skip=('-x', '+x'))                        # auvent
    m.box(-u, -2.22, 4.15, u, -2.16, 4.2, 'ville_neon_blanc', skip=('-x', '+x', 'haut'))
    nez_dalle(m, ALU, led='ville_neon_blanc')
    g = piece(Maillage('v_hall_loin'), False); f = F()
    vitre(g, -u, u, 0.0, 4.2, 0.12, RID, f); vitre(g, -u, u, 4.6, 5.5, 0.12, ALL)
    g.box(-u, -2.2, 4.2, u, 0.0, 4.6, ALU, skip=('-x', '+x', '+y'))
    g.box(-u, -0.3, 5.5, u, 0.0, H, ALU, skip=('-x', '+x', 'bas'))

def v_refend():
    """Refend d'aluminium sombre entre deux immeubles, saillant de 1,1 m, liseré de LED sur l'arête."""
    m = piece(Maillage('v_refend'))
    m.box(-0.2, -1.1, 0.0, 0.2, 0.3, GC + 0.25, ALUS, skip=('bas',))
    m.box(-0.23, -1.13, GC + 0.25, 0.23, 0.3, GC + 0.35, ALU, skip=('bas',))
    m.box(-0.04, -1.14, 0.3, 0.04, -1.1, GC + 0.2, 'ville_neon_blanc', skip=('bas', 'haut', '+y'))
    g = piece(Maillage('v_refend_loin'), False)
    g.box(-0.2, -1.1, 0.0, 0.2, 0.0, GC + 0.35, ALUS, skip=('bas', '+y'))
    g.box(-0.04, -1.13, 0.3, 0.04, -1.1, GC + 0.2, 'ville_neon_blanc', skip=('bas', 'haut', '+y', '-x', '+x'))

def v_toit():
    """Toit d'une avancée (1 × 1 m, étiré) : dalle de granit, sous-face d'aluminium."""
    m = piece(Maillage('v_toit'))
    m.box(-0.5, -1.0, H - 0.3, 0.5, 0.0, H, ALU, skip=('-x', '+x', '+y'), mt=GRA)

def v_retour(nom, sg):
    """Joue d'une avancée (1 m de profondeur, étirée), tournée vers +X (sg = 1) ou −X (sg = −1)."""
    m = piece(Maillage(nom))
    x = 0.0
    a, b = (x - 0.12, x) if sg > 0 else (x, x + 0.12)
    m.box(a, -1.0, 0.0, b, 0.0, H, ALU, skip=('bas', '+y'))

# ---------------------------------------------------------------- bords fondus dans la ville (city.js, bordsVille)
def v_boutique():
    """Rez-de-chaussée commerçant du secteur Ville : vitrine sur socle de granit, bandeau d'enseigne, auvent mince, étage vitré."""
    m = piece(Maillage('v_boutique')); f = F()
    m.box(-u, -0.08, 0.0, u, 0.2, 0.35, GRA, skip=('-x', '+x'))
    vitre(m, -1.32, 1.32, 0.35, 3.35, 0.18, BOU, f)
    for x0, x1 in ((-u, -1.32), (1.32, u)): m.box(x0, -0.06, 0.35, x1, 0.18, 5.5, ALUS, skip=('bas', 'haut'))
    m.box(-0.025, 0.1, 0.35, 0.025, 0.18, 3.35, ALU, skip=('bas', 'haut'))
    m.box(-1.32, 0.02, 3.35, 1.32, 0.2, 4.1, ALUS, skip=('-x', '+x'))                 # bandeau d'enseigne
    m.box(-1.1, -0.02, 3.62, 1.1, 0.02, 3.7, 'ville_neon_blanc', skip=('+y',))
    m.box(-u, -1.35, 4.1, u, 0.05, 4.24, ALU, skip=('-x', '+x'))                       # auvent
    m.box(-u, -1.37, 4.08, u, -1.33, 4.12, 'ville_neon_blanc', skip=('-x', '+x', 'haut'))
    vitre(m, -1.32, 1.32, 4.24, 5.5, 0.14, RID, f)
    nez_dalle(m, ALU)
    g = piece(Maillage('v_boutique_loin'), False); f = F()
    vitre(g, -1.32, 1.32, 0.35, 3.35, 0.0, BOU, f); vitre(g, -1.32, 1.32, 4.24, 5.5, 0.0, RID, f)
    g.quad((-u, 0.02, 0.0), (u, 0.02, 0.0), (u, 0.02, 5.55), (-u, 0.02, 5.55), ALUS)
    g.box(-u, -1.35, 4.1, u, 0.0, 4.24, ALU, skip=('-x', '+x', '+y'))
    g.box(-u, -0.3, 5.55, u, 0.0, H, ALU, skip=('-x', '+x', 'bas'))

def v_pilier():
    """Pilier d'un immeuble-pont (un niveau), embase de granit, filet de LED côté rue."""
    m = piece(Maillage('v_pilier')); e = 0.32
    m.box(-e, -e, 0.6, e, e, H - 0.3, ALUS, skip=('bas', 'haut'))
    m.box(-e - 0.08, -e - 0.08, 0.0, e + 0.08, e + 0.08, 0.6, GRA, skip=('bas',))
    m.box(-e - 0.15, -e - 0.15, H - 0.75, e + 0.15, e + 0.15, H - 0.3, ALU, skip=('haut',))
    for s in (-1, 1): m.box(-0.03, s * (e + 0.015) - 0.015, 0.9, 0.03, s * (e + 0.015) + 0.015, H - 0.9, 'ville_neon_blanc', skip=('bas', 'haut'))
    g = piece(Maillage('v_pilier_loin'), False)
    g.box(-e, -e, 0.0, e, e, H - 0.3, ALUS, skip=('bas', 'haut'))

def v_sousface():
    """Sous-face d'un immeuble-pont (3 × 3 m, vue d'en bas) : cassette d'aluminium et réglette lumineuse ; z = 0 au ras du plancher."""
    m = piece(Maillage('v_sousface'))
    m.quad((-u, 0.0, -0.02), (u, 0.0, -0.02), (u, -U, -0.02), (-u, -U, -0.02), ALUS)
    m.box(-u, -U, -0.12, u, -U + 0.12, -0.02, ALU, skip=('-x', '+x', 'haut'))
    m.box(-0.07, -2.5, -0.07, 0.07, -0.6, -0.02, 'ville_neon_blanc', skip=('haut',))

    g = piece(Maillage('v_sousface_loin'), False)
    g.quad((-u, 0.0, -0.02), (u, 0.0, -0.02), (u, -U, -0.02), (-u, -U, -0.02), ALUS)

def v_dalle():
    """Toit-terrasse d'un volume adossé (3 × 3 m) : dalle de béton clair, dessus à z = H."""
    m = piece(Maillage('v_dalle')); m.box(-u, -U, H - 0.3, u, 0.0, H, ALU, skip=('-x', '+x', '+y', '-y'), mt=BCL)
    g = piece(Maillage('v_dalle_loin'), False); g.quad((-u, -U, H), (u, -U, H), (u, 0.0, H), (-u, 0.0, H), BCL)

def v_dalle_bois():
    """Dalle du toit-terrasse en lames de bois (coin détente), même gabarit que v_dalle."""
    m = piece(Maillage('v_dalle_bois')); m.box(-u, -U, H - 0.3, u, 0.0, H, ALU, skip=('-x', '+x', '+y', '-y'), mt='ville_bois')
    g = piece(Maillage('v_dalle_bois_loin'), False); g.quad((-u, -U, H), (u, -U, H), (u, 0.0, H), (-u, 0.0, H), 'ville_bois')

def p_banquette():
    """Banc rond autour d'une fosse d'arbre (placettes) : socle de béton clair, assise de bois, terre."""
    m = piece(Maillage('p_banquette'))
    m.cyl((0, 0, 0.0), 1.42, 0.38, BCL, n=24, caps=False)
    m.cyl((0, 0, 0.38), 1.75, 0.07, 'ville_bois', n=24)
    m.cyl((0, 0, 0.45), 1.18, 0.14, BCL, n=24)
    m.cyl((0, 0, 0.585), 1.06, 0.02, PIE, n=20)

def p_pergola():
    """Pergola d'aluminium à lames de bois (3,2 × 2,8 m), en partie couverte de feuillage."""
    m = piece(Maillage('p_pergola'))
    for x in (-1.5, 1.5):
        for y in (-1.3, 1.3): m.box(x - 0.05, y - 0.05, 0.0, x + 0.05, y + 0.05, 2.5, ALUS, skip=('bas', 'haut'))
        m.box(x - 0.05, -1.45, 2.5, x + 0.05, 1.45, 2.66, ALUS)
    for i in range(10): y = -1.35 + i * 0.3; m.box(-1.65, y - 0.03, 2.66, 1.65, y + 0.03, 2.8, 'ville_bois')
    feuillage(m, -1.5, 1.0, 2.9, 0.9, -1.0, n=3)

# ---------------------------------------------------------------- Bas-Quartiers : carrelage, cages, auvents
def mur_carrelage(m, fen, fenetres, vit=None):
    """Mur de carrelage à deux étages percé de fenêtres (u0, u1, z0, z1) en retrait de 0,15 m, appuis saillants."""
    Fa = VC.Facade((-u, 0.0, 0.0), (1, 0, 0), (0, -1, 0), U)
    ouv = [(a + u, b + u, c, d, 0.15) for (a, b, c, d) in fenetres]
    VC.mur_perce(m, Fa, 0.0, U, 0.0, 5.55, ouv, CAR, pas=1.5, tableau=CAR)
    for i, (a, b, c, d) in enumerate(fenetres):
        mm = (vit[i] if vit else LOG)
        vitre(m, a, b, c, d, 0.15, mm, fen if mm == LOG else None)
        m.box(a + 0.02, 0.05, (c + d) / 2 - 0.03, b - 0.02, 0.12, (c + d) / 2 + 0.03, ALU, skip=('-x', '+x', '+y'))   # traverse
        VC.appui(m, Fa, a + u, b + u, c, 0.0, CAR, saillie=0.1)
    m.box(-u, -0.35, 2.8, u, 0.0, 3.05, CAR, skip=('-x', '+x'))                       # dalle en saillie
    m.box(-u, -0.4, 5.55, u, 0.0, H, CAR, skip=('-x', '+x'))                          # dalle du toit

def cage(m, x0, x1, z0, z1, prof=0.6, auvent=True, clim=False):
    """Cage de fenêtre en barreaux d'inox (« iron window ») en saillie, auvent de tôle, climatiseur."""
    y = -prof; e = 0.025
    for (xa, za), (xb, zb) in (((x0, z0), (x1, z0)), ((x0, z1), (x1, z1))):
        m.box(xa, y - e, za - e, xb, y + e, za + e, ALU, skip=('-x', '+x'))            # lisses avant
        for xx in (xa, xb): m.box(xx - e, y, za - e, xx + e, 0.0, za + e, ALU, skip=('-y', '+y'))   # retours
    m.box(x0 - e, y - e, z0, x0 + e, y + e, z1, ALU, skip=('bas', 'haut')); m.box(x1 - e, y - e, z0, x1 + e, y + e, z1, ALU, skip=('bas', 'haut'))
    n = max(3, int((x1 - x0) / 0.13))
    for i in range(1, n):                                                              # barreaux verticaux
        x = x0 + (x1 - x0) * i / n
        m.box(x - 0.008, y - 0.008, z0, x + 0.008, y + 0.008, z1, ALU, skip=('bas', 'haut', '+y', '-x'))
    for zz in (z0 + (z1 - z0) * 0.5,):
        m.box(x0, y - 0.01, zz - 0.01, x1, y + 0.01, zz + 0.01, ALU, skip=('-x', '+x', '+y'))
    m.quad((x0, y, z0 + 0.02), (x1, y, z0 + 0.02), (x1, 0.0, z0 + 0.02), (x0, 0.0, z0 + 0.02), ALU)   # plancher (dessus)
    for x in (x0 + 0.1, x1 - 0.1):                                                     # consoles obliques
        VC_barre(m, (x, 0.0, z0 - 0.5), (x, y + 0.05, z0), 0.035, ALU)
    if auvent:
        m.quad((x0 - 0.1, y - 0.25, z1 + 0.05), (x1 + 0.1, y - 0.25, z1 + 0.05), (x1 + 0.1, 0.0, z1 + 0.32), (x0 - 0.1, 0.0, z1 + 0.32), TOL)
        m.quad((x1 + 0.1, y - 0.25, z1 + 0.03), (x0 - 0.1, y - 0.25, z1 + 0.03), (x0 - 0.1, 0.0, z1 + 0.3), (x1 + 0.1, 0.0, z1 + 0.3), TOL)
    if clim: climatiseur(m, x1 - 0.55, y + 0.32, z0 + 0.04)

def climatiseur(m, xc, yc, z0, w=0.8, d=0.32, h=0.55):
    m.box(xc - w / 2, yc - d / 2, z0, xc + w / 2, yc + d / 2, z0 + h, PLA)
    m.quad((xc - 0.33, yc - d / 2 - 0.004, z0 + 0.08), (xc + 0.13, yc - d / 2 - 0.004, z0 + 0.08), (xc + 0.13, yc - d / 2 - 0.004, z0 + 0.47), (xc - 0.33, yc - d / 2 - 0.004, z0 + 0.47), PLA)

def VC_barre(m, a, b, e, mm):
    a, b = V3(a), V3(b); d = b - a; L = d.length
    if L < 1e-6: return
    q = d / L; s = V3((1, 0, 0)); v = q.cross(s).normalized(); h = e / 2
    c = [s * h + v * h, -s * h + v * h, -s * h - v * h, s * h - v * h]
    for i in range(4):
        j = (i + 1) % 4
        m.quad(a + c[i], a + c[j], b + c[j], b + c[i], mm)

def b_cages():
    """Deux étages de cages en saillie avec auvents ; climatiseur dans la cage du bas."""
    m = piece(Maillage('b_cages')); f = F()
    fen = [(-1.0, 0.85, 0.75, 2.35), (-1.0, 0.85, 3.6, 5.2)]
    mur_carrelage(m, f, fen, vit=[LOG, VIT])
    cage(m, -1.25, 1.1, 0.55, 2.5, clim=True); cage(m, -1.25, 1.1, 3.4, 5.25)
    g = piece(Maillage('b_cages_loin'), False); f = F()
    g.quad((-u, 0.0, 0.0), (u, 0.0, 0.0), (u, 0.0, H), (-u, 0.0, H), CAR)
    vitre(g, -1.0, 0.85, 0.75, 2.35, -0.01, LOG, f); vitre(g, -1.0, 0.85, 3.6, 5.2, -0.01, VIT)
    for z0, z1 in ((0.55, 2.5), (3.4, 5.25)):
        g.quad((-1.25, -0.6, z0), (1.1, -0.6, z0), (1.1, -0.6, z1), (-1.25, -0.6, z1), 'ville_garde_corps', [(0, 0), (2.35, 0), (2.35, z1 - z0), (0, z1 - z0)])
        g.quad((-1.35, -0.85, z1 + 0.05), (1.2, -0.85, z1 + 0.05), (1.2, 0.0, z1 + 0.32), (-1.35, 0.0, z1 + 0.32), TOL)
    g.box(-u, -0.4, 5.55, u, 0.0, H, CAR, skip=('-x', '+x', 'bas', '+y'))

def b_cage_bas():
    """Cage au premier étage ; au second, fenêtre nue et climatiseur sur console, descente d'eau."""
    m = piece(Maillage('b_cage_bas')); f = F()
    fen = [(-0.9, 0.9, 0.75, 2.35), (-0.6, 0.9, 3.7, 5.1)]
    mur_carrelage(m, f, fen, vit=[VIT, LOG])
    cage(m, -1.2, 1.2, 0.55, 2.5, auvent=True)
    climatiseur(m, -1.05, -0.22, 3.75)
    m.box(-1.4, -0.38, 3.7, -0.7, -0.05, 3.75, ALU)                                   # console
    m.cyl((1.38, -0.08, 0.0), 0.05, H, PLA, n=6, caps=False)                          # descente d'eau
    g = piece(Maillage('b_cage_bas_loin'), False); f = F()
    g.quad((-u, 0.0, 0.0), (u, 0.0, 0.0), (u, 0.0, H), (-u, 0.0, H), CAR)
    vitre(g, -0.9, 0.9, 0.75, 2.35, -0.01, VIT); vitre(g, -0.6, 0.9, 3.7, 5.1, -0.01, LOG, f)
    g.quad((-1.2, -0.6, 0.55), (1.2, -0.6, 0.55), (1.2, -0.6, 2.5), (-1.2, -0.6, 2.5), 'ville_garde_corps', [(0, 0), (2.4, 0), (2.4, 1.95), (0, 1.95)])
    g.quad((-1.3, -0.85, 2.55), (1.3, -0.85, 2.55), (1.3, 0.0, 2.82), (-1.3, 0.0, 2.82), TOL)
    g.box(-1.45, -0.38, 3.75, -0.65, -0.06, 4.3, PLA, skip=('bas', '+y'))
    g.box(-u, -0.4, 5.55, u, 0.0, H, CAR, skip=('-x', '+x', 'bas', '+y'))

def b_simple():
    """Deux fenêtres à grilles plates, climatiseurs sur consoles, câbles le long de la façade."""
    m = piece(Maillage('b_simple')); f = F()
    fen = [(-0.75, 0.75, 0.8, 2.3), (-0.75, 0.75, 3.65, 5.15)]
    mur_carrelage(m, f, fen, vit=[LOG, LOG])
    for z0, z1 in ((0.8, 2.3), (3.65, 5.15)):
        for i in range(8):
            x = -0.75 + 1.5 * (i + 0.5) / 8
            m.box(x - 0.008, -0.06, z0, x + 0.008, -0.04, z1, ALU, skip=('bas', 'haut', '+y'))
        m.box(-0.78, -0.07, z0 + 0.5, 0.78, -0.03, z0 + 0.53, ALU, skip=('+y',))
    climatiseur(m, 1.05, -0.22, 1.2); m.box(0.7, -0.38, 1.15, 1.4, -0.05, 1.2, ALU)
    climatiseur(m, -1.05, -0.22, 4.05); m.box(-1.4, -0.38, 4.0, -0.7, -0.05, 4.05, ALU)
    m.tube([(-u, -0.1, 5.3), (-0.3, -0.12, 5.25), (u, -0.1, 5.32)], 0.025, ALUS, 4)
    m.tube([(-u, -0.13, 5.18), (u, -0.13, 5.2)], 0.018, ALUS, 4)
    g = piece(Maillage('b_simple_loin'), False); f = F()
    g.quad((-u, 0.0, 0.0), (u, 0.0, 0.0), (u, 0.0, H), (-u, 0.0, H), CAR)
    vitre(g, -0.75, 0.75, 0.8, 2.3, -0.01, LOG, f); vitre(g, -0.75, 0.75, 3.65, 5.15, -0.01, LOG, f)
    g.box(0.65, -0.38, 1.2, 1.45, -0.06, 1.75, PLA, skip=('bas', '+y')); g.box(-1.45, -0.38, 4.05, -0.65, -0.06, 4.6, PLA, skip=('bas', '+y'))
    g.box(-u, -0.4, 5.55, u, 0.0, H, CAR, skip=('-x', '+x', 'bas', '+y'))

def b_boutique():
    """Rez-de-chaussée sur rue : boutique éclairée sous un auvent de toile festonné, ou rideau de fer, étage carrelé."""
    m = piece(Maillage('b_boutique')); f = F()
    Fa = VC.Facade((-u, 0.0, 0.0), (1, 0, 0), (0, -1, 0), U)
    VC.mur_perce(m, Fa, 0.0, U, 0.0, 5.55, [(0.25, 2.75, 0.0, 2.9, 0.2), (0.9, 2.1, 3.7, 5.1, 0.15)], CAR, pas=1.5)
    vitre(m, -1.25, 1.25, 0.0, 2.9, 0.2, BOU, f)
    vitre(m, -0.6, 0.6, 3.7, 5.1, 0.15, LOG, f)
    m.box(-1.3, -0.04, 2.9, 1.3, 0.2, 3.2, RDF, skip=('-x', '+x'))                    # coffre du rideau de fer
    m.quad((-u, -1.6, 2.7), (u, -1.6, 2.7), (u, 0.0, 3.35), (-u, 0.0, 3.35), BAC)
    m.quad((u, -1.6, 2.68), (-u, -1.6, 2.68), (-u, 0.0, 3.33), (u, 0.0, 3.33), BAC)
    for i in range(6):
        x0, x1 = -u + i * 0.5, -u + (i + 1) * 0.5
        m.face([(x0, -1.6, 2.7), (x1, -1.6, 2.7), ((x0 + x1) / 2, -1.6, 2.5)], BAC)
        m.face([(x1, -1.6, 2.7), (x0, -1.6, 2.7), ((x0 + x1) / 2, -1.6, 2.5)], BAC)
    m.box(-u, -0.4, 5.55, u, 0.0, H, CAR, skip=('-x', '+x'))
    g = piece(Maillage('b_boutique_loin'), False); f = F()
    g.quad((-u, 0.0, 0.0), (u, 0.0, 0.0), (u, 0.0, H), (-u, 0.0, H), CAR)
    vitre(g, -1.25, 1.25, 0.0, 2.9, -0.01, BOU, f); vitre(g, -0.6, 0.6, 3.7, 5.1, -0.01, LOG, f)
    g.quad((-u, -1.6, 2.6), (u, -1.6, 2.6), (u, 0.0, 3.35), (-u, 0.0, 3.35), BAC)
    g.box(-u, -0.4, 5.55, u, 0.0, H, CAR, skip=('-x', '+x', 'bas', '+y'))

def b_linge():
    """Linge séchant sur une tringle, devant une cage (teinté par instance)."""
    m = piece(Maillage('b_linge'))
    m.tube([(-1.15, -0.75, 2.2), (1.05, -0.75, 2.2)], 0.012, ALU, 4)
    xs = [(-1.05, -0.62, 0.7), (-0.55, -0.1, 0.55), (0.0, 0.35, 0.85), (0.45, 0.95, 0.5)]
    for a, b, h in xs:
        m.quad((a, -0.76, 2.2 - h), (b, -0.76, 2.2 - h), (b, -0.76, 2.2), (a, -0.76, 2.2), BAC)
        m.quad((b, -0.74, 2.2 - h), (a, -0.74, 2.2 - h), (a, -0.74, 2.2), (b, -0.74, 2.2), BAC)

def b_plantes():
    """Pots et feuillage sur le plancher d'une cage."""
    m = piece(Maillage('b_plantes'))
    for x in (-0.9, -0.3, 0.5):
        m.cyl((x, -0.35, 0.57), 0.14, 0.25, PLA, n=6, r2=0.17)
    feuillage(m, -1.15, 0.85, 0.75, 0.9, -0.3, n=3, retombe=False)
    feuillage(m, -1.0, 0.7, 0.75, 0.7, -0.45, n=2, retombe=False)

def b_enseigne(nom, neon):
    """Caisson lumineux vertical en drapeau (4 m), cadre d'aluminium, potences ; la couleur est celle du néon."""
    m = piece(Maillage(nom))
    m.box(-0.12, -1.25, 0.3, 0.12, -0.45, 4.3, neon, skip=())
    m.box(-0.14, -1.27, 4.3, 0.14, -0.43, 4.38, ALUS); m.box(-0.14, -1.27, 0.22, 0.14, -0.43, 0.3, ALUS)
    for z in (0.9, 3.7): m.box(-0.03, -0.45, z - 0.03, 0.03, 0.0, z + 0.03, ALUS)

# ---------------------------------------------------------------- lisières : jardins en terrasses
def j_mur():
    """Mur de soutènement planté (fin de la ville) : parement de granit, retombées de feuillage, haie, lisse."""
    m = piece(Maillage('j_mur'))
    Fa = VC.Facade((-u, 0.0, 0.0), (1, 0, 0), (0, -1, 0), U)
    VC.mur_perce(m, Fa, 0.0, U, 0.0, H, [], PIE, pas=1.5)
    m.box(-u, -0.25, H - 0.25, u, 0.0, H, GRA, skip=('-x', '+x', 'bas'))
    feuillage(m, -u, u, H, 3.4, -0.3, n=3)
    g = piece(Maillage('j_mur_loin'), False)
    g.quad((-u, 0.0, 0.0), (u, 0.0, 0.0), (u, 0.0, H), (-u, 0.0, H), PIE)
    feuillage(g, -u, u, H, 3.0, -0.3, n=1)

# ---------------------------------------------------------------- mobilier des terrasses
def p_bac():
    m = piece(Maillage('p_bac'))
    m.box(-0.6, -0.3, 0.0, 0.6, 0.3, 0.5, BCL, skip=('bas',))
    m.quad((-0.55, -0.25, 0.48), (0.55, -0.25, 0.48), (0.55, 0.25, 0.48), (-0.55, 0.25, 0.48), PIE)

def p_transat():
    m = piece(Maillage('p_transat'))
    m.box(-0.9, -0.32, 0.28, 0.6, 0.32, 0.36, BAC, skip=())
    m.quad((0.55, -0.32, 0.36), (0.55, 0.32, 0.36), (1.0, 0.32, 0.86), (1.0, -0.32, 0.86), BAC)
    m.quad((0.55, 0.32, 0.36), (0.55, -0.32, 0.36), (1.0, -0.32, 0.86), (1.0, 0.32, 0.86), BAC)
    for x in (-0.8, 0.5):
        for y in (-0.28, 0.28): m.box(x - 0.02, y - 0.02, 0.0, x + 0.02, y + 0.02, 0.28, ALU, skip=('bas',))

def p_parasol():
    m = piece(Maillage('p_parasol'))
    m.cyl((0.0, 0.0, 0.0), 0.03, 2.3, ALU, n=6, caps=False)
    m.cyl((0.0, 0.0, 0.0), 0.25, 0.06, ALUS, n=10)
    n = 10
    for i in range(n):                                                                 # toile (dessus et dessous)
        a0, a1 = 2 * math.pi * i / n, 2 * math.pi * (i + 1) / n
        p0, p1 = (1.3 * math.cos(a0), 1.3 * math.sin(a0), 2.15), (1.3 * math.cos(a1), 1.3 * math.sin(a1), 2.15)
        m.face([p0, p1, (0, 0, 2.55)], BAC); m.face([p1, p0, (0, 0, 2.53)], BAC)
    m.cyl((0.9, 0.0, 0.0), 0.04, 0.72, ALU, n=6, caps=False)
    m.cyl((0.9, 0.0, 0.72), 0.4, 0.04, ALU, n=12)

if __name__ == '__main__':
    t0 = time.time()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    v_rideau(); v_sombre(); v_lames(); v_loggia(); v_hall(); g_bac(); g_verre('g_verre', ALU, 'ville_neon_blanc'); g_verre('g_verre_sombre', ALUS, 'ville_neon_cyan'); g_acrotere(); g_haie(); v_refend(); v_toit()
    v_retour('v_retour_d', 1); v_retour('v_retour_g', -1)
    b_cages(); b_cage_bas(); b_simple(); b_boutique(); b_linge(); b_plantes(); b_enseigne('b_enseigne_rose', 'ville_neon_rose'); b_enseigne('b_enseigne_blanc', 'ville_neon_blanc')
    j_mur(); p_bac(); p_transat(); p_parasol()
    v_boutique(); v_pilier(); v_sousface(); v_dalle(); v_dalle_bois(); p_banquette(); p_pergola()
    objs = []; proches = []; meta = {}
    for m, proche in PIECES:
        o = m.build(); objs.append(o); meta[o.name] = m.tris()
        if proche: proches.append(o)
    for i, o in enumerate(objs): o.location = ((i % 8) * 30, (i // 8) * 30, 0)   # espacées pour la cuisson
    VC.cuire_sommets(proches, portee=2.5, recoin=0.5)
    VC.cuire_sommets([o for o in objs if o not in proches], portee=2.0, recoin=0.3)
    for o in objs: o.location = (0, 0, 0)
    os.makedirs(OUTDIR, exist_ok=True)
    VC.exporter(objs, OUT)
    info = {
        'travee': U, 'niveau': H, 'garde_corps': GC,
        'ville': ['v_rideau', 'v_sombre', 'v_lames', 'v_loggia'], 'hauts': ['g_verre', 'g_verre_sombre', 'g_bac', 'g_acrotere', 'g_haie'], 'ville_rdc': 'v_hall',
        'bas': ['b_cages', 'b_cage_bas', 'b_simple'], 'bas_rdc': 'b_boutique', 'bas_acc': ['b_linge', 'b_plantes'], 'enseignes': ['b_enseigne_rose', 'b_enseigne_blanc'],
        'lisiere': 'j_mur', 'refend': 'v_refend', 'toit': 'v_toit', 'retour': ['v_retour_d', 'v_retour_g'],
        'mobilier': {'bac': 'p_bac', 'transat': 'p_transat', 'parasol': 'p_parasol'},
        'triangles': meta, 'octets': os.path.getsize(OUT), 'secondes': round(time.time() - t0, 1), 'qualite': VC.Q,
        'repere': '+X le long de l\'anneau, +Y haut (glTF), +Z glTF vers la ville ; origine au milieu de la travée, au pied de la façade',
    }
    with open(os.path.join(OUTDIR, 'terrasses.json'), 'w', encoding='utf-8') as f: json.dump(info, f, ensure_ascii=False, indent=1)
    log(f'terrasses : {len(objs)} pièces, {sum(meta.values())} triangles, {os.path.getsize(OUT) / 1e6:.2f} Mo, {time.time() - t0:.0f} s')
