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

"""生成 TabBar 选中态图标（品牌蓝 #0052D9）。

背景：TabBar 选中图标最初被做成纯白，在白色 TabBar 背景上「看不见」。
本脚本读取 src/static/tabbar 下的基础图标（vault/totp/files/profile.png），
保留其 alpha 通道、将可见像素替换为品牌蓝，输出同名 -active.png 覆盖。

用法（需先安装 Pillow）：
    python scripts/gen-active-icons.py
后续若更换图标，重跑即可批量重建选中态。
"""
from PIL import Image
import os

base_dir = r"C:\Users\abccj\WorkBuddy\开发\password-manager\src\static\tabbar"
active_color = (0x00, 0x52, 0xD9, 0xFF)  # #0052D9

icons = ["vault", "totp", "files", "profile"]

for name in icons:
    src = os.path.join(base_dir, f"{name}.png")
    dst = os.path.join(base_dir, f"{name}-active.png")

    img = Image.open(src).convert("RGBA")
    pixels = img.load()

    for y in range(img.height):
        for x in range(img.width):
            r, g, b, a = pixels[x, y]
            if a > 0:
                # 保留 alpha，替换颜色为品牌蓝
                pixels[x, y] = (active_color[0], active_color[1], active_color[2], a)

    img.save(dst)
    print(f"Generated {dst}")

print("Done")
