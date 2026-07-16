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
 * 设置页（受保护页面）
 *  - onShow 经 requireUnlocked 闸门：未初始化跳初始化向导、已初始化但未解锁跳解锁页。
 *  - 罗列安全设置、备份、意见反馈等入口。纯本地单设备应用，无云同步。
 *  - 自定义导航栏，需手动适配状态栏高度与颜色（App 端另设状态栏背景/样式）。
 */
import { ref, onMounted } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { vault } from '@/services/appVault.js'
import { requireUnlocked } from '@/utils/guard.js'

const s = ref({})
const statusBarHeight = ref(0)

onMounted(load)
onShow(load)
async function load() {
  if (!requireUnlocked()) return
  s.value = await vault.getSettings()
  const sys = uni.getSystemInfoSync()
  statusBarHeight.value = sys.statusBarHeight || 0
  // #ifdef APP-PLUS
  plus.navigator.setStatusBarBackground('#F5F5F5')
  plus.navigator.setStatusBarStyle('dark')
  // #endif
}

function go(url) {
  uni.navigateTo({ url })
}
function goBack() {
  uni.navigateBack()
}
</script>

<template>
  <view class="page-bg settings">
    <!-- 自定义导航 -->
    <view class="nav-bar" :style="{ paddingTop: statusBarHeight + 'px' }">
      <view class="nav-bar-inner">
        <view class="nav-btn" @click="goBack">
          <t-icon name="chevron-left" size="44rpx" color="#18191C" />
        </view>
        <view class="nav-title">设置</view>
        <view class="nav-btn" />
      </view>
    </view>

    <!-- 安全设置 -->
    <view class="card">
      <view class="setting-row" @click="go('/pages/settings/biometric')">
        <view class="row-icon blue">
          <t-icon name="fingerprint" size="40rpx" color="#0052D9" />
        </view>
        <text class="row-title">生物识别解锁</text>
        <t-icon name="chevron-right" size="36rpx" color="#BBBBBB" />
      </view>
      <view class="setting-row" @click="go('/pages/settings/2fa')">
        <view class="row-icon blue">
          <t-icon name="verify" size="40rpx" color="#0052D9" />
        </view>
        <text class="row-title">二次认证 (2FA)</text>
        <t-icon name="chevron-right" size="36rpx" color="#BBBBBB" />
      </view>
      <view class="setting-row" @click="go('/pages/security/security')">
        <view class="row-icon blue">
          <t-icon name="lock-on" size="40rpx" color="#0052D9" />
        </view>
        <text class="row-title">锁定与防暴</text>
        <t-icon name="chevron-right" size="36rpx" color="#BBBBBB" />
      </view>
      <view class="setting-row" @click="go('/pages/settings/changeMasterPassword')">
        <view class="row-icon blue">
          <t-icon name="key" size="40rpx" color="#0052D9" />
        </view>
        <text class="row-title">修改主密码</text>
        <t-icon name="chevron-right" size="36rpx" color="#BBBBBB" />
      </view>
    </view>

    <!-- 备份 -->
    <view class="card">
      <view class="setting-row" @click="go('/pages/backup/backup')">
        <view class="row-icon">
          <t-icon name="download" size="40rpx" color="#18191C" />
        </view>
        <text class="row-title">加密导出 (备份)</text>
        <t-icon name="chevron-right" size="36rpx" color="#BBBBBB" />
      </view>
    </view>

    <!-- 意见反馈 -->
    <view class="card">
      <view class="setting-row" @click="go('/pages/settings/feedback')">
        <view class="row-icon blue">
          <t-icon name="mail" size="40rpx" color="#0052D9" />
        </view>
        <text class="row-title">意见反馈</text>
        <t-icon name="chevron-right" size="36rpx" color="#BBBBBB" />
      </view>
    </view>
  </view>
</template>

<style scoped lang="scss">
.settings { min-height: 100vh; background: #F5F5F5; padding: 0 24rpx 60rpx; box-sizing: border-box; }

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
}

.card {
  margin-top: 24rpx;
  background: #FFFFFF;
  border-radius: 24rpx;
  box-shadow: 0 2rpx 12rpx rgba(0, 0, 0, 0.04);
  padding: 8rpx 28rpx;
}
.setting-row {
  display: flex;
  align-items: center;
  padding: 28rpx 0;
  border-bottom: 1rpx solid #F0F0F0;
}
.setting-row:last-child { border-bottom: none; }
.row-icon {
  width: 56rpx;
  height: 56rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-right: 20rpx;
}
.row-title {
  flex: 1;
  font-size: 30rpx;
  color: #18191C;
}
</style>
