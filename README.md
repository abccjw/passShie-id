# 密码管家 (Password Manager)

基于 uni-app + TDesign 的账号 / 密码 / 备忘录本地加密管理 App。纯本地、单设备、离线运行，无后端、无云端，所有数据均在设备端加密存储。

## 功能特性

- **本地加密保险库**：AES-256-GCM + SM4-CTR + HMAC-SM3 双层 AEAD，主密钥经 PBKDF2 派生，密钥永不离开设备。
- **多类型条目**：账号密码、备忘录、TOTP 动态验证码（兼容 Google Authenticator，RFC 6238）。
- **离线恢复短语**：BIP39 风格助记词，可在无云端情况下恢复保险库。
- **生物识别解锁**：支持指纹 / 面容解锁（App 端）。
- **文件保险箱**：加密存储任意文件（App 端）。
- **安全策略**：自动锁定、剪贴板定时清除、暴力破解自擦除策略。
- **加密备份**：支持加密导出（.enc）、助记词、明文（TXT）三种备份方式。
- **密码生成器 / 强度检测 / 健康报告**：弱密码与重复密码检测。

## 技术栈

- 框架：uni-app（Vue 3，CLI 模式）+ Vite
- UI：TDesign for uni-app
- 加密：`@noble/ciphers`、`@noble/hashes`、`sm-crypto`（国密 SM2/SM3/SM4）
- 二维码：`qrcode-generator`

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

## 许可证

本项目以 **Apache License 2.0** 发布。详见 [LICENSE](./LICENSE) 文件。

第三方组件及其许可证声明见 [NOTICE](./NOTICE) 文件。

## 免责声明

本软件按「原样」提供，不提供任何明示或暗示的担保。使用者需自行承担数据丢失、设备损坏等风险，请务必妥善保管主密码与离线恢复短语——**主密码遗忘且恢复短语丢失将导致数据永久无法解密**。
