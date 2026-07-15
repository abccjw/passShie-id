import { vault } from '@/services/appVault.js'

/**
 * 路由闸门：受保护页面 onShow 调用。
 * 未初始化 → 初始化向导；已初始化但未解锁 → 解锁页。
 */
export function requireUnlocked() {
  if (!vault.isInitializedSync()) {
    uni.reLaunch({ url: '/pages/setup/setup' })
    return false
  }
  if (!vault.isUnlocked()) {
    uni.reLaunch({ url: '/pages/lock/lock' })
    return false
  }
  return true
}
