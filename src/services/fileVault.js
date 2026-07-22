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
 * fileVault.js — 文件保险箱服务
 *  - 文件元数据存 `pm_file_vault_meta`（名称、大小、类型、创建时间、加密 nonce）
 *  - 文件密文存 `pm_file_vault_data_<id>`（base64 编码的 AES-GCM 密文）
 *  - 使用当前内存中的 VEK 的 AES 部分（kAes, 32B）作为主密钥加密/解密，不上传、不落明文
 *
 * 当前实现基于 uni 本地存储，适用于小文件（身份证/护照/txt 等）。后续可迁移为 plus.io 文件系统以支持大文件。
 */

import { vault } from './appVault.js'
import {
  aesGcmEncrypt,
  aesGcmDecrypt,
  randomBytes,
  bytesToB64,
  b64ToBytes,
  splitVek,
} from '../core/crypto.js'
import { pickFileViaSAF } from '../utils/fileIO.js'
import { getErrMsg } from '../utils/error.js'
import { dbg, dbgErr } from '../utils/debug.js'

const META_KEY = 'pm_file_vault_meta'

function getMeta() {
  try {
    const raw = uni.getStorageSync(META_KEY)
    return Array.isArray(raw) ? raw : []
  } catch (e) {
    return []
  }
}

function setMeta(list) {
  try {
    uni.setStorageSync(META_KEY, list)
  } catch (e) {
    console.error('[fileVault] 保存元数据失败:', e.message)
  }
}

function genId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`
}

function requireVek() {
  const vek = vault.getVekMaterial()
  if (!vek) throw new Error('保险库未解锁，请先解锁')
  return splitVek(vek)
}

export function listFiles() {
  const meta = getMeta()
  dbg('fileVault', 'listFiles 数量=', meta.length)
  meta.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
  return meta
}

export async function addFile({ name, size, type, base64Content }) {
  dbg('fileVault', 'addFile name=', name, 'size=', size, 'type=', type, 'base64Len=', base64Content ? base64Content.length : 0)
  if (!name || !base64Content) throw new Error('文件信息不完整')
  const { kAes } = requireVek()
  const plain = b64ToBytes(base64Content)
  const nonce = randomBytes(12)
  const cipher = await aesGcmEncrypt(plain, kAes, nonce)
  const id = genId()
  const encryptedB64 = bytesToB64(cipher)
  const nonceB64 = bytesToB64(nonce)
  const record = {
    id,
    name,
    size: size || 0,
    type: type || '',
    createdAt: new Date().toISOString(),
    nonce: nonceB64,
  }
  const meta = getMeta()
  meta.push(record)
  setMeta(meta)
  try {
    uni.setStorageSync('pm_file_vault_data_' + id, encryptedB64)
    dbg('fileVault', 'addFile 写入成功 id=', id)
  } catch (e) {
    setMeta(meta.filter((f) => f.id !== id))
    dbgErr('fileVault', 'addFile 写入失败:', e.message)
    throw new Error('文件存储失败：' + e.message)
  }
  return record
}

export async function deleteFile(id) {
  dbg('fileVault', 'deleteFile id=', id)
  const meta = getMeta()
  const next = meta.filter((f) => f.id !== id)
  setMeta(next)
  try {
    uni.removeStorageSync('pm_file_vault_data_' + id)
  } catch (e) {}
}

export async function getDecryptedBytes(id) {
  const { kAes } = requireVek()
  const meta = getMeta()
  const record = meta.find((f) => f.id === id)
  if (!record) {
    dbgErr('fileVault', 'getDecryptedBytes 文件不存在 id=', id)
    throw new Error('文件不存在')
  }
  const encryptedB64 = uni.getStorageSync('pm_file_vault_data_' + id)
  if (!encryptedB64) {
    dbgErr('fileVault', 'getDecryptedBytes 内容缺失 id=', id)
    throw new Error('文件内容缺失')
  }
  const cipher = b64ToBytes(encryptedB64)
  const nonce = b64ToBytes(record.nonce)
  const bytes = await aesGcmDecrypt(cipher, kAes, nonce)
  dbg('fileVault', 'getDecryptedBytes 成功 id=', id, 'bytesLen=', bytes.length)
  return bytes
}

export async function getDecryptedBase64(id) {
  return bytesToB64(await getDecryptedBytes(id))
}

export function isImage(name) {
  return /\.(jpg|jpeg|png|gif|webp|bmp|heic)$/i.test(name)
}

export function isText(name) {
  return /\.(txt|md|log|json|csv|js|ts|html|css|xml|svg|py)$/i.test(name)
}

export function mimeType(name) {
  const ext = (name.split('.').pop() || '').toLowerCase()
  const map = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    gif: 'image/gif',
    webp: 'image/webp',
    bmp: 'image/bmp',
    heic: 'image/heic',
    txt: 'text/plain',
    md: 'text/markdown',
    json: 'application/json',
    csv: 'text/csv',
    html: 'text/html',
    css: 'text/css',
    xml: 'text/xml',
    svg: 'image/svg+xml',
    js: 'text/javascript',
    ts: 'text/typescript',
    py: 'text/x-python',
    log: 'text/plain',
    pdf: 'application/pdf',
    doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  }
  return map[ext] || 'application/octet-stream'
}

export function formatSize(bytes) {
  if (!bytes) return '0 B'
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
}

export function formatDate(iso) {
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/**
 * 跨平台选择文件并返回 base64 内容（不含 data URL 前缀）。
 */
export function pickFile() {
  // #ifdef MP-WEIXIN
  return Promise.reject(new Error('当前平台不支持文件选择'))
  // #endif

  // #ifdef H5
  return new Promise((resolve, reject) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.style.display = 'none'
    input.onchange = () => {
      const file = input.files && input.files[0]
      if (!file) return reject(new Error('未选择文件'))
      const reader = new FileReader()
      reader.onload = () => {
        const result = reader.result
        const idx = result.indexOf(',')
        const base64 = idx >= 0 ? result.slice(idx + 1) : result
        resolve({
          name: file.name,
          size: file.size,
          type: file.type || mimeType(file.name),
          base64Content: base64,
        })
      }
      reader.onerror = () => reject(new Error('读取文件失败'))
      reader.readAsDataURL(file)
    }
    document.body.appendChild(input)
    input.click()
    document.body.removeChild(input)
  })
  // #endif

  // #ifdef APP-PLUS
  return pickFileViaSAF('*/*')
  // #endif

  // #ifndef H5 || APP-PLUS || MP-WEIXIN
  return Promise.reject(new Error('当前平台不支持文件选择'))
  // #endif
}
