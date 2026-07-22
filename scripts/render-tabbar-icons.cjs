#!/usr/bin/env node
// 使用真实 TDesign outline 图标 SVG 渲染 81x81 tabBar PNG。
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.
//
// 说明：
// - 源 SVG 位于 src/static/tabbar-src/，来自 tdesign-icons-svg (MIT License)。
// - 运行前需安装 @resvg/resvg-js（用于将 SVG 精确渲染为 PNG）。
//   例如：npm install -g @resvg/resvg-js 或在 workspace node_modules 中安装。
// - 颜色与 pages.json 的 tabBar.color / tabBar.selectedColor 保持一致。
const { Resvg } = require('@resvg/resvg-js');
const { readFileSync, writeFileSync, existsSync, mkdirSync } = require('node:fs');
const { join } = require('node:path');

const ROOT = join(__dirname, '..');
const SRC_DIR = join(ROOT, 'src', 'static', 'tabbar-src');
const OUT_DIR = join(ROOT, 'src', 'static', 'tabbar');
const ACTIVE_DIR = join(ROOT, 'src', 'static', 'tabbar-active');
const SIZE = 81;

const ICONS = [
  { key: 'vault', src: 'vault.svg', tdesign: 'secured' },
  { key: 'totp', src: 'totp.svg', tdesign: 'time' },
  { key: 'files', src: 'files.svg', tdesign: 'file' },
  { key: 'profile', src: 'profile.svg', tdesign: 'user' },
];

const GRAY = '#71717a';
const BLUE = '#0052D9';

function render(svgPath, color, outPath) {
  const svg = readFileSync(svgPath, 'utf8').replace(/currentColor/g, color);
  const resvg = new Resvg(svg, { fitTo: { mode: 'width', value: SIZE } });
  const png = resvg.render().asPng();
  writeFileSync(outPath, png);
  console.log(`rendered ${outPath}`);
}

[OUT_DIR, ACTIVE_DIR].forEach((d) => {
  if (!existsSync(d)) mkdirSync(d, { recursive: true });
});

for (const { key, src, tdesign } of ICONS) {
  render(join(SRC_DIR, src), GRAY, join(OUT_DIR, `${key}.png`));
  render(join(SRC_DIR, src), BLUE, join(ACTIVE_DIR, `${key}-active.png`));
}

console.log('DONE: 4 tabBar icons rendered from real TDesign SVGs');
