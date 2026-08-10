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
"""为项目源文件追加 Apache-2.0 许可证头（已存在则跳过）。

用法：python scripts/add-license-headers.py

注释风格约定：
  - .py / .sh 等用「#」注释头；
  - .js / .mjs / .cjs / .ts / .vue / .scss / .css 用「/* ... */」注释头；
  - 含 shebang（#!）的文件保留 shebang 在首行，许可证头紧随其后；
  - .vue 文件把许可证头放在首个 <script ...> 标签之后。
"""
import os
import re

# 「/* ... */」形式，用于 JS / TS / Vue / SCSS / CSS
BLOCK_HEADER = """/*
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

# 「#」形式，用于 Python / Shell
HASH_HEADER = """# Licensed under the Apache License, Version 2.0 (the "License");
# you may not use this file except in compliance with the License.
# You may obtain a copy of the License at
#
#     http://www.apache.org/licenses/LICENSE-2.0
#
# Unless required by applicable law or agreed to in writing, software
# distributed under the License is distributed on an "AS IS" BASIS,
# WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
# See the License for the specific language governing permissions and
# limitations under the License."""

# 使用「#」注释头的扩展名
HASH_EXTS = {".py", ".sh", ".bash", ".zsh"}
# 使用「/* ... */」注释头的扩展名
BLOCK_EXTS = {".js", ".mjs", ".cjs", ".ts", ".vue", ".scss", ".css"}


def has_header(content):
    return "Licensed under the Apache License" in content or "Apache License, Version 2.0" in content


def add_to_text(path, anchor_after_first_script=False):
    with open(path, "r", encoding="utf-8") as f:
        content = f.read()
    if has_header(content):
        return False

    ext = os.path.splitext(path)[1].lower()
    header = HASH_HEADER if ext in HASH_EXTS else BLOCK_HEADER

    if anchor_after_first_script:
        # Vue：许可证头放在首个 <script ...> 标签之后
        lines = content.split("\n")
        for i, line in enumerate(lines):
            if re.match(r"^\s*<script", line):
                inserted = lines[: i + 1] + ["", header, ""] + lines[i + 1 :]
                new = "\n".join(inserted)
                with open(path, "w", encoding="utf-8") as f:
                    f.write(new)
                return True
        # 无 <script> 则放文件最前
        new = header + "\n\n" + content
    elif content.startswith("#!"):
        # 保留 shebang 在首行
        parts = content.split("\n", 1)
        rest = parts[1] if len(parts) > 1 else ""
        new = parts[0] + "\n" + header + "\n\n" + rest
    else:
        new = header + "\n\n" + content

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
            ext = os.path.splitext(fn)[1].lower()
            if ext not in HASH_EXTS and ext not in BLOCK_EXTS:
                continue
            if add_to_text(p, anchor_after_first_script=(ext == ".vue")):
                COUNT += 1
                print(p)

for fn in ROOT_FILES:
    if os.path.exists(fn) and add_to_text(fn, anchor_after_first_script=False):
        COUNT += 1
        print(fn)

print(f"\nDONE: added header to {COUNT} files")
