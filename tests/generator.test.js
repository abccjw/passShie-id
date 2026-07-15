import { describe, it, expect } from 'vitest'
import { generatePassword, GENERATOR_DEFAULTS } from '../src/core/passwordGenerator.js'

describe('passwordGenerator: 密码学安全随机生成', () => {
  it('默认生成 16 位且包含四类字符', () => {
    const p = generatePassword()
    expect(p.length).toBe(16)
    expect(/[a-z]/.test(p)).toBe(true)
    expect(/[A-Z]/.test(p)).toBe(true)
    expect(/\d/.test(p)).toBe(true)
    expect(/[^a-zA-Z0-9]/.test(p)).toBe(true)
  })

  it('支持自定义长度与选项', () => {
    const p = generatePassword({ length: 24, symbols: false })
    expect(p.length).toBe(24)
    expect(/[^a-zA-Z0-9]/.test(p)).toBe(false)
  })

  it('排除易混淆字符后不含 0/O/l/1 等', () => {
    const p = generatePassword({ length: 30, excludeAmbiguous: true })
    expect(p).not.toMatch(/[0OoIl1|`'"\\]/)
  })

  it('两次生成结果应不同（随机性）', () => {
    const a = generatePassword()
    const b = generatePassword()
    expect(a).not.toBe(b)
  })

  it('无可选字符类时抛错', () => {
    expect(() => generatePassword({ upper: false, lower: false, digits: false, symbols: false })).toThrow()
  })

  it('长度小于字符类数时报错（保证每类至少一个）', () => {
    expect(() => generatePassword({ length: 2 })).toThrow()
  })

  it('GENERATOR_DEFAULTS 满足必填项', () => {
    expect(GENERATOR_DEFAULTS.length).toBeGreaterThanOrEqual(12)
    expect(GENERATOR_DEFAULTS.upper && GENERATOR_DEFAULTS.lower && GENERATOR_DEFAULTS.digits).toBe(true)
  })
})
