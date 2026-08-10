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
 * 锁定与防暴设置页（受保护页面）
 *  - 调整自动锁定、剪贴板清除时长、暴力破解自擦除策略等安全偏好，写回保险库设置。
 *  - 提供「密码生成器」入口（/pages/generator/generator?mode=settings）。
 */
import { ref, onMounted, computed } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { vault } from '@/services/appVault.js'
import { requireUnlocked } from '@/utils/guard.js'
import { toast, toastSuccess, toastError } from '@/utils/ui.js'

const s = ref({ autoLockSeconds: 300, clipboardClearSeconds: 30, clipboardClearEnabled: true, wipeEnabled: false })
const wipeConfirm = ref(false)
const showClipboardSheet = ref(false)

const intervalOptions = [
  { label: '30 秒', seconds: 30 },
  { label: '60 秒', seconds: 60 },
  { label: '180 秒', seconds: 180 },
  { label: '360 秒', seconds: 360 },
]
const clipboardSheetItems = computed(() => intervalOptions.map((o) => ({ label: o.label })))

const clipboardEnabled = computed(() => {
  if (s.value.clipboardClearEnabled === undefined) return s.value.clipboardClearSeconds > 0
  return !!s.value.clipboardClearEnabled
})

onMounted(load)
onShow(load)
async function load() {
  if (!requireUnlocked()) return
  s.value = await vault.getSettings()
}
function update(patch) {
  vault.updateSettings(patch)
  // 同步本地响应式状态，避免受控开关在重渲染时回弹到旧值
  s.value = { ...s.value, ...patch }
}
function toggleClipboardEnabled(c) {
  const enabled = !!c.value
  if (enabled) {
    const seconds = s.value.clipboardClearSeconds > 0 ? s.value.clipboardClearSeconds : 30
    update({ clipboardClearEnabled: true, clipboardClearSeconds: seconds })
  } else {
    update({ clipboardClearEnabled: false })
  }
}
function openClipboardSheet() {
  if (!clipboardEnabled.value) return
  showClipboardSheet.value = true
}
function onClipboardSelected(e) {
  showClipboardSheet.value = false
  const option = intervalOptions[e.index]
  if (option) update({ clipboardClearSeconds: option.seconds })
}
function onClipboardCancel() {
  showClipboardSheet.value = false
}
function askWipe() {
  wipeConfirm.value = true
}
function confirmWipe() {
  vault.updateSettings({ wipeEnabled: true })
  s.value = { ...s.value, wipeEnabled: true }
  wipeConfirm.value = false
  toast('已开启擦除策略（不可逆）')
}
function go(url) {
  uni.navigateTo({ url })
}
</script>

<template>
  <view class="page-bg security">
    <view class="card">
      <t-cell title="自动锁定" description="切后台后自动锁定" :bordered="false">
        <template #note><t-switch :value="s.autoLockSeconds > 0" @change="(c)=>update({autoLockSeconds: c.value ? 300 : 0})" /></template>
      </t-cell>
      <t-cell title="剪贴板定时清除" :description="clipboardEnabled ? '复制敏感数据后自动清除' : '已关闭'" :bordered="false" @click="openClipboardSheet">
        <template #note>
          <text v-if="clipboardEnabled" class="interval-note" @click.stop="openClipboardSheet">{{ s.clipboardClearSeconds }}s</text>
          <t-switch :value="clipboardEnabled" @change="toggleClipboardEnabled" />
        </template>
      </t-cell>
      <t-cell title="失败擦除策略" description="默认关闭" :bordered="false">
        <template #note><t-switch :value="s.wipeEnabled" @change="(c)=>c.value ? askWipe() : update({wipeEnabled:false})" /></template>
      </t-cell>
      <t-cell
        title="密码生成器"
        :left-icon="{ name: 'setting-1', color: '#0052D9', size: '40rpx' }"
        :arrow="true"
        :bordered="false"
        @click="go('/pages/generator/generator?mode=settings')"
      />
      <t-cell
        title="安全问题"
        description="忘记主密码时用于重置"
        :left-icon="{ name: 'user', color: '#0052D9', size: '40rpx' }"
        :arrow="true"
        :bordered="false"
        @click="go('/pages/settings/securityQuestions')"
      />
    </view>

    <view class="card">
      <view class="audit-title">本地审计日志</view>
      <view class="audit-row">· 解锁尝试（成功 / 失败）</view>
      <view class="audit-row">· 加密导出</view>
      <view class="audit-row">· 修改主密码</view>
      <view class="audit-note">日志仅本地可见，不含明文（PRD §5.21）。</view>
    </view>

    <t-dialog
      :visible="wipeConfirm"
      title="开启擦除策略？"
      content="连续失败达到阈值后将擦除本地保险库，此操作不可逆。确定开启？"
      confirm-btn="确定开启"
      cancel-btn="取消"
      @confirm="confirmWipe"
      @cancel="wipeConfirm = false"
      @close="wipeConfirm = false"
    />

    <t-action-sheet
      :visible="showClipboardSheet"
      :items="clipboardSheetItems"
      theme="list"
      cancel-text="取消"
      @selected="onClipboardSelected"
      @cancel="onClipboardCancel"
      @close="onClipboardCancel"
    />
  </view>
</template>

<style scoped lang="scss">
.security { padding: 24rpx; }
.card { margin-bottom: 24rpx; padding: 8rpx 28rpx; }
.audit-title { font-weight: 700; padding: 16rpx 0; }
.audit-row { color: var(--text-2); font-size: 26rpx; padding: 10rpx 0; }
.audit-note { color: var(--text-3); font-size: 22rpx; padding: 12rpx 0; }
.interval-note {
  color: var(--text-3);
  font-size: 28rpx;
  margin-right: 20rpx;
  min-width: 60rpx;
  text-align: right;
}
</style>
