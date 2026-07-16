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
 * totp-item.vue — 动态验证码列表行组件
 *  - 自管理 1s 定时器，实时滚动 6/8 位动态码与环形倒计时（t-progress circle）。
 *  - 头像色块按 issuer/label 哈希取色（已知品牌优先），首字母作占位。
 *  - 点击整行复制当前码（30s 后自动清除剪贴板）。
 */
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { generateTotp } from '@/core/totp.js'

const props = defineProps({
  issuer: { type: String, default: '' },
  label: { type: String, default: '' },
  secret: { type: String, default: '' },
  algorithm: { type: String, default: 'SHA1' },
  digits: { type: Number, default: 6 },
  period: { type: Number, default: 30 },
})

const code = ref('')
const remaining = ref(props.period || 30)
const error = ref(false)
let timer = null

const period = computed(() => props.period || 30)
const progress = computed(() => {
  if (error.value) return 0
  return remaining.value / period.value
})

const percentage = computed(() => Math.round(progress.value * 100))

const title = computed(() => props.issuer || props.label || '动态验证码')
const subtitle = computed(() => {
  if (props.label && props.issuer && props.label !== props.issuer) return props.label
  return ''
})

const initial = computed(() => {
  const t = title.value.trim()
  return t ? t.charAt(0).toUpperCase() : 'T'
})

const color = computed(() => {
  const key = (props.issuer || props.label || '').toLowerCase().trim()
  const known = {
    github: '#18191C',
    google: '#4285F4',
    microsoft: '#0052D9',
    微信: '#07C160',
    wechat: '#07C160',
    阿里云: '#FF6A00',
    aliyun: '#FF6A00',
  }
  if (known[key]) return known[key]
  const palette = ['#0052D9', '#00A870', '#F59500', '#D54941', '#7B5BFF', '#005F73', '#E85D04', '#3A5A40', '#9B2335', '#4D908E']
  const hash = hashString(key)
  return palette[hash % palette.length]
})

function hashString(s) {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h << 5) - h + s.charCodeAt(i)
  return Math.abs(h)
}

function nowFloor() {
  return Math.floor(Date.now() / 1000)
}

async function recompute() {
  if (!props.secret) {
    error.value = true
    code.value = ''
    remaining.value = period.value
    return
  }
  try {
    const p = period.value
    const nowMs = Date.now()
    code.value = await generateTotp(props.secret, {
      digits: props.digits || 6,
      period: p,
      algorithm: props.algorithm || 'SHA1',
      timestamp: nowMs,
    })
    error.value = false
  } catch {
    error.value = true
    code.value = ''
  }
  remaining.value = period.value - (nowFloor() % period.value)
}

function tick() {
  const p = period.value
  const floor = nowFloor()
  const rem = p - (floor % p)
  if (rem > remaining.value) recompute()
  else remaining.value = rem
}

onMounted(() => {
  recompute()
  timer = setInterval(tick, 1000)
})
onUnmounted(() => {
  if (timer) clearInterval(timer)
})

function formatCode(c) {
  if (!c) return '—'
  const mid = Math.ceil(c.length / 2)
  return c.slice(0, mid) + ' ' + c.slice(mid)
}

const codeDisplay = computed(() => formatCode(code.value))

function copy() {
  if (!code.value) {
    uni.showToast({ title: '暂无可用验证码', icon: 'none' })
    return
  }
  uni.setClipboardData({
    data: code.value,
    success: () => {
      setTimeout(() => {
        try { uni.setClipboardData({ data: '' }) } catch (e) {}
      }, 30000)
      uni.showToast({ title: '已复制，30s 后清除', icon: 'none' })
    },
  })
}
</script>

<template>
  <view class="totp-item" @click="copy">
    <view class="left">
      <view class="icon-square" :style="{ backgroundColor: color }">{{ initial }}</view>
      <view class="meta">
        <text class="title">{{ title }}</text>
        <text class="subtitle" v-if="subtitle">{{ subtitle }}</text>
      </view>
    </view>
    <text class="code" :class="{ error }">{{ error ? '密钥无效' : codeDisplay }}</text>
    <t-progress
      class="ring"
      theme="circle"
      size="micro"
      :percentage="percentage"
      :label="false"
      color="#0052D9"
      track-color="#E5E5E5"
    />
  </view>
</template>

<style scoped lang="scss">
.totp-item {
  display: flex;
  align-items: center;
  padding: 24rpx 0;
  border-bottom: 1rpx solid #F0F0F0;
}
.totp-item:last-child { border-bottom: none; }
.left {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 20rpx;
  min-width: 0;
}
.icon-square {
  width: 72rpx;
  height: 72rpx;
  border-radius: 16rpx;
  color: #FFFFFF;
  font-size: 32rpx;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
  flex: none;
}
.meta {
  display: flex;
  flex-direction: column;
  gap: 8rpx;
  min-width: 0;
}
.title {
  font-size: 30rpx;
  font-weight: 700;
  color: #18191C;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.subtitle {
  font-size: 24rpx;
  color: #999999;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.code {
  font-family: 'SF Mono', 'Roboto Mono', Menlo, Consolas, monospace;
  font-size: 36rpx;
  font-weight: 700;
  color: #0052D9;
  letter-spacing: 4rpx;
  margin-right: 20rpx;
  flex: none;
}
.code.error {
  color: #D54941;
  font-size: 26rpx;
  letter-spacing: 0;
}
.ring {
  flex: none;
}
</style>
