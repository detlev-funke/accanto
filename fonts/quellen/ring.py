"""Zeichnet fonts/ring.woff2 (Ringschrift): eigene Tengwar-Kursive als Federzug, ohne fremde Schrift als Vorlage.

Nur nötig, wenn die Schrift geändert werden soll; die App braucht das Skript nicht.
Aufruf:  python ring.py <Ziel.woff2>      Braucht: fonttools, brotli, shapely

Jeder Zug ist eine Folge von Punkten (aufrecht gezeichnet, Mittelband 0–400). Hobby-Kurven verbinden sie, SLANT neigt sie,
und eine ovale Feder, die an- und abschwillt, zieht sie nach. Der Text bleibt normales Latein; die Zuordnung steht unten (calt).
"""
import math, sys, pathlib
from shapely.geometry import MultiPoint
from shapely.ops import unary_union
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

SLANT = .56
NIB_W, NIB_H, NIB_A = 74, 33, math.radians(28)

# ---------------------------------------------------------------- Federzug
def hobby(pts):
    """Offene Hobby-Kurve durch alle Punkte -> Bézierstücke"""
    z = [complex(*p) for p in pts]; n = len(z) - 1
    if n == 1: return [(z[0], z[0] + (z[1] - z[0]) / 3, z[0] + 2 * (z[1] - z[0]) / 3, z[1])]
    d = [abs(z[i + 1] - z[i]) for i in range(n)]
    ang = lambda a: math.atan2(a.imag, a.real)
    psi = [0] + [ang((z[i + 1] - z[i]) / (z[i] - z[i - 1])) for i in range(1, n)] + [0]
    # Gleichungssystem für die Winkel theta (Dreiecksmatrix)
    A, B, C, D = [0] * (n + 1), [0] * (n + 1), [0] * (n + 1), [0] * (n + 1)
    B[0], C[0], D[0] = 1, 1, -psi[1]
    for i in range(1, n):
        A[i], B[i], C[i] = 1 / d[i - 1], 2 / d[i - 1] + 2 / d[i], 1 / d[i]
        D[i] = -(2 * psi[i] / d[i - 1] + psi[i + 1] / d[i])
    A[n], B[n], D[n] = 1, 1, 0
    for i in range(1, n + 1):
        m = A[i] / B[i - 1]; B[i] -= m * C[i - 1]; D[i] -= m * D[i - 1]
    t = [0] * (n + 1); t[n] = D[n] / B[n]
    for i in range(n - 1, -1, -1): t[i] = (D[i] - C[i] * t[i + 1]) / B[i]
    out = []
    for i in range(n):
        th, ph = t[i], -psi[i + 1] - t[i + 1]
        st, ct, sp, cp = math.sin(th), math.cos(th), math.sin(ph), math.cos(ph)
        a = math.sqrt(2) * (st - sp / 16) * (sp - st / 16) * (ct - cp); k = (math.sqrt(5) - 1) / 2; k2 = (3 - math.sqrt(5)) / 2
        r, s = (2 + a) / (1 + k * ct + k2 * cp) / 3, (2 - a) / (1 + k * cp + k2 * ct) / 3
        e = z[i + 1] - z[i]; unit = lambda x: complex(math.cos(x), math.sin(x))
        out.append((z[i], z[i] + unit(th) * e * r, z[i + 1] - unit(-ph) * e * s, z[i + 1]))
    return out

def sample(pts):
    res = []
    for a, b, c, d in hobby(pts):
        n = max(6, int(abs(d - a) / 16))
        res += [((1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t ** 3 * d) for t in (k / n for k in range(n))]
    return res + [complex(*pts[-1])]

NIB = [(math.cos(a) * NIB_W / 2, math.sin(a) * NIB_H / 2) for a in (2 * math.pi * k / 20 for k in range(20))]
NIB = [(x * math.cos(NIB_A) - y * math.sin(NIB_A), x * math.sin(NIB_A) + y * math.cos(NIB_A)) for x, y in NIB]

def sweep(pts, prof):
    """prof: [(Anteil der Länge, Federdruck), …]"""
    p = [complex(z.real + z.imag * SLANT, z.imag) for z in sample(pts)]
    run = [0]
    for a, b in zip(p, p[1:]): run.append(run[-1] + abs(b - a))
    def press(u):
        for (u0, w0), (u1, w1) in zip(prof, prof[1:]):
            if u <= u1: f = (u - u0) / (u1 - u0 or 1); f = f * f * (3 - 2 * f); return w0 + (w1 - w0) * f
        return prof[-1][1]
    nibs = [[(z.real + x * w, z.imag + y * w) for x, y in NIB] for z, w in ((z, press(r / run[-1])) for z, r in zip(p, run))]
    return unary_union([MultiPoint(a + b).convex_hull for a, b in zip(nibs, nibs[1:])])

BOW, HAIR = [(0, .35), (.35, 1), (.75, 1.05), (1, .3)], [(0, .3), (.5, .75), (1, .15)]
DOWN, UP = [(0, .3), (.18, 1.05), (.6, 1), (1, .1)], [(0, .75), (.35, 1.05), (.65, .95), (1, .1)]
FLAT, LEAF = [(0, .25), (.4, 1), (1, .15)], [(0, .15), (.55, 1.25), (1, .1)]
DOT = [(0, .7), (.4, 1.35), (1, .35)]

def mv(strokes, dx, dy=0): return [([(x + dx, y + dy) for x, y in pts], pr) for pts, pr in strokes]

# ---------------------------------------------------------------- Bausteine der Tengwar
def stem(kind, x, ini=False, end=False):
    if kind == 'down':
        head = [(x - 330, 300), (x - 250, 430), (x - 60, 455)] if ini else [(x - 55, 335)]
        tail = [(x - 8, -250), (x + 70, -470), (x + 290, -540), (x + 560, -400), (x + 640, -230)] if end else [(x - 12, -230), (x - 85, -435), (x - 230, -515), (x - 330, -445)]
        return [(head + [(x, 412), (x + 6, 180)] + tail, [(0, .15), (.2, .9), (.5, 1.05), (.75, .9), (1, .08)])]
    if kind == 'up':
        top = [(x + 5, 560), (x + 40, 800), (x + 190, 935), (x + 350, 880)]
        if ini: top = [(x + 5, 560), (x - 10, 800), (x - 130, 940), (x - 290, 870), (x - 270, 740), (x - 90, 700), (x + 200, 850), (x + 420, 960)]
        return [([(x - 30, 10), (x - 8, 60), (x, 250)] + top, [(0, .35), (.12, 1), (.45, 1.05), (.75, .75), (1, .08)])]
    if kind == 'both':
        return stem('up', x) + [([(x, 260), (x - 2, -200), (x - 90, -430), (x - 260, -500), (x - 350, -420)], [(0, 1), (.5, 1), (1, .08)])]
    return [([(x - 55, 335), (x, 412), (x + 2, 200), (x - 4, 40), (x + 14, 2)], [(0, .25), (.3, 1), (.75, 1.05), (1, .5)])]

def luva_r(n, closed, x=40, end=False):
    """n Bögen rechts vom Schaft"""
    s, w = [], 225
    for i in range(n):
        a = x + i * w; last = i == n - 1
        rise = [(a, 110), (a + 85, 350), (a + 165, 408), (a + 238, 300)]
        if not last: s.append((rise + [(a + 238, 130), (a + 222, 5)], [(0, .3), (.3, .8), (.7, 1.1), (1, .55)]))
        elif closed:
            s.append((rise + [(a + 205, 90), (a + 90, 8), (x + 5, 22), (x - 95, 55)], [(0, .3), (.3, .8), (.55, 1.1), (1, .15)]))
        elif end: s.append((rise + [(a + 232, 90), (a + 310, -40), (a + 480, 5), (a + 620, 170)], [(0, .3), (.2, .85), (.45, 1.1), (1, .06)]))
        else: s.append((rise + [(a + 222, 90), (a + 140, 2), (a + 66, 40), (a + 88, 98)], [(0, .3), (.25, .8), (.55, 1.1), (1, .25)]))
    return s

def luva_l(n, closed, x=300, ini=False):
    """n Bögen links vom Schaft, Schaft bei x + (n-1)*w; closed = Deckstrich"""
    s, w = [], 225
    for i in range(n):
        a = x + i * w
        s.append(([(a + 6, 335), (a - 85, 405), (a - 215, 300), (a - 238, 130), (a - 165, 2), (a - 60, 70), (a + 2, 190)], [(0, .45), (.4, 1.1), (.7, .95), (1, .3)]))
    if closed: s.append(([(x - 420 if ini else x - 300, 330 if ini else 372), (x - 210, 432), (x + (n - 1) * w - 80, 408), (x + (n - 1) * w + 75, 442)], FLAT))
    return s

# Name -> (Züge, Breite, Anker für das Vokalzeichen)
G = {}
TRACK = 38       # Luft zwischen den Zeichen
def glyph(name, strokes, width, anchor=(150, 0)): G[name] = (strokes, width, anchor)

def tengwa(name, kind, side, n, closed):
    wide = 225 * (n - 1)
    for suffix, ini, end in (('', 0, 0), ('.ini', 1, 0), ('.end', 0, 1)):
        if side == 'r':
            s = stem(kind, 40, ini=ini) + luva_r(n, closed, end=end)
            glyph(name + suffix, s, 345 + wide, (175 + wide / 2, 0))
            if end and closed: s += [([(100 + wide, 10), (330 + wide, -30), (520 + wide, 60), (610 + wide, 210)], [(0, .4), (.4, .8), (1, .06)])]
        else:
            s = stem(kind, 300 + wide, ini=ini and kind == 'up', end=end and kind == 'down') + luva_l(n, closed, ini=ini)
            if end and kind != 'down': s += [([(296 + wide, 80), (350 + wide, 0), (520 + wide, 30), (640 + wide, 190)], [(0, .8), (.3, .8), (1, .06)])]
            glyph(name + suffix, s, 385 + wide, (130 + wide / 2, 0))

for name, *spec in [('t', 'down', 'r', 1, 0), ('p', 'down', 'r', 1, 1), ('k', 'down', 'l', 1, 1), ('d', 'down', 'r', 2, 0), ('b', 'down', 'r', 2, 1), ('g', 'down', 'l', 2, 1),
                    ('f', 'up', 'r', 1, 1), ('v', 'up', 'r', 2, 1), ('ch', 'up', 'l', 1, 1), ('sch', 'up', 'l', 1, 0), ('j', 'up', 'l', 2, 0),
                    ('n', 'short', 'r', 2, 0), ('m', 'short', 'r', 2, 1), ('ng', 'short', 'l', 2, 1), ('r.ore', 'short', 'r', 1, 0), ('w', 'short', 'r', 1, 1)]:
    tengwa(name, *spec)

def free(name, strokes, width, anchor, end=None, ini=None):
    glyph(name, strokes, width, anchor)
    glyph(name + '.end', strokes[:-1] + end if end else strokes, width, anchor)
    glyph(name + '.ini', strokes + ini if ini else strokes, width, anchor)

R = [([(-40, 330), (40, 408), (120, 250), (165, 60)], [(0, .25), (.45, 1.1), (1, .5)]),
     ([(330, 425), (262, 260), (150, 20), (-10, -230), (-190, -340), (-290, -240), (-180, -150)], [(0, .75), (.3, 1.05), (.7, .8), (1, .1)])]
free('r', R, 330, (150, 0), ini=[([(-300, 250), (-230, 390), (-90, 400), (40, 408)], HAIR)])
free('rr', R + [([(10, -30), (130, 25), (250, -20), (370, 40)], HAIR)], 340, (150, 0))
L = [([(-90, 330), (-10, 425), (170, 398), (400, 440)], FLAT),
     ([(195, 400), (60, 280), (10, 40), (70, -190), (260, -260), (430, -150), (450, 0)], [(0, .4), (.35, 1.1), (.65, 1), (1, .08)])]
Lend = [([(195, 400), (60, 280), (10, 40), (70, -210), (290, -310), (600, -190), (800, 60)], [(0, .4), (.3, 1.1), (.6, 1), (1, .06)])]
free('l', L, 390, (150, 25), end=Lend, ini=[([(-90, 330), (-190, 270), (-300, 330), (-280, 440), (-170, 450), (-60, 380)], HAIR)])
free('ll', [L[0], ([(120, 150), (230, 205), (330, 180), (420, 230)], HAIR), L[1]], 390, (150, 25), end=Lend)
free('s', [([(395, 560), (270, 545), (110, 400), (35, 190), (110, 10), (245, 75), (235, 215), (130, 255), (60, 170)], [(0, .1), (.3, .95), (.6, 1.1), (1, .2)])], 300, (150, 130),
     end=[([(620, 470), (520, 610), (300, 560), (110, 400), (35, 190), (110, 10), (245, 75), (235, 215), (130, 255), (60, 170)], [(0, .06), (.4, .95), (.7, 1.1), (1, .2)])])
free('z', [([(330, 470), (400, 570), (300, 620), (190, 530), (235, 425), (330, 430)], [(0, .2), (.5, 1), (1, .3)]),
           ([(235, 425), (90, 330), (30, 170), (100, 8), (245, 70), (235, 210), (130, 250), (60, 170)], [(0, .5), (.4, 1.1), (1, .2)])], 310, (120, 180))
free('sz', [([(-60, 0), (60, -30), (215, 90), (280, 270), (205, 408), (70, 350), (70, 210), (180, 170), (250, 240)], [(0, .1), (.35, 1), (.65, 1.1), (1, .2)]),
            ([(60, -30), (-70, -130), (-20, -270), (130, -250), (150, -160)], [(0, .5), (.5, 1), (1, .2)])], 310, (150, 0))
free('h', [([(-60, 560), (40, 640), (125, 520), (185, 250), (290, 20), (420, 60)], [(0, .1), (.3, 1), (.65, 1.1), (1, .15)]),
           ([(178, 285), (110, 110), (-20, -10), (-120, 30)], [(0, .8), (.5, .9), (1, .12)])], 360, (230, 40),
     ini=[([(-60, 560), (-180, 520), (-290, 610), (-230, 740), (-90, 720), (40, 640)], HAIR)])
free('i.yan', [([(-20, 40), (50, 10), (130, 180), (190, 400), (240, 250), (300, 20), (400, 70)], [(0, .2), (.3, .7), (.5, 1), (.8, 1.1), (1, .15)])], 330, (190, 10))
free('u.ure', [([(190, 405), (50, 300), (30, 110), (130, 0), (260, 110), (270, 300), (170, 408), (80, 380)], [(0, .6), (.3, 1.1), (.6, .8), (.85, 1), (1, .2)])], 320, (150, 0))
x = G['k'][0] + [([(290, -30), (400, -110), (430, -250), (320, -300), (250, -220)], [(0, .8), (.5, .95), (1, .1)])]
free('x', x, 400, (130, 0))

# Doppelungsstrich unter, Nasalstrich über dem Zeichen
under = lambda w: [([(20, -95), (w * .3, -55), (w * .62, -105), (w * .95, -50)], FLAT)]
over = lambda w: [([(-20, 500), (w * .3, 555), (w * .62, 500), (w * .95, 560)], FLAT)]
for name, base in [('tt', 't'), ('pp', 'p'), ('ck', 'k'), ('dd', 'd'), ('bb', 'b'), ('gg', 'g'), ('ff', 'f'), ('nn', 'n'), ('mm', 'm')]:
    for sfx in ('', '.ini', '.end'): s, w, a = G[base + sfx]; glyph(name + sfx, s + mv(under(w - 60), 60 if base in 'tpdbnmf' else -10), w, a)
for name, base in [('nt', 't'), ('mp', 'p'), ('nk', 'k'), ('nd', 'd'), ('mb', 'b')]:
    for sfx in ('', '.ini', '.end'): s, w, a = G[base + sfx]; glyph(name + sfx, s + over(w - 40), w, (a[0], 130))
for name, base in [('st', 't'), ('sp', 'p')]:
    for sfx in ('', '.end'):
        s, w, a = G[base + sfx]; glyph(name + sfx, G['s'][0] + mv(s, 300), w + 300, (a[0] + 330, 0))
    G[name + '.ini'] = G[name]

# Vokalzeichen (Tehtar): Breite 0, sitzen durch GPOS über dem folgenden Mitlaut; Nullpunkt = Mitte über dem Mittelband
T = {'a': [([(-150, 510), (-70, 590), (0, 725), (40, 600), (130, 530), (215, 590)], [(0, .1), (.4, .95), (.6, 1), (1, .1)])],
     'e': [([(-60, 505), (10, 600), (130, 760)], LEAF)],
     'i': [([(-5, 560), (12, 600), (30, 640)], DOT)],
     'o': [([(-90, 560), (-40, 690), (80, 715), (110, 610), (20, 530), (-40, 490)], [(0, .15), (.45, 1.05), (1, .1)])],
     'u': [([(130, 690), (60, 745), (-60, 690), (-70, 570), (30, 530), (150, 580)], [(0, .1), (.5, 1.05), (1, .1)])],
     'y': [([(-75, 560), (-60, 595), (-45, 630)], DOT), ([(65, 560), (80, 595), (95, 630)], DOT)]}
dots = lambda y: [([(-70, y), (-58, y + 28), (-46, y + 56)], [(0, .5), (.5, 1), (1, .3)]), ([(50, y), (62, y + 28), (74, y + 56)], [(0, .5), (.5, 1), (1, .3)])]
T['ae'], T['oe'], T['ue'] = T['a'] + dots(800), T['o'] + dots(790), T['u'] + dots(810)
VOWELS = list(T)
carrier = [([(-45, 330), (28, 412), (34, 200), (60, 25), (150, 20), (210, 95)], [(0, .2), (.35, 1.1), (.7, 1), (1, .1)])]
carrier_end = [([(-45, 330), (28, 412), (34, 200), (80, -10), (250, -45), (420, 40), (530, 210)], [(0, .2), (.28, 1.1), (.5, 1), (1, .05)])]
for v, s in T.items():
    glyph(v, s, 0)
    glyph(v + '.car', carrier + mv(s, 45), 205); glyph(v + '.carend', carrier_end + mv(s, 45), 230)
glyph('ie', stem('down', 50) + mv(T['i'], 60), 190); glyph('ie.end', stem('down', 50, end=True) + mv(T['i'], 60), 230)

# Ziffern bleiben arabisch, damit Uhrzeiten und Preise lesbar sind
F = {'0': [([(190, 520), (60, 400), (30, 160), (130, 0), (270, 120), (300, 370), (190, 520)], [(0, .7), (.3, 1.1), (.6, .7), (1, 1)])],
     '1': [([(50, 400), (130, 455), (190, 530), (178, 260), (165, 0)], [(0, .1), (.25, .7), (.6, 1.1), (1, .5)])],
     '2': [([(50, 400), (120, 525), (260, 460), (220, 260), (20, 10), (140, 30), (300, 0), (380, 90)], [(0, .2), (.25, 1), (.5, .8), (.8, 1.1), (1, .1)])],
     '3': [([(60, 440), (160, 530), (260, 440), (140, 300), (270, 200), (190, 10), (40, 0), (0, 80)], [(0, .2), (.3, 1), (.7, 1.1), (1, .1)])],
     '4': [([(210, 530), (110, 330), (20, 160), (180, 175), (340, 200)], [(0, .5), (.5, 1), (1, .3)]), ([(240, 330), (215, 100), (120, -150), (-10, -190)], DOWN)],
     '5': [([(110, 500), (70, 300), (210, 300), (270, 160), (170, 0), (20, 10), (-20, 90)], [(0, .6), (.4, .9), (.7, 1.1), (1, .1)]), ([(105, 500), (220, 490), (350, 560)], FLAT)],
     '6': [([(330, 560), (160, 450), (45, 210), (120, 0), (260, 90), (230, 250), (110, 240), (50, 150)], [(0, .1), (.35, 1), (.65, 1.1), (1, .3)])],
     '7': [([(20, 430), (70, 500), (200, 480), (330, 520)], FLAT), ([(330, 520), (200, 260), (120, 0), (20, -150)], [(0, .6), (.5, 1.1), (1, .1)])],
     '8': [([(270, 450), (170, 530), (70, 430), (160, 280), (270, 140), (150, 0), (30, 110), (150, 270), (280, 400), (270, 450)], [(0, .6), (.3, 1.1), (.6, 1), (1, .6)])],
     '9': [([(280, 400), (180, 530), (60, 420), (110, 270), (240, 300), (290, 420), (230, 160), (90, -100), (-60, -160)], [(0, .7), (.3, 1.05), (.7, 1), (1, .1)])]}
for d, s in F.items(): glyph('fig' + d, s, 350 if d != '1' else 290)

dot = lambda x, y: ([(x - 8, y - 20), (x, y), (x + 12, y + 30)], DOT)
P = {'comma': (',', [([(60, 60), (80, 0), (10, -110)], [(0, 1.1), (.4, 1), (1, .1)])], 150), 'period': ('.', [dot(70, 20)], 160),
     'colon': (':', [dot(70, 20), dot(80, 280)], 170), 'semicolon': (';', [([(60, 60), (80, 0), (10, -110)], [(0, 1.1), (.4, 1), (1, .1)]), dot(80, 280)], 170),
     'exclam': ('!', [([(90, 640), (130, 520), (60, 380), (110, 240), (70, 150)], [(0, .15), (.4, 1.15), (1, .2)]), dot(60, 10)], 210),
     'question': ('?', [([(40, 480), (110, 640), (270, 610), (250, 440), (110, 330), (140, 210), (90, 150)], [(0, .15), (.35, 1.1), (.7, .9), (1, .2)]), dot(80, 10)], 320),
     'hyphen': ('-\u2011', [([(10, 180), (90, 225), (180, 180), (260, 220)], FLAT)], 290), 'dash': ('–—−', [([(0, 180), (150, 240), (320, 170), (470, 230)], FLAT)], 490),
     'quotelow': ('„', [([(70, 70), (80, 0), (0, -110)], DOWN), ([(170, 70), (180, 0), (100, -110)], DOWN)], 250), 'quotehigh': ('“”"', [([(30, 700), (60, 600), (0, 500)], LEAF), ([(130, 700), (160, 600), (100, 500)], LEAF)], 210),
     'quotelow1': ('‚', [([(70, 70), (80, 0), (0, -110)], DOWN)], 150), 'quotehigh1': ("’‘'", [([(30, 700), (60, 600), (0, 500)], LEAF)], 110),
     'guilleft': ('«‹', [([(190, 330), (40, 200), (150, 70)], BOW), ([(320, 330), (170, 200), (280, 70)], BOW)], 340), 'guilright': ('»›', [([(60, 330), (210, 200), (60, 70)], BOW), ([(190, 330), (340, 200), (190, 70)], BOW)], 370),
     'parenleft': ('([{', [([(260, 760), (90, 560), (50, 250), (110, -60), (230, -170)], [(0, .1), (.5, 1.1), (1, .1)])], 230), 'parenright': (')]}', [([(40, 760), (160, 600), (170, 250), (60, -20), (-90, -170)], [(0, .1), (.5, 1.1), (1, .1)])], 230),
     'slash': ('/', [([(30, -120), (110, 260), (190, 640)], [(0, .2), (.5, 1), (1, .2)])], 230), 'bar': ('|', [([(60, -120), (60, 260), (60, 640)], HAIR)], 150),
     'plus': ('+', [([(20, 200), (150, 205), (290, 215)], FLAT), ([(150, 350), (152, 200), (145, 60)], FLAT)], 320), 'equal': ('=', [([(20, 140), (150, 155), (290, 145)], FLAT), ([(20, 260), (150, 275), (290, 265)], FLAT)], 320),
     'asterisk': ('*', [([(120, 640), (120, 520), (120, 400)], LEAF), ([(20, 590), (120, 520), (220, 450)], LEAF), ([(20, 450), (120, 520), (220, 590)], LEAF)], 250),
     'percent': ('%', [([(110, 520), (40, 440), (100, 350), (170, 440), (110, 520)], BOW), ([(330, 170), (260, 90), (320, 0), (390, 90), (330, 170)], BOW), ([(80, -20), (210, 260), (340, 540)], HAIR)], 430),
     'ampersand': ('&', [([(400, 210), (300, 40), (120, 0), (30, 110), (130, 260), (260, 400), (190, 530), (90, 450), (170, 240), (300, 60), (420, 0)], [(0, .1), (.3, 1.05), (.6, .8), (.85, 1.1), (1, .2)])], 440),
     'euro': ('€', [([(340, 470), (220, 530), (90, 380), (70, 150), (180, 0), (320, 70)], [(0, .2), (.45, 1.1), (1, .15)]), ([(0, 310), (120, 325), (270, 320)], FLAT), ([(-10, 200), (110, 215), (260, 210)], FLAT)], 370),
     'at': ('@', [([(300, 300), (210, 340), (140, 200), (200, 90), (300, 200), (330, 330), (310, 110), (430, 110), (500, 300), (360, 500), (130, 440), (20, 190), (110, -60), (330, -110)], [(0, .4), (.3, .9), (.6, .8), (.85, 1), (1, .1)])], 540),
     'hash': ('#', [([(110, -20), (130, 260), (140, 540)], HAIR), ([(260, -20), (280, 260), (290, 540)], HAIR), ([(20, 350), (200, 360), (390, 370)], FLAT), ([(0, 170), (180, 180), (370, 190)], FLAT)], 400),
     'underscore': ('_', [([(0, -90), (180, -80), (360, -90)], FLAT)], 370), 'tilde': ('~', [([(10, 180), (90, 250), (190, 170), (290, 240)], FLAT)], 320),
     'degree': ('°', [([(100, 640), (30, 560), (90, 480), (170, 560), (100, 640)], BOW)], 210), 'bullet': ('·•', [dot(80, 200)], 170),
     'ellipsis': ('…', [dot(60, 20), dot(200, 20), dot(340, 20)], 430),
     'section': ('§', [([(270, 560), (170, 620), (90, 520), (190, 400), (270, 270), (160, 190)], BOW), ([(160, 440), (70, 320), (190, 200), (250, 70), (150, -30), (50, 40)], BOW)], 320)}

# ---------------------------------------------------------------- Umrisse und Schrift
def outline(strokes):
    pen = TTGlyphPen(None)
    if strokes:
        shape = unary_union([sweep(*s) for s in strokes]).buffer(0).simplify(.9)
        for poly in getattr(shape, 'geoms', [shape]):
            for i, ring in enumerate([poly.exterior, *poly.interiors]):
                pts = [(round(x), round(y)) for x, y in ring.coords[:-1]]
                area = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(pts, pts[1:] + pts[:1]))
                if abs(area) < 60: continue
                if (area > 0) == (i == 0): pts.reverse()      # außen rechtsherum, innen linksherum
                pen.moveTo(pts[0])
                for q in pts[1:]: pen.lineTo(q)
                pen.closePath()
    return pen.glyph()

def write_font(dest, name, glyphs, widths, cmap, features):
    """Gemeinsamer Rahmen beider Ringschriften. glyphs: Name -> Zeichenumriss, .notdef und space zuerst"""
    order = list(glyphs)
    fb = FontBuilder(1000, isTTF=True)
    fb.setupGlyphOrder(order); fb.setupCharacterMap(cmap); fb.setupGlyf(glyphs)
    fb.setupHorizontalMetrics({n: (round(widths[n]), getattr(glyphs[n], 'xMin', 0) or 0) for n in order})
    fb.setupHorizontalHeader(ascent=1000, descent=-560)
    fb.setupOS2(version=4, sTypoAscender=1000, sTypoDescender=-560, sTypoLineGap=0, usWinAscent=1050, usWinDescent=600, sxHeight=400, sCapHeight=640, fsType=0, fsSelection=0x01 | 0x80)
    fb.setupPost(italicAngle=-math.degrees(math.atan(SLANT)))
    fb.setupNameTable({'familyName': name, 'styleName': 'Italic', 'uniqueFontIdentifier': f'{name} 1.0', 'fullName': name, 'psName': name.replace(' ', '') + '-Italic', 'version': 'Version 1.0',
        'copyright': 'Copyright 2026 The Accanto Authors', 'licenseDescription': 'This Font Software is licensed under the SIL Open Font License, Version 1.1.', 'licenseInfoURL': 'https://openfontlicense.org'})
    fb.addOpenTypeFeatures(features)
    f = fb.font; f['head'].fontRevision = 1.0; f['head'].macStyle = 2
    f.flavor = 'woff2'; f.save(dest)
    print(dest, len(order), 'Zeichen', pathlib.Path(dest).stat().st_size, 'Bytes')

def main(dest):
    cmap = {32: 'space', 0xa0: 'space'}
    for name, (chars, strokes, w) in P.items():
        if name in ('exclam', 'question', 'quotehigh', 'quotehigh1', 'parenright'): strokes, w = mv(strokes, 90), w + 90    # Platz für Oberlängen davor
        glyph(name, strokes, w)
        for c in chars: cmap[ord(c)] = name
    for d in '0123456789': cmap[ord(d)] = 'fig' + d
    glyph('c', *G['k'][:2], G['k'][2]); glyph('q', *G['k'][:2], G['k'][2])
    for sfx in ('.ini', '.end'): G['c' + sfx] = G['q' + sfx] = G['k' + sfx]
    alias = {'äæ': 'ae', 'öœø': 'oe', 'ü': 'ue', 'áàâãå': 'a', 'éèêë': 'e', 'íìîï': 'i', 'óòôõ': 'o', 'úùû': 'u', 'ýÿ': 'y', 'ñ': 'n', 'ç': 's', 'ſ': 's', 'ßẞ': 'sz', **{c: c for c in 'abcdefghijklmnopqrstuvwxyz'}}
    for chars, name in alias.items():
        for c in chars: cmap[ord(c)] = name; u = c.upper(); cmap.update({ord(u): name} if len(u) == 1 else {})
    order = ['.notdef', 'space'] + list(G)
    G['.notdef'], G['space'] = ([], 250, 0), ([], 390, 0)
    cons = [n for n in G if n + '.end' in G and n not in ('ie',)]
    V, C = ' '.join(VOWELS), ' '.join(cons)
    pairs = {'t t': 'tt', 'p p': 'pp', 'c k': 'ck', 'k k': 'ck', 'c c': 'ck', 'd d': 'dd', 'b b': 'bb', 'g g': 'gg', 'f f': 'ff', 'n n': 'nn', 'm m': 'mm', 'l l': 'll', 'r r': 'rr', 's s': 'sz', 't z': 'z', 'z z': 'z',
             'n t': 'nt', 'm p': 'mp', 'n k': 'nk', 'n d': 'nd', 'm b': 'mb', 'n g': 'ng', 's t': 'st', 's p': 'sp', 'c h': 'ch', 's c h': 'sch', 'i e': 'ie', 'p h': 'f'}
    features = f"""
languagesystem DFLT dflt; languagesystem latn dflt;
@V = [{V}]; @C = [{C}]; @Ci = [{' '.join(n + '.ini' for n in cons)}]; @Ce = [{' '.join(n + '.end' for n in cons)}];
@car = [{' '.join(v + '.car' for v in VOWELS)}]; @carend = [{' '.join(v + '.carend' for v in VOWELS)}];
@L = [@V @C @Ci @car ie];
lookup digraph {{ {' '.join(f'sub {k} by {v};' for k, v in sorted(pairs.items(), key=lambda p: -len(p[0])))} }} digraph;
lookup zwielaut {{ sub [a e] i' by i.yan; sub [a e ae] u' by u.ure; sub q u' by w; }} zwielaut;     # ai ei / au eu äu / qu
lookup r {{ ignore sub r' @V; ignore sub r' ie; sub r' by r.ore; }} r;                        # r vor Vokal, sonst die kurze Form
lookup traeger {{ ignore sub @V' @C; sub @V' by @car; }} traeger;                              # Vokal ohne folgenden Mitlaut steht auf einem Träger
lookup schluss {{ ignore sub [@C @car ie]' [@L {' '.join(P)}]; sub @L @L @C' by @Ce; sub @L @L @car' by @carend; sub @L @L ie' by ie.end; }} schluss;
lookup anfang {{ ignore sub @L @C'; sub @C' @L @L @L by @Ci; }} anfang;
feature calt {{ lookup digraph; lookup zwielaut; lookup r; lookup traeger; lookup schluss; lookup anfang; }} calt;
feature kern {{ {' '.join(f"pos @V' <{round(G[n][2][0] + G[n][2][1] * .0)} {round(G[n][2][1])} 0 0> [{n} {n}.ini {n}.end];" for n in cons)} }} kern;
"""
    write_font(dest, 'Accanto Ringschrift', {n: outline(G[n][0]) for n in order}, {n: G[n][1] + (TRACK if n not in T and n != 'space' else 0) for n in order}, cmap, features)

if __name__ == '__main__': main(sys.argv[1])
