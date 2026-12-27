#!/usr/bin/env python3
"""likeness.py <name>=<folder of mp4> [...]: is it still the same face? Free.

Every 10th picture is compared with your portraits by a network that recognises faces: 1 = the same picture, above 0.36 =
the same person. Good clips have 0.93 to 0.95; a trained part that lowers it changes the person.
Needs once: face_recognition_sface_2021dec.onnx (Apache-2.0) from github.com/opencv/opencv_zoo, models/face_recognition_sface,
laid at WORK/models/sface.onnx.
"""

import glob
import os
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import common as C  # noqa: E402

import cv2  # noqa: E402
import numpy as np  # noqa: E402

# eyes, nose and corners of the mouth, and where the network expects them in a picture of 112 x 112
FIVE = [(33, 133), (362, 263), (1, 1), (61, 61), (291, 291)]
WHERE = np.float32([[38.2946, 51.6963], [73.5318, 51.5014], [56.0252, 71.7366], [41.5493, 92.3655], [70.7299, 92.2041]])


def main(a):
    f = C.MODELS + '/sface.onnx'
    if not os.path.exists(f):
        C.stop(f + ' is not there: see the top of likeness.py')
    net, face = cv2.FaceRecognizerSF.create(f, ''), C.Face()

    def code(rgb):
        p = face.points(rgb)
        if p is None:
            return None
        five = np.float32([(p[i] + p[j]) / 2 for i, j in FIVE])
        M, _ = cv2.estimateAffinePartial2D(five, WHERE, method=cv2.LMEDS)
        v = net.feature(cv2.warpAffine(rgb[..., ::-1], M, (112, 112))).ravel()
        return v / np.linalg.norm(v)

    P = C.where.PRESENTER
    own = [
        code(cv2.imread(p)[..., ::-1]) for p in [P + '/portrait.png', *sorted(glob.glob(P + '/outfits/*/portrait.png'))]
    ]
    own = np.mean([v for v in own if v is not None], 0)
    own /= np.linalg.norm(own)
    for x in a:
        n, d = x.split('=', 1)
        S = {}
        for f in sorted(glob.glob(d + '/*.mp4')):
            vf = "select='not(mod(n,10))',scale=1080:800"
            b = [
                'ffmpeg',
                '-v',
                'error',
                '-i',
                f,
                '-vf',
                vf,
                '-fps_mode',
                'passthrough',
                '-f',
                'rawvideo',
                '-pix_fmt',
                'rgb24',
                '-',
            ]
            X = np.frombuffer(subprocess.check_output(b), np.uint8).reshape(-1, 800, 1080, 3)
            V = [v for v in map(code, X) if v is not None]
            S[os.path.basename(f)[:-4]] = float(np.mean([v @ own for v in V])) if V else 0.0
        if S:
            low = min(S, key=S.get)
            print(f'{n:22s} likeness {np.mean(list(S.values())):.3f}   lowest {S[low]:.3f} ({low})', flush=True)


if __name__ == '__main__':
    main(sys.argv[1:]) if len(sys.argv) > 1 and all('=' in x for x in sys.argv[1:]) else sys.exit(__doc__)
