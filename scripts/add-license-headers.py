#!/usr/bin/env python3
# 为项目源文件追加 Apache-2.0 许可证头（已存在则跳过）。
# 用法：python scripts/add-license-headers.py
import os
import re

HEADER = """/*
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
 */"""


def has_header(content):
    return "Licensed under the Apache License" in content or "Apache License, Version 2.0" in content


def add_to_text(path, anchor_after_first_script=False):
    with open(path, "r", encoding="utf-8") as f:
        content = f.read()
    if has_header(content):
        return False

    if anchor_after_first_script:
        lines = content.split("\n")
        for i, line in enumerate(lines):
            if re.match(r"^\s*<script", line):
                inserted = lines[: i + 1] + ["", HEADER, ""] + lines[i + 1 :]
                new = "\n".join(inserted)
                with open(path, "w", encoding="utf-8") as f:
                    f.write(new)
                return True
        # 无 <script> 则放文件最前
        new = HEADER + "\n\n" + content
    else:
        parts = content.split("\n", 1)
        if parts[0].startswith("#!"):
            rest = parts[1] if len(parts) > 1 else ""
            new = parts[0] + "\n" + HEADER + "\n\n" + rest
        else:
            new = HEADER + "\n\n" + content
    with open(path, "w", encoding="utf-8") as f:
        f.write(new)
    return True


ROOTS = ["src", "scripts", "tests"]

# 仓库根目录下的构建/配置源文件（脚本默认只遍历子目录，这里单独补上）。
ROOT_FILES = ["vite.config.js", "vite.config.ts"]

COUNT = 0
for root in ROOTS:
    for dirpath, dirs, files in os.walk(root):
        if "node_modules" in dirpath or "/dist" in dirpath or "\\dist" in dirpath:
            continue
        for fn in sorted(files):
            p = os.path.join(dirpath, fn)
            if fn.endswith(".vue"):
                if add_to_text(p, anchor_after_first_script=True):
                    COUNT += 1
                    print("vue:", p)
            elif fn.endswith((".js", ".mjs", ".cjs", ".py", ".ts")):
                if add_to_text(p, anchor_after_first_script=False):
                    COUNT += 1
                    print("src:", p)

for fn in ROOT_FILES:
    if os.path.exists(fn) and add_to_text(fn, anchor_after_first_script=False):
        COUNT += 1
        print("root:", fn)

print(f"\nDONE: added header to {COUNT} files")
