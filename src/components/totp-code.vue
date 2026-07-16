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
 * totp-code.vue — 动态验证码展示组件（参考 2FA Auth 风格）
 *  - 根据 secret / algorithm / digits / period 自管理 1s 定时器
 *  - 展示当前码、线性倒计时、剩余时间、下一组验证码
 *  - 点击码/复制按钮可将当前码写入剪贴板（30s 后自动清除）
 *  - 密钥无效时显示占位并禁用倒计时
 */
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { generateTotp } from '@/core/totp.js'

const props = defineProps({
  secret: { type: String, default: '' },
  algorithm: { type: String, default: 'SHA1' },
  digits: { type: Number, default: 6 },
  period: { type: Number, default: 30 },
})

const code = ref('')
const nextCode = ref('')
const remaining = ref(props.period || 30)
const error = ref(false)
let timer = null

const period = computed(() => props.period || 30)

// 进度条比例：0 ~ 1
const progress = computed(() => {
  if (error.value) return 0
  return remaining.value / period.value
})

const barColor = computed(() =>
  remaining.value <= 5 ? 'var(--red)' : 'var(--brand)'
)

// 码按半分组展示（6 位 → 3 3，8 位 → 4 4）
function formatCode(c) {
  if (!c) return '—'
  const mid = Math.ceil(c.length / 2)
  return c.slice(0, mid) + ' ' + c.slice(mid)
}

const codeDisplay = computed(() => formatCode(code.value))
const nextCodeDisplay = computed(() => formatCode(nextCode.value))

function nowFloor() {
  return Math.floor(Date.now() / 1000)
}

async function recompute() {
  if (!props.secret) {
    error.value = true
    code.value = ''
    nextCode.value = ''
    remaining.value = period.value
    return
  }
  try {
    const p = period.value
    const nowMs = Date.now()
    const counter = Math.floor(nowMs / 1000 / p)
    code.value = await generateTotp(props.secret, {
      digits: props.digits || 6,
      period: p,
      algorithm: props.algorithm || 'SHA1',
      timestamp: nowMs,
    })
    nextCode.value = await generateTotp(props.secret, {
      digits: props.digits || 6,
      period: p,
      algorithm: props.algorithm || 'SHA1',
      timestamp: (counter + 1) * p * 1000,
    })
    error.value = false
  } catch {
    error.value = true
    code.value = ''
    nextCode.value = ''
  }
  remaining.value = period.value - (nowFloor() % period.value)
}

function tick() {
  const p = period.value
  const floor = nowFloor()
  const rem = p - (floor % p)
  // 步进跨越时间窗边界（rem 跳回接近 period），重新生成码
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

function copy() {
  if (!code.value) {
    uni.showToast({ title: '暂无可用验证码', icon: 'none' })
    return
  }
  uni.setClipboardData({
    data: code.value,
    success: () => {
      setTimeout(() => {
        try {
          uni.setClipboardData({ data: '' })
        } catch (e) {}
      }, 30000)
      uni.showToast({ title: '已复制，30s 后清除', icon: 'none' })
    },
  })
}
</script>

<template>
  <view class="totp-card" :class="{ error }">
    <view class="totp-header">
      <text class="totp-label">动态口令</text>
      <view class="copy-btn" @click="copy">
        <t-icon name="copy" size="28rpx" color="var(--brand)" />
        <text>复制验证码</text>
      </view>
    </view>

    <view class="code-wrap" @click="copy">
      <text class="code" :class="{ placeholder: error }">
        {{ error ? '密钥无效' : codeDisplay }}
      </text>
    </view>

    <text class="refresh-hint">
      {{ error ? '请检查密钥' : `${remaining} 秒后刷新` }}
    </text>

    <view class="progress-wrap">
      <view class="progress-track">
        <view
          class="progress-bar"
          :style="{ width: progress * 100 + '%', backgroundColor: barColor }"
        />
      </view>
    </view>

    <view class="totp-footer">
      <view class="info-box">
        <text class="info-label">剩余时间</text>
        <text class="info-value">{{ error ? '—' : remaining + ' 秒' }}</text>
      </view>
      <view class="info-box">
        <text class="info-label">下一组验证码</text>
        <text class="info-value">{{ nextCodeDisplay }}</text>
      </view>
    </view>
  </view>
</template>

<style scoped lang="scss">
.totp-card {
  padding: 28rpx;
  background: var(--surface-2);
  border-radius: var(--radius);
  display: flex;
  flex-direction: column;
  gap: 20rpx;
}
.totp-card.error {
  opacity: 0.9;
}
.totp-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.totp-label {
  font-size: 26rpx;
  font-weight: 700;
  color: var(--text-2);
}
.copy-btn {
  display: flex;
  align-items: center;
  gap: 8rpx;
  font-size: 24rpx;
  color: var(--brand);
  padding: 8rpx 4rpx;
}
.code-wrap {
  display: flex;
  justify-content: center;
  align-items: center;
  padding: 12rpx 0;
}
.code {
  font-family: 'SF Mono', 'Roboto Mono', Menlo, Consolas, monospace;
  font-size: 64rpx;
  font-weight: 800;
  letter-spacing: 8rpx;
  color: var(--text);
  line-height: 1.1;
}
.code.placeholder {
  font-size: 40rpx;
  font-weight: 600;
  color: var(--red);
  letter-spacing: 2rpx;
}
.refresh-hint {
  text-align: center;
  font-size: 24rpx;
  color: var(--text-3);
  margin-top: -8rpx;
}
.progress-wrap {
  padding: 4rpx 0;
}
.progress-track {
  height: 8rpx;
  background: var(--border);
  border-radius: 4rpx;
  overflow: hidden;
}
.progress-bar {
  height: 100%;
  border-radius: 4rpx;
  transition: width 0.3s linear, background-color 0.3s ease;
}
.totp-footer {
  display: flex;
  gap: 20rpx;
  margin-top: 4rpx;
}
.info-box {
  flex: 1;
  background: var(--bg);
  border-radius: var(--radius);
  padding: 16rpx;
  display: flex;
  flex-direction: column;
  gap: 6rpx;
}
.info-label {
  font-size: 22rpx;
  color: var(--text-3);
}
.info-value {
  font-size: 28rpx;
  font-weight: 700;
  color: var(--text);
  font-family: 'SF Mono', 'Roboto Mono', Menlo, Consolas, monospace;
}
</style>
