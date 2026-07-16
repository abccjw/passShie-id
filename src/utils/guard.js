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
