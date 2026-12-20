# Draws the window icon (icon.png): a navy tile with a compass in it.
import os
import struct
import zlib

N = 256


def px(x, y):
    r = 56
    cx, cy = min(max(x, r), N - 1 - r), min(max(y, r), N - 1 - r)
    if (x - cx) ** 2 + (y - cy) ** 2 > r * r:
        return (0, 0, 0, 0)
    dx, dy = x - 127.5, y - 127.5
    if 84 < (dx * dx + dy * dy) ** 0.5 < 97:
        return (255, 255, 255, 255)
    u, v = (dx - dy) / 2 ** 0.5, (dx + dy) / 2 ** 0.5
    if abs(u) / 66 + abs(v) / 22 < 1:
        return (64, 201, 196, 255) if u > 0 else (255, 255, 255, 255)
    return (20, 44, 92, 255)


def chunk(kind, body):
    return struct.pack('>I', len(body)) + kind + body + struct.pack('>I', zlib.crc32(kind + body))


raw = b''.join(b'\0' + b''.join(bytes(px(x, y)) for x in range(N)) for y in range(N))
with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'icon.png'), 'wb') as f:
    f.write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', N, N, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b''))
