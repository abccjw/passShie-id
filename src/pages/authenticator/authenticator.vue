<script setup>
import { ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { vault } from '@/services/appVault.js'
import { requireUnlocked } from '@/utils/guard.js'
import { parseOtpauthUri } from '@/core/totp.js'
import TotpCode from '@/components/totp-code.vue'
import { goDetail } from '@/utils/nav.js'

const items = ref([])
const loading = ref(false)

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

function displayTitle(it) {
  return it.issuer || it.label || it.title || '动态验证码'
}
function displaySub(it) {
  if (it.label && it.issuer && it.label !== it.issuer) return it.label
  if (it.label && !it.issuer) return ''
  return ''
}

function openDetail(it) {
  goDetail(it.id)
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
  // uni.scanCode 在 App / 小程序调用原生相机；H5（尤其桌面）可能不可用，已做失败兜底
  uni.scanCode({
    success: (res) => {
      const raw = (res && res.result) || ''
      const parsed = parseOtpauthUri(raw)
      if (parsed) {
        uni.navigateTo({ url: buildEditUrl(parsed) })
      } else if (raw.trim()) {
        // 非 otpauth URI：当作纯 base32 密钥处理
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

onShow(load)
</script>

<template>
  <view class="page-bg auth">
    <view class="topbar">
      <view class="t-title">身份验证器</view>
      <t-icon name="browse" size="40rpx" color="var(--brand)" @click="scan" />
    </view>

    <view class="card list">
      <view class="item" v-for="it in items" :key="it.id" @click="openDetail(it)">
        <view class="item-head">
          <view class="it-title">{{ displayTitle(it) }}</view>
          <t-icon name="chevron-right" size="32rpx" color="var(--text-3)" />
        </view>
        <view class="it-sub" v-if="displaySub(it)">{{ displaySub(it) }}</view>
        <totp-code
          :secret="it.secret"
          :algorithm="it.algorithm"
          :digits="it.digits"
          :period="it.period"
        />
      </view>

      <t-empty
        v-if="!loading && items.length === 0"
        icon="browse"
        description="还没有动态验证码。点击「扫描二维码」添加 Google Authenticator 风格的验证码。"
      />
    </view>

    <view class="actions">
      <t-button theme="primary" size="large" block icon="browse" @click="scan">扫描二维码</t-button>
      <t-button theme="default" size="large" block @click="manualAdd">手动输入密钥</t-button>
    </view>
  </view>
</template>

<style scoped lang="scss">
.auth { padding: 24rpx; padding-bottom: 200rpx; }
.topbar { display: flex; align-items: center; justify-content: space-between; padding: 12rpx 12rpx 24rpx; }
.t-title { font-size: 44rpx; font-weight: 800; }
.list { margin-top: 8rpx; padding: 8rpx 0; }
.item { padding: 24rpx; border-bottom: 1rpx solid var(--border); display: flex; flex-direction: column; gap: 16rpx; }
.item:last-child { border-bottom: none; }
.item-head { display: flex; align-items: center; justify-content: space-between; }
.it-title { font-size: 30rpx; font-weight: 700; color: var(--text); }
.it-sub { font-size: 22rpx; color: var(--text-3); }
.actions { display: flex; flex-direction: column; gap: 20rpx; margin-top: 28rpx; }
</style>
