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
