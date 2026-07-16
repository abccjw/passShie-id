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
 * 收藏夹页（受保护页面）
 *  - 仅列出 favorite=true 的账号/备忘录条目，点击跳转详情。
 */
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
