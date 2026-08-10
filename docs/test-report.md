# 密码管家 — 单元测试报告

> 框架：Vitest 1.6.1（Node 22.22.2 / WebCrypto 可用）
> 执行时间：2026-07-08（修订：含 P0/P1 修复回归）
> 测试文件：8 个 · 测试用例：**86 / 86 通过**（原 54 + F-01/F-02/F-05 回归 6 + F-03 回归 13 + F-04/F-06/F-07 回归 8 + F-15 回归 2 + F-14 回归 2 + F-10 回归 1）
> 配套交付：`docs/code-review.md`

---

## 1. 测试环境

| 项 | 值 |
|----|----|
| 运行时 | Node 22.22.2（managed） |
| 测试框架 | Vitest ^1.6.0 |
| 国密库 | sm-crypto ^0.3.13（CommonJS，已按 `import smCrypto from 'sm-crypto'` 修正） |
| 存储后端 | `MemoryVaultStore`（注入式，规避 uni 全局依赖，保证纯逻辑可测） |
| 配置要点 | `package.json` 设 `"type":"module"`，核心 `.js` 以 ESM 导入供 Node 加载 |

---

## 2. 执行结果（汇总）

```
 RUN  v1.6.1
 ✓ tests/versionResolver.test.js  (4 tests)
 ✓ tests/strength.test.js         (9 tests)
 ✓ tests/duplicateDetector.test.js (3 tests)
 ✓ tests/totp.test.js             (5 tests)
 ✓ tests/generator.test.js        (7 tests)
 ✓ tests/crypto.test.js           (17 tests)
 ✓ tests/mnemonic.test.js         (8 tests)
 ✓ tests/entryService.test.js     (33 tests)

 Test Files  8 passed (8)
      Tests  86 passed (86)
   Duration  9.38s
```

**通过率：100%（86/86）**，无失败、无跳过、无误报。

---

## 3. 模块覆盖明细

| 模块 | 测试文件 | 用例数 | 覆盖要点 |
|------|----------|--------|----------|
| 核心加密 `crypto.js` | crypto.test.js | 17 | 两级 AEAD 加解密往返、HMAC-SM3 篡改检测、VEK 生成/拆分、KEK 派生、verifier 比对、VEK 封装/解封、SM2 信封加解密、指纹确定性、**F-04 纯 JS 后端回退（无 WebCrypto 时 AES-GCM/两级 AEAD/SM2/SHA-256 经 @noble 往返）、F-07 Argon2id 派生确定性与 selectKdfParams 安全边界、F-14 安全随机数 fail-secure（Provider 注入 + 缺失 crypto 显式抛错）、F-10 单次 KDF 派生并校验主密码往返** |
| 密码生成 `passwordGenerator.js` | generator.test.js | 7 | 每类至少一字符、Fisher-Yates 洗牌、排除易混淆字符、长度下限约束、空集抛错、长度不足抛错、可重现性（同种子分布） |
| 强度评估 `strengthChecker.js` | strength.test.js | 9 | 空密码、弱密码库命中、连续/重复序列、字符类计数、长度档位、主密码策略校验（≥12 + 四类 + 非弱）、建议输出 |
| 冲突解决 `versionResolver.js` | versionResolver.test.js | 4 | 版本号高者胜、时间戳新者胜、设备ID字典序胜、批量合并 last-write-win |
| 重复检测 `duplicateDetector.js` | duplicateDetector.test.js | 3 | 同密码成组、异密码不组、空列表 |
| TOTP `totp.js` | totp.test.js | 5 | base32 编解码往返、密钥生成、TOTP 生成、校验（含 ±1 窗口）、错误码拒绝 |
| 业务服务 `entryService.js` | entryService.test.js | 33 | setup/unlock/lock 会话、条目增改查删、软删除/恢复/彻底清除、分类/标签按名解析与增删改、账号脱敏、搜索、健康体检、加密导出/导入、设置读写、**F-01 SM2 私钥 VEK 封装持久化与信封往返、F-02 解锁暴力破解锁定、F-05 分类/标签变更同步标记、F-03 离线恢复助记词（24 词、锁定拒绝、重建 VEK/SM2 信封往返、旧密码失效新密码可用、错误助记词拒绝）、F-06 导入冲突合并（远端高版本胜出 + 本地独有保留 + 系统分类保留）、F-07 Argon2id 落盘与旧 PBKDF2 保险库向后兼容、F-15 同步初始化判定（isInitializedSync 无需 await 即正确判定）** |
| 助记词编解码 `mnemonic.js` | mnemonic.test.js | 8 | generateMnemonic 24 词、entropy↔mnemonic 往返（含校验和）、单字母篡改致校验和失败、词表外单词拒绝、词数非法拒绝、validateMnemonic 正确短语、normalize 规范化 |

---

## 4. 关键用例说明（代表性）

- **加密篡改检测**（crypto）：构造合法密文后翻转 1 字节 SM4 标签，`decryptEntry` 必须抛「SM4 认证标签校验失败」，验证 MAC-then-decrypt 防护生效。
- **VEK 封装往返**（crypto）：`wrapVek` → `unwrapVek` 还原 48 字节材料，零误差。
- **主密码校验一致性**（crypto）：`deriveVerifier` 与 `verifyMasterPassword` 在相同 salt 下一致；错误密码返回 false 且不泄漏差异。
- **脱敏边界**（entryService）：`maskAccount('me@github.com')` → `m***@github.com`（修复 H-1 后）；手机号 `13800001111` → `138****1111`。
- **回收站可见性**（entryService）：`listEntries({includeDeleted:true})` 返回全部（含已删），修复 H-2 后行为正确。
- **分类按名自动建**（entryService）：`addEntry({categoryName:'社交'})` 自动创建分类并返回正确 id；随后 `addCategory('社交')` 应报「分类名称已存在」（测试中已校正前置条件）。
- **冲突解决三元组**（versionResolver）：`resolveEntryConflict` 严格按 version→updatedAt→deviceId 判定，批量 `mergeEntries` 按 id 合并且统计 `autoResolved`。
- **助记词校验和**（mnemonic）：`generateMnemonic(256)` 得 24 词，`mnemonicToEntropy` 还原一致；篡改首词后 `validateMnemonic` 返回 false 且 `mnemonicToEntropy` 抛「校验和错误」；词表外单词/词数非法均拒绝。
- **离线恢复重建**（entryService / F-03）：`setup` → `getRecoveryPhrase()` 返回 24 词；`recoverWithMnemonic(phrase, newPwd)` 重建 VEK 后原条目 `password` 不变、旧主密码解锁失败、新主密码解锁成功，且以恢复出的 SM2 私钥完成云同步信封 `envelopeEncrypt`/`envelopeDecrypt` 往返。
- **纯 JS 后端回退**（crypto / F-04）：经 `vi.stubGlobal('crypto', undefined)` 强制无 WebCrypto 语境，动态导入模块实例，验证 AES-GCM、两级 AEAD、SM2、SHA-256 在 `@noble/*` 回退路径下往返正常（运行时输出降级告警）。
- **Argon2id 主密码 KDF**（crypto+entryService / F-07）：`deriveKek` 同密码+盐确定性一致、不同密码结果不同；`selectKdfParams` 内存 ≥19MB 且迭代 2~5；`setup` 将所选 `kdf` 落盘 `auth.kdf`，`unlock` 据此派生并拒错；抹除 `kdf` 标记的旧 PBKDF2 保险库仍可解锁（向后兼容）。
- **导入冲突合并**（entryService / F-06）：`importVault` 复用 `mergeEntries`——远端高版本条目胜出、本地独有条目（B）保留、导入胜出者标 `syncState='pending'`；分类按 id 合并且系统「未分类」不丢失。

---

## 5. 历史缺陷与回归验证

| 缺陷 | 触发测试 | 验证结果 |
|------|----------|----------|
| H-1 `maskAccount` 短本地名未脱敏 | `entryService.test.js` 邮箱/手机号脱敏用例 | ✅ 修复后通过 |
| H-2 `listEntries` includeDeleted 过滤反转 | `entryService.test.js` 回收站可见性用例 | ✅ 修复后通过 |
| F-03 离线恢复助记词（base64→BIP39） | `entryService.test.js` F-03 组 + `mnemonic.test.js` | ✅ 修复后通过 |
| F-04 非 H5 端 WebCrypto 缺失 | `crypto.test.js` F-04 组（noble 回退往返） | ✅ 修复后通过（86/86） |
| F-06 导入整体覆盖无合并 | `entryService.test.js` F-06 组（合并 + 保留本地独有） | ✅ 修复后通过 |
| F-07 KDF 为 PBKDF2 占位 | `crypto.test.js` F-07 组 + `entryService.test.js` Argon2id/向后兼容 | ✅ 修复后通过 |

两项历史缺陷 + F-03~F-07 均为**交付前/本轮在单测中发现并即时修复**，未流入运行时。

---

## 6. 覆盖率说明

- 本环境未安装 `@vitest/coverage` 系列，未生成行/分支级覆盖率数字。
- 以**模块-用例**映射评估：全部 `src/core/*` 与 `src/services/entryService.js` 公共方法均被直接用例覆盖；`vaultStore.js`、`appVault.js`、`guard.js`、UI `.vue` 为运行期/组件层，**未纳入本单测**（建议后续以 uni-app 集成测试或组件测试补充）。
- 加密核心（最敏感区域）10 项用例覆盖加解密、封装、指纹、SM2 信封等主路径与篡改异常路径。

---

## 7. 结论

核心加密与业务逻辑 **86/86 单元测试全部通过**（含本轮针对 F-01/F-02/F-05 的 6 项、F-03 的 13 项、F-04/F-06/F-07 的 8 项、F-15 的 2 项、F-14 的 2 项、F-10 的 1 项新增回归用例），关键安全属性（两级 AEAD、常量化标签比对、主密码不落盘、确定性指纹、TOTP RFC 6238、SM2 私钥 VEK 封装可恢复、解锁暴力破解锁定、同步状态标记、**BIP39 助记词离线恢复、Argon2id 自适应 KDF、导入冲突合并、纯 JS 后端回退、安全随机数 fail-secure、单次 KDF 解锁**）均有对应断言验证，且无回归。

**本轮已修复并回归的项**：F-01（SM2 私钥 VEK 封装持久化）、F-02（解锁失败计数 + 指数退避锁定）、F-03（离线恢复短语升级为 BIP39 助记词 + 恢复种子 + `recoverWithMnemonic`）、F-04（非 H5 端 WebCrypto 缺失 → 纯 JS 后端回退 `@noble/*`，不再硬阻塞）、F-05（分类/标签变更同步标记）、F-06（导入冲突合并复用 `mergeEntries`）、F-07（主密码 KDF 升级 Argon2id + 按设备算力自适应 + 旧保险库向后兼容）、F-10（unlock 双次 KDF 合并为 `verifyMasterPasswordAndDerive` 单次派生并校验）、F-13（vaultStore 注释）、**F-14（安全随机数 fail-secure：移除 `Math.random` 静默降级，缺失 crypto 时显式抛错 + 可注入 `setRandomBytesProvider` Provider）**、**F-15（路由闸门改用 `isInitializedSync()` 同步判定，修复首次启动卡死 lock 页）**。

**仍需补充的验证（不在本单测范围）**：
1. 三端（`uni build`：H5 / App / 小程序）构建与真机联调，确认 TDesign 组件与加密桥（含 noble 回退路径、F-14 的随机数 Provider 注入）在非 H5 平台行为符合设计稿与 PRD。
2. F-09（`updateEntry` 清空语义）等低风险打磨项在迭代中清理。
3. 集成/组件测试覆盖 `vaultStore`（Uni 实现）、`guard` 路由闸门与 17 个 UI 页面的交互流。

---

## 8. TDesign UI 审查与 H5 构建验证（2026-07-08）

借助 `tdesign-mcp-server` MCP 对全部 UI 源码做组件 API / 图标名核对与修复后，执行 H5 生产构建作为编译期验证。

| 项 | 值 |
|----|----|
| 命令 | `export UNI_PLATFORM=h5 && npx vite build` |
| 结果 | ✅ 构建成功（约 19s） |
| 告警 | 仅 Sass legacy-js-api 弃用告警（不影响产物） |
| 错误 | 无 |

**验证覆盖**：`main.js` 主题样式引入、全部页面的 `v-model:value` 具名绑定、`t-dialog` 的 `:visible`+`@close` 改造、图标名替换（`lock-on`/`verify`/`info-circle`/`sticky-note`）、vault/discover/search/profile/detail 的 TDesign 化（`t-search`/`t-tabs`/`t-fab`/`t-cell`/`t-grid`/`t-avatar`/`t-empty`）——模板与 SCSS 全部通过编译，无组件解析或 easycom 路径错误。详见 `docs/code-review.md` §9。

**仍待验证**：App（Android/iOS）与小程序端 `uni build` 及真机联调（TDesign 组件运行时表现 + 加密桥/随机数 Provider 注入）。
