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
 * 动态验证码（TOTP）列表页
 *  - 列出全部 type==='totp' 的条目，按 id 取回完整字段（secret/algorithm/digits/period）驱动 totp-item 实时滚动。
 *  - 右滑条目（t-swipe-cell）显示「编辑」「删除」：编辑跳 entry/edit（buildEditUrl 透传参数）；删除走 vault.deleteEntry 软删（进回收站，带二次确认）。
 *  - 新增方式：扫描二维码（otpauth:// 由 parseOtpauthUri 解析）或手动输入密钥。
 *  - 自定义导航栏，需适配状态栏高度/颜色。
 */
import { ref } from 'vue'
import { onShow, onLoad } from '@dcloudio/uni-app'
import { vault } from '@/services/appVault.js'
import { requireUnlocked } from '@/utils/guard.js'
import { parseOtpauthUri, buildOtpauthUri } from '@/core/totp.js'
import TotpItem from '@/components/totp-item.vue'

const items = ref([])
const loading = ref(false)
const statusBarHeight = ref(0)
const addSheetVisible = ref(false)
const addSheetItems = [
  { label: '扫描二维码' },
  { label: '手动输入密钥' },
]
const deleteConfirmVisible = ref(false)
const pendingDeleteItem = ref(null)

async function load() {
  if (!requireUnlocked()) return
  loading.value = true
  try {
    const list = await vault.listEntries()
    const totpSummaries = list.filter((e) => e.type === 'totp')
    const full = []
    for (const s of totpSummaries) {
      const e = await vault.getEntry(s.id)
      full.push({
        id: e.id,
        issuer: e.issuer || '',
        label: e.label || '',
        title: e.title || '',
        secret: e.secret,
        algorithm: e.algorithm || 'SHA1',
        digits: e.digits || 6,
        period: e.period || 30,
      })
    }
    items.value = full
  } finally {
    loading.value = false
  }
}

function buildEditUrl(p) {
  const params = ['type=totp']
  if (p.secret) params.push('secret=' + encodeURIComponent(p.secret))
  if (p.issuer) params.push('issuer=' + encodeURIComponent(p.issuer))
  if (p.label) params.push('label=' + encodeURIComponent(p.label))
  if (p.algorithm) params.push('algorithm=' + encodeURIComponent(p.algorithm))
  if (p.digits) params.push('digits=' + p.digits)
  if (p.period) params.push('period=' + p.period)
  const title = p.issuer || p.label || '动态验证码'
  params.push('title=' + encodeURIComponent(title))
  return '/pages/entry/edit?' + params.join('&')
}

function scan() {
  uni.scanCode({
    success: (res) => {
      const raw = (res && res.result) || ''
      const parsed = parseOtpauthUri(raw)
      if (parsed) {
        uni.navigateTo({ url: buildEditUrl(parsed) })
      } else if (raw.trim()) {
        uni.navigateTo({ url: buildEditUrl({ secret: raw.trim(), issuer: '', label: '', algorithm: 'SHA1', digits: 6, period: 30 }) })
      } else {
        uni.showToast({ title: '未能识别二维码内容', icon: 'none' })
      }
    },
    fail: () => {
      uni.showToast({ title: '扫描不可用，请使用「手动输入」', icon: 'none' })
    },
  })
}

function manualAdd() {
  uni.navigateTo({ url: '/pages/entry/edit?type=totp' })
}

function addAccount() {
  addSheetVisible.value = true
}

function goBack() {
  const pages = getCurrentPages()
  if (pages.length > 1) uni.navigateBack()
  else uni.switchTab({ url: '/pages/vault/vault' })
}

function onAddSheetSelected(e) {
  addSheetVisible.value = false
  if (e.index === 0) scan()
  else manualAdd()
}

function onAddSheetCancel() {
  addSheetVisible.value = false
}

function onSwipeAction(action, source) {
  // t-swipe-cell 的 @click 事件仅在点击左右操作按钮时触发（不会冒泡到主内容区）
  // action 对象来自 :right 数组；source 为 'left' 或 'right'
  if (source !== 'right') return
  const item = action._item
  if (!item) return
  if (action.text === '编辑') {
    uni.navigateTo({ url: buildEditUrl(item) })
  } else if (action.text === '删除') {
    confirmDelete(item)
  }
}

function confirmDelete(item) {
  pendingDeleteItem.value = item
  deleteConfirmVisible.value = true
}

async function onDeleteConfirm() {
  deleteConfirmVisible.value = false
  const item = pendingDeleteItem.value
  if (!item) return
  try {
    await vault.deleteEntry(item.id)
    uni.showToast({ title: '已删除', icon: 'success' })
    await load()
  } catch (e) {
    uni.showToast({ title: '删除失败：' + (e && e.message ? e.message : e), icon: 'none' })
  } finally {
    pendingDeleteItem.value = null
  }
}

function onDeleteCancel() {
  deleteConfirmVisible.value = false
  pendingDeleteItem.value = null
}

onLoad(() => {
  const sys = uni.getSystemInfoSync()
  statusBarHeight.value = sys.statusBarHeight || 0
  // #ifdef APP-PLUS
  plus.navigator.setStatusBarBackground('#FFFFFF')
  plus.navigator.setStatusBarStyle('dark')
  // #endif
})
onShow(load)
</script>

<template>
  <view class="page-bg auth">
    <view class="nav-bar" :style="{ paddingTop: statusBarHeight + 'px' }">
      <view class="nav-bar-inner">
        <view class="nav-btn" @click="goBack">
          <t-icon name="chevron-left" size="44rpx" color="#18191C" />
        </view>
        <view class="nav-title">动态验证码</view>
        <view class="nav-btn" @click="addAccount">
          <t-icon name="add" size="44rpx" color="#0052D9" />
        </view>
      </view>
    </view>

    <view class="subtitle">实时动态验证码，每 30 秒自动刷新</view>

    <view class="card list">
      <t-swipe-cell
        v-for="it in items"
        :key="it.id"
        :right="[
          { text: '编辑', icon: 'edit-1', style: 'background-color: #0052D9; color: #fff; height: 100%; display: flex; align-items: center; justify-content: center; width: 140rpx;', _item: it },
          { text: '删除', icon: 'delete', style: 'background-color: #E34D59; color: #fff; height: 100%; display: flex; align-items: center; justify-content: center; width: 140rpx;', _item: it }
        ]"
        @click="onSwipeAction"
      >
        <totp-item
          :issuer="it.issuer"
          :label="it.label"
          :secret="it.secret"
          :algorithm="it.algorithm"
          :digits="it.digits"
          :period="it.period"
        />
      </t-swipe-cell>

      <view class="empty" v-if="!loading && items.length === 0">
        <t-empty icon="browse" description="还没有动态验证码" />
      </view>
    </view>

    <view class="add-link" @click="addAccount">
      <t-icon name="add" size="32rpx" color="#0052D9" />
      <text>添加验证器账号</text>
    </view>

    <!-- 添加方式选择 -->
    <t-action-sheet
      :visible="addSheetVisible"
      :items="addSheetItems"
      theme="list"
      cancel-text="取消"
      @selected="onAddSheetSelected"
      @cancel="onAddSheetCancel"
      @close="onAddSheetCancel"
    />

    <!-- 删除确认 -->
    <t-dialog
      :visible="deleteConfirmVisible"
      title="删除确认"
      :content="`确定删除「${pendingDeleteItem?.issuer || pendingDeleteItem?.label || '该动态验证码'}」吗？删除后可在回收站中恢复。`"
      :confirm-btn="{ content: '删除', theme: 'danger' }"
      cancel-btn="取消"
      @confirm="onDeleteConfirm"
      @cancel="onDeleteCancel"
      @close="onDeleteCancel"
    />
  </view>
</template>

<style scoped lang="scss">
.auth { min-height: 100vh; background: #FFFFFF; padding: 0 24rpx 200rpx; box-sizing: border-box; }
.nav-bar { position: sticky; top: 0; left: 0; right: 0; z-index: 100; background: #FFFFFF; }
.nav-bar-inner {
  height: 88rpx;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 12rpx 0 4rpx;
}
.nav-btn {
  width: 80rpx;
  height: 88rpx;
  display: flex;
  align-items: center;
  justify-content: center;
}
.nav-title {
  flex: 1;
  text-align: center;
  font-size: 34rpx;
  font-weight: 600;
  color: #18191C;
  padding: 0 20rpx;
}
.subtitle {
  font-size: 24rpx;
  color: #999999;
  margin-top: 8rpx;
  margin-bottom: 16rpx;
}
.card {
  background: #FFFFFF;
  border-radius: 24rpx;
  box-shadow: 0 2rpx 12rpx rgba(0, 0, 0, 0.04);
}
.list { padding: 0 24rpx; }
.empty { padding: 80rpx 0; }
.add-link {
  margin-top: 32rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8rpx;
  color: #0052D9;
  font-size: 28rpx;
  font-weight: 600;
}
</style>
