"""nets.py <folder with syncnet_v2.model and sfd_face.pth> <out folder>: two networks as plain ONNX files, without torch.

Called by setup.sh. It makes lips.onnx and sound.onnx (the two sides of SyncNet) and face.onnx (the S3FD face detector).
WHY. Their files are in torch's old format: several pickles, then the raw numbers. A pickle can hold program code, and torch
is 2 GB. So a strict reader lets only tables of numbers through and refuses everything else, and the networks are built
again layer by layer; the batch norms are folded into the convolutions.
The layers follow github.com/joonson/syncnet_python (MIT). Needs numpy and the package onnx (in $ONNXPKG).
"""

import collections
import os
import pickle
import struct
import sys

import numpy as np

KIND = {
    'FloatStorage': np.float32,
    'LongStorage': np.int64,
    'DoubleStorage': np.float64,
    'IntStorage': np.int32,
    'HalfStorage': np.float16,
}


class Kind:
    def __init__(s, n):
        s.n = n


class Strict(pickle.Unpickler):
    def __init__(s, f):
        super().__init__(f)
        s.need = {}

    def find_class(s, m, n):
        if (m, n) == ('collections', 'OrderedDict'):
            return collections.OrderedDict
        if m == 'torch._utils' and n in ('_rebuild_tensor', '_rebuild_tensor_v2'):
            return lambda store, off, size, stride, *a: ('T', store, off, size, stride)
        if m == 'torch' and n in KIND:
            return Kind(n)
        raise pickle.UnpicklingError(f'not a table of numbers: {m}.{n}')

    def persistent_load(s, i):
        k, kind, key, place, n, *view = i
        assert k == 'storage' and isinstance(kind, Kind) and not any(view)
        s.need[key] = (KIND[kind.n], n)
        return key


def read(p):
    with open(p, 'rb') as f:
        assert Strict(f).load() == 0x1950A86A20F9469CFC6C and Strict(f).load() == 1001
        Strict(f).load()
        u = Strict(f)
        d = u.load()
        keys = Strict(f).load()
        raw = {}
        for k in keys:
            n = struct.unpack('<q', f.read(8))[0]
            t, m = u.need[k]
            assert n == m
            raw[k] = np.frombuffer(f.read(n * np.dtype(t).itemsize), t)
        assert not f.read(1)
    out = {}
    for n, (_, k, off, size, stride) in d.items():
        a = raw[k][off:]
        c = np.cumprod((1,) + tuple(size)[:0:-1])[::-1] if size else ()
        assert tuple(stride) == tuple(int(x) for x in c), n
        out[n] = a[: int(np.prod(size)) if size else 1].reshape(size).copy()
    return out


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    sys.path.insert(0, os.environ.get('ONNXPKG', ''))
    import onnx
    from onnx import TensorProto as T
    from onnx import helper as h
    from onnx import numpy_helper as nh

    class Net:
        def __init__(s, w):
            s.w, s.nodes, s.init, s.i = w, [], [], 0

        def const(s, a, n=None):
            s.i += 1
            n = n or f'c{s.i}'
            s.init.append(nh.from_array(np.asarray(a), n))
            return n

        def op(s, k, x, **a):
            s.i += 1
            o = f't{s.i}'
            s.nodes.append(h.make_node(k, x if isinstance(x, list) else [x], [o], **a))
            return o

        def conv(s, x, W, b, stride, pad, dil=(1, 1)):
            return s.op(
                'Conv',
                [x, s.const(W.astype(np.float32)), s.const(b.astype(np.float32))],
                kernel_shape=W.shape[2:],
                strides=stride,
                pads=[*pad, *pad],
                dilations=dil,
            )

        def cbr(s, x, c, stride=(1, 1), pad=(0, 0)):
            """convolution, its batch norm folded in, ReLU"""
            n, m = c
            w = s.w
            W = w[n + '.weight']
            W = W.reshape(W.shape[0], -1, *W.shape[-2:])
            g = w[m + '.weight'] / np.sqrt(w[m + '.running_var'] + 1e-5)
            return s.op(
                'Relu',
                s.conv(
                    x,
                    W * g[:, None, None, None],
                    (w[n + '.bias'] - w[m + '.running_mean']) * g + w[m + '.bias'],
                    stride,
                    pad,
                ),
            )

        def pool(s, x, k, st, p=(0, 0), ceil=0):
            return s.op('MaxPool', x, kernel_shape=k, strides=st, pads=[*p, *p], ceil_mode=ceil)

        def fc(s, x, n):
            w = s.w
            x = s.op('Flatten', x, axis=1)
            g = w[n + '.1.weight'] / np.sqrt(w[n + '.1.running_var'] + 1e-5)
            x = s.op(
                'Relu',
                s.op(
                    'Gemm',
                    [
                        x,
                        s.const(w[n + '.0.weight'] * g[:, None]),
                        s.const((w[n + '.0.bias'] - w[n + '.1.running_mean']) * g + w[n + '.1.bias']),
                    ],
                    transB=1,
                ),
            )
            return s.op('Gemm', [x, s.const(w[n + '.3.weight']), s.const(w[n + '.3.bias'])], transB=1)

        def save(s, p, shape, outs):
            g = h.make_graph(
                s.nodes,
                'net',
                [h.make_tensor_value_info('x', T.FLOAT, shape)],
                [h.make_tensor_value_info(o, T.FLOAT, [None] * (2 if len(outs) == 1 else 4)) for o in outs],
                s.init,
            )
            m = h.make_model(g, opset_imports=[h.make_opsetid('', 13)], ir_version=8)
            onnx.checker.check_model(m)
            onnx.save(m, p + '.tmp')
            os.replace(p + '.tmp', p)
            print(os.path.basename(p), round(os.path.getsize(p) / 1e6), 'MB')

    A, O = sys.argv[1:3]
    w = read(A + '/syncnet_v2.model')
    c = lambda k, i: (f'{k}.{i}', f'{k}.{i + 1}')
    n = Net(w)
    k = 'netcnnlip'
    x = n.cbr('x', c(k, 0), (2, 2))
    x = n.pool(x, (3, 3), (2, 2))
    x = n.cbr(x, c(k, 4), (2, 2), (1, 1))
    # five pictures of three colours are 15 channels: the first layer is the only one that looks along the time
    x = n.pool(x, (3, 3), (2, 2), (1, 1))
    for i in (8, 11, 14):
        x = n.cbr(x, c(k, i), (1, 1), (1, 1))
    x = n.pool(x, (3, 3), (2, 2))
    x = n.cbr(x, c(k, 18))
    n.save(O + '/lips.onnx', ['n', 15, 224, 224], [n.fc(x, 'netfclip')])
    n = Net(w)
    k = 'netcnnaud'
    x = n.cbr('x', c(k, 0), pad=(1, 1))
    x = n.cbr(x, c(k, 4), pad=(1, 1))
    x = n.pool(x, (3, 3), (1, 2))
    for i in (8, 11, 14):
        x = n.cbr(x, c(k, i), pad=(1, 1))
    x = n.pool(x, (3, 3), (2, 2))
    x = n.cbr(x, c(k, 18))
    n.save(O + '/sound.onnx', ['n', 1, 13, 20], [n.fc(x, 'netfcaud')])
    w = read(A + '/sfd_face.pth')
    n = Net(w)
    v = lambda x, m, st=(1, 1), p=(1, 1), d=(1, 1): n.conv(x, w[m + '.weight'], w[m + '.bias'], st, p, d)
    x, i, S = 'x', 0, []
    for q in (1, 1, 'M', 1, 1, 'M', 1, 1, 1, 'C', 1, 1, 1, 'M', 1, 1, 1, 'M'):
        if q == 1:
            x = n.op('Relu', v(x, f'vgg.{i}'))
            i += 2
        else:
            x = n.pool(x, (2, 2), (2, 2), ceil=int(q == 'C'))
            i += 1
        if i in (16, 23, 30):
            m = {16: 'L2Norm3_3', 23: 'L2Norm4_3', 30: 'L2Norm5_3'}[i]
            S.append(
                n.op(
                    'Mul',
                    [
                        n.op(
                            'Div',
                            [x, n.op('Add', [n.op('ReduceL2', x, axes=[1], keepdims=1), n.const(np.float32(1e-10))])],
                        ),
                        n.const(w[m + '.weight'][None, :, None, None]),
                    ],
                )
            )
    x = n.op('Relu', v(x, 'vgg.31', p=(6, 6), d=(6, 6)))
    x = n.op('Relu', v(x, 'vgg.33', p=(0, 0)))
    S.append(x)
    for q, (st, p) in enumerate(((1, 0), (2, 1), (1, 0), (2, 1))):
        x = n.op('Relu', v(x, f'extras.{q}', (st, st), (p, p)))
        if q % 2:
            S.append(x)
    n.save(O + '/face.onnx', [1, 3, 'h', 'w'], [v(s, f'{t}.{i}') for i, s in enumerate(S) for t in ('conf', 'loc')])
