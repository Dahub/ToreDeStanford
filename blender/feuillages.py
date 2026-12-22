# Atlas de feuillage de l'anneau (flora.js, interior.js) : tex/v/*.webp
#   python blender/feuillages.py [nom…]      (Python ordinaire avec Pillow et numpy ; Blender n'est pas nécessaire)
# Chaque image porte la couleur (opaque, étalée sous les bords, donc sans liseré) dans sa moitié haute et la découpe en gris
# dans sa moitié basse : un canevas du navigateur perdrait la couleur des pixels transparents. feuillage.js les réunit.
#   feuillu.webp    2 × 2 rameaux feuillus (tige en bas au centre)      sapin.webp    2 × 2 branches (tige à gauche)
#   saule.webp      rideau de rameaux pendants (attache en bas)         fougere.webp  une fronde (attache en haut)
#   lierre.webp     retombée de lierre, raccord horizontal (crête en haut)
import math, os, random, sys
import numpy as np
from PIL import Image, ImageDraw

SORTIE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'tex', 'v')
os.makedirs(SORTIE, exist_ok=True)


def feuille(rng, base, larg=0.42, pointe=1.0, S=96):
    """Une feuille debout (tige en bas) : limbe plié sur sa nervure, un côté plus clair que l'autre, bord plus sombre."""
    y, x = np.mgrid[0:S, 0:S].astype(np.float32)
    v = 1 - (y + 0.5) / S
    u = (x + 0.5) / S * 2 - 1
    courbe = rng.uniform(-0.25, 0.25) * v * v
    u = u - courbe
    demi = larg * np.sin(np.pi * np.clip(v, 0, 1) ** 0.8) ** 0.85 * (1 - 0.25 * pointe * v)
    a = np.clip((demi - np.abs(u)) * S / 2.2, 0, 1)
    f = np.abs(u) / np.maximum(demi, 1e-3)
    cote = np.where(u > 0, 1.12, 0.86)
    nerv = np.exp(-(u * S / 2.4) ** 2) * 0.35
    lat = 0.06 * np.sin((v * 9 - np.abs(u) * 5) * 2 * np.pi)
    l = cote * (1.04 - 0.22 * f * f) + nerv + lat
    c = np.array(base, np.float32)
    rgb = np.clip(c[None, None] * l[..., None], 0, 255)
    im = np.dstack([rgb, a * 255]).astype(np.uint8)
    return Image.fromarray(im, 'RGBA')


def teinte(rng, sombre=1.0):
    """Verts naturels : olive à vert franc, quelques feuilles jaunies."""
    q = rng.random()
    if q < 0.02:
        c = (128, 122, 50)
    else:
        t = rng.random()
        c = (74 + 38 * t, 102 + 34 * t, 38 + 16 * t)
    k = sombre * rng.uniform(0.86, 1.14)
    return tuple(v * k for v in c)


def coller(im, spr, x, y, ang, L, larg=None):
    """Colle un motif, tige au point (x, y), pointe vers ang (radians, 0 = droite, y vers le haut)."""
    w = max(3, int(round((larg or L))))
    h = max(3, int(round(L)))
    s = spr.resize((w, h), Image.LANCZOS)
    D = int(math.hypot(w, 2 * h)) + 4
    t = Image.new('RGBA', (D, D))
    t.paste(s, (D // 2 - w // 2, D // 2 - h))
    t = t.rotate(math.degrees(ang) - 90, Image.BICUBIC)
    im.alpha_composite(t, (max(0, int(x - D / 2)), max(0, int(y - D / 2)))) if x >= D / 2 and y >= D / 2 else \
        im.alpha_composite(t.crop((max(0, int(D / 2 - x)), max(0, int(D / 2 - y)), D, D)), (max(0, int(x - D / 2)), max(0, int(y - D / 2))))


def flou(a, r):
    """Moyenne glissante sur (2r+1)² (sommes cumulées)."""
    for ax in (0, 1):
        n = a.shape[ax]
        c = np.concatenate([np.zeros_like(np.take(a, [0], ax), np.float64), np.cumsum(a, ax, dtype=np.float64)], ax)
        i = np.arange(n)
        a = (np.take(c, np.minimum(n, i + r + 1), ax) - np.take(c, np.maximum(0, i - r), ax)) / (2 * r + 1)
    return a.astype(np.float32)


def etaler(rgba):
    """Étale la couleur sous les pixels transparents (moyennes de plus en plus larges)."""
    a = np.asarray(rgba, np.float32)
    al = a[..., 3:] / 255
    out = a[..., :3] * al
    w = al.copy()
    res = np.where(w > 0.02, out / np.maximum(w, 1e-4), 0)
    fait = w[..., 0] > 0.3
    for r in (2, 5, 12, 30, 80):
        ww = flou(w[..., 0], r)
        cc = flou(out, r)
        ok = (~fait) & (ww > 0.01)
        res[ok] = cc[ok] / ww[ok][:, None]
        fait |= ok
    moy = out.sum((0, 1)) / w.sum()
    res[~fait] = moy
    return np.clip(res, 0, 255).astype(np.uint8), a[..., 3].astype(np.uint8)


def ecrire(nom, rgba, q=88):
    c, a = etaler(rgba)
    H, W = a.shape
    d = np.zeros((2 * H, W, 3), np.uint8)
    d[:H] = c
    d[H:] = a[..., None]
    p = os.path.join(SORTIE, nom + '.webp')
    Image.fromarray(d).save(p, quality=q, method=6)
    print(nom, W, 'x', H, 'couverture', round(float((a > 107).mean()), 3), 'teinte', c[a > 200].mean(0).round(), os.path.getsize(p) // 1024, 'ko')


def rameau(rng, S):
    im = Image.new('RGBA', (S, S))
    d = ImageDraw.Draw(im)
    pts = []

    def pousse(x, y, ang, L, ep, n):
        k = 6
        for i in range(k):
            x2 = x + math.cos(ang) * L / k
            y2 = y - math.sin(ang) * L / k
            if not (S * 0.07 < x2 < S * 0.93 and y2 > S * 0.07):
                return
            d.line((x, y, x2, y2), fill=(72, 58, 40, 255), width=max(1, int(ep)))
            x, y = x2, y2
            ang += rng.uniform(-0.16, 0.16)
            if n < 3:
                pts.append((x, y, ang, n))
            if n > 0 and i > 0:
                for sg in (-1, 1):
                    if rng.random() < 0.62:
                        pousse(x, y, ang + sg * rng.uniform(0.5, 1.0), L * rng.uniform(0.42, 0.62), ep * 0.6, n - 1)
        pts.append((x, y, ang, -1))

    for a in (rng.uniform(1.35, 1.8), rng.uniform(0.6, 1.0), rng.uniform(2.15, 2.55)):
        pousse(S * 0.5, S * 0.985, a, S * rng.uniform(0.62, 0.74), S / 110, 2)
    m = S * 0.05
    pts = [p for p in pts if m < p[0] < S - m and m < p[1] < S - m]
    rng.shuffle(pts)
    # d'abord les feuilles du fond, sombres, puis celles du dessus, claires : le rameau a de l'épaisseur
    n = 860
    for i in range(n):
        x, y, ang, _ = pts[rng.randrange(len(pts))]
        t = i / n
        L = S * rng.uniform(0.045, 0.072)
        x += rng.gauss(0, S * 0.024)
        y += rng.gauss(0, S * 0.024)
        if not (L < x < S - L and L < y < S - L):
            continue
        spr = feuille(rng, teinte(rng, 0.5 + 0.58 * t), rng.uniform(0.5, 0.72))
        coller(im, spr, x, y, ang + rng.gauss(0, 0.9), L, L * rng.uniform(0.55, 0.95))
    return im


def branche_sapin(rng, S):
    k = 2
    im = Image.new('RGBA', (S * k, S * k))
    d = ImageDraw.Draw(im)
    T = S * k

    def aiguilles(x0, y0, ang, L, lum):
        n = int(L / 3.4)
        for i in range(n):
            t = i / n
            x = x0 + math.cos(ang) * L * t
            y = y0 - math.sin(ang) * L * t
            for sg in (-1, 1):
                a = ang + sg * rng.uniform(0.45, 1.05)
                l = T * rng.uniform(0.018, 0.028) * (1 - 0.35 * t)
                q = rng.random()
                b = lum * rng.uniform(0.75, 1.2)
                c = (int((58 + 26 * q) * b), int((84 + 24 * q) * b), int((46 + 10 * q) * b), 255)
                d.line((x, y, x + math.cos(a) * l, y - math.sin(a) * l), fill=c, width=3)
        d.line((x0, y0, x0 + math.cos(ang) * L * 0.94, y0 - math.sin(ang) * L * 0.94), fill=(84, 66, 44, 255), width=3)

    x, y, ang = T * 0.02, T * 0.5, rng.uniform(-0.05, 0.05)
    L = T * 0.94
    nb = 17
    tours = []
    for i in range(nb):
        t = (i + 0.6) / nb
        for sg in (-1, 1):
            tours.append((t + rng.uniform(-0.015, 0.015), sg))
    for passe, lum in ((0, 0.62), (1, 1.0)):
        for t, sg in tours:
            px = x + math.cos(ang) * L * t
            py = y - math.sin(ang) * L * t
            l = T * 0.40 * (1 - t) ** 0.75 * min(1, 0.45 + t * 2.2) * rng.uniform(0.8, 1.08) + T * 0.03
            a = ang + sg * rng.uniform(0.75, 1.0) + (0.12 if passe == 0 else 0)
            aiguilles(px, py, a, l, lum * rng.uniform(0.88, 1.12))
            for u in (0.35, 0.6):
                if l > T * 0.1:
                    aiguilles(px + math.cos(a) * l * u, py - math.sin(a) * l * u, a - sg * 0.6, l * 0.36, lum * rng.uniform(0.9, 1.15))
        aiguilles(x, y, ang, L, lum)
    return im.resize((S, S), Image.LANCZOS)


def quatre(f, S, graine):
    out = Image.new('RGBA', (2 * S, 2 * S))
    for q in range(4):
        out.paste(f(random.Random(graine + q), S), ((q % 2) * S, (q // 2) * S))
    return out


def saule(rng, S):
    im = Image.new('RGBA', (S, S))
    d = ImageDraw.Draw(im)
    for i in range(34):
        t = i / 34
        x = S * (0.08 + 0.84 * rng.random())
        y = S * rng.uniform(0.985, 0.9)
        L = S * rng.uniform(0.6, 0.93)
        ang = math.pi / 2 + rng.uniform(-0.05, 0.05)
        n = 44
        for j in range(n):
            x2 = x + math.cos(ang) * L / n
            y2 = y - math.sin(ang) * L / n
            if not (S * 0.05 < x2 < S * 0.95 and y2 > S * 0.05):
                break
            d.line((x, y, x2, y2), fill=(104, 104, 48, 255), width=2)
            x, y = x2, y2
            ang += rng.uniform(-0.03, 0.03)
            for sg in (-1, 1):
                if rng.random() < 0.8:
                    c = teinte(rng, 0.62 + 0.5 * t)
                    coller(im, feuille(rng, (c[0] * 1.06, c[1] * 1.08, c[2] * 1.05), 0.6), x, y, ang + sg * rng.uniform(0.3, 0.7), S * rng.uniform(0.04, 0.058), S * 0.015)
    return im


def fougere(rng, S):
    W, H = S // 2, S
    im = Image.new('RGBA', (W, H))
    d = ImageDraw.Draw(im)
    n = 21
    for i in range(n):
        t = i / n
        y = H * (0.03 + 0.94 * t)
        l = W * 0.47 * math.sin(math.pi * min(1, 0.16 + 0.86 * t)) ** 0.7
        for sg in (-1, 1):
            a = -math.pi / 2 + sg * (1.25 - 0.45 * t)
            m = max(4, int(l / 7))
            lum = rng.uniform(0.85, 1.15)
            for j in range(m):
                u = (j + 0.5) / m
                px = W / 2 + math.cos(a) * l * u
                py = y - math.sin(a) * l * u
                for s2 in (-1, 1):
                    coller(im, feuille(rng, (80 * lum, 104 * lum, 46 * lum), 0.62), px, py, a + s2 * 1.05, max(5, W * 0.052 * (1 - 0.7 * u)), max(4, W * 0.026))
            d.line((W / 2, y, W / 2 + math.cos(a) * l * 0.95, y - math.sin(a) * l * 0.95), fill=(96, 112, 48, 255), width=2)
    d.line((W / 2, 0, W / 2, H * 0.96), fill=(108, 98, 52, 255), width=4)
    return im


def lierre(rng, W, H):
    """Tapis en haut, retombées de longueurs inégales ; le motif boucle en largeur."""
    M = 160
    im = Image.new('RGBA', (W + 2 * M, H + 2 * M))
    ph = [rng.uniform(0, 6.28) for _ in range(6)]
    prof = lambda x: H * (0.46 + 0.17 * math.sin(2 * math.pi * x / W * 2 + ph[0]) + 0.13 * math.sin(2 * math.pi * x / W * 5 + ph[1]) + 0.14 * math.sin(2 * math.pi * x / W * 11 + ph[2]) + 0.07 * math.sin(2 * math.pi * x / W * 23 + ph[3]))
    n = 5200
    for i in range(n):
        t = i / n
        x = rng.uniform(0, W)
        p = max(H * 0.12, prof(x))
        y = p * rng.random() ** 0.85
        L = H * rng.uniform(0.045, 0.08)
        c = teinte(rng, 0.42 + 0.62 * t)
        spr = feuille(rng, (c[0] * 0.88, c[1] * 0.98, c[2] * 0.95), rng.uniform(0.7, 0.9))
        ang = -math.pi / 2 + rng.gauss(0, 0.75)
        for dx in (-W, 0, W):
            if -M < x + dx < W + M:
                coller(im, spr, x + dx + M, y + M - H * 0.02, ang, L, L * rng.uniform(0.8, 1.0))
    return im.crop((M, M, M + W, M + H))


ATLAS = {
    'feuillu': lambda: quatre(rameau, 1024, 11),
    'sapin': lambda: quatre(branche_sapin, 512, 31),
    'saule': lambda: saule(random.Random(51), 1024),
    'fougere': lambda: fougere(random.Random(61), 1024),
    'lierre': lambda: lierre(random.Random(71), 1024, 512),
}

if __name__ == '__main__':   # python blender/feuillages.py [nom…] : seulement ces atlas
    for nom in sys.argv[1:] or ATLAS:
        ecrire(nom, ATLAS[nom]())
