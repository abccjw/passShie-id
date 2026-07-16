#!/usr/bin/env python3
# 用 TDesign 官方 MIT 图标（线性描边层 path 数据）渲染 48x48 tabBar PNG。
#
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
# 未选中：#71717a（与 pages.json tabBar.color 一致）
# 选中：   #0052D9（与 pages.json tabBar.selectedColor 一致）
# 来源：Tencent/tdesign-icons (MIT License)。仅取各图标 stroke 层 <path d>。
import os, re
from PIL import Image, ImageDraw

# 每个 tabBar 页面对应的 TDesign 图标名 + stroke 层 path d（24x24 viewBox）
ICONS = {
    "vault":    ("wallet",    "M19 3H5.00002C3.89546 3 3.00003 3.89542 3.00002 4.99998C3.00001 6.10456 3.89544 7 5.00002 7H18M3 7V6M3 7H19C20.1045 7 21 7.89543 21 9V19C21 20.1046 20.1045 21 19 21H3V7ZM16 14H17"),
    "totp":     ("time",      "M2 12C2 6.47715 6.47715 2 12 2C17.5228 2 22 6.47715 22 12C22 17.5228 17.5228 22 12 22C6.47715 22 2 17.5228 2 12Z M12 6.5L12 12L15 15"),
    "favorite": ("star",      "M12.0001 3.67603L14.1867 9.96648L20.8449 10.1022L15.538 14.1256L17.4665 20.4999L12.0001 16.696L6.5337 20.4999L8.46217 14.1256L3.15527 10.1022L9.81354 9.96648L12.0001 3.67603Z"),
    "files":    ("file",      "M14 2V8H20M14 2H15L20 7V8M14 2H4V22H20V8"),
    "profile":  ("user",      "M16.5 7.5C16.5 9.98528 14.4853 12 12 12C9.51472 12 7.5 9.98528 7.5 7.5C7.5 5.01472 9.51472 3 12 3C14.4853 3 16.5 5.01472 16.5 7.5Z M20 21V19C20 16.7909 18.2091 15 16 15H8C5.79086 15 4 16.7909 4 19V21H20Z"),
    "category": ("view-list", "M3 5H21M3 12H21M3 19H21"),
    "discover": ("app",       "M3 3H10V10H3V3Z M14 14H21V21H14V14Z M3 14H10V21H3V14Z M21.5 6.5C21.5 8.70914 19.7091 10.5 17.5 10.5C15.2909 10.5 13.5 8.70914 13.5 6.5C13.5 4.29086 15.2909 2.5 17.5 2.5C19.7091 2.5 21.5 4.29086 21.5 6.5Z"),
}

SIZE = 48
VIEW = 24.0
PAD = 3.0  # 留边，避免描边被裁切


def tokenize(d):
    return re.findall(r"[A-Za-z]|-?\d*\.?\d+(?:[eE][-+]?\d+)?", d)


def parse_paths(d):
    """返回线段列表 [(x1,y1,x2,y2), ...]（贝塞尔已采样为折线）。"""
    toks = tokenize(d)
    segs = []
    cur = [0.0, 0.0]
    start = [0.0, 0.0]
    cmd = None
    nums = []
    i = 0
    n = len(toks)

    def emit_line(x2, y2):
        segs.append((cur[0], cur[1], x2, y2))
        cur[0], cur[1] = x2, y2

    while i < n:
        t = toks[i]
        if t.isalpha():
            # 执行上一条命令
            if cmd is not None and nums:
                if cmd in ("M", "L"):
                    for k in range(0, len(nums) - 1, 2):
                        emit_line(nums[k], nums[k + 1])
                    if cmd == "M":
                        start = [cur[0], cur[1]]
                elif cmd == "H":
                    for x in nums:
                        emit_line(x, cur[1])
                elif cmd == "V":
                    for y in nums:
                        emit_line(cur[0], y)
                elif cmd == "C":
                    for k in range(0, len(nums) - 5, 6):
                        x1, y1, x2, y2, x, y = nums[k:k + 6]
                        px, py = cur
                        for tt in (0.2, 0.4, 0.6, 0.8, 1.0):
                            bx = (1 - tt) ** 3 * px + 3 * (1 - tt) ** 2 * tt * x1 + 3 * (1 - tt) * tt ** 2 * x2 + tt ** 3 * x
                            by = (1 - tt) ** 3 * py + 3 * (1 - tt) ** 2 * tt * y1 + 3 * (1 - tt) * tt ** 2 * y2 + tt ** 3 * y
                            emit_line(bx, by)
                elif cmd == "Z":
                    emit_line(start[0], start[1])
            cmd = t.upper()
            nums = []
        else:
            nums.append(float(t))
        i += 1
    if cmd is not None and nums:
        if cmd in ("M", "L"):
            for k in range(0, len(nums) - 1, 2):
                emit_line(nums[k], nums[k + 1])
            if cmd == "M":
                start = [cur[0], cur[1]]
        elif cmd == "H":
            for x in nums:
                emit_line(x, cur[1])
        elif cmd == "V":
            for y in nums:
                emit_line(cur[0], y)
        elif cmd == "C":
            for k in range(0, len(nums) - 5, 6):
                x1, y1, x2, y2, x, y = nums[k:k + 6]
                px, py = cur
                for tt in (0.2, 0.4, 0.6, 0.8, 1.0):
                    bx = (1 - tt) ** 3 * px + 3 * (1 - tt) ** 2 * tt * x1 + 3 * (1 - tt) * tt ** 2 * x2 + tt ** 3 * x
                    by = (1 - tt) ** 3 * py + 3 * (1 - tt) ** 2 * tt * y1 + 3 * (1 - tt) * tt ** 2 * y2 + tt ** 3 * y
                    emit_line(bx, by)
        elif cmd == "Z":
            emit_line(start[0], start[1])
    return segs


def render(key, d, color, out_path):
    img = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    segs = parse_paths(d)
    scale = (SIZE - 2 * PAD) / VIEW

    def sx(x):
        return x * scale + PAD

    def sy(y):
        return y * scale + PAD

    for (x1, y1, x2, y2) in segs:
        draw.line([(sx(x1), sy(y1)), (sx(x2), sy(y2))], fill=color, width=3, joint="curve")
    img.save(out_path, "PNG")
    print(f"rendered {key} -> {out_path}")


OUT = os.path.join(os.path.dirname(__file__), "..", "src", "static", "tabbar")
OUT_ACTIVE = os.path.join(os.path.dirname(__file__), "..", "src", "static", "tabbar-active")
os.makedirs(OUT, exist_ok=True)
os.makedirs(OUT_ACTIVE, exist_ok=True)
GRAY = (0x71, 0x71, 0x7A, 255)   # 未选中（pages.json tabBar.color）
BLUE = (0x00, 0x52, 0xD9, 255)   # 原生 tabBar 选中态（selectedColor，白底蓝图标）
WHITE = (0xFF, 0xFF, 0xFF, 255)  # 自定义 tabBar 选中态（蓝底白图标，避免蓝底蓝图标不可见）

for key, (td_name, d) in ICONS.items():
    render(key, d, GRAY, os.path.join(OUT, f"{key}.png"))
    # 将选中态图标放到独立目录，避免与未选中图标同目录导致部分平台缓存/切换异常
    render(key, d, BLUE, os.path.join(OUT_ACTIVE, f"{key}-active.png"))
    render(key, d, WHITE, os.path.join(OUT_ACTIVE, f"{key}-active-w.png"))

print("DONE: 7 tabbar icons rendered from TDesign official MIT sources")
