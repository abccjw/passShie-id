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
 * 条目详情页（受保护页面）
 *  - 按 id 取回完整明文（仅内存），按 type 分账号 / 备忘录 / TOTP 三种展示形态。
 *  - 复制按字段逐条进行，30s 后自动清空剪贴板；TOTP 条目内嵌 totp-code 实时码。
 *  - 底部「复制当前信息」汇总全部字段；删除走软删除（进回收站）。
 */
import { ref, computed } from 'vue'
import { onShow, onLoad } from '@dcloudio/uni-app'
import { vault } from '@/services/appVault.js'
import { requireUnlocked } from '@/utils/guard.js'
import TotpCode from '@/components/totp-code.vue'
import { goEdit } from '@/utils/nav.js'

const id = ref('')
const entry = ref(null)
const showSecret = ref(false)
const statusBarHeight = ref(0)

const isAccount = computed(() => entry.value && entry.value.type === 'account')
const isMemo = computed(() => entry.value && entry.value.type === 'memo')
const isTotp = computed(() => entry.value && entry.value.type === 'totp')
const headChar = computed(() => {
  if (!entry.value || !entry.value.title) return '密'
  return entry.value.title.trim().charAt(0)
})

async function load() {
  if (!requireUnlocked()) return
  try {
    entry.value = await vault.getEntry(id.value)
  } catch (e) {
    uni.showToast({ title: e.message, icon: 'none' })
  }
}

function copy(text, label) {
  if (!text) return
  uni.setClipboardData({
    data: text,
    success: () => {
      setTimeout(() => {
        try { uni.setClipboardData({ data: '' }) } catch (e) {}
      }, 30000)
      uni.showToast({ title: (label || '已复制') + '，30s 后清除', icon: 'none' })
    },
  })
}

function copyAll() {
  if (!entry.value) return
  const lines = []
  lines.push(`标题：${entry.value.title}`)
  if (entry.value.account) lines.push(`账号：${entry.value.account}`)
  if (entry.value.password) lines.push(`密码：${entry.value.password}`)
  if (entry.value.url) lines.push(`网址：${entry.value.url}`)
  if (entry.value.note) lines.push(`备注：${entry.value.note}`)
  if (entry.value.body) lines.push(`正文：${entry.value.body}`)
  if (entry.value.categoryName) lines.push(`分类：${entry.value.categoryName}`)
  if (entry.value.tagNames && entry.value.tagNames.length) lines.push(`标签：${entry.value.tagNames.join(' · ')}`)
  copy(lines.join('\n'), '当前信息已复制')
}

function editEntry() {
  goEdit(id.value)
}
const deleteVisible = ref(false)
function askRemove() {
  deleteVisible.value = true
}
async function confirmDelete() {
  deleteVisible.value = false
  await vault.deleteEntry(id.value)
  uni.showToast({ title: '已移入回收站' })
  setTimeout(() => uni.navigateBack(), 500)
}
function closeDelete() {
  deleteVisible.value = false
}
function goBack() {
  uni.navigateBack()
}

onLoad((q) => {
  id.value = q.id || ''
  const sys = uni.getSystemInfoSync()
  statusBarHeight.value = sys.statusBarHeight || 0
  // #ifdef APP-PLUS
  plus.navigator.setStatusBarBackground('#F5F5F5')
  plus.navigator.setStatusBarStyle('dark')
  // #endif
})
onShow(load)
</script>

<template>
  <view class="page-bg detail" v-if="entry">
    <!-- 自定义导航栏 -->
    <view class="nav-bar" :style="{ paddingTop: statusBarHeight + 'px' }">
      <view class="nav-bar-inner">
        <view class="nav-btn" @click="goBack">
          <t-icon name="chevron-left" size="44rpx" color="#18191C" />
        </view>
        <view class="nav-title">{{ entry.title }}</view>
        <view class="nav-btn" @click="editEntry">
          <t-icon name="edit" size="40rpx" color="#18191C" />
        </view>
      </view>
    </view>

    <!-- 顶部条目卡片 -->
    <view class="card head-card">
      <view class="icon-wrap">
        <view class="icon-circle">{{ headChar }}</view>
        <view class="icon-edit" @click="editEntry">
          <t-icon name="edit" size="24rpx" color="#0052D9" />
        </view>
      </view>
      <view class="head-title">{{ entry.title }}</view>
      <view class="cat-pill" v-if="entry.categoryName">{{ entry.categoryName }}</view>
    </view>

    <!-- 账号/密码/备注 信息卡 -->
    <view class="card info-card" v-if="isAccount">
      <view class="info-row" v-if="entry.account">
        <text class="info-label">账号</text>
        <text class="info-value">{{ entry.account }}</text>
        <view class="info-action" @click="copy(entry.account, '账号已复制')">
          <t-icon name="copy" size="36rpx" color="#0052D9" />
        </view>
      </view>
      <view class="info-row" v-if="entry.password">
        <text class="info-label">密码</text>
        <text class="info-value mono">{{ showSecret ? entry.password : '••••••••' }}</text>
        <view class="info-actions">
          <view class="info-action" @click="showSecret = !showSecret">
            <t-icon :name="showSecret ? 'browse' : 'browse-off'" size="36rpx" color="#0052D9" />
          </view>
          <view class="info-action" @click="copy(entry.password, '密码已复制')">
            <t-icon name="copy" size="36rpx" color="#0052D9" />
          </view>
        </view>
      </view>
      <view class="info-row" v-if="entry.url">
        <text class="info-label">网址</text>
        <text class="info-value">{{ entry.url }}</text>
        <view class="info-action" @click="copy(entry.url, '网址已复制')">
          <t-icon name="copy" size="36rpx" color="#0052D9" />
        </view>
      </view>
      <view class="info-row" v-if="entry.note">
        <text class="info-label">备注</text>
        <text class="info-value">{{ entry.note }}</text>
        <view class="info-action" @click="copy(entry.note, '备注已复制')">
          <t-icon name="copy" size="36rpx" color="#0052D9" />
        </view>
      </view>
    </view>

    <!-- 备忘录正文卡 -->
    <view class="card info-card" v-else-if="isMemo">
      <view class="info-row col">
        <text class="info-label">正文</text>
        <text class="info-value">{{ entry.body }}</text>
      </view>
      <view class="info-row" v-if="entry.note">
        <text class="info-label">备注</text>
        <text class="info-value">{{ entry.note }}</text>
        <view class="info-action" @click="copy(entry.note, '备注已复制')">
          <t-icon name="copy" size="36rpx" color="#0052D9" />
        </view>
      </view>
    </view>

    <!-- TOTP 信息卡 -->
    <view class="card info-card" v-else-if="isTotp">
      <view class="totp-preview" v-if="entry.secret">
        <totp-code :secret="entry.secret" :algorithm="entry.algorithm" :digits="entry.digits" :period="entry.period" />
      </view>
      <view class="info-row" v-if="entry.issuer">
        <text class="info-label">发行方</text>
        <text class="info-value">{{ entry.issuer }}</text>
      </view>
      <view class="info-row" v-if="entry.label">
        <text class="info-label">标签</text>
        <text class="info-value">{{ entry.label }}</text>
      </view>
      <view class="info-row" v-if="entry.secret">
        <text class="info-label">密钥</text>
        <text class="info-value mono">{{ showSecret ? entry.secret : '••••••••••••' }}</text>
        <view class="info-actions">
          <view class="info-action" @click="showSecret = !showSecret">
            <t-icon :name="showSecret ? 'browse' : 'browse-off'" size="36rpx" color="#0052D9" />
          </view>
          <view class="info-action" @click="copy(entry.secret, '密钥已复制')">
            <t-icon name="copy" size="36rpx" color="#0052D9" />
          </view>
        </view>
      </view>
      <view class="info-row" v-if="entry.algorithm || entry.period">
        <text class="info-label">参数</text>
        <text class="info-value">{{ entry.algorithm || 'SHA1' }} · {{ entry.digits || 6 }} 位 · {{ entry.period || 30 }} 秒</text>
      </view>
    </view>

    <!-- 分类/标签卡 -->
    <view class="card meta-card" v-if="entry.categoryName || (entry.tagNames && entry.tagNames.length)">
      <view class="meta-row" v-if="entry.categoryName">
        <text class="meta-label">分类</text>
        <text class="meta-value">{{ entry.categoryName }}</text>
      </view>
      <view class="meta-row" v-if="entry.tagNames && entry.tagNames.length">
        <text class="meta-label">标签</text>
        <text class="meta-value">{{ entry.tagNames.join(' · ') }}</text>
      </view>
    </view>

    <!-- 底部操作 -->
    <view class="copy-all-btn" @click="copyAll">复制当前信息</view>
    <view class="edit-btn" @click="editEntry">编辑</view>
    <view class="delete-btn" @click="askRemove">
      <t-icon name="delete" size="32rpx" color="#D54941" />
      <text>删除条目</text>
    </view>

    <t-dialog
      :visible="deleteVisible"
      title="删除条目"
      content="将移入回收站，可恢复。"
      confirm-btn="删除"
      cancel-btn="取消"
      @confirm="confirmDelete"
      @cancel="closeDelete"
      @close="closeDelete"
    />
  </view>
</template>

<style scoped lang="scss">
.detail { min-height: 100vh; background: #F5F5F5; padding: 0 24rpx 60rpx; box-sizing: border-box; }

.nav-bar {
  position: sticky;
  top: 0;
  left: 0;
  right: 0;
  z-index: 100;
  background: #F5F5F5;
}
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
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.card {
  background: #FFFFFF;
  border-radius: 24rpx;
  box-shadow: 0 2rpx 12rpx rgba(0, 0, 0, 0.04);
}

.head-card {
  margin-top: 24rpx;
  padding: 48rpx 32rpx 40rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
}
.icon-wrap {
  position: relative;
  margin-bottom: 24rpx;
}
.icon-circle {
  width: 128rpx;
  height: 128rpx;
  border-radius: 50%;
  background: #ECF2FE;
  color: #0052D9;
  font-size: 56rpx;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
}
.icon-edit {
  position: absolute;
  right: -4rpx;
  bottom: -4rpx;
  width: 40rpx;
  height: 40rpx;
  border-radius: 50%;
  background: #FFFFFF;
  box-shadow: 0 2rpx 8rpx rgba(0, 0, 0, 0.08);
  display: flex;
  align-items: center;
  justify-content: center;
}
.head-title {
  font-size: 40rpx;
  font-weight: 700;
  color: #18191C;
  line-height: 1.4;
}
.cat-pill {
  margin-top: 16rpx;
  padding: 8rpx 24rpx;
  border-radius: 24rpx;
  background: #ECF2FE;
  color: #0052D9;
  font-size: 24rpx;
  line-height: 1.4;
}

.info-card { margin-top: 24rpx; padding: 8rpx 28rpx; }
.info-row {
  display: flex;
  align-items: center;
  padding: 28rpx 0;
  border-bottom: 1rpx solid #F0F0F0;
}
.info-row:last-child { border-bottom: none; }
.info-row.col { flex-direction: column; align-items: flex-start; gap: 12rpx; }
.info-label {
  width: 120rpx;
  flex: none;
  font-size: 28rpx;
  color: #999999;
  line-height: 1.4;
}
.info-value {
  flex: 1;
  font-size: 28rpx;
  color: #18191C;
  line-height: 1.5;
  word-break: break-all;
}
.info-value.mono { font-family: monospace; }
.info-action {
  width: 56rpx;
  height: 56rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  flex: none;
  margin-left: 12rpx;
}
.info-actions {
  display: flex;
  align-items: center;
  flex: none;
}

.totp-preview { padding: 20rpx 0 8rpx; }

.meta-card { margin-top: 24rpx; padding: 8rpx 28rpx; }
.meta-row {
  display: flex;
  align-items: center;
  padding: 28rpx 0;
  border-bottom: 1rpx solid #F0F0F0;
}
.meta-row:last-child { border-bottom: none; }
.meta-label {
  width: 120rpx;
  flex: none;
  font-size: 28rpx;
  color: #999999;
}
.meta-value {
  flex: 1;
  font-size: 28rpx;
  color: #18191C;
  text-align: right;
  word-break: break-all;
}

.copy-all-btn {
  margin-top: 24rpx;
  height: 96rpx;
  line-height: 96rpx;
  text-align: center;
  border-radius: 24rpx;
  background: #ECF2FE;
  color: #0052D9;
  font-size: 30rpx;
  font-weight: 600;
}
.edit-btn {
  margin-top: 24rpx;
  height: 96rpx;
  line-height: 96rpx;
  text-align: center;
  border-radius: 24rpx;
  background: #FFFFFF;
  color: #18191C;
  font-size: 30rpx;
  font-weight: 600;
  box-shadow: 0 2rpx 12rpx rgba(0, 0, 0, 0.04);
}
.delete-btn {
  margin-top: 32rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8rpx;
  height: 80rpx;
  color: #D54941;
  font-size: 30rpx;
  font-weight: 600;
}
</style>
