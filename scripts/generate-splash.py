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

"""
生成纯色启动图（替代 HBuilderX 模板自带的 passShield 水印图）。

uni-app 启动图（splashscreen）只显示一帧过渡，作用是「避免黑/白闪屏」，
因此完全不需要 logo——纯背景色反而最干净。

输出：
  src/static/splash/default.png          Android（1080x1920，纯品牌色 #0d9488）
  src/static/splash/default-ios.png      iOS  （1242x2688，纯品牌色 #0d9488）

manifest.json 的 app-plus.distribute.splashscreen.{android,ios} 指向这两张图。
"""

import os
import struct
import zlib

# 品牌色（与 src/app.vue 里的 --brand 一致）
BRAND_RGB = (0x0D, 0x94, 0x88)


def _chunk(tag: bytes, data: bytes) -> bytes:
    """组装一个 PNG chunk：length(4) + type(4) + data + crc(4)"""
    return (
        struct.pack(">I", len(data))
        + tag
        + data
        + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
    )


def write_png_rgb(path: str, width: int, height: int, rgb: tuple) -> None:
    """写一张 RGB 8bit 纯色 PNG（无 alpha，最简单）。"""
    sig = b"\x89PNG\r\n\x1a\n"
    # IHDR：宽、高、bit_depth=8、color_type=2(RGB)、压缩=0、过滤=0、隔行=0
    ihdr = struct.pack(
        ">IIBBBBB", width, height, 8, 2, 0, 0, 0
    )
    # IDAT 数据：每行前 1 字节 filter type 0，后面 width*3 字节 RGB
    row = bytes([0]) + bytes(rgb) * width
    raw = row * height
    idat = zlib.compress(raw, 9)
    with open(path, "wb") as f:
        f.write(sig)
        f.write(_chunk(b"IHDR", ihdr))
        f.write(_chunk(b"IDAT", idat))
        f.write(_chunk(b"IEND", b""))


def main() -> None:
    base = os.path.join(
        os.path.dirname(os.path.abspath(__file__)),
        "..",
        "src",
        "static",
        "splash",
    )
    os.makedirs(base, exist_ok=True)
    # Android 通用尺寸（uni-app 接受任意尺寸，会按屏幕自适应；1080x1920 覆盖主流机型）
    write_png_rgb(
        os.path.join(base, "default.png"),
        1080, 1920, BRAND_RGB,
    )
    # iPhone X 系列通用尺寸
    write_png_rgb(
        os.path.join(base, "default-ios.png"),
        1242, 2688, BRAND_RGB,
    )
    print("OK:", base)


if __name__ == "__main__":
    main()
