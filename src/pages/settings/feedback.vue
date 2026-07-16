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
 * 意见反馈页
 *  - 因 APP 完全离线、不联网、不发送任何请求，故未内置在线提交通道。
 *  - 用户需自行截图报错/反馈页面并附文字说明，发送至反馈邮箱 hba7@foxmail.com。
 *  - 采用自定义导航栏（navigationStyle: custom），需手动适配状态栏高度与状态栏颜色（App 端另设状态栏背景/样式）。
 */
import { ref, onMounted } from 'vue'
import { onShow } from '@dcloudio/uni-app'

const statusBarHeight = ref(0)
const feedbackEmail = 'hba7@foxmail.com'

onMounted(load)
onShow(load)
function load() {
  const sys = uni.getSystemInfoSync()
  statusBarHeight.value = sys.statusBarHeight || 0
  // #ifdef APP-PLUS
  plus.navigator.setStatusBarBackground('#F5F5F5')
  plus.navigator.setStatusBarStyle('dark')
  // #endif
}

function goBack() {
  uni.navigateBack()
}

function copyEmail() {
  uni.setClipboardData({
    data: feedbackEmail,
    success: () => uni.showToast({ title: '邮箱已复制', icon: 'success' }),
    fail: () => uni.showToast({ title: '复制失败', icon: 'none' }),
  })
}
</script>

<template>
  <view class="page-bg feedback">
    <!-- 自定义导航 -->
    <view class="nav-bar" :style="{ paddingTop: statusBarHeight + 'px' }">
      <view class="nav-bar-inner">
        <view class="nav-btn" @click="goBack">
          <t-icon name="chevron-left" size="44rpx" color="#18191C" />
        </view>
        <view class="nav-title">意见反馈</view>
        <view class="nav-btn" />
      </view>
    </view>

    <!-- 头部 -->
    <view class="hero">
      <view class="hero-badge">
        <t-icon name="mail" size="64rpx" color="#FFFFFF" />
      </view>
      <view class="hero-title">意见反馈</view>
      <view class="hero-sub">您的每一条反馈，都会让这个保险箱更可靠</view>
    </view>

    <!-- 说明卡片 -->
    <view class="card">
      <view class="para">
        <view class="para-icon">
          <t-icon name="info-circle" size="36rpx" color="#0052D9" />
        </view>
        <view class="para-text">
          因 APP 完全不联网，也不发送任何请求，所以没有内置在线提交通道。
        </view>
      </view>

      <view class="para">
        <view class="para-icon">
          <t-icon name="edit" size="36rpx" color="#0052D9" />
        </view>
        <view class="para-text">
          意见反馈烦请<text class="hl">截图报错</text>或者<text class="hl">需要反馈的页面</text>，并加以说明后，发送到下方邮箱即可。
        </view>
      </view>

      <!-- 邮箱区块 -->
      <view class="email-box">
        <view class="eb-label">
          <t-icon name="mail" size="30rpx" color="#0052D9" />
          <text>反馈邮箱</text>
        </view>
        <view class="eb-mail">{{ feedbackEmail }}</view>
        <t-button theme="primary" size="medium" block @click="copyEmail">复制邮箱地址</t-button>
      </view>

      <view class="thanks">
        <t-icon name="thumb-up" size="32rpx" color="#0052D9" />
        <text>感谢您的反馈，我们会认真阅读每一封邮件。</text>
      </view>
    </view>
  </view>
</template>

<style scoped lang="scss">
.feedback {
  min-height: 100vh;
  background: #F5F5F5;
  padding: 0 24rpx 60rpx;
  box-sizing: border-box;
}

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

.hero {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 48rpx 0 40rpx;
}
.hero-badge {
  width: 128rpx;
  height: 128rpx;
  border-radius: 32rpx;
  background: linear-gradient(135deg, #0052D9 0%, #2B8AFF 100%);
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 12rpx 28rpx rgba(0, 82, 217, 0.28);
}
.hero-title {
  margin-top: 24rpx;
  font-size: 40rpx;
  font-weight: 700;
  color: #18191C;
}
.hero-sub {
  margin-top: 12rpx;
  font-size: 24rpx;
  color: #8A8F99;
}

.card {
  margin-top: 8rpx;
  background: #FFFFFF;
  border-radius: 24rpx;
  box-shadow: 0 2rpx 12rpx rgba(0, 0, 0, 0.04);
  padding: 36rpx 28rpx 32rpx;
}

.para {
  display: flex;
  align-items: flex-start;
  padding: 18rpx 0;
}
.para-icon {
  width: 48rpx;
  height: 44rpx;
  display: flex;
  align-items: center;
  flex-shrink: 0;
}
.para-text {
  flex: 1;
  font-size: 28rpx;
  line-height: 1.75;
  color: #44474D;
}
.hl {
  color: #0052D9;
  font-weight: 600;
}

.email-box {
  margin: 28rpx 0 8rpx;
  padding: 28rpx 24rpx;
  background: linear-gradient(135deg, #EAF2FF 0%, #F4F8FF 100%);
  border: 1rpx solid #D6E4FF;
  border-radius: 20rpx;
}
.eb-label {
  display: flex;
  align-items: center;
  font-size: 24rpx;
  color: #0052D9;
  font-weight: 600;
  margin-bottom: 12rpx;
}
.eb-label text {
  margin-left: 8rpx;
}
.eb-mail {
  font-size: 34rpx;
  font-weight: 700;
  color: #18191C;
  letter-spacing: 0.5rpx;
  word-break: break-all;
  margin-bottom: 24rpx;
}

.thanks {
  display: flex;
  align-items: center;
  margin-top: 28rpx;
  font-size: 26rpx;
  color: #8A8F99;
  line-height: 1.6;
}
.thanks text {
  margin-left: 10rpx;
  flex: 1;
}
</style>
