#!/usr/bin/env python3
"""character.py: from a photograph of yourself to your presenter. Free, all on this computer, nothing is sent anywhere.

  python3 character.py new <photo> --consent "<whose face, and that they agreed>" --who "<how you look>" --wear "<clothes>"
                           [--pronouns "She her"]
        python3 character.py new news/work/me.jpg --consent "my own face" --who "A woman with short dark hair" --wear
        "wearing a grey suit and a white shirt" --pronouns "She her"
  python3 character.py clothes <id> <photo> --wear "wearing ..."      the same person in other clothes, another photograph
Keep the photograph in news/work, which git never sees: from the folder of the repository "git add ." would publish it.
Writes  WORK/presenter/<config "presenter">/ : portrait.png (1024 x 1536), portrait-mask.npz (outline), drive.png (the
        picture the model starts from), character.json (settings; every other one is in character.example.json);
        clothes go to outfits/<id>/. Then: wardrobe/proof.py, and LOOK.

THE PHOTOGRAPH, in this order of importance (the model copies everything it sees in it, into every clip):
  * calm face, mouth closed, eyes open into the lens. An open mouth or a smile stays for the whole film
  * straight from the front, head upright, both shoulders at the same height, hands not in the picture
  * a plain light grey wall, 1 m or more behind you, evenly lit; it must differ from hair and clothes
  * soft light from the front. No hard shadow on wall or face
  * from over the head down to the waist, both arms in the picture: the sleeves must reach the left and right edge there
  * 2000 px high or more, sharp, without a filter. Plain cloth: fine stripes and checks flicker
  * no glasses with reflections; hair that falls on the shoulders works less well (the outline between hair and cloth)
The tool sizes and cuts the photograph so that the eyes stand where they stood in all our measurements, and says
what is wrong with it. A good portrait matters more than every setting.
"""

import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, HERE + '/wardrobe']
import common as C  # noqa: E402

import cv2  # noqa: E402
import numpy as np  # noqa: E402

W, H = 1024, 1536
EYES, APART = np.float32([516, 450]), 128.0  # where the middle of the eyes stands, and how far they are apart


def framed(photo):
    """-> the portrait, and what is not right about the photograph"""
    im = cv2.imread(photo)
    if im is None:
        C.stop(f'{photo} is not a picture that can be read')
    P = C.Face().points(im[..., ::-1])
    if P is None:
        C.stop('no face was found in the photograph')
    a, b, wrong = P[468], P[473], []
    d = b - a
    lean, size = np.degrees(np.arctan2(d[1], d[0])), float(APART / np.linalg.norm(d))
    # sized and moved, never turned: a head that leans a little is natural, shoulders and a wall that lean are not
    M = np.float32([[size, 0, 0], [0, size, 0]])
    M[:, 2] = EYES - size * (a + b) / 2
    # a big photograph is made small first: only moving it with its size would leave out px and make it gritty
    small = cv2.resize(im, None, fx=size, fy=size, interpolation=cv2.INTER_AREA) if size < 1 else im
    N = np.float32([[1, 0, M[0, 2]], [0, 1, M[1, 2]]]) if size < 1 else M
    out = cv2.warpAffine(small, N, (W, H), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
    there = cv2.warpAffine(np.ones(im.shape[:2], np.uint8), M, (W, H), flags=cv2.INTER_NEAREST) > 0
    r = 8  # px at the border that do not matter
    sides = {'above': there[r], 'below': there[-r], 'left': there[:, r], 'right': there[:, -r]}
    gone = [k for k, v in sides.items() if not v[r:-r].all()]
    if gone:
        wrong.append(f'the photograph ends too early {" and ".join(gone)}: go farther away from the camera')
    if abs(lean) > 8:
        wrong.append(f'the head leans by {abs(lean):.0f} degrees')
    side = (P[1][0] - P[234][0]) / (P[454][0] - P[234][0])
    if not 0.4 < side < 0.6:
        wrong.append('the face is turned to one side')
    if np.linalg.norm(P[13] - P[14]) / np.linalg.norm(d) > 0.05:
        wrong.append('the mouth is open: the clips would begin with it')
    if size > 1.35:
        wrong.append(f'the face is small: it had to be made {size:.1f} times bigger and will be soft')
    corners = [out[40:400, 20:180].reshape(-1, 3), out[40:400, -180:-20].reshape(-1, 3)]
    mid, spread = [np.median(c, 0) for c in corners], [float(c.std(0).max()) for c in corners]
    if min(m.mean() for m in mid) < 130 or max(np.ptp(m) for m in mid) > 40:
        wrong.append('the wall is not light grey: hair and clothes may be cut out badly')
    if max(spread) > 14 or np.abs(mid[0] - mid[1]).max() > 35:
        wrong.append('the wall is not even: something stands there, or the light falls from one side')
    return out[..., ::-1].astype(np.float32), wrong


def portrait(photo, folder, name):
    import outfit

    a, wrong = framed(photo)
    outfit.whole(a, folder, name)
    m = np.load(folder + '/portrait-mask.npz')['m'][H // 2 :] > 32000
    reaches = lambda column: cv2.erode(m[:, column].astype(np.uint8), np.ones((40, 1), np.uint8)).any()
    if not reaches(2) or not reaches(-3):
        wrong.append('the sleeves do not reach both edges of the picture at the bottom: the cut-out needs that')
    for w in wrong:
        print('LOOK:', w)
    print(f'{folder}/portrait.png and {name}: look at them')
    print(
        'then: python3 news/presenter/wardrobe/proof.py'
        + (f' {os.path.basename(folder)}' if 'outfits' in folder else '')
    )
    return int(bool(wrong))


def main(a):
    opt = {}
    for o in ('--consent', '--who', '--wear', '--pronouns'):
        if o in a[:-1]:
            i = a.index(o)
            opt[o[2:]] = a[i + 1].strip()
            del a[i : i + 2]
    P = C.where.PRESENTER
    if a[:1] == ['new'] and len(a) == 2:
        if os.path.exists(P + '/character.json'):
            C.stop(f'{P} has a character already; another one: another name for "presenter" in news/config.json')
        for k in ('consent', 'who', 'wear'):
            if not opt.get(k):
                C.stop(
                    f'--{k} is missing. Only your own face, or one whose owner has agreed in writing'
                    if k == 'consent'
                    else f'--{k} is missing'
                )
        code = portrait(a[1], P, 'drive.png')
        own = {'name': os.path.basename(P), 'consent': opt['consent'], 'who': opt['who'], 'wear': opt['wear']}
        if opt.get('pronouns'):
            own['pronouns'] = opt['pronouns'].split()[:2]
        C.write_json(P + '/character.json', own)
        return code
    if a[:1] == ['clothes'] and len(a) == 3 and opt.get('wear'):
        if not os.path.exists(P + '/character.json'):
            C.stop('character.py new comes first')
        if not (a[1].replace('-', '').isalnum() and a[1] == a[1].lower()):
            C.stop('the id may have small letters, digits and hyphens: navy-blazer')
        code = portrait(a[2], C.outfit_folder(a[1]), f'drive-{a[1]}.png')
        C.write_json(C.outfit_folder(a[1]) + '/outfit.json', {'name': a[1], 'words': opt['wear']})
        return code
    sys.exit(__doc__)


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
