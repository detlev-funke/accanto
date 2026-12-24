"""Baut fonts/suetterlin.woff2 aus den METAFONT-Quellen "wesu" (CTAN: schulschriften, Walter Entenmann, LPPL).

Nur nötig, wenn die Schrift geändert werden soll; die App braucht das Skript nicht.
Aufruf:  python suetterlin.py <…/schulschriften/source/wesu> <Ziel.woff2>
Braucht: mpost (TeX Live), fonttools, brotli, skia-pathops

Änderungen gegenüber dem Original (LPPL 1.3c, Abschnitt 6b):
- Mittellinien mit MetaPost erzeugt, waagerecht um CX gestaucht, mit runder Feder PEN nachgezogen.
- TeX-Ligaturtabelle durch OpenType "calt" ersetzt: Endformen, langes/rundes s, unverbundene Versalfolgen, St.
- Akzentbuchstaben, Apostrophe, Auslassungspunkte, Unterstrich und einige Satzzeichen ergänzt.
"""
import re, shutil, subprocess, sys, tempfile, pathlib
import pathops
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.cu2quPen import Cu2QuPen

CX, PEN, DOT = 0.80, 2.5, 4.6     # Stauchung, Strichstärke und Punktgröße in Einheiten von wesu (Mittelband = 20)
U = 20                            # Font-Einheiten je wesu-Einheit (1 em = 50)
SPACE = 17

def run_mpost(src):
    tmp = pathlib.Path(tempfile.mkdtemp())
    for f in pathlib.Path(src).glob('*.mf'): shutil.copy(f, tmp)
    (tmp / 'run.mp').write_text('outputtemplate:="%c.mps"; mode:=lowres;\n'
        'def dumpw = message "W " & decimal charcode & " " & decimal (w/ut) enddef;\n'
        'extra_endchar:=extra_endchar & "dumpw;"; input wesu14.mf\n')
    out = subprocess.run(['mpost', '-mem=mfplain', '-interaction=nonstopmode', 'run.mp'], cwd=tmp, capture_output=True, text=True).stdout
    widths = {int(c): float(w) for c, w in re.findall(r'^W (\d+) ([\d.]+)', out, re.M)}
    ut = None
    glyphs = {}
    for code in widths:
        strokes, dots, cur = [], [], []
        for line in (tmp / f'{code}.mps').read_text().splitlines():
            t = line.split()
            if line.startswith(('%', ' ')): continue
            st = []
            for tok in t:
                if tok == 'newpath': cur = []
                elif tok == 'moveto': cur.append(('M', st)); st = []
                elif tok == 'lineto': cur.append(('L', st)); st = []
                elif tok == 'curveto': cur.append(('C', st)); st = []
                elif tok == 'stroke': strokes.append(cur)
                elif tok == 'fill': dots.append(cur)
                elif tok not in ('closepath', 'showpage'): st.append(float(tok))
        glyphs[code] = (strokes, dots)
    shutil.rmtree(tmp)
    ut = glyphs[97][0][0][1][1][1] / 20      # "a" beginnt mit einem Strich bis genau ans Mittelband
    sc = lambda paths: [[(op, [v / ut for v in p]) for op, p in path] for path in paths]
    return {c: (sc(s), [centre(d) for d in sc(ds)], widths[c]) for c, (s, ds) in glyphs.items()}

def centre(path):
    xs = [p[i] for _, p in path for i in range(0, len(p), 2)]; ys = [p[i] for _, p in path for i in range(1, len(p), 2)]
    return (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2

def line(*pts): return [('M' if i == 0 else 'L', list(p)) for i, p in enumerate(pts)]
def shift(path, dx, dy): return [(op, [v + (dy if i % 2 else dx) for i, v in enumerate(p)]) for op, p in path]

def outline(strokes, dots):
    """Mittellinien (wesu-Einheiten) -> Umriss (Font-Einheiten)"""
    result = pathops.Path()
    for path in strokes:
        p = pathops.Path(); pen = p.getPen()
        for op, v in path:
            pts = [(v[i] * CX * U, v[i + 1] * U) for i in range(0, len(v), 2)]
            {'M': pen.moveTo, 'L': pen.lineTo, 'C': pen.curveTo}[op](*pts)
        pen.endPath()
        p.stroke(PEN * U, pathops.LineCap.ROUND_CAP, pathops.LineJoin.ROUND_JOIN, 4); p.convertConicsToQuads()
        result = pathops.op(result, p, pathops.PathOp.UNION, fix_winding=True)
    for x, y in dots:
        r, k = DOT * U / 2, DOT * U / 2 * .5523; x, y = x * CX * U, y * U
        p = pathops.Path(); pen = p.getPen(); pen.moveTo((x + r, y))
        pen.curveTo((x + r, y + k), (x + k, y + r), (x, y + r)); pen.curveTo((x - k, y + r), (x - r, y + k), (x - r, y))
        pen.curveTo((x - r, y - k), (x - k, y - r), (x, y - r)); pen.curveTo((x + k, y - r), (x + r, y - k), (x + r, y)); pen.closePath()
        result = pathops.op(result, p, pathops.PathOp.UNION, fix_winding=True)
    pen = TTGlyphPen(None)
    result.draw(Cu2QuPen(pen, 1.0, reverse_direction=True))
    return pen.glyph()

def main(src, dest):
    g = run_mpost(src)
    out, cmap = {}, {}
    def add(name, data, uni=None):
        out[name] = data
        for u in ([uni] if isinstance(uni, int) else uni or []): cmap[u] = name
    lower, upper = 'abcdefghijklmnopqrstuvwxyz', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
    for i, c in enumerate(lower):
        if c != 's': add(c, g[97 + i], ord(c)); add(c + '.end', g[161 + i])
    # s: Grundform ist das lange s, "round" das runde; ſ (U+017F) bleibt immer lang
    add('s', g[115], ord('s')); add('s.end', g[179]); add('longs', g[115], 0x17f); add('longs.end', g[179])
    add('s.round', g[24]); add('s.roundend', g[25])
    for i, c in enumerate(upper): add(c, g[65 + i], ord(c)); add(c + '.end', g[129 + i])
    for name, u, a, b in [('adieresis', 0xe4, 228, 187), ('odieresis', 0xf6, 246, 188), ('udieresis', 0xfc, 252, 189), ('germandbls', [0xdf, 0x1e9e], 255, 29),
                          ('Adieresis', 0xc4, 196, 155), ('Odieresis', 0xd6, 214, 156), ('Udieresis', 0xdc, 220, 157)]:
        add(name, g[a], u); add(name + '.end', g[b])
    add('S_t', g[27]); add('S_t.end', g[158])

    # Akzente: kurze Striche über dem Buchstabenkörper
    marks = {'acute': [line((-2.5, 0), (3.5, 6))], 'grave': [line((-3.5, 6), (2.5, 0))], 'circumflex': [line((-5, 0), (0, 5.5), (5, 0))],
             'tilde': [[('M', [-6, 1]), ('C', [-3, 7, 2, -1, 6, 5])]], 'dieresis': [line((-6, 0), (-2, 4.5)), line((2, 0), (6, 4.5))], 'ring': []}
    centres = {'a': 12, 'e': 9, 'i': 6, 'o': 12, 'u': 12, 'n': 12, 'y': 14, 'A': 19, 'E': 14, 'I': 14, 'O': 17, 'U': 24, 'N': 22}
    accented = {'acute': 'áéíóúýÁÉÍÓÚ', 'grave': 'àèìòùÀÈÌÒÙ', 'circumflex': 'âêîôûÂÊÎÔÛ', 'tilde': 'ãñõÃÑÕ', 'dieresis': 'ëïÿËÏ'}
    import unicodedata
    extra_l, extra_u = [], []
    for mark, chars in accented.items():
        for ch in chars:
            base = unicodedata.normalize('NFD', ch)[0]
            name = base + mark; (extra_l if base.islower() else extra_u).append(name)
            for suffix in ('', '.end'):
                body = {'i': 'i', 'u': 'n'}.get(base, base)          # u trägt schon einen Bogen, also n-Form
                s, d, w = out[body + suffix]
                if base == 'i': s = [p for p in s if min(p[k][1][1] for k in range(len(p))) < 21]   # i-Punkt weg
                up = 26 if base.islower() else 45
                add(name + suffix, (s + [shift(p, centres[base], up) for p in marks[mark]], d, w), None if suffix else ord(ch))
    ced = [('M', [0, -1]), ('C', [6, -6, 2, -12, -4, -9])]
    for base, x in (('c', 3), ('C', 12)):
        (extra_l if base == 'c' else extra_u).append(base + 'cedilla')
        for suffix in ('', '.end'):
            s, d, w = out[base + suffix]; add(base + 'cedilla' + suffix, (s + [shift(ced, x, 0)], d, w), None if suffix else ord('ç' if base == 'c' else 'Ç'))

    sym = {35: '#', 159: '§', 42: '*', 37: '%', 38: '&', 36: '$', 43: '+', 45: '-‑', 47: '/', 62: '>', 61: '=', 60: '<', 21: '–−', 22: '—', 19: '«', 20: '»',
           14: '‹', 15: '›', 64: '@', 160: '€', 33: '!', 34: '"“”', 91: '[', 93: ']', 39: "'’‘", 40: '(', 41: ')', 44: ',', 46: '.', 58: ':', 59: ';', 63: '?', 18: '„'}
    for code, chars in sym.items(): add(f'sym{code}', g[code], [ord(c) for c in chars])
    for i in range(10): add(f'fig{i}', g[48 + i], 48 + i)
    q = g[44]; add('quotesinglbase', q, 0x201a)
    add('ellipsis', ([], [(5, 0), (15, 0), (25, 0)], 30), 0x2026)
    add('underscore', ([line((0, -4), (25, -4))], [], 25), ord('_'))
    add('bar', ([line((8, -10), (8, 42))], [], 16), ord('|'))
    add('backslash', ([line((3, 40), (20, 0))], [], 25), ord('\\'))
    add('asciitilde', ([shift([('M', [-9, 8]), ('C', [-4, 17, 4, 2, 9, 11])], 13, 0)], [], 26), ord('~'))
    add('periodcentered', ([], [(7, 12)], 14), [0xb7, 0x2022])
    add('degree', ([[('M', [12, 35]), ('C', [12, 41, 3, 41, 3, 35]), ('C', [3, 29, 12, 29, 12, 35])]], [], 15), 0xb0)
    add('space', ([], [], SPACE), [32, 0xa0])
    add('.notdef', ([line((4, 0), (4, 38), (22, 38), (22, 0), (4, 0))], [], 26))

    order = ['.notdef'] + [n for n in out if n != '.notdef']
    glyphs = {n: outline(*out[n][:2]) for n in order}
    fb = FontBuilder(1000, isTTF=True)
    fb.setupGlyphOrder(order); fb.setupCharacterMap(cmap); fb.setupGlyf(glyphs)
    def advance(n):
        w = round(out[n][2] * (1 if n == 'space' else CX) * U)
        # Endformen verbinden nicht, also darf nichts in das nächste Zeichen ragen
        return max(w, glyphs[n].xMax + 40) if n.endswith(('.end', '.roundend')) else w
    fb.setupHorizontalMetrics({n: (advance(n), getattr(glyphs[n], 'xMin', 0) or 0) for n in order})
    fb.setupHorizontalHeader(ascent=1130, descent=-430)
    fb.setupOS2(version=4, sTypoAscender=1130, sTypoDescender=-430, sTypoLineGap=0, usWinAscent=1200, usWinDescent=460, sxHeight=400, sCapHeight=800, fsType=0, fsSelection=0x40 | 0x80)
    fb.setupPost()
    fb.setupNameTable({'familyName': 'Accanto Suetterlin', 'styleName': 'Regular', 'uniqueFontIdentifier': 'Accanto Suetterlin 1.0', 'fullName': 'Accanto Suetterlin', 'psName': 'AccantoSuetterlin-Regular', 'version': 'Version 1.0',
        'copyright': 'Derived from the METAFONT font "wesu" (package schulschriften), (c) Walter Entenmann. This is a modified version, not supported by the original author.',
        'licenseDescription': 'LaTeX Project Public License (LPPL) 1.3c or later. Modified: converted to OpenType outlines, condensed, new contextual rules and additional characters; see fonts/quellen/suetterlin.py. Unmodified original: https://ctan.org/pkg/schulschriften',
        'licenseInfoURL': 'https://www.latex-project.org/lppl/'})

    low = [c for c in lower if c != 's'] + ['adieresis', 'odieresis', 'udieresis', 'germandbls'] + extra_l
    up = list(upper) + ['Adieresis', 'Odieresis', 'Udieresis'] + extra_u
    fb.addOpenTypeFeatures(f"""
languagesystem DFLT dflt; languagesystem latn dflt; languagesystem latn DEU;
@low = [{' '.join(low)} longs]; @lowEnd = [{' '.join(n + '.end' for n in low)} longs.end];
@any = [@low s s.round];
@up = [{' '.join(up)}]; @upEnd = [{' '.join(n + '.end' for n in up)}];
@letter = [@any @up S_t];
@hard = [b d f g h k l m n q r v w z];
# 1. Rundes s: am Wortende und in der Fuge. Sonst (auch am Wortanfang) langes s.
lookup rund {{
  ignore sub u n s' r e;                       # unſre
  sub [H h] a u s' a by s.round;               # Haus|aufgabe
  sub [M H] adieresis u s' c h e n by s.round;
  sub [M H] adieresis udieresis s' c h e n by s.round;
  sub s s' c h e n by s.round;                 # biſs|chen
  sub [a A] u s' s by s.round;                 # aus|ſehen
  sub [a A] u s' e i n by s.round;             # aus|einander
  sub d a s' s e l b by s.round;
  sub D a s' s e l b by s.round;
  sub @any s' t a g by s.round;                # Geburts|tag
  sub @letter s' @hard by s.round;             # Aus|gang, Eis|bär
  ignore sub s' @any;
  sub s' by s.roundend;
}} rund;
lookup st {{ sub S t by S_t; }} st;
# 2. Endformen ohne Anstrich zum nächsten Buchstaben
lookup ende {{
  ignore sub @low' @any; ignore sub s.round' @any; ignore sub S_t' @any; ignore sub @up' @any;
  sub @low' by @lowEnd; sub S_t' by S_t.end; sub @up' by @upEnd;
}} ende;
feature calt {{ lookup rund; lookup st; lookup ende; }} calt;
""")
    f = fb.font
    f['head'].fontRevision = 1.0
    f.flavor = 'woff2'; f.save(dest)
    print(dest, len(order), 'Zeichen', pathlib.Path(dest).stat().st_size, 'Bytes')

if __name__ == '__main__': main(*sys.argv[1:3])
