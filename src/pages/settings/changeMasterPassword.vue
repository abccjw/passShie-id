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
 * 修改主密码页（受保护页面）
 *  - 校验旧密码后由 vault.changeMasterPassword 重封装 VEK（失败逻辑仍受 lock 页退避保护）。
 */
import { ref, onMounted } from 'vue'
import { vault } from '@/services/appVault.js'
import { requireUnlocked } from '@/utils/guard.js'

const oldPwd = ref('')
const newPwd = ref('')
const confirmPwd = ref('')
const showOld = ref(false)
const showNew = ref(false)
const showConfirm = ref(false)
const error = ref('')
const saving = ref(false)
const statusBarHeight = ref(0)

onMounted(() => {
  requireUnlocked()
  const sys = uni.getSystemInfoSync()
  statusBarHeight.value = sys.statusBarHeight || 0
})

async function save() {
  error.value = ''
  if (!oldPwd.value) { error.value = '请输入旧主密码'; return }
  if (!newPwd.value) { error.value = '请输入新主密码'; return }
  if (newPwd.value.length < 12) { error.value = '新主密码长度需 ≥ 12 位'; return }
  if (newPwd.value !== confirmPwd.value) { error.value = '两次输入的新主密码不一致'; return }
  if (newPwd.value === oldPwd.value) { error.value = '新主密码不能与旧主密码相同'; return }
  saving.value = true
  try {
    await vault.changeMasterPassword(oldPwd.value, newPwd.value)
    uni.showToast({ title: '主密码已修改', icon: 'success' })
    setTimeout(() => uni.navigateBack(), 800)
  } catch (e) {
    error.value = e.message
  } finally {
    saving.value = false
  }
}

function goBack() {
  uni.navigateBack()
}
</script>

<template>
  <view class="page-bg sub-page">
    <view class="nav-bar" :style="{ paddingTop: statusBarHeight + 'px' }">
      <view class="nav-bar-inner">
        <view class="nav-btn" @click="goBack">
          <t-icon name="chevron-left" size="44rpx" color="#18191C" />
        </view>
        <view class="nav-title">修改主密码</view>
        <view class="nav-btn" />
      </view>
    </view>

    <text v-if="error" class="err">{{ error }}</text>

    <view class="card">
      <view class="form-row">
        <text class="form-label">旧主密码</text>
        <input class="form-input" :password="!showOld" v-model="oldPwd" placeholder="请输入旧主密码" />
        <view class="form-action" @click="showOld = !showOld">
          <t-icon :name="showOld ? 'browse' : 'browse-off'" size="36rpx" color="#18191C" />
        </view>
      </view>
      <view class="form-row">
        <text class="form-label">新主密码</text>
        <input class="form-input" :password="!showNew" v-model="newPwd" placeholder="长度 ≥ 12，建议含大小写+数字+符号" />
        <view class="form-action" @click="showNew = !showNew">
          <t-icon :name="showNew ? 'browse' : 'browse-off'" size="36rpx" color="#18191C" />
        </view>
      </view>
      <view class="form-row">
        <text class="form-label">确认新密码</text>
        <input class="form-input" :password="!showConfirm" v-model="confirmPwd" placeholder="请再次输入新主密码" />
        <view class="form-action" @click="showConfirm = !showConfirm">
          <t-icon :name="showConfirm ? 'browse' : 'browse-off'" size="36rpx" color="#18191C" />
        </view>
      </view>
    </view>

    <view class="hint">修改主密码后，所有条目无需重新加密；生物识别已开启时会同步更新凭据。</view>
    <button class="save-btn" :disabled="saving" @click="save">{{ saving ? '保存中...' : '保存修改' }}</button>
  </view>
</template>

<style scoped lang="scss">
.sub-page { min-height: 100vh; background: #F5F5F5; padding: 0 24rpx 60rpx; box-sizing: border-box; }
.nav-bar { position: sticky; top: 0; left: 0; right: 0; z-index: 100; background: #F5F5F5; }
.nav-bar-inner { height: 88rpx; display: flex; align-items: center; justify-content: space-between; padding: 0 12rpx 0 4rpx; }
.nav-btn { width: 80rpx; height: 88rpx; display: flex; align-items: center; justify-content: center; }
.nav-title { flex: 1; text-align: center; font-size: 34rpx; font-weight: 600; color: #18191C; }

.err { display: block; margin: 24rpx 8rpx 0; color: #DC2626; font-size: 24rpx; line-height: 1.4; }

.card { margin-top: 24rpx; background: #FFFFFF; border-radius: 24rpx; box-shadow: 0 2rpx 12rpx rgba(0, 0, 0, 0.04); padding: 8rpx 28rpx; }
.form-row { display: flex; align-items: center; padding: 28rpx 0; border-bottom: 1rpx solid #F0F0F0; }
.form-row:last-child { border-bottom: none; }
.form-label { width: 170rpx; flex: none; font-size: 28rpx; color: #18191C; }
.form-input { flex: 1; height: 44rpx; line-height: 44rpx; font-size: 28rpx; color: #18191C; border: none; outline: none; background: transparent; }
.form-action { width: 56rpx; height: 56rpx; display: flex; align-items: center; justify-content: center; flex: none; }

.hint { margin-top: 24rpx; padding: 0 8rpx; font-size: 26rpx; color: #999999; line-height: 1.5; }
.save-btn {
  width: 100%;
  margin-top: 48rpx;
  height: 96rpx;
  line-height: 96rpx;
  background: #0052D9;
  color: #FFFFFF;
  font-size: 32rpx;
  font-weight: 600;
  border-radius: 16rpx;
  border: none;
  outline: none;
}
.save-btn::after { border: none; }
.save-btn[disabled] { opacity: 0.6; }
</style>
