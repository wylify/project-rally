"""Generates the PWA icons as pixel art (32x32 design, upscaled with no
smoothing). No dependencies: writes PNGs with zlib directly.

Run: python3 scripts/make-icons.py
"""

import os
import struct
import zlib

W = H = 32
OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'icons')


def hexrgb(h):
    return ((h >> 16) & 255, (h >> 8) & 255, h & 255)


def design():
    px = [[(0, 0, 0)] * W for _ in range(H)]
    sky_top, sky_bot = hexrgb(0x2A4F8A), hexrgb(0xB4C6C8)
    for y in range(H):
        for x in range(W):
            if y < 15:
                t = y / 14
                px[y][x] = tuple(round(a + (b - a) * t) for a, b in zip(sky_top, sky_bot))
            else:
                px[y][x] = hexrgb(0x3C6A27) if (x + y) % 5 else hexrgb(0x2F5A20)
    # Distant hills
    for x in range(W):
        h = 13 + (2 if 6 < x < 14 else 0) + (1 if 20 < x < 27 else 0)
        for y in range(h, 15):
            px[y][x] = hexrgb(0x5A7A6A)
    # Road converging to the horizon
    for y in range(15, H):
        t = (y - 15) / (H - 15)
        half = 1 + t * 13
        for x in range(W):
            if abs(x + 0.5 - 16) <= half:
                px[y][x] = hexrgb(0x9A7F5C) if (y // 2) % 2 else hexrgb(0x8A6F4C)
    # Pine trees
    for cx, base, hgt in [(4, 22, 9), (27, 21, 8), (8, 18, 5), (24, 17, 4)]:
        for i in range(hgt):
            w = (i * 2) // 3
            y = base - hgt + i
            for x in range(cx - w, cx + w + 1):
                if 0 <= x < W and 0 <= y < H:
                    px[y][x] = hexrgb(0x22451F) if (x + i) % 3 else hexrgb(0x2F5A2A)
        for y in range(base, min(H, base + 2)):
            px[y][cx] = hexrgb(0x5A3E28)
    # Car (rear view)
    car = [
        '....bbbbbbbb....',
        '...bbbbbbbbbb...',
        '...wggggggggw...',
        '..wwggggggggww..',
        '.wwwwwwwwwwwwww.',
        '.rrwwwwwwwwwwrr.',
        '.wwwwwwwwwwwwww.',
        '.kkkkkkkkkkkkkk.',
        '.kk..........kk.',
    ]
    cols = {'b': 0x1F3C8A, 'w': 0xF2EFE6, 'g': 0x1A2430, 'r': 0xC8202A, 'k': 0x151515}
    ox, oy = 8, 21
    for j, row in enumerate(car):
        for i, c in enumerate(row):
            if c in cols:
                px[oy + j][ox + i] = hexrgb(cols[c])
    # Dust puffs
    for x, y in [(6, 28), (7, 27), (25, 28), (24, 29), (5, 29)]:
        px[y][x] = hexrgb(0xC8B090)
    return px


def write_png(path, size, px, pad=0):
    """Upscales the design to `size`, optionally inset by `pad` pixels (maskable)."""
    inner = size - 2 * pad
    bg = hexrgb(0x2A4F8A)
    rows = []
    for y in range(size):
        row = bytearray([0])
        for x in range(size):
            if pad <= x < size - pad and pad <= y < size - pad:
                r, g, b = px[(y - pad) * H // inner][(x - pad) * W // inner]
            else:
                r, g, b = bg
            row += bytes((r, g, b))
        rows.append(bytes(row))
    raw = zlib.compress(b''.join(rows), 9)

    def chunk(tag, data):
        c = tag + data
        return struct.pack('>I', len(data)) + c + struct.pack('>I', zlib.crc32(c) & 0xFFFFFFFF)

    png = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 2, 0, 0, 0))
    png += chunk(b'IDAT', raw) + chunk(b'IEND', b'')
    with open(path, 'wb') as f:
        f.write(png)


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    d = design()
    write_png(os.path.join(OUT, 'icon-192.png'), 192, d)
    write_png(os.path.join(OUT, 'icon-512.png'), 512, d)
    write_png(os.path.join(OUT, 'maskable-512.png'), 512, d, pad=56)
    write_png(os.path.join(OUT, 'apple-touch-icon.png'), 180, d)
    print('icons written to', os.path.abspath(OUT))
