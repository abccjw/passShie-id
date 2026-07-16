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
 * 标签管理页（受保护页面）
 *  - 列出全部标签及条目数；支持新建、合并（源并入目标，条目关联自动迁移）。
 */
import { ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { vault } from '@/services/appVault.js'
import { requireUnlocked } from '@/utils/guard.js'

const list = ref([])
const showAdd = ref(false)
const newName = ref('')
const showMerge = ref(false)
const mergeSrc = ref('')
const mergeDst = ref('')

async function load() {
  if (!requireUnlocked()) return
  list.value = await vault.listTags()
}
function openAdd() {
  newName.value = ''
  showAdd.value = true
}
async function confirmAdd() {
  try {
    await vault.addTag(newName.value.trim())
    showAdd.value = false
    await load()
  } catch (e) {
    uni.showToast({ title: e.message, icon: 'none' })
  }
}
function openMerge() {
  mergeSrc.value = ''
  mergeDst.value = ''
  showMerge.value = true
}
async function confirmMerge() {
  if (mergeSrc.value === mergeDst.value) {
    uni.showToast({ title: '源与目标不能相同', icon: 'none' })
    return
  }
  try {
    await vault.mergeTag(mergeSrc.value, mergeDst.value)
    showMerge.value = false
    await load()
  } catch (e) {
    uni.showToast({ title: e.message, icon: 'none' })
  }
}
const deleteVisible = ref(false)
const deleteTarget = ref(null)
function askRemove(t) {
  deleteTarget.value = t
  deleteVisible.value = true
}
async function confirmDelete() {
  if (deleteTarget.value) {
    try {
      await vault.deleteTag(deleteTarget.value.name)
      await load()
    } catch (e) {
      uni.showToast({ title: e.message, icon: 'none' })
    }
  }
  deleteVisible.value = false
}
function closeDelete() {
  deleteVisible.value = false
}
onShow(load)
</script>

<template>
  <view class="page-bg tags">
    <view class="card">
      <t-cell v-for="t in list" :key="t.id" :title="t.name" :note="String(t.count)" :bordered="false">
        <template #right-icon>
          <view class="ops">
            <text class="op" @click.stop="openMerge">合并</text>
            <text class="op danger" @click.stop="askRemove(t)">删除</text>
          </view>
        </template>
      </t-cell>
      <t-empty v-if="list.length === 0" description="暂无标签" />
    </view>

    <t-button theme="primary" size="large" block @click="openAdd">新建标签</t-button>

    <t-dialog :visible="showAdd" title="新建标签" confirm-btn="确定" cancel-btn="取消" @confirm="confirmAdd" @cancel="showAdd=false" @close="showAdd=false">
      <template #content><t-input v-model:value="newName" placeholder="标签名称" /></template>
    </t-dialog>
    <t-dialog :visible="showMerge" title="合并标签" confirm-btn="确定" cancel-btn="取消" @confirm="confirmMerge" @cancel="showMerge=false" @close="showMerge=false">
      <template #content>
        <t-input v-model:value="mergeSrc" placeholder="源标签名称" />
        <t-input v-model:value="mergeDst" placeholder="目标标签名称" style="margin-top: 16rpx" />
      </template>
    </t-dialog>
    <t-dialog
      :visible="deleteVisible"
      title="删除标签"
      :content="`确定删除标签「${deleteTarget ? deleteTarget.name : ''}」？关联条目将移除该标签。`"
      confirm-btn="删除"
      cancel-btn="取消"
      @confirm="confirmDelete"
      @cancel="closeDelete"
      @close="closeDelete"
    />
  </view>
</template>

<style scoped lang="scss">
.tags { padding: 24rpx; }
.ops { display: flex; gap: 20rpx; }
.op { color: var(--brand); font-size: 26rpx; }
.op.danger { color: var(--red); }
</style>
