"""The satellite pictures of a film, fetched once: python -I fetch.py <data folder> <film> [--again]      python -I fetch.py <data folder> --proof
python -I fetch.py <data folder> <film, or one sheet.webp> --holes   only looks for holes in the sheets that are there (--mend: repairs them; --keep: the old one stays in maps/before)
Reads "map" of <data>/<film>/film.json, writes sheets to <data>/public/maps and the entry "map-<film>" into <data>/photos.json
(with places' depth, borders and credit lines), so that whoever packs a film takes them like photographs. A sheet that is there is kept.
Only free pictures: NASA (public domain), Sentinel-2 cloudless 2016 by EOX (CC BY 4.0), Sentinel-2 scenes (Copernicus), USGS (public domain).
"""

import concurrent.futures as cf, datetime, json, math, os, re, shutil, sys, time, urllib.parse, urllib.request, zlib

try:
    import cv2, numpy as np
except ImportError as gone:  # called by hand with another Python than the one of "npm run news -- setup"
    sys.path.insert(0, os.path.join(os.path.dirname(os.path.realpath(__file__)), "..", "..", "tools"))
    import where

    where.again(gone.name)

cv2.setNumThreads(2)

UA = {"User-Agent": "ClaudeCode/1.0 (automated client)"}
GIBS = "https://gibs.earthdata.nasa.gov/"
TILES = {
    "nasa": GIBS
    + "wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpeg",
    "s2": "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg",  # the layer of 2016: the later years are NonCommercial
    "usgs": "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}",
}
R = 6371.0088
CIRC = 40075.017


def load(url, tries=5, wait=60):
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=wait) as r:
                return r.read()
        except Exception as e:
            err = e
            if getattr(e, "code", 0) == 404:
                break
            time.sleep(1 + 2 * k)
    raise RuntimeError(f"{url}: {err}")


def picture(data):
    im = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)
    if im is None:
        raise RuntimeError("not a picture")
    return im


def merc(lat, lon):
    s = math.sin(math.radians(max(-85.05, min(85.05, lat))))
    return (lon + 180) / 360, 0.5 - math.atanh(s) / (2 * math.pi)


def aerial(z, x0, y0, nx, ny):
    """the United States from an aeroplane (USGS, NAIP Plus): 1 m and better; where it has nothing (open water) the layer of tiles below"""
    k = 2 ** (z - 16)
    a, b = x0 // k, y0 // k
    base = tiles("usgs", 16, a, b, math.ceil((x0 + nx) / k) - a, math.ceil((y0 + ny) / k) - b)
    base = cv2.resize(
        base[(y0 - b * k) * 256 // k :, (x0 - a * k) * 256 // k :][: ny * 256 // k, : nx * 256 // k],
        (nx * 256, ny * 256),
        interpolation=cv2.INTER_CUBIC,
    )
    m = 2 * 20037508.342789244 / 2**z
    out = np.zeros_like(base)

    def one(p):
        i, j = p
        w = (x0 + i) * m - 20037508.342789244
        n = 20037508.342789244 - (y0 + j) * m
        return p, picture(
            load(
                "https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer/exportImage?"
                + urllib.parse.urlencode(
                    dict(
                        bbox=f"{w},{n - 4 * m},{w + 4 * m},{n}",
                        bboxSR=3857,
                        imageSR=3857,
                        size="1024,1024",
                        format="jpg",
                        bandIds="0,1,2",
                        f="image",
                    )
                ),
                tries=1 if p == (4, 8) else 3,
                wait=100,
            )
        )

    im = one((4, 8))[1]
    out[2048:3072, 1024:2048] = im  # the middle first: when the service is asleep, nobody waits for the rest
    with cf.ThreadPoolExecutor(3) as ex:
        for (i, j), im in ex.map(one, [(i, j) for j in range(0, ny, 4) for i in range(0, nx, 4) if (i, j) != (4, 8)]):
            out[j * 256 : j * 256 + 1024, i * 256 : i * 256 + 1024] = im
    there = cv2.morphologyEx(
        cv2.morphologyEx((out.max(2) > 6).astype(np.uint8), cv2.MORPH_CLOSE, np.ones((9, 9))),
        cv2.MORPH_OPEN,
        cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (41, 41)),
    )
    t = cv2.GaussianBlur(cv2.erode(there, np.ones((7, 7))).astype(np.float32), (0, 0), 5)[..., None]
    if there.mean() > 0.05:  # the two were flown on different days
        ok = there > 0
        gain = np.clip((np.median(base[ok], 0) + 8) / (np.median(out[ok], 0) + 8), 0.7, 1.4)
        base = np.clip(base / gain, 0, 255)
    return np.clip(out * t + base * (1 - t), 0, 255).astype(np.uint8)


def tiles(src, z, x0, y0, nx, ny):
    """a window of whole tiles as one picture"""
    if src == "usgs" and z > 16:
        return aerial(z, x0, y0, nx, ny)
    out = np.zeros((ny * 256, nx * 256, 3), np.uint8)
    n = 2**z

    def one(p):
        i, j = p
        if not 0 <= y0 + j < n:
            return p, None
        return p, cv2.resize(picture(load(TILES[src].format(z=z, x=(x0 + i) % n, y=y0 + j))), (256, 256))

    with cf.ThreadPoolExecutor(10) as ex:
        for (i, j), im in ex.map(one, [(i, j) for j in range(ny) for i in range(nx)]):
            if im is not None:
                out[j * 256 : j * 256 + 256, i * 256 : i * 256 + 256] = im
    return out


# ---------------------------------------------------------------- colours: the layers have to look like one picture


def metre_of(z, y):
    """metres a px at the height of tile y"""
    return CIRC * 1000 / 256 / 2**z * math.cos(math.atan(math.sinh(math.pi * (1 - 2 * y / 2**z))))


def soft(a, sigma):
    """a wide blur, made small first"""
    k = max(1, int(sigma / 6))
    h, w = a.shape[:2]
    s = cv2.resize(a, (max(8, w // k), max(8, h // k)), interpolation=cv2.INTER_AREA)
    s = cv2.GaussianBlur(s, (0, 0), sigma / k, borderType=cv2.BORDER_REPLICATE)
    return cv2.resize(s, (w, h), interpolation=cv2.INTER_LINEAR)


def sharp(im, amount, sigma=1.0):
    f = im.astype(np.float32)
    lum = cv2.cvtColor(im, cv2.COLOR_BGR2GRAY).astype(np.float32)
    d = np.clip(lum - cv2.GaussianBlur(lum, (0, 0), sigma), -18, 18) * amount
    return np.clip(f + d[..., None], 0, 255).astype(np.uint8)


def film(im):
    """Sentinel's flat, hazy picture as a camera on a clear day sees it: haze off, contrast, a little warmth"""
    f = np.clip(im.astype(np.float32) - np.float32((30, 27, 17)), 0, None) * np.float32((1.5, 1.48, 1.5))
    f = 255 * (f / 255) ** 0.92
    lum = f @ np.float32((0.114, 0.587, 0.299))
    f = lum[..., None] + (f - lum[..., None]) * 1.04
    f = np.where(f > 195, 195 + 60 * (1 - np.exp(-(np.maximum(f, 195) - 195) / 60)), f)
    return np.clip(f, 0, 255).astype(np.uint8)


def like(im, model, w, sigma, water, metre):
    """im with the slow colours of `model` on land (share w); the open sea is the model's own: Sentinel does not look there"""
    a, b = im.astype(np.float32) + 2, model.astype(np.float32) + 2
    if w:
        land = (~water).astype(np.float32)
        den = soft(land, sigma)[..., None] + 1e-3
        gain = (
            np.clip(
                (soft(b * land[..., None], sigma) / den + 1) / (soft(a * land[..., None], sigma) / den + 1), 0.5, 2.4
            )
            ** w
        )
        a = a * (1 + (gain - 1) * cv2.GaussianBlur(land, (0, 0), 2)[..., None])
    # how far from land: 6 km out the sea begins to change over, at 16 km it is the model's
    k = 8
    h, wd = water.shape
    small = cv2.resize(water.astype(np.uint8), (wd // k, h // k), interpolation=cv2.INTER_NEAREST)
    far = cv2.distanceTransform(small, cv2.DIST_L2, 5) * k * metre
    m = np.clip((cv2.resize(cv2.GaussianBlur(far, (0, 0), 3), (wd, h)) - 5000) / 11000, 0, 1)
    m = (m * m * (3 - 2 * m))[..., None]
    return np.clip(a * (1 - m) + b * m - 2, 0, 255).astype(np.uint8)


def deep(im, model, sea, metre):
    """a day's picture of the open sea is nearly black, the sheets round it have NASA's blue: from 1.5 km off the coast the dark water
    takes that blue, ships and foam stay. Without it a black block with straight edges lies in the sea on the way down
    """
    if not sea.any():
        return im
    h, w = sea.shape
    k = 8
    small = cv2.resize(sea.astype(np.uint8), (w // k, h // k), interpolation=cv2.INTER_NEAREST)
    off = cv2.resize(cv2.GaussianBlur(cv2.distanceTransform(small, cv2.DIST_L2, 5) * k * metre, (0, 0), 3), (w, h))
    calm = soft(im, 40)
    m = (ramp(off, 1500, 7000) * (1 - ramp(calm.max(2), 45, 110)))[..., None]
    m = np.maximum(m, ramp(off, 9000, 16000)[..., None])
    return np.clip(im * (1 - m) + (soft(model.astype(np.float32), 30) + im - calm) * m, 0, 255)


def water_of(nasa):
    f = cv2.GaussianBlur(nasa, (0, 0), 1.2).astype(np.int32)
    b, g, r = f[..., 0], f[..., 1], f[..., 2]
    return (b > r * 1.35) & (b > g * 1.08)


# ---------------------------------------------------------------- holes: what the satellite did not see

FILLER = np.float32((77, 44, 24))  # the colour EOX paints where it has no picture of the sea


def ramp(a, lo, hi):
    t = np.clip((a - lo) / (hi - lo), 0, 1)
    return (t * t * (3 - 2 * t)).astype(np.float32)


def disc(r):
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))


def holes_of(raw, model, z, metre):
    """where Sentinel's yearly picture (untouched tiles) has nothing: flat filler, and clouds that stayed white all year.
    What is white in NASA's picture too (snow, salt, sand) is ground, and so are single white roofs: no cloud is that small.
    -> (filler, cloud) as masks 0/1, and the share 0..1 with which something else has to be laid over it"""
    f = raw.astype(np.float32)
    lum = f.mean(2)
    flat = cv2.blur(lum * lum, (5, 5)) - cv2.blur(lum, (5, 5)) ** 2 < 2.5
    filler = cv2.morphologyEx(
        ((np.abs(f - FILLER).max(2) <= 7) & flat).astype(np.uint8), cv2.MORPH_OPEN, np.ones((5, 5))
    )
    if filler.any():
        filler = cv2.dilate(filler, np.ones((5, 5)))
    q = cv2.GaussianBlur(f, (0, 0), 0.8)
    lo, hi = q.min(2), q.max(2)
    c = ramp(lo, 150, 205) * (1 - ramp((hi - lo) / (hi + 1), 0.2, 0.32))
    r = {9: 1, 10: 2, 11: 4, 12: 8}.get(z, 1 if z < 9 else 15)
    pale = cv2.GaussianBlur(model.min(2).astype(np.float32), (0, 0), 3)
    h, w = c.shape
    pale = cv2.resize(
        cv2.dilate(
            cv2.resize(pale, (w // 8, h // 8), interpolation=cv2.INTER_AREA),
            disc(int(np.clip(30000 / metre / 8, 3, 60))),
        ),
        (w, h),
    )
    c = c * (1 - ramp(pale, 112, 134))  # 30 km round salt, snow and white sand nothing is taken for cloud
    core = cv2.morphologyEx(
        ((c > 0.6) & (lo > 188) & (hi - lo < 0.1 * hi)).astype(np.uint8), cv2.MORPH_OPEN, disc(r)
    )  # pale rock and dry fields have a tint
    sea = cv2.erode(water_of(model).astype(np.uint8), disc(2)).astype(np.float32)
    thin = ramp(lo, 92, 135) * (1 - ramp((hi - lo) / (hi + 1), 0.16, 0.28)) * (1 - ramp(pale, 112, 134)) * sea
    torn = np.sqrt(np.maximum(0, cv2.blur(lum * lum, (9, 9)) - cv2.blur(lum, (9, 9)) ** 2))
    thin = thin * ramp(torn, 7, 14)  # shallow water is smooth
    lace = thin * ramp(soft(thin, 16) / (soft(sea, 16) + 0.15), 0.05, 0.14)  # thin, torn cloud over the open water
    core = core * (soft(core.astype(np.float32), 40) > 0.008)  # one white thing alone is a thing
    if core.any() or (lace > 0.12).any():
        near = cv2.resize(
            cv2.dilate(cv2.resize(core, (w // 4, h // 4), interpolation=cv2.INTER_AREA), disc(12 + 3 * r)),
            (w, h),
            interpolation=cv2.INTER_NEAREST,
        )
        c = np.maximum(c * near, lace)
        thick = soft(c, 10 + 5 * r)  # many puffs side by side are one hole
        cloud = (
            (cv2.dilate((c > 0.12).astype(np.uint8), disc(int(np.clip(round(700 / metre), 3, 16)))) > 0)
            | (thick > 0.24)
        ).astype(np.uint8)
    else:
        cloud = np.zeros_like(core)
    hole = filler | cloud
    share = np.zeros((h, w), np.float32)
    if hole.any():
        n, at, st, _ = cv2.connectedComponentsWithStats(hole)
        width = np.clip(np.sqrt(st[:, 4]) * 0.4, 5, 100)
        width[0] = 0
        for a, b in ((0, 12), (12, 30), (30, 60), (60, 101)):  # a small hole has a small edge
            m = (width > a) & (width <= b)
            if m.any():
                share = np.maximum(
                    share,
                    1
                    - ramp(
                        cv2.distanceTransform(1 - m[at].astype(np.uint8), cv2.DIST_L2, 5), 0, float(np.median(width[m]))
                    ),
                )
    return filler, cloud, share


def grain(im, good, near_to):
    """the fine structure of the good ground, laid over the holes in patches that overlap: NASA's picture has none so near"""
    h, w = good.shape
    c = 64
    lum = im.mean(2).astype(np.float32) + 8
    tone = cv2.GaussianBlur(lum, (0, 0), 9)
    q = 0.3 * np.tanh((lum / tone - 1) / 0.45)
    q -= cv2.GaussianBlur(q, (0, 0), 12)
    rnd = np.random.RandomState(7)
    clean = good * (1 - cv2.dilate((lum > 1.45 * tone).astype(np.uint8), np.ones((3, 3))))
    box = lambda v: cv2.boxFilter(
        v.astype(np.float32), -1, (2 * c, 2 * c), anchor=(0, 0), normalize=True, borderType=cv2.BORDER_CONSTANT
    )[: h - 2 * c : 16, : w - 2 * c : 16]
    whole_, dirt, dev = box(good), box(1 - clean), np.sqrt(np.maximum(1e-6, box(q * q)))
    out = np.zeros((h + 2 * c, w + 2 * c), np.float32)
    ok = whole_ > 0.985
    if ok.sum() < 12:
        return out[c : c + h, c : c + w]
    mid = float(np.median(dev[ok]))
    ok &= (dirt <= max(0.02, float(np.quantile(dirt[ok], 0.35)))) & (dev < mid * 1.5) & (dev > mid * 0.5)
    ys, xs = np.nonzero(ok)
    dev = dev[ok]
    ys, xs = ys * 16, xs * 16
    if len(ys) < 12:
        return out[c : c + h, c : c + w]
    win = np.hanning(2 * c + 1)[: 2 * c]
    win = np.outer(win, win).astype(np.float32)
    for y in range(0, h + c, c):
        for x in range(0, w + c, c):
            if not near_to[max(0, y - c) : y + c, max(0, x - c) : x + c].any():
                continue
            k = np.argsort(np.hypot(ys + c - y, xs + c - x) + rnd.rand(len(ys)) * 80)[:40]
            k = k[rnd.randint(len(k))]
            out[y : y + 2 * c, x : x + 2 * c] += (
                np.rot90(q[ys[k] : ys[k] + 2 * c, xs[k] : xs[k] + 2 * c], rnd.randint(4)) * win * (mid / dev[k])
            )
    return out[c : c + h, c : c + w]


def whole(im, model, holes, z):
    """im (the tiles after film) with NASA's picture of the same place in its holes: its tone and contrast those of the good ground round them"""
    filler, cloud, share = holes
    a, b = im.astype(np.float32), model.astype(np.float32)
    h, w = share.shape
    sea = water_of(model)
    dark = water_of(im)
    good = ((share < 0.02) & ~sea & ~dark).astype(np.uint8)
    good = cv2.erode(good, np.ones((3, 3)))
    g = good.astype(np.float32)
    s1 = 150
    if g.mean() < 0.001:
        g = np.ones_like(g) * 0.001

    def far(v):
        v = v * (g[..., None] if v.ndim == 3 else g)
        e = lambda u: soft(u, s1) + 0.02 * soft(u, s1 * 4)
        d = e(g) + 1e-6
        return e(v) / (d[..., None] if v.ndim == 3 else d)

    ma, mb = far(a), far(b)
    la, lb = a.mean(2), b.mean(2)
    contrast = np.clip(np.sqrt((far((la - ma.mean(2)) ** 2) + 1) / (far((lb - mb.mean(2)) ** 2) + 1)), 0.7, 1.5)[
        ..., None
    ]
    k = 2 ** max(1, z - 8)
    rough = ramp(cv2.GaussianBlur(np.abs(lb - cv2.GaussianBlur(lb, (0, 0), 1.5 * k)), (0, 0), 3 * k), 0.8, 2.2)[
        ..., None
    ]  # muddy water has no grain
    land = cv2.GaussianBlur((~sea).astype(np.float32), (0, 0), 1.5)[..., None]
    fill = np.clip((b - mb) * contrast + ma, 4, 255) * (
        1 + grain(im, good, share > 0)[..., None] * (0.75 if z < 10 else 1) * rough
    )
    fill = fill * land + b * (1 - land)
    m = share[..., None]
    return np.clip(a * (1 - m) + fill * m, 0, 255).astype(np.uint8)


def shallows(im, model, holes, z):
    """the sea nobody saw, after the colours are right: NASA's own water and mud; the dark, torn edge of its mud becomes a soft way from the
    water Sentinel did see into the open sea"""
    filler, cloud, share = holes
    a, b = im.astype(np.float32), model.astype(np.float32)
    h, w = share.shape
    q = 2.0 ** (z - 9)
    sea, la, lb = water_of(model), a.mean(2), b.mean(2)
    inside_ = share > 0
    k = 2 ** max(1, z - 8)
    calm = 1 - ramp(cv2.GaussianBlur(np.abs(lb - cv2.GaussianBlur(lb, (0, 0), 1.5 * k)), (0, 0), 3 * k), 0.8, 2.2)
    red = cv2.GaussianBlur(b[..., 2], (0, 0), 3 * q)
    bright = (red > 72) & (red > cv2.GaussianBlur(b[..., 1], (0, 0), 3 * q) * 1.02)
    f = filler.astype(np.float32)
    u = soft(f, 20) / (
        soft((filler | cloud).astype(np.float32), 20) + 1e-3
    )  # 1: this edge belongs to a hole in the sea
    n, at, st, _ = cv2.connectedComponentsWithStats((~sea).astype(np.uint8))
    big = np.isin(at, np.nonzero(st[:, 4] > 2500 * q * q)[0][1:])
    torn = inside_ & (u > 0.5) & big & ~bright
    fill = b
    if (torn & (filler > 0)).sum() > 900:
        torn = (cv2.dilate(torn.astype(np.uint8), disc(int(min(30, 7 * q)))) > 0) & inside_ & (u > 0.5) & ~bright
        near = (
            cv2.resize(
                cv2.dilate(
                    cv2.resize(torn.astype(np.uint8), (w // 4, h // 4), interpolation=cv2.INTER_NEAREST), disc(40)
                ),
                (w, h),
                interpolation=cv2.INTER_NEAREST,
            )
            > 0
        )
        rag = (
            near
            & (filler > 0)
            & (u > 0.5)
            & ~bright
            & (~sea | (lb < soft(lb * sea, 45) / (soft(sea.astype(np.float32), 45) + 1e-3) - 5))
        )  # the specks off that edge
        torn = torn | (cv2.dilate(rag.astype(np.uint8), disc(int(min(12, 3 * q)))) > 0) & inside_ & ~bright
        flat = cv2.blur(la * la, (9, 9)) - cv2.blur(la, (9, 9)) ** 2 < 40
        own = near & ~inside_ & flat
        known = near & ~torn & (own | ((filler > 0) & (sea | bright)))
        src = np.where(own[..., None], a, b)
        known = known.astype(np.float32)
        flow, left = np.zeros_like(a), np.ones((h, w), np.float32)
        for s2 in (10, 25, 60, 150, 400):
            d = soft(known, s2)
            t = ramp(d, 0.1, 0.5) if s2 < 400 else 1
            flow += soft(src * known[..., None], s2) / (d[..., None] + 1e-5) * (left * t)[..., None]
            left = left * (1 - t)
        t = np.minimum(1, cv2.GaussianBlur(torn.astype(np.float32), (0, 0), 6) * 1.6)[..., None]
        fill = (
            b * (1 - t) + (flow + np.random.RandomState(7).rand(h, w, 1).astype(np.float32) * 1.6 - 0.8) * t
        )  # no steps in a soft change
    wet = np.maximum(ramp(u, 0.3, 0.8), calm * cv2.GaussianBlur(bright.astype(np.float32), (0, 0), 3))
    m = (share * wet)[..., None]
    return np.clip(a * (1 - m) + fill * m, 0, 255).astype(np.uint8)


def crumbs(im, model, holes, metre):
    """round a filled cloud its last grey rags and its haze still lie on the open sea: NASA's water there too. Blue and green water, and
    everything within 1.2 km of land, stay as Sentinel saw them"""
    cloud = holes[1]
    h, w = cloud.shape
    k = 4
    water = cv2.resize(water_of(model).astype(np.uint8), (w // k, h // k), interpolation=cv2.INTER_NEAREST)
    if not cloud.any() or not water.any():
        return im
    off = cv2.distanceTransform(water, cv2.DIST_L2, 5) * k * metre
    by = (
        cv2.distanceTransform(1 - cv2.resize(cloud, (w // k, h // k), interpolation=cv2.INTER_NEAREST), cv2.DIST_L2, 5)
        * k
        * metre
    )
    f = cv2.GaussianBlur(cv2.resize(im, (w // k, h // k), interpolation=cv2.INTER_AREA).astype(np.float32), (0, 0), 1)
    b, r = f[..., 0], f[..., 2]
    grey = cv2.dilate(ramp(r, 28, 42) * ramp(r / (b + 1), 0.27, 0.42), disc(max(2, round(1000 / metre / k))))
    m = cv2.GaussianBlur(grey * ramp(off, 1200, 2400) * (1 - ramp(by, 15000, 22000)), (0, 0), max(1.5, 300 / metre / k))
    m = cv2.resize(m, (w, h))[..., None]
    return np.clip(im.astype(np.float32) * (1 - m) + model.astype(np.float32) * m, 0, 255).astype(np.uint8)


def said(old, new, z, x0, y0):
    """where two pictures of the same sheet differ enough to be seen, the largest first"""
    o, n = [cv2.GaussianBlur(v, (0, 0), 2).astype(np.float32) for v in (old, new)]
    h, w = o.shape[:2]
    d = (np.abs(o - n).max(2) > 26).astype(np.uint8)
    d = cv2.morphologyEx(cv2.morphologyEx(d, cv2.MORPH_OPEN, disc(3)), cv2.MORPH_CLOSE, disc(12))
    k, at, st, mid = cv2.connectedComponentsWithStats(d)
    out = []
    for i in np.argsort(-st[:, 4]):
        if i == 0 or st[i, 4] < 700:
            continue
        x, y, u, v = st[i, :4]
        box = np.s_[y : y + v, x : x + u]
        own = at[box] == i
        cx, cy = (x0 + mid[i][0] / 256) / 2**z, (y0 + mid[i][1] / 256) / 2**z
        out.append(
            dict(
                box=box,
                own=own,
                km=max(u, v) * metre_of(z, y0 + mid[i][1] / 256) / 1000,
                at=(math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * cy)))), (cx % 1) * 360 - 180),
                white=o[box][own].mean() > n[box][own].mean(),
            )
        )
    return out


def tell(holes):
    line = (
        lambda h: f"  {'white with cloud' if h['white'] else 'dark and empty, no picture'}, {h['km']:.0f} km wide, round {h['at'][0]:.2f}, {h['at'][1]:.2f}"
    )
    return "\n".join(
        [line(h) for h in holes[:6]] + ([f"  and {len(holes) - 6} smaller ones"] if len(holes) > 6 else [])
    )


# ---------------------------------------------------------------- a fresh scene of Sentinel-2: only the part that is needed


def ask(url, a, b):
    for k in range(5):
        try:
            with urllib.request.urlopen(
                urllib.request.Request(url, headers={**UA, "Range": f"bytes={a}-{b - 1}"}), timeout=60
            ) as r:
                return r.read()
        except Exception as e:
            err = e
            time.sleep(1 + 2 * k)
    raise RuntimeError(f"{url}: {err}")


def outside(src):
    """where a scene has no picture: black that comes in from the edge of the window. Black in the middle is a valley in deep shade"""
    n, at, st, _ = cv2.connectedComponentsWithStats((src.max(2) == 0).astype(np.uint8), connectivity=4)
    h, w = at.shape
    x, y, u, v, a = st.T
    return ((at > 0) & (((x == 0) | (y == 0) | (x + u == w) | (y + v == h)) & (a > max(60, 0.002 * h * w)))[at]).astype(
        np.uint8
    )


class Scene:
    """the true-colour picture of one scene (a cloud-optimised GeoTIFF on Amazon's open data), read piece by piece"""

    def __init__(s, item, what="visual"):  # 'scl': what each point is (8, 9, 10: cloud; 11: snow), 20 m
        a = item["assets"][what]
        s.bands = 3 if what == "visual" else 1
        s.url = a["href"]
        s.id = item["id"]
        s.date = item["properties"]["datetime"][:10]
        if not s.url.startswith("https://sentinel-cogs.s3.us-west-2.amazonaws.com/"):
            raise RuntimeError(f"an unknown place for a scene: {s.url}")
        s.zone = int(str(item["properties"].get("proj:epsg") or item["properties"]["proj:code"].split(":")[1]))
        t = a["proj:transform"]
        s.x0, s.y0, s.m = t[2], t[5], t[0]
        head = ask(s.url, 0, 1 << 17)
        if head[:4] != b"II*\0":
            raise RuntimeError(f"{s.id}: not the TIFF expected")
        s.levels = []
        at = int.from_bytes(head[4:8], "little")
        while at:
            if at + 2 > len(head):
                break
            n = int.from_bytes(head[at : at + 2], "little")
            tag = {}
            for i in range(n):
                e = head[at + 2 + 12 * i : at + 14 + 12 * i]
                k, ty, c = (
                    int.from_bytes(e[:2], "little"),
                    int.from_bytes(e[2:4], "little"),
                    int.from_bytes(e[4:8], "little"),
                )
                dt = {3: "<u2", 4: "<u4", 16: "<u8"}.get(ty)
                if not dt:
                    continue
                size = c * int(dt[2])
                raw = e[8 : 8 + size] if size <= 4 else None
                if raw is None:
                    o = int.from_bytes(e[8:12], "little")
                    raw = head[o : o + size] if o + size <= len(head) else ask(s.url, o, o + size)
                tag[k] = np.frombuffer(raw, dt, c)
            if tag[259][0] not in (8, 32946) or 324 not in tag:
                raise RuntimeError(f"{s.id}: a packing this tool does not read ({tag[259][0]})")
            s.levels.append(
                dict(
                    w=int(tag[256][0]),
                    h=int(tag[257][0]),
                    t=int(tag[322][0]),
                    off=tag[324],
                    n=tag[325],
                    pred=int(tag.get(317, [1])[0]),
                )
            )
            at = int.from_bytes(head[at + 2 + 12 * n : at + 6 + 12 * n], "little")
        s.levels = [l for l in s.levels if l["w"] > 300]

    def part(s, l, x0, y0, x1, y1):
        """px box of a level (BGR); outside the scene black"""
        out = np.zeros((y1 - y0, x1 - x0, s.bands), np.uint8)
        t = l["t"]
        across = math.ceil(l["w"] / t)

        def one(p):
            i, j = p
            k = j * across + i
            if not l["n"][k]:
                return p, None
            d = np.frombuffer(
                zlib.decompress(ask(s.url, int(l["off"][k]), int(l["off"][k]) + int(l["n"][k]))), np.uint8
            ).reshape(t, t, s.bands)
            return p, np.cumsum(d, 1, dtype=np.uint8) if l["pred"] == 2 else d

        todo = [
            (i, j)
            for j in range(max(0, y0 // t), min(math.ceil(l["h"] / t), math.ceil(y1 / t)))
            for i in range(max(0, x0 // t), min(across, math.ceil(x1 / t)))
        ]
        with cf.ThreadPoolExecutor(8) as ex:
            for (i, j), d in ex.map(one, todo):
                if d is None:
                    continue
                a, b = max(x0, i * t), max(y0, j * t)
                c, e = min(x1, i * t + t), min(y1, j * t + t)
                out[b - y0 : e - y0, a - x0 : c - x0] = d[b - j * t : e - j * t, a - i * t : c - i * t, ::-1]
        return out

    def window(s, z, x0, y0, nx, ny, scale=1):
        """tiles z/x0..,y0.. of the web map, cut out of the scene; and where it has a picture at all"""
        n = 2**z
        w, h = nx * 256 // scale, ny * 256 // scale
        lon = ((x0 + (np.arange(w) + 0.5) / w * nx) / n * 360 - 180)[None]
        lat = np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * (y0 + (np.arange(h) + 0.5) / h * ny) / n))))[:, None]
        e, nn = utm(lat, lon, s.zone)
        metre = CIRC * 1000 / 256 / n * scale * math.cos(math.radians(float(lat.mean())))
        k = max([i for i, l in enumerate(s.levels) if s.levels[0]["w"] / l["w"] * s.m <= max(s.m, metre * 1.3)] or [0])
        l = s.levels[k]
        px = s.m * s.levels[0]["w"] / l["w"]
        X, Y = (e - s.x0) / px - 0.5, (s.y0 - nn) / px - 0.5
        a, b, c, d = int(X.min()) - 8, int(Y.min()) - 8, int(X.max()) + 9, int(Y.max()) + 9
        src = s.part(l, a, b, c, d)
        mx, my = (X - a).astype(np.float32), (Y - b).astype(np.float32)
        if s.bands == 1:
            return cv2.remap(src[..., 0], mx, my, cv2.INTER_NEAREST), None
        im = cv2.remap(src, mx, my, cv2.INTER_LANCZOS4, borderMode=cv2.BORDER_REPLICATE)
        there = cv2.remap(cv2.erode(1 - outside(src), np.ones((5, 5))).astype(np.float32), mx, my, cv2.INTER_LINEAR)
        return im, there


def utm(lat, lon, epsg):
    """UTM (WGS 84) as Krueger's series has it: good to a millimetre"""
    zone, south = epsg % 100, epsg // 100 == 327
    f = 1 / 298.257223563
    n = f / (2 - f)
    A = 6378137 / (1 + n) * (1 + n**2 / 4 + n**4 / 64)
    al = [n / 2 - 2 * n**2 / 3 + 5 * n**3 / 16, 13 * n**2 / 48 - 3 * n**3 / 5, 61 * n**3 / 240]
    p, l = np.radians(lat), np.radians(lon - (zone * 6 - 183))
    q = 2 * math.sqrt(n) / (1 + n)
    t = np.sinh(np.arctanh(np.sin(p)) - q * np.arctanh(q * np.sin(p)))
    xi, et = np.arctan2(t, np.cos(l)), np.arctanh(np.sin(l) / np.sqrt(1 + t * t))
    E = et + sum(a * np.cos(2 * (j + 1) * xi) * np.sinh(2 * (j + 1) * et) for j, a in enumerate(al))
    N = xi + sum(a * np.sin(2 * (j + 1) * xi) * np.cosh(2 * (j + 1) * et) for j, a in enumerate(al))
    return 500000 + 0.9996 * A * E, (1e7 if south else 0) + 0.9996 * A * N


class Day:
    """all squares of one day round a place, laid together: they overlap by 10 km, there one goes softly over into the next"""

    def __init__(s, items):
        s.items = items
        s.date = items[0]["properties"]["datetime"][:10]
        s.parts = {}
        s.others = []

    def scene(s, k, what="visual"):
        if (k, what) not in s.parts:
            s.parts[k, what] = Scene(s.items[k], what)
        return s.parts[k, what]

    def window(s, z, x0, y0, nx, ny, scale=1):
        im = there = None
        soft_ = max(3, 160 * 2 ** (z - 13) / scale)
        for k in range(len(s.items)):
            if there is not None and there.min() > 0.99:
                break
            try:
                a, t = s.scene(k).window(z, x0, y0, nx, ny, scale)
            except (RuntimeError, zlib.error, ValueError) as e:
                print(f"{s.items[k]['id']}: {e}")
                continue
            if im is None:
                im, there = a, t
                continue
            both = (t > 0.99) & (there > 0.99)
            if t.max() < 0.5:
                continue
            if both.sum() > 400:  # each square was cleaned of haze by itself: a small step between them
                x, y = a[both].astype(np.float32).mean(0), im[both].astype(np.float32).mean(0)
                a = np.clip(a * np.clip((y + 4) / (x + 4), 0.8, 1.25), 0, 255).astype(np.uint8)
            edge = cv2.distanceTransform(
                cv2.copyMakeBorder((there > 0.99).astype(np.uint8), 1, 1, 1, 1, cv2.BORDER_REPLICATE), cv2.DIST_L2, 5
            )[1:-1, 1:-1]
            w = np.where(t > 0.5, np.where(there > 0.5, ramp(edge, 0, soft_), 0), 1).astype(np.float32)[..., None]
            im = np.clip(im * w + a * (1 - w) + 0.5, 0, 255).astype(np.uint8)
            there = np.maximum(there, t)
        if im is None:
            raise RuntimeError(f"{s.date}: no square can be read")
        return im, there

    def clouds(s, z, x0, y0, nx, ny, scale):
        out = np.zeros((ny * 256 // scale, nx * 256 // scale), np.uint8)
        for k in range(len(s.items)):
            if (k, "visual") not in s.parts or "scl" not in s.items[k]["assets"]:
                continue
            c, _ = s.scene(k, "scl").window(z, x0, y0, nx, ny, scale)
            out = np.maximum(out, ((c >= 8) & (c <= 10)).astype(np.uint8))
        return out


def scenes(lat, lon, since, until):
    """the days on which Sentinel-2 passed, each with its squares, the one nearest to the place first"""
    dy = 0.24
    dx = dy / math.cos(math.radians(lat))
    found, page = [], 1
    q = dict(
        collections=["sentinel-2-l2a"],
        bbox=[lon - dx, lat - dy, lon + dx, lat + dy],
        datetime=f"{since}T00:00:00Z/{until}T23:59:59Z",
        limit=100,
    )
    while page < 5:
        r = urllib.request.Request(
            "https://earth-search.aws.element84.com/v1/search",
            json.dumps({**q, "page": page}).encode(),
            {**UA, "Content-Type": "application/json"},
        )
        with urllib.request.urlopen(r, timeout=60) as f:
            more = json.load(f)["features"]
        found += more
        page += 1
        if len(more) < 100:
            break
    days = {}
    for i in found:
        days.setdefault(i["properties"]["datetime"][:10], {}).setdefault(
            i["id"].split("_")[1], i
        )  # a square twice: the first is the newest

    def off(i):
        b = i["bbox"]
        return math.hypot(((b[0] + b[2]) / 2 - lon) * math.cos(math.radians(lat)), (b[1] + b[3]) / 2 - lat)

    return [Day(sorted(v.values(), key=off)) for _, v in sorted(days.items(), reverse=True)]


def clear_day(im):
    """Sentinel's own colours are dark in the shade and flat in the light"""
    f = np.clip(im.astype(np.float32) - np.float32((14, 10, 6)), 0, None) * np.float32((1.18, 1.2, 1.2))
    f = 255 * (f / 255) ** 0.80
    lum = f @ np.float32((0.114, 0.587, 0.299))
    f = lum[..., None] + (f - lum[..., None]) * 1.06
    f = np.where(f > 205, 205 + 50 * (1 - np.exp(-(np.maximum(f, 205) - 205) / 50)), f)
    return np.clip(f, 0, 255).astype(np.uint8)


class Maker:
    def __init__(s, data, again=False, keep=False):
        s.dir = data + "/public/maps"
        s.keep = keep
        s.again = again
        os.makedirs(s.dir, exist_ok=True)
        s.sheets = {}
        s.days = {}

    def path(s, f):
        return f"{s.dir}/{f}"

    def put_by(s, f):
        """the untouched sheet, beside the repaired one, only when it is asked for"""
        if s.keep and os.path.exists(s.path(f)):
            os.makedirs(s.path("before"), exist_ok=True)
            shutil.copy2(s.path(f), s.path("before/" + os.path.basename(f)))

    def has(s, f):
        return os.path.exists(s.path(f)) and not s.again

    def settle(s, f):
        # the same bytes are not written again: a new date alone would make every finished picture of the film old
        part = s.path(f) + ".part.webp"
        if os.path.exists(s.path(f)) and open(part, "rb").read() == open(s.path(f), "rb").read():
            os.remove(part)
        else:
            os.replace(part, s.path(f))

    def save(s, f, im, q=84):
        cv2.imwrite(s.path(f) + ".part.webp", im, [cv2.IMWRITE_WEBP_QUALITY, q])
        s.settle(f)
        print(f"{f}  {im.shape[1]} x {im.shape[0]}  {os.path.getsize(s.path(f)) / 1e6:.1f} MB", flush=True)

    # ---- the round Earth: day, lights of the night, one day's real clouds
    def globe(s, day="2026-03-20"):
        def wms(layer, w, h, extra=""):
            n = 3 if w > 4096 else 2
            parts = [
                picture(
                    load(
                        GIBS
                        + "wms/epsg4326/best/wms.cgi?"
                        + urllib.parse.urlencode(
                            dict(
                                SERVICE="WMS",
                                REQUEST="GetMap",
                                VERSION="1.1.1",
                                LAYERS=layer,
                                SRS="EPSG:4326",
                                BBOX=f"{-180 + i * 360 / n},-90,{-180 + (i + 1) * 360 / n},90",
                                WIDTH=w // n,
                                HEIGHT=h,
                                FORMAT="image/jpeg",
                            )
                        )
                        + extra
                    )
                )
                for i in range(n)
            ]
            return np.hstack(parts)

        if not s.has("earth.webp"):
            s.save("earth.webp", sharp(wms("BlueMarble_ShadedRelief_Bathymetry", 6144, 3072), 0.5), 86)
        if not s.has("earth-air.webp"):
            # red: the lights of the night. green: clouds of one day, seen twice within an hour (what both saw is cloud, not glint)
            night = wms("VIIRS_CityLights_2012", 4096, 2048).astype(np.float32)
            lights = np.clip((night.max(2) - 98) * 1.75, 0, 255)
            a, b, d = [
                wms(f"VIIRS_{x}_CorrectedReflectance_TrueColor", 4096, 2048, f"&TIME={t}").astype(np.float32)
                for x, t in (("NOAA20", day), ("SNPP", day), ("NOAA20", day[:-2] + f"{int(day[-2:]) - 1:02d}"))
            ]
            for x in (a, b):  # where a satellite saw nothing that day: the day before
                gap = cv2.GaussianBlur(
                    cv2.dilate((x.max(2) < 6).astype(np.uint8), np.ones((5, 5))).astype(np.float32), (0, 0), 6
                )[..., None]
                gap = np.clip(gap * 2, 0, 1)
                x[:] = x * (1 - gap) + d * gap
            base = cv2.resize(cv2.imread(s.path("earth.webp")), (4096, 2048), interpolation=cv2.INTER_AREA).astype(
                np.float32
            )
            va, vb = a.max(2) > 6, b.max(2) > 6
            la, lb = a.min(2), b.min(2)
            c = np.where(
                va & vb, 0.65 * np.minimum(la, lb) + 0.35 * np.maximum(la, lb), np.where(va, la, np.where(vb, lb, 0))
            )
            c = np.clip((c - 62 - 0.55 * base.min(2)) / 135, 0, 1)
            lat = np.abs(np.linspace(90, -90, 2048))[:, None]
            c = c * np.clip((74 - lat) / 12, 0, 1)
            c = cv2.GaussianBlur(c.astype(np.float32), (0, 0), 0.8) ** 0.9
            s.save(
                "earth-air.webp",
                (np.dstack([np.zeros_like(c), c * 255, lights]) / 8).round().clip(0, 31).astype(np.uint8) * 8,
                101,
            )  # without loss: else the clouds leave false lights in the dark

    # ---- flat sheets
    def sheet(s, src, z, cx, cy, nx, ny):
        """nx x ny tiles round the point (cx, cy: 0..1), named by where they lie: the next film finds them"""
        n = 2**z
        x0, y0 = round(cx * n - nx / 2), max(0, min(n - ny, round(cy * n - ny / 2)))
        f = f"{src}-{z}-{x0}-{y0}-{nx}x{ny}.webp"
        entry = dict(
            file="maps/" + f, z=z, src=src, box=[x0 / n, y0 / n, (x0 + nx) / n, (y0 + ny) / n], px=[nx * 256, ny * 256]
        )
        if not s.has(f):
            im = tiles(src, z, x0, y0, nx, ny)
            if src == "nasa":
                im = sharp(im, 0.45)
            elif src == "usgs":
                hole = cv2.dilate((im.max(2) < 7).astype(np.uint8), np.ones((5, 5)))
                if 0 < hole.mean() < 0.02:
                    im = cv2.inpaint(im, hole, 4, cv2.INPAINT_TELEA)  # thin black seams between its pictures
                im = sharp(np.clip(255 * (im.astype(np.float32) / 255) ** 1.12, 0, 255).astype(np.uint8), 0.4)
            else:
                raw, model = im, s.nasa(z, x0, y0, nx, ny)
                im = s.yearly(raw, z, x0, y0, nx, ny, True, model)
                if s.holes[2].any():
                    old = s.yearly(raw, z, x0, y0, nx, ny, False, model)
                    found = said(old, im, z, x0, y0)
                    if found:
                        print(
                            f'{f}: {len(found)} hole{"s" * (len(found) > 1)} filled with NASA\'s picture of the same place\n'
                            + tell(found),
                            flush=True,
                        )
                    if found and s.keep:
                        os.makedirs(s.path("before"), exist_ok=True)
                        cv2.imwrite(s.path("before/" + f), old, [cv2.IMWRITE_WEBP_QUALITY, 84])
            s.save(f, im)
        s.sheets[f] = entry
        return entry

    def nasa(s, z, x0, y0, nx, ny):
        """what NASA's picture shows in this window, as large as the window"""
        k = 2 ** max(0, z - 8)
        zz = min(z, 8)
        a, b = x0 // k, y0 // k
        w, h = math.ceil((x0 + nx) / k) - a, math.ceil((y0 + ny) / k) - b
        near = tiles("nasa", zz, a - 1, b - 1, w + 2, h + 2)
        px = 1 / k
        ox, oy = (x0 / k - a + 1) * 256, (y0 / k - b + 1) * 256  # px of the near picture for one px here
        warp = np.float32([[px, 0, ox + (px - 1) / 2], [0, px, oy + (px - 1) / 2]])
        return cv2.warpAffine(
            near,
            warp,
            (nx * 256, ny * 256),
            flags=cv2.INTER_CUBIC | cv2.WARP_INVERSE_MAP,
            borderMode=cv2.BORDER_REPLICATE,
        )

    def yearly(s, raw, z, x0, y0, nx, ny, mend=True, model=None):
        """the finished picture of Sentinel's yearly tiles: holes filled, the slow colours NASA's, less the nearer we are"""
        model = s.nasa(z, x0, y0, nx, ny) if model is None else model
        metre = metre_of(z, y0 + ny / 2)
        share = {9: 0.7, 10: 0.5, 11: 0.35, 12: 0.2}.get(z, 1 if z < 9 else 0)
        water = water_of(model)
        im = film(raw)
        s.holes = holes = holes_of(raw, model, z, metre) if mend else None
        mend = mend and holes[2].any()
        im = like(whole(im, model, holes, z) if mend else im, model, share, 15000 / metre, water, metre)
        return sharp(
            crumbs(shallows(im, model, holes, z), model, holes, metre) if mend else im, 0.9 if z >= 13 else 0.6
        )

    # ---- near the ground: one real day, as sharp as Sentinel sees (10 m)
    def pick(s, lat, lon, wish=None):
        """the newest day without clouds over the place; `wish`: about this day (YYYY-MM-DD), with "!" exactly this day"""
        exact = bool(wish) and wish.endswith("!")
        day = datetime.date.fromisoformat(wish.rstrip("!")) if wish else datetime.date.today()
        room = datetime.timedelta(days=25)
        since, until = (
            (day, day) if exact else (day - room, day + room) if wish else (day - datetime.timedelta(days=150), day)
        )
        x, y = merc(lat, lon)
        n = 2**13
        best = None
        x0, y0 = round(x * n - 6), round(y * n - 8)
        found = scenes(lat, lon, since, until)
        if exact and not found:
            raise SystemExit(
                f"no Sentinel-2 picture of exactly {wish[:10]} over {lat}, {lon}; the days round it: {', '.join(d.date for d in scenes(lat, lon, day - room, day + room)) or 'none'}"
            )
        if not exact:
            found = [d for d in found if min(i["properties"].get("eo:cloud_cover", 0) for i in d.items) < 40]
        if wish:
            found.sort(key=lambda d: abs((datetime.date.fromisoformat(d.date) - day).days))
        # open sea is not always photographed: what is missing there is no fault
        a, b = x0 // 4, y0 // 4
        far = tiles("s2", 11, a, b, 4, 5)
        sea = water_of(s.nasa(11, a, b, 4, 5)) | (np.abs(far.astype(np.float32) - FILLER).max(2) <= 7)
        sea = (
            cv2.resize(
                sea[(y0 - b * 4) * 64 :, (x0 - a * 4) * 64 :][:1024, :768].astype(np.uint8),
                (384, 512),
                interpolation=cv2.INTER_NEAREST,
            )
            > 0
        )
        for k, c in enumerate(found[:16]):
            try:
                if len(c.items) > 1:  # the nearest square alone tells of a grey day
                    im, there = c.scene(0).window(13, x0, y0, 12, 16, 8)
                    seen_ = there[170:342, 96:288] > 0.5
                    if seen_.mean() > 0.5 and (im.min(2)[170:342, 96:288] > 135)[seen_].mean() > 0.4 and not exact:
                        print(f"  {c.date}: clouds over the place")
                        continue
                im, there = c.window(13, x0, y0, 12, 16, 8)
            except (RuntimeError, zlib.error, ValueError) as e:
                print(e)
                continue
            h, w = there.shape
            lack = (there < 0.5) & ~sea
            middle = np.s_[h // 3 : h * 2 // 3, w // 4 : w * 3 // 4]
            if (lack[middle].mean() > 0.01 or lack.mean() > 0.4 or there[middle].mean() < 0.2) and not exact:
                print(f"  {c.date}: only {(1 - lack.mean()) * 100:.0f}% of the land is in the picture")
                continue
            white = im.min(2) > 135
            mid = white[h * 2 // 5 : h * 3 // 5, w // 3 : w * 2 // 3].mean()
            cost = mid * 6 + white.mean() + lack.mean() * 0.5 + k * 0.002
            print(
                f"  {c.date}: clouds {white.mean() * 100:.1f}%, over the place {mid * 100:.1f}%"
                + (f", {len(c.parts)} squares laid together" if len(c.parts) > 1 else "")
            )
            if best is None or cost < best[0]:
                best = (cost, c)
            if mid < 0.005 and white.mean() < 0.008:
                break
        if best:
            best[1].others = sorted(
                (
                    d
                    for d in (found if not exact else scenes(lat, lon, day - room, day + room))
                    if d is not best[1] and d.items[0]["properties"].get("eo:cloud_cover", 0) < 30
                ),
                key=lambda d: abs(
                    (datetime.date.fromisoformat(d.date) - datetime.date.fromisoformat(best[1].date)).days
                ),
            )
        return best and best[1]

    def clean(s, im, base, scene, z, box, metre):
        """a few clouds of a day that is clear otherwise: the same ground on the next clear day, in this day's tone. White roofs are white in
        the yearly picture (`base`) too, snow is no cloud for Sentinel's own list of what each point is; a day with many clouds stays as it is
        """
        h, w = im.shape[:2]
        f = cv2.GaussianBlur(im.astype(np.float32), (0, 0), 1)
        lo, hi = f.min(2), f.max(2)
        c = ramp(lo, 100, 145) * (1 - ramp((hi - lo) / (hi + 1), 0.2, 0.32))
        steady = cv2.dilate(cv2.GaussianBlur(base.min(2), (0, 0), 2), disc(3)).astype(np.float32)
        c = c * (1 - ramp(steady, 95, 130))
        core = cv2.morphologyEx((c > 0.5).astype(np.uint8), cv2.MORPH_OPEN, disc(max(3, round(110 / metre))))
        if not core.any():
            return im
        sure = cv2.resize(scene.clouds(z, *box, 4), (w, h), interpolation=cv2.INTER_NEAREST)
        n, at, st, _ = cv2.connectedComponentsWithStats(core)
        hit = np.bincount(at.ravel(), (sure > 0).ravel().astype(np.float32), minlength=n) / np.maximum(1, st[:, 4])
        core = (at > 0) & (hit[at] > 0.5)
        if not core.any():
            return im
        # with 500 m round it, for its shadow and its thin edge: what is laid over it is as sharp as this picture
        small = cv2.dilate(
            cv2.resize(core.astype(np.uint8), (w // 8, h // 8), interpolation=cv2.INTER_AREA),
            disc(max(3, round(500 / metre / 8))),
        )
        hole = cv2.resize(small, (w, h), interpolation=cv2.INTER_NEAREST)
        k = cv2.connectedComponents(small)[0] - 1
        clouds = f'{k} small cloud{"s" * (k > 1)}'
        if hole.mean() > 0.15:
            print(f'  {scene.date}: clouds on {hole.mean() * 100:.0f}% of the sheet stay; another "day" is better')
            return im
        x0, y0, nx, ny = box
        ys, xs = np.nonzero(small)
        a, c_, b, d = (
            max(0, xs.min() // 32 - 1),
            min(nx, xs.max() // 32 + 2),
            max(0, ys.min() // 32 - 1),
            min(ny, ys.max() // 32 + 2),
        )
        cut = np.s_[b * 256 : d * 256, a * 256 : c_ * 256]
        part = (x0 + a, y0 + b, c_ - a, d - b)
        under = hole[cut][::8, ::8] > 0
        tried = 0
        for other in scene.others[:]:
            if tried > 9:
                break
            tried += 1
            try:
                v, t = other.window(z, *part, 8)
            except (RuntimeError, zlib.error, ValueError):
                continue
            if t[under].min() < 0.9 or (v.min(2) > 105)[under].mean() > max(
                0.03, 1.3 * (steady[cut][::8, ::8] > 95)[under].mean()
            ):
                continue
            v, _ = other.window(z, *part)
            v = clear_day(v).astype(np.float32)
            own = im[cut].astype(np.float32)
            m = 1 - ramp(cv2.distanceTransform(1 - hole[cut], cv2.DIST_L2, 5), 0, 40)
            g = (m < 0.02).astype(np.float32)
            far = (
                lambda q: (soft(q * g[..., None], 90) + 0.02 * soft(q * g[..., None], 300))
                / (soft(g, 90) + 0.02 * soft(g, 300) + 1e-5)[..., None]
            )
            m = m[..., None]
            im = im.copy()
            im[cut] = np.clip(
                own * (1 - m) + (v * np.clip((far(own) + 6) / (far(v) + 6), 0.6, 1.6)) * m, 0, 255
            ).astype(np.uint8)
            scene.others.remove(other)
            scene.others.insert(0, other)  # the next height takes the same day
            print(f"  {scene.date}, zoom {z}: {clouds} filled with the same ground on {other.date}")
            return im
        print(f'  {scene.date}, zoom {z}: {clouds} stay{"s" * (k < 2)}, no clear day near it')
        return im

    def fresh(s, lat, lon, zooms, wish=None, name=None):
        x, y = merc(lat, lon)
        scene = None
        nx, ny = 12, 16
        for z in zooms:
            n = 2**z
            x0, y0 = round(x * n - nx / 2), round(y * n - ny / 2)
            tail = f"{z}-{x0}-{y0}-{nx}x{ny}.webp"
            near = datetime.date.fromisoformat(wish.rstrip("!")) if wish else datetime.date.today()
            exact = bool(wish) and wish.endswith("!")
            got = s.days.get((lat, lon, wish))  # all heights of a place show the same day
            have = sorted(
                (
                    f
                    for f in os.listdir(s.dir)
                    if f.startswith("day-")
                    and f.endswith("-" + tail)
                    and (
                        f[4:14] == got
                        if got
                        else abs((datetime.date.fromisoformat(f[4:14]) - near).days)
                        <= (0 if exact else 25 if wish else 45)
                    )
                ),
                key=lambda f: -abs((datetime.date.fromisoformat(f[4:14]) - near).days),
            )
            if s.again or not have:
                scene = scene or s.pick(lat, lon, got + "!" if got else wish)
                if not scene:
                    raise SystemExit(f"no clear day over {lat}, {lon}" + (f" round {wish}" if wish else ""))
                s.days[(lat, lon, wish)] = scene.date
                f = f"day-{scene.date}-{tail}"
                im, there = scene.window(z, x0, y0, nx, ny)
                part = there.min() < 0.99
                k = 2 ** max(0, z - 13)
                a, b = x0 // k, y0 // k
                m = math.ceil((x0 + nx) / k) - a
                o = math.ceil((y0 + ny) / k) - b
                zz = z - int(math.log2(k))
                cut = lambda v: cv2.resize(
                    v[int((y0 / k - b) * 256) :, int((x0 / k - a) * 256) :][: ny * 256 // k, : nx * 256 // k],
                    (nx * 256, ny * 256),
                    interpolation=cv2.INTER_CUBIC,
                )
                raw = tiles("s2", zz, a, b, m, o)
                base = film(raw)
                model = s.nasa(zz, a, b, m, o)
                metre = metre_of(zz, b + o / 2)
                holes = holes_of(raw, model, zz, metre)
                sea = cv2.GaussianBlur(cut((water_of(model) | (holes[0] > 0)).astype(np.float32)), (0, 0), 20)[
                    ..., None
                ]
                if part:  # beside the day's picture the yearly one is seen, its sea NASA's blue
                    base = like(
                        whole(base, model, holes, zz) if holes[2].any() else base, model, 0, 1, water_of(model), metre
                    )
                    if holes[2].any():
                        base = shallows(base, model, holes, zz)
                    blue = cv2.GaussianBlur(
                        (water_of(model) | ((holes[0] > 0) & (model[..., 2] < 72))).astype(np.float32), (0, 0), 12
                    )[..., None]
                    base = base * (1 - blue) + soft(model.astype(np.float32), 30) * blue
                    base = np.clip(base, 0, 255).astype(np.uint8)
                elif holes[2].any():
                    base = whole(base, model, holes, zz)
                base = cut(base)
                im = clear_day(im)
                im = (
                    s.clean(im, base, scene, z, (x0, y0, nx, ny), metre_of(z, y0 + ny / 2))
                    if not part or there.mean() > 0.5
                    else im
                ).astype(np.float32)
                q = 60
                low = lambda v: cv2.GaussianBlur(
                    cv2.resize(v, (nx * 256 // q, ny * 256 // q), interpolation=cv2.INTER_AREA), (0, 0), 5
                )
                gain = (
                    np.clip((low(base.astype(np.float32)) + 12) / (low(im) + 12), 0.7, 1.5) ** 0.4
                )  # the day's haze and light, evened a little
                im = np.clip(im * cv2.resize(gain, (nx * 256, ny * 256), interpolation=cv2.INTER_CUBIC), 0, 255)
                if part:  # over land in 260 px, over the open sea in 900: nobody sees where it ends
                    t = cv2.distanceTransform((there > 0.99).astype(np.uint8), cv2.DIST_L2, 5)
                    wide_ = 1 - ramp(
                        cv2.distanceTransform((sea[..., 0] > 0.5).astype(np.uint8), cv2.DIST_L2, 5), 150, 700
                    )
                    t = np.where(
                        sea[..., 0] > 0.5, ramp(t, 0, 260) * wide_ + ramp(t, 0, 900) * (1 - wide_), ramp(t, 0, 260)
                    )[..., None]
                else:
                    t = np.ones(there.shape + (1,), np.float32)
                im = deep(im, cut(model), cut(water_of(model).astype(np.float32)) > 0.5, metre_of(z, y0 + ny / 2))
                im = np.clip(im * t + base * (1 - t), 0, 255).astype(np.uint8)
                s.save(f, sharp(im, {13: 0.6, 14: 0.8, 15: 0.8}.get(z, 0.8), 1.0 if z < 15 else 1.8), 86)
            else:
                f = have[-1]
                s.days[(lat, lon, wish)] = f[4:14]
            s.sheets[f + (name or "")] = dict(
                file="maps/" + f,
                z=z,
                src="day",
                date=f[4:14],
                box=[x0 / n, y0 / n, (x0 + nx) / n, (y0 + ny) / n],
                px=[nx * 256, ny * 256],
                **({"name": name} if name else {}),
            )


# ---------------------------------------------------------------- borders

NE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/"
SOURCES = {
    # Natural Earth as India sees it: the outer border of the Survey of India. Never another file for countries
    "countries": NE + "ne_10m_admin_0_countries_ind.geojson",
    # India's states and union territories, the same outer border (DataMeet India community, CC BY 4.0)
    "india.shp": "https://raw.githubusercontent.com/datameet/maps/master/States/Admin2.shp",
    "india.dbf": "https://raw.githubusercontent.com/datameet/maps/master/States/Admin2.dbf",
    "states": NE + "ne_10m_admin_1_states_provinces.geojson",
}


def source(data, name):
    f = f"{data}/maps/{name}"
    if not os.path.exists(f):
        os.makedirs(os.path.dirname(f), exist_ok=True)
        d = load(SOURCES[name])
        if name == "states":  # 40 MB, and we want a name and a line
            j = json.loads(d)
            d = json.dumps(
                [
                    [
                        p["name"],
                        p.get("name_en"),
                        p["admin"],
                        [[[round(v, 4) for v in q] for q in ring] for ring in rings(g["geometry"])],
                    ]
                    for g in j["features"]
                    for p in [g["properties"]]
                    if g["geometry"] and p["admin"] != "India"
                ]
            ).encode()
        if name == "countries":
            j = json.loads(d)
            d = json.dumps(
                [
                    [
                        p["NAME"],
                        p["NAME_EN"],
                        p["ADM0_A3"],
                        [[[round(v, 4) for v in q] for q in ring] for ring in rings(g["geometry"])],
                    ]
                    for g in j["features"]
                    for p in [g["properties"]]
                ]
            ).encode()
        open(f, "wb").write(d)
    return open(f, "rb").read()


def rings(g):
    return [r for p in ([g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]) for r in p]


def india_states(data):
    """a shapefile read by hand: polygons in the order of the table"""
    b, t = source(data, "india.shp"), source(data, "india.dbf")
    n, head, size = np.frombuffer(t, "<u4", 1, 4)[0], *np.frombuffer(t, "<u2", 2, 8)
    names = [t[head + i * size + 1 : head + (i + 1) * size].decode("latin1").strip() for i in range(n)]
    out, at = {}, 100
    while at < len(b):
        length = int.from_bytes(b[at + 4 : at + 8], "big") * 2
        r = b[at + 8 : at + 8 + length]
        at += 8 + length
        if int.from_bytes(r[:4], "little") != 5:
            continue
        parts, points = np.frombuffer(r, "<i4", 2, 36)
        cut = [*np.frombuffer(r, "<i4", parts, 44), points]
        xy = np.frombuffer(r, "<f8", points * 2, 44 + 4 * parts).reshape(-1, 2)
        out[names[len(out)]] = [xy[a:b_].tolist() for a, b_ in zip(cut, cut[1:])]
    return out


def simple(ring, tol):
    """Douglas and Peucker; degrees"""
    p = np.asarray(ring, float)
    n = len(p)
    if n < 5:
        return p
    k = np.cos(np.radians(p[:, 1].mean()))
    q = p * [k, 1]
    keep = np.zeros(n, bool)
    keep[[0, n - 1]] = True
    far = int(np.argmax(((q - q[0]) ** 2).sum(1)))
    keep[far] = True
    stack = [(0, far), (far, n - 1)]
    while stack:
        a, b = stack.pop()
        if b - a < 2:
            continue
        d = q[b] - q[a]
        l = np.hypot(*d)
        v = q[a + 1 : b] - q[a]
        dist = np.abs(v[:, 0] * d[1] - v[:, 1] * d[0]) / l if l > 0 else np.hypot(v[:, 0], v[:, 1])
        i = int(np.argmax(dist))
        if dist[i] > tol:
            keep[a + 1 + i] = True
            stack += [(a, a + 1 + i), (a + 1 + i, b)]
    return p[keep]


def area_of(r):
    r = np.asarray(r)
    return abs(np.dot(r[:, 0], np.roll(r[:, 1], 1)) - np.dot(r[:, 1], np.roll(r[:, 0], 1))) / 2


def shape(rs, tol):
    """rings small enough for a picture: flat lists of lon, lat; the largest first, no specks"""
    rs = sorted(rs, key=area_of, reverse=True)
    big = area_of(rs[0])
    out = []
    for r in rs:
        if area_of(r) < big * 2e-5 and out:
            break
        s = simple(r, tol)
        if len(s) > 3:
            out.append([round(float(v), 4) for q in s for v in q])
    return out[:160]


def inside(rs, lat, lon):
    hit = False
    for r in rs:
        r = np.asarray(r).reshape(-1, 2)
        a, b = r, np.roll(r, 1, 0)
        c = (a[:, 1] > lat) != (b[:, 1] > lat)
        d = b[c] - a[c]
        hit ^= bool((lon < a[c][:, 0] + (lat - a[c][:, 1]) / d[:, 1] * d[:, 0]).sum() % 2)
    return hit


# What the Survey of India's map holds and other maps often leave out. A border without one of them never goes into a film.
MUST = {
    "Gilgit": (35.92, 74.31),
    "Skardu": (35.30, 75.63),
    "Muzaffarabad": (34.37, 73.47),
    "Srinagar": (34.08, 74.80),
    "Leh": (34.16, 77.58),
    "Aksai Chin": (35.2, 79.3),
    "Shaksgam": (36.0, 76.6),
    "Siachen": (35.4, 77.1),
    "Tawang": (27.59, 91.86),
    "Itanagar": (27.1, 93.62),
    "Kibithu": (28.28, 97.0),
    "Port Blair": (11.65, 92.74),
    "Kavaratti": (10.566, 72.64),
    "Kanyakumari": (8.09, 77.55),
    "Bhuj": (23.25, 69.67),
}


def whole_india(rs, which):
    lost = [n for n, p in MUST.items() if n not in ("Kavaratti",) and not inside(rs, *p)]
    if lost:
        raise SystemExit(f"{which}: India's border does not hold {', '.join(lost)}. Not a border for these films")


def borders(data, spec):
    out = {}
    wants = {k: v["is"] if isinstance(v, dict) else v for k, v in spec.get("areas", {}).items()}
    if not wants:
        return out
    countries = json.loads(source(data, "countries"))
    for k, w in wants.items():
        part, _, land = [x.strip() for x in w.partition(",")]
        if not land:
            f = [c for c in countries if part.lower() in (c[0].lower(), str(c[1]).lower(), c[2].lower())]
            if not f:
                raise SystemExit(f'areas: no country "{part}"')
            if f[0][2] == "IND":
                whole_india(f[0][3], "Natural Earth, India")
            if f[0][2] == "IND":
                out["india/states"] = [r for v in india_states(data).values() for r in shape(v, 0.018)[:3]]
            out[k] = shape(f[0][3], 0.012 if area_of(f[0][3][0]) > 20 else 0.004)
        elif land.lower() == "india":
            st = india_states(data)
            whole_india([r for v in st.values() for r in v], "the states of India")
            f = [v for n, v in st.items() if n.lower() == part.lower()]
            if not f:
                raise SystemExit(f'areas: India has no "{part}" (there are: {", ".join(sorted(st))})')
            out[k] = shape(f[0], 0.004)
        else:
            f = [
                c
                for c in json.loads(source(data, "states"))
                if part.lower() in (str(c[0]).lower(), str(c[1]).lower()) and c[2].lower() == land.lower()
            ]
            if not f:
                raise SystemExit(f'areas: "{land}" has no "{part}"')
            out[k] = shape(f[0][3], 0.004)
        print(f"{k}: {w}, {len(out[k])} pieces, {sum(len(r) for r in out[k]) // 2} points")
    return out


CREDIT = {
    "nasa": "Images: NASA Blue Marble, Black Marble and VIIRS, courtesy of NASA Earth Observatory and NASA EOSDIS GIBS",
    "s2": "EOxCloudless https://cloudless.eox.at by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016) released under Creative Commons Attribution 4.0 International License, https://creativecommons.org/licenses/by/4.0/ ; colours adapted",
    "usgs": "Map services and data available from U.S. Geological Survey, National Geospatial Program",
    "day": "Contains modified Copernicus Sentinel data {years}",
    "ne": "Borders: Natural Earth (India as the Survey of India draws it)",
    "dm": "Borders of India's states: DataMeet India community (http://datameet.org), CC BY 4.0",
}


def onward(pts):
    """longitudes that go on over the date line: 179, then 181"""
    out = [list(pts[0])]
    for a, o in pts[1:]:
        out.append([a, o + 360 * round((out[-1][1] - o) / 360)])
    return out


def along(pts, step):
    """points of a line, one every so many km"""
    out, left = [pts[0]], step
    for a, b in zip(pts, pts[1:]):
        k = math.cos(math.radians((a[0] + b[0]) / 2))
        d = math.hypot(b[0] - a[0], (b[1] - a[1]) * k) * 111.2
        at = left
        while at < d:
            out.append([a[0] + (b[0] - a[0]) * at / d, a[1] + (b[1] - a[1]) * at / d])
            at += step
        left = at - d
    return out + [pts[-1]]


def proof(data):
    """what the two borders of India hold, point by point"""
    ind = [c for c in json.loads(source(data, "countries")) if c[2] == "IND"][0][3]
    st = india_states(data)
    others = [c for c in json.loads(source(data, "countries")) if c[2] in ("CHN", "PAK")]
    for n, p in MUST.items():
        who = [k for k, v in st.items() if inside(v, *p)]
        print(
            f"{n:14} {p}  India: {'yes' if inside(ind, *p) else 'NO'}  state: {', '.join(who) or 'none'}  China or Pakistan: {', '.join(c[0] for c in others if inside(c[3], *p)) or 'no'}"
        )


def look(data, film, mend, keep):
    """the yearly Sentinel sheets of a film that are there already (or one file): their holes in plain words; `mend`: repaired where they lie"""
    m = Maker(data, keep=keep)
    if film.endswith(".webp"):
        files = [os.path.relpath(os.path.abspath(film), m.dir)]
    else:
        files = [
            os.path.basename(x["file"])
            for x in json.load(open(data + "/photos.json"))["plates"][f"map-{film}"]["map"]["sheets"]
            if x["src"] == "s2"
        ]
    bad = 0
    for f in files:
        q = re.search(r"s2-(\d+)-(-?\d+)-(\d+)-(\d+)x(\d+)", os.path.basename(f))
        if not q:
            print(f"{f}: only the yearly Sentinel sheets (s2-...) can be looked at")
            continue
        z, x0, y0, nx, ny = map(int, q.groups())
        have = cv2.imread(m.path(f))
        raw, model = tiles("s2", z, x0, y0, nx, ny), m.nasa(z, x0, y0, nx, ny)
        new = m.yearly(raw, z, x0, y0, nx, ny, True, model)
        found = said(have, new, z, x0, y0)
        old = (
            m.yearly(raw, z, x0, y0, nx, ny, False, model) if found else have
        )  # what somebody has repaired already is no hole
        a, b, c = [cv2.GaussianBlur(v, (0, 0), 2).astype(np.float32) for v in (have, old, new)]
        found = [
            h
            for h in found
            if (lambda s: np.abs(a[s] - b[s])[h["own"]].mean() < 0.5 * np.abs(b[s] - c[s])[h["own"]].mean())(h["box"])
        ]
        print(
            f"{f}: " + (f'{len(found)} hole{"s" * (len(found) > 1)}\n' + tell(found) if found else "whole"), flush=True
        )
        bad += bool(found)
        if found and mend:
            m.put_by(f)
            m.save(f, new)
    print(
        f"{len(files)} sheets, {bad} with holes"
        + ("" if mend or not bad else '; "--mend" instead of "--holes" repairs them')
    )


def main():
    if "--proof" in sys.argv:
        return proof(os.path.abspath(sys.argv[1]))
    if "--holes" in sys.argv or "--mend" in sys.argv:
        rest = [a for a in sys.argv[1:] if not a.startswith("--")]
        if len(rest) < 2:
            raise SystemExit(
                "fetch.py <data folder> <film, or one sheet.webp> --holes    (--mend repairs, --keep leaves the old sheet beside it)"
            )
        return look(os.path.abspath(rest[0]), rest[1], "--mend" in sys.argv, "--keep" in sys.argv)
    data, film = os.path.abspath(sys.argv[1]), sys.argv[2]
    spec = json.load(open(f"{data}/{film}/film.json")).get("map")
    if not spec:
        print(f"{film}: this film has no map, nothing to fetch")
        return
    m = Maker(data, "--again" in sys.argv, "--keep" in sys.argv)
    m.globe()
    places, routes = spec.get("places", {}), spec.get("routes", {})
    edge = borders(data, spec)
    way = {k: onward([places[q]["at"] if isinstance(q, str) else q for q in r["through"]]) for k, r in routes.items()}
    # how near the film goes: from its own shots
    near, flat = {}, []  # place -> km across; [lat, lon, km] of other views
    for sc in json.load(open(f"{data}/{film}/film.json"))["scenes"]:
        for sh in sc["shots"]:
            for w in [sh.get("view") or {}] + [d for d in sh.get("do", []) if d.get("act") in ("fly", "route")]:
                to = w.get("to")
                if w.get("act") == "route":
                    if w.get("follow"):
                        flat += [[*p, w["follow"]] for p in along(way[w["route"]], 560)]
                elif isinstance(to, str) and to in places:
                    near[to] = min(near.get(to, 1e9), w.get("across", 10))
                elif isinstance(to, list):
                    flat.append([*to, w.get("across", 1000)])
                elif to in edge or to in way:
                    pts = (
                        [(edge[to][0][i + 1], edge[to][0][i]) for i in range(0, len(edge[to][0]), 2)]
                        if to in edge
                        else way[to]
                    )
                    la, lo = [p[0] for p in pts], [p[1] for p in pts]
                    mid = ((min(la) + max(la)) / 2, (min(lo) + max(lo)) / 2)
                    size = max(
                        (max(la) - min(la)) * 111 * 0.97,
                        (max(lo) - min(lo)) * 111 * math.cos(math.radians(mid[0])) * 1.12,
                    )
                    flat.append([*mid, w.get("across", size)])

    # the wide sheets: as few as hold everything
    def hold(pts, z):
        xs, ys = zip(*[merc(*p) for p in pts])
        return (max(xs) - min(xs)) * 2**z <= 12 and (max(ys) - min(ys)) * 2**z <= 12

    def wide(pts, z):
        xs, ys = zip(*[merc(*p) for p in pts])
        m.sheet("nasa", z, (max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2, 16, 16)

    groups = []
    for pts in sorted(
        [
            *way.values(),
            *[[(r[0][i + 1], r[0][i]) for i in range(0, len(r[0]), 2)] for k, r in edge.items() if "/" not in k],
            *[[p["at"]] for p in places.values()],
            *[[f[:2]] for f in flat],
        ],
        key=lambda g: -len(g),
    ):
        if not hold(pts, 7):
            z = next(z for z in (6, 5, 4, 3) if z == 3 or hold(pts, z))
            wide(pts, z) if z > 4 else None
            rest = [[p] for p in pts] if pts in way.values() else []
        else:
            rest = [pts]
        for r in rest:
            g = next((g for g in groups if hold(g + r, 7)), None)
            g.extend(r) if g is not None else groups.append(list(r))
    for g in groups:
        wide(g, 7)
    for la, lo, km in flat:
        if km < 1300 and not any(
            x["z"] == 9
            and abs(merc(la, lo)[0] - (x["box"][0] + x["box"][2]) / 2) * 512 < 3
            and abs(merc(la, lo)[1] - (x["box"][1] + x["box"][3]) / 2) * 512 < 3
            for x in m.sheets.values()
        ):
            m.sheet("s2", 9, *merc(la, lo), 12, 16)
    for k, p in sorted(
        places.items(), key=lambda e: not e[1].get("day")
    ):  # the named days first: a place beside them shows the same day
        x, y = merc(*p["at"])
        down = p.get("down", near.get(k, 1e9))
        for z, till in ((9, 1300), (11, 260)):
            if down <= till:
                m.sheet("s2", z, x, y, 12, 16)
        zooms = [z for z, till in ((13, 60), (14, 24), (15, 12)) if down <= till and not (p.get("usgs") and z > 14)]
        beside = next(
            (
                d
                for (la, lo, _), d in m.days.items()
                if math.hypot(la - p["at"][0], (lo - p["at"][1]) * math.cos(math.radians(la))) * 111 < 25
            ),
            None,
        )
        if zooms:
            m.fresh(*p["at"], zooms, p.get("day") or beside)
        for name, day in (p.get("days") or {}).items():
            m.fresh(*p["at"], zooms, day, name)  # before and after
        if p.get("usgs"):  # the United States: single buildings
            for z, till in ((15, 12), (16, 6), (17, 2.5)):
                if down > till:
                    continue
                try:
                    m.sheet("usgs", z, x, y, 12, 16)
                except RuntimeError as e:
                    print(
                        f"zoom {z}: the aeroplane pictures do not come today ({str(e)[-40:]}); 1.8 m a px has to do. Try again later"
                    )
    f = data + "/photos.json"
    photos = json.load(open(f))
    photos["plates"][f"map-{film}"] = dict(
        size=[6144, 3072],
        photo="maps/earth.webp",
        fg=None,
        screens={},
        points={},
        paper={},
        pieces={},
        room="home",
        map=dict(base=["maps/earth.webp", "maps/earth-air.webp"], sheets=list(m.sheets.values()), areas=edge),
    )
    json.dump(photos, open(f + ".part", "w"), indent=1)
    os.replace(f + ".part", f)
    used = {x["src"] for x in m.sheets.values()} | {"nasa"}
    years = sorted({x["date"][:4] for x in m.sheets.values() if x.get("date")})
    areas = [v["is"] if isinstance(v, dict) else v for v in spec.get("areas", {}).values()]
    said = (
        [CREDIT[k].replace("{years}", ", ".join(years)) for k in ("nasa", "s2", "day", "usgs") if k in used]
        + ([CREDIT["ne"]] if areas else [])
        + (
            [CREDIT["dm"]]
            if "india/states" in edge or any("," in a and a.lower().endswith("india") for a in areas)
            else []
        )
    )
    open(f"{data}/{film}/map-credits.txt", "w").write("\n".join(said) + "\n")
    size = sum(os.path.getsize(f"{data}/public/{x['file']}") for x in m.sheets.values())
    print(
        f"map-{film}: {len(m.sheets)} sheets, {size / 1e6:.0f} MB; credit lines for the posting text: {film}/map-credits.txt"
    )


if __name__ == "__main__":
    main()
