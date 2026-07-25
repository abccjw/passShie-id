#!/usr/bin/env python3
# Licensed under the Apache License, Version 2.0 (the "License");
# you may not use this file except in compliance with the License.
# You may obtain a copy of the License at
#
#     http://www.apache.org/licenses/LICENSE-2.0
#
# Unless required by applicable law or agreed to in writing, software
# distributed under the License is distributed on an "AS IS" BASIS,
# WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
# See the License for the specific language governing permissions and
# limitations under the License.

"""Generate native tabbar PNG icons from the TDesign icon font (scripts/t.ttf).

Pure-stdlib implementation (no Pillow required): parses the TrueType 'glyf'
outlines, rasterizes each glyph with an even-odd scanline fill, and writes
RGBA PNGs. Run from the project root.
"""
import struct
import zlib
from pathlib import Path

FONT_PATH = Path(__file__).with_name("t.ttf")
OUTPUT_DIR = Path(__file__).parent.parent / "src" / "static" / "tabbar"
SIZE = 80
FONT_PX = int(SIZE * 0.6)

ICONS = {
    "vault": 0xE71F,      # secured
    "totp": 0xE832,       # time
    "profile": 0xE8C7,    # user
}

COLORS = {
    "normal": (0x71, 0x71, 0x7A),
    "selected": (0x00, 0x52, 0xD9),
}


def read_table(data, tag):
    num = struct.unpack(">H", data[4:6])[0]
    off = 12
    for _ in range(num):
        t = data[off:off + 4]
        toff, tlen = struct.unpack(">II", data[off + 8:off + 16])
        if t == tag:
            return data[toff:toff + tlen]
        off += 16
    raise KeyError(tag)


def parse_cmap(data):
    _, num = struct.unpack(">HH", data[0:4])
    off = 4
    best = None
    for _ in range(num):
        plat, enc, suboff = struct.unpack(">HHI", data[off:off + 8])
        off += 8
        if plat == 3 and enc in (1, 10):
            best = (suboff, 4 if enc == 1 else 12)
        elif best is None and plat == 0:
            best = (suboff, 0)
    if best is None:
        raise ValueError("no usable cmap subtable")
    suboff, fmt = best
    sub = data[suboff:]
    if fmt == 4:
        return _parse_cmap4(sub)
    if fmt == 12:
        return _parse_cmap12(sub)
    if fmt == 0:
        return {i: c for i, c in enumerate(sub[6:6 + 256])}
    raise ValueError("unsupported cmap format")


def _parse_cmap4(sub):
    seg = struct.unpack(">H", sub[6:8])[0]
    end = struct.unpack(">%dH" % seg, sub[14:14 + 2 * seg])
    sstart = 14 + 2 * seg + 2
    start = struct.unpack(">%dH" % seg, sub[sstart:sstart + 2 * seg])
    d1 = sstart + 2 * seg
    delta = struct.unpack(">%dH" % seg, sub[d1:d1 + 2 * seg])
    d2 = d1 + 2 * seg
    rngoff = struct.unpack(">%dH" % seg, sub[d2:d2 + 2 * seg])
    glyphs = {}
    for i in range(seg):
        for c in range(start[i], end[i] + 1):
            if c == 0xFFFF:
                continue
            ro = rngoff[i]
            if ro == 0:
                g = (c + delta[i]) & 0xFFFF
            else:
                idx = (c - start[i]) + (ro // 2) - (seg - i)
                arr_off = d2 + 2 * (i + (ro // 2))
                g = struct.unpack(">H", sub[arr_off:arr_off + 2])[0]
                if g == 0:
                    g = (c + delta[i]) & 0xFFFF
            glyphs[c] = g
    return glyphs


def _parse_cmap12(sub):
    num = struct.unpack(">I", sub[12:16])[0]
    off = 16
    glyphs = {}
    for _ in range(num):
        sc, ec, sg = struct.unpack(">III", sub[off:off + 12])
        for c in range(sc, ec + 1):
            glyphs[c] = sg + (c - sc)
        off += 12
    return glyphs


def get_glyph_outline(data, loca, glyf, index, upm, transform=(1, 0, 0, 1, 0, 0)):
    a, b, c, d, e, f = transform
    start, end = loca[index], loca[index + 1]
    if start == end:
        return []
    g = glyf[start:end]
    ncont = struct.unpack(">h", g[0:2])[0]
    if ncont >= 0:
        contours = _simple_outline(g, ncont)
    else:
        contours = _composite_outline(data, loca, glyf, g, upm)
    # apply affine transform (font units -> already in font units here)
    out = []
    for contour in contours:
        nc = [(a * x + c * y + e, b * x + d * y + f) for (x, y) in contour]
        out.append(nc)
    return out


def _simple_outline(g, ncont):
    p = 10
    endp = struct.unpack(">%dh" % ncont, g[p:p + 2 * ncont])
    p += 2 * ncont
    ilen = struct.unpack(">H", g[p:p + 2])[0]
    p += 2 + ilen
    flags = []
    while len(flags) <= endp[-1]:
        fl = g[p]; p += 1
        flags.append(fl)
        if fl & 0x08:  # repeat
            cnt = g[p]; p += 1
            flags.extend([fl] * cnt)
    npts = len(flags)
    xs, p = _read_coords(g, p, npts, flags, 0x02, 0x10)
    ys, p = _read_coords(g, p, npts, flags, 0x04, 0x20)
    pts = [(xs[i], ys[i], flags[i] & 0x01) for i in range(npts)]
    contours = []
    s = 0
    for e in endp:
        seg = pts[s:e + 1]
        s = e + 1
        contours.append(_to_polyline(seg))
    return contours


def _read_coords(g, p, n, flags, short_bit, same_bit):
    out = []
    v = 0
    for i in range(n):
        fl = flags[i]
        if fl & short_bit:
            b = g[p]; p += 1
            v += b if (fl & same_bit) else -b
        else:
            if fl & same_bit:
                pass  # same as previous
            else:
                d = struct.unpack(">h", g[p:p + 2])[0]; p += 2
                v += d
        out.append(v)
    return out, p


def _to_polyline(seg):
    """Convert on/off-curve points to a polyline (quadratic flatten)."""
    n = len(seg)
    if n == 0:
        return []
    poly = [seg[0][:2]]
    for i in range(1, n):
        prev = seg[i - 1]
        cur = seg[i]
        if cur[2]:  # on-curve
            poly.append(cur[:2])
        else:  # off-curve (quadratic control)
            nxt = seg[(i + 1) % n]
            if nxt[2]:  # next is on-curve -> quad from prev.on to nxt.on via cur
                ctrl = cur[:2]
                end = nxt[:2]
            else:  # two off-curve in a row -> implied midpoint
                ctrl = cur[:2]
                mid = ((cur[0] + nxt[0]) / 2, (cur[1] + nxt[1]) / 2)
                end = mid
            poly.extend(_flatten_quad(prev[:2], ctrl, end))
    # close loop: if last on-curve and first on-curve, connect
    return poly


def _flatten_quad(p0, c, p1, steps=8):
    out = []
    for i in range(1, steps + 1):
        t = i / steps
        x = (1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * c[0] + t * t * p1[0]
        y = (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * c[1] + t * t * p1[1]
        out.append((x, y))
    return out


def _composite_outline(data, loca, glyf, g, upm):
    p = 10
    contours = []
    while True:
        flags = struct.unpack(">H", g[p:p + 2])[0]
        p += 2
        gi = struct.unpack(">H", g[p:p + 2])[0]
        p += 2
        if flags & 0x01:  # ARG_1_AND_2_ARE_WORDS
            arg1, arg2 = struct.unpack(">hh", g[p:p + 4]); p += 4
        else:
            arg1, arg2 = struct.unpack(">bb", g[p:p + 2]); p += 2
        a = b = c = d = 1.0
        e = f = 0.0
        if flags & 0x02:  # HAVE_SCALE
            s = struct.unpack(">h", g[p:p + 2])[0] / 16384.0; p += 2
            a = d = s
        elif flags & 0x08:  # X_AND_Y_SCALE
            a = struct.unpack(">h", g[p:p + 2])[0] / 16384.0; p += 2
            d = struct.unpack(">h", g[p:p + 2])[0] / 16384.0; p += 2
        elif flags & 0x40:  # TWO_BY_TWO
            a = struct.unpack(">h", g[p:p + 2])[0] / 16384.0; p += 2
            b = struct.unpack(">h", g[p:p + 2])[0] / 16384.0; p += 2
            c = struct.unpack(">h", g[p:p + 2])[0] / 16384.0; p += 2
            d = struct.unpack(">h", g[p:p + 2])[0] / 16384.0; p += 2
        # args as offsets (when not scaled/anchored)
        if flags & 0x04:  # ARGS_ARE_XY_VALUES
            e = arg1; f = arg2
        else:
            e = f = 0.0  # matching points — approximate by 0 (icons rarely use)
        comp = get_glyph_outline(data, loca, glyf, gi, upm, (a, b, c, d, e, f))
        contours.extend(comp)
        if flags & 0x20:  # MORE_COMPONENTS
            continue
        break
    return contours


def rasterize(contours, scale, color):
    """Even-odd fill into SIZE x SIZE RGBA buffer."""
    # find bbox to center
    xs = [pt[0] for c in contours for pt in c]
    ys = [pt[1] for c in contours for pt in c]
    if not xs:
        return None
    minx, maxx = min(xs), max(xs)
    miny, maxy = min(ys), max(ys)
    bw = maxx - minx or 1
    bh = maxy - miny or 1
    # scale to FONT_PX and center
    s = FONT_PX / max(bw, bh)
    ox = (SIZE - bw * s) / 2 - minx * s
    oy = (SIZE - bh * s) / 2 - miny * s

    edges = []
    for c in contours:
        n = len(c)
        for i in range(n):
            x0, y0 = c[i]
            x1, y1 = c[(i + 1) % n]
            X0, Y0 = x0 * s + ox, y0 * s + oy
            X1, Y1 = x1 * s + ox, y1 * s + oy
            if Y0 != Y1:
                edges.append((Y0, Y1, X0, X1))
    buf = bytearray(SIZE * SIZE * 4)
    r, gC, bC = color
    for py in range(SIZE):
        y = py + 0.5
        xints = []
        for (Y0, Y1, X0, X1) in edges:
            if (Y0 <= y < Y1) or (Y1 <= y < Y0):
                t = (y - Y0) / (Y1 - Y0)
                xints.append(X0 + t * (X1 - X0))
        xints.sort()
        for k in range(0, len(xints) - 1, 2):
            xa = int(max(0, min(SIZE - 1, xints[k])))
            xb = int(max(0, min(SIZE - 1, xints[k + 1])))
            for px in range(xa, xb + 1):
                idx = (py * SIZE + px) * 4
                buf[idx] = r
                buf[idx + 1] = gC
                buf[idx + 2] = bC
                buf[idx + 3] = 255
    return buf


def write_png(path, buf):
    def chunk(typ, data):
        c = typ + data
        return struct.pack(">I", len(data)) + c + struct.pack(">I", zlib.crc32(c) & 0xFFFFFFFF)
    sig = b"\x89PNG\r\n\x1a\n"
    ihdr = struct.pack(">IIBBBBB", SIZE, SIZE, 8, 6, 0, 0, 0)
    raw = bytearray()
    for y in range(SIZE):
        raw.append(0)
        raw.extend(buf[y * SIZE * 4:(y + 1) * SIZE * 4])
    idat = zlib.compress(bytes(raw), 9)
    with open(path, "wb") as f:
        f.write(sig + chunk(b"IHDR", ihdr) + chunk(b"IDAT", idat) + chunk(b"IEND", b""))


def main():
    data = FONT_PATH.read_bytes()
    head = read_table(data, b"head")
    upm = struct.unpack(">H", head[18:20])[0]
    indexToLoc = struct.unpack(">H", head[50:52])[0]
    maxp = read_table(data, b"maxp")
    numGlyphs = struct.unpack(">H", maxp[4:6])[0]
    loca_raw = read_table(data, b"loca")
    glyf = read_table(data, b"glyf")
    fmt = ">%dH" if indexToLoc == 0 else ">%dI"
    loca = list(struct.unpack(fmt % numGlyphs, loca_raw[:4 * (1 if indexToLoc else 2) * numGlyphs]))
    loca.append(len(glyf))
    cmap = parse_cmap(read_table(data, b"cmap"))

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    for name, codepoint in ICONS.items():
        gi = cmap.get(codepoint)
        if gi is None:
            print(f"WARN: codepoint {hex(codepoint)} not in cmap, skipping {name}")
            continue
        contours = get_glyph_outline(data, loca, glyf, gi, upm)
        for state, color in COLORS.items():
            buf = rasterize(contours, FONT_PX / upm, color)
            if buf is None:
                print(f"WARN: empty glyph {name}")
                continue
            out = OUTPUT_DIR / f"{name}-{state}.png"
            write_png(out, buf)
            print(f"Saved {out}")


if __name__ == "__main__":
    main()
