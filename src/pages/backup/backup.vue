<script setup>
import { ref, onMounted } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { vault } from '@/services/appVault.js'
import { requireUnlocked } from '@/utils/guard.js'

const forced = ref(false)
const exporting = ref(false)
const recovering = ref(false)
const phrase = ref('')
const showPhrase = ref(false)

onLoad((q) => {
  forced.value = q.first === '1'
})
onMounted(() => {
  if (!requireUnlocked()) return
})

async function doExport() {
  // 敏感操作触发 2FA（演示）：此处以确认弹窗模拟第二道闸门
  uni.showModal({
    title: '加密导出（敏感操作）',
    content: '加密导出需第二因子校验，演示环境以确认代替。确定导出 .enc？',
    success: async (r) => {
      if (!r.confirm) return
      exporting.value = true
      try {
        const exp = await vault.exportVault('vault-backup-' + Date.now())
        const json = JSON.stringify(exp.payload)
        // 真实环境写入 .enc 文件（plus.io / FileSystemManager）；此处以剪贴板分发便于演示
        uni.setClipboardData({
          data: json,
          success: () => uni.showToast({ title: '已生成加密导出（已复制到剪贴板）', icon: 'none' }),
        })
      } catch (e) {
        uni.showToast({ title: e.message, icon: 'none' })
      } finally {
        exporting.value = false
      }
    },
  })
}

async function showRecovery() {
  if (!vault.isUnlocked()) {
    uni.showToast({ title: '请先解锁', icon: 'none' })
    return
  }
  // F-03 修复：离线恢复短语改为 BIP39 风格助记词（24 词，带校验和），由 wrappedRecoverySeed 还原种子后编码。
  // 该短语可在新设备/忘记主密码时经 recoverWithMnemonic 重建 VEK 与 SM2，明文绝不落盘。
  try {
    phrase.value = await vault.getRecoveryPhrase()
    showPhrase.value = true
  } catch (e) {
    uni.showToast({ title: e.message, icon: 'none' })
  }
}
</script>

<template>
  <view class="page-bg backup">
    <view class="forced" v-if="forced">
      🔒 强制备份引导：首次设置主密码后须完成「加密导出」或「离线恢复短语」至少一种，方可安全使用。主密码与备份皆失将真正不可恢复。
    </view>

    <view class="card block">
      <view class="b-title">加密导出（.enc）</view>
      <view class="b-desc">以 VEK 封装导出完整保险库，需主密码方可解密恢复。建议离线妥善保管。</view>
      <t-button theme="primary" size="large" block :loading="exporting" @click="doExport">导出加密文件</t-button>
    </view>

    <view class="card block">
      <view class="b-title">离线恢复短语（BIP39 助记词）</view>
      <view class="b-desc">24 个英文单词，可在新设备/忘记主密码时直接重建保险库。切勿截图、勿存云端。</view>
      <t-button theme="default" size="large" block @click="showRecovery">查看恢复短语</t-button>
    </view>

    <t-dialog :visible="showPhrase" title="离线恢复短语（24 词助记词）" :close-on-overlay-click="false" close-btn @close="showPhrase=false">
      <template #content>
        <view class="phrase">{{ phrase }}</view>
        <view class="ph-warn">⚠️ 整页禁截屏；手抄离线保存，离开即清。</view>
      </template>
    </t-dialog>
  </view>
</template>

<style scoped lang="scss">
.backup { padding: 24rpx; }
.forced { background: var(--amber-bg); color: var(--amber); font-size: 24rpx; padding: 20rpx; border-radius: 12rpx; margin-bottom: 24rpx; line-height: 1.6; }
.block { padding: 28rpx; margin-bottom: 24rpx; }
.b-title { font-size: 32rpx; font-weight: 800; }
.b-desc { color: var(--text-2); font-size: 24rpx; margin: 12rpx 0 24rpx; line-height: 1.6; }
.phrase { font-family: monospace; font-size: 28rpx; word-break: break-all; background: var(--surface-2); padding: 20rpx; border-radius: 12rpx; }
.ph-warn { color: var(--red); font-size: 22rpx; margin-top: 16rpx; }
</style>
