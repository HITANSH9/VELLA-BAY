"""Packs CC0 photo surfaces (ambientCG, Poly Haven) for the game.

    python3 tools/bake-surfaces.py <download folder> <output folder>

Each surface becomes `<name>.webp` (colour) and `<name>-d.webp` (red = height, green = roughness). The download
folder holds one folder per surface name, with `color`, `rough` and `height` pictures; `sources` below says which.
"""
import sys, os, glob
import numpy as np
from PIL import Image
sources = dict(
    asphalt='Road012B', brickRed='Bricks082B', brickTan='Bricks105', brickDark='Bricks073B', ashlar='Bricks066', whiteBrick='Bricks060',
    plaster='PaintedPlaster017', concrete='Concrete042A', slab='Concrete036', smooth='Concrete034', grass='Grass004', gravel='Gravel009',
    hillGrass='Ground037', rock='Rock030', sand='Ground093C', dry='Ground103', bark='Bark012',
)
SMALL = {'smooth', 'bark', 'gravel', 'whiteBrick'}
if __name__ == '__main__':
    src, out = sys.argv[1:3]
    os.makedirs(out, exist_ok=True)
    for name in sources:
        f = lambda k: glob.glob(f'{src}/{name}/{k}.*')[0]
        n = 512 if name in SMALL else 1024
        Image.open(f('color')).convert('RGB').resize((n, n), Image.LANCZOS).save(f'{out}/{name}.webp', quality=72, method=6)
        h = Image.open(f('height')); a = np.asarray(h, float)
        a = a[..., 0] if a.ndim > 2 else a
        lo, hi = np.percentile(a, [0.5, 99.5]); a = np.clip((a - lo) / max(hi - lo, 1e-6), 0, 1) * 255
        g = lambda i: np.asarray(i.resize((512, 512), Image.LANCZOS))
        r = np.asarray(Image.open(f('rough')).convert('L').resize((512, 512), Image.LANCZOS))
        a = g(Image.fromarray(a.astype('uint8')))
        Image.fromarray(np.dstack([a, r, a])).save(f'{out}/{name}-d.webp', quality=70, method=6)
        c = np.asarray(Image.open(f'{out}/{name}.webp'), float).reshape(-1, 3)
        print(name, sources[name], 'mean', c.mean(0).round(), 'sd', c.std(0).round(), os.path.getsize(f'{out}/{name}.webp') // 1024, os.path.getsize(f'{out}/{name}-d.webp') // 1024)

    # Sky: the upper half of a Poly Haven panorama, turned so its sun stands where the game's sun does.
    raw = open(f'{src}/sky.hdr', 'rb').read()
    at = raw.index(b'\n\n') + 2; end = raw.index(b'\n', at)
    H, W = (int(v) for v in raw[at:end].split()[1::2])
    d = np.frombuffer(raw, 'uint8', offset=end + 1); px = np.zeros((H, W, 4), 'uint8'); p = 0
    for y in range(H):
        p += 4
        for c in range(4):
            x = 0
            while x < W:
                n = int(d[p]); p += 1
                if n > 128: px[y, x:x + n - 128, c] = d[p]; x += n - 128; p += 1
                else: px[y, x:x + n, c] = d[p:p + n]; x += n; p += n
    sky = px[..., :3] * np.exp2(px[..., 3:].astype(float) - 136)
    sy, sx = np.unravel_index(sky.sum(2).argmax(), (H, W))
    print('sun height', 90 - sy / H * 180, 'median', np.median(sky[:H // 2].reshape(-1, 3), 0))
    # Column 0 looks along +z and columns turn towards +x.
    want = np.arctan2(-0.66, 0.45) / (2 * np.pi) % 1
    sky = np.roll(sky, int(want * W) - sx, 1)[:H // 2]
    k = 0.42 / np.median(sky[..., 2])
    enc = np.sqrt(np.clip(sky * k / 1.8, 0, 1))
    Image.fromarray((enc * 255).astype('uint8')).save(f'{out}/sky.webp', quality=80, method=6)
    print('sky', os.path.getsize(f'{out}/sky.webp') // 1024)

    # Leaves for the trees, cut out.
    leaf = Image.open(f'{src}/leaf/color.jpg').convert('RGB'); leaf.putalpha(Image.open(f'{src}/leaf/alpha.jpg').convert('L'))
    leaf.resize((512, 512), Image.LANCZOS).save(f'{out}/leaves.webp', quality=80, method=6)
