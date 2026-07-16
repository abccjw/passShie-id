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

import os
from PIL import Image, ImageDraw

SRC = r"C:\Users\abccj\Desktop\微信小程序\密钥\passShieId.png"
BASE = r"C:\Users\abccj\WorkBuddy\开发\password-manager"

ANDROID = {
    "mdpi": 48,
    "hdpi": 72,
    "xhdpi": 96,
    "xxhdpi": 144,
    "xxxhdpi": 192,
}

IOS = [
    ("AppStore-1024", 1024),
    ("Icon-20", 20),
    ("Icon-29", 29),
    ("Icon-40", 40),
    ("Icon-58", 58),
    ("Icon-60", 60),
    ("Icon-76", 76),
    ("Icon-80", 80),
    ("Icon-87", 87),
    ("Icon-120", 120),
    ("Icon-152", 152),
    ("Icon-167", 167),
    ("Icon-180", 180),
]

def resize_center(src, size, corner_radius=None):
    img = src.convert("RGBA")
    # 按比例缩放，长边撑满 size 的 80%（留出边距）
    margin_ratio = 0.85
    target = int(size * margin_ratio)
    img.thumbnail((target, target), Image.LANCZOS)
    
    canvas = Image.new("RGBA", (size, size), (255, 255, 255, 0))
    x = (size - img.width) // 2
    y = (size - img.height) // 2
    canvas.paste(img, (x, y), img)
    
    if corner_radius and corner_radius > 0:
        mask = Image.new("L", (size, size), 0)
        draw = ImageDraw.Draw(mask)
        draw.rounded_rectangle((0, 0, size, size), radius=corner_radius, fill=255)
        canvas.putalpha(mask)
    return canvas

def save_png(img, path, bg=(255, 255, 255)):
    # 如果原图没有透明，最终保存为 RGB；否则保存为 RGBA
    if img.mode == "RGBA":
        # 合成到白色背景，避免透明区域显示异常
        bg_img = Image.new("RGB", img.size, bg)
        bg_img.paste(img, mask=img.split()[3])
        bg_img.save(path, "PNG")
    else:
        img.convert("RGB").save(path, "PNG")

src = Image.open(SRC)

# Android icons
for name, size in ANDROID.items():
    out = os.path.join(BASE, "unpackage", "res", "icons", "android", f"{name}.png")
    img = resize_center(src, size)
    save_png(img, out)
    print(f"generated: {out}")

# iOS icons
for name, size in IOS:
    out = os.path.join(BASE, "unpackage", "res", "icons", "ios", f"{name}.png")
    img = resize_center(src, size)
    save_png(img, out)
    print(f"generated: {out}")

# App inner logo
logo_out = os.path.join(BASE, "src", "static", "logo.png")
src.save(logo_out, "PNG")
print(f"copied: {logo_out}")
