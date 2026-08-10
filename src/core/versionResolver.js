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
 * versionResolver.js — 同步冲突解决（PRD §5.18）
 *  - 默认策略：last-write-win（自动合并，无需用户介入）
 *  - 判定三元组：version 高者胜 → version 相同则 updatedAt 新者胜 → 均相同则 deviceId 字典序胜
 *  - 仅极端并发（同 version 两端各自修改且内容不同、需服务端并发写入）才需手动解决
 */

function tsOf(v) {
  const t = new Date(v).getTime()
  return Number.isNaN(t) ? 0 : t
}

/**
 * @param {{version?:number, updatedAt?:string|number, deviceId?:string}} local
 * @param {{version?:number, updatedAt?:string|number, deviceId?:string}} remote
 */
export function resolveEntryConflict(local, remote) {
  const vLocal = local.version || 0
  const vRemote = remote.version || 0
  let winner
  let reason

  if (vLocal !== vRemote) {
    winner = vLocal > vRemote ? local : remote
    reason = `版本号高者胜（本地 ${vLocal} vs 远端 ${vRemote}）`
  } else {
    const tLocal = tsOf(local.updatedAt)
    const tRemote = tsOf(remote.updatedAt)
    if (tLocal !== tRemote) {
      winner = tLocal > tRemote ? local : remote
      reason = '版本号相同，时间戳新者胜'
    } else {
      const dLocal = String(local.deviceId || '')
      const dRemote = String(remote.deviceId || '')
      winner = dLocal > dRemote ? local : remote
      reason = '版本号与时间戳均相同，设备ID字典序胜'
    }
  }

  return {
    winner,
    loser: winner === local ? remote : local,
    strategy: 'auto-last-write-win',
    reason,
  }
}

/**
 * 批量合并：将远端条目应用到本地集合，按 id 匹配并采用 last-write-win。
 * @returns {{merged:Array, applied:number, autoResolved:number}}
 */
export function mergeEntries(localList, remoteList) {
  const map = new Map()
  for (const e of localList) map.set(e.id, e)
  let autoResolved = 0
  for (const r of remoteList) {
    const local = map.get(r.id)
    if (!local) {
      map.set(r.id, r)
      continue
    }
    const { winner } = resolveEntryConflict(local, r)
    if (winner === r) autoResolved++
    map.set(r.id, winner)
  }
  return { merged: [...map.values()], applied: remoteList.length, autoResolved }
}
