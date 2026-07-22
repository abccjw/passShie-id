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

import { ref, computed, onUnmounted } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { vault } from '@/services/appVault.js'
import { toast, toastSuccess, toastError } from '@/utils/ui.js'

const pwd = ref('')
const showPwd = ref(false)
const error = ref('')
const biometricAvailable = ref(false)
const biometricEnabled = ref(false)
// 临时调试信息（排查生物识别按钮不显示，确认根因后移除）
const debugInfo = ref('')

// 是否具备原生指纹识别能力（plus.fingerprint）
function hasFingerprintApi() {
  return typeof plus !== 'undefined' && !!plus.fingerprint
}

// 检查设备是否支持生物识别；若用户已开启生物识别，则在进入时自动弹出识别
// suppressAuto=true（手动「立即锁定」）时只展示按钮、不自动弹出识别
function checkBiometric(suppressAuto = false) {
  // #ifdef APP-PLUS
  try {
    const lines = []
    lines.push('[lock][bio] === checkBiometric ===')
    lines.push('typeof plus = ' + (typeof plus))
    lines.push('hasFingerprintApi = ' + hasFingerprintApi())
    if (hasFingerprintApi()) {
      const fp = plus.fingerprint
      lines.push('plus.fingerprint keys = ' + (fp ? Object.keys(fp).join(',') : 'null'))
      // 设备支持指纹（isSupport）即视为可用；不再硬卡 isEnrolledFingerprints ——
      // 该 API 在部分调试基座/真机上会误报 false，导致可用设备被错误隐藏按钮。
      // 若实际未录入指纹，authenticate() 会以错误码 3（未录入）优雅提示，不会崩。
      let supportOk = true
      let enrolledReal = 'n/a'
      try {
        supportOk = typeof fp.isSupport !== 'function' ? true : fp.isSupport()
        lines.push('isSupport() = ' + supportOk)
      } catch (e) { lines.push('isSupport() EXC: ' + e.message); supportOk = true }
      try {
        enrolledReal = typeof fp.isEnrolledFingerprints !== 'function' ? '(no api)' : fp.isEnrolledFingerprints()
        lines.push('isEnrolledFingerprints() = ' + enrolledReal)
      } catch (e) { lines.push('isEnrolledFingerprints() EXC: ' + e.message) }
      // 关键：只依赖 hasFingerprintApi && isSupport 来决定按钮是否可见
      biometricAvailable.value = hasFingerprintApi() && supportOk
    } else {
      biometricAvailable.value = false
    }
    biometricEnabled.value = isBiometricEnabled()
    const showButton = biometricAvailable.value && biometricEnabled.value
    lines.push('biometricAvailable = ' + biometricAvailable.value)
    lines.push('biometricEnabled = ' + biometricEnabled.value)
    lines.push('showButton = ' + showButton)
    const dbg = lines.join('\n')
    debugInfo.value = dbg
    console.log(dbg)
    if (biometricAvailable.value && biometricEnabled.value && !suppressAuto) {
      useBiometric()
    }
  } catch (e) {
    biometricAvailable.value = false
    biometricEnabled.value = false
    const msg = '[lock][bio] checkBiometric EXC: ' + (e && e.message)
    debugInfo.value = msg
    console.error(msg)
  }
  // #endif
}

// 是否已开启生物识别（设置开关 + 本地凭据均已就绪）
function isBiometricEnabled() {
  // #ifdef APP-PLUS
  try {
    const settings = vault.getSettingsSync()
    const enabled = !!(settings && settings.biometricEnabled)
    const hasCred = !!uni.getStorageSync('pm_biometric_encrypted')
    return enabled && hasCred
  } catch (e) {
    return false
  }
  // #endif
  // #ifndef APP-PLUS
  return false
  // #endif
}

onShow(() => {
  pwd.value = ''
  showPwd.value = false
  error.value = ''
  // 手动「立即锁定」场景：本次不自动弹生物识别，但生物识别按钮仍展示，供用户手动触发
  const suppressAuto = vault.suppressBiometricOnce
  if (suppressAuto) {
    vault.suppressBiometricOnce = false
  }
  checkBiometric(suppressAuto)
})

async function unlock() {
  error.value = ''
  if (!pwd.value) {
    error.value = '请输入主密码'
    return
  }
  try {
    await vault.unlock(pwd.value)
    uni.reLaunch({ url: '/pages/vault/vault' })
  } catch (e) {
    console.error('[lock] unlock => 失败:', e.message)
    error.value = e.message
  }
}

const resetVisible = ref(false)
const resetCountdown = ref(10)
let resetTimer = null

function clearResetTimer() {
  if (resetTimer) {
    clearInterval(resetTimer)
    resetTimer = null
  }
}

function askReset() {
  resetVisible.value = true
  clearResetTimer()
  resetCountdown.value = 10
  resetTimer = setInterval(() => {
    resetCountdown.value -= 1
    if (resetCountdown.value <= 0) {
      clearResetTimer()
    }
  }, 1000)
}

const resetConfirmDisabled = computed(() => resetCountdown.value > 0)

function confirmReset() {
  if (resetConfirmDisabled.value) return
  clearResetTimer()
  resetVisible.value = false
  try {
    uni.removeStorageSync('pm_vault.auth')
    uni.removeStorageSync('pm_vault.entries')
    uni.removeStorageSync('pm_vault.categories')
    uni.removeStorageSync('pm_vault.tags')
    uni.removeStorageSync('pm_vault.settings')
    uni.removeStorageSync('pm_biometric_encrypted')
  } catch (e) {
    // 忽略
  }
  uni.reLaunch({ url: '/pages/setup/setup' })
}
function closeReset() {
  clearResetTimer()
  resetVisible.value = false
}

onUnmounted(clearResetTimer)


let bioWaiting = null

function closeBioWaiting() {
  if (bioWaiting) {
    try {
      bioWaiting.close()
    } catch (e) {}
    bioWaiting = null
  }
}

function useBiometric() {
  // #ifdef APP-PLUS
  if (!hasFingerprintApi() || !biometricAvailable.value) {
    toast('当前设备不支持生物识别')
    return
  }
  if (!isBiometricEnabled()) {
    toast('请先在「我的」中开启生物识别')
    return
  }
  const fp = plus.fingerprint
  fp.authenticate(onBioSuccess, onBioError, {
    message: '使用生物识别解锁保险库',
  })
  // Android 端无系统指纹 UI，需自定义等待框，并提供关闭入口（关闭即取消识别，退回主密码）
  if (plus.os.name === 'Android') {
    bioWaiting = plus.nativeUI.showWaiting('请验证指纹', { padlock: true })
    bioWaiting.onclose = () => {
      bioWaiting = null
      try {
        fp.cancel()
      } catch (e) {}
    }
  }
  // #endif
  // #ifndef APP-PLUS
  toast('仅 App 端支持生物识别')
  // #endif
}

function onBioSuccess() {
  closeBioWaiting()
  tryBiometricUnlock()
}

function onBioError(e) {
  closeBioWaiting()
  const code = e && e.code
  // 调试：把认证失败的错误码回显到面板，便于排查
  debugInfo.value += '\n[bio][error] code=' + code + ' msg=' + ((e && (e.message || e.errMsg)) || '')
  console.error('[lock][bio] authenticate error code=' + code + ' msg=' + ((e && (e.message || e.errMsg)) || ''))
  // 用户取消（返回/关闭等待框）：静默，退回主密码输入
  if (code === 6) return
  // 指纹不匹配：可重试
  if (code === 4) {
    toast('指纹不匹配，请重试')
    return
  }
  // 失败次数超限：系统会临时锁定，引导用主密码
  if (code === 5) {
    toast('指纹验证次数超限，请使用主密码解锁')
    return
  }
  // 设备未设置锁屏密码
  if (code === 2) {
    toast('设备未设置锁屏密码，无法使用生物识别')
    return
  }
  // 未录入指纹
  if (code === 3) {
    toast('未录入指纹，请先在系统设置中录入')
    return
  }
  toast('生物识别不可用，请使用主密码解锁')
}

async function tryBiometricUnlock() {
  try {
    const encryptedPwd = uni.getStorageSync('pm_biometric_encrypted')
    if (!encryptedPwd) {
      toast('请先在设置中开启生物识别')
      return
    }
    const password = encryptedPwd
    await vault.unlock(password)
    uni.reLaunch({ url: '/pages/vault/vault' })
  } catch (e) {
    console.error('[lock] tryBiometricUnlock => 解锁失败:', e.message)
    toast('生物识别解锁失败，请输入主密码')
  }
}
</script>

<template>
  <view class="page-bg lock">
    <view class="lock-body">
      <!-- 锁标 -->
      <view class="logo-wrap">
        <view class="logo-circle">
          <t-icon name="lock-on" size="48rpx" color="#0052D9" />
        </view>
      </view>

      <!-- 标题 -->
      <view class="title">解锁保险库</view>
      <view class="subtitle">请输入主密码以解锁保险库</view>

      <!-- 密码输入卡片 -->
      <view class="input-card">
        <view class="input-row">
          <input
            class="pwd-input"
            :password="!showPwd"
            v-model="pwd"
            placeholder="请输入主密码"
            placeholder-class="pwd-placeholder"
            @confirm="unlock"
          />
          <view class="eye-btn" @click.stop="showPwd = !showPwd">
            <t-icon :name="showPwd ? 'browse' : 'browse-off'" size="40rpx" color="#18191C" />
          </view>
        </view>
      </view>

      <text v-if="error" class="err">{{ error }}</text>

      <!-- 解锁按钮 -->
      <button class="unlock-btn" @click="unlock">解锁</button>

      <!-- 生物识别解锁按钮：仅在设备支持且用户已开启时显示 -->
      <t-button
        v-if="biometricAvailable && biometricEnabled"
        theme="default"
        block
        size="large"
        class="biometric-btn"
        @click="useBiometric"
      >
        <t-icon name="fingerprint" size="36rpx" style="margin-right: 8rpx;" />
        使用生物识别
      </t-button>

      <!-- 辅助操作 -->
      <view class="actions">
        <text class="action-text reset" @click="askReset">重置保险库</text>
      </view>

      <!-- 底部提示 -->
      <view class="hint">主密码遗忘后不可找回，请妥善保存加密导出或恢复短语</view>

      <!-- 临时调试面板：排查生物识别按钮不显示（确认根因后移除） -->
      <view v-if="debugInfo" class="debug-panel">
        <text class="debug-text">{{ debugInfo }}</text>
      </view>

      <t-dialog
        :visible="resetVisible"
        title="重置保险库"
        content="将清除所有本地数据并重新设置主密码。此操作不可恢复，确定继续？"
        :confirm-btn="resetConfirmDisabled
          ? { content: `重置（${resetCountdown}）`, theme: 'danger', disabled: true }
          : { content: '重置', theme: 'danger' }"
        cancel-btn="取消"
        @confirm="confirmReset"
        @cancel="closeReset"
        @close="closeReset"
      />
    </view>
  </view>
</template>

<style scoped lang="scss">
.lock {
  min-height: 100vh;
  background: #F3F3F3;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 160rpx 32rpx 60rpx;
  box-sizing: border-box;
}
.lock-body {
  width: 100%;
  max-width: 686rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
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

.err {
  align-self: flex-start;
  margin-top: 20rpx;
  padding-left: 8rpx;
  font-size: 26rpx;
  color: #D54941;
  line-height: 1.4;
}

.unlock-btn {
  width: 100%;
  margin-top: 80rpx;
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
.unlock-btn::after {
  border: none;
}
.unlock-btn[disabled] {
  opacity: 0.6;
}

.biometric-btn {
  width: 100%;
  margin-top: 24rpx;
  height: 96rpx;
  border-radius: 16rpx;
}
.biometric-btn :deep(.t-button) {
  height: 96rpx;
  border-radius: 16rpx;
  font-size: 32rpx;
  font-weight: 600;
}
.biometric-btn :deep(.t-button__text) {
  display: flex;
  align-items: center;
  justify-content: center;
}

.actions {
  margin-top: 48rpx;
  display: flex;
  align-items: center;
  gap: 48rpx;
}
.action-text {
  font-size: 28rpx;
  color: #5E5E5E;
}
.action-text.reset {
  color: #0052D9;
}

.hint {
  margin-top: auto;
  padding-top: 60rpx;
  font-size: 24rpx;
  color: #999999;
  text-align: center;
  line-height: 1.5;
}

.debug-panel {
  position: fixed;
  left: 16rpx;
  right: 16rpx;
  bottom: 16rpx;
  max-height: 360rpx;
  overflow-y: auto;
  background: rgba(0, 0, 0, 0.82);
  color: #4ee24e;
  font-size: 20rpx;
  line-height: 1.5;
  padding: 16rpx 20rpx;
  border-radius: 12rpx;
  z-index: 9999;
  white-space: pre-wrap;
  word-break: break-all;
}
.debug-text {
  font-family: monospace;
}
</style>
