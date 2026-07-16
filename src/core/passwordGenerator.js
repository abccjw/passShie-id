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
 * passwordGenerator.js — 密码学安全随机密码生成器（PRD §5.7）
 *  - 使用 crypto.getRandomValues（非 Math.random）
 *  - 保证所选字符类每类至少一个，Fisher-Yates 安全洗牌
 *  - 支持排除易混淆字符（0/O/l/1 等）
 */

import { randomBytes } from './crypto.js'

const SETS = {
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  lower: 'abcdefghijklmnopqrstuvwxyz',
  digits: '0123456789',
  symbols: '!@#$%^&*()-_=+[]{};:,.<>?',
}
const AMBIGUOUS = new Set('O0oIl1|`\'"'.split(''))

function secureInt(max) {
  // 拒绝采样，避免取模偏差
  const limit = Math.floor(256 / max) * max
  let x
  do {
    x = randomBytes(1)[0]
  } while (x >= limit)
  return x % max
}

function securePick(set) {
  return set[secureInt(set.length)]
}

/**
 * @param {object} options
 * @param {number} [options.length=16]
 * @param {boolean} [options.upper=true]
 * @param {boolean} [options.lower=true]
 * @param {boolean} [options.digits=true]
 * @param {boolean} [options.symbols=true]
 * @param {boolean} [options.excludeAmbiguous=false]
 * @returns {string}
 */
export function generatePassword(options = {}) {
  const {
    length = 16,
    upper = true,
    lower = true,
    digits = true,
    symbols = true,
    excludeAmbiguous = false,
  } = options

  const pools = []
  if (upper) pools.push(SETS.upper)
  if (lower) pools.push(SETS.lower)
  if (digits) pools.push(SETS.digits)
  if (symbols) pools.push(SETS.symbols)
  if (pools.length === 0) throw new Error('至少选择一种字符类型')

  const filtered = pools.map((p) =>
    excludeAmbiguous ? [...p].filter((c) => !AMBIGUOUS.has(c)).join('') : p
  )
  if (filtered.some((p) => p.length === 0)) {
    throw new Error('排除易混淆字符后某类为空，请调整选项')
  }
  if (length < filtered.length) {
    throw new Error(`长度过短，无法保证每类至少包含一个字符（至少 ${filtered.length} 位）`)
  }

  const all = filtered.join('')
  const out = []
  for (const p of filtered) out.push(securePick(p))
  while (out.length < length) out.push(securePick(all))
  // Fisher-Yates 洗牌（安全随机）
  for (let i = out.length - 1; i > 0; i--) {
    const j = secureInt(i + 1)
    const tmp = out[i]
    out[i] = out[j]
    out[j] = tmp
  }
  return out.join('').slice(0, length)
}

export const GENERATOR_DEFAULTS = {
  length: 16,
  upper: true,
  lower: true,
  digits: true,
  symbols: true,
  excludeAmbiguous: false,
}

const STORAGE_KEY = 'pm_password_generator_settings'

/**
 * 从本地存储读取已保存的密码生成器配置，未保存则返回默认配置。
 * @returns {typeof GENERATOR_DEFAULTS}
 */
export function getPasswordGeneratorSettings() {
  try {
    const raw = uni.getStorageSync(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      return { ...GENERATOR_DEFAULTS, ...parsed }
    }
  } catch (e) {
    console.warn('[passwordGenerator] 读取配置失败:', e.message)
  }
  return { ...GENERATOR_DEFAULTS }
}

/**
 * 保存密码生成器配置到本地存储。
 * @param {Partial<typeof GENERATOR_DEFAULTS>} settings
 */
export function savePasswordGeneratorSettings(settings) {
  try {
    uni.setStorageSync(STORAGE_KEY, JSON.stringify(settings))
  } catch (e) {
    console.warn('[passwordGenerator] 保存配置失败:', e.message)
  }
}

/**
 * 使用已保存的配置生成密码。
 * @returns {string}
 */
export function generatePasswordWithSettings() {
  return generatePassword(getPasswordGeneratorSettings())
}

