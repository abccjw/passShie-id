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
 * biometric-enable-dialog.vue — 开启生物识别的密码确认弹窗
 *  - 受控组件（v-model:visible）；确认时把主密码 emit 给父页面，由其调用 enableBiometric 校验并落库。
 */
import { ref, watch } from 'vue'

const props = defineProps({ visible: Boolean })
const emit = defineEmits(['update:visible', 'confirm', 'cancel'])

const password = ref('')
const showPwd = ref(false)

watch(() => props.visible, (val) => {
  if (val) {
    password.value = ''
    showPwd.value = false
  }
})

function onConfirm() {
  emit('confirm', password.value)
  emit('update:visible', false)
}

function onCancel() {
  emit('cancel')
  emit('update:visible', false)
}

function onClose() {
  emit('update:visible', false)
}
</script>

<template>
  <t-dialog
    :visible="visible"
    title="开启生物识别"
    confirm-btn="确定"
    cancel-btn="取消"
    @confirm="onConfirm"
    @cancel="onCancel"
    @close="onClose"
  >
    <template #content>
      <view class="dialog-body">
        <text class="dialog-desc">请输入主密码以绑定生物识别</text>
        <view class="input-row">
          <t-input
            v-model:value="password"
            :type="showPwd ? 'text' : 'password'"
            placeholder="主密码"
            borderless
            clearable
          >
            <template #suffix-icon>
              <t-icon
                :name="showPwd ? 'browse' : 'browse-off'"
                size="40rpx"
                color="#18191C"
                @click="showPwd = !showPwd"
              />
            </template>
          </t-input>
        </view>
      </view>
    </template>
  </t-dialog>
</template>

<style scoped lang="scss">
.dialog-body {
  padding: 8rpx 0 16rpx;
}
.dialog-desc {
  display: block;
  font-size: 28rpx;
  color: #5E5E5E;
  margin-bottom: 24rpx;
}
.input-row {
  background: #F5F5F5;
  border-radius: 12rpx;
  padding: 8rpx 16rpx;
}
</style>
