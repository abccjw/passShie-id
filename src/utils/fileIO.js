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
 *  - App（APP-PLUS）：导出用 Android SAF（无需存储权限）；导入通过 uni.chooseFile 调起
 *    系统文件选择器 + uni.getFileSystemManager().readFile({encoding:'base64'}) 读取字节。
 *    这条路径走 5+ Runtime 自己的 IO + base64 编码，不经过会损坏字节的 java.io.InputStream
 *    桥层（v1-v4 全部失败），也不接触沙箱化的 webview document（v5 失败）。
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
 * 通过 Android 文件选择对话框选择文件并返回 base64 内容。
 * v9 终极方案：完全绕开 5+ Runtime 桥层对 java.io / NIO 静态方法的损坏路径，
 * 用 5+ Runtime 自己的 plus.io.chooseFile + plus.io.FileReader.readAsDataURL
 * （5+ Runtime native API，**内部用 JNI 调 java.io，不经 JS 桥层**，bytes 完整）。
 * 不可用时回退到 Intent.ACTION_OPEN_DOCUMENT + NIO ByteBuffer。
 * @param {string} [mimeType='*'+'/*'] 文件类型过滤（如 'image/*'、'text/plain'）
 * @returns {Promise<{name:string, size:number, type:string, base64Content:string}>}
 */
export function pickFileViaSAF(mimeType = '*/*') {
  // #ifdef APP-PLUS
  return new Promise((resolve, reject) => {
    dbg('fileIO', 'pickFileViaSAF 开始 mimeType=', mimeType)
    // 关键（v9 终极方案）：完全绕开 5+ Runtime 桥层对 java.io / NIO 静态方法的损坏路径。
    // v1-v8 反复失败的根本原因（统一根因）：
    //   5+ Runtime 桥层在 JS 调 Java 方法时会做"代理"，对 InputStream/byte[]/JDK NIO 静态方法等
    //   都有 bug —— v1 byte[] 写回陷阱（全 0）、v2 单字节 int 高字节替换（27 个 U+FFFD）、
    //   v3 InputStreamReader 仍 27 个 U+FFFD、v4 内部 byte[] 仍全 0、v5 document undefined、
    //   v6 uni.chooseFile is not a function、v7 transferTo is not a function（接口错误）、
    //   v8 Files.copy 静态方法 5+ Runtime 桥层返回 stub 值 total=0。
    //   **本机 5+ Runtime 对"JS 调 java.io / NIO 静态方法"这条路径彻底不可用**。
    //
    // v9 核心洞见：5+ Runtime 自己有完整的 plus.io API（5+ Runtime native C++ 实现，内部用 JNI
    // 调 java.io，**不走 JS 桥层代理**）—— 这是 5+ Runtime 唯一可靠的 IO 路径。
    //   - plus.io.chooseFile：5+ Runtime 自己的文件选择器（等价于 Intent.ACTION_OPEN_DOCUMENT），
    //     选完自动把 content:// 拷到 5+ Runtime 内部 _doc 目录，返回相对 _doc 根的虚拟路径。
    //   - plus.io.FileReader.readAsDataURL(file, encoding)：5+ Runtime 自己的同步读取 API，
    //     内部用 JNI 调 java.io.FileInputStream 读字节 + base64 编码 + 同步返回 dataURL String。
    //     字节经 5+ Runtime native 内部 JNI CallXxxMethod 调用，**完全不走 5+ Runtime JS 桥层**
    //     （JS 桥层只在 JS→Java 方向代理，native→Java 走 JNI 不经过桥层）→ bytes 完整。
    //     返回的 base64 String 是纯 ASCII，过 JS 桥层永不损坏。
    //
    // 回退路径：plus.io.chooseFile 不存在时，用 Intent.ACTION_OPEN_DOCUMENT + NIO ByteBuffer。
    //   ByteBuffer 是 Object 引用，5+ Runtime 桥层不代理内部 byte[]。Channel.read(ByteBuffer)
    //   /write(ByteBuffer) 走 JDK 1.4+ NIO，5+ Runtime 桥层对 NIO 接口的实现比 java.nio.file.Files
    //   静态方法稳定得多。
    if (plus.os.name !== 'Android') {
      return reject(new Error('系统文件选择当前仅支持 Android'))
    }

    let finished = false
    const finish = (fn) => { if (finished) return; finished = true; try { fn() } catch (e) { /* noop */ } }

    const restoreLock = () => {
      try {
        if (typeof vault !== 'undefined' && vault && typeof vault.setSuppressBackgroundLock === 'function') {
          vault.setSuppressBackgroundLock(false)
        }
      } catch (e) { /* noop */ }
    }

    // ===== 主路径：plus.io.chooseFile + plus.io.FileReader.readAsDataURL =====
    // 5+ Runtime native API，字节经 native JNI 调 java.io，bytes 完整；base64 String 纯 ASCII 永不损坏。
    if (typeof plus.io.chooseFile === 'function' && typeof plus.io.FileReader === 'function') {
      try {
        dbg('fileIO', 'pickFileViaSAF 使用 plus.io.chooseFile (5+ Runtime native)')
        if (typeof vault !== 'undefined' && vault && typeof vault.setSuppressBackgroundLock === 'function') {
          vault.setSuppressBackgroundLock(true)
        }
        const opts = { title: '选择 TXT 文件', multiple: false }
        try { opts.filetype = ['.txt', '.json'] } catch (e) { /* noop */ }
        plus.io.chooseFile(opts, (event) => {
          restoreLock()
          try {
            // 兼容新旧 5+ Runtime：event.file（2.0+） 或 旧版 event 直接是 path 字符串
            let path = null
            if (typeof event === 'string') {
              path = event
            } else if (event && typeof event === 'object') {
              path = event.file || (event.files && event.files[0])
            }
            if (!path) {
              return finish(() => reject(new Error('plus.io.chooseFile 返回路径为空')))
            }
            dbg('fileIO', 'pickFileViaSAF plus.io.chooseFile 返回 path=', path)
            // 5+ Runtime 已经把 content:// 拷到 _doc 临时文件，path 是相对 _doc 根的虚拟路径
            plus.io.resolveLocalFileSystemURL(path, (entry) => {
              try {
                entry.file((file) => {
                  try {
                    // 5+ Runtime 的 plus.io.FileReader.readAsDataURL 是同步 API，直接返回 String
                    // 5+ Runtime native 内部用 JNI 调 java.io 读字节 + base64 编码 + 同步返回
                    let dataURL
                    let usedAsync = false
                    try {
                      const reader = new plus.io.FileReader()
                      // 5+ Runtime 2.0+ 是同步 API: readAsDataURL(file, encoding) 直接返回 String
                      // 早期版本是异步 API: onloadend / onerror
                      dataURL = reader.readAsDataURL(file, 'UTF-8')
                      if (dataURL == null) {
                        // 同步 API 返回 null，说明该版本是异步 API，尝试 onloadend
                        usedAsync = true
                        reader.onloadend = (evt) => {
                          try {
                            const r = evt && evt.target && evt.target.result
                            const s2 = String(r || '')
                            const c2 = s2.indexOf(',')
                            const b2 = c2 >= 0 ? s2.slice(c2 + 1) : s2
                            if (!b2) {
                              return finish(() => reject(new Error('异步 readAsDataURL 返回空')))
                            }
                            dbg('fileIO', 'pickFileViaSAF 成功（异步）base64Len=', b2.length, 'name=', file.name, 'size=', file.size)
                            finish(() => resolve({
                              name: file.name || 'unknown',
                              size: file.size,
                              type: mimeType || '*/*',
                              base64Content: b2,
                            }))
                          } catch (e) {
                            finish(() => reject(new Error('异步 onloadend 失败：' + (e && e.message ? e.message : e))))
                          }
                        }
                        reader.onerror = () => finish(() => reject(new Error('异步 readAsDataURL 失败')))
                        reader.readAsDataURL(file, 'UTF-8')
                      }
                    } catch (syncErr) {
                      // readAsDataURL 抛错，回退异步
                      usedAsync = true
                      try {
                        const reader = new plus.io.FileReader()
                        reader.onloadend = (evt) => {
                          try {
                            const r = evt && evt.target && evt.target.result
                            const s2 = String(r || '')
                            const c2 = s2.indexOf(',')
                            const b2 = c2 >= 0 ? s2.slice(c2 + 1) : s2
                            if (!b2) {
                              return finish(() => reject(new Error('异步 readAsDataURL 返回空')))
                            }
                            dbg('fileIO', 'pickFileViaSAF 成功（异步回退）base64Len=', b2.length, 'name=', file.name, 'size=', file.size)
                            finish(() => resolve({
                              name: file.name || 'unknown',
                              size: file.size,
                              type: mimeType || '*/*',
                              base64Content: b2,
                            }))
                          } catch (e) {
                            finish(() => reject(new Error('异步 onloadend 回退失败：' + (e && e.message ? e.message : e))))
                          }
                        }
                        reader.onerror = () => finish(() => reject(new Error('异步 readAsDataURL 回退失败')))
                        reader.readAsDataURL(file, 'UTF-8')
                      } catch (innerErr) {
                        finish(() => reject(new Error('plus.io.FileReader 全部失败 (sync: ' + (syncErr && syncErr.message ? syncErr.message : syncErr) + ', async: ' + (innerErr && innerErr.message ? innerErr.message : innerErr) + ')')))
                      }
                    }
                    if (usedAsync) return
                    // 同步 API 走这里
                    const s = String(dataURL || '')
                    const comma = s.indexOf(',')
                    const base64 = comma >= 0 ? s.slice(comma + 1) : s
                    if (!base64) {
                      return finish(() => reject(new Error('plus.io.FileReader.readAsDataURL 返回空')))
                    }
                    dbg('fileIO', 'pickFileViaSAF 成功（同步）name=', file.name, 'size=', file.size, 'base64Len=', base64.length)
                    finish(() => resolve({
                      name: file.name || 'unknown',
                      size: file.size,
                      type: mimeType || '*/*',
                      base64Content: base64,
                    }))
                  } catch (e) {
                    finish(() => reject(new Error('FileReader 处理失败：' + (e && e.message ? e.message : e))))
                  }
                }, (fileErr) => finish(() => reject(new Error('获取文件对象失败：' + (fileErr && fileErr.message ? fileErr.message : fileErr)))))
              } catch (e) {
                finish(() => reject(new Error('resolveLocalFileSystemURL callback 失败：' + (e && e.message ? e.message : e))))
              }
            }, (resolveErr) => finish(() => reject(new Error('解析路径失败：' + (resolveErr && resolveErr.message ? resolveErr.message : resolveErr)))))
          } catch (e) {
            finish(() => reject(new Error('chooseFile callback 失败：' + (e && e.message ? e.message : e))))
          }
        }, (chooseErr) => {
          restoreLock()
          const errMsg = (chooseErr && chooseErr.message) || (typeof chooseErr === 'string' ? chooseErr : JSON.stringify(chooseErr))
          if (errMsg && (errMsg.indexOf('cancel') >= 0 || errMsg.indexOf('取消') >= 0)) {
            return finish(() => reject(new Error('已取消选择')))
          }
          finish(() => reject(new Error('plus.io.chooseFile 失败：' + errMsg)))
        })
        return
      } catch (e) {
        restoreLock()
        dbg('fileIO', 'pickFileViaSAF plus.io.chooseFile 不可用，回退 Intent.ACTION_OPEN_DOCUMENT:', (e && e.message ? e.message : e))
        // 继续走下面的回退路径
      }
    } else {
      dbg('fileIO', 'pickFileViaSAF plus.io.chooseFile / plus.io.FileReader API 不存在，回退 Intent.ACTION_OPEN_DOCUMENT')
    }

    // ===== 回退路径：Intent.ACTION_OPEN_DOCUMENT + NIO ByteBuffer =====
    // v8 的 Files.copy 静态方法被 5+ Runtime 桥层 stub 化（返回 0），v9 直接用 ByteBuffer 方案。
    // ByteBuffer 是 Object 引用，5+ Runtime 桥层不代理内部 byte[]。Channel.read(ByteBuffer)/
    // write(ByteBuffer) 走 JDK 1.4+ NIO，5+ Runtime 桥层对 NIO 接口实现比 Files.copy 稳定。
    try {
      const main = plus.android.runtimeMainActivity()
      const Intent = plus.android.importClass('android.content.Intent')
      const intent = new Intent(Intent.ACTION_OPEN_DOCUMENT)
      intent.addCategory(Intent.CATEGORY_OPENABLE)
      intent.setType(mimeType)

      const REQUEST_CODE = 10087
      const prev = main.onActivityResult
      main.onActivityResult = (requestCode, resultCode, data) => {
        if (requestCode !== REQUEST_CODE) {
          if (typeof prev === 'function') prev(requestCode, resultCode, data)
          return
        }
        main.onActivityResult = prev || null
        restoreLock()
        if (resultCode !== -1 || !data) {
          return finish(() => reject(new Error('已取消选择')))
        }
        try {
          plus.android.importClass(data)
          const uri = data.getData()
          const resolver = main.getContentResolver()
          plus.android.importClass(resolver)

          let name = null
          let size = 0
          try {
            const OpenableColumns = plus.android.importClass('android.provider.OpenableColumns')
            const cursor = resolver.query(uri, null, null, null, null)
            if (cursor) {
              plus.android.importClass(cursor)
              if (cursor.moveToFirst()) {
                const nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                if (nameIdx >= 0) name = cursor.getString(nameIdx)
                const sizeIdx = cursor.getColumnIndex(OpenableColumns.SIZE)
                if (sizeIdx >= 0) size = cursor.getLong(sizeIdx)
              }
              cursor.close()
            }
          } catch (metaErr) { /* noop */ }

          // 用 plus.io.requestFileSystem 拿 _doc 实际物理路径，Java 写文件写到那个目录
          plus.io.requestFileSystem(
            plus.io.PRIVATE_DOC,
            (fs) => {
              try {
                const docsUrl = (fs && fs.root && typeof fs.root.toLocalURL === 'function') ? fs.root.toLocalURL() : ''
                const docsPath = docsUrl ? docsUrl.replace(/^file:\/\//, '').replace(/\/+$/, '') : ''
                if (!docsPath) {
                  const context2 = main.getApplicationContext()
                  const externalFilesDir2 = context2.getExternalFilesDir(null)
                  const File = plus.android.importClass('java.io.File')
                  const fallbackDir = new File(externalFilesDir2, 'Documents')
                  if (!fallbackDir.exists()) fallbackDir.mkdirs()
                  copyAndRead({ docsDir: fallbackDir })
                } else {
                  const File = plus.android.importClass('java.io.File')
                  const docsDir = new File(docsPath)
                  if (!docsDir.exists()) docsDir.mkdirs()
                  copyAndRead({ docsDir: docsDir })
                }
              } catch (e) {
                finish(() => reject(new Error('获取 _doc 路径失败：' + (e && e.message ? e.message : e))))
              }
            },
            (fsErr) => {
              try {
                const context2 = main.getApplicationContext()
                const externalFilesDir2 = context2.getExternalFilesDir(null)
                const File = plus.android.importClass('java.io.File')
                const fallbackDir = new File(externalFilesDir2, 'Documents')
                if (!fallbackDir.exists()) fallbackDir.mkdirs()
                copyAndRead({ docsDir: fallbackDir })
              } catch (e) {
                finish(() => reject(new Error('无法访问文件系统：' + ((fsErr && fsErr.message) || (e && e.message ? e.message : e)))))
              }
            }
          )

          function copyAndRead({ docsDir }) {
            const File = plus.android.importClass('java.io.File')
            const safeName = (name || 'pm-import-' + Date.now() + '.txt').replace(/[\\/:*?"<>|]/g, '_')
            const outFile = new File(docsDir, 'pm-import-' + Date.now() + '-' + safeName)

            let input = null
            try {
              input = resolver.openInputStream(uri)
              plus.android.importClass(input)
            } catch (e) {
              finish(() => reject(new Error('打开源文件失败：' + (e && e.message ? e.message : e))))
              return
            }

            // ===== 第 1 步：ByteBuffer 把 content:// 拷到本地临时文件 =====
            // ByteBuffer 是 Object 引用，5+ Runtime 桥层不代理内部 byte[]。Channel.read(ByteBuffer)
            // /write(ByteBuffer) 走 JDK 1.4+ NIO，5+ Runtime 桥层对 NIO 接口实现比 Files.copy 稳定。
            let total = 0
            try {
              const FileOutputStream = plus.android.importClass('java.io.FileOutputStream')
              const output = new FileOutputStream(outFile)
              const ByteBuffer = plus.android.importClass('java.nio.ByteBuffer')
              const Channels = plus.android.importClass('java.nio.channels.Channels')
              const inputChannel = Channels.newChannel(input)
              const outputChannel = output.getChannel()
              const CHUNK = 64 * 1024
              const buf = ByteBuffer.allocate(CHUNK)
              let read
              while ((read = inputChannel.read(buf)) !== -1) {
                buf.flip()
                const written = outputChannel.write(buf)
                if (typeof written === 'number') total += written
                else if (written && typeof written.longValue === 'function') total += written.longValue()
                buf.clear()
                if (size > 0 && total >= size) break
              }
              inputChannel.close()
              outputChannel.close()
              output.close()
              dbg('fileIO', 'pickFileViaSAF ByteBuffer.copy 完成 total=', total, 'expectedSize=', size)
            } catch (eB) {
              try { input.close() } catch (err) {}
              try { outFile.delete() } catch (err) {}
              finish(() => reject(new Error('ByteBuffer 复制失败：' + (eB && eB.message ? eB.message : eB))))
              return
            }

            try { input.close() } catch (e) { /* noop */ }

            if (size > 0 && total === 0) {
              try { outFile.delete() } catch (e) {}
              finish(() => reject(new Error('拷贝得到 0 字节，期望 size=' + size + '。SAF provider 不支持')))
              return
            }

            // ===== 第 2 步：ByteBuffer + baos.toString('UTF-8') 读字符串 =====
            let text = ''
            try {
              const FileInputStream = plus.android.importClass('java.io.FileInputStream')
              const ByteArrayOutputStream = plus.android.importClass('java.io.ByteArrayOutputStream')
              const ByteBuffer = plus.android.importClass('java.nio.ByteBuffer')
              const Channels = plus.android.importClass('java.nio.channels.Channels')
              const fis = new FileInputStream(outFile)
              const baos = new ByteArrayOutputStream()
              const readCh = Channels.newChannel(fis)
              const writeCh = Channels.newChannel(baos)
              const CHUNK = 64 * 1024
              const buf = ByteBuffer.allocate(CHUNK)
              let read
              while ((read = readCh.read(buf)) !== -1) {
                buf.flip()
                writeCh.write(buf)
                buf.clear()
              }
              readCh.close()
              writeCh.close()
              fis.close()
              text = baos.toString('UTF-8')
              dbg('fileIO', 'pickFileViaSAF 读临时文件完成 text.length=', text.length, 'expectedSize=', size, 'ffdCount=', (text.match(/\uFFFD/g) || []).length)
            } catch (eC) {
              try { outFile.delete() } catch (e) {}
              finish(() => reject(new Error('读取临时文件失败：' + (eC && eC.message ? eC.message : eC))))
              return
            }

            try { outFile.delete() } catch (e) { /* noop */ }

            // ===== 第 3 步：JS 端把 UTF-8 字符串转 base64 =====
            let base64
            try {
              const bytes = new TextEncoder().encode(text)
              let binary = ''
              for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i])
              base64 = btoa(binary)
            } catch (eD) {
              finish(() => reject(new Error('编码 base64 失败：' + (eD && eD.message ? eD.message : eD))))
              return
            }

            dbg('fileIO', 'pickFileViaSAF 成功（回退路径）name=', name, 'size=', size, 'textLen=', text.length, 'base64Len=', base64.length)
            finish(() => resolve({
              name: name || 'unknown',
              size: size,
              type: mimeType || '*/*',
              base64Content: base64,
            }))
          }
        } catch (e) {
          finish(() => reject(new Error('读取文件失败：' + (e && e.message ? e.message : e))))
        }
      }
      if (typeof vault !== 'undefined' && vault && typeof vault.setSuppressBackgroundLock === 'function') {
        vault.setSuppressBackgroundLock(true)
      }
      main.startActivityForResult(intent, REQUEST_CODE)
    } catch (e) {
      try {
        if (typeof vault !== 'undefined' && vault && typeof vault.setSuppressBackgroundLock === 'function') {
          vault.setSuppressBackgroundLock(false)
        }
      } catch (err) { /* noop */ }
      finish(() => reject(new Error('无法打开文件选择器：' + (e && e.message ? e.message : e))))
    }
  })
  // #endif

  // #ifndef APP-PLUS
  return Promise.reject(new Error('当前平台不支持系统文件选择'))
  // #endif
}
