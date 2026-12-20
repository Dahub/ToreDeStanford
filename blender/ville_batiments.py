# ============================================================================
#  VILLE — kit de bâtiments : modules par style (docs/ville-cyberpunk.md § 4)
#
#  blender -b --factory-startup -P blender/ville_batiments.py -- <dossier du projet> [styles séparés par des virgules]
#      VILLE_Q=0.25 (défaut, essais) … 1 (final) : échantillons de la cuisson des couleurs de sommets
#
#  Pour chaque style : modeles/ville/batiments/<style>.glb (Draco, sans images) avec, pour chaque emprise W×D,
#  les modules <style>_<W>x<D>_<rôle>[_<variante>] et leur version lointaine (suffixe _loin) :
#    rdc (rez-de-chaussée) · etage_a, etage_b… (étage courant, empilé) · trans (étage de transition / retrait) · toit
#  Chaque module : origine au centre de l'emprise, à sa base ; objets vides ancre_<n>__<module> (passerelles).
#  Le catalogue modeles/ville/catalogue.json est mis à jour (styles régénérés seulement) : hauteurs, ancres, prises
#  (points où ville/kit.js accroche climatiseurs, cages, enseignes, équipements de toit), triangles.
# ============================================================================
import bpy, math, os, sys, json, time, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ville_commun as VC
from ville_commun import Maillage, Facade, facades, Points, V3, UP, mur_perce, vitre, appui, dalle, grille_plane, bande, Fenetres, log, gl
import atelier as ATL

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ROOT = argv[0] if argv else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WANT = argv[1].split(',') if len(argv) > 1 and argv[1] else None
OUT = os.path.join(ROOT, 'modeles', 'ville', 'batiments')
CAT = os.path.join(ROOT, 'modeles', 'ville', 'catalogue.json')
BUDGET = 60000          # triangles d'un bâtiment complet proche (cahier des charges)
RESERVE_RAJOUTS = 9000  # part laissée aux rajouts (climatiseurs, enseignes…) dans ce budget
# vague 3 : tours repères (160 à 190 m, cahier des charges § 2) : quelques tours seulement dans toute la ville ; leur budget
# est relevé jusqu'à BUDGET_REPERE, sur les emprises d'au moins REPERE_MIN m de côté des styles qui déclarent `repere`
# (nombre d'étages courants visé) ; ces emprises ont aussi un toit de repère (rôle toit_repere : flèche, mât, épi)
BUDGET_REPERE = 120000
REPERE_MIN = 24
H_REPERE = 190.0     # hauteur hors tout d'un repère au plus (flèche comprise) : fixe etages_max_repere

STYLES = {}
def style(**meta):
    def deco(fn): STYLES[meta['id']] = (meta, fn); return fn
    return deco

class Module:
    def __init__(s, role, h, var=''):
        s.role, s.h, s.var = role, h, var
        s.m = Maillage('tmp'); s.pts = Points(); s.fen = Fenetres(); s.haut = h
    def nom(s, base): return f"{base}_{s.role}{('_' + s.var) if s.var else ''}"

# ---------------------------------------------------------------- aides de baies partagées
def loggia(M, F, u0, u1, z0, z1, prof, mur='ville_beton_sale', matv='ville_fenetre_logement', cote='ville_beton_sale',
           porte=True, r=None, plafond='ville_beton_sale', sol='ville_beton_sale'):
    """Loggia en creux : mur du fond percé (fenêtre + porte-fenêtre), joues, plafond, sol. Renvoie la profondeur."""
    m = M.m; w = u1 - u0
    ops = []
    if porte and w > 2.6:
        pu = u0 + 0.35 + r.uniform(0, 0.3); ops.append((pu, pu + 0.9, z0, z0 + 2.15, 0.12))
        fu = pu + 1.3; fw = min(1.6, u1 - 0.3 - fu)
        if fw > 0.6: ops.append((fu, fu + fw, z0 + 0.9, z0 + 2.15, 0.12))
    else:
        fw = min(1.8, w - 0.6); fu = u0 + (w - fw) / 2; ops.append((fu, fu + fw, z0 + 0.9, z0 + 2.2, 0.12))
    mur_perce(m, F, u0, u1, z0, z1, ops, mur, d=-prof, pas=4, pasz=4)
    for o in ops: vitre(m, F, o[0], o[1], o[2], o[3], -prof - o[4], matv, M.fen)
    m.quad(F.p(u0, z0, 0), F.p(u0, z1, 0), F.p(u0, z1, -prof), F.p(u0, z0, -prof), cote)
    m.quad(F.p(u1, z1, 0), F.p(u1, z0, 0), F.p(u1, z0, -prof), F.p(u1, z1, -prof), cote)
    m.quad(F.p(u1, z1, 0), F.p(u1, z1, -prof), F.p(u0, z1, -prof), F.p(u0, z1, 0), plafond)
    m.quad(F.p(u0, z0, 0), F.p(u0, z0, -prof), F.p(u1, z0, -prof), F.p(u1, z0, 0), sol)
    return ops

def baie_fenetre(M, F, u0, u1, z0, z1, d, mur, matv, r, larg=None, haut=1.45, allege=0.95, prof=0.22, appui_mat='ville_beton_sale'):
    w = u1 - u0; fw = larg or min(2.2, w - 0.8); fu = u0 + (w - fw) / 2 + r.uniform(-0.2, 0.2) * (w - fw - 0.4) / 2
    o = (fu, fu + fw, z0 + allege, min(z0 + allege + haut, z1 - 0.25), prof)
    mur_perce(M.m, F, u0, u1, z0, z1, [o], mur, d=d, pas=2.0, pasz=4)
    vitre(M.m, F, o[0], o[1], o[2], o[3], d - prof, matv, M.fen)
    appui(M.m, F, o[0], o[1], o[2], d, appui_mat)
    return o

def toit_plat(M, W, D, z, mat_sol='ville_bitume', parapet=1.1, ep=0.25, mat_par='ville_beton_sale', loin=False):
    """Dalle de toiture et acrotère (intérieur et dessus)."""
    m = M.m; w, d = W / 2, D / 2
    m.quad(V3((-w + ep, -d + ep, z)), V3((w - ep, -d + ep, z)), V3((w - ep, d - ep, z)), V3((-w + ep, d - ep, z)), mat_sol)
    for F in facades(W, D):
        if not loin:
            mur_perce(m, F, 0, F.L, z, z + parapet, [], mat_par, d=0, pas=4, pasz=2)
        m.quad(F.p(F.L - ep, z, -ep), F.p(ep, z, -ep), F.p(ep, z + parapet, -ep), F.p(F.L - ep, z + parapet, -ep), mat_par)
        m.quad(F.p(0, z + parapet, 0), F.p(F.L, z + parapet, 0), F.p(F.L - ep, z + parapet, -ep), F.p(ep, z + parapet, -ep), mat_par)

def edicule(M, cx, cy, sx, sy, z, h, mat='ville_beton_sale', toit='ville_bitume', porte=True, F_dir=0):
    M.m.box(cx - sx / 2, cy - sy / 2, z, cx + sx / 2, cy + sy / 2, z + h, mat, skip=('bas',), mt=toit)
    if porte:   # porte en tôle sur la face −Y
        M.m.quad(V3((cx - 0.45, cy - sy / 2 - 0.02, z)), V3((cx + 0.45, cy - sy / 2 - 0.02, z)),
                 V3((cx + 0.45, cy - sy / 2 - 0.02, z + 2.1)), V3((cx - 0.45, cy - sy / 2 - 0.02, z + 2.1)), 'ville_metal_peint')

def prises_toit(M, W, D, z, r, n, marge=2.0, exclus=()):
    """Emplacements libres d'équipements de toit (citernes, antennes, paraboles, climatiseurs) : rayon libre r_libre."""
    pts = []
    for _ in range(n * 6):
        if len(pts) >= n: break
        x, y = r.uniform(-W / 2 + marge, W / 2 - marge), r.uniform(-D / 2 + marge, D / 2 - marge)
        if any((x - a) ** 2 + (y - b) ** 2 < (rr + 1.5) ** 2 for a, b, rr in list(exclus) + pts): continue
        pts.append((x, y, 1.5))
    for x, y, rr in pts: M.pts.prise('toit', (x, y, z), (0, 0, 1), r=rr)

# ================================================================ STYLES
# ---------------------------------------------------------------- mégabloc brutaliste
@style(id='brutal', nom='Mégabloc brutaliste', quartier='ville', etage=3.4, rdc=5.0,
       emprises=[(24, 16), (32, 20), (40, 24), (12, 8), (16, 8), (20, 8), (24, 8), (12, 12), (16, 12), (20, 12), (16, 16), (20, 16), (28, 16), (8, 8),
                (28, 8), (28, 12), (32, 8), (32, 16), (40, 12), (40, 20)],   # vague 3
       etages=(6, 42), alias=['megabloc'], fenetres='ville_fenetre_logement',
       teintes=['#c8c4bc', '#b8b0a4', '#a8aca8', '#c0b4a0', '#9ca4a8'], enseignes=0.6)
def brutal(W, D, loin, seed):
    H, HR = 3.4, 5.0
    mods = []
    # ---- rez-de-chaussée : poteaux, boutiques en retrait sous un auvent de béton
    M = Module('rdc', HR); r = random.Random(seed)
    m = M.m
    if loin:
        m.box(-W / 2 + 1.5, -D / 2 + 1.5, 0, W / 2 - 1.5, D / 2 - 1.5, HR - 0.6, 'ville_beton_sale', skip=('bas', 'haut'))
        dalle(m, W, D, HR - 0.6, HR, 'ville_beton_sale', mb='ville_beton_sale')
        for F in facades(W, D, 1.5):
            for i in range(int(F.L // 4)):
                vitre(m, F, i * 4 + 0.6, i * 4 + 3.4, 0.2, 3.2, 0.02, 'ville_fenetre_boutique', M.fen)
    else:
        dalle(m, W, D, HR - 0.6, HR, 'ville_beton_sale')
        for F in facades(W, D, 1.5):
            n = int(round(F.L / 4)); b = F.L / n
            for i in range(n):
                u0, u1 = i * b, (i + 1) * b
                kind = r.choice(['vitrine', 'rideau', 'rideau', 'vitrine', 'grille', 'porte'])
                ops = []
                if kind == 'vitrine': ops = [(u0 + 0.4, u1 - 0.4, 0.4, 3.4, 0.1)]
                elif kind == 'rideau': ops = [(u0 + 0.4, u1 - 0.4, 0.0, 3.4, 0.05)]
                elif kind == 'grille': ops = [(u0 + 0.4, u1 - 0.4, 0.0, 3.2, 0.05)]
                else: ops = [(u0 + 1.2, u0 + 2.4, 0.0, 2.4, 0.15)]
                mur_perce(m, F, u0, u1, 0, HR - 0.6, ops, 'ville_carrelage' if r.random() < 0.4 else 'ville_beton_sale', pas=2, pasz=4)
                o = ops[0]
                if kind == 'vitrine':
                    vitre(m, F, o[0], o[1], o[2], o[3], -0.1, 'ville_fenetre_boutique', M.fen)
                elif kind == 'rideau':
                    down = r.uniform(0.3, 1.0) * 3.4
                    vitre(m, F, o[0], o[1], 0, 3.4, -0.06, 'ville_fenetre_boutique', M.fen)
                    m.quad(F.p(o[0], 3.4 - down, -0.04), F.p(o[1], 3.4 - down, -0.04), F.p(o[1], 3.4, -0.04), F.p(o[0], 3.4, -0.04), 'ville_rideau',
                           [(0, 0), (o[1] - o[0], 0), (o[1] - o[0], down), (0, down)])
                    bande(m, [F.p(o[0] - 0.05, 3.4, 0.02), F.p(o[1] + 0.05, 3.4, 0.02), F.p(o[1] + 0.05, 3.8, 0.02), F.p(o[0] - 0.05, 3.8, 0.02)], 6)
                elif kind == 'grille':
                    vitre(m, F, o[0], o[1], 0, 3.2, -0.3, 'ville_fenetre_boutique', M.fen)
                    grille_plane(m, F, o[0], o[1], 0, 3.2, -0.04, 'ville_grillage')
                else:
                    m.quad(F.p(o[0], 0, -0.15), F.p(o[1], 0, -0.15), F.p(o[1], 2.4, -0.15), F.p(o[0], 2.4, -0.15), 'ville_metal_peint')
                if kind in ('vitrine', 'rideau', 'grille'):
                    M.pts.prise('enseigne_h', F.p((u0 + u1) / 2, 3.9, 1.5 + 0.02), F.n, l=b - 0.6, h=0.7)
            # poteaux sur la ligne de façade
        for F in facades(W, D):
            n = int(round(F.L / 4)); b = F.L / n
            for i in range(n + 1):
                if i in (0, n): continue
                p = F.p(i * b, 0, -0.75)
                m.box(p.x - 0.3, p.y - 0.3, 0, p.x + 0.3, p.y + 0.3, HR - 0.6, 'ville_beton_sale', skip=('haut', 'bas'))
            M.pts.prise('enseigne_v', F.p(0.6, HR + 0.5, 0.3), F.n, h=6)
        for F in facades(W, D):   # poteaux d'angle
            p = F.p(0, 0, -0.75) - F.t * 0.75
            m.box(p.x - 0.4, p.y - 0.4, 0, p.x + 0.4, p.y + 0.4, HR - 0.6, 'ville_beton_sale', skip=('haut', 'bas'))
        # bandeau de rive de l'auvent (support d'enseignes)
        for F in facades(W, D):
            bande(m, [F.p(0, HR - 0.6, 0.01), F.p(F.L, HR - 0.6, 0.01), F.p(F.L, HR - 0.45, 0.01), F.p(0, HR - 0.45, 0.01)], 3)
            M.pts.prise('cables', F.p(F.L / 2, HR - 0.7, 0.03), F.n, l=F.L)
            for k in range(max(1, int(F.L // 8))): M.pts.prise('trottoir', F.p(r.uniform(1.0, F.L - 1.0), 0, 0.2), F.n, l=1.6)
    for F in facades(W, D): M.pts.ancre(F.p(F.L / 2, HR - 0.6, 0), F.n)
    mods.append(M)

    # ---- étages courants : ossature de refends saillants, baies variées (loggias, fermées en tôle, grillagées, fenêtres)
    for var in ('a', 'b', 'c'):
        M = Module('etage', H, var); r = random.Random(seed * 7 + ord(var)); m = M.m
        poids = {'a': [4, 2, 1, 3], 'b': [2, 4, 2, 2], 'c': [3, 1, 3, 3]}[var]
        for F in facades(W, D):
            n = int(round(F.L / 4)); b = F.L / n
            # rive de dalle (saillante de 0,25 m)
            m.box(*_fbox(F, 0, F.L, 0, 0.45, -0.0, 0.25), 'ville_beton_sale')
            for i in range(n):
                u0, u1 = i * b + 0.22, (i + 1) * b - 0.22
                if loin:
                    m.quad(F.p(u0, 0.45, 0), F.p(u1, 0.45, 0), F.p(u1, H, 0), F.p(u0, H, 0), 'ville_beton_panneaux')
                    vitre(m, F, u0 + 0.6, u1 - 0.6, 1.3, 2.75, 0.02, 'ville_fenetre_logement', M.fen)
                    continue
                kind = r.choices(['loggia', 'tole', 'cage', 'fenetre'], poids)[0]
                if kind in ('loggia', 'cage'):
                    loggia(M, F, u0, u1, 0.45, H, 1.35, mur='ville_enduit' if r.random() < 0.5 else 'ville_beton_panneaux', r=r)
                    if kind == 'cage':
                        grille_plane(m, F, u0, u1, 0.45, H, -0.03, 'ville_grillage')
                    elif r.random() < 0.5:
                        m.box(*_fbox(F, u0, u1, 0.45, 1.45, -0.15, 0.0), 'ville_beton_sale')
                    else:
                        m.quad(F.p(u0, 0.45, -0.05), F.p(u1, 0.45, -0.05), F.p(u1, 1.55, -0.05), F.p(u0, 1.55, -0.05), 'ville_garde_corps',
                               [(0, 0), (u1 - u0, 0), (u1 - u0, 1), (0, 1)])
                        M.pts.prise('linge', F.p((u0 + u1) / 2, 2.6, -0.7), F.n, l=u1 - u0 - 0.4)
                elif kind == 'tole':
                    mat = r.choice(['ville_tole_ondulee', 'ville_tole_rouillee', 'ville_tole_nervuree'])
                    fw = r.uniform(0.9, 1.4); fu = u0 + r.uniform(0.3, u1 - u0 - fw - 0.3)
                    o = (fu, fu + fw, 1.4, 2.4, 0.08)
                    mur_perce(m, F, u0, u1, 0.45, H, [o], mat, d=-0.1, pas=4, pasz=4)
                    vitre(m, F, o[0], o[1], o[2], o[3], -0.18, 'ville_fenetre_logement', M.fen)
                    m.quad(F.p(u0, 0.45, 0), F.p(u0, H, 0), F.p(u0, H, -0.1), F.p(u0, 0.45, -0.1), 'ville_beton_sale')
                    m.quad(F.p(u1, H, 0), F.p(u1, 0.45, 0), F.p(u1, 0.45, -0.1), F.p(u1, H, -0.1), 'ville_beton_sale')
                    M.pts.prise('clim', F.p(fu + fw + 0.7 if fu + fw + 1.3 < u1 else fu - 0.7, 1.6, -0.1), F.n)
                else:
                    o = baie_fenetre(M, F, u0, u1, 0.45, H, -0.12, 'ville_beton_panneaux', 'ville_fenetre_logement', r)
                    m.quad(F.p(u0, 0.45, 0), F.p(u0, H, 0), F.p(u0, H, -0.12), F.p(u0, 0.45, -0.12), 'ville_beton_sale')
                    m.quad(F.p(u1, H, 0), F.p(u1, 0.45, 0), F.p(u1, 0.45, -0.12), F.p(u1, H, -0.12), 'ville_beton_sale')
                    M.pts.prise('cage', F.p((o[0] + o[1]) / 2, o[2] - 0.1, -0.12), F.n, l=o[1] - o[0] + 0.6)
                    M.pts.prise('clim', F.p(o[1] + 0.55 if o[1] + 1.0 < u1 else o[0] - 0.55, o[2] + 0.2, -0.12), F.n)
            # refends saillants
            for i in range(n + 1):
                u = i * b
                ua, ub = max(0, u - 0.22), min(F.L, u + 0.22)
                if loin:
                    m.box(*_fbox(F, ua, ub, 0.45, H, 0, 0.35), 'ville_beton_sale', skip=('bas', 'haut'))
                else:
                    m.box(*_fbox(F, ua, ub, 0.45, H, -1.35 if 0 < i < n else 0, 0.45), 'ville_beton_sale', skip=('bas', 'haut'))
            if not loin:
                M.pts.prise('tuyau', F.p(0.5, 0, 0.0), F.n)
        for F in facades(W, D): M.pts.ancre(F.p(F.L / 2, 0.45, 0.25), F.n)
        mods.append(M)

    # ---- transition : étage technique (persiennes, poutre épaisse) — on peut s'y retirer sur une emprise plus petite
    M = Module('trans', H); r = random.Random(seed + 99); m = M.m
    for F in facades(W, D):
        m.box(*_fbox(F, 0, F.L, 0, 1.1, 0, 0.3), 'ville_beton_sale')
        if loin:
            m.quad(F.p(0, 1.1, -0.4), F.p(F.L, 1.1, -0.4), F.p(F.L, H, -0.4), F.p(0, H, -0.4), 'ville_bandes', [(0, 7 / 8), (F.L / 8, 7 / 8), (F.L / 8, 1), (0, 1)])
            continue
        n = int(round(F.L / 4)); b = F.L / n
        for i in range(n):
            u0, u1 = i * b + 0.3, (i + 1) * b - 0.3
            bande(m, [F.p(u0, 1.1, -0.5), F.p(u1, 1.1, -0.5), F.p(u1, H - 0.1, -0.5), F.p(u0, H - 0.1, -0.5)], 0)
            m.quad(F.p(u0, 1.1, 0), F.p(u0, H, 0), F.p(u0, H, -0.5), F.p(u0, 1.1, -0.5), 'ville_beton_sale')
            m.quad(F.p(u1, H, 0), F.p(u1, 1.1, 0), F.p(u1, 1.1, -0.5), F.p(u1, H, -0.5), 'ville_beton_sale')
            m.quad(F.p(u1, H, 0), F.p(u1, H, -0.5), F.p(u0, H, -0.5), F.p(u0, H, 0), 'ville_beton_sale')
        for i in range(n + 1):
            u = i * b; m.box(*_fbox(F, max(0, u - 0.3), min(F.L, u + 0.3), 1.1, H, -0.5, 0.0), 'ville_beton_sale', skip=('bas', 'haut'))
        M.pts.prise('enseigne_g', F.p(F.L / 2, 1.2, 0.3), F.n, l=F.L * 0.6, h=H - 0.4)
    for F in facades(W, D): M.pts.ancre(F.p(F.L / 2, 1.1, 0.3), F.n)
    mods.append(M)

    # ---- toit : acrotère, édicules, emplacements d'équipements
    M = Module('toit', 1.2); r = random.Random(seed + 7); m = M.m
    toit_plat(M, W, D, 0, loin=loin)
    ex = []
    if True:
        ex.append((W / 2 - 4, D / 2 - 3.5, 3.5)); edicule(M, W / 2 - 4, D / 2 - 3.5, 5, 4, 0, 3.2)
        if W >= 32: ex.append((-W / 2 + 5, -D / 2 + 4, 3)); edicule(M, -W / 2 + 5, -D / 2 + 4, 4, 3.5, 0, 2.6, mat='ville_tole_nervuree', porte=False)
    M.haut = 4.0
    if not loin:
        bande(m, [V3((W / 2 - 6.5, D / 2 - 5.52, 2.2)), V3((W / 2 - 1.5, D / 2 - 5.52, 2.2)), V3((W / 2 - 1.5, D / 2 - 5.52, 3.0)), V3((W / 2 - 6.5, D / 2 - 5.52, 3.0))], 0)
        prises_toit(M, W, D, 0, r, 5 + W // 10, exclus=ex)
    mods.append(M)
    return mods

# ---------------------------------------------------------------- aides communes aux styles suivants
def boutique(M, F, u0, u1, r, mur='ville_beton_sale', z1=4.4, haut=3.4, kinds=None, ens_d=0.02, d=0.0):
    """Une baie de rez-de-chaussée commerçant sur [u0,u1] : vitrine, rideau de fer (à moitié baissé), grille, porte."""
    m = M.m
    kind = r.choice(kinds or ['vitrine', 'rideau', 'rideau', 'vitrine', 'grille', 'porte'])
    if kind == 'vitrine': o = (u0 + 0.4, u1 - 0.4, 0.4, haut, 0.1)
    elif kind in ('rideau', 'grille'): o = (u0 + 0.4, u1 - 0.4, 0.0, haut, 0.05)
    else: o = (u0 + (u1 - u0) / 2 - 0.6, u0 + (u1 - u0) / 2 + 0.6, 0.0, 2.4, 0.15)
    mur_perce(m, F, u0, u1, 0, z1, [o], mur, d=d, pas=2, pasz=4)
    if kind == 'vitrine':
        vitre(m, F, o[0], o[1], o[2], o[3], d - 0.1, 'ville_fenetre_boutique', M.fen)
    elif kind == 'rideau':
        down = r.uniform(0.3, 1.0) * haut
        vitre(m, F, o[0], o[1], 0, haut, d - 0.06, 'ville_fenetre_boutique', M.fen)
        m.quad(F.p(o[0], haut - down, d - 0.04), F.p(o[1], haut - down, d - 0.04), F.p(o[1], haut, d - 0.04), F.p(o[0], haut, d - 0.04), 'ville_rideau',
               [(0, 0), (o[1] - o[0], 0), (o[1] - o[0], down), (0, down)])
        bande(m, [F.p(o[0] - 0.05, haut, d + 0.02), F.p(o[1] + 0.05, haut, d + 0.02), F.p(o[1] + 0.05, haut + 0.4, d + 0.02), F.p(o[0] - 0.05, haut + 0.4, d + 0.02)], 6)
    elif kind == 'grille':
        vitre(m, F, o[0], o[1], 0, haut, d - 0.3, 'ville_fenetre_boutique', M.fen)
        grille_plane(m, F, o[0], o[1], 0, haut, d - 0.04, 'ville_grillage')
    else:
        m.quad(F.p(o[0], 0, d - 0.15), F.p(o[1], 0, d - 0.15), F.p(o[1], 2.4, d - 0.15), F.p(o[0], 2.4, d - 0.15), 'ville_metal_peint')
    if kind != 'porte':
        M.pts.prise('enseigne_h', F.p((u0 + u1) / 2, haut + 0.5, d + ens_d), F.n, l=u1 - u0 - 0.6, h=0.9)
        M.pts.prise('auvent', F.p((u0 + u1) / 2, haut + 0.05, d), F.n, l=u1 - u0 - 0.3)
    return kind

def rdc_boutiques(M, W, D, HR, r, loin, mur='ville_beton_sale', murs=None, baie=4.0, dalle_mat='ville_beton_sale', debord=0.3, z1=None):
    m = M.m; z1 = z1 or HR - 0.4
    dalle(m, W, D, z1, HR, dalle_mat, debord=debord)
    for F in facades(W, D):
        n = max(1, int(round(F.L / baie))); b = F.L / n
        if loin:
            m.quad(F.p(0, 0, 0), F.p(F.L, 0, 0), F.p(F.L, z1, 0), F.p(0, z1, 0), mur)
            for i in range(n): vitre(m, F, i * b + 0.4, (i + 1) * b - 0.4, 0.3, 3.2, 0.02, 'ville_fenetre_boutique', M.fen)
            continue
        for i in range(n):
            boutique(M, F, i * b, (i + 1) * b, r, mur=r.choice(murs) if murs else mur, z1=z1)
        M.pts.prise('enseigne_v', F.p(0.5, HR + 0.3, 0.2), F.n, h=6)
        M.pts.prise('cables', F.p(F.L / 2, z1 - 0.15, debord + 0.02), F.n, l=F.L)
        for k in range(max(1, int(F.L // 7))): M.pts.prise('trottoir', F.p(r.uniform(0.9, F.L - 0.9), 0, debord + 0.1), F.n, l=1.6)
        bande(m, [F.p(-debord, z1, debord + 0.005), F.p(F.L + debord, z1, debord + 0.005), F.p(F.L + debord, HR, debord + 0.005), F.p(-debord, HR, debord + 0.005)], 3)
    for F in facades(W, D): M.pts.ancre(F.p(F.L / 2, z1, debord), F.n)

def ligne(m, a, b, e, mat):
    """Barre de section carrée e entre deux points alignés sur un axe (néons, poutres, mains courantes)."""
    a, b = V3(a), V3(b)
    lo = V3((min(a.x, b.x) - e / 2, min(a.y, b.y) - e / 2, min(a.z, b.z) - e / 2)); hi = V3((max(a.x, b.x) + e / 2, max(a.y, b.y) + e / 2, max(a.z, b.z) + e / 2))
    m.box(lo.x, lo.y, lo.z, hi.x, hi.y, hi.z, mat)

def hublot(M, F, uc, zc, s, d, mur, matv, r_in=None, prof=0.12):
    """Panneau carré s×s (centré en uc, zc, à la distance d) percé d'un hublot octogonal vitré."""
    m = M.m; ri = r_in or s * 0.32; h = s / 2
    k = M.fen.k; M.fen.k += 1
    ins = [(math.cos(i * math.pi / 4) * ri, math.sin(i * math.pi / 4) * ri) for i in range(8)]
    outs = []
    for i in range(8):
        a = i * math.pi / 4; c, sn = math.cos(a), math.sin(a); t = h / max(abs(c), abs(sn))
        outs.append((c * t, sn * t))
    for i in range(8):
        j = (i + 1) % 8
        m.quad(F.p(uc + outs[i][0], zc + outs[i][1], d), F.p(uc + outs[j][0], zc + outs[j][1], d),
               F.p(uc + ins[j][0], zc + ins[j][1], d), F.p(uc + ins[i][0], zc + ins[i][1], d), mur)
        m.quad(F.p(uc + ins[i][0], zc + ins[i][1], d), F.p(uc + ins[j][0], zc + ins[j][1], d),
               F.p(uc + ins[j][0], zc + ins[j][1], d - prof), F.p(uc + ins[i][0], zc + ins[i][1], d - prof), 'ville_metal_sombre')
    pts = [F.p(uc + x, zc + y, d - prof) for x, y in ins]
    m.face(pts, matv, [(k + 0.5 + x / ri * 0.48, 0.5 + y / ri * 0.48) for x, y in ins])

def boite_facade(m, F, u0, u1, z0, z1, d0, d1, mat, skip=('bas',), mt=None):
    m.box(*_fbox(F, u0, u1, z0, z1, d0, d1), mat, skip=skip, mt=mt)

def cabane(M, cx, cy, sx, sy, z, h, r, mat=None):
    """Cabane de toit en tôle (« étage ajouté ») : appentis, porte, petite fenêtre."""
    m = M.m; mat = mat or r.choice(['ville_tole_rouillee', 'ville_tole_ondulee', 'ville_tole_nervuree'])
    x0, x1, y0, y1 = cx - sx / 2, cx + sx / 2, cy - sy / 2, cy + sy / 2
    F = Facade((x0, y0, z), (1, 0, 0), (0, -1, 0), sx)
    o1 = (sx * 0.2, sx * 0.2 + 0.9, 0, 2.0, 0.05); o2 = (sx * 0.55, sx * 0.55 + 0.9, 1.0, 1.8, 0.05)
    mur_perce(m, F, 0, sx, 0, h, [o1, o2] if sx > 2.6 else [o1], mat, pas=4, pasz=4)
    m.quad(F.p(o1[0], 0, -0.05), F.p(o1[1], 0, -0.05), F.p(o1[1], 2.0, -0.05), F.p(o1[0], 2.0, -0.05), 'ville_metal_peint')
    if sx > 2.6: vitre(m, F, o2[0], o2[1], o2[2], o2[3], -0.05, 'ville_fenetre_logement', M.fen)
    m.box(x0, y0, z, x1, y1, z + h, mat, skip=('-y', 'bas', 'haut'))
    hh = h + 0.35   # toit en appentis débordant
    m.quad(V3((x0 - 0.3, y0 - 0.4, z + hh)), V3((x1 + 0.3, y0 - 0.4, z + hh)), V3((x1 + 0.3, y1 + 0.3, z + h)), V3((x0 - 0.3, y1 + 0.3, z + h)), 'ville_tole_ondulee')
    m.quad(V3((x0 - 0.3, y1 + 0.3, z + h)), V3((x1 + 0.3, y1 + 0.3, z + h)), V3((x1 + 0.3, y0 - 0.4, z + hh)), V3((x0 - 0.3, y0 - 0.4, z + hh)), 'ville_tole_rouillee')
    m.face([V3((x0, y0, z + h)), V3((x0, y1, z + h)), V3((x0, y0, z + hh))], mat)
    m.face([V3((x1, y1, z + h)), V3((x1, y0, z + h)), V3((x1, y0, z + hh))], mat)

# ---------------------------------------------------------------- tour corporative vitrée
@style(id='corpo', nom='Tour corporative vitrée', quartier='ville', etage=4.2, rdc=6.0,
       emprises=[(20, 20), (24, 20), (28, 24), (12, 8), (16, 8), (16, 12), (20, 12), (20, 16), (24, 12), (28, 16), (32, 24), (8, 8),
                (24, 24), (28, 28), (32, 12), (40, 16), (40, 32), (40, 40)],   # vague 3
       etages=(6, 46), fenetres='ville_fenetre_bureau', repere=46,
       teintes=['#e8ecef', '#d0d8e0', '#c8ccd0', '#e0d8cc', '#d8d0e0'], enseignes=1.3)
def corpo(W, D, loin, seed):
    H, HR = 4.2, 6.0; mods = []
    neon = ['ville_neon_cyan', 'ville_neon_violet', 'ville_neon_blanc', 'ville_neon_rose'][seed % 4]
    # ---- hall vitré double hauteur, en retrait de 0,8 m, poteaux d'angle habillés
    M = Module('rdc', HR); r = random.Random(seed); m = M.m
    dalle(m, W, D, HR - 0.5, HR, 'ville_metal_sombre', debord=0.0)
    for F in facades(W, D, 0.8):
        n = max(1, int(round(F.L / 4))); b = F.L / n
        if loin:
            vitre(m, F, 0, F.L, 0, HR - 0.5, 0, 'ville_fenetre_bureau', M.fen); continue
        for i in range(n):
            u0, u1 = i * b, (i + 1) * b
            vitre(m, F, u0, u1, 0.3, 3.6, -0.02, 'ville_fenetre_bureau', M.fen)
            vitre(m, F, u0, u1, 3.75, HR - 0.5, -0.02, 'ville_fenetre_bureau', M.fen)
            boite_facade(m, F, u0 - 0.06, u0 + 0.06, 0, HR - 0.5, -0.02, 0.18, 'ville_metal_sombre', skip=('bas', 'haut'))
            if r.random() < 0.3:   # rideau de sécurité à moitié baissé
                dz = r.uniform(1.2, 3.0)
                m.quad(F.p(u0 + 0.1, 3.6 - dz, 0.05), F.p(u1 - 0.1, 3.6 - dz, 0.05), F.p(u1 - 0.1, 3.6, 0.05), F.p(u0 + 0.1, 3.6, 0.05), 'ville_rideau',
                       [(0, 0), (u1 - u0, 0), (u1 - u0, dz), (0, dz)])
        boite_facade(m, F, 0, F.L, 3.6, 3.75, -0.02, 0.15, 'ville_metal_sombre', skip=())
        boite_facade(m, F, 0, F.L, 0, 0.3, -0.02, 0.1, 'ville_beton_clair', skip=('bas',))
    for F in facades(W, D):
        if not loin:
            boite_facade(m, F, 0.0, 1.2, 0, HR, -1.2, 0.0, 'ville_metal_sombre', skip=('bas', 'haut'))
            M.pts.prise('enseigne_v', F.p(1.2, HR + 0.5, 0.1), F.n, h=8)
    F0 = facades(W, D)[0]
    if not loin:   # marquise d'entrée, néon sous la rive
        mq = min(4.0, F0.L / 2 - 1.2)
        boite_facade(m, F0, F0.L / 2 - mq, F0.L / 2 + mq, 4.4, 4.75, -0.8, min(3.0, D * 0.25), 'ville_metal_sombre', skip=())
        ligne(m, F0.p(F0.L / 2 - mq + 0.1, 4.38, min(3.0, D * 0.25) - 0.1), F0.p(F0.L / 2 + mq - 0.1, 4.38, min(3.0, D * 0.25) - 0.1), 0.06, neon)
        M.pts.prise('enseigne_h', F0.p(F0.L / 2, 5.0, min(3.0, D * 0.25)), F0.n, l=2 * mq - 1.0, h=1.0)
    for F in facades(W, D): M.pts.ancre(F.p(F.L / 2, HR - 0.5, 0), F.n)
    mods.append(M)
    # ---- étages : mur-rideau (allège opaque, vision, meneaux saillants), variantes à ailettes et persiennes
    for var in ('a', 'b', 'c'):
        M = Module('etage', H, var); r = random.Random(seed * 3 + ord(var)); m = M.m
        for F in facades(W, D):
            n = max(1, int(round(F.L / 4))); b = F.L / n; np_ = 3 if var != 'c' else 2; pw = b / np_
            for i in range(n):
                u0 = i * b
                m.quad(F.p(u0, 0, 0), F.p(u0 + b, 0, 0), F.p(u0 + b, 0.9, 0), F.p(u0, 0.9, 0), 'ville_vitre')
                for j in range(np_):
                    a0 = u0 + j * pw
                    if loin and j: continue
                    if var == 'b' and r.random() < 0.12 and not loin:
                        bande(m, [F.p(a0, 0.9, -0.08), F.p(a0 + pw, 0.9, -0.08), F.p(a0 + pw, H, -0.08), F.p(a0, H, -0.08)], 0, longueur=pw)
                        continue
                    vitre(m, F, a0, a0 + (b if loin else pw), 0.9, H, -0.05, 'ville_fenetre_bureau', M.fen)
                    if not loin: boite_facade(m, F, a0 - 0.04, a0 + 0.04, 0, H, -0.05, 0.14 if j else 0.2, 'ville_metal_sombre', skip=('bas', 'haut'))
                if var == 'c' and not loin:   # ailettes verticales profondes
                    boite_facade(m, F, u0 - 0.15, u0 + 0.15, 0, H, 0, 0.9, 'ville_metal_sombre', skip=('bas', 'haut'))
            if not loin:
                boite_facade(m, F, 0, F.L, 0.86, 0.94, -0.05, 0.12, 'ville_metal_sombre', skip=())
                if var == 'a': M.pts.prise('enseigne_v', F.p(0.8, 0.5, 0.25), F.n, h=H * 3)
        for F in facades(W, D):
            boite_facade(m, F, -0.35, 0.35, 0, H, -0.35, 0.35, 'ville_metal_sombre', skip=('bas', 'haut'))
            M.pts.ancre(F.p(F.L / 2, 0, 0.2), F.n)
        mods.append(M)
    # ---- étage technique : persiennes en retrait, ligne de néon (repère la nuit)
    M = Module('trans', H); m = M.m
    for F in facades(W, D):
        boite_facade(m, F, 0, F.L, 0, 0.9, -0.3, 0.1, 'ville_metal_sombre', skip=())
        bande(m, [F.p(0, 0.9, -0.4), F.p(F.L, 0.9, -0.4), F.p(F.L, H, -0.4), F.p(0, H, -0.4)], 0)
        ligne(m, F.p(0, H - 0.08, 0.15), F.p(F.L, H - 0.08, 0.15), 0.08 if not loin else 0.14, neon)
        if not loin:
            M.pts.prise('enseigne_g', F.p(F.L / 2, 0.95, 0.15), F.n, l=F.L * 0.75, h=H - 0.3)
        M.pts.ancre(F.p(F.L / 2, 0.9, 0.1), F.n)
        boite_facade(m, F, -0.35, 0.35, 0, H, -0.35, 0.35, 'ville_metal_sombre', skip=('bas',))
    m.quad(V3((-W / 2 + 0.4, -D / 2 + 0.4, H)), V3((W / 2 - 0.4, -D / 2 + 0.4, H)), V3((W / 2 - 0.4, D / 2 - 0.4, H)), V3((-W / 2 + 0.4, D / 2 - 0.4, H)), 'ville_bitume')
    mods.append(M)
    # ---- couronne : écran de verre ajouré, mât, équipements, emplacements d'enseignes géantes
    M = Module('toit', 0.0); r = random.Random(seed + 5); m = M.m
    m.quad(V3((-W / 2, -D / 2, 0)), V3((W / 2, -D / 2, 0)), V3((W / 2, D / 2, 0)), V3((-W / 2, D / 2, 0)), 'ville_bitume')
    hc = 4.5
    for F in facades(W, D):
        n = max(1, int(round(F.L / 2)))
        for i in range(n):
            a0 = i * F.L / n
            m.quad(F.p(a0 + 0.1, 0, 0), F.p(a0 + F.L / n - 0.1, 0, 0), F.p(a0 + F.L / n - 0.1, hc, 0), F.p(a0 + 0.1, hc, 0), 'ville_vitre')
            m.quad(F.p(a0 + F.L / n - 0.1, 0, -0.02), F.p(a0 + 0.1, 0, -0.02), F.p(a0 + 0.1, hc, -0.02), F.p(a0 + F.L / n - 0.1, hc, -0.02), 'ville_vitre')
            if not loin: boite_facade(m, F, a0 - 0.1, a0 + 0.1, 0, hc + 0.3, -0.2, 0.2, 'ville_metal_sombre', skip=('bas',))
        ligne(m, F.p(0, hc + 0.3, 0.1), F.p(F.L, hc + 0.3, 0.1), 0.07 if not loin else 0.14, neon)
        if not loin:
            M.pts.prise('enseigne_g', F.p(F.L / 2, 0.3, 0.25), F.n, l=F.L * 0.8, h=hc - 0.6)
    ew, ed = max(2.5, min(8, W - 8)), max(2.0, min(6, D - 6))
    edicule(M, 0, 0, ew, ed, 0, 3.5, mat='ville_metal_sombre', porte=False)
    if not loin:
        m.cyl((0, 0, 3.5), 0.45, 14 + seed % 9, 'ville_metal_sombre', n=6, r2=0.2)
        for k in range(3): ligne(m, (0, 0.3, 6 + k * 4), (0, 0.3, 6.6 + k * 4), 0.12, 'ville_neon_rouge')
        prises_toit(M, W, D, 0, r, 3 if W * D >= 300 else 1, marge=2.0, exclus=[(0, 0, max(ew, ed) / 2 + 0.5)])
    M.haut = hc + 0.4
    mods.append(M)
    if repere(W, D): mods.append(couronne_corpo(W, D, loin, seed, neon))   # vague 3 : toit des tours repères
    return mods

# ---------------------------------------------------------------- tour à capsules
@style(id='capsules', nom='Tour à capsules', quartier='ville', etage=3.0, rdc=5.0,
       emprises=[(12, 12), (16, 16), (20, 16), (8, 8), (12, 8), (16, 8), (20, 8), (16, 12), (20, 12), (24, 16), (32, 8)],
       etages=(1, 28), trans_tous=7, fenetres='ville_fenetre_logement',
       teintes=['#e4e0d6', '#d6dcd8', '#e8d8c0', '#c8d0d8', '#d8c8c8', '#c0c8b0'], enseignes=1.0)
def capsules(W, D, loin, seed):
    H, HR = 3.0, 5.0
    P = min(3.6, (min(W, D) - 2.4) / 2)   # profondeur de la couronne de capsules autour du noyau (noyau d'escalier ≥ 2,4 m)
    Wc, Dc = W - 2 * P, D - 2 * P
    mods = []
    M = Module('rdc', HR); r = random.Random(seed); m = M.m
    rdc_boutiques(M, W, D, HR, r, loin, murs=['ville_beton_sale', 'ville_carrelage', 'ville_beton_strie'], baie=4.0)
    mods.append(M)
    for var in ('a', 'b', 'c'):
        M = Module('etage', H, var); r = random.Random(seed * 5 + ord(var)); m = M.m
        for F in facades(Wc, Dc):   # noyau, porte de service
            ops = [] if loin else [(F.L / 2 - 0.45, F.L / 2 + 0.45, 0.2, 2.3, 0.1)]
            mur_perce(m, F, 0, F.L, 0, H, ops, 'ville_beton_sale', pas=4, pasz=4)
            if ops: m.quad(F.p(ops[0][0], 0.2, -0.1), F.p(ops[0][1], 0.2, -0.1), F.p(ops[0][1], 2.3, -0.1), F.p(ops[0][0], 2.3, -0.1), 'ville_metal_peint')
        dalle(m, Wc, Dc, 0, 0.25, 'ville_beton_sale', debord=0.6)
        # capsules : côtés ±Y sur toute la largeur, côtés ±X sur la longueur du noyau
        for si, F in enumerate(facades(Wc, Dc)):
            span = W if si in (0, 2) else Dc
            n = max(1, int(span // 2.5)); u_start = (F.L - n * 2.5) / 2 + 1.25
            for k in range(n):
                if r.random() < 0.1: continue
                uc = u_start + k * 2.5
                pd = r.uniform(min(2.7, P - 0.35), P - 0.1) if not loin else P - 0.3
                z0 = 0.25 + (0 if loin else r.uniform(0, 0.12)); hz = 2.55
                mat = r.choice(['ville_plastique', 'ville_plastique', 'ville_metal_peint', 'ville_tole_nervuree'])
                a, b = uc - 1.15, uc + 1.15
                boite_facade(m, F, a, b, z0, z0 + hz, 0, pd - 0.02, mat, skip=('bas',))
                if loin:
                    vitre(m, F, uc - 0.5, uc + 0.5, z0 + 0.8, z0 + 1.8, pd, 'ville_fenetre_logement', M.fen)
                    continue
                hublot(M, F, uc, z0 + hz / 2, 2.3, pd, mat, 'ville_fenetre_logement', r_in=0.62)
                bande(m, [F.p(a, z0 + 0.02, pd + 0.003), F.p(b, z0 + 0.02, pd + 0.003), F.p(b, z0 + 0.13, pd + 0.003), F.p(a, z0 + 0.13, pd + 0.003)], 2, v0=0.2, v1=0.75)
                if r.random() < 0.4: M.pts.prise('clim', F.p(uc + 0.75, z0 + 0.35, pd), F.n)
                elif r.random() < 0.25: M.pts.prise('cage', F.p(uc, z0 + 0.4, pd), F.n, l=2.2)
            if not loin: M.pts.prise('tuyau', F.p(0.3, 0, 0.0), F.n)
        for F in facades(W, D): M.pts.ancre(F.p(F.L / 2, 0.25, 0), F.n)
        mods.append(M)
    # ---- étage de service : coursive en caillebotis autour du noyau, persiennes, gros tuyaux
    M = Module('trans', H); r = random.Random(seed + 3); m = M.m
    for F in facades(Wc, Dc):
        bande(m, [F.p(0, 0.25, 0), F.p(F.L, 0.25, 0), F.p(F.L, H, 0), F.p(0, H, 0)], 0)
    w, d = W / 2 - 0.3, D / 2 - 0.3
    m.quad(V3((-w, -d, 0.2)), V3((w, -d, 0.2)), V3((w, d, 0.2)), V3((-w, d, 0.2)), 'ville_caillebotis', [(-w, -d), (w, -d), (w, d), (-w, d)])
    m.quad(V3((-w, d, 0.19)), V3((w, d, 0.19)), V3((w, -d, 0.19)), V3((-w, -d, 0.19)), 'ville_caillebotis', [(-w, d), (w, d), (w, -d), (-w, -d)])
    for F in facades(W - 0.6, D - 0.6):
        m.quad(F.p(0, 0.2, 0), F.p(F.L, 0.2, 0), F.p(F.L, 1.3, 0), F.p(0, 1.3, 0), 'ville_garde_corps', [(0, 0), (F.L, 0), (F.L, 1), (0, 1)])
        M.pts.ancre(F.p(F.L / 2, 0.2, 0.3), F.n)
    if not loin:
        for F in facades(Wc, Dc):   # consoles sous la coursive, gros tuyau
            for k in range(int(F.L // 3) + 1):
                u = min(F.L, k * 3.0); boite_facade(m, F, u - 0.12, u + 0.12, -0.3, 0.18, 0, P - 0.3, 'ville_metal_sombre', skip=())
            m.tube([F.p(0, 2.2, 0.35), F.p(F.L, 2.2, 0.35)], 0.18, 'ville_metal_rouille', n=6)
    mods.append(M)
    M = Module('toit', 0.0); r = random.Random(seed + 9); m = M.m
    toit_plat(M, Wc, Dc, 0, loin=loin)
    edicule(M, 0, 0, min(3.5, Wc - 1), min(3, Dc - 1), 0, 2.6, mat='ville_beton_sale')
    if not loin: prises_toit(M, Wc, Dc, 0, r, 1, marge=0.8, exclus=[(0, 0, 1.5)])
    M.haut = 2.8
    mods.append(M)
    return mods

# ---------------------------------------------------------------- immeuble ancien rapiécé
@style(id='ancien', nom='Immeuble ancien rapiécé', quartier='tous', etage=3.5, rdc=4.5,
       emprises=[(12, 12), (16, 12), (20, 12), (8, 8), (12, 8), (16, 8), (20, 8), (24, 8), (16, 16), (20, 16),
                (28, 8), (28, 12), (28, 20), (32, 8), (32, 12), (40, 8), (40, 20), (32, 32), (40, 32)],   # vague 3
       etages=(2, 20), fenetres='ville_fenetre_logement',
       teintes=['#d8c8a8', '#c8a888', '#b8b8a8', '#d0b0a0', '#a8b8a8', '#e0d0b8', '#c0a0a8'], enseignes=1.2, couronne=0.55)
def ancien(W, D, loin, seed):
    H, HR = 3.5, 4.5; mods = []
    M = Module('rdc', HR); r = random.Random(seed); m = M.m
    rdc_boutiques(M, W, D, HR, r, loin, murs=['ville_brique', 'ville_enduit_ecaille', 'ville_carrelage'], baie=4.0, dalle_mat='ville_beton_clair', debord=0.25, z1=HR - 0.35)
    mods.append(M)
    for var in ('a', 'b', 'c'):
        M = Module('etage', H, var); r = random.Random(seed * 11 + ord(var)); m = M.m
        mur = {'a': 'ville_enduit_ecaille', 'b': 'ville_brique', 'c': 'ville_enduit'}[var]
        for fi, F in enumerate(facades(W, D)):
            n = max(1, int(round(F.L / 3.0))); b = F.L / n
            ops = []; kinds = []
            for i in range(n):
                uc = (i + 0.5) * b
                ops.append((uc - 0.55, uc + 0.55, 0.85, 2.85, 0.28))
                kinds.append('fen' if loin else r.choices(['fen', 'volets', 'mure', 'tole'], [5, 4, 1, 1])[0])
            mur_perce(m, F, 0, F.L, 0, H, ops, mur, pas=2.0 if not loin else 6, pasz=H)
            if loin:
                for o in ops: vitre(m, F, o[0], o[1], o[2], o[3], -0.1, 'ville_fenetre_logement', M.fen)
                continue
            boite_facade(m, F, -0.05, F.L + 0.05, 0, 0.22, 0, 0.08, 'ville_beton_clair', skip=())     # bandeau d'étage
            for o, kd in zip(ops, kinds):
                if kd == 'mure':
                    m.quad(F.p(o[0], o[2], -0.18), F.p(o[1], o[2], -0.18), F.p(o[1], o[3], -0.18), F.p(o[0], o[3], -0.18), 'ville_brique')
                elif kd == 'tole':
                    vitre(m, F, o[0], o[1], o[2], o[3], -0.25, 'ville_fenetre_logement', M.fen)
                    m.quad(F.p(o[0] - 0.12, o[2] - 0.1, 0.03), F.p(o[1] + 0.12, o[2] - 0.1, 0.03), F.p(o[1] + 0.12, o[3] + 0.05, 0.03), F.p(o[0] - 0.12, o[3] + 0.05, 0.03), 'ville_tole_rouillee')
                else:
                    vitre(m, F, o[0], o[1], o[2], o[3], -0.25, 'ville_fenetre_logement', M.fen)
                    appui(m, F, o[0], o[1], o[2], 0, 'ville_beton_clair', saillie=0.1)
                    boite_facade(m, F, o[0] - 0.12, o[1] + 0.12, o[3], o[3] + 0.28, 0, 0.06, 'ville_beton_clair', skip=('bas',))
                    if kd == 'volets':
                        for (a0, a1) in ((o[0] - 0.6, o[0] - 0.04), (o[1] + 0.04, o[1] + 0.6)):
                            if r.random() < 0.18: continue
                            m.quad(F.p(a0, o[2], 0.04), F.p(a1, o[2], 0.04), F.p(a1, o[3], 0.04), F.p(a0, o[3], 0.04), 'ville_bois')
                    if r.random() < 0.35: M.pts.prise('clim', F.p(o[1] + 0.5 if o[1] + 0.9 < F.L else o[0] - 0.5, o[2] - 0.2, 0.0), F.n)
                    elif r.random() < 0.3: M.pts.prise('cage', F.p((o[0] + o[1]) / 2, o[2] - 0.15, 0.0), F.n, l=1.9)
                    elif r.random() < 0.3: M.pts.prise('linge', F.p((o[0] + o[1]) / 2, o[3] - 0.2, 0.35), F.n, l=1.6)
            for _ in range(r.randint(0, 2)):   # rapiéçages de tôle
                pw, ph = r.uniform(0.8, 2.2), r.uniform(0.6, 1.6); pu = r.uniform(0, F.L - pw); pz = r.uniform(0.3, H - ph - 0.2)
                if any(pu < o[1] + 0.1 and pu + pw > o[0] - 0.1 and pz < o[3] and pz + ph > o[2] for o in ops): continue
                m.quad(F.p(pu, pz, 0.025), F.p(pu + pw, pz, 0.025), F.p(pu + pw, pz + ph, 0.025), F.p(pu, pz + ph, 0.025), r.choice(['ville_tole_rouillee', 'ville_metal_peint', 'ville_tole_ondulee']))
            if fi == 0 and var in ('b', 'c'):   # escalier de secours : palier en caillebotis, garde-corps, volée
                u0, u1 = F.L * 0.15, F.L * 0.15 + 4.2
                m.quad(F.p(u0, 0.2, 0), F.p(u1, 0.2, 0), F.p(u1, 0.2, 1.3), F.p(u0, 0.2, 1.3), 'ville_caillebotis', [(u0, 0), (u1, 0), (u1, 1.3), (u0, 1.3)])
                m.quad(F.p(u0, 0.19, 1.3), F.p(u1, 0.19, 1.3), F.p(u1, 0.19, 0), F.p(u0, 0.19, 0), 'ville_caillebotis', [(u0, 1.3), (u1, 1.3), (u1, 0), (u0, 0)])
                m.quad(F.p(u0, 0.2, 1.3), F.p(u1, 0.2, 1.3), F.p(u1, 1.25, 1.3), F.p(u0, 1.25, 1.3), 'ville_garde_corps', [(0, 0), (u1 - u0, 0), (u1 - u0, 1), (0, 1)])
                for uu in (u0, u1): m.quad(F.p(uu, 0.2, 0), F.p(uu, 0.2, 1.3), F.p(uu, 1.25, 1.3), F.p(uu, 1.25, 0), 'ville_garde_corps', [(0, 0), (1.3, 0), (1.3, 1), (0, 1)])
                s0, s1 = u0 + 0.3, u1 - 0.6
                m.quad(F.p(s0, 0.2, 0.75), F.p(s1, H + 0.2, 0.75), F.p(s1, H + 0.2, 1.25), F.p(s0, 0.2, 1.25), 'ville_caillebotis', [(0, 0), (4.5, 0), (4.5, 0.5), (0, 0.5)])
                m.quad(F.p(s0, 0.2, 1.25), F.p(s1, H + 0.2, 1.25), F.p(s1, H + 0.2, 0.75), F.p(s0, 0.2, 0.75), 'ville_caillebotis', [(0, 0.5), (4.5, 0.5), (4.5, 0), (0, 0)])
                for uu in (u0 + 0.05, u1 - 0.05):
                    m.box(*_fbox(F, uu - 0.04, uu + 0.04, 0.0, 0.2, 1.22, 1.3), 'ville_metal_sombre')
                    ligne(m, F.p(uu, 0.2, 1.28), F.p(uu, 0.2, 0.02), 0.05, 'ville_metal_sombre')
        for F in facades(W, D): M.pts.ancre(F.p(F.L / 2, 0.0, 0.1), F.n)
        mods.append(M)
    # ---- surélévation : étage ajouté en tôle, en retrait derrière une terrasse
    M = Module('trans', 3.0); r = random.Random(seed + 77); m = M.m
    toit_plat(M, W, D, 0, parapet=0.9, mat_par='ville_beton_clair', loin=loin)
    for F in facades(W, D):
        boite_facade(m, F, -0.15, F.L + 0.15, 0.6, 0.9, 0, 0.2, 'ville_beton_clair', skip=())
    Wi, Di = W - 3.0, D - 3.0
    for F in facades(Wi, Di):
        mat = r.choice(['ville_tole_ondulee', 'ville_tole_rouillee', 'ville_tole_nervuree'])
        n = max(1, int(F.L // 3.5))
        ops = [((k + 0.5) * F.L / n - 0.5, (k + 0.5) * F.L / n + 0.5, 1.0, 2.1, 0.06) for k in range(n)]
        mur_perce(m, F, 0, F.L, 0, 2.8, ops, mat, pas=4, pasz=4)
        for o in ops: vitre(m, F, o[0], o[1], o[2], o[3], -0.06, 'ville_fenetre_logement', M.fen)
        M.pts.ancre(F.p(F.L / 2, 0, 1.5), F.n)
        if not loin: M.pts.prise('clim', F.p(ops[0][1] + 0.5, 0.4, 0), F.n)
    m.quad(V3((-Wi / 2 - 0.4, -Di / 2 - 0.4, 3.0)), V3((Wi / 2 + 0.4, -Di / 2 - 0.4, 3.0)), V3((Wi / 2 + 0.4, Di / 2 + 0.4, 2.8)), V3((-Wi / 2 - 0.4, Di / 2 + 0.4, 2.8)), 'ville_tole_ondulee')
    m.quad(V3((-Wi / 2 - 0.4, Di / 2 + 0.4, 2.8)), V3((Wi / 2 + 0.4, Di / 2 + 0.4, 2.8)), V3((Wi / 2 + 0.4, -Di / 2 - 0.4, 3.0)), V3((-Wi / 2 - 0.4, -Di / 2 - 0.4, 3.0)), 'ville_tole_rouillee')
    mods.append(M)
    M = Module('toit', 1.0); r = random.Random(seed + 13); m = M.m
    toit_plat(M, W, D, 0, parapet=0.9, mat_par='ville_beton_clair', loin=loin)
    for F in facades(W, D):
        boite_facade(m, F, -0.25, F.L + 0.25, 0.55, 0.9, 0, 0.3, 'ville_beton_clair', skip=())   # corniche
    ex = []
    if not loin:
        cx, cy = r.uniform(-W / 2 + 2.5, W / 2 - 2.5), r.uniform(-D / 2 + 2.2, D / 2 - 2.2)
        cabane(M, cx, cy, r.uniform(2.4, 3.6), r.uniform(2.0, 2.8), 0, 2.2, r); ex.append((cx, cy, 2.2))
        for _ in range(2):
            x, y = r.uniform(-W / 2 + 1, W / 2 - 1), r.uniform(-D / 2 + 1, D / 2 - 1)
            if any((x - a) ** 2 + (y - b) ** 2 < (c + 1) ** 2 for a, b, c in ex): continue
            m.box(x - 0.35, y - 0.25, 0, x + 0.35, y + 0.25, 1.6, 'ville_brique', skip=('bas',)); ex.append((x, y, 0.6))
        prises_toit(M, W, D, 0, r, 2 + W // 8, marge=1.5, exclus=ex)
    M.haut = 3.0
    mods.append(M)
    return mods

# ---------------------------------------------------------------- habitat empilé en conteneurs
COULEURS_CONT = ['rouge', 'bleu', 'vert', 'jaune', 'blanc', 'orange', 'gris', 'rouille']
def conteneur(M, x0, y0, z0, L, r, loin, cote_ouvert=-1):
    """Conteneur de L m (6 ou 12) le long de X, 2,44 m de large (Y), 2,6 m de haut, posé sur cales ; fenêtres
    découpées côté −Y (cote_ouvert = −1) ou +Y."""
    m = M.m; w, h = 2.44, 2.6
    c = r.choice(COULEURS_CONT); mat = 'ville_tole_rouillee' if c == 'rouille' else 'ville_conteneur_' + c
    x1, y1 = x0 + L, y0 + w
    Fo = Facade((x0, y0, z0), (1, 0, 0), (0, -1, 0), L) if cote_ouvert < 0 else Facade((x1, y1, z0), (-1, 0, 0), (0, 1, 0), L)
    if loin:
        m.box(x0, y0, z0, x1, y1, z0 + h, mat, skip=('bas',))
        for k in range(int(L // 3)): vitre(m, Fo, k * 3 + 0.8, k * 3 + 2.0, 0.9, 1.9, 0.02, 'ville_fenetre_logement', M.fen)
        return
    ops = []
    for k in range(int(L // 3)):
        if r.random() < 0.6:
            u = k * 3 + r.uniform(0.4, 1.2); ops.append((u, u + r.uniform(0.9, 1.4), 0.85, 1.95, 0.05))
    mur_perce(m, Fo, 0, L, 0, h, ops, mat, pas=6, pasz=6)
    for o in ops:
        vitre(m, Fo, o[0], o[1], o[2], o[3], -0.05, 'ville_fenetre_logement', M.fen)
        if r.random() < 0.4: M.pts.prise('clim', Fo.p(o[1] + 0.45, 1.0, 0.0), Fo.n)
        elif r.random() < 0.25: M.pts.prise('linge', Fo.p((o[0] + o[1]) / 2, 2.2, 0.3), Fo.n, l=1.2)
    skip = ('bas', '-y') if cote_ouvert < 0 else ('bas', '+y')
    m.box(x0, y0, z0, x1, y1, z0 + h, mat, skip=skip)
    bande(m, [V3((x1 + 0.005, y0, z0)), V3((x1 + 0.005, y1, z0)), V3((x1 + 0.005, y1, z0 + h)), V3((x1 + 0.005, y0, z0 + h))], 6, longueur=w)
    for (x, y) in ((x0, y0), (x1, y0), (x0, y1), (x1, y1)):
        m.box(x - 0.08, y - 0.08, z0 - 0.3, x + 0.08, y + 0.08, z0 + h + 0.02, 'ville_metal_sombre', skip=('bas',))

@style(id='conteneurs', nom='Habitat empilé en conteneurs', quartier='bas', etage=2.9, rdc=4.0,
       emprises=[(12, 8), (16, 12), (20, 12), (8, 8), (16, 8), (20, 8), (12, 12), (16, 16), (20, 16), (32, 8)],
       etages=(1, 24), fenetres='ville_fenetre_logement',
       teintes=['#ffffff', '#f0e8e0', '#e0e8f0'], enseignes=0.9)
def conteneurs(W, D, loin, seed):
    H, HR = 2.9, 4.0; mods = []
    M = Module('rdc', HR); r = random.Random(seed); m = M.m
    rdc_boutiques(M, W, D, HR, r, loin, murs=['ville_beton_sale', 'ville_tole_ondulee', 'ville_metal_peint'], baie=4.0, dalle_mat='ville_beton_sale', debord=0.2, z1=HR - 0.3)
    mods.append(M)
    gal = 1.4    # coursive côté +Y
    nrows = max(1, int((D - gal) // 2.44))
    for var in ('a', 'b', 'c'):
        M = Module('etage', H, var); r = random.Random(seed * 13 + ord(var)); m = M.m
        y = -D / 2
        for row in range(nrows):
            x = -W / 2 + (0 if loin else r.uniform(-0.8, 0.6))
            while x < W / 2 - 3:
                L = 12.0 if (W / 2 - x >= 12 and r.random() < 0.6) else 6.0
                if x + L > W / 2 + 1.0: break
                if r.random() < 0.12 and not loin:   # emplacement vide : terrasse de caillebotis
                    m.quad(V3((x, y, 0.3)), V3((x + L, y, 0.3)), V3((x + L, y + 2.44, 0.3)), V3((x, y + 2.44, 0.3)), 'ville_caillebotis', [(x, y), (x + L, y), (x + L, y + 2.44), (x, y + 2.44)])
                else:
                    conteneur(M, x, y, 0.3, L, r, loin, cote_ouvert=-1 if row == 0 else 1)
                x += L + (0 if loin else r.choice([0, 0, 0.2, 0.5]))
            y += 2.44
        # coursive : caillebotis, garde-corps, volée vers l'étage du dessus
        yg = D / 2 - gal
        y0 = -D / 2 + nrows * 2.44
        if y0 < yg - 0.05: m.quad(V3((-W / 2, y0, 0.3)), V3((W / 2, y0, 0.3)), V3((W / 2, yg, 0.3)), V3((-W / 2, yg, 0.3)), 'ville_bitume')
        m.quad(V3((-W / 2, yg, 0.3)), V3((W / 2, yg, 0.3)), V3((W / 2, D / 2, 0.3)), V3((-W / 2, D / 2, 0.3)), 'ville_caillebotis', [(-W / 2, yg), (W / 2, yg), (W / 2, D / 2), (-W / 2, D / 2)])
        m.quad(V3((-W / 2, D / 2, 0.29)), V3((W / 2, D / 2, 0.29)), V3((W / 2, yg, 0.29)), V3((-W / 2, yg, 0.29)), 'ville_caillebotis', [(-W / 2, D / 2), (W / 2, D / 2), (W / 2, yg), (-W / 2, yg)])
        Fg = facades(W, D)[2]
        if not loin:
            m.quad(Fg.p(0, 0.3, 0), Fg.p(Fg.L, 0.3, 0), Fg.p(Fg.L, 1.35, 0), Fg.p(0, 1.35, 0), 'ville_garde_corps', [(0, 0), (Fg.L, 0), (Fg.L, 1), (0, 1)])
            sx = W / 2 - 1.0 if var != 'b' else -W / 2 + 4.5
            m.quad(V3((sx - 3.4, D / 2 - 1.1, 0.3)), V3((sx, D / 2 - 1.1, 0.3 + H)), V3((sx, D / 2 - 0.15, 0.3 + H)), V3((sx - 3.4, D / 2 - 0.15, 0.3)), 'ville_caillebotis', [(0, 0), (4.5, 0), (4.5, 1), (0, 1)])
            m.quad(V3((sx - 3.4, D / 2 - 0.15, 0.3)), V3((sx, D / 2 - 0.15, 0.3 + H)), V3((sx, D / 2 - 1.1, 0.3 + H)), V3((sx - 3.4, D / 2 - 1.1, 0.3)), 'ville_caillebotis', [(0, 1), (4.5, 1), (4.5, 0), (0, 0)])
            nk = max(1, int(W // 4))
            for k in range(nk + 1):
                x = -W / 2 + k * W / nk
                m.box(x - 0.07, D / 2 - 0.14, 0.0, x + 0.07, D / 2, 0.3, 'ville_metal_sombre')
            M.pts.prise('tuyau', V3((-W / 2 + 0.2, -D / 2, 0)), (0, -1, 0))
        for F in facades(W, D): M.pts.ancre(F.p(F.L / 2, 0.3, 0), F.n)
        mods.append(M)
    M = Module('toit', 0.0); r = random.Random(seed + 21); m = M.m
    if not loin:
        for _ in range(r.randint(1, 2)):   # abris de bâche sur poteaux
            cx, cy = r.uniform(-W / 2 + 2.5, W / 2 - 2.5), r.uniform(-D / 2 + 2, D / 2 - 2)
            sx, sy = r.uniform(3, 5), r.uniform(2.4, 3.2)
            for (x, y) in ((cx - sx / 2, cy - sy / 2), (cx + sx / 2, cy - sy / 2), (cx - sx / 2, cy + sy / 2), (cx + sx / 2, cy + sy / 2)):
                m.box(x - 0.04, y - 0.04, 0, x + 0.04, y + 0.04, 2.3 if y < cy else 2.0, 'ville_metal_rouille', skip=('bas',))
            pts = [V3((cx - sx / 2 - 0.3, cy - sy / 2 - 0.3, 2.35)), V3((cx + sx / 2 + 0.3, cy - sy / 2 - 0.3, 2.35)), V3((cx + sx / 2 + 0.3, cy + sy / 2 + 0.3, 1.95)), V3((cx - sx / 2 - 0.3, cy + sy / 2 + 0.3, 1.95))]
            m.quad(*pts, 'ville_bache'); m.quad(*reversed(pts), 'ville_bache')
        prises_toit(M, W, D, 0, r, 2, marge=1.5)
    else:
        m.quad(V3((-0.1, -0.1, 0)), V3((0.1, -0.1, 0)), V3((0.1, 0.1, 0)), V3((-0.1, 0.1, 0)), 'ville_bitume')
    M.haut = 2.4
    mods.append(M)
    return mods

# ---------------------------------------------------------------- halle de marché couverte
@style(id='marche', nom='Halle de marché couverte', quartier='bas', etage=4.5, rdc=5.5,
       emprises=[(24, 16), (32, 20), (40, 24), (8, 8), (12, 8), (16, 8), (20, 8), (24, 8), (12, 12), (16, 12), (20, 12), (20, 16),
                (24, 24), (28, 8), (32, 8), (40, 12), (40, 20)],   # vague 3
       etages=(0, 5), fenetres='ville_fenetre_divers',
       teintes=['#e0dcd0', '#c8d0c8', '#d8c8b0', '#c0ccd8'], enseignes=1.5)
def marche(W, D, loin, seed):
    H, HR = 4.5, 5.5; mods = []
    M = Module('rdc', HR); r = random.Random(seed); m = M.m
    dalle(m, W, D, HR - 0.45, HR, 'ville_metal_peint', debord=0.4)
    etroit = min(W, D) < 12     # petite halle : étals sur les deux longs côtés, pignons fermés (les étals se croiseraient)
    for fi, F in enumerate(facades(W, D)):
        n = max(1, int(round(F.L / 4))); b = F.L / n
        for i in range(n + 1):
            boite_facade(m, F, i * b - 0.15, i * b + 0.15, 0, HR - 0.45, -0.3, 0.0, 'ville_metal_peint', skip=('bas', 'haut'))
        if etroit and fi % 2 == 1:
            pu = F.L / 2 - 0.6
            mur_perce(m, F, 0, F.L, 0, HR - 0.45, [] if loin else [(pu, pu + 1.2, 0, 2.3, 0.05)], 'ville_tole_nervuree', d=-0.3, pas=4, pasz=4)
            if not loin:
                grille_plane(m, F, pu, pu + 1.2, 0, 2.3, -0.33, 'ville_grillage')
                M.pts.prise('enseigne_v', F.p(0.4, HR + 0.2, 0.45), F.n, h=5)
                M.pts.prise('trottoir', F.p(F.L * 0.25, 0, 0.1), F.n, l=1.6)
            M.pts.ancre(F.p(F.L / 2, HR - 0.45, 0.4), F.n)
            continue
        if loin:
            m.quad(F.p(0, 0, -3), F.p(F.L, 0, -3), F.p(F.L, HR - 0.45, -3), F.p(0, HR - 0.45, -3), 'ville_fenetre_boutique', M.fen.uv())
            continue
        bande(m, [F.p(-0.4, HR - 0.45, 0.405), F.p(F.L + 0.4, HR - 0.45, 0.405), F.p(F.L + 0.4, HR, 0.405), F.p(-0.4, HR, 0.405)], 1)
        for i in range(n):   # étals : comptoir, fond, bâche inclinée, caisses
            u0, u1 = i * b + 0.25, (i + 1) * b - 0.25
            kind = r.choice(['etal', 'etal', 'etal', 'grille', 'vide'])
            if kind == 'vide': continue
            if kind == 'grille':
                mur_perce(m, F, u0, u1, 0, HR - 0.45, [(u0 + 0.2, u1 - 0.2, 0, 3.2, 0.05)], 'ville_tole_nervuree', d=-0.3, pas=4, pasz=4)
                grille_plane(m, F, u0 + 0.2, u1 - 0.2, 0, 3.2, -0.32, 'ville_grillage')
                vitre(m, F, u0 + 0.2, u1 - 0.2, 0, 3.2, -1.5, 'ville_fenetre_boutique', M.fen)
                continue
            boite_facade(m, F, u0, u1, 0, 0.95, -1.6, -0.6, r.choice(['ville_bois', 'ville_metal_peint', 'ville_tole_ondulee']), skip=('bas',))
            m.quad(F.p(u0, 0, -3.4), F.p(u1, 0, -3.4), F.p(u1, 3.2, -3.4), F.p(u0, 3.2, -3.4), 'ville_fenetre_boutique', M.fen.uv())
            for k in range(r.randint(2, 5)):   # caisses et cageots
                a = r.uniform(u0, u1 - 0.6); bw = r.uniform(0.4, 0.7)
                boite_facade(m, F, a, a + bw, 0.95, 0.95 + r.uniform(0.2, 0.45), -1.5, -1.5 + bw * 0.8, 'ville_bois', skip=('bas',))
            pa, pb = F.p(u0, 3.3, -0.4), F.p(u1, 3.3, -0.4)
            m.quad(pa, pb, F.p(u1, 2.6, 1.3), F.p(u0, 2.6, 1.3), 'ville_bache', [(0, 0), (u1 - u0, 0), (u1 - u0, 1.8), (0, 1.8)])
            m.quad(F.p(u0, 2.6, 1.3), F.p(u1, 2.6, 1.3), pb, pa, 'ville_bache', [(0, 1.8), (u1 - u0, 1.8), (u1 - u0, 0), (0, 0)])
            ligne(m, F.p(u0 + 0.3, 3.25, -1.0), F.p(u1 - 0.3, 3.25, -1.0), 0.05, r.choice(['ville_neon_blanc', 'ville_neon_blanc', 'ville_neon_ambre', 'ville_neon_vert']))
            M.pts.prise('enseigne_h', F.p((u0 + u1) / 2, 3.75, 0.0), F.n, l=u1 - u0 - 0.2, h=0.8)
        M.pts.prise('enseigne_v', F.p(0.4, HR + 0.2, 0.45), F.n, h=5)
        M.pts.ancre(F.p(F.L / 2, HR - 0.45, 0.4), F.n)
    m.quad(V3((-W / 2 + 0.3, -D / 2 + 0.3, 0.02)), V3((W / 2 - 0.3, -D / 2 + 0.3, 0.02)), V3((W / 2 - 0.3, D / 2 - 0.3, 0.02)), V3((-W / 2 + 0.3, D / 2 - 0.3, 0.02)), 'ville_beton_sale')
    mods.append(M)
    M = Module('etage', H, 'a'); r = random.Random(seed + 1); m = M.m
    for F in facades(W, D):
        n = max(1, int(round(F.L / 4))); b = F.L / n
        mur_perce(m, F, 0, F.L, 0, H, [(i * b + 0.3, (i + 1) * b - 0.3, 2.2, 3.8, 0.08) for i in range(n)], 'ville_tole_nervuree', pas=4, pasz=H)
        for i in range(n): vitre(m, F, i * b + 0.3, (i + 1) * b - 0.3, 2.2, 3.8, -0.08, 'ville_fenetre_divers', M.fen)
        if not loin:
            for i in range(n + 1): boite_facade(m, F, i * b - 0.12, i * b + 0.12, 0, H, 0, 0.15, 'ville_metal_peint', skip=('bas', 'haut'))
            M.pts.prise('enseigne_g', F.p(F.L / 2, 0.4, 0.15), F.n, l=F.L * 0.6, h=1.7)
        M.pts.ancre(F.p(F.L / 2, 0, 0.15), F.n)
    mods.append(M)
    # ---- grande toiture à deux pans, lanterneau vitré
    M = Module('toit', 0.0); r = random.Random(seed + 2); m = M.m
    w, d, hp, o = W / 2, D / 2, min(4.0, D * 0.2), 0.9
    hl = 1.4; lw = min(2.5, d * 0.3); zl = hp * (1 - lw / d)
    for sgn in (-1, 1):
        a = V3((-w - o, sgn * (d + o), -0.25)); b = V3((w + o, sgn * (d + o), -0.25)); c = V3((w + o, sgn * lw, zl)); e = V3((-w - o, sgn * lw, zl))
        if sgn < 0: m.quad(a, b, c, e, 'ville_tole_ondulee'); m.quad(e, c, b, a, 'ville_tole_rouillee')
        else: m.quad(b, a, e, c, 'ville_tole_ondulee'); m.quad(c, e, a, b, 'ville_tole_rouillee')
        Fl = Facade((-w, sgn * lw, zl), (1, 0, 0), (0, sgn, 0), 2 * w) if sgn < 0 else Facade((w, sgn * lw, zl), (-1, 0, 0), (0, sgn, 0), 2 * w)
        nn = max(1, int(2 * w // 2))
        for k in range(nn): vitre(m, Fl, k * 2 * w / nn + 0.05, (k + 1) * 2 * w / nn - 0.05, 0, hl, 0, 'ville_fenetre_divers', M.fen)
        if sgn < 0: m.quad(V3((-w - 0.3, -(lw + 0.4), zl + hl)), V3((w + 0.3, -(lw + 0.4), zl + hl)), V3((w + 0.3, 0, zl + hl + 0.6)), V3((-w - 0.3, 0, zl + hl + 0.6)), 'ville_tole_ondulee')
        else: m.quad(V3((w + 0.3, lw + 0.4, zl + hl)), V3((-w - 0.3, lw + 0.4, zl + hl)), V3((-w - 0.3, 0, zl + hl + 0.6)), V3((w + 0.3, 0, zl + hl + 0.6)), 'ville_tole_ondulee')
    for sx in (-1, 1):   # pignons
        x = sx * w
        for pts in ([V3((x, -d, -0.25)), V3((x, d, -0.25)), V3((x, lw, zl)), V3((x, -lw, zl))],
                    [V3((x, -lw, zl)), V3((x, lw, zl)), V3((x, lw, zl + hl)), V3((x, -lw, zl + hl))],
                    [V3((x, -lw - 0.4, zl + hl)), V3((x, lw + 0.4, zl + hl)), V3((x, 0, zl + hl + 0.6))]):
            m.face(pts if sx > 0 else list(reversed(pts)), 'ville_tole_nervuree')
    if not loin:
        for F in facades(W, D)[0:3:2]:
            M.pts.prise('enseigne_g', F.p(F.L / 2, 0.3, 0.6), F.n, l=F.L * 0.45, h=min(3.0, hp))
    M.haut = zl + hl + 0.6
    mods.append(M)
    return mods

# ---------------------------------------------------------------- atelier industriel
@style(id='atelier', nom='Atelier industriel', quartier='bas', etage=5.0, rdc=6.0,
       emprises=[(20, 16), (28, 20), (36, 24), (8, 8), (12, 8), (16, 8), (20, 8), (24, 8), (12, 12), (16, 12), (20, 12), (16, 16),
                (32, 8), (32, 12), (40, 12), (40, 16), (40, 20), (32, 32)],   # vague 3
       etages=(0, 10), fenetres='ville_fenetre_divers',
       teintes=['#d8d4cc', '#c8ccc0', '#c8b8a8', '#b8c4cc'], enseignes=0.7)
def atelier(W, D, loin, seed):
    H, HR = 5.0, 6.0; mods = []
    M = Module('rdc', HR); r = random.Random(seed); m = M.m
    for fi, F in enumerate(facades(W, D)):
        n = max(1, int(round(F.L / 4))); b = F.L / n
        portes = set(r.sample(range(n), min(n, 1 + (fi % 2 == 0) + (n > 6)))) if not loin else set()
        ops = []
        for i in range(n):
            if i in portes: ops.append((i * b + 0.2, (i + 1) * b - 0.2, 0, 4.4, 0.25))
            else: ops.append((i * b + 0.5, (i + 1) * b - 0.5, 3.6, 5.2, 0.15))
        mur_perce(m, F, 0, F.L, 1.3, HR, [(o[0], o[1], max(o[2], 1.3), o[3], o[4]) for o in ops], 'ville_tole_nervuree', pas=4, pasz=6)
        mur_perce(m, F, 0, F.L, 0, 1.3, [(o[0], o[1], 0, 1.3, o[4]) for o in ops if o[2] == 0], 'ville_brique', pas=4, pasz=2)
        for i, o in enumerate(ops):
            if i in portes:
                dz = r.uniform(0.6, 4.4)
                vitre(m, F, o[0], o[1], 0, 4.4, -0.6, 'ville_fenetre_divers', M.fen)
                m.quad(F.p(o[0], 4.4 - dz, -0.2), F.p(o[1], 4.4 - dz, -0.2), F.p(o[1], 4.4, -0.2), F.p(o[0], 4.4, -0.2), 'ville_rideau', [(0, 0), (o[1] - o[0], 0), (o[1] - o[0], dz), (0, dz)])
                bande(m, [F.p(o[0] - 0.2, 4.4, 0.02), F.p(o[1] + 0.2, 4.4, 0.02), F.p(o[1] + 0.2, 4.8, 0.02), F.p(o[0] - 0.2, 4.8, 0.02)], 2, longueur=o[1] - o[0] + 0.4)
                M.pts.prise('enseigne_h', F.p((o[0] + o[1]) / 2, 5.3, 0.05), F.n, l=o[1] - o[0], h=0.8)
            else:
                vitre(m, F, o[0], o[1], o[2], o[3], -0.15, 'ville_fenetre_divers', M.fen)
                if not loin and r.random() < 0.4: M.pts.prise('clim', F.p((o[0] + o[1]) / 2, 2.2, 0.0), F.n)
        if not loin:
            for i in range(n + 1): boite_facade(m, F, i * b - 0.25, i * b + 0.25, 0, HR, 0, 0.25, 'ville_brique', skip=('bas', 'haut'))
            boite_facade(m, F, -0.1, F.L + 0.1, 1.2, 1.35, 0, 0.12, 'ville_beton_clair', skip=())
            m.tube([F.p(0.3, 2.9, 0.45), F.p(F.L - 0.3, 2.9, 0.45)], 0.16, r.choice(['ville_metal_rouille', 'ville_metal_peint']), n=6)
            if fi % 2: m.tube([F.p(0.3, 3.25, 0.4), F.p(F.L - 0.3, 3.25, 0.4)], 0.1, 'ville_metal_peint', n=6)
            M.pts.prise('tuyau', F.p(1.0, 0, 0.25), F.n)
            M.pts.prise('trottoir', F.p(r.uniform(1.5, F.L - 1.5), 0, 0.35), F.n, l=1.6)
        M.pts.ancre(F.p(F.L / 2, HR - 0.5, 0.25), F.n)
    dalle(m, W, D, HR - 0.25, HR, 'ville_beton_sale', debord=0.1)
    m.quad(V3((-W / 2, -D / 2, 0.02)), V3((W / 2, -D / 2, 0.02)), V3((W / 2, D / 2, 0.02)), V3((-W / 2, D / 2, 0.02)), 'ville_beton_sale')
    mods.append(M)
    M = Module('etage', H, 'a'); r = random.Random(seed + 1); m = M.m
    for F in facades(W, D):
        n = max(1, int(round(F.L / 4))); b = F.L / n
        ops = [(i * b + 0.3, (i + 1) * b - 0.3, 1.6, 3.6, 0.1) for i in range(n)]
        mur_perce(m, F, 0, F.L, 0, H, ops, r.choice(['ville_tole_nervuree', 'ville_tole_ondulee']), pas=4, pasz=H)
        for o in ops: vitre(m, F, o[0], o[1], o[2], o[3], -0.1, 'ville_fenetre_divers', M.fen)
        if not loin:
            for i in range(n + 1): boite_facade(m, F, i * b - 0.15, i * b + 0.15, 0, H, 0, 0.2, 'ville_metal_peint', skip=('bas', 'haut'))
            M.pts.prise('enseigne_g', F.p(F.L / 2, 3.8, 0.2), F.n, l=F.L * 0.5, h=1.1)
        M.pts.ancre(F.p(F.L / 2, 0, 0.2), F.n)
    mods.append(M)
    # ---- toit en sheds (dents de scie vitrées), cheminées
    M = Module('toit', 0.0); r = random.Random(seed + 2); m = M.m
    n = max(2, int(W // 6)); sw = W / n; hs = 2.4
    for k in range(n):
        x0, x1 = -W / 2 + k * sw, -W / 2 + (k + 1) * sw
        m.quad(V3((x0, -D / 2, 0)), V3((x1, -D / 2, hs)), V3((x1, D / 2, hs)), V3((x0, D / 2, 0)), 'ville_tole_nervuree')
        F = Facade((x1, D / 2, 0), (0, -1, 0), (1, 0, 0), D)
        nn = max(1, int(D // 2.5))
        for j in range(nn): vitre(m, F, j * D / nn + 0.08, (j + 1) * D / nn - 0.08, 0.2, hs - 0.1, 0, 'ville_fenetre_divers', M.fen)
        m.quad(F.p(0, 0, 0), F.p(D, 0, 0), F.p(D, 0.2, 0), F.p(0, 0.2, 0), 'ville_metal_peint')
        for y in (-D / 2, D / 2):
            pts = [V3((x0, y, 0)), V3((x1, y, 0)), V3((x1, y, hs))]
            m.face(pts if y < 0 else list(reversed(pts)), 'ville_tole_nervuree')
    if not loin:
        for _ in range(r.randint(1, 3)):
            x, y = r.uniform(-W / 2 + 2, W / 2 - 2), r.uniform(-D / 2 + 2, D / 2 - 2); hc = r.uniform(9, 18); rc = r.uniform(0.5, 0.9)
            mat = r.choice(['ville_brique', 'ville_metal_rouille', 'ville_metal_peint'])
            m.cyl((x, y, 0), rc, hc, mat, n=10, caps=False, r2=rc * 0.85)
            m.cyl((x, y, hc - 0.6), rc * 0.95, 0.5, 'ville_metal_sombre', n=10, caps=False)
            m.cyl((x, y, hc * 0.35), rc * 1.05, 0.4, 'ville_bandes', n=10, caps=False)
        prises_toit(M, W, D, hs, r, 2, marge=2.0)
    M.haut = hs + 0.2
    mods.append(M)
    return mods

# ---------------------------------------------------------------- pagode-néon
NEONS_PAGODE = ['ville_neon_rose', 'ville_neon_cyan', 'ville_neon_ambre', 'ville_neon_violet', 'ville_neon_rouge']
def avant_toit(M, W, D, z, saillie, chute, neon, toitm, loin):
    """Jupe de toit inclinée autour d'un étage, coins relevés, néon le long de la rive."""
    m = M.m
    for F in facades(W, D):
        a, b = F.p(0, z, 0), F.p(F.L, z, 0)
        c2, e2 = F.p(F.L, z - chute, saillie), F.p(0, z - chute, saillie)
        c, e = c2 + F.t * saillie + UP * 0.35, e2 - F.t * saillie + UP * 0.35
        m.face([e2, c2, b, a], toitm); m.face([a, b, c2, e2], 'ville_bois_laque')
        m.face([e2, e, a], toitm); m.face([b, c, c2], toitm)
        m.face([a, e, e2], 'ville_bois_laque'); m.face([c2, c, b], 'ville_bois_laque')
        ligne(m, e2 + F.n * 0.03, c2 + F.n * 0.03, 0.07 if not loin else 0.12, neon)   # aussi au loin : la silhouette de nuit
        if not loin:
            m.tube([c2 + F.n * 0.03, c + F.n * 0.03], 0.04, neon, n=4); m.tube([e2 + F.n * 0.03, e + F.n * 0.03], 0.04, neon, n=4)

@style(id='pagode', nom='Pagode-néon', quartier='tous', etage=4.0, rdc=5.0,
       emprises=[(12, 12), (16, 16), (20, 20), (8, 8), (12, 8), (16, 8), (20, 8), (16, 12), (20, 12), (24, 24), (28, 28)],   # vague 3 : 24×24, 28×28
       etages=(2, 45), fenetres='ville_fenetre_divers', repere=48,
       teintes=['#e8d8c0', '#d8c8b0', '#e0ccc0', '#d0d8c8'], enseignes=1.6)
def pagode(W, D, loin, seed):
    H, HR = 4.0, 5.0; mods = []
    toitm = 'ville_toit_laque_vert' if seed % 2 else 'ville_toit_laque_rouge'
    M = Module('rdc', HR); r = random.Random(seed); m = M.m
    Wi, Di = W - 2.0, D - 2.0
    for F in facades(Wi, Di):
        n = max(1, int(round(F.L / 3))); b = F.L / n
        if loin:
            m.quad(F.p(0, 0, 0), F.p(F.L, 0, 0), F.p(F.L, HR, 0), F.p(0, HR, 0), 'ville_enduit')
            for i in range(n): vitre(m, F, i * b + 0.4, (i + 1) * b - 0.4, 0.3, 3.0, 0.02, 'ville_fenetre_boutique', M.fen)
            continue
        for i in range(n):
            boutique(M, F, i * b, (i + 1) * b, r, mur='ville_enduit', z1=HR, haut=3.0, kinds=['vitrine', 'vitrine', 'rideau', 'porte'], ens_d=1.0)
    for F in facades(W, D):   # colonnes laquées
        n = max(1, int(round(F.L / 4)))
        if not loin:
            for i in range(n + 1):
                u = min(max(i * F.L / n, 0.25), F.L - 0.25)
                boite_facade(m, F, u - 0.25, u + 0.25, 0, HR, -0.75, -0.25, 'ville_bois_laque', skip=('bas',))
        M.pts.prise('enseigne_v', F.p(0.6, HR, 0.0), F.n, h=7)
        M.pts.ancre(F.p(F.L / 2, HR - 0.3, 0.0), F.n)
    dalle(m, W, D, HR - 0.3, HR, 'ville_bois_laque', debord=-0.1)
    avant_toit(M, W, D, HR - 0.3, 1.4, 0.7, NEONS_PAGODE[seed % 5], toitm, loin)
    mods.append(M)
    for var in ('a', 'b'):
        M = Module('etage', H, var); r = random.Random(seed * 17 + ord(var)); m = M.m
        neon = NEONS_PAGODE[(seed + ord(var)) % 5]
        for F in facades(Wi, Di):
            n = max(1, int(round(F.L / 2.6))); b = F.L / n
            ops = [(i * b + 0.45, (i + 1) * b - 0.45, 1.0, 3.0, 0.2) for i in range(n)]
            mur_perce(m, F, 0, F.L, 0, H, ops, 'ville_enduit', pas=3 if not loin else 8, pasz=H)
            for o in ops:
                vitre(m, F, o[0], o[1], o[2], o[3], -0.2, 'ville_fenetre_divers' if var == 'a' else 'ville_fenetre_logement', M.fen)
                if not loin:
                    for k in range(1, 4):   # croisillons
                        uu = o[0] + (o[1] - o[0]) * k / 4
                        boite_facade(m, F, uu - 0.025, uu + 0.025, o[2], o[3], -0.2, -0.12, 'ville_bois_laque', skip=('bas', 'haut'))
            if not loin and var == 'b':   # balcon de bois tout autour
                m.quad(F.p(0, 0.15, 0), F.p(F.L, 0.15, 0), F.p(F.L, 0.15, 0.9), F.p(0, 0.15, 0.9), 'ville_bois')
                m.quad(F.p(0, 0.15, 0.9), F.p(F.L, 0.15, 0.9), F.p(F.L, 1.1, 0.9), F.p(0, 1.1, 0.9), 'ville_garde_corps', [(0, 0), (F.L, 0), (F.L, 1), (0, 1)])
            if not loin: M.pts.prise('enseigne_v', F.p(0.4, 0.6, 1.0), F.n, h=H * 2)
        for F in facades(W, D): M.pts.ancre(F.p(F.L / 2, 0, -0.9), F.n)
        for F in facades(Wi, Di):
            boite_facade(m, F, -0.2, 0.2, 0, H, -0.2, 0.2, 'ville_bois_laque', skip=('bas', 'haut'))
        dalle(m, Wi, Di, H - 0.3, H, 'ville_bois_laque', debord=0.2)
        avant_toit(M, Wi + 0.4, Di + 0.4, H - 0.3, 1.3, 0.7, neon, toitm, loin)
        mods.append(M)
    # ---- toit en pavillon, épi et anneaux de néon
    M = Module('toit', 0.0); r = random.Random(seed + 4); m = M.m
    w, d, hp = Wi / 2 + 0.8, Di / 2 + 0.8, min(Wi, Di) * 0.45
    apex = V3((0, 0, hp)); base = [V3((-w, -d, 0)), V3((w, -d, 0)), V3((w, d, 0)), V3((-w, d, 0))]
    for i in range(4): m.face([base[i], base[(i + 1) % 4], apex], toitm)
    m.face(list(reversed(base)), 'ville_bois_laque')
    if not loin:
        m.cyl((0, 0, hp - 0.3), 0.18, 5.5, 'ville_metal_peint', n=6, r2=0.05)
        for k in range(3): m.cyl((0, 0, hp + 0.8 + k * 1.2), 0.5 - k * 0.12, 0.12, NEONS_PAGODE[(seed + k) % 5], n=8)
    M.haut = hp + 6
    mods.append(M)
    if repere(W, D): mods.append(fleche_pagode(W, D, loin, seed, toitm))   # vague 3 : toit des tours repères
    return mods


# ==== Bas-Quartiers (photo de référence)
#  La rue d'Asie de l'Est, la nuit (docs/ville-verre.md § 1, photo de David) : immeubles de 3 à 8 étages (une variante
#  haute jusqu'à 16 pour le relief), façades en mosaïque de carrelage de 5 cm (ville_mosaique, teintée gris ou beige par
#  bâtiment), jardinières et dalles en saillie, fenêtres coulissantes en aluminium, et devant presque chaque fenêtre une
#  cage à barreaux d'inox en saillie (ville_inox) coiffée d'un auvent de tôle. La cage fait partie du module : la page ne
#  pose un rajout que sur une prise sur trois ou quatre (ville/kit.js, DENS) ; ses contenus (climatiseurs, plantes, linge)
#  sont des rajouts. Rez-de-chaussée de boutiques éclairées, rideaux de fer, auvents de toile festonnés (ville_toile :
#  quatre toiles dans une même carte) ; enseignes dorées, caissons lumineux, lanternes, câbles et scooters sont des
#  rajouts (blender/ville_rajouts.py, prises enseigne_doree, enseigne_caisson, enseigne_lanterne, bq_cables, bq_scooters,
#  bq_plantes, bq_linge).
MOSA, INOX, TOILE, VITRE_BQ, TOLE_BQ = 'ville_mosaique', 'ville_inox', 'ville_toile', 'ville_fenetre_logement', 'ville_tole_ondulee'
EMPR_BQ = [(8, 8), (12, 8), (16, 8), (20, 8), (24, 8), (12, 12), (16, 12), (20, 12), (24, 12), (16, 16), (20, 16), (24, 16),
           (20, 20), (24, 20)]

_cuire_commun = VC.cuire_sommets
def _cuire_bq(objs, contexte=None, pied=None, **k):
    """Cuisson commune, puis crasse (vert de COLOR_0) adoucie sur les modules bq_* : le carrelage émaillé la retient
    moins que le béton, et les cages, jardinières et auvents en saillie à chaque étage la feraient couler partout."""
    import numpy as np
    dt = _cuire_commun(objs, contexte, pied, **k)
    for o in objs:
        ca = o.data.color_attributes.get('couleur') if o.name.startswith('bq_') else None
        if not ca: continue
        c = np.empty(len(ca.data) * 4, np.float32); ca.data.foreach_get('color', c); c = c.reshape(-1, 4)
        c[:, 1] *= 0.4; ca.data.foreach_set('color', c.ravel())
    return dt
VC.cuire_sommets = _cuire_bq

def _face_n(m, pts, n, mat, uv=None):
    """Face orientée vers n (retournée sinon)."""
    a, b, c = V3(pts[0]), V3(pts[1]), V3(pts[2])
    if (b - a).cross(c - a).dot(V3(n)) < 0:
        pts = list(reversed(pts)); uv = list(reversed(uv)) if uv else None
    m.face(pts, mat, uv)

def fenetre_alu(M, F, u0, u1, z0, z1, d, loin, prof=0.1, matv=VITRE_BQ):
    """Fenêtre coulissante en aluminium dans une baie creusée de prof : vitre (une pièce de l'atlas), dormant vu de face,
    montant central où les deux vantaux se recouvrent."""
    m = M.m; dv = d - prof
    vitre(m, F, u0, u1, z0, z1, dv, matv, M.fen)
    if loin: return
    e, df = 0.05, dv + 0.02
    for (a0, a1, b0, b1) in ((u0, u1, z0, z0 + e), (u0, u1, z1 - e, z1), (u0, u0 + e, z0 + e, z1 - e), (u1 - e, u1, z0 + e, z1 - e)):
        m.quad(F.p(a0, b0, df), F.p(a1, b0, df), F.p(a1, b1, df), F.p(a0, b1, df), ALU)
    um = (u0 + u1) / 2 + 0.02
    boite_facade(m, F, um - 0.025, um + 0.025, z0 + e, z1 - e, dv, dv + 0.05, ALU, skip=('bas', 'haut'))

def cage_inox(M, F, u0, u1, z0, z1, dd, loin, consoles=False):
    """Cage de fenêtre en barreaux d'inox en saillie de dd (« iron window ») : montants d'angle, lisses, barreaux tous les
    14 cm (un plat de face et une âme de côté, visibles de face et de biais), fond de tôle, auvent de tôle ondulée ;
    consoles en équerre si elle n'est pas posée sur une jardinière. De loin : grillage de face et auvent."""
    m = M.m
    aw = [F.p(u0 - 0.06, z1 + 0.34, 0), F.p(u1 + 0.06, z1 + 0.34, 0), F.p(u1 + 0.06, z1 + 0.05, dd + 0.16), F.p(u0 - 0.06, z1 + 0.05, dd + 0.16)]
    _face_n(m, aw, UP, TOLE_BQ)
    if loin:
        grille_plane(m, F, u0, u1, z0, z1, dd, 'ville_grillage')
        return
    _face_n(m, aw, -UP, TOLE_BQ)
    w = 0.022
    def lisse(ua, ub, z, d0, d1, e=0.035):   # lisse plate : face, dessus, dessous (bouts cachés par les montants)
        m.quad(F.p(ua, z, d1), F.p(ub, z, d1), F.p(ub, z + e, d1), F.p(ua, z + e, d1), INOX)
        _face_n(m, [F.p(ua, z + e, d0), F.p(ub, z + e, d0), F.p(ub, z + e, d1), F.p(ua, z + e, d1)], UP, INOX)
        _face_n(m, [F.p(ua, z, d0), F.p(ub, z, d0), F.p(ub, z, d1), F.p(ua, z, d1)], -UP, INOX)
    for u in (u0, u1):   # montants d'angle
        boite_facade(m, F, u - 0.02, u + 0.02, z0, z1, dd - 0.04, dd, INOX, skip=('bas', 'haut'))
    for z in (z0, z0 + 0.95, z1 - 0.035):   # lisses de face
        lisse(u0, u1, z, dd - 0.035, dd)
    for u, sg in ((u0, -1), (u1, 1)):   # lisses des joues : flanc extérieur et dessus
        for z in (z0, z1 - 0.035):
            _face_n(m, [F.p(u, z, 0), F.p(u, z, dd - 0.035), F.p(u, z + 0.035, dd - 0.035), F.p(u, z + 0.035, 0)], F.t * sg, INOX)
            _face_n(m, [F.p(u - 0.017, z + 0.035, 0), F.p(u + 0.017, z + 0.035, 0), F.p(u + 0.017, z + 0.035, dd - 0.035), F.p(u - 0.017, z + 0.035, dd - 0.035)], UP, INOX)
    nb = max(2, int(round((u1 - u0) / 0.14)))
    for k in range(1, nb):   # barreaux : plat de face, âme de côté un barreau sur quatre (relief de biais)
        u = u0 + k * (u1 - u0) / nb
        m.quad(F.p(u - w / 2, z0, dd), F.p(u + w / 2, z0, dd), F.p(u + w / 2, z1, dd), F.p(u - w / 2, z1, dd), INOX)
        if k % 4 == 0:
            _face_n(m, [F.p(u, z0, dd - 0.028), F.p(u, z0, dd), F.p(u, z1, dd), F.p(u, z1, dd - 0.028)], F.t * (1 if k % 2 else -1), INOX)
    ns = max(2, int(round(dd / 0.15)))
    for u, sg in ((u0, -1), (u1, 1)):   # barreaux des joues
        for k in range(1, ns):
            d = k * dd / ns
            _face_n(m, [F.p(u, z0, d - w / 2), F.p(u, z0, d + w / 2), F.p(u, z1, d + w / 2), F.p(u, z1, d - w / 2)], F.t * sg, INOX)
    fond = [F.p(u0, z0 + 0.01, 0), F.p(u1, z0 + 0.01, 0), F.p(u1, z0 + 0.01, dd), F.p(u0, z0 + 0.01, dd)]
    _face_n(m, fond, UP, INOX); _face_n(m, fond, -UP, INOX)
    if consoles:
        for u in (u0 + 0.15, u1 - 0.15):
            m.tube([F.p(u, z0 - 0.55, 0.0), F.p(u, z0, dd - 0.05)], 0.018, INOX, n=3)

def auvent_toile(M, F, a0, a1, z, loin, prof, k):
    """Auvent de toile tendu sur bras (toile k de ville_toile : une bande de la carte), lambrequin festonné, joues.
    z = haut de l'auvent contre le mur, prof = avancée."""
    m = M.m; p = prof; drop, val = 0.38, 0.2
    v0, v1 = k / 4 + 0.03, (k + 1) / 4 - 0.03
    uvb = lambda L: [(0, v0), (L, v0), (L, v1), (0, v1)]
    L = a1 - a0; zf = z - drop; zv = zf - val
    pente = [F.p(a0, z, 0), F.p(a1, z, 0), F.p(a1, zf, p), F.p(a0, zf, p)]
    _face_n(m, pente, UP + F.n, TOILE, uvb(L)); _face_n(m, pente, -UP - F.n, TOILE, uvb(L))
    lamb = [F.p(a0, zv, p), F.p(a1, zv, p), F.p(a1, zf, p), F.p(a0, zf, p)]
    _face_n(m, lamb, F.n, TOILE, uvb(L)); _face_n(m, lamb, -F.n, TOILE, uvb(L))
    if loin: return
    nf = max(2, int(round(L / 0.32))); hw = L / nf / 2; s = 0.09
    for j in range(nf):   # festons : demi-disques sous le lambrequin
        c = a0 + (2 * j + 1) * hw
        arc = [(c - hw * math.cos(a), zv - s * math.sin(a)) for a in (0, math.pi / 3, 2 * math.pi / 3, math.pi)]
        for (ua_, za_), (ub_, zb_) in zip(arc[:-1], arc[1:]):
            tri = [F.p(c, zv, p), F.p(ua_, za_, p), F.p(ub_, zb_, p)]
            uv = [(0.5, (v0 + v1) / 2), (0.3, v0 + 0.01), (0.7, v0 + 0.01)]
            _face_n(m, tri, F.n, TOILE, uv); _face_n(m, tri, -F.n, TOILE, uv)
    for a, sg in ((a0, 1), (a1, -1)):   # joues et bras
        tri = [F.p(a, z, 0), F.p(a, zf, p), F.p(a, zv, p)]
        uv = [(0, v0), (p, v1), (p, v0)]
        _face_n(m, tri, F.t, TOILE, uv); _face_n(m, tri, -F.t, TOILE, uv)
        m.tube([F.p(a + 0.08 * sg, z - 0.9, 0.0), F.p(a + 0.08 * sg, zf + 0.02, p - 0.05)], 0.014, ALU, n=3)

def rdc_bq(M, W, D, HR, r, loin, ouvert=1.0):
    """Rez-de-chaussée commerçant : boutiques éclairées (vitrines à montants d'aluminium, boutiques ouvertes sur la rue,
    rideaux de fer à demi baissés ou fermés), porte d'immeuble ; auvents de toile ; bandeau d'enseignes au-dessus.
    Le plan (baies, auvents) est tiré avant le dessin : la version lointaine reprend celui de la proche."""
    m = M.m; zs = 3.25; z1 = HR - 0.22
    dalle(m, W, D, z1, HR, MOSA, debord=0.25)
    plans = []
    for fi, F in enumerate(facades(W, D)):
        rue = fi in (0, 2) or F.L <= 12
        n = max(1, int(round(F.L / 3.8))); b = F.L / n
        porte = r.randrange(n) if fi == 0 else -1
        pl = []
        for i in range(n):
            u0, u1 = i * b, (i + 1) * b
            kd = 'porte' if i == porte else r.choices(['vitrine', 'ouvert', 'rideau', 'ferme', 'mur'], [4, 3 * ouvert, 3, 1.2, 0.2] if rue else [2, 1, 2, 2, 2])[0]
            if kd == 'porte': o = (u0 + b / 2 - 0.65, u0 + b / 2 + 0.65, 0.0, 2.45, 0.2)
            elif kd == 'mur': o = None
            else: o = (u0 + 0.28, u1 - 0.28, 0.0, zs, 0.3)
            aw = None
            if o and kd != 'porte' and (kd != 'ferme' or r.random() < 0.5) and r.random() < 0.82:
                aw = (r.uniform(0.9, 1.45), r.randrange(4))
            pl.append((kd, o, u0, u1, aw, r.random(), r.random()))
        plans.append((F, rue, b, pl))
    for fi, (F, rue, b, pl) in enumerate(plans):
        ops = [o for kd, o, *_ in pl if o]
        mur_perce(m, F, 0, F.L, 0, z1, ops if not loin else [], MOSA, pas=2.0 if not loin else 6, pasz=zs)
        for kd, o, u0, u1, aw, x1, x2 in pl:
            uc = (u0 + u1) / 2
            if kd == 'mur': continue
            if aw: auvent_toile(M, F, o[0] - 0.12, o[1] + 0.12, zs + 0.32, loin, *aw)
            if loin:
                vitre(m, F, o[0], o[1], 0.3 if kd != 'porte' else 0, o[3], 0.02, 'ville_fenetre_boutique', M.fen)
                continue
            if kd == 'vitrine':
                m.quad(F.p(o[0], 0, -0.3), F.p(o[1], 0, -0.3), F.p(o[1], 0.45, -0.3), F.p(o[0], 0.45, -0.3), MOSA)
                vitre(m, F, o[0], o[1], 0.45, zs, -0.3, 'ville_fenetre_boutique', M.fen)
                k = max(1, int(round((o[1] - o[0]) / 1.3)))
                for j in range(k + 1):
                    u = o[0] + j * (o[1] - o[0]) / k
                    boite_facade(m, F, max(o[0], u - 0.035), min(o[1], u + 0.035), 0.45, zs, -0.3, -0.24, ALU, skip=('bas', 'haut'))
                boite_facade(m, F, o[0], o[1], 0.42, 0.48, -0.3, -0.22, ALU, skip=('bas',))
            elif kd == 'ouvert':   # boutique ouverte : l'intérieur éclairé au fond, rideau de fer roulé en haut
                vitre(m, F, o[0], o[1], 0.0, zs, -1.6, 'ville_fenetre_boutique', M.fen)
                for u, sg in ((o[0], 1), (o[1], -1)):
                    _face_n(m, [F.p(u, 0, -0.3), F.p(u, 0, -1.6), F.p(u, zs, -1.6), F.p(u, zs, -0.3)], F.t * sg, MOSA)
                _face_n(m, [F.p(o[0], zs, -0.3), F.p(o[1], zs, -0.3), F.p(o[1], zs, -1.6), F.p(o[0], zs, -1.6)], -UP, MOSA)
                _face_n(m, [F.p(o[0], 0.01, -0.3), F.p(o[1], 0.01, -0.3), F.p(o[1], 0.01, -1.6), F.p(o[0], 0.01, -1.6)], UP, 'ville_rideau')
                boite_facade(m, F, o[0], o[1], zs - 0.42, zs, -0.3, -0.05, 'ville_rideau', skip=('haut',))
            elif kd in ('rideau', 'ferme'):
                down = (0.25 + 0.45 * x1 if kd == 'rideau' else 1.0) * zs
                if kd == 'rideau': vitre(m, F, o[0], o[1], 0.0, zs, -0.3, 'ville_fenetre_boutique', M.fen)
                m.quad(F.p(o[0], zs - down, -0.1), F.p(o[1], zs - down, -0.1), F.p(o[1], zs, -0.1), F.p(o[0], zs, -0.1), 'ville_rideau',
                       [(0, 0), (o[1] - o[0], 0), (o[1] - o[0], down), (0, down)])
            else:   # porte d'immeuble : vantaux vitrés en aluminium
                fenetre_alu(M, F, o[0] + 0.05, o[1] - 0.05, 0.0, 2.4, 0.0, False, prof=0.2, matv='ville_fenetre_boutique')   # hall éclairé
                M.pts.prise('enseigne_lanterne', F.p(o[1] + 0.25, 2.6, 0.0), F.n)
            if kd != 'porte':
                M.pts.prise('enseigne_doree', F.p(uc, HR + 0.1, 0.7), F.n, l=round(b - 0.6, 2), h=1.0)
                M.pts.prise('enseigne_lanterne', F.p(o[0] + 0.3, zs - 0.15, 1.0 if aw else 0.25), F.n)
                M.pts.prise('enseigne_lanterne', F.p(o[1] - 0.3, zs - 0.15, 1.0 if aw else 0.25), F.n)
            if rue: M.pts.prise('bq_scooters', F.p(uc, 0, 2.1), F.n, l=round(b - 0.2, 2))
            if x2 < 0.4: M.pts.prise('clim', F.p(o[1] - 0.6, zs + 0.45, 0.0), F.n)
        if not loin:
            M.pts.prise('bq_cables', F.p(F.L / 2, z1 - 0.1, 0.06), F.n, l=F.L)
            M.pts.prise('enseigne_caisson', F.p(-0.12 if fi % 2 == 0 else F.L + 0.12, HR + 2.9, 0.02), F.n, h=round(HR + 2.9 - zs - 0.9, 2))
            if fi in (1, 3): M.pts.prise('tuyau', F.p(0.02, 0, 0.0), F.n)
    for F in facades(W, D): M.pts.ancre(F.p(F.L / 2, z1, 0.25), F.n)

def etage_bq(M, W, D, H, r, loin, p_cage, p_balcon=0.0, cotes=0.6, baie=3.3, caisson=False, jardin=0.6):
    """Étage courant : baies de 3 à 4 m dans le carrelage ; cage d'inox (sur jardinière carrelée en saillie ou sur
    consoles), balcon fermé de fenêtres d'aluminium, fenêtre nue avec son climatiseur, ou petite fenêtre haute.
    Le plan est tiré avant le dessin : la version lointaine reprend celui de la proche."""
    m = M.m
    plans = []
    for fi, F in enumerate(facades(W, D)):
        principal = fi in (0, 2) or F.L <= 8
        n = max(1, int(round(F.L / baie))); b = F.L / n
        pc = p_cage * (1.0 if principal else cotes)
        pl = []
        for i in range(n):
            u0, u1 = i * b, (i + 1) * b; uc = (u0 + u1) / 2
            x = r.random()
            kd = 'cage' if x < pc else 'balcon' if x < pc + p_balcon * (1.0 if principal else 0.4) else ('petite' if r.random() < 0.3 else 'fen')
            if kd == 'balcon' and b < 2.9: kd = 'cage'
            if kd == 'petite': o = (uc - 0.32, uc + 0.32, 1.6, 2.3, 0.1)
            elif kd == 'balcon': o = (u0 + 0.2, u1 - 0.2, 0.18, H - 0.2, 0.0)
            else:
                ww = min(b - 0.8, r.choice([1.5, 1.8, 2.1, 2.1])); uc2 = uc + r.uniform(-0.5, 0.5) * max(0.0, b - ww - 0.9)
                o = (uc2 - ww / 2, uc2 + ww / 2, 0.95, 2.4, 0.1)
            pl.append((kd, o, u0, u1, r.random() < jardin, r.random(), r.random()))
        k = r.randrange(1, n) if n >= 2 else 0
        plans.append((F, principal, b, k, pl))
    for fi, (F, principal, b, kcai, pl) in enumerate(plans):
        mur_perce(m, F, 0, F.L, 0.0, H, [o for kd, o, *_ in pl if kd != 'balcon'], MOSA, pas=2.0 if not loin else 6, pasz=H / 2 if not loin else H)
        if not loin: boite_facade(m, F, -0.04, F.L + 0.04, 0.0, 0.16, 0.0, 0.07, MOSA, skip=())   # nez de dalle carrelé
        for kd, o, u0, u1, sur, x1, x2 in pl:
            uc = (o[0] + o[1]) / 2
            if kd == 'balcon':
                balcon_ferme(M, F, o[0], o[1], H, loin)
                continue
            fenetre_alu(M, F, o[0], o[1], o[2], o[3], 0.0, loin, prof=o[4])
            if kd == 'cage':
                cu0, cu1 = max(u0 + 0.12, o[0] - 0.4), min(u1 - 0.12, o[1] + 0.4)
                z0, z1, dd = 0.8, H - 0.32, 0.6
                if sur and loin:   # jardinière de loin : face et dessus
                    m.quad(F.p(cu0, 0.16, dd + 0.02), F.p(cu1, 0.16, dd + 0.02), F.p(cu1, z0, dd + 0.02), F.p(cu0, z0, dd + 0.02), MOSA)
                elif sur:   # jardinière carrelée en saillie sous la cage
                    boite_facade(m, F, cu0, cu1, 0.16, z0, 0.0, dd + 0.02, MOSA, skip=())
                cage_inox(M, F, cu0, cu1, z0, z1, dd, loin, consoles=not sur)
                if not loin:
                    side = x1 < 0.5
                    M.pts.prise('clim', F.p(cu0 + 0.55 if side else cu1 - 0.55, z0 + 0.02, 0.0), F.n, l=round(min(1.0, (cu1 - cu0) / 2), 2))
                    M.pts.prise('bq_plantes', F.p(cu1 - 0.6 if side else cu0 + 0.6, z0 + 0.02, dd - 0.28), F.n, l=round(min(1.2, (cu1 - cu0) / 2), 2))
                    M.pts.prise('bq_linge', F.p(uc, z1 - 0.12, 0.0), F.n, l=round(cu1 - cu0 - 0.25, 2))
            elif not loin:
                appui(m, F, o[0], o[1], o[2], 0.0, ALU, saillie=0.06, h=0.04)
                if kd == 'fen':
                    M.pts.prise('clim', F.p(o[1] + 0.5 if o[1] + 1.0 < u1 else o[0] - 0.5, o[2] + 0.1, 0.0), F.n)
                    if x2 < 0.5:   # auvent de tôle sur la fenêtre nue
                        za, zb = o[3] + 0.32, o[3] + 0.08
                        pts = [F.p(o[0] - 0.15, za, 0), F.p(o[1] + 0.15, za, 0), F.p(o[1] + 0.15, zb, 0.55), F.p(o[0] - 0.15, zb, 0.55)]
                        _face_n(m, pts, UP, TOLE_BQ); _face_n(m, pts, -UP, TOLE_BQ)
        if caisson and principal and not loin and kcai:
            M.pts.prise('enseigne_caisson', F.p(kcai * b, H - 0.1, 0.02), F.n, h=round(H * 1.6, 2))
        if not loin and fi in (1, 3): M.pts.prise('tuyau', F.p(0.02, 0, 0.0), F.n)
        M.pts.ancre(F.p(F.L / 2, 0.0, 0.07), F.n)

def balcon_ferme(M, F, u0, u1, H, loin, dd=0.95):
    """Balcon fermé : dalle en saillie, allège carrelée, bande de fenêtres coulissantes d'aluminium sur trois côtés."""
    m = M.m; za, zb, zt = 0.18, 1.05, H - 0.22
    if loin:   # de loin : allège, bande vitrée, dalle haute
        m.quad(F.p(u0, 0.0, dd), F.p(u1, 0.0, dd), F.p(u1, zb, dd), F.p(u0, zb, dd), MOSA)
        vitre(m, F, u0, u1, zb, zt, dd, VITRE_BQ, M.fen)
        m.quad(F.p(u0, zt, dd), F.p(u1, zt, dd), F.p(u1, H, dd), F.p(u0, H, dd), MOSA)
        _face_n(m, [F.p(u0, H, 0), F.p(u1, H, 0), F.p(u1, H, dd), F.p(u0, H, dd)], UP, MOSA)
        for u, sg in ((u0, -1), (u1, 1)):
            _face_n(m, [F.p(u, 0.0, 0), F.p(u, 0.0, dd), F.p(u, H, dd), F.p(u, H, 0)], F.t * sg, MOSA)
        return
    boite_facade(m, F, u0 - 0.05, u1 + 0.05, 0.0, za, 0.0, dd + 0.05, MOSA, skip=())   # dalle
    boite_facade(m, F, u0 - 0.05, u1 + 0.05, zt, H, 0.0, dd + 0.05, MOSA, skip=())     # dalle haute
    boite_facade(m, F, u0, u1, za, zb, dd - 0.1, dd, MOSA, skip=('haut',))              # allège de face
    for u, sg in ((u0, -1), (u1, 1)):
        _face_n(m, [F.p(u, za, 0), F.p(u, za, dd), F.p(u, zb, dd), F.p(u, zb, 0)], F.t * sg, MOSA)
    k = max(2, int(round((u1 - u0) / 1.1)))
    for j in range(k):
        a, c = u0 + j * (u1 - u0) / k, u0 + (j + 1) * (u1 - u0) / k
        fenetre_alu(M, F, a, c, zb, zt, dd, loin, prof=0.06)
    for u, sg in ((u0, -1), (u1, 1)):   # vitrages des joues
        _face_n(m, [F.p(u, zb, 0.05), F.p(u, zb, dd - 0.06), F.p(u, zt, dd - 0.06), F.p(u, zt, 0.05)], F.t * sg, VITRE_BQ, M.fen.uv())
    if not loin:
        boite_facade(m, F, u0, u1, zb - 0.03, zb + 0.03, dd - 0.1, dd + 0.02, ALU, skip=())
        M.pts.prise('clim', F.p((u0 + u1) / 2, za + 0.05, dd), F.n)

def toit_bq(M, W, D, r, loin, cabane_p=0.6):
    """Toit-terrasse : acrotère carrelé, cage d'escalier, souvent une surélévation de tôle (« maison de tôle ») ;
    prises d'équipements (citernes, antennes, paraboles)."""
    m = M.m
    toit_plat(M, W, D, 0, mat_sol='ville_bitume', parapet=1.0, ep=0.2, mat_par=MOSA, loin=loin)
    ex = []
    ex.append((W / 2 - 2.0, D / 2 - 1.8, 2.0))
    m.box(W / 2 - 3.6, D / 2 - 3.2, 0, W / 2 - 0.4, D / 2 - 0.4, 2.7, MOSA, skip=('bas',), mt='ville_bitume')
    m.quad(V3((W / 2 - 2.5, D / 2 - 3.22, 0)), V3((W / 2 - 1.6, D / 2 - 3.22, 0)), V3((W / 2 - 1.6, D / 2 - 3.22, 2.1)), V3((W / 2 - 2.5, D / 2 - 3.22, 2.1)), ALU)
    M.haut = 2.8
    if W * D >= 140 and r.random() < cabane_p:   # surélévation en tôle ondulée sur la moitié avant du toit
        sx, sy = W * r.uniform(0.45, 0.65), min(D - 2.0, D * 0.5)
        x0, y0 = -W / 2 + 0.6, -D / 2 + 0.6; x1, y1 = x0 + sx, y0 + sy; h = 2.6
        Fc = Facade((x0, y0, 0), (1, 0, 0), (0, -1, 0), sx)
        k = max(1, int(sx // 2.6)); ops = [((j + 0.5) * sx / k - 0.55, (j + 0.5) * sx / k + 0.55, 1.0, 2.0, 0.04) for j in range(k)]
        mur_perce(m, Fc, 0, sx, 0, h, ops if not loin else [], TOLE_BQ, pas=3, pasz=h)
        for o in ops: fenetre_alu(M, Fc, o[0], o[1], o[2], o[3], 0.0, loin, prof=0.04)
        m.box(x0, y0, 0, x1, y1, h, TOLE_BQ, skip=('-y', 'bas', 'haut'))
        hh = h + 0.3
        roof = [V3((x0 - 0.25, y0 - 0.35, hh)), V3((x1 + 0.25, y0 - 0.35, hh)), V3((x1 + 0.25, y1 + 0.25, h)), V3((x0 - 0.25, y1 + 0.25, h))]
        _face_n(m, roof, UP, TOLE_BQ); _face_n(m, roof, -UP, TOLE_BQ)
        m.face([V3((x0, y0, h)), V3((x0, y1, h)), V3((x0, y0, hh))], TOLE_BQ); m.face([V3((x1, y1, h)), V3((x1, y0, h)), V3((x1, y0, hh))], TOLE_BQ)
        ex.append(((x0 + x1) / 2, (y0 + y1) / 2, max(sx, sy) / 2 + 0.5)); M.haut = hh
    if not loin: prises_toit(M, W, D, 0, r, 2 + int(W * D // 160), marge=1.4, exclus=ex)

def _bq_style(W, D, loin, seed, H, HR, etages, cabane_p=0.6):
    """Assemble rez-de-chaussée, trois étages courants (cages, balcons… selon `etages` : var → réglages) et toit."""
    mods = []
    M = Module('rdc', HR); rdc_bq(M, W, D, HR, random.Random(seed), loin); mods.append(M)
    for var, kw in etages.items():
        M = Module('etage', H, var); etage_bq(M, W, D, H, random.Random(seed * 7 + ord(var)), loin, **kw); mods.append(M)
    M = Module('toit', 1.0); toit_bq(M, W, D, random.Random(seed + 5), loin, cabane_p); mods.append(M)
    return mods

@style(id='bq_cages', nom='Immeuble carrelé à cages', quartier='bas', etage=3.1, rdc=4.2, emprises=EMPR_BQ, etages=(3, 8),
       fenetres=VITRE_BQ, teintes=['#c4c4c0', '#b6b8b6', '#cfcac0', '#aeb2b2', '#c8c0b4', '#bcc4c4', '#d2d0cc'], enseignes=1.6)
def bq_cages(W, D, loin, seed):
    return _bq_style(W, D, loin, seed, 3.1, 4.2, {'a': dict(p_cage=0.85, caisson=True), 'b': dict(p_cage=0.72, jardin=0.3),
                                                  'c': dict(p_cage=0.92, jardin=0.8)})

@style(id='bq_balcons', nom='Immeuble carrelé à balcons fermés', quartier='bas', etage=3.2, rdc=4.2, emprises=EMPR_BQ, etages=(3, 8),
       fenetres=VITRE_BQ, teintes=['#e2d6be', '#d8c8a8', '#e6dcc6', '#d4c2a2', '#dcd0bc', '#cdbfa6', '#d8c4b8'], enseignes=1.4)
def bq_balcons(W, D, loin, seed):
    return _bq_style(W, D, loin, seed, 3.2, 4.2, {'a': dict(p_cage=0.55, p_balcon=0.35, caisson=True), 'b': dict(p_cage=0.4, p_balcon=0.5),
                                                  'c': dict(p_cage=0.7, p_balcon=0.2, jardin=0.2)}, cabane_p=0.45)

@style(id='bq_haut', nom='Immeuble-tour carrelé', quartier='bas', etage=3.0, rdc=4.2,
       emprises=[(8, 8), (12, 8), (16, 8), (12, 12), (16, 12), (20, 12), (16, 16), (20, 16)], etages=(8, 16),
       fenetres=VITRE_BQ, teintes=['#d6d6d0', '#c4c8c4', '#dad2c2', '#b8c4c4', '#ccc4b4', '#e0dcd4'], enseignes=1.2)
def bq_haut(W, D, loin, seed):
    return _bq_style(W, D, loin, seed, 3.0, 4.2, {'a': dict(p_cage=0.5, p_balcon=0.15, caisson=True, baie=3.0),
                                                  'b': dict(p_cage=0.35, p_balcon=0.2, baie=3.0), 'c': dict(p_cage=0.6, baie=3.0, jardin=0.3)},
                     cabane_p=0.3)


# ================================================================ STYLES DE LA VAGUE 2
CARROSSERIES = ['rouge', 'bleu', 'blanc', 'noir', 'jaune', 'gris', 'blanc', 'gris']
def voiture(m, cx, cy, z, r, axe='x'):
    """Voiture stylisée (caisse, habitacle vitré, bas de caisse sombre), ~28 triangles ; axe = sens de la longueur."""
    L, l = r.uniform(3.8, 4.6), r.uniform(1.7, 1.9)
    mt = 'ville_carrosserie_' + r.choice(CARROSSERIES)
    hx, hy = (L / 2, l / 2) if axe == 'x' else (l / 2, L / 2)
    m.box(cx - hx + 0.25, cy - hy + 0.06, z, cx + hx - 0.25, cy + hy - 0.06, z + 0.3, 'ville_caoutchouc', skip=('bas', 'haut'))
    m.box(cx - hx, cy - hy, z + 0.3, cx + hx, cy + hy, z + 0.85, mt, skip=('bas',))
    if axe == 'x': m.box(cx - hx * 0.5, cy - hy + 0.14, z + 0.85, cx + hx * 0.35, cy + hy - 0.14, z + 1.38, 'ville_vitre', skip=('bas',), mt=mt)
    else: m.box(cx - hx + 0.14, cy - hy * 0.5, z + 0.85, cx + hx - 0.14, cy + hy * 0.35, z + 1.38, 'ville_vitre', skip=('bas',), mt=mt)

# ---------------------------------------------------------------- parking-silo
@style(id='silo', nom='Parking-silo', quartier='tous', etage=3.2, rdc=4.0,
       emprises=[(24, 16), (32, 20), (20, 16), (16, 12), (20, 12), (12, 8), (16, 8), (20, 8), (24, 8), (12, 12), (28, 16), (40, 24), (8, 8),
                (32, 12), (32, 16), (32, 32)],   # vague 3
       etages=(2, 42), fenetres='ville_fenetre_divers', teintes=['#d8d4cc', '#c8c8c0', '#d0c4b0', '#b8c0c8', '#c8bcb8'], enseignes=0.8)
def silo(W, D, loin, seed):
    """Plateaux ouverts à garde-corps de béton strié et bande de danger, voitures, tubes fluorescents sous les dalles ;
    cage d'escalier vitrée dans l'angle +X +Y ; boutiques au rez-de-chaussée, entrée des voitures sur la façade principale."""
    H, HR, T = 3.2, 4.0, 3.2 if min(W, D) >= 12 else 2.6
    mods = []
    nsol = ['ville_neon_blanc', 'ville_neon_blanc', 'ville_neon_cyan', 'ville_neon_ambre'][seed % 4]
    x0t, y0t = W / 2 - T, D / 2 - T
    plage = lambda fi, L: {1: (0, L - T), 2: (T, L)}.get(fi, (0, L))   # partie de chaque façade hors de la cage d'escalier

    def tour(M, z0, z1, toit=False):
        m = M.m
        m.box(x0t, y0t, z0, W / 2, D / 2, z1, 'ville_beton_sale', skip=('bas',) if toit else ('bas', 'haut'), mt='ville_bitume')
        F = Facade((W / 2, D / 2, 0), (-1, 0, 0), (0, 1, 0), T)   # face +Y de la cage
        vitre(m, F, T / 2 - 0.45, T / 2 + 0.45, z0 + 0.2, z1 - 0.2, 0.02, 'ville_fenetre_divers', M.fen)
        F2 = Facade((W / 2, y0t, 0), (0, 1, 0), (1, 0, 0), T)       # face +X
        vitre(m, F2, T / 2 - 0.3, T / 2 + 0.3, z0 + 0.4, z1 - 0.4, 0.02, 'ville_fenetre_divers', M.fen)
        return F

    def plateau(M, z, r, voitures=1.0, mesh=False):
        """Dalle à z (épaisseur 0,3), garde-corps, poteaux, voitures, éclairage sous la dalle suivante (z + H)."""
        m = M.m
        dalle(m, W, D, z, z + 0.3, 'ville_beton_sale', mt='ville_beton_clair')
        for fi, F in enumerate(facades(W, D)):
            ua, ub = plage(fi, F.L)
            boite_facade(m, F, ua, ub, z + 0.3, z + 1.15, -0.2, 0.06, 'ville_beton_strie', skip=('bas',))
            if loin:
                m.quad(F.p(ua, z + 1.15, -1.2), F.p(ub, z + 1.15, -1.2), F.p(ub, z + H, -1.2), F.p(ua, z + H, -1.2), 'ville_caoutchouc')
                ligne(m, F.p(ua + 0.4, z + H - 0.12, -1.1), F.p(ub - 0.4, z + H - 0.12, -1.1), 0.1, nsol)
                continue
            bande(m, [F.p(ua, z + 0.92, 0.065), F.p(ub, z + 0.92, 0.065), F.p(ub, z + 1.1, 0.065), F.p(ua, z + 1.1, 0.065)], 2, v0=0.25, v1=0.75)
            n = max(1, int(round((ub - ua) / 8))); b = (ub - ua) / n
            for i in range(n + 1):
                u = ua + i * b
                if (fi == 1 and i == n) or (fi == 2 and i == 0): continue   # contre la cage
                boite_facade(m, F, max(ua, u - 0.25), min(ub, u + 0.25), z + 1.15, z + H, -0.5, 0.0, 'ville_beton_sale', skip=('bas', 'haut'))
            if mesh and fi % 2 == 0:
                grille_plane(m, F, ua + 0.3, ub - 0.3, z + 1.15, z + H - 0.05, 0.08, 'ville_grillage')
            if fi % 2 == 0: M.pts.prise('enseigne_g', F.p((ua + ub) / 2, z + 1.3, 0.12), F.n, l=(ub - ua) * 0.55, h=H - 0.5)
            M.pts.ancre(F.p((ua + ub) / 2, z + 0.3, 0.06), F.n)
        if loin: return
        rangs = [-1, 1] if D >= 12 else [-1]
        for sg in rangs:   # voitures en épi perpendiculaire le long des grands côtés
            yc = sg * (D / 2 - 2.7)
            x = -W / 2 + 1.6
            while x < W / 2 - 1.4 - (T if sg > 0 else 0):
                if r.random() < 0.62 * voitures: voiture(m, x, yc, z + 0.3, r, axe='y')
                m.quad(V3((x + 1.25, yc - 2.4, z + 0.305)), V3((x + 1.35, yc - 2.4, z + 0.305)), V3((x + 1.35, yc + 2.4, z + 0.305)), V3((x + 1.25, yc + 2.4, z + 0.305)), 'ville_beton_clair')
                x += 2.6
            xs = [-W / 2 + 2.0 + k * 4.0 for k in range(int((W - 4 - (T if sg > 0 else 0)) // 4) + 1)]
            for xl in xs: ligne(m, (xl - 0.6, yc * 0.6, z + H - 0.1), (xl + 0.6, yc * 0.6, z + H - 0.1), 0.06, nsol)
        if D >= 20:   # poteaux intérieurs
            for k in range(1, int(W // 8)):
                x = -W / 2 + k * W / int(W // 8); m.box(x - 0.3, -0.3, z + 0.3, x + 0.3, 0.3, z + H, 'ville_beton_sale', skip=('bas', 'haut'))

    # ---- rez-de-chaussée : entrée des voitures (barrières, guérite), boutiques sur les autres travées
    M = Module('rdc', HR); r = random.Random(seed); m = M.m
    dalle(m, W, D, HR - 0.35, HR, 'ville_beton_sale', debord=0.2)
    m.quad(V3((-W / 2, -D / 2, 0.02)), V3((W / 2, -D / 2, 0.02)), V3((W / 2, D / 2, 0.02)), V3((-W / 2, D / 2, 0.02)), 'ville_bitume')
    for fi, F in enumerate(facades(W, D)):
        ua, ub = plage(fi, F.L)
        n = max(1, int(round((ub - ua) / 4))); b = (ub - ua) / n
        ent = set(range(max(0, n // 2 - 1), min(n, n // 2 + 1))) if fi == 0 and F.L >= 12 else ({0} if fi == 0 else set())
        for i in range(n):
            u0, u1 = ua + i * b, ua + (i + 1) * b
            if i in ent:
                if loin: m.quad(F.p(u0, 0, -6), F.p(u1, 0, -6), F.p(u1, HR - 0.35, -6), F.p(u0, HR - 0.35, -6), 'ville_caoutchouc'); continue
                m.quad(F.p(u0, 0.03, 0), F.p(u1, 0.03, 0), F.p(u1, 0.03, -3), F.p(u0, 0.03, -3), 'ville_beton_clair')
                ligne(m, F.p(u0 + 0.4, 1.0, -0.6), F.p(u1 - 0.6, 1.0, -0.6), 0.07, 'ville_neon_rouge' if i % 2 else 'ville_neon_blanc')
                m.box(*_fbox(F, u1 - 0.6, u1 - 0.3, 0, 1.1, -0.75, -0.45), 'ville_metal_peint', skip=('bas',))
                continue
            if loin:
                m.quad(F.p(u0, 0, 0), F.p(u1, 0, 0), F.p(u1, HR - 0.35, 0), F.p(u0, HR - 0.35, 0), 'ville_beton_sale')
                vitre(m, F, u0 + 0.4, u1 - 0.4, 0.3, 3.0, 0.02, 'ville_fenetre_boutique', M.fen); continue
            boutique(M, F, u0, u1, r, mur=r.choice(['ville_beton_sale', 'ville_carrelage']), z1=HR - 0.35, haut=3.0)
        if not loin:
            if fi == 0 and ent:
                ue = ua + (min(ent) * b + (max(ent) + 1) * b) / 2
                boite_facade(m, F, ue - 0.9, ue + 0.9, 0, 2.4, 0.4, 2.0, 'ville_tole_nervuree', skip=('bas',), mt='ville_tole_rouillee')   # guérite
                vitre(m, F, ue - 0.6, ue + 0.6, 1.0, 2.0, 2.02, 'ville_fenetre_boutique', M.fen)
                M.pts.prise('enseigne_h', F.p(ue, HR - 0.1, 0.25), F.n, l=min(6.0, len(ent) * b - 0.6), h=0.9)
            M.pts.prise('cables', F.p((ua + ub) / 2, HR - 0.5, 0.22), F.n, l=ub - ua)
            M.pts.prise('trottoir', F.p(r.uniform(ua + 1.0, ub - 1.0), 0, 0.3), F.n, l=1.6)
        M.pts.ancre(F.p((ua + ub) / 2, HR - 0.35, 0.2), F.n)
    Ft = tour(M, 0, HR)
    if not loin:
        m.quad(Ft.p(0.25, 0, 0.02), Ft.p(1.15, 0, 0.02), Ft.p(1.15, 2.2, 0.02), Ft.p(0.25, 2.2, 0.02), 'ville_metal_peint')
        M.pts.prise('enseigne_v', Ft.p(T - 0.2, HR + 0.6, 0.1), Ft.n, h=7)
    mods.append(M)
    # ---- étages : plateau ouvert (a), plateau derrière un grillage rouillé (b)
    for var in ('a', 'b'):
        M = Module('etage', H, var); r = random.Random(seed * 19 + ord(var))
        plateau(M, 0, r, mesh=(var == 'b'))
        tour(M, 0, H)
        if not loin: M.pts.prise('tuyau', facades(W, D)[3].p(0.4, 0, 0.0), facades(W, D)[3].n)
        mods.append(M)
    # ---- toit : dernier plateau à ciel ouvert, réverbères, édicule de la cage
    M = Module('toit', 0.0); r = random.Random(seed + 31); m = M.m
    dalle(m, W, D, 0, 0.3, 'ville_beton_sale', mt='ville_bitume')
    for fi, F in enumerate(facades(W, D)):
        ua, ub = plage(fi, F.L)
        boite_facade(m, F, ua, ub, 0.3, 1.15, -0.2, 0.06, 'ville_beton_strie', skip=('bas',))
        if not loin: bande(m, [F.p(ua, 0.92, 0.065), F.p(ub, 0.92, 0.065), F.p(ub, 1.1, 0.065), F.p(ua, 1.1, 0.065)], 2, v0=0.25, v1=0.75)
    tour(M, 0.3, 3.0, toit=True)
    if not loin:
        for sg in ([-1, 1] if D >= 12 else [-1]):
            x = -W / 2 + 1.6
            while x < W / 2 - 1.4 - (T if sg > 0 else 0):
                if r.random() < 0.3: voiture(m, x, sg * (D / 2 - 2.7), 0.3, r, axe='y')
                x += 2.6
        for k in range(max(1, int(W // 12))):   # réverbères
            x = -W / 2 + (k + 0.5) * W / max(1, int(W // 12))
            m.cyl((x, 0, 0.3), 0.07, 5.0, 'ville_metal_sombre', n=5, caps=False)
            m.box(x - 0.5, -0.15, 5.1, x + 0.5, 0.15, 5.3, 'ville_metal_sombre'); m.box(x - 0.45, -0.1, 5.05, x + 0.45, 0.1, 5.1, nsol)
        prises_toit(M, W - T, D - T, 0.3, r, 1, marge=1.5)
    M.haut = 5.4
    mods.append(M)
    return mods

# ---------------------------------------------------------------- tour d'antennes et relais
@style(id='antennes', nom="Tour d'antennes et relais", quartier='ville', etage=4.0, rdc=5.0,
       emprises=[(12, 12), (8, 8), (12, 8), (16, 12), (16, 16), (16, 8), (20, 12), (24, 16), (28, 24)],   # vague 3 : 28×24 porte le toit de repère
       etages=(4, 48), fenetres='ville_fenetre_divers', teintes=['#c8c8c4', '#b8bcc0', '#c8c0b4', '#a8b0b0', '#c0b8b0'], enseignes=0.9, couronne=0.9, repere=48)
def antennes(W, D, loin, seed):
    """Noyau de béton strié (armoires techniques, chemins de câbles) dans une charpente d'acier contreventée en croix,
    plates-formes de caillebotis chargées de relais ; couronne à balises rouges et pylône en treillis au sommet."""
    H, HR = 4.0, 5.0; mods = []
    e = 1.4 if min(W, D) >= 12 else 1.0
    Wc, Dc = W - 2 * e, D - 2 * e

    def charpente(M, z0, z1, croix=True, r=None):
        m = M.m
        for F in facades(W, D):
            boite_facade(m, F, -0.2 if F.n.x == 0 else 0, F.L + (0.2 if F.n.x == 0 else 0), z0, z0 + 0.32, -0.3, 0.0, 'ville_metal_sombre', skip=())
            boite_facade(m, F, -0.2, 0.2, z0, z1, -0.2, 0.2, 'ville_metal_sombre', skip=('bas', 'haut'))   # poteau d'angle
            if loin or not croix: continue
            n = max(1, int(round(F.L / 4.5))); b = F.L / n
            for i in range(n):
                u0, u1 = i * b + 0.15, (i + 1) * b - 0.15
                m.tube([F.p(u0, z0 + 0.32, -0.12), F.p(u1, z1, -0.12)], 0.055, 'ville_metal_sombre', n=4)
                m.tube([F.p(u1, z0 + 0.32, -0.12), F.p(u0, z1, -0.12)], 0.055, 'ville_metal_sombre', n=4)
                if i < n - 1: boite_facade(m, F, (i + 1) * b - 0.1, (i + 1) * b + 0.1, z0 + 0.32, z1, -0.25, -0.05, 'ville_metal_sombre', skip=('bas', 'haut'))

    def noyau(M, z0, z1, r, fen=0.35, armoires=True):
        m = M.m
        for fi, F in enumerate(facades(Wc, Dc)):
            ops = []
            if not loin:
                for k in range(max(1, int(F.L // 3))):
                    if r.random() < fen:
                        u = (k + 0.5) * F.L / max(1, int(F.L // 3)); ops.append((u - 0.35, u + 0.35, z0 + 1.3, z0 + 2.6, 0.15))
            mur_perce(m, F, 0, F.L, z0, z1, ops, 'ville_beton_strie' if fi % 2 == 0 else 'ville_beton_sale', pas=4, pasz=z1 - z0)
            for o in ops: vitre(m, F, o[0], o[1], o[2], o[3], -0.15, 'ville_fenetre_divers', M.fen)
            if loin:
                vitre(m, F, F.L / 2 - 0.4, F.L / 2 + 0.4, z0 + 1.3, z0 + 2.6, 0.02, 'ville_fenetre_divers', M.fen); continue
            if armoires:
                for k in range(r.randint(0, 2)):   # armoires techniques à autocollants
                    aw = r.uniform(0.6, 1.0); u = r.uniform(0.2, F.L - aw - 0.2)
                    if any(u < o[1] + 0.1 and u + aw > o[0] - 0.1 for o in ops): continue
                    boite_facade(m, F, u, u + aw, z0 + 0.35, z0 + r.uniform(1.6, 2.3), 0, 0.45, 'ville_metal_peint', skip=('bas',))
                    bande(m, [F.p(u + 0.05, z0 + 0.5, 0.455), F.p(u + aw - 0.05, z0 + 0.5, 0.455), F.p(u + aw - 0.05, z0 + 1.5, 0.455), F.p(u + 0.05, z0 + 1.5, 0.455)], 5, longueur=aw)
            if fi == 1:   # chemin de câbles vertical
                boite_facade(m, F, 0.4, 0.9, z0, z1, 0, 0.12, 'ville_metal_rouille', skip=('bas', 'haut'))
                for k in range(3): m.tube([F.p(0.5 + k * 0.15, z0, 0.2), F.p(0.5 + k * 0.15, z1, 0.2)], 0.035, 'ville_caoutchouc', n=4)

    # ---- socle technique : portes d'acier, persiennes, kiosque
    M = Module('rdc', HR); r = random.Random(seed); m = M.m
    for fi, F in enumerate(facades(W, D)):
        n = max(1, int(round(F.L / 4))); b = F.L / n
        if loin:
            m.quad(F.p(0, 0, 0), F.p(F.L, 0, 0), F.p(F.L, HR, 0), F.p(0, HR, 0), 'ville_beton_sale')
            vitre(m, F, 0.5, min(3.5, F.L - 0.5), 0.3, 3.0, 0.02, 'ville_fenetre_divers', M.fen); continue
        for i in range(n):
            u0, u1 = i * b, (i + 1) * b
            if fi == 0 and i == 0:
                boutique(M, F, u0, u1, r, mur='ville_beton_sale', z1=HR, haut=3.0, kinds=['vitrine', 'grille'])
                continue
            kind = r.choice(['porte', 'persienne', 'persienne', 'mur'])
            if kind == 'porte':
                o = (u0 + 0.4, u1 - 0.4, 0, 3.0, 0.2)
                mur_perce(m, F, u0, u1, 0, HR, [o], 'ville_beton_sale', pas=2, pasz=HR)
                m.quad(F.p(o[0], 0, -0.2), F.p(o[1], 0, -0.2), F.p(o[1], 3.0, -0.2), F.p(o[0], 3.0, -0.2), 'ville_rideau', [(0, 0), (o[1] - o[0], 0), (o[1] - o[0], 3), (0, 3)])
                bande(m, [F.p(o[0] - 0.1, 3.0, 0.01), F.p(o[1] + 0.1, 3.0, 0.01), F.p(o[1] + 0.1, 3.3, 0.01), F.p(o[0] - 0.1, 3.3, 0.01)], 2, v0=0.2, v1=0.8)
            elif kind == 'persienne':
                mur_perce(m, F, u0, u1, 0, HR, [(u0 + 0.5, u1 - 0.5, 2.2, 4.2, 0.1)], 'ville_beton_sale', pas=2, pasz=HR)
                bande(m, [F.p(u0 + 0.5, 2.2, -0.1), F.p(u1 - 0.5, 2.2, -0.1), F.p(u1 - 0.5, 4.2, -0.1), F.p(u0 + 0.5, 4.2, -0.1)], 0)
                if r.random() < 0.5: M.pts.prise('clim', F.p((u0 + u1) / 2, 1.0, 0), F.n)
            else:
                mur_perce(m, F, u0, u1, 0, HR, [], 'ville_beton_sale', pas=2, pasz=HR)
        bande(m, [F.p(0, 0.0, 0.01), F.p(F.L, 0.0, 0.01), F.p(F.L, 0.35, 0.01), F.p(0, 0.35, 0.01)], 2, v0=0.1, v1=0.9)
        M.pts.prise('enseigne_v', F.p(0.5, HR + 0.4, 0.2), F.n, h=6)
        M.pts.prise('trottoir', F.p(r.uniform(1.0, F.L - 1.0), 0, 0.2), F.n, l=1.6)
        M.pts.prise('cables', F.p(F.L / 2, HR - 0.4, 0.05), F.n, l=F.L)
    for F in facades(W, D): M.pts.ancre(F.p(F.L / 2, HR - 0.3, 0.0), F.n)
    dalle(m, W, D, HR - 0.3, HR, 'ville_beton_sale', debord=0.15)
    mods.append(M)
    # ---- étages : (a) noyau et charpente contreventée, (b) avec plate-forme de relais tout autour
    for var in ('a', 'b'):
        M = Module('etage', H, var); r = random.Random(seed * 23 + ord(var)); m = M.m
        noyau(M, 0, H, r, fen=0.4 if var == 'a' else 0.2)
        charpente(M, 0, H, croix=(var == 'a' or min(W, D) >= 12), r=r)
        if var == 'b':
            w, d = W / 2 - 0.05, D / 2 - 0.05
            m.quad(V3((-w, -d, 0.32)), V3((w, -d, 0.32)), V3((w, d, 0.32)), V3((-w, d, 0.32)), 'ville_caillebotis', [(-w, -d), (w, -d), (w, d), (-w, d)])
            m.quad(V3((-w, d, 0.31)), V3((w, d, 0.31)), V3((w, -d, 0.31)), V3((-w, -d, 0.31)), 'ville_caillebotis', [(-w, d), (w, d), (w, -d), (-w, -d)])
            if not loin:
                for F in facades(W - 0.1, D - 0.1):
                    grille_plane(m, F, 0, F.L, 0.32, 1.4, 0, 'ville_garde_corps')
        if not loin:
            for F in facades(W, D):
                for k in range(1 if var == 'a' else max(1, int(F.L // 4))):
                    M.pts.prise('relais', F.p(r.uniform(0.6, F.L - 0.6) if var == 'b' else 0.25, 1.6, 0.05 if var == 'b' else 0.25), F.n, h=2.2)
            M.pts.prise('tuyau', facades(W, D)[3].p(0.6, 0, 0.0), facades(W, D)[3].n)
        for F in facades(W, D): M.pts.ancre(F.p(F.L / 2, 0.32, 0.0), F.n)
        mods.append(M)
    # ---- couronne technique : persiennes, balises, néon rouge, grande enseigne
    M = Module('trans', H); r = random.Random(seed + 5); m = M.m
    for F in facades(Wc, Dc):
        bande(m, [F.p(0, 0, 0), F.p(F.L, 0, 0), F.p(F.L, H, 0), F.p(0, H, 0)], 0)
    charpente(M, 0, H, croix=False)
    for F in facades(W, D):
        ligne(m, F.p(0.2, H - 0.1, 0.12), F.p(F.L - 0.2, H - 0.1, 0.12), 0.08 if not loin else 0.16, 'ville_neon_rouge')
        m.box(*_fbox(F, -0.25, 0.25, H - 0.6, H - 0.1, 0.2, 0.5), 'ville_neon_rouge')
        if not loin: M.pts.prise('enseigne_g', F.p(F.L / 2, 0.6, 0.3), F.n, l=F.L * 0.75, h=H - 1.0)
        M.pts.ancre(F.p(F.L / 2, 0.32, 0.0), F.n)
    m.quad(V3((-Wc / 2, -Dc / 2, H)), V3((Wc / 2, -Dc / 2, H)), V3((Wc / 2, Dc / 2, H)), V3((-Wc / 2, Dc / 2, H)), 'ville_bitume')
    mods.append(M)
    # ---- sommet : dalle, pylône en treillis effilé, plates-formes, paraboles, balises (vague 3 : paramétré par la hauteur
    #      du pylône ; les tours repères ont un toit_repere à pylône de 48 m)
    def sommet(role, hm):
        M = Module(role, 0.0); r = random.Random(seed + 9); m = M.m
        toit_plat(M, Wc, Dc, 0, parapet=0.9, loin=loin)
        charpente(M, 0, 0.32, croix=False)
        a0, a1 = min(Wc, Dc) / 2 - 0.4, 0.35
        ns = max(3, int(hm // 3.2))
        def coin(k, z):
            a = a0 + (a1 - a0) * z / hm; sx, sy = [(-1, -1), (1, -1), (1, 1), (-1, 1)][k]
            return V3((sx * a, sy * a, z))
        if loin:
            for k in range(4): m.tube([coin(k, 0), coin(k, hm)], 0.12, 'ville_metal_sombre', n=3)
        else:
            for j in range(ns):
                z0, z1 = hm * j / ns, hm * (j + 1) / ns
                for k in range(4):
                    m.tube([coin(k, z0), coin(k, z1)], 0.09 * (1 - 0.5 * j / ns) + 0.03, 'ville_metal_sombre', n=4)
                    m.tube([coin(k, z1), coin((k + 1) % 4, z1)], 0.035, 'ville_metal_sombre', n=4)
                    m.tube([coin(k, z0), coin((k + 1) % 4, z1)], 0.03, 'ville_metal_sombre', n=3)
                    m.tube([coin((k + 1) % 4, z0), coin(k, z1)], 0.03, 'ville_metal_sombre', n=3)
            for zp in (hm * 0.45, hm * 0.75):   # plates-formes et paraboles
                a = a0 + (a1 - a0) * zp / hm + 0.5
                m.quad(V3((-a, -a, zp)), V3((a, -a, zp)), V3((a, a, zp)), V3((-a, a, zp)), 'ville_caillebotis', [(-a, -a), (a, -a), (a, a), (-a, a)])
                m.quad(V3((-a, a, zp - 0.01)), V3((a, a, zp - 0.01)), V3((a, -a, zp - 0.01)), V3((-a, -a, zp - 0.01)), 'ville_caillebotis', [(-a, a), (a, a), (a, -a), (-a, -a)])
                for k in range(r.randint(2, 4)):
                    ang = r.uniform(0, 2 * math.pi); rr = r.uniform(0.35, 0.6)
                    c = V3((math.cos(ang) * (a - 0.2), math.sin(ang) * (a - 0.2), zp + 0.9))
                    m.cyl(c, rr, 0.35, 'ville_plastique', n=8, axis='x' if abs(math.cos(ang)) > 0.7 else 'y', r2=rr * 0.7)
            for k in range(3): m.cyl((0, 0, hm + k * 0.1), 0.05, 4.0 - k, 'ville_metal_sombre', n=4, caps=False)
        for zb in (hm * 0.45, hm * 0.75, hm):   # balises (aussi au loin : silhouette de nuit)
            a = a0 + (a1 - a0) * zb / hm
            for k in range(4 if zb < hm else 1):
                c = coin(k, zb) if zb < hm else V3((0, 0, hm + 3.6))
                m.box(c.x - 0.14, c.y - 0.14, c.z, c.x + 0.14, c.y + 0.14, c.z + 0.3, 'ville_neon_rouge')
        if not loin: prises_toit(M, Wc, Dc, 0, r, 1 if Wc * Dc > 60 else 0, marge=0.8, exclus=[(0, 0, a0 + 0.5)])
        M.haut = hm + 4.0
        mods.append(M)
    sommet('toit', max(14.0, min(40.0, 2.2 * min(W, D))))
    if repere(W, D): sommet('toit_repere', 48.0)
    return mods

# ---------------------------------------------------------------- hôtel-capsule
@style(id='hotel', nom='Hôtel-capsule', quartier='bas', etage=2.6, rdc=4.5,
       emprises=[(12, 8), (8, 8), (16, 8), (20, 8), (12, 12), (16, 12), (20, 12)], etages=(3, 24), fenetres='ville_fenetre_mixte',
       teintes=['#f0ece4', '#e8e0f0', '#e0ecec', '#f0e4d8', '#e4e4e4', '#f0d8d8'], enseignes=1.6)
def hotel(W, D, loin, seed):
    """Façades longues (±Y) couvertes de bouts de capsules à hublots sur deux rangs par étage, pignons carrelés à colonne
    d'escalier vitrée et filet de néon ; hall vitré et distributeurs au rez-de-chaussée."""
    H, HR, pu, pod = 2.6, 4.5, 1.3, 1.16
    mods = []
    neon = ['ville_neon_rose', 'ville_neon_cyan', 'ville_neon_violet', 'ville_neon_ambre', 'ville_neon_vert'][seed % 5]
    # ---- hall
    M = Module('rdc', HR); r = random.Random(seed); m = M.m
    dalle(m, W, D, HR - 0.35, HR, 'ville_metal_sombre', debord=0.35)
    for fi, F in enumerate(facades(W, D)):
        if loin:
            m.quad(F.p(0, 0, 0), F.p(F.L, 0, 0), F.p(F.L, HR - 0.35, 0), F.p(0, HR - 0.35, 0), 'ville_carrelage')
            vitre(m, F, 0.5, F.L - 0.5, 0.3, 3.2, 0.02, 'ville_fenetre_boutique', M.fen); continue
        if fi == 0:   # hall vitré, portes coulissantes, distributeurs de part et d'autre
            dm = 1.0 if F.L >= 10 else 0.0
            uh0, uh1 = dm + 0.9 if dm else 0.6, F.L - (dm + 0.9 if dm else 0.6)
            mur_perce(m, F, 0, F.L, 0, HR - 0.35, [(uh0, uh1, 0.0, 3.3, 0.12)], 'ville_carrelage', pas=2, pasz=4)
            npn = int((uh1 - uh0) // 1.6) + 1
            for k in range(npn):
                vitre(m, F, uh0 + k * (uh1 - uh0) / npn, uh0 + (k + 1) * (uh1 - uh0) / npn, 0.0, 3.3, -0.12, 'ville_fenetre_boutique', M.fen)
                if k: uu = uh0 + k * (uh1 - uh0) / npn; boite_facade(m, F, uu - 0.04, uu + 0.04, 0, 3.3, -0.12, -0.04, 'ville_metal_sombre', skip=('bas', 'haut'))
            ligne(m, F.p(uh0, 3.45, 0.1), F.p(uh1, 3.45, 0.1), 0.07, neon)
            if dm:
                for ud in (0.1, F.L - 1.0):   # distributeurs : caisse, façade lumineuse, filet de néon
                    boite_facade(m, F, ud, ud + 0.85, 0, 1.9, 0, 0.75, 'ville_plastique', skip=('bas',))
                    m.quad(F.p(ud + 0.08, 0.9, 0.755), F.p(ud + 0.77, 0.9, 0.755), F.p(ud + 0.77, 1.8, 0.755), F.p(ud + 0.08, 1.8, 0.755), 'ville_neon_panneau')
                    ligne(m, F.p(ud + 0.05, 0.75, 0.77), F.p(ud + 0.8, 0.75, 0.77), 0.04, r.choice(['ville_neon_cyan', 'ville_neon_rose', 'ville_neon_vert']))
            M.pts.prise('enseigne_h', F.p(F.L / 2, HR - 0.6, 0.38), F.n, l=uh1 - uh0, h=0.8)
            M.pts.prise('auvent', F.p(F.L / 2, 3.6, 0.0), F.n, l=uh1 - uh0)
        elif fi == 2:
            n = max(1, int(round(F.L / 4))); b = F.L / n
            for i in range(n): boutique(M, F, i * b, (i + 1) * b, r, mur='ville_carrelage', z1=HR - 0.35, haut=3.0)
        else:
            mur_perce(m, F, 0, F.L, 0, HR - 0.35, [(F.L / 2 - 0.5, F.L / 2 + 0.5, 0, 2.2, 0.1)], 'ville_carrelage', pas=2, pasz=4)
            m.quad(F.p(F.L / 2 - 0.5, 0, -0.1), F.p(F.L / 2 + 0.5, 0, -0.1), F.p(F.L / 2 + 0.5, 2.2, -0.1), F.p(F.L / 2 - 0.5, 2.2, -0.1), 'ville_metal_peint')
        M.pts.prise('enseigne_v', F.p(0.4, HR + 0.3, 0.3), F.n, h=7)
        M.pts.prise('trottoir', F.p(r.uniform(0.9, F.L - 0.9), 0, 0.4), F.n, l=1.6)
        M.pts.prise('cables', F.p(F.L / 2, HR - 0.5, 0.37), F.n, l=F.L)
    for F in facades(W, D): M.pts.ancre(F.p(F.L / 2, HR - 0.35, 0.35), F.n)
    mods.append(M)
    # ---- étages de capsules
    for var in ('a', 'b'):
        M = Module('etage', H, var); r = random.Random(seed * 29 + ord(var)); m = M.m
        for fi, F in enumerate(facades(W, D)):
            if fi % 2 == 0:
                n = max(1, int((F.L - 0.5) // pu)); u_s = (F.L - n * pu) / 2 + pu / 2
                rows = (0.12 + pod / 2 + 0.02, 0.12 + pod * 1.5 + 0.1)
                ops = [(u_s + k * pu - pod / 2, u_s + k * pu + pod / 2, zc - pod / 2, zc + pod / 2, 0) for k in range(n) for zc in rows]
                if loin:
                    ops = [((o[0] + o[1]) / 2 - 0.34, (o[0] + o[1]) / 2 + 0.34, (o[2] + o[3]) / 2 - 0.34, (o[2] + o[3]) / 2 + 0.34, 0) for o in ops]
                mur_perce(m, F, 0, F.L, 0, H, ops, 'ville_plastique', pas=4, pasz=H)
                boite_facade(m, F, 0, F.L, 0, 0.12, 0, 0.1, 'ville_metal_sombre', skip=())
                for o in ops:
                    uc, zc = (o[0] + o[1]) / 2, (o[2] + o[3]) / 2
                    if loin:
                        vitre(m, F, o[0], o[1], o[2], o[3], -0.02, 'ville_fenetre_mixte', M.fen)
                        continue
                    kd = r.random()
                    if kd < 0.78:
                        hublot(M, F, uc, zc, pod - 0.04, 0.0, 'ville_plastique', 'ville_fenetre_mixte', r_in=0.37, prof=0.18)
                    else:   # capsule fermée : volet de tôle, ventilation
                        m.quad(F.p(o[0] + 0.02, o[2] + 0.02, -0.03), F.p(o[1] - 0.02, o[2] + 0.02, -0.03), F.p(o[1] - 0.02, o[3] - 0.02, -0.03), F.p(o[0] + 0.02, o[3] - 0.02, -0.03), 'ville_rideau',
                               [(0, 0), (pod, 0), (pod, pod), (0, pod)])
                    if r.random() < 0.08: M.pts.prise('clim', F.p(uc, zc - 0.55, 0.0), F.n)
                # cadre de la grille : montants entre colonnes
                if not loin:
                    for k in range(n + 1):
                        uu = u_s + (k - 0.5) * pu; boite_facade(m, F, uu - 0.05, uu + 0.05, 0.12, H, 0, 0.08, 'ville_metal_sombre', skip=('bas', 'haut'))
            else:   # pignons : carrelage, colonne d'escalier vitrée, filet de néon
                o = (F.L / 2 - 0.45, F.L / 2 + 0.45, 0.4, H - 0.3, 0.15)
                mur_perce(m, F, 0, F.L, 0, H, [o], 'ville_carrelage', pas=2, pasz=H)
                vitre(m, F, o[0], o[1], o[2], o[3], -0.15, 'ville_fenetre_divers', M.fen)
                ligne(m, F.p(0.12, 0, 0.08), F.p(0.12, H, 0.08), 0.07 if not loin else 0.12, neon)
                if not loin:
                    M.pts.prise('clim', F.p(F.L * 0.25, 0.9, 0.0), F.n)
                    M.pts.prise('tuyau', F.p(F.L - 0.5, 0, 0.0), F.n)
                    if var == 'a': M.pts.prise('enseigne_v', F.p(F.L - 0.3, 0.4, 0.2), F.n, h=H * 2)
            M.pts.ancre(F.p(F.L / 2, 0.12, 0.1), F.n)
        mods.append(M)
    # ---- toit : terrasse, citernes, grandes lettres vers la façade principale
    M = Module('toit', 1.0); r = random.Random(seed + 41); m = M.m
    toit_plat(M, W, D, 0, parapet=1.0, mat_par='ville_carrelage', loin=loin)
    ew, ed = min(3.0, W - 3), min(2.6, D - 3)
    edicule(M, W / 2 - ew / 2 - 0.6, D / 2 - ed / 2 - 0.6, ew, ed, 0, 2.5, mat='ville_carrelage')
    if not loin:
        F0 = facades(W, D)[0]
        M.pts.prise('enseigne_g', F0.p(F0.L / 2, 1.0, -0.6), F0.n, l=W * 0.85, h=2.6)
        prises_toit(M, W, D - 2, 0, r, 1 + int(W // 10), marge=1.2, exclus=[(W / 2 - ew / 2 - 0.6, D / 2 - ed / 2 - 0.6, 1.8)])
    M.haut = 3.6
    mods.append(M)
    return mods

# ---------------------------------------------------------------- centre commercial à écrans
@style(id='galerie', nom='Centre commercial à écrans', quartier='ville', etage=5.0, rdc=6.0,
       emprises=[(32, 20), (24, 16), (40, 24), (20, 12), (24, 12), (28, 16), (32, 24), (20, 16)], etages=(1, 6),
       fenetres='ville_fenetre_divers', teintes=['#e0e0e4', '#d8dce0', '#e4dcd4', '#d0d4dc', '#3a3e44'], enseignes=1.4)
def galerie(W, D, loin, seed):
    """Galerie marchande : vitrines sous bandeau et marquise vitrée au rez-de-chaussée, étages aveugles bardés d'écrans
    géants (prises « ecran ») ou vitrés (aires de restauration), filets de néon à chaque niveau, coupole vitrée."""
    H, HR = 5.0, 6.0; mods = []
    neons = ['ville_neon_cyan', 'ville_neon_rose', 'ville_neon_violet', 'ville_neon_bleu', 'ville_neon_ambre']
    n1, n2 = neons[seed % 5], neons[(seed + 2) % 5]
    M = Module('rdc', HR); r = random.Random(seed); m = M.m
    dalle(m, W, D, HR - 0.4, HR, 'ville_metal_sombre', debord=0.5)
    for fi, F in enumerate(facades(W, D)):
        n = max(1, int(round(F.L / 4))); b = F.L / n
        if loin:
            vitre(m, F, 0, F.L, 0, 4.2, 0, 'ville_fenetre_boutique', M.fen)
            m.quad(F.p(0, 4.2, 0), F.p(F.L, 4.2, 0), F.p(F.L, HR - 0.4, 0), F.p(0, HR - 0.4, 0), 'ville_metal_sombre')
            ligne(m, F.p(0, 4.2, 0.1), F.p(F.L, 4.2, 0.1), 0.14, n1); continue
        for i in range(n):
            u0, u1 = i * b, (i + 1) * b
            vitre(m, F, u0 + 0.05, u1 - 0.05, 0.25, 4.2, -0.3, 'ville_fenetre_boutique', M.fen)
            boite_facade(m, F, u0 - 0.08, u0 + 0.08, 0, 4.2, -0.3, 0.05, 'ville_metal_sombre', skip=('bas', 'haut'))
            if not (fi == 0 and abs((u0 + u1) / 2 - F.L / 2) < 5): M.pts.prise('enseigne_h', F.p((u0 + u1) / 2, 4.75, 0.06), F.n, l=b - 0.5, h=0.9)
        boite_facade(m, F, 0, F.L, 0, 0.25, -0.3, 0.02, 'ville_beton_clair', skip=('bas',))
        mur_perce(m, F, 0, F.L, 4.2, HR - 0.4, [], 'ville_metal_sombre', pas=4, pasz=2)
        m.quad(F.p(0, 4.2, -0.3), F.p(F.L, 4.2, -0.3), F.p(F.L, 4.2, 0), F.p(0, 4.2, 0), 'ville_metal_sombre')
        ligne(m, F.p(0, 4.18, 0.06), F.p(F.L, 4.18, 0.06), 0.06, n1)
        M.pts.prise('trottoir', F.p(r.uniform(1.0, F.L - 1.0), 0, 0.2), F.n, l=1.6)
        M.pts.prise('enseigne_v', F.p(0.5, HR + 0.6, 0.2), F.n, h=8)
        M.pts.ancre(F.p(F.L / 2, HR - 0.4, 0.5), F.n)
    if not loin:   # marquise vitrée inclinée sur l'entrée principale
        F0 = facades(W, D)[0]; mq = min(5.0, F0.L / 2 - 1)
        a, b2 = F0.p(F0.L / 2 - mq, 4.4, 0), F0.p(F0.L / 2 + mq, 4.4, 0)
        c, e2 = F0.p(F0.L / 2 + mq, 3.7, 3.5), F0.p(F0.L / 2 - mq, 3.7, 3.5)
        m.quad(e2, c, b2, a, 'ville_vitre_claire')   # vague 3 : verre transparent (double face côté page)
        for k in range(5):
            u = F0.L / 2 - mq + k * mq / 2
            m.tube([F0.p(u, 4.4, 0), F0.p(u, 3.7, 3.5)], 0.07, 'ville_metal_sombre', n=4)
        m.tube([F0.p(F0.L / 2 - mq, 3.7, 3.5), F0.p(F0.L / 2 + mq, 3.7, 3.5)], 0.09, 'ville_metal_sombre', n=4)
        ligne(m, F0.p(F0.L / 2 - mq, 3.6, 3.5), F0.p(F0.L / 2 + mq, 3.6, 3.5), 0.06, n2)
        M.pts.prise('enseigne_h', F0.p(F0.L / 2, 4.75, 0.06), F0.n, l=2 * mq, h=1.0)
    m.quad(V3((-W / 2, -D / 2, 0.02)), V3((W / 2, -D / 2, 0.02)), V3((W / 2, D / 2, 0.02)), V3((-W / 2, D / 2, 0.02)), 'ville_carrelage')
    mods.append(M)
    # ---- étages : (a) bardage aveugle et écrans géants, (b) façade vitrée et terrasse en caillebotis
    for var in ('a', 'b'):
        M = Module('etage', H, var); r = random.Random(seed * 31 + ord(var)); m = M.m
        for fi, F in enumerate(facades(W, D)):
            ligne(m, F.p(0, 0.2, 0.08), F.p(F.L, 0.2, 0.08), 0.08 if not loin else 0.15, n1 if var == 'a' else n2)
            boite_facade(m, F, 0, F.L, 0, 0.4, 0, 0.06, 'ville_metal_sombre', skip=())
            if var == 'a':
                mur_perce(m, F, 0, F.L, 0.4, H, [], r.choice(['ville_metal_peint', 'ville_tole_nervuree']), pas=4, pasz=H)
                if not loin:
                    nb = 2 if F.L >= 30 else 1
                    for k in range(nb):
                        uc = F.L * (k + 0.5) / nb
                        M.pts.prise('ecran', F.p(uc, 0.7, 0.06), F.n, l=min(F.L / nb - 1.5, 14.0), h=H - 1.1)
                    ligne(m, F.p(0.15, 0.4, 0.08), F.p(0.15, H, 0.08), 0.09, n2)   # filets d'angle
            else:
                nb = max(1, int(round(F.L / (4 if loin else 2)))); b = F.L / nb
                for i in range(nb):
                    vitre(m, F, i * b, (i + 1) * b, 0.4, H, -0.08, 'ville_fenetre_divers', M.fen)
                    if not loin: boite_facade(m, F, i * b - 0.05, i * b + 0.05, 0.4, H, -0.08, 0.06, 'ville_metal_sombre', skip=('bas', 'haut'))
                if not loin and fi == 0:   # terrasse de l'aire de restauration
                    m.quad(F.p(0, 0.42, 0), F.p(F.L, 0.42, 0), F.p(F.L, 0.42, 1.6), F.p(0, 0.42, 1.6), 'ville_caillebotis', [(0, 0), (F.L, 0), (F.L, 1.6), (0, 1.6)])
                    m.quad(F.p(0, 0.41, 1.6), F.p(F.L, 0.41, 1.6), F.p(F.L, 0.41, 0), F.p(0, 0.41, 0), 'ville_caillebotis', [(0, 1.6), (F.L, 1.6), (F.L, 0), (0, 0)])
                    grille_plane(m, F, 0, F.L, 0.42, 1.5, 1.6, 'ville_garde_corps')
                    M.pts.prise('enseigne_g', F.p(F.L / 2, 3.2, 0.05), F.n, l=F.L * 0.5, h=1.6)
                elif not loin and fi % 2 == 1:
                    M.pts.prise('ecran', F.p(F.L / 2, 0.7, 0.06), F.n, l=min(F.L - 2, 8.0), h=H - 1.1)
            M.pts.ancre(F.p(F.L / 2, 0.4, 0.06), F.n)
        if var == 'b': m.quad(V3((-W / 2 + 0.1, -D / 2 + 0.1, 0.4)), V3((W / 2 - 0.1, -D / 2 + 0.1, 0.4)), V3((W / 2 - 0.1, D / 2 - 0.1, 0.4)), V3((-W / 2 + 0.1, D / 2 - 0.1, 0.4)), 'ville_carrelage')
        mods.append(M)
    # ---- toit : coupole vitrée cerclée de néon, groupes froids, grande enseigne
    M = Module('toit', 0.0); r = random.Random(seed + 13); m = M.m
    toit_plat(M, W, D, 0, parapet=1.2, mat_par='ville_metal_sombre', loin=loin)
    rc = min(W, D) * 0.28
    m.cyl((-W * 0.12, 0, 0), rc, 1.2, 'ville_metal_sombre', n=16 if not loin else 8, caps=False)
    prof = ((rc, 1.2), (rc * 0.82, 2.4), (rc * 0.5, 3.3), (0.05, 3.8))
    for k, (z0, ra, rb) in enumerate(((1.2, rc, rc * 0.82), (2.4, rc * 0.82, rc * 0.5), (3.3, rc * 0.5, 0.05))):
        m.cyl((-W * 0.12, 0, z0), ra, (1.2, 0.9, 0.5)[k], 'ville_vitre_claire', n=16 if not loin else 8, caps=False, r2=rb)   # vague 3 : transparente
    # vague 3 : puits de lumière sous la coupole (plafond lumineux de l'atrium), visible à travers le verre ; nervures
    m.cyl((-W * 0.12, 0, 0.03), rc * 0.96, 0.02, 'ville_carrelage', n=16 if not loin else 8)
    m.cyl((-W * 0.12, 0, 0.05), rc * 0.45, 0.02, 'ville_neon_panneau', n=16 if not loin else 8)
    if not loin:
        for k in range(8):
            a = 2 * math.pi * k / 8
            m.tube([(-W * 0.12 + math.cos(a) * (rr + 0.04), math.sin(a) * (rr + 0.04), zz) for rr, zz in prof], 0.06, 'ville_metal_sombre', n=4)
    m.cyl((-W * 0.12, 0, 1.2), rc + 0.05, 0.08, n2, n=16 if not loin else 8, caps=False)
    if not loin:
        F0 = facades(W, D)[0]
        M.pts.prise('enseigne_g', F0.p(F0.L / 2, 1.2, -0.8), F0.n, l=W * 0.6, h=3.4)
        prises_toit(M, W, D, 0, r, 2 + int(W // 12), marge=2.0, exclus=[(-W * 0.12, 0, rc + 1.0)])
    M.haut = 4.0
    mods.append(M)
    return mods


def _fbox(F, u0, u1, z0, z1, d0, d1):
    """Pavé aligné sur une façade (u, z, d) → coordonnées min/max Blender (les façades sont alignées sur X ou Y)."""
    ps = [F.p(u, z, d) for u in (u0, u1) for z in (z0, z1) for d in (d0, d1)]
    return (min(p.x for p in ps), min(p.y for p in ps), min(p.z for p in ps), max(p.x for p in ps), max(p.y for p in ps), max(p.z for p in ps))

# ================================================================ vague 3 : toits des tours repères (rôle toit_repere)
def repere(W, D): return min(W, D) >= REPERE_MIN

def couronne_corpo(W, D, loin, seed, neon):
    """Couronne de tour repère : écran de verre de 7 m, lanterne vitrée de 12 m en retrait, flèche de 18 m à anneaux de néon."""
    M = Module('toit_repere', 0.0); r = random.Random(seed + 8); m = M.m
    m.quad(V3((-W / 2, -D / 2, 0)), V3((W / 2, -D / 2, 0)), V3((W / 2, D / 2, 0)), V3((-W / 2, D / 2, 0)), 'ville_bitume')
    hc = 7.0
    for F in facades(W, D):   # écran de verre ajouré (comme le toit courant, plus haut), emplacements d'enseignes géantes
        n = max(1, int(round(F.L / 2.5)))
        for i in range(n):
            a0, a1 = i * F.L / n + 0.1, (i + 1) * F.L / n - 0.1
            m.quad(F.p(a0, 0, 0), F.p(a1, 0, 0), F.p(a1, hc, 0), F.p(a0, hc, 0), 'ville_vitre')
            m.quad(F.p(a1, 0, -0.02), F.p(a0, 0, -0.02), F.p(a0, hc, -0.02), F.p(a1, hc, -0.02), 'ville_vitre')
            if not loin: boite_facade(m, F, a0 - 0.2, a0, 0, hc + 0.3, -0.2, 0.2, 'ville_metal_sombre', skip=('bas',))
        ligne(m, F.p(0, hc + 0.3, 0.1), F.p(F.L, hc + 0.3, 0.1), 0.3 if not loin else 0.4, neon)
        if not loin: M.pts.prise('enseigne_g', F.p(F.L / 2, 0.3, 0.25), F.n, l=F.L * 0.8, h=hc - 0.6)
    lw, ld, hl, et = W * 0.5, D * 0.5, 12.6, 4.2
    for F in facades(lw, ld):   # lanterne : trois niveaux de bureaux vitrés, arêtes de néon
        n = max(1, int(round(F.L / 2.2)))
        for k in range(3):
            z0 = k * et
            m.quad(F.p(0, z0, 0), F.p(F.L, z0, 0), F.p(F.L, z0 + 0.9, 0), F.p(0, z0 + 0.9, 0), 'ville_vitre')
            for i in range(n if not loin else 1):
                b = F.L / (n if not loin else 1)
                vitre(m, F, i * b, (i + 1) * b, z0 + 0.9, z0 + et, -0.03, 'ville_fenetre_bureau', M.fen)
        ligne(m, F.p(0, 0, 0.15), F.p(0, hl, 0.15), 0.3 if not loin else 0.4, neon)
        ligne(m, F.p(0, hl + 0.3, 0.3), F.p(F.L, hl + 0.3, 0.3), 0.6, neon)   # bandeau lumineux au sommet de la lanterne
    m.box(-lw / 2, -ld / 2, hl, lw / 2, ld / 2, hl + 0.6, 'ville_metal_sombre', skip=('bas',))
    zf, hf, rf = hl + 0.6, 18.0, min(lw, ld) * 0.12
    m.cyl((0, 0, zf), rf * 1.6, 2.4, 'ville_metal_sombre', n=8, r2=rf)
    m.cyl((0, 0, zf + 2.4), rf, hf, 'ville_metal_sombre', n=8 if not loin else 6, caps=False, r2=0.12)
    for k in range(5 if not loin else 3):   # anneaux de néon le long de la flèche
        zk = 3.5 + k * (hf - 4) / (5 if not loin else 3); rk = rf + (0.12 - rf) * zk / hf + 0.12
        m.cyl((0, 0, zf + 2.4 + zk), rk + 0.1, 0.6, neon, n=8 if not loin else 6)
    m.box(-0.2, -0.2, zf + 2.4 + hf, 0.2, 0.2, zf + 2.4 + hf + 0.5, 'ville_neon_rouge')   # balises
    for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
        m.box(sx * lw / 2 - 0.15, sy * ld / 2 - 0.15, hl + 0.6, sx * lw / 2 + 0.15, sy * ld / 2 + 0.15, hl + 0.9, 'ville_neon_rouge')
    if not loin: prises_toit(M, W, D, 0, r, 4, marge=2.0, exclus=[(0, 0, max(lw, ld) / 2 + 1.2)])
    M.haut = zf + 2.4 + hf + 0.5
    return M

def fleche_pagode(W, D, loin, seed, toitm):
    """Toit de pagode repère : deux étages en retrait à avant-toits néon, pavillon, épi (sōrin) de 14 m à neuf anneaux."""
    M = Module('toit_repere', 0.0); m = M.m
    Wi, Di = W - 2.0, D - 2.0; z = 0.0; h = 3.6
    for k, f in enumerate((0.7, 0.48)):
        w, d = Wi * f, Di * f
        neon = NEONS_PAGODE[(seed + k + 2) % 5]
        for F in facades(w, d):
            n = max(1, int(round(F.L / 2.6))); b = F.L / n
            m.quad(F.p(0, z, 0), F.p(F.L, z, 0), F.p(F.L, z + h, 0), F.p(0, z + h, 0), 'ville_enduit')
            for i in range(n):
                vitre(m, F, i * b + 0.45, (i + 1) * b - 0.45, z + 0.9, z + 2.8, 0.03, 'ville_fenetre_divers', M.fen)
            if not loin:
                boite_facade(m, F, -0.2, 0.2, z, z + h, -0.2, 0.2, 'ville_bois_laque', skip=('bas', 'haut'))
                M.pts.prise('enseigne_v', F.p(0.5, z + 0.4, 0.6), F.n, h=3.2)
        dalle(m, w, d, z + h - 0.3, z + h, 'ville_bois_laque', debord=0.2)
        avant_toit(M, w + 0.4, d + 0.4, z + h - 0.3, 1.3, 0.7, neon, toitm, loin)
        z += h
    w, d = Wi * 0.48 / 2 + 0.6, Di * 0.48 / 2 + 0.6; hp = min(w, d) * 1.1
    apex = V3((0, 0, z + hp)); base = [V3((-w, -d, z)), V3((w, -d, z)), V3((w, d, z)), V3((-w, d, z))]
    for i in range(4): m.face([base[i], base[(i + 1) % 4], apex], toitm)
    m.face(list(reversed(base)), 'ville_bois_laque')
    zs, hs = z + hp - 0.6, 14.0
    m.cyl((0, 0, zs), 0.3, hs, 'ville_metal_peint', n=6, r2=0.08)
    na = 9 if not loin else 5
    for k in range(na):
        m.cyl((0, 0, zs + 1.6 + k * 9.0 / na), 1.15 - k * 0.07 * 9 / na, 0.16, NEONS_PAGODE[(seed + k) % 5], n=10 if not loin else 6)
    m.cyl((0, 0, zs + hs), 0.45, 0.9, 'ville_neon_ambre', n=8 if not loin else 5, r2=0.1)
    M.haut = zs + hs + 0.9
    return M

# ================================================================ pilote « ville de métal et de verre » (secteur Ville)
#  Trois styles pour remplacer le béton et la brique du secteur Ville : tour en mur-rideau (verre), tour à exosquelette
#  en treillis diagonal (exo), immeuble à bardage d'aluminium et bandes vitrées (lames). Verre à couche réfléchissante
#  (ville_fenetre_rideau : reflet de l'anneau capturé par la page, pièces derrière, allumées la nuit), allèges émaillées,
#  aluminium brossé clair et graphite ; arêtes chanfreinées (meta chanfrein) pour que le métal accroche la lumière.
#  Cyberpunk par la nuit : filets de LED aux angles et le long des diagonales, enseignes géantes (prises).
EMPR_TOUR = [(20, 20), (24, 20), (28, 24), (12, 8), (16, 8), (16, 12), (20, 12), (20, 16), (24, 12), (28, 16), (32, 24), (8, 8),
             (24, 24), (28, 28), (32, 12), (40, 16), (40, 32), (40, 40), (32, 20), (36, 24)]
EMPR_VERRE = EMPR_TOUR + [(32, 28), (36, 28), (32, 32), (36, 32)]   # grandes parcelles du centre (et leurs tours repères)
GLASS, ALLEGE, ALU, ALUS, GRANIT = 'ville_fenetre_rideau', 'ville_allege', 'ville_alu', 'ville_alu_sombre', 'ville_granit'

def barre(m, F, ua, za, ub, zb, w, d0, d1, mat):
    """Barre de section w × (d1 − d0) dans le plan de la façade, de (ua, za) à (ub, zb) (diagonales, contreventements)."""
    du, dz = ub - ua, zb - za; L = math.hypot(du, dz)
    if L < 1e-6: return
    nu, nz = -dz / L * w / 2, du / L * w / 2
    A = [(ua + nu, za + nz), (ub + nu, zb + nz), (ub - nu, zb - nz), (ua - nu, za - nz)]
    P = lambda q, d: F.p(q[0], q[1], d)
    m.quad(P(A[3], d1), P(A[2], d1), P(A[1], d1), P(A[0], d1), mat, [(0, 0), (L, 0), (L, w), (0, w)])           # face avant
    for i in range(4):                                                                                             # flancs
        a, b = A[i], A[(i + 1) % 4]; l = math.hypot(b[0] - a[0], b[1] - a[1])
        if i % 2 == 1: continue   # bouts : cachés dans les nœuds
        m.quad(P(a, d0), P(b, d0), P(b, d1), P(a, d1), mat, [(0, 0), (l, 0), (l, d1 - d0), (0, d1 - d0)])

def mur_rideau(M, F, z0, H, var, loin, alu=ALU, pas=1.5, allege=1.0, d=0.0):
    """Mur-rideau d'un étage : allège émaillée, vision (une vitre de l'atlas par trame), meneaux à capot, traverses."""
    m = M.m
    if loin:
        k = max(1, int(round(F.L / 4.5))); bb = F.L / k
        for i in range(k):
            m.quad(F.p(i * bb, z0, d), F.p((i + 1) * bb, z0, d), F.p((i + 1) * bb, z0 + allege, d), F.p(i * bb, z0 + allege, d), ALLEGE)
            vitre(m, F, i * bb, (i + 1) * bb, z0 + allege, z0 + H, d, GLASS, M.fen)
        return
    n = max(1, int(round(F.L / pas))); b = F.L / n
    for i in range(n):
        u0, u1 = i * b, (i + 1) * b
        m.quad(F.p(u0, z0, d - 0.03), F.p(u1, z0, d - 0.03), F.p(u1, z0 + allege, d - 0.03), F.p(u0, z0 + allege, d - 0.03), ALLEGE)
        vitre(m, F, u0, u1, z0 + allege, z0 + H, d - 0.03, GLASS, M.fen)
        if i: boite_facade(m, F, u0 - 0.035, u0 + 0.035, z0, z0 + H, d - 0.03, d + 0.15, alu, skip=('bas', 'haut'))
        if var == 'c' and i and i % 2 == 0:   # ailettes verticales profondes, une trame sur deux
            boite_facade(m, F, u0 - 0.03, u0 + 0.03, z0, z0 + H, d + 0.15, d + 0.6, ALUS, skip=('bas', 'haut'))
    boite_facade(m, F, 0, F.L, z0, z0 + 0.08, d - 0.03, d + 0.1, alu, skip=('bas',))                       # nez de dalle
    boite_facade(m, F, 0, F.L, z0 + allege - 0.03, z0 + allege + 0.03, d - 0.03, d + 0.07, alu, skip=('bas',))   # pied de vision
    if var == 'b':   # brise-soleil horizontal en haut de la vision, sur consoles
        boite_facade(m, F, 0, F.L, z0 + H - 0.42, z0 + H - 0.36, d + 0.15, d + 0.85, alu, skip=())
        for k in range(1, max(2, int(F.L // 4.5))):
            u = k * F.L / max(2, int(F.L // 4.5))
            boite_facade(m, F, u - 0.03, u + 0.03, z0 + H - 0.62, z0 + H - 0.36, d + 0.15, d + 0.8, ALUS, skip=('haut',))

def coin_led(M, F, z0, H, neon, loin):
    """Arête de façade : poteau graphite et filet de LED vertical (repère de nuit)."""
    boite_facade(M.m, F, -0.18, 0.18, z0, z0 + H, -0.18, 0.18, ALUS, skip=('bas', 'haut'))
    if neon and not loin: ligne(M.m, F.p(0, z0, 0.2), F.p(0, z0 + H, 0.2), 0.05, neon)

def hall_vitre(M, W, D, HR, r, loin, neon, retrait=1.5):
    """Rez-de-chaussée : hall vitré double hauteur en retrait, colonnes rondes, socle de granit, marquise et néon."""
    m = M.m
    dalle(m, W, D, HR - 0.6, HR, ALUS, debord=0.0)
    for F in facades(W, D, retrait):
        n = max(1, int(round(F.L / 3))); b = F.L / n
        if loin:
            vitre(m, F, 0, F.L, 0, HR - 0.6, 0, 'ville_fenetre_boutique', M.fen); continue
        for i in range(n):
            vitre(m, F, i * b, (i + 1) * b, 0.25, HR - 0.6, -0.02, 'ville_fenetre_boutique', M.fen)
            boite_facade(m, F, i * b - 0.05, i * b + 0.05, 0, HR - 0.6, -0.02, 0.12, ALU, skip=('bas', 'haut'))
        boite_facade(m, F, 0, F.L, 3.2, 3.28, -0.02, 0.1, ALU, skip=('bas',))
        boite_facade(m, F, 0, F.L, 0, 0.25, -0.02, 0.15, GRANIT, skip=('bas',))
    m.quad(V3((-W / 2, -D / 2, HR - 0.6)), V3((W / 2, -D / 2, HR - 0.6)), V3((W / 2, D / 2, HR - 0.6)), V3((-W / 2, D / 2, HR - 0.6)), ALUS)   # sous-face
    for F in facades(W, D):
        coin_led(M, F, 0, HR, None, loin)
        if loin: continue
        k = max(1, int(round(F.L / 6)))
        for i in range(1, k):
            c = F.p(i * F.L / k, 0, -retrait / 2)
            m.cyl((c.x, c.y, 0), 0.32, HR - 0.6, ALUS, n=10, caps=False)
        M.pts.prise('enseigne_v', F.p(0.9, HR + 0.4, 0.2), F.n, h=8)
    F0 = facades(W, D)[0]
    if not loin:   # marquise métal et verre, néon sous la rive
        mq = min(5.0, F0.L / 2 - 1.0); pr = min(3.5, D * 0.3)
        boite_facade(m, F0, F0.L / 2 - mq, F0.L / 2 + mq, 4.3, 4.55, 0, pr, ALUS, skip=())
        ligne(m, F0.p(F0.L / 2 - mq + 0.1, 4.28, pr - 0.1), F0.p(F0.L / 2 + mq - 0.1, 4.28, pr - 0.1), 0.05, neon)
        M.pts.prise('enseigne_h', F0.p(F0.L / 2, 4.9, pr), F0.n, l=2 * mq - 1.0, h=1.0)
    for F in facades(W, D): M.pts.ancre(F.p(F.L / 2, HR - 0.6, 0), F.n)

def etage_technique(M, W, D, H, neon, loin):
    """Étage technique : persiennes graphite à lames horizontales en retrait, filet de LED au sommet."""
    m = M.m
    for F in facades(W, D):
        m.quad(F.p(0, 0, -0.5), F.p(F.L, 0, -0.5), F.p(F.L, H, -0.5), F.p(0, H, -0.5), ALUS)
        if not loin:
            for k in range(int(H / 0.35)):
                z = 0.25 + k * 0.35
                m.quad(F.p(0, z, -0.45), F.p(F.L, z, -0.45), F.p(F.L, z + 0.2, -0.25), F.p(0, z + 0.2, -0.25), ALU)
        boite_facade(m, F, 0, F.L, 0, 0.1, -0.5, 0.1, ALU, skip=('bas',))
        ligne(m, F.p(0, H - 0.1, 0.12), F.p(F.L, H - 0.1, 0.12), 0.07 if not loin else 0.14, neon)
        coin_led(M, F, 0, H, None, loin)
        if not loin: M.pts.prise('enseigne_g', F.p(F.L / 2, 0.4, 0.15), F.n, l=F.L * 0.75, h=H - 0.6)
        M.pts.ancre(F.p(F.L / 2, 0.1, 0.1), F.n)
    m.quad(V3((-W / 2 + 0.5, -D / 2 + 0.5, H)), V3((W / 2 - 0.5, -D / 2 + 0.5, H)), V3((W / 2 - 0.5, D / 2 - 0.5, H)), V3((-W / 2 + 0.5, D / 2 - 0.5, H)), 'ville_bitume')

def couronne_verre(M, W, D, r, loin, neon, hc=4.0):
    """Toit : écran de verre émaillé sur ossature, nacelle de nettoyage sur rails, mât à feux rouges, équipements."""
    m = M.m
    m.quad(V3((-W / 2, -D / 2, 0)), V3((W / 2, -D / 2, 0)), V3((W / 2, D / 2, 0)), V3((-W / 2, D / 2, 0)), 'ville_bitume')
    for F in facades(W, D):
        m.quad(F.p(0, 0, 0), F.p(F.L, 0, 0), F.p(F.L, hc, 0), F.p(0, hc, 0), ALLEGE)
        m.quad(F.p(F.L, 0, -0.03), F.p(0, 0, -0.03), F.p(0, hc, -0.03), F.p(F.L, hc, -0.03), ALUS)
        boite_facade(m, F, 0, F.L, hc, hc + 0.25, -0.2, 0.12, ALU, skip=())
        if not loin:
            n = max(1, int(round(F.L / 3)))
            for i in range(1, n): boite_facade(m, F, i * F.L / n - 0.04, i * F.L / n + 0.04, 0, hc, -0.03, 0.12, ALU, skip=('bas', 'haut'))
            ligne(m, F.p(0, hc + 0.3, 0.05), F.p(F.L, hc + 0.3, 0.05), 0.05, neon)
            M.pts.prise('enseigne_g', F.p(F.L / 2, 0.4, 0.2), F.n, l=F.L * 0.8, h=hc - 0.8)
        coin_led(M, F, 0, hc + 0.25, None, loin)
    ew, ed = max(2.5, min(7, W - 8)), max(2.0, min(5, D - 6))
    edicule(M, 0, 0, ew, ed, 0, 3.2, mat=ALUS, toit='ville_bitume', porte=False)
    if not loin:
        if W >= 16:   # nacelle de nettoyage des façades : deux rails, portique
            for y in (-D / 2 + 1.2, D / 2 - 1.2): m.box(-W / 2 + 1, y - 0.1, 0, W / 2 - 1, y + 0.1, 0.25, ALUS)
            x = r.uniform(-W / 4, W / 4)
            for y in (-D / 2 + 1.2, D / 2 - 1.2): m.box(x - 0.6, y - 0.4, 0.25, x + 0.6, y + 0.4, 2.6, ALU)
            m.box(x - 0.5, -D / 2 + 0.6, 2.6, x + 0.5, D / 2 - 0.6, 3.3, ALU)
        h = 10 + r.random() * 12
        m.cyl((ew / 2 - 0.8, 0, 3.2), 0.3, h, ALUS, n=8, r2=0.12)
        for k in range(3): ligne(m, (ew / 2 - 0.8, 0.2, 5 + k * h / 3.5), (ew / 2 - 0.8, 0.2, 5.5 + k * h / 3.5), 0.12, 'ville_neon_rouge')
        prises_toit(M, W, D, 0, r, 3 if W * D >= 300 else 1, marge=2.5, exclus=[(0, 0, max(ew, ed) / 2 + 0.5)])
    M.haut = hc + 0.3

# ---------------------------------------------------------------- tour de verre (mur-rideau)
@style(id='verre', nom='Tour de verre', quartier='ville', etage=4.0, rdc=6.5, emprises=EMPR_VERRE, etages=(6, 44), fenetres=GLASS,
       repere=44, chanfrein=0.03,
       teintes=['#a9c2d4', '#a6c8bc', '#cbb898', '#c4c8cc', '#8f9cbc', '#b8b0c8'], enseignes=1.2)
def verre(W, D, loin, seed):
    H, HR = 4.0, 6.5; mods = []
    neon = ['ville_neon_cyan', 'ville_neon_blanc', 'ville_neon_violet', 'ville_neon_bleu'][seed % 4]
    M = Module('rdc', HR); hall_vitre(M, W, D, HR, random.Random(seed), loin, neon); mods.append(M)
    for var in ('a', 'b', 'c'):
        M = Module('etage', H, var)
        for F in facades(W, D):
            mur_rideau(M, F, 0, H, var, loin)
            coin_led(M, F, 0, H, None, loin)
            M.pts.ancre(F.p(F.L / 2, 0, 0.2), F.n)
            if var == 'a' and not loin: M.pts.prise('enseigne_v', F.p(1.0, 0.5, 0.3), F.n, h=H * 3)
        mods.append(M)
    M = Module('trans', H); etage_technique(M, W, D, H, neon, loin); mods.append(M)
    M = Module('toit', 0.0); couronne_verre(M, W, D, random.Random(seed + 5), loin, neon); mods.append(M)
    if repere(W, D): mods.append(couronne_corpo(W, D, loin, seed, neon))
    return mods

# ---------------------------------------------------------------- tour à exosquelette (treillis diagonal)
#  Un module d'étage = deux niveaux (8,4 m) : un losange complet du treillis par travée, nœuds aux croisements ;
#  le mur-rideau est en retrait de 0,9 m derrière la structure ; un filet de LED suit chaque diagonale (la nuit).
@style(id='exo', nom='Tour à exosquelette', quartier='ville', etage=8.4, rdc=8.4, emprises=EMPR_TOUR, etages=(3, 20), fenetres=GLASS,
       chanfrein=0.04,
       teintes=['#c4c8cc', '#a9c2d4', '#8f9cbc', '#c8c0b0', '#a0b0a8'], enseignes=1.0)
def exo(W, D, loin, seed):
    H, HR, h1 = 8.4, 8.4, 4.2; mods = []
    neon = ['ville_neon_cyan', 'ville_neon_rose', 'ville_neon_violet', 'ville_neon_ambre'][seed % 4]
    rec = 0.9
    def treillis(M, F, z0, Hh, loin, led):
        m = M.m; k = max(1, int(round(F.L / 8))); w = F.L / k; e = 0.55 if not loin else 0.7
        zm = z0 + Hh / 2
        for i in range(k):
            u0, um, u1 = i * w, i * w + w / 2, (i + 1) * w
            # un X par travée et par module : Λ dans le niveau bas, V dans le niveau haut ; empilés, ils font les losanges
            for (a, za, b, zb) in ((u0, z0, um, zm), (u1, z0, um, zm), (um, zm, u0, z0 + Hh), (um, zm, u1, z0 + Hh)):
                barre(m, F, a, za, b, zb, e, 0.0, 0.5, ALUS)
                if led: barre(m, F, a, za, b, zb, 0.04, 0.5, 0.54, neon)   # filet fin : discret de jour
            boite_facade(m, F, um - 0.5, um + 0.5, zm - 0.5, zm + 0.5, -0.05, 0.6, ALUS, skip=())
        for i in range(k + 1):
            boite_facade(m, F, i * w - 0.5, i * w + 0.5, z0 - 0.5, z0 + 0.5, -0.05, 0.6, ALUS, skip=())
    # rez-de-chaussée : hall vitré, le treillis descend jusqu'au sol (pieds en V)
    M = Module('rdc', HR); r = random.Random(seed)
    hall_vitre(M, W, D, 6.5, r, loin, neon, retrait=2.0)
    for F in facades(W, D):
        if not loin:
            for z in (6.5,): boite_facade(M.m, F, 0, F.L, z - 0.1, z + 0.1, -2.0, -rec, ALUS, skip=())
        mur_rideau(M, F, 6.5, HR - 6.5, 'a', loin, alu=ALUS, allege=0.6, d=-rec)
        treillis(M, F, 0, HR, loin, False)
    mods.append(M)
    for var in ('a',):
        M = Module('etage', H, var)
        for F in facades(W, D):
            mur_rideau(M, F, 0, h1, 'a', loin, alu=ALUS, d=-rec, pas=1.75)
            mur_rideau(M, F, h1, h1, 'a', loin, alu=ALUS, d=-rec, pas=1.75)
            if not loin:
                for z in (0.0, h1): boite_facade(M.m, F, 0, F.L, z - 0.12, z + 0.12, -rec, -0.05, ALU, skip=())   # nez de dalle
            treillis(M, F, 0, H, loin, not loin)
            M.pts.ancre(F.p(F.L / 2, h1, 0.6), F.n)
        mods.append(M)
    M = Module('toit', 0.0); couronne_verre(M, W, D, random.Random(seed + 5), loin, neon, hc=4.4)
    for F in facades(W, D):   # le treillis dépasse en couronne ajourée
        k = max(1, int(round(F.L / 8))); w = F.L / k
        for i in range(k):
            for (a, b) in ((i * w, i * w + w / 2), ((i + 1) * w, i * w + w / 2)):
                barre(M.m, F, a, 0, b, 6.0, 0.5, 0.0, 0.45, ALUS)
                if not loin: barre(M.m, F, a, 0, b, 6.0, 0.04, 0.45, 0.49, neon)
    M.haut = 6.0; mods.append(M)
    return mods

# ---------------------------------------------------------------- immeuble à bardage d'aluminium (bandes vitrées)
#  Cassettes d'aluminium à joints creux (chaque cassette un peu saillante), bandes vitrées filantes, variante à filets de
#  LED verticaux et variante à brise-soleil ; rez-de-chaussée commerçant (boutiques, enseignes) sur socle graphite.
@style(id='lames', nom='Immeuble à bardage métallique', quartier='ville', etage=3.6, rdc=5.0,
       emprises=[(12, 12), (16, 12), (20, 12), (8, 8), (12, 8), (16, 8), (20, 8), (24, 8), (16, 16), (20, 16), (24, 16), (28, 8),
                 (28, 12), (28, 20), (32, 8), (32, 12), (40, 8), (40, 20), (24, 12), (32, 16), (36, 8), (36, 12), (40, 12), (28, 16),
                 (24, 20), (32, 20), (36, 16), (36, 20)],
       etages=(2, 26), fenetres=GLASS, chanfrein=0.02,
       teintes=['#c8ccd0', '#b8a890', '#8a9098', '#d4ccbc', '#9aa4ac', '#c0b8c8'], enseignes=1.5)
def lames(W, D, loin, seed):
    H, HR = 3.6, 5.0; mods = []
    neon = ['ville_neon_rose', 'ville_neon_cyan', 'ville_neon_ambre', 'ville_neon_vert', 'ville_neon_violet'][seed % 5]
    M = Module('rdc', HR); r = random.Random(seed)
    vitrines_alu(M, W, D, HR, r, loin, neon, z1=HR - 0.4, hv=3.2, baie=4.2, debord=0.3)
    mods.append(M)
    for var in ('a', 'b', 'c'):
        M = Module('etage', H, var); m = M.m; r = random.Random(seed * 7 + ord(var))
        for F in facades(W, D):
            if loin:
                m.quad(F.p(0, 0, 0), F.p(F.L, 0, 0), F.p(F.L, 1.0, 0), F.p(0, 1.0, 0), ALU)
                m.quad(F.p(0, 3.1, 0), F.p(F.L, 3.1, 0), F.p(F.L, H, 0), F.p(0, H, 0), ALU)
                k = max(1, int(round(F.L / 4))); bb = F.L / k
                for i in range(k): vitre(m, F, i * bb, (i + 1) * bb, 1.0, 3.1, -0.05, GLASS, M.fen)
            else:
                k = max(1, int(round(F.L / 1.8))); bb = F.L / k
                for i in range(k):   # cassettes à joint creux (trame des meneaux, 1,8 m) : allège et bandeau
                    for (z0, z1) in ((0.02, 0.98), (3.12, H - 0.02)):
                        boite_facade(m, F, i * bb + 0.012, (i + 1) * bb - 0.012, z0, z1, -0.02, 0.05, ALU, skip=('bas', 'haut') if z0 > 3 else ('bas',))
                m.quad(F.p(0, 0, -0.02), F.p(F.L, 0, -0.02), F.p(F.L, H, -0.02), F.p(0, H, -0.02), ALUS)   # fond des joints
                n = max(1, int(round(F.L / 1.8))); b = F.L / n
                for i in range(n):
                    vitre(m, F, i * b, (i + 1) * b, 1.0, 3.1, -0.06, GLASS, M.fen)
                    if i: boite_facade(m, F, i * b - 0.03, i * b + 0.03, 1.0, 3.1, -0.06, 0.04, ALUS, skip=('bas', 'haut'))
                boite_facade(m, F, 0, F.L, 0.96, 1.02, -0.06, 0.1, ALUS, skip=())   # appui filant
                if var == 'b':   # filets de LED verticaux réguliers
                    for i in range(1, max(2, int(F.L // 6))):
                        u = i * F.L / max(2, int(F.L // 6))
                        boite_facade(m, F, u - 0.04, u + 0.04, 0, H, 0.05, 0.12, neon, skip=('bas', 'haut'))
                if var == 'c':   # brise-soleil à lames verticales orientées devant la bande vitrée
                    for i in range(int(F.L / 0.6)):
                        u = (i + 0.5) * F.L / int(F.L / 0.6)
                        m.quad(F.p(u - 0.12, 1.0, 0.1), F.p(u + 0.12, 1.0, 0.35), F.p(u + 0.12, 3.1, 0.35), F.p(u - 0.12, 3.1, 0.1), ALU)
                if var == 'a' and r.random() < 0.7: M.pts.prise('clim', F.p(r.uniform(1, F.L - 1), 0.4, 0.06), F.n)
            coin_led(M, F, 0, H, None, loin)
            M.pts.ancre(F.p(F.L / 2, 0, 0.1), F.n)
            if not loin and var != 'c': M.pts.prise('enseigne_v', F.p(0.6, 0.3, 0.2), F.n, h=H * 2)
        mods.append(M)
    M = Module('toit', 0.0); r = random.Random(seed + 9)
    toit_plat(M, W, D, 0, mat_par=ALU, parapet=1.2, ep=0.3, loin=loin)
    for F in facades(W, D):
        if not loin: ligne(M.m, F.p(0, 1.25, 0.03), F.p(F.L, 1.25, 0.03), 0.04, neon)
    edicule(M, -W / 4 if W > 12 else 0, 0, 2.6, 2.6, 0, 2.8, mat=ALUS)
    if not loin: prises_toit(M, W, D, 0, r, 3 if W * D >= 200 else 1, marge=2.0, exclus=[(-W / 4 if W > 12 else 0, 0, 2.2)])
    M.haut = 1.2; mods.append(M)
    return mods

# ---------------------------------------------------------------- rez-de-chaussée commerçant métal et verre
#  Remplace les anciennes boutiques (rdc_boutiques, murs sales) dans le secteur Ville : piles et socles de granit,
#  vitrines à cadres d'aluminium (meneau, appui, traverse d'imposte, imposte en verre émaillé), portes vitrées à bâton de
#  maréchal, bandeau graphite des enseignes (prises enseigne_h), auvents métalliques sur tirants, filet de LED sous la rive.
NEONS_V = ['ville_neon_cyan', 'ville_neon_rose', 'ville_neon_violet', 'ville_neon_ambre', 'ville_neon_blanc', 'ville_neon_bleu']

def vitrines_alu(M, W, D, HR, r, loin, neon, z1=None, hv=3.0, baie=4.2, plages=None, debord=0.25, ancres=True):
    """Rez-de-chaussée commerçant : z1 = sous-face de la dalle, hv = haut des vitrines ; plages {façade: [(u0, u1), …]}
    limite les vitrines à des parties de façade (le reste est laissé à l'appelant)."""
    m = M.m; z1 = z1 or HR - 0.4
    dalle(m, W, D, z1, HR, ALUS, debord=debord)
    for fi, F in enumerate(facades(W, D)):
      for (ua, ub) in (plages or {}).get(fi, [(0.0, F.L)]):
        if ub - ua < 1.5: continue
        n = max(1, int(round((ub - ua) / baie))); b = (ub - ua) / n
        if loin:
            m.quad(F.p(ua, 0, 0), F.p(ub, 0, 0), F.p(ub, 0.45, 0), F.p(ua, 0.45, 0), GRANIT)
            for i in range(n): vitre(m, F, ua + i * b, ua + (i + 1) * b, 0.45, hv, -0.12, 'ville_fenetre_boutique', M.fen)
            m.quad(F.p(ua, hv, 0), F.p(ub, hv, 0), F.p(ub, z1, 0), F.p(ua, z1, 0), ALUS)
            m.quad(F.p(ua, hv + 0.3, 1.3), F.p(ub, hv + 0.3, 1.3), F.p(ub, hv + 0.3, 0), F.p(ua, hv + 0.3, 0), ALUS)   # auvents
            continue
        auvent = r.random() < 0.75                     # auvent filant sur la façade, sinon un auvent par baie au hasard
        for i in range(n):
            u0, u1 = ua + i * b, ua + (i + 1) * b
            a0, a1 = u0 + 0.22, u1 - 0.22               # tableau entre les piles de granit
            porte = (b > 3.2) and r.random() < 0.4
            pu0, pu1 = ((a0 + a1) / 2 - 0.9, (a0 + a1) / 2 + 0.9) if porte else (a1, a1)
            for s0, s1 in ((a0, pu0), (pu1, a1)):     # socles de granit et vitrines de part et d'autre de la porte
                if s1 - s0 < 0.3: continue
                boite_facade(m, F, s0, s1, 0, 0.5, -0.22, -0.04, GRANIT, skip=('bas',))                # socle et appui de granit
                vitre(m, F, s0, s1, 0.5, hv - 0.06, -0.16, 'ville_fenetre_boutique', M.fen)
                if s1 - s0 > 2.4:                                                                        # meneau
                    uc = (s0 + s1) / 2; boite_facade(m, F, uc - 0.035, uc + 0.035, 0.5, hv - 0.06, -0.18, -0.08, ALU, skip=('bas', 'haut'))
                for uc in (s0, s1):                                                                      # dormants (côté porte)
                    if (porte and uc in (pu0, pu1)) or uc not in (a0, a1): boite_facade(m, F, uc - 0.05, uc + 0.05, 0.5, hv, -0.2, -0.06, ALU, skip=('bas', 'haut'))
            if porte:   # porte vitrée en léger retrait, cadre et bâton de maréchal
                vitre(m, F, pu0, pu1, 0.0, hv - 0.06, -0.45, 'ville_fenetre_boutique', M.fen)
                for uc in (pu0, (pu0 + pu1) / 2, pu1): boite_facade(m, F, uc - 0.04, uc + 0.04, 0, hv, -0.45, -0.37, ALU, skip=('bas', 'haut'))
                for sg in (-1, 1): ligne(m, F.p((pu0 + pu1) / 2 + sg * 0.12, 0.9, -0.3), F.p((pu0 + pu1) / 2 + sg * 0.12, 2.0, -0.3), 0.04, ALU)
                for uc in (pu0, pu1): m.quad(F.p(uc, 0, -0.04), F.p(uc, 0, -0.45), F.p(uc, hv, -0.45), F.p(uc, hv, -0.04), GRANIT) if uc == pu1 else \
                    m.quad(F.p(uc, 0, -0.45), F.p(uc, 0, -0.04), F.p(uc, hv, -0.04), F.p(uc, hv, -0.45), GRANIT)
            boite_facade(m, F, a0, a1, hv - 0.08, hv, -0.2, -0.04, ALU, skip=())                          # traverse d'imposte
            boite_facade(m, F, u0 - 0.22, u0 + 0.22, 0, z1, -0.24, 0.04, GRANIT, skip=('bas', 'haut'))    # pile de granit
            if not auvent and r.random() < 0.5:   # auvent de baie
                boite_facade(m, F, a0 + 0.1, a1 - 0.1, hv + 0.2, hv + 0.3, 0.04, 1.25, ALUS, skip=())
                ligne(m, F.p(a0 + 0.2, hv + 0.17, 1.15), F.p(a1 - 0.2, hv + 0.17, 1.15), 0.04, neon)
            M.pts.prise('enseigne_h', F.p((u0 + u1) / 2, hv + 0.42, 0.06), F.n, l=b - 0.8, h=min(0.9, z1 - hv - 0.5))
        boite_facade(m, F, ua + 0.2, ub - 0.2, hv, z1, -0.1, 0.04, ALUS, skip=('bas',))                  # bandeau des enseignes
        if ub >= F.L - 0.01: boite_facade(m, F, ub - 0.22, ub + 0.0, 0, z1, -0.24, 0.04, GRANIT, skip=('bas', 'haut'))
        if auvent:   # auvent filant : tôle graphite, tirants inclinés, rive à filet de LED
            boite_facade(m, F, ua + 0.3, ub - 0.3, hv + 0.2, hv + 0.32, 0.04, 1.4, ALUS, skip=())
            boite_facade(m, F, ua + 0.3, ub - 0.3, hv + 0.08, hv + 0.32, 1.32, 1.42, ALU, skip=())
            ligne(m, F.p(ua + 0.4, hv + 0.05, 1.3), F.p(ub - 0.4, hv + 0.05, 1.3), 0.035, neon)
            for k in range(1, n + (1 if n == 1 else 0)):
                u = ua + k * b if n > 1 else (ua + ub) / 2
                m.tube([F.p(u, z1 - 0.05, 0.05), F.p(u, hv + 0.32, 1.32)], 0.025, ALU, n=4)
        M.pts.prise('enseigne_v', F.p(ua + 0.5, HR + 0.3, 0.2), F.n, h=6)
        for k in range(max(1, int((ub - ua) // 8))): M.pts.prise('trottoir', F.p(r.uniform(ua + 0.9, ub - 0.9), 0, 0.6), F.n, l=1.6)
        if ancres: M.pts.ancre(F.p((ua + ub) / 2, z1, debord), F.n)
    for F in facades(W, D): coin_led(M, F, 0, HR, None, loin)

def auto(m, cx, cy, z, r, axe='x'):
    """Voiture de parking (caisse, vitrage, bas de caisse), deux matériaux déjà en usage, ~26 triangles."""
    L, l = r.uniform(3.9, 4.7), r.uniform(1.75, 1.9); mt = r.choice([ALU, ALUS, ALUS, ALU, ALLEGE])
    hx, hy = (L / 2, l / 2) if axe == 'x' else (l / 2, L / 2)
    m.box(cx - hx, cy - hy, z + 0.25, cx + hx, cy + hy, z + 0.82, mt, skip=('bas',))
    if axe == 'x': m.box(cx - hx * 0.5, cy - hy + 0.12, z + 0.82, cx + hx * 0.35, cy + hy - 0.12, z + 1.36, ALLEGE, skip=('bas',))
    else: m.box(cx - hx + 0.12, cy - hy * 0.5, z + 0.82, cx + hx - 0.12, cy + hy * 0.35, z + 1.36, ALLEGE, skip=('bas',))

def toit_alu(M, W, D, r, loin, neon, parapet=1.2, edic=True, n_prises=None):
    """Toit-terrasse : acrotère à couvertine d'aluminium, filet de LED, édicule graphite, équipements (prises toit)."""
    m = M.m
    toit_plat(M, W, D, 0, mat_par=ALU, parapet=parapet, ep=0.3, loin=loin)
    if not loin:
        for F in facades(W, D): ligne(m, F.p(0, parapet + 0.05, 0.03), F.p(F.L, parapet + 0.05, 0.03), 0.04, neon)
    ex = -W / 4 if W > 12 else 0
    if edic: edicule(M, ex, 0, 2.6, 2.6, 0, 2.8, mat=ALUS)
    if not loin: prises_toit(M, W, D, 0, r, n_prises or (3 if W * D >= 200 else 1), marge=2.0, exclus=[(ex, 0, 2.2)] if edic else ())
    M.haut = parapet

# ---------------------------------------------------------------- podium commercial vitré à écrans
#  Socle de ville bas (1 à 5 niveaux) : rez-de-chaussée commerçant double hauteur, étages en boîte d'aluminium
#  bardée d'écrans géants (prises « ecran ») ou en mur-rideau à brise-soleil (restaurants, salles), filets de LED à
#  chaque nez de dalle ; toit à verrière en bâtière sur l'atrium, grande enseigne de toit.
EMPR_PODIUM = [(20, 12), (24, 12), (28, 12), (32, 12), (40, 12), (20, 16), (24, 16), (28, 16), (32, 16), (36, 16), (24, 20), (28, 20),
               (32, 20), (36, 20), (28, 24), (32, 24), (36, 24), (40, 24), (32, 28), (36, 28), (40, 28), (32, 32), (36, 32), (40, 32), (40, 40)]

@style(id='podium', nom='Podium commercial vitré à écrans', quartier='ville', etage=5.0, rdc=6.5, emprises=EMPR_PODIUM, etages=(0, 5),
       fenetres=GLASS, chanfrein=0.02, teintes=['#c8ccd0', '#b8bcc4', '#d0c8bc', '#9aa2ac', '#c4c0cc'], enseignes=1.6)
def podium(W, D, loin, seed):
    H, HR = 5.0, 6.5; mods = []
    n1, n2 = NEONS_V[seed % 6], NEONS_V[(seed + 3) % 6]
    M = Module('rdc', HR); r = random.Random(seed)
    vitrines_alu(M, W, D, HR, r, loin, n1, z1=HR - 0.5, hv=4.3, baie=4.8, debord=0.35)
    mods.append(M)
    for var in ('a', 'b'):
        M = Module('etage', H, var); m = M.m; r = random.Random(seed * 31 + ord(var))
        for fi, F in enumerate(facades(W, D)):
            boite_facade(m, F, 0, F.L, 0, 0.45, -0.05, 0.08, ALUS, skip=())                             # nez de dalle
            ligne(m, F.p(0, 0.22, 0.1), F.p(F.L, 0.22, 0.1), 0.05 if not loin else 0.12, n1 if var == 'a' else n2)
            ecrans = var == 'a' or fi % 2 == 1
            if ecrans:   # boîte d'aluminium à grandes cassettes (joints creux), écrans géants
                k = max(1, int(round(F.L / (3.0 if not loin else 6.0)))); bb = F.L / k
                m.quad(F.p(0, 0.45, -0.06), F.p(F.L, 0.45, -0.06), F.p(F.L, H, -0.06), F.p(0, H, -0.06), ALUS)
                for i in range(k):
                    if loin: m.quad(F.p(i * bb, 0.45, 0), F.p((i + 1) * bb, 0.45, 0), F.p((i + 1) * bb, H, 0), F.p(i * bb, H, 0), ALU); continue
                    boite_facade(m, F, i * bb + 0.015, (i + 1) * bb - 0.015, 0.47, H - 0.02, -0.06, 0.0, ALU, skip=('bas', 'haut'))
                if not loin:
                    nb = 2 if F.L >= 30 else 1
                    for q in range(nb): M.pts.prise('ecran', F.p(F.L * (q + 0.5) / nb, 0.75, 0.05), F.n, l=min(F.L / nb - 1.5, 14.5), h=H - 1.0)
                    for u in (0.3, F.L - 0.3): ligne(m, F.p(u, 0.45, 0.05), F.p(u, H, 0.05), 0.07, n2)
            else:        # mur-rideau à brise-soleil
                mur_rideau(M, F, 0.45, H - 0.45, 'b', loin, pas=2.4, allege=0.55)
                if not loin and fi == 0: M.pts.prise('enseigne_g', F.p(F.L / 2, 2.6, 0.9), F.n, l=F.L * 0.5, h=1.8)
            coin_led(M, F, 0, H, None, loin)
            M.pts.ancre(F.p(F.L / 2, 0.45, 0.08), F.n)
        mods.append(M)
    M = Module('toit', 0.0); r = random.Random(seed + 13); m = M.m
    toit_alu(M, W, D, r, loin, n2, parapet=1.2, edic=False, n_prises=2 + int(W // 14))
    lv, dv = W * 0.45, min(D * 0.4, 8.0); hv = dv * 0.35   # verrière en bâtière sur l'atrium (verre réfléchissant, fermes)
    for sg in (-1, 1):
        m.quad(V3((-lv / 2, sg * dv / 2, 0.6)), V3((lv / 2, sg * dv / 2, 0.6)), V3((lv / 2, 0, 0.6 + hv)), V3((-lv / 2, 0, 0.6 + hv)), GLASS, M.fen.uv()) if sg < 0 else \
            m.quad(V3((lv / 2, sg * dv / 2, 0.6)), V3((-lv / 2, sg * dv / 2, 0.6)), V3((-lv / 2, 0, 0.6 + hv)), V3((lv / 2, 0, 0.6 + hv)), GLASS, M.fen.uv())
    m.box(-lv / 2 - 0.1, -dv / 2 - 0.1, 0, lv / 2 + 0.1, dv / 2 + 0.1, 0.6, ALUS, skip=('bas', 'haut'))
    for sx in (-1, 1): m.face([V3((sx * lv / 2, -dv / 2, 0.6)), V3((sx * lv / 2, 0, 0.6 + hv)), V3((sx * lv / 2, dv / 2, 0.6))][::sx], ALUS)
    if not loin:
        for k in range(int(lv // 2.4) + 1):
            x = -lv / 2 + k * lv / max(1, int(lv // 2.4))
            for sg in (-1, 1): barre(m, Facade((x, 0, 0), (0, 1, 0), (1, 0, 0), dv), 0, 0.6 + hv, sg * dv / 2, 0.6, 0.08, -0.04, 0.04, ALU)
        ligne(m, (-lv / 2, 0, 0.62 + hv), (lv / 2, 0, 0.62 + hv), 0.1, ALU)
        F0 = facades(W, D)[0]
        M.pts.prise('enseigne_g', F0.p(F0.L / 2, 1.3, -0.6), F0.n, l=W * 0.55, h=3.4)
    M.haut = max(1.2, 0.6 + hv); mods.append(M)
    return mods

# ---------------------------------------------------------------- halle technique en tôle et verre
#  Bâtiment bas d'ateliers, de sous-station ou de logistique : portiques d'acier graphite apparents, bardage de tôle
#  nervurée claire, bandeau vitré filant en partie haute, portes sectionnelles vitrées, toit à sheds vitrés.
TOLE = 'ville_tole_alu'   # tôle nervurée d'aluminium (usure neutre)
EMPR_HALLE = [(8, 8), (12, 8), (16, 8), (20, 8), (24, 8), (28, 8), (32, 8), (36, 8), (40, 8), (12, 12), (16, 12), (20, 12), (24, 12),
              (28, 12), (32, 12), (36, 12), (40, 12), (16, 16), (20, 16), (24, 16), (28, 16), (32, 16), (40, 16), (28, 20), (36, 20)]

@style(id='halle', nom='Halle technique en tôle et verre', quartier='ville', etage=4.5, rdc=6.0, emprises=EMPR_HALLE, etages=(0, 3),
       fenetres=GLASS, chanfrein=0.02, teintes=['#d4d8dc', '#c0c6cc', '#e0e0dc', '#a8b0b8', '#cfd2d4', '#3c4248'], enseignes=0.8)
def halle(W, D, loin, seed):
    H, HR = 4.5, 6.0; mods = []
    neon = NEONS_V[(seed + 1) % 6]
    def portiques(m, F, z0, z1):
        k = max(1, int(round(F.L / 6))); bb = F.L / k
        for i in range(1, k): boite_facade(m, F, i * bb - 0.15, i * bb + 0.15, z0, z1, 0.0, 0.3, ALUS, skip=('bas', 'haut'))
        return k, bb
    def bardage(M, F, z0, z1, ruban, loin):
        """Tôle nervurée de z0 au ruban vitré [ruban, z1 − 0,3], lisse haute ; renvoie rien."""
        m = M.m
        m.quad(F.p(0, z0, 0), F.p(F.L, z0, 0), F.p(F.L, ruban, 0), F.p(0, ruban, 0), TOLE)
        k = max(1, int(round(F.L / (2.0 if not loin else 6.0)))); bb = F.L / k
        for i in range(k): vitre(m, F, i * bb, (i + 1) * bb, ruban, z1 - 0.3, -0.08, GLASS, M.fen)
        m.quad(F.p(0, z1 - 0.3, 0), F.p(F.L, z1 - 0.3, 0), F.p(F.L, z1, 0), F.p(0, z1, 0), TOLE)
        if not loin:
            boite_facade(m, F, 0, F.L, ruban - 0.06, ruban, -0.08, 0.06, ALU, skip=())
            for i in range(1, k): boite_facade(m, F, i * bb - 0.03, i * bb + 0.03, ruban, z1 - 0.3, -0.08, 0.0, ALU, skip=('bas', 'haut'))
    # rez-de-chaussée : socle de granit, portes sectionnelles vitrées (façade principale), porte d'entrée vitrée
    M = Module('rdc', HR); r = random.Random(seed); m = M.m
    for fi, F in enumerate(facades(W, D)):
        boite_facade(m, F, 0, F.L, 0, 0.6, -0.02, 0.08, GRANIT, skip=('bas',))
        if fi == 0 and F.L >= 8 and not loin:
            nd = 1 if F.L < 16 else 2 if F.L < 28 else 3; wd = min(4.5, F.L / nd - 1.6)
            us = [F.L * (q + 0.5) / nd for q in range(nd)]
            ops = [(u - wd / 2, u + wd / 2) for u in us]
            cuts = [0.0] + [c for o in ops for c in o] + [F.L]
            for a, b in zip(cuts[0::2], cuts[1::2]):
                if b - a > 0.05: m.quad(F.p(a, 0.6, 0), F.p(b, 0.6, 0), F.p(b, 3.9, 0), F.p(a, 3.9, 0), TOLE)
            m.quad(F.p(0, 3.9, 0), F.p(F.L, 3.9, 0), F.p(F.L, 4.2, 0), F.p(0, 4.2, 0), TOLE)
            for (a, b) in ops:   # porte sectionnelle : panneaux d'aluminium et bande de hublots, cadre graphite, LED
                m.quad(F.p(a, 0, -0.25), F.p(b, 0, -0.25), F.p(b, 3.9, -0.25), F.p(a, 3.9, -0.25), ALU)
                vitre(m, F, a + 0.1, b - 0.1, 2.3, 3.0, -0.24, GLASS, M.fen)
                for z in (1.15, 2.3, 3.0): boite_facade(m, F, a, b, z - 0.02, z + 0.02, -0.25, -0.2, ALUS, skip=())
                boite_facade(m, F, a - 0.2, b + 0.2, 3.9, 4.15, -0.25, 0.12, ALUS, skip=('bas',))
                for u in (a, b): m.quad(F.p(u, 0, 0), F.p(u, 0, -0.25), F.p(u, 3.9, -0.25), F.p(u, 3.9, 0), ALUS) if u == a else \
                    m.quad(F.p(u, 0, -0.25), F.p(u, 0, 0), F.p(u, 3.9, 0), F.p(u, 3.9, -0.25), ALUS)
                ligne(m, F.p(a, 4.17, 0.14), F.p(b, 4.17, 0.14), 0.04, neon)
            bardage(M, F, 4.2, HR, 4.2, loin)
            M.pts.prise('enseigne_h', F.p(F.L / 2, HR - 0.2, 0.1), F.n, l=min(8.0, F.L * 0.5), h=1.0)
        elif fi == 2 and F.L >= 8 and not loin:   # entrée du personnel : porte vitrée, marquise
            uc = F.L * 0.3
            m.quad(F.p(0, 0.6, 0), F.p(uc - 1.0, 0.6, 0), F.p(uc - 1.0, 3.0, 0), F.p(0, 3.0, 0), TOLE)
            m.quad(F.p(uc + 1.0, 0.6, 0), F.p(F.L, 0.6, 0), F.p(F.L, 3.0, 0), F.p(uc + 1.0, 3.0, 0), TOLE)
            vitre(m, F, uc - 1.0, uc + 1.0, 0.0, 3.0, -0.1, 'ville_fenetre_boutique', M.fen)
            for u in (uc - 1.0, uc, uc + 1.0): boite_facade(m, F, u - 0.04, u + 0.04, 0, 3.0, -0.1, 0.0, ALU, skip=('bas', 'haut'))
            boite_facade(m, F, uc - 1.6, uc + 1.6, 3.0, 3.12, 0.0, 1.4, ALUS, skip=())
            ligne(m, F.p(uc - 1.5, 2.97, 1.3), F.p(uc + 1.5, 2.97, 1.3), 0.035, neon)
            bardage(M, F, 3.0, HR, 3.6, loin)
        else:
            bardage(M, F, 0.6, HR, 3.6 if not loin else 3.6, loin)
        if not loin:
            portiques(m, F, 0, HR)
            M.pts.prise('trottoir', F.p(r.uniform(1.0, F.L - 1.0), 0, 0.6), F.n, l=1.6)
            if fi % 2 == 1: M.pts.prise('tuyau', F.p(0.6, 0, 0.1), F.n)
        coin_led(M, F, 0, HR, None, loin)
        M.pts.ancre(F.p(F.L / 2, HR - 0.3, 0.1), F.n)
    mods.append(M)
    # étages : bardage à ruban vitré (a), mur vitré à portiques (b)
    for var in ('a', 'b'):
        M = Module('etage', H, var); m = M.m; r = random.Random(seed * 7 + ord(var))
        for F in facades(W, D):
            boite_facade(m, F, 0, F.L, 0, 0.3, -0.02, 0.1, ALUS, skip=())
            if var == 'a': bardage(M, F, 0.3, H, 2.0, loin)
            else: mur_rideau(M, F, 0.3, H - 0.3, 'a', loin, pas=2.0, allege=0.9)
            if not loin:
                portiques(m, F, 0, H)
                if var == 'a' and r.random() < 0.5: M.pts.prise('clim', F.p(r.uniform(1, F.L - 1), 0.5, 0.02), F.n)
            coin_led(M, F, 0, H, None, loin)
            M.pts.ancre(F.p(F.L / 2, 0.3, 0.1), F.n)
        mods.append(M)
    # toit à sheds vitrés (pans de tôle, verrières verticales vers −Y), ou toit plat à lanterneau sur les petites emprises
    M = Module('toit', 0.0); r = random.Random(seed + 3); m = M.m
    m.quad(V3((-W / 2, -D / 2, 0)), V3((W / 2, -D / 2, 0)), V3((W / 2, D / 2, 0)), V3((-W / 2, D / 2, 0)), 'ville_bitume')
    hs = 2.2
    if min(W, D) >= 12:
        ns = max(2, int(round(D / 6))); p = D / ns
        for i in range(ns):
            y0, y1 = -D / 2 + i * p, -D / 2 + (i + 1) * p
            m.quad(V3((-W / 2, y0, hs)), V3((W / 2, y0, hs)), V3((W / 2, y1, 0)), V3((-W / 2, y1, 0)), TOLE)   # pan
            if loin: m.quad(V3((-W / 2, y0, 0)), V3((W / 2, y0, 0)), V3((W / 2, y0, hs)), V3((-W / 2, y0, hs)), GLASS, M.fen.uv()); continue
            k = max(1, int(round(W / 2.0)))
            for q in range(k):
                x0, x1 = -W / 2 + q * W / k, -W / 2 + (q + 1) * W / k
                m.quad(V3((x0, y0, 0.15)), V3((x1, y0, 0.15)), V3((x1, y0, hs - 0.1)), V3((x0, y0, hs - 0.1)), GLASS, M.fen.uv())
                if q: m.box(x0 - 0.03, y0 - 0.06, 0.15, x0 + 0.03, y0 + 0.02, hs - 0.1, ALU, skip=('bas', 'haut'))
            m.box(-W / 2, y0 - 0.08, hs - 0.12, W / 2, y0 + 0.12, hs + 0.04, ALU, skip=('bas',))       # chéneau-faîtage
            m.box(-W / 2, y0 - 0.08, 0, W / 2, y0 + 0.05, 0.15, ALUS, skip=('bas',))
            for sx in (-1, 1): m.face([V3((sx * W / 2, y0, 0)), V3((sx * W / 2, y1, 0)), V3((sx * W / 2, y0, hs))][::sx], ALUS)   # pignons
        M.haut = hs + 0.05
    else:
        toit_plat(M, W, D, 0, mat_par=ALU, parapet=1.0, ep=0.25, loin=loin)
        m.box(-W / 4, -D / 4, 0, W / 4, D / 4, 1.4, ALUS, skip=('bas',), mt=GLASS)
        M.haut = 1.4
    for F in facades(W, D):
        if not loin: ligne(m, F.p(0, 0.05, 0.08), F.p(F.L, 0.05, 0.08), 0.05, neon)
    if not loin: prises_toit(M, W, D, 0, r, 1 + int(W * D >= 300), marge=1.5)
    mods.append(M)
    return mods

# ---------------------------------------------------------------- parking-silo à résille métallique
#  Plateaux de parking derrière une résille d'aluminium déployé (ville_resille, découpée) tendue sur des montants,
#  tubes de lumière sous les dalles (visibles à travers la nuit), losanges de LED sur la résille (variante b), cage
#  d'escalier et d'ascenseurs vitrée dans l'angle +X +Y, rez-de-chaussée commerçant et entrée des voitures.
EMPR_RESILLE = [(16, 12), (20, 12), (24, 12), (28, 12), (32, 12), (40, 12), (16, 16), (20, 16), (24, 16), (28, 16), (32, 16), (40, 16),   # au moins 12 m
                (24, 20), (28, 20), (32, 20), (36, 20), (32, 24), (40, 24), (32, 32)]                                                       # de large : une travée

@style(id='resille', nom='Parking-silo à résille métallique', quartier='ville', etage=3.2, rdc=4.6, emprises=EMPR_RESILLE, etages=(2, 14),
       fenetres=GLASS, chanfrein=0.02, teintes=['#c8ccd0', '#b0b8c0', '#c8bca8', '#a8a49c', '#8c949c'], enseignes=1.0)
def resille(W, D, loin, seed):
    H, HR = 3.2, 4.6; mods = []
    T = 3.2 if min(W, D) >= 12 else 2.6
    neon = NEONS_V[(seed + 2) % 6]; lum = 'ville_neon_blanc'
    x0t, y0t = W / 2 - T, D / 2 - T
    plage = lambda fi, L: {1: (0, L - T), 2: (T, L)}.get(fi, (0, L))   # partie de chaque façade hors de la cage
    def cage(M, z0, z1, toit=False):
        """Cage d'escalier et d'ascenseurs vitrée, cadre graphite."""
        m = M.m
        m.box(x0t, y0t, z0, W / 2, D / 2, z1, ALUS, skip=('bas',) if toit else ('bas', 'haut'), mt='ville_bitume')
        for F in (Facade((W / 2, D / 2, 0), (-1, 0, 0), (0, 1, 0), T), Facade((W / 2, y0t, 0), (0, 1, 0), (1, 0, 0), T)):
            vitre(m, F, 0.2, T - 0.2, z0 + 0.1, z1 - 0.1, 0.02, GLASS, M.fen)
            if not loin: boite_facade(m, F, T / 2 - 0.03, T / 2 + 0.03, z0 + 0.1, z1 - 0.1, 0.02, 0.07, ALU, skip=('bas', 'haut'))
    def plateau(M, z, r, led):
        m = M.m
        dalle(m, W, D, z, z + 0.32, ALUS, mt='ville_bitume')
        for fi, F in enumerate(facades(W, D)):
            ua, ub = plage(fi, F.L)
            boite_facade(m, F, ua, ub, z, z + 0.32, 0.0, 0.12, ALU, skip=())                     # rive de dalle
            grille_plane(m, F, ua, ub, z + 0.32, z + H, 0.35, 'ville_resille')                      # résille
            if loin:
                ligne(m, F.p(ua + 0.4, z + H - 0.15, -1.2), F.p(ub - 0.4, z + H - 0.15, -1.2), 0.12, lum)
                continue
            k = max(1, int(round((ub - ua) / 4.5))); bb = (ub - ua) / k
            for i in range(k + 1):   # montants de la résille et consoles
                u = ua + i * bb
                if (fi == 1 and i == k) or (fi == 2 and i == 0): continue
                boite_facade(m, F, max(ua, u - 0.05), min(ub, u + 0.05), z + 0.32, z + H, 0.12, 0.45, ALUS, skip=('bas', 'haut'))
            boite_facade(m, F, ua, ub, z + 1.0, z + 1.06, -0.3, -0.24, ALU, skip=())                # lisse chasse-roue intérieure
            if led:   # losanges de LED posés sur la résille
                n = max(1, int(round((ub - ua) / 9))); w = (ub - ua) / n
                for i in range(n):
                    a, c = ua + i * w + 0.3, ua + (i + 1) * w - 0.3; mz = z + 0.32 + (H - 0.32) / 2
                    for (p, q) in (((a, mz), ((a + c) / 2, z + H - 0.15)), (((a + c) / 2, z + H - 0.15), (c, mz)), ((c, mz), ((a + c) / 2, z + 0.47)), (((a + c) / 2, z + 0.47), (a, mz))):
                        barre(m, F, p[0], p[1], q[0], q[1], 0.05, 0.4, 0.46, neon)
            if fi % 2 == 0: M.pts.prise('enseigne_g', F.p((ua + ub) / 2, z + 0.6, 0.5), F.n, l=(ub - ua) * 0.5, h=H - 0.9)
            M.pts.ancre(F.p((ua + ub) / 2, z + 0.32, 0.12), F.n)
        if loin: return
        for sg in ([-1, 1] if D >= 12 else [-1]):   # voitures en épi, tubes de lumière sous la dalle suivante
            yc = sg * (D / 2 - 2.9); x = -W / 2 + 1.6
            while x < W / 2 - 1.4 - (T if sg > 0 else 0):
                if r.random() < 0.55: auto(m, x, yc, z + 0.32, r, axe='y')
                x += 2.6
            for k in range(int((W - 4 - (T if sg > 0 else 0)) // 5) + 1):
                xl = -W / 2 + 2.5 + k * 5.0; ligne(m, (xl - 0.7, yc * 0.55, z + H - 0.08), (xl + 0.7, yc * 0.55, z + H - 0.08), 0.06, lum)
        if D >= 20:
            for k in range(1, int(W // 8)):
                x = -W / 2 + k * W / int(W // 8); m.box(x - 0.25, -0.25, z + 0.32, x + 0.25, 0.25, z + H, ALUS, skip=('bas', 'haut'))
    # rez-de-chaussée : vitrines (façades latérales et arrière), entrée des voitures au milieu de la façade principale
    M = Module('rdc', HR); r = random.Random(seed); m = M.m
    F0 = facades(W, D)[0]; we = 6.0 if F0.L >= 16 else 3.4; e0, e1 = F0.L / 2 - we / 2, F0.L / 2 + we / 2
    pl = {fi: [plage(fi, F.L)] for fi, F in enumerate(facades(W, D))}
    pl[0] = [(0.0, e0 - 0.3), (e1 + 0.3, F0.L)]
    vitrines_alu(M, W, D, HR, r, loin, neon, z1=HR - 0.32, hv=3.1, baie=4.0, plages=pl, debord=0.2)
    m.quad(F0.p(e0, 0.02, 0), F0.p(e1, 0.02, 0), F0.p(e1, 0.02, -4), F0.p(e0, 0.02, -4), 'ville_bitume')
    m.quad(F0.p(e0, 0, -6), F0.p(e1, 0, -6), F0.p(e1, HR - 0.32, -6), F0.p(e0, HR - 0.32, -6), ALUS)
    for u in (e0, e1):
        boite_facade(m, F0, u - 0.3, u + 0.3, 0, HR - 0.32, -0.3, 0.1, GRANIT, skip=('bas', 'haut'))
    if not loin:
        boite_facade(m, F0, e0 - 0.3, e1 + 0.3, 2.6, HR - 0.32, -0.1, 0.15, ALUS, skip=())                 # linteau
        ligne(m, F0.p(e0, 2.55, 0.16), F0.p(e1, 2.55, 0.16), 0.06, neon)
        for u in (e0 + 0.6, e1 - 0.6): ligne(m, F0.p(u, 0, -1.0), F0.p(u, 1.1, -1.0), 0.14, ALUS)            # bornes
        ligne(m, F0.p(e0 + 0.6, 1.0, -1.0), F0.p(F0.L / 2 - 0.2, 1.0, -1.0), 0.06, 'ville_neon_rouge')     # barrière
        M.pts.prise('enseigne_h', F0.p(F0.L / 2, HR - 0.25, 0.2), F0.n, l=min(6.0, we), h=0.9)
    cage(M, 0, HR)
    mods.append(M)
    for var in ('a', 'b'):
        M = Module('etage', H, var); r = random.Random(seed * 19 + ord(var))
        plateau(M, 0, r, led=(var == 'b'))
        cage(M, 0, H)
        mods.append(M)
    M = Module('toit', 0.0); r = random.Random(seed + 31); m = M.m
    dalle(m, W, D, 0, 0.32, ALUS, mt='ville_bitume')
    for fi, F in enumerate(facades(W, D)):
        ua, ub = plage(fi, F.L)
        boite_facade(m, F, ua, ub, 0, 0.32, 0.0, 0.12, ALU, skip=())
        grille_plane(m, F, ua, ub, 0.32, 1.4, 0.35, 'ville_resille')
        if not loin: boite_facade(m, F, ua, ub, 1.4, 1.46, 0.1, 0.45, ALU, skip=())
    cage(M, 0.32, 3.2, toit=True)
    if not loin:
        for sg in ([-1, 1] if D >= 12 else [-1]):
            x = -W / 2 + 1.6
            while x < W / 2 - 1.4 - (T if sg > 0 else 0):
                if r.random() < 0.3: auto(m, x, sg * (D / 2 - 2.9), 0.32, r, axe='y')
                x += 2.6
        for k in range(max(1, int(W // 12))):   # mâts d'éclairage
            x = -W / 2 + (k + 0.5) * W / max(1, int(W // 12))
            m.cyl((x, 0, 0.32), 0.07, 5.0, ALUS, n=5, caps=False)
            m.box(x - 0.55, -0.12, 5.3, x + 0.55, 0.12, 5.42, ALUS); m.box(x - 0.5, -0.08, 5.26, x + 0.5, 0.08, 5.3, lum)
        prises_toit(M, W - T, D - T, 0.32, r, 1, marge=1.5)
    M.haut = 5.4
    mods.append(M)
    return mods

# ---------------------------------------------------------------- tour-temple de verre et de néon
#  Tour élancée en mur-rideau, ceinte tous les cinq niveaux d'un auvent d'aluminium débordant aux coins relevés, souligné
#  de néon (module trans, rythme trans_tous) ; retraits successifs (kit.js) ; porche à pylônes lumineux ; couronne en
#  gradins de verre cerclés de néon et flèche à feux. Tours repères de la nuit, sans motif emprunté.
EMPR_TEMPLE = [(8, 8), (12, 8), (12, 12), (16, 12), (16, 16), (20, 12), (20, 16), (20, 20), (24, 16), (24, 20), (24, 24), (28, 24), (28, 28)]

def auvent_neon(M, W, D, z, saillie, neon, loin, ep=0.35, relev=0.9):
    """Auvent débordant : dalle d'aluminium, sous-face graphite, coins relevés, néon sur la rive."""
    m = M.m; w, d = W / 2 + saillie, D / 2 + saillie
    m.box(-w, -d, z, w, d, z + ep, ALU, mb=ALUS)
    for F in facades(W + 2 * saillie, D + 2 * saillie):
        if not loin: ligne(m, F.p(0.4, z + ep / 2, 0.03), F.p(F.L - 0.4, z + ep / 2, 0.03), 0.06, neon)
        else: ligne(m, F.p(0, z + ep / 2, 0.03), F.p(F.L, z + ep / 2, 0.03), 0.12, neon)
    if loin: return
    for sx in (-1, 1):
        for sy in (-1, 1):   # coin relevé : deux ailettes inclinées
            cx, cy = sx * w, sy * d
            m.face([V3((cx - sx * 2.0, cy, z + ep)), V3((cx, cy, z + ep)), V3((cx + sx * 0.4, cy + sy * 0.4, z + ep + relev))][::sx * sy], ALU)
            m.face([V3((cx, cy - sy * 2.0, z + ep)), V3((cx + sx * 0.4, cy + sy * 0.4, z + ep + relev)), V3((cx, cy, z + ep))][::sx * sy], ALU)
            ligne(m, (cx + sx * 0.2, cy + sy * 0.2, z + ep), (cx + sx * 0.2, cy + sy * 0.2, z + ep + relev * 0.7), 0.05, neon)

@style(id='temple', nom='Tour-temple de verre et de néon', quartier='ville', etage=4.0, rdc=7.0, emprises=EMPR_TEMPLE, etages=(4, 40),
       fenetres=GLASS, chanfrein=0.03, trans_tous=5, teintes=['#a6b4c8', '#b8a8c8', '#c8b4a0', '#9cb8c0', '#c0c4cc'], enseignes=1.4)
def temple(W, D, loin, seed):
    H, HR = 4.0, 7.0; mods = []
    n1, n2 = ['ville_neon_rose', 'ville_neon_violet', 'ville_neon_cyan', 'ville_neon_rouge', 'ville_neon_ambre'][seed % 5], NEONS_V[(seed + 4) % 6]
    # rez-de-chaussée : hall vitré, porche à deux pylônes lumineux et linteau sur la façade principale
    M = Module('rdc', HR); r = random.Random(seed); m = M.m
    hall_vitre(M, W, D, HR, r, loin, n1, retrait=1.5)
    F0 = facades(W, D)[0]; pw = min(F0.L - 1.0, 8.0); u0, u1 = F0.L / 2 - pw / 2, F0.L / 2 + pw / 2
    for u in (u0, u1):
        boite_facade(m, F0, u - 0.35, u + 0.35, 0, HR + 0.6, 0.0, 0.7, ALUS, skip=('bas',))
        if not loin: ligne(m, F0.p(u, 0.3, 0.73), F0.p(u, HR + 0.3, 0.73), 0.07, n1)
    boite_facade(m, F0, u0 - 1.2, u1 + 1.2, HR + 0.1, HR + 0.6, 0.0, 0.8, ALU, skip=(), mt=ALU)
    if not loin: ligne(m, F0.p(u0 - 1.1, HR + 0.08, 0.75), F0.p(u1 + 1.1, HR + 0.08, 0.75), 0.06, n1)
    mods.append(M)
    for var in ('a', 'b'):
        M = Module('etage', H, var)
        for F in facades(W, D):
            mur_rideau(M, F, 0, H, 'a' if var == 'a' else 'c', loin, pas=1.5)
            coin_led(M, F, 0, H, n2 if var == 'a' else None, loin)
            M.pts.ancre(F.p(F.L / 2, 0, 0.2), F.n)
            if var == 'b' and not loin: M.pts.prise('enseigne_v', F.p(1.0, 0.5, 0.3), F.n, h=H * 3)
        mods.append(M)
    # trans : niveau à auvent débordant (rythme trans_tous, et retraits)
    M = Module('trans', H)
    for F in facades(W, D):
        mur_rideau(M, F, 0, H, 'a', loin, alu=ALUS, pas=1.5, d=-0.4)
        coin_led(M, F, 0, H, None, loin)
        M.pts.ancre(F.p(F.L / 2, 0, 0.2), F.n)
    auvent_neon(M, W, D, H - 0.6, min(2.2, 0.12 * min(W, D) + 0.6), n1, loin)
    mods.append(M)
    # toit : gradins de verre cerclés de néon, flèche à feux
    M = Module('toit', 0.0); r = random.Random(seed + 7); m = M.m
    m.quad(V3((-W / 2, -D / 2, 0)), V3((W / 2, -D / 2, 0)), V3((W / 2, D / 2, 0)), V3((-W / 2, D / 2, 0)), 'ville_bitume')
    z = 0.0; w, d = W, D
    for k in range(3):
        w, d = max(3.0, w * 0.72), max(3.0, d * 0.72); hk = 3.2 - 0.6 * k
        for F in facades(w, d):
            if loin: vitre(m, F, 0, F.L, z, z + hk, 0, GLASS, M.fen)
            else: mur_rideau(M, F, z, hk, 'a', False, pas=1.5, allege=0.3)
        m.quad(V3((-w / 2, -d / 2, z + hk)), V3((w / 2, -d / 2, z + hk)), V3((w / 2, d / 2, z + hk)), V3((-w / 2, d / 2, z + hk)), ALUS)
        for F in facades(w, d): ligne(m, F.p(0, z + hk, 0.05), F.p(F.L, z + hk, 0.05), 0.06 if not loin else 0.12, n1 if k % 2 == 0 else n2)
        z += hk
    hf = 8 + min(W, D) * 0.6
    m.cyl((0, 0, z), max(0.3, min(w, d) * 0.12), hf, ALU, n=8 if not loin else 4, r2=0.06)
    if not loin:
        for q in range(3): ligne(m, (0.15, 0, z + 2 + q * hf / 3.5), (0.15, 0, z + 2.5 + q * hf / 3.5), 0.12, 'ville_neon_rouge')
        prises_toit(M, W, D, 0, r, 2 if W * D >= 300 else 0, marge=1.2, exclus=[(0, 0, max(W, D) * 0.36 + 0.5)])
    M.haut = z + hf
    mods.append(M)
    return mods

# ================================================================ génération
def chanfreiner(o, larg):
    """Arêtes vives chanfreinées (une facette à 45°, angle > 40°) : le métal accroche la lumière sur ses arêtes."""
    md = o.modifiers.new('chanfrein', 'BEVEL'); md.width = larg; md.segments = 1; md.limit_method = 'ANGLE'
    md.angle_limit = math.radians(40); md.miter_outer = 'MITER_ARC'
    bpy.context.view_layer.objects.active = o
    with bpy.context.temp_override(object=o, active_object=o): bpy.ops.object.modifier_apply(modifier=md.name)

def generer(sid):
    meta, fn = STYLES[sid]
    t0 = time.time()
    objs, near, far, ctx, pied = [], [], [], [], []
    entry = dict(meta); entry.pop('emprises'); entry['fichier'] = f'batiments/{sid}.glb'; entry['emprises'] = []
    entry['etages_min'], entry['etages_max'] = meta['etages']; entry.pop('etages')
    if 'repere' in entry: entry['repere'] = dict(etages=meta['repere'], cote_min=REPERE_MIN, hauteur_max=H_REPERE)   # vague 3
    gx = 0.0
    for (W, D) in meta['emprises']:
        base = f'{sid}_{W}x{D}'
        e = dict(taille=[W, D], modules={}, tris={})
        for loin in (False, True):
            mods = fn(W, D, loin, seed=W * 131 + D * 17 + len(sid))
            built = {}
            for M in mods:
                M.m.name = M.nom(base) + ('_loin' if loin else '')
                for q in M.pts.prises + [dict(type='ancre', p=p) for p, n in M.pts.ancres]:   # garde-fou : rien hors de l'emprise
                    if abs(q['p'].x) > W / 2 + 4.5 or abs(q['p'].y) > D / 2 + 4.5:
                        raise ValueError(f"{M.m.name} : {q['type']} hors de l'emprise en {tuple(round(c, 2) for c in q['p'])}")
                o = M.m.build(); o['role'] = M.role
                if meta.get('chanfrein') and not loin: chanfreiner(o, meta['chanfrein'])
                built.setdefault(M.role, []).append((M, o))
                (far if loin else near).append(o); objs.append(o)
                if M.role == 'rdc': pied.append(o)
                if not loin:
                    e['modules'].setdefault(M.role, []).append(dict(
                        nom=M.m.name, h=M.h, haut=M.haut,
                        ancres=[dict(p=gl(p), n=gl(n)) for p, n in M.pts.ancres],
                        prises=[dict({k: (round(v, 2) if isinstance(v, float) else v) for k, v in q.items() if k not in ('p', 'n')}, p=gl(q['p']), n=gl(q['n'])) for q in M.pts.prises],
                        vitres=M.fen.k))
                VC.creer_ancres(o, M.pts, M.m.name) if not loin else None
                e['tris'][M.m.name] = sum(len(p.vertices) - 2 for p in o.data.polygons)
            # mise en place pour la cuisson : modules espacés, avec étages voisins comme occultants
            y0 = 0 if not loin else 3000
            for k, role in enumerate(['rdc', 'etage', 'trans', 'toit', 'toit_repere']):
                for j, (M, o) in enumerate(built.get(role, [])):
                    o.location = (gx, y0 + (k * 3 + j) * (D + 30), 0)
                    et = built['etage'][0][1]
                    below = {'rdc': None, 'etage': et, 'trans': et, 'toit': et, 'toit_repere': et}[role]
                    above = {'rdc': et, 'etage': et, 'trans': et, 'toit': None, 'toit_repere': None}[role]
                    hb = built['etage'][0][0].h
                    for (other, dz) in ((below, -hb), (above, M.h)):
                        if other is None: continue
                        c = bpy.data.objects.new(o.name + '_ctx', other.data); bpy.context.scene.collection.objects.link(c)
                        c.location = (o.location.x, o.location.y, dz); ctx.append(c)
        # étages max selon le budget de triangles
        et = max(e['tris'][x['nom']] for x in e['modules']['etage'])
        fixe = sum(max(e['tris'][x['nom']] for x in e['modules'][r]) for r in ('rdc', 'trans', 'toit') if e['modules'].get(r))
        e['etages_max'] = int(min(meta['etages'][1], (BUDGET - RESERVE_RAJOUTS - fixe) // max(et, 1)))
        if meta.get('repere') and repere(W, D):   # vague 3 : tour repère (budget relevé, toit_repere)
            fixe_r = sum(max(e['tris'][x['nom']] for x in e['modules'][r]) for r in ('rdc', 'trans', 'toit_repere') if e['modules'].get(r))
            # étages pour H_REPERE hors tout : rez-de-chaussée, toit de repère (flèche), étage de retrait (il remplace un
            # étage courant dans kit.js) et surélévation éventuelle (`couronne`) compris
            hm = lambda r, k='h': max((x[k] for x in e['modules'].get(r, [])), default=0.0)
            h_et, h_tr = meta['etage'], hm('trans')
            libre = H_REPERE - hm('rdc') - hm('toit_repere', 'haut') - max(0.0, h_tr - h_et) - (h_tr if meta.get('couronne') else 0.0)
            n_rep = int(min(meta['repere'], libre // h_et))
            besoin = fixe_r + n_rep * et + RESERVE_RAJOUTS
            e['budget_repere'] = int(min(BUDGET_REPERE, max(BUDGET, math.ceil(besoin / 1000) * 1000)))
            e['etages_max_repere'] = int(min(n_rep, (e['budget_repere'] - RESERVE_RAJOUTS - fixe_r) // max(et, 1)))
        entry['emprises'].append(e)
        gx += W + 40
    tb = VC.cuire_sommets(objs, ctx, pied)
    for c in ctx: bpy.data.objects.remove(c)
    for o in objs: o.location = (0, 0, 0)
    path = VC.exporter(objs, os.path.join(OUT, f'{sid}.glb'))
    entry['octets'] = os.path.getsize(path)
    log(f'{sid} : {len(objs)} modules, cuisson {tb:.0f} s, total {time.time() - t0:.0f} s, {entry["octets"] / 1e6:.2f} Mo')
    for o in objs:
        for c in o.children: bpy.data.objects.remove(c)
        bpy.data.objects.remove(o)
    return entry

if __name__ == '__main__':
    scene, dev = ATL.scene_vide()
    os.makedirs(OUT, exist_ok=True)
    cat = json.load(open(CAT, encoding='utf-8')) if os.path.exists(CAT) else {'version': 1, 'styles': []}
    T = {}
    for sid in (WANT or list(STYLES)):
        t = time.time(); e = generer(sid); T[sid] = round(time.time() - t, 1); e['secondes'] = T[sid]
        cat['styles'] = [s for s in cat['styles'] if s['id'] != sid] + [e]
    order = list(STYLES); cat['styles'].sort(key=lambda s: order.index(s['id']) if s['id'] in order else 99)
    cat['repere'] = 'repère local de mtx() (interior.js) = glTF : x le long de l\'anneau (+s à rot = 0), y vers le haut, z = −y station à rot = 0 ; rot tourne x vers (cos rot, sin rot) dans (s, y) ; ancres : n = normale sortante'
    cat['facade_principale'] = 'façade +z locale (marquises, escaliers de secours, portes principales) : elle regarde −y station à rot = 0, +y à rot = π, −s à rot = π/2, +s à rot = −π/2'
    cat['budget_triangles'] = BUDGET
    cat['budget_triangles_repere'] = BUDGET_REPERE   # vague 3
    cat['reperes'] = ('vague 3 : tours repères de 160 à 190 m (corpo, pagode, antennes), quelques-unes dans toute la ville. '
                      'Les emprises d\'au moins %d m de côté de ces styles portent budget_repere (triangles, au plus budget_triangles_repere) '
                      'et etages_max_repere (calculé pour %d m hors tout au plus, flèche comprise), et un module toit_repere (flèche, épi ou pylône : voir sa hauteur haut). '
                      'ville/kit.js les prend pour un élément repere: true. Hors repères, le budget reste budget_triangles.' % (REPERE_MIN, H_REPERE))
    with open(CAT, 'w', encoding='utf-8') as f: json.dump(cat, f, ensure_ascii=False, separators=(',', ':'))   # compact : le catalogue est chargé par la page
    log('catalogue :', CAT, T)
