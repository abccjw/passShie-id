<script setup>
import { ref, computed } from 'vue'
import { onShow, onLoad } from '@dcloudio/uni-app'
import { vault } from '@/services/appVault.js'
import { requireUnlocked } from '@/utils/guard.js'
import { maskAccount } from '@/services/entryService.js'
import TotpCode from '@/components/totp-code.vue'
import { goEdit } from '@/utils/nav.js'

const id = ref('')
const entry = ref(null)
const showSecret = ref(false)

const isTotp = computed(() => entry.value && entry.value.type === 'totp')
const headIcon = computed(() => {
  if (!entry.value) return 'sticky-note'
  if (entry.value.type === 'account') return 'key'
  if (entry.value.type === 'totp') return 'key-filled'
  return 'sticky-note'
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
      // 定时清除剪贴板（PRD §5.21，默认 30s）
      setTimeout(() => {
        try {
          uni.setClipboardData({ data: '' })
        } catch (e) {}
      }, 30000)
      uni.showToast({ title: (label || '已复制') + '，30s 后清除', icon: 'none' })
    },
  })
}
function editEntry() {
  goEdit(id.value)
}
function remove() {
  uni.showModal({
    title: '删除条目',
    content: '将移入回收站，可恢复。',
    success: async (r) => {
      if (r.confirm) {
        await vault.deleteEntry(id.value)
        uni.showToast({ title: '已移入回收站' })
        setTimeout(() => uni.navigateBack(), 500)
      }
    },
  })
}

onLoad((q) => {
  id.value = q.id || ''
  console.log('[detail] onLoad => q.id=', id.value, 'raw q=', JSON.stringify(q))
})
onShow(load)
</script>

<template>
  <view class="page-bg detail" v-if="entry">
    <view class="secure-note">🛡 本页已禁止截屏与录屏；复制的敏感信息将在 30 秒后自动清除剪贴板。</view>

    <view class="card head">
      <t-avatar :icon="headIcon" size="large" shape="round" />
      <view>
        <view class="title">{{ entry.title }}</view>
        <view class="cat">{{ entry.categoryName }} <text v-if="entry.favorite" class="fav">★ 收藏</text></view>
      </view>
    </view>

    <!-- 账号条目 -->
    <view class="card fields" v-if="entry.type === 'account'">
      <view class="frow">
        <text class="k">条目账号</text>
        <text class="v">{{ showSecret ? entry.account : maskAccount(entry.account) }}</text>
        <text class="act" @click="copy(entry.account, '账号已复制')">复制</text>
      </view>
      <view class="frow">
        <text class="k">账号密码</text>
        <text class="v mono">{{ showSecret ? entry.password : '••••••••' }}</text>
        <text class="act" @click="copy(entry.password, '密码已复制')">复制</text>
      </view>
      <view class="frow" v-if="entry.url">
        <text class="k">网址</text><text class="v">{{ entry.url }}</text>
      </view>
    </view>

    <!-- 备忘录条目 -->
    <view class="card fields" v-else-if="entry.type === 'memo'">
      <view class="frow col"><text class="k">正文</text><text class="v">{{ entry.body }}</text></view>
    </view>

    <!-- 动态验证码（TOTP）条目 -->
    <view class="card totp" v-else-if="isTotp">
      <view class="totp-meta" v-if="entry.issuer || entry.label">
        <text class="tm-i" v-if="entry.issuer">{{ entry.issuer }}</text>
        <text class="tm-l" v-if="entry.label">{{ entry.label }}</text>
      </view>
      <totp-code :secret="entry.secret" :algorithm="entry.algorithm" :digits="entry.digits" :period="entry.period" />
      <view class="frow" v-if="entry.secret">
        <text class="k">密钥</text>
        <text class="v mono">{{ showSecret ? entry.secret : '••••••••••••' }}</text>
        <text class="act" @click="copy(entry.secret, '密钥已复制')">复制</text>
      </view>
      <view class="frow col" v-if="entry.algorithm || entry.period">
        <text class="k">参数</text>
        <text class="v">{{ entry.algorithm || 'SHA1' }} · {{ entry.digits || 6 }} 位 · 每 {{ entry.period || 30 }} 秒</text>
      </view>
    </view>

    <view class="card fields" v-if="entry.note">
      <view class="frow col"><text class="k">备注</text><text class="v">{{ entry.note }}</text></view>
    </view>
    <view class="card fields" v-if="entry.customFields && entry.customFields.length">
      <view class="frow" v-for="(cf, i) in entry.customFields" :key="i">
        <text class="k">{{ cf.k }}</text><text class="v">{{ cf.v }}</text>
      </view>
    </view>

    <t-button theme="default" size="large" block @click="showSecret = !showSecret">
      {{ showSecret ? '隐藏' : (isTotp ? '显示密钥' : '显示账号密码') }}
    </t-button>
    <view class="actions">
      <t-button theme="primary" size="large" @click="editEntry">编辑</t-button>
      <t-button theme="danger" size="large" @click="remove">删除</t-button>
    </view>
  </view>
</template>

<style scoped lang="scss">
.detail { padding: 24rpx; }
.secure-note { background: var(--blue-bg); color: var(--blue); font-size: 22rpx; padding: 16rpx 20rpx; border-radius: 12rpx; margin-bottom: 20rpx; }
.head { display: flex; align-items: center; gap: 20rpx; padding: 28rpx; margin-bottom: 20rpx; }
.title { font-size: 36rpx; font-weight: 800; }
.cat { color: var(--text-2); font-size: 24rpx; margin-top: 6rpx; }
.fav { color: var(--amber); }
.fields { padding: 8rpx 28rpx; margin-bottom: 20rpx; }
.frow { display: flex; align-items: center; padding: 22rpx 0; border-bottom: 1rpx solid var(--border); }
.frow:last-child { border-bottom: none; }
.frow.col { flex-direction: column; align-items: flex-start; gap: 10rpx; }
.k { width: 150rpx; color: var(--text-3); font-size: 26rpx; flex: none; }
.v { flex: 1; font-size: 28rpx; word-break: break-all; }
.v.mono { font-family: monospace; }
.act { color: var(--brand); font-size: 26rpx; flex: none; margin-left: 16rpx; }
.totp { padding: 20rpx 28rpx 8rpx; margin-bottom: 20rpx; }
.totp-meta { display: flex; flex-direction: column; margin-bottom: 16rpx; }
.tm-i { font-size: 30rpx; font-weight: 700; color: var(--text); }
.tm-l { font-size: 24rpx; color: var(--text-3); margin-top: 4rpx; }
.actions { display: flex; gap: 20rpx; margin-top: 24rpx; }
</style>
