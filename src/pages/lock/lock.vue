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
import { dbg, dbgErr } from '@/utils/debug.js'
import { safeRelaunch } from '@/utils/guard.js'
import { secureStore } from '@/utils/secureStore.js'

const pwd = ref('')
const showPwd = ref(false)
const error = ref('')
const biometricAvailable = ref(false)
const biometricEnabled = ref(false)
const sqEnabled = ref(false)

// 是否具备原生指纹识别能力（plus.fingerprint）
// 仅做安全属性检测，不调用任何原生方法 ——
// HBuilder 在未勾选 Fingerprint 模块的基座/APK 上，会先创建一个空的 plus.fingerprint 代理对象，
// 此时 `!!plus.fingerprint` 仍返回 true，但只要调用该对象上的任何方法（isSupport / isEnrolledFingerprints /
// authenticate / cancel 等），就会弹出"打包时未添加 fingerprint 模块"原生弹窗，且该弹窗由原生层抛出，
// JS try/catch 接不住。因此本检测只能访问属性，绝不能调用方法。
function hasFingerprintApi() {
  try {
    if (typeof plus === 'undefined' || !plus.fingerprint) return false
    // 进一步用 typeof 检测方法是否存在，不实际调用，避免触发原生错误弹窗
    if (typeof plus.fingerprint.isSupport !== 'function') return false
    return true
  } catch (_) {
    return false
  }
}

// 检查设备是否支持生物识别；若用户已开启生物识别，则在进入时自动弹出识别
// suppressAuto=true（手动「立即锁定」）时只展示按钮、不自动弹出识别
function checkBiometric(suppressAuto = false) {
  // #ifdef APP-PLUS
  try {
    dbg('[lock][bio] === checkBiometric ===')
    // 关键：此处不再调用 fp.isSupport() / fp.isEnrolledFingerprints() 等原生方法。
    // HBuilder 在未勾选 Fingerprint 模块时仍会创建 plus.fingerprint 代理对象，
    // 但调用其方法会弹出"打包时未添加 fingerprint 模块"原生错误弹窗（try/catch 接不住）。
    // 仅靠 hasFingerprintApi() 安全检测：模块缺失时一律返回 false，跳过一切原生交互。
    const apiOk = hasFingerprintApi()
    dbg('[lock][bio] hasFingerprintApi =', apiOk)
    biometricAvailable.value = apiOk
    biometricEnabled.value = isBiometricEnabled()
    dbg('[lock][bio] biometricAvailable =', biometricAvailable.value, 'biometricEnabled =', biometricEnabled.value)
    if (biometricAvailable.value && biometricEnabled.value && !suppressAuto) {
      useBiometric()
    }
  } catch (e) {
    biometricAvailable.value = false
    biometricEnabled.value = false
    dbgErr('[lock][bio] checkBiometric EXC:', e && e.message)
  }
  // #endif
}

// 是否已开启生物识别（设置开关 + 本地凭据均已就绪）
function isBiometricEnabled() {
  // #ifdef APP-PLUS
  try {
    const settings = vault.getSettingsSync()
    const enabled = !!(settings && settings.biometricEnabled)
    const hasCred = secureStore.hasItemSync('masterPwd')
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
  // 未初始化（首次安装 / 卸载重装后本地保险库数据被清除）：直接跳初始化向导，
  // 否则会卡在「解锁保险库」页——用户没有主密码，输入任何内容都会报「保险库未初始化」且无法进入设置页。
  // 与受保护页 requireUnlocked 的未初始化分支保持一致（F-16）。
  if (!vault.isInitializedSync()) {
    safeRelaunch('/pages/setup/setup')
    return
  }
  // 是否已设置安全问题：决定「忘记主密码？」入口是否展示
  sqEnabled.value = vault.hasSecurityQuestionsSync()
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
  // 兜底：若未初始化（理论上 onShow 已拦截，但若在跳转间隙输入）则引导去设置主密码
  if (!vault.isInitializedSync()) {
    error.value = '保险库尚未初始化，请先设置主密码'
    safeRelaunch('/pages/setup/setup')
    return
  }
  try {
    await vault.unlock(pwd.value)
    uni.reLaunch({ url: '/pages/vault/vault' })
  } catch (e) {
    dbgErr('[lock] unlock => 失败:', e.message)
    // P4：失败擦除策略触发后，跳转 setup 页并明确提示（不可恢复！）
    if (e && e.wiped) {
      uni.showModal({
        title: '保险库已擦除',
        content: '主密码错误次数过多，保险库已被擦除。请重新设置。',
        showCancel: false,
        confirmText: '我知道了',
        success: () => {
          safeRelaunch('/pages/setup/setup')
        },
      })
      return
    }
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
  } catch (e) {
    // 忽略
  }
  // secureStore 同步清掉所有加密片段/密文 + 兼容旧 pm_biometric_encrypted
  secureStore.clearAll().catch((e) => dbgErr('[lock] clearAll 失败', e && e.message))
}
function closeReset() {
  clearResetTimer()
  resetVisible.value = false
}

function goReset() {
  uni.navigateTo({ url: '/pages/reset/reset' })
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
  dbgErr('[lock][bio] authenticate error code=' + code + ' msg=' + ((e && (e.message || e.errMsg)) || ''))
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
    // 从 secureStore 还原主密码（AES-GCM 解密 + 校验 vault 绑定）
    const password = await secureStore.getItem('masterPwd')
    if (!password) {
      toast('请先在设置中开启生物识别')
      return
    }
    // password 上面已 await 拿到
    await vault.unlock(password)
    uni.reLaunch({ url: '/pages/vault/vault' })
  } catch (e) {
    dbgErr('[lock] tryBiometricUnlock => 解锁失败:', e.message)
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
        <text v-if="sqEnabled" class="action-text sq" @click="goReset">忘记主密码？</text>
        <text class="action-text reset" @click="askReset">重置保险库</text>
      </view>

      <!-- 底部提示 -->
      <view class="hint">主密码遗忘后不可找回，请牢记密码并定期备份</view>

      <t-dialog
        :visible="resetVisible"
        title="重置保险库"
        content="将清除所有本地数据并重新设置主密码。此操作不可恢复，确定继续？"
        :confirm-btn="{ content: resetCountdown > 0 ? `重置（${resetCountdown}）` : '重置', theme: 'danger' }"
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
.action-text.sq {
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
</style>
