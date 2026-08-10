<script setup>

/*
 * 忘记主密码 → 通过预设安全问题重置主密码（保留保险库数据）。
 *  - 锁屏页「忘记主密码？」入口进入；本页不要求已解锁（recoverWithSecurityQuestions 自行解封 VEK）。
 *  - 第 1 步：回答 3 个预设问题；逐题校验，标红错误项。
 *  - 第 2 步：设置新主密码，重封装 VEK，旧主密码失效，数据完整保留。
 *  - 若未设置过安全问题：提示无法用此方式重置，引导「重置保险库」（清空数据）。
 */

import { ref, computed } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { vault } from '@/services/appVault.js'
import { SECURITY_QUESTIONS } from '@/core/securityQuestions.js'
import { evaluatePassword, validateMasterPassword } from '@/core/strengthChecker.js'
import { toast, toastSuccess, toastError } from '@/utils/ui.js'
import { safeRelaunch } from '@/utils/guard.js'

const notSet = ref(false)
const step = ref(1) // 1=回答问题, 2=设置新密码
const answers = ref(['', '', ''])
const wrong = ref([])
const error = ref('')
const submitting = ref(false)

const pwd = ref('')
const confirm = ref('')
const showPwd = ref(false)
const showConfirm = ref(false)

const strength = computed(() => evaluatePassword(pwd.value))
const match = computed(() => !!pwd.value && pwd.value === confirm.value)
const canSubmit = computed(() => !!pwd.value && match.value && !submitting.value)

const filledBars = computed(() => {
  if (!pwd.value) return 0
  return Math.min(4, Math.max(1, Math.ceil(strength.value.score / 25)))
})
const levelText = { weak: '弱', medium: '中', strong: '强' }
const levelColor = { weak: '#D54941', medium: '#F5A623', strong: '#0052D9' }
const displayLevelColor = computed(() => (pwd.value ? levelColor[strength.value.level] : '#BBBBBB'))
const displayLevelText = computed(() => (pwd.value ? `强度：${levelText[strength.value.level]}` : '强度：未输入'))

onShow(() => {
  if (!vault.isInitializedSync()) {
    safeRelaunch('/pages/setup/setup')
    return
  }
  notSet.value = !vault.hasSecurityQuestionsSync()
  step.value = 1
  answers.value = ['', '', '']
  wrong.value = []
  error.value = ''
  pwd.value = ''
  confirm.value = ''
})

async function verify() {
  error.value = ''
  if (!answers.value.every((a) => (a || '').trim())) {
    error.value = '请填写全部 3 个问题的答案'
    return
  }
  try {
    const res = await vault.verifySecurityAnswers(answers.value.map((a) => (a || '').trim()))
    if (!res.enabled) {
      notSet.value = true
      return
    }
    if (res.ok) {
      wrong.value = []
      step.value = 2
    } else {
      wrong.value = res.wrongIndices
      error.value = '部分答案不正确，请检查标红的问题'
    }
  } catch (e) {
    error.value = e.message || '校验失败'
  }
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

async function doReset() {
  if (!match.value) {
    toast('两次输入不一致')
    return
  }
  const check = validateMasterPassword(pwd.value)
  if (!check.ok) {
    const confirmed = await askWeakPassword(check.reason)
    if (!confirmed) return
  }
  submitting.value = true
  vault
    .recoverWithSecurityQuestions(answers.value.map((a) => (a || '').trim()), pwd.value)
    .then(() => {
      toastSuccess('主密码已重置')
      setTimeout(() => uni.reLaunch({ url: '/pages/vault/vault' }), 600)
    })
    .catch((e) => {
      toastError(e, '重置失败')
      error.value = e.message || '重置失败'
    })
    .finally(() => {
      submitting.value = false
    })
}

function backToLock() {
  uni.navigateBack({ delta: 1 }).catch(() => safeRelaunch('/pages/lock/lock'))
}
</script>

<template>
  <view class="page reset">
    <view class="body">
      <view class="logo-wrap">
        <view class="logo-circle">
          <t-icon name="user" size="48rpx" color="#0052D9" />
        </view>
      </view>

      <!-- 未设置安全问题 -->
      <template v-if="notSet">
        <view class="title">无法用安全问题重置</view>
        <view class="subtitle">本保险库未设置安全问题，无法以此方式重置主密码。</view>
        <view class="card">
          <view class="row">· 若记得主密码：返回锁屏直接解锁即可</view>
          <view class="row">· 若已设置 24 词恢复助记词：可在「设置」中通过助记词恢复</view>
          <view class="row">· 否则只能「重置保险库」（清空全部本地数据后重设主密码）</view>
        </view>
        <button class="submit-btn" @click="backToLock">返回锁屏</button>
      </template>

      <!-- 第 1 步：回答问题 -->
      <template v-else-if="step === 1">
        <view class="back" @click="backToLock">‹ 返回锁屏</view>
        <view class="title">回答安全问题</view>
        <view class="subtitle">回答预设的 3 个问题以验证身份</view>

        <view class="sq-card">
          <view v-for="(q, idx) in SECURITY_QUESTIONS" :key="idx" class="sq-row">
            <text class="sq-q">{{ idx + 1 }}. {{ q }}</text>
            <input
              class="sq-input"
              :class="{ wrong: wrong.includes(idx) }"
              v-model="answers[idx]"
              placeholder="请输入答案"
              placeholder-class="sq-placeholder"
            />
          </view>
        </view>

        <text v-if="error" class="err">{{ error }}</text>
        <button class="submit-btn" @click="verify">验证</button>
        <view class="hint">答案不区分大小写；回答正确即可进入下一步设置新主密码。</view>
      </template>

      <!-- 第 2 步：设置新主密码 -->
      <template v-else>
        <view class="back" @click="backToLock">‹ 返回锁屏</view>
        <view class="title">设置新主密码</view>
        <view class="subtitle">验证通过，请设置新的主密码（保险库数据将保留）</view>

        <view class="input-card">
          <view class="input-row">
            <input
              class="pwd-input"
              :password="!showPwd"
              v-model="pwd"
              placeholder="请输入新主密码"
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
              placeholder="请再次输入新主密码"
              placeholder-class="pwd-placeholder"
            />
            <view class="eye-btn" @click.stop="showConfirm = !showConfirm">
              <t-icon :name="showConfirm ? 'browse' : 'browse-off'" size="40rpx" color="#18191C" />
            </view>
          </view>
        </view>

        <view class="strength">
          <view class="strength-head">
            <text class="strength-label">密码强度</text>
            <text class="strength-level" :style="{ color: displayLevelColor }">{{ displayLevelText }}</text>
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

        <text v-if="error" class="err">{{ error }}</text>
        <button class="submit-btn" :disabled="!canSubmit" @click="doReset">重置主密码</button>
        <view class="hint">重置后旧主密码失效，新问题答案不变，仍可用于下次找回。</view>
      </template>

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
  text-align: center;
}

.card {
  width: 100%;
  margin-top: 48rpx;
  background: #fff;
  border-radius: 24rpx;
  padding: 28rpx;
  box-sizing: border-box;
}
.row {
  font-size: 26rpx;
  color: #5E5E5E;
  line-height: 1.8;
}

.sq-card {
  width: 100%;
  margin-top: 48rpx;
  background: #FFFFFF;
  border-radius: 24rpx;
  box-shadow: 0 2rpx 12rpx rgba(0, 0, 0, 0.04);
  padding: 24rpx 28rpx;
  box-sizing: border-box;
}
.sq-row {
  margin-top: 24rpx;
}
.sq-row:first-child {
  margin-top: 0;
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
.sq-input.wrong {
  background: #FCECEC;
}
.sq-placeholder {
  color: #BBBBBB;
  font-size: 30rpx;
}

.input-card {
  width: 100%;
  margin-top: 48rpx;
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

.err {
  align-self: flex-start;
  margin-top: 20rpx;
  padding-left: 8rpx;
  font-size: 26rpx;
  color: #D54941;
  line-height: 1.4;
}

.submit-btn {
  width: 100%;
  margin-top: 60rpx;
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
.back {
  align-self: flex-start;
  font-size: 28rpx;
  color: #0052D9;
  margin-bottom: 16rpx;
}
</style>
