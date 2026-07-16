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
 * 发现页（工具聚合入口）
 *  - 以宫格罗列安全工具与数据管理入口（身份验证器/健康/分类/标签/回收站/安全设置）。
 *  - 备份与恢复入口暂时屏蔽，待功能完善后恢复。
 */
import { reactive } from 'vue'
import { vault } from '@/services/appVault.js'

const items = reactive([
  { icon: 'key-filled', title: '身份验证器', desc: '扫描查看动态码', url: '/pages/authenticator/authenticator', color: '#0d9488' },
  { icon: 'heart', title: '密码健康', desc: '弱密码 / 重复密码', url: '/pages/health/health', color: '#dc2626' },
  { icon: 'app', title: '分类管理', desc: '按名称归类', url: '/pages/categories/categories', color: '#0d9488' },
  { icon: 'usergroup', title: '标签管理', desc: '创建 / 合并', url: '/pages/tags/tags', color: '#2563eb' },
  { icon: 'delete', title: '回收站', desc: '恢复 / 彻底清除', url: '/pages/trash/trash', color: '#d97706' },
  // 备份与恢复页面暂时屏蔽，待功能完善后恢复
  // { icon: 'verify', title: '备份与恢复', desc: '加密导出 .enc', url: '/pages/backup/backup', color: '#7c3aed' },
  { icon: 'setting', title: '安全设置', desc: '锁屏 / 擦除', url: '/pages/security/security', color: '#52525b' },
])

function go(url) {
  uni.navigateTo({ url })
}
</script>

<template>
  <view class="page-bg discover">
    <view class="banner">
      <view class="b-title">发现</view>
      <view class="b-sub">安全工具与数据管理</view>
    </view>
    <view class="card">
      <t-grid :column="2" :border="false">
        <t-grid-item
          v-for="it in items"
          :key="it.title"
          :icon="{ name: it.icon, color: it.color, size: '48rpx' }"
          :text="it.title"
          :description="it.desc"
          @click="go(it.url)"
        />
      </t-grid>
    </view>
  </view>
</template>

<style scoped lang="scss">
.discover { padding: 24rpx; }
.banner { padding: 20rpx 12rpx 28rpx; }
.b-title { font-size: 44rpx; font-weight: 800; }
.b-sub { color: var(--text-2); font-size: 26rpx; margin-top: 6rpx; }
</style>
