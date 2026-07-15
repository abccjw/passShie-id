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
