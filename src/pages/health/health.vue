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
 * 密码健康体检页（受保护页面）
 *  - 调用 vault.healthCheck：统计弱密码、重复密码组（基于确定性指纹），并列出明细供逐条处理。
 */
import { ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { vault } from '@/services/appVault.js'
import { requireUnlocked } from '@/utils/guard.js'
import { goEdit } from '@/utils/nav.js'
import { toast, toastSuccess, toastError } from '@/utils/ui.js'

const report = ref(null)
const loading = ref(false)

async function run() {
  if (!requireUnlocked()) return
  loading.value = true
  try {
    report.value = await vault.healthCheck()
  } catch (e) {
    toastError(e)
  } finally {
    loading.value = false
  }
}
function openEntry(id) {
  goEdit(id)
}
onShow(run)
</script>

<template>
  <view class="page-bg health">
    <view class="summary" v-if="report">
      <view class="s-card weak">
        <view class="num">{{ report.weakCount }}</view>
        <view class="lbl">弱密码</view>
      </view>
      <view class="s-card dup">
        <view class="num">{{ report.duplicateGroupCount }}</view>
        <view class="lbl">重复密码组</view>
      </view>
      <view class="s-card total">
        <view class="num">{{ report.total }}</view>
        <view class="lbl">账号总数</view>
      </view>
    </view>

    <view class="sec" v-if="report && report.weak.length">
      <view class="sec-title">⚠️ 弱密码（{{ report.weakCount }}）</view>
      <view class="card">
        <t-cell v-for="w in report.weak" :key="w.id" :title="w.title" :note="w.categoryName" :bordered="false" @click="openEntry(w.id)" />
      </view>
    </view>

    <view class="sec" v-if="report && report.duplicates.length">
      <view class="sec-title">🔁 重复使用的密码（{{ report.duplicateGroupCount }} 组）</view>
      <view class="card" v-for="g in report.duplicates" :key="g.fingerprint">
        <view class="grp-head">{{ g.count }} 个条目使用相同密码</view>
        <t-cell v-for="e in g.entries" :key="e.id" :title="e.title" :bordered="false" @click="openEntry(e.id)" />
      </view>
    </view>

    <t-empty v-if="report && report.weakCount === 0 && report.duplicateGroupCount === 0" icon="check-circle" description="未发现弱密码或重复密码，继续保持 🎉" />

    <t-button theme="primary" size="large" block :loading="loading" @click="run">重新体检</t-button>
    <view class="note">本地只读计算，不联网、不展示明文（PRD §5.24）。</view>
  </view>
</template>

<style scoped lang="scss">
.health { padding: 24rpx; }
.summary { display: flex; gap: 16rpx; margin-bottom: 24rpx; }
.s-card { flex: 1; border-radius: 16rpx; padding: 24rpx; text-align: center; color: #fff; }
.s-card.weak { background: var(--red); } .s-card.dup { background: var(--amber); } .s-card.total { background: var(--brand); }
.num { font-size: 48rpx; font-weight: 800; }
.lbl { font-size: 22rpx; opacity: 0.9; }
.sec { margin-bottom: 24rpx; }
.sec-title { font-size: 28rpx; font-weight: 700; padding: 12rpx 8rpx; }
.grp-head { font-size: 24rpx; color: var(--text-2); padding: 16rpx 28rpx 0; }
.note { text-align: center; color: var(--text-3); font-size: 22rpx; margin: 16rpx 0; }
</style>
