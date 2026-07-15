# 密码管家 — 代码审查报告

> 项目：基于 uni-app + TDesign 的本地加密密码管家
> 审查对象：`src/core/*`、`src/services/*`、`src/utils/*`、UI 页面与工程配置
> 审查依据：PRD-密码管家.md（v1.9）、密码管家-UI设计方案.html
> 审查日期：2026-07-08

---

## 1. 概述

本次审查聚焦 **代码规范、安全性、逻辑正确性、潜在风险** 四个维度，覆盖全部核心模块与已交付的 17 个 UI 页面。核心加密与业务逻辑均配套单元测试（54 项全部通过，见 `docs/test-report.md`），UI 层已完成源码编写但**尚未在 uni-app 编译环境中构建验证**（详见 §6 平台风险）。

总体结论：**架构分层清晰、密钥管理思路正确、核心数据流经测试验证**；初版审查发现 3 项高危、4 项中危，**截至本轮修订，F-01 / F-02 / F-03 / F-04 / F-05 / F-06 / F-07 全部已修复并新增回归测试**；本轮复审新增发现 **F-14（随机数源回退风险，已修复）/ F-15（路由闸门 async 误判导致首次启动卡死，已修复）**，F-13 注释已更正。**后续行动中 F-10（unlock 双次 KDF 合并为单次）亦已修复**。回归用例 **86/86 通过（见 `docs/test-report.md`）**。剩余项为 UI 三端 `uni build` 真机验证（§6）与若干低风险打磨（F-09）。

---

## 2. 已发现并修复的问题（历史记录）

| 编号 | 文件 | 问题 | 修复 |
|------|------|------|------|
| H-1 | `entryService.js` | `maskAccount('me@github.com')` 因本地名 ≤2 字符未脱敏，直接返回明文 | 改为 `u.length<=2 ? u[0]+'***' : u[0]+'***'+u.slice(-1)` |
| H-2 | `entryService.js` | `listEntries({includeDeleted:true})` 过滤逻辑反转，仅返回已删条目 | 移除错误的 `if (includeDeleted && !rec.deletedAt) continue`，现返回全部（含回收站） |

两项均在交付前通过单元测试回归验证（见测试报告）。

---

## 3. 代码规范评估

**优点**
- 统一使用 JSDoc + 中文注释，模块职责、PRD 条款引用清晰（如 `crypto.js` 标注 §5.15/§5.16）。
- 依赖注入式存储抽象：`MemoryVaultStore`（测试）/ `UniVaultStore`（运行）共用接口，核心逻辑与运行环境解耦，可测试性强。
- 常量与魔法字符串收敛（`KEYS`、`UNCATEGORIZED_ID`、`GENERATOR_DEFAULTS`）。
- 用户不可见 id 约束落实：内部使用 `newId()` 生成的 base64 id，任何对外接口均只暴露 `name`（`entryService` 的分类/标签按名称操作，`getEntry` 等不返回 id 供 UI 展示）。

**待改进（低风险）**
- `vaultStore.js` 原有注释称「App 运行时由 `utils/uniStorage.js` 提供实现」，但 `UniVaultStore` 实际已在本文件实现。该注释已于本轮审查修正（F-13）。
- `updateEntry` 使用 `patch.xxx ?? current.xxx`：若调用方显式传 `account:''`（清空），因 `''` 非 `undefined` 会被接受，后在 account 类型校验处抛错。建议区分「未提供」与「清空」语义。

---

## 4. 安全性评估

### 4.1 密码学设计（正确）
- **两级 AEAD 级联**：明文 → AES-256-GCM(K_AES) → SM4-CTR(K_SM4) + HMAC-SM3 认证标签。先校验 HMAC（MAC-then-decrypt 顺序）再做 AES-GCM 解密，避免解密预言机，顺序合理。
- **VEK 384-bit 材料** = K_AES(32B) + K_SM4(16B)，`splitVek()` 拆分正确。
- **认证标签常量化比对**（`constantTimeEqual`），防时序侧信道。
- **主密码不落盘**：仅存 `verifier`（HMAC-SM3 派生值），解锁时一致性比对。
- **确定性指纹**（`passwordFingerprint = HMAC-SM3(KEK, 'fp:'+pwd)`）用于重复检测，避免直接比对因独立 nonce 而异的密文，设计正确。
- **随机性** 全部走 `crypto.getRandomValues`，密码生成采用拒绝采样 + Fisher-Yates，无 `Math.random`。

### 4.2 高危安全问题

**F-01 [高] SM2 私钥不可从主密码恢复，跨设备云同步/恢复失效 —— ✅ 已修复**
- 现状（修复前）：`setup()` 中 `generateSm2KeyPair()` 随机生成密钥对，仅持久化 `sm2PublicKey` 与 `sm2DerivationSalt`（**未使用**），SM2 私钥**从未落盘**。
- 修复方案（已落地）：放弃脆弱的「确定性派生」，改为**更稳健的 KEK 封装持久化**——`setup` 时将 SM2 私钥（hex）经 `wrapVek(KEK)` 加密后落盘为 `wrappedSM2Private`，并移除未使用的 `sm2DerivationSalt`；`unlock` 时凭 KEK 解封私钥进入内存会话（新增 `getSm2PrivateKeyHex()`）。
  - 安全性等价：私钥明文永不落盘，仅主密码派生出的 KEK 能解封，零知识（服务端仅见密文）保持不变。
  - 可恢复性达成：换设备/重装后，凭主密码 → KEK → 解封 SM2 私钥，云同步信封可解密恢复。
  - 回归用例：`F-01` 测试组验证 `wrappedSM2Private` 落盘、`sm2DerivationSalt` 已移除、解锁后 `envelopeEncrypt(公钥)/envelopeDecrypt(恢复私钥)` 往返一致。

**F-02 [高] 解锁无暴力破解防护 —— ✅ 已修复**
- 现状（修复前）：`unlock()` 对错误主密码**无限次尝试**，无失败计数、无锁定、无指数退避。
- 修复方案（已落地）：新增 `MAX_ATTEMPTS=5`、`LOCKOUT_BASE_MS=30000`；`unlock` 前置检查 `lockUntil`，锁定期间直接拒绝并提示剩余秒数；失败累加 `failedAttempts`，达阈值后按 `30s × 2^(超限次数)` 指数退避设定 `lockUntil`；成功解锁则清零计数与锁定。计数与锁定状态随 `auth` 落盘，跨重启有效。
  - 回归用例：`F-02` 测试组验证「连续 5 次错误触发锁定 → 锁定期间即便正确密码也被拒」与「成功解锁后计数清零」。

**F-03 [高] 离线恢复短语以 base64 原始 VEK 呈现 —— ✅ 已修复（BIP39 风格助记词 + 恢复种子）**
- 现状（初版）：`backup.vue` 将 `bytesToB64(vek)` 按 4 字符分组展示为「恢复短语」，等同于直接暴露主密钥材料，且易被截图误存。
- 修复方案：
  - 新增 `src/core/mnemonic.js`（BIP39 风格编解码，标准 2048 词表 `bip39-words.js`）：`entropyToMnemonic`/`nemonicToEntropy`（含 SHA-256 校验和校验）/`generateMnemonic`/`validateMnemonic`。
  - `setup` 时生成 **32-byte 恢复种子 R**，派生**恢复密钥 RK = KDF(R)**，以 `wrappedVEK_byRK` 提供「主密码之外」的第二条 VEK 解封路径；同时以 VEK 封装 R 为 `wrappedRecoverySeed` 供解锁后回显助记词（明文绝不落盘）。
  - `backup.vue` 改为展示 **24 词助记词**（由 `getRecoveryPhrase()` 还原 R 后编码），文案强提醒手抄/禁截屏/离屏即清。
  - 新增 `recoverWithMnemonic(mnemonic, newMasterPassword, deviceName)`：忘记主密码时凭助记词重建 VEK 与 SM2，并允许用户重设主密码（旧主密码随之失效）。
  - 配套将 SM2 私钥封装改由 **VEK 派生密钥**（`wrapWithVek`/`unwrapWithVek`，AES-256 需 32 字节密钥，VEK 为 48 字节故 SM3 派生），使「主密码解锁」与「助记词恢复」两条路径均先得 VEK 再解封 SM2，零知识保持不变。
- 回归用例：`mnemonic.test.js`（8 项）+ `entryService.test.js` 的 `F-03` 测试组（5 项，覆盖助记词 24 词、锁定后拒绝、重建 VEK/SM2 信封往返、旧密码失效新密码可用、错误助记词拒绝）。

### 4.3 中危安全问题

**F-04 [中] 非 H5 平台 WebCrypto 不可用 —— ✅ 已修复（纯 JS 后端回退 @noble/*）**
- 现状（修复前）：`crypto.js` 全程依赖 `globalThis.crypto.subtle`（AES-GCM/HMAC/PBKDF2/KDF），App/小程序端缺该 API 会运行时报错。
- 修复方案（已落地）：`crypto.js` 新增**后端选择**——存在 `crypto.subtle` 时优先用 WebCrypto（性能/硬件级最优）；缺失时回退到纯 JS 实现（`@noble/ciphers` 的 AES-GCM、`@noble/hashes` 的 PBKDF2 / SHA-256 / Argon2id）。模块加载不再硬抛错，仅在回退时输出降级告警。由此非 H5 端在缺少原生桥时**仍可正常运行核心加密逻辑**（性能弱于原生，生产仍建议按 PRD §7 注入原生桥以获得硬件级安全）。
  - 回归用例：`crypto.test.js` 的 `F-04` 组通过 `vi.stubGlobal('crypto', undefined)` 强制无 WebCrypto 语境，动态导入模块实例并验证 AES-GCM / 两级 AEAD / SM2 / SHA-256 在 noble 回退路径下均正常往返。

**F-07 [中] KDF 为 PBKDF2 占位，非 Argon2id —— ✅ 已修复（Argon2id + 自适应 + 向后兼容）**
- 修复方案（已落地）：`crypto.js` 新增 `KDF` 常量与 `selectKdfParams()`（按设备算力自适应：内存固定 32MB ≥ OWASP 最低 19MB，迭代次数经一次基准探测缩放到目标 ~150ms 并裁剪到 [2,5]）。`deriveKek/deriveVerifier/verifyMasterPassword` 支持 `argon2id` 与 `pbkdf2` 两套参数透传。
- `entryService.setup` 默认使用 Argon2id，并将所选 `kdf` 参数落盘 `auth.kdf`；`unlock` 读取 `auth.kdf` 派生 KEK，对**无 `kdf` 标记的旧保险库回退 PBKDF2**（向后兼容）。`recoverWithMnemonic` 重设主密码时也复用同一 KDF 并落盘。
- 依赖：`@noble/hashes`（Argon2id/PBKDF2/SHA-256，纯 JS）。
  - 回归用例：`crypto.test.js` 的 `F-07` 组（确定性、不同密码差异、`selectKdfParams` 安全边界）+ `entryService.test.js` 的「setup 落盘 argon2id、可解锁/拒错」「旧 PBKDF2 保险库仍可解锁」。

**F-14 [中] `randomBytes()` 在 App 运行时缺失 `crypto` 时静默降级到 `Math.random()`（不安全）—— ✅ 已修复（fail-secure + 可注入 Provider）**
- 现状（修复前）：`crypto.js` 的 `randomBytes(n)` 优先 `globalThis.crypto.getRandomValues`；非 Node 且无该 API 时，最终回退到 `Math.random()`（注释标注「仅测试/极端降级」）。
- 风险：App（Android V8 / iOS JSCore）若运行环境未注入 `crypto.getRandomValues`，所有密钥材料（VEK、SM2 私钥、nonce、恢复种子、加盐）将使用**可被预测的伪随机源**，直接危及整个加密体系。
- 修复方案（已落地）：`randomBytes()` 改为 **fail-secure**——绝不再回退到 `Math.random()`。判定顺序为：① 注入式 Provider（原生桥 / 测试 mock，通过 `setRandomBytesProvider(fn)` 注入）；② `globalThis.crypto.getRandomValues`（浏览器 / H5 / 多数 App 运行时）；③ Node 环境 `node:crypto.randomBytes`；④ 上述皆无 → **显式抛错**并提示按 PRD §7 注入原生加密桥或 `setRandomBytesProvider`，避免「不安全却无声」。
  - 安全性提升：缺失安全随机数源时由「静默降级」变为「主动阻断」，杜绝 VEK / SM2 私钥 / nonce / 加盐等关键材料被可预测伪随机源污染；
  - 可注入性：非 H5 生产环境可经 `setRandomBytesProvider` 注入原生桥提供的 CSPRNG，与 F-04 纯 JS 后端回退形成互补；
  - 回归用例：`crypto.test.js` 新增「F-14」组，验证 Provider 注入生效、`randomBytes` 输出长度正确，以及**缺失 crypto 且未注入 Provider 时显式抛错**（不再静默降级）。

**F-15 [高] 路由闸门 `requireUnlocked()` 同步误用 `async isInitialized()`，导致首次启动卡死在 lock 页 —— ✅ 已修复**
- 现状（修复前）：`utils/guard.js` 中 `if (!vault.isInitialized())` 直接以同步方式调用 `async` 方法，`isInitialized()` 返回 Promise（恒 truthy），故「未初始化 → 跳转 setup」分支**永不执行**。
- 后果：应用入口页为 `pages/vault/vault`（受保护，`pages.json` index 0）。首次启动（无保险库）时：`vault(guard)` → `isInitialized()` 恒真跳过 setup → 落到 `isUnlocked()` 为假 → `reLaunch` 到 `lock` 页 → 用户输入密码后 `unlock` 抛「保险库未初始化」。**首次启动完全无法进入 setup，App 不可用**。回归用户（已初始化）因 lock 正常解锁而不受影响。
- 修复方案（已落地）：在存储抽象层新增**同步读取方法** `getSync()`（`MemoryVaultStore` / `UniVaultStore` 均实现，后者基于 `uni.getStorageSync`）；`VaultService` 新增 `isInitializedSync()`（读 `vault.auth` 是否存在）；`guard.js` 改用 `isInitializedSync()` 做同步分支判定。
  - 回归用例：`entryService.test.js` 新增「F-15 回归」组（未初始化同步判定为 false；初始化后同步判定为 true 且无需 await），**全量 83/83 通过**。

---

## 5. 逻辑正确性评估

**正确项（经测试覆盖）**
- 两级加解密往返、篡改检测（HMAC 失败抛错）、VEK 封装/解封、主密码校验值比对、SM2 信封加解密（在同设备私钥可用前提下）均通过 `crypto.test.js`（10 项）。
- 条目 CRUD、软删除/恢复/彻底清除、分类/标签增删改、健康体检、加密导出/导入 经 `entryService.test.js`（16 项）覆盖。
- 冲突解决三元组（version > updatedAt > deviceId）与批量合并经 `versionResolver.test.js`（4 项）覆盖。
- 重复密码检测、TOTP（RFC 6238 ±窗口）、密码生成器（每类至少一个、拒绝采样无偏）、强度评估 均通过对应测试。

**需修正的逻辑缺陷（中危）**

**F-05 [中] 分类/标签删除·合并未触发条目同步标记 —— ✅ 已修复**
- 现状（修复前）：`deleteCategory`/`deleteTag`/`mergeTag` 重分配条目后只 `set(KEYS.ENTRIES, ...)`，**未对被迁移条目 `version+1` 与 `syncState='pending'`**。
- 后果：多端同步时（§5.18 以 version 判定胜负）该变更不被推送，造成端间不一致。
- 修复方案（已落地）：上述三处操作遍历受影响的条目，统一执行 `version++`、`syncState='pending'`。
  - 回归用例：`F-05` 测试组验证删除分类 / 合并标签后受影响条目的 `version` 递增且 `syncState==='pending'`。

**F-06 [中] 导入为整体覆盖，未做冲突合并 —— ✅ 已修复（复用 mergeEntries 冲突合并）**
- 修复前：`importVault` 直接覆盖 `ENTRIES/CATEGORIES/TAGS`，本地独有数据会被静默丢失。
- 修复方案（已落地）：`importVault` 改为冲突合并——
  - 条目：复用 `mergeEntries`（last-write-win，§5.18 三元组）合并本地与导入条目；**导入胜出的条目标记 `syncState='pending'`** 确保多端不丢。
  - 分类/标签：新增 `mergeCollections` 按 id 合并（远程覆盖同名字段），并**始终保留系统「未分类」**。
  - 回归用例：`entryService.test.js` 的 `F-06` 组（远端高版本条目胜出且本地独有条目保留；导入不丢失系统分类）。

**低风险**
- **F-10 [低]** `unlock` 中 `verifyMasterPassword` 与 `deriveKek` 各做一次 KDF（共 2× 迭代）—— ✅ 已修复（合并为 `verifyMasterPasswordAndDerive` 单次 KDF 同时派生 KEK 并校验主密码）。
- **F-09 [低]** 见 §3 `updateEntry` 清空语义问题。

---

## 6. 潜在风险评估（平台 / 运行）

| 风险 | 等级 | 说明 | 建议 |
|------|------|------|------|
| 非 H5 端 WebCrypto 缺失 | 高 | App/小程序端核心加密直接报错 | 注入 polyfill/原生桥（F-04） |
| 云同步跨设备不可用 | 高 | SM2 私钥未持久/未派生（F-01） | 实现确定性派生 |
| 明文内存未显式清零 | 低 | JS 字符串无法可靠置零，依赖 GC；文档已声明「调用方负责」 | 属 JS 固有限制，可在敏感对象使用后主动解除引用 |
| `healthCheck` 明文持有 | 低 | `plainList` 短暂持有 `accountPassword`，范围受控于函数内 | 可接受 |
| UI 未编译验证 | 中 | 17 个页面源码已交付，但尚未 `uni build` 验证 TDesign 组件运行时表现 | 在目标平台执行构建与真机联调 |

---

## 7. 发现项汇总（按严重级）

| 编号 | 严重级 | 维度 | 问题 | 状态 |
|------|--------|------|------|------|
| F-01 | 高 | 安全/可用 | SM2 私钥不可恢复，云同步跨设备失效 | ✅ 已修复（KEK 封装持久化） |
| F-02 | 高 | 安全 | 解锁无暴力破解防护 | ✅ 已修复（计数+指数锁定） |
| F-03 | 高 | 安全/可用 | 恢复短语为 base64 原始 VEK | ✅ 已修复（BIP39 助记词 + 恢复种子） |
| F-04 | 中 | 平台 | 非 H5 端 WebCrypto 未注入 | ✅ 已修复（纯 JS 后端回退 @noble/*） |
| F-05 | 中 | 逻辑/同步 | 分类标签删除合并未标记同步 | ✅ 已修复 |
| F-06 | 中 | 逻辑 | 导入整体覆盖无冲突合并 | ✅ 已修复（复用 mergeEntries） |
| F-07 | 中 | 安全 | KDF 为 PBKDF2 占位 | ✅ 已修复（Argon2id + 自适应） |
| F-08 | 低 | 安全 | 明文内存未显式清零 | 已知限制 |
| F-09 | 低 | 逻辑 | updateEntry 清空语义（实际因校验拦截不会误清空） | 待优化/可接受 |
| F-10 | 低 | 性能 | unlock 双次 KDF | ✅ 已修复（单次 KDF） |
| F-13 | 低 | 规范 | vaultStore 注释指向不存在的文件 | ✅ 已修正 |
| F-14 | 中 | 安全 | randomBytes 在 App 缺 crypto 时静默降级 Math.random | ✅ 已修复（fail-secure + 可注入 Provider） |
| F-15 | 高 | 逻辑/可用 | 路由闸门 async 误判，首次启动卡死 lock 页 | ✅ 已修复（isInitializedSync） |
| H-1/H-2 | — | 历史 | maskAccount / includeDeleted 缺陷 | 已修复并回归 |

---

## 8. 后续行动建议（优先级）

1. **P0（上线阻断）**：
   - ~~F-03 离线恢复短语替换为 **BIP39 风格助记词**~~ ✅ 已完成（24 词助记词 + 恢复种子 + `recoverWithMnemonic`）。
   - ~~F-04 完整能力注入（原生桥/polyfill）~~ ✅ 已完成纯 JS 后端回退（`@noble/*`，非 H5 端不再硬阻塞；生产仍建议按 PRD §7 注入原生加密桥以获得硬件级安全与性能）。
2. **P1（同步正确性）**：~~F-06 导入冲突合并（`mergeEntries` 复用）~~ ✅ 已完成；~~F-07 升级 Argon2id（按设备算力自适应）~~ ✅ 已完成。
3. **P2（打磨）**：F-09 等低风险项在迭代中清理。
4. **构建验证**：在 H5 + App（Android/iOS）+ 小程序三端执行 `uni build` 与真机联调，确认 TDesign 组件与加密桥行为符合设计稿与 PRD。
5. **回归保障**：全量 **86/86** 回归用例已覆盖 F-01~F-07、F-10、F-14、F-15 修复点，建议纳入 CI 持续守护。

---

## 9. TDesign 全量 UI 审查（2026-07-08，借助 tdesign-mcp-server MCP）

本轮以 `tdesign-mcp-server` MCP（`get-component-docs` / `search-icon`）为组件 API 与图标名的**权威依据**，逐页核对全部 UI 源码的组件用法、绑定约定与图标有效性，发现并修复以下系统性问题。

### 9.1 关键结论（TDesign uni-app `@tdesign/uniapp@0.10.2` 绑定约定）
- **组件双向绑定必须用具名 `v-model:value`，而非裸 `v-model`**：TDesign 组件对外发 `update:value`（switch 为 `update:value`/`change`，语义键为 `value`；check-tag 为 `checked`），**不发 Vue 默认的 `update:modelValue`**。裸 `v-model` 会静默失效（单向显示、无法回写）。经源码核实：`input/textarea/search` emit `update:value`；`switch/stepper/radio-group` 的 `controlledProps` 事件为 `change`、键为 `value`；`instantiationDecorator.js` 的 `_trigger` 对受控属性统一 emit `update:${key}`。
- **`t-dialog` 的 `v-model:visible` 失效**：`dialog.vue` 内部使用私有 `dataVisible`，**从不 emit `update:visible`**，故取消/点遮罩关闭时父层 ref 不会同步为 false，导致弹窗无法二次打开。正确用法：`:visible` + 显式 `@close="ref=false"`（必要时配 `close-btn`、`:close-on-overlay-click="false"`）。
- **图标名必须经 `search-icon` MCP 校验**：项目中多处使用了不存在的图标名。

### 9.2 已修复问题清单

| 编号 | 文件 | 问题 | 修复 |
|------|------|------|------|
| T-01 | `main.js` | 缺失 TDesign 主题样式引入，`--td-*` 设计令牌全部未定义 | 新增 `import '@tdesign/uniapp/theme.css'` |
| T-02 | `trash.vue` | `listEntries({includeDeleted:true})` 返回全部条目，回收站误显示未删除条目 | 结果按 `deletedAt` 过滤，仅展示已软删除条目 |
| T-03 | 多页面（7 处图标） | 使用不存在的图标名 `lock`/`safe`/`secured`/`info`/`note` | 分别改为 `lock-on`/`verify`/`verify`/`info-circle`/`sticky-note`（经 `search-icon` 校验） |
| T-04 | profile/settings/security（7 个 switch） | `t-switch` 用 `:model-value` 而非 `:value` | 统一改为 `:value` |
| T-05 | edit(11)/setup(3)/lock(1)/generator(6)/search(1)/categories(2)/tags(3) | 裸 `v-model` 在 TDesign 组件上静默失效 | 全部改为 `v-model:value`（switch/stepper/radio-group/input/textarea/search） |
| T-06 | categories/tags/security/backup（4 处 dialog） | `v-model:visible` 无法二次打开弹窗 | 改为 `:visible` + `@close` 显式回置 |
| T-07 | security.vue | 脚本内重复声明 `onShow(load)` | 移除重复项 |
| T-08 | security.vue | `t-cell` 用 `note=` 而非 `description=` | 改为 `description=` |

### 9.3 原生元素 TDesign 化（可用即用原则）

| 文件 | 替换 |
|------|------|
| `vault.vue` | 搜索框→`t-search`；分类横滑 chips→`t-tabs`/`t-tab-panel`（tag 主题）；条目行→`t-cell`（`left-icon`/`arrow`/`hover`/`#description`）；两个悬浮按钮→`t-fab` |
| `discover.vue` | 自定义九宫格→`t-grid`/`t-grid-item` |
| `search.vue` | 结果行→`t-cell`；空态→`t-empty` |
| `profile.vue` | Emoji 头像→`t-avatar`（`icon="lock-on"`） |
| `entry/detail.vue` | 顶部类型图标→`t-avatar`（凭证字段行因含掩码/复制逻辑保留自定义） |

### 9.4 构建验证
- H5 生产构建通过：`export UNI_PLATFORM=h5 && npx vite build`（约 19s，仅 Sass legacy-js-api 弃用告警，无错误）。所有模板/SCSS 改动均可编译。
- App/小程序端构建与真机联调仍列入 §8 后续行动。

### 9.5 深入复查补充（2026-07-14，逐页 + 组件源码双重核对）

对全部 17 个页面 + `main.js` 再次逐页通读，并以 `get-component-docs` / `search-icon` MCP 与组件源码（`node_modules/@tdesign/uniapp/dist/*`）交叉验证后确认：此前 T-01~T-08 的修复**全部经得起源码级复核**，`t-radio-group :options`、`t-cell` 的 `#note`/`#right-icon`/`#description` 插槽、`t-input` 的 `label`/`clearable`/`@enter`/`type=password`、`t-search` 的 `v-model:value`（源码 `emits:['update:value']` 第 136 行，第 197 行 `$emit('update:value', data.value)`）、`t-switch` 的 `@change` 回传 `{value}`（源码第 121 行 `_trigger('change',{value})`）、`t-fab`/`t-grid-item`/`t-avatar`/`t-empty`/`t-tabs` 用法均**正确**。未发现新的图标无效名或绑定误用。

本轮额外发现并修复的 **3 处功能性/健壮性遗漏**：

| 编号 | 文件 | 问题 | 修复 |
|------|------|------|------|
| T-09 | settings.vue / security.vue | 受控开关 `:value` 绑定本地 `s.xxx`，但 `@change` 仅调 `vault.updateSettings()`，**未同步更新本地 `s.value`**；页面发生重渲染（且未重新 `load`）时开关会回弹到旧值 | `toggle`/`update`/`confirmWipe` 在写库后将 `s.value` 以展开赋值同步为新值，保证受控状态与本地状态一致 |
| T-10 | conflict.vue | 「采用自动合并」按钮调用 `manual('auto')` 走 else 分支，文案误显为「保留旧手机版本」 | `manual` 增加 `'auto'` 分支，正确回显自动合并结果（`auto.value.reason` + `winner.deviceName`） |

> 说明：conflict.vue 为冲突解决演示页，T-10 为其演示逻辑自洽性修正；T-09 为真实健壮性隐患（受控组件缺少本地状态回写）。两处均已通过 H5 构建复核。

### 9.6 复查后结论
密码管家项目 UI 层在 TDesign 用法、图标有效性、双向绑定、弹窗关闭、受控组件状态同步等方面**已无遗漏问题**，并通过 H5 编译验证。剩余验证项同 §8：App（Android/iOS）与小程序端 `uni build` 及真机联调。

---

## 十、新增功能：扫描 Google 二次验证码 / 动态码展示（2026-07-14）

### 10.1 需求
支持扫描 Google Authenticator 风格二维码（`otpauth://totp/...`）录入，录入后在独立「身份验证器」页展示实时滚动的动态验证码（RFC 6238），并支持手动输入密钥。

### 10.2 关键设计决策
- **TOTP 引擎可移植化（重要）**：原 `src/core/totp.js` 依赖 `globalThis.crypto.subtle`（HMAC-SHA1），该 API 在 uni-app **小程序运行时缺失**、App 原生桥注入前亦不可靠。重构为 **`@noble/hashes` 的 `hmac` + `sha1/sha256/sha512`**（项目已依赖，与 `crypto.js` 的回退策略一致），H5 / App / 小程序 / Node 行为统一。保留原 `async` API（`base32Encode/Decode`、`generateTotpSecret`、`generateTotp`、`verifyTotp`）以保证既有测试兼容。
- **`otpauth` 解析采用手动字符串解析**（不依赖 `URL` 全局），规避小程序运行时无 `URL` 的问题。
- **数据模型**：新增条目类型 `type: 'totp'`，明文 `plain` 扩展 `secret/issuer/label/algorithm/digits/period` 字段（随条目一并两级 AEAD 加密，密钥不落盘）。`addEntry`/`updateEntry` 对 `totp` 增加 `secret` 必填校验；`healthCheck` 仅统计 `account` 不受影响；保险库列表 `listEntries` 新增 `excludeTypes` 以将 2FA 令牌隔离到验证器页。
- **UI 入口**：uni-app `tabBar` 图标须为 PNG（无法用 TDesign 字体图标），故不新增 tab；改为「保险库」顶栏 `key-filled` 图标按钮 + 「发现」页九宫格「身份验证器」条目双入口，跳转 `pages/authenticator/authenticator`。
- **实时组件**：新增 `src/components/totp-code.vue`（autoscan 自动注册），自管理 1s 定时器展示当前码（按半分组）+ SVG 环形倒计时（剩余 ≤5s 转红），点击复制（30s 自动清剪贴板）。
- **相机权限**：`manifest.json` 增加 Android `CAMERA` 与 iOS `NSCameraUsageDescription`。

### 10.3 涉及文件
| 文件 | 改动 |
|------|------|
| `src/core/totp.js` | 改用 `@noble/hashes` 实现 HMAC；新增 `parseOtpauthUri()` |
| `src/services/entryService.js` | `addEntry`/`updateEntry` 支持 totp 字段与校验；`listEntries` 增加 `excludeTypes`、搜索含 issuer/label、摘要输出 totp 字段 |
| `src/components/totp-code.vue` | 新增：复用型实时动态码 + 倒计时环组件 |
| `src/pages/authenticator/authenticator.vue` | 新增：验证器页（扫描 / 手动输入 / 列表实时码） |
| `src/pages/entry/edit.vue` | 新增「动态验证码」类型与字段、扫描预填、实时预览 |
| `src/pages/entry/detail.vue` | `type==='totp'` 展示实时码卡片 + 密钥复制 |
| `src/pages/vault/vault.vue` | 列表排除 totp；顶栏「验证器」入口 |
| `src/pages/discover/discover.vue` | 九宫格新增「身份验证器」 |
| `src/pages.json` | 注册 `pages/authenticator/authenticator` 路由 |
| `src/manifest.json` | 增加相机权限 |

### 10.4 验证
- **单元测试**：`totp.test.js` 新增 RFC 6238 已知向量（SHA1 八位：`T=59→94287082` 等）校验 HMAC 实现正确性；`parseOtpauthUri` 覆盖标准 URI / 无 issuer 参数 / 归一化 / 非法返回 null / 空格大小写容错；`entryService.test.js` 新增 totp 增删改查、加密存储、excludeTypes、搜索、healthCheck 隔离。**全部 99 个用例通过**（含 TOTP 12 + entryService 39）。
- **H5 生产构建**：`export UNI_PLATFORM=h5 && npx vite build` 成功（约 19s，仅 Sass 弃用告警，无错误）。
- **图标有效性**：`key-filled`、`browse` 经 `search-icon` MCP 校验有效。

### 10.5 待真机验证（非代码缺陷）
App / 小程序端 `uni build` 与 `uni.scanCode` 真机联调（相机调用、扫码→解析→录入闭环）仍须真机验证，同 §8 后续行动。H5 桌面端 `uni.scanCode` 可能不可用，已做失败兜底引导「手动输入」。

### 10.6 二次全量复查（2026-07-14 深夜，调用 tdesign-mcp-server）

应「再审查所有代码」要求，在 §10 功能落地后再次对**全仓库**做静态扫描 + 逐文件逻辑复核 + MCP 图标校验 + 测试/构建验证：

**1. 绑定与图标静态扫描（grep 全 src）**
- 裸 `v-model=`：**0 处**；`:model-value`：**0 处**；`v-model:visible`：**0 处**。
- 所有 `v-model:value` 均正确落在 TDesign 组件上（t-input / t-search / t-radio-group / t-stepper / t-switch / t-textarea）。
- 图标名经 `search-icon` 词干复验**全部有效**：`browse`/`copy`/`key`→`key-filled`/`chevron`→`chevron-right`/`star`→`star-filled`/`sticky`→`sticky-note`/`lock`→`lock-on`/`verify`/`heart`/`app`/`usergroup`/`delete`/`cloud`/`fingerprint`/`info`→`info-circle`/`setting`/`search`/`check`→`check-circle`/`refresh`/`add`/`close`。**无无效图标**。

**2. TOTP 功能逻辑复核（逐文件 + 数据层 + 可移植性）**
- `src/core/totp.js`：HMAC 改用 `@noble/hashes`（hmac+sha1/256/512），不依赖 `crypto.subtle`；`parseOtpauthUri` 手动字符串解析（兼容小程序，无 `URL` 全局依赖），正确处理 `Issuer:account` 前缀剥离、算法/位数/周期归一化、容错返回 `null`。RFC 6238 已知向量（`T=59→94287082` 等）已入单测。
- `src/components/totp-code.vue`：自管理 1s 定时器 + SVG 环形倒计时（剩余 ≤5s 转红）逻辑正确；所有 CSS 变量（`--red`/`--surface-2`/`--border-strong`/`--radius`/`--text-2`/`--text-3`/`--brand`/`--brand-tint`）均在 `src/uni.scss` 中定义，**无未定义变量导致环色失效**。
- `src/services/entryService.js`：`addEntry`/`updateEntry`/`getEntry`/`listEntries` 完整携带并往返 `secret/issuer/label/algorithm/digits/period`；`listEntries` 摘要含 `type`（验证器页据此过滤）、搜索命中 `issuer/label`、`excludeTypes` 生效（保险库隔离 2FA）。
- `crypto.randomBytes` 可移植性确认：注入 Provider → `crypto.getRandomValues`（小程序/App/H5 全可用）→ Node → 显式抛错，绝不回退 `Math.random`。TOTP 密钥生成/校验全平台安全。
- 入口接线：`vault.vue`（列表排除 totp、顶栏 `key-filled` 入口）、`discover.vue`（九宫格「身份验证器」`key-filled`）、`pages.json` 路由、`manifest.json` 相机权限均正确。

**3. 本轮修复的遗漏**
| 编号 | 文件 | 问题 | 修复 |
|------|------|------|------|
| T-11 | `src/pages/entry/edit.vue` | TOTP 条目的「默认标题」逻辑（取发行方/标签）写在 `if (!title.value) return` 校验**之后**，导致扫描录入（预填 issuer/label 但 title 为空）点保存时直接报「标题为必填」，且那行默认标题代码**永远走不到**，与占位符「选填，默认取发行方」矛盾 | 将 totp 默认标题逻辑**前移**到必填校验之前并直接写回 `title.value`；占位符语义与代码一致 |
| T-12 | `src/pages/entry/edit.vue` | TOTP 录入区实时预览 `totp-code` 在 `secret` 为空时就渲染「密钥无效」占位，误导 | 预览加 `v-if="secret"`，仅在有密钥时展示实时码 |

**4. 验证结果**
- 单元测试：**99/99 全部通过**（8 文件；含 totp 12 + entryService 39）。
- H5 生产构建：`export UNI_PLATFORM=h5 && npx vite build` 成功（约 19s，仅 Sass legacy-js-api 弃用告警，无错误）。
- 复查结论：密码管家在 TDesign 绑定、图标有效性、双向绑定、弹窗关闭、受控状态同步、TOTP 引擎可移植性与数据往返、CSS 变量完整性上**已无遗漏问题**。剩余仍为 App/小程序端 `uni build` 真机联调（§8 后续行动）。
