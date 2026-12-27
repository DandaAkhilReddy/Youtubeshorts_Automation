"""The caption band of every still, one under the other: python3 caption-sheet.py <dir> film|presenter|wide"""

import sys
from pathlib import Path

from PIL import Image, ImageDraw

folder, where = Path(sys.argv[1]), sys.argv[2]
y0, y1 = {"presenter": (1424, 1600), "film": (1312, 1508), "wide": (920, 1060)}[where]
x0, x1 = (230, 1690) if where == "wide" else (0, 1000)
wide = x1 - x0
files = sorted(folder.glob("f*.jpg"))
cols, rows = 2, 10
for n in range(0, len(files), cols * rows):
    part = files[n : n + cols * rows]
    sheet = Image.new(
        "RGB", (cols * (wide + 10) - 10, ((len(part) + cols - 1) // cols) * (y1 - y0 + 6)), (255, 255, 255)
    )
    for i, f in enumerate(part):
        im = Image.open(f).crop((x0, y0, x1, y1))
        ImageDraw.Draw(im).text((6, 4), f.stem.split("-")[0], fill=(255, 255, 255))
        sheet.paste(im, ((i % cols) * (wide + 10), (i // cols) * (y1 - y0 + 6)))
    name = folder / f"sheet-{n // (cols * rows) + 1:02d}.jpg"
    sheet.save(name, quality=90)
    print(name)
for f in files:
    f.unlink()
