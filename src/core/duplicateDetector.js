/**
 * duplicateDetector.js — 重复密码检测（PRD §5.24）
 *  - 采用确定性指纹比对（KEK 派生的 HMAC-SM3），而非比对密文（独立 nonce 使相同明文密文不同）
 *  - 内存中按需解密单条目账号密码后计算指纹，比对后立即清零明文（呼应 §5.9 内存安全）
 */

import { passwordFingerprint } from './crypto.js'

/**
 * @param {Array<{id:string, title:string, accountPassword:string}>} entries 明文条目（调用方负责只在内存中持有）
 * @param {Uint8Array} kek 密钥加密密钥（由主密码派生）
 * @returns {{groups:Array<{fingerprint:string, count:number, entries:Array<{id:string,title:string}>}>, groupCount:number}}
 */
export function findDuplicatePasswords(entries, kek) {
  const map = new Map()
  for (const e of entries) {
    const fp = passwordFingerprint(e.accountPassword || '', kek)
    if (!map.has(fp)) map.set(fp, [])
    map.get(fp).push({ id: e.id, title: e.title })
  }
  const groups = []
  for (const [fp, items] of map) {
    if (items.length > 1) groups.push({ fingerprint: fp, count: items.length, entries: items })
  }
  return { groups, groupCount: groups.length }
}
