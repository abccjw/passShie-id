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

/*
 * 统一调试日志工具
 *
 * 仅「开发环境（DEV）」打印，生产构建（release）会被打包器自动剔除，
 * 因此不会把任何排查日志带进发布版，也不会泄露敏感信息。
 *
 * 用法：
 *   import { dbg, dbgErr, dbgTime } from '@/utils/debug.js'
 *   dbg('crypto', 'aesGcmEncrypt inputBytes=', plain.length)
 *   dbgErr('lock', 'unlock failed', e.message)
 *   const end = dbgTime('entry', 'listEntries')
 *   ... // 业务
 *   end() // 打印耗时
 *
 * 安全约束：日志中严禁打印主密码、派生密钥、盐、verifier、解密后的明文等机密材料。
 */

// uni-app（Vite）在 dev 构建时 import.meta.env.DEV === true，release 时为 false。
//
// ⚠️ 必须用「直接成员访问」形式 `import.meta.env.DEV`，让 Vite 能把它静态替换成字面量
// （dev→true / release→false）。千万不要写成 `typeof import.meta !== 'undefined' && import.meta.env && ...`
// 这类带「裸 import.meta 守卫」的写法——Vite 无法静态替换，会退而注入完整的 import.meta 垫片对象，
// 其中 `.url` 用 `new URL("app-service.js", document.baseURI)` 计算；而 App 原生运行时没有全局
// `URL` / `document`，这一行在模块求值阶段就抛 "URL is not defined"，导致整页白屏。
const DEV = import.meta.env.DEV

export function dbg(tag, ...args) {
  if (!DEV) return
  // eslint-disable-next-line no-console
  console.log(`[${tag}]`, ...args)
}

export function dbgErr(tag, ...args) {
  if (!DEV) return
  // eslint-disable-next-line no-console
  console.error(`[${tag}]`, ...args)
}

// 计时：返回结束函数，调用即打印耗时（毫秒）
export function dbgTime(tag, label) {
  if (!DEV) return () => {}
  const t0 = Date.now()
  return () => {
    // eslint-disable-next-line no-console
    console.log(`[${tag}] ⏱ ${label}: ${Date.now() - t0}ms`)
  }
}

export default dbg
