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
 * crypto.js — 密码管家核心加密模块
 *
 * 设计依据 PRD §5.15 / §5.16 / §5.17 / §5.11：
 *  - 两级 AEAD 级联：明文 → AES-256-GCM(K_AES) → 中间密文 → SM4-CTR(K_SM4) + HMAC-SM3 标签 → 最终密文
 *  - VEK（384-bit 材料）= K_AES(32B) + K_SM4(16B)；SM4 为 AEAD 模式（CTR + HMAC-SM3 充当认证标签）
 *  - KEK 由主密码经 KDF 派生（此处以 PBKDF2-SHA256 占位，生产应替换为 Argon2id 原生模块，见 §6/§7）
 *  - SM2 信封加密（§5.16）：保留的底层能力，当前 App 无云同步功能，仅测试覆盖
 *  - 密码指纹用于重复密码检测（§5.24），确定性、不可逆、不暴露明文
 *
 * 运行环境：依赖 Web Crypto（globalThis.crypto.subtle，Node 20+ / 浏览器 / H5 可用）。
 * 生产环境非 H5 端（Android/iOS）应由原生模块提供等价能力（PRD §7），模块接口保持不变。
 */

import smCrypto from 'sm-crypto'
const { sm4, sm3, sm2 } = smCrypto

// F-04 修复：纯 JS 后端兜底（@noble/*），使非 H5 端在缺少 WebCrypto 时仍可运行核心加密。
import { argon2id } from '@noble/hashes/argon2'
import { pbkdf2 } from '@noble/hashes/pbkdf2'
import { sha256 as nobleSha256 } from '@noble/hashes/sha256'
import { gcm as nobleGcm } from '@noble/ciphers/aes'

// 懒加载 TextEncoder/TextDecoder：App（app-plus）原生引擎在模块顶层执行时未必已注入垫片，
// 这些对象被 @noble/* 与 crypto.js 内部函数使用时再实例化即可避免启动崩溃。
let _enc = null
let _dec = null
function getEncoder() {
  if (!_enc) _enc = new TextEncoder()
  return _enc
}
function getDecoder() {
  if (!_dec) _dec = new TextDecoder()
  return _dec
}

// F-04 防护：能力探测（惰性求值，避免模块加载时 globalThis.crypto 尚未注入垫片）。
// App 原生运行时只有 crypto.getRandomValues（由 runtime.js 垫片），没有 crypto.subtle，
// 属预期行为，不应在控制台刷警告。
let _HAS_WEBCRYPTO = null
export function hasWebCrypto() {
  if (_HAS_WEBCRYPTO !== null) return _HAS_WEBCRYPTO
  _HAS_WEBCRYPTO = !!(globalThis.crypto && globalThis.crypto.subtle && typeof globalThis.crypto.subtle.importKey === 'function')
  return _HAS_WEBCRYPTO
}
// 缺失时回退到 @noble/* 纯 JS 实现（性能/硬件级安全弱于原生桥，生产建议按 PRD §7 注入原生桥）。

/* ----------------------------- 运行环境检测 ----------------------------- */

/** 是否在 App（app-plus / 原生引擎）运行时。 */
function isAppRuntime() {
  // #ifdef APP-PLUS
  return true
  // #endif
  // #ifndef APP-PLUS
  return typeof plus !== 'undefined'
  // #endif
}

/* ----------------------------- 字节 / 编码工具 ----------------------------- */

export function bytesToHex(bytes) {
  let s = ''
  for (let i = 0; i < bytes.length; i++) s += bytes[i].toString(16).padStart(2, '0')
  return s
}

export function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2)
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16)
  return out
}

export function bytesToB64(bytes) {
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  return btoa(bin)
}

export function b64ToBytes(b64) {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

export function utf8ToBytes(str) {
  return getEncoder().encode(str)
}

export function bytesToUtf8(bytes) {
  return getDecoder().decode(bytes)
}

export function concatBytes(...arrays) {
  let total = 0
  for (const a of arrays) total += a.length
  const out = new Uint8Array(total)
  let off = 0
  for (const a of arrays) {
    out.set(a, off)
    off += a.length
  }
  return out
}

function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false
  let r = 0
  for (let i = 0; i < a.length; i++) r |= a[i] ^ b[i]
  return r === 0
}

/* --------------------------- 后端无关 SHA-256 --------------------------- */

/**
 * SHA-256：优先 WebCrypto，否则 @noble/hashes。供助记词校验和等使用。
 */
export async function sha256(bytes) {
  if (hasWebCrypto()) {
    const buf = await globalThis.crypto.subtle.digest('SHA-256', bytes)
    return new Uint8Array(buf)
  }
  return nobleSha256(bytes)
}

/* ------------------------------- 随机数 / AES ------------------------------- */

// F-14 加固：可注入的安全随机数 Provider（非 H5 原生加密桥 / 测试 mock 使用）。
let _randomBytesProvider = null
export function setRandomBytesProvider(fn) {
  if (fn === null || fn === undefined) {
    _randomBytesProvider = null
    return
  }
  if (typeof fn !== 'function') throw new Error('randomBytes provider 必须是函数或 null')
  _randomBytesProvider = fn
}

/**
 * 安全随机数：F-14 加固 —— 绝不回退到 Math.random（会危及 VEK / SM2 私钥 / nonce / 加盐等全部密钥材料）。
 *  1) 注入式 Provider（原生桥 / 测试）；2) Web Crypto（浏览器 / H5 / 多数 App 运行时）；3) Node crypto；
 *  4) 上述皆无 → 显式抛错（fail-secure），提示按 PRD §7 注入原生加密桥或 setRandomBytesProvider。
 */
export function randomBytes(n) {
  if (_randomBytesProvider) return _randomBytesProvider(n)
  if (globalThis.crypto && globalThis.crypto.getRandomValues) {
    const a = new Uint8Array(n)
    globalThis.crypto.getRandomValues(a)
    return a
  }
  try {
    // eslint-disable-next-line
    const nodeCrypto = require('node:crypto')
    return new Uint8Array(nodeCrypto.randomBytes(n))
  } catch {
    /* 非 Node 环境：继续 */
  }
  throw new Error(
    '[crypto] 缺少安全随机数源（crypto.getRandomValues 不可用且非 Node 环境）。' +
      '非 H5 生产环境须按 PRD §7 注入原生加密桥或调用 setRandomBytesProvider 提供 CSPRNG，' +
      '已拒绝使用不安全随机数。'
  )
}

/* ----------------------- AES-GCM 后端（WebCrypto / noble） ----------------------- */

async function aesGcmEncryptWeb(plainBytes, keyBytes, nonce) {
  const k = await globalThis.crypto.subtle.importKey('raw', keyBytes, 'AES-GCM', false, ['encrypt'])
  const buf = await globalThis.crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, tagLength: 128 }, k, plainBytes)
  return new Uint8Array(buf)
}

async function aesGcmDecryptWeb(cipherBytes, keyBytes, nonce) {
  const k = await globalThis.crypto.subtle.importKey('raw', keyBytes, 'AES-GCM', false, ['decrypt'])
  const buf = await globalThis.crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce, tagLength: 128 }, k, cipherBytes)
  return new Uint8Array(buf)
}

function aesGcmEncryptNoble(plainBytes, keyBytes, nonce) {
  return new Uint8Array(nobleGcm(keyBytes, nonce).encrypt(plainBytes))
}

function aesGcmDecryptNoble(cipherBytes, keyBytes, nonce) {
  return new Uint8Array(nobleGcm(keyBytes, nonce).decrypt(cipherBytes))
}

export async function aesGcmEncrypt(plainBytes, keyBytes, nonce) {
  if (hasWebCrypto()) return aesGcmEncryptWeb(plainBytes, keyBytes, nonce)
  return aesGcmEncryptNoble(plainBytes, keyBytes, nonce)
}

export async function aesGcmDecrypt(cipherBytes, keyBytes, nonce) {
  if (hasWebCrypto()) return aesGcmDecryptWeb(cipherBytes, keyBytes, nonce)
  return aesGcmDecryptNoble(cipherBytes, keyBytes, nonce)
}

/* --------------------------------- SM4 / SM3 -------------------------------- */

function incrementCounter(c) {
  for (let i = c.length - 1; i >= 0; i--) {
    if (c[i] === 255) c[i] = 0
    else {
      c[i]++
      break
    }
  }
}

function xorBytes(a, b) {
  const out = new Uint8Array(a.length)
  for (let i = 0; i < a.length; i++) out[i] = a[i] ^ b[i]
  return out
}

/**
 * SM4-CTR：使用 sm-crypto 的 ECB 单块加密构造 CTR 流。
 * keyHex：16 字节密钥的十六进制串（32 字符）。
 */
export function sm4Ctr(keyHex, ivBytes, dataBytes) {
  const out = new Uint8Array(dataBytes.length)
  const counter = Uint8Array.from(ivBytes)
  let pos = 0
  while (pos < dataBytes.length) {
    const blkLen = Math.min(16, dataBytes.length - pos)
    const keystreamHex = sm4.encrypt(bytesToHex(counter), keyHex, { mode: 'ecb', padding: 'none' })
    const keystream = hexToBytes(keystreamHex)
    for (let i = 0; i < blkLen; i++) out[pos + i] = dataBytes[pos + i] ^ keystream[i]
    pos += blkLen
    incrementCounter(counter)
  }
  return out
}

/** HMAC-SM3：基于 sm3 自行实现（sm-crypto 未直接提供 HMAC）。 */
export function hmacSm3(keyBytes, msgBytes) {
  const blockSize = 64
  let key = keyBytes
  if (key.length > blockSize) key = hexToBytes(sm3(bytesToHex(key)))
  const keyPadded = new Uint8Array(blockSize)
  keyPadded.set(key)
  const ipad = new Uint8Array(blockSize)
  const opad = new Uint8Array(blockSize)
  for (let i = 0; i < blockSize; i++) {
    ipad[i] = keyPadded[i] ^ 0x36
    opad[i] = keyPadded[i] ^ 0x5c
  }
  const inner = hexToBytes(sm3(bytesToHex(concatBytes(ipad, msgBytes))))
  return hexToBytes(sm3(bytesToHex(concatBytes(opad, inner))))
}

/* ----------------------------------- VEK ----------------------------------- */

export function generateVek() {
  // 384-bit 材料：32B AES + 16B SM4（PRD §3.2 / §5.15）
  return randomBytes(48)
}

export function splitVek(vekMaterial) {
  return { kAes: vekMaterial.slice(0, 32), kSm4: vekMaterial.slice(32, 48) }
}

/* --------------------------- 条目密文（两级 AEAD） --------------------------- */

/**
 * 加密单个条目明文对象。
 * 返回结构化密文负载：{ v, aesNonce, sm4Nonce, ct, sm4Tag }（均 base64）。
 */
export async function encryptEntry(plainObj, vekMaterial) {
  const { kAes, kSm4 } = splitVek(vekMaterial)
  const pt = utf8ToBytes(JSON.stringify(plainObj))
  const aesNonce = randomBytes(12)
  const layer1 = await aesGcmEncrypt(pt, kAes, aesNonce) // 含 16 字节 GCM 标签
  const sm4Nonce = randomBytes(16)
  const layer2 = sm4Ctr(bytesToHex(kSm4), sm4Nonce, layer1)
  const tag = hmacSm3(kSm4, concatBytes(sm4Nonce, layer2))
  console.log('[crypto] encryptEntry => ptLen=', pt.length, 'layer1Len=', layer1.length, 'ctLen=', layer2.length, 'tagLen=', tag.length)
  return {
    v: 1,
    aesNonce: bytesToB64(aesNonce),
    sm4Nonce: bytesToB64(sm4Nonce),
    ct: bytesToB64(layer2),
    sm4Tag: bytesToB64(tag),
  }
}

/** 解密条目密文，校验两级认证标签；任一失败即抛出（防篡改 / 密钥错误）。 */
export async function decryptEntry(payload, vekMaterial) {
  if (!payload || payload.v !== 1) throw new Error('不支持的密文版本')
  const { kAes, kSm4 } = splitVek(vekMaterial)
  const sm4Nonce = b64ToBytes(payload.sm4Nonce)
  const layer2 = b64ToBytes(payload.ct)
  const expected = hmacSm3(kSm4, concatBytes(sm4Nonce, layer2))
  const provided = b64ToBytes(payload.sm4Tag)
  if (!constantTimeEqual(expected, provided)) {
    console.error('[crypto] decryptEntry => SM4 标签校验失败！sm4NonceLen=', sm4Nonce.length, 'ctLen=', layer2.length, 'tagLen=', provided.length)
    throw new Error('SM4 认证标签校验失败（疑似密文被篡改）')
  }
  const layer1 = sm4Ctr(bytesToHex(kSm4), sm4Nonce, layer2)
  const aesNonce = b64ToBytes(payload.aesNonce)
  let pt
  try {
    pt = await aesGcmDecrypt(layer1, kAes, aesNonce)
  } catch (e) {
    console.error('[crypto] decryptEntry => AES-GCM 解密失败！layer1Len=', layer1.length, 'aesNonceLen=', aesNonce.length)
    throw new Error('AES-GCM 解密失败（密钥错误或密文损坏）')
  }
  console.log('[crypto] decryptEntry => 成功, ctLen=', layer2.length)
  return JSON.parse(bytesToUtf8(pt))
}

/* ------------------------------ KEK / 主密码校验 ----------------------------- */

/** 支持的 KDF 类型。 */
export const KDF = { PBKDF2: 'pbkdf2', ARGON2ID: 'argon2id' }

/** PBKDF2 默认迭代数（仅用于无 KDF 标记的旧保险库向后兼容）。 */
const PBKDF2_DEFAULT_ITER = 120000

/**
 * 选取默认 KDF 参数。
 *
 * 注意：原本默认使用 Argon2id（32MB 内存 + 自适应迭代），但在 uni-app 的 App（app-plus）
 * 原生 JS 引擎里，Argon2id 的 32MB 大数组分配/计算不稳定，可能出现 setup 与 unlock
 * 两次派生结果不一致 -> verifier 校验失败 -> "主密码错误"。
 * 因此默认改用 PBKDF2-SHA256（120000 次迭代），它在所有平台上行为完全一致。
 * Argon2id 函数保留，可由测试或未来原生加密桥显式传入使用。
 * @returns {{kdf:string, iterations:number}}
 */
export function selectKdfParams() {
  return { kdf: KDF.PBKDF2, iterations: PBKDF2_DEFAULT_ITER }
}

/**
 * 由主密码派生 KEK（封装 VEK 的密钥）。
 * - PBKDF2-SHA256（默认，H5/浏览器走 WebCrypto，App 与纯 JS 环境走 @noble/hashes，
 *   结果一致且跨平台行为可复现）
 * - Argon2id（高成本抗暴力破解，PRD §5.11 / §6；但 App 原生引擎大内存不可靠，不作为默认）
 * @param {string} password
 * @param {Uint8Array} saltBytes
 * @param {{kdf?:string, iterations?:number, m?:number, p?:number, t?:number}} [opts]
 */
export async function deriveKek(password, saltBytes, opts = { kdf: KDF.PBKDF2, iterations: PBKDF2_DEFAULT_ITER }) {
  // password 可以是 string 或 Uint8Array（如恢复种子）；
  // Uint8Array 直接使用原始字节，string 走 UTF-8 编码。
  const pwBytes = typeof password === 'string' ? utf8ToBytes(password) : password
  const kdf = opts.kdf || KDF.PBKDF2
  if (kdf === KDF.ARGON2ID) {
    const m = opts.m || 32768
    const p = opts.p || 1
    const t = opts.t || 3
    console.log('[crypto] deriveKek => kdf=argon2id m=', m, 'p=', p, 't=', t, 'pwLen=', pwBytes.length, 'saltLen=', saltBytes ? saltBytes.length : 'null')
    return argon2id(pwBytes, saltBytes, { p, m, t, length: 32 })
  }
  // PBKDF2（WebCrypto 或 noble）
  const iter = opts.iterations || PBKDF2_DEFAULT_ITER
  // F-16 修复：App 原生引擎的 WebCrypto PBKDF2 在部分 Android 设备上结果不稳定
  // 或返回不一致的派生结果，导致 setup 与 unlock 的 verifier 不匹配。
  // 因此 App 端强制使用 @noble/hashes 纯 JS 实现；H5/浏览器仍优先使用 WebCrypto。
  if (!isAppRuntime() && hasWebCrypto()) {
    console.log('[crypto] deriveKek => 走 WebCrypto PBKDF2, iter=', iter, 'pwLen=', pwBytes.length, 'saltLen=', saltBytes ? saltBytes.length : 'null', 'isAppRuntime=', isAppRuntime(), 'hasWebCrypto=', hasWebCrypto())
    const imported = await globalThis.crypto.subtle.importKey('raw', pwBytes, 'PBKDF2', false, ['deriveBits'])
    const bits = await globalThis.crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt: saltBytes, iterations: iter },
      imported,
      256
    )
    return new Uint8Array(bits)
  }
  console.log('[crypto] deriveKek => 走 noble PBKDF2, iter=', iter, 'pwLen=', pwBytes.length, 'saltLen=', saltBytes ? saltBytes.length : 'null', 'isAppRuntime=', isAppRuntime(), 'hasWebCrypto=', hasWebCrypto())
  return pbkdf2(nobleSha256, pwBytes, saltBytes, { c: iter, dkLen: 32 })
}

/** 由 KEK 直接生成主密码校验值（避免重复 KDF）。 */
export function verifierFromKek(kek) {
  return bytesToB64(hmacSm3(kek, utf8ToBytes('master-password-verifier')))
}

/** 主密码校验值：不落盘明文，仅存 verifier 用于解锁时一致性比对（PRD §5.11）。 */
export async function deriveVerifier(password, saltBytes, opts) {
  const kek = await deriveKek(password, saltBytes, opts)
  const v = verifierFromKek(kek)
  console.log('[crypto] deriveVerifier =>', v)
  return v
}

/**
 * 单次 KDF 同时完成「派生 KEK」与「校验主密码」（F-10：避免 unlock 双次 KDF）。
 * @returns {{kek:Uint8Array, ok:boolean}}
 */
export async function verifyMasterPasswordAndDerive(password, saltBytes, verifier, opts) {
  const kek = await deriveKek(password, saltBytes, opts)
  const computed = verifierFromKek(kek)
  // F-17 诊断：定位 setup 与 unlock 的 verifier 不匹配根因（密码字节 / 盐 / 存储回环）
  console.log(
    '[crypto] verifyMasterPasswordAndDerive =>',
    'pwLen=', password == null ? 'null' : password.length,
    'pwHex=', password == null ? 'null' : bytesToHex(utf8ToBytes(password)),
    'saltLen=', saltBytes == null ? 'null' : saltBytes.length,
    'saltHex=', saltBytes == null ? 'null' : bytesToHex(saltBytes),
    'computedVerifier=', computed,
    'storedVerifier=', verifier,
    'match=', computed === verifier
  )
  return { kek, ok: constantTimeEqual(b64ToBytes(computed), b64ToBytes(verifier)) }
}

export async function verifyMasterPassword(password, saltBytes, verifier, opts) {
  const { ok } = await verifyMasterPasswordAndDerive(password, saltBytes, verifier, opts)
  return ok
}

/* ----------------------------- VEK 封装 / 解封 ----------------------------- */

export async function wrapVek(vekMaterial, kek) {
  const nonce = randomBytes(12)
  const ct = await aesGcmEncrypt(vekMaterial, kek, nonce)
  console.log('[crypto] wrapVek => vekLen=', vekMaterial.length, 'nonceLen=', nonce.length, 'ctLen=', ct.length)
  return { wrapped: bytesToB64(ct), nonce: bytesToB64(nonce) }
}

export async function unwrapVek(wrappedObj, kek) {
  const ct = b64ToBytes(wrappedObj.wrapped)
  const nonce = b64ToBytes(wrappedObj.nonce)
  try {
    const out = await aesGcmDecrypt(ct, kek, nonce)
    console.log('[crypto] unwrapVek => 成功, ctLen=', ct.length, 'vekLen=', out.length)
    return out
  } catch (e) {
    console.error('[crypto] unwrapVek => 失败！ctLen=', ct.length, 'nonceLen=', nonce.length, 'msg=', e.message)
    throw e
  }
}

/**
 * 由任意长度材料（如 48 字节 VEK）派生 32 字节 AES-256 密钥（SM3-based 简化 KDF），
 * 用于以 VEK 为根密钥封装/解封从属敏感数据（SM2 私钥、恢复种子）。
 * 注意：AES-GCM 要求 32 字节密钥，VEK 本身为 48 字节，故需派生。
 */
function deriveAesKey(material, label) {
  const labelBytes = getEncoder().encode(label)
  const buf = new Uint8Array(material.length + labelBytes.length)
  buf.set(material, 0)
  buf.set(labelBytes, material.length)
  return hexToBytes(sm3(bytesToHex(buf)))
}

export async function wrapWithVek(dataBytes, vekMaterial) {
  const k = deriveAesKey(vekMaterial, 'vek-wrap')
  const nonce = randomBytes(12)
  const ct = await aesGcmEncrypt(dataBytes, k, nonce)
  console.log('[crypto] wrapWithVek => dataLen=', dataBytes.length, 'ctLen=', ct.length)
  return { wrapped: bytesToB64(ct), nonce: bytesToB64(nonce) }
}

export async function unwrapWithVek(wrappedObj, vekMaterial) {
  const k = deriveAesKey(vekMaterial, 'vek-wrap')
  const ct = b64ToBytes(wrappedObj.wrapped)
  const nonce = b64ToBytes(wrappedObj.nonce)
  try {
    const out = await aesGcmDecrypt(ct, k, nonce)
    console.log('[crypto] unwrapWithVek => 成功, dataLen=', out.length)
    return out
  } catch (e) {
    console.error('[crypto] unwrapWithVek => 失败！ctLen=', ct.length, 'msg=', e.message)
    throw e
  }
}

/* --------------------------- 密码指纹（重复检测） --------------------------- */

/**
 * 确定性密码指纹：KEK 派生的 HMAC-SM3(密码)。
 * 相同明文密码 → 相同指纹；用于重复密码检测（§5.24），不比对密文（独立 nonce 使密文不同）。
 */
export function passwordFingerprint(plainPassword, kek) {
  return bytesToB64(hmacSm3(kek, utf8ToBytes('fp:' + plainPassword)))
}

/* ------------------------------ SM2 信封加密 ------------------------------ */

export function generateSm2KeyPair() {
  return sm2.generateKeyPairHex()
}

/**
 * 对保险库快照做 SM2 信封加密：随机 TransportKey 对称加密快照，再用 SM2 公钥加密 TransportKey。
 * 注：生产环境 SM2 私钥由主密码确定性派生（PRD §5.16），此处提供标准随机密钥对用于结构与测试；
 *     确定性派生需原生库支持「由私钥反推公钥」，sm-crypto 未直接暴露，已在文档标注。
 */
export async function envelopeEncrypt(snapshotBytes, publicKeyHex) {
  const transportKey = randomBytes(32)
  const nonce = randomBytes(12)
  const encSnapshot = await aesGcmEncrypt(snapshotBytes, transportKey, nonce)
  const encTransportKey = sm2.doEncrypt(bytesToHex(transportKey), publicKeyHex, { hash: true })
  return {
    encTransportKey,
    encSnapshot: bytesToB64(encSnapshot),
    encSnapshotNonce: bytesToB64(nonce),
  }
}

export async function envelopeDecrypt(env, privateKeyHex) {
  const transportKeyHex = sm2.doDecrypt(env.encTransportKey, privateKeyHex, { hash: true })
  const transportKey = hexToBytes(transportKeyHex)
  const encSnapshot = b64ToBytes(env.encSnapshot)
  const nonce = b64ToBytes(env.encSnapshotNonce)
  return aesGcmDecrypt(encSnapshot, transportKey, nonce)
}
