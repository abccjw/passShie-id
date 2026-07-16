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

export default {
  onLaunch() {
    // 标记首次启动时间，供自动锁定策略使用
    if (!uni.getStorageSync('pm_launchTs')) {
      uni.setStorageSync('pm_launchTs', Date.now())
    }
    // #ifdef H5
    // 浏览器环境：标签页隐藏时清空内存会话（返回时由页面级 onShow 闸门重新跳锁屏）。
    // 仅注册一次，避免重复监听。
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
          console.log('[app] visibilitychange hidden => 清空内存会话')
          vault.lock()
        }
      })
    }
    // #endif
  },
  // 应用退到后台：立即清空内存中的密钥材料（VEK/KEK），实现「后台自动锁定」。
  // 这样即使 App 进程被系统挂起/回收，内存里也不再残留可解密的主密钥。
  onHide() {
    // #ifdef APP-PLUS
    console.log('[app] onHide => 应用进入后台，执行自动锁定（清空内存会话）')
    vault.lock()
    // #endif
  },
  // 应用从后台返回前台：已初始化但未解锁时，强制回到锁屏（密码或生物识别解锁）。
  // 独立于各页面 onShow 闸门，保证任何页面在后台返回时都会先经过解锁。
  onShow() {
    // #ifdef APP-PLUS
    if (vault.isInitializedSync() && !vault.isUnlocked()) {
      console.log('[app] onShow => 已锁定，强制回到锁屏')
      uni.reLaunch({ url: '/pages/lock/lock' })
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
