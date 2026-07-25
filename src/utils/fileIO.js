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
 * fileIO.js — 跨平台文本文件写出 / 选择（仅 App 与 H5 支持）。
 *  - App（APP-PLUS）：导出用应用私有目录或 Android SAF（无需存储权限）；
 *    导入通过 webview 原生 <input type="file"> + FileReader 读取（绕开 5+ Runtime 的
 *    java.io.InputStream 桥层，该桥层在部分设备上会损坏读取的字节）。
 *  - H5：导出用 Blob 触发浏览器下载，导入用隐藏 <input type="file"> + FileReader。
 *  - 其他平台（小程序等）不支持直接文件操作，返回明确错误提示。
 */

import { vault } from '@/services/appVault.js'
import { getErrMsg } from '@/utils/error.js'
import { dbg, dbgErr } from './debug.js'

/**
 * 导出文本为文件。
 * @param {string} fileName 文件名（含扩展名）
 * @param {string} text 文本内容
 * @returns {Promise<{path:string}>} 写出后的路径（App）或文件名（H5）
 */
export function exportTextFile(fileName, text) {
  // #ifdef H5
  return new Promise((resolve) => {
    const blob = new Blob([text], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = fileName
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    resolve({ path: fileName })
  })
  // #endif

  // #ifdef APP-PLUS
  return new Promise((resolve, reject) => {
    plus.io.requestFileSystem(plus.io.PRIVATE_DOC, (fs) => {
      fs.root.getDirectory(
        'download',
        { create: true },
        (dirEntry) => {
          dirEntry.getFile(
            fileName,
            { create: true, exclusive: false },
            (fileEntry) => {
              fileEntry.createWriter(
                (writer) => {
                  writer.onwriteend = () => resolve({ path: fileEntry.fullPath })
                  writer.onerror = (e) =>
                    reject(new Error('写入文件失败：' + getErrMsg(e)))
                  writer.write(text)
                },
                (e) => reject(new Error('创建写入器失败：' + getErrMsg(e)))
              )
            },
            (e) => reject(new Error('创建文件失败：' + getErrMsg(e)))
          )
        },
        (e) => reject(new Error('创建目录失败：' + getErrMsg(e)))
      )
    }, (e) => reject(new Error('无法访问文件系统：' + getErrMsg(e))))
  })
  // #endif

  // #ifndef H5 || APP-PLUS
  return Promise.reject(new Error('当前平台不支持文件导出，请使用 App 或浏览器'))
  // #endif
}

/**
 * 选择并读取一个文本文件（导入）。
 * @returns {Promise<{name:string, content:string}>}
 */
export function importTextFile() {
  // #ifdef MP-WEIXIN
  return Promise.reject(new Error('当前平台不支持文件导入，请使用 App 或浏览器'))
  // #endif

  // #ifdef H5
  return new Promise((resolve, reject) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.txt,.json,application/json'
    input.style.display = 'none'
    input.onchange = () => {
      const file = input.files && input.files[0]
      if (!file) return reject(new Error('未选择文件'))
      const reader = new FileReader()
      reader.onload = () => resolve({ name: file.name, content: reader.result })
      reader.onerror = () => reject(new Error('读取文件失败'))
      reader.readAsText(file)
    }
    document.body.appendChild(input)
    input.click()
    document.body.removeChild(input)
  })
  // #endif

  // #ifdef APP-PLUS
  return pickFileViaSAF('text/plain').then(({ name, base64Content }) => {
    if (!base64Content) return Promise.reject(new Error('读取文件内容为空'))
    const bin = atob(base64Content)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    // 诊断日志：让 importPlain 失败时可定位是 BOM、编码、还是字节损坏
    dbg('fileIO', 'importTextFile bytesLen=', bytes.length, 'head16=', Array.from(bytes.slice(0, 16)).map((b) => b.toString(16).padStart(2, '0')).join(' '), 'tail16=', Array.from(bytes.slice(-16)).map((b) => b.toString(16).padStart(2, '0')).join(' '))
    let content = new TextDecoder('utf-8').decode(bytes)
    content = String(content).trim()
    // 去除 UTF-8 BOM（部分系统/编辑器保存的 TXT 会带 BOM）
    if (content.charCodeAt(0) === 0xFEFF) {
      content = content.slice(1)
    }
    if (!content) return Promise.reject(new Error('读取文件内容为空'))
    // 同时返回原始字节（hex 字符串），供上层做容错解析与诊断
    const hexHead = Array.from(bytes.slice(0, 32)).map((b) => b.toString(16).padStart(2, '0')).join(' ')
    return { name, content, bytesLen: bytes.length, hexHead }
  })
  // #endif

  // #ifndef H5 || APP-PLUS || MP-WEIXIN
  return Promise.reject(new Error('当前平台不支持文件导入，请使用 App 或浏览器'))
  // #endif
}

/**
 * 兼容不同 5+ Runtime 创建 Java byte[]。
 * 优先 plus.android.newArray('byte', n)，不存在时退回到 java.lang.reflect.Array + Class.forName('[B')。
 */
function createJavaByteArray(size) {
  // #ifdef APP-PLUS
  if (typeof plus !== 'undefined' && plus.android && typeof plus.android.newArray === 'function') {
    try {
      return plus.android.newArray('byte', size)
    } catch (e) {
      // 继续回退
    }
  }
  try {
    const ArrayClass = plus.android.importClass('java.lang.reflect.Array')
    const ClassClass = plus.android.importClass('java.lang.Class')
    const byteArrayClass = ClassClass.forName('[B')
    const ByteType = byteArrayClass.getComponentType()
    return ArrayClass.newInstance(ByteType, size)
  } catch (e) {
    throw new Error('创建读取缓冲区失败：' + getErrMsg(e))
  }
  // #endif
  throw new Error('创建读取缓冲区失败：当前平台不支持')
}

/**
 * 通过 Android SAF（系统“新建文档/另存为”对话框）保存文本文件。
 * - 调起系统原生 ACTION_CREATE_DOCUMENT，用户自行选择文件夹 + 文件名。
 * - 全程无需任何存储权限，标准基座直接可用，上架审核友好。
 * - 写入通过 ContentResolver.openOutputStream + OutputStreamWriter(UTF-8)。
 * @param {string} fileName 默认文件名（用户可在对话框中修改）
 * @param {string} text 文本内容
 * @param {string} [mimeType='text/plain'] MIME 类型（导出内容为 JSON 文本，用 text/plain 可避免系统另存为强制改扩展名）
 * @returns {Promise<{path:string}>} path 为用户选定的 content URI
 */
export function saveTextFileViaSAF(fileName, text, mimeType = 'text/plain') {
  // #ifdef APP-PLUS
  return new Promise((resolve, reject) => {
    dbg('fileIO', 'saveTextFileViaSAF 开始 fileName=', fileName, 'mime=', mimeType, 'textLen=', text ? text.length : 0)
    if (plus.os.name !== 'Android') {
      return reject(new Error('系统另存为当前仅支持 Android'))
    }
    try {
      const main = plus.android.runtimeMainActivity()
      const Intent = plus.android.importClass('android.content.Intent')
      const intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
      intent.addCategory(Intent.CATEGORY_OPENABLE)
      intent.setType(mimeType)
      intent.putExtra(Intent.EXTRA_TITLE, fileName)

      const REQUEST_CODE = 10086
      const prev = main.onActivityResult
      main.onActivityResult = (requestCode, resultCode, data) => {
        // 非本次请求，转交原回调
        if (requestCode !== REQUEST_CODE) {
          if (typeof prev === 'function') prev(requestCode, resultCode, data)
          return
        }
        // 处理完恢复原回调，避免污染后续 startActivityForResult
        main.onActivityResult = prev || null
        // 保存对话框已返回：解除后台锁定抑制，恢复正常后台自动锁定策略
        vault.setSuppressBackgroundLock(false)

        // Activity.RESULT_OK = -1；RESULT_CANCELED = 0
        if (resultCode !== -1 || !data) {
          return reject(new Error('已取消保存'))
        }
        try {
          plus.android.importClass(data)
          const uri = data.getData()
          const resolver = main.getContentResolver()
          plus.android.importClass(resolver)
          const os = resolver.openOutputStream(uri)
          plus.android.importClass(os)
          // 关键：不要用 OutputStreamWriter + writer.write(JS String) 这条路径。
          // 5+ Runtime 把 JS UTF-16 字符串透传给 Java Writer 时，桥层在不同 Android 版本上
          // 偶尔会把字符写成乱码或截断，导致导出的 .txt 无法被 JSON.parse 解析。
          // 改为 JS 端 TextEncoder 编码为 UTF-8 字节，再转成 Java byte[] 直接写 OutputStream，
          // 整条链路没有任何字符集转换，断绝编码不一致的可能。
          const bytes = new TextEncoder().encode(text)
          dbg('fileIO', 'saveTextFileViaSAF textLen=', text.length, 'bytesLen=', bytes.length, 'head16=', Array.from(bytes.slice(0, 16)).map((b) => b.toString(16).padStart(2, '0')).join(' '), 'tail16=', Array.from(bytes.slice(-16)).map((b) => b.toString(16).padStart(2, '0')).join(' '), 'ffdCount=', (text.match(/\uFFFD/g) || []).length)
          const byteArr = createJavaByteArray(bytes.length)
          for (let i = 0; i < bytes.length; i++) {
            byteArr[i] = bytes[i]
          }
          os.write(byteArr)
          os.flush()
          os.close()
          let shown = fileName
          try {
            shown = uri.toString ? uri.toString() : fileName
          } catch (e) {
            shown = fileName
          }
          resolve({ path: shown })
        } catch (e) {
          reject(new Error('写入文件失败：' + (e && e.message ? e.message : e)))
        }
      }
      // 另存为期间 App 会进入后台（系统保存对话框是独立 Activity）。
      // 抑制后台自动锁定，避免返回时保险库已清空导致导出失败。
      vault.setSuppressBackgroundLock(true)
      main.startActivityForResult(intent, REQUEST_CODE)
    } catch (e) {
      vault.setSuppressBackgroundLock(false)
      reject(new Error('无法打开保存对话框：' + (e && e.message ? e.message : e)))
    }
  })
  // #endif

  // #ifndef APP-PLUS
  return Promise.reject(new Error('当前平台不支持系统另存为'))
  // #endif
}

/**
 * 通过 Android SAF（系统“打开文档”对话框）选择文件并返回 base64 内容。
 * 调起 ACTION_OPEN_DOCUMENT，无需存储权限；适用 App 端文件保险箱上传等场景。
 * @param {string} [mimeType='*'+'/*'] 文件类型过滤（如 'image/*'、'text/plain'）
 * @returns {Promise<{name:string, size:number, type:string, base64Content:string}>}
 */
export function pickFileViaSAF(mimeType = '*/*') {
  // #ifdef APP-PLUS
  return new Promise((resolve, reject) => {
    dbg('fileIO', 'pickFileViaSAF 开始 mimeType=', mimeType)
    // 关键：不再用 Android SAF + java.io.InputStream 读取。
    // 这台设备的 5+ Runtime 桥层对 InputStream 的所有读取方式都会损坏数据：
    //   v1 - input.read(byte[]) 循环：Java 写入临时 byte[]，写不回 JS Proxy，读出全 0；
    //   v2 - input.read() 单字节 int：高字节（UTF-8 中间字节 0x80-0xBF）被桥层替换/丢失；
    //   v4 - 反射 newInstance 造 Java 内部 byte[] 当缓冲区：参数传给 Java 时仍被桥层拷贝，写不回，仍全 0。
    //   所以 InputStream 在这台机器上是死路。
    // 改用 webview 原生 <input type="file"> + FileReader：文件由 Chromium 自身 IO 读取，
    // 字节不经过 5+ Runtime 的 Java 桥，天然完整。H5 分支本就用这套，已验证可靠。
    try {
      const restoreLock = () => {
        try {
          if (typeof vault !== 'undefined' && vault && typeof vault.setSuppressBackgroundLock === 'function') {
            vault.setSuppressBackgroundLock(false)
          }
        } catch (e) { /* noop */ }
      }
      const input = document.createElement('input')
      input.type = 'file'
      input.accept = mimeType || 'text/plain'
      // 隐藏但保留在 DOM 中，确保 click 能触发原生选择器
      input.style.position = 'fixed'
      input.style.left = '-9999px'
      input.style.top = '0'
      input.style.opacity = '0'
      input.onchange = (e) => {
        try {
          const file = e.target && e.target.files && e.target.files[0]
          if (!file) {
            restoreLock()
            return reject(new Error('未选择文件'))
          }
          const reader = new FileReader()
          reader.onload = () => {
            try {
              const result = reader.result // data URL：data:...;base64,XXXX
              const comma = String(result).indexOf(',')
              const base64 = comma >= 0 ? String(result).slice(comma + 1) : String(result)
              dbg('fileIO', 'pickFileViaSAF 成功 name=', file.name, 'size=', file.size, 'type=', file.type || mimeType, 'base64Len=', base64.length)
              restoreLock()
              resolve({
                name: file.name,
                size: file.size,
                type: file.type || mimeType || '*/*',
                base64Content: base64,
              })
            } catch (err) {
              restoreLock()
              reject(new Error('读取文件失败：' + (err && err.message ? err.message : err)))
            }
          }
          reader.onerror = () => {
            restoreLock()
            reject(new Error('读取文件失败'))
          }
          // readAsDataURL 在 webview 内部把文件字节编成纯 ASCII base64，过桥层绝不损坏
          reader.readAsDataURL(file)
        } catch (err) {
          restoreLock()
          reject(new Error('读取文件失败：' + (err && err.message ? err.message : err)))
        }
      }
      input.oncancel = () => {
        restoreLock()
        reject(new Error('已取消选择'))
      }
      document.body.appendChild(input)
      // 必须在用户手势内同步 click 才能弹出原生选择器（importPlain 由按钮点击触发，处于手势中）
      input.click()
      // 延迟移除，避免部分机型在 change 触发前就被移除
      setTimeout(() => {
        try { if (input && input.parentNode) input.parentNode.removeChild(input) } catch (e) { /* noop */ }
      }, 3000)
    } catch (e) {
      try {
        if (typeof vault !== 'undefined' && vault && typeof vault.setSuppressBackgroundLock === 'function') {
          vault.setSuppressBackgroundLock(false)
        }
      } catch (err) { /* noop */ }
      reject(new Error('无法打开文件选择器：' + (e && e.message ? e.message : e)))
    }
  })
  // #endif

  // #ifndef APP-PLUS
  return Promise.reject(new Error('当前平台不支持系统文件选择'))
  // #endif
}
