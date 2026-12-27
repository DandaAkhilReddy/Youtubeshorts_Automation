"""Contact sheets of stills: python3 sheet.py <dir> [columns] [tile width]. A tile's caption reads frame, shot, mean brightness."""

import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageStat

src = Path(sys.argv[1])
cols = int(sys.argv[2]) if len(sys.argv) > 2 else 8
tw = int(sys.argv[3]) if len(sys.argv) > 3 else 250
for old in src.glob("sheet*.jpg"):
    old.unlink()
files = sorted(src.glob("f*.jpg"))
iw, ih = Image.open(files[0]).size if files else (9, 16)
per, th = cols * (3 if ih > iw else 6), round(tw * ih / iw)
for n in range(0, len(files), per):
    chunk = files[n : n + per]
    sheet = Image.new("RGB", (tw * min(cols, len(chunk)), (th + 20) * ((len(chunk) + cols - 1) // cols)), (0, 0, 0))
    for i, f in enumerate(chunk):
        im = Image.open(f).convert("RGB")
        frame, shot = f.stem[1:].split("-", 1)
        luma = ImageStat.Stat(im.convert("L")).mean[0]
        tile = Image.new("RGB", (tw, th + 20), (20, 20, 20))
        tile.paste(im.resize((tw, th), Image.LANCZOS), (0, 0))
        ImageDraw.Draw(tile).text((5, th + 4), f"f{frame}  {shot}  luma {luma:.0f}", fill=(255, 230, 0))
        sheet.paste(tile, ((i % cols) * tw, (i // cols) * (th + 20)))
    name = src / f"sheet-{n // per + 1}.jpg"
    sheet.save(name, quality=86)
    print(name)
