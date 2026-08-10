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
 *  - 支持分类筛选、关键词搜索（标题/账号/备注/正文）。
 *  - 列表项快捷「复制账号 / 复制密码」；长按条目弹删除确认框。
 *  - 右滑条目（t-swipe-cell）显示「编辑」操作，点击跳转 entry/edit 编辑页。
 *  - 监听全局 entryUpdated 事件刷新列表（新增/编辑/导入后）。
 */
import { ref, watch, computed } from 'vue'
import { onShow, onLoad, onUnload } from '@dcloudio/uni-app'
import { vault } from '@/services/appVault.js'
import { setClipboardWithAutoClear } from '@/core/clipboard.js'
import { requireUnlocked } from '@/utils/guard.js'
import { goDetail, goEdit } from '@/utils/nav.js'
import { toast, toastSuccess, toastError } from '@/utils/ui.js'
import { dbg, dbgErr } from '@/utils/debug.js'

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
  dbg('vault', 'load 开始')
  if (!requireUnlocked()) return
  try {
    categories.value = await vault.listCategories()
    await refresh()
  } catch (e) {
    dbgErr('vault', 'load 失败:', e.message)
    toast('加载失败: ')
  }
}

async function refresh() {
  try {
    const cat = activeCat.value === '全部' ? undefined : activeCat.value
    dbg('vault', 'refresh cat=', cat, 'search=', keyword.value ? '***' : '')
    const result = await vault.listEntries({ categoryName: cat, search: keyword.value, excludeTypes: ['totp'] })
    entries.value = result.map((e) => ({
      ...e,
      iconText: getIconText(e.title),
    }))
    dbg('vault', 'refresh 返回条数=', entries.value.length)
  } catch (e) {
    dbgErr('vault', 'refresh 失败:', e.message)
    toast('刷新失败: ')
  }
}

function getIconText(title) {
  if (!title) return '?'
  const c = title.trim().charAt(0)
  return /[a-zA-Z0-9\u4e00-\u9fa5]/.test(c) ? c.toUpperCase() : '?'
}

function onEntryUpdated() {
  dbg('vault', 'onEntryUpdated 事件触发')
  refresh()
}
onLoad(() => {
  uni.$on('entryUpdated', onEntryUpdated)
})
onUnload(() => {
  uni.$off('entryUpdated', onEntryUpdated)
  if (searchTimer) clearTimeout(searchTimer)
})

function onSearch() {
  refresh()
}
// 关键词搜索防抖：避免每次按键都触发全量解密刷新
let searchTimer = null
watch(keyword, () => {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(refresh, 200)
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
  dbg('vault', 'copyAccount id=', item.id)
  try {
    const detail = await vault.getEntry(item.id)
    if (detail.account) {
      setClipboard(detail.account, '账号已复制')
    } else {
      toast('无账号可复制')
    }
  } catch (e) {
    toastError(e)
  }
}

async function copyPassword(item) {
  dbg('vault', 'copyPassword id=', item.id)
  try {
    const detail = await vault.getEntry(item.id)
    if (detail.password) {
      setClipboard(detail.password, '密码已复制')
    } else {
      toast('无密码可复制')
    }
  } catch (e) {
    toastError(e)
  }
}

function setClipboard(data, title) {
  setClipboardWithAutoClear(data, title)
}

function onLongPress(item) {
  dbg('vault', 'onLongPress id=', item.id, 'title=', item.title)
  // 长按条目弹删除确认框，避免触发点击打开详情
  pendingDelete.value = item
  deleteVisible.value = true
}

// 右滑操作项点击：仅响应「编辑」操作，跳转到编辑页
// t-swipe-cell 的 @click 事件仅在点击左右操作按钮时触发，不会冒泡到主内容区
function onSwipeAction(action, source) {
  dbg('vault', 'onSwipeAction source=', source, 'text=', action && action.text)
  if (source !== 'right') return
  const item = action && action._item
  if (!item) return
  if (action.text === '编辑') {
    goEdit(item.id)
  }
}

// 长按删除确认
const deleteVisible = ref(false)
const pendingDelete = ref(null)
async function onDeleteConfirm() {
  deleteVisible.value = false
  const item = pendingDelete.value
  if (!item) return
  dbg('vault', 'onDeleteConfirm id=', item.id)
  try {
    await vault.deleteEntry(item.id)
    toastSuccess('已删除')
    await refresh()
  } catch (e) {
    toastError(e)
  } finally {
    pendingDelete.value = null
  }
}
function onDeleteCancel() {
  deleteVisible.value = false
  pendingDelete.value = null
}

onShow(load)
</script>

<template>
  <view class="page vault">
    <!-- 顶部标题栏 -->
    <view class="header">
      <text class="header-title">保险库</text>
      <view class="header-actions">
        <!-- 右上角搜索按钮已隐藏（搜索框仍保留，可正常使用） -->
        <view class="action-btn" v-if="false" @click="focusSearch">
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
      <t-swipe-cell
        v-for="e in entries"
        :key="e.id"
        :custom-style="{ marginBottom: '16rpx' }"
        :right="[
          { text: '编辑', icon: 'edit-1', style: 'background-color: #0052D9; color: #fff; height: 100%; display: flex; align-items: center; justify-content: center; width: 140rpx;', _item: e }
        ]"
        @click="onSwipeAction"
      >
        <view
          class="entry-card"
          @click="openEntry(e)"
          @longpress.stop="onLongPress(e)"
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
      </t-swipe-cell>
    </scroll-view>

    <!-- 长按删除确认 -->
    <t-dialog
      :visible="deleteVisible"
      title="删除条目"
      :content="`确定删除「${pendingDelete?.title || '该条目'}」吗？删除后不可恢复。`"
      :confirm-btn="{ content: '删除', theme: 'danger' }"
      cancel-btn="取消"
      @confirm="onDeleteConfirm"
      @cancel="onDeleteCancel"
      @close="onDeleteCancel"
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
