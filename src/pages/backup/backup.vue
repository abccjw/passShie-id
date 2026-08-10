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
 * 备份与恢复页（v10 重写，导入导出全面开放）
 *
 * 提供两类通道，各自都有「文件」与「文本」两条路径，确保任何机型上至少一条可用：
 *
 *  1. 加密备份（.enc）—— 完整保险库快照（含 TOTP），以 VEK 加密，需同一保险库方可恢复。
 *  2. 明文备份（.txt / JSON）—— 仅账号与备忘录，可读、可跨设备迁移，务必妥善保管。
 *
 * 导入的容错解析统一走 parseBackupJson：先严格 JSON.parse，失败则截取 {…} 区间、
 * 剔除 U+FFFD 与非法控制字符后重试，并在彻底失败时给出含字节数与预览的诊断信息。
 */
import { ref, computed } from 'vue'
import { onLoad, onShow } from '@dcloudio/uni-app'
import { vault } from '@/services/appVault.js'
import { requireUnlocked } from '@/utils/guard.js'
import { addAuditLog, AuditTypes } from '@/services/auditLog.js'
import {
  exportTextFile,
  importTextFile,
  readClipboardText,
  writeClipboardText,
  normalizeText,
} from '@/utils/fileIO.js'
import { toast, toastSuccess, toastError } from '@/utils/ui.js'
import { dbg } from '@/utils/debug.js'

const forced = ref(false)
const busy = ref('') // '' | 'export-enc' | 'import-enc' | 'export-plain' | 'import-plain'

// 粘贴导入面板
const pasteOpen = ref(false)
const pasteText = ref('')
const pasteTarget = ref('plain') // 'plain' | 'enc'

// 弹窗
const confirmEncExport = ref(false)
const confirmClipboard = ref(false)
const lastResult = ref('')
const resultVisible = ref(false)

const isBusy = computed(() => busy.value !== '')

onLoad((q) => {
  forced.value = q.first === '1'
})
onShow(() => {
  // 调起系统「另存为」/「选择文件」对话框时 App 会短暂进入后台，返回时同样会触发 onShow。
  // 此时导出/导入流程仍在进行中，若执行路由闸门会把用户弹去锁屏页并中断操作，故直接跳过。
  if (isBusy.value) return
  requireUnlocked()
})

/* ----------------------------- 通用辅助 ------------------------------ */

function ensureUnlocked() {
  if (!vault.isUnlocked()) {
    toast('请先解锁保险库')
    return false
  }
  return true
}

function timestamp() {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

/**
 * 容错解析备份 JSON。
 * @param {string} raw 原始文本
 * @param {object} [meta] 诊断用元信息（字节数、读取策略）
 * @returns {{data:object, lenient:boolean}}
 */
function parseBackupJson(raw, meta = {}) {
  const text = normalizeText(raw)
  if (!text) throw new Error('内容为空，请确认文件或粘贴的文本不为空')

  try {
    return { data: JSON.parse(text), lenient: false }
  } catch (strictErr) {
    // 容错：截取首个 { 与末个 } 之间的内容，剔除替换字符与非法控制字符后重试
    const first = text.indexOf('{')
    const last = text.lastIndexOf('}')
    if (first === -1 || last === -1 || last <= first) {
      throw new Error(buildParseError(strictErr, text, meta, '内容里找不到完整的 { … } 结构'))
    }
    let cleaned = text.slice(first, last + 1)
    const beforeLen = cleaned.length
    cleaned = cleaned.replace(/\uFFFD/g, '')
    cleaned = cleaned.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    try {
      const data = JSON.parse(cleaned)
      dbg('backup', '容错解析成功，清理字符数=', beforeLen - cleaned.length)
      return { data, lenient: true }
    } catch (lenientErr) {
      throw new Error(buildParseError(lenientErr, cleaned, meta, '已尝试截取并清理损坏字符仍无法解析'))
    }
  }
}

function buildParseError(err, text, meta, hint) {
  const preview = text.length > 80 ? text.slice(0, 80) + '…' : text
  const parts = ['不是有效的备份文件']
  if (hint) parts.push(hint)
  if (meta.size) parts.push(`字节数 ${meta.size}`)
  if (meta.via) parts.push(`读取方式 ${meta.via}`)
  parts.push(err && err.message ? err.message : '解析失败')
  parts.push(`开头内容：${preview}`)
  return parts.join(' | ')
}

function showResult(msg) {
  lastResult.value = msg
  resultVisible.value = true
}

/* -------------------------- 1. 加密备份导出 --------------------------- */

function askExportEncrypted() {
  if (!ensureUnlocked()) return
  confirmEncExport.value = true
}

async function doExportEncrypted() {
  confirmEncExport.value = false
  if (!ensureUnlocked()) return
  busy.value = 'export-enc'
  try {
    const exp = await vault.exportVault('vault-backup')
    const envelope = {
      app: 'password-manager',
      schema: 'vault-encrypted',
      version: 1,
      exportedAt: new Date().toISOString(),
      payload: exp.payload,
    }
    const fileName = `pm-vault-${timestamp()}.enc.txt`
    await exportTextFile(fileName, JSON.stringify(envelope))
    addAuditLog(AuditTypes.EXPORT_BACKUP, 'success')
    showResult(`加密备份已保存：${fileName}\n\n该文件已用保险库密钥加密，仅能在本保险库中恢复。请离线妥善保管。`)
  } catch (e) {
    handleActionError(e, '导出失败')
  } finally {
    busy.value = ''
  }
}

/* -------------------------- 2. 加密备份恢复 --------------------------- */

async function importEncryptedFromFile() {
  if (!ensureUnlocked()) return
  busy.value = 'import-enc'
  try {
    const picked = await importTextFile()
    dbg('backup', '加密恢复：读取成功 via=', picked.via, 'size=', picked.size)
    await applyEncryptedImport(picked.content, { size: picked.size, via: picked.via })
  } catch (e) {
    handleActionError(e, '恢复失败')
  } finally {
    busy.value = ''
  }
}

async function applyEncryptedImport(raw, meta) {
  const { data, lenient } = parseBackupJson(raw, meta)
  // 兼容两种形态：v10 信封 { schema:'vault-encrypted', payload } 与早期直接导出的裸 payload
  const payload = data && data.schema === 'vault-encrypted' ? data.payload : data
  if (!payload || typeof payload !== 'object') {
    throw new Error('文件内容不是加密备份格式')
  }
  let res
  try {
    res = await vault.importVault(payload)
  } catch (e) {
    throw new Error('解密失败：该备份可能来自其他保险库，或文件已损坏')
  }
  addAuditLog(AuditTypes.IMPORT_BACKUP, 'success')
  uni.$emit('entryUpdated')
  const typeText = res.typeStats
    ? '（' + Object.entries(res.typeStats).map(([k, v]) => `${k === 'totp' ? '动态验证码' : k === 'account' ? '账号' : k === 'memo' ? '备忘录' : k}${v}条`).join('、') + '）'
    : ''
  const hint = (res.typeStats && res.typeStats.totp && !res.typeStats.account && !res.typeStats.memo)
    ? '\n\nTOTP 动态验证码请切换到「动态验证码」标签页查看。'
    : ''
  showResult(
    `加密备份恢复完成。\n\n导入条目：${res.imported}${typeText}\n合并后总数：${res.merged}` +
      (res.autoResolved ? `\n自动处理冲突：${res.autoResolved}` : '') +
      (lenient ? '\n\n注意：文件含损坏字符，已启用容错解析，建议核对数据后重新导出一份备份。' : '') +
      hint
  )
}

/* -------------------------- 3. 明文导出 ------------------------------ */

async function exportPlain() {
  if (!ensureUnlocked()) return
  busy.value = 'export-plain'
  try {
    const data = await vault.exportPlainEntries()
    const json = JSON.stringify(data, null, 2)
    const fileName = `pm-accounts-memos-${timestamp()}.txt`
    await exportTextFile(fileName, json)
    addAuditLog(AuditTypes.EXPORT_PLAIN, 'success')
    showResult(`已导出 ${data.count} 条记录：${fileName}\n\n文件为明文 JSON，任何人都能直接阅读，请妥善保管或及时删除。`)
  } catch (e) {
    handleActionError(e, '导出失败')
  } finally {
    busy.value = ''
  }
}

function askCopyPlain() {
  if (!ensureUnlocked()) return
  confirmClipboard.value = true
}

async function doCopyPlain() {
  confirmClipboard.value = false
  if (!ensureUnlocked()) return
  busy.value = 'export-plain'
  try {
    const data = await vault.exportPlainEntries()
    await writeClipboardText(JSON.stringify(data, null, 2))
    addAuditLog(AuditTypes.EXPORT_PLAIN, 'success')
    toastSuccess(`已复制 ${data.count} 条记录`)
  } catch (e) {
    handleActionError(e, '复制失败')
  } finally {
    busy.value = ''
  }
}

/* -------------------------- 4. 明文导入 ------------------------------ */

async function importPlainFromFile() {
  if (!ensureUnlocked()) return
  busy.value = 'import-plain'
  try {
    const picked = await importTextFile()
    dbg('backup', '明文导入：读取成功 via=', picked.via, 'size=', picked.size)
    await applyPlainImport(picked.content, { size: picked.size, via: picked.via })
  } catch (e) {
    handleActionError(e, '导入失败')
  } finally {
    busy.value = ''
  }
}

async function applyPlainImport(raw, meta) {
  const { data, lenient } = parseBackupJson(raw, meta)
  if (data.schema !== 'account-memo-plain') {
    throw new Error('不是本应用导出的账号 / 备忘录文件')
  }
  const res = await vault.importPlainEntries(data)
  addAuditLog(AuditTypes.IMPORT_PLAIN, 'success')
  uni.$emit('entryUpdated')
  showResult(
    `导入完成。\n\n新增：${res.added}\n更新：${res.updated}` +
      (res.skipped ? `\n跳过：${res.skipped}` : '') +
      (lenient ? '\n\n注意：文件含损坏字符，已启用容错解析，建议核对数据后重新导出一份备份。' : '')
  )
}

/* --------------------- 5. 兜底通道：粘贴文本导入 ---------------------- */

function openPaste(target) {
  if (!ensureUnlocked()) return
  pasteTarget.value = target
  pasteText.value = ''
  pasteOpen.value = true
}

function closePaste() {
  pasteOpen.value = false
  pasteText.value = ''
}

async function fillFromClipboard() {
  try {
    const text = await readClipboardText()
    if (!text) {
      toast('剪贴板为空')
      return
    }
    pasteText.value = text
    toast(`已读取 ${text.length} 个字符`)
  } catch (e) {
    toastError(e, '读取剪贴板失败')
  }
}

async function submitPaste() {
  if (!ensureUnlocked()) return
  const raw = pasteText.value
  if (!normalizeText(raw)) {
    toast('请先粘贴备份内容')
    return
  }
  const isEnc = pasteTarget.value === 'enc'
  busy.value = isEnc ? 'import-enc' : 'import-plain'
  try {
    const meta = { size: 0, via: 'paste' }
    if (isEnc) {
      await applyEncryptedImport(raw, meta)
    } else {
      await applyPlainImport(raw, meta)
    }
    closePaste()
  } catch (e) {
    handleActionError(e, '导入失败')
  } finally {
    busy.value = ''
  }
}

/* ----------------------------- 错误处理 ------------------------------ */

function handleActionError(e, fallback) {
  const msg = e && e.message ? e.message : fallback
  // 用户主动取消系统对话框不算错误，静默处理
  if (msg.indexOf('取消') !== -1) return
  // 长错误信息用弹窗展示，短的用 toast，避免诊断信息被截断
  if (msg.length > 24) {
    showResult(msg)
  } else {
    toastError(msg, fallback)
  }
}
</script>

<template>
  <view class="page-bg backup">
    <view class="forced" v-if="forced">
      🔒 首次设置主密码后，强烈建议立刻完成一次「加密备份」。主密码遗忘将导致数据永久无法解密。
    </view>

    <!-- ============ 加密备份（完整保险库） ============ -->
    <view class="group-title">加密备份（完整保险库）</view>

    <view class="card block">
      <view class="b-title">导出加密备份</view>
      <view class="b-desc">
        导出完整保险库快照（含动态验证码），内容以保险库密钥加密，文件本身不可直接阅读。
        仅能在本保险库中恢复，请离线妥善保管。
      </view>
      <t-button
        theme="primary"
        size="large"
        block
        :loading="busy === 'export-enc'"
        :disabled="isBusy"
        @click="askExportEncrypted"
      >导出加密备份</t-button>
    </view>

    <view class="card block">
      <view class="b-title">从加密备份恢复</view>
      <view class="b-desc">
        选择此前导出的加密备份文件，与本地数据智能合并（同一条目保留最新版本），不会清空现有数据。
      </view>
      <t-button
        theme="default"
        size="large"
        block
        :loading="busy === 'import-enc'"
        :disabled="isBusy"
        @click="importEncryptedFromFile"
      >选择文件恢复</t-button>
      <view class="alt-link" @click="openPaste('enc')">选择文件不可用？改用粘贴文本恢复</view>
    </view>

    <!-- ============ 明文备份（账号 / 备忘录） ============ -->
    <view class="group-title">明文备份（账号 / 备忘录）</view>

    <view class="card block">
      <view class="b-title">导出账号与备忘录</view>
      <view class="b-desc">
        导出为可读的 .txt 文件（JSON 格式，不含动态验证码），便于查看与跨设备迁移。
      </view>
      <view class="warn-tip">⚠️ 明文文件包含全部密码，任何人拿到即可直接阅读。</view>
      <t-button
        theme="default"
        size="large"
        block
        :loading="busy === 'export-plain'"
        :disabled="isBusy"
        @click="exportPlain"
      >导出为 TXT 文件</t-button>
      <view class="alt-link" @click="askCopyPlain">或复制到剪贴板</view>
    </view>

    <view class="card block">
      <view class="b-title">导入账号与备忘录</view>
      <view class="b-desc">
        选择此前导出的 .txt 文件，按「类型 + 标题 + 账号」去重恢复，已存在的条目会被更新。
        建议导入前先做一次加密备份。
      </view>
      <t-button
        theme="default"
        size="large"
        block
        :loading="busy === 'import-plain'"
        :disabled="isBusy"
        @click="importPlainFromFile"
      >选择文件导入</t-button>
      <view class="alt-link" @click="openPaste('plain')">选择文件不可用？改用粘贴文本导入</view>
    </view>

    <!-- ============ 兜底：粘贴文本导入 ============ -->
    <view class="card block paste-panel" v-if="pasteOpen">
      <view class="b-title">{{ pasteTarget === 'enc' ? '粘贴加密备份内容' : '粘贴备份文本' }}</view>
      <view class="b-desc">
        用文件管理器或记事本打开导出的备份文件，全选复制，再回到这里粘贴。
        这条通道完全不依赖系统文件接口，在任何机型上都可用。
      </view>
      <textarea
        class="paste-area"
        v-model="pasteText"
        placeholder="在此长按粘贴备份内容（JSON 文本）"
        :maxlength="-1"
      />
      <view class="paste-meta">已输入 {{ pasteText.length }} 个字符</view>
      <view class="paste-actions">
        <t-button theme="default" size="medium" @click="fillFromClipboard">从剪贴板读取</t-button>
        <t-button theme="default" size="medium" @click="closePaste">取消</t-button>
        <t-button
          theme="primary"
          size="medium"
          :loading="isBusy"
          :disabled="isBusy"
          @click="submitPaste"
        >确认导入</t-button>
      </view>
    </view>

    <!-- ============ 弹窗 ============ -->
    <t-dialog
      :visible="confirmEncExport"
      title="导出加密备份"
      confirm-btn="确定导出"
      cancel-btn="取消"
      @confirm="doExportEncrypted"
      @cancel="confirmEncExport = false"
      @close="confirmEncExport = false"
    >
      <template #content>
        <view class="dlg-text">即将导出完整保险库的加密快照，接下来会弹出系统「另存为」对话框供你选择保存位置。</view>
      </template>
    </t-dialog>

    <t-dialog
      :visible="confirmClipboard"
      title="复制明文到剪贴板"
      confirm-btn="仍要复制"
      cancel-btn="取消"
      @confirm="doCopyPlain"
      @cancel="confirmClipboard = false"
      @close="confirmClipboard = false"
    >
      <template #content>
        <view class="dlg-text">
          剪贴板内容可能被其他应用读取。请确认粘贴到安全的位置，并在使用后立即清空剪贴板。
        </view>
      </template>
    </t-dialog>

    <t-dialog
      :visible="resultVisible"
      title="操作结果"
      confirm-btn="知道了"
      @confirm="resultVisible = false"
      @close="resultVisible = false"
    >
      <template #content>
        <view class="dlg-text result-text">{{ lastResult }}</view>
      </template>
    </t-dialog>
  </view>
</template>

<style scoped lang="scss">
.backup { padding: 24rpx; padding-bottom: 60rpx; }
.forced { background: var(--amber-bg); color: var(--amber); font-size: 24rpx; padding: 20rpx; border-radius: 12rpx; margin-bottom: 24rpx; line-height: 1.6; }
.group-title { font-size: 26rpx; color: #8a8f99; padding: 12rpx 8rpx 12rpx; }
.block { padding: 28rpx; margin-bottom: 24rpx; }
.b-title { font-size: 32rpx; font-weight: 800; }
.b-desc { color: var(--text-2); font-size: 24rpx; margin: 12rpx 0 20rpx; line-height: 1.6; }
.warn-tip { color: var(--red); font-size: 22rpx; margin-bottom: 20rpx; line-height: 1.5; }
.alt-link { margin-top: 20rpx; text-align: center; font-size: 24rpx; color: #0052D9; }

.paste-panel { border: 2rpx solid #0052D9; }
.paste-area {
  width: 100%;
  min-height: 280rpx;
  padding: 20rpx;
  box-sizing: border-box;
  background: var(--surface-2, #F5F5F5);
  border-radius: 12rpx;
  font-size: 24rpx;
  font-family: monospace;
  line-height: 1.5;
  color: var(--text-1);
}
.paste-meta { font-size: 22rpx; color: var(--text-2); margin: 12rpx 0 20rpx; }
.paste-actions { display: flex; gap: 16rpx; }
.paste-actions > * { flex: 1; }

.dlg-text { font-size: 26rpx; line-height: 1.7; color: var(--text-1); }
.result-text { white-space: pre-wrap; word-break: break-all; max-height: 640rpx; overflow-y: auto; }
</style>
