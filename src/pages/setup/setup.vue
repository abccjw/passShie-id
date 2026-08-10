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

import { ref, computed } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { vault } from '@/services/appVault.js'
import { evaluatePassword, validateMasterPassword } from '@/core/strengthChecker.js'
import { SECURITY_QUESTIONS } from '@/core/securityQuestions.js'
import { toast, toastSuccess, toastError } from '@/utils/ui.js'

onLoad(() => {
  // #ifdef APP-PLUS
  try {
    plus.navigator.setStatusBarBackground('#FFFFFF')
    plus.navigator.setStatusBarStyle('dark')
  } catch (e) {
    console.warn('[setup] 设置状态栏失败:', e.message)
  }
  // #endif
})

const pwd = ref('')
const confirm = ref('')
const showPwd = ref(false)
const showConfirm = ref(false)
const deviceName = ref('本机')
const submitting = ref(false)

// 预设安全问题答案（设置主密码时一并填写，用于「忘记主密码」时重置）
const sqAnswers = ref(['', '', ''])
const sqFilled = computed(() => sqAnswers.value.every((a) => (a || '').trim().length > 0))

const strength = computed(() => evaluatePassword(pwd.value))
const match = computed(() => !!pwd.value && pwd.value === confirm.value)
const canSubmit = computed(() => !!pwd.value && match.value && sqFilled.value && !submitting.value)

const checks = computed(() => {
  const s = strength.value
  const has = hasPwd.value
  return [
    { label: '长度至少 12 位', ok: has && pwd.value.length >= 12 },
    { label: '包含大小写字母、数字和符号', ok: has && s.classes >= 4 },
    { label: '未命中常见弱密码库', ok: has && !s.hitWeakLib },
  ]
})

const filledBars = computed(() => {
  if (!pwd.value) return 0
  return Math.min(4, Math.max(1, Math.ceil(strength.value.score / 25)))
})

const levelText = { weak: '弱', medium: '中', strong: '强' }
const levelColor = { weak: '#D54941', medium: '#F5A623', strong: '#0052D9' }

const hasPwd = computed(() => !!pwd.value)
const displayLevelColor = computed(() => hasPwd.value ? levelColor[strength.value.level] : '#BBBBBB')
const displayLevelText = computed(() => hasPwd.value ? `强度：${levelText[strength.value.level]}` : '强度：未输入')

function doSetup() {
  submitting.value = true
  vault
    .setup(pwd.value, deviceName.value || '本机', null, sqAnswers.value.map((a) => (a || '').trim()))
    .then(() => {
      toastSuccess('主密码已设置')
      setTimeout(() => uni.reLaunch({ url: '/pages/vault/vault' }), 600)
    })
    .catch((e) => {
      toastError(e, '设置失败')
    })
    .finally(() => {
      submitting.value = false
    })
}

const weakVisible = ref(false)
const weakReason = ref('')
let weakResolve = null
function askWeakPassword(reason) {
  return new Promise((resolve) => {
    weakReason.value = reason
    weakResolve = resolve
    weakVisible.value = true
  })
}
function confirmWeak() {
  weakVisible.value = false
  const r = weakResolve
  weakResolve = null
  if (r) r(true)
}
function cancelWeak() {
  weakVisible.value = false
  const r = weakResolve
  weakResolve = null
  if (r) r(false)
}
async function onSubmit() {
  if (!match.value) {
    toast('两次输入不一致')
    return
  }
  const check = validateMasterPassword(pwd.value)
  if (!check.ok) {
    const confirmed = await askWeakPassword(check.reason)
    if (!confirmed) return
  }
  doSetup()
}
</script>

<template>
  <view class="page setup">
    <view class="body">
      <!-- 锁标 -->
      <view class="logo-wrap">
        <view class="logo-circle">
          <t-icon name="lock-on" size="48rpx" color="#0052D9" />
        </view>
      </view>

      <!-- 标题 -->
      <view class="title">设置主密码</view>
      <view class="subtitle">用于解锁保险库，遗忘后仅能通过备份恢复</view>

      <!-- 密码输入卡片 -->
      <view class="input-card">
        <view class="input-row">
          <input
            class="pwd-input"
            :password="!showPwd"
            v-model="pwd"
            placeholder="请输入主密码"
            placeholder-class="pwd-placeholder"
          />
          <view class="eye-btn" @click.stop="showPwd = !showPwd">
            <t-icon :name="showPwd ? 'browse' : 'browse-off'" size="40rpx" color="#18191C" />
          </view>
        </view>
        <view class="divider"></view>
        <view class="input-row">
          <input
            class="pwd-input"
            :password="!showConfirm"
            v-model="confirm"
            placeholder="请再次输入主密码"
            placeholder-class="pwd-placeholder"
          />
          <view class="eye-btn" @click.stop="showConfirm = !showConfirm">
            <t-icon :name="showConfirm ? 'browse' : 'browse-off'" size="40rpx" color="#18191C" />
          </view>
        </view>
      </view>

      <!-- 密码强度 -->
      <view class="strength">
        <view class="strength-head">
          <text class="strength-label">密码强度</text>
          <text class="strength-level" :style="{ color: displayLevelColor }">
            {{ displayLevelText }}
          </text>
        </view>
        <view class="strength-bars">
          <view
            v-for="i in 4"
            :key="i"
            class="bar-seg"
            :class="{ filled: i <= filledBars }"
            :style="i <= filledBars ? { background: displayLevelColor } : {}"
          ></view>
        </view>
      </view>

      <!-- 要求清单 -->
      <view class="check-card">
        <view v-for="(item, idx) in checks" :key="idx" class="check-row">
          <text class="check-icon" :class="{ ok: item.ok }">✓</text>
          <text class="check-text" :class="{ ok: item.ok }">{{ item.label }}</text>
        </view>
      </view>

      <!-- 预设安全问题（用于忘记主密码时重置） -->
      <view class="sq-card">
        <view class="sq-title">安全问题（忘记主密码时重置用）</view>
        <view class="sq-sub">请填写 3 个问题的答案，答案仅本地加密存储，不填无法创建。</view>
        <view v-for="(q, idx) in SECURITY_QUESTIONS" :key="idx" class="sq-row">
          <text class="sq-q">{{ idx + 1 }}. {{ q }}</text>
          <input
            class="sq-input"
            v-model="sqAnswers[idx]"
            placeholder="请输入答案"
            placeholder-class="sq-placeholder"
          />
        </view>
      </view>

      <!-- 创建按钮 -->
      <button class="submit-btn" :disabled="!canSubmit" @click="onSubmit">创建保险库</button>

      <!-- 底部提示（与 lock 页保持一致） -->
      <view class="hint">主密码遗忘后不可找回，请牢记密码并定期备份</view>
    <t-dialog
      :visible="weakVisible"
      title="主密码强度不足"
      :content="weakReason + '。弱密码会降低保险库安全性，建议增强后继续。是否仍要使用当前密码？'"
      confirm-btn="仍要使用"
      cancel-btn="返回修改"
      @confirm="confirmWeak"
      @cancel="cancelWeak"
      @close="cancelWeak"
    />
    </view>
  </view>
</template>

<style scoped lang="scss">
.page {
  min-height: 100vh;
  background: #F3F3F3;
  padding: 120rpx 32rpx 60rpx;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
}
.body {
  width: 100%;
  max-width: 686rpx;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  flex: 1;
}

.logo-wrap {
  margin-bottom: 40rpx;
}
.logo-circle {
  width: 128rpx;
  height: 128rpx;
  border-radius: 50%;
  background: #ECF2FE;
  display: flex;
  align-items: center;
  justify-content: center;
}

.title {
  font-size: 44rpx;
  font-weight: 700;
  color: #18191C;
  line-height: 1.4;
}
.subtitle {
  margin-top: 16rpx;
  font-size: 28rpx;
  color: #5E5E5E;
  line-height: 1.5;
}

.input-card {
  width: 100%;
  margin-top: 80rpx;
  background: #FFFFFF;
  border-radius: 24rpx;
  box-shadow: 0 2rpx 12rpx rgba(0, 0, 0, 0.04);
  padding: 20rpx 28rpx;
  box-sizing: border-box;
}
.input-row {
  height: 90rpx;
  display: flex;
  align-items: center;
  position: relative;
}
.pwd-input {
  flex: 1;
  height: 90rpx;
  line-height: 90rpx;
  font-size: 32rpx;
  color: #18191C;
  border: none;
  outline: none;
  background: transparent;
}
.pwd-placeholder {
  color: #BBBBBB;
  font-size: 32rpx;
}
.eye-btn {
  width: 56rpx;
  height: 56rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-left: 12rpx;
  flex: none;
}
.divider {
  height: 2rpx;
  background: #F0F0F0;
}

.strength {
  width: 100%;
  margin-top: 40rpx;
}
.strength-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.strength-label {
  font-size: 28rpx;
  color: #18191C;
}
.strength-level {
  font-size: 28rpx;
  font-weight: 600;
}
.strength-bars {
  margin-top: 20rpx;
  display: flex;
  gap: 16rpx;
}
.bar-seg {
  flex: 1;
  height: 12rpx;
  border-radius: 999rpx;
  background: #E7E7E7;
  transition: background 0.2s;
}

.check-card {
  width: 100%;
  margin-top: 32rpx;
  background: #FFFFFF;
  border-radius: 24rpx;
  box-shadow: 0 2rpx 12rpx rgba(0, 0, 0, 0.04);
  padding: 24rpx 28rpx;
  box-sizing: border-box;
}
.check-row {
  display: flex;
  align-items: center;
  gap: 16rpx;
  padding: 16rpx 0;
}
.check-row + .check-row {
  border-top: 1rpx solid #F5F5F5;
}
.check-icon {
  width: 36rpx;
  height: 36rpx;
  line-height: 36rpx;
  border-radius: 50%;
  font-size: 22rpx;
  text-align: center;
  color: #BBBBBB;
  background: #F3F3F3;
}
.check-icon.ok {
  color: #FFFFFF;
  background: #2BA471;
}
.check-text {
  font-size: 28rpx;
  color: #5E5E5E;
}
.check-text.ok {
  color: #18191C;
}

.sq-card {
  width: 100%;
  margin-top: 32rpx;
  background: #FFFFFF;
  border-radius: 24rpx;
  box-shadow: 0 2rpx 12rpx rgba(0, 0, 0, 0.04);
  padding: 24rpx 28rpx;
  box-sizing: border-box;
}
.sq-title {
  font-size: 28rpx;
  font-weight: 600;
  color: #18191C;
}
.sq-sub {
  margin-top: 8rpx;
  font-size: 22rpx;
  color: #999999;
  line-height: 1.5;
}
.sq-row {
  margin-top: 24rpx;
}
.sq-q {
  display: block;
  font-size: 26rpx;
  color: #5E5E5E;
  line-height: 1.4;
  margin-bottom: 12rpx;
}
.sq-input {
  width: 100%;
  height: 88rpx;
  line-height: 88rpx;
  padding: 0 24rpx;
  box-sizing: border-box;
  font-size: 30rpx;
  color: #18191C;
  background: #F7F8FA;
  border-radius: 16rpx;
  border: none;
  outline: none;
}
.sq-placeholder {
  color: #BBBBBB;
  font-size: 30rpx;
}

.submit-btn {
  width: 100%;
  margin-top: auto;
  height: 96rpx;
  line-height: 96rpx;
  background: #0052D9;
  color: #FFFFFF;
  font-size: 32rpx;
  font-weight: 600;
  border-radius: 16rpx;
  border: none;
  outline: none;
}
.submit-btn::after {
  border: none;
}
.submit-btn[disabled] {
  opacity: 0.6;
}

.hint {
  margin-top: 32rpx;
  font-size: 24rpx;
  color: #999999;
  text-align: center;
  line-height: 1.5;
}
</style>
