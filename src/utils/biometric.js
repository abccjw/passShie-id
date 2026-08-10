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
 * biometric.js — 生物识别启用/禁用辅助
 *
 * 历史说明（旧实现，已被 secureStore 替代）：
 *  - 原实现把主密码以 `pm_biometric_encrypted` 存在本地 storage（依赖设备文件系统隔离），
 *    越狱/root 后可被直接读取，被列入 PRD §9 P1。
 *  - 现统一通过 secureStore（src/utils/secureStore.js）落地：
 *    AES-256-GCM + 3 片段 XOR 拆分 + vault deviceId 绑定（encryptedBackend）。
 *  - 残余风险（详见 PRD §9 P1 与 secureStore.js 头部说明）：JS 端方案扛不住 root，
 *    真正根治需未来接 Android Keystore / iOS Keychain 原生插件（接口已留好）。
 */

import { vault } from '@/services/appVault.js'
import { secureStore } from '@/utils/secureStore.js'
import { toast, toastSuccess, toastError } from '@/utils/ui.js'

export async function enableBiometric(password) {
  if (!password) {
    toast('请输入主密码')
    return { ok: false }
  }
  try {
    await vault.unlock(password)
    // 验证通过，把密码交给 secureStore（AES-GCM 加密后落地）。
    await secureStore.setItem('masterPwd', password)
    await vault.updateSettings({ biometricEnabled: true })
    toastSuccess('已开启生物识别')
    return { ok: true }
  } catch (e) {
    console.error('[biometric] enableBiometric => 验证失败:', e.message)
    toast('密码错误')
    return { ok: false }
  }
}

export async function disableBiometric() {
  await secureStore.removeItem('masterPwd')
  await vault.updateSettings({ biometricEnabled: false })
  return { ok: true }
}
