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
 * vaultStore.js — 保险库持久化抽象层
 *  - 注入式后端：测试用 MemoryVaultStore；App 运行用 UniVaultStore（本文件实现）
 *  - 仅存储密文与元数据，绝不存储明文 / 主密码
 *  - 同时提供同步读取方法 getSync（UniVaultStore 后端基于 uni 同步存储，可同步取），
 *    供路由闸门等需要「同步判断初始化状态」的场景使用（避免 async 被当 bool 误判）。
 */

import { dbg } from '../utils/debug.js'

export class MemoryVaultStore {
  constructor() {
    this.map = new Map()
  }
  async get(key) {
    return this.map.has(key) ? this.map.get(key) : null
  }
  getSync(key) {
    return this.map.has(key) ? this.map.get(key) : null
  }
  async set(key, val) {
    this.map.set(key, val)
  }
  async remove(key) {
    this.map.delete(key)
  }
  async keys() {
    return [...this.map.keys()]
  }
}

/**
 * UniVaultStore：基于 uni-app 同步存储（App / H5 / 小程序均支持）。
 * 实现直接依赖 uni 全局的同步存储 API；核心模块不感知具体后端（由构造时注入）。
 */
export class UniVaultStore {
  constructor(prefix = 'pm_') {
    this.prefix = prefix
  }
  async get(key) {
    const v = uni.getStorageSync(this.prefix + key)
    const len = Array.isArray(v) ? v.length : v && typeof v === 'object' ? Object.keys(v).length : null
    dbg('store', 'get', key, '=>', v === '' || v === undefined || v === null ? 'null' : 'ok', 'len=', len)
    return v === '' || v === undefined || v === null ? null : v
  }
  getSync(key) {
    const v = uni.getStorageSync(this.prefix + key)
    return v === '' || v === undefined || v === null ? null : v
  }
  async set(key, val) {
    const len = Array.isArray(val) ? val.length : val && typeof val === 'object' ? Object.keys(val).length : null
    dbg('store', 'set', key, 'valType=', val === null ? 'null' : Array.isArray(val) ? 'array' : typeof val, 'len=', len)
    uni.setStorageSync(this.prefix + key, val)
  }
  async remove(key) {
    dbg('store', 'remove', key)
    uni.removeStorageSync(this.prefix + key)
  }
  async keys() {
    return uni.getStorageInfoSync().keys.filter((k) => k.startsWith(this.prefix))
  }
}
