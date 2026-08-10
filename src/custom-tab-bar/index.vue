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

import { ref, onMounted } from 'vue'
import TIcon from '@tdesign/uniapp/icon/icon.vue'

const tabs = [
  { pagePath: '/pages/vault/vault', text: '保险库', icon: 'secured' },
  { pagePath: '/pages/authenticator/authenticator', text: 'TOTP', icon: 'time' },
  { pagePath: '/pages/profile/profile', text: '我的', icon: 'user' },
]

const selected = ref(0)
const inactiveColor = '#71717a'
const activeColor = '#0052D9'

function updateSelected() {
  const pages = getCurrentPages()
  const current = pages[pages.length - 1]
  const route = current ? current.route : ''
  const idx = tabs.findIndex((t) => t.pagePath.replace(/^\//, '') === route)
  selected.value = idx >= 0 ? idx : 0
}

function onSelect(index) {
  if (index === selected.value) return
  selected.value = index
  uni.switchTab({ url: tabs[index].pagePath })
}

onMounted(() => {
  updateSelected()
})
</script>

<template>
  <view class="custom-tab-bar">
    <view
      v-for="(tab, index) in tabs"
      :key="tab.pagePath"
      class="tab-item"
      :class="{ active: selected === index }"
      @click="onSelect(index)"
    >
      <t-icon
        class="tab-icon"
        :name="tab.icon"
        size="48rpx"
        :color="selected === index ? activeColor : inactiveColor"
      />
      <text class="tab-text" :style="{ color: selected === index ? activeColor : inactiveColor }">
        {{ tab.text }}
      </text>
    </view>
    <view class="safe-area-bottom" />
  </view>
</template>

<style lang="scss" scoped>
.custom-tab-bar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  display: flex;
  align-items: flex-end;
  justify-content: space-around;
  background-color: #ffffff;
  border-top: 1rpx solid #e4e4e7;
  padding-top: 12rpx;
  z-index: 1000;
}

.tab-item {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding-bottom: 12rpx;
}

.tab-icon {
  margin-bottom: 6rpx;
}

.tab-text {
  font-size: 22rpx;
  line-height: 1;
}

.safe-area-bottom {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: constant(safe-area-inset-bottom);
  height: env(safe-area-inset-bottom);
  background-color: #ffffff;
  pointer-events: none;
}
</style>
