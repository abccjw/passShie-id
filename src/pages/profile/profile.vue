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
 * 「我的」页（受保护页面）
 *  - 聚合生物识别开关（弹窗二次确认主密码）、修改主密码入口、密码审计、备份、意见反馈等。
 *  - 纯本地单设备应用，无云同步。
 */
import { ref, computed, watch, onMounted } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { vault } from '@/services/appVault.js'
import { requireUnlocked, relaunchToLock } from '@/utils/guard.js'
import { enableBiometric, disableBiometric } from '@/utils/biometric.js'
import BiometricEnableDialog from '@/components/biometric-enable-dialog.vue'
import { goBack } from '@/utils/nav.js'
import { useStatusBarHeight } from '@/utils/ui.js'

const settings = ref({})
const { statusBarHeight } = useStatusBarHeight()
const biometricDialogVisible = ref(false)

// F-17 修复：t-switch 是乐观更新（change 触发即变视觉），必须用一个独立的 ref
// 完全受控，否则密码错/取消时开关会视觉残留为 ON 状态。
const biometricSwitchChecked = ref(false)
watch(
  () => settings.value.biometricEnabled,
  (v) => { biometricSwitchChecked.value = !!v },
  { immediate: true }
)

onMounted(load)
onShow(load)

async function load() {
  if (!requireUnlocked()) return
  settings.value = await vault.getSettings()
}

function go(url) {
  uni.navigateTo({ url })
}

function onBiometricChange(e) {
  const want = e.value
  // 关键：t-switch 在 change 触发时已乐观更新视觉，这里立即回滚到真实状态，
  // 弹窗 confirm 成功后再切到 ON。
  biometricSwitchChecked.value = !!settings.value.biometricEnabled
  if (want) {
    biometricDialogVisible.value = true
  } else {
    // 关闭生物识别：直接关，无需二次验证
    biometricSwitchChecked.value = false
    disableBiometric().then(() => {
      settings.value = { ...settings.value, biometricEnabled: false }
    })
  }
}

function onBiometricConfirm(password) {
  enableBiometric(password).then(({ ok }) => {
    if (ok) {
      settings.value = { ...settings.value, biometricEnabled: true }
      // watch 会同步把 biometricSwitchChecked 推到 true
    } else {
      // 密码错误/空：显式回滚 t-switch 视觉
      biometricSwitchChecked.value = false
    }
  })
}

function onBiometricCancel() {
  // 用户取消：显式回滚 t-switch 视觉
  biometricSwitchChecked.value = false
}

function lockNow() {
  vault.lockAndStayOnPassword()
  relaunchToLock()
}
</script>

<template>
  <view class="page-bg profile">
    <view class="nav-bar" :style="{ paddingTop: statusBarHeight + 'px' }">
      <view class="nav-bar-inner">
        <view class="nav-btn" @click="goBack">
          <t-icon name="chevron-left" size="44rpx" color="#18191C" />
        </view>
        <view class="nav-title">设置</view>
        <view class="nav-btn" />
      </view>
    </view>

    <view class="group">
      <view class="group-title">安全设置</view>
      <view class="card">
        <t-cell
          title="生物识别解锁"
          :left-icon="{ name: 'fingerprint', color: '#0052D9', size: '40rpx' }"
        >
          <template #note>
            <t-switch
              :value="biometricSwitchChecked"
              custom-style="--td-brand-color: #0052D9; --td-brand-color-active: #0048C0;"
              @change="onBiometricChange"
            />
          </template>
        </t-cell>
        <!-- 二次认证 (2FA) 暂时隐藏（功能保留，需要时去掉 v-if 即可） -->
        <t-cell
          v-if="false"
          title="二次认证 (2FA)"
          :left-icon="{ name: 'secured', color: '#0052D9', size: '40rpx' }"
          :arrow="true"
          @click="go('/pages/settings/2fa')"
        />
        <t-cell
          title="锁定与防暴"
          :left-icon="{ name: 'lock-on', color: '#0052D9', size: '40rpx' }"
          :arrow="true"
          @click="go('/pages/security/security')"
        />
        <t-cell
          title="修改主密码"
          :left-icon="{ name: 'key', color: '#0052D9', size: '40rpx' }"
          :arrow="true"
          @click="go('/pages/settings/changeMasterPassword')"
        />
      </view>
    </view>

    <view class="group">
      <view class="group-title">审计</view>
      <view class="card">
        <t-cell
          title="密码审计"
          :left-icon="{ name: 'verified', color: '#0052D9', size: '40rpx' }"
          :arrow="true"
          @click="go('/pages/health/health')"
        />
        <t-cell
          title="本地审计日志"
          :left-icon="{ name: 'file', color: '#0052D9', size: '40rpx' }"
          :arrow="true"
          @click="go('/pages/audit-log/audit-log')"
        />
      </view>
    </view>

    <!-- 备份：暂时隐藏（导入导出在 5+ Runtime + Android 15 + targetSdkVersion≥29 下无法工作；
         唯一长期解是将 manifest.json 的 distribute.android.targetSdkVersion 降级到 28，
         之后去掉 v-if="false" 即可恢复整个「备份」分组） -->
    <view v-if="false" class="group">
      <view class="group-title">备份</view>
      <view class="card">
        <t-cell
          title="加密导出 (备份)"
          :left-icon="{ name: 'download', color: '#18191C', size: '40rpx' }"
          :arrow="true"
          @click="go('/pages/backup/backup')"
        />
      </view>
    </view>

    <view class="group">
      <view class="group-title">支持</view>
      <view class="card">
        <t-cell
          title="意见反馈"
          :left-icon="{ name: 'mail', color: '#0052D9', size: '40rpx' }"
          :arrow="true"
          @click="go('/pages/settings/feedback')"
        />
      </view>
    </view>

    <view class="lock-now-wrap">
      <t-button theme="danger" block size="large" @click="lockNow">
        <t-icon name="lock-on" size="36rpx" style="margin-right: 8rpx;" />
        立即锁定
      </t-button>
    </view>

    <biometric-enable-dialog
      v-model:visible="biometricDialogVisible"
      @confirm="onBiometricConfirm"
      @cancel="onBiometricCancel"
    />
  </view>
</template>

<style scoped lang="scss">
.profile {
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
.nav-title {
  flex: 1;
  text-align: center;
  font-size: 34rpx;
  font-weight: 600;
  color: #18191C;
}
.group {
  margin-bottom: 24rpx;
}
.group-title {
  font-size: 26rpx;
  color: #8a8f99;
  padding: 16rpx 8rpx 12rpx;
}
.card {
  padding: 8rpx 0;
}
.lock-now-wrap {
  margin-top: 40rpx;
  padding: 0 8rpx;
}
.lock-now-wrap :deep(.t-button) {
  display: flex;
  align-items: center;
  justify-content: center;
}
</style>
