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

import { describe, it, expect, beforeEach, beforeAll } from 'vitest'
import { VaultService, maskAccount, setDefaultKdfOptions } from '../src/services/entryService.js'
import { MemoryVaultStore } from '../src/services/vaultStore.js'
import * as crypto from '../src/core/crypto.js'

// F-07：测试使用轻量 Argon2id 参数加速（不触发生产级 32MB 派生，避免超时；生产默认仍强）。
beforeAll(() => {
  setDefaultKdfOptions({ kdf: crypto.KDF.ARGON2ID, m: 8192, t: 1, p: 1 })
})

function makeService() {
  return new VaultService(new MemoryVaultStore())
}

describe('VaultService: 初始化与解锁 (PRD §5.11)', () => {
  it('未初始化时不可解锁', async () => {
    const svc = makeService()
    expect(await svc.isInitialized()).toBe(false)
    await expect(svc.unlock('x')).rejects.toThrow()
  })

  it('设置主密码后可凭主密码解锁，且主密码不落盘', async () => {
    const svc = makeService()
    await svc.setup('Master#Passw0rd!2026', '我的手机')
    expect(await svc.isInitialized()).toBe(true)
    // 校验存储中不含主密码明文
    const raw = JSON.stringify(await svc.store.get('vault.auth'))
    expect(raw).not.toContain('Master#Passw0rd!2026')
    await svc.lock()
    await svc.unlock('Master#Passw0rd!2026')
    expect(svc.isUnlocked()).toBe(true)
  })

  it('错误主密码解锁失败', async () => {
    const svc = makeService()
    await svc.setup('Master#Passw0rd!2026')
    await expect(svc.unlock('WrongPass#1234')).rejects.toThrow()
  })
})

describe('VaultService: 同步初始化判定 (F-15 回归)', () => {
  it('未初始化时 isInitializedSync 为 false，避免 guard 误判', () => {
    const svc = makeService()
    expect(svc.isInitializedSync()).toBe(false)
  })

  it('初始化后 isInitializedSync 为 true，且可被同步读取（无需 await）', async () => {
    const svc = makeService()
    await svc.setup('Master#Passw0rd!2026')
    // 关键：不 await，直接同步取值；Promise 不应被当作 truthy
    expect(svc.isInitializedSync()).toBe(true)
    // 对照：async 版本仍需 await
    expect(await svc.isInitialized()).toBe(true)
  })
})

describe('VaultService: 条目增删改查 (PRD §5.1 / §5.2)', () => {
  let svc
  beforeEach(async () => {
    svc = makeService()
    await svc.setup('Master#Passw0rd!2026')
  })

  it('新增账号并可在列表中看到（加密存储）', async () => {
    const sum = await svc.addEntry({
      type: 'account',
      title: 'GitHub',
      account: 'me@github.com',
      password: 'S3cr3t!Pass',
      categoryName: '工作',
      tagNames: ['重要', '开发'],
    })
    expect(sum.id).toBeTruthy()
    const list = await svc.listEntries()
    expect(list.length).toBe(1)
    expect(list[0].title).toBe('GitHub')
    expect(list[0].categoryName).toBe('工作')
    expect(list[0].tagNames).toEqual(['重要', '开发'])
    expect(list[0].account).not.toBe('me@github.com') // 默认脱敏
    // 原始存储为密文
    const raw = JSON.stringify(await svc.store.get('vault.entries'))
    expect(raw).not.toContain('S3cr3t!Pass')
  })

  it('必填校验：账号缺账号/密码报错', async () => {
    await expect(svc.addEntry({ type: 'account', title: 'x' })).rejects.toThrow()
  })

  it('更新条目后版本号递增且明文更新', async () => {
    const a = await svc.addEntry({ type: 'account', title: 'A', account: 'a@b.com', password: 'Pass1!aaaa' })
    const before = await svc.getEntry(a.id)
    expect(before.password).toBe('Pass1!aaaa')
    const updated = await svc.updateEntry(a.id, { password: 'NewPass2!bbbb' })
    expect(updated.version).toBe(2)
    const after = await svc.getEntry(a.id)
    expect(after.password).toBe('NewPass2!bbbb')
  })

  it('备忘录支持纯文本正文', async () => {
    const m = await svc.addEntry({ type: 'memo', title: '日记', body: '这是私密备忘内容' })
    const got = await svc.getEntry(m.id)
    expect(got.body).toBe('这是私密备忘内容')
  })
})

describe('VaultService: 分类与标签（按名称操作，PRD §5.3 / §5.4）', () => {
  let svc
  beforeEach(async () => {
    svc = makeService()
    await svc.setup('Master#Passw0rd!2026')
  })

  it('删除分类后条目归入未分类，不丢失', async () => {
    await svc.addEntry({ type: 'account', title: 'X', account: 'x@x.com', password: 'Pass1!aaaa', categoryName: '社交' })
    await svc.deleteCategory('社交')
    const list = await svc.listEntries()
    expect(list[0].categoryName).toBe('未分类')
  })

  it('合并标签后条目关联迁移', async () => {
    await svc.addEntry({ type: 'account', title: 'Y', account: 'y@y.com', password: 'Pass1!aaaa', tagNames: ['旧标签'] })
    await svc.addTag('新标签')
    await svc.mergeTag('旧标签', '新标签')
    const list = await svc.listEntries()
    expect(list[0].tagNames).toEqual(['新标签'])
  })

  it('分类名称全局唯一（重复报错）', async () => {
    await svc.addCategory('工作')
    await expect(svc.addCategory('工作')).rejects.toThrow()
  })
})

// 回收站/恢复能力已移除（deleteEntry 做物理删除）：无 restoreEntry / purgeEntry / emptyTrash / includeDeleted。

describe('VaultService: 搜索 (PRD §5.9)', () => {
  let svc
  beforeEach(async () => {
    svc = makeService()
    await svc.setup('Master#Passw0rd!2026')
    await svc.addEntry({ type: 'account', title: 'GitHub', account: 'me@github.com', password: 'Pass1!aaaa' })
    await svc.addEntry({ type: 'account', title: 'Gmail', account: 'me@gmail.com', password: 'Pass2!bbbb' })
  })

  it('按标题/账号关键词命中', async () => {
    const r1 = await svc.search('GitHub')
    expect(r1.length).toBe(1)
    expect(r1[0].title).toBe('GitHub')
    const r2 = await svc.search('gmail.com')
    expect(r2.length).toBe(1)
    expect(r2[0].title).toBe('Gmail')
    const r3 = await svc.search('nonexistent')
    expect(r3.length).toBe(0)
  })
})

describe('VaultService: 密码健康体检 (PRD §5.24)', () => {
  let svc
  beforeEach(async () => {
    svc = makeService()
    await svc.setup('Master#Passw0rd!2026')
    await svc.addEntry({ type: 'account', title: '弱密码账号', account: 'w@w.com', password: '123456' })
    await svc.addEntry({ type: 'account', title: '重复A', account: 'a@a.com', password: 'SamePass123!' })
    await svc.addEntry({ type: 'account', title: '重复B', account: 'b@b.com', password: 'SamePass123!' })
    await svc.addEntry({ type: 'account', title: '强密码', account: 's@s.com', password: 'Str0ng!Passw0rd#' })
  })

  it('识别弱密码与重复密码（不暴露明文）', async () => {
    const h = await svc.healthCheck()
    expect(h.weakCount).toBe(1) // 仅 123456 命中弱密码库
    expect(h.duplicateGroupCount).toBe(1)
    expect(h.duplicates[0].count).toBe(2)
  })
})

describe('VaultService: 加密导出 / 导入 (PRD §5.19 / §5.20)', () => {
  let svc
  beforeEach(async () => {
    svc = makeService()
    await svc.setup('Master#Passw0rd!2026')
    await svc.addEntry({ type: 'account', title: 'Export', account: 'e@e.com', password: 'Pass1!aaaa' })
  })

  it('导出后可凭同一 VEK 导入还原', async () => {
    const exp = await svc.exportVault('backup')
    expect(exp.payload).toBeTruthy()
    const res = await svc.importVault(exp.payload)
    expect(res.imported).toBe(1)
    expect((await svc.listEntries())[0].title).toBe('Export')
  })
})

describe('VaultService: 升级迁移（清除旧 tombstone）', () => {
  let svc
  beforeEach(async () => {
    svc = makeService()
    await svc.setup('Master#Passw0rd!2026')
  })

  // 模拟旧版本 deleteEntry 写入的 tombstone：有 deletedAt、无 encryptedPayload（空壳）。
  // 解锁应自动清除它，使其在导入旧备份时不再执行 last-write-win 胜出而挡住恢复。
  it('解锁后自动清除旧版本遗留的 tombstone 空壳', async () => {
    const entries = await svc.store.get('vault.entries')
    entries.push({ id: 'old-tomb', type: 'account', deletedAt: '2026-08-10T04:07:36.922Z', version: 2, syncState: 'pending' })
    await svc.store.set('vault.entries', entries)
    expect((await svc.store.get('vault.entries')).some((e) => e.id === 'old-tomb')).toBe(true)

    svc.lock()
    await svc.unlock('Master#Passw0rd!2026')

    const after = await svc.store.get('vault.entries')
    expect(after.some((e) => e.id === 'old-tomb')).toBe(false)
  })

  it('正常条目（含 encryptedPayload）不受迁移影响', async () => {
    await svc.addEntry({ type: 'account', title: 'Keep', account: 'k@x.com', password: 'Pass#1111' })
    const before = await svc.store.get('vault.entries')
    expect(before.filter((e) => e.encryptedPayload).length).toBe(1)
    before.push({ id: 'old-tomb', type: 'account', deletedAt: '2026-08-10T04:07:36.922Z', version: 2 })
    await svc.store.set('vault.entries', before)

    svc.lock()
    await svc.unlock('Master#Passw0rd!2026')

    const after = await svc.store.get('vault.entries')
    expect(after.filter((e) => e.encryptedPayload).length).toBe(1) // 正常条目保留
    expect(after.some((e) => e.id === 'old-tomb')).toBe(false) // tombstone 被清
  })
})

describe('maskAccount: 账号脱敏', () => {
  it('邮箱脱敏', () => {
    expect(maskAccount('me@github.com')).toMatch(/\*\*\*/)
    expect(maskAccount('me@github.com')).toContain('@github.com')
  })
  it('手机号脱敏', () => {
    expect(maskAccount('13812345678')).toBe('138****5678')
  })
})

// ===================== 回归：代码审查 P0/P1 修复 =====================

describe('F-01 修复：SM2 私钥由 KEK 封装持久化（跨设备/重装可恢复）', () => {
  it('解锁后 session 含 SM2 私钥，且能完成信封加解密往返', async () => {
    const svc = makeService()
    await svc.setup('Master#Passw0rd!2026', '设备A')
    const auth = await svc.store.get('vault.auth')
    expect(auth.wrappedSM2Private).toBeTruthy()
    expect(auth.sm2DerivationSalt).toBeUndefined() // 已移除未使用字段

    await svc.lock()
    await svc.unlock('Master#Passw0rd!2026')
    const privHex = svc.getSm2PrivateKeyHex()
    expect(privHex).toBeTruthy()
    expect(privHex.length).toBe(64)

    // 用存储的公钥做信封加密，再用恢复出的私钥解密，验证一致
    const snapshot = crypto.utf8ToBytes('zero-knowledge-sync-payload')
    const env = await crypto.envelopeEncrypt(snapshot, auth.sm2PublicKey)
    const dec = await crypto.envelopeDecrypt(env, privHex)
    expect(crypto.bytesToUtf8(dec)).toBe('zero-knowledge-sync-payload')
  })

  it('未解锁时无法取得 SM2 私钥', async () => {
    const svc = makeService()
    await svc.setup('Master#Passw0rd!2026')
    expect(svc.getSm2PrivateKeyHex()).toBeNull() // setup 仅建库，需 unlock 才进内存
    await svc.unlock('Master#Passw0rd!2026')
    expect(svc.getSm2PrivateKeyHex()).toBeTruthy() // 解锁后内存含 SM2 私钥
    svc.lock()
    expect(svc.getSm2PrivateKeyHex()).toBeNull() // 锁定后内存清空
  })
})

describe('F-02 修复：解锁暴力破解防护（失败计数 + 临时锁定）', () => {
  it('连续错误达阈值后临时锁定，锁定期间拒绝任何尝试', async () => {
    const svc = makeService()
    await svc.setup('Master#Passw0rd!2026')
    for (let i = 0; i < 5; i++) {
      await expect(svc.unlock('Wrong' + i)).rejects.toThrow()
    }
    const auth = await svc.store.get('vault.auth')
    expect(auth.failedAttempts).toBe(5)
    expect(auth.lockUntil).toBeGreaterThan(Date.now())
    // 即便输入正确密码，锁定期间仍被拒
    await expect(svc.unlock('Master#Passw0rd!2026')).rejects.toThrow()
  })

  it('正确密码解锁成功后清零失败计数', async () => {
    const svc = makeService()
    await svc.setup('Master#Passw0rd!2026')
    await expect(svc.unlock('WrongPass')).rejects.toThrow()
    await svc.unlock('Master#Passw0rd!2026')
    const auth = await svc.store.get('vault.auth')
    expect(auth.failedAttempts).toBe(0)
    expect(auth.lockUntil).toBe(0)
    expect(svc.isUnlocked()).toBe(true)
  })
})

describe('F-05 修复：分类/标签变更需标记同步待推送', () => {
  let svc
  beforeEach(async () => {
    svc = makeService()
    await svc.setup('Master#Passw0rd!2026')
    await svc.addEntry({ type: 'account', title: 'X', account: 'x@x.com', password: 'Pass1!aaaa', categoryName: '社交', tagNames: ['旧标签'] })
    await svc.addTag('新标签')
  })

  it('删除分类后条目 version+1 且 syncState=pending', async () => {
    const v0 = (await svc.store.get('vault.entries'))[0].version
    await svc.deleteCategory('社交')
    const rec = (await svc.store.get('vault.entries'))[0]
    expect(rec.version).toBe(v0 + 1)
    expect(rec.syncState).toBe('pending')
  })

  it('合并标签后条目 version+1 且 syncState=pending', async () => {
    const v0 = (await svc.store.get('vault.entries'))[0].version
    await svc.mergeTag('旧标签', '新标签')
    const rec = (await svc.store.get('vault.entries'))[0]
    expect(rec.version).toBe(v0 + 1)
    expect(rec.syncState).toBe('pending')
    expect(rec.tagIds.length).toBe(1)
  })
})

describe('VaultService: F-03 离线恢复助记词 (PRD §5.19)', () => {
  it('getRecoveryPhrase 返回 24 词助记词（需已解锁）', async () => {
    const svc = makeService()
    await svc.setup('Master#Passw0rd!2026', '设备A')
    const phrase = await svc.getRecoveryPhrase()
    expect(phrase.split(' ').filter(Boolean)).toHaveLength(24)
  })

  it('锁定后 getRecoveryPhrase 抛错', async () => {
    const svc = makeService()
    await svc.setup('Master#Passw0rd!2026')
    svc.lock()
    await expect(svc.getRecoveryPhrase()).rejects.toThrow()
  })

  it('recoverWithMnemonic 重建 VEK 与 SM2，旧主密码失效、新主密码可用', async () => {
    const svc = makeService()
    await svc.setup('Master#Passw0rd!2026', '设备A')
    const phrase = await svc.getRecoveryPhrase()
    await svc.addEntry({ type: 'account', title: '测试账号', account: 'u@x.com', password: 'S3cret!Passw0rd' })
    const id = (await svc.listEntries())[0].id
    const encBefore = (await svc.getEntry(id)).password
    svc.lock()

    const res = await svc.recoverWithMnemonic(phrase, 'New#Passw0rd!2026', '设备B')
    expect(res.ok).toBe(true)
    // 数据完整还原
    expect((await svc.getEntry(id)).password).toBe('S3cret!Passw0rd')
    // 旧主密码失效
    svc.lock()
    await expect(svc.unlock('Master#Passw0rd!2026')).rejects.toThrow()
    // 新主密码可用，且 SM2 私钥可重建（云同步信封往返）
    await svc.unlock('New#Passw0rd!2026')
    const auth = await svc.store.get('vault.auth')
    const env = await crypto.envelopeEncrypt(crypto.utf8ToBytes('hello-sync'), auth.sm2PublicKey)
    expect(crypto.bytesToUtf8(await crypto.envelopeDecrypt(env, svc.getSm2PrivateKeyHex()))).toBe('hello-sync')
  })

  it('recoverWithMnemonic 使用错误助记词拒绝', async () => {
    const svc = makeService()
    await svc.setup('Master#Passw0rd!2026')
    await svc.getRecoveryPhrase()
    svc.lock()
    await expect(svc.recoverWithMnemonic('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon art', 'New#Passw0rd!2026')).rejects.toThrow()
  })

  it('恢复后再次读取助记词仍可用（wrappedRecoverySeed 稳定）', async () => {
    const svc = makeService()
    await svc.setup('Master#Passw0rd!2026', '设备A')
    const p1 = await svc.getRecoveryPhrase()
    const res = await svc.recoverWithMnemonic(p1, 'New#Passw0rd!2026')
    expect(res.ok).toBe(true)
    const p2 = await svc.getRecoveryPhrase()
    expect(p2.split(' ').filter(Boolean)).toHaveLength(24)
    expect(p2).toBe(p1) // 恢复种子未变，助记词一致
  })
})

describe('VaultService: 安全问题重置主密码 (§5.11)', () => {
  const ANS = ['Beijing', 'Central Primary School', 'Mary']

  it('setup 携带安全问题答案时建立 wrappedVEK_bySQ 并启用', async () => {
    const svc = makeService()
    await svc.setup('Master#Passw0rd!2026', '设备A', null, ANS)
    const auth = await svc.store.get('vault.auth')
    expect(auth.securityQuestions).toBeTruthy()
    expect(auth.securityQuestions.enabled).toBe(true)
    expect(auth.securityQuestions.answerHmacs).toHaveLength(3)
    expect(auth.securityQuestions.wrappedVEK_bySQ).toBeTruthy()
    svc.lock()
    // 未解锁也能用安全问题校验（不依赖 session）
    const res = await svc.verifySecurityAnswers(ANS)
    expect(res.ok).toBe(true)
  })

  it('verifySecurityAnswers 大小写不敏感且能定位错误题号', async () => {
    const svc = makeService()
    await svc.setup('Master#Passw0rd!2026', '设备A', null, ANS)
    svc.lock()
    const ok = await svc.verifySecurityAnswers(['beijing', 'central primary school', 'mary'])
    expect(ok.ok).toBe(true) // 归一化后一致
    const wrong = await svc.verifySecurityAnswers(['beijing', 'WRONG', 'mary'])
    expect(wrong.ok).toBe(false)
    expect(wrong.wrongIndices).toEqual([1])
  })

  it('recoverWithSecurityQuestions 保留数据、旧密码失效、新密码可用', async () => {
    const svc = makeService()
    await svc.setup('Master#Passw0rd!2026', '设备A', null, ANS)
    await svc.addEntry({ type: 'account', title: '测试账号', account: 'u@x.com', password: 'S3cret!Passw0rd' })
    const id = (await svc.listEntries())[0].id
    const encBefore = (await svc.getEntry(id)).password
    svc.lock()

    const res = await svc.recoverWithSecurityQuestions(ANS, 'New#Passw0rd!2026', '设备B')
    expect(res.ok).toBe(true)
    expect((await svc.getEntry(id)).password).toBe(encBefore)
    // 旧主密码失效
    svc.lock()
    await expect(svc.unlock('Master#Passw0rd!2026')).rejects.toThrow()
    // 新主密码可用，且 SM2 私钥可重建（云同步信封往返）
    await svc.unlock('New#Passw0rd!2026')
    const auth = await svc.store.get('vault.auth')
    const env = await crypto.envelopeEncrypt(crypto.utf8ToBytes('hello-sync'), auth.sm2PublicKey)
    expect(crypto.bytesToUtf8(await crypto.envelopeDecrypt(env, svc.getSm2PrivateKeyHex()))).toBe('hello-sync')
  }, 15000)

  it('recoverWithSecurityQuestions 答案错误时拒绝', async () => {
    const svc = makeService()
    await svc.setup('Master#Passw0rd!2026', '设备A', null, ANS)
    svc.lock()
    await expect(svc.recoverWithSecurityQuestions(['wrong', 'wrong', 'wrong'], 'New#Passw0rd!2026')).rejects.toThrow(/答案不正确/)
  })

  it('已解锁时 setSecurityQuestions 可覆盖答案', async () => {
    const svc = makeService()
    await svc.setup('Master#Passw0rd!2026', '设备A', null, ANS)
    const NEW = ['Shanghai', 'Sunshine School', 'John']
    const r = await svc.setSecurityQuestions(NEW)
    expect(r.ok).toBe(true)
    // 旧答案失效，新答案可用
    expect((await svc.verifySecurityAnswers(ANS)).ok).toBe(false)
    expect((await svc.verifySecurityAnswers(NEW)).ok).toBe(true)
  })
})

describe('VaultService: F-06 导入冲突合并 (PRD §5.20)', () => {
  it('导入合并保留本地独有条目，远端高版本条目胜出', async () => {
    const svc = makeService()
    await svc.setup('Master#Passw0rd!2026')
    // 本地新增 A，导出快照（快照内为已加密的记录）
    await svc.addEntry({ type: 'account', title: 'A', account: 'a@x.com', password: 'Pass#1111' })
    const payload1 = (await svc.exportVault()).payload
    // 本地再新增 B（快照中不包含，导入不应被覆盖丢失）
    await svc.addEntry({ type: 'account', title: 'B', account: 'b@x.com', password: 'Pass#2222' })
    const vek = svc.getVekMaterial()
    const snap = await crypto.decryptEntry(payload1, vek)
    const recA = snap.entries[0] // 仅 A 一条
    // 修改远端明文标题以区分胜负，并提升记录版本/时间戳
    const plainA = await crypto.decryptEntry(recA.encryptedPayload, vek)
    plainA.title = 'A-remote'
    recA.encryptedPayload = await crypto.encryptEntry(plainA, vek)
    recA.version = (recA.version || 1) + 100
    recA.updatedAt = new Date(Date.now() + 100000).toISOString()
    const payload2 = await crypto.encryptEntry(snap, vek)
    const res = await svc.importVault(payload2)
    const all = await svc.listEntries()
    const titles = all.map((e) => e.title)
    expect(titles).toContain('B') // 本地独有保留
    expect(titles).toContain('A-remote') // 远端高版本胜出
    expect(res.autoResolved).toBeGreaterThanOrEqual(1)
    expect(res.merged).toBeGreaterThanOrEqual(2)
  })

  it('导入不丢失系统「未分类」分类', async () => {
    const svc = makeService()
    await svc.setup('Master#Passw0rd!2026')
    await svc.addCategory('工作')
    const payload = (await svc.exportVault()).payload
    // 模拟远端快照不含 uncategorized
    const vek = svc.getVekMaterial()
    const snap = await crypto.decryptEntry(payload, vek)
    snap.categories = snap.categories.filter((c) => c.id !== 'uncategorized')
    const payload2 = await crypto.encryptEntry(snap, vek)
    await svc.importVault(payload2)
    const cats = await svc.listCategories()
    expect(cats.some((c) => c.id === 'uncategorized')).toBe(true)
  })

  // 回归：物理删除后本地不再有任何记录；导入包含该条目的旧备份可恢复。
  // 场景：导出时条目未删除 → 本地删除该条目 → 重新导入旧备份。
  // deleteEntry 现在是物理删除，本地无 tombstone；mergeEntries 会把备份条目重新加回来。
  it('物理删除后导入旧备份可恢复已删除条目', async () => {
    const svc = makeService()
    await svc.setup('Master#Passw0rd!2026')
    // 1) 新增条目并导出备份
    await svc.addEntry({ type: 'account', title: 'Recover', account: 'r@x.com', password: 'Pass#1111' })
    const id = (await svc.listEntries())[0].id
    const backupPayload = (await svc.exportVault()).payload
    // 2) 本地彻底删除该条目
    await svc.deleteEntry(id)
    expect((await svc.listEntries()).length).toBe(0)
    // 落盘记录中应完全不存在该条目（无 tombstone，无 encryptedPayload）
    expect((await svc.store.get('vault.entries')).some((e) => e.id === id)).toBe(false)
    // 3) 导入「删除前」的旧备份
    const res = await svc.importVault(backupPayload)
    expect(res.imported).toBe(1)
    // 4) 关键断言：备份条目被重新加入本地，列表恢复可见
    const list = await svc.listEntries()
    expect(list.length).toBe(1)
    expect(list[0].id).toBe(id)
    expect(list[0].title).toBe('Recover')
  })
})

describe('VaultService: F-07 主密码 KDF = Argon2id (PRD §5.11)', () => {
  it('setup 使用 Argon2id 并将参数落盘 auth.kdf，可正常解锁/拒错', async () => {
    const svc = makeService()
    await svc.setup('Master#Passw0rd!2026', '设备A', { kdf: crypto.KDF.ARGON2ID, m: 8192, t: 1, p: 1 })
    const auth = await svc.store.get('vault.auth')
    expect(auth.kdf.kdf).toBe(crypto.KDF.ARGON2ID)
    svc.lock()
    expect((await svc.unlock('Master#Passw0rd!2026')).ok).toBe(true)
    await expect(svc.unlock('Wrong#Pass')).rejects.toThrow()
  })

  it('旧保险库（无 kdf 标记，PBKDF2）仍可解锁（向后兼容）', async () => {
    const svc = makeService()
    // 显式用 PBKDF2 初始化（模拟升级前行为），再抹除 kdf 标记
    await svc.setup('Master#Passw0rd!2026', '设备A', { kdf: crypto.KDF.PBKDF2, iterations: 120000 })
    const auth = await svc.store.get('vault.auth')
    delete auth.kdf
    await svc.store.set('vault.auth', auth)
    svc.lock()
    expect((await svc.unlock('Master#Passw0rd!2026')).ok).toBe(true)
  })
})

describe('VaultService: 动态验证码 (TOTP) 条目 (PRD §5.13)', () => {
  let svc
  beforeEach(async () => {
    svc = makeService()
    await svc.setup('Master#Passw0rd!2026')
  })

  it('新增 totp 条目并可在检索中获取密钥（加密存储）', async () => {
    const sum = await svc.addEntry({ type: 'totp', title: 'GitHub 2FA', issuer: 'GitHub', secret: 'JBSWY3DPEHPK3PXP', algorithm: 'SHA1', digits: 6, period: 30 })
    expect(sum.id).toBeTruthy()
    const full = await svc.getEntry(sum.id)
    expect(full.type).toBe('totp')
    expect(full.secret).toBe('JBSWY3DPEHPK3PXP')
    expect(full.issuer).toBe('GitHub')
    expect(full.period).toBe(30)
    // 原始存储为密文，不含密钥明文
    const raw = JSON.stringify(await svc.store.get('vault.entries'))
    expect(raw).not.toContain('JBSWY3DPEHPK3PXP')
  })

  it('totp 条目缺 secret 报错', async () => {
    await expect(svc.addEntry({ type: 'totp', title: 'x' })).rejects.toThrow(/secret/)
  })

  it('totp 字段随更新保留，secret 不被误清空', async () => {
    const a = await svc.addEntry({ type: 'totp', title: 'A', secret: 'JBSWY3DPEHPK3PXP' })
    await svc.updateEntry(a.id, { period: 60, label: 'newlabel' })
    const after = await svc.getEntry(a.id)
    expect(after.period).toBe(60)
    expect(after.label).toBe('newlabel')
    expect(after.secret).toBe('JBSWY3DPEHPK3PXP')
  })

  it('listEntries excludeTypes 可排除 totp（保险库列表隔离）', async () => {
    await svc.addEntry({ type: 'totp', title: 'TOTP', secret: 'JBSWY3DPEHPK3PXP' })
    await svc.addEntry({ type: 'account', title: 'Acc', account: 'a@a.com', password: 'Pass1!aaaa' })
    const all = await svc.listEntries()
    expect(all.some((e) => e.type === 'totp')).toBe(true)
    const noTotp = await svc.listEntries({ excludeTypes: ['totp'] })
    expect(noTotp.some((e) => e.type === 'totp')).toBe(false)
    expect(noTotp.length).toBe(1)
  })

  it('搜索可命中 issuer / label', async () => {
    await svc.addEntry({ type: 'totp', title: 'X', issuer: 'GitLab', label: 'me@gitlab.com', secret: 'JBSWY3DPEHPK3PXP' })
    expect((await svc.search('GitLab')).length).toBe(1)
    expect((await svc.search('gitlab.com')).length).toBe(1)
  })

  it('healthCheck 仅统计 account 类型，totp 不计入', async () => {
    await svc.addEntry({ type: 'totp', title: 'T', secret: 'JBSWY3DPEHPK3PXP' })
    await svc.addEntry({ type: 'account', title: '弱', account: 'w@w.com', password: '123456' })
    const h = await svc.healthCheck()
    expect(h.total).toBe(1) // 仅 account
  })
})


// P4 wipe tests
describe('VaultService: wipe-on-failed-attempts (PRD P4)', () => {
  it('wipeEnabled=false keeps vault after many failures', async () => {
    const svc = makeService()
    await svc.setup('Master#Passw0rd!2026')
    await svc.updateSettings({ wipeEnabled: false, wipeThreshold: 3 })
    for (let i = 0; i < 4; i++) {
      await expect(svc.unlock('Wrong!')).rejects.toThrow()
    }
    await svc.unlock('Master#Passw0rd!2026')
    expect(svc.isUnlocked()).toBe(true)
  })
})

describe('VaultService: autoLockSeconds sync read (PRD P5)', () => {
  it('default autoLockSeconds is 300', async () => {
    const svc = makeService()
    await svc.setup('Master#Passw0rd!2026')
    expect(svc.getSettingsSync().autoLockSeconds).toBe(300)
  })
  it('updateSettings to 0 disables background lock', async () => {
    const svc = makeService()
    await svc.setup('Master#Passw0rd!2026')
    await svc.updateSettings({ autoLockSeconds: 0 })
    expect(svc.getSettingsSync().autoLockSeconds).toBe(0)
  })
  it('updateSettings to 60 sets custom lock', async () => {
    const svc = makeService()
    await svc.setup('Master#Passw0rd!2026')
    await svc.updateSettings({ autoLockSeconds: 60 })
    expect(svc.getSettingsSync().autoLockSeconds).toBe(60)
  })
})

describe('VaultService: wipe-on-failed-attempts (PRD P4) - part 2', () => {
  it('wipeEnabled=true reaching threshold wipes vault', async () => {
    const svc = makeService()
    await svc.setup('Master#Passw0rd!2026')
    await svc.updateSettings({ wipeEnabled: true, wipeThreshold: 3 })
    await svc.addEntry({ type: 'account', title: 't', account: 'a@x.com', password: 'S3cret!Pwd' })
    let lastErr
    for (let i = 0; i < 3; i++) {
      try { await svc.unlock('Wrong!') } catch (e) { lastErr = e }
    }
    expect(lastErr).toBeDefined()
    expect(lastErr.wiped).toBe(true)
    expect(lastErr.message.length).toBeGreaterThan(0)
    expect(svc.isInitializedSync()).toBe(false)
    await expect(svc.unlock('Master#Passw0rd!2026')).rejects.toThrow()
  })
})

describe('VaultService: wipe-on-failed-attempts (PRD P4) - part 3', () => {
  it('below threshold keeps vault intact', async () => {
    const svc = makeService()
    await svc.setup('Master#Passw0rd!2026')
    await svc.updateSettings({ wipeEnabled: true, wipeThreshold: 5 })
    for (let i = 0; i < 3; i++) {
      await expect(svc.unlock('Wrong!')).rejects.toThrow()
    }
    expect(svc.isInitializedSync()).toBe(true)
    await svc.unlock('Master#Passw0rd!2026')
    expect(svc.isUnlocked()).toBe(true)
  })

  it('manual wipeVault clears all vault keys', async () => {
    const svc = makeService()
    await svc.setup('Master#Passw0rd!2026')
    await svc.addEntry({ type: 'account', title: 't', account: 'a@x.com', password: 'S3cret!Pwd' })
    expect(svc.isInitializedSync()).toBe(true)
    const r = await svc.wipeVault('test')
    expect(r.ok).toBe(true)
    expect(r.reason).toBe('test')
    expect(svc.isInitializedSync()).toBe(false)
    expect(svc.isUnlocked()).toBe(false)
  })
})
