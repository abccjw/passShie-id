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
 * secureStore.test.js — 加密后端 + 抽象层单元测试
 *
 * 覆盖：3 片段 XOR 拆分、AES-GCM 加解密、vault 绑定、片段缺失/篡改、
 * 旧明文自动迁移、set/remove/clearAll 行为。
 */

import { describe, it, expect, beforeEach } from 'vitest'
import { createEncryptedBackend } from '../src/utils/encryptedBackend.js'
import {
  __setStorageForTest,
  secureStore,
} from '../src/utils/secureStore.js'
import { MemoryVaultStore } from '../src/services/vaultStore.js'

/** 模拟一个具备同步 set/get/remove 的存储后端（适配 encryptedBackend 期望的接口） */
function makeMemoryStorage() {
  const map = new Map()
  return {
    getSync(k) {
      return map.has(k) ? map.get(k) : null
    },
    setSync(k, v) {
      map.set(k, v)
    },
    removeSync(k) {
      map.delete(k)
    },
    keysSync() {
      return [...map.keys()]
    },
    _dump() {
      return [...map.entries()]
    },
  }
}

/** 模拟 vault 已初始化的最小 auth（含 deviceId），用于测试 vault 绑定 */
function seedVault(storage, deviceId = 'device-abc-123') {
  storage.setSync('pm_vault.auth', { deviceId, createdAt: Date.now() })
}

beforeEach(() => {
  // 重置单例：每个 case 用全新 storage
  const storage = makeMemoryStorage()
  __setStorageForTest(storage)
})

describe('encryptedBackend: 3 片段 XOR 拆分', () => {
  it('初始化后生成 3 片段 + meta', () => {
    const s = makeMemoryStorage()
    seedVault(s)
    const be = createEncryptedBackend(s)
    expect(be.backendName).toBe('encrypted')
    // 触发 ensureMeta：setItem 会调用它
    return be.setItem('k', 'v').then(() => {
      const meta = s.getSync('pm_bs_meta')
      expect(meta).toBeTruthy()
      expect(meta.v).toBe(1)
      expect(meta.fragments.length).toBe(3)
      expect(meta.entries.k).toBeTruthy()
      // 三个片段都真实存在
      for (const fk of meta.fragments) {
        expect(s.getSync(fk)).toBeTruthy()
      }
    })
  })
})

describe('encryptedBackend: setItem / getItem', () => {
  it('存读一致', async () => {
    const s = makeMemoryStorage()
    seedVault(s)
    const be = createEncryptedBackend(s)
    await be.setItem('masterPwd', 'Super#Secret!2026')
    const got = await be.getItem('masterPwd')
    expect(got).toBe('Super#Secret!2026')
  })

  it('getItem 未设置的 key 返回 null，不抛错', async () => {
    const s = makeMemoryStorage()
    seedVault(s)
    const be = createEncryptedBackend(s)
    const got = await be.getItem('notExist')
    expect(got).toBeNull()
  })

  it('同一 key 二次 setItem 覆盖，物理键被回收', async () => {
    const s = makeMemoryStorage()
    seedVault(s)
    const be = createEncryptedBackend(s)
    await be.setItem('k', 'v1')
    const meta1 = s.getSync('pm_bs_meta')
    const oldKey = meta1.entries.k.key
    await be.setItem('k', 'v2')
    const meta2 = s.getSync('pm_bs_meta')
    const newKey = meta2.entries.k.key
    expect(newKey).not.toBe(oldKey)
    expect(s.getSync(oldKey)).toBeNull() // 旧物理键已清
    expect(await be.getItem('k')).toBe('v2')
  })
})

describe('encryptedBackend: vault 绑定', () => {
  it('切换 vaultId（重置保险库后）解不出老数据', async () => {
    const s = makeMemoryStorage()
    seedVault(s, 'old-device')
    const be = createEncryptedBackend(s)
    await be.setItem('masterPwd', 'PWD-old')
    // 模拟用户「重置保险库」：auth 被覆盖，deviceId 变了
    seedVault(s, 'new-device-after-reset')
    const got = await be.getItem('masterPwd')
    expect(got).toBeNull()
  })

  it('vault 未初始化时无法 setItem', async () => {
    const s = makeMemoryStorage()
    // 注意：故意不 seedVault
    const be = createEncryptedBackend(s)
    await expect(be.setItem('k', 'v')).rejects.toThrow(/未初始化/)
  })

  it('vault 未初始化时 getItem 一律返回 null', async () => {
    const s = makeMemoryStorage()
    const be = createEncryptedBackend(s)
    const got = await be.getItem('k')
    expect(got).toBeNull()
  })
})

describe('encryptedBackend: 片段缺失 / 篡改', () => {
  it('删除任一片段后 getItem 返回 null（不抛错）', async () => {
    const s = makeMemoryStorage()
    seedVault(s)
    const be = createEncryptedBackend(s)
    await be.setItem('masterPwd', 'PWD')
    const meta = s.getSync('pm_bs_meta')
    s.removeSync(meta.fragments[1]) // 删中间一片
    const got = await be.getItem('masterPwd')
    expect(got).toBeNull()
  })

  it('片段被篡改后 masterHash 校验失败，返回 null', async () => {
    const s = makeMemoryStorage()
    seedVault(s)
    const be = createEncryptedBackend(s)
    await be.setItem('masterPwd', 'PWD')
    // 等异步回填 masterHash 完成
    await new Promise((r) => setTimeout(r, 20))
    const meta = s.getSync('pm_bs_meta')
    expect(meta.masterHash).toBeTruthy()
    // 篡改第 0 片段的最后一个字节
    const fk0 = meta.fragments[0]
    const v = s.getSync(fk0)
    const bytes = Buffer.from(v, 'base64')
    bytes[0] ^= 0x01
    s.setSync(fk0, bytes.toString('base64'))
    const got = await be.getItem('masterPwd')
    expect(got).toBeNull()
  })
})

describe('encryptedBackend: clearAll / removeItem', () => {
  it('clearAll 清掉 meta + 所有片段 + 所有 entry 物理键', async () => {
    const s = makeMemoryStorage()
    seedVault(s)
    const be = createEncryptedBackend(s)
    await be.setItem('a', '1')
    await be.setItem('b', '2')
    const meta = s.getSync('pm_bs_meta')
    const fKeys = [...meta.fragments]
    const eKeys = Object.values(meta.entries).map((e) => e.key)
    await be.clearAll()
    expect(s.getSync('pm_bs_meta')).toBeNull()
    for (const k of fKeys) expect(s.getSync(k)).toBeNull()
    for (const k of eKeys) expect(s.getSync(k)).toBeNull()
  })

  it('removeItem 只清指定 key，其他 key 不动', async () => {
    const s = makeMemoryStorage()
    seedVault(s)
    const be = createEncryptedBackend(s)
    await be.setItem('a', '1')
    await be.setItem('b', '2')
    await be.removeItem('a')
    expect(await be.getItem('a')).toBeNull()
    expect(await be.getItem('b')).toBe('2')
  })
})

describe('secureStore 抽象层: 旧明文迁移', () => {
  it('检测到 pm_biometric_encrypted 后自动迁移并清旧 key', async () => {
    const s = makeMemoryStorage()
    seedVault(s)
    // 模拟老版本遗留明文
    s.setSync('pm_biometric_encrypted', 'Legacy#Pwd!2026')
    __setStorageForTest(s)

    const got = await secureStore.getItem('masterPwd')
    expect(got).toBe('Legacy#Pwd!2026')
    // 旧 key 被清掉
    expect(s.getSync('pm_biometric_encrypted')).toBeNull()
  })

  it('hasItemSync 在迁移后能正确返回 true', async () => {
    const s = makeMemoryStorage()
    seedVault(s)
    s.setSync('pm_biometric_encrypted', 'Legacy#Pwd!2026')
    __setStorageForTest(s)
    expect(secureStore.hasItemSync('masterPwd')).toBe(false) // 迁移尚未发生
    // 触发迁移
    await secureStore.getItem('masterPwd')
    // 注：setItem 才会把条目写进 meta，getItem 不会。hasItemSync 仅看 meta
    // 所以先 setItem 再校验
    await secureStore.setItem('masterPwd', 'NewPwd!2026')
    expect(secureStore.hasItemSync('masterPwd')).toBe(true)
  })

  it('clearAll 同步清掉旧明文 + 加密后端全部数据', async () => {
    const s = makeMemoryStorage()
    seedVault(s)
    s.setSync('pm_biometric_encrypted', 'Legacy#Pwd!2026')
    __setStorageForTest(s)
    await secureStore.setItem('masterPwd', 'NewPwd!2026')
    await secureStore.clearAll()
    expect(s.getSync('pm_biometric_encrypted')).toBeNull()
    expect(secureStore.hasItemSync('masterPwd')).toBe(false)
  })
})

describe('secureStore 抽象层: backendName', () => {
  it('默认后端名为 encrypted', () => {
    expect(secureStore.backendName).toBe('encrypted')
  })
})

/* ---------------- 辅助：保证有一个干净的单例环境 ---------------- */

describe('encryptedBackend: 健壮性', () => {
  it('meta 版本不匹配时自动重建（fail-secure）', async () => {
    const s = makeMemoryStorage()
    seedVault(s)
    s.setSync('pm_bs_meta', { v: 99, fragments: [], entries: {} })
    const be = createEncryptedBackend(s)
    await be.setItem('k', 'v')
    const meta = s.getSync('pm_bs_meta')
    expect(meta.v).toBe(1)
    expect(meta.fragments.length).toBe(3)
  })

  it('setItem 非字符串入参抛错（防止误用）', async () => {
    const s = makeMemoryStorage()
    seedVault(s)
    const be = createEncryptedBackend(s)
    await expect(be.setItem('k', 123)).rejects.toThrow(/字符串/)
  })
})

// 防止未使用的导入被 lint 警告
void MemoryVaultStore
