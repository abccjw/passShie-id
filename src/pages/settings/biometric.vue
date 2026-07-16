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
 * 生物识别设置页（受保护页面）
 *  - 切换生物识别开关：开启时弹窗二次确认主密码（enableBiometric 校验并落库），关闭时清空本地凭据。
 */
import { ref, onMounted } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { vault } from '@/services/appVault.js'
import { requireUnlocked } from '@/utils/guard.js'
import { enableBiometric, disableBiometric } from '@/utils/biometric.js'
import BiometricEnableDialog from '@/components/biometric-enable-dialog.vue'

const s = ref({})
const statusBarHeight = ref(0)
const biometricDialogVisible = ref(false)

onMounted(load)
onShow(load)
async function load() {
  if (!requireUnlocked()) return
  s.value = await vault.getSettings()
  const sys = uni.getSystemInfoSync()
  statusBarHeight.value = sys.statusBarHeight || 0
}

async function onBiometricChange(e) {
  const val = e.value
  if (val) {
    biometricDialogVisible.value = true
  } else {
    await disableBiometric()
    s.value = { ...s.value, biometricEnabled: false }
  }
}

function onBiometricConfirm(password) {
  enableBiometric(password).then(({ ok }) => {
    if (ok) s.value = { ...s.value, biometricEnabled: true }
  })
}

function onBiometricCancel() {
  // 用户取消，保持关闭
}

function goBack() {
  uni.navigateBack()
}
</script>

<template>
  <view class="page-bg sub-page">
    <view class="nav-bar" :style="{ paddingTop: statusBarHeight + 'px' }">
      <view class="nav-bar-inner">
        <view class="nav-btn" @click="goBack">
          <t-icon name="chevron-left" size="44rpx" color="#18191C" />
        </view>
        <view class="nav-title">生物识别解锁</view>
        <view class="nav-btn" />
      </view>
    </view>

    <view class="card">
      <view class="setting-row">
        <view class="row-icon">
          <t-icon name="fingerprint" size="40rpx" color="#0052D9" />
        </view>
        <text class="row-title">生物识别解锁</text>
        <t-switch :value="s.biometricEnabled" @change="onBiometricChange" />
      </view>
    </view>

    <view class="hint">开启后，进入锁屏页将自动弹出指纹/面容识别，用户取消后可输入主密码解锁。</view>

    <biometric-enable-dialog
      v-model:visible="biometricDialogVisible"
      @confirm="onBiometricConfirm"
      @cancel="onBiometricCancel"
    />
  </view>
</template>

<style scoped lang="scss">
.sub-page { min-height: 100vh; background: #F5F5F5; padding: 0 24rpx 60rpx; box-sizing: border-box; }
.nav-bar { position: sticky; top: 0; left: 0; right: 0; z-index: 100; background: #F5F5F5; }
.nav-bar-inner { height: 88rpx; display: flex; align-items: center; justify-content: space-between; padding: 0 12rpx 0 4rpx; }
.nav-btn { width: 80rpx; height: 88rpx; display: flex; align-items: center; justify-content: center; }
.nav-title { flex: 1; text-align: center; font-size: 34rpx; font-weight: 600; color: #18191C; }

.card { margin-top: 24rpx; background: #FFFFFF; border-radius: 24rpx; box-shadow: 0 2rpx 12rpx rgba(0, 0, 0, 0.04); padding: 8rpx 28rpx; }
.setting-row { display: flex; align-items: center; padding: 28rpx 0; }
.row-icon { width: 56rpx; height: 56rpx; display: flex; align-items: center; justify-content: center; margin-right: 20rpx; }
.row-title { flex: 1; font-size: 30rpx; color: #18191C; }

.hint { margin-top: 24rpx; padding: 0 8rpx; font-size: 26rpx; color: #999999; line-height: 1.5; }
</style>
