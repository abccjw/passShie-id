<p align="center">
  <img src="./src/static/logo.png" width="120" alt="密码管家 Logo">
</p>

<h1 align="center">密码管家</h1>

<p align="center">基于 uni-app + TDesign 的账号 / 密码 / 备忘录本地加密管理 App。纯本地、单设备、离线运行，无后端、无云端，所有数据均在设备端加密存储。</p>

## 功能特性

- **本地加密保险库**：AES-256-GCM + SM4-CTR + HMAC-SM3 双层 AEAD，主密钥经 PBKDF2 派生，密钥永不离开设备。
- **多类型条目**：账号密码、备忘录、TOTP 动态验证码（兼容 Google Authenticator，RFC 6238）。
- **生物识别解锁**：支持指纹 / 面容解锁（App 端）。
- **安全策略**：自动锁定、剪贴板定时清除、暴力破解自擦除策略。
- **备份与恢复**：支持加密导出（.enc）、明文 JSON 导入导出两种方式（代码完整；App 端文件导入导出入口因 Android 10+ Scoped Storage 兼容默认关闭，H5 端导出不受影响，详见 `src/pages/backup/backup.vue` 注释）。
- **密码生成器 / 强度检测 / 健康报告**：弱密码与重复密码检测。

## 技术栈

- 框架：uni-app（Vue 3，CLI 模式）+ Vite
- UI：TDesign for uni-app
- 加密：`@noble/ciphers`、`@noble/hashes`、`sm-crypto`（国密 SM2/SM3/SM4）
- 二维码：`qrcode-generator`

## 应用截图

<p align="center">
  <img src="./images/0.jpg" width="170" alt="截图1">
  <img src="./images/1.jpg" width="170" alt="截图2">
  <img src="./images/2.jpg" width="170" alt="截图3">
</p>
<p align="center">
  <img src="./images/3.jpg" width="170" alt="截图4">
  <img src="./images/4.jpg" width="170" alt="截图5">
  <img src="./images/5.jpg" width="170" alt="截图6">
</p>

## 构建与运行

```bash
npm install

# H5
npm run dev:h5       # 开发
npm run build:h5     # 构建

# App（Android/iOS，需 HBuilderX 或 CLI）
npm run dev:app
npm run build:app

# 单元测试
npm test
```

> 说明：本地通知精确调度依赖原生插件，非 App 环境会降级为应用内轮询提示。

## 项目结构

```
src/
├── core/          # 加密、BIP39 助记词、TOTP、密码生成、强度检测
├── services/      # 保险库存储、条目服务、审计日志
├── pages/         # 各页面（保险库、条目、备份、设置……）
├── components/    # 共享 UI（TOTP 项等）
└── utils/         # 文件 IO、守卫、调试、UI 辅助
```

## 安全说明

- **双层 AEAD**：外层 SM4-CTR 由 HMAC-SM3 认证，内层 AES-256-GCM 再叠加一层认证。单一算法被攻破也不会泄露明文。
- **密钥派生**：VEK 由主密码经 PBKDF2-SHA256 派生的 KEK 封装（代码已标注生产环境建议升级为 Argon2id，见 `src/core/crypto.js` §6/§7）。
- **自擦除**：连续解锁失败触发本地保险库擦除。

## 许可证

本项目以 **Apache License 2.0** 发布。详见 [LICENSE](./LICENSE) 文件。

第三方组件及其许可证声明见 [NOTICE](./NOTICE) 文件。

## 免责声明

本软件按「原样」提供，不提供任何明示或暗示的担保。使用者需自行承担数据丢失、设备损坏等风险，请务必妥善保管主密码——**主密码遗忘将导致数据永久无法解密**。
