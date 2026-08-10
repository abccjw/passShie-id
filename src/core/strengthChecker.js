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
 * strengthChecker.js — 本地密码强度检测（PRD §5.8）
 *  - 规则：长度、字符空间（大小写/数字/符号）、连续性（1234 / abcd / aaaa）、弱密码库比对
 *  - 弱密码库内置常见弱密码子集 + 键盘序列；随版本打包（不实时联网，PRD §5.8）
 *  - 不暴露明文，仅返回等级与建议
 */

// 弱密码库版本（随 App 版本更新打包，PRD §5.8 / §10）
export const WEAK_PASSWORD_LIB_VERSION = '2026.07'

// 内置常见弱密码子集（公开 Top 弱密码 + 常见键盘序列）
const COMMON_WEAK = [
  'password', '123456', '12345678', '123456789', '1234567890', 'qwerty', 'abc123',
  'password1', '111111', '000000', 'iloveyou', 'admin', 'welcome', 'monkey',
  'letmein', 'dragon', 'sunshine', 'princess', 'football', 'qwerty123', '1q2w3e4r',
  '1qaz2wsx', 'passw0rd', 'p@ssw0rd', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm',
  'password123', 'q1w2e3r4', 'a123456', 'aa123456', '123123', '123321', '666666',
  '888888', '5201314', '1314520', 'woaini', '1234qwer', 'root', 'toor',
  'changeme', 'test1234', 'admin123', 'user', 'guest', 'master', 'login',
  'pass', 'pw123456', 'qazwsx', 'tigger', 'shadow', 'baseball', 'michael',
  'superman', 'batman', 'trustno1', 'whatever', 'hello123', 'zhang123', 'wang123',
  'liwei123', '123qwe', 'qwe123', '1q2w3e', '147258369', '987654321', '11111111',
]
const KEYBOARD_SEQUENCES = [
  'qwertyuiop', 'asdfghjkl', 'zxcvbnm', 'poiuytrewq', 'lkjhgfdsa', 'mnbvcxz',
  '1234567890', '0987654321', 'qazwsxedc', 'wsxedcrfv', 'edcrfvtgb',
]

function hasSequence(s, minLen = 4) {
  const lower = s.toLowerCase()
  // 正向 / 反向连续字符（abc / cba）与数字
  for (let i = 0; i + minLen <= lower.length; i++) {
    let ok = true
    let rev = true
    for (let j = 1; j < minLen; j++) {
      const prev = lower.charCodeAt(i + j - 1)
      const cur = lower.charCodeAt(i + j)
      if (cur - prev !== 1) ok = false
      if (prev - cur !== 1) rev = false
    }
    if (ok || rev) return true
  }
  // 键盘行序列
  for (const seq of KEYBOARD_SEQUENCES) {
    if (seq.includes(lower) && lower.length >= minLen) return true
    if (lower.includes(seq.slice(0, minLen))) return true
  }
  return false
}

function hasRepeats(s, minLen = 4) {
  let run = 1
  for (let i = 1; i < s.length; i++) {
    if (s[i] === s[i - 1]) {
      run++
      if (run >= minLen) return true
    } else run = 1
  }
  return false
}

function charClasses(s) {
  return {
    lower: /[a-z]/.test(s),
    upper: /[A-Z]/.test(s),
    digit: /\d/.test(s),
    symbol: /[^a-zA-Z0-9]/.test(s),
  }
}

/**
 * 评估密码强度。
 * @returns {{score:number,level:'weak'|'medium'|'strong',classes:number,hitWeakLib:boolean,suggestions:string[]}}
 */
export function evaluatePassword(password) {
  const suggestions = []
  if (!password) return { score: 0, level: 'weak', classes: 0, hitWeakLib: false, suggestions: ['密码不能为空'] }

  const len = password.length
  const cls = charClasses(password)
  const classCount = [cls.lower, cls.upper, cls.digit, cls.symbol].filter(Boolean).length
  const hitWeakLib =
    COMMON_WEAK.includes(password.toLowerCase()) ||
    KEYBOARD_SEQUENCES.some((seq) => password.toLowerCase().includes(seq))

  let score = 0
  score += Math.min(len, 20) // 长度最多 20
  score += classCount * 8 // 字符类
  if (len >= 12) score += 10
  if (len >= 16) score += 8
  if (hasSequence(password)) {
    score -= 12
    suggestions.push('避免使用连续字符（如 1234、abcd）')
  }
  if (hasRepeats(password)) {
    score -= 8
    suggestions.push('避免重复字符（如 aaaa、1111）')
  }
  if (hitWeakLib) {
    score -= 30
    suggestions.push('该密码位于常见弱密码库，极易被破解')
  }
  score = Math.max(0, Math.min(100, score))

  let level = 'strong'
  if (len < 8 || hitWeakLib || classCount <= 1) level = 'weak'
  else if (len < 12 || classCount < 3 || hasSequence(password) || hasRepeats(password)) level = 'medium'

  if (len < 8) suggestions.push('长度至少 8 位，建议 ≥ 12 位')
  if (classCount < 3) suggestions.push('混合大小写字母、数字与符号以提升强度')
  if (suggestions.length === 0) suggestions.push('强度良好，可继续使用')

  return { score, level, classes: classCount, hitWeakLib, suggestions }
}

/**
 * 主密码强度策略校验（PRD §5.11）：长度 ≥ 12、含大小写+数字+符号、不在弱密码库。
 * @returns {{ok:boolean, reason:string}}
 */
export function validateMasterPassword(password) {
  if (!password || password.length < 12) return { ok: false, reason: '主密码长度需 ≥ 12 位' }
  const cls = charClasses(password)
  if (!(cls.upper && cls.lower && cls.digit && cls.symbol)) {
    return { ok: false, reason: '主密码须同时包含大写、小写、数字与符号' }
  }
  if (COMMON_WEAK.includes(password.toLowerCase()) || hasSequence(password) || hasRepeats(password)) {
    return { ok: false, reason: '主密码过于常见或存在连续/重复模式' }
  }
  return { ok: true, reason: '' }
}

export const __test = { COMMON_WEAK, KEYBOARD_SEQUENCES, hasSequence, hasRepeats }
