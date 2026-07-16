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
 * 分类管理页（受保护页面）
 *  - 列出全部分类及条目数；当前为占位视图，分类的增删改/重分配逻辑见 entryService。
 */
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
