<script setup>
import { ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { vault } from '@/services/appVault.js'

const pwd = ref('')
const showPwd = ref(false)
const error = ref('')
const biometricAvailable = ref(false)

// 检查设备是否支持生物识别
function checkBiometric() {
  // #ifdef APP-PLUS
  try {
    if (uni.checkIsSupportSoterAuthentication) {
      uni.checkIsSupportSoterAuthentication({
        success(res) {
          biometricAvailable.value = !!(res.supportMode && res.supportMode.length > 0)
        },
        fail() {
          biometricAvailable.value = false
        },
      })
    }
  } catch (e) {
    biometricAvailable.value = false
  }
  // #endif
}

onShow(() => {
  checkBiometric()
  pwd.value = ''
  showPwd.value = false
  error.value = ''
})

async function unlock() {
  error.value = ''
  if (!pwd.value) {
    error.value = '请输入主密码'
    return
  }
  console.log('[lock] unlock => 尝试解锁, pwLen=', pwd.value.length)
  try {
    await vault.unlock(pwd.value)
    console.log('[lock] unlock => 解锁成功')
    uni.reLaunch({ url: '/pages/vault/vault' })
  } catch (e) {
    console.error('[lock] unlock => 失败:', e.message)
    error.value = e.message
  }
}

function resetVault() {
  uni.showModal({
    title: '重置保险库',
    content: '将清除所有本地数据并重新设置主密码。此操作不可恢复，确定继续？',
    confirmText: '重置',
    confirmColor: '#dc2626',
    success: (res) => {
      if (res.confirm) {
        try {
          uni.removeStorageSync('pm_vault.auth')
          uni.removeStorageSync('pm_vault.entries')
          uni.removeStorageSync('pm_vault.categories')
          uni.removeStorageSync('pm_vault.tags')
          uni.removeStorageSync('pm_vault.settings')
          uni.removeStorageSync('pm_vault.syncMeta')
          uni.removeStorageSync('pm_biometric_encrypted')
        } catch (e) {
          // 忽略
        }
        uni.reLaunch({ url: '/pages/setup/setup' })
      }
    },
  })
}

function useBiometric() {
  // #ifdef APP-PLUS
  if (!biometricAvailable.value) {
    uni.showToast({ title: '当前设备不支持生物识别', icon: 'none' })
    return
  }
  uni.startSoterAuthentication({
    requestAuthModes: ['fingerPrint'],
    challenge: String(Date.now()),
    authContent: '使用指纹解锁保险库',
    success(soterRes) {
      if (soterRes.errCode === 0) {
        tryBiometricUnlock()
      } else {
        uni.showToast({ title: '验证失败', icon: 'none' })
      }
    },
    fail() {
      // 用户取消或验证失败，静默处理
    },
  })
  // #endif
  // #ifndef APP-PLUS
  uni.showToast({ title: '仅 App 端支持生物识别', icon: 'none' })
  // #endif
}

async function tryBiometricUnlock() {
  try {
    const encryptedPwd = uni.getStorageSync('pm_biometric_encrypted')
    console.log('[lock] tryBiometricUnlock => pm_biometric_encrypted exists=', !!encryptedPwd, 'len=', encryptedPwd ? encryptedPwd.length : 0)
    if (!encryptedPwd) {
      uni.showToast({ title: '请先在设置中开启生物识别', icon: 'none' })
      return
    }
    const password = encryptedPwd
    await vault.unlock(password)
    console.log('[lock] tryBiometricUnlock => 解锁成功')
    uni.reLaunch({ url: '/pages/vault/vault' })
  } catch (e) {
    console.error('[lock] tryBiometricUnlock => 解锁失败:', e.message)
    uni.showToast({ title: '生物识别解锁失败，请输入主密码', icon: 'none' })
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

      <!-- 辅助操作 -->
      <view class="actions">
        <text v-if="biometricAvailable" class="action-text" @click="useBiometric">使用生物识别</text>
        <text class="action-text reset" @click="resetVault">重置保险库</text>
      </view>

      <!-- 底部提示 -->
      <view class="hint">主密码遗忘后不可找回，请妥善保存加密导出或恢复短语</view>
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
</style>
