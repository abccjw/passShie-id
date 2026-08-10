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
 * appVault.js — 全局保险库单例
 *  - 跨页面共享同一 VaultService 实例，内存中持有 VEK（解锁后）；落盘仅为密文
 *  - 页面统一通过此单例读写数据，避免重复实例化导致会话丢失
 */

import { VaultService } from './entryService.js'
import { UniVaultStore } from './vaultStore.js'

const store = new UniVaultStore('pm_')
export const vault = new VaultService(store)

export default vault
