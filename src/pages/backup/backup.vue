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
 * 备份与恢复页
 *  - 三类导出入口：
 *    1) 加密导出（.enc）：经 vault.exportVault 以 VEK 封装整库，需主密码解密恢复。
 *    2) 离线恢复短语：BIP39 24 词助记词，可重建 VEK 与 SM2 私钥（明文绝不落盘）。
 *    3) 明文 JSON 导出/导入（账号+备忘录）：导出为 .txt（内容为 JSON），App 端经系统「另存为」(SAF) 自选位置，无权限依赖；H5 端走 Blob 下载。
 *  - 所有敏感操作均写入本地审计日志（auditLog）。
 *  - 首次设置主密码后由 q.first=1 触发强制备份引导。
 */
import { ref, onMounted } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { vault } from '@/services/appVault.js'
import { requireUnlocked } from '@/utils/guard.js'
import { addAuditLog, AuditTypes } from '@/services/auditLog.js'
import { exportTextFile, importTextFile, saveTextFileViaSAF } from '@/utils/fileIO.js'
import { toast, toastSuccess, toastError } from '@/utils/ui.js'
import { dbg } from '@/utils/debug.js'

const forced = ref(false)
const exporting = ref(false)
const importing = ref(false)
const recovering = ref(false)
const phrase = ref('')
const showPhrase = ref(false)

onLoad((q) => {
  forced.value = q.first === '1'
})
onMounted(() => {
  if (!requireUnlocked()) return
})

const exportVisible = ref(false)
const exportPath = ref('')
const showExportPath = ref(false)

function askExport() {
  // 敏感操作触发 2FA（演示）：此处以确认弹窗模拟第二道闸门
  exportVisible.value = true
}
async function confirmExport() {
  exportVisible.value = false
  exporting.value = true
  try {
    const exp = await vault.exportVault('vault-backup-' + Date.now())
    const json = JSON.stringify(exp.payload)
    addAuditLog(AuditTypes.EXPORT_BACKUP, 'success')
    // 真实环境写入 .enc 文件（plus.io / FileSystemManager）；此处以剪贴板分发便于演示
    uni.setClipboardData({
      data: json,
      success: () => toast('已生成加密导出（已复制到剪贴板）'),
    })
  } catch (e) {
    toastError(e)
  } finally {
    exporting.value = false
  }
}

async function showRecovery() {
  if (!vault.isUnlocked()) {
    toast('请先解锁')
    return
  }
  // F-03 修复：离线恢复短语改为 BIP39 风格助记词（24 词，带校验和），由 wrappedRecoverySeed 还原种子后编码。
  // 该短语可在新设备/忘记主密码时经 recoverWithMnemonic 重建 VEK 与 SM2，明文绝不落盘。
  try {
    phrase.value = await vault.getRecoveryPhrase()
    showPhrase.value = true
  } catch (e) {
    toastError(e)
  }
}

// —— 明文 JSON 导出 / 导入（账号与备忘录）——
async function exportPlain() {
  if (!vault.isUnlocked()) {
    toast('请先解锁')
    return
  }
  exporting.value = true
  try {
    const data = await vault.exportPlainEntries()
    const json = JSON.stringify(data, null, 2)
    const fileName = `pm-accounts-memos-${formatDate(new Date())}.txt`
    // #ifdef H5
    await exportTextFile(fileName, json)
    addAuditLog(AuditTypes.EXPORT_PLAIN, 'success')
    exportPath.value = fileName
    showExportPath.value = true
    // #endif
    // #ifndef H5
    // App 端：调起系统「另存为」对话框，用户自选文件夹 + 文件名（无需任何权限）
    const { path } = await saveTextFileViaSAF(fileName, json)
    addAuditLog(AuditTypes.EXPORT_PLAIN, 'success')
    toastSuccess('已保存到您选择的位置')
    // #endif
  } catch (e) {
    const msg = e && e.message ? e.message : '导出失败'
    if (msg.indexOf('取消') === -1) {
      toast(msg)
    }
  } finally {
    exporting.value = false
  }
}

function copyExportPath() {
  if (!exportPath.value) return
  uni.setClipboardData({
    data: exportPath.value,
    success: () => toast('路径已复制'),
  })
  showExportPath.value = false
}

async function importPlain() {
  if (!vault.isUnlocked()) {
    toast('请先解锁')
    return
  }
  importing.value = true
  try {
    const pick = await importTextFile()
    const content = pick.content
    const bytesLen = pick.bytesLen
    const hexHead = pick.hexHead
    dbg('backup', 'importPlain bytesLen=', bytesLen, 'hexHead=', hexHead, 'contentLen=', content.length)
    let normalized = String(content || '').trim()
    // 去除 UTF-8 BOM（部分系统 TXT 编辑器会带）
    if (normalized.charCodeAt(0) === 0xFEFF) {
      normalized = normalized.slice(1)
    }
    let data
    let parseMode = 'strict'
    try {
      data = JSON.parse(normalized)
    } catch (e) {
      // 容错：尝试找首个 '{' 与末个 '}' 之间的内容，去掉 U+FFFD 与非法控制字符后再 parse
      // 场景：导出链路在某些 5+ Runtime 桥层会把中文字节替换成 EF BF BD（U+FFFD），
      //       或在文件末尾追加了非 ASCII 脏字节，导致整篇 JSON 不合法。
      const first = normalized.indexOf('{')
      const last = normalized.lastIndexOf('}')
      if (first === -1 || last === -1 || last <= first) {
        // 截取原始内容前 80 字符 + 错误消息，方便用户对照
        const preview = normalized.length > 80 ? normalized.slice(0, 80) + '…' : normalized
        console.error('[backup] JSON.parse 失败（非对象结构）: bytesLen=', bytesLen, 'hexHead=', hexHead, 'err=', e.message, 'preview=', preview)
        throw new Error(`文件不是有效的 JSON：${e.message} | 前 80 字符: ${preview}`)
      }
      let cleaned = normalized.slice(first, last + 1)
      // 移除 U+FFFD（被桥层替换的脏字符）
      cleaned = cleaned.replace(/\uFFFD/g, '')
      // 移除非法控制字符（除 \t \n \r），避免 JSON.parse 在字符串外遇到 \0 等
      cleaned = cleaned.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
      try {
        data = JSON.parse(cleaned)
        parseMode = 'lenient'
        dbg('backup', 'JSON.parse 严格失败后用容错解析成功，cleanedLen=', cleaned.length, '移除U+FFFD=', normalized.slice(first, last + 1).length - cleaned.length)
      } catch (e2) {
        const preview = (cleaned.length > 100 ? cleaned.slice(0, 100) + '…' : cleaned)
        console.error('[backup] 容错解析仍失败: bytesLen=', bytesLen, 'hexHead=', hexHead, 'err=', e2.message, 'preview=', preview)
        throw new Error(`文件不是有效的 JSON：${e2.message} | 已尝试截取 {...} 并清理 U+FFFD / 控制字符仍失败 | 前 100 字符: ${preview}`)
      }
    }
    if (data.schema !== 'account-memo-plain') {
      throw new Error('不是本应用导出的密码/备忘录文件')
    }
    const res = await vault.importPlainEntries(data)
    addAuditLog(AuditTypes.IMPORT_PLAIN, 'success')
    const modeHint = parseMode === 'lenient' ? '（容错解析，原文件含损坏字符）' : ''
    toast(`导入完成：新增${res.added} 更新${res.updated}${res.skipped ? ' 跳过' + res.skipped : ''} ${modeHint}`)
    uni.$emit('entryUpdated')
  } catch (e) {
    toastError(e, '导入失败')
  } finally {
    importing.value = false
  }
}

function formatDate(d) {
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}
</script>

<template>
  <view class="page-bg backup">
    <!-- 强制备份引导（引用已隐藏功能，一并隐藏；功能保留，去掉 v-if 恢复） -->
    <view class="forced" v-if="false">
      🔒 强制备份引导：首次设置主密码后须完成「加密导出」或「离线恢复短语」至少一种，方可安全使用。主密码遗忘将导致数据永久无法解密。
    </view>

    <!-- 加密导出（.enc）已隐藏（功能保留，去掉 v-if 恢复） -->
    <view class="card block" v-if="false">
      <view class="b-title">加密导出（.enc）</view>
      <view class="b-desc">以 VEK 封装导出完整保险库，需主密码方可解密恢复。建议离线妥善保管。</view>
      <t-button theme="primary" size="large" block :loading="exporting" @click="askExport">导出加密文件</t-button>
    </view>

    <!-- 离线恢复短语（BIP39 助记词）已隐藏（功能保留，去掉 v-if 恢复） -->
    <view class="card block" v-if="false">
      <view class="b-title">离线恢复短语（BIP39 助记词）</view>
      <view class="b-desc">24 个英文单词，可在新设备/忘记主密码时直接重建保险库。切勿截图、勿存云端。</view>
      <t-button theme="default" size="large" block @click="showRecovery">查看恢复短语</t-button>
    </view>

    <!-- 明文 JSON 导入导出已隐藏（v9.x 在 Android 15 + targetSdkVersion >= 29 + 5+ Runtime 组合下 content:// URI 无法被任何 plus.io API 识别）。
         如需恢复，把下面 v-if="false" 改成 v-if="true"，同时需将 manifest.json 的 targetSdkVersion 降至 28 -->
    <view class="group-title" v-if="false">明文 JSON（账号 / 备忘录）</view>
    <view class="card block" v-if="false">
      <view class="b-title">导出密码与备忘录</view>
      <view class="b-desc">导出为可读的 .txt 文件（内容为 JSON 格式，不含动态验证码），可用于查看或跨设备迁移。文件为明文，请妥善保管。</view>
      <t-button theme="default" size="large" block :loading="exporting" @click="exportPlain">导出 TXT 文件（JSON 内容）</t-button>
    </view>

    <view class="card block" v-if="false">
      <view class="b-title">导入密码与备忘录</view>
      <view class="b-desc">选择此前导出的 .txt 文件（JSON 内容），按标题/账号去重恢复（已存在则更新）。导入前建议先做一次加密导出以防万一。</view>
      <t-button theme="default" size="large" block :loading="importing" @click="importPlain">选择 TXT 文件导入</t-button>
    </view>

    <t-dialog :visible="showPhrase" title="离线恢复短语（24 词助记词）" :close-on-overlay-click="false" close-btn confirm-btn="我知道了" @confirm="showPhrase=false" @close="showPhrase=false">
      <template #content>
        <view class="phrase">{{ phrase }}</view>
        <view class="ph-warn">⚠️ 整页禁截屏；手抄离线保存，离开即清。</view>
      </template>
    </t-dialog>

    <t-dialog
      :visible="exportVisible"
      title="加密导出（敏感操作）"
      content="加密导出需第二因子校验，演示环境以确认代替。确定导出 .enc？"
      confirm-btn="确定导出"
      cancel-btn="取消"
      @confirm="confirmExport"
      @cancel="exportVisible=false"
      @close="exportVisible=false"
    />

    <t-dialog
      :visible="showExportPath"
      title="导出成功"
      content="文件已保存到以下路径："
      confirm-btn="复制路径"
      cancel-btn="关闭"
      @confirm="copyExportPath"
      @cancel="showExportPath=false"
      @close="showExportPath=false"
    >
      <template #content>
        <view class="export-path">{{ exportPath }}</view>
      </template>
    </t-dialog>
  </view>
</template>

<style scoped lang="scss">
.backup { padding: 24rpx; }
.forced { background: var(--amber-bg); color: var(--amber); font-size: 24rpx; padding: 20rpx; border-radius: 12rpx; margin-bottom: 24rpx; line-height: 1.6; }
.group-title { font-size: 26rpx; color: #8a8f99; padding: 24rpx 8rpx 12rpx; }
.block { padding: 28rpx; margin-bottom: 24rpx; }
.b-title { font-size: 32rpx; font-weight: 800; }
.b-desc { color: var(--text-2); font-size: 24rpx; margin: 12rpx 0 24rpx; line-height: 1.6; }
.phrase { font-family: monospace; font-size: 28rpx; word-break: break-all; background: var(--surface-2); padding: 20rpx; border-radius: 12rpx; }
.ph-warn { color: var(--red); font-size: 22rpx; margin-top: 16rpx; }
.export-path { font-family: monospace; font-size: 26rpx; word-break: break-all; background: var(--surface-2); padding: 20rpx; border-radius: 12rpx; line-height: 1.5; color: var(--text-1); }
</style>
