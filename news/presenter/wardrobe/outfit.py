#!/usr/bin/env python3
"""outfit.py <id> [...]: from a portrait in other clothes to everything the presenter needs in them. Free, all on this computer.

  python3 news/presenter/wardrobe/outfit.py navy-blazer
Reads   WORK/presenter/<you>/wardrobe/out/<id>.png (dress.py makes it) and wardrobe/outfits.json
Writes  WORK/presenter/<you>/outfits/<id>/ : portrait.png, portrait-mask.npz (the outline, key m), drive-<id>.png (the
        picture the model starts from), outfit.json (the words for the instruction). lines/ is made by make.py line
A photograph of yourself in other clothes is simpler: character.py clothes <id> <photo>.

WHY THE HEAD COMES FROM THE FIRST PORTRAIT. The model copies what it sees in the first picture. Two pictures of the same
person give two slightly different faces; in a series people see that. So head and wall are the same pixels in all clothes,
and only the clothes change. The wall beside the new clothes, which a picture model paints a little darker and redder, is
moved smoothly to the wall of the first portrait: no edge may stand in it, because the model makes edges move.
Then: proof.py, which shows without a graphics card whether the cut-out works in these clothes.
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import outline as O  # noqa: E402
import frame  # noqa: E402

import cv2  # noqa: E402
import numpy as np  # noqa: E402

C = O.C


def read(path):
    im = cv2.imread(path)
    if im is None:
        C.stop(f'{path} is not there, or no picture')
    return im[..., ::-1].astype(np.float32)


def write(path, a):
    cv2.imwrite(path, np.clip(a + 0.5, 0, 255).astype(np.uint8)[..., ::-1])


def points(a):
    P = C.Face().points(np.clip(a, 0, 255).astype(np.uint8))
    return P if P is not None else C.stop('no face was found in the portrait')


def finish(folder, name, a, mask):
    os.makedirs(folder, exist_ok=True)
    write(folder + '/portrait.png', a)
    np.savez_compressed(folder + '/portrait-mask.npz', m=np.round(np.clip(mask, 0, 1) * 65535).astype(np.uint16))
    cv2.imwrite(f'{folder}/{name}', frame.start_picture(a)[..., ::-1])


def whole(a, folder, name):
    """A portrait that stands for itself: outline of head and clothes, start picture."""
    hm = O.above(O.head_line(points(a), a.shape[1]), a.shape)
    m = O.head(a)
    al, a = O.body(a)
    finish(folder, name, a, m * hm + al * (1 - hm))


def on_the_first(a, folder, name):
    """A portrait whose head is the one of the first portrait (dress.py): head and wall are taken from there."""
    base = C.outfit_folder()
    first, m0 = read(base + '/portrait.png'), np.load(base + '/portrait-mask.npz')['m'].astype(np.float32) / 65535
    hm = O.above(O.head_line(points(first), a.shape[1]), a.shape)
    al, a = O.body(a)
    mask = m0 * hm + al * (1 - hm)
    finish(folder, name, a, mask)
    lay = lambda z: cv2.copyMakeBorder(z.astype(np.float32), 0, 0, 16, 48, cv2.BORDER_REPLICATE)[130:962]
    d, ref, m = read(f'{folder}/{name}'), read(base + '/drive.png'), lay(mask)
    free = (cv2.dilate(np.maximum(m, lay(m0)), O.round_(15)) < 0.02).astype(np.float32)  # wall in both pictures
    more = lambda z: np.pad(z, ((0, 200), (0, 0)), 'edge')
    diff, num, den = ref - d, 0, 1e-6
    # from near by where there is wall near by, from farther away beside the sleeves
    for s, w in ((14, 1), (40, 1e-2), (120, 1e-4)):
        num = num + w * np.stack([O.G(more(diff[..., c] * free), s) for c in range(3)], -1)[:832]
        den = den + w * O.G(more(free), s)[:832, :, None]
    k = lay(hm)[..., None]
    write(f'{folder}/{name}', (d + num / den * (1 - np.clip(m, 0, 1))[..., None]) * (1 - k) + ref * k)


def wardrobe():
    own = C.where.PRESENTER + '/wardrobe/outfits.json'
    f = own if os.path.exists(own) else os.path.dirname(os.path.abspath(__file__)) + '/outfits.example.json'
    return {o['id']: o for o in C.read_json(f)['outfits']}


def main(ids):
    W = wardrobe()
    for i in ids:
        if i not in W or not W[i].get('words'):
            C.stop(f'wardrobe/outfits.json has no outfit "{i}" with "words"; there are: {", ".join(W)}')
        a = read(f'{C.where.PRESENTER}/wardrobe/out/{i}.png')
        if a.shape != (1536, 1024, 3):
            C.stop(f'out/{i}.png must be 1024 x 1536')
        D = C.outfit_folder(i)
        on_the_first(a, D, f'drive-{i}.png')
        C.write_json(D + '/outfit.json', {'name': W[i].get('name', i), 'words': W[i]['words']})
        print(i, 'is ready:', D)


if __name__ == '__main__':
    main(sys.argv[1:]) if len(sys.argv) > 1 else sys.exit(__doc__)
