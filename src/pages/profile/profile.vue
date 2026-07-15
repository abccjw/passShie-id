<script setup>
import { ref, onMounted } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { vault } from '@/services/appVault.js'
import { requireUnlocked } from '@/utils/guard.js'
import { enableBiometric, disableBiometric } from '@/utils/biometric.js'

const deviceName = ref('')
const entryCount = ref(0)
const settings = ref({})

onMounted(load)
onShow(load)
async function load() {
  if (!requireUnlocked()) return
  const info = await vault.getDeviceInfo()
  deviceName.value = info.deviceName || '本机'
  entryCount.value = (await vault.listEntries()).length
  settings.value = await vault.getSettings()
}

function lockNow() {
  vault.lock()
  uni.reLaunch({ url: '/pages/lock/lock' })
}
function go(url) {
  uni.navigateTo({ url })
}

async function onBiometricChange(c) {
  console.log('[profile] onBiometricChange =>', c.value)
  if (c.value) {
    const { ok } = await enableBiometric()
    if (ok) settings.value = { ...settings.value, biometricEnabled: true }
  } else {
    await disableBiometric()
    settings.value = { ...settings.value, biometricEnabled: false }
  }
}
</script>

<template>
  <view class="page-bg profile">
    <view class="card me">
      <t-avatar icon="lock-on" size="large" shape="round" />
      <view>
        <view class="name">{{ deviceName }}</view>
        <view class="sub">{{ entryCount }} 条保险库记录</view>
      </view>
    </view>

    <view class="card">
      <t-cell title="安全设置" left-icon="lock-on" :arrow="true" @click="go('/pages/security/security')" />
      <!-- 备份与恢复页面暂时屏蔽，待功能完善后恢复 -->
      <!-- <t-cell title="备份与恢复" left-icon="verify" :arrow="true" @click="go('/pages/backup/backup')" /> -->
      <t-cell title="密码健康" left-icon="heart" :arrow="true" @click="go('/pages/health/health')" />
      <t-cell title="分类管理" left-icon="app" :arrow="true" @click="go('/pages/categories/categories')" />
      <t-cell title="标签管理" left-icon="usergroup" :arrow="true" @click="go('/pages/tags/tags')" />
      <t-cell title="回收站" left-icon="delete" :arrow="true" @click="go('/pages/trash/trash')" />
    </view>

    <view class="card">
      <t-cell title="云端同步" left-icon="cloud">
        <template #note><t-switch :value="settings.cloudSyncEnabled" @change="(c)=>vault.updateSettings({cloudSyncEnabled:c.value})" /></template>
      </t-cell>
      <t-cell title="生物识别解锁" left-icon="fingerprint">
        <template #note><t-switch :value="settings.biometricEnabled" @change="onBiometricChange" /></template>
      </t-cell>
      <t-cell title="解锁验证 (2FA)" left-icon="verify">
        <template #note><t-switch :value="settings.totpUnlockEnabled" @change="(c)=>vault.updateSettings({totpUnlockEnabled:c.value})" /></template>
      </t-cell>
    </view>

    <t-button theme="default" size="large" block @click="lockNow">锁定保险库</t-button>
  </view>
</template>

<style scoped lang="scss">
.profile { padding: 24rpx; }
.me { display: flex; align-items: center; gap: 24rpx; padding: 36rpx; margin-bottom: 24rpx; }
.name { font-size: 36rpx; font-weight: 800; }
.sub { color: var(--text-2); font-size: 24rpx; margin-top: 6rpx; }
.card { margin-bottom: 24rpx; }
</style>
