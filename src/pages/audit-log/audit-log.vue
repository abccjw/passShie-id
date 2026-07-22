<script setup>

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
 * 审计日志页（受保护页面）
 *  - 展示本地安全事件（解锁/导出/改密等）；清空需二次输入主密码（verifyPassword）并倒计时确认，防误清。
 */
import { ref, computed, onUnmounted } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { getAuditLogs, clearAuditLogs } from '@/services/auditLog.js'
import { requireUnlocked } from '@/utils/guard.js'
import { vault } from '@/services/appVault.js'
import { goBack } from '@/utils/nav.js'
import { useStatusBarHeight, toastSuccess, toast } from '@/utils/ui.js'
import { dbg } from '@/utils/debug.js'

const logs = ref([])
const { statusBarHeight } = useStatusBarHeight()

onShow(() => {
  if (!requireUnlocked()) return
  logs.value = getAuditLogs()
  dbg('audit-log', 'onShow 日志条数=', logs.value.length)
})

/* --------------------------- 清空全部审计日志 --------------------------- */
const clearVisible = ref(false)
const clearPwd = ref('')
const showClearPwd = ref(false)
const clearError = ref('')
const clearCountdown = ref(5)
let clearTimer = null

function clearClearTimer() {
  if (clearTimer) {
    clearInterval(clearTimer)
    clearTimer = null
  }
}

function askClear() {
  if (!logs.value.length) {
    toast('暂无审计日志可清空')
    return
  }
  dbg('audit-log', 'askClear 开始, 日志条数=', logs.value.length)
  clearVisible.value = true
  clearPwd.value = ''
  showClearPwd.value = false
  clearError.value = ''
  clearCountdown.value = 3
  clearClearTimer()
  clearTimer = setInterval(() => {
    clearCountdown.value -= 1
    if (clearCountdown.value <= 0) clearClearTimer()
  }, 1000)
}

// 确认按钮始终可见（不再置灰禁用），倒计时期间标签显示 清空（3）→清空（2）→清空（1）；
// 倒计时未结束时点它会被 confirmClear 的 clearCountdown > 0 守卫拦截，不会误清。
const clearConfirmBtn = computed(() => ({
  content: clearCountdown.value > 0 ? `清空（${clearCountdown.value}）` : '清空',
  theme: 'danger',
}))

async function confirmClear() {
  if (clearCountdown.value > 0) {
    dbg('audit-log', 'confirmClear 拦截: 倒计时未结束', clearCountdown.value)
    return
  }
  if (!clearPwd.value) {
    clearError.value = '请输入主密码'
    return
  }
  dbg('audit-log', 'confirmClear 校验主密码...')
  try {
    const ok = await vault.verifyPassword(clearPwd.value)
    if (!ok) {
      dbg('audit-log', 'confirmClear 主密码错误')
      clearError.value = '主密码错误'
      return
    }
    clearAuditLogs()
    logs.value = []
    clearVisible.value = false
    clearClearTimer()
    dbg('audit-log', 'confirmClear 已清空')
    toastSuccess('已清空全部审计日志')
  } catch (e) {
    clearError.value = e.message || '清空失败'
  }
}

function closeClear() {
  clearClearTimer()
  clearVisible.value = false
}

onUnmounted(clearClearTimer)

function formatTime(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  const now = new Date()
  const isSameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
  const pad = (n) => String(n).padStart(2, '0')
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`

  const yesterday = new Date(now)
  yesterday.setDate(yesterday.getDate() - 1)

  if (isSameDay(d, now)) return `今天 ${time}`
  if (isSameDay(d, yesterday)) return `昨天 ${time}`
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${time}`
}

function itemColor(status) {
  return status === 'failure' ? '#EB4F38' : '#0052D9'
}
</script>

<template>
  <view class="page-bg audit-log">
    <view class="nav-bar" :style="{ paddingTop: statusBarHeight + 'px' }">
      <view class="nav-bar-inner">
        <view class="nav-btn" @click="goBack">
          <t-icon name="chevron-left" size="44rpx" color="#18191C" />
        </view>
        <view class="nav-title">审计日志</view>
        <view class="nav-btn nav-clear" @click="askClear">清空</view>
      </view>
    </view>

    <view class="card" v-if="logs.length">
      <t-cell
        v-for="item in logs"
        :key="item.id"
        :title="item.title"
        :description="`${formatTime(item.time)} · ${item.device}`"
        :left-icon="{ name: item.icon, color: itemColor(item.status), size: '40rpx' }"
        :bordered="false"
      >
        <template #note>
          <view class="status" :class="item.status">
            <t-icon v-if="item.status === 'success'" name="check" size="22rpx" color="#16A34A" />
            <text>{{ item.status === 'success' ? '成功' : '失败' }}</text>
          </view>
        </template>
      </t-cell>
    </view>

    <view class="empty" v-else>
      <t-empty icon="file" description="暂无审计日志" />
    </view>

    <t-dialog
      :visible="clearVisible"
      title="清空审计日志"
      :close-on-overlay-click="false"
      :confirm-btn="clearConfirmBtn"
      cancel-btn="取消"
      @confirm="confirmClear"
      @cancel="closeClear"
      @close="closeClear"
    >
      <template #content>
        <view class="clear-dialog">
          <text class="clear-warn">此操作将清空全部审计日志，且不可恢复。请输入主密码确认。</text>
          <view class="clear-input-row">
            <t-input
              v-model:value="clearPwd"
              :type="showClearPwd ? 'text' : 'password'"
              placeholder="请输入主密码"
              borderless
            >
              <template #suffix-icon>
                <t-icon
                  :name="showClearPwd ? 'browse' : 'browse-off'"
                  size="40rpx"
                  color="#18191C"
                  @click="showClearPwd = !showClearPwd"
                />
              </template>
            </t-input>
          </view>
          <text v-if="clearError" class="clear-err">{{ clearError }}</text>
        </view>
      </template>
    </t-dialog>
  </view>
</template>

<style scoped lang="scss">
.audit-log {
  padding: 0 24rpx 40rpx;
}
.nav-bar {
  position: sticky;
  top: 0;
  left: 0;
  right: 0;
  z-index: 100;
  background: var(--bg);
}
.nav-bar-inner {
  height: 88rpx;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 12rpx 0 4rpx;
}
.nav-btn {
  width: 80rpx;
  height: 88rpx;
  display: flex;
  align-items: center;
  justify-content: center;
}
.nav-clear {
  width: auto;
  min-width: 80rpx;
  padding: 0 8rpx;
  font-size: 28rpx;
  color: #0052D9;
  justify-content: flex-end;
}
.nav-title {
  flex: 1;
  text-align: center;
  font-size: 34rpx;
  font-weight: 600;
  color: #18191C;
}
.card {
  padding: 8rpx 0;
}
.status {
  display: inline-flex;
  align-items: center;
  gap: 4rpx;
  padding: 6rpx 16rpx;
  border-radius: 24rpx;
  font-size: 24rpx;
}
.status.success {
  color: #16A34A;
  background: #DCFCE7;
}
.status.failure {
  color: #EB4F38;
  background: #FEE2E2;
}
.empty {
  margin-top: 80rpx;
}
.clear-dialog {
  padding: 8rpx 0 16rpx;
}
.clear-warn {
  display: block;
  font-size: 28rpx;
  color: #5E5E5E;
  line-height: 1.5;
  margin-bottom: 24rpx;
}
.clear-input-row {
  background: #F5F5F5;
  border-radius: 12rpx;
  padding: 8rpx 16rpx;
}
.clear-err {
  display: block;
  margin-top: 16rpx;
  font-size: 26rpx;
  color: #D54941;
  line-height: 1.4;
}
</style>
