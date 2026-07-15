<script setup>
import { ref } from 'vue'
import { generatePassword } from '@/core/passwordGenerator.js'

const length = ref(16)
const upper = ref(true)
const lower = ref(true)
const digits = ref(true)
const symbols = ref(true)
const excludeAmbiguous = ref(false)
const result = ref('')
const error = ref('')

function generate() {
  error.value = ''
  try {
    result.value = generatePassword({
      length: length.value,
      upper: upper.value,
      lower: lower.value,
      digits: digits.value,
      symbols: symbols.value,
      excludeAmbiguous: excludeAmbiguous.value,
    })
  } catch (e) {
    error.value = e.message
  }
}
function copy() {
  if (!result.value) return
  uni.setClipboardData({
    data: result.value,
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
generate()
</script>

<template>
  <view class="page-bg generator">
    <view class="card result">
      <text class="pw">{{ result }}</text>
      <view class="btns">
        <t-button theme="primary" size="small" @click="copy">复制</t-button>
        <t-button theme="default" size="small" @click="generate">换一个</t-button>
      </view>
    </view>

    <view class="card form">
      <t-cell title="长度" :bordered="false">
        <template #note>
          <t-stepper v-model:value="length" :min="8" :max="64" />
        </template>
      </t-cell>
      <t-cell title="大写字母 A-Z" :bordered="false"><template #note><t-switch v-model:value="upper" /></template></t-cell>
      <t-cell title="小写字母 a-z" :bordered="false"><template #note><t-switch v-model:value="lower" /></template></t-cell>
      <t-cell title="数字 0-9" :bordered="false"><template #note><t-switch v-model:value="digits" /></template></t-cell>
      <t-cell title="符号 !@#" :bordered="false"><template #note><t-switch v-model:value="symbols" /></template></t-cell>
      <t-cell title="排除易混淆字符" :bordered="false"><template #note><t-switch v-model:value="excludeAmbiguous" /></template></t-cell>
    </view>
    <text v-if="error" class="err">{{ error }}</text>
    <t-button theme="primary" size="large" block @click="generate">生成密码</t-button>
  </view>
</template>

<style scoped lang="scss">
.generator { padding: 24rpx; }
.result { padding: 32rpx; margin-bottom: 24rpx; }
.pw { font-family: monospace; font-size: 36rpx; word-break: break-all; display: block; }
.btns { display: flex; gap: 16rpx; margin-top: 24rpx; }
.form { margin-bottom: 24rpx; }
.err { display: block; color: var(--red); font-size: 24rpx; padding: 12rpx 24rpx; }
</style>
