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
 * totp.js — 基于时间的动态口令（RFC 6238，PRD §5.13）
 *  - 纯 JS 实现，使用 @noble/hashes 的 HMAC（SHA1 / SHA256 / SHA512），全平台一致可用：
 *    H5 / App / 小程序 / Node 行为统一，不再依赖 Web Crypto 的 crypto.subtle
 *    （crypto.subtle 在 uni-app 小程序运行时缺失，且 App 端原生桥注入前亦不可靠）。
 *  - 与保险库解密密钥（VEK）相互独立；用于 2FA（Google Authenticator 风格）动态码展示与解锁验证。
 */

import { randomBytes } from './crypto.js'
import { hmac } from '@noble/hashes/hmac'
import { sha1 } from '@noble/hashes/sha1'
import { sha256 } from '@noble/hashes/sha256'
import { sha512 } from '@noble/hashes/sha512'

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

/** base32 编码（RFC 4648，无填充输出，大写）。 */
export function base32Encode(bytes) {
  let bits = 0
  let value = 0
  let out = ''
  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i]
    bits += 8
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += BASE32_ALPHABET[(value << (5 - bits)) & 31]
  return out
}

/** base32 解码（容忍空格、小写、末尾 = 填充）。 */
export function base32Decode(str) {
  const clean = String(str || '').replace(/=+$/, '').toUpperCase().replace(/\s/g, '')
  let bits = 0
  let value = 0
  const out = []
  for (const c of clean) {
    const idx = BASE32_ALPHABET.indexOf(c)
    if (idx === -1) continue
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  return new Uint8Array(out)
}

/** 生成随机 TOTP 密钥（默认 160-bit / 32 字符 base32）。 */
export function generateTotpSecret(byteLen = 20) {
  return base32Encode(randomBytes(byteLen))
}

/** 根据算法名取对应哈希函数（@noble/hashes）。 */
function hashFor(algorithm) {
  const a = String(algorithm || 'SHA1').toUpperCase()
  if (a === 'SHA256') return sha256
  if (a === 'SHA512') return sha512
  return sha1 // 默认 SHA1（Google Authenticator 标准）
}

/**
 * 生成 TOTP 动态码（RFC 6238）。
 * @param {string} secretBase32 base32 密钥（大小写/空格/填充均可）
 * @param {object} [opts] {digits=6, step|period=30, timestamp=Date.now(), algorithm='SHA1'}
 * @returns {Promise<string>} 指定位数的动态码（左侧补零）
 */
export async function generateTotp(secretBase32, opts = {}) {
  const { digits = 6, step = opts.period || 30, timestamp = Date.now(), algorithm = 'SHA1' } = opts
  const key = base32Decode(secretBase32)
  const counter = Math.floor(timestamp / 1000 / step)
  const msg = new Uint8Array(8)
  let c = counter
  for (let i = 7; i >= 0; i--) {
    msg[i] = c & 0xff
    c = Math.floor(c / 256)
  }
  const hmacBytes = hmac(hashFor(algorithm), key, msg)
  const offset = hmacBytes[hmacBytes.length - 1] & 0x0f
  const bin =
    ((hmacBytes[offset] & 0x7f) << 24) |
    ((hmacBytes[offset + 1] & 0xff) << 16) |
    ((hmacBytes[offset + 2] & 0xff) << 8) |
    (hmacBytes[offset + 3] & 0xff)
  const otp = bin % 10 ** digits
  return otp.toString().padStart(digits, '0')
}

/**
 * 构建 otpauth://totp/ URI（供二维码生成 / 扫码导出使用）。
 * 与 parseOtpauthUri 互为逆操作。
 * @param {object} p {secret, issuer, label, algorithm='SHA1', digits=6, period=30}
 * @returns {string} otpauth://totp/ URI
 */
export function buildOtpauthUri({ secret, issuer, label, algorithm = 'SHA1', digits = 6, period = 30 }) {
  const s = String(secret || '').replace(/\s/g, '').toUpperCase()
  if (!s) return ''
  const lbl = issuer && label ? `${issuer}:${label}` : (label || issuer || 'Unknown')
  const params = []
  params.push('secret=' + encodeURIComponent(s))
  params.push('algorithm=' + encodeURIComponent(algorithm))
  params.push('digits=' + encodeURIComponent(digits))
  params.push('period=' + encodeURIComponent(period))
  if (issuer) params.push('issuer=' + encodeURIComponent(issuer))
  return 'otpauth://totp/' + encodeURIComponent(lbl) + '?' + params.join('&')
}

/** 校验 TOTP，允许 ±window 个时间步滑动窗口（默认 ±1）。 */
export async function verifyTotp(secretBase32, token, opts = {}) {
  const { window = 1, step = opts.period || 30, timestamp = Date.now(), digits = 6, algorithm = 'SHA1' } = opts
  for (let w = -window; w <= window; w++) {
    const code = await generateTotp(secretBase32, {
      digits,
      step,
      timestamp: timestamp + w * step * 1000,
      algorithm,
    })
    if (code === String(token).trim()) return true
  }
  return false
}

/**
 * 解析 otpauth://totp/ 二维码 URI（Google Authenticator / 1Password / Authy 等导出格式）。
 * 采用手动字符串解析（不依赖 URL 全局对象），保证小程序运行时兼容。
 * @param {string} uri
 * @returns {{secret:string, issuer:string, label:string, algorithm:string, digits:number, period:number}|null}
 */
export function parseOtpauthUri(uri) {
  if (!uri || typeof uri !== 'string') return null
  const trimmed = uri.trim()
  if (!/^otpauth:\/\/totp\//i.test(trimmed)) return null
  try {
    const qIndex = trimmed.indexOf('?')
    const pathPart = qIndex >= 0 ? trimmed.slice(0, qIndex) : trimmed
    const queryPart = qIndex >= 0 ? trimmed.slice(qIndex + 1) : ''

    // 标签：otpauth://totp/ 之后的部分，可能为 "Issuer:account" 或纯 account
    let label = decodeURIComponent(pathPart.replace(/^otpauth:\/\/totp\//i, ''))

    const params = {}
    for (const pair of queryPart.split('&')) {
      if (!pair) continue
      const eq = pair.indexOf('=')
      const k = eq >= 0 ? pair.slice(0, eq) : pair
      const v = eq >= 0 ? pair.slice(eq + 1) : ''
      params[decodeURIComponent(k)] = decodeURIComponent(v)
    }

    const secret = String(params.secret || '').replace(/\s/g, '').toUpperCase()
    if (!secret) return null

    const algorithm = String(params.algorithm || 'SHA1').toUpperCase()
    const digits = parseInt(params.digits || '6', 10)
    const period = parseInt(params.period || '30', 10)

    let issuer = params.issuer || ''
    let accountLabel = label
    if (label.includes(':')) {
      const idx = label.indexOf(':')
      const maybeIssuer = label.slice(0, idx)
      const maybeAccount = label.slice(idx + 1)
      if (!issuer) {
        // 无 issuer 参数：从 "Issuer:account" 拆分
        issuer = maybeIssuer
        accountLabel = maybeAccount
      } else if (maybeIssuer === issuer) {
        // 有 issuer 参数且 label 前缀与之相同：剥离前缀取 account
        accountLabel = maybeAccount
      }
      // 其余情况：issuer 参数优先，label 整体作为 account
    }

    return {
      secret,
      issuer: issuer || '',
      label: accountLabel || '',
      algorithm: ['SHA1', 'SHA256', 'SHA512'].includes(algorithm) ? algorithm : 'SHA1',
      digits: Number.isFinite(digits) && digits > 0 ? digits : 6,
      period: Number.isFinite(period) && period > 0 ? period : 30,
    }
  } catch {
    return null
  }
}
