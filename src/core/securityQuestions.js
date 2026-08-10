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

/**
 * securityQuestions.js — 预设安全问题（找回主密码的辅助验证手段）
 *
 * 设计要点：
 *  - 3 个「预设」问题（应用内置，用户不可自定义），在设置主密码时一并填写答案。
 *  - 答案仅以「加盐哈希」形式落盘，绝不存储明文；真正的恢复能力来自
 *    entryService 用答案派生 SQ-KEK 对 VEK 做的第二份封装（wrappedVEK_bySQ）。
 *  - 安全问题只是「找回主密码」的便捷路径，安全性弱于主密码 / 24 词助记词，
 *    因此仅用于「重置主密码并保留保险库」，不应被视为高安全边界。
 */

/** 预设的 3 个安全问题（顺序即答案顺序，勿随意调整）。 */
export const SECURITY_QUESTIONS = [
  '你出生的城市是哪里？',
  '你的第一所学校的名称是？',
  '你母亲的姓名是？',
]

/**
 * 答案归一化：去除首尾空白 → Unicode NFKC 归一化 → 转小写。
 * 归一化保证设置与验证时口径一致（中文小写是 no-op，英文答案忽略大小写差异）。
 * 注意：归一化会忽略大小写，若用户希望答案大小写敏感，应在 UI 提示。
 * @param {string} answer
 * @returns {string}
 */
export function normalizeAnswer(answer) {
  if (typeof answer !== 'string') return ''
  return answer.trim().normalize('NFKC').toLowerCase()
}
