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
 * 注意：当前实现把主密码以 `pm_biometric_encrypted` 存在本地 storage（依赖设备文件系统隔离），
 * 生产环境应改用原生 KeyStore/Keychain 封装（PRD §7）。
 */

import { vault } from '@/services/appVault.js'
import { toast, toastSuccess, toastError } from '@/utils/ui.js'

export async function enableBiometric(password) {
  if (!password) {
    console.log('[biometric] enableBiometric => 未提供主密码')
    return { ok: false }
  }
  console.log('[biometric] enableBiometric => 开始验证，密码长度:', password.length)
  try {
    await vault.unlock(password)
    // 验证通过，保存密码用于后续生物识别解锁（当前为明文占位，生产需接原生 KeyStore）
    uni.setStorageSync('pm_biometric_encrypted', password)
    await vault.updateSettings({ biometricEnabled: true })
    console.log('[biometric] enableBiometric => 成功，pm_biometric_encrypted 已写入')
    toastSuccess('已开启生物识别')
    return { ok: true }
  } catch (e) {
    console.error('[biometric] enableBiometric => 验证失败:', e.message)
    toast('密码错误')
    return { ok: false }
  }
}

export async function disableBiometric() {
  console.log('[biometric] disableBiometric => 清除 pm_biometric_encrypted 并关闭标志')
  uni.removeStorageSync('pm_biometric_encrypted')
  await vault.updateSettings({ biometricEnabled: false })
  return { ok: true }
}
