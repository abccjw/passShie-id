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
 * 密码生成器页
 *  - 基于 crypto 安全随机源生成高强度密码（可选长度/字符类/排除易混淆字符），实时展示强度。
 *  - mode=select 时供编辑页调用：生成后经 uni.$emit('passwordGenerated') 回传父页面并自动返回。
 */
import { ref, computed, onUnmounted } from 'vue'
import { onLoad, onShow } from '@dcloudio/uni-app'
import {
  generatePassword,
  getPasswordGeneratorSettings,
  savePasswordGeneratorSettings,
} from '@/core/passwordGenerator.js'
import { evaluatePassword } from '@/core/strengthChecker.js'
import { setClipboardWithAutoClear } from '@/core/clipboard.js'
import { goBack as navGoBack } from '@/utils/nav.js'
import { useStatusBarHeight, toastSuccess } from '@/utils/ui.js'
import { dbg } from '@/utils/debug.js'

const settings = ref({
  length: 20,
  upper: true,
  lower: true,
  digits: true,
  symbols: true,
  excludeAmbiguous: false,
})

const password = ref('')
const { statusBarHeight } = useStatusBarHeight()
const selectMode = ref(false)
const error = ref('')

const strength = computed(() => evaluatePassword(password.value))
const strengthColor = computed(() => {
  if (strength.value.level === 'weak') return '#DC2626'
  if (strength.value.level === 'medium') return '#D97706'
  return '#16A34A'
})
const strengthLabel = computed(() => {
  if (strength.value.level === 'weak') return '弱'
  if (strength.value.level === 'medium') return '中'
  return '强'
})

let debounceTimer = null
function saveSettingsDebounced() {
  if (debounceTimer) clearTimeout(debounceTimer)
  debounceTimer = setTimeout(() => {
    savePasswordGeneratorSettings({ ...settings.value })
  }, 300)
}

// 拖动滑块时只更新数值显示（v-model），不实时重新生成密码；
// 仅在松手（dragend）时生成一次，避免拖动过程中频繁触发生成/强度评估导致卡顿。
function onLengthDragEnd(ctx) {
  if (typeof ctx?.value === 'number') settings.length = ctx.value
  dbg('generator', 'onLengthDragEnd value=', settings.length)
  generate()
  saveSettingsDebounced()
}

// 开关切换频率低，实时生成即可
function onToggle(key, e) {
  settings[key] = e.value
  dbg('generator', 'onToggle', key, '=', e.value)
  generate()
  saveSettingsDebounced()
}

function generate() {
  dbg('generator', 'generate len=', settings.length, 'upper=', settings.upper, 'lower=', settings.lower, 'digits=', settings.digits, 'symbols=', settings.symbols, 'excl=', settings.excludeAmbiguous)
  error.value = ''
  try {
    password.value = generatePassword({ ...settings.value })
    dbg('generator', 'generate 成功, 密码长度=', password.value.length)
  } catch (e) {
    error.value = e.message
    dbg('generator', 'generate 失败:', e.message)
  }
}

function copyPassword() {
  if (!password.value) return
  setClipboardWithAutoClear(password.value, '已复制')
}

function usePassword() {
  savePasswordGeneratorSettings({ ...settings.value })
  if (selectMode.value) {
    uni.$emit('passwordGenerated', password.value)
  } else {
    toastSuccess('已保存配置')
  }
  uni.navigateBack()
}

function goBack() {
  savePasswordGeneratorSettings({ ...settings.value })
  navGoBack()
}

onLoad((q) => {
  if (q.mode === 'select') selectMode.value = true
})

onShow(() => {
  const saved = getPasswordGeneratorSettings()
  settings.value = { ...saved }
  dbg('generator', 'onShow loaded len=', saved.length)
  generate()
})

onUnmounted(() => {
  if (debounceTimer) clearTimeout(debounceTimer)
})
</script>

<template>
  <view class="page-bg generator">
    <view class="nav-bar" :style="{ paddingTop: statusBarHeight + 'px' }">
      <view class="nav-bar-inner">
        <view class="nav-btn" @click="goBack">
          <t-icon name="chevron-left" size="44rpx" color="#18191C" />
        </view>
        <view class="nav-title">密码生成器</view>
        <view class="nav-btn" />
      </view>
    </view>

    <!-- 结果卡片 -->
    <view class="result-card">
      <text class="password-text">{{ password }}</text>
      <view class="strength-row">
        <view class="strength-dot" :style="{ background: strengthColor }" />
        <text class="strength-text" :style="{ color: strengthColor }">
          强度：{{ strengthLabel }}
        </text>
      </view>
      <view class="result-actions">
        <t-button theme="default" size="medium" class="action-btn" @click="generate">
          <t-icon name="refresh" size="32rpx" style="margin-right: 8rpx;" />
          换一个
        </t-button>
        <t-button theme="primary" size="medium" class="action-btn" @click="copyPassword">
          复制密码
        </t-button>
      </view>
    </view>

    <!-- 配置卡片 -->
    <view class="config-card">
      <view class="slider-row">
        <text class="config-label">长度</text>
        <text class="slider-value">{{ settings.length }}</text>
      </view>
      <t-slider
        v-model:value="settings.length"
        :min="6"
        :max="64"
        :step="1"
        :label="false"
        custom-style="--td-slider-active-color: #0052D9; --td-slider-default-color: #E5E5E5;"
        @dragend="onLengthDragEnd"
      />
      <view class="config-row">
        <text class="config-label">大写字母 A-Z</text>
        <t-switch
          :value="settings.upper"
          custom-style="--td-brand-color: #0052D9; --td-brand-color-active: #0048C0;"
          @change="(e) => onToggle('upper', e)"
        />
      </view>
      <view class="config-row">
        <text class="config-label">小写字母 a-z</text>
        <t-switch
          :value="settings.lower"
          custom-style="--td-brand-color: #0052D9; --td-brand-color-active: #0048C0;"
          @change="(e) => onToggle('lower', e)"
        />
      </view>
      <view class="config-row">
        <text class="config-label">数字 0-9</text>
        <t-switch
          :value="settings.digits"
          custom-style="--td-brand-color: #0052D9; --td-brand-color-active: #0048C0;"
          @change="(e) => onToggle('digits', e)"
        />
      </view>
      <view class="config-row">
        <text class="config-label">符号 !@#$%</text>
        <t-switch
          :value="settings.symbols"
          custom-style="--td-brand-color: #0052D9; --td-brand-color-active: #0048C0;"
          @change="(e) => onToggle('symbols', e)"
        />
      </view>
      <view class="config-row">
        <text class="config-label">排除易混淆字符 00 l1</text>
        <t-switch
          :value="settings.excludeAmbiguous"
          custom-style="--td-brand-color: #0052D9; --td-brand-color-active: #0048C0;"
          @change="(e) => onToggle('excludeAmbiguous', e)"
        />
      </view>
    </view>

    <text v-if="error" class="error-hint">{{ error }}</text>

    <view class="bottom-wrap">
      <t-button theme="primary" block size="large" @click="usePassword">
        {{ selectMode ? '使用此密码' : '使用此密码' }}
      </t-button>
    </view>
  </view>
</template>

<style scoped lang="scss">
.generator {
  padding: 0 24rpx 40rpx;
  min-height: 100vh;
  box-sizing: border-box;
}
.nav-bar {
  position: sticky;
  top: 0;
  left: 0;
  right: 0;
  z-index: 100;
  background: var(--bg);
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
}

.result-card {
  margin-top: 24rpx;
  padding: 40rpx 32rpx;
  background: #FFFFFF;
  border-radius: 24rpx;
  box-shadow: 0 2rpx 12rpx rgba(0, 0, 0, 0.04);
  display: flex;
  flex-direction: column;
  align-items: center;
}
.password-text {
  font-family: 'SF Mono', 'Menlo', 'Courier New', monospace;
  font-size: 44rpx;
  font-weight: 600;
  color: #18191C;
  text-align: center;
  word-break: break-all;
  line-height: 1.4;
}
.strength-row {
  margin-top: 20rpx;
  display: flex;
  align-items: center;
  gap: 8rpx;
}
.strength-dot {
  width: 12rpx;
  height: 12rpx;
  border-radius: 50%;
}
.strength-text {
  font-size: 28rpx;
  font-weight: 600;
}
.result-actions {
  margin-top: 32rpx;
  display: flex;
  align-items: center;
  gap: 20rpx;
  width: 100%;
}
.action-btn {
  flex: 1;
}

.config-card {
  margin-top: 24rpx;
  padding: 24rpx 32rpx;
  background: #FFFFFF;
  border-radius: 24rpx;
  box-shadow: 0 2rpx 12rpx rgba(0, 0, 0, 0.04);
}
.slider-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8rpx;
}
.config-label {
  font-size: 30rpx;
  color: #18191C;
}
.slider-value {
  font-size: 30rpx;
  color: #0052D9;
  font-weight: 600;
}
.config-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 24rpx 0;
  border-top: 1rpx solid #F0F0F0;
}
.config-row:first-of-type {
  border-top: none;
  padding-top: 20rpx;
}

.error-hint {
  display: block;
  margin-top: 24rpx;
  padding: 0 12rpx;
  font-size: 26rpx;
  color: #D54941;
  line-height: 1.4;
}

.bottom-wrap {
  margin-top: 40rpx;
  padding: 0 8rpx;
}
</style>
