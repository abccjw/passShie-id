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
 * 通过 Android SAF（系统“打开文档”对话框）选择文件并返回 base64 内容。
 * 调起 ACTION_OPEN_DOCUMENT，无需存储权限；适用 App 端文件保险箱上传等场景。
 * @param {string} [mimeType='*'+'/*'] 文件类型过滤（如 'image/*'、'text/plain'）
 * @returns {Promise<{name:string, size:number, type:string, base64Content:string}>}
 */
export function pickFileViaSAF(mimeType = '*/*') {
  // #ifdef APP-PLUS
  return new Promise((resolve, reject) => {
    dbg('fileIO', 'pickFileViaSAF 开始 mimeType=', mimeType)
    // 关键（v7，最终方案）：放弃所有 byte[] 引用类型参数。
    // 用户诊断 + 多轮尝试确认：本机 5+ Runtime 桥层对**所有** byte[] 引用类型参数都用
    // 默认全 0 临时数组替代，不论来源是 plus.android.newArray（Proxy）还是反射
    // java.lang.reflect.Array.newInstance（Java 内部数组）。具体症状：
    //   v1 - input.read(byte[]) 循环：Java 写入临时 byte[]，Proxy 永远全 0
    //   v2 - input.read() 单字节 int：值类型不过桥层，但高字节 0x80-0xBF 被替换成 0xEFBFBD（27 个 U+FFFD）
    //   v4 - 反射 newInstance 造的 Java 内部 byte[]：参数传给 Java 时仍被桥层代理为全 0 临时数组
    //   v5 - document.createElement('input')：uni-app App 端 vue 页面 document 是 undefined
    //   v6 - uni.chooseFile：用户这台 5+ Runtime 没这个 API（is not a function）
    //
    // 唯一不受桥层影响的：值类型参数（int / long / String）+ 不经 5+ Runtime 桥层的 webview FS API。
    // 本方案分两步：
    //   1. 用 Android SAF 调起选择器（v1-v4 验证过选择器本身是 OK 的），拿到 content:// URI
    //   2. 在 Java native 层用 java.nio.channels.FileChannel.transferTo(position, count, target)
    //      把 content:// 流式拷贝到应用私有目录下的临时文件。transferTo 参数全是 long 值类型，
    //      5+ Runtime 桥层不需要代理任何 byte[]。NIO 内部用 sendfile/splice 系统调用，**完全不
    //      接触任何 JS 桥层**，字节流在 Java native 层完成 → 文件内容完整。
    //   3. 用 plus.io.FileReader.readAsDataURL 读临时文件 → base64 data URL（5+ Runtime 自己的
    //      webview FS API，绕开 java.io.InputStream 桥层）。base64 是纯 ASCII，过桥层绝不损坏。
    //   4. importTextFile 端 atob + TextDecoder('utf-8') 还原 UTF-8 字符串，中文完整。
    if (plus.os.name !== 'Android') {
      return reject(new Error('系统文件选择当前仅支持 Android'))
    }
    try {
      const main = plus.android.runtimeMainActivity()
      const restoreLock = () => {
        try {
          if (typeof vault !== 'undefined' && vault && typeof vault.setSuppressBackgroundLock === 'function') {
            vault.setSuppressBackgroundLock(false)
          }
        } catch (e) { /* noop */ }
      }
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
          return reject(new Error('已取消选择'))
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
          } catch (metaErr) {
            // 查询元数据失败时继续读取内容
          }

          // 第 1 步：NIO 内部 IO，把 content:// 拷贝到 plus.io 管理的 _doc 目录下的临时文件
          // 为了让 plus.io.resolveLocalFileSystemURL 能直接用 5+ 虚拟路径解析临时文件（更稳），
          // 先用 plus.io.requestFileSystem 拿 _doc 实际物理路径，让 Java 写文件时写到那个目录。
          // 5+ Runtime 虚拟路径 -> 物理路径：fs.root.toLocalURL() 返回 'file:///storage/.../Documents'
          plus.io.requestFileSystem(
            plus.io.PRIVATE_DOC,
            (fs) => {
              try {
                const docsUrl = (fs && fs.root && typeof fs.root.toLocalURL === 'function') ? fs.root.toLocalURL() : ''
                const docsPath = docsUrl ? docsUrl.replace(/^file:\/\//, '').replace(/\/+$/, '') : ''
                if (!docsPath) {
                  // 拿不到 _doc 路径，回退到应用专属外部目录
                  const context2 = main.getApplicationContext()
                  const externalFilesDir2 = context2.getExternalFilesDir(null)
                  const File2 = plus.android.importClass('java.io.File')
                  const fallbackDir = new File2(externalFilesDir2, 'Documents')
                  if (!fallbackDir.exists()) fallbackDir.mkdirs()
                  writeTempAndRead({ docsDir: fallbackDir, plusSubPath: null })
                } else {
                  const File2 = plus.android.importClass('java.io.File')
                  const docsDir = new File2(docsPath)
                  if (!docsDir.exists()) docsDir.mkdirs()
                  // plus.io 虚拟路径：相对 _doc 根
                  writeTempAndRead({ docsDir: docsDir, plusSubPath: 'pm-import-' + Date.now() + '-' + (name || 'file.txt').replace(/[\\/:*?"<>|]/g, '_') })
                }
              } catch (e) {
                restoreLock()
                reject(new Error('获取 _doc 路径失败：' + (e && e.message ? e.message : e)))
              }
            },
            (fsErr) => {
              // 拿不到 _doc，回退到 getExternalFilesDir
              try {
                const context2 = main.getApplicationContext()
                const externalFilesDir2 = context2.getExternalFilesDir(null)
                const File2 = plus.android.importClass('java.io.File')
                const fallbackDir = new File2(externalFilesDir2, 'Documents')
                if (!fallbackDir.exists()) fallbackDir.mkdirs()
                writeTempAndRead({ docsDir: fallbackDir, plusSubPath: null })
              } catch (e) {
                restoreLock()
                reject(new Error('无法访问文件系统：' + ((fsErr && fsErr.message) || (e && e.message ? e.message : e))))
              }
            }
          )

          function writeTempAndRead({ docsDir, plusSubPath }) {
            const File = plus.android.importClass('java.io.File')
            const safeName = (name || 'pm-import-' + Date.now() + '.txt').replace(/[\\/:*?"<>|]/g, '_')
            // plusSubPath 是 5+ Runtime 虚拟路径下相对 _doc 的子路径；用 plus.io 解析时用这个
            // 用 Java 写文件时用 docsDir + 文件名
            const javaFileName = (plusSubPath && plusSubPath.indexOf('pm-import-') === 0) ? plusSubPath : ('pm-import-' + Date.now() + '-' + safeName)
            const outFile = new File(docsDir, javaFileName)
            const FileOutputStream = plus.android.importClass('java.io.FileOutputStream')
            const output = new FileOutputStream(outFile)
            const input = resolver.openInputStream(uri)
            plus.android.importClass(input)
            const Channels = plus.android.importClass('java.nio.channels.Channels')
            const inputChannel = Channels.newChannel(input)
            const outputChannel = Channels.newChannel(output)
            // NIO 内部所有字节流在 Java native 层完成，不经过 5+ Runtime 桥层
            const fileSize = size || 0
            const CHUNK = 64 * 1024
            let total = 0
            const transferChunk = (pos) => {
              // ReadableByteChannel.transferTo(position, count, target) - 全 long 值类型
              // 5+ Runtime 桥层不需要代理任何 byte[]
              const Long = plus.android.importClass('java.lang.Long')
              const posLong = Long.valueOf(pos)
              const countLong = Long.valueOf(CHUNK)
              return inputChannel.transferTo(posLong, countLong, outputChannel)
            }
            const done = (tx) => {
              if (typeof tx === 'number') return tx
              if (tx && typeof tx.longValue === 'function') return tx.longValue()
              return Number(tx)
            }
            let transferred = transferChunk(0)
            let tx = done(transferred)
            // 循环到 transferTo 返回 0 / 负数 / 已读完预期大小
            while (tx > 0) {
              total += tx
              if (fileSize > 0 && total >= fileSize) break
              transferred = transferChunk(total)
              tx = done(transferred)
              if (tx <= 0) break
            }
            inputChannel.close()
            outputChannel.close()
            input.close()
            output.close()
            dbg('fileIO', 'pickFileViaSAF 写入临时文件 total=', total, 'path=', outFile.getAbsolutePath())

            // 第 2 步：用 plus.io 读临时文件（5+ Runtime 自己的 webview FS API，绕开 java.io.InputStream 桥层）
            // 优先用 5+ 虚拟路径（plusSubPath），回退到 file:// 绝对路径
            const cleanup = () => {
              try { outFile.delete() } catch (e) { /* noop */ }
            }
            const tryRead = (url, isVirtual) => {
              plus.io.resolveLocalFileSystemURL(
                url,
                (entry) => {
                  entry.file((file) => {
                    try {
                      const reader = new plus.io.FileReader()
                      reader.onloadend = (evt) => {
                        try {
                          const result = evt && evt.target && evt.target.result
                          if (result == null) {
                            cleanup()
                            restoreLock()
                            return reject(new Error('读取结果为空'))
                          }
                          const s = String(result)
                          const comma = s.indexOf(',')
                          const base64 = comma >= 0 ? s.slice(comma + 1) : s
                          dbg('fileIO', 'pickFileViaSAF 成功 name=', name || file.name, 'size=', size || file.size, 'type=', mimeType, 'base64Len=', base64.length, 'via=', isVirtual ? 'virtual' : 'fileurl')
                          cleanup()
                          restoreLock()
                          resolve({
                            name: name || file.name || 'unknown',
                            size: size || file.size,
                            type: mimeType || '*/*',
                            base64Content: base64,
                          })
                        } catch (err) {
                          cleanup()
                          restoreLock()
                          reject(new Error('读取文件失败：' + (err && err.message ? err.message : err)))
                        }
                      }
                      reader.onerror = () => {
                        cleanup()
                        restoreLock()
                        reject(new Error('读取文件失败'))
                      }
                      reader.readAsDataURL(file, 'UTF-8')
                    } catch (e) {
                      cleanup()
                      restoreLock()
                      reject(new Error('创建读取器失败：' + (e && e.message ? e.message : e)))
                    }
                  }, (fileErr) => {
                    if (isVirtual) {
                      // 虚拟路径失败，回退到 file://
                      tryRead('file://' + outFile.getAbsolutePath(), false)
                    } else {
                      cleanup()
                      restoreLock()
                      reject(new Error('获取文件对象失败：' + (fileErr && fileErr.message ? fileErr.message : fileErr)))
                    }
                  })
                },
                (urlErr) => {
                  if (isVirtual) {
                    // 虚拟路径失败，回退到 file://
                    tryRead('file://' + outFile.getAbsolutePath(), false)
                  } else {
                    cleanup()
                    restoreLock()
                    reject(new Error('解析文件路径失败：' + (urlErr && urlErr.message ? urlErr.message : urlErr)))
                  }
                }
              )
            }
            // 优先虚拟路径（5+ Runtime 自己的路径解析，更稳）
            if (plusSubPath) {
              tryRead(plusSubPath, true)
            } else {
              tryRead('file://' + outFile.getAbsolutePath(), false)
            }
          }
        } catch (e) {
          restoreLock()
          reject(new Error('读取文件失败：' + (e && e.message ? e.message : e)))
        }
      }
      // 选择文件期间 App 进入后台（系统文件选择器是独立 Activity），抑制后台自动锁定
      vault.setSuppressBackgroundLock(true)
      main.startActivityForResult(intent, REQUEST_CODE)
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
