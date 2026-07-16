#!/usr/bin/env python3
/*
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

# -*- coding: utf-8 -*-
"""
生成「密码管家」App 的图标与启动图（纯标准库，无第三方依赖）。
- Android 图标：mdpi/hdpi/xhdpi/xxhdpi/xxxhdpi
- iOS 图标：完整尺寸集（App Store 1024 + 各设备）
- 启动图：Android / iOS 各一张（竖屏，品牌渐变 + 居中锁形）

用法：python scripts/gen_assets.py
输出目录：unpackage/res/icons/{android,ios}/ 与 unpackage/res/splash/{android,ios}/
"""
import os
import math
import zlib
import struct

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# 品牌渐变（顶 -> 底）
TOP = (30, 58, 138)    # #1E3A8A 深蓝
BOT = (37, 99, 235)    # #2563EB 亮蓝
WHITE = (255, 255, 255)


def write_png(path, w, h, rows):
    raw = b"".join(b"\x00" + row for row in rows)
    comp = zlib.compress(raw, 9)

    def chunk(typ, data):
        return (struct.pack(">I", len(data)) + typ + data +
                struct.pack(">I", zlib.crc32(typ + data) & 0xFFFFFFFF))

    sig = b"\x89PNG\r\n\x1a\n"
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)  # 8bit RGBA
    png = sig + chunk(b"IHDR", ihdr) + chunk(b"IDAT", comp) + chunk(b"IEND", b"")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(png)
    print("written:", os.path.relpath(path, ROOT), f"({w}x{h})")


def rr_contains(x, y, x0, y0, x1, y1, rad):
    if x < x0 or x > x1 or y < y0 or y > y1:
        return False
    if x < x0 + rad and y < y0 + rad:
        return (x - (x0 + rad)) ** 2 + (y - (y0 + rad)) ** 2 <= rad ** 2
    if x > x1 - rad and y < y0 + rad:
        return (x - (x1 - rad)) ** 2 + (y - (y0 + rad)) ** 2 <= rad ** 2
    if x < x0 + rad and y > y1 - rad:
        return (x - (x0 + rad)) ** 2 + (y - (y1 - rad)) ** 2 <= rad ** 2
    if x > x1 - rad and y > y1 - rad:
        return (x - (x1 - rad)) ** 2 + (y - (y1 - rad)) ** 2 <= rad ** 2
    return True


def lock_geom(S):
    """基于边长 S 计算锁形几何参数。"""
    bw = 0.52 * S
    bh = 0.44 * S
    bx0 = (S - bw) / 2
    bx1 = bx0 + bw
    by1 = 0.80 * S
    by0 = by1 - bh
    rad = 0.10 * S
    Ro = 0.23 * S
    Ri = 0.60 * Ro
    kh_cx = S * 0.5
    kh_cy = by0 + 0.40 * bh
    kh_r = 0.05 * S
    slot_w = 0.035 * S
    slot_top = kh_cy
    slot_bot = by1 - 0.10 * S
    return dict(bx0=bx0, bx1=bx1, by0=by0, by1=by1, rad=rad, Ro=Ro, Ri=Ri,
                kh_cx=kh_cx, kh_cy=kh_cy, kh_r=kh_r, slot_w=slot_w,
                slot_top=slot_top, slot_bot=slot_bot, cx=S * 0.5)


def lock_override(x, y, g):
    """返回 True 表示该像素属于锁形（白）。"""
    d = math.hypot(x - g["cx"], y - g["by0"])
    if g["Ri"] < d < g["Ro"]:
        return True  # 锁梁（拱 + 基座）
    if rr_contains(x, y, g["bx0"], g["by0"], g["bx1"], g["by1"], g["rad"]):
        return True  # 锁体
    return False


def keyhole_cut(x, y, g):
    if math.hypot(x - g["kh_cx"], y - g["kh_cy"]) < g["kh_r"]:
        return True
    if g["slot_top"] <= y <= g["slot_bot"] and abs(x - g["kh_cx"]) < g["slot_w"] / 2:
        return True
    return False


def make_icon(size):
    g = lock_geom(size)
    rows = []
    for y in range(size):
        t = y / (size - 1)
        br = TOP[0] + (BOT[0] - TOP[0]) * t
        bg = TOP[1] + (BOT[1] - TOP[1]) * t
        bb = TOP[2] + (BOT[2] - TOP[2]) * t
        row = bytearray()
        for x in range(size):
            r, gg, b = br, bg, bb
            if lock_override(x, y, g):
                r, gg, b = WHITE
            if keyhole_cut(x, y, g):  # 在锁体上挖孔，露出背景
                r, gg, b = br, bg, bb
            row += bytes((int(r), int(gg), int(b), 255))
        rows.append(bytes(row))
    return rows


def make_splash(w, h):
    g = lock_geom(min(w, h) * 0.62)  # 锁占短边约 62%
    ccx = w / 2.0
    ccy = h * 0.42
    S = min(w, h) * 0.62
    rows = []
    for y in range(h):
        t = y / (h - 1)
        br = TOP[0] + (BOT[0] - TOP[0]) * t
        bg = TOP[1] + (BOT[1] - TOP[1]) * t
        bb = TOP[2] + (BOT[2] - TOP[2]) * t
        row = bytearray()
        for x in range(w):
            r, gg, b = br, bg, bb
            xp = x - ccx + S / 2.0
            yp = y - ccy + S / 2.0
            if 0 <= xp < S and 0 <= yp < S:
                if lock_override(xp, yp, g):
                    r, gg, b = WHITE
                if keyhole_cut(xp, yp, g):
                    r, gg, b = br, bg, bb
            row += bytes((int(r), int(gg), int(b), 255))
        rows.append(bytes(row))
    return rows


def main():
    # ---- Android 图标 ----
    android = {
        "mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192,
    }
    for name, size in android.items():
        write_png(os.path.join(ROOT, "unpackage", "res", "icons", "android", f"{name}.png"),
                  size, size, make_icon(size))

    # ---- iOS 图标 ----
    ios = {
        "Icon-20.png": 20, "Icon-29.png": 29, "Icon-40.png": 40,
        "Icon-58.png": 58, "Icon-60.png": 60, "Icon-76.png": 76,
        "Icon-80.png": 80, "Icon-87.png": 87, "Icon-120.png": 120,
        "Icon-152.png": 152, "Icon-167.png": 167, "Icon-180.png": 180,
        "AppStore-1024.png": 1024,
    }
    for name, size in ios.items():
        write_png(os.path.join(ROOT, "unpackage", "res", "icons", "ios", name),
                  size, size, make_icon(size))

    # ---- 启动图 ----
    write_png(os.path.join(ROOT, "unpackage", "res", "splash", "android", "default.png"),
              1080, 1920, make_splash(1080, 1920))
    write_png(os.path.join(ROOT, "unpackage", "res", "splash", "ios", "default.png"),
              1242, 2208, make_splash(1242, 2208))

    print("ALL ASSETS GENERATED.")


if __name__ == "__main__":
    main()
