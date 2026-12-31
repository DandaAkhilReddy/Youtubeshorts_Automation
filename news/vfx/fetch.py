"""fetch.py: the things of others that the effects can use. Every one comes from its own place, once, and is checked against its
sum; none of them lies in this repository. Free.

  npm run news -- vfx fetch fonts     Anton (giant letters) and Archivo Black (small lines), 40 KB, into WORK/fonts.
                                      SIL Open Font License 1.1, by the Anton and the Archivo Black Project Authors, as packed by
                                      fontsource.org on registry.npmjs.org. "setup" calls this. Without them Anek Latin is used,
                                      which "npm install" brings
  npm run news -- vfx fetch modnet    cuts a person out of a picture: MODNet, github.com/ZHKKKe/MODNet, 25 MB, into WORK/models.
                                      Apache License 2.0. "setup face" brings it too
  npm run news -- vfx fetch rvm       cuts people out of a video with a memory from picture to picture, so that hair does not
                                      flicker: Robust Video Matting, github.com/PeterL1n/RobustVideoMatting, 15 MB, into
                                      WORK/models. ITS LICENCE IS GPL-3.0: you may use it, also to earn money; who passes the model
                                      or a program built on it on to others has to pass it on under the GPL-3.0. That is why it is
                                      only fetched when you ask for it, and why nothing here needs it

Fetch the fonts before you draw the first piece of a film: a piece keeps the letters it was drawn with.
"""

import hashlib
import io
import os
import sys
import tarfile
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), 'tools'))
import where  # noqa: E402

FONTS = os.path.join(where.WORK, 'fonts')
NPM = 'https://registry.npmjs.org/@fontsource'
# package: the sum of its archive (version 5.3.0), the file in it
FONT = {
    'anton': ('796d0b1b7a503636458c0869ef9993659411c86443a4e4e7555ead4b29293db4', 'anton-latin-400-normal.woff2'),
    'archivo-black': (
        'f035e17cec2b7c7145faed8d002eb7800b8b5b407605a45ad56fe1ca09c25372',
        'archivo-black-latin-400-normal.woff2',
    ),
}
RVM = (
    'https://github.com/PeterL1n/RobustVideoMatting/releases/download/v1.0.0/rvm_mobilenetv3_fp32.onnx',
    '88d4531297118f595bf2fd60f6f566aec2e559393802d1f436c380f0cbbd2828',
)


def models():
    return os.environ.get('PRESENTER_MODELS') or os.path.join(where.WORK, 'models')


def get(address, right):
    try:
        with urllib.request.urlopen(address, timeout=120) as r:
            data = r.read()
    except OSError as e:
        sys.exit(f'{address} could not be fetched: {e}')
    if hashlib.sha256(data).hexdigest() != right:
        sys.exit(f'{address} gives another file now than the one that was expected; nothing was kept')
    return data


def put(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path + '.part', 'wb') as f:
        f.write(data)
    os.replace(path + '.part', path)
    print('fetched', path)


def fonts():
    for name, (right, file) in FONT.items():
        path = os.path.join(FONTS, file)
        if os.path.exists(path):
            print('is here', path)
            continue
        with tarfile.open(fileobj=io.BytesIO(get(f'{NPM}/{name}/-/{name}-5.3.0.tgz', right))) as pack:
            put(os.path.join(FONTS, f'LICENSE-{name}.txt'), pack.extractfile('package/LICENSE').read())
            put(path, pack.extractfile('package/files/' + file).read())


def rvm():
    path = os.path.join(models(), 'rvm_mobilenetv3_fp32.onnx')
    if os.path.exists(path):
        return print('is here', path)
    print('Robust Video Matting: its licence is the GNU General Public License 3.0')
    put(path, get(*RVM))


def modnet():
    sys.path.insert(0, os.path.join(where.NEWS, 'presenter'))
    import common  # its address and its sum stand there

    address, right = common.FROM['modnet.onnx']
    path = os.path.join(models(), 'modnet.onnx')
    if os.path.exists(path):
        return print('is here', path)
    put(path, get(address, right))


if __name__ == '__main__':
    what = {'fonts': fonts, 'rvm': rvm, 'modnet': modnet}
    if len(sys.argv) != 2 or sys.argv[1] not in what:
        sys.exit(__doc__)
    what[sys.argv[1]]()
