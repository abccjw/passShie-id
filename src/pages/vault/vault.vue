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
 * 保险库主页（受保护页面，onShow 经 requireUnlocked 闸门）
 *  - 展示全部 account / memo 条目（excludeTypes 排除 totp，TOTP 在独立 tab）。
 *  - 支持分类筛选、关键词搜索（标题/账号/备注/正文）、长按移入回收站。
 *  - 列表项快捷「复制账号 / 复制密码」，复制后 30s 自动清空剪贴板。
 *  - 监听全局 entryUpdated 事件刷新列表（新增/编辑/导入后）。
 */
import { ref, watch, computed } from 'vue'
import { onShow, onLoad, onUnload } from '@dcloudio/uni-app'
import { vault } from '@/services/appVault.js'
import { requireUnlocked } from '@/utils/guard.js'
import { goDetail } from '@/utils/nav.js'

const entries = ref([])
const categories = ref([])
const activeCat = ref('全部')
const keyword = ref('')
const searchFocus = ref(false)

function focusSearch() {
  searchFocus.value = true
  setTimeout(() => { searchFocus.value = false }, 200)
}

const catTabs = computed(() => ['全部', ...categories.value.map((c) => c.name).filter((n) => n !== '未分类')])

async function load() {
  if (!requireUnlocked()) return
  try {
    categories.value = await vault.listCategories()
    await refresh()
  } catch (e) {
    console.error('[vault] 加载失败:', e)
    uni.showToast({ title: '加载失败: ' + e.message, icon: 'none' })
  }
}

async function refresh() {
  try {
    const cat = activeCat.value === '全部' ? undefined : activeCat.value
    const result = await vault.listEntries({ categoryName: cat, search: keyword.value, excludeTypes: ['totp'] })
    entries.value = result.map((e) => ({
      ...e,
      iconText: getIconText(e.title),
    }))
  } catch (e) {
    console.error('[vault] 刷新列表失败:', e)
    uni.showToast({ title: '刷新失败: ' + e.message, icon: 'none' })
  }
}

function getIconText(title) {
  if (!title) return '?'
  const c = title.trim().charAt(0)
  return /[a-zA-Z0-9\u4e00-\u9fa5]/.test(c) ? c.toUpperCase() : '?'
}

function onEntryUpdated() {
  refresh()
}
onLoad(() => {
  uni.$on('entryUpdated', onEntryUpdated)
})
onUnload(() => {
  uni.$off('entryUpdated', onEntryUpdated)
})

function onSearch() {
  refresh()
}
watch(keyword, () => {
  refresh()
})

function pickCat(name) {
  activeCat.value = name
  refresh()
}

function openEntry(item) {
  goDetail(item.id)
}
function addEntry() {
  uni.navigateTo({ url: '/pages/entry/edit' })
}

async function copyAccount(item) {
  try {
    const detail = await vault.getEntry(item.id)
    if (detail.account) {
      setClipboard(detail.account, '账号已复制')
    } else {
      uni.showToast({ title: '无账号可复制', icon: 'none' })
    }
  } catch (e) {
    uni.showToast({ title: e.message, icon: 'none' })
  }
}

async function copyPassword(item) {
  try {
    const detail = await vault.getEntry(item.id)
    if (detail.password) {
      setClipboard(detail.password, '密码已复制')
    } else {
      uni.showToast({ title: '无密码可复制', icon: 'none' })
    }
  } catch (e) {
    uni.showToast({ title: e.message, icon: 'none' })
  }
}

function setClipboard(data, title) {
  uni.setClipboardData({
    data,
    success: () => {
      setTimeout(() => {
        try {
          uni.setClipboardData({ data: '' })
        } catch (e) {}
      }, 30000)
      uni.showToast({ title: title + '，30s 后清除', icon: 'none' })
    },
  })
}

const deleteDialogVisible = ref(false)
const deleteTarget = ref(null)

function onLongPress(item) {
  deleteTarget.value = item
  deleteDialogVisible.value = true
}
async function confirmDelete() {
  if (!deleteTarget.value) return
  try {
    await vault.deleteEntry(deleteTarget.value.id)
    uni.showToast({ title: '已移入回收站', icon: 'success' })
    deleteDialogVisible.value = false
    deleteTarget.value = null
    await refresh()
  } catch (e) {
    uni.showToast({ title: e.message, icon: 'none' })
  }
}
function cancelDelete() {
  deleteDialogVisible.value = false
  deleteTarget.value = null
}

onShow(load)
</script>

<template>
  <view class="page vault">
    <!-- 顶部标题栏 -->
    <view class="header">
      <text class="header-title">保险库</text>
      <view class="header-actions">
        <view class="action-btn" @click="focusSearch">
          <t-icon name="search" size="44rpx" color="#18191C" />
        </view>
        <view class="action-btn" @click="addEntry">
          <t-icon name="add" size="44rpx" color="#18191C" />
        </view>
      </view>
    </view>

    <!-- 搜索框 -->
    <view class="search-wrap">
      <t-input
        v-model:value="keyword"
        placeholder="搜索账号、网站或备注"
        clearable
        :borderless="true"
        :focus="searchFocus"
        @clear="onSearch"
        @enter="onSearch"
      >
        <template #prefix-icon>
          <t-icon name="search" size="32rpx" color="#999999" />
        </template>
      </t-input>
    </view>

    <!-- 分类标签 -->
    <scroll-view class="cat-bar" scroll-x :show-scrollbar="false">
      <view class="cat-pills">
        <view
          v-for="c in catTabs"
          :key="c"
          class="cat-pill"
          :class="{ active: activeCat === c }"
          @click="pickCat(c)"
        >
          {{ c }}
        </view>
      </view>
    </scroll-view>

    <!-- 统计 -->
    <view class="count">全部条目 · {{ entries.length }}</view>

    <!-- 列表 -->
    <scroll-view class="list" scroll-y>
      <view v-if="entries.length === 0" class="empty">
        <t-empty icon="search" description="暂无条目，点击右上角添加" />
      </view>
      <view
        v-for="e in entries"
        :key="e.id"
        class="entry-card"
        @click="openEntry(e)"
        @longpress="onLongPress(e)"
      >
        <view class="entry-icon">{{ e.iconText }}</view>
        <view class="entry-info">
          <view class="entry-title">{{ e.title }}</view>
          <view class="entry-account">{{ e.account }}</view>
        </view>
        <view class="entry-actions" @click.stop>
          <template v-if="e.type === 'account'">
            <text class="act-btn" @click="copyAccount(e)">复制账号</text>
            <text class="act-btn" @click="copyPassword(e)">复制密码</text>
          </template>
          <t-icon v-else name="chevron-right" size="32rpx" color="#BBBBBB" />
        </view>
      </view>
    </scroll-view>

    <t-dialog
      :visible="deleteDialogVisible"
      title="删除条目"
      content="确定要将该条目移入回收站吗？可在回收站恢复。"
      confirm-btn="删除"
      cancel-btn="取消"
      @confirm="confirmDelete"
      @cancel="cancelDelete"
      @close="cancelDelete"
    />
  </view>
</template>

<style scoped lang="scss">
.vault {
  min-height: 100vh;
  background: #F3F3F3;
  padding: 0 32rpx 32rpx;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
}

.header {
  height: 96rpx;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: var(--status-bar-height, 0rpx);
}
.header-title {
  font-size: 40rpx;
  font-weight: 700;
  color: #18191C;
}
.header-actions {
  display: flex;
  align-items: center;
  gap: 8rpx;
}
.action-btn {
  width: 72rpx;
  height: 72rpx;
  display: flex;
  align-items: center;
  justify-content: center;
}

.search-wrap {
  margin-top: 16rpx;
  background: #FFFFFF;
  border-radius: 24rpx;
  padding: 8rpx 24rpx;
  box-sizing: border-box;
}
.search-wrap :deep(.t-input) {
  padding: 0 !important;
}
.search-wrap :deep(.t-input__wrap) {
  padding: 0 !important;
}
.search-wrap :deep(.t-input__control) {
  height: 72rpx;
  min-height: 72rpx;
  line-height: 72rpx;
  padding: 0 !important;
  font-size: 30rpx;
  color: #18191C;
}

.cat-bar {
  margin-top: 24rpx;
  white-space: nowrap;
}
.cat-pills {
  display: inline-flex;
  gap: 16rpx;
  padding: 4rpx 0;
}
.cat-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 64rpx;
  padding: 0 32rpx;
  border-radius: 999rpx;
  background: #FFFFFF;
  color: #5E5E5E;
  font-size: 28rpx;
  transition: all 0.2s;
}
.cat-pill.active {
  background: #0052D9;
  color: #FFFFFF;
}

.count {
  margin-top: 24rpx;
  font-size: 26rpx;
  color: #999999;
  line-height: 1.5;
}

.list {
  margin-top: 16rpx;
  flex: 1;
  overflow: hidden;
}
.empty {
  padding-top: 120rpx;
}

.entry-card {
  display: flex;
  align-items: center;
  gap: 24rpx;
  padding: 28rpx;
  background: #FFFFFF;
  border-radius: 24rpx;
  margin-bottom: 16rpx;
}
.entry-icon {
  width: 88rpx;
  height: 88rpx;
  border-radius: 50%;
  background: #ECF2FE;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 36rpx;
  font-weight: 600;
  color: #0052D9;
  flex: none;
}
.entry-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 8rpx;
}
.entry-title {
  font-size: 32rpx;
  font-weight: 600;
  color: #18191C;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.entry-account {
  font-size: 26rpx;
  color: #8E8E8E;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.entry-actions {
  flex: none;
  display: flex;
  align-items: center;
  gap: 12rpx;
}
.act-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 52rpx;
  padding: 0 16rpx;
  border-radius: 12rpx;
  background: #ECF2FE;
  color: #0052D9;
  font-size: 24rpx;
  font-weight: 500;
}
</style>
