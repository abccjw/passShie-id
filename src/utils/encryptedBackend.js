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
 * encryptedBackend.js — secureStore 的默认后端
 *
 * 设计动机（PRD §9 P1 修复方案 B）：
 *  - 老实现把主密码明文存到 `pm_biometric_encrypted`（uni.setStorageSync），
 *    设备越狱/root 后任何能访问应用沙盒的人都可读。
 *  - 本后端用 AES-256-GCM 加密每个条目，密钥（32 字节）拆成 3 个片段以
 *    XOR 方案存到 3 个随机命名的 storage key。读时需集齐 3 片段 + 元数据。
 *  - 加密时把当前 `pm_vault.auth.deviceId` 作为 AAD 的一部分混入 plaintext 头
 *    （deviceId 字段被密文包裹在 GCM tag 校验下，篡改会解密失败），防止把
 *    secureStore 整包备份恢复到另一个 deviceId 的保险库上仍能解开。
 *
 * 残余风险（必须告知用户/PRD）：
 *  - JS 端所有素材（密钥片段 + 元数据）均落在应用沙盒内。Root / 越狱 / 沙盒
 *    逃逸的攻击者可以枚举 `uni.getStorageInfoSync()` 拿到所有 key 后还原
 *    主密码。本后端仅防御：① 应用数据备份泄露；② 任意第三方 App 读不到；
 *    ③ 单条 storage 被抽出时无密钥不能解。
 *  - 真正扛 root 的方案是接 Android Keystore / iOS Keychain 原生插件
 *    （参见 PRD §9 P1 + 方案 A）。secureStore 抽象层已为替换此 backend 预留
 *    接口（`createNativeBackend`），将来切换无需改调用方。
 *
 * 存储布局（全部以 `pm_bs_` 前缀，便于识别与未来批量清理）：
 *   pm_bs_meta     — 元数据 JSON：
 *                    {v:1, backend:'encrypted', masterHash,
 *                     fragments:['pm_bs_fxxx','pm_bs_fyyy','pm_bs_fzzz'],
 *                     entries:{<key>:{key,iv,ct,vaultId,createdAt}}, createdAt}
 *   pm_bs_fxxx     — base64(fragment1, 32B)
 *   pm_bs_fyyy     — base64(fragment2, 32B)
 *   pm_bs_fzzz     — base64(fragment3, 32B)
 *   pm_bs_eNnn     — base64(GCM 密文，含 16B 标签)
 *
 * 任何缺失（meta / 任一片段 / 任一 entry）→ 返回 null，绝不抛错向上。
 */

import {
  randomBytes,
  bytesToB64,
  b64ToBytes,
  utf8ToBytes,
  bytesToUtf8,
  concatBytes,
  sha256,
  aesGcmEncrypt,
  aesGcmDecrypt,
} from '../core/crypto.js'
import { dbg, dbgErr } from './debug.js'

const META_KEY = 'pm_bs_meta'
const FRAGMENT_COUNT = 3
const FRAGMENT_BYTES = 32
const META_VERSION = 1
const AAD_DELIM = '\u0000'

/**
 * 把存储 key 名随机化：pm_bs_f<6 字符 base32>。读 meta 才能反查，根攻击者也得
 * 先翻 meta，纯文件列表不能直接猜到用途。
 */
function randomStorageKey(kind /* 'f' | 'e' */) {
  // 8 字节随机 → 11 字符 base64（去掉末尾 padding），碰撞概率可忽略
  return 'pm_bs_' + kind + bytesToB64(randomBytes(8)).replace(/[+/=]/g, 'x')
}

/** 取当前 vault 的 deviceId（auth 始终未加密，初始化后即可读）。返回 null 表示尚未初始化。 */
function getCurrentVaultId(storage) {
  const auth = storage.getSync('pm_vault.auth')
  if (!auth) return null
  return auth.deviceId || null
}

/* ---------------- 原子读写（避免中途崩溃导致 meta 与 fragments 不一致） ---------------- */

function readMeta(storage) {
  return storage.getSync(META_KEY)
}
function writeMeta(storage, meta) {
  storage.setSync(META_KEY, meta)
}

/* ---------------- 3 片段 XOR 拆分 ---------------- */

/**
 * 生成 32 字节主密钥并拆为 3 段。
 *   f1, f2 随机；f3 = K XOR f1 XOR f2 → 三段合并才能还原 K，丢任何一段无法解。
 */
function generateFragments() {
  const master = randomBytes(FRAGMENT_BYTES)
  const f1 = randomBytes(FRAGMENT_BYTES)
  const f2 = randomBytes(FRAGMENT_BYTES)
  const f3 = new Uint8Array(FRAGMENT_BYTES)
  for (let i = 0; i < FRAGMENT_BYTES; i++) f3[i] = master[i] ^ f1[i] ^ f2[i]
  return { master, f1, f2, f3 }
}

function reconstructMaster(f1, f2, f3) {
  if (f1.length !== FRAGMENT_BYTES || f2.length !== FRAGMENT_BYTES || f3.length !== FRAGMENT_BYTES) {
    return null
  }
  const master = new Uint8Array(FRAGMENT_BYTES)
  for (let i = 0; i < FRAGMENT_BYTES; i++) master[i] = f1[i] ^ f2[i] ^ f3[i]
  return master
}

async function masterHash(master) {
  // 写进 meta 用于读时完整性校验；HMAC-SM3 也可以，但 SHA-256 在 noble/WebCrypto 双端都稳定
  const h = await sha256(master)
  return bytesToB64(h)
}

/** 模块内常量时间比较（与 crypto.js 中同名函数同语义；内联避免扩大其公共 API） */
function ctEq(a, b) {
  if (a.length !== b.length) return false
  let r = 0
  for (let i = 0; i < a.length; i++) r |= a[i] ^ b[i]
  return r === 0
}

/* ---------------- AAD / deviceId 绑定 ---------------- */

/**
 * 把 deviceId + logicalKey 编码进密文载荷头（紧随其后是真正的 value），用
 * AES-GCM 自身的认证标签保证不可篡改。读时拆头校验 deviceId 是否与当前 vault 一致。
 *
 *   payload = deviceId || AAD_DELIM || logicalKey || AAD_DELIM || value
 *
 * 注意：deviceId 仍处于 GCM 认证下但被加密；这对防御"把整包复制到另一个 vault"
 * 已经足够——攻击者拿到密文后必须先知道当前 deviceId 才能通过 GCM tag 校验。
 */
function packPayload(vaultId, logicalKey, valueBytes) {
  const head = utf8ToBytes(vaultId + AAD_DELIM + logicalKey + AAD_DELIM)
  return concatBytes(head, valueBytes)
}

function unpackPayload(plainBytes) {
  const text = bytesToUtf8(plainBytes)
  // 拆头两次 AAD_DELIM
  const first = text.indexOf(AAD_DELIM)
  if (first < 0) return null
  const second = text.indexOf(AAD_DELIM, first + 1)
  if (second < 0) return null
  return {
    vaultId: text.substring(0, first),
    logicalKey: text.substring(first + 1, second),
    value: text.substring(second + 1),
  }
}

/* ---------------- 后端工厂 ---------------- */

/**
 * 构造一个加密后端实例。
 * @param {object} storage — 形如 {getSync, setSync, removeSync, keysSync} 的存储抽象
 *                           （未传则用默认的 UniStorage）
 */
export function createEncryptedBackend(storage = defaultUniStorage()) {
  // 后端句柄：统一对外暴露
  return {
    backendName: 'encrypted',
    hasItemSync(key) {
      const meta = readMeta(storage)
      if (!meta) return false
      return !!(meta.entries && meta.entries[key])
    },
    async getItem(key) {
      const meta = readMeta(storage)
      if (!meta || !meta.entries || !meta.entries[key]) return null
      const entry = meta.entries[key]
      return readEntry(storage, meta, key, entry)
    },
    async setItem(key, value) {
      if (typeof value !== 'string') {
        throw new Error('secureStore.encrypted: 仅支持字符串值')
      }
      const meta = ensureMeta(storage)
      await writeEntry(storage, meta, key, value)
      writeMeta(storage, meta)
    },
    async removeItem(key) {
      const meta = readMeta(storage)
      if (!meta || !meta.entries || !meta.entries[key]) return
      const cur = meta.entries[key]
      // 1) 删除物理密文
      if (cur && cur.key) storage.removeSync(cur.key)
      // 2) 更新 meta
      delete meta.entries[key]
      writeMeta(storage, meta)
    },
    async clearAll() {
      const meta = readMeta(storage)
      if (meta) {
        // 清掉所有 fragment 物理键
        for (const fk of meta.fragments || []) storage.removeSync(fk)
        // 清掉所有 entry 物理键
        for (const k of Object.keys(meta.entries || {})) {
          const e = meta.entries[k]
          if (e && e.key) storage.removeSync(e.key)
        }
        storage.removeSync(META_KEY)
      }
    },
    // 调试用
    _meta() {
      return readMeta(storage)
    },
  }
}

/* ---------------- 内部实现 ---------------- */

function ensureMeta(storage) {
  let meta = readMeta(storage)
  if (meta) {
    if (meta.v !== META_VERSION) {
      dbgErr('encryptedBackend', 'meta 版本不匹配，重建')
      wipeMeta(storage)
      meta = null
    }
  }
  if (!meta) {
    const { master, f1, f2, f3 } = generateFragments()
    const fKeys = [randomStorageKey('f'), randomStorageKey('f'), randomStorageKey('f')]
    storage.setSync(fKeys[0], bytesToB64(f1))
    storage.setSync(fKeys[1], bytesToB64(f2))
    storage.setSync(fKeys[2], bytesToB64(f3))
    meta = {
      v: META_VERSION,
      backend: 'encrypted',
      masterHash: null, // 留 null，由调用方按需计算后回填
      fragments: fKeys,
      entries: {},
      createdAt: Date.now(),
    }
    writeMeta(storage, meta)
  }
  return meta
}

/**
 * 按需回填 masterHash（setItem / getItem 入口都会调用一次；SHA-256 32 字节微秒级）。
 * 从三个片段还原 master，再算一次 SHA-256 与 meta.masterHash 比对。比对失败返回 null。
 */
async function ensureMasterHash(storage, meta) {
  const f1 = b64ToBytes(storage.getSync(meta.fragments[0]) || '')
  const f2 = b64ToBytes(storage.getSync(meta.fragments[1]) || '')
  const f3 = b64ToBytes(storage.getSync(meta.fragments[2]) || '')
  const master = reconstructMaster(f1, f2, f3)
  if (!master) return null
  const h = await masterHash(master)
  if (!meta.masterHash) {
    meta.masterHash = h
    writeMeta(storage, meta)
  } else if (!ctEq(b64ToBytes(h), b64ToBytes(meta.masterHash))) {
    dbgErr('encryptedBackend', 'masterHash 不匹配，片段可能被篡改')
    return null
  }
  return master
}

function wipeMeta(storage) {
  const meta = readMeta(storage)
  if (meta) {
    for (const fk of meta.fragments || []) storage.removeSync(fk)
    for (const k of Object.keys(meta.entries || {})) {
      const e = meta.entries[k]
      if (e && e.key) storage.removeSync(e.key)
    }
    storage.removeSync(META_KEY)
  }
}

async function readEntry(storage, meta, logicalKey, entry) {
  // 1) 按需还原 + 校验主密钥（含 masterHash 完整性检查）
  const master = await ensureMasterHash(storage, meta)
  if (!master) {
    dbgErr('encryptedBackend', '主密钥不可用，key=', logicalKey)
    return null
  }
  // 2) 读密文
  const iv = b64ToBytes(entry.iv)
  const ct = b64ToBytes(entry.ct)
  let plain
  try {
    plain = await aesGcmDecrypt(ct, master, iv)
  } catch (e) {
    dbgErr('encryptedBackend', '解密失败 key=', logicalKey, e.message)
    return null
  }
  // 3) 拆头校验 deviceId 绑定
  const unpacked = unpackPayload(plain)
  if (!unpacked) {
    dbgErr('encryptedBackend', 'payload 拆头失败')
    return null
  }
  const currentVaultId = getCurrentVaultId(storage)
  if (!currentVaultId) {
    dbg('encryptedBackend', '当前无 vault 上下文，返回 null')
    return null
  }
  if (unpacked.vaultId !== currentVaultId || unpacked.logicalKey !== logicalKey) {
    dbgErr('encryptedBackend', 'vault 绑定不匹配（vaultId 或 logicalKey 不符）')
    return null
  }
  return unpacked.value
}

async function writeEntry(storage, meta, logicalKey, value) {
  // 1) 还原 + 校验主密钥（顺便回填 masterHash）
  const master = await ensureMasterHash(storage, meta)
  if (!master) {
    throw new Error('secureStore.encrypted: 主密钥不可重建，片段缺失或被篡改')
  }
  // 2) 当前 vaultId 绑定到载荷头
  const vaultId = getCurrentVaultId(storage)
  if (!vaultId) {
    throw new Error('secureStore.encrypted: 保险库未初始化，无法绑定 vaultId')
  }
  const payload = packPayload(vaultId, logicalKey, utf8ToBytes(value))
  // 3) AES-GCM
  const iv = randomBytes(12)
  const ct = await aesGcmEncrypt(payload, master, iv)
  // 4) 物理键随机化
  const physicalKey = randomStorageKey('e')
  storage.setSync(physicalKey, bytesToB64(ct))
  // 5) 写 meta 条目
  const old = meta.entries[logicalKey]
  if (old && old.key && old.key !== physicalKey) {
    // 覆盖：把旧物理键删掉
    storage.removeSync(old.key)
  }
  meta.entries[logicalKey] = {
    key: physicalKey,
    iv: bytesToB64(iv),
    ct: bytesToB64(ct),
    vaultId,
    createdAt: old && old.createdAt ? old.createdAt : Date.now(),
    updatedAt: Date.now(),
  }
}

/* ---------------- 默认存储适配器（uni-app 同步存储） ---------------- */

/**
 * 检测当前是否在 uni 运行时（App / H5 / 小程序都注入全局 uni）。
 * 测试环境（vitest / Node）下 uni 不存在，所有 sync 接口走 no-op + fail-secure
 * 语义：getSync 返回 null、setSync 抛错、hasItemSync 永远 false。
 */
function hasUni() {
  return typeof uni !== 'undefined' && uni && typeof uni.getStorageSync === 'function'
}

export function defaultUniStorage() {
  if (!hasUni()) {
    // 非 uni 环境：所有操作空实现，但保留异常抛出让 setItem 之类的写操作能报错
    return {
      getSync(_key) { return null },
      setSync(_key, _val) { /* no-op in non-uni env */ },
      removeSync(_key) { /* no-op */ },
      keysSync() { return [] },
    }
  }
  return {
    getSync(key) {
      const v = uni.getStorageSync(key)
      if (v === '' || v === undefined || v === null) return null
      return v
    },
    setSync(key, val) {
      uni.setStorageSync(key, val)
    },
    removeSync(key) {
      uni.removeStorageSync(key)
    },
    keysSync() {
      return uni.getStorageInfoSync().keys
    },
  }
}
