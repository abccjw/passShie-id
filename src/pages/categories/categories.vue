<script setup>
import { ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { vault } from '@/services/appVault.js'
import { requireUnlocked } from '@/utils/guard.js'

const categories = ref([])

async function load() {
  if (!requireUnlocked()) return
  categories.value = await vault.listCategories()
}

onShow(load)
</script>

<template>
  <view class="page">
    <view class="header">
      <text class="title">分类</text>
    </view>
    <view class="tip">分类管理功能建设中</view>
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
.tip {
  margin-top: 120rpx;
  text-align: center;
  font-size: 28rpx;
  color: #999999;
}
</style>
