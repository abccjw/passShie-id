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
 * clipboard.js — 剪贴板定时清除调度（PRD §5.21）
 *  - 复制账号密码后，按设置时长自动清除剪贴板
 *  - 实际写入剪贴板由调用方完成（uni.setClipboardData）；本模块仅负责「定时清零」这一安全行为
 *  - clearFn 由调用方注入（测试时可注入 mock）
 */

import { vault } from '@/services/appVault.js'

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

/* ----------------------------- 全局统一入口 ----------------------------- */

let _timer = null

export function clearClipboard() {
  try {
    uni.setClipboardData({ data: '' })
  } catch (e) {}
}

/**
 * 设置剪贴板内容并按用户设置自动清除。
 * @param {string} data 要写入剪贴板的内容
 * @param {string} [label] 提示前缀，如「账号已复制」
 */
export async function setClipboardWithAutoClear(data, label) {
  if (!data) return
  return new Promise((resolve) => {
    uni.setClipboardData({
      data,
      success: async () => {
        if (_timer) {
          clearTimeout(_timer)
          _timer = null
        }
        const settings = await vault.getSettings()
        if (settings.clipboardClearEnabled && settings.clipboardClearSeconds > 0) {
          const ms = settings.clipboardClearSeconds * 1000
          _timer = setTimeout(() => clearClipboard(), ms)
          const sec = settings.clipboardClearSeconds
          uni.showToast({ title: `${label || '已复制'}，${sec}s 后清除`, icon: 'none' })
        } else {
          uni.showToast({ title: label || '已复制', icon: 'none' })
        }
        resolve()
      },
      fail: () => {
        uni.showToast({ title: '复制失败', icon: 'none' })
        resolve()
      },
    })
  })
}

/**
 * 取消当前待执行的剪贴板清除（例如用户主动退出受保护页面时）。
 */
export function cancelClipboardClear() {
  if (_timer) {
    clearTimeout(_timer)
    _timer = null
  }
}
