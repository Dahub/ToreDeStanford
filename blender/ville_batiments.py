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
import atelier

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ROOT = argv[0] if argv else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WANT = argv[1].split(',') if len(argv) > 1 and argv[1] else None
OUT = os.path.join(ROOT, 'modeles', 'ville', 'batiments')
CAT = os.path.join(ROOT, 'modeles', 'ville', 'catalogue.json')
BUDGET = 60000          # triangles d'un bâtiment complet proche (cahier des charges)
RESERVE_RAJOUTS = 9000  # part laissée aux rajouts (climatiseurs, enseignes…) dans ce budget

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
       emprises=[(24, 16), (32, 20), (40, 24)], etages=(6, 30), fenetres='ville_fenetre_logement',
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
                vitre(m, F, i * 4 + 0.6, i * 4 + 3.4, 0.2, 3.2, 0.02, 'ville_fenetre_divers', M.fen)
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
                    vitre(m, F, o[0], o[1], o[2], o[3], -0.1, 'ville_fenetre_divers', M.fen)
                elif kind == 'rideau':
                    down = r.uniform(0.3, 1.0) * 3.4
                    vitre(m, F, o[0], o[1], 0, 3.4, -0.06, 'ville_fenetre_divers', M.fen)
                    m.quad(F.p(o[0], 3.4 - down, -0.04), F.p(o[1], 3.4 - down, -0.04), F.p(o[1], 3.4, -0.04), F.p(o[0], 3.4, -0.04), 'ville_rideau',
                           [(0, 0), (o[1] - o[0], 0), (o[1] - o[0], down), (0, down)])
                    bande(m, [F.p(o[0] - 0.05, 3.4, 0.02), F.p(o[1] + 0.05, 3.4, 0.02), F.p(o[1] + 0.05, 3.8, 0.02), F.p(o[0] - 0.05, 3.8, 0.02)], 6)
                elif kind == 'grille':
                    vitre(m, F, o[0], o[1], 0, 3.2, -0.3, 'ville_fenetre_divers', M.fen)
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

def _fbox(F, u0, u1, z0, z1, d0, d1):
    """Pavé aligné sur une façade (u, z, d) → coordonnées min/max Blender (les façades sont alignées sur X ou Y)."""
    ps = [F.p(u, z, d) for u in (u0, u1) for z in (z0, z1) for d in (d0, d1)]
    return (min(p.x for p in ps), min(p.y for p in ps), min(p.z for p in ps), max(p.x for p in ps), max(p.y for p in ps), max(p.z for p in ps))

# ================================================================ génération
def generer(sid):
    meta, fn = STYLES[sid]
    t0 = time.time()
    objs, near, far, ctx, pied = [], [], [], [], []
    entry = dict(meta); entry.pop('emprises'); entry['fichier'] = f'batiments/{sid}.glb'; entry['emprises'] = []
    entry['etages_min'], entry['etages_max'] = meta['etages']; entry.pop('etages')
    gx = 0.0
    for (W, D) in meta['emprises']:
        base = f'{sid}_{W}x{D}'
        e = dict(taille=[W, D], modules={}, tris={})
        for loin in (False, True):
            mods = fn(W, D, loin, seed=W * 131 + D * 17 + len(sid))
            built = {}
            for M in mods:
                M.m.name = M.nom(base) + ('_loin' if loin else '')
                o = M.m.build(); o['role'] = M.role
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
                e['tris'][M.m.name] = M.m.tris()
            # mise en place pour la cuisson : modules espacés, avec étages voisins comme occultants
            y0 = 0 if not loin else 3000
            for k, role in enumerate(['rdc', 'etage', 'trans', 'toit']):
                for j, (M, o) in enumerate(built.get(role, [])):
                    o.location = (gx, y0 + (k * 3 + j) * (D + 30), 0)
                    et = built['etage'][0][1]
                    below = {'rdc': None, 'etage': et, 'trans': et, 'toit': et}[role]
                    above = {'rdc': et, 'etage': et, 'trans': et, 'toit': None}[role]
                    hb = built['etage'][0][0].h
                    for (other, dz) in ((below, -hb), (above, M.h)):
                        if other is None: continue
                        c = bpy.data.objects.new(o.name + '_ctx', other.data); bpy.context.scene.collection.objects.link(c)
                        c.location = (o.location.x, o.location.y, dz); ctx.append(c)
        # étages max selon le budget de triangles
        et = max(e['tris'][x['nom']] for x in e['modules']['etage'])
        fixe = sum(max(e['tris'][x['nom']] for x in e['modules'][r]) for r in ('rdc', 'trans', 'toit') if e['modules'].get(r))
        e['etages_max'] = int(min(meta['etages'][1], (BUDGET - RESERVE_RAJOUTS - fixe) // max(et, 1)))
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
    scene, dev = atelier.scene_vide()
    os.makedirs(OUT, exist_ok=True)
    cat = json.load(open(CAT, encoding='utf-8')) if os.path.exists(CAT) else {'version': 1, 'styles': []}
    T = {}
    for sid in (WANT or list(STYLES)):
        t = time.time(); e = generer(sid); T[sid] = round(time.time() - t, 1); e['secondes'] = T[sid]
        cat['styles'] = [s for s in cat['styles'] if s['id'] != sid] + [e]
    order = list(STYLES); cat['styles'].sort(key=lambda s: order.index(s['id']) if s['id'] in order else 99)
    cat['repere'] = 'glTF / station : x le long de l\'anneau (+s), y vers le haut, z axial (+y) ; ancres : n = normale sortante'
    with open(CAT, 'w', encoding='utf-8') as f: json.dump(cat, f, ensure_ascii=False, indent=1)
    log('catalogue :', CAT, T)
