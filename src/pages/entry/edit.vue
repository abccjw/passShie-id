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
 * 新增 / 编辑条目页（账号 / 备忘录 / 动态验证码 三合一）
 *  - 经 onLoad 的 q.id / q.type / q.secret 等参数区分「新增」与「编辑」，并带入扫码或列表入口的初始值。
 *  - 账号类型：含密码强度实时评估（strengthChecker）、内置生成与高级生成器页两种填充方式。
 *  - TOTP 类型：底部按 otpauth URI 生成二维码（qrcode-generator 输出 SVG），供其它 Authenticator 扫码添加；secret 非空即展示。
 *  - 分类选择改用 TDesign t-action-sheet；保存经校验后写回 vault（新增 addEntry / 编辑 updateEntry），并广播 entryUpdated 刷新列表。
 */
import { ref, computed, onMounted } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { vault } from '@/services/appVault.js'
import { requireUnlocked } from '@/utils/guard.js'
import { generatePasswordWithSettings } from '@/core/passwordGenerator.js'
import { parseOtpauthUri, buildOtpauthUri } from '@/core/totp.js'
import qrcode from 'qrcode-generator'
import { evaluatePassword } from '@/core/strengthChecker.js'
import TotpCode from '@/components/totp-code.vue'

const id = ref('')
const isEdit = computed(() => !!id.value)
const type = ref('account')
const title = ref('')
const account = ref('')
const password = ref('')
const url = ref('')
const note = ref('')
const body = ref('')
const favorite = ref(false)
const categories = ref([])
const selectedCategory = ref('')
const selectedTags = ref([])
const customFields = ref([])
const saving = ref(false)
const error = ref('')
const statusBarHeight = ref(0)
const showPwd = ref(false)
const showTagModal = ref(false)
const tagModalInput = ref('')

const strength = computed(() => evaluatePassword(password.value))
const strengthBarColor = computed(() => {
  if (strength.value.level === 'weak') return '#DC2626'
  if (strength.value.level === 'medium') return '#D97706'
  return '#16A34A'
})
const strengthLabel = computed(() => {
  if (strength.value.level === 'weak') return '弱'
  if (strength.value.level === 'medium') return '中'
  return '强'
})
const pageTitle = computed(() => {
  if (isEdit.value) {
    if (type.value === 'account') return '编辑账号'
    if (type.value === 'memo') return '编辑备忘录'
    return '编辑动态验证码'
  }
  if (type.value === 'account') return '新增账号'
  if (type.value === 'memo') return '新增备忘录'
  return '新增动态验证码'
})

onMounted(async () => {
  if (!requireUnlocked()) return
  categories.value = await vault.listCategories()
  if (id.value) {
    const e = await vault.getEntry(id.value)
    type.value = e.type
    title.value = e.title
    account.value = e.account
    password.value = e.password
    url.value = e.url
    note.value = e.note
    body.value = e.body
    favorite.value = e.favorite
    selectedCategory.value = e.categoryName
    selectedTags.value = e.tagNames || []
    customFields.value = e.customFields || []
    // TOTP
    secret.value = e.secret || ''
    issuer.value = e.issuer || ''
    label.value = e.label || ''
    algorithm.value = e.algorithm || 'SHA1'
    digits.value = e.digits || 6
    period.value = e.period || 30
  }
})

onLoad((q) => {
  id.value = q.id || ''
  const sys = uni.getSystemInfoSync()
  statusBarHeight.value = sys.statusBarHeight || 0
  // #ifdef APP-PLUS
  plus.navigator.setStatusBarBackground('#F5F5F5')
  plus.navigator.setStatusBarStyle('dark')
  // #endif
  if (!id.value) {
    if (q.type) type.value = q.type
    if (q.secret) secret.value = q.secret
    if (q.issuer) issuer.value = q.issuer
    if (q.label) label.value = q.label
    if (q.algorithm) algorithm.value = q.algorithm
    if (q.digits) digits.value = Number(q.digits)
    if (q.period) period.value = Number(q.period)
    if (q.title) title.value = q.title
    if (q.account) account.value = q.account
  }
})

// —— TOTP（动态验证码）字段 ——
const secret = ref('')
const issuer = ref('')
const label = ref('')
const algorithm = ref('SHA1')
const digits = ref(6)
const period = ref(30)
const ALGORITHMS = [
  { label: 'SHA1（默认）', value: 'SHA1' },
  { label: 'SHA256', value: 'SHA256' },
  { label: 'SHA512', value: 'SHA512' },
]

// —— 二维码生成 ——
const qrSvg = computed(() => {
  const uri = buildOtpauthUri({
    secret: secret.value,
    issuer: issuer.value,
    label: label.value,
    algorithm: algorithm.value,
    digits: digits.value,
    period: period.value,
  })
  if (!uri) return ''
  try {
    const qr = qrcode(0, 'M')
    qr.addData(uri)
    qr.make()
    // 生成 SVG，cellSize=4，margin=2
    return qr.createSvgTag({ cellSize: 4, margin: 2 })
  } catch (e) {
    return ''
  }
})

const otpauthUri = computed(() =>
  buildOtpauthUri({
    secret: secret.value,
    issuer: issuer.value,
    label: label.value,
    algorithm: algorithm.value,
    digits: digits.value,
    period: period.value,
  })
)

function copyOtpauthUri() {
  if (!otpauthUri.value) return
  uni.setClipboardData({
    data: otpauthUri.value,
    success: () => uni.showToast({ title: '已复制 otpauth 链接', icon: 'none' }),
  })
}

function genPwd() {
  password.value = generatePasswordWithSettings()
}

function openPasswordGenerator() {
  uni.$once('passwordGenerated', (pwd) => {
    if (pwd) password.value = pwd
  })
  uni.navigateTo({ url: '/pages/generator/generator?mode=select' })
}
function scanTotpQr() {
  // #ifdef APP-PLUS || MP-WEIXIN
  uni.scanCode({
    onlyFromCamera: false,
    scanType: ['qrCode'],
    success(res) {
      const parsed = parseOtpauthUri(res.result)
      if (parsed) {
        if (parsed.secret) secret.value = parsed.secret
        if (parsed.issuer) issuer.value = parsed.issuer
        if (parsed.label) label.value = parsed.label
        if (parsed.algorithm) algorithm.value = parsed.algorithm
        if (parsed.digits) digits.value = parsed.digits
        if (parsed.period) period.value = parsed.period
        uni.showToast({ title: '已识别二维码', icon: 'success' })
      } else {
        secret.value = (res.result || '').trim()
        uni.showToast({ title: '已填入密钥', icon: 'success' })
      }
    },
    fail() {},
  })
  // #endif
  // #ifndef APP-PLUS || MP-WEIXIN
  uni.showToast({ title: '请在 App 端使用扫码', icon: 'none' })
  // #endif
}

const showNewCat = ref(false)
const newCatName = ref('')
const showCatSheet = ref(false)

// TDesign 风格分类选项（含"新建分类"高亮项）
const catSheetItems = computed(() => {
  const items = categories.value.map((c) => ({ label: c.name }))
  items.push({ label: '新建分类', icon: 'add', color: '#0052D9' })
  return items
})

function openNewCat() {
  newCatName.value = ''
  showNewCat.value = true
}
function confirmNewCat() {
  const n = newCatName.value.trim()
  if (n) {
    if (!categories.value.some((c) => c.name === n)) {
      categories.value.push({ id: 'tmp', name: n })
    }
    selectedCategory.value = n
  }
  showNewCat.value = false
}
function closeNewCat() {
  showNewCat.value = false
}
function pickCategory() {
  showCatSheet.value = true
}
function onCatSelected(e) {
  showCatSheet.value = false
  const idx = e.index
  if (idx >= categories.value.length) {
    openNewCat()
  } else {
    selectedCategory.value = categories.value[idx].name
  }
}
function onCatCancel() {
  showCatSheet.value = false
}

function openTagModal() {
  showTagModal.value = true
  tagModalInput.value = ''
}
function addTagFromModal() {
  const n = tagModalInput.value.trim()
  if (n && !selectedTags.value.includes(n)) selectedTags.value.push(n)
  tagModalInput.value = ''
}
function removeTag(n) {
  selectedTags.value = selectedTags.value.filter((x) => x !== n)
}
function addCustomField() {
  customFields.value.push({ k: '', v: '' })
}

function close() {
  uni.navigateBack()
}

async function save() {
  error.value = ''
  if (type.value === 'totp' && !title.value.trim()) {
    title.value = issuer.value.trim() || label.value.trim() || '动态验证码'
  }
  if (!title.value.trim()) {
    error.value = '标题为必填'
    return
  }
  if (type.value === 'account' && (!account.value || !password.value)) {
    error.value = '账号需填写条目账号与账号密码'
    return
  }
  if (type.value === 'memo' && !body.value.trim()) {
    error.value = '备忘录需填写正文'
    return
  }
  if (type.value === 'totp' && !secret.value.trim()) {
    error.value = '动态验证码需填写密钥 (secret)'
    return
  }
  saving.value = true
  const input = {
    type: type.value,
    title: title.value,
    account: account.value,
    password: password.value,
    url: url.value,
    note: note.value,
    body: body.value,
    favorite: favorite.value,
    categoryName: selectedCategory.value,
    tagNames: selectedTags.value,
    customFields: customFields.value.filter((f) => f.k && f.v),
    secret: secret.value.trim(),
    issuer: issuer.value.trim(),
    label: label.value.trim(),
    algorithm: algorithm.value,
    digits: Number(digits.value) || 6,
    period: Number(period.value) || 30,
  }
  try {
    if (isEdit.value) await vault.updateEntry(id.value, input)
    else await vault.addEntry(input)
    uni.showToast({ title: '已保存', icon: 'success' })
    uni.$emit('entryUpdated')
    setTimeout(() => {
      uni.navigateBack()
    }, 800)
  } catch (e) {
    error.value = e.message
    console.error('[edit] 保存失败:', e)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <view class="page-bg edit">
    <!-- 自定义导航 -->
    <view class="nav-bar" :style="{ paddingTop: statusBarHeight + 'px' }">
      <view class="nav-bar-inner">
        <text class="nav-cancel" @click="close">取消</text>
        <view class="nav-title">{{ pageTitle }}</view>
        <text class="nav-save" :class="{ disabled: saving }" @click="save">保存</text>
      </view>
    </view>

    <!-- 类型切换 -->
    <view class="type-tabs" v-if="type !== 'totp'">
      <view class="tab-pill" :class="{ active: type === 'account' }" @click="type = 'account'">账号</view>
      <view class="tab-pill" :class="{ active: type === 'memo' }" @click="type = 'memo'">备忘录</view>
    </view>

    <text v-if="error" class="err">{{ error }}</text>

    <!-- 账号 -->
    <view class="card form-card" v-if="type === 'account'">
      <view class="form-row">
        <text class="form-label">标题<text class="req">*</text></text>
        <input class="form-input" v-model="title" placeholder="请输入标题" />
      </view>
      <view class="form-row">
        <text class="form-label">条目账号<text class="req">*</text></text>
        <input class="form-input" v-model="account" placeholder="用户名 / 邮箱" />
      </view>
      <view class="form-row">
        <text class="form-label">账号密码<text class="req">*</text></text>
          <input class="form-input" :password="!showPwd" v-model="password" placeholder="可点击生成" />
          <view class="form-actions">
            <view class="form-action" @click="genPwd">
              <t-icon name="refresh" size="36rpx" color="#18191C" />
            </view>
            <view class="form-action" @click="openPasswordGenerator">
              <t-icon name="setting-1" size="36rpx" color="#18191C" />
            </view>
            <view class="form-action" @click="showPwd = !showPwd">
              <t-icon :name="showPwd ? 'browse' : 'browse-off'" size="36rpx" color="#18191C" />
            </view>
          </view>
      </view>
      <view class="form-row">
        <text class="form-label">网址</text>
        <input class="form-input" v-model="url" placeholder="https://example.com" />
      </view>
      <view class="strength-row">
        <text class="form-label">强度</text>
        <view class="strength-bar">
          <view class="strength-fill" :style="{ width: strength.score + '%', background: strengthBarColor }"></view>
        </view>
        <text class="strength-text" :style="{ color: strengthBarColor }">{{ strengthLabel }}</text>
      </view>
      <view class="note-block">
        <text class="form-label">备注</text>
        <textarea class="note-textarea" v-model="note" placeholder="选填" />
      </view>
    </view>

    <!-- 备忘录 -->
    <view class="card form-card" v-else-if="type === 'memo'">
      <view class="form-row">
        <text class="form-label">标题</text>
        <input class="form-input" v-model="title" placeholder="请输入标题" />
      </view>
      <view class="note-block">
        <text class="form-label">正文</text>
        <textarea class="note-textarea" v-model="body" placeholder="纯文本备忘" />
      </view>
    </view>

    <!-- TOTP 兼容编辑 -->
    <view class="card form-card" v-else-if="type === 'totp'">
      <view class="form-row">
        <text class="form-label">标题</text>
        <input class="form-input" v-model="title" placeholder="选填，默认取发行方" />
      </view>
      <view class="form-row">
        <text class="form-label">发行方</text>
        <input class="form-input" v-model="issuer" placeholder="如 Google / GitHub" />
      </view>
      <view class="form-row">
        <text class="form-label">标签 / 账号</text>
        <input class="form-input" v-model="label" placeholder="如 alice@example.com" />
      </view>
      <view class="form-row">
        <text class="form-label">密钥<text class="req">*</text></text>
        <input class="form-input" v-model="secret" placeholder="粘贴或扫码录入" />
        <view class="form-actions">
          <view class="form-action" @click="scanTotpQr">
            <t-icon name="scan" size="36rpx" color="#18191C" />
          </view>
        </view>
      </view>
      <view class="form-row">
        <text class="form-label">算法</text>
        <t-radio-group v-model:value="algorithm" :options="ALGORITHMS" />
      </view>
      <view class="stepper-row">
        <text class="sl">位数</text>
        <t-stepper v-model:value="digits" :min="6" :max="8" :step="2" />
      </view>
      <view class="stepper-row">
        <text class="sl">刷新周期(秒)</text>
        <t-stepper v-model:value="period" :min="15" :max="120" :step="15" />
      </view>
      <view class="preview" v-if="secret">
        <text class="preview-label">实时预览</text>
        <totp-code :secret="secret" :algorithm="algorithm" :digits="digits" :period="period" />
      </view>
      <!-- 二维码生成 -->
      <view class="qr-block" v-if="secret">
        <text class="form-label">二维码</text>
        <view class="qr-card">
          <view class="qr-svg" v-html="qrSvg"></view>
          <view class="qr-tip">使用 Authenticator 扫描上方二维码添加账号</view>
          <view class="qr-actions">
            <view class="qr-action-btn" @click="copyOtpauthUri">
              <t-icon name="file-copy" size="28rpx" color="#0052D9" />
              <text>复制链接</text>
            </view>
          </view>
        </view>
      </view>
      <!-- 保留标签/收藏 -->
      <view class="note-block">
        <text class="form-label">备注</text>
        <textarea class="note-textarea" v-model="note" placeholder="选填" />
      </view>
    </view>

    <!-- 分类/标签/收藏 -->
    <view class="card meta-card" v-if="type !== 'totp'">
      <view class="meta-row" @click="pickCategory">
        <text class="meta-label">分类</text>
        <text class="meta-value" :class="{ placeholder: !selectedCategory }">{{ selectedCategory || '选择或输入分类' }}</text>
        <t-icon name="chevron-right" size="36rpx" color="#BBBBBB" />
      </view>
      <view class="meta-row" @click="openTagModal">
        <text class="meta-label">标签</text>
        <text class="meta-value" :class="{ placeholder: !selectedTags.length }">{{ selectedTags.length ? selectedTags.join('、') : '添加标签' }}</text>
        <t-icon name="chevron-right" size="36rpx" color="#BBBBBB" />
      </view>
      <view class="meta-row">
        <text class="meta-label">收藏</text>
        <t-switch v-model:value="favorite" />
      </view>
    </view>

    <!-- 标签编辑弹窗 -->
    <view class="tag-modal" v-if="showTagModal" @click="showTagModal = false">
      <view class="tag-modal-card" @click.stop>
        <view class="tag-modal-head">
          <text class="tag-modal-title">编辑标签</text>
          <t-icon name="close" size="36rpx" color="#999999" @click="showTagModal = false" />
        </view>
        <view class="tag-modal-input-row">
          <input class="tag-modal-input" v-model="tagModalInput" placeholder="输入标签" @confirm="addTagFromModal" />
          <view class="tag-modal-add" @click="addTagFromModal">添加</view>
        </view>
        <view class="tag-modal-list">
          <view class="tag-modal-item" v-for="t in selectedTags" :key="t">
            <text>{{ t }}</text>
            <t-icon name="close" size="28rpx" color="#999999" @click="removeTag(t)" />
          </view>
        </view>
        <view v-if="!selectedTags.length" class="tag-modal-empty">暂无标签</view>
      </view>
    </view>

    <t-dialog :visible="showNewCat" title="新建分类" confirm-btn="确定" cancel-btn="取消" @confirm="confirmNewCat" @cancel="closeNewCat" @close="closeNewCat">
      <template #content><t-input v-model:value="newCatName" placeholder="输入分类名称" /></template>
    </t-dialog>

    <!-- TDesign 风格分类选择面板 -->
    <t-action-sheet
      :visible="showCatSheet"
      :items="catSheetItems"
      theme="list"
      cancel-text="取消"
      @selected="onCatSelected"
      @cancel="onCatCancel"
      @close="onCatCancel"
    />
  </view>
</template>

<style scoped lang="scss">
.edit { min-height: 100vh; background: #F5F5F5; padding: 0 24rpx 60rpx; box-sizing: border-box; }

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
  padding: 0 24rpx;
}
.nav-cancel {
  width: 120rpx;
  font-size: 30rpx;
  color: #0052D9;
}
.nav-title {
  flex: 1;
  text-align: center;
  font-size: 34rpx;
  font-weight: 600;
  color: #18191C;
}
.nav-save {
  width: 120rpx;
  text-align: right;
  font-size: 30rpx;
  color: #0052D9;
  font-weight: 600;
}
.nav-save.disabled { opacity: 0.5; }

.type-tabs {
  margin: 24rpx 40rpx 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #EBEBEB;
  border-radius: 32rpx;
  padding: 4rpx;
}
.tab-pill {
  flex: 1;
  height: 64rpx;
  line-height: 64rpx;
  text-align: center;
  border-radius: 30rpx;
  font-size: 28rpx;
  color: #999999;
}
.tab-pill.active {
  background: #FFFFFF;
  color: #0052D9;
  font-weight: 600;
  box-shadow: 0 2rpx 8rpx rgba(0, 0, 0, 0.04);
}

.err {
  display: block;
  margin: 24rpx 24rpx 0;
  color: #DC2626;
  font-size: 24rpx;
  line-height: 1.4;
}

.card {
  background: #FFFFFF;
  border-radius: 24rpx;
  box-shadow: 0 2rpx 12rpx rgba(0, 0, 0, 0.04);
}

.form-card { margin-top: 24rpx; padding: 8rpx 28rpx; }
.form-row {
  display: flex;
  align-items: center;
  padding: 28rpx 0;
  border-bottom: 1rpx solid #F0F0F0;
}
.form-row:last-child { border-bottom: none; }
.form-label {
  width: 150rpx;
  flex: none;
  font-size: 28rpx;
  color: #18191C;
  line-height: 1.4;
}
.req { color: #DC2626; margin-left: 4rpx; }
.form-input {
  flex: 1;
  height: 44rpx;
  line-height: 44rpx;
  font-size: 28rpx;
  color: #18191C;
  border: none;
  outline: none;
  background: transparent;
}
.form-actions {
  display: flex;
  align-items: center;
  flex: none;
  margin-left: 8rpx;
}
.form-action {
  width: 56rpx;
  height: 56rpx;
  display: flex;
  align-items: center;
  justify-content: center;
}

.strength-row {
  display: flex;
  align-items: center;
  padding: 28rpx 0;
  border-bottom: 1rpx solid #F0F0F0;
}
.strength-bar {
  flex: 1;
  height: 10rpx;
  border-radius: 5rpx;
  background: #F0F0F0;
  overflow: hidden;
  margin: 0 20rpx;
}
.strength-fill {
  height: 100%;
  border-radius: 5rpx;
  transition: width 0.2s ease;
}
.strength-text {
  width: 40rpx;
  flex: none;
  font-size: 26rpx;
  font-weight: 600;
  text-align: right;
}

.note-block {
  padding: 28rpx 0 20rpx;
}
.note-textarea {
  margin-top: 16rpx;
  width: 100%;
  min-height: 160rpx;
  padding: 20rpx;
  box-sizing: border-box;
  background: #F5F5F5;
  border-radius: 12rpx;
  font-size: 28rpx;
  color: #18191C;
  line-height: 1.5;
}

.meta-card { margin-top: 24rpx; padding: 8rpx 28rpx; }
.meta-row {
  display: flex;
  align-items: center;
  padding: 28rpx 0;
  border-bottom: 1rpx solid #F0F0F0;
}
.meta-row:last-child { border-bottom: none; }
.meta-label {
  width: 120rpx;
  flex: none;
  font-size: 28rpx;
  color: #18191C;
}
.meta-value {
  flex: 1;
  font-size: 28rpx;
  color: #18191C;
  text-align: right;
  padding-right: 12rpx;
}
.meta-value.placeholder { color: #BBBBBB; }

.stepper-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 20rpx 0;
  border-bottom: 1rpx solid #F0F0F0;
}
.sl { font-size: 28rpx; color: #18191C; }
.preview { padding: 20rpx 0 8rpx; }
.preview-label { display: block; font-size: 24rpx; color: #999999; margin-bottom: 12rpx; }

/* 二维码 */
.qr-block { padding: 20rpx 0 8rpx; }
.qr-card {
  margin-top: 16rpx;
  padding: 32rpx;
  background: #FAFAFA;
  border-radius: 16rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 20rpx;
}
.qr-svg { line-height: 0; }
.qr-svg :deep(svg) { display: block; }
.qr-tip {
  font-size: 22rpx;
  color: #999999;
  text-align: center;
}
.qr-action-btn {
  display: flex;
  align-items: center;
  gap: 8rpx;
  font-size: 26rpx;
  color: #0052D9;
  font-weight: 600;
  padding: 12rpx 24rpx;
  border: 1rpx solid #0052D9;
  border-radius: 8rpx;
}

.tag-modal {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 200;
  background: rgba(0, 0, 0, 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0 48rpx;
}
.tag-modal-card {
  width: 100%;
  max-height: 70vh;
  background: #FFFFFF;
  border-radius: 24rpx;
  padding: 32rpx;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
}
.tag-modal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 24rpx;
}
.tag-modal-title { font-size: 32rpx; font-weight: 700; color: #18191C; }
.tag-modal-input-row {
  display: flex;
  align-items: center;
  gap: 16rpx;
  margin-bottom: 24rpx;
}
.tag-modal-input {
  flex: 1;
  height: 80rpx;
  padding: 0 20rpx;
  background: #F5F5F5;
  border-radius: 12rpx;
  font-size: 28rpx;
  color: #18191C;
}
.tag-modal-add {
  padding: 0 24rpx;
  height: 64rpx;
  line-height: 64rpx;
  border-radius: 12rpx;
  background: #0052D9;
  color: #FFFFFF;
  font-size: 26rpx;
  font-weight: 600;
}
.tag-modal-list {
  display: flex;
  flex-wrap: wrap;
  gap: 16rpx;
  max-height: 50vh;
  overflow-y: auto;
}
.tag-modal-item {
  display: flex;
  align-items: center;
  gap: 8rpx;
  padding: 12rpx 20rpx;
  border-radius: 28rpx;
  background: #ECF2FE;
  color: #0052D9;
  font-size: 26rpx;
}
.tag-modal-empty {
  text-align: center;
  color: #999999;
  font-size: 26rpx;
  padding: 40rpx 0;
}
</style>
