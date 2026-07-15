<script setup>
import { ref, computed, onMounted } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { vault } from '@/services/appVault.js'
import { requireUnlocked } from '@/utils/guard.js'
import { generatePassword } from '@/core/passwordGenerator.js'
import { parseOtpauthUri } from '@/core/totp.js'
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
const newCategory = ref('')
const tagInput = ref('')
const selectedTags = ref([])
const customFields = ref([])
const saving = ref(false)
const error = ref('')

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
  console.log('[edit] onLoad => q.id=', id.value, 'raw q=', JSON.stringify(q))
  // 扫描 / 预填：仅在「新建」时套用查询参数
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

function genPwd() {
  password.value = generatePassword()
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
        // 非 otpauth URI，当作纯密钥处理
        secret.value = (res.result || '').trim()
        uni.showToast({ title: '已填入密钥', icon: 'success' })
      }
    },
    fail() {
      // 用户取消，静默处理
    },
  })
  // #endif
  // #ifndef APP-PLUS || MP-WEIXIN
  uni.showToast({ title: '请在 App 端使用扫码', icon: 'none' })
  // #endif
}
function pickCategory(name) {
  selectedCategory.value = name
}
function addCategoryTyped() {
  const n = newCategory.value.trim()
  if (n && !categories.value.some((c) => c.name === n)) {
    categories.value.push({ id: 'tmp', name: n })
  }
  selectedCategory.value = n
  newCategory.value = ''
}
function addTag() {
  const n = tagInput.value.trim()
  if (n && !selectedTags.value.includes(n)) selectedTags.value.push(n)
  tagInput.value = ''
}
function removeTag(n) {
  selectedTags.value = selectedTags.value.filter((x) => x !== n)
}
function addCustomField() {
  customFields.value.push({ k: '', v: '' })
}

async function save() {
  error.value = ''
  // 动态验证码默认标题：取发行方 / 标签（扫描录入常仅带 issuer/label，占位符已标注「选填」）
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
    // 通过事件总线通知 vault 页面刷新（不依赖 onShow）
    uni.$emit('entryUpdated')
    // 延迟返回，确保 toast 显示完成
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
    <view class="card form">
      <t-radio-group v-model:value="type" :options="[{ label: '账号', value: 'account' }, { label: '备忘录', value: 'memo' }]" />

      <!-- 账号条目 -->
      <template v-if="type === 'account'">
        <t-input v-model:value="title" placeholder="请输入标题" clearable>
          <template #label><text class="req-label">标题</text></template>
        </t-input>
        <t-input v-model:value="account" placeholder="用户名 / 邮箱" clearable>
          <template #label><text class="req-label">条目账号</text></template>
        </t-input>
        <view class="pwd-row">
          <t-input v-model:value="password" type="password" placeholder="可点击生成" clearable>
            <template #label><text class="req-label">账号密码</text></template>
          </t-input>
          <t-button theme="primary" size="small" @click="genPwd">生成</t-button>
        </view>
        <t-input label="网址" v-model:value="url" placeholder="选填" clearable />
      </template>

      <!-- 备忘录条目 -->
      <t-textarea v-else-if="type === 'memo'" v-model:value="body" label="正文" placeholder="纯文本备忘" />

      <!-- 动态验证码（TOTP）条目 -->
      <template v-else-if="type === 'totp'">
        <t-input label="标题" v-model:value="title" placeholder="选填，默认取发行方" clearable />
        <t-input label="发行方" v-model:value="issuer" placeholder="如 Google / GitHub" clearable />
        <t-input label="标签 / 账号" v-model:value="label" placeholder="如 alice@example.com" clearable />
        <view class="pwd-row">
          <t-input v-model:value="secret" placeholder="粘贴或扫码录入" clearable>
            <template #label><text class="req-label">密钥</text></template>
          </t-input>
          <t-button theme="primary" size="small" @click="scanTotpQr">扫码</t-button>
        </view>
        <t-radio-group v-model:value="algorithm" :options="ALGORITHMS" />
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
      </template>

      <!-- 公共：分类 / 标签 / 备注 / 收藏 / 自定义字段 -->
      <block v-if="type !== 'memo'">
        <t-input label="分类" v-model:value="newCategory" placeholder="选择或输入新分类" clearable @enter="addCategoryTyped" />
        <view class="chips">
          <t-check-tag
            v-for="c in categories"
            :key="c.id"
            :checked="selectedCategory === c.name"
            @click="pickCategory(c.name)"
          >{{ c.name }}</t-check-tag>
          <t-button v-if="newCategory" theme="primary" size="small" variant="text" @click="addCategoryTyped">+ 添加</t-button>
        </view>
      </block>

      <view class="tag-editor" v-if="type !== 'memo'">
        <t-input v-model:value="tagInput" placeholder="输入标签后点添加" clearable @enter="addTag" />
        <t-button theme="primary" size="small" @click="addTag">添加</t-button>
      </view>
      <view class="chips" v-if="type !== 'memo'">
        <t-tag v-for="t in selectedTags" :key="t" theme="primary" variant="light" closable @close="removeTag(t)">{{ t }}</t-tag>
      </view>

      <t-textarea v-model:value="note" label="备注" placeholder="选填" />
      <t-cell title="收藏" :bordered="false">
        <template #note><t-switch v-model:value="favorite" /></template>
      </t-cell>

      <view class="cf-head" v-if="customFields.length">自定义字段</view>
      <view class="cf-row" v-for="(cf, i) in customFields" :key="i">
        <t-input v-model:value="cf.k" placeholder="名称" />
        <t-input v-model:value="cf.v" placeholder="值" />
        <t-icon name="close" @click="customFields.splice(i, 1)" />
      </view>
      <t-button theme="default" size="small" variant="text" block @click="addCustomField">+ 添加自定义字段</t-button>
    </view>

    <text v-if="error" class="err">{{ error }}</text>
    <t-button theme="primary" size="large" block :loading="saving" @click="save">{{ isEdit ? '保存修改' : '添加条目' }}</t-button>
  </view>
</template>

<style scoped lang="scss">
.edit { padding: 24rpx; }
.form { padding: 8rpx 24rpx 24rpx; }
.pwd-row { display: flex; align-items: flex-end; gap: 12rpx; }
.pwd-row .t-input { flex: 1; }
.chips { display: flex; flex-wrap: wrap; gap: 12rpx; padding: 12rpx 24rpx; }
.tag-editor { display: flex; align-items: flex-end; gap: 12rpx; padding: 0 24rpx; }
.tag-editor .t-input { flex: 1; }
.cf-head { padding: 16rpx 24rpx 0; color: var(--text-3); font-size: 24rpx; }
.cf-row { display: flex; align-items: center; gap: 12rpx; padding: 12rpx 24rpx; }
.cf-row .t-input { flex: 1; }
.stepper-row { display: flex; align-items: center; justify-content: space-between; padding: 20rpx 24rpx; border-bottom: 1rpx solid var(--border); }
.sl { font-size: 28rpx; color: var(--text-2); }
.preview { padding: 20rpx 24rpx 8rpx; }
.preview-label { display: block; font-size: 24rpx; color: var(--text-3); margin-bottom: 12rpx; }
.err { display: block; color: var(--red); font-size: 24rpx; padding: 16rpx 24rpx; }
.req-label::before { content: '* '; color: var(--red); }
</style>
