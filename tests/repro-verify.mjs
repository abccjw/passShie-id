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

// 强制走 App（noble）路径，复刻 setup -> unlock 流程，验证 verifier 是否一致。
// 做法：删除 globalThis.crypto.subtle，使 hasWebCrypto() 返回 false，
// 从而 deriveKek 落入 noble PBKDF2 分支（与 App 运行时一致）。
delete globalThis.crypto.subtle

const crypto = await import('../src/core/crypto.js')

console.log('hasWebCrypto() =>', crypto.hasWebCrypto(), '(期望 false，即走 noble)')

const password = '123'
const salt = crypto.randomBytes(16)
const kdf = { kdf: crypto.KDF.PBKDF2, iterations: 120000 }

// setup 阶段
const kekSetup = await crypto.deriveKek(password, salt, kdf)
const verifier = crypto.verifierFromKek(kekSetup)
console.log('setup verifier:', verifier)

// unlock 阶段
const { kek, ok } = await crypto.verifyMasterPasswordAndDerive(password, salt, verifier, kdf)
console.log('unlock ok =>', ok, '(期望 true)')
console.log('kek match =>', crypto.bytesToHex(kek) === crypto.bytesToHex(kekSetup))

// 额外：密码带不可见字符的情况（模拟输入污染）
const polluted = '123\u200b' // 零宽空格
const { ok: okPolluted } = await crypto.verifyMasterPasswordAndDerive(polluted, salt, verifier, kdf)
console.log('polluted password ok =>', okPolluted, '(期望 false)')
console.log('polluted pwHex =>', crypto.bytesToHex(crypto.utf8ToBytes(polluted)))

if (ok && crypto.bytesToHex(kek) === crypto.bytesToHex(kekSetup)) {
  console.log('\n✅ 结论：在相同密码/盐/KDF 下，noble 路径 setup 与 unlock 的 verifier 完全一致。')
  console.log('   若真机仍报「主密码错误」，根因在【存储回环】或【输入字节】层面（见诊断日志 pwHex/saltHex）。')
} else {
  console.log('\n❌ 结论：noble 路径下 setup/unlock 逻辑本身存在不一致，需要进一步排查 crypto.js。')
}
