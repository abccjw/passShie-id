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
import { findDuplicatePasswords } from '../src/core/duplicateDetector.js'
import * as crypto from '../src/core/crypto.js'

describe('duplicateDetector: 重复密码检测 (PRD §5.24)', () => {
  it('相同密码聚为一组，不同密码不聚', () => {
    const kek = new Uint8Array(32).fill(3)
    const entries = [
      { id: 'a', title: 'GitHub', accountPassword: 'SamePass123!' },
      { id: 'b', title: 'GitLab', accountPassword: 'SamePass123!' },
      { id: 'c', title: 'Email', accountPassword: 'UniquePass999!' },
    ]
    const { groups, groupCount } = findDuplicatePasswords(entries, kek)
    expect(groupCount).toBe(1)
    expect(groups[0].count).toBe(2)
    expect(groups[0].entries.map((e) => e.id).sort()).toEqual(['a', 'b'])
  })

  it('无重复时返回空组', () => {
    const kek = new Uint8Array(32).fill(9)
    const entries = [
      { id: 'a', title: 'x', accountPassword: 'PassA1!' },
      { id: 'b', title: 'y', accountPassword: 'PassB2@' },
    ]
    const { groupCount } = findDuplicatePasswords(entries, kek)
    expect(groupCount).toBe(0)
  })

  it('指纹确定性：与 crypto.passwordFingerprint 一致', () => {
    const kek = new Uint8Array(32).fill(5)
    const fp = crypto.passwordFingerprint('hello', kek)
    const { groups } = findDuplicatePasswords(
      [
        { id: 'a', title: 't', accountPassword: 'hello' },
        { id: 'b', title: 't', accountPassword: 'hello' },
      ],
      kek
    )
    expect(groups[0].fingerprint).toBe(fp)
  })
})
