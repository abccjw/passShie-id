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
 * 自定义 TabBar —— 仅 H5 端生效；App 端由原生 tabBar 接管（见 pages.json 的 tabBar 配置）。
 *  - 四个 tab 的中/高亮图标分别取自 static/tabbar 的 xxx.png 与 xxx-active.png。
 *  - 高亮态采用品牌蓝胶囊（图标+文字横向排列），其余为灰字竖排。
 *  - 通过 getCurrentPages() 比对 route 实时定位当前 tab（uni 自定义 tabBar 不会自动同步选中态）。
 */
import { ref, onMounted } from 'vue'

const tabs = [
  { pagePath: '/pages/vault/vault', text: '保险库', icon: '/static/tabbar/vault.png', activeIcon: '/static/tabbar/vault-active.png' },
  { pagePath: '/pages/authenticator/authenticator', text: 'TOTP', icon: '/static/tabbar/totp.png', activeIcon: '/static/tabbar/totp-active.png' },
  { pagePath: '/pages/files/files', text: '文件', icon: '/static/tabbar/files.png', activeIcon: '/static/tabbar/files-active.png' },
  { pagePath: '/pages/profile/profile', text: '我的', icon: '/static/tabbar/profile.png', activeIcon: '/static/tabbar/profile-active.png' },
]

const selected = ref(0)

function updateSelected() {
  const pages = getCurrentPages()
  const current = pages[pages.length - 1]
  const route = current ? current.route : ''
  const idx = tabs.findIndex((t) => {
    const target = t.pagePath.replace(/^\//, '')
    return route === target
  })
  selected.value = idx >= 0 ? idx : 0
}

function onSelect(index) {
  if (index === selected.value) return
  const tab = tabs[index]
  selected.value = index
  uni.switchTab({ url: tab.pagePath })
}

onMounted(updateSelected)
</script>

<template>
  <view class="tab-bar">
    <view
      v-for="(tab, index) in tabs"
      :key="tab.pagePath"
      class="tab-item"
      @click="onSelect(index)"
    >
      <view class="tab-pill" :class="{ active: selected === index }">
        <image
          class="tab-icon"
          :src="selected === index ? tab.activeIcon : tab.icon"
          mode="aspectFit"
        />
        <text class="tab-label" :class="{ active: selected === index }">{{ tab.text }}</text>
      </view>
    </view>
  </view>
</template>

<style scoped lang="scss">
.tab-bar {
  position: fixed;
  bottom: 0;
  left: 0;
  right: 0;
  z-index: 1000;
  height: 112rpx;
  padding-bottom: env(safe-area-inset-bottom);
  background: #FFFFFF;
  box-shadow: 0 -2rpx 12rpx rgba(0, 0, 0, 0.04);
  display: flex;
  align-items: center;
  justify-content: space-around;
}
.tab-item {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 100%;
}
.tab-pill {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  gap: 4rpx;
  min-width: 72rpx;
  height: 72rpx;
  padding: 0 8rpx;
  border-radius: 36rpx;
  transition: all 0.2s ease;
}
.tab-pill.active {
  flex-direction: row;
  gap: 8rpx;
  background: #0052D9;
  padding: 0 28rpx;
}
.tab-icon {
  width: 40rpx;
  height: 40rpx;
  flex: none;
}
.tab-label {
  font-size: 22rpx;
  color: #5E5E5E;
  line-height: 1;
}
.tab-label.active {
  color: #FFFFFF;
  font-size: 26rpx;
  font-weight: 600;
}
</style>
