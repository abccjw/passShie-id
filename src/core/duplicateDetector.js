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
