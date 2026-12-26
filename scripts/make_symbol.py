"""Crop the textless car+plug symbol from public/ewatt-logo.png.

No third-party dependencies: pure stdlib PNG reader/writer.
Creates public/ewatt-symbol.png (transparent, symbol only) and
regenerates textless favicon.png / favicon.ico / icon-192.png etc.?
Only ewatt-symbol.png and favicon.png / favicon.ico here.
"""
import struct
import zlib
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / 'public' / 'ewatt-logo.png'


def read_png(path):
    data = path.read_bytes()
    assert data[:8] == b'\x89PNG\r\n\x1a\n'
    w, h, bd, ct = struct.unpack('>IIBB', data[16:26])
    assert bd == 8 and ct == 6, (bd, ct)
    idat = b''
    pos = 8
    while pos < len(data):
        length = struct.unpack('>I', data[pos:pos + 4])[0]
        typ = data[pos + 4:pos + 8]
        if typ == b'IDAT':
            idat += data[pos + 8:pos + 8 + length]
        pos += 12 + length
    raw = zlib.decompress(idat)
    stride = w * 4
    rows = []
    prev = bytearray(stride)
    i = 0
    for _ in range(h):
        f = raw[i]
        i += 1
        line = bytearray(raw[i:i + stride])
        i += stride
        for x in range(stride):
            a = line[x - 4] if x >= 4 else 0
            b = prev[x]
            c = prev[x - 4] if x >= 4 else 0
            if f == 1:
                line[x] = (line[x] + a) & 255
            elif f == 2:
                line[x] = (line[x] + b) & 255
            elif f == 3:
                line[x] = (line[x] + (a + b) // 2) & 255
            elif f == 4:
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                line[x] = (line[x] + (a if pa <= pb and pa <= pc else (b if pb <= pc else c))) & 255
        rows.append(line)
        prev = line
    return w, h, rows


def write_png(path, w, h, rows):
    raw = b''.join(b'\x00' + bytes(row) for row in rows)

    def chunk(typ, payload):
        return (struct.pack('>I', len(payload)) + typ + payload
                + struct.pack('>I', zlib.crc32(typ + payload) & 0xffffffff))

    out = b'\x89PNG\r\n\x1a\n'
    out += chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0))
    out += chunk(b'IDAT', zlib.compress(raw, 9))
    out += chunk(b'IEND', b'')
    if hasattr(path, 'write_bytes'):
        path.write_bytes(out)
    else:
        path.write(out)


def scale_rgba(rows, sw, sh, dw, dh):
    """Simple bilinear resize of RGBA rows."""
    out = []
    for y in range(dh):
        sy = (y + 0.5) * sh / dh - 0.5
        y0 = max(0, min(sh - 1, int(sy)))
        y1 = max(0, min(sh - 1, y0 + 1))
        wy = max(0.0, min(1.0, sy - y0))
        line = bytearray(dw * 4)
        for x in range(dw):
            sx = (x + 0.5) * sw / dw - 0.5
            x0 = max(0, min(sw - 1, int(sx)))
            x1 = max(0, min(sw - 1, x0 + 1))
            wx = max(0.0, min(1.0, sx - x0))
            for c in range(4):
                v0 = rows[y0][x0 * 4 + c] * (1 - wx) + rows[y0][x1 * 4 + c] * wx
                v1 = rows[y1][x0 * 4 + c] * (1 - wx) + rows[y1][x1 * 4 + c] * wx
                line[x * 4 + c] = int(round(v0 * (1 - wy) + v1 * wy))
        out.append(line)
    return out


w, h, rows = read_png(SRC)
# Symbol-only crop (car + charging plug), alpha preserved, no embedded text.
x0, y0, x1, y1 = 210, 0, 545, 318
crop = [row[x0 * 4:(x1 + 1) * 4] for row in rows[y0:y1 + 1]]
cw, ch = x1 - x0 + 1, y1 - y0 + 1
write_png(ROOT / 'public' / 'ewatt-symbol.png', cw, ch, crop)

import io

def square_icon(size, ratio=0.82):
    """Textless car+plug symbol centered on an opaque white square (PWA / touch icons)."""
    target = int(round(size * ratio))
    scale = min(target / cw, target / ch)
    dw, dh = max(1, int(round(cw * scale))), max(1, int(round(ch * scale)))
    sym = scale_rgba(crop, cw, ch, dw, dh)
    ox, oy = (size - dw) // 2, (size - dh) // 2
    rows = []
    for y in range(size):
        line = bytearray([255, 255, 255, 255] * size)
        sy = y - oy
        if 0 <= sy < dh:
            for x in range(dw):
                sx = x + ox
                if 0 <= sx < size:
                    sr, sg, sb, sa = sym[sy][x * 4:x * 4 + 4]
                    if sa:
                        a = sa / 255
                        base = sx * 4
                        line[base] = int(round(sr * a + 255 * (1 - a)))
                        line[base + 1] = int(round(sg * a + 255 * (1 - a)))
                        line[base + 2] = int(round(sb * a + 255 * (1 - a)))
        rows.append(line)
    return rows


def png_bytes(size, rows):
    buf = io.BytesIO()
    write_png(buf, size, size, rows)
    return buf.getvalue()


# Favicon PNG (32x32) and multi-size ICO - textless car+plug symbol.
fav_rows = square_icon(32)
(ROOT / 'public' / 'favicon.png').write_bytes(png_bytes(32, fav_rows))
ico_sizes = (16, 32, 48, 64)
png_entries = [png_bytes(s, square_icon(s)) for s in ico_sizes]
header = struct.pack('<HHH', 0, 1, len(ico_sizes))
offset = 6 + 16 * len(ico_sizes)
dir_entries = b''
for s, payload in zip(ico_sizes, png_entries):
    dir_entries += struct.pack('<BBBBHHII', s % 256, s % 256, 0, 0, 1, 32, len(payload), offset)
    offset += len(payload)
(ROOT / 'public' / 'favicon.ico').write_bytes(header + dir_entries + b''.join(png_entries))

# PWA / Apple Touch / OG icons from the same textless symbol.
for name, px, ratio in (
    ('icon-192.png', 192, 0.82),
    ('icon-512.png', 512, 0.82),
    ('icon-maskable-512.png', 512, 0.72),
    ('apple-touch-icon.png', 180, 0.82),
):
    (ROOT / 'public' / name).write_bytes(png_bytes(px, square_icon(px, ratio)))

# SVG icon mirrors the same textless symbol.
import base64
svg_b64 = base64.b64encode((ROOT / 'public' / 'ewatt-symbol.png').read_bytes()).decode('ascii')
(ROOT / 'public' / 'ewatt-logo.svg').write_text(
    f'<svg xmlns="http://www.w3.org/2000/svg" width="{cw}" height="{ch}" '
    f'viewBox="0 0 {cw} {ch}"><image width="{cw}" height="{ch}" href="data:image/png;base64,{svg_b64}"/></svg>',
    encoding='utf-8',
)
print('ewatt-symbol.png', cw, ch)
print('favicon / PWA / touch icons updated (textless)')
