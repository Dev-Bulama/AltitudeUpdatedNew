"""Flattens the supplied mock-ups of No Excuses. No Miracles. into web covers.

Run by hand (needs Pillow and numpy): python3 scripts/art/no-excuses.py
Replace this with a straight resize once the print-ready cover file arrives.
"""
import numpy as np
from PIL import Image, ImageFilter
SRC, OUT, SLUG = 'brand/books/no-excuses-no-miracles/', 'public/img/', 'no-excuses-no-miracles'
jackets = Image.open(SRC + 'jackets.jpg').convert('RGB')

def flatten(quad, w, h):
    """quad: top-left, top-right, bottom-right, bottom-left in the photo."""
    rows, rhs = [], []
    for (x, y), (u, v) in zip([(0, 0), (w, 0), (w, h), (0, h)], quad):
        rows += [[x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y]]; rhs += [u, v]
    flat = jackets.transform((w, h), Image.PERSPECTIVE, tuple(np.linalg.solve(np.array(rows, float), np.array(rhs, float))), Image.BICUBIC)
    return flat.filter(ImageFilter.UnsharpMask(1.6, 70, 2))

def save(im, name, w=None, q=86):
    if w: im = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
    im.save(OUT + name, 'WEBP', quality=q, method=6)

front = flatten([(796, 89), (1293, 119), (1293, 945), (796, 984)], 800, 1200)
for w in (800, 400, 200): save(front, f'covers/{SLUG}-{w}.webp', w)
save(flatten([(203, 94), (705, 128), (705, 931), (203, 974)], 800, 1200), f'../../{SRC}back-photo.webp', 800)  # the old back: no-excuses-back.py clears its words
save(flatten([(752, 97), (791, 88), (791, 984), (752, 975)], 130, 1200), f'covers/{SLUG}-spine.webp')
photo = flatten([(226, 187), (411, 196), (411, 539), (226, 539)], 400, 660).crop((0, 0, 400, 500))
save(photo, 'authors/duke-ofotare-400.webp')
stack = Image.open(SRC + 'stack.jpg').convert('RGB')
for w in (1200, 640): save(stack.crop((236, 0, 1336, 1024)), f'scenes/{SLUG}-stack-{w}.webp', w, 82)
