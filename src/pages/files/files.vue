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
 * 文件保险箱页（受保护页面）
 *  - 列出以 VEK 加密存储的本地文件（身份证/护照/文本等）；上传经 pickFile 跨平台选文件并以 AES-GCM 加密落盘。
 *  - 图片/文本类文件可解密预览（图片构 data URL，文本 base64 解码）；删除为物理删除（不可恢复）。
 *  - 自定义导航栏，适配状态栏高度/颜色。
 */
import { ref, onMounted, onUnmounted } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { requireUnlocked } from '@/utils/guard.js'
import { useStatusBarHeight, toastSuccess, toastError } from '@/utils/ui.js'
import { b64ToBytes, bytesToB64 } from '@/core/crypto.js'
import { dbg, dbgErr } from '@/utils/debug.js'
import {
  listFiles,
  addFile,
  deleteFile,
  getDecryptedBase64,
  getDecryptedBytes,
  isImage,
  isText,
  formatSize,
  formatDate,
  pickFile,
  mimeType,
} from '@/services/fileVault.js'

const { statusBarHeight } = useStatusBarHeight()
const files = ref([])
const loading = ref(false)
const previewFile = ref(null)
const previewUrl = ref('')
const previewText = ref('')
const showPreview = ref(false)
const previewObjectUrl = ref('') // H5 端 createObjectURL 产生的 URL，关闭时需 revoke
const previewLocalPath = ref('') // App 端临时文件虚拟路径，关闭时需删除
const showTextDialog = ref(false)
const actionSheetVisible = ref(false)
const actionSheetItems = ref([])
const currentFile = ref(null)
const deleteConfirmVisible = ref(false)
const pendingDeleteFile = ref(null)

onMounted(() => {
  if (!requireUnlocked()) return
  // #ifdef APP-PLUS
  plus.navigator.setStatusBarBackground('#F5F5F5')
  plus.navigator.setStatusBarStyle('dark')
  // #endif
})

onShow(() => {
  loadFiles()
})

onUnmounted(() => {
  if (previewUrl.value) {
    // #ifdef H5
    URL.revokeObjectURL(previewUrl.value)
    // #endif
  }
})

function loadFiles() {
  files.value = listFiles()
  dbg('files', 'loadFiles 数量=', files.value.length)
}

async function onUpload() {
  if (!requireUnlocked()) return
  dbg('files', 'onUpload 开始')
  loading.value = true
  try {
    const picked = await pickFile()
    dbg('files', 'onUpload 已选择 name=', picked.name, 'size=', picked.size, 'type=', picked.type)
    await addFile(picked)
    toastSuccess('上传成功')
    loadFiles()
  } catch (e) {
    if (e.message !== '已取消选择') {
      toastError(e, '上传失败')
    } else {
      dbg('files', 'onUpload 用户取消')
    }
  } finally {
    loading.value = false
  }
}

function onMore(file) {
  currentFile.value = file
  const options = ['删除']
  if (isImage(file.name) || isText(file.name)) options.unshift('预览')
  actionSheetItems.value = options.map((label) => ({ label }))
  actionSheetVisible.value = true
}

function onActionSheetSelected(e) {
  actionSheetVisible.value = false
  const file = currentFile.value
  if (!file) return
  const opt = actionSheetItems.value[e.index]?.label
  if (opt === '预览') previewFileItem(file)
  if (opt === '删除') confirmDelete(file)
  currentFile.value = null
}

function onActionSheetCancel() {
  actionSheetVisible.value = false
  currentFile.value = null
}

function confirmDelete(file) {
  pendingDeleteFile.value = file
  deleteConfirmVisible.value = true
}

function onDeleteConfirm() {
  deleteConfirmVisible.value = false
  const file = pendingDeleteFile.value
  if (file) doDelete(file.id)
  pendingDeleteFile.value = null
}

function onDeleteCancel() {
  deleteConfirmVisible.value = false
  pendingDeleteFile.value = null
}

async function previewFileItem(file) {
  if (!requireUnlocked()) return
  dbg('files', 'previewFileItem id=', file.id, 'name=', file.name)
  loading.value = true
  try {
    if (isImage(file.name)) {
      // 解密到原始字节，再按平台生成可渲染的图片地址（避免超大 base64 data URL 在原生 App 无法显示）。
      const bytes = await getDecryptedBytes(file.id)
      const ext = (file.name.split('.').pop() || 'png').toLowerCase()
      const mime = mimeType(file.name)
      dbg('files', 'preview 图片 解密字节=', bytes.length, 'ext=', ext, 'mime=', mime)
      previewUrl.value = await buildImagePreviewUrl(bytes, ext, mime)
      previewFile.value = file
      showPreview.value = true
    } else if (isText(file.name)) {
      const base64 = await getDecryptedBase64(file.id)
      previewText.value = decodeText(base64)
      previewFile.value = file
      showTextDialog.value = true
    }
  } catch (e) {
    dbgErr('files', 'previewFileItem 失败:', e.message)
    toastError(e, '预览失败')
  } finally {
    loading.value = false
  }
}

/**
 * 按平台生成图片预览地址：
 *  - H5：使用 Blob + URL.createObjectURL（避免巨型 data URL 塞进 DOM）。
 *  - APP：把解密字节写入应用私有临时文件，再用本地路径给 <image> 渲染
 *    （原生 App 的 <image> 无法稳定渲染超大 base64 data URL，这是图片不显示的根因）。
 *    写入失败则回退到 data URL。
 */
async function buildImagePreviewUrl(bytes, ext, mime) {
  // #ifdef APP-PLUS
  try {
    const url = await writeTempImage(bytes, ext)
    dbg('files', 'buildImagePreviewUrl APP 临时文件 url=', url)
    return url
  } catch (e) {
    dbg('files', 'buildImagePreviewUrl APP 写临时文件失败, 回退 data URL:', e.message)
    return `data:${mime};base64,${bytesToB64(bytes)}`
  }
  // #endif
  // #ifndef APP-PLUS
  const blob = new Blob([bytes], { type: mime })
  const url = URL.createObjectURL(blob)
  previewObjectUrl.value = url
  dbg('files', 'buildImagePreviewUrl H5 objectURL=', url)
  return url
  // #endif
}

/** App：把字节写入 _doc/uniapp_temp 下的临时文件，返回本地可渲染路径。 */
function writeTempImage(bytes, ext) {
  return new Promise((resolve, reject) => {
    // #ifdef APP-PLUS
    plus.io.requestFileSystem(plus.io.PRIVATE_DOC, (fs) => {
      fs.root.getDirectory('uniapp_temp', { create: true }, (dirEntry) => {
        const name = `preview_${Date.now()}_${Math.floor(Math.random() * 1e4)}.${ext}`
        dirEntry.getFile(name, { create: true, exclusive: false }, (fileEntry) => {
          fileEntry.createWriter((writer) => {
            writer.onwriteend = () => {
              previewLocalPath.value = fileEntry.fullPath
              dbg('files', 'writeTempImage 写入成功 path=', fileEntry.fullPath, 'convUrl=', plus.io.convertLocalFileSystemURL(fileEntry.fullPath))
              resolve(plus.io.convertLocalFileSystemURL(fileEntry.fullPath))
            }
            writer.onerror = () => reject(new Error('写预览文件失败'))
            const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
            writer.write(ab)
          }, () => reject(new Error('创建写入器失败')))
        }, () => reject(new Error('创建预览文件失败')))
      }, () => reject(new Error('创建临时目录失败')))
    }, () => reject(new Error('访问文件系统失败')))
    // #endif
  })
}

function decodeText(base64) {
  try {
    const bytes = b64ToBytes(base64)
    if (typeof TextDecoder !== 'undefined') {
      return new TextDecoder('utf-8').decode(bytes)
    }
    return Array.from(bytes)
      .map((b) => String.fromCharCode(b))
      .join('')
  } catch (e) {
    return '文本解码失败'
  }
}

async function doDelete(id) {
  dbg('files', 'doDelete id=', id)
  try {
    await deleteFile(id)
    loadFiles()
    toastSuccess('已删除')
  } catch (e) {
    toastError(e, '删除失败')
  }
}

function closePreview() {
  dbg('files', 'closePreview')
  showPreview.value = false
  // #ifdef H5
  if (previewObjectUrl.value) {
    URL.revokeObjectURL(previewObjectUrl.value)
    previewObjectUrl.value = ''
  }
  // #endif
  // #ifdef APP-PLUS
  const localPath = previewLocalPath.value
  previewLocalPath.value = ''
  if (localPath) {
    plus.io.resolveLocalFileSystemURL(
      localPath,
      (entry) => entry.remove(() => {}, () => {}),
      () => {}
    )
  }
  // #endif
  previewUrl.value = ''
  previewFile.value = null
}

function closeTextDialog() {
  showTextDialog.value = false
  previewText.value = ''
  previewFile.value = null
}

function copyText() {
  if (!previewText.value) return
  uni.setClipboardData({
    data: previewText.value,
    success: () => toastSuccess('已复制'),
  })
}
</script>

<template>
  <view class="page-bg files">
    <view class="nav-bar" :style="{ paddingTop: statusBarHeight + 'px' }">
      <view class="nav-bar-inner">
        <view class="nav-title">我的文件</view>
        <view class="nav-btn" @click="onUpload">
          <t-icon name="upload" size="40rpx" color="#0052D9" />
        </view>
      </view>
    </view>

    <view class="hint">所有文件均使用主密码端到端加密存储</view>

    <view class="list-card" v-if="files.length">
      <view
        class="file-row"
        v-for="file in files"
        :key="file.id"
        @click="isImage(file.name) || isText(file.name) ? previewFileItem(file) : onMore(file)"
      >
        <view class="file-icon">
          <t-icon name="file" size="48rpx" color="#0052D9" />
        </view>
        <view class="file-info">
          <text class="file-name">{{ file.name }}</text>
          <text class="file-meta">{{ formatSize(file.size) }} · {{ formatDate(file.createdAt) }}</text>
        </view>
        <view class="more-btn" @click.stop="onMore(file)">
          <t-icon name="more" size="40rpx" color="#999999" />
        </view>
      </view>
    </view>

    <view class="empty" v-else>
      <text class="empty-title">文件保险箱</text>
      <text class="empty-hint">安全存储身份证、护照等敏感文件</text>
      <text class="empty-status">点击下方按钮上传首个文件</text>
    </view>

    <view class="bottom-wrap">
      <t-button theme="primary" block size="large" :loading="loading" @click="onUpload">
        <t-icon name="upload" size="36rpx" style="margin-right: 8rpx;" />
        上传文件
      </t-button>
    </view>

    <!-- 图片预览 -->
    <view class="preview-mask" v-if="showPreview" @click="closePreview">
      <view class="preview-img-wrap" @click.stop>
        <image
          class="preview-img"
          :src="previewUrl"
          mode="widthFix"
          @click="closePreview"
        />
      </view>
    </view>

    <!-- 文本预览弹窗 -->
    <t-dialog
      :visible="showTextDialog"
      title="文本预览"
      :confirm-btn="{ content: '复制', theme: 'primary' }"
      cancel-btn="关闭"
      @confirm="copyText"
      @cancel="closeTextDialog"
      @close="closeTextDialog"
    >
      <template #content>
        <view class="text-preview-body">
          <textarea class="text-preview" :value="previewText" auto-height disabled />
        </view>
      </template>
    </t-dialog>

    <!-- 更多操作 -->
    <t-action-sheet
      :visible="actionSheetVisible"
      :items="actionSheetItems"
      theme="list"
      cancel-text="取消"
      @selected="onActionSheetSelected"
      @cancel="onActionSheetCancel"
      @close="onActionSheetCancel"
    />

    <!-- 删除确认 -->
    <t-dialog
      :visible="deleteConfirmVisible"
      title="删除文件"
      :content="`确定删除「${pendingDeleteFile?.name || ''}」？此操作不可恢复。`"
      :confirm-btn="{ content: '确定', theme: 'danger' }"
      cancel-btn="取消"
      @confirm="onDeleteConfirm"
      @cancel="onDeleteCancel"
      @close="onDeleteCancel"
    />
  </view>
</template>

<style scoped lang="scss">
.files {
  min-height: 100vh;
  background: #F5F5F5;
  padding: 0 24rpx 160rpx;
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
  padding: 0 12rpx 0 24rpx;
}
.nav-title {
  flex: 1;
  text-align: left;
  font-size: 34rpx;
  font-weight: 600;
  color: #18191C;
}
.nav-btn {
  width: 80rpx;
  height: 88rpx;
  display: flex;
  align-items: center;
  justify-content: center;
}
.hint {
  font-size: 24rpx;
  color: #999999;
  padding: 8rpx 8rpx 20rpx;
}
.list-card {
  background: #FFFFFF;
  border-radius: 24rpx;
  box-shadow: 0 2rpx 12rpx rgba(0, 0, 0, 0.04);
  padding: 8rpx 0;
}
.file-row {
  display: flex;
  align-items: center;
  padding: 24rpx 28rpx;
  border-bottom: 1rpx solid #F0F0F0;
}
.file-row:last-child {
  border-bottom: none;
}
.file-icon {
  width: 72rpx;
  height: 72rpx;
  border-radius: 16rpx;
  background: #ECF2FE;
  display: flex;
  align-items: center;
  justify-content: center;
  flex: none;
  margin-right: 20rpx;
}
.file-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 8rpx;
}
.file-name {
  font-size: 30rpx;
  color: #18191C;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.file-meta {
  font-size: 24rpx;
  color: #999999;
}
.more-btn {
  width: 56rpx;
  height: 56rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-left: 12rpx;
  flex: none;
}

.empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding-top: 320rpx;
  gap: 16rpx;
}
.empty-title {
  font-size: 36rpx;
  font-weight: 700;
  color: #18191C;
}
.empty-hint {
  font-size: 28rpx;
  color: #71717A;
}
.empty-status {
  margin-top: 8rpx;
  font-size: 24rpx;
  color: #999999;
}

.bottom-wrap {
  position: fixed;
  left: 24rpx;
  right: 24rpx;
  bottom: calc(140rpx + env(safe-area-inset-bottom));
  z-index: 50;
}

.preview-mask {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 300;
  background: rgba(0, 0, 0, 0.92);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 40rpx;
}
.preview-img-wrap {
  width: 100%;
  max-height: 80vh;
  display: flex;
  align-items: center;
  justify-content: center;
}
.preview-img {
  width: 100%;
  max-height: 80vh;
  border-radius: 12rpx;
}

.text-preview-body {
  max-height: 60vh;
  overflow-y: auto;
}
.text-preview {
  width: 100%;
  min-height: 200rpx;
  padding: 16rpx;
  box-sizing: border-box;
  font-size: 28rpx;
  color: #18191C;
  line-height: 1.6;
  background: #F5F5F5;
  border-radius: 12rpx;
}
</style>
