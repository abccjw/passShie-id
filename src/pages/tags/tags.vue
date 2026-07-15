<script setup>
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
function remove(t) {
  uni.showModal({
    title: '删除标签',
    content: `确定删除标签「${t.name}」？关联条目将移除该标签。`,
    success: async (r) => {
      if (r.confirm) {
        await vault.deleteTag(t.name)
        await load()
      }
    },
  })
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
            <text class="op danger" @click.stop="remove(t)">删除</text>
          </view>
        </template>
      </t-cell>
      <t-empty v-if="list.length === 0" description="暂无标签" />
    </view>

    <t-button theme="primary" size="large" block @click="openAdd">新建标签</t-button>

    <t-dialog :visible="showAdd" title="新建标签" @confirm="confirmAdd" @close="showAdd=false">
      <template #content><t-input v-model:value="newName" placeholder="标签名称" /></template>
    </t-dialog>
    <t-dialog :visible="showMerge" title="合并标签" @confirm="confirmMerge" @close="showMerge=false">
      <template #content>
        <t-input v-model:value="mergeSrc" placeholder="源标签名称" />
        <t-input v-model:value="mergeDst" placeholder="目标标签名称" style="margin-top: 16rpx" />
      </template>
    </t-dialog>
  </view>
</template>

<style scoped lang="scss">
.tags { padding: 24rpx; }
.ops { display: flex; gap: 20rpx; }
.op { color: var(--brand); font-size: 26rpx; }
.op.danger { color: var(--red); }
</style>
