<script setup>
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
function purge(item) {
  uni.showModal({
    title: '彻底删除',
    content: `「${item.title}」将被永久删除且不可恢复，确定？`,
    success: async (r) => {
      if (r.confirm) {
        await vault.purgeEntry(item.id)
        await load()
      }
    },
  })
}
function emptyAll() {
  uni.showModal({
    title: '清空回收站',
    content: '将永久删除全部已删除条目，不可恢复。',
    success: async (r) => {
      if (r.confirm) {
        await vault.emptyTrash()
        await load()
      }
    },
  })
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
            <text class="op danger" @click.stop="purge(e)">清除</text>
          </view>
        </template>
      </t-cell>
      <t-empty v-if="list.length === 0" description="回收站为空" />
    </view>
    <t-button v-if="list.length" theme="danger" size="large" block variant="outline" @click="emptyAll">
      清空回收站
    </t-button>
  </view>
</template>

<style scoped lang="scss">
.trash { padding: 24rpx; }
.ops { display: flex; gap: 20rpx; }
.op { color: var(--brand); font-size: 26rpx; }
.op.danger { color: var(--red); }
</style>
