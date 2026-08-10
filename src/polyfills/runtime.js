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
 * runtime.js — App（app-plus / 原生引擎）运行时垫片
 *
 * 问题背景：
 *  uni-app 的 App 原生 JS 引擎（Android V8 / iOS JSCore）不像浏览器/H5 那样提供全部 Web 标准全局对象。
 *  本项目依赖的 @noble/hashes、@noble/ciphers、sm-crypto 以及 core/crypto.js 会直接使用
 *  TextEncoder / TextDecoder / btoa / atob / crypto.getRandomValues，
 *  这些在 App 运行时里缺失，导致「运行到 App 基座」启动即白屏（TextEncoder is not defined）或解锁时报
 *  「缺少安全随机数源」。
 *
 * 作用：在 main.js 最顶部 import 本文件，确保其先于 core/crypto.js 等模块被求值，
 *  从而在任意依赖方执行前把缺失的全局补齐。
 *
 * 安全说明：随机数垫片使用 Android 原生 java.security.SecureRandom（真·CSPRNG），
 *  绝不退化到 Math.random，保留 core/crypto.js 的 fail-secure 设计。
 */

// App 原生运行时的全局对象需要通过 uni.requireGlobal() 获取；
// H5/浏览器则直接使用 globalThis / self / window（兼容 Worker/Node/this 兜底）。
const __g = (() => {
  if (typeof uni !== 'undefined' && uni && typeof uni.requireGlobal === 'function') {
    try {
      return uni.requireGlobal()
    } catch (e) {
      /* uni.requireGlobal() 失败时回退 */
    }
  }
  if (typeof globalThis !== 'undefined') return globalThis
  if (typeof self !== 'undefined') return self
  if (typeof window !== 'undefined') return window
  return this
})()

// 同时写到 uni.requireGlobal() 返回的真实全局与 globalThis 自身（若两者不同），
// 避免某些 App 运行时下全局对象与 globalThis 不一致导致垫片失效。
function installGlobal(name, value) {
  try {
    __g[name] = value
  } catch (e) {
    /* 忽略只读全局对象 */
  }
  try {
    if (typeof globalThis !== 'undefined' && globalThis !== __g) {
      globalThis[name] = value
    }
  } catch (e) {
    /* 忽略只读全局对象 */
  }
}

/* ----------------------------- TextEncoder / TextDecoder ----------------------------- */

function utf8Encode(str) {
  const out = []
  for (let i = 0; i < str.length; i++) {
    let code = str.charCodeAt(i)
    if (code < 0x80) {
      out.push(code)
    } else if (code < 0x800) {
      out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f))
    } else if (code >= 0xd800 && code <= 0xdbff) {
      // 高代理项，必须后跟低代理项
      const hi = code
      const lo = str.charCodeAt(++i)
      code = 0x10000 + ((hi - 0xd800) << 10) + (lo - 0xdc00)
      out.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      )
    } else {
      out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f))
    }
  }
  return new Uint8Array(out)
}

function utf8Decode(bytes) {
  let str = ''
  let i = 0
  while (i < bytes.length) {
    const b = bytes[i++]
    if (b < 0x80) {
      str += String.fromCharCode(b)
    } else if (b >= 0xc0 && b < 0xe0) {
      const b2 = bytes[i++]
      str += String.fromCharCode(((b & 0x1f) << 6) | (b2 & 0x3f))
    } else if (b >= 0xe0 && b < 0xf0) {
      const b2 = bytes[i++]
      const b3 = bytes[i++]
      str += String.fromCharCode(((b & 0x0f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f))
    } else {
      const b2 = bytes[i++]
      const b3 = bytes[i++]
      const b4 = bytes[i++]
      let cp = ((b & 0x07) << 18) | ((b2 & 0x3f) << 12) | ((b3 & 0x3f) << 6) | (b4 & 0x3f)
      cp -= 0x10000
      str += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff))
    }
  }
  return str
}

if (typeof __g.TextEncoder === 'undefined') {
  installGlobal('TextEncoder', class {
    encode(str) {
      return utf8Encode(str == null ? '' : String(str))
    }
  })
}
if (typeof __g.TextDecoder === 'undefined') {
  installGlobal('TextDecoder', class {
    decode(bytes) {
      if (!bytes) return ''
      // 兼容 Uint8Array / ArrayBuffer
      const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
      return utf8Decode(arr)
    }
  })
}

/* ----------------------------- btoa / atob ----------------------------- */

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

function btoaPolyfill(bin) {
  let out = ''
  for (let i = 0; i < bin.length; i += 3) {
    const c1 = bin.charCodeAt(i) & 0xff
    const c2 = i + 1 < bin.length ? bin.charCodeAt(i + 1) & 0xff : 0
    const c3 = i + 2 < bin.length ? bin.charCodeAt(i + 2) & 0xff : 0
    const e1 = c1 >> 2
    const e2 = ((c1 & 3) << 4) | (c2 >> 4)
    const e3 = ((c2 & 15) << 2) | (c3 >> 6)
    const e4 = c3 & 63
    out += B64[e1] + B64[e2]
    out += i + 1 < bin.length ? B64[e3] : '='
    out += i + 2 < bin.length ? B64[e4] : '='
  }
  return out
}

function atobPolyfill(b64) {
  // F-18 修复：原实现用 replace(/[^A-Za-z0-9+/]/g,'') 把 base64 的 '=' 填充符一并剔除，
  // 导致 16 字节盐（24 字符 base64 含 '=='）被当成 22 个有效字符、按每 4 字符=3 字节解码成 18 字节
  // （末尾多 2 个 0 字节）。setup 用原始 16 字节盐、unlock 用损坏的 18 字节盐 -> KEK 不一致 -> 主密码校验失败。
  // 修复：仅剔除空白等非 base64 字符，保留 '='，并在解码循环中正确识别填充（'-1' 表示无对应字节）。
  const s = String(b64).replace(/[^A-Za-z0-9+/=]/g, '')
  let out = ''
  for (let i = 0; i < s.length; i += 4) {
    const a = s.charAt(i)
    const b = s.charAt(i + 1)
    const c = s.charAt(i + 2)
    const d = s.charAt(i + 3)
    const e1 = B64.indexOf(a)
    const e2 = B64.indexOf(b)
    // '=' 或越界 -> -1，表示该位置无对应字节（base64 填充）
    const e3 = c === '=' || c === '' ? -1 : B64.indexOf(c)
    const e4 = d === '=' || d === '' ? -1 : B64.indexOf(d)
    const c1 = (e1 << 2) | (e2 >> 4)
    const c2 = ((e2 & 15) << 4) | (e3 >> 2)
    const c3 = ((e3 & 3) << 6) | e4
    out += String.fromCharCode(c1)
    if (e3 !== -1) out += String.fromCharCode(c2)
    if (e4 !== -1) out += String.fromCharCode(c3)
  }
  return out
}

if (typeof __g.btoa === 'undefined') installGlobal('btoa', btoaPolyfill)
if (typeof __g.atob === 'undefined') installGlobal('atob', atobPolyfill)

/* ----------------------------- crypto.getRandomValues ----------------------------- */

/**
 * 使用 Android 原生 java.security.SecureRandom 生成真·CSPRNG 字节。
 * 通过 plus.android 调用；每次 nextInt() 取低 8 位得到一个随机字节，避免构造 Java byte[] 的兼容问题。
 * 失败时返回 null（由调用方决定降级策略）。
 */
function nativeRandomBytes(n) {
  if (typeof plus === 'undefined') return null
  try {
    if (plus.os && plus.os.name === 'Android') {
      const SecureRandom = plus.android.importClass('java.security.SecureRandom')
      const sr = new SecureRandom()
      const out = new Uint8Array(n)
      for (let i = 0; i < n; i++) out[i] = sr.nextInt() & 0xff
      return out
    }
  } catch (e) {
    console.warn('[runtime-polyfill] 原生 SecureRandom 获取失败：', e)
  }
  return null
}

if (typeof __g.crypto === 'undefined' || !__g.crypto.getRandomValues) {
  const c = (typeof __g.crypto !== 'undefined' && __g.crypto) || {}
  c.getRandomValues = function (arr) {
    const bytes = nativeRandomBytes(arr.length)
    if (!bytes) {
      throw new Error(
        '[runtime-polyfill] 无法获取安全随机数（App 运行时缺少 crypto.getRandomValues，' +
          '且原生 SecureRandom 不可用）。非 H5 生产环境请按 PRD §7 注入原生加密桥。'
      )
    }
    arr.set(bytes)
    return arr
  }
  installGlobal('crypto', c)
}
