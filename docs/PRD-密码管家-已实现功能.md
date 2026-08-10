# 密码管家 · 产品需求文档（PRD）— 基于已实现功能反推

> **文档性质**：本文档由源代码逆向梳理而成，记录**当前仓库中真实已实现**的功能与行为，作为产品/开发/测试的基线说明。
> 与早期设计稿（PRD v1.9）不同，本文仅描述「代码里有什么、怎么跑、哪些被隐藏或受限」，不描述未落地的规划。
> 生成日期：2026-07-26 ｜ 代码基线：package.json v1.0.0

---

## 1. 产品定位与目标

**密码管家**是一款**纯本地、单设备、离线运行**的账号 / 密码 / 备忘录 / TOTP 管理工具。

- 无后端、无云端、无账号体系；所有数据在设备端加密存储。
- 主密钥派生自用户主密码，**密钥永不离开设备**（落盘仅密文 + verifier）。
- 目标用户：对隐私/数据安全敏感的普通用户，接受「单设备离线、自担主密码遗忘风险」的使用模型。

**核心原则（已在代码中落实）**
- 明文不落盘；内存中的明文用完即脱离引用（依赖 JS GC）。
- 加密失败即阻断（fail-secure），绝不回退不安全实现（如 `Math.random` 随机数）。
- 用户不可见内部 id，对外仅暴露「名称」（分类/标签/设备名）。

---

## 2. 技术架构

### 2.1 支持平台

| 平台 | 构建脚本 | 代码状态 | 验证状态 |
|---|---|---|---|
| H5（浏览器） | `npm run dev:h5` / `build:h5` | ✅ 完整 | ✅ 生产构建通过 |
| App（Android / iOS） | `dev:app` / `build:app` | ✅ 代码完整 | ⚠️ 尚未真机构建/联调 |
| 微信小程序 | `dev:mp-weixin` / `build:mp-weixin` | ✅ 代码完整 | ⚠️ 尚未真机构建/联调 |

> 注：加密层已做「WebCrypto → 纯 JS（@noble/*）」后端回退，App/小程序端不依赖原生桥即可运行核心逻辑。

### 2.2 技术栈

- **框架**：uni-app（Vue 3，CLI 模式）+ Vite
- **UI**：TDesign for uni-app（`@tdesign/uniapp@0.10.2`，全量组件 + 图标经 MCP 校验）
- **加密**：`@noble/ciphers`（AES-GCM）、`@noble/hashes`（PBKDF2/SHA-256/Argon2id/HMAC）、`sm-crypto`（国密 SM2/SM3/SM4）
- **二维码**：`qrcode-generator`（TOTP otpauth URI → 二维码）
- **测试**：Vitest（86~99 项单测覆盖核心层）

### 2.3 模块划分（实际目录）

```
src/
├── core/        加密/编解码：crypto, totp, passwordGenerator, strengthChecker,
│                mnemonic, bip39-words, duplicateDetector, versionResolver, clipboard
├── services/    业务层：appVault（全局单例）、entryService（VaultService）、
│                vaultStore（持久化抽象）、auditLog（审计日志）
├── components/  复用 UI：biometric-enable-dialog, totp-code, totp-item
├── pages/       16 个页面（见 §5）
├── utils/       工具：guard（路由守卫）、fileIO（文件 IO）、biometric、nav、ui、debug、error
├── custom-tab-bar/  自定义 tabBar（当前为孤儿组件，未启用，见 §7）
└── App.vue / main.js / manifest.json / pages.json
```

---

## 3. 核心安全设计（已实现）

### 3.1 两级 AEAD 级联（`src/core/crypto.js`）

```
明文 → AES-256-GCM(K_AES) → 中间密文
     → SM4-CTR(K_SM4) + HMAC-SM3 认证标签 → 最终密文
```

- **VEK（保险库加密密钥）**：384-bit 材料 = `K_AES(32B) + K_SM4(16B)`，由 `generateVek()` 用安全随机数生成。
- **先校验 HMAC 再解密 AES-GCM**（MAC-then-decrypt），避免解密预言机。
- 认证标签使用 `constantTimeEqual` 常量化比对，防时序侧信道。
- 条目密文负载结构：`{ v:1, aesNonce, sm4Nonce, ct, sm4Tag }`（均 base64）。

### 3.2 密钥派生与封装

- **KEK（密钥加密密钥）**：由主密码经 KDF 派生，用于封装 VEK。
- **KDF 选择**：默认 `PBKDF2-SHA256`（120,000 迭代），全平台行为一致；Argon2id 函数保留但未作为默认（App 原生 JS 引擎大内存分配不稳定，见 `selectKdfParams()` 注释）。解锁旧 Argon2id 保险库时**自动迁移到 PBKDF2**。
- **主密码不落盘**：仅存 `verifier`（HMAC-SM3 派生值），解锁时一致性比对，判定「主密码是否正确」而不保存明文。
- **VEK 封装**：`wrapVek`（AES-GCM by KEK）落盘；SM2 私钥以 `wrapWithVek`（VEK 派生密钥）封装落盘。

### 3.3 随机数源（fail-secure）

`randomBytes(n)` 判定顺序：① 注入式 Provider（原生桥/测试）→ ② `crypto.getRandomValues` → ③ Node `crypto` → ④ **显式抛错**（绝不回退 `Math.random`）。

### 3.4 其他安全原语

- **确定性密码指纹** `passwordFingerprint = HMAC-SM3(KEK, 'fp:'+pwd)`：用于重复密码检测，相同明文得相同指纹，不比对因独立 nonce 而异的密文。
- **SM2 信封加密** `envelopeEncrypt/Decrypt`：已实现的底层能力，**当前无云同步功能，仅测试覆盖**（预留未来跨设备恢复）。
- **离线恢复短语**：32-byte 恢复种子 R → 恢复密钥 RK = KDF(R) → `wrappedVEK_byRK` 提供「主密码之外」的第二条 VEK 解封路径；R 经 VEK 封装为 `wrappedRecoverySeed`，解锁后可回显助记词（明文绝不落盘）。

---

## 4. 数据模型（已实现）

### 4.1 条目（Entry）

| 字段 | 说明 |
|---|---|
| `id` | base64 随机串，内部使用，用户不可见 |
| `type` | `account` / `memo` / `totp` |
| `categoryId` | 关联分类（不存在时归入系统分类「未分类」） |
| `tagIds` | 关联标签数组 |
| `favorite` | 收藏标记 |
| `encryptedPayload` | 加密明文（含 type 专属字段，详见下） |
| `createdAt` / `updatedAt` | 时间戳 |
| `version` | 版本号（冲突合并用） |
| `syncState` | `pending`（待同步标记，云同步未实现） |
| `deletedAt` | 软删除时间戳（null = 未删） |

**明文负载按 type 区分**
- account：`title, account, password, url, note, customFields[]`
- memo：`title, body, note, customFields[]`
- totp：`title, secret, issuer, label, algorithm(SHA1/256/512), digits, period`

### 4.2 分类 / 标签

- 分类：`{ id, name, system }`，系统分类「未分类」不可删/改名。
- 标签：`{ id, name }`，支持合并（源并入目标）。
- 对外按 **名称** 操作，内部映射 id。

---

## 5. 功能需求（已实现）

> 编号 FR = Functional Requirement。✔ = 当前可正常使用；⚠️ = 代码存在但 UI/实际行为受限（详见 §7）。

### 5.1 初始化与主密码（FR-01）✔

- 首次启动进入 `setup.vue`，创建主密码。
- 强度策略（`validateMasterPassword`）：长度 ≥ 12、含大写+小写+数字+符号、不在弱密码库、无连续/重复模式。
- 实时强度条 + 要求清单；命中弱密码时弹「仍要使用」确认。
- 完成时生成 VEK / SM2 密钥对 / 恢复种子，落盘 `auth`，进入保险库。

### 5.2 解锁与暴力破解防护（FR-02）✔

- `lock.vue` 主密码解锁；密码显隐切换。
- **失败计数 + 指数退避锁定**：连续 5 次错误后锁定 `30s × 2^(超限次数)`，锁定期间拒绝尝试并提示剩余秒数（`MAX_ATTEMPTS=5`, `LOCKOUT_BASE_MS=30000`）。
- 单次 KDF 同时完成「派生 KEK + 校验主密码」（`verifyMasterPasswordAndDerive`，无双次 KDF）。
- **重置保险库**：二次确认弹窗含 **10 秒倒计时**禁用确认按钮；确认后清除全部本地存储并跳初始化。

### 5.3 生物识别解锁（FR-03）✔（占位实现）

- 开启：在「我的」页内联开关 + 主密码二次确认（`biometric-enable-dialog`），通过后把主密码存 `pm_biometric_encrypted`（本地 storage 明文占位，生产应接 KeyStore/Keychain，见 `biometric.js` 注释）。
- 解锁页：设备支持且已开启时显示指纹/面容按钮，走 `plus.fingerprint.authenticate`（Android 自定义等待框）。
- 安全探测：仅判断 `hasFingerprintApi()` 属性存在，**不调用方法**（避免缺失模块时无法 try/catch 的原生弹窗）。
- 错误码分级提示（无锁屏/未录入/不匹配/超限/取消）。
- 手动「立即锁定」经 `suppressBiometricOnce` 跳过自动指纹弹窗。

### 5.4 条目管理（FR-04）✔

- **三种类型**：账号（含密码）、备忘录（正文）、TOTP（见 §5.11）。
- **新增/编辑** `entry/edit.vue`：三合一表单；保存后 `uni.$emit('entryUpdated')` 通知列表刷新；800ms 自动返回。
- **详情** `entry/detail.vue`：按 type 分三种展示；密码/密钥默认掩码可显隐；逐字段复制、汇总复制、删除（软删进回收站）。
- **删除** `vault.vue`：右滑编辑、长按删除确认（软删）；`deleteEntry` 置 `deletedAt`。
- **收藏**：`favorite` 标记与筛选。
- **自定义字段**：`customFields[]` 支持。

### 5.5 分类与标签（FR-05）✔

- 列表按名称操作；新增条目时可即时新建分类/标签（自动 `resolveCategoryId` / `resolveTagIds`）。
- 分类增删改、标签增删改、**标签合并**（`mergeTag`，条目自动迁移）。
- 删除分类：其下条目归入「未分类」（防 id 失效丢数据）。
- 分类/标签删除·合并自动标记 `version++ / syncState='pending'`（多端同步正确性，F-05 修复）。

### 5.6 搜索（FR-06）✔

- 保险库页搜索框 200ms 防抖。
- 内存解密后检索 `title/account/note/body/issuer/label`，TOTP 条目被 `excludeTypes:['totp']` 隔离到验证器页。

### 5.7 回收站（FR-07）✔

- 软删除进回收站；支持**恢复**（`restoreEntry`）与**彻底清除**（`purgeEntry`，物理删除不可恢复）、**清空回收站**（`emptyTrash`）。
- 回收站 UI 受 `listEntries({includeDeleted:true})` + 前端按 `deletedAt` 过滤（T-02 修复）。

### 5.8 密码生成器（FR-08）✔

- `generator.vue` + `passwordGenerator.js`：密码学安全随机（拒绝采样 + Fisher-Yates）。
- 配置：长度 6–64（slider，dragend 才重生成防卡顿）、大写/小写/数字/符号/排除易混淆字符 5 开关。
- 实时强度评估；「换一个」「复制」（自动清剪贴板）。
- 配置持久化（`pm_password_generator_settings`，300ms 防抖落库）。
- `mode=select` 时「使用此密码」经 `uni.$emit('passwordGenerated')` 回传编辑页。

### 5.9 密码强度检测（FR-09）✔

- `strengthChecker.js`：长度、字符类（4 类）、连续序列（1234/abcd/qwerty 等）、重复字符、弱密码库比对。
- 返回 `{ score, level(weak/medium/strong), classes, hitWeakLib, suggestions }`。
- 弱密码库内置常见弱密码 + 键盘序列（`WEAK_PASSWORD_LIB_VERSION='2026.07'`，随包发布，不联网）。

### 5.10 密码健康体检（FR-10）✔

- `health.vue` + `vault.healthCheck()`：本地只读统计**弱密码数**与**重复密码组**（确定性指纹）。
- 不联网、不展示明文；点条目跳编辑。全部健康时显示成功空态。

### 5.11 TOTP 动态验证码 / 身份验证器（FR-11）✔

- `authenticator.vue` + `totp.js`：RFC 6238，纯 JS 实现（@noble/hashes HMAC，全平台一致，不依赖 `crypto.subtle`）。
- 算法 SHA1/SHA256/SHA512；位数 6–8；周期 15–120s。
- **扫码录入**：`uni.scanCode` + `parseOtpauthUri`（手动字符串解析，兼容无 `URL` 全局的小程序）。
- **手动输入密钥**（base32）。
- 实时滚动码组件 `totp-code` / `totp-item`：自管 1s 定时器、SVG 环形倒计时（剩余 ≤5s 转红）、点击复制（30s 自动清剪贴板）。
- **导出二维码**：`buildOtpauthUri` → `qrcode-generator` 生成 SVG，供其他 Authenticator 扫码录入。
- 验证窗口 ±1 时间步（`verifyTotp`）。

### 5.12 剪贴板安全（FR-12）✔

- 所有复制经 `setClipboardWithAutoClear`：复制后按设置时长自动清空剪贴板（默认 30s，可关）。
- 时长由 `clipboardClearSeconds` 控制（30/60/180/360s 可选）。

### 5.13 自动锁定与会话（FR-13）✔（部分受限）

- 全局单例 `vault.session` 在内存持有 VEK/KEK，落盘仅密文。
- **后台锁定**：`App.vue` `onHide` 启动 **3 秒**后台锁定计时（清空内存 VEK/KEK）；H5 用 `visibilitychange`。`onShow` 取消计时；未解锁强制定位锁屏页。
- 手动「立即锁定」（`profile.vue` → `vault.lockAndStayOnPassword` + `relaunchToLock`）。
- ⚠️ **已知偏差**：`security.vue` 的「自动锁定」开关写 `autoLockSeconds`（300/0），但 `App.vue` 后台锁定**硬编码 3 秒**，该设置当前不实际生效（见 §7-4）。

### 5.14 备份与恢复（FR-14）⚠️（代码完整，UI 在 App 端隐藏）

- **加密导出**：`exportVault()` 以 VEK 加密完整保险库快照（条目+分类+标签），落盘为 `.enc` 结构。
- **明文 JSON 导入/导出**：`exportPlainEntries()` / `importPlainEntries()`（仅 account/memo；按 `type+标题+账号` 去重，已存在则更新）。
- **离线恢复短语（BIP39 风格）**：`getRecoveryPhrase()` 还原恢复种子 → 24 词助记词（带 SHA-256 校验和）；`recoverWithMnemonic()` 凭助记词重建 VEK 与 SM2 并允许重设主密码（旧主密码失效）。
- **文件 IO**（`fileIO.js`）：H5 走 Blob/`<input type=file>`；App 走 Android SAF（`saveTextFileViaSAF` / `pickFileViaSAF`，绕开 Scoped Storage 的 5+ Runtime 桥层字节损坏坑，UTF-8 字节直写）。
- ⚠️ `backup.vue` 的引导/加密导出/明文导入导出区块**全部 `v-if="false"`**，当前 App 端页面为**空壳**（注释：Android 10+ / targetSdk≥29 下 content:// 不可用，需降 targetSdk 到 28 才恢复；H5 导出不受影响）。

### 5.15 审计日志（FR-15）✔

- `audit-log.vue` + `auditLog.js`：本地记录解锁成功/失败、加密导出、改主密码、明文导出/导入。
- 展示标题/时间（今天·昨天·日期）/设备/成败色标；最多保留 100 条。
- **清空**：需输入主密码 + **3 秒倒计时**按钮（倒计时内拦截误清），校验 `vault.verifyPassword` 后清除。
- 仅本地存储，不上传。

### 5.16 安全设置（FR-16）✔

- `security.vue`：自动锁定开关、剪贴板定时清除开关 + 时长选择、失败擦除策略开关（开启需二次确认）、密码生成器入口（mode=settings）。
- `changeMasterPassword.vue`：校验旧密码 → 重封装 VEK → 更新 verifier/salt/kdf；同步更新生物识别存储的明文主密码。
- `feedback.vue`：离线 App 无在线通道，引导邮件反馈（`hba7@foxmail.com`，复制按钮），声明「完全不联网」。

### 5.17 路由守卫（FR-17）✔

- `guard.js requireUnlocked()`：受保护页面 `onShow` 调用；未初始化 → `setup`；已初始化未解锁 → `lock`。
- `isInitializedSync()`（同步读 `vault.auth`）修复首次启动卡死（F-15）。
- `safeRelaunch()` 去重，避免连续导航告警。
- `nav.js goBack/goDetail/goEdit` 处理栈底回退与 id 编码。

### 5.18 跨端同步冲突合并（FR-18）⚠️（数据层已实现，云同步未做）

- `versionResolver.js`：冲突判定三元组 `version 高者胜 → updatedAt 新者胜 → deviceId 字典序胜`；`mergeEntries` 批量 last-write-win 自动合并。
- `importVault()` 复用 `mergeEntries` 做**冲突合并**（保留本地独有条目，F-06 修复），导入胜出者标 `syncState='pending'`。
- **实际未启用**：应用无后端/云同步，SM2 信封能力仅测试覆盖。该能力为未来跨设备恢复预留。

---

## 6. 非功能需求（已实现要点）

| 维度 | 实现要点 |
|---|---|
| 安全 | 两级 AEAD、fail-secure 随机数、主密码不落盘、内存明文即用即弃、强制锁定退避 |
| 隐私 | 纯本地、无网络请求、无埋点、无账号体系 |
| 性能 | 核心层纯函数 + 依赖注入存储（可测试）；列表预建 id→对象索引避免嵌套 find |
| 可测试性 | `MemoryVaultStore`（测试）/ `UniVaultStore`（运行）同接口；随机数/后端可注入 |
| 兼容性 | 加密后端 WebCrypto↔noble 双实现；TOTP 不依赖 `crypto.subtle`/`URL` 全局 |
| 可用性 | 复制自动清剪贴板、实时码倒计时、密码强度实时反馈、弱密码确认兜底 |

---

## 7. 已实现但当前受限 / 隐藏的功能（务必知悉）

| # | 功能 | 现状 | 影响 |
|---|---|---|---|
| 7-1 | **备份与恢复 UI** | `backup.vue` 全部 `v-if="false"` | App 端页面为空壳，功能不可用（H5 导出代码可用） |
| 7-2 | **2FA 解锁（TOTP 二次验证）** | `settings/2fa.vue` 开关页存在，但 `profile.vue` 入口 `v-if="false"` | 当前 UI 无法进入；`totpUnlockEnabled` 是否被解锁流程实际消费未验证 |
| 7-3 | **生物识别设置独立页** | `settings/biometric.vue` 注册在 pages.json 但无入口 | 已被 `profile.vue` 内联开关取代，属孤儿页 |
| 7-4 | **自动锁定时长设置** | `security.vue` 写 `autoLockSeconds`，但 `App.vue` 硬编码后台锁 3 秒 | 该开关不实际改变后台锁定时长 |
| 7-5 | **自定义 tabBar** | `custom-tab-bar/index.vue` 与原生 tabBar 重复定义，pages.json 未设 `custom:true` | 当前生效的是原生 tabBar，该组件为孤儿 |
| 7-6 | **主题色一致性** | `App.vue` 设 `--brand` 为青色 `#0d9488`，但页面大量硬编码蓝色 `#0052D9` | 实际渲染以蓝为主，青色 token 基本被覆盖 |
| 7-7 | **生物识别凭据存储** | 主密码以明文存 `pm_biometric_encrypted`（本地 storage） | 生产应改为原生 KeyStore/Keychain 封装（代码注释已标注） |
| 7-8 | **跨端云同步** | SM2 信封 + 冲突合并数据层就绪，但无后端 | 未实现；恢复能力仅依赖离线助记词 |

---

## 8. 已知技术债 / 待办

1. **P0 构建验证**：App（Android/iOS）与微信小程序端 `uni build` + 真机联调尚未执行（仅 H5 构建通过）。
2. **P1 备份可用性**：评估降低 `targetSdk` 或改用 SAF 正式接入，`backup.vue` 开放入口（当前 SAF 代码已完整）。
3. **P2 自动锁定一致性**：统一 `autoLockSeconds` 与 `App.vue` 后台锁逻辑，或移除无效开关。
4. **P2 凭据安全**：生物识别改为 KeyStore/Keychain 封装，移除明文主密码存储。
5. **P3 清理孤儿组件**：`custom-tab-bar`、`settings/biometric.vue` 视情况删除或接线。
6. **P3 主题统一**：收敛硬编码蓝色到设计令牌，落实浅色/深色主题切换（设置已含 `theme` 字段，但 UI 未实现切换器）。

---

## 9. 测试与构建状态

- **单元测试**：Vitest，核心层 86~99 项用例通过（`crypto` / `entryService` / `totp` / `strengthChecker` / `passwordGenerator` / `versionResolver` / `duplicateDetector` / `mnemonic`），覆盖两级加解密往返、篡改检测、CRUD、冲突合并、TOTP 向量、弱/重复检测。
- **H5 生产构建**：`UNI_PLATFORM=h5 vite build` 成功（约 19s，仅 Sass legacy-js-api 弃用告警）。
- **TDesign 全量审查**：组件绑定（`v-model:value`）、图标有效性、弹窗关闭、受控状态同步经 `tdesign-mcp-server` 复核无遗漏。
- **App/小程序**：代码完整但未真机验证，详见 §8-P0。

---

## 10. 附录：页面清单（已实现）

| 路由 | 入口 | 核心功能 | 可用 |
|---|---|---|---|
| `pages/setup/setup` | 守卫跳转 | 首次设置主密码 | ✔ |
| `pages/lock/lock` | 守卫跳转 | 主密码/生物识别解锁、重置 | ✔ |
| `pages/vault/vault` | Tab1 | 列表/搜索/分类/复制/删 | ✔ |
| `pages/authenticator/authenticator` | Tab2 | TOTP 列表/扫码/增删改 | ✔ |
| `pages/profile/profile` | Tab3 | 设置聚合、立即锁定（2FA/备份入口隐藏） | ✔(部分隐藏) |
| `pages/entry/detail` | 导航 | 查看/复制/删 | ✔ |
| `pages/entry/edit` | 导航 | 三类型增改、强度、二维码 | ✔ |
| `pages/generator/generator` | 导航/设置 | 密码生成/配置 | ✔ |
| `pages/health/health` | profile | 弱/重复密码统计 | ✔ |
| `pages/audit-log/audit-log` | profile | 事件展示/清空 | ✔ |
| `pages/backup/backup` | profile(隐藏) | 加密/明文导入导出 | ❌ 空壳 |
| `pages/settings/biometric` | 无(孤儿) | 生物识别开关 | ⚠️ 无入口 |
| `pages/settings/2fa` | profile(隐藏) | TOTP 解锁开关 | ⚠️ 不可达 |
| `pages/settings/changeMasterPassword` | profile | 改密重封装 VEK | ✔ |
| `pages/settings/feedback` | profile | 邮件引导 | ✔ |
| `pages/security/security` | profile | 自动锁/剪贴板/擦除 | ✔(部分无效) |

---

*本文档基于 `D:\workbuddy\dev\password-manager` 仓库源码（核心层 + 16 页面 + 工具层）逆向整理，反映 2026-07-26 代码基线。受限/隐藏项已在 §7 明确标注，避免被误读为「已交付可用」。*
