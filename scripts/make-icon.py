"""Draws the Landed app icon (a red low-poly plane over a faceted sky) and writes every size.

Usage: python3 scripts/make-icon.py <out-dir>   (needs Pillow)
Writes icon-1024.png, shortcut-icon-512/256.png, shortcut-icon.ico (16-256, simplified art at 32 px and below),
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

def render(size, detail=True, rounded=True, scale=1.0):
    S = 1024 * SS
    k = 1.0  # all coords in 1024 space
    img = Image.new('RGBA', (S, S), (0,0,0,0))
    # sky gradient
    top, bot = hexc('#9ae8ff'), hexc('#2c86e0')
    grad = Image.new('RGBA', (1, 256))
    for i in range(256): grad.putpixel((0, i), lerp(top, bot, i/255))
    sky = grad.resize((S, S), Image.BILINEAR)
    d = ImageDraw.Draw(sky)
    rnd = random.Random(7)
    if detail:
        # low-poly sky facets
        N = 6; step = 1024 / N
        pts = {}
        for i in range(N+1):
            for j in range(N+1):
                jx = 0 if i in (0, N) else rnd.uniform(-40, 40)
                jy = 0 if j in (0, N) else rnd.uniform(-40, 40)
                pts[i, j] = ((i*step + jx)*SS, (j*step + jy)*SS)
        for i in range(N):
            for j in range(N):
                for tri in ((pts[i,j], pts[i+1,j], pts[i+1,j+1]), (pts[i,j], pts[i+1,j+1], pts[i,j+1])):
                    cy = sum(p[1] for p in tri)/3/S
                    base = lerp(top, bot, max(0, min(1, cy)))
                    d.polygon(tri, fill=shade(base, rnd.uniform(0.95, 1.05)))
        # clouds (faceted)
        def cloud(cx, cy, w):
            # puffy low-poly cloud: three faceted hexagon puffs on a flat base
            puffs = [(-0.28, 0.06, 0.24), (0.02, -0.10, 0.32), (0.30, 0.08, 0.22)]
            for k, (ox, oy, r) in enumerate(puffs):
                px, py, rr = cx + ox*w, cy + oy*w, r*w
                hexp = [((px + rr*math.cos(math.radians(30 + 60*i)))*SS, (py + rr*math.sin(math.radians(30 + 60*i)))*SS) for i in range(6)]
                c0 = (px*SS, py*SS)
                for i in range(6):
                    tri = [c0, hexp[i], hexp[(i+1) % 6]]
                    lit = 1.0 if i in (3, 4, 5) else 0.93
                    d.polygon(tri, fill=shade(hexc('#ffffff'), lit) if lit == 1.0 else hexc('#e6f3ff'))
            base = [((cx - 0.5*w)*SS, (cy + 0.12*w)*SS), ((cx + 0.5*w)*SS, (cy + 0.12*w)*SS), ((cx + 0.5*w)*SS, (cy + 0.24*w)*SS), ((cx - 0.5*w)*SS, (cy + 0.24*w)*SS)]
            d.polygon(base, fill=hexc('#e6f3ff'))
        cloud(215, 255, 260)
        cloud(850, 600, 200)
        # low-poly hills
        hill = [(0,1024),(0,820),(150,760),(310,800),(470,735),(640,790),(800,720),(1024,780),(1024,1024)]
        H = [(x*SS, y*SS) for x, y in hill]
        d.polygon(H, fill=hexc('#5cc35a'))
        for a in range(1, len(hill)-2):
            tri = [H[a], H[a+1], ((hill[a][0]+hill[a+1][0])/2*SS, 1024*SS)]
            d.polygon(tri, fill=hexc('#46a84a') if a % 2 else hexc('#6fd164'))
    img = sky
    # plane
    cx, cy, ang = 512, 500, math.radians(45)
    psc = 0.98 * scale
    T = build(psc, cx, cy, ang, SS)
    Ts = build(psc, cx + 34, cy + 46, ang, SS)
    # shadow
    sh = Image.new('L', (S, S), 0); sd = ImageDraw.Draw(sh)
    for p in SIL: sd.polygon(Ts(p), fill=255)
    sh = sh.filter(ImageFilter.GaussianBlur(10*SS))
    shadow = Image.new('RGBA', (S, S), (16, 40, 90, 0)); shadow.putalpha(sh.point(lambda v: int(v*0.38)))
    img = Image.alpha_composite(img, shadow)
    # outline (dilated silhouette)
    m = Image.new('L', (S, S), 0); md = ImageDraw.Draw(m)
    for p in SIL: md.polygon(T(p), fill=255)
    ow = (14 if detail else 26) * SS * (1/scale if scale > 1 else 1)
    m = m.filter(ImageFilter.GaussianBlur(ow/2)).point(lambda v: 255 if v > 18 else 0)
    outline = Image.new('RGBA', (S, S), hexc('#1b2440')); outline.putalpha(m)
    img = Image.alpha_composite(img, outline)
    pd = ImageDraw.Draw(img)
    for poly, col in plane_parts(T): pd.polygon(poly, fill=col)
    # rounded corners mask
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
        small = s <= 32
        frames.append(render(s, detail=not small, scale=1.12 if small else 1.0))
    frames[-1].save(f'{out}/shortcut-icon.ico', format='ICO', sizes=[(s, s) for s in sizes],
                    append_images=frames[:-1])
    # macOS: ICNS for the Steam "Mac Icon" box and the desktop build
    master.save(f'{out}/mac-icon.icns', format='ICNS')
