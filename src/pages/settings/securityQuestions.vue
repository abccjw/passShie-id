<script setup>

/*
 * 安全问题管理页（受保护页面，需已解锁）。
 *  - 未设置：填写 3 个答案直接保存（基于当前会话 VEK 封装）。
 *  - 已设置：需先输入当前主密码校验，再填写新答案覆盖。
 *  - 答案仅以加盐哈希落盘，用于「忘记主密码」时重置主密码；安全性弱于主密码 / 助记词。
 */

import { ref, onShow } from 'vue'
import { vault } from '@/services/appVault.js'
import { SECURITY_QUESTIONS } from '@/core/securityQuestions.js'
import { toast, toastSuccess, toastError } from '@/utils/ui.js'
import { requireUnlocked } from '@/utils/guard.js'

const enabled = ref(false)
const questions = ref(SECURITY_QUESTIONS)
const answers = ref(['', '', ''])
const masterPwd = ref('')
const error = ref('')
const submitting = ref(false)

onShow(load)

async function load() {
  if (!requireUnlocked()) return
  const info = await vault.getSecurityQuestions()
  enabled.value = info.enabled
  questions.value = info.questions || SECURITY_QUESTIONS
  answers.value = ['', '', '']
  masterPwd.value = ''
  error.value = ''
}

async function save() {
  error.value = ''
  if (!answers.value.every((a) => (a || '').trim())) {
    error.value = '请填写全部 3 个问题的答案'
    return
  }
  submitting.value = true
  try {
    if (enabled.value) {
      const ok = await vault.verifyPassword(masterPwd.value)
      if (!ok) {
        error.value = '当前主密码错误'
        return
      }
    }
    await vault.setSecurityQuestions(answers.value.map((a) => (a || '').trim()))
    toastSuccess(enabled.value ? '安全问题已更新' : '安全问题已设置')
    setTimeout(() => {
      uni.navigateBack().catch(() => {})
    }, 400)
  } catch (e) {
    error.value = (e && e.message) || '保存失败'
    toastError(e, '保存失败')
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <view class="page-bg sq">
    <view class="body">
      <view class="title">安全问题</view>
      <view class="subtitle">用于「忘记主密码」时重置主密码，答案仅本地加密存储。</view>

      <view v-if="enabled" class="note">已设置 3 个安全问题，修改需先验证当前主密码。</view>

      <view class="sq-card">
        <view v-for="(q, idx) in questions" :key="idx" class="sq-row">
          <text class="sq-q">{{ idx + 1 }}. {{ q }}</text>
          <input
            class="sq-input"
            v-model="answers[idx]"
            placeholder="请输入答案"
            placeholder-class="sq-placeholder"
          />
        </view>
      </view>

      <view v-if="enabled" class="master-card">
        <text class="master-label">当前主密码</text>
        <input
          class="master-input"
          :password="true"
          v-model="masterPwd"
          placeholder="请输入当前主密码以修改"
          placeholder-class="sq-placeholder"
        />
      </view>

      <text v-if="error" class="err">{{ error }}</text>

      <button class="submit-btn" :disabled="submitting" @click="save">
        {{ enabled ? '修改安全问题' : '保存安全问题' }}
      </button>

      <view class="hint">提示：安全问题安全性弱于主密码，请同时妥善保存 24 词恢复助记词。</view>
    </view>
  </view>
</template>

<style scoped lang="scss">
.page-bg {
  min-height: 100vh;
  background: #f4f4f5;
  padding: 32rpx;
  box-sizing: border-box;
}
.body {
  width: 100%;
  max-width: 686rpx;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
}
.title {
  font-size: 40rpx;
  font-weight: 700;
  color: #18191C;
  align-self: flex-start;
}
.subtitle {
  margin-top: 12rpx;
  font-size: 26rpx;
  color: #5E5E5E;
  line-height: 1.5;
  align-self: flex-start;
}
.note {
  margin-top: 24rpx;
  align-self: flex-start;
  font-size: 24rpx;
  color: #0052D9;
}
.sq-card {
  width: 100%;
  margin-top: 24rpx;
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
.sq-placeholder {
  color: #BBBBBB;
  font-size: 30rpx;
}
.master-card {
  width: 100%;
  margin-top: 24rpx;
  background: #FFFFFF;
  border-radius: 24rpx;
  padding: 24rpx 28rpx;
  box-sizing: border-box;
}
.master-label {
  display: block;
  font-size: 26rpx;
  color: #5E5E5E;
  margin-bottom: 12rpx;
}
.master-input {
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
  margin-top: 48rpx;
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
