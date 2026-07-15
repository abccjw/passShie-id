# 密码管家 · 打包前必填项清单

> 适用：HBuilderX 云打包 / App 离线 SDK 打包
> 当前代码已能编译出 App 平台资源（`npm run build` → `dist/`）。本清单聚焦**让资源包变成可安装 APK/IPA 前必须处理的项目**。

---

## 一、必填项（缺了会阻断或严重影响发布）

| # | 项目 | 位置 | 当前状态 | 说明 |
|---|------|------|----------|------|
| 1 | **AppID** | `manifest.json → appid` | ⚠️ 空（留待 HBuilderX 绑定） | 云打包必须有 DCloud AppID。HBuilderX 首次「发行 → 云打包」会提示自动创建**测试 AppID**（`__UNI_xxxx`）；正式发布请在 [DCloud 开发者中心](https://dev.dcloud.net.cn/) 创建并绑定自有 AppID。 |
| 2 | **Android 包名** | `app-plus.distribute.android.packagename` | ✅ `com.passwordmanager.app` | 已填占位值。**发布前必须改成你的反向域名**（如 `com.yourcompany.pm`），且一旦发布不可更改。 |
| 3 | **iOS Bundle ID** | `app-plus.distribute.ios.bundleIdentifier` | ✅ `com.passwordmanager.app` | 同上，需改为自有域名，且与 Apple Developer 证书匹配。 |
| 4 | **Android 图标** | `app-plus.distribute.icons.android.*` | ✅ 已生成 5 套密度 | `unpackage/res/icons/android/{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}.png` |
| 5 | **iOS 图标** | `app-plus.distribute.icons.ios.*` | ✅ 已生成完整集 | `unpackage/res/icons/ios/Icon-*.png` + `AppStore-1024.png` |
| 6 | **应用名称** | `manifest.json → name` | ✅ `密码管家` | 已填。 |
| 7 | **版本号** | `versionName` / `versionCode` | ✅ `1.0.0` / `100` | 已填。每次发版 `versionCode` 须递增。 |

---

## 二、权限（已按隐私最小化原则配置）

代码实测**无任何真实网络请求**（仅「云端同步」开关，默认关闭），也**未调用相机**，
故未声明 CAMERA / 定位 / 通讯录等敏感权限，保持零知识密码器的隐私姿态。

当前 `app-plus.distribute.android.permissions`：

```xml
<uses-permission android:name="android.permission.INTERNET"/>
<uses-permission android:name="android.permission.ACCESS_NETWORK_STATE"/>
```

- `INTERNET` / `ACCESS_NETWORK_STATE`：普通权限，安装不弹窗，为后续可选云同步预留。
- ⚠️ 若将来加入 **TOTP 扫码导入**（相机），必须在此追加 `CAMERA` 权限并重新打包。

---

## 三、建议项（不影响打包，影响体验/合规）

| 项目 | 状态 | 建议 |
|------|------|------|
| 启动图 | ✅ 已生成 `unpackage/res/splash/{android,ios}/default.png` | 当前为单张竖图，HBuilderX 会缩放适配。正式发布建议补**各密度/横竖屏**启动图以避免拉伸。 |
| 隐私政策链接 | ⚠️ 未配置 | 上架应用商店（尤其国内的华为/小米/OPPO/vivo、及 iOS）**强制要求**隐私政策 URL，否则审核驳回。 |
| 应用签名 | ⚠️ 云打包时配置 | 云打包勾选「使用自有证书」或「DCloud 代申请」；离线打包需自备 keystore / p12。 |
| 权限说明文案 | ⚠️ 未配置 | iOS 在 `app-plus.distribute.ios` 可加 `privacyDescription`；当前无敏感权限，影响较小。 |

---

## 四、云打包操作步骤（推荐，最快出包）

1. 用 **HBuilderX** 打开本项目根目录（`password-manager/`）。
2. 顶部菜单 **发行 → 原生 App - 云打包**。
3. 若提示 AppID 为空 → 选择「创建/使用测试 AppID」（自动生成 `__UNI_xxxx`）。
4. 打包平台：勾选 **Android**（iOS 需先配好 Apple 开发者证书与 Bundle ID）。
5. 证书：选「DCloud 云端证书」或「自有证书」。
6. 勾选「打包后自动安装到手机」（需已连接设备）。
7. 点击「打包」，等待 DCloud 云端编译（几分钟），返回下载链接即得到 `.apk`。
8. 安装到手机验证：解锁 → 设置主密码 → 备份助记词 → 新增条目。

> 说明：命令行 `npm run build` 仅产出 `dist/` 资源包（已验证通过），**不会**产出可直接安装的 APK/IPA；安装包必须由 HBuilderX 云打包或离线 SDK 生成。

---

## 五、图标/启动图重生成

所有图标与启动图由 `scripts/gen_assets.py` 纯标准库生成（品牌渐变 + 居中锁形）：

```bash
python scripts/gen_assets.py
```

如需更换品牌色，修改脚本顶部 `TOP` / `BOT` 即可重新生成全套资源。
