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
import { generateTotpSecret, generateTotp, verifyTotp, base32Encode, base32Decode, parseOtpauthUri } from '../src/core/totp.js'

describe('totp: 基于时间的一次性口令 (RFC 6238, PRD §5.13)', () => {
  it('base32 编解码可逆', () => {
    const bytes = new Uint8Array([0, 1, 2, 3, 255, 128, 64])
    const enc = base32Encode(bytes)
    const dec = base32Decode(enc)
    expect(Array.from(dec)).toEqual(Array.from(bytes))
  })

  it('生成的密钥为合法 base32 字符串', () => {
    const secret = generateTotpSecret()
    expect(secret).toMatch(/^[A-Z2-7]+$/)
    expect(secret.length).toBeGreaterThanOrEqual(16)
  })

  it('同一时间步内生成的码可校验通过', async () => {
    const secret = generateTotpSecret()
    const code = await generateTotp(secret, { timestamp: 1700000000000 })
    expect(code).toMatch(/^\d{6}$/)
    expect(await verifyTotp(secret, code, { timestamp: 1700000000000 })).toBe(true)
  })

  it('错误码校验失败', async () => {
    const secret = generateTotpSecret()
    expect(await verifyTotp(secret, '000000', { timestamp: 1700000000000 })).toBe(false)
  })

  it('允许时间步滑动窗口（±1 步）', async () => {
    const secret = generateTotpSecret()
    const code = await generateTotp(secret, { timestamp: 1700000000000 })
    // 往前一个时间步仍能验证
    expect(await verifyTotp(secret, code, { timestamp: 1700000000000 + 30 * 1000, window: 1 })).toBe(true)
  })

  it('RFC 6238 已知向量（SHA1，8 位）— 验证 HMAC 实现正确性', async () => {
    // 密钥 ASCII "12345678901234567890" 的 base32
    const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
    expect(await generateTotp(secret, { timestamp: 59 * 1000, digits: 8 })).toBe('94287082')
    expect(await generateTotp(secret, { timestamp: 1111111109 * 1000, digits: 8 })).toBe('07081804')
    expect(await generateTotp(secret, { timestamp: 1234567890 * 1000, digits: 8 })).toBe('89005924')
  })

  it('支持 SHA256 / SHA512 算法', async () => {
    const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
    // 与已知向量对照（RFC 6238 未给 SHA256/512 八位值，仅校验位数与确定性）
    const s1 = await generateTotp(secret, { timestamp: 59 * 1000, digits: 8, algorithm: 'SHA256' })
    const s2 = await generateTotp(secret, { timestamp: 59 * 1000, digits: 8, algorithm: 'SHA256' })
    expect(s1).toMatch(/^\d{8}$/)
    expect(s1).toBe(s2)
    const x1 = await generateTotp(secret, { timestamp: 59 * 1000, digits: 8, algorithm: 'SHA512' })
    expect(x1).toMatch(/^\d{8}$/)
  })
})

describe('parseOtpauthUri: 解析 Google Authenticator 二维码 (RFC 6030 / 4226)', () => {
  it('解析标准 otpauth URI（含 issuer 参数）', () => {
    const uri =
      'otpauth://totp/Google:alice@gmail.com?secret=JBSWY3DPEHPK3PXP&issuer=Google&algorithm=SHA1&digits=6&period=30'
    const p = parseOtpauthUri(uri)
    expect(p).not.toBeNull()
    expect(p.secret).toBe('JBSWY3DPEHPK3PXP')
    expect(p.issuer).toBe('Google')
    expect(p.label).toBe('alice@gmail.com')
    expect(p.algorithm).toBe('SHA1')
    expect(p.digits).toBe(6)
    expect(p.period).toBe(30)
  })

  it('无 issuer 参数时从 label 的「Issuer:account」提取发行方', () => {
    const p = parseOtpauthUri('otpauth://totp/Acme:user@acme.com?secret=AAAA')
    expect(p.issuer).toBe('Acme')
    expect(p.label).toBe('user@acme.com')
    expect(p.secret).toBe('AAAA')
  })

  it('algorithm / digits / period 解析与归一化', () => {
    const p = parseOtpauthUri('otpauth://totp/X?secret=AAAA&algorithm=SHA256&digits=8&period=60')
    expect(p.algorithm).toBe('SHA256')
    expect(p.digits).toBe(8)
    expect(p.period).toBe(60)
  })

  it('非 otpauth / 缺 secret / 空值均返回 null', () => {
    expect(parseOtpauthUri('https://example.com')).toBeNull()
    expect(parseOtpauthUri('otpauth://totp/onlylabel?issuer=Y')).toBeNull()
    expect(parseOtpauthUri('')).toBeNull()
    expect(parseOtpauthUri(null)).toBeNull()
  })

  it('secret 容忍空格与大小写', () => {
    const p = parseOtpauthUri('otpauth://totp/X?secret=jb sw y3 dp eh pk 3p xp')
    expect(p.secret).toBe('JBSWY3DPEHPK3PXP')
  })
})
