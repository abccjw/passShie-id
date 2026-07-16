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

import { describe, it, expect } from 'vitest'
import {
  entropyToMnemonic,
  mnemonicToEntropy,
  generateMnemonic,
  validateMnemonic,
  normalizeMnemonic,
} from '../src/core/mnemonic.js'
import { randomBytes } from '../src/core/crypto.js'

describe('mnemonic: BIP39 风格编解码', () => {
  it('generateMnemonic 默认产出 24 词', async () => {
    const words = await generateMnemonic(256)
    expect(words).toHaveLength(24)
    expect(words.every((w) => typeof w === 'string' && w.length > 0)).toBe(true)
  })

  it('entropy -> mnemonic -> entropy 往返一致（含校验和）', async () => {
    const entropy = randomBytes(32)
    const words = await entropyToMnemonic(entropy)
    expect(words).toHaveLength(24)
    const back = await mnemonicToEntropy(words)
    expect(Array.from(back)).toEqual(Array.from(entropy))
  })

  it('不同熵产生不同助记词', async () => {
    const a = await entropyToMnemonic(randomBytes(32))
    const b = await entropyToMnemonic(randomBytes(32))
    expect(a).not.toEqual(b)
  })

  it('单字母篡改导致校验和失败', async () => {
    const words = await generateMnemonic(256)
    const tampered = [...words]
    tampered[0] = tampered[0] === 'zebra' ? 'actor' : 'zebra'
    expect(await validateMnemonic(tampered)).toBe(false)
    await expect(mnemonicToEntropy(tampered)).rejects.toThrow()
  })

  it('词表外单词拒绝', async () => {
    const words = await generateMnemonic(256)
    const bad = [...words]
    bad[5] = 'not a real word'
    await expect(mnemonicToEntropy(bad)).rejects.toThrow(/词表外/)
  })

  it('词数非法拒绝（如 13 词）', async () => {
    const words = await generateMnemonic(256)
    await expect(mnemonicToEntropy([...words, 'actor'])).rejects.toThrow(/词数/)
  })

  it('validateMnemonic 正确短语返回 true', async () => {
    const words = await generateMnemonic(256)
    expect(await validateMnemonic(words)).toBe(true)
  })

  it('normalizeMnemonic 规范化小写去空白', () => {
    expect(normalizeMnemonic('  Abandon   ability\nABLE ')).toEqual(['abandon', 'ability', 'able'])
  })
})
