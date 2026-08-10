# 密码管家 · 下一步功能规划 PRD（v2.1，离线优先 · App 专属 · 字段级）

> **文档性质**：承接 `PRD-密码管家-已实现功能.md`（v1 代码基线）。本 v2.1 为**下一阶段产品规划**，将已验证的优先级落成为**字段级**功能需求。
> **核心约束（硬性原则）**：纯本地、离线、零知识、完全不联网；**发布渠道仅为 Android / iOS 原生 App**（微信小程序不做；H5 仅作开发/单测运行环境，不发布）。
> **生成日期**：2026-07-26 ｜ 关联：`PRD-密码管家-已实现功能.md`、`下一步功能路线图评估.md`

---

## 0. 修订说明（相对 v2）

1. **平台收窄**：移除微信小程序与发布级 H5；范围 = Android App + iOS App。
2. **字段级**：每个功能补充「数据字段 / 存储键 / 文件结构 / UI 字段 / 函数契约」。
3. **术语统一**：新增 §1 术语表，全文档强制一词一义、一义一词；§11 列出禁用同义词自检。

---

## 1. 术语表（Glossary — 全文档强制一致）

> 规则：每个概念**只允许一个中文词**；禁止用其他词指代同一概念，也禁止一个词指代多个概念。

| 概念 | 唯一术语 | 英文/缩写 | 禁止同义表述 |
|---|---|---|---|
| 加密容器（含全部用户数据） | **保险库** | Vault | 库、仓库、数据、存储、空间 |
| 用户最高密码 | **主密码** | Master Password | 密码（泛指）、解锁密码、key |
| 保险库加密密钥（384-bit） | **VEK** | VEK | 加密密钥（泛指）、vault key |
| 由主密码派生的密钥加密密钥 | **KEK** | KEK | 派生密钥（泛指） |
| 32 字节恢复材料 | **恢复种子** | Recovery Seed (R) | 种子、恢复材料、seed |
| 24 词助记词 | **恢复短语** | Recovery Phrase | 助记词、mnemonic、恢复词 |
| 由恢复种子派生的密钥 | **恢复密钥** | RK | 恢复派生密钥 |
| 单条存储记录 | **条目** | Entry | 记录、项、数据项、卡片 |
| 账号类条目 | **账号条目** | Account Entry | 密码条目、登录项 |
| 备忘录类条目 | **备忘录条目** | Memo Entry | 笔记、note |
| TOTP 类条目 | **验证器条目** | TOTP Entry | 2FA 条目、动态码条目 |
| 通行密钥类条目 | **通行密钥条目** | Passkey Entry | passkey 记录 |
| TOTP 功能/页 | **验证器** | Authenticator | 2FA、动态码 |
| WebAuthn 凭据 | **通行密钥** | Passkey | passkey（不译）、WebAuthn 凭据 |
| 通行密钥依赖方 | **依赖方** | RP | 网站、域名方 |
| 指纹/面容识别 | **生物识别** | Biometric | 指纹、面容、生物 |
| 系统安全存储中的凭据句柄 | **生物识别凭据引用** | Biometric Credential Ref | 生物识别凭据、明文主密码 |
| 进入保险库 | **解锁** | Unlock | 打开、登入 |
| 退出内存密钥 | **锁定** | Lock | 关闭、登出 |
| 后台超时锁定 | **自动锁定** | Auto-Lock | 自动锁屏 |
| 系统级填账号密码 | **自动填充** | Autofill | 填充、自动填 |
| 一次性加密分享文件 | **安全共享包** | Secure Share Package | 分享包、共享文件 |
| 授权他人应急取库 | **紧急访问** | Emergency Access | 遗产、紧急联系人功能 |
| 被授权人 | **紧急联系人** | Grantee | 受托人、联系人 |
| 本地比对泄露库 | **离线泄露比对** | Local Breach Check | 泄露监测、暗网监控 |
| 未加密数据 | **明文** | Plaintext | 原文、清文 |
| 加密后数据 | **密文** | Ciphertext | 密文数据 |
| 单个配置项 | **设置项** | Setting | 配置、选项 |
| 操作审计记录 | **审计日志** | Audit Log | 日志、记录 |
| 软删除暂存区 | **回收站** | Trash | 垃圾箱、删除区 |
| 条目的分组 | **分类** | Category | 分组、类别 |
| 条目的标记 | **标签** | Tag | 标记 |
| 本机唯一标识 | **设备标识** | Device ID | 设备 ID、deviceId（仅此写法） |

---

## 2. 范围与排除项

### 2.1 本期范围
- **发布渠道**：Android 原生 App、iOS 原生 App。
- **开发/测试环境**：H5（uni-app H5 构建）仅用于本地开发调试与 Vitest 运行，**不作为发布渠道**。
- **功能分层**：T0 发布闸门 → T1 零成本释放 → T2 安全止血 → T3 高价值增量 → T4 清理。

### 2.2 明确排除（违反离线 / 平台约束）
| 排除项 | 原因 |
|---|---|
| 微信小程序 | 用户明确不做 |
| 云同步（自建后端） | 需后端，违背离线定位 |
| 实时暗网/泄露监测（联网查库） | 强制联网，违背「完全不联网」 |
| 浏览器扩展自动填充 | 独立工程，本期不纳入 |

---

## 3. 设计原则（延续 v1 + 新增）

1. 明文不落盘；内存明文即用即弃。
2. 加密失败即阻断（fail-secure）。
3. **离线合规**：任何功能不得发起未明示的网络请求；联网能力（如离线泄露比对的数据集）必须为用户主动、一次性、可审计的本地导入。
4. **已有代码优先暴露**：v1 中「代码已实现、UI 隐藏/受限」的功能，优先解除限制而非重写。
5. **最小权限**：生物识别凭据进系统安全存储，禁止明文主密码落本地。
6. **术语一致**：严格遵循 §1 术语表。

---

## 4. 平台与发布前提（T0 闸门）

### FR-00 真机构建与联调验证（发布闸门，非功能需求）
- **目标**：Android / iOS 真机发布前，完成原生构建 + 核心流程联调。
- **详细要求**：
  - 仅验证 Android、iOS 两个目标（不含小程序）。
  - 原生能力清单（需在真机验证）：系统文件选择器（Android SAF / iOS Document Picker）、生物识别（Android KeyStore / iOS Keychain）、自动填充（Android Autofill Framework / iOS Credential Provider）。
- **验收标准（AC）**：
  - AC1：`build:app` 产出 Android APK / iOS IPA，真机安装启动无白屏崩溃。
  - AC2：上述原生能力在 Android、iOS 真机逐一验证通过。
  - AC3：Vitest 全量单测通过（运行于 Node 环境）。

---

## 5. 全局设置项与存储键（集中定义，全文档引用）

> 所有本地存储键统一 `pm_` 前缀；下表为唯一权威定义，禁止另起键名。

| 设置项 | 存储键 | 类型 | 取值 | 默认 |
|---|---|---|---|---|
| 主密码验证数据 | `pm_auth` | object | 见 §6 | — |
| 生物识别开关 | `pm_biometric_enabled` | bool | true / false | false |
| 生物识别凭据引用 | `pm_biometric_credential_ref` | string \| null | KeyStore alias / Keychain service-id | null |
| 主题 | `pm_theme` | string | `light` / `dark` / `system` | `system` |
| 自动锁定秒数 | `pm_auto_lock_seconds` | int | `0`=永不，否则秒数 | `3` |
| 剪贴板清除秒数 | `pm_clipboard_clear_seconds` | int | `30`/`60`/`180`/`360` | `30` |
| 失败擦除策略 | `pm_wipe_on_fail` | bool | true / false | false |
| 验证器解锁开关 | `pm_totp_unlock_enabled` | bool | true / false | false |
| 验证器解锁条目 ID | `pm_totp_unlock_entry_id` | string \| null | 条目 id | null |
| 密码生成器配置 | `pm_generator_settings` | object | `{length,upper,lower,digits,symbols,excludeSimilar}` | 见 §6 |
| 审计日志 | `pm_audit_log` | array | 最多 100 条 | `[]` |
| 设备标识 | `pm_device_id` | string | 随机 base64 | — |
| 离线泄露数据集路径 | `pm_breach_dataset_path` | string \| null | 本地文件路径 | null |

> 注：v1 中的 `pm_biometric_encrypted`（明文主密码）**废止**，由 `pm_biometric_credential_ref`（仅引用）取代，见 FR-22。

---

## 6. 数据模型（字段级，扩展 v1）

### 6.1 `pm_auth` 结构
```json
{
  "verifier": "base64(HMAC-SM3(KEK,'verify'))",
  "salt": "base64",
  "kdf": "PBKDF2-SHA256",
  "kdfIterations": 120000,
  "wrappedVek": "base64(AES-256-GCM(KEK, VEK))",
  "sm2PublicKey": "base64",
  "wrappedSm2PrivateKey": "base64(VEK派生密钥封装)",
  "wrappedRecoverySeed": "base64(VEK封装(R))",
  "wrappedVekByRk": "base64(RK封装(VEK))"
}
```

### 6.2 条目（Entry）通用字段
| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | string | base64 随机，内部用，用户不可见 |
| `type` | enum | `account` / `memo` / `totp` / `passkey` |
| `categoryId` | string | 关联分类；缺省归入系统分类「未分类」 |
| `tagIds` | string[] | 关联标签 |
| `favorite` | bool | 收藏 |
| `encryptedPayload` | object | 密文负载（见下，按 type 区分） |
| `createdAt` / `updatedAt` | int | 时间戳(ms) |
| `version` | int | 冲突合并版本号 |
| `syncState` | enum | `pending` / `synced`（本期无云端，导入后为 `synced`） |
| `deletedAt` | int \| null | 软删除时间戳；null=未删 |

### 6.3 各 type 的 `encryptedPayload` 明文结构
- **账号条目**：`{ title, account, password, url, note, customFields: [{key,value}] }`
- **备忘录条目**：`{ title, body, note, customFields: [{key,value}] }`
- **验证器条目**：`{ title, secret(base32), issuer, label, algorithm:'SHA1'|'SHA256'|'SHA512', digits:6|7|8, period:15|30|60|90|120 }`
- **通行密钥条目（新增）**：`{ title, rpId, rpName, credentialId(base64), userId(base64), privateKey(base64 DER), algorithm:'ES256'|'RS256'|'EdDSA', note, customFields: [{key,value}] }`

### 6.4 密码生成器配置默认
`{ length:16, upper:true, lower:true, digits:true, symbols:true, excludeSimilar:false }`

---

## 7. T1 — 零成本释放已有能力

### FR-19 备份与恢复 UI 开放（Must / P0 / 工作量：M）
- **背景/现状**：`backup.vue` 全部区块 `v-if="false"`；`fileIO.js` 的 SAF / Document Picker 导出导入、加密导出、明文导入导出、离线恢复短语底层已完整。
- **目标**：开放备份入口，让用户能真正导出/恢复保险库。
- **详细需求（字段级）**：
  1. `profile` 页恢复「备份与恢复」入口。
  2. `backup.vue` 解除 `v-if=false`，提供三个动作：
     - **加密导出**：调用 `exportVault()` → 生成 `.enc` 文件，经系统文件选择器落盘（Android SAF / iOS Document Picker）。
     - **加密导入**：`importVault(file)` → 解密后 `mergeEntries` 冲突合并（保留本地独有；胜出者 `syncState='synced'`）。
     - **离线恢复短语**：`getRecoveryPhrase()` 展示 24 词 + 校验和提示；`recoverWithMnemonic(words)` 重建 VEK 与 SM2 并允许重设主密码。
     - **明文导入导出**（进阶，独立二级入口 + 风险提示）：`exportPlainEntries()` / `importPlainEntries()`，按 `type+title+account` 去重。
  3. `.enc` 文件结构：
     ```json
     {
       "format": "pm-backup",
       "version": 1,
       "createdAt": "ISO8601",
       "deviceId": "string",
       "body": "base64( SM4-CTR(AES-256-GCM(VEK, json({entries,categories,tags}))) + HMAC-SM3标签 )"
     }
     ```
- **业务逻辑**：加密导出全程 VEK 加密，无明文落盘；导入冲突按 v1 `versionResolver` 三元组（version 高 → updatedAt 新 → deviceId 字典序）判定。
- **验收标准**：
  - AC1：Android/iOS 经系统文件选择器导出 `.enc`，回导恢复全部条目+分类+标签。
  - AC2：离线恢复短语 24 词 + 校验和校验；可重建并改主密码。
  - AC3：明文导入导出有风险提示，且去重正确。
  - AC4：全程无任何网络请求。
- **离线合规**：✅ 纯本地文件 IO。
- **依赖**：FR-00（SAF / Document Picker 真机验证）。

### FR-20 自动锁定时长修复（Must / P0 / 工作量：S）
- **背景/现状**：`security` 页写 `pm_auto_lock_seconds`，但 `App.vue` 后台锁硬编码 3 秒（设置无效）。
- **目标**：消除「设置不生效」。
- **详细需求**：
  1. 采用**方案①**：`App.vue` 后台锁定读取 `pm_auto_lock_seconds`；`0` 表示永不自动锁定。
  2. H5 `visibilitychange` 与 App `onHide` 统一使用 `pm_auto_lock_seconds`。
  3. UI 选项：`3 秒 / 30 秒 / 5 分钟 / 永不`，分别对应值 `3 / 30 / 300 / 0`。
- **业务逻辑**：进入后台启动 `pm_auto_lock_seconds` 计时；`onShow` 取消；超时清空内存 VEK/KEK 并强制定位锁屏页。
- **验收标准**：
  - AC1：设置任一选项后，实际后台超时行为与设置一致。
  - AC2：手动「立即锁定」不受影响。
  - AC3：无残留死代码（原硬编码 3 秒移除）。
- **离线合规**：✅。
- **依赖**：无。

### FR-21 验证器二次验证解锁（Must / P0 / 工作量：M）
- **背景/现状**：`settings/2fa` 页存在但 `profile` 入口 `v-if="false"`；`pm_totp_unlock_enabled` 是否被解锁流程消费未验证。
- **目标**：开放「主密码 + 验证器」两步解锁。
- **详细需求（字段级）**：
  1. `profile` 恢复入口；开启时要求先有至少一个**验证器条目**，否则提示先去验证器页创建。
  2. 开启后写入 `pm_totp_unlock_enabled=true` 与 `pm_totp_unlock_entry_id=<选定条目 id>`。
  3. `lock` 页解锁链：主密码校验（`verifyMasterPasswordAndDerive`）通过 → 若 `pm_totp_unlock_enabled` 为真 → 展示验证器输入步 → 调 `verifyTotp(entry, code, window=1)` → 通过才解锁。
- **业务逻辑**：
  - 验证器解锁条目可随时在设置中更换（改 `pm_totp_unlock_entry_id`）。
  - 关闭时清 `pm_totp_unlock_entry_id` 并置 `pm_totp_unlock_enabled=false`。
  - 与失败退避（连续 5 次错锁定）兼容：两步任一失败均计为一次失败尝试。
- **验收标准**：
  - AC1：开启后仅主密码无法解锁，须再输正确验证器码。
  - AC2：关闭后仅主密码可解锁。
  - AC3：`pm_totp_unlock_enabled` / `pm_totp_unlock_entry_id` 在解锁流程被实际消费（补全 v1 未验证接线）。
  - AC4：无验证器条目时不允许开启，提示先创建。
- **离线合规**：✅ 纯本地 TOTP。
- **依赖**：FR-00；需先确认 v1 `pm_totp_unlock_enabled` 字段接线状态。

---

## 8. T2 — 安全止血

### FR-22 生物识别凭据安全存储（Must / P1 / 工作量：M）
- **背景/现状**：生物识别开启后主密码以明文存 `pm_biometric_encrypted`（本地 storage），削弱「主密码不落盘」承诺。
- **目标**：凭据进系统安全存储，移除明文主密码。
- **详细需求（字段级）**：
  1. 存储键变更：`pm_biometric_encrypted`（明文）**废止** → `pm_biometric_credential_ref`（仅句柄，见 §5）。
  2. Android：主密码（或等价解锁密钥）经 `KeyStore` 封装；`pm_biometric_credential_ref` = KeyStore alias。
  3. iOS：经 `Keychain`（`kSecAccessControlBiometryCurrentSet`）；`pm_biometric_credential_ref` = Keychain service-id。
  4. 生物识别认证通过 → 系统返回明文主密码（仅驻内存）→ 派生 KEK 解锁；明文不落盘。
  5. 无系统安全存储的环境（H5）：不提供生物识别解锁入口，且不残留明文。
  6. 改主密码（v1 FR-16）时同步更新 `pm_biometric_credential_ref` 封装。
- **业务逻辑**：开启流程 = 主密码二次确认 → 系统安全存储封装 → 写 `pm_biometric_enabled=true` + `pm_biometric_credential_ref`。关闭 = 删句柄 + 清开关。
- **验收标准**：
  - AC1：开启后 `pm_biometric_encrypted` 不存在，本地无明文主密码。
  - AC2：Android/iOS 真机生物识别可解锁；清除生物录入/锁屏密码后凭据失效并提示重设主密码。
  - AC3：H5 不出现生物识别解锁入口，无明文残留。
  - AC4：改主密码后旧句柄失效、新句柄可用。
- **离线合规**：✅。
- **依赖**：FR-00（KeyStore / Keychain 真机验证）。

---

## 9. T3 — 高价值本地增量

### FR-23 App 端系统自动填充（Should / P2 / 工作量：L）
- **背景**：自动填充是最高频入口；当前无。
- **目标**：Android / iOS 提供系统级自动填充。
- **详细需求（字段级）**：
  1. Android：实现 Autofill Framework 服务；数据集来自本地解密后的**账号条目**，按 `url` 域名匹配。
     - 匹配字段：对账号条目取 `url` → 提取 eTLD+1 域名；填充目标 = `(account, password)`。
  2. iOS：实现 Credential Provider（`ASCredentialProviderViewController`）+ Associated Domains；通行密钥条目经 `ASCredentialIdentityStore` 注册供 passkey 自动填充（与 FR-24 联动）。
  3. 填充仅发生在用户显式选择后；无后台行为。
- **业务逻辑**：自动填充读取的是内存中已解密条目（需先解锁）；锁定态不暴露数据。
- **验收标准**：
  - AC1：Android 其他 App 输入框聚焦时，系统建议出现本项目匹配账号，选择后填入。
  - AC2：iOS Safari/App 可调用本项目作为密码/通行密钥提供者。
  - AC3：无网络请求；仅本地匹配。
- **离线合规**：✅。
- **依赖**：FR-00；与 FR-19 解密数据互通；FR-24（passkey 填充）。

### FR-24 通行密钥条目保管（Should / P2 / 工作量：M）
- **背景**：2026 Passkey 成标配方向；本项目「本地保管通行密钥私钥」，跨设备/登录由系统/浏览器集成。
- **目标**：保险库安全存储通行密钥条目。
- **详细需求（字段级）**：
  1. 新增 type=`passkey`（字段见 §6.3）；`privateKey` 经现有两级 AEAD 加密存 `encryptedPayload`。
  2. 支持从系统通行密钥注册流程导入私钥（经 FR-19 加密导出通道亦可备份）。
  3. 通行密钥条目参与搜索、分类、`syncState` 标记；不与账号条目的重复检测混淆。
- **业务逻辑**：本项目只保管私钥；注册/断言由外部系统集成，本项目不发起网络。
- **验收标准**：
  - AC1：可新增/查看/导出通行密钥条目，私钥落盘为密文。
  - AC2：通行密钥条目参与搜索与分类。
  - AC3：无强制联网。
- **离线合规**：✅。
- **依赖**：FR-19（导出通道）；FR-23（填充联动）。

### FR-25 安全共享包（Should / P2 / 工作量：M）
- **背景**：借鉴 Bitwarden Send 的端到端加密 + 限制思路；离线生成一次性加密包经本机渠道分发。
- **目标**：用户安全地把单条/几条条目临时分享给信任方。
- **详细需求（字段级）**：
  - **安全共享包结构**：
    ```json
    {
      "format": "pm-share",
      "version": 1,
      "createdAt": "ISO8601",
      "maxOpens": "int|null",
      "expiresAt": "ISO8601|null",
      "accessPasswordProtected": "bool",
      "salt": "base64|null",
      "hint": "string|null",
      "payload": "base64( envelope(shareKey, json(entries)) )"
    }
    ```
  - **shareKey 派生**：
    - 设访问密码：`shareKey = PBKDF2(accessPassword, salt, 120000)`；包含 `salt`，**不含密码本身**。
    - 不设访问密码：`shareKey = random32Bytes`，须随包携带（离线分发无密钥交换通道）；建议始终设访问密码。
  - **envelope**：`AES-256-GCM(shareKey, json(entries))` + SM4 级联（复用 `crypto.js`）。
  - **分发**：导出为文件（经系统文件选择器）或单条小条目生成二维码。
  - **接收方**：导入包 → 若 `accessPasswordProtected` 则输入密码派生 `shareKey` → 解密 `payload` → 成为其本地条目（不回传、不联网）。
- **业务逻辑**：`maxOpens` / `expiresAt` 由接收方本地校验（离线无法跨设备强制；`maxOpens` 为接收端尽力而为）。打开次数用尽/过期则拒绝解密。
- **验收标准**：
  - AC1：设/不设访问密码两种模式均可被接收方解密还原。
  - AC2：`maxOpens` 用尽或 `expiresAt` 逾期的包拒绝解密。
  - AC3：全程无网络；包不含明文条目。
- **离线合规**：✅ 纯本地加密 + 本机分发。
- **依赖**：FR-19（文件 IO 通道）；`crypto.js`。

### FR-26 紧急访问（Could / P3 / 工作量：M）
- **背景**：分水岭功能；离线可基于恢复种子委托 + 等待期实现。
- **目标**：用户授权紧急联系人，在例外场景经等待期取库。
- **详细需求（字段级）**：
  - **紧急联系人记录**（存于保险库，VEK 加密）：
    ```json
    {
      "granteeId": "string",
      "name": "string",
      "waitHours": "int",
      "status": "pending|active|revoked",
      "createdAt": "ISO8601",
      "unlockAt": "ISO8601",
      "delegatedMaterial": "base64( SM2_envelope( R(恢复种子), granteePublicKey ) )"
    }
    ```
  - **授权流程**：紧急联系人本方生成 SM2 密钥对，导出公钥文件给授权人；授权人导入公钥 → 选 `waitHours` + `name` → 用紧急联系人公钥经 SM2 信封封装**恢复种子 R** → 存记录，`status=pending`，`unlockAt=now+waitHours`。
  - **撤销**：授权人在 `unlockAt` 前可撤销（`status=revoked`，`delegatedMaterial` 失效）。
  - **行使**：紧急联系人于 `unlockAt` 后，用自身私钥解封 `delegatedMaterial` 得 R → `recoverWithMnemonic` 式路径重建保险库并设新主密码。
- **业务逻辑**：等待期由本地时钟强制；封存材料在 `unlockAt` 前虽已被紧急联系人持有，但需其私钥解封（信任模型 + 撤销窗口）。
- **验收标准**：
  - AC1：授权后紧急联系人于 `unlockAt` 后可重建保险库。
  - AC2：撤销后材料失效，无法重建。
  - AC3：无任何实时联网/服务器。
- **离线合规**：✅。
- **依赖**：FR-19（密钥文件导入导出）；v1 恢复种子/SM2 信封底层。

---

## 10. T4 — 清理与一致性

### FR-27 离线泄露比对（Could / P3 / 工作量：M）
- **背景**：实时监测需联网已排除；「离线比对」可行——复用 v1 本地健康体检，叠加用户主动导入的泄露数据集。
- **目标**：不联网提示哪些条目密码出现在已知泄露集。
- **详细需求（字段级）**：
  1. 数据集导入：用户主动导入 HIBP 格式文件（每行 `SHA1(password):count`，大写，升序），存本地路径记 `pm_breach_dataset_path`。
  2. 比对：对每条**账号条目**本地计算 `SHA-1(entryPassword)` → 在数据集查命中 → 标记「已泄露」。
  3. **与重复检测区分**：重复检测用 `passwordFingerprint`（HMAC-SM3 密钥化，无外部数据）；离线泄露比对用 `SHA-1` vs 导入集。两者均本地、无网络。
  4. 数据集可删除（清 `pm_breach_dataset_path`），删除后该项维度回归「仅弱/重复检测」。
- **验收标准**：
  - AC1：导入数据集后体检可标记命中条目。
  - AC2：比对零网络请求。
  - AC3：数据集可删除且维度回归。
- **离线合规**：⚠️ 数据集为用户主动本地导入，非联网查库——符合离线定位。
- **依赖**：v1 `healthCheck` / `passwordFingerprint`。

### FR-28 主题统一与浅/深色切换（Could / P3 / 工作量：M）
- **背景**：`App.vue` 设 `--brand` 青色但页面硬编码蓝（`#0052D9`）；`pm_theme` 字段已有但无切换器。
- **目标**：收敛硬编码到令牌，落实浅/深色。
- **详细需求（字段级）**：
  - **设计令牌（CSS 变量，全站唯一来源）**：
    - 浅色 `:root`：`--brand:#0d9488; --brand-strong:#0f766e; --bg:#ffffff; --surface:#f8fafc; --text:#0f172a; --text-muted:#64748b; --border:#e2e8f0; --danger:#dc2626; --warning:#d97706; --success:#16a34a`
    - 深色 `[data-theme="dark"]`：对应暗色值（如 `--bg:#0f172a; --surface:#1e293b; --text:#e2e8f0; --border:#334155` 等）
  - 全量替换硬编码 `#0052D9` 为 `--brand` 系列；`profile`/`security` 页增加主题切换（`light`/`dark`/`system`），写 `pm_theme`。
  - 应用方式：`<body data-theme="...">` 由 `pm_theme` 解析（`system` 读 `prefers-color-scheme`）。
- **验收标准**：
  - AC1：切换后全站（含 tabBar/弹窗/表单）正确应用，无蓝色残留。
  - AC2：`pm_theme` 持久化，重启保持。
  - AC3：深浅色对比度符合 WCAG 2.1 AA。
- **离线合规**：✅。
- **依赖**：无。

### FR-29 孤儿组件清理（Could / P3 / 工作量：S）
- **背景**：`custom-tab-bar`（原生 tabBar 已生效）、`settings/biometric`（被 profile 内联开关取代）为孤儿。
- **目标**：消除歧义与维护噪音。
- **详细需求**：
  1. 删除 `custom-tab-bar/`（`pages.json` 不设 `custom:true`，原生 tabBar 满足）。
  2. 删除 `settings/biometric.vue`（功能由 profile 内联开关 + FR-22 覆盖）。
- **验收标准**：
  - AC1：仓库无未被引用的孤儿页面/组件；构建无冗余。
  - AC2：删除后生物识别入口仍可用（FR-22）。
- **离线合规**：✅。
- **依赖**：FR-22。

---

## 11. 术语一致性自检（禁用同义词）

| 概念 | 禁用表述（出现即违规） |
|---|---|
| 保险库 | 库、仓库、数据、存储、空间 |
| 主密码 | 密码（泛指）、解锁密码 |
| 条目 | 记录、项、卡片、数据项 |
| 验证器条目 | 2FA 条目、动态码条目 |
| 通行密钥 | passkey（不译）、WebAuthn 凭据 |
| 生物识别凭据引用 | 生物识别凭据、明文主密码 |
| 解锁 / 锁定 | 打开/关闭、登入/登出 |
| 自动锁定 | 自动锁屏 |
| 安全共享包 | 分享包、共享文件 |
| 紧急访问 | 遗产、紧急联系人功能 |
| 离线泄露比对 | 泄露监测、暗网监控 |
| 明文 / 密文 | 原文 / 密文数据 |
| 分类 / 标签 | 分组/类别、标记 |

> 全文档引用设置项时**必须**使用 §5 存储键（如 `pm_theme`），禁止自造键名或改用中文描述代替键名。

---

## 12. 实施路线图（建议顺序）

```
T0  FR-00 Android/iOS 真机验证（闸门）
        ↓
T1  FR-19 备份UI → FR-20 自动锁定 → FR-21 验证器解锁
        ↓
T2  FR-22 生物识别凭据引用（可与 T1 并行）
        ↓
T3  FR-23 自动填充 → FR-24 通行密钥 → FR-25 安全共享包 → FR-26 紧急访问
        ↓
T4  FR-27 离线泄露比对 → FR-28 主题 → FR-29 清理
```

**节奏**：T0–T2 多为暴露/加固已有代码，投入小、修复信任快；T3 为真增量；T4 收尾。

---

## 13. 待产品确认决策点

1. **FR-20 路径**：已定采用方案①（读 `pm_auto_lock_seconds`，`0`=永不）。是否还需「自定义秒数」输入？
2. **FR-21 解锁条目来源**：验证器解锁默认复用首个验证器条目，还是强制用户显式指定？
3. **FR-23 发布优先级**：Android / iOS 自动填充是否同期做，还是先 Android？
4. **FR-25 访问密码**：是否强制安全共享包必须设访问密码（避免 shareKey 明文随包）？
5. **FR-27 数据集**：是否随包内置一份基础泄露集，还是纯用户导入？

---

## 14. 参考
- 内部：`PRD-密码管家-已实现功能.md`（v1 基线）、`下一步功能路线图评估.md`
- 行业（仅形态参考，不引入联网）：Bitwarden Send、FIDO Passkey 报告、2FAS local-first 架构

---

*本文档由 AI 深度研究团队（主编顾全之）基于 v1 基线与优先级评估产出，离线优先、App 专属（Android+iOS）、字段级、术语统一。可行性以 FR-00 真机验证为准。*
