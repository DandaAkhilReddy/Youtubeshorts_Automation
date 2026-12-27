#!/usr/bin/env python3
"""dress.py: your portrait in other clothes, made by a picture model. The face stays yours, pixel for pixel.

  python3 dress.py order <id> [...] [--go]     asks the picture model for one picture each. SPENDS with --go, about 0.20
                                               dollars a picture; without it, it only says what it would order
  python3 dress.py head <id> [...]             lays the head of your first portrait over the new clothes, measures the seam
  python3 dress.py sheet <file.jpg> <id> [...] one picture to choose from
Then outfit.py <id>, proof.py. The clothes stand in WORK/presenter/<you>/wardrobe/outfits.json (outfits.example.json).
Free and simpler: put the clothes on, take a photograph in the same place, character.py clothes <id> <photo>.

THIS SENDS YOUR FACE to the picture model's provider. Only your own face, or with the written consent of the person.
We used OpenAI's gpt-image-2. Environment: OPENAI_API_KEY; IMAGE_MODEL (default gpt-image-2); IMAGE_API_URL (default
https://api.openai.com/v1/images/edits; an address of your own at Azure works too, the key is then sent as api-key).

WHY THE HEAD IS LAID BACK. Asked to change only the clothes, a picture model still paints the face again, a little
different every time. The mask that is sent along only helps it to keep the place. "head" finds the new picture's shift
and size by points of the face, puts it back exactly, and lays the old head over it.
"""

import base64
import json
import os
import sys
import time
import urllib.error
import urllib.request
import uuid

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import outfit as T  # noqa: E402

import cv2  # noqa: E402
import numpy as np  # noqa: E402

C, O = T.C, T.O
HOME = C.where.PRESENTER + '/wardrobe'
PRICE = 0.20
PROMPT = '''Change only the clothes of the person in this finished studio portrait. Everything else stays exactly as it is.

New clothes: now wearing {wear}. The clothes fit well and look like good, real cloth: soft natural folds at the shoulders and the chest, real seams and buttons, plain even colour. No stripes, no checks, no fine pattern, no logo, no letters, no pocket square, no badge, no jewellery.

Keep unchanged, in exactly the same place and size in the frame: the face, the expression (calm, mouth closed), the eyes looking into the lens, the skin, the eyebrows, any beard with the same lower edge, the hair with the same outline, the ears and the neck. Where the new clothes leave more of the neck free, continue the neck naturally with the same skin tone and the same soft shadow under the chin. Keep build and posture: square to the camera, both shoulders at the same height and the same width as now, arms hanging down at the sides, no hands in the picture.

Keep the same plain light-grey studio backdrop, the same soft even light from the front, the same white balance, the same sharpness and the same framing. A real photograph, not an illustration, not a 3D render, not airbrushed.'''


def head_mask():
    a = T.read(C.outfit_folder() + '/portrait.png')
    return O.above(O.head_line(T.points(a), a.shape[1]), a.shape), a


def png(a):
    return cv2.imencode('.png', a)[1].tobytes()


def ask(prompt, image, mask):
    """One call of the picture model -> the picture, or stops. It may have been billed: never sent again by itself."""
    key, url = os.environ.get('OPENAI_API_KEY'), os.environ.get('IMAGE_API_URL')
    if not key:
        C.stop('OPENAI_API_KEY is not set: the key of the picture model')
    url = url or 'https://api.openai.com/v1/images/edits'
    line = uuid.uuid4().hex
    fields = dict(
        model=os.environ.get('IMAGE_MODEL') or 'gpt-image-2', prompt=prompt, size='1024x1536', quality='high', n='1'
    )
    body = b''
    for k, v in fields.items():
        body += f'--{line}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode()
    for k, v in (('image', image), ('mask', mask)):
        head = f'--{line}\r\nContent-Disposition: form-data; name="{k}"; filename="{k}.png"\r\nContent-Type: image/png\r\n\r\n'
        body += head.encode() + v + b'\r\n'
    who = {'api-key': key} if 'azure' in url else {'Authorization': 'Bearer ' + key}
    form = {**who, 'Content-Type': f'multipart/form-data; boundary={line}'}
    try:
        with urllib.request.urlopen(
            urllib.request.Request(url, body + f'--{line}--\r\n'.encode(), form), timeout=600
        ) as r:
            return base64.b64decode(json.load(r)['data'][0]['b64_json'])
    except urllib.error.HTTPError as e:
        C.stop(f'the picture model said {e.code}: {e.read().decode(errors="replace")[:400]}')


def order(ids, go):
    W = T.wardrobe()
    for i in ids:
        if i not in W:
            C.stop(f'there is no outfit "{i}" in outfits.json; there are: {", ".join(W)}')
    todo = [i for i in ids if not os.path.exists(f'{HOME}/raw/{i}.png')]
    for i in ids:
        print(i + ':', W[i]['wear'] if i in todo else 'has a picture already (raw/)')
    print(f'{len(todo)} pictures, about {len(todo) * PRICE:.2f} dollars')
    if not go or not todo:
        return print('nothing was sent; --go orders them') if todo else None
    hm, a = head_mask()
    # the model may paint where the mask is transparent: under the head
    mask = np.dstack([np.zeros((*hm.shape, 3), np.uint8), (hm * 255).astype(np.uint8)])
    os.makedirs(HOME + '/raw', exist_ok=True)
    for i in todo:
        t = time.time()
        b = ask(PROMPT.format(wear=W[i]['wear']), png(np.uint8(a[..., ::-1])), png(mask))
        with open(f'{HOME}/raw/{i}.png', 'wb') as f:
            f.write(b)
        print(i, f'came in {time.time() - t:.0f} s', flush=True)


def lay(i, hm, a):
    """The new picture is moved to where the old one stood, then the old head is laid over it."""
    h, w = hm.shape
    n = cv2.resize(T.read(f'{HOME}/raw/{i}.png'), (w, h), interpolation=cv2.INTER_LANCZOS4).clip(0, 255)
    old, new = (cv2.cvtColor(np.uint8(z), cv2.COLOR_RGB2GRAY) for z in (a, n))
    m = np.load(C.outfit_folder() + '/portrait-mask.npz')['m'].astype(np.float32) / 65535
    where = (hm * (m > 0.5) * 255).astype(np.uint8)
    sift = cv2.SIFT_create(4000)
    (k0, d0), (k1, d1) = sift.detectAndCompute(old, where), sift.detectAndCompute(new, None)
    g = [x for x, y in cv2.BFMatcher().knnMatch(d0, d1, k=2) if x.distance < 0.7 * y.distance]
    M = inside = None
    if len(g) >= 40:
        at, to = np.float32([k0[x.queryIdx].pt for x in g]), np.float32([k1[x.trainIdx].pt for x in g])
        M, inside = cv2.estimateAffinePartial2D(at, to, ransacReprojThreshold=2.5)
    if M is None or inside.sum() < 40:
        return print(i, f'the face was not found in the new picture: look at {HOME}/raw/{i}.png')
    # then exactly, at half size
    M, half = M.astype(np.float32), lambda z: cv2.resize(z, None, fx=0.5, fy=0.5, interpolation=cv2.INTER_AREA)
    M[:, 2] /= 2
    match, end = 0.0, (cv2.TERM_CRITERIA_COUNT | cv2.TERM_CRITERIA_EPS, 60, 1e-6)
    try:
        match, M = cv2.findTransformECC(half(old), half(new), M, cv2.MOTION_AFFINE, end, half(where), 5)
    except cv2.error:
        pass  # the points alone are good to about half a px
    M[:, 2] *= 2
    n = cv2.warpAffine(n, M, (w, h), flags=cv2.INTER_CUBIC | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE)
    os.makedirs(HOME + '/out', exist_ok=True)
    T.write(f'{HOME}/out/{i}.png', n * (1 - hm[..., None]) + a * hm[..., None])
    moved, size = M @ np.array([512, 640, 1]) - [512, 640], np.hypot(M[0, 0], M[1, 0])
    # the neck just under the chin: old against new. More than about 8 is seen as an edge
    P = T.points(a)
    x, y = int(P[152][0]), int(P[152][1] + 0.35 * np.linalg.norm(P[468] - P[473]))
    tone = np.median((a - n)[y : y + 40, x - 60 : x + 60].reshape(-1, 3), 0).round(1)
    print(
        f'{i:16s} match {match:.4f}, moved {moved[0]:+.1f} {moved[1]:+.1f} px, size {size:.4f}, tone of the neck {tone}'
    )


def sheet(dst, ids):
    from PIL import Image, ImageDraw, ImageFont

    W, big = T.wardrobe(), ImageFont.load_default(40)
    L = [('now', C.outfit_folder() + '/portrait.png')] + [(W[i]['name'], f'{HOME}/out/{i}.png') for i in ids]
    im = Image.new('RGB', (1560, -(-len(L) // 2) * 890 + 20), (24, 24, 28))
    d = ImageDraw.Draw(im)
    for j, (name, p) in enumerate(L):
        x, y = 20 + j % 2 * 770, 20 + j // 2 * 890
        q = Image.open(p).convert('RGB').resize((750, 1125), Image.LANCZOS).crop((0, 80, 750, 880))
        im.paste(q, (x, y))
        d.text((x + 375, y + 835), f'{j}  {name}' if j else name, font=big, fill='white', anchor='mm')
    im.save(dst, quality=92)
    print(dst, im.size)


if __name__ == '__main__':
    a = [x for x in sys.argv[1:] if x != '--go']
    if a[:1] == ['order'] and len(a) > 1:
        order(a[1:], '--go' in sys.argv)
    elif a[:1] == ['head'] and len(a) > 1:
        mask, first = head_mask()
        for one in a[1:]:
            lay(one, mask, first)
    elif a[:1] == ['sheet'] and len(a) > 2:
        sheet(a[1], a[2:])
    else:
        sys.exit(__doc__)
