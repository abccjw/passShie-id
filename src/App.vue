<script>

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

// 应用级生命周期：此处仅做轻量初始化与后台自动锁定。
// 路由闸门（初始化向导 / 解锁）由各页面 onShow 统一裁决（见 vault / lock / setup 页）。
import { vault } from '@/services/appVault.js'
import { relaunchToLock } from '@/utils/guard.js'

// 后台自动锁定：退到后台超过该时长（毫秒）才清空内存会话（VEK/KEK）；
// 期间若提前返回前台则取消锁定，避免「短暂切到别的 App 再回来」就要求重新解锁。
// 注意：文件选择等外部 Activity 进行中（vault.suppressBackgroundLock=true）时跳过后台锁定，
// 否则选好文件返回时保险库已被清空、导致文件无法保存进保险箱。
const BACKGROUND_LOCK_DELAY_MS = 3000
let backgroundLockTimer = null

// 计划后台自动锁定：已初始化且已解锁、且当前没有外部 Activity（如文件选择器）进行中。
function scheduleBackgroundLock() {
  if (backgroundLockTimer) return
  // 外部 Activity（系统文件选择器等）进行中：跳过后台锁定，确保选完文件回来会话仍在
  if (vault.suppressBackgroundLock) {
    console.log('[app] 外部 Activity 进行中，跳过后台自动锁定')
    return
  }
  if (!vault.isInitializedSync() || !vault.isUnlocked()) {
    console.log('[app] 无需后台锁定（未初始化或未解锁）')
    return
  }
  console.log(`[app] 进入后台，计划 ${BACKGROUND_LOCK_DELAY_MS}ms 后自动锁定`)
  backgroundLockTimer = setTimeout(() => {
    backgroundLockTimer = null
    console.log('[app] 后台超时，执行自动锁定（清空内存会话）')
    vault.lock()
  }, BACKGROUND_LOCK_DELAY_MS)
}

// 取消尚未触发的后台自动锁定（提前返回前台时调用）
function cancelBackgroundLock() {
  if (backgroundLockTimer) {
    clearTimeout(backgroundLockTimer)
    backgroundLockTimer = null
    console.log('[app] 取消后台自动锁定（提前返回前台）')
  }
}

export default {
  onLaunch() {
    // 标记首次启动时间，供自动锁定策略使用
    if (!uni.getStorageSync('pm_launchTs')) {
      uni.setStorageSync('pm_launchTs', Date.now())
    }
    // #ifdef H5
    // 浏览器环境：标签页隐藏时计划后台自动锁定（返回时由页面级 onShow 闸门重新跳锁屏），
    // 提前切回则取消。仅注册一次，避免重复监听。
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
          console.log('[app] visibilitychange hidden => 计划后台自动锁定')
          scheduleBackgroundLock()
        } else {
          console.log('[app] visibilitychange visible => 取消后台自动锁定')
          cancelBackgroundLock()
        }
      })
    }
    // #endif
  },
  // 应用退到后台：延迟 BACKGROUND_LOCK_DELAY_MS 后清空内存中的密钥材料（VEK/KEK），
  // 实现「后台自动锁定」；3 秒内返回则取消，不会要求重新解锁。
  // 这样即使 App 进程被系统挂起/回收，内存里也不再残留可解密的主密钥。
  onHide() {
    // #ifdef APP-PLUS
    console.log('[app] onHide => 应用进入后台')
    scheduleBackgroundLock()
    // #endif
  },
  // 应用从后台返回前台：先取消挂起的后台自动锁定（提前返回无需锁定），
  // 再判断已初始化但未解锁时强制回到锁屏（密码或生物识别解锁）。
  // 独立于各页面 onShow 闸门，保证任何页面在后台返回时都会先经过解锁。
  onShow() {
    // #ifdef APP-PLUS
    cancelBackgroundLock()
    if (vault.isInitializedSync() && !vault.isUnlocked()) {
      console.log('[app] onShow => 已锁定，强制回到锁屏')
      relaunchToLock()
    }
    // #endif
  },
}
</script>

<style lang="scss">
/* 全局基础样式与 Design Token（放在 App.vue 全局样式中，确保 App 原生运行时也能生效） */

:root, page {
  --brand: #0d9488;
  --brand-press: #0f766e;
  --brand-tint: #ccfbf1;

  --bg: #f4f4f5;
  --surface: #ffffff;
  --surface-2: #fafafa;
  --border: #e4e4e7;
  --border-strong: #d4d4d8;

  --text: #18181b;
  --text-2: #71717a;
  --text-3: #a1a1aa;
  --text-on: #ffffff;

  --green: #16a34a;
  --green-bg: #dcfce7;
  --amber: #d97706;
  --amber-bg: #fef3c7;
  --red: #dc2626;
  --red-bg: #fee2e2;
  --blue: #2563eb;
  --blue-bg: #dbeafe;

  --shadow-card: 0 1px 2px rgba(24, 24, 27, 0.04), 0 6px 20px rgba(24, 24, 27, 0.06);
  --radius: 16rpx;

  /* 覆盖 TDesign 运行时的品牌色变量 */
  --td-brand-color: #0d9488;
  --td-brand-color-active: #0f766e;
  --td-brand-color-light: #ccfbf1;
  --td-brand-color-light-active: #99f6e4;
  --td-brand-color-disabled: #99f6e4;
  --td-bg-color-container: #ffffff;
  --td-bg-color-page: #f4f4f5;
}

page {
  background: var(--bg);
  color: var(--text);
  font-family: -apple-system, BlinkMacSystemFont, 'Helvetica Neue', 'PingFang SC', 'Microsoft YaHei', sans-serif;
  font-size: 28rpx;
}

.page-bg {
  min-height: 100vh;
  background: var(--bg);
  padding-bottom: 40rpx;
}
.card {
  background: var(--surface);
  border-radius: var(--radius);
  box-shadow: var(--shadow-card);
}
.section-title {
  font-size: 28rpx;
  font-weight: 700;
  color: var(--text-2);
  padding: 28rpx 32rpx 12rpx;
}
.brand-text {
  color: var(--brand);
}
.muted {
  color: var(--text-3);
}
.row {
  display: flex;
  align-items: center;
}
.spacer {
  flex: 1;
}
</style>
