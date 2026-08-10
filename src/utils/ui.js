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

import { ref } from 'vue'

/** 轻提示封装：统一 uni.showToast 样板。默认无图标、2s 自动消失。 */
export function toast(title, icon = 'none', duration = 2000) {
  uni.showToast({ title, icon, duration })
}

/** 成功提示（带 success 图标）。 */
export function toastSuccess(title = '操作成功') {
  toast(title, 'success')
}

/** 错误提示：接受 Error 对象或字符串；对象无 message 时回退到 fallback。 */
export function toastError(err, fallback = '操作失败') {
  const msg = typeof err === 'string'
    ? err
    : (err && err.message) ? err.message : fallback
  toast(msg, 'none')
}

/**
 * 状态栏高度 composable：setup 顶层同步取值，模板可直接绑定 :style="{ paddingTop: statusBarHeight + 'px' }"。
 * 替代各页面重复的 `uni.getSystemInfoSync().statusBarHeight` 样板。
 */
export function useStatusBarHeight() {
  const statusBarHeight = ref((uni.getSystemInfoSync()?.statusBarHeight) || 0)
  return { statusBarHeight }
}
