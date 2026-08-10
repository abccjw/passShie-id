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
 * entryService.js — 保险库业务服务（PRD §5 全部功能的数据层）
 *  - 条目增删改查、安全删除（删除即抹除数据，不可恢复）
 *  - 分类、标签（均按「名称」操作，内部映射 id，用户不可见 id，PRD §3.1 / §5.3 / §5.4）
 *  - 全文搜索（内存解密后检索，呼应 §5.9）
 *  - 密码健康体检（弱密码 / 重复密码，§5.24）
 *  - 加密导出 / 导入（§5.19 / §5.20）
 *
 * 安全约束：session 仅在内存持有 VEK；落盘仅为密文；明文用完即清（由调用方负责）。
 */

import { secureStore } from '../utils/secureStore.js'
import * as crypto from '../core/crypto.js'
import { SECURITY_QUESTIONS, normalizeAnswer } from '../core/securityQuestions.js'
import { evaluatePassword } from '../core/strengthChecker.js'
import { findDuplicatePasswords } from '../core/duplicateDetector.js'
import { entropyToMnemonic, mnemonicToEntropy } from '../core/mnemonic.js'
import { mergeEntries } from '../core/versionResolver.js'
import { addAuditLog, AuditTypes } from './auditLog.js'
import { dbg, dbgErr } from '../utils/debug.js'

const KEYS = {
  AUTH: 'vault.auth',
  ENTRIES: 'vault.entries',
  CATEGORIES: 'vault.categories',
  TAGS: 'vault.tags',
  SETTINGS: 'vault.settings',
}

const UNCATEGORIZED_ID = 'uncategorized'

// 离线恢复短语：从 32-byte 恢复种子派生「恢复密钥 RK」的固定盐（非机密，仅用于 KDF）。
const RECOVERY_SALT = (() => {
  const s = 'password-manager-recovery-salt-v1'
  const out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff
  return out
})()

// 安全问题恢复：由 3 个答案派生 SQ-KEK，对 VEK 做第二份封装（wrappedVEK_bySQ）。
// 答案仅以加盐哈希（answerHmacs）落盘用于逐题校验，绝不存明文。

/** 单题答案哈希：直接用答案派生 32 字节 KEK 作为「加盐哈希」（sqSalt 作为 KDF 盐）。 */
async function hashAnswer(normalized, sqSaltBytes) {
  return crypto.deriveKek(normalized, sqSaltBytes)
}

/** 由 3 题归一化答案拼接派生 SQ-KEK（用于封装 / 解封 VEK）。 */
async function deriveSqKek(answers, sqSaltBytes) {
  return crypto.deriveKek(answers.join('\u0000'), sqSaltBytes)
}

/** 常量时间比较（避免答案哈希在逐字节比对时泄露长度/内容差异）。 */
function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false
  let r = 0
  for (let i = 0; i < a.length; i++) r |= a[i] ^ b[i]
  return r === 0
}

// 解锁暴力破解防护（PRD §5.11）：连续失败达阈值后临时锁定并指数退避
const MAX_ATTEMPTS = 5
const LOCKOUT_BASE_MS = 30000 // 首次锁定 30s，之后 ×2 递增
const PBKDF2_DEFAULT_ITER_FALLBACK = 120000

// F-07：默认主密码 KDF 参数（惰性计算并缓存；测试可通过 setDefaultKdfOptions 加速）。
let _defaultKdfOptions = null
function getDefaultKdfOptions() {
  if (!_defaultKdfOptions) _defaultKdfOptions = crypto.selectKdfParams()
  return _defaultKdfOptions
}
export function setDefaultKdfOptions(opts) {
  _defaultKdfOptions = opts
}

function defaultSettings() {
  return {
    clipboardClearSeconds: 30,
    clipboardClearEnabled: true,
    autoLockSeconds: 300,
    wipeEnabled: false,
    wipeThreshold: 10,
    theme: 'light',
    biometricEnabled: false,
    totpUnlockEnabled: false,
    totpLoginEnabled: false,
  }
}

function newId() {
  return crypto.bytesToB64(crypto.randomBytes(9))
}

/**
 * 按 id 合并两个集合（分类/标签）。远程覆盖本地同名字段；
 * 若 preserveId 指定的系统项在两侧都不存在，则兜底补回（防止系统分类丢失）。
 */
function mergeCollections(local, remote, preserveId) {
  const map = new Map()
  for (const c of local) map.set(c.id, c)
  for (const c of remote) {
    const localItem = map.get(c.id)
    if (!localItem) map.set(c.id, c)
    else map.set(c.id, { ...localItem, ...c, system: localItem.system || c.system })
  }
  if (preserveId) {
    const exists = [...map.values()].some((c) => c.id === preserveId)
    if (!exists) map.set(preserveId, local.find((c) => c.id === preserveId) || { id: preserveId, name: '未分类', system: true })
  }
  return [...map.values()]
}

/** 账号脱敏展示（绝不暴露完整明文，PRD §5.21）。 */
export function maskAccount(account) {
  if (!account) return ''
  if (account.includes('@')) {
    const [u, d] = account.split('@')
    const maskedU = u.length <= 2 ? u[0] + '***' : u[0] + '***' + u[u.length - 1]
    return maskedU + '@' + d
  }
  if (/^\d{6,}$/.test(account)) return account.slice(0, 3) + '****' + account.slice(-4)
  return account.length <= 2 ? account : account[0] + '***' + account[account.length - 1]
}

export class VaultService {
  constructor(store) {
    this.store = store
    this.session = null // { vekMaterial, kek, deviceId, deviceName }
  }

  /* ----------------------------- 初始化 / 解锁 ----------------------------- */

  async isInitialized() {
    const auth = await this.store.get(KEYS.AUTH)
    return !!auth
  }

  /**
   * 同步判断保险库是否已初始化（依赖后端提供同步读取 getSync）。
   * 供路由闸门 requireUnlocked 在 onShow 中同步分支使用，
   * 避免 async isInitialized() 的 Promise 被当作 truthy 而误判（F-15）。
   */
  isInitializedSync() {
    return !!(this.store.getSync && this.store.getSync(KEYS.AUTH))
  }

  async getDeviceInfo() {
    const auth = await this.store.get(KEYS.AUTH)
    if (!auth) return { deviceId: null, deviceName: null }
    return { deviceId: auth.deviceId, deviceName: auth.deviceName }
  }

  /**
   * 首次设置主密码（根信任建立，PRD §5.11 / §9.1）。
   * @param {string} masterPassword
   * @param {string} [deviceName]
   * @param {object} [kdfOpts]
   * @param {string[]|null} [securityAnswers] 3 个预设安全问题答案（归一化前）；
   *        提供则建立「安全问题找回」第二条解封路径（wrappedVEK_bySQ），否则不建立。
   */

  async setup(masterPassword, deviceName = '本机', kdfOpts = null, securityAnswers = null) {
    dbg('vault', 'setup 开始')
    if (await this.isInitialized()) throw new Error('保险库已初始化')
    const salt = crypto.randomBytes(16)
    // F-07：主密码 KDF 升级 Argon2id（自适应参数；测试可传轻量 opts 加速）
    const kdf = kdfOpts || getDefaultKdfOptions()
    const kek = await crypto.deriveKek(masterPassword, salt, kdf)
    const verifier = crypto.verifierFromKek(kek) // F-10：单次 KDF 复用 KEK 生成 verifier
    const vekMaterial = crypto.generateVek()
    const wrapped = await crypto.wrapVek(vekMaterial, kek)
    // F-03 修复：SM2 私钥由 VEK 封装（解锁/恢复两条路径均先得 VEK 再解封 SM2，零知识）
    const sm2pair = crypto.generateSm2KeyPair()
    const wrappedSM2Private = await crypto.wrapWithVek(crypto.hexToBytes(sm2pair.privateKey), vekMaterial)
    // F-03 离线恢复短语（PRD §5.19）：32-byte 恢复种子 R -> RK 封装 VEK（第二条解封路径），
    // 并以 VEK 封装 R（wrappedRecoverySeed）供解锁后回显助记词，明文绝不落盘。
    const recoverySeed = crypto.randomBytes(32)
    const rk = await crypto.deriveKek(recoverySeed, RECOVERY_SALT)
    const wrappedVEK_byRK = await crypto.wrapVek(vekMaterial, rk)
    const wrappedRecoverySeed = await crypto.wrapWithVek(recoverySeed, vekMaterial)
    // 安全问题找回（预设 3 题）：答案哈希落盘 + SQ-KEK 封装 VEK（第三条解封路径）。
    // 答案未提供（旧调用 / 测试）则不建立该路径；UI 层强制新安装必须填写。
    let securityQuestions = null
    if (Array.isArray(securityAnswers) && securityAnswers.length === 3 && securityAnswers.every((a) => typeof a === 'string' && a.trim())) {
      const sqSalt = crypto.randomBytes(16)
      const ans = securityAnswers.map((a) => normalizeAnswer(a))
      const answerHmacs = []
      for (let i = 0; i < ans.length; i++) {
        answerHmacs.push(crypto.bytesToB64(await hashAnswer(ans[i], sqSalt)))
      }
      const sqKek = await deriveSqKek(ans, sqSalt)
      const wrappedVEK_bySQ = await crypto.wrapVek(vekMaterial, sqKek)
      securityQuestions = {
        enabled: true,
        questions: SECURITY_QUESTIONS,
        sqSalt: crypto.bytesToB64(sqSalt),
        answerHmacs,
        wrappedVEK_bySQ,
      }
    }
    const deviceId = newId()
    const auth = {
      salt: crypto.bytesToB64(salt),
      verifier,
      kdf,
      wrappedVEK: wrapped,
      wrappedVEK_byRK,
      wrappedRecoverySeed,
      securityQuestions,
      sm2PublicKey: sm2pair.publicKey,
      wrappedSM2Private,
      deviceId,
      deviceName,
      failedAttempts: 0,
      lockUntil: 0,
      createdAt: new Date().toISOString(),
    }
    await this.store.set(KEYS.AUTH, auth)
    await this.store.set(KEYS.ENTRIES, [])
    await this.store.set(KEYS.CATEGORIES, [{ id: UNCATEGORIZED_ID, name: '未分类', system: true }])
    await this.store.set(KEYS.TAGS, [])
    await this.store.set(KEYS.SETTINGS, defaultSettings())
    this.session = { vekMaterial, kek, deviceId, deviceName }
    dbg('vault', 'setup 完成, deviceId=', deviceId)
    return { ok: true, deviceId, deviceName }
  }

  /**
  /** 主密码解锁，解封 VEK 与 SM2 私钥进入内存（PRD §5.11）。 */
  async unlock(masterPassword) {
    const auth = await this.store.get(KEYS.AUTH)
    if (!auth) {
      dbgErr('vault', 'unlock 失败: 保险库未初始化')
      throw new Error('保险库未初始化')
    }
    const now = Date.now()
    // F-02 修复：锁定期间拒绝尝试，给出剩余秒数
    if (auth.lockUntil && now < auth.lockUntil) {
      const secs = Math.ceil((auth.lockUntil - now) / 1000)
      dbg('vault', 'unlock 拒绝: 锁定中, 剩余秒=', secs)
      throw new Error(`账户已临时锁定，请 ${secs} 秒后重试`)
    }
    const salt = crypto.b64ToBytes(auth.salt)
    // 读取保险库各自存储的 KDF 参数；旧保险库（无 kdf 标记）回退 PBKDF2 向后兼容
    let kdf = auth.kdf || { kdf: crypto.KDF.PBKDF2, iterations: 120000 }
    // 安全加固：如果旧保险库使用 Argon2id（App 原生引擎不稳定），
    // 尝试用 Argon2id 解锁；成功后自动迁移到 PBKDF2
    const isArgon2 = kdf.kdf === crypto.KDF.ARGON2ID
    if (isArgon2) {
      console.warn('[vault] 检测到旧 Argon2id KDF，将尝试解锁并迁移到 PBKDF2')
    }
    // 确保 iterations 是数字类型（防止 JSON 序列化后变成字符串）
    if (typeof kdf.iterations === 'string') {
      kdf.iterations = parseInt(kdf.iterations, 10) || PBKDF2_DEFAULT_ITER_FALLBACK
    }
    // F-10：单次 KDF 同时派 KEK 并校验主密码，避免双次 KDF
    const { kek, ok } = await crypto.verifyMasterPasswordAndDerive(masterPassword, salt, auth.verifier, kdf)
    if (!ok) {
      // 失败累计，达阈值后设定指数退避锁定
      auth.failedAttempts = (auth.failedAttempts || 0) + 1
      if (auth.failedAttempts >= MAX_ATTEMPTS) {
        const over = auth.failedAttempts - MAX_ATTEMPTS
        auth.lockUntil = now + LOCKOUT_BASE_MS * Math.pow(2, over)
      }
      await this.store.set(KEYS.AUTH, auth)
      addAuditLog(AuditTypes.VAULT_UNLOCK_FAILED, 'failure')
      dbg('vault', 'unlock 失败: 主密码错误, 失败计数=', auth.failedAttempts, 'argon2=', isArgon2)
      // P4：失败擦除策略。用户已开启 wipeEnabled 且累计失败次数达到 wipeThreshold 时，
      // 立即擦除保险库（不可恢复）。在抛出错误前先擦，否则 isInitializedSync() 还可能误判。
      // 错误信息特殊标记（wipe=true），lock.vue 据此跳转 setup 页并提示。
      let wiped = false
      try {
        const settings = (await this.store.get(KEYS.SETTINGS)) || defaultSettings()
        const wipeEnabled = !!settings.wipeEnabled
        const wipeThreshold = Number.isFinite(settings.wipeThreshold) ? settings.wipeThreshold : 10
        if (wipeEnabled && auth.failedAttempts >= wipeThreshold) {
          await this.wipeVault('failed_attempts')
          wiped = true
        }
      } catch (e) {
        // settings 读取失败时不影响正常失败提示
        dbg('vault', 'unlock 失败: wipe 检查异常', e && e.message)
      }
      let err
      if (wiped) {
        err = new Error('主密码错误次数过多，保险库已擦除，请重新设置')
        err.wiped = true
      } else {
        err = isArgon2
          ? new Error('旧版 Argon2id 保险库无法稳定解锁，请点击「重置保险库」清除后重新设置')
          : new Error('主密码错误')
      }
      throw err
    }
    dbg('vault', 'unlock 校验通过, 解封 VEK')
    const vekMaterial = await crypto.unwrapVek(auth.wrappedVEK, kek)

    const sm2PrivateKeyHex = crypto.bytesToHex(await crypto.unwrapWithVek(auth.wrappedSM2Private, vekMaterial))
    this.session = { vekMaterial, kek, deviceId: auth.deviceId, deviceName: auth.deviceName, sm2PrivateKeyHex }

    // KDF 迁移：如果原来是 Argon2id，解锁成功后用 PBKDF2 重新封装
    if (isArgon2) {
      try {
        const newKdf = crypto.selectKdfParams()
        const newKek = await crypto.deriveKek(masterPassword, salt, newKdf)
        const newWrappedVEK = await crypto.wrapVek(vekMaterial, newKek)
        const newVerifier = crypto.verifierFromKek(newKek)
        auth.wrappedVEK = newWrappedVEK
        auth.verifier = newVerifier
        auth.kdf = newKdf
      } catch (e) {
        console.error('[vault] KDF 迁移失败（不影响本次解锁）:', e.message)
      }
    }

    // 成功后清零失败计数与锁定
    auth.failedAttempts = 0
    auth.lockUntil = 0
    await this.store.set(KEYS.AUTH, auth)
    addAuditLog(AuditTypes.VAULT_UNLOCK, 'success')
    // 升级迁移：清除旧版本（tombstone 时期）残留的「删除标记」空壳，避免其占着位置导致导入旧备份无法恢复
    await this._migrateClearOldTombstones()
    dbg('vault', 'unlock 成功, deviceId=', auth.deviceId)
    return { ok: true, deviceId: auth.deviceId, deviceName: auth.deviceName }
  }

  /**
   * 一次性迁移：清除旧版本（tombstone 时期）删除条目时写入的「删除标记」空壳记录。
   * 这类记录特征为 deletedAt 有值且 encryptedPayload 为空（已无账号密码）。
   * 物理删除改造后不再产生 tombstone，但旧版 App 已在用户设备上写入，需升级时清掉，
   * 否则其 version 会在导入旧备份时 last-write-win 胜出，导致「导入成功但列表为空」。
   * 幂等：无残留时直接返回，不写存储。
   */
  async _migrateClearOldTombstones() {
    const entries = await this._readEntries()
    if (!Array.isArray(entries) || entries.length === 0) return
    if (!entries.some((e) => e.deletedAt && !e.encryptedPayload)) return // 无旧 tombstone，无需迁移
    const cleaned = entries.filter((e) => !(e.deletedAt && !e.encryptedPayload))
    await this.store.set(KEYS.ENTRIES, cleaned)
    dbg('vault', '迁移: 清除旧 tombstone 数量=', entries.length - cleaned.length)
  }

  /** 修改主密码：验证旧密码后重封装 VEK，更新 auth。 */
  async changeMasterPassword(oldPassword, newPassword) {
    dbg('vault', 'changeMasterPassword 开始')
    const auth = await this.store.get(KEYS.AUTH)
    if (!auth) throw new Error('保险库未初始化')
    const { vekMaterial } = this._requireSession()
    const salt = crypto.b64ToBytes(auth.salt)
    let kdf = auth.kdf || getDefaultKdfOptions()
    if (typeof kdf.iterations === 'string') {
      kdf.iterations = parseInt(kdf.iterations, 10) || PBKDF2_DEFAULT_ITER_FALLBACK
    }
    const { kek: oldKek, ok } = await crypto.verifyMasterPasswordAndDerive(oldPassword, salt, auth.verifier, kdf)
    if (!ok) {
      dbg('vault', 'changeMasterPassword 失败: 旧主密码错误')
      throw new Error('旧主密码错误')
    }
    dbg('vault', 'changeMasterPassword 旧密码校验通过, 重封装 VEK')
    const newKdf = crypto.selectKdfParams()
    const newSalt = crypto.randomBytes(16)
    const newKek = await crypto.deriveKek(newPassword, newSalt, newKdf)
    const newVerifier = crypto.verifierFromKek(newKek)
    const newWrappedVEK = await crypto.wrapVek(vekMaterial, newKek)
    auth.salt = crypto.bytesToB64(newSalt)
    auth.verifier = newVerifier
    auth.kdf = newKdf
    auth.wrappedVEK = newWrappedVEK
    auth.failedAttempts = 0
    auth.lockUntil = 0
    await this.store.set(KEYS.AUTH, auth)
    // 若已开启生物识别，同步更新 secureStore 中的加密凭据，避免解锁失效
    if (await secureStore.hasItem('masterPwd')) {
      await secureStore.setItem('masterPwd', newPassword)
    }
    this.session.kek = newKek
    addAuditLog(AuditTypes.CHANGE_MASTER_PASSWORD, 'success')
    return { ok: true }
  }

  /**
   * 仅校验主密码是否正确，不修改 auth、不写入解锁日志、不影响失败计数。
   * 用于「清空审计日志」等需要二次确认主密码的场景（避免误清）。
   */
  async verifyPassword(password) {
    const auth = await this.store.get(KEYS.AUTH)
    if (!auth) throw new Error('保险库未初始化')
    const salt = crypto.b64ToBytes(auth.salt)
    let kdf = auth.kdf || getDefaultKdfOptions()
    if (typeof kdf.iterations === 'string') {
      kdf.iterations = parseInt(kdf.iterations, 10) || PBKDF2_DEFAULT_ITER_FALLBACK
    }
    const ok = await crypto.verifyMasterPassword(password, salt, auth.verifier, kdf)
    dbg('vault', 'verifyPassword ok=', ok)
    return ok
  }

  /** 获取内存中的 SM2 私钥（十六进制）。保留的信封加密能力（当前无云同步功能，仅测试覆盖）。未解锁返回 null。 */
  getSm2PrivateKeyHex() {
    return this.session ? this.session.sm2PrivateKeyHex || null : null
  }

  /**
   * 获取离线恢复助记词（BIP39 风格，24 词）。须在已解锁会话中调用；
   * 由 wrappedRecoverySeed（VEK 封装）还原种子后编码，明文绝不落盘。
   */
  async getRecoveryPhrase() {
    const { vekMaterial } = this._requireSession()
    const auth = await this.store.get(KEYS.AUTH)
    if (!auth || !auth.wrappedRecoverySeed) throw new Error('保险库未初始化恢复短语')
    const seed = await crypto.unwrapWithVek(auth.wrappedRecoverySeed, vekMaterial)
    return (await entropyToMnemonic(seed)).join(' ')
  }

  /**
   * 使用离线恢复助记词重建保险库（PRD §5.19）：忘记主密码时的兜底恢复。
   * 通过恢复种子派生 RK，解封 VEK 与 SM2，并允许用户重设主密码。
   * @param {string} mnemonic 24 词助记词（空白分隔）
   * @param {string} newMasterPassword 重设后的主密码
   * @param {string} [deviceName]
   */
  async recoverWithMnemonic(mnemonic, newMasterPassword, deviceName) {
    const auth = await this.store.get(KEYS.AUTH)
    if (!auth) throw new Error('保险库未初始化')
    if (!auth.wrappedVEK_byRK) throw new Error('当前保险库不支持助记词恢复（需重新初始化）')
    const seed = await mnemonicToEntropy(mnemonic)
    if (seed.length !== 32) throw new Error('恢复短语熵长度非法')
    const rk = await crypto.deriveKek(seed, RECOVERY_SALT)
    const vekMaterial = await crypto.unwrapVek(auth.wrappedVEK_byRK, rk)
    // 用新主密码重设 KEK / verifier，并重封装 VEK（RK 解封路径保持不变，旧主密码随之失效）
    const kdf = auth.kdf || getDefaultKdfOptions()
    const salt = crypto.randomBytes(16)
    const kek = await crypto.deriveKek(newMasterPassword, salt, kdf)
    const verifier = await crypto.deriveVerifier(newMasterPassword, salt, kdf)
    auth.wrappedVEK = await crypto.wrapVek(vekMaterial, kek)
    auth.salt = crypto.bytesToB64(salt)
    auth.verifier = verifier
    auth.kdf = kdf
    auth.failedAttempts = 0
    auth.lockUntil = 0
    if (deviceName) auth.deviceName = deviceName
    await this.store.set(KEYS.AUTH, auth)
    const sm2PrivateKeyHex = crypto.bytesToHex(await crypto.unwrapWithVek(auth.wrappedSM2Private, vekMaterial))
    this.session = { vekMaterial, kek, deviceId: auth.deviceId, deviceName: auth.deviceName, sm2PrivateKeyHex }
    return { ok: true, deviceId: auth.deviceId, deviceName: auth.deviceName }
  }

  /**
   * 校验 3 个安全问题答案（逐题比对加盐哈希），返回哪几题错误，便于 UI 精准提示。
   * @param {string[]} answers 用户当前输入的 3 个答案（原始字符串，内部归一化）
   * @returns {Promise<{ok:boolean, enabled:boolean, wrongIndices:number[]}>}
   */
  async verifySecurityAnswers(answers) {
    const auth = await this.store.get(KEYS.AUTH)
    if (!auth || !auth.securityQuestions || !auth.securityQuestions.enabled) {
      return { ok: false, enabled: false, wrongIndices: [] }
    }
    const { sqSalt, answerHmacs } = auth.securityQuestions
    const sqSaltBytes = crypto.b64ToBytes(sqSalt)
    const wrong = []
    for (let i = 0; i < answerHmacs.length; i++) {
      const input = answers && answers[i] !== undefined ? answers[i] : ''
      const h = crypto.bytesToB64(await hashAnswer(normalizeAnswer(input), sqSaltBytes))
      if (!constantTimeEqual(crypto.b64ToBytes(h), crypto.b64ToBytes(answerHmacs[i]))) wrong.push(i)
    }
    return { ok: wrong.length === 0, enabled: true, wrongIndices: wrong }
  }

  /**
   * 通过安全问题重置主密码（保留保险库数据，与 recoverWithMnemonic 同构）。
   * 校验答案 → 用 SQ-KEK 解封 VEK → 以新主密码重封装 VEK / 更新 verifier。
   * 答案与 VEK 均未变，故 wrappedVEK_byRK（助记词）与 wrappedVEK_bySQ（本路径）依旧有效。
   * @param {string[]} answers 3 个答案（原始字符串）
   * @param {string} newMasterPassword 重设后的主密码
   * @param {string} [deviceName]
   */
  async recoverWithSecurityQuestions(answers, newMasterPassword, deviceName) {
    const auth = await this.store.get(KEYS.AUTH)
    if (!auth) throw new Error('保险库未初始化')
    if (!auth.securityQuestions || !auth.securityQuestions.enabled) {
      throw new Error('尚未设置安全问题，无法用此方式重置（可改用「重置保险库」清空后重设）')
    }
    const { ok, wrongIndices } = await this.verifySecurityAnswers(answers)
    if (!ok) {
      const which = wrongIndices.length ? `（第 ${wrongIndices.map((i) => i + 1).join('、')} 题答案错误）` : ''
      throw new Error('安全问题答案不正确' + which)
    }
    const sqSaltBytes = crypto.b64ToBytes(auth.securityQuestions.sqSalt)
    const sqKek = await deriveSqKek(answers.map((a) => normalizeAnswer(a)), sqSaltBytes)
    const vekMaterial = await crypto.unwrapVek(auth.securityQuestions.wrappedVEK_bySQ, sqKek)

    const kdf = auth.kdf || getDefaultKdfOptions()
    const salt = crypto.randomBytes(16)
    const kek = await crypto.deriveKek(newMasterPassword, salt, kdf)
    const verifier = await crypto.deriveVerifier(newMasterPassword, salt, kdf)
    auth.wrappedVEK = await crypto.wrapVek(vekMaterial, kek)
    auth.salt = crypto.bytesToB64(salt)
    auth.verifier = verifier
    auth.kdf = kdf
    auth.failedAttempts = 0
    auth.lockUntil = 0
    if (deviceName) auth.deviceName = deviceName
    await this.store.set(KEYS.AUTH, auth)

    const sm2PrivateKeyHex = crypto.bytesToHex(await crypto.unwrapWithVek(auth.wrappedSM2Private, vekMaterial))
    this.session = { vekMaterial, kek, deviceId: auth.deviceId, deviceName: auth.deviceName, sm2PrivateKeyHex }

    // 若已开启生物识别，同步更新 secureStore 中的加密凭据，避免解锁失效
    if (await secureStore.hasItem('masterPwd')) {
      await secureStore.setItem('masterPwd', newMasterPassword)
    }
    addAuditLog(AuditTypes.RESET_MASTER_PASSWORD_BY_SQ, 'success')
    return { ok: true, deviceId: auth.deviceId, deviceName: auth.deviceName }
  }

  /**
   * 在已解锁会话中为当前 VEK 建立 / 覆盖安全问题封装（设置页「安全问题」使用）。
   * 需已解锁（VEK 在内存），不要求再次输入主密码——调用方（设置页）已是认证态。
   * @param {string[]} answers 3 个答案（原始字符串）
   */
  async setSecurityQuestions(answers) {
    const { vekMaterial } = this._requireSession()
    const auth = await this.store.get(KEYS.AUTH)
    if (!auth) throw new Error('保险库未初始化')
    if (!Array.isArray(answers) || answers.length !== 3 || !answers.every((a) => typeof a === 'string' && a.trim())) {
      throw new Error('请完整填写 3 个安全问题的答案')
    }
    const sqSalt = crypto.randomBytes(16)
    const ans = answers.map((a) => normalizeAnswer(a))
    const answerHmacs = []
    for (let i = 0; i < ans.length; i++) {
      answerHmacs.push(crypto.bytesToB64(await hashAnswer(ans[i], sqSalt)))
    }
    const sqKek = await deriveSqKek(ans, sqSalt)
    const wrappedVEK_bySQ = await crypto.wrapVek(vekMaterial, sqKek)
    auth.securityQuestions = {
      enabled: true,
      questions: SECURITY_QUESTIONS,
      sqSalt: crypto.bytesToB64(sqSalt),
      answerHmacs,
      wrappedVEK_bySQ,
    }
    await this.store.set(KEYS.AUTH, auth)
    return { ok: true }
  }

  /** 读取安全问题配置（仅返回是否启用与问题文本，不含任何哈希 / 盐）。 */
  async getSecurityQuestions() {
    const auth = await this.store.get(KEYS.AUTH)
    if (!auth || !auth.securityQuestions || !auth.securityQuestions.enabled) {
      return { enabled: false, questions: SECURITY_QUESTIONS }
    }
    return { enabled: true, questions: auth.securityQuestions.questions || SECURITY_QUESTIONS }
  }

  /** 同步判断是否已设置安全问题（供锁屏页决定是否展示「忘记主密码」入口）。 */
  hasSecurityQuestionsSync() {
    const auth = this.store.getSync && this.store.getSync(KEYS.AUTH)
    return !!(auth && auth.securityQuestions && auth.securityQuestions.enabled)
  }

  lock() {
    this.session = null
  }

  /**
   * 手动「立即锁定」时设置：本次进入锁屏页不自动弹出生物识别，直接展示密码解锁界面。
   * 由 lock 页 onShow 读取后清除，避免影响后续正常的生物识别自动解锁。
   */
  suppressBiometricOnce = false

  /**
   * 外部 Activity（如系统文件选择器 SAF）进行中时为 true。
   * App 进入后台时若此标志为 true，则跳过自动锁定——
   * 否则在系统文件选择对话框打开期间（App 已退到后台）保险库会被清空，
   * 用户选好文件返回时因会话丢失而保存失败（PRD 使用场景）。
   * 由 fileIO.js 在调起 / 结束 SAF 时维护。
   */
  suppressBackgroundLock = false

  setSuppressBackgroundLock(v) {
    this.suppressBackgroundLock = !!v
  }

  lockAndStayOnPassword() {
    this.lock()
    this.suppressBiometricOnce = true
  }
  /**

   * 擦除保险库：清空所有 vault.* 存储 + secureStore（生物识别凭据） + 内存会话。
   * 不可恢复！由 unlock 在失败次数达到 settings.wipeThreshold 时调用（PRD §5.11 / §9 P4）。
   * 注意：不清 pm_audit_log，让用户事后能在「本地审计日志」中看到擦除事件。
   */
  async wipeVault(reason = 'manual') {
    // 先清内存会话，避免任何代码在清盘后继续用 VEK 落数据
    this.session = null
    // 清空所有 vault.* 键（auth/entries/categories/tags/settings）
    for (const k of Object.values(KEYS)) {
      try {
        await this.store.remove(k)
      } catch (e) { /* ignore single key failure */ }
    }
    // 同步兜底：直接走 uni.removeStorageSync 二次清理，防止某些后端缓存未生效
    try {
      if (typeof uni !== 'undefined' && uni.removeStorageSync) {
        for (const k of Object.values(KEYS)) {
          try { uni.removeStorageSync(k) } catch (e) { /* ignore */ }
        }
      }
    } catch (e) { /* ignore */ }
    // 清空 secureStore（生物识别凭据、可能存在的 2FA 凭据）
    try {
      await secureStore.clearAll()
    } catch (e) {
      dbgErr('vault', 'wipeVault: secureStore.clearAll 失败', e && e.message)
    }
    addAuditLog(AuditTypes.VAULT_WIPED_BY_FAILED_ATTEMPTS, 'success')
    dbg('vault', 'wipeVault 完成, reason=', reason)
    return { ok: true, reason }
  }

  isUnlocked() {
    return !!this.session
  }

  /** 获取内存中的 VEK 材料（仅备份/恢复场景使用，绝不落盘）。 */
  getVekMaterial() {
    return this.session ? this.session.vekMaterial : null
  }

  _requireSession() {
    if (!this.session) throw new Error('保险库已锁定，请先解锁')
    return this.session
  }

  /* --------------------------- 类别 / 标签 映射 --------------------------- */

  async _readCategories() {
    return (await this.store.get(KEYS.CATEGORIES)) || []
  }
  async _readTags() {
    return (await this.store.get(KEYS.TAGS)) || []
  }
  async _readEntries() {
    return (await this.store.get(KEYS.ENTRIES)) || []
  }

  async categoryByName(name) {
    return (await this._readCategories()).find((c) => c.name === name) || null
  }
  async tagByName(name) {
    return (await this._readTags()).find((t) => t.name === name) || null
  }

  /** 解析分类名称 → id（不存在则创建，便于表单直接选填新分类）。 */
  async _resolveCategoryId(name) {
    if (!name) return UNCATEGORIZED_ID
    let cat = await this.categoryByName(name)
    if (!cat) {
      cat = { id: newId(), name, system: false }
      const cats = await this._readCategories()
      cats.push(cat)
      await this.store.set(KEYS.CATEGORIES, cats)
    }
    return cat.id
  }

  /** 解析多个标签名称 → id 列表（不存在则创建）。 */
  async _resolveTagIds(names) {
    const list = Array.isArray(names) ? names : names ? [names] : []
    const result = []
    const tags = await this._readTags()
    for (const n of list) {
      if (!n) continue
      let t = tags.find((x) => x.name === n)
      if (!t) {
        t = { id: newId(), name: n }
        tags.push(t)
        await this.store.set(KEYS.TAGS, tags)
      }
      if (!result.includes(t.id)) result.push(t.id)
    }
    return result
  }

  async _categoryNameById(id) {
    const c = (await this._readCategories()).find((x) => x.id === id)
    return c ? c.name : '未分类'
  }
  async _tagNamesByIds(ids) {
    const tags = await this._readTags()
    return (ids || []).map((id) => {
      const t = tags.find((x) => x.id === id)
      return t ? t.name : null
    }).filter(Boolean)
  }

  /* --------------------------------- 条目 --------------------------------- */

  /**
   * 新增条目。
   * @param {object} input {type,title,account,password,url,note,body,categoryName,tagNames,favorite,customFields}
   */
  async addEntry(input) {
    const s = this._requireSession()
    dbg('vault', 'addEntry type=', input.type, 'title=', input.title)
    const {
      type = 'account',
      title,
      account = '',
      password = '',
      url = '',
      note = '',
      body = '',
      categoryName,
      tagNames,
      favorite = false,
      customFields = [],
      secret = '',
      issuer = '',
      label = '',
      algorithm = 'SHA1',
      digits = 6,
      period = 30,
    } = input
    if (!title || !type) throw new Error('标题与条目类型为必填')
    if (type === 'account' && (!account || !password)) throw new Error('账号需填写条目账号与账号密码')
    if (type === 'totp' && !secret) throw new Error('动态验证码需填写密钥 (secret)')

    const plain = { type, title, account, password, url, note, body, customFields, secret, issuer, label, algorithm, digits, period }
    const categoryId = await this._resolveCategoryId(categoryName)
    const tagIds = await this._resolveTagIds(tagNames)
    const encryptedPayload = await crypto.encryptEntry(plain, s.vekMaterial)

    const now = new Date().toISOString()
    const record = {
      id: newId(),
      type,
      categoryId,
      tagIds,
      favorite: !!favorite,
      encryptedPayload,
      createdAt: now,
      updatedAt: now,
      version: 1,
      syncState: 'pending', // 待同步
      deletedAt: null,
    }
    const entries = await this._readEntries()
    entries.push(record)
    await this.store.set(KEYS.ENTRIES, entries)
    // 验证写入是否成功（防御性：App 存储偶发异步问题）
    const verify = await this._readEntries()
    if (!verify.some((e) => e.id === record.id)) {
      console.error('[vault] 条目写入后验证失败！记录可能未持久化。entries count:', verify.length)
      throw new Error('条目保存失败：存储写入异常')
    }
    return this._toSummary(record)
  }

  /** 更新条目（合并明文后重新加密，版本号 +1）。 */
  async updateEntry(id, patch) {
    dbg('vault', 'updateEntry id=', id)
    const s = this._requireSession()
    const entries = await this._readEntries()
    const idx = entries.findIndex((e) => e.id === id)
    if (idx < 0) {
      dbgErr('vault', 'updateEntry 失败: 条目不存在', id)
      throw new Error('条目不存在')
    }
    const record = entries[idx]
    if (!record.encryptedPayload) throw new Error('该条目已被删除，无法编辑')

    const current = await crypto.decryptEntry(record.encryptedPayload, s.vekMaterial)
    const plain = {
      type: patch.type ?? current.type,
      title: patch.title ?? current.title,
      account: patch.account ?? current.account,
      password: patch.password ?? current.password,
      url: patch.url ?? current.url,
      note: patch.note ?? current.note,
      body: patch.body ?? current.body,
      customFields: patch.customFields ?? current.customFields ?? [],
      secret: patch.secret ?? current.secret ?? '',
      issuer: patch.issuer ?? current.issuer ?? '',
      label: patch.label ?? current.label ?? '',
      algorithm: patch.algorithm ?? current.algorithm ?? 'SHA1',
      digits: patch.digits ?? current.digits ?? 6,
      period: patch.period ?? current.period ?? 30,
    }
    if (!plain.title) throw new Error('标题为必填')
    if (plain.type === 'account' && (!plain.account || !plain.password)) {
      throw new Error('账号需填写条目账号与账号密码')
    }
    if (plain.type === 'totp' && !plain.secret) {
      throw new Error('动态验证码需填写密钥 (secret)')
    }

    if (patch.categoryName !== undefined) record.categoryId = await this._resolveCategoryId(patch.categoryName)
    if (patch.tagNames !== undefined) record.tagIds = await this._resolveTagIds(patch.tagNames)

    record.encryptedPayload = await crypto.encryptEntry(plain, s.vekMaterial)
    record.favorite = patch.favorite !== undefined ? !!patch.favorite : record.favorite
    record.updatedAt = new Date().toISOString()
    record.version = (record.version || 0) + 1
    record.syncState = 'pending'
    entries[idx] = record
    await this.store.set(KEYS.ENTRIES, entries)
    return this._toSummary(record)
  }

  /** 解密单个条目明文（仅在内存中持有，调用方负责用完即清）。 */
  async getEntry(id) {
    dbg('vault', 'getEntry id=', id)
    const s = this._requireSession()
    const entries = await this._readEntries()
    const record = entries.find((e) => e.id === id)
    if (!record) {
      dbgErr('vault', 'getEntry 失败: 条目不存在', id)
      throw new Error('条目不存在')
    }
    if (!record.encryptedPayload) {
      // 已安全删除（仅剩 tombstone），无内容可读
      throw new Error('该条目数据已被删除，无法读取')
    }
    const plain = await crypto.decryptEntry(record.encryptedPayload, s.vekMaterial)
    return {
      id: record.id,
      type: record.type,
      favorite: record.favorite,
      categoryName: await this._categoryNameById(record.categoryId),
      tagNames: await this._tagNamesByIds(record.tagIds),
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      version: record.version,
      syncState: record.syncState,
      deletedAt: record.deletedAt,
      ...plain,
    }
  }

  _toSummary(record) {
    return {
      id: record.id,
      type: record.type,
      favorite: record.favorite,
      categoryId: record.categoryId,
      tagIds: record.tagIds,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      version: record.version,
      syncState: record.syncState,
      deletedAt: record.deletedAt,
    }
  }

  /**
   * 列出条目（解密后构建摘要）。
   * @param {object} opts {categoryName, favoriteOnly, search, mask}
   */
  async listEntries(opts = {}) {
    dbg('vault', 'listEntries opts=', JSON.stringify({ ...opts, search: opts.search ? '***' : '' }))
    const s = this._requireSession()
    const { categoryName, favoriteOnly = false, search = '', mask = true, excludeTypes = [] } = opts
    const entries = await this._readEntries()
    const cats = await this._readCategories()
    const tags = await this._readTags()
    // 预建 id→对象索引，避免循环内 O(N·C)/O(N·T) 嵌套 find
    const catMap = new Map(cats.map((c) => [c.id, c]))
    const tagMap = new Map(tags.map((t) => [t.id, t]))
    const searchLower = search ? search.toLowerCase() : ''

    // 详细诊断：便于排查「导入成功但列表为空」
    const typeCount = {}
    for (const rec of entries) {
      typeCount[rec.type || 'unknown'] = (typeCount[rec.type || 'unknown'] || 0) + 1
    }
    dbg('vault', 'listEntries 原始条目数=', entries.length, '类型分布=', typeCount)

    const out = []
    let decryptFailures = 0
    const skipped = { excludedType: 0, category: 0, favorite: 0, search: 0 }
    for (const rec of entries) {
      if (excludeTypes && excludeTypes.length && excludeTypes.includes(rec.type)) { skipped.excludedType++; continue }
      const cat = rec.categoryId != null ? catMap.get(rec.categoryId) : undefined
      if (categoryName && (cat ? cat.name : '未分类') !== categoryName) { skipped.category++; continue }
      if (favoriteOnly && !rec.favorite) { skipped.favorite++; continue }

      let plain
      try {
        plain = await crypto.decryptEntry(rec.encryptedPayload, s.vekMaterial)
      } catch (decryptErr) {
        // 单条解密失败（旧 VEK 加密的残留条目等）跳过，不影响其他条目展示
        decryptFailures++
        console.warn('[vault] 条目解密失败，跳过:', rec.id, decryptErr.message)
        continue
      }
      if (searchLower) {
        const hay = [plain.title, plain.account, plain.note, plain.body, plain.issuer, plain.label]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
        if (!hay.includes(searchLower)) { skipped.search++; continue }
      }
      out.push({
        id: rec.id,
        type: rec.type,
        title: plain.title,
        account: mask ? maskAccount(plain.account) : plain.account,
        issuer: plain.issuer || '',
        label: plain.label || '',
        algorithm: plain.algorithm || 'SHA1',
        digits: plain.digits || 6,
        period: plain.period || 30,
        categoryName: cat ? cat.name : '未分类',
        tagNames: rec.tagIds ? rec.tagIds.map((id) => (tagMap.get(id) || {}).name).filter(Boolean) : [],
        favorite: !!rec.favorite,
        syncState: rec.syncState,
        updatedAt: rec.updatedAt,
      })
    }
    out.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
    dbg('vault', 'listEntries 返回条数=', out.length, '解密失败跳过=', decryptFailures, '过滤统计=', skipped)
    return out
  }

  /** 全文搜索（复用 listEntries 的搜索逻辑）。 */
  async search(keyword) {
    return this.listEntries({ search: keyword, mask: true })
  }

  /**
   * 彻底删除（物理删除，不可恢复）。
   * 直接从 vault.entries 中移除整条记录，不保留 tombstone/回收站。
   * 删除后本地不再有任何该条目的痕迹（包括账号/密码密文与删除标记），
   * 因此无法从本地恢复；用户如需恢复，只能依赖之前的备份重新导入。
   */
  async deleteEntry(id) {
    dbg('vault', 'deleteEntry id=', id)
    const entries = await this._readEntries()
    const idx = entries.findIndex((e) => e.id === id)
    if (idx < 0) {
      dbgErr('vault', 'deleteEntry 失败: 条目不存在', id)
      throw new Error('条目不存在')
    }
    entries.splice(idx, 1)
    await this.store.set(KEYS.ENTRIES, entries)
    return { ok: true }
  }


  /* ------------------------------- 分类管理 ------------------------------- */

  async listCategories() {
    const cats = await this._readCategories()
    const entries = await this._readEntries()
    return cats.map((c) => ({
      ...c,
      count: entries.filter((e) => e.categoryId === c.id).length,
    }))
  }

  async addCategory(name) {
    if (!name || !name.trim()) throw new Error('分类名称不可为空')
    const cats = await this._readCategories()
    if (cats.some((c) => c.name === name)) throw new Error('分类名称已存在')
    const cat = { id: newId(), name, system: false }
    cats.push(cat)
    await this.store.set(KEYS.CATEGORIES, cats)
    return cat
  }

  async renameCategory(oldName, newName) {
    const cats = await this._readCategories()
    const target = cats.find((c) => c.name === oldName)
    if (!target) throw new Error('原分类不存在')
    if (target.system) throw new Error('系统分类不可重命名')
    if (cats.some((c) => c.name === newName && c.id !== target.id)) throw new Error('分类名称已存在')
    target.name = newName
    await this.store.set(KEYS.CATEGORIES, cats)
    return { ok: true }
  }

  /** 删除分类，其下条目归入「未分类」（防 ID 失效导致条目丢失，PRD §5.3）。 */
  async deleteCategory(name, targetName = '未分类') {
    const cats = await this._readCategories()
    const target = cats.find((c) => c.name === name)
    if (!target) throw new Error('分类不存在')
    if (target.system) throw new Error('系统分类不可删除')
    const dst = cats.find((c) => c.name === targetName) || cats.find((c) => c.id === UNCATEGORIZED_ID)
    const entries = await this._readEntries()
    for (const e of entries) {
      if (e.categoryId === target.id) {
        e.categoryId = dst.id
        // F-05 修复：分类重分配需标记同步待推送
        e.version = (e.version || 0) + 1
        e.syncState = 'pending'
      }
    }
    await this.store.set(KEYS.ENTRIES, entries)
    await this.store.set(KEYS.CATEGORIES, cats.filter((c) => c.id !== target.id))
    return { ok: true, reassignedTo: dst.name }
  }

  /* -------------------------------- 标签管理 ------------------------------- */

  async listTags() {
    const tags = await this._readTags()
    const entries = await this._readEntries()
    return tags.map((t) => ({
      ...t,
      count: entries.filter((e) => e.tagIds && e.tagIds.includes(t.id)).length,
    }))
  }

  async addTag(name) {
    if (!name || !name.trim()) throw new Error('标签名称不可为空')
    const tags = await this._readTags()
    if (tags.some((t) => t.name === name)) throw new Error('标签名称已存在')
    const tag = { id: newId(), name }
    tags.push(tag)
    await this.store.set(KEYS.TAGS, tags)
    return tag
  }

  async renameTag(oldName, newName) {
    const tags = await this._readTags()
    const target = tags.find((t) => t.name === oldName)
    if (!target) throw new Error('原标签不存在')
    if (tags.some((t) => t.name === newName && t.id !== target.id)) throw new Error('标签名称已存在')
    target.name = newName
    await this.store.set(KEYS.TAGS, tags)
    return { ok: true }
  }

  async deleteTag(name) {
    const tags = await this._readTags()
    const target = tags.find((t) => t.name === name)
    if (!target) throw new Error('标签不存在')
    const entries = await this._readEntries()
    for (const e of entries) {
      if (e.tagIds && e.tagIds.includes(target.id)) {
        e.tagIds = e.tagIds.filter((id) => id !== target.id)
        // F-05 修复：标签移除需标记同步待推送
        e.version = (e.version || 0) + 1
        e.syncState = 'pending'
      }
    }
    await this.store.set(KEYS.ENTRIES, entries)
    await this.store.set(KEYS.TAGS, tags.filter((t) => t.id !== target.id))
    return { ok: true }
  }

  /** 合并标签：源名称合并入目标名称，条目关联自动迁移（PRD §5.4）。 */
  async mergeTag(srcName, dstName) {
    const tags = await this._readTags()
    const src = tags.find((t) => t.name === srcName)
    const dst = tags.find((t) => t.name === dstName)
    if (!src) throw new Error('源标签不存在')
    if (!dst) throw new Error('目标标签不存在')
    if (src.id === dst.id) throw new Error('源与目标不能相同')
    const entries = await this._readEntries()
    for (const e of entries) {
      if (e.tagIds && e.tagIds.includes(src.id)) {
        e.tagIds = e.tagIds.filter((id) => id !== src.id)
        if (!e.tagIds.includes(dst.id)) e.tagIds.push(dst.id)
        // F-05 修复：标签合并需标记同步待推送
        e.version = (e.version || 0) + 1
        e.syncState = 'pending'
      }
    }
    await this.store.set(KEYS.ENTRIES, entries)
    await this.store.set(KEYS.TAGS, tags.filter((t) => t.id !== src.id))
    return { ok: true }
  }

  /* ------------------------------ 密码健康体检 ----------------------------- */

  async healthCheck() {
    const s = this._requireSession()
    const entries = (await this._readEntries()).filter((e) => e.type === 'account')
    const weak = []
    const plainList = []
    let skipped = 0
    for (const rec of entries) {
      let plain
      try {
        plain = await crypto.decryptEntry(rec.encryptedPayload, s.vekMaterial)
      } catch (decryptErr) {
        console.warn('[vault] 健康体检跳过无法解密的条目:', rec.id, decryptErr.message)
        skipped++
        continue
      }
      const pwd = plain.password || ''
      const assessment = evaluatePassword(pwd)
      plainList.push({ id: rec.id, title: plain.title, accountPassword: pwd })
      if (assessment.level === 'weak' || assessment.hitWeakLib) {
        weak.push({
          id: rec.id,
          title: plain.title,
          categoryName: await this._categoryNameById(rec.categoryId),
          level: assessment.level,
        })
      }
    }
    const { groups, groupCount } = findDuplicatePasswords(plainList, s.kek)
    const duplicates = groups.map((g) => ({
      fingerprint: g.fingerprint,
      count: g.count,
      entries: g.entries,
    }))
    dbg('vault', 'healthCheck 完成 total=', entries.length - skipped, 'weak=', weak.length, 'dupGroups=', groupCount, 'skipped=', skipped)
    return {
      total: entries.length - skipped,
      weakCount: weak.length,
      duplicateGroupCount: groupCount,
      weak,
      duplicates,
      skipped,
    }
  }

  /* --------------------------- 加密导出 / 导入 ---------------------------- */

  /** 加密导出（备份）.enc：以 VEK 加密完整保险库快照（PRD §5.19）。 */
  async exportVault(fileName = 'vault-backup') {
    dbg('vault', 'exportVault 开始')
    const s = this._requireSession()
    const snapshot = {
      entries: await this._readEntries(),
      categories: await this._readCategories(),
      tags: await this._readTags(),
      exportedAt: new Date().toISOString(),
    }
    const payload = await crypto.encryptEntry(snapshot, s.vekMaterial)
    dbg('vault', 'exportVault 完成, 条目数=', snapshot.entries.length)
    return { fileName, payload, note: '需主密码（VEK）方可解密恢复' }
  }

  /**
   * 导入加密导出文件（需已解锁，VEK 在内存）。
   * F-06 修复：由「整体覆盖」改为冲突合并，保留本地独有条目，避免导入即丢失数据。
   *  - 条目：复用 mergeEntries（last-write-win，PRD §5.18），导入胜出者标记 syncState='pending'
   *  - 分类/标签：按 id 合并，远程覆盖本地同名字段；系统「未分类」始终保留
   */
  async importVault(payload) {
    dbg('vault', 'importVault 开始')
    const s = this._requireSession()
    const snapshot = await crypto.decryptEntry(payload, s.vekMaterial)
    const localEntries = await this._readEntries()
    // 从源头过滤导入快照中的旧 tombstone（有 deletedAt 且无 encryptedPayload 的空壳），
    // 避免其进入合并后占着位置、阻断正常条目的恢复。
    const importedEntries = (snapshot.entries || []).filter((e) => !(e.deletedAt && !e.encryptedPayload))
    dbg('vault', 'importVault 本地条目数=', localEntries.length, '导入条目数=', importedEntries.length)
    if (localEntries.length > 0) {
      const first = localEntries[0]
      dbg('vault', 'importVault 本地第一条目 id=', first.id, 'type=', first.type, 'deletedAt=', first.deletedAt, 'version=', first.version)
    }
    if (importedEntries.length > 0) {
      const first = importedEntries[0]
      dbg('vault', 'importVault 导入第一条目 id=', first.id, 'type=', first.type, 'deletedAt=', first.deletedAt, 'version=', first.version, 'hasPayload=', !!first.encryptedPayload)
    }
    const { merged, autoResolved } = mergeEntries(localEntries, importedEntries)
    // 合并后所有条目标记 syncState='pending'（待同步）。
    // 注意：deleteEntry 现在做物理删除，本地无 tombstone；因此若备份中包含某条目而本地已删除，
    // mergeEntries 会直接把备份条目加入本地，相当于通过备份恢复。
    const finalEntries = merged.map((e) => ({ ...e, syncState: 'pending' }))
    await this.store.set(KEYS.ENTRIES, finalEntries)
    // 写入后立即回读验证（定位「导入成功但列表为空」）
    const verifyEntries = await this._readEntries()
    dbg('vault', 'importVault 写入后回读条目数=', verifyEntries.length)
    if (verifyEntries.length !== finalEntries.length) {
      console.error('[vault] importVault 写入验证失败！期望=', finalEntries.length, '实际=', verifyEntries.length)
    }
    const categories = mergeCollections(await this._readCategories(), snapshot.categories || [], UNCATEGORIZED_ID)
    await this.store.set(KEYS.CATEGORIES, categories)
    const tags = mergeCollections(await this._readTags(), snapshot.tags || [], null)
    await this.store.set(KEYS.TAGS, tags)
    const typeStats = {}
    for (const e of importedEntries) {
      typeStats[e.type || 'unknown'] = (typeStats[e.type || 'unknown'] || 0) + 1
    }
    return { ok: true, imported: importedEntries.length, merged: finalEntries.length, autoResolved, typeStats }
  }

  /**
   * 导出账号与备忘录为明文 JSON（不含 TOTP；便于用户阅读 / 跨设备迁移）。
   * 仅导出未删除的 account / memo 条目，分类与标签以名称形式附带。
   */
  async exportPlainEntries() {
    const s = this._requireSession()
    const entries = await this._readEntries()
    const cats = await this._readCategories()
    const tags = await this._readTags()
    const out = []
    for (const rec of entries) {
      if (rec.type !== 'account' && rec.type !== 'memo') continue
      let plain
      try {
        plain = await crypto.decryptEntry(rec.encryptedPayload, s.vekMaterial)
      } catch (e) {
        console.warn('[vault] 明文导出：条目解密失败，跳过', rec.id)
        continue
      }
      const cat = cats.find((c) => c.id === rec.categoryId)
      out.push({
        type: rec.type,
        title: plain.title || '',
        favorite: !!rec.favorite,
        categoryName: cat ? cat.name : '未分类',
        tagNames: rec.tagIds.map((id) => (tags.find((t) => t.id === id) || {}).name).filter(Boolean),
        account: plain.account || '',
        password: plain.password || '',
        url: plain.url || '',
        note: plain.note || '',
        body: plain.body || '',
      })
    }
    return {
      app: 'password-manager',
      schema: 'account-memo-plain',
      version: 1,
      exportedAt: new Date().toISOString(),
      count: out.length,
      entries: out,
    }
  }

  /**
   * 导入明文 JSON（账号与备忘录）。按 (type + 标题 + 账号) 去重：
   * 已存在则更新，否则新增；自动创建缺失的分类 / 标签。
   * @param {object} data 由 exportPlainEntries 产出的 JSON 对象或含 entries 数组的对象
   * @returns {Promise<{ok:boolean,added:number,updated:number,skipped:number,total:number}>}
   */
  async importPlainEntries(data) {
    if (!data || !Array.isArray(data.entries)) {
      throw new Error('文件格式不正确：缺少 entries 数组')
    }
    const list = data.entries.filter((e) => e && (e.type === 'account' || e.type === 'memo'))
    if (!list.length) throw new Error('文件中没有可导入的账号或备忘录')

    const s = this._requireSession()
    const localEntries = await this._readEntries()

    // 构建本地去重索引（解密后按 type+title+account）
    const localMap = new Map()
    for (const rec of localEntries) {
      let plain
      try {
        plain = await crypto.decryptEntry(rec.encryptedPayload, s.vekMaterial)
      } catch (e) {
        continue
      }
      const k = `${rec.type}::${plain.title || ''}::${rec.type === 'account' ? plain.account || '' : ''}`
      if (!localMap.has(k)) localMap.set(k, rec.id)
    }

    let added = 0
    let updated = 0
    let skipped = 0
    for (const item of list) {
      const input = {
        type: item.type,
        title: item.title || '',
        account: item.account || '',
        password: item.password || '',
        url: item.url || '',
        note: item.note || '',
        body: item.body || '',
        favorite: !!item.favorite,
        categoryName: item.categoryName || '未分类',
        tagNames: Array.isArray(item.tagNames) ? item.tagNames : [],
      }
      const k = `${item.type}::${input.title}::${item.type === 'account' ? input.account : ''}`
      const existingId = localMap.get(k)
      try {
        if (existingId) {
          await this.updateEntry(existingId, input)
          updated++
        } else {
          await this.addEntry(input)
          added++
        }
      } catch (e) {
        console.warn('[vault] 明文导入：单条失败，跳过', item.title, e.message)
        skipped++
      }
    }
    return { ok: true, added, updated, skipped, total: list.length }
  }

  /* -------------------------------- 设置 ---------------------------------- */

  async getSettings() {
    const stored = (await this.store.get(KEYS.SETTINGS)) || defaultSettings()
    // 兼容旧设置：缺少 clipboardClearEnabled 时，按原有 clipboardClearSeconds>0 视为开启
    if (stored.clipboardClearEnabled === undefined) {
      stored.clipboardClearEnabled = stored.clipboardClearSeconds > 0
    }
    return stored
  }
  /** 同步读取设置（供路由闸门 / 解锁页在 onShow 中同步分支使用）。 */
  getSettingsSync() {
    return (this.store.getSync && this.store.getSync(KEYS.SETTINGS)) || defaultSettings()
  }
  async updateSettings(patch) {
    const cur = await this.getSettings()
    const next = { ...cur, ...patch }
    await this.store.set(KEYS.SETTINGS, next)
    return next
  }
}
