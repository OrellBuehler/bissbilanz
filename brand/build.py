import math, os, subprocess, sys
from PIL import Image

FONT = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else None
os.chdir(os.path.dirname(os.path.abspath(__file__)))
INK, WHITE, DGROUND, DINK = "#0E1116", "#FFFFFF", "#0C0E11", "#F2F4F6"

def f(v):
    return ("%.3f" % v).rstrip("0").rstrip(".")

def mark_d(x, y, w, tip_cx=71.0, r=21.0, cy=-5.0):
    """Mark in a 100 x 76 unit box scaled to width w at (x, y)."""
    s = w / 100.0
    dx = math.sqrt(r * r - cy * cy)
    X = lambda v: f(x + v * s); Y = lambda v: f(y + v * s)
    top = f"M{X(0)} {Y(0)}H{X(tip_cx - dx)}A{f(r*s)} {f(r*s)} 0 0 0 {X(tip_cx + dx)} {Y(0)}H{X(100)}V{Y(30)}H{X(0)}Z"
    bot = f"M{X(0)} {Y(46)}H{X(100)}V{Y(76)}H{X(0)}Z"
    return top + bot

def small_d(x, y, w):
    return mark_d(x, y, w, tip_cx=68.0, r=21.0, cy=-6.0)

def svg(vb, body, extra=""):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {vb[0]} {vb[1]}"{extra}><title>Bissbilanz</title>{body}</svg>\n'

def icon(size, ground, ink, w):
    h = w * 0.76
    return svg((size, size), f'<path fill="{ground}" d="M0 0H{size}V{size}H0Z"/><path fill="{ink}" d="{mark_d((size-w)/2, (size-h)/2, w)}"/>')

out = {}
out["mark.svg"] = svg((100, 76), f'<path fill="currentColor" d="{mark_d(0,0,100)}"/>')
out["mark-small.svg"] = svg((100, 76), f'<path fill="currentColor" d="{small_d(0,0,100)}"/>')
out["icon-light.svg"] = icon(1024, WHITE, INK, 560)
out["icon-dark.svg"] = icon(1024, DGROUND, DINK, 560)
out["icon-tinted.svg"] = icon(1024, "#000000", "#FFFFFF", 560)
out["adaptive-foreground.svg"] = svg((108, 108), f'<path fill="{INK}" d="{mark_d(29, 35, 50)}"/>')
out["adaptive-monochrome.svg"] = svg((108, 108), f'<path fill="#000000" d="{mark_d(29, 35, 50)}"/>')
out["maskable.svg"] = icon(512, WHITE, INK, 300)
out["favicon.svg"] = svg((64, 64), '<style>path{fill:#0E1116}@media (prefers-color-scheme:dark){path{fill:#F2F4F6}}</style>'
                         f'<path d="{small_d(4, 10.72, 56)}"/>')

# wordmark outlined from Geist 600
def build_wordmarks(path):
    from fontTools.ttLib import TTFont
    from fontTools.varLib import instancer
    from fontTools.pens.svgPathPen import SVGPathPen
    from fontTools.pens.transformPen import TransformPen
    vf = TTFont(path)
    font = instancer.instantiateVariableFont(vf, {"wght": 600})
    gs = font.getGlyphSet(); cmap = font.getBestCmap(); upm = font["head"].unitsPerEm
    cap = font["OS/2"].sCapHeight
    text = "Bissbilanz"; names = [cmap[ord(c)] for c in text]

    def kern(l, r):
        total = 0
        gpos = font["GPOS"].table if "GPOS" in font else None
        if not gpos: return 0
        idx = set()
        for fr in gpos.FeatureList.FeatureRecord:
            if fr.FeatureTag == "kern": idx.update(fr.Feature.LookupListIndex)
        for i in sorted(idx):
            lk = gpos.LookupList.Lookup[i]
            for st in lk.SubTable:
                if lk.LookupType == 9: st = st.ExtSubTable
                if not hasattr(st, "Coverage") or st.__class__.__name__ != "PairPos": continue
                if l not in st.Coverage.glyphs: continue
                v = None
                if st.Format == 1:
                    ps = st.PairSet[st.Coverage.glyphs.index(l)]
                    for p in ps.PairValueRecord:
                        if p.SecondGlyph == r: v = p.Value1
                else:
                    c1 = st.ClassDef1.classDefs.get(l, 0); c2 = st.ClassDef2.classDefs.get(r, 0)
                    v = st.Class1Record[c1].Class2Record[c2].Value1
                if v is not None and getattr(v, "XAdvance", 0):
                    return v.XAdvance
        return total

    TRACK = -0.035 * upm
    def word_path(x0, base, size):
        s = size / upm; x = 0; d = []; kerns = []
        for i, n in enumerate(names):
            pen = SVGPathPen(gs, ntos=lambda v: f(v))
            gs[n].draw(TransformPen(pen, (s, 0, 0, -s, x0 + x * s, base)))
            d.append(pen.getCommands())
            adv = font["hmtx"][n][0]
            k = kern(n, names[i+1]) if i + 1 < len(names) else 0
            kerns.append(k)
            x += adv + k + (TRACK if i + 1 < len(names) else 0)
        return "".join(d), x * s, kerns

    # horizontal: cap height 100 units, mark 130 tall centred on cap height
    size = 100 * upm / cap
    lsb = font["hmtx"][names[0]][1] * size / upm
    mh = 130.0; mw = mh / 0.76; gap = 62.0; pad = 0
    wd, ww, kerns = word_path(mw + gap - lsb, 115, size)
    desc = 0  # no descenders in "Bissbilanz"
    out["wordmark-horizontal.svg"] = svg((f(mw + gap + ww - lsb), 130),
        f'<path fill="currentColor" d="{mark_d(0, 0, mw)}{wd}"/>')
    W_H = mw + gap + ww - lsb
    # stacked: wordmark cap 100, mark above centred
    wd2, ww2, _ = word_path(-lsb, 0, size)
    tw = ww2 - lsb
    mw2 = 190.0; mh2 = mw2 * 0.76; gap2 = 64.0
    wd2, _, _ = word_path(-lsb, mh2 + gap2 + 100, size)
    out["wordmark-stacked.svg"] = svg((f(tw), f(mh2 + gap2 + 100)),
        f'<path fill="currentColor" d="{mark_d((tw - mw2)/2, 0, mw2)}{wd2}"/>')
    print("cap", cap, "upm", upm, "kerns", kerns, "horizontal w", W_H, "stacked w", tw)

if FONT:
    build_wordmarks(FONT)

for k, v in out.items(): open(k, "w").write(v)

def png(src, dst, px, alpha=False):
    subprocess.run(["inkscape", src, "-o", dst, "-w", str(px), "-h", str(px)], check=True, capture_output=True)
    if not alpha:
        Image.open(dst).convert("RGB").save(dst, optimize=True)
png("icon-light.svg", "icon-light-1024.png", 1024)
png("icon-dark.svg", "icon-dark-1024.png", 1024)
png("icon-tinted.svg", "icon-tinted-1024.png", 1024)
png("maskable.svg", "maskable-512.png", 512)
for n in ["icon-light-1024.png","icon-dark-1024.png","icon-tinted-1024.png","maskable-512.png"]:
    im = Image.open(n); print(n, im.size, im.mode)
