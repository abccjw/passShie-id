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

import { vault } from '@/services/appVault.js'

/**
 * 安全的 reLaunch：避免同一目标被连续/重复跳转触发
 * "Waiting to navigate to: <url>, do not operate continuously" 警告。
 *  - 若当前已在目标页则直接跳过（reLaunch 到自身无意义且会报警告）；
 *  - 若同一目标的上一次 reLaunch 尚在「飞行中」（短窗口）也跳过，避免连击。
 */
const _pendingRelaunch = Object.create(null)

export function safeRelaunch(url) {
  const pages = getCurrentPages()
  const top = pages.length ? pages[pages.length - 1].route : ''
  const target = url.replace(/^\//, '')
  // 已在目标页：无需重新跳转，否则会触发连续导航警告
  if (top === target) return
  // 同一目标正在跳转中：去重
  if (_pendingRelaunch[target]) return
  _pendingRelaunch[target] = true
  console.log('[guard] safeRelaunch =>', url)
  uni.reLaunch({ url })
  // 跳转完成（或失败）后复位，允许后续再次触发
  setTimeout(() => { _pendingRelaunch[target] = false }, 600)
}

/** 跳转到锁屏页（带去重，避免重复 reLaunch 警告）。 */
export function relaunchToLock() {
  safeRelaunch('/pages/lock/lock')
}

/**
 * 路由闸门：受保护页面 onShow 调用。
 * 未初始化 → 初始化向导；已初始化但未解锁 → 解锁页。
 */
export function requireUnlocked() {
  if (!vault.isInitializedSync()) {
    safeRelaunch('/pages/setup/setup')
    return false
  }
  if (!vault.isUnlocked()) {
    relaunchToLock()
    return false
  }
  return true
}
