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
 * secureStore.js — 安全存储抽象层（修复 PRD §9 P1）
 *
 * 公开 API（异步，Promise 风格）：
 *   secureStore.getItem(key)        → Promise<string|null>
 *   secureStore.setItem(key, value) → Promise<void>
 *   secureStore.removeItem(key)     → Promise<void>
 *   secureStore.hasItem(key)        → Promise<boolean>
 * 同步 API（仅做存在性探测；用于锁屏页快速判断，避免 await 阻塞 onShow）：
 *   secureStore.hasItemSync(key)    → boolean
 *   secureStore.backendName         → string（'encrypted' / 'native' / 'plain-legacy'）
 *   secureStore.clearAll()          → Promise<void>（重置保险库时调用）
 *
 * 后端策略（按优先级懒加载）：
 *   1. 未来原生后端（Android Keystore / iOS Keychain）——尚未实现，留接口 createNativeBackend
 *   2. encryptedBackend（AES-GCM + 3 片段 XOR 拆分 + vaultId 绑定）—— 当前默认
 *   3. 读取阶段如果发现遗留的 `pm_biometric_encrypted` 明文，自动迁移到 encrypted
 *      后端并清除旧 key；老调用方无需任何迁移代码
 *
 * 设计原则：
 *   - 调用方（biometric.js / lock.vue / entryService.js）只依赖本文件；换后端
 *     不改任何调用方代码
 *   - 任何 decrypt 失败 / 片段缺失 / vault 绑定不符都返回 null 而非抛错，
 *     调用方按"未配置"语义处理
 *   - 残余风险与方案选择见 PRD §9 P1
 */

import { createEncryptedBackend, defaultUniStorage } from './encryptedBackend.js'
import { dbg, dbgErr } from './debug.js'

/* ---------------- 旧明文迁移（一次性） ---------------- */

const LEGACY_KEY = 'pm_biometric_encrypted'
const LOGICAL_MASTER = 'masterPwd'

/**
 * 如果检测到老版本明文 `pm_biometric_encrypted`，自动迁移到 encrypted 后端。
 * 仅在 secureStore 第一次被使用时触发一次。
 */
function migrateLegacyPlaintext(storage, backend) {
  try {
    const plain = storage.getSync(LEGACY_KEY)
    if (!plain) return // 没遗留，无需迁移
    // 先写后端（异步）
    // 复用 setItem 会触发 ensureMeta，等同于初始化
    return backend.setItem(LOGICAL_MASTER, String(plain)).then(
      () => {
        storage.removeSync(LEGACY_KEY)
        dbg('secureStore', '已迁移 pm_biometric_encrypted → encrypted backend')
      },
      (e) => {
        // 迁移失败保留旧 key，下一次再试
        dbgErr('secureStore', '旧明文迁移失败：', e.message)
      }
    )
  } catch (e) {
    dbgErr('secureStore', '迁移检测失败：', e.message)
  }
}

/* ---------------- 单例 + 懒加载 ---------------- */

let _backend = null
let _storage = null
let _migrationPromise = null

function ensureBackend() {
  if (_backend) return _backend
  _storage = defaultUniStorage()
  _backend = createEncryptedBackend(_storage)
  dbg('secureStore', '后端初始化完成，backend=', _backend.backendName)
  return _backend
}

/**
 * 同步接口：仅做存在性检查，不触发任何解密 / IO 外的副作用。
 * 锁屏页 onShow 在未解锁时调用，靠此快速判断是否展示「生物识别」按钮。
 */
function hasItemSync(key) {
  try {
    if (!_backend) {
      // 第一次同步访问：先确保后端已建好（ensureMeta 是同步的，仅 setItem/getItem 异步）
      ensureBackend()
    }
    return _backend.hasItemSync(key)
  } catch (e) {
    dbgErr('secureStore', 'hasItemSync 异常：', e.message)
    return false
  }
}

async function getItem(key) {
  const backend = ensureBackend()
  if (!_migrationPromise) {
    _migrationPromise = migrateLegacyPlaintext(_storage, backend)
  }
  // 让迁移有机会完成（不阻塞太久；迁移失败也不影响 getItem 自身）
  try {
    await _migrationPromise
  } catch (_) {
    /* migration best-effort */
  }
  return backend.getItem(key)
}

async function setItem(key, value) {
  const backend = ensureBackend()
  if (!_migrationPromise) {
    _migrationPromise = migrateLegacyPlaintext(_storage, backend)
  }
  // setItem 前先确保迁移完成（避免迁移与新写入竞态把后端元数据搞乱）
  try {
    await _migrationPromise
  } catch (_) {
    /* ignore */
  }
  return backend.setItem(key, value)
}

async function removeItem(key) {
  const backend = ensureBackend()
  return backend.removeItem(key)
}

async function hasItem(key) {
  const backend = ensureBackend()
  if (backend.hasItemSync(key)) return true
  // 兜底：hasItemSync 只看 meta，如果条目被破坏，getItem 也会返回 null
  const v = await backend.getItem(key)
  return v !== null && v !== undefined
}

async function clearAll() {
  const backend = ensureBackend()
  await backend.clearAll()
  // 顺手把旧明文 key 也清掉（保险库重置场景）
  try {
    _storage.removeSync(LEGACY_KEY)
  } catch (_) {
    /* ignore */
  }
}

function getBackendName() {
  try {
    return ensureBackend().backendName
  } catch (_) {
    return 'uninitialized'
  }
}

/**
 * 测试钩子：注入自定义 storage（用于单元测试）。
 * 生产代码请勿调用。
 */
export function __setStorageForTest(storage) {
  _storage = storage
  _backend = createEncryptedBackend(storage)
  _migrationPromise = null
}

export const secureStore = {
  getItem,
  setItem,
  removeItem,
  hasItem,
  hasItemSync,
  clearAll,
  get backendName() {
    return getBackendName()
  },
}
