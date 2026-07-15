<script setup>
import { ref, onMounted } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { vault } from '@/services/appVault.js'
import { requireUnlocked } from '@/utils/guard.js'
import { enableBiometric, disableBiometric } from '@/utils/biometric.js'

const s = ref({})
onMounted(load)
onShow(load)
async function load() {
  if (!requireUnlocked()) return
  s.value = await vault.getSettings()
}
async function toggle(key, val) {
  if (key === 'biometricEnabled') {
    if (val) {
      const { ok } = await enableBiometric()
      if (ok) s.value = { ...s.value, biometricEnabled: true }
    } else {
      await disableBiometric()
      s.value = { ...s.value, biometricEnabled: false }
    }
    return
  }
  await vault.updateSettings({ [key]: val })
  s.value = { ...s.value, [key]: val }
}
function go(url) {
  uni.navigateTo({ url })
}
</script>

<template>
  <view class="page-bg settings">
    <view class="card">
      <t-cell title="安全设置" left-icon="lock-on" :arrow="true" @click="go('/pages/security/security')" />
      <!-- 备份与恢复页面暂时屏蔽，待功能完善后恢复 -->
      <!-- <t-cell title="备份与恢复" left-icon="verify" :arrow="true" @click="go('/pages/backup/backup')" /> -->
      <t-cell title="分类管理" left-icon="app" :arrow="true" @click="go('/pages/categories/categories')" />
      <t-cell title="标签管理" left-icon="usergroup" :arrow="true" @click="go('/pages/tags/tags')" />
      <t-cell title="回收站" left-icon="delete" :arrow="true" @click="go('/pages/trash/trash')" />
    </view>

    <view class="card">
      <t-cell title="云端同步" left-icon="cloud">
        <template #note><t-switch :value="s.cloudSyncEnabled" @change="(c)=>toggle('cloudSyncEnabled', c.value)" /></template>
      </t-cell>
      <t-cell title="生物识别解锁" left-icon="fingerprint">
        <template #note><t-switch :value="s.biometricEnabled" @change="(c)=>toggle('biometricEnabled', c.value)" /></template>
      </t-cell>
      <t-cell title="解锁验证 (2FA)" left-icon="verify">
        <template #note><t-switch :value="s.totpUnlockEnabled" @change="(c)=>toggle('totpUnlockEnabled', c.value)" /></template>
      </t-cell>
    </view>

    <view class="card">
      <t-cell title="密码健康" left-icon="heart" :arrow="true" @click="go('/pages/health/health')" />
      <t-cell title="关于与隐私政策" left-icon="info-circle" :arrow="true" @click="go('/pages/settings/settings')" />
    </view>
  </view>
</template>

<style scoped lang="scss">
.settings { padding: 24rpx; }
.card { margin-bottom: 24rpx; }
</style>
