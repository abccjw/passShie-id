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
