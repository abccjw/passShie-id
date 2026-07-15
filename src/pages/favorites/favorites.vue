<script setup>
import { ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { vault } from '@/services/appVault.js'
import { requireUnlocked } from '@/utils/guard.js'
import { goDetail } from '@/utils/nav.js'

const entries = ref([])

async function load() {
  if (!requireUnlocked()) return
  entries.value = await vault.listEntries({ favoriteOnly: true })
}

function openEntry(item) {
  goDetail(item.id)
}

onShow(load)
</script>

<template>
  <view class="page">
    <view class="header">
      <text class="title">收藏</text>
    </view>
    <view v-if="entries.length === 0" class="empty">
      <t-empty icon="star" description="暂无收藏条目" />
    </view>
    <view v-else class="list">
      <view v-for="e in entries" :key="e.id" class="entry-card" @click="openEntry(e)">
        <view class="entry-title">{{ e.title }}</view>
        <view class="entry-account">{{ e.account }}</view>
      </view>
    </view>
  </view>
</template>

<style scoped lang="scss">
.page {
  min-height: 100vh;
  background: #F3F3F3;
  padding: 32rpx;
  box-sizing: border-box;
}
.header {
  height: 96rpx;
  display: flex;
  align-items: center;
  padding-top: var(--status-bar-height, 0rpx);
}
.title {
  font-size: 40rpx;
  font-weight: 700;
  color: #18191C;
}
.empty {
  padding-top: 120rpx;
}
.list {
  margin-top: 24rpx;
}
.entry-card {
  padding: 28rpx;
  background: #FFFFFF;
  border-radius: 24rpx;
  margin-bottom: 16rpx;
}
.entry-title {
  font-size: 32rpx;
  font-weight: 600;
  color: #18191C;
}
.entry-account {
  margin-top: 8rpx;
  font-size: 26rpx;
  color: #8E8E8E;
}
</style>
