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

/** 页面导航辅助：把 entry id 做 URL 编码，避免 base64 中的 + / = 被路由解析破坏。 */

export function goDetail(id) {
  const encoded = encodeURIComponent(id || '')
  console.log('[nav] goDetail => idLen=', (id || '').length, 'encoded=', encoded.slice(0, 32) + (encoded.length > 32 ? '...' : ''))
  uni.navigateTo({ url: '/pages/entry/detail?id=' + encoded })
}

export function goEdit(id) {
  const encoded = encodeURIComponent(id || '')
  console.log('[nav] goEdit => idLen=', (id || '').length, 'encoded=', encoded.slice(0, 32) + (encoded.length > 32 ? '...' : ''))
  uni.navigateTo({ url: '/pages/entry/edit?id=' + encoded })
}

/**
 * 返回上一页；若已是栈底（如被分享/直达打开），则切回保险库主页，避免「返回无效」卡死。
 * 各子页面原先各自重复实现了一份，统一收敛到这里。
 * @param {string} [fallbackUrl] 栈底时的回退地址，默认 /pages/vault/vault
 */
export function goBack(fallbackUrl = '/pages/vault/vault') {
  const pages = getCurrentPages()
  if (pages.length > 1) {
    uni.navigateBack()
  } else if (fallbackUrl) {
    uni.switchTab({ url: fallbackUrl })
  } else {
    uni.reLaunch({ url: fallbackUrl || '/pages/vault/vault' })
  }
}
