/**
 * clipboard.js — 剪贴板定时清除调度（PRD §5.21）
 *  - 复制账号密码后，默认 30s 自动清除剪贴板
 *  - 实际写入剪贴板由调用方完成（uni.setClipboardData）；本模块仅负责「定时清零」这一安全行为
 *  - clearFn 由调用方注入（测试时可注入 mock）
 */

export function createClipboardClearer(clearFn, defaultTimeoutMs = 30000) {
  let timer = null

  function scheduleClear(timeoutMs = defaultTimeoutMs) {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      try {
        clearFn()
      } finally {
        timer = null
      }
    }, timeoutMs)
    return timeoutMs
  }

  function cancel() {
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
  }

  function isPending() {
    return timer !== null
  }

  return { scheduleClear, cancel, isPending }
}
