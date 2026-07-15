/**
 * biometric.js — 生物识别启用/禁用辅助
 *
 * 注意：当前实现把主密码以 `pm_biometric_encrypted` 存在本地 storage（依赖设备文件系统隔离），
 * 生产环境应改用原生 KeyStore/Keychain 封装（PRD §7）。
 */

import { vault } from '@/services/appVault.js'

export async function enableBiometric() {
  console.log('[biometric] enableBiometric => 开始，弹出主密码验证')
  const r = await new Promise((resolve) => {
    uni.showModal({
      title: '开启生物识别',
      content: '请输入主密码以绑定生物识别',
      editable: true,
      placeholderText: '主密码',
      success: (res) => resolve(res.confirm ? res.content : null),
      fail: () => resolve(null),
    })
  })
  if (!r) {
    console.log('[biometric] enableBiometric => 用户取消')
    uni.showToast({ title: '已取消', icon: 'none' })
    return { ok: false }
  }
  console.log('[biometric] enableBiometric => 用户输入密码，长度:', r.length, '开始验证')
  try {
    await vault.unlock(r)
    // 验证通过，保存密码用于后续生物识别解锁（当前为明文占位，生产需接原生 KeyStore）
    uni.setStorageSync('pm_biometric_encrypted', r)
    await vault.updateSettings({ biometricEnabled: true })
    console.log('[biometric] enableBiometric => 成功，pm_biometric_encrypted 已写入')
    uni.showToast({ title: '已开启生物识别', icon: 'success' })
    return { ok: true }
  } catch (e) {
    console.error('[biometric] enableBiometric => 验证失败:', e.message)
    uni.showToast({ title: '密码错误', icon: 'none' })
    return { ok: false }
  }
}

export async function disableBiometric() {
  console.log('[biometric] disableBiometric => 清除 pm_biometric_encrypted 并关闭标志')
  uni.removeStorageSync('pm_biometric_encrypted')
  await vault.updateSettings({ biometricEnabled: false })
  return { ok: true }
}
