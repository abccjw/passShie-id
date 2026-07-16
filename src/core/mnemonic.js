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

// BIP39 风格助记词编解码（无外部依赖，标准 2048 英文词表）。
// 用于「离线恢复短语」（PRD §5.19）：将恢复种子熵编码为人类可读、带校验和的单词序列。
// SHA-256 经 crypto.sha256（后端无关：WebCrypto 优先，否则 @noble/* 纯 JS 兜底）。

import { BIP39_ENGLISH_WORDLIST } from './bip39-words.js'
import { randomBytes, sha256 } from './crypto.js'

async function sha256Bytes(bytes) {
  return sha256(bytes)
}

function bytesToBits(bytes) {
  let s = ''
  for (const b of bytes) s += b.toString(2).padStart(8, '0')
  return s
}

function bitsToBytes(bits) {
  const out = []
  for (let i = 0; i < bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2))
  return Uint8Array.from(out)
}

/**
 * 熵字节 -> 助记词数组。
 * @param {Uint8Array|number[]} entropy 128~256 bit、且为 32 的倍数
 * @param {string[]} [wordlist]
 * @returns {Promise<string[]>}
 */
export async function entropyToMnemonic(entropy, wordlist = BIP39_ENGLISH_WORDLIST) {
  const ent = Uint8Array.from(entropy)
  const entBits = ent.length * 8
  if (entBits % 32 !== 0 || entBits < 128 || entBits > 256) {
    throw new Error('熵长度必须为 128~256 且为 32 的倍数（bit）')
  }
  const cs = entBits / 32 // 校验和位数
  const hash = await sha256Bytes(ent)
  const checksumBits = bytesToBits(hash).slice(0, cs)
  const fullBits = bytesToBits(ent) + checksumBits
  const words = []
  for (let i = 0; i < fullBits.length; i += 11) {
    const idx = parseInt(fullBits.slice(i, i + 11), 2)
    words.push(wordlist[idx])
  }
  return words
}

/**
 * 助记词 -> 熵字节（校验 checksum，失败抛错）。
 * @param {string|string[]} mnemonic
 * @param {string[]} [wordlist]
 * @returns {Promise<Uint8Array>}
 */
export async function mnemonicToEntropy(mnemonic, wordlist = BIP39_ENGLISH_WORDLIST) {
  const words = Array.isArray(mnemonic)
    ? mnemonic
    : String(mnemonic).trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length % 3 !== 0 || words.length < 12 || words.length > 24) {
    throw new Error('助记词词数非法（应为 12/15/18/21/24）')
  }
  const idxMap = new Map(wordlist.map((w, i) => [w, i]))
  let bits = ''
  for (const w of words) {
    const idx = idxMap.get(w)
    if (idx === undefined) throw new Error('助记词包含词表外单词: ' + w)
    bits += idx.toString(2).padStart(11, '0')
  }
  const cs = bits.length / 33 // total = 33*cs, entBits = 32*cs
  const entBits = bits.length - cs
  const ent = bitsToBytes(bits.slice(0, entBits))
  const hash = await sha256Bytes(ent)
  const checksumBits = bytesToBits(hash).slice(0, cs)
  if (checksumBits !== bits.slice(entBits)) {
    throw new Error('助记词校验和错误（可能抄写有误）')
  }
  return ent
}

/** 规范化助记词：小写、去多余空白、拆词。 */
export function normalizeMnemonic(mnemonic) {
  return String(mnemonic).trim().toLowerCase().split(/\s+/).filter(Boolean)
}

/**
 * 生成助记词（默认 256-bit 熵 -> 24 词）。
 * @param {number} [strengthBits=256]
 * @param {(n:number)=>Uint8Array} [rb]
 */
export async function generateMnemonic(strengthBits = 256, rb = randomBytes) {
  const entropy = rb(strengthBits / 8)
  return entropyToMnemonic(entropy)
}

/** 校验助记词合法性（含校验和）。 */
export async function validateMnemonic(mnemonic, wordlist = BIP39_ENGLISH_WORDLIST) {
  try {
    await mnemonicToEntropy(mnemonic, wordlist)
    return true
  } catch {
    return false
  }
}
