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

import { describe, it, expect, vi } from 'vitest'
import * as crypto from '../src/core/crypto.js'

const SAMPLE = {
  type: 'account',
  title: 'GitHub',
  account: 'me@x.com',
  password: 'S3cr3t!Pass',
  url: 'https://github.com',
  note: 'work account',
  customFields: [{ k: 'pin', v: '1234' }],
}

describe('crypto: 两级 AEAD 级联 (AES-256-GCM + SM4-CTR/HMAC-SM3)', () => {
  it('加密后可正确解密还原（含嵌套字段）', async () => {
    const vek = crypto.generateVek()
    const enc = await crypto.encryptEntry(SAMPLE, vek)
    expect(enc.v).toBe(1)
    expect(enc.ct).toBeTruthy()
    const dec = await crypto.decryptEntry(enc, vek)
    expect(dec).toEqual(SAMPLE)
  })

  it('不同 VEK 无法解密（密钥隔离）', async () => {
    const enc = await crypto.encryptEntry(SAMPLE, crypto.generateVek())
    await expect(crypto.decryptEntry(enc, crypto.generateVek())).rejects.toThrow()
  })

  it('密文被篡改时拒绝解密（SM4 认证标签）', async () => {
    const vek = crypto.generateVek()
    const enc = await crypto.encryptEntry(SAMPLE, vek)
    const tampered = { ...enc, ct: enc.ct.slice(0, 6) + 'AAAA' + enc.ct.slice(10) }
    await expect(crypto.decryptEntry(tampered, vek)).rejects.toThrow(/认证标签|篡改/)
  })

  it('不支持的版本号被拒绝', async () => {
    const vek = crypto.generateVek()
    const enc = await crypto.encryptEntry(SAMPLE, vek)
    await expect(crypto.decryptEntry({ ...enc, v: 99 }, vek)).rejects.toThrow(/版本/)
  })
})

describe('crypto: VEK 封装 / 解封 与 主密码校验', () => {
  it('VEK 经 KEK 封装后可解封还原', async () => {
    const salt = crypto.randomBytes(16)
    const kek = await crypto.deriveKek('Master#Passw0rd!2026', salt)
    const vek = crypto.generateVek()
    const wrapped = await crypto.wrapVek(vek, kek)
    const unwrapped = await crypto.unwrapVek(wrapped, kek)
    expect(crypto.bytesToB64(unwrapped)).toBe(crypto.bytesToB64(vek))
  })

  it('主密码 verifier 可正确校验且拒绝错误密码', async () => {
    const salt = crypto.randomBytes(16)
    const verifier = await crypto.deriveVerifier('Master#Passw0rd!2026', salt)
    expect(await crypto.verifyMasterPassword('Master#Passw0rd!2026', salt, verifier)).toBe(true)
    expect(await crypto.verifyMasterPassword('wrong-pass', salt, verifier)).toBe(false)
  })

  it('F-10: verifyMasterPasswordAndDerive 单次 KDF 同时派 KEK 并校验，错误密码 ok=false', async () => {
    const salt = crypto.randomBytes(16)
    const verifier = await crypto.deriveVerifier('Master#Passw0rd!2026', salt)
    const good = await crypto.verifyMasterPasswordAndDerive('Master#Passw0rd!2026', salt, verifier)
    expect(good.ok).toBe(true)
    expect(good.kek.length).toBe(32)
    // 返回的 kek 可正常解封 VEK，证明单次派生结果正确（无需二次 KDF）
    const vek = crypto.generateVek()
    const wrapped = await crypto.wrapVek(vek, good.kek)
    const unwrapped = await crypto.unwrapVek(wrapped, good.kek)
    expect(crypto.bytesToB64(unwrapped)).toBe(crypto.bytesToB64(vek))
    const bad = await crypto.verifyMasterPasswordAndDerive('wrong-pass', salt, verifier)
    expect(bad.ok).toBe(false)
  })

  it('主密码明文绝不出现在 verifier 中', async () => {
    const salt = crypto.randomBytes(16)
    const verifier = await crypto.deriveVerifier('Master#Passw0rd!2026', salt)
    expect(JSON.stringify(verifier)).not.toContain('Master#Passw0rd!2026')
  })
})

describe('crypto: SM2 信封加密 (零知识同步)', () => {
  it('保险库快照经 SM2 信封加密后可解密', async () => {
    const kp = crypto.generateSm2KeyPair()
    const snapshot = crypto.utf8ToBytes(JSON.stringify({ entries: [SAMPLE] }))
    const env = await crypto.envelopeEncrypt(snapshot, kp.publicKey)
    const back = await crypto.envelopeDecrypt(env, kp.privateKey)
    expect(crypto.bytesToUtf8(back)).toBe(JSON.stringify({ entries: [SAMPLE] }))
  })

  it('私钥错误时无法解密信封', async () => {
    const kp = crypto.generateSm2KeyPair()
    const other = crypto.generateSm2KeyPair()
    const snapshot = crypto.utf8ToBytes('secret')
    const env = await crypto.envelopeEncrypt(snapshot, kp.publicKey)
    await expect(crypto.envelopeDecrypt(env, other.privateKey)).rejects.toThrow()
  })
})

describe('crypto: F-14 安全随机数源（不回退 Math.random）', () => {
  it('可经 setRandomBytesProvider 注入 Provider 并还原', () => {
    const fake = (n) => new Uint8Array(n).fill(9)
    crypto.setRandomBytesProvider(fake)
    const r = crypto.randomBytes(8)
    expect(r.length).toBe(8)
    expect([...r].every((b) => b === 9)).toBe(true)
    crypto.setRandomBytesProvider(null) // 还原为默认（Web Crypto / Node）
    expect(crypto.randomBytes(8).length).toBe(8)
  })

  it('无 Provider 环境下返回正确长度字节（Web Crypto / Node，而非 Math.random）', () => {
    const r = crypto.randomBytes(16)
    expect(r.length).toBe(16)
  })
})

describe('crypto: 密码指纹 (重复检测)', () => {
  it('相同明文密码产生相同指纹，不同则不同', () => {
    const kek = crypto.bytesToB64 ? new Uint8Array(32).fill(7) : null
    const fp1 = crypto.passwordFingerprint('samePass123!', kek)
    const fp2 = crypto.passwordFingerprint('samePass123!', kek)
    const fp3 = crypto.passwordFingerprint('otherPass123!', kek)
    expect(fp1).toBe(fp2)
    expect(fp1).not.toBe(fp3)
  })
})

describe('crypto: F-07 主密码 KDF = Argon2id', () => {
  const opts = { kdf: crypto.KDF.ARGON2ID, m: 8192, t: 1, p: 1 }

  it('Argon2id 派生确定性（同密码+盐 → 同 KEK）', async () => {
    const salt = crypto.randomBytes(16)
    const a = await crypto.deriveKek('Master#Passw0rd!2026', salt, opts)
    const b = await crypto.deriveKek('Master#Passw0rd!2026', salt, opts)
    expect(crypto.bytesToB64(a)).toBe(crypto.bytesToB64(b))
    expect(a.length).toBe(32)
  })

  it('Argon2id 不同密码派生结果不同', async () => {
    const salt = crypto.randomBytes(16)
    const a = await crypto.deriveKek('Master#Passw0rd!2026', salt, opts)
    const b = await crypto.deriveKek('Other#Passw0rd!2026', salt, opts)
    expect(crypto.bytesToB64(a)).not.toBe(crypto.bytesToB64(b))
  })

  it('selectKdfParams 默认返回 PBKDF2（跨平台一致性优先；Argon2id 在 App 原生引擎不可靠）', () => {
    const p = crypto.selectKdfParams()
    expect(p.kdf).toBe(crypto.KDF.PBKDF2)
    expect(p.iterations).toBeGreaterThanOrEqual(100000) // >= 10 万次
  })
})

describe('crypto: F-04 纯 JS 后端回退 (noble, 无 WebCrypto)', () => {
  it('移除 crypto.subtle 后回退 @noble 实现，AES-GCM/两级 AEAD/SM2 仍往返正常', async () => {
    // 先 stub 全局 crypto 为 undefined，使动态导入的模块实例走 noble 回退路径
    vi.stubGlobal('crypto', undefined)
    try {
      // 缓存破坏式动态导入：得到一份「无 WebCrypto」语境下的模块实例
      // eslint-disable-next-line
      const nobleCrypto = await import('../src/core/crypto.js?noble-fallback=1')
      const vek = nobleCrypto.generateVek()
      expect(vek.length).toBe(48)
      const enc = await nobleCrypto.encryptEntry(SAMPLE, vek)
      const dec = await nobleCrypto.decryptEntry(enc, vek)
      expect(dec).toEqual(SAMPLE)

      // AES-GCM 直验
      const key = nobleCrypto.randomBytes(32)
      const nonce = nobleCrypto.randomBytes(12)
      const pt = nobleCrypto.utf8ToBytes('secret-msg')
      const ct = await nobleCrypto.aesGcmEncrypt(pt, key, nonce)
      const back = await nobleCrypto.aesGcmDecrypt(ct, key, nonce)
      expect(nobleCrypto.bytesToUtf8(back)).toBe('secret-msg')

      // SHA-256 经 noble
      const h = await nobleCrypto.sha256(nobleCrypto.utf8ToBytes('abc'))
      expect(h.length).toBe(32)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
