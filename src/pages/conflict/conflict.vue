<script setup>
import { ref } from 'vue'
import { resolveEntryConflict } from '@/core/versionResolver.js'

// 演示数据：同 version 两端各自修改（极端并发场景，PRD §5.18）
const local = ref({
  id: 'e1',
  title: 'GitHub',
  version: 5,
  updatedAt: '2026-07-08T10:00:00',
  deviceId: 'dev-A',
  deviceName: '我的小米手机',
})
const remote = ref({
  id: 'e1',
  title: 'GitHub（改名）',
  version: 5,
  updatedAt: '2026-07-08T11:30:00',
  deviceId: 'dev-B',
  deviceName: '我的旧手机',
})
const auto = ref(null)
const resolved = ref('')

function computeAuto() {
  const r = resolveEntryConflict(local.value, remote.value)
  auto.value = r
  resolved.value = `自动（last-write-win）：${r.reason} → 保留「${r.winner.deviceName}」版本`
}
function manual(which) {
  if (which === 'auto') {
    resolved.value = `自动（last-write-win）：${auto.value.reason} → 保留「${auto.value.winner.deviceName}」版本`
    return
  }
  resolved.value = `手动解决：保留「${which === 'local' ? local.value.deviceName : remote.value.deviceName}」版本`
}
function keepBoth() {
  resolved.value = '手动解决：保留双方（字段级合并）'
}
computeAuto()
</script>

<template>
  <view class="page-bg conflict">
    <view class="hint">极少数极端并发（同 version 两端各自修改）才需手动解决；常规以 last-write-win 自动合并（PRD §5.18）。仅展示设备名称，绝不含设备ID。</view>

    <view class="card ver">
      <view class="v-head">本地 · {{ local.deviceName }}</view>
      <view class="v-row">标题：{{ local.title }}</view>
      <view class="v-row">版本：{{ local.version }} · {{ local.updatedAt }}</view>
      <t-button theme="default" size="small" @click="manual('local')">保留此设备</t-button>
    </view>

    <view class="card ver">
      <view class="v-head">云端 · {{ remote.deviceName }}</view>
      <view class="v-row">标题：{{ remote.title }}</view>
      <view class="v-row">版本：{{ remote.version }} · {{ remote.updatedAt }}</view>
      <t-button theme="default" size="small" @click="manual('remote')">保留此设备</t-button>
    </view>

    <view class="card auto">
      <view class="a-title">自动判定</view>
      <view class="a-res">{{ auto.reason }}</view>
      <t-button theme="primary" size="small" @click="manual('auto')">采用自动合并</t-button>
      <t-button theme="default" size="small" variant="outline" @click="keepBoth">保留双方</t-button>
    </view>

    <view class="result" v-if="resolved">{{ resolved }}</view>
  </view>
</template>

<style scoped lang="scss">
.conflict { padding: 24rpx; }
.hint { color: var(--text-2); font-size: 24rpx; line-height: 1.6; margin-bottom: 20rpx; }
.ver { padding: 24rpx; margin-bottom: 16rpx; }
.v-head { font-weight: 800; margin-bottom: 12rpx; }
.v-row { color: var(--text-2); font-size: 26rpx; margin: 6rpx 0; }
.auto { padding: 24rpx; }
.a-title { font-weight: 700; margin-bottom: 12rpx; }
.a-res { color: var(--brand); font-size: 26rpx; margin-bottom: 16rpx; }
.result { margin-top: 24rpx; background: var(--brand-tint); color: var(--brand-press); padding: 24rpx; border-radius: 12rpx; font-size: 26rpx; }
</style>
