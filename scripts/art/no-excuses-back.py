"""The stone behind the back cover of No Excuses. No Miracles., with the old
words and photograph covered by more of the same stone.

Run by hand (needs Pillow and numpy), on back-photo.webp from no-excuses.py:
python3 scripts/art/no-excuses-back.py <back-photo.webp> brand/books/no-excuses-no-miracles/back-stone.webp
Then: node scripts/art/no-excuses-back.js
"""
import sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
rng = np.random.default_rng(7)
src = Image.open(sys.argv[1]).convert('RGB'); a = np.asarray(src).astype(float); H, W = a.shape[:2]
# Places with nothing printed on them.
clean = [(455, 660, 760, 1190), (20, 5, 760, 105)]
P, O = 84, 28
gray = np.asarray(src.convert('L').filter(ImageFilter.GaussianBlur(5))).astype(float)
def patch():
    while True:
        x0, y0, x1, y1 = clean[0] if rng.random() < .7 else clean[1]
        x, y = rng.integers(x0, x1 - P), rng.integers(y0, y1 - P); g = gray[y:y + P, x:x + P]
        if g.std() < 5.5: return a[y:y + P, x:x + P]
def seam(e):
    """The cheapest path down an overlap, as a soft mask: 0 keeps the old side."""
    c = e.copy()
    for i in range(1, len(c)): c[i] += np.minimum(c[i - 1], np.minimum(np.r_[1e9, c[i - 1][:-1]], np.r_[c[i - 1][1:], 1e9]))
    m = np.zeros_like(e); j = int(c[-1].argmin())
    for i in range(len(c) - 1, -1, -1):
        if i < len(c) - 1: lo = max(0, j - 1); j = lo + int(c[i][lo:j + 2].argmin())
        m[i] = np.clip((np.arange(e.shape[1]) - j) / 3 + .5, 0, 1)
    return m
step = P - O; big = np.zeros((H + P, W + P, 3))
for y in range(0, H, step):
    for x in range(0, W, step):
        old = big[y:y + P, x:x + P]; best = None
        for _ in range(40):
            p = patch(); e = (((p - old) ** 2).sum(2)[:, :O].sum() if x else 0) + (((p - old) ** 2).sum(2)[:O].sum() if y else 0)
            if best is None or e < best[0]: best = (e, p)
        p = best[1]; m = np.ones((P, P)); d = ((p - old) ** 2).sum(2)
        if x: m[:, :O] = np.minimum(m[:, :O], seam(d[:, :O]))
        if y: m[:O] = np.minimum(m[:O], seam(d[:O].T).T)
        big[y:y + P, x:x + P] = old * (1 - m[..., None]) + p * m[..., None]
# Only the grain comes from the patches. The light falls evenly from the top.
big = big[:H, :W]; soft = np.stack([np.asarray(Image.fromarray(big[..., c].clip(0, 255).astype('uint8')).filter(ImageFilter.GaussianBlur(30))).astype(float) for c in range(3)], 2)
top, low = a[60:100, 20:760].mean((0, 1)), a[700:1150, 455:760].mean((0, 1)); t = np.clip((np.arange(H) - 60) / 620, 0, 1); t = (t * t * (3 - 2 * t))[:, None, None]
big = (big - soft) * (1.35 - .3 * t) + top * (1 - t) + low * t
mask = Image.new('L', (W, H), 0); d = ImageDraw.Draw(mask); d.rectangle((0, 70, 768, 650), fill=255); d.rectangle((0, 640, 450, H), fill=255)
m = np.asarray(mask.filter(ImageFilter.GaussianBlur(9))).astype(float)[..., None] / 255; m[108:1200, 0:430] = 1
Image.fromarray((a * (1 - m) + big * m).clip(0, 255).astype('uint8')).save(sys.argv[2], quality=92)
