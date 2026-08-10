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
import { resolveEntryConflict, mergeEntries } from '../src/core/versionResolver.js'

describe('versionResolver: last-write-win 冲突解决 (PRD §5.18)', () => {
  const base = { id: 'e1' }

  it('版本号高者胜', () => {
    const local = { ...base, version: 3, updatedAt: '2026-01-01', deviceId: 'A' }
    const remote = { ...base, version: 5, updatedAt: '2026-01-01', deviceId: 'B' }
    const { winner, reason } = resolveEntryConflict(local, remote)
    expect(winner).toBe(remote)
    expect(reason).toContain('版本号高者胜')
  })

  it('版本相同则时间戳新者胜', () => {
    const local = { ...base, version: 4, updatedAt: '2026-01-01T10:00:00', deviceId: 'A' }
    const remote = { ...base, version: 4, updatedAt: '2026-02-01T10:00:00', deviceId: 'B' }
    const { winner } = resolveEntryConflict(local, remote)
    expect(winner).toBe(remote)
  })

  it('版本与时间戳均相同则 deviceId 字典序胜', () => {
    const local = { ...base, version: 4, updatedAt: '2026-01-01T10:00:00', deviceId: 'A' }
    const remote = { ...base, version: 4, updatedAt: '2026-01-01T10:00:00', deviceId: 'Z' }
    const { winner } = resolveEntryConflict(local, remote)
    expect(winner).toBe(remote)
  })

  it('批量合并：远端更高版本自动覆盖本地', () => {
    const local = [
      { id: 'e1', version: 1, updatedAt: '2026-01-01', deviceId: 'A' },
      { id: 'e2', version: 2, updatedAt: '2026-01-01', deviceId: 'A' },
    ]
    const remote = [
      { id: 'e1', version: 3, updatedAt: '2026-01-01', deviceId: 'B' }, // 远端胜
      { id: 'e3', version: 1, updatedAt: '2026-01-01', deviceId: 'B' }, // 新增
    ]
    const { merged, autoResolved } = mergeEntries(local, remote)
    expect(merged.length).toBe(3)
    expect(autoResolved).toBe(1)
    const e1 = merged.find((e) => e.id === 'e1')
    expect(e1.version).toBe(3)
  })
})
