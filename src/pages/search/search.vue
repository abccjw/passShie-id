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
 * 全局搜索页（受保护页面）
 *  - 调用 vault.search 按标题/账号/备注/正文全文检索，结果跳转详情。
 */
import { ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { vault } from '@/services/appVault.js'
import { requireUnlocked } from '@/utils/guard.js'
import { goDetail } from '@/utils/nav.js'

const keyword = ref('')
const results = ref([])

async function doSearch() {
  if (!requireUnlocked()) return
  results.value = await vault.search(keyword.value.trim())
}
function openEntry(item) {
  goDetail(item.id)
}
onShow(() => {
  if (!requireUnlocked()) return
})
</script>

<template>
  <view class="page-bg search">
    <view class="bar">
      <t-search v-model:value="keyword" placeholder="搜索标题/账号/备注" @submit="doSearch" @change="doSearch" />
    </view>
    <view class="list card">
      <t-cell
        v-for="e in results"
        :key="e.id"
        :title="e.title"
        :description="e.account"
        :left-icon="e.type === 'account' ? 'key' : 'sticky-note'"
        arrow
        hover
        @click="openEntry(e)"
      />
      <t-empty v-if="results.length === 0" icon="search" description="输入关键词查找保险库条目" />
    </view>
  </view>
</template>

<style scoped lang="scss">
.search { padding: 16rpx 0 40rpx; }
.bar { padding: 0 8rpx 8rpx; }
.list { margin: 0 24rpx; }
</style>
