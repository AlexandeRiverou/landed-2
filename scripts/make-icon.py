"""Draws the Landed app icon (a red low-poly plane finishing a loop-the-loop) and writes every size.

Usage: python3 scripts/make-icon.py <out-dir>   (needs Pillow)
Writes icon-1024.png, shortcut-icon-512/256.png, shortcut-icon.ico (16-256, simpler art at 32 px and below),
app-icon-184.jpg (Steam App Icon) and mac-icon.icns. Copy icon-1024.png, the .ico and the .icns into electron/build-resources/.
"""
import math, random, sys, os
from PIL import Image, ImageDraw, ImageFilter, ImageChops

SS = 4  # supersample

def hexc(h, a=255):
    h = h.lstrip('#'); return (int(h[0:2],16), int(h[2:4],16), int(h[4:6],16), a)

def shade(c, f):
    return tuple(max(0, min(255, int(v*f))) for v in c[:3]) + (c[3],)

def lerp(a, b, t):
    return tuple(int(a[i] + (b[i]-a[i])*t) for i in range(4))

# plane in local coords, nose up (y negative), 1 unit = 1 px at 1024
FUS = [(0,-340),(58,-262),(62,150),(26,305),(-26,305),(-62,150),(-58,-262)]
LWING = [(-58,-112),(-410,-38),(-410,36),(-58,40)]
TAIL_L = [(-40,212),(-180,262),(-180,302),(-30,298)]
FIN = [(-9,180),(9,180),(7,318),(-7,318)]
COCKPIT = [(0,-196),(34,-124),(0,-66),(-34,-124)]
PROP = [(-118,-356),(118,-356),(118,-338),(-118,-338)]
HUB = [(-24,-372),(24,-372),(30,-334),(-30,-334)]

RED = hexc('#e8473c'); CREAM = hexc('#f5f2ea'); DARK = hexc('#2b2b3a'); GLASS = hexc('#2a4a7a')

def mirror(p): return [(-x, y) for x, y in p]

def build(scale, cx, cy, ang, s):
    ca, sa = math.cos(ang), math.sin(ang)
    def T(pts):
        return [((x*ca - y*sa)*scale*s + cx*s, (x*sa + y*ca)*scale*s + cy*s) for x, y in pts]
    return T

def plane_parts(T):
    """list of (poly, color) in draw order; low-poly facets via split triangles"""
    parts = []
    for wing, light in ((LWING, 1.04), (mirror(LWING), 0.95)):
        a, b, c, d = wing
        parts.append((T([a, b, c]), shade(CREAM, light)))        # leading facet
        parts.append((T([a, c, d]), shade(CREAM, light*0.93)))   # trailing facet
        # red wingtip
        tip = [b, (b[0]*0.82, b[1]+ (a[1]-b[1])*0.18), (c[0]*0.82, c[1]+(d[1]-c[1])*0.18), c]
        parts.append((T(tip), shade(RED, light*0.95)))
    for tail, light in ((TAIL_L, 1.04), (mirror(TAIL_L), 0.95)):
        parts.append((T(tail), shade(CREAM, light*0.94)))
    # fuselage, two facet halves
    n, r1, r2, r3, l3, l2, l1 = FUS
    parts.append((T([n, (0,305), l3, l2, l1]), shade(RED, 1.08)))
    parts.append((T([n, r1, r2, r3, (0,305)]), shade(RED, 0.84)))
    # nose cowl facet
    parts.append((T([n, r1, (0,-250), l1]), shade(RED, 1.18)))
    # accent band behind wing
    parts.append((T([(-61,70),(61,70),(61,100),(-61,100)]), DARK))
    parts.append((T(FIN), shade(DARK, 1.2)))
    parts.append((T(COCKPIT), GLASS))
    parts.append((T([(0,-196),(-34,-124),(-8,-128)]), hexc('#9fd8ff')))
    parts.append((T(PROP), DARK))
    parts.append((T(HUB), shade(DARK, 1.3)))
    return parts

SIL = [FUS, LWING, mirror(LWING), TAIL_L, mirror(TAIL_L), PROP, HUB]

def star(cx, cy, r, s):
    k = r*0.28
    return [((cx)*s, (cy-r)*s), ((cx+k)*s, (cy-k)*s), ((cx+r)*s, (cy)*s), ((cx+k)*s, (cy+k)*s),
            ((cx)*s, (cy+r)*s), ((cx-k)*s, (cy+k)*s), ((cx-r)*s, (cy)*s), ((cx-k)*s, (cy-k)*s)]

def bezier(p0, p1, p2, n=40):
    return [((1-t)**2*p0[0] + 2*(1-t)*t*p1[0] + t*t*p2[0], (1-t)**2*p0[1] + 2*(1-t)*t*p1[1] + t*t*p2[1])
            for t in (i/n for i in range(n+1))]

def catmull(pts, n):
    out = []
    for i in range(1, len(pts)-2):
        p0, p1, p2, p3 = pts[i-1], pts[i], pts[i+1], pts[i+2]
        for k in range(n):
            t = k/n; t2, t3 = t*t, t*t*t
            out.append(tuple(0.5*((2*p1[j]) + (-p0[j]+p2[j])*t + (2*p0[j]-5*p1[j]+4*p2[j]-p3[j])*t2 + (-p0[j]+3*p1[j]-3*p2[j]+p3[j])*t3) for j in (0, 1)))
    out.append(pts[-2])
    return out

def ribbon(path, w0, w1, s):
    """tapered ribbon polygon along a path (1024 space), widths in px"""
    L, R = [], []
    for i, (x, y) in enumerate(path):
        a = path[max(0, i-1)]; b = path[min(len(path)-1, i+1)]
        dx, dy = b[0]-a[0], b[1]-a[1]; n = math.hypot(dx, dy) or 1
        nx, ny = -dy/n, dx/n
        w = (w0 + (w1-w0)*i/(len(path)-1))/2
        L.append(((x+nx*w)*s, (y+ny*w)*s)); R.append(((x-nx*w)*s, (y-ny*w)*s))
    return L + R[::-1]

GOLD = hexc('#ffc93a'); GOLD_D = hexc('#e8961c'); GOLD_L = hexc('#ffe9a0')

def render(size, detail=2, rounded=True, scale=1.0):
    """detail 2: full scene; 1: plane on plain sky; 0: plane only, bigger outline"""
    S = 1024 * SS
    top, bot = hexc('#8fe6ff'), hexc('#2a74d8')
    grad = Image.new('RGBA', (1, 256))
    for i in range(256): grad.putpixel((0, i), lerp(top, bot, i/255))
    img = grad.resize((S, S), Image.BILINEAR)
    d = ImageDraw.Draw(img)
    rnd = random.Random(7)
    if detail >= 2:
        # low-poly sky facets
        N = 6; step = 1024 / N; pts = {}
        for i in range(N+1):
            for j in range(N+1):
                jx = 0 if i in (0, N) else rnd.uniform(-40, 40)
                jy = 0 if j in (0, N) else rnd.uniform(-40, 40)
                pts[i, j] = ((i*step + jx)*SS, (j*step + jy)*SS)
        for i in range(N):
            for j in range(N):
                for tri in ((pts[i,j], pts[i+1,j], pts[i+1,j+1]), (pts[i,j], pts[i+1,j+1], pts[i,j+1])):
                    cy = sum(p[1] for p in tri)/3/S
                    d.polygon(tri, fill=shade(lerp(top, bot, max(0, min(1, cy))), rnd.uniform(0.95, 1.05)))
        # low-poly sun with soft rays, top left
        sx, sy, sr = 190, 190, 120
        glow = Image.new('L', (S, S), 0); gd = ImageDraw.Draw(glow)
        for i in range(12):
            a0 = math.radians(i*30 + 8); a1 = math.radians(i*30 + 20)
            gd.polygon([(sx*SS, sy*SS), ((sx+560*math.cos(a0))*SS, (sy+560*math.sin(a0))*SS),
                        ((sx+560*math.cos(a1))*SS, (sy+560*math.sin(a1))*SS)], fill=70)
        gd.ellipse(((sx-200)*SS, (sy-200)*SS, (sx+200)*SS, (sy+200)*SS), fill=90)
        glow = glow.filter(ImageFilter.GaussianBlur(18*SS))
        warm = Image.new('RGBA', (S, S), hexc('#fff3b0')); warm.putalpha(glow)
        img = Image.alpha_composite(img, warm); d = ImageDraw.Draw(img)
        poly = [((sx + sr*math.cos(math.radians(i*36 + 9)))*SS, (sy + sr*math.sin(math.radians(i*36 + 9)))*SS) for i in range(10)]
        for i in range(10):
            d.polygon([(sx*SS, sy*SS), poly[i], poly[(i+1) % 10]], fill=hexc('#ffe36a') if i % 2 else hexc('#ffd23a'))
        # a puffy cloud, bottom right
        def cloud(cx, cy, w):
            for ox, oy, r in [(-0.28, 0.06, 0.24), (0.02, -0.10, 0.32), (0.30, 0.08, 0.22)]:
                px, py, rr = cx + ox*w, cy + oy*w, r*w
                hexp = [((px + rr*math.cos(math.radians(30 + 60*i)))*SS, (py + rr*math.sin(math.radians(30 + 60*i)))*SS) for i in range(6)]
                for i in range(6):
                    d.polygon([(px*SS, py*SS), hexp[i], hexp[(i+1) % 6]], fill=hexc('#ffffff') if i in (3, 4, 5) else hexc('#e6f3ff'))
            d.polygon([((cx-0.5*w)*SS, (cy+0.12*w)*SS), ((cx+0.5*w)*SS, (cy+0.12*w)*SS),
                       ((cx+0.5*w)*SS, (cy+0.24*w)*SS), ((cx-0.5*w)*SS, (cy+0.24*w)*SS)], fill=hexc('#e6f3ff'))
        cloud(860, 640, 190)
        # low-poly hills
        hill = [(0,1024),(0,850),(150,790),(310,830),(470,770),(640,820),(800,750),(1024,800),(1024,1024)]
        H = [(x*SS, y*SS) for x, y in hill]
        d.polygon(H, fill=hexc('#5cc35a'))
        for a in range(1, len(hill)-2):
            d.polygon([H[a], H[a+1], ((hill[a][0]+hill[a+1][0])/2*SS, 1024*SS)], fill=hexc('#46a84a') if a % 2 else hexc('#6fd164'))
    # plane placement
    (cx, cy), ang = ((610, 440) if detail >= 2 else (512, 500)), math.radians(45)
    psc = (0.74 if detail >= 2 else 1.0) * scale
    ca, sa = math.cos(ang), math.sin(ang)
    fx, fy = sa, -ca          # flight direction (nose)
    wx, wy = ca, sa           # wing direction
    def W(lx, ly):            # local plane coords -> 1024 space
        return (cx + (lx*ca - ly*sa)*psc, cy + (lx*sa + ly*ca)*psc)
    T = build(psc, cx, cy, ang, SS)
    Ts = build(psc, cx + 30, cy + 42, ang, SS)
    if detail >= 2:
        # a looping contrail from the tail: the plane just flew a loop-the-loop
        tx, ty = W(0, 300)
        ctrl = [(tx + fx*20, ty + fy*20), (tx, ty), (330, 700), (200, 715), (115, 600), (140, 450),
                (260, 395), (365, 470), (350, 620), (265, 780), (165, 945), (80, 1090), (40, 1160)]
        path = catmull(ctrl, 14)
        trail = Image.new('RGBA', (S, S), (0, 0, 0, 0)); td = ImageDraw.Draw(trail)
        td.polygon(ribbon(path, 34, 14, SS), fill=(255, 255, 255, 170))
        # low-poly smoke puffs along the trail, growing and fading as they drift
        for i in range(3, len(path), 5):
            k = i / len(path)
            x, y = path[i]; r = 20 + 30*k; a = int(235 - 110*k)
            hexp = [((x + r*math.cos(math.radians(i*17 + 60*j)))*SS, (y + r*math.sin(math.radians(i*17 + 60*j)))*SS) for j in range(6)]
            for j in range(6):
                td.polygon([(x*SS, y*SS), hexp[j], hexp[(j+1) % 6]], fill=(255, 255, 255, a) if j % 2 else (226, 240, 255, a))
        img = Image.alpha_composite(img, trail); d = ImageDraw.Draw(img)
        # gold stars to collect along the loop
        for (x, y, r) in [(128, 520, 30), (300, 410, 26), (360, 545, 22)]:
            d.polygon(star(x, y, r + 6, SS), fill=hexc('#1b2440'))
            d.polygon(star(x, y, r, SS), fill=GOLD)
            d.polygon([(x*SS, (y-r)*SS), ((x+r*0.28)*SS, (y-r*0.28)*SS), (x*SS, y*SS), ((x-r*0.28)*SS, (y-r*0.28)*SS)], fill=GOLD_L)
    # shadow
    sh = Image.new('L', (S, S), 0); sd = ImageDraw.Draw(sh)
    for p in SIL: sd.polygon(Ts(p), fill=255)
    sh = sh.filter(ImageFilter.GaussianBlur(10*SS))
    shadow = Image.new('RGBA', (S, S), (16, 40, 90, 0)); shadow.putalpha(sh.point(lambda v: int(v*0.38)))
    img = Image.alpha_composite(img, shadow)
    ow = (14 if detail >= 2 else 24) * SS

    def outlined(polys):
        m = Image.new('L', (S, S), 0); md = ImageDraw.Draw(m)
        for p in polys: md.polygon(p, fill=255)
        m = m.filter(ImageFilter.GaussianBlur(ow/2)).point(lambda v: 255 if v > 18 else 0)
        o = Image.new('RGBA', (S, S), hexc('#1b2440')); o.putalpha(m)
        return o
    img = Image.alpha_composite(img, outlined([T(p) for p in SIL]))
    pd = ImageDraw.Draw(img)
    for poly, col in plane_parts(T): pd.polygon(poly, fill=col)
    if detail >= 2:
        sd2 = ImageDraw.Draw(img)
        for (x, y, r, c) in [(830, 175, 34, '#ffffff'), (905, 300, 20, '#fff3b0'), (705, 110, 18, '#ffffff'),
                             (150, 560, 22, '#fff3b0'), (330, 905, 16, '#ffffff'), (930, 470, 14, '#ffffff')]:
            sd2.polygon(star(x, y, r, SS), fill=hexc(c))
    if rounded:
        mask = Image.new('L', (S, S), 0)
        ImageDraw.Draw(mask).rounded_rectangle((0, 0, S-1, S-1), radius=190*SS, fill=255)
        img.putalpha(ImageChops.multiply(img.getchannel('A'), mask))
    return img.resize((size, size), Image.LANCZOS)

if __name__ == '__main__':
    out = sys.argv[1]
    os.makedirs(out, exist_ok=True)
    master = render(1024)
    master.save(f'{out}/icon-1024.png')
    render(512).save(f'{out}/shortcut-icon-512.png')
    render(256).save(f'{out}/shortcut-icon-256.png')
    # Steam App Icon: 184 JPG, full bleed (no alpha)
    render(184, rounded=False).convert('RGB').save(f'{out}/app-icon-184.jpg', quality=95)
    # Windows ICO: simplified art for the small sizes so 16 px still reads
    sizes = [16, 24, 32, 48, 64, 128, 256]
    frames = []
    for s in sizes:
        lvl = 0 if s <= 16 else 1 if s <= 32 else 2
        frames.append(render(s, detail=lvl, scale=1.12 if lvl == 0 else 1.0))
    frames[-1].save(f'{out}/shortcut-icon.ico', format='ICO', sizes=[(s, s) for s in sizes],
                    append_images=frames[:-1])
    # macOS: ICNS for the Steam "Mac Icon" box and the desktop build
    master.save(f'{out}/mac-icon.icns', format='ICNS')
