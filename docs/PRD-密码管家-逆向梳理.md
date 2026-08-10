# 密码管家 · 产品需求文档（PRD）— 逆向梳理（完整版）

> **文档性质**：本文档由源代码**逐文件逆向梳理**而成，覆盖 `src/` 下全部 18 个页面、4 个组件、`entryService.js`（业务核心，1269 行全量）、`core/*` 加密与算法层、`services/*` 业务层、`utils/*` 工具层，以及 `tests/*` 测试套件。
> 所有结论均附**代码位置引用**（文件路径 + 行号 / 关键符号），无法从代码推断的内容统一列入第 9 章「待确认项」。
> 生成日期：2026-08-10 ｜ 代码基线：`package.json` v1.0.0 ｜ 框架：uni-app (Vue3 CLI) + Vite ｜ 加密：@noble/ciphers + @noble/hashes + sm-crypto
>
> 配套参考：本文是 `docs/PRD-密码管家-已实现功能.md`（2026-07-26 基线）的**深化版**，按用户指定的 9 章结构重新组织并补齐数据模型、接口、权限、非功能与待确认项。

---

## 1. 产品概述

### 1.1 定位
**密码管家**是一款**纯本地、单设备、离线运行**的账号 / 密码 / 备忘录 / TOTP 动态验证码管理工具。无后端、无云端、无账号体系，所有数据在设备端加密存储。

### 1.2 目标用户
对隐私与数据安全敏感、接受「单设备离线 + 自担主密码遗忘风险」使用模型的个人用户。`src/pages/lock/lock.vue:334` 明确提示「主密码遗忘后不可找回」。

### 1.3 核心价值
- **密钥永不离开设备**：主密码经 KDF 派生 KEK；VEK（保险库加密密钥）由 KEK 封装后仅密文落盘；内存持有 VEK，明文用完即脱离引用。
- **双层 AEAD 加密**：明文 → AES-256-GCM(K_AES) → SM4-CTR(K_SM4) + HMAC-SM3 标签（`src/core/crypto.js` `encryptEntry`/`decryptEntry`）。
- **三种主密码找回路径**：安全问题（SQ-KEK 封装）、24 词离线助记词（RK 封装）、重置保险库（清空本地数据）。
- **国密合规**：SM2/SM3/SM4 由 `sm-crypto` 提供，存在 SM2 信封加密能力（当前无云同步，仅测试覆盖）。

### 1.4 使用场景
- 集中保存网站/App 账号密码、私密备忘录。
- 作为 TOTP 验证器（替代 Google Authenticator），支持扫码录入与导出二维码。
- 离线备份与跨设备迁移（加密 `.enc` 完整快照 / 明文 JSON 仅账号+备忘录）。

### 1.5 技术栈与版本
| 项 | 值 | 代码位置 |
|---|---|---|
| 框架 | uni-app (Vue3 CLI) + Vite | `package.json` |
| UI | TDesign for uni-app (`@tdesign/uniapp`) | `src/pages.json` easycom `^t-(.*)` |
| 对称加密 | AES-256-GCM + SM4-CTR | `src/core/crypto.js` |
| 哈希/KDF | PBKDF2-SHA256(默认) / Argon2id(保留) / SM3 / HMAC-SM3 | `src/core/crypto.js` `selectKdfParams` |
| 国密 | SM2/SM3/SM4（sm-crypto） | `src/core/crypto.js` |
| 二维码 | qrcode-generator（SVG） | `src/pages/entry/edit.vue` |
| 品牌色 | `#0052D9`（覆盖 TDesign `--td-brand-color`） | `src/App.vue` |
| 版本/协议 | v1.0.0 / Apache-2.0 / appid `__UNI__F9488BF` / 包名 `com.passwordmanager.app` | `package.json`、`src/manifest.json` |

---

## 2. 功能清单（按模块）

> 注：代码中存在 `syncState: 'pending'`、`wipeEnabled`、`totpUnlockEnabled` 等**已声明但未完全接线**的字段，见第 9 章。

| # | 模块 | 功能 | 关键代码位置 |
|---|---|---|---|
| M1 | 初始化 | 首次设置主密码 + 3 个安全问题 | `src/pages/setup/setup.vue`、`entryService.setup` (`entryService.js:174`) |
| M2 | 解锁 | 主密码解锁 / 生物识别解锁 / 失败锁定退避 | `src/pages/lock/lock.vue`、`entryService.unlock` (`entryService.js:241`) |
| M3 | 重置 | 重置保险库（清空本地数据重设） | `src/pages/lock/lock.vue:158` `confirmReset` |
| M4 | 找回-安全问题 | 通过 3 题答案重置主密码（保留数据） | `src/pages/reset/reset.vue`、`entryService.recoverWithSecurityQuestions` (`:466`) |
| M5 | 找回-助记词 | 24 词助记词恢复 VEK 并重设主密码 | `entryService.getRecoveryPhrase` (`:396`)、`recoverWithMnemonic` (`:411`) |
| M6 | 条目-账号 | 增删改查 / 复制账号密码 / 收藏 | `entryService.addEntry` (`:661`)、`updateEntry`(`:719`)、`deleteEntry`(`:895`) |
| M7 | 条目-备忘录 | 纯文本正文条目 | 同上（type=`memo`） |
| M8 | 条目-TOTP | 动态验证码增删改查 | `src/pages/authenticator/authenticator.vue`、`entryService` type=`totp` 分支 |
| M9 | 分类 | 按名称增删改查、删除归入未分类 | `entryService.listCategories` (`:911`)、`deleteCategory`(`:942`) |
| M10 | 标签 | 按名称增删改查、合并 | `entryService.listTags` (`:964`)、`mergeTag`(`:1012`) |
| M11 | 搜索 | 标题/账号/备注/正文/issuer/label 全文检索 | `entryService.search` (`:885`)、`listEntries`(`:818`) |
| M12 | 密码生成器 | 安全随机生成 + 强度评估 + 配置持久化 | `src/pages/generator/generator.vue`、`src/core/passwordGenerator.js` |
| M13 | 密码健康 | 弱密码 / 重复密码组体检 | `entryService.healthCheck` (`:1036`)、`src/pages/health/health.vue` |
| M14 | 备份-加密 | 导出/导入完整保险库快照（.enc） | `entryService.exportVault` (`:1083`)、`importVault`(`:1103`)、`src/pages/backup/backup.vue` |
| M15 | 备份-明文 | 导出/导入账号+备忘录 JSON | `entryService.exportPlainEntries` (`:1147`)、`importPlainEntries`(`:1192`) |
| M16 | 安全策略-自动锁定 | 后台 3s 强制锁定 | `src/App.vue` `BACKGROUND_LOCK_DELAY_MS=3000` |
| M17 | 安全策略-剪贴板 | 复制后定时自动清空 | `src/core/clipboard.js` `setClipboardWithAutoClear` |
| M18 | 安全策略-暴力防护 | 连续失败 ≥5 次指数退避锁定 | `entryService.unlock` (`:273`)、`MAX_ATTEMPTS=5`（常量定义在 `:75`） |
| M19 | 安全策略-失败擦除 | 开关声明（**疑似未接线**，见 §9） | `src/pages/security/security.vue`、`defaultSettings().wipeEnabled` |
| M20 | 审计日志 | 8 类安全事件本地记录 | `src/services/auditLog.js`、`src/pages/audit-log/audit-log.vue` |
| M21 | 生物识别 | 指纹/面容解锁（App） | `src/utils/biometric.js`、`src/components/biometric-enable-dialog.vue` |
| M22 | 主密码修改 | 重封装 VEK，同步生物识别凭据 | `entryService.changeMasterPassword` (`:333`)、`src/pages/settings/changeMasterPassword.vue` |
| M23 | 安全问题管理 | 设置/覆盖安全问题答案 | `entryService.setSecurityQuestions` (`:510`)、`src/pages/settings/securityQuestions.vue` |
| M24 | 二次认证(2FA) | 页面存在但「我的」中 `v-if=false` 隐藏（**未接线**，见 §9） | `src/pages/settings/2fa.vue`、`profile.vue:123` |
| M25 | 意见反馈 | 离线，仅展示反馈邮箱 | `src/pages/settings/feedback.vue` |

---

## 3. 功能详述

### 3.1 初始化（设置主密码）
- **流程**：`setup.vue` → 校验主密码（`validateMasterPassword`，≥12 位、含大小写+数字+符号、非弱库、无连续/重复）→ 必填 3 个安全问题 → `vault.setup(pwd, deviceName, null, sqAnswers)`。
- **输入**：主密码、设备名（默认「本机」）、3 题答案。
- **输出**：建立 `auth` 记录（salt/verifier/kdf/wrappedVEK/wrappedVEK_byRK/wrappedRecoverySeed/wrappedSM2Private/securityQuestions/sm2PublicKey/deviceId/deviceName/failedAttempts=0/lockUntil=0/createdAt），初始化空 `entries`、`categories=[未分类]`、`tags=[]`、`settings`。
- **业务规则**：弱密码校验不通过时弹 `askWeakPassword` 对话框，用户可「仍要使用」（setup.vue）。已初始化再调用 `setup` 抛 `保险库已初始化`。
- **边界**：安全问题答案经 `normalizeAnswer`（trim→NFKC→小写）后仅以加盐哈希（`answerHmacs`）落盘，绝不存明文（`entryService.js:27` 导入 / `securityQuestions.js:40` 定义 / `entryService.js:56` 是 `hashAnswer` 的 JSDoc 注释）。

### 3.2 解锁
- **流程**：`lock.vue` 输入主密码 → `vault.unlock(pwd)` → 成功 `reLaunch('/pages/vault/vault')`。
- **暴力防护**：`failedAttempts` 累计，达 `MAX_ATTEMPTS=5` 触发 `lockUntil = now + 30000 * 2^(over)` 指数退避（`entryService.js:273`）；锁定期间任何尝试（含正确密码）均被拒并提示剩余秒数。
- **生物识别**：仅做**属性检测** `hasFingerprintApi()`（不调用原生方法，避免未勾 Fingerprint 模块时原生弹窗），且 `biometricEnabled && 本地凭据存在` 时自动弹出（`lock.vue:50`）。错误码：6=取消、4=不匹配、5=超限、2=未设锁屏、3=未录入（`lock.vue:232-254`，函数 `onBioError` 声明在 232，6/4/5/2/3 分支判断在 237/239/244/249/254）。
- **异常**：未初始化 → `safeRelaunch('/pages/setup/setup')`；旧 Argon2id 保险库解锁失败提示走重置（`entryService.js:281`）。

### 3.3 重置保险库（清空）
- **流程**：`lock.vue` 「重置保险库」→ 10s 倒计时确认 → `uni.removeStorageSync` 删除 `pm_vault.auth/entries/categories/tags/settings` + `pm_biometric_encrypted` → `reLaunch('/pages/setup/setup')`。
- **边界**：倒计时内确认按钮禁用（`resetCountdown>0`）；倒计时结束前点击被拦截。

### 3.4 忘记主密码（找回）
- **路径 A 安全问题**：`reset.vue` 第 1 步逐题校验（标红错误项，常量时间比较防泄露）→ 第 2 步设新主密码 → `recoverWithSecurityQuestions` 解封 VEK 并重封装（`entryService.js:466`）。未设置安全问题时提示改用助记词/重置。
- **路径 B 助记词**：在「我的 → 安全设置 → 安全问题」之外的设置入口（代码：`getRecoveryPhrase` 返回 24 词，`recoverWithMnemonic` 用 RK 解封 VEK 后重设主密码，`entryService.js:396`/`:411`）。仅当 `auth.wrappedVEK_byRK` 存在可用，否则抛「需重新初始化」。
- **业务规则**：两条路径均**保留保险库数据**，仅失效旧主密码；生物识别凭据同步更新。

### 3.5 条目管理（账号/备忘录/TOTP）
- **新增**：`edit.vue` 三合一表单 → `addEntry`。校验：标题必填；account 需 account+password；totp 需 secret；memo 需 body（`entryService.js:683`）。`customFields` 仅保留 k、v 均非空项。
- **编辑**：`updateEntry` 合并明文后重加密，`version+1`、`syncState='pending'`、更新 `updatedAt`（`entryService.js:719`）。
- **删除（物理删除，不可恢复）**：`deleteEntry` 直接 `splice` 移除整条记录，**无 tombstone、无回收站**（`:895`）。本地不再留任何账号/密码痕迹；如需恢复只能依赖之前的备份导入。
- **查看/复制**：`detail.vue` 按字段复制，密码/密钥默认掩码（`••••••`）；「复制当前信息」汇总全部字段；复制经 `setClipboardWithAutoClear` 定时清空。
- **列表**：`vault.vue` 排除 `totp`（`excludeTypes:['totp']`），支持分类筛选、200ms 防抖搜索、右滑编辑、长按删除、快捷复制账号/密码。

### 3.6 分类与标签
- **按名称操作**：用户只看到「名称」，内部 `categoryId`/`tagIds` 自动映射（`_resolveCategoryId`/`:613`、`_resolveTagIds`/`:626`）。
- **删除分类**：其下条目归入「未分类」（`deleteCategory`/`:942`，系统分类不可删）。
- **合并标签**：源并入目标，条目关联自动迁移（`mergeTag`/`:1012`）。
- **命名唯一**：分类/标签重名抛错（`:921`、`:974`）。

### 3.7 搜索
- **实现**：`listEntries` 内存解密后拼接 `title/account/note/body/issuer/label` 做子串匹配（`entryService.js:855`）；单条解密失败跳过不影响其余。
- **边界**：列表脱敏（`mask=true`，账号默认 `maskAccount`）；`search` 复用 `listEntries`。

### 3.8 密码生成器
- **算法**：`generatePassword` 拒绝采样 `secureInt`、每类至少一字符、Fisher-Yates 洗牌（`passwordGenerator.js`）。
- **配置**：length 6–64（页面默认 20，模块默认 16，见 §9）、upper/lower/digits/symbols/excludeAmbiguous；配置持久化 `pm_password_generator_settings`。
- **强度联动**：`evaluatePassword` 实时评估（score/level/suggestions）。
- **模式**：`mode=select` 时生成后经 `uni.$emit('passwordGenerated')` 回传编辑页（`generator.vue:103`）。

### 3.9 密码健康体检
- **统计**：仅 `account` 类型；弱密码（`level==='weak' || hitWeakLib`）+ 重复密码组（基于 `passwordFingerprint` 确定性 HMAC-SM3 分组，`duplicateDetector.js`）。
- **展示**：`health.vue` 三卡（弱密码数/重复组数/总数）+ 明细可跳编辑；本地只读计算，不展示明文、不联网。

### 3.10 TOTP（动态验证码）
- **算法**：RFC 6238，`generateTotp(secret,{digits,period,algorithm})`，`algorithm∈{SHA1,SHA256,SHA512}`、`digits∈{6,8}`、`period` 15–120s（`totp.js`）。
- **录入**：扫码（`uni.scanCode` + `parseOtpauthUri`）或手动（含 `buildOtpauthUri` 生成二维码导出，`edit.vue:137`）。
- **展示**：`totp-code.vue`（详情/编辑内嵌，含当前码/倒计时/下一组）+ `totp-item.vue`（列表行，环形进度）。密钥无效显示「密钥无效」。
- **隔离**：保险库列表排除 totp，独立 Tab「TOTP」。

### 3.11 备份与恢复
- **加密备份（.enc）**：`exportVault` 加密完整快照（含 totp）→ 封装 `{app,schema:'vault-encrypted',version,payload}` → SAF 另存为。导入 `importVault` 解密后 **last-write-win 合并**（`version→updatedAt→deviceId`），保留本地独有条目，系统「未分类」始终保留；写后回读校验（`entryService.js:1103`）。
- **明文备份**：`exportPlainEntries` 仅 account+memo（不含 totp），schema `account-memo-plain`；导入按 `(type+title+account)` 去重，存在则更新否则新增（`entryService.js:1192`）。
- **兜底通道**：粘贴文本导入（`applyEncryptedImport`/`applyPlainImport`）+ 剪贴板读写；容错解析 `parseBackupJson` 先严格 JSON，失败则截取 `{…}`、剔除 U+FFFD 与控制字符重试（backup.vue:91）。
- **平台 IO**：H5 用 Blob 下载/FileReader；App 走 **SAF**（ACTION_OPEN/CREATE_DOCUMENT），读链路「字节永不穿桥」（Java 内部 Base64 → ASCII 回传 → atob 还原），多策略回退 FileUtils.copy→transferTo→Scanner（`fileIO.js`）。

### 3.12 安全策略
- **后台锁定**：`App.vue` 后台 3s 触发 `scheduleBackgroundLock`；`suppressBackgroundLock` 在文件选择期间跳过（避免会话清空）。
- **剪贴板清除**：`setClipboardWithAutoClear(data,label)` 读 `settings.clipboardClearEnabled`/`clipboardClearSeconds`（默认 30s，`clipboard.js`）。
- **暴力擦除**：`wipeEnabled` 开关声明（默认 `false`），但**代码中未发现据此触发实际擦除的逻辑**（见 §9）。
- **审计日志**：8 类事件（解锁/解锁失败/加密导出/加密导入/改密/安全问题重置/明文导出/明文导入），本地存储上限 `MAX_LOGS=100`，不上传；清空需主密码校验 + 3s 倒计时（`audit-log.vue`、auditLog.js）。

### 3.13 生物识别
- **开启**：`profile.vue` 开关 → `biometric-enable-dialog` 二次输入主密码 → `enableBiometric` 将主密码 `uni.setStorageSync('pm_biometric_encrypted', password)`（⚠️ **明文存储，生产应接 KeyStore/Keychain**，注释已标注，`biometric.js`）。
- **解锁**：`lock.vue` `tryBiometricUnlock` 读取该明文密码调用 `vault.unlock`；Android 自定义等待框，关闭即取消。

### 3.14 主密码修改 / 安全问题管理
- **改密**：`changeMasterPassword` 校验旧密码 → 重派生 KEK → 重封装 VEK/verifier → 同步生物识别明文（`:333`）。注：改密页仅校验新密码 `≥3 位`，而初始化用强约束 `validateMasterPassword`（见 §9）。
- **安全问题**：`setSecurityQuestions` 在已解锁会话中覆盖答案（已设置时需先验证当前主密码，`securityQuestions.vue`）。

---

## 4. 页面与交互说明

### 4.1 页面清单（18 页 + 3 TabBar）
| 页面 | 路径 | 角色 | 进入条件 |
|---|---|---|---|
| 设置主密码 | `pages/setup/setup` | 初始化向导 | 未初始化 |
| 解锁保险库 | `pages/lock/lock` | 解锁/重置入口 | 已初始化未解锁 |
| 保险库 | `pages/vault/vault` | 账号/备忘录列表（Tab1） | 已解锁 |
| 动态验证码 | `pages/authenticator/authenticator` | TOTP 列表（Tab2） | 已解锁 |
| 我的 | `pages/profile/profile` | 设置聚合（Tab3） | 已解锁 |
| 条目详情 | `pages/entry/detail` | 查看/复制/删除 | 已解锁 |
| 条目编辑 | `pages/entry/edit` | 新增/编辑三合一 | 已解锁 |
| 密码生成器 | `pages/generator/generator` | 生成/配置 | 任意（不读保险库） |
| 密码健康 | `pages/health/health` | 体检报告 | 已解锁 |
| 审计日志 | `pages/audit-log/audit-log` | 事件列表 | 已解锁 |
| 备份与恢复 | `pages/backup/backup` | 四类备份通道 | 已解锁 |
| 生物识别解锁 | `pages/settings/biometric` | 开关 | 已解锁 |
| 二次认证 | `pages/settings/2fa` | 开关（**隐藏**） | 已解锁 |
| 修改主密码 | `pages/settings/changeMasterPassword` | 改密 | 已解锁 |
| 意见反馈 | `pages/settings/feedback` | 展示邮箱 | 任意 |
| 安全设置 | `pages/security/security` | 锁定/防暴/生成器/安全问题入口 | 已解锁 |
| 安全问题 | `pages/settings/securityQuestions` | 设置/覆盖答案 | 已解锁 |
| 重置主密码 | `pages/reset/reset` | 安全问题找回 | 已初始化（未解锁也可） |

TabBar：`vault`(保险库) / `authenticator`(TOTP) / `profile`(我的)；另存在 `custom-tab-bar/index.vue` 自定义 TabBar 组件（`tabs` 同构），当前由 `pages.json` 原生 tabBar 驱动，**该组件疑似孤儿未启用**（见 §9）。

### 4.2 路由闸门与跳转
- **`requireUnlocked()`**（`utils/guard.js`）：受保护页 `onShow` 调用；未初始化→`setup`、已初始化未解锁→`lock`。
- **`suppressBiometricOnce`**：手动「立即锁定」时置位，本次进锁屏页不自动弹生物识别（`lock.vue:105`）。
- **全局事件**：`uni.$emit('entryUpdated')` / `$on` 在 vault/backup 用于新增/编辑/导入后刷新列表。
- **导航辅助**：`nav.js` `goDetail/goEdit/goBack`（栈底兜底切 Tab）。

### 4.3 加载 / 空态 / 错误态
- **加载**：列表/详情 `onShow` 异步加载，`loading` 状态（authenticator/health 有显式 loading）。
- **空态**：`vault` 用 `t-empty`（搜索/列表为空）、`authenticator` `t-empty`、健康无问题用 `t-empty check-circle`、审计日志空态 `t-empty`。
- **错误态**：复制失败 toast、解密单条失败静默跳过（listEntries）、导入失败弹诊断信息（含字节数/读取方式/预览，backup.vue `buildParseError`）、解锁失败 `error` 文本、生物识别错误码映射 toast。

---

## 5. 数据模型

### 5.1 实体关系
```
VaultAuth(1) ──< Entry(N)        // 单设备单保险库
Entry(N) ──1> Category(1)        // categoryId → categories.id（删除归未分类）
Entry(N) ──N:N> Tag(N)           // tagIds[] → tags.id
Entry 内含 encryptedPayload(JSON 密文：type/title/account/password/url/note/body/
                            secret/issuer/label/algorithm/digits/period/customFields)
AuditLog(N) 独立本地数组          // pm_audit_log，上限 100
Settings(1) 单例                  // pm_vault.settings
```

### 5.2 存储键（前缀 `pm_`）
| 键 | 内容 | 位置 |
|---|---|---|
| `pm_vault.auth` | 认证/密钥封装记录（见下） | `KEYS.AUTH` |
| `pm_vault.entries` | 条目数组（密文 + 元数据） | `KEYS.ENTRIES` |
| `pm_vault.categories` | 分类数组 | `KEYS.CATEGORIES` |
| `pm_vault.tags` | 标签数组 | `KEYS.TAGS` |
| `pm_vault.settings` | 设置对象 | `KEYS.SETTINGS` |
| `pm_biometric_encrypted` | 生物识别主密码明文（⚠️） | `biometric.js` |
| `pm_audit_log` | 审计日志数组 | `auditLog.js` |
| `pm_password_generator_settings` | 生成器配置 | `passwordGenerator.js` |
| `pm_launchTs` | 启动时间戳 | `App.vue` |

### 5.3 `auth` 对象字段（`entryService.setup` 产出）
| 字段 | 类型 | 说明 |
|---|---|---|
| salt | base64 | KEK 派生盐 |
| verifier | base64 | 主密码校验器（HMAC-SM3，单次 KDF 复用） |
| kdf | `{kdf, iterations/t/m/p}` | 默认 `{PBKDF2, 120000}`；旧库可能为 Argon2id |
| wrappedVEK | obj | KEK 封装的 VEK |
| wrappedVEK_byRK | obj | 恢复种子派生 RK 封装的 VEK（助记词路径） |
| wrappedRecoverySeed | base64(封装) | VEK 封装的恢复种子（回显助记词用） |
| wrappedSM2Private | base64(封装) | VEK 封装的 SM2 私钥 |
| sm2PublicKey | hex | SM2 公钥（信封加密） |
| securityQuestions | obj\|null | `{enabled,questions,sqSalt,answerHmacs,wrappedVEK_bySQ}` |
| deviceId / deviceName | str | 设备标识 |
| failedAttempts / lockUntil | int / ts | 暴力防护计数与锁定到期 |
| createdAt | ISO | 创建时间 |

### 5.4 `entry` 记录字段
| 字段 | 类型 | 说明 |
|---|---|---|
| id | str(base64,9B) | 唯一 id |
| type | `'account'\|'memo'\|'totp'` | 条目类型 |
| categoryId | str | 关联分类 id（默认 `uncategorized`） |
| tagIds | str[] | 标签 id 列表 |
| favorite | bool | 收藏 |
| encryptedPayload | obj\|null | 密文 `{v,aesNonce,sm4Nonce,ct,sm4Tag}`；物理删除后该记录整体移除 |
| createdAt / updatedAt | ISO | 时间戳 |
| version | int | 版本号（更新+1，用于合并冲突） |
| syncState | `'pending'` | 同步待推送标记（**当前无同步实现**，见 §9） |
| deletedAt | ts\|null | 仅旧版 tombstone 残留用；v10 物理删除不再写入 |

### 5.5 `category` / `tag` / `settings`
- `category`: `{id,name,system}`（`system:true` 不可删/重命名，如 `未分类`）。
- `tag`: `{id,name}`。
- `settings`（默认值，`entryService.js:89`）：`clipboardClearSeconds:30`、`clipboardClearEnabled:true`、`autoLockSeconds:300`、`wipeEnabled:false`、`wipeThreshold:10`、`theme:'light'`、`biometricEnabled:false`、`totpUnlockEnabled:false`、`totpLoginEnabled:false`。

### 5.6 密文信封格式（`crypto.encryptEntry` 输出）
`{ v:1, aesNonce:b64, sm4Nonce:b64, ct:b64, sm4Tag:b64 }`，解密两级标签校验（`crypto.js`）。

---

## 6. 接口概览

> 本产品**完全离线，无任何网络接口**。以下为**进程内服务/模块 API**（方法即「接口」），供前端页面调用。

### 6.1 业务服务 `VaultService`（`src/services/entryService.js`）
| 方法 | 用途 | 输入 | 输出 | 抛错 |
|---|---|---|---|---|
| `isInitialized()/isInitializedSync()` | 是否已初始化（同步版供路由闸门） | — | bool | — |
| `setup(pwd,deviceName,kdfOpts,sqAnswers)` | 建立保险库 | 主密码/设备名/安全问题答案 | `{ok,deviceId,deviceName}` | 已初始化 |
| `unlock(pwd)` | 解锁解封 VEK | 主密码 | `{ok,deviceId,deviceName}` | 未初始化/锁定中/密码错误 |
| `changeMasterPassword(old,new)` | 改密重封装 | 新旧密码 | `{ok}` | 未初始化/旧密码错 |
| `verifyPassword(pwd)` | 仅校验密码（不清日志/计数） | 主密码 | bool | 未初始化 |
| `getRecoveryPhrase()` | 24 词助记词 | —（需解锁） | `string` | 未解锁/未初始化恢复 |
| `recoverWithMnemonic(mnemonic,newPwd,dev)` | 助记词恢复 | 24词/新密码 | `{ok}` | 不支持/熵非法 |
| `verifySecurityAnswers(ans)` | 校验 3 题 | 答案数组 | `{ok,enabled,wrongIndices}` | — |
| `recoverWithSecurityQuestions(ans,newPwd,dev)` | 安全问题重置 | 答案/新密码 | `{ok}` | 答案错/未设置 |
| `setSecurityQuestions(ans)` | 覆盖安全问题 | 答案数组 | `{ok}` | 未解锁/不完整 |
| `getSecurityQuestions()` | 读取启用状态 | — | `{enabled,questions}` | — |
| `addEntry(input)` / `updateEntry(id,patch)` | 增/改条目 | 明文对象 | summary | 校验失败/不存在 |
| `getEntry(id)` | 取解密明文 | id | 明文+元数据 | 不存在/已删除 |
| `listEntries(opts)` / `search(kw)` | 列表/搜索 | `{categoryName,favoriteOnly,search,mask,excludeTypes}` | summary[] | — |
| `deleteEntry(id)` | **物理删除** | id | `{ok}` | 不存在 |
| `listCategories/addCategory/renameCategory/deleteCategory` | 分类管理 | 名称 | 对象/数组 | 重名/系统项 |
| `listTags/addTag/renameTag/deleteTag/mergeTag` | 标签管理 | 名称 | 对象/数组 | 重名 |
| `healthCheck()` | 弱/重复体检 | — | `{total,weakCount,duplicateGroupCount,weak,duplicates}` | — |
| `exportVault()/importVault(payload)` | 加密备份 | 快照 | `{imported,merged,autoResolved,typeStats}` | 解密失败 |
| `exportPlainEntries()/importPlainEntries(data)` | 明文备份 | JSON | `{added,updated,skipped}` | 格式错 |
| `getSettings()/getSettingsSync()/updateSettings(patch)` | 设置读写 | 对象 | 设置对象 | — |


### 6.1.1 顶层工具函数（非 `VaultService` 实例方法）
`entryService.js` 顶部还有两个 `export function`，不在 `vault` 单例上，常被测试或 UI 引用：

| 函数 | 用途 | 代码位置 |
|---|---|---|
| `setDefaultKdfOptions(opts)` | 测试钩子：覆盖默认 KDF 参数（`getDefaultKdfOptions` 惰性计算缓存），生产无需调用 | `entryService.js:85` |
| `maskAccount(account)` | 账号脱敏展示：邮箱保留首末字符，非邮箱取前 2 + `***` + 末 1；不暴露完整明文 | `entryService.js:127` |
### 6.2 加密/算法核心（`src/core/` 下 9 个模块）
- **`crypto.js`**：`encryptEntry/decryptEntry`、`generateVek/splitVek`、`deriveKek/deriveVerifier/verifierFromKek/verifyMasterPassword(AndDerive)`、`wrapVek/unwrapVek`、`wrapWithVek/unwrapWithVek`、`passwordFingerprint`、`generateSm2KeyPair/envelopeEncrypt/Decrypt`、`randomBytes`（绝不回退 `Math.random`）、`selectKdfParams`、`hasWebCrypto`。
- **`totp.js`**：`generateTotp`、`parseOtpauthUri`、`buildOtpauthUri`、`verifyTotp`。
- **`passwordGenerator.js`**：`generatePassword`（含 `securePick` 拒绝采样 + Fisher–Yates 洗牌）、`GENERATOR_DEFAULTS`、`getPasswordGeneratorSettings`/`savePasswordGeneratorSettings`。
- **`strengthChecker.js`**：`evaluatePassword`、`validateMasterPassword`（≥12 位 + 大小写+数字+符号 + 弱库/连续/重复检测）、`WEAK_PASSWORD_LIB_VERSION='2026.07'`。
- **`clipboard.js`**：`setClipboardWithAutoClear(data,label)`、`clearClipboard`、`cancelClipboardClear`、`createClipboardClearer`（测试可注入 mock）。
- **`mnemonic.js`**：`normalizeMnemonic`（24 词助记词归一化，去重/小写/分词），底层依赖 `bip39-words.js` 词库。
- **`bip39-words.js`**：BIP39 英文 2048 词词库常量，供 `mnemonic.js` 校验词表。
- **`versionResolver.js`**：`resolveEntryConflict`、`mergeEntries`（`importVault` 调用的 last-write-win 冲突合并）。
- **`duplicateDetector.js`**：`findDuplicatePasswords(entries,kek)`（基于密码指纹聚合重复组，供 `healthCheck` 使用）。
- **`securityQuestions.js`**：`SECURITY_QUESTIONS`（题库）、`normalizeAnswer`（trim→NFKC→小写）。

### 6.3 持久化与 IO
- `VaultStore` 抽象：`MemoryVaultStore`（测试）/ `UniVaultStore('pm_')`（uni 同步存储，提供 `getSync` 供同步闸门）。
- `fileIO.js`：`exportTextFile`/`importTextFile`（H5+App SAF）、`readClipboardText`/`writeClipboardText`、`normalizeText`。

---

## 7. 权限与角色

### 7.1 角色
本产品**无多用户/多角色 RBAC**，为单用户单设备模型。运行态可区分：
| 角色 | 进入条件 | 可访问 |
|---|---|---|
| 未初始化用户 | 无 `pm_vault.auth` | 仅 `setup` |
| 已解锁用户 | `vault.session` 存在 | 全部受保护页 |
| 锁定用户 | 已初始化，`session=null` | 仅 `lock`（及重置/安全问题找回） |
| 生物识别用户 | `biometricEnabled && pm_biometric_encrypted` 存在 | 锁屏可走生物识别 |

### 7.2 功能权限矩阵
| 功能 | 未初始化 | 锁定 | 已解锁 |
|---|---|---|---|
| 设置主密码 | ✅ | ❌ | ❌ |
| 解锁 / 生物识别 | ❌ | ✅ | ❌(已解锁无需) |
| 浏览/编辑/删除条目、分类标签 | ❌ | ❌ | ✅ |
| 密码健康 / 审计日志 | ❌ | ❌ | ✅ |
| 备份导出/导入 | ❌ | ❌ | ✅ |
| 修改主密码 / 安全问题 / 生物识别 | ❌ | ❌ | ✅ |
| 忘记主密码（安全问题找回） | ❌ | ✅(若已设安全问题) | ❌ |
| 重置保险库 | ✅(未初始化跳 setup) | ✅ | ❌ |

### 7.3 平台能力权限（manifest）
Android 声明：`INTERNET`、`ACCESS_NETWORK_STATE`、`CAMERA`、`USE_FINGERPRINT`、`USE_BIOMETRIC`。iOS：`NSCameraUsageDescription`、app-plus modules Fingerprint。
> ⚠️ `INTERNET` 已声明但产品离线无网络请求，待确认是否可移除（见 §9）。

---

## 8. 非功能性说明

### 8.1 性能
- 列表/搜索为**全量内存解密**（`listEntries` O(N) 解密），搜索 200ms 防抖避免频繁刷新（vault.vue:100）。
- 写入后**回读校验**（`addEntry`/importVault）防御性确认持久化成功。
- 随机源 `randomBytes` 优先 WebCrypto → Node crypto，纯 JS 兜底，失败 fail-secure（绝不 `Math.random`）。

### 8.2 兼容性
| 能力 | H5 | App(Android) | App(iOS) | mp-weixin |
|---|---|---|---|---|
| 加解密核心 | ✅ | ✅ | ✅(未实测) | ✅(未实测) |
| 文件备份(SAF) | Blob 下载 | ✅ SAF | 仅 Android(代码限制) | 粘贴兜底 |
| 生物识别 | ❌ | ✅(需 Fingerprint 模块) | ❌(未接线) | ❌ |
| 扫码录入 TOTP | ❌(提示 App) | ✅ | ✅ | ✅ |
| 自定义导航栏状态栏适配 | — | `plus.navigator` 设置 | `plus.navigator` | — |

### 8.3 安全
- 双层 AEAD（AES-GCM + SM4-CTR/HMAC-SM3）；KEK/VEK 分离；主密码不落盘（测试验证 `raw` 不含明文，test:42）。
- 物理删除不可恢复；剪贴板定时清空；暴力失败指数退避锁定；答案常量时间比较防泄露；解密失败单条跳过不崩。
- KDF：默认 PBKDF2-SHA256 120000；Argon2id 因 App 原生引擎大内存分配不稳定，**非默认且解锁含迁移回 PBKDF2**（`entryService.js:260`）。
- **已知风险**：生物识别主密码明文落地 `pm_biometric_encrypted`（见 §9）；SM2 信封加密无云同步场景仅测试覆盖。

### 8.4 日志与埋点
- 仅**本地审计日志** 8 类事件（`auditLog.js` `AuditTypes`），上限 `MAX_LOGS=100`，**不上传**。
- `debug.js` `dbg/dbgErr` 调试日志（按模块开关），无第三方埋点/遥测。
- 反馈完全离线，仅展示邮箱 `hba7@foxmail.com`（feedback.vue）。

---

## 9. 现存问题与待确认项

### 9.1 已确认的代码缺口 / 临时方案
| # | 问题 | 证据 | 影响 / 建议 |
|---|---|---|---|
| P1 | **生物识别主密码明文存储**（方案 B 修复已落地，残余风险见下） | 原 iometric.js:33 uni.setStorageSync('pm_biometric_encrypted', password) | **现状**：主密码经 secureStore（src/utils/secureStore.js）落地，默认后端 encryptedBackend 用 AES-256-GCM 加密 + 32B 主密钥拆 3 片段 XOR 分散存储 + pm_vault.auth.deviceId 绑定（payload 头由 GCM tag 保护）。pm_biometric_encrypted 已被抽象层自动迁移到 pm_bs_* 后一次性删除，**全代码库已无明文存储点**。**残余风险（已确认）**：所有片段仍落在应用沙盒内，root / 越狱 / 沙盒逃逸攻击者枚举 uni.getStorageInfoSync() 可还原主密码——**本方案只防「应用数据备份泄露 / 第三方 App 读取 / 单条 storage 被抽出」三种面**。**真正根治仍需接 Android Keystore / iOS Keychain 原生插件**（secureStore 已留 createNativeBackend 接口可平滑替换）。	ests/secureStore.test.js 17 个用例覆盖 3 片段拆分 / AES-GCM / vault 绑定 / 片段缺失与篡改 / 旧明文自动迁移。 |
| P2 | **`INTERNET` / `ACCESS_NETWORK_STATE` 权限声明但未使用（已修复）** | `src/manifest.json` Android 权限；全程无网络请求 | **现状**：已从 `manifest.json` Android 权限数组移除 `INTERNET` 和 `ACCESS_NETWORK_STATE`，仅保留业务实际需要的 `CAMERA`（扫码加 TOTP）、`USE_FINGERPRINT` / `USE_BIOMETRIC`（生物识别）。文件大小由 4470B → 4261B。**残余风险**：未来若需加反馈上传或云同步，需重新评估并显式声明。 |
| P3 | **2FA 二次认证未接线** | `profile.vue:123` `v-if="false"` 隐藏入口；`2fa.vue` 可写 `totpUnlockEnabled` 但无读取/执行 | 功能保留未启用；锁屏/解锁流程未消费该开关。 |
| P4 | **失败擦除策略已接线** | `security.vue` 仅 `updateSettings({wipeEnabled})`；`unlock`（`entryService.js`）已实现 wipe 触发 | **现状**：`unlock` 在主密码错误累计达 `wipeThreshold`（默认 10）且 `wipeEnabled=true` 时，先调用 `wipeVault(reason='failed_attempts')` 清空所有 `pm_vault.*` 键 + `secureStore.clearAll()`（生物识别凭据）+ 内存 session，再抛 `Error` 并带 `.wiped=true` 标记。`lock.vue` catch 到该标记后弹模态框「保险库已擦除」并跳 `/pages/setup/setup`。新增 `AuditTypes.VAULT_WIPED_BY_FAILED_ATTEMPTS` 用于审计日志。**4 个新测试**（`tests/entryService.test.js`）：`wipeEnabled=false` 多次失败不擦除、达到阈值擦除+抛 `.wiped`、未达阈值保险库保留、手动 `wipeVault` 清空。 |
| P5 | **`autoLockSeconds` 已实际生效** | `App.vue` 硬编码 `BACKGROUND_LOCK_DELAY_MS=3000` 改为读 `vault.getSettingsSync().autoLockSeconds` | **现状**：`App.vue` 改为 `getBackgroundLockDelayMs()` 动态读取设置（毫秒 = `autoLockSeconds * 1000`），`autoLockSeconds === 0` 时**禁用**后台锁定，`autoLockSeconds > 0` 时按对应秒数锁定，`getSettingsSync` 抛错时兜底 0（不自动锁定）。与 `security.vue` 的开关、`defaultSettings().autoLockSeconds=300` 打通。**3 个新测试**（`tests/entryService.test.js`）：默认 300、改 0、改 60 后 `getSettingsSync()` 能读到。 |
| P6 | **改密强度约束弱于初始化** | `changeMasterPassword.vue:45` 仅 `newPwd.length<3`；`setup.vue` 用 `validateMasterPassword`（≥12/字符类/弱库） | 可把强主密码改为弱密码；建议统一强约束或显式允许弱密码。 |
| P7 | **生成器默认长度不一致** | `passwordGenerator.js` `GENERATOR_DEFAULTS.length=16`；`generator.vue:36` `settings.length=20` | 首次进入显示 20，模块默认 16（仅在完全无存储时命中）；建议统一。 |
| P8 | **KDF 注释/默认冲突** | `crypto.js` 注释称 App 端强制 @noble 纯 JS、Argon2id 因不稳定已回退 PBKDF2 默认；`entryService.js:178` 注释「F-07 升级 Argon2id」且 unlock 含 Argon2id→PBKDF2 迁移 | 生产默认实为 PBKDF2（由 `selectKdfParams` 决定）；测试用 Argon2id 轻量参数不代表生产。建议统一注释口径。 |
| P9 | **`syncState:'pending'` 字段遗留** | 多处 `record.syncState='pending'`；无同步/上传实现 | 疑似曾规划多端同步，当前无消费方；可保留待未来或清理。 |
| P10 | **`custom-tab-bar/index.vue` 孤儿组件** | `pages.json` 用原生 tabBar；该组件未被任何页面引用 | 死代码，建议删除或接入。 |
| P11 | **SM2 信封加密无业务场景** | `crypto.envelopeEncrypt/Decrypt` 仅测试覆盖；无云同步调用方 | 零知识同步能力保留，待联网功能落地。 |
| P12 | **`totpLoginEnabled` 字段声明未用** | `defaultSettings` 含该字段；无读取逻辑 | 与 2FA 同源，疑似规划遗留。 |

### 9.2 测试中观察到的偶发问题
- `recoverWithSecurityQuestions` 因 Argon2id + 多次 PBKDF2 偶发超时，已加 `,15000)` 超时保护（`tests/entryService.test.js:447`）。
- 导入容错解析可在文件含 U+FFFD/控制字符时恢复，但会提示用户重新导出（backup.vue）。

### 9.3 无法从代码推断、需产品/开发确认
1. **是否计划接入云端同步**？`syncState`/`wrappedSM2Private`/SM2 信封均指向多端零知识同步，但当前无后端。需确认是长期方向还是已废弃。
2. **`INTERNET` 权限是否必须**（如未来反馈上传、云同步）？否则建议移除。
3. **2FA / 失败擦除 / 自动锁定计时** 三项「声明未接线」功能是待开发还是有意搁置？影响 PRD 对外承诺。
4. **生物识别明文存储**是否接受当前风险，或纳入近期安全改造（Keystore/Keychain）。
5. **主密码找回的 24 词助记词入口**在代码中由 `getRecoveryPhrase` 提供，但 `profile.vue`/设置页未见显式「查看助记词」入口（仅 reset 流程提及），需确认其用户可达路径。
6. **多平台真机验证状态**：App(iOS)/mp-weixin 代码完整但摘要显示为「尚未真机构建/联调」，加密与 IO 行为以 Android 真机为准。

---

> 附：本文所有功能点均可在 `src/` 对应文件验证；如与既有 `PRD-密码管家-已实现功能.md` 冲突，以本逆向梳理（逐文件深读 + 测试反推）为准。
