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
 * 回收站页（受保护页面）
 *  - 展示已软删除条目，支持恢复（回保险库）或彻底删除（物理删除，不可恢复）。
 */
import { ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { vault } from '@/services/appVault.js'
import { requireUnlocked } from '@/utils/guard.js'

const list = ref([])

async function load() {
  if (!requireUnlocked()) return
  const all = await vault.listEntries({ includeDeleted: true })
  // listEntries(includeDeleted:true) 会返回全部条目，回收站仅展示已软删除的条目
  list.value = all.filter((e) => e.deletedAt)
}
function restore(item) {
  vault.restoreEntry(item.id).then(load)
}
const confirmVisible = ref(false)
const confirmTitle = ref('')
const confirmContent = ref('')
const confirmAction = ref(null)
function askPurge(item) {
  confirmTitle.value = '彻底删除'
  confirmContent.value = `「${item.title}」将被永久删除且不可恢复，确定？`
  confirmAction.value = async () => {
    await vault.purgeEntry(item.id)
    await load()
  }
  confirmVisible.value = true
}
function askEmptyAll() {
  confirmTitle.value = '清空回收站'
  confirmContent.value = '将永久删除全部已删除条目，不可恢复。'
  confirmAction.value = async () => {
    await vault.emptyTrash()
    await load()
  }
  confirmVisible.value = true
}
async function confirmDo() {
  confirmVisible.value = false
  const action = confirmAction.value
  confirmAction.value = null
  if (action) await action()
}
function closeConfirm() {
  confirmVisible.value = false
  confirmAction.value = null
}
onShow(load)
</script>

<template>
  <view class="page-bg trash">
    <view class="card">
      <t-cell v-for="e in list" :key="e.id" :title="e.title" :note="e.categoryName" :bordered="false">
        <template #right-icon>
          <view class="ops">
            <text class="op" @click.stop="restore(e)">恢复</text>
            <text class="op danger" @click.stop="askPurge(e)">清除</text>
          </view>
        </template>
      </t-cell>
      <t-empty v-if="list.length === 0" description="回收站为空" />
    </view>
    <t-button v-if="list.length" theme="danger" size="large" block variant="outline" @click="askEmptyAll">
      清空回收站
    </t-button>

    <t-dialog
      :visible="confirmVisible"
      :title="confirmTitle"
      :content="confirmContent"
      confirm-btn="确定"
      cancel-btn="取消"
      @confirm="confirmDo"
      @cancel="closeConfirm"
      @close="closeConfirm"
    />
  </view>
</template>

<style scoped lang="scss">
.trash { padding: 24rpx; }
.ops { display: flex; gap: 20rpx; }
.op { color: var(--brand); font-size: 26rpx; }
.op.danger { color: var(--red); }
</style>
