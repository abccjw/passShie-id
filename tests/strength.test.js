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

import { describe, it, expect } from 'vitest'
import { evaluatePassword, validateMasterPassword, WEAK_PASSWORD_LIB_VERSION } from '../src/core/strengthChecker.js'

describe('strengthChecker: 本地密码强度检测 (PRD §5.8)', () => {
  it('弱密码被标记为 weak 且命中弱密码库', () => {
    const r = evaluatePassword('123456')
    expect(r.level).toBe('weak')
    expect(r.hitWeakLib).toBe(true)
  })

  it('键盘序列被识别为弱', () => {
    const r = evaluatePassword('qwertyuiop')
    expect(r.level).toBe('weak')
    expect(r.suggestions.length).toBeGreaterThan(0)
  })

  it('强密码判定为 strong', () => {
    const r = evaluatePassword('K9$mP2qL!xZ8vBnW')
    expect(r.level).toBe('strong')
    expect(r.classes).toBe(4)
  })

  it('长度不足 8 位判为 weak', () => {
    expect(evaluatePassword('Ab1!').level).toBe('weak')
  })

  it('弱密码库版本号存在（随版本打包，PRD §5.8）', () => {
    expect(WEAK_PASSWORD_LIB_VERSION).toMatch(/^\d{4}\.\d{2}$/)
  })
})

describe('strengthChecker: 主密码强度策略 (PRD §5.11)', () => {
  it('符合策略的主密码通过', () => {
    expect(validateMasterPassword('Master#Passw0rd!2026').ok).toBe(true)
  })
  it('长度不足 12 位被拒', () => {
    const r = validateMasterPassword('Ab1!cd2@')
    expect(r.ok).toBe(false)
    expect(r.reason).toContain('12')
  })
  it('缺少字符类被拒', () => {
    const r = validateMasterPassword('alllowercasepassword123')
    expect(r.ok).toBe(false)
  })
  it('弱密码被拒（缺少符号类）', () => {
    expect(validateMasterPassword('Password12345').ok).toBe(false)
  })
})
