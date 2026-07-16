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
