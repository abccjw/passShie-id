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
const DEV =
  (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.DEV) || false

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
