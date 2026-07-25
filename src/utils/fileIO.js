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
 * v9.2：SAF + plus.io.resolveLocalFileSystemURL(contentUri) + entry.file + readAsDataURL
 * （5+ Runtime native 处理 content:// URI，绕开 Android 10+ Scoped Storage 限制）。
 * 失败回退到 SAF + NIO ByteBuffer。
 * @param {string} [mimeType='*'+'/*'] 文件类型过滤（如 'image/*'、'text/plain'）
 * @returns {Promise<{name:string, size:number, type:string, base64Content:string}>}
 */
export function pickFileViaSAF(mimeType = '*/*') {
  // #ifdef APP-PLUS
  return new Promise((resolve, reject) => {
    dbg('fileIO', 'pickFileViaSAF 开始 mimeType=', mimeType)
    // 关键（v9.2 终极方案）：完全绕开 5+ Runtime 桥层对 java.io 的所有损坏路径，
    // 同时绕开 Android 10+ Scoped Storage 对物理路径的限制。
    //
    // v1-v9.1 反复失败的根本原因（统一根因）：
    //   - 5+ Runtime 桥层在 JS 调 Java 方法时对 java.io / NIO 都有 bug
    //     （byte[] 写回陷阱、单字节 int 替换、Files.copy stub 化等）
    //   - Android 10+ (targetSdkVersion >= 29) Scoped Storage 限制应用读外部存储物理路径
    //     （/storage/.../Download/xxx.txt 这种路径 5+ Runtime 也不让读，报 code=15）
    //
    // v9.2 核心洞见：用 SAF (Intent.ACTION_OPEN_DOCUMENT) 拿 content:// URI（用户主动授权），
    // 然后用 5+ Runtime 自己的 plus.io.resolveLocalFileSystemURL(contentUri) 处理 content:// URI。
    // 5+ Runtime native 内部用 ContentResolver.openInputStream + JNI 调 java.io 读字节，
    // **完全不走 JS 桥层 + 完全绕开 Scoped Storage 限制**（content:// URI 是用户主动授权的）。
    // 最后 plus.io.FileReader.readAsDataURL(file, 'UTF-8') 同步返回 base64 String（纯 ASCII 永不损坏）。
    //
    // 回退路径：SAF + NIO ByteBuffer（ByteBuffer 是 Object 引用，5+ Runtime 桥层不代理内部 byte[]）。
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

          const uriStr = uri.toString ? uri.toString() : String(uri)
          dbg('fileIO', 'pickFileViaSAF SAF 返回 uri=', uriStr, 'name=', name, 'size=', size)

          let nioStarted = false

          // ===== 主路径：plus.io.resolveLocalFileSystemURL(contentUri) + entry.file + readAsDataURL =====
          // 5+ Runtime native 处理 content:// URI（5+ Runtime 2.9+ 支持）。
          // 内部用 ContentResolver.openInputStream + JNI 调 java.io.FileInputStream.read(byte[])，
          // **完全绕开 JS 桥层 + Scoped Storage 限制**（content:// URI 是用户主动授权的）。
          // 返回 base64 String 纯 ASCII 永不损坏。
          if (typeof plus.io.FileReader === 'function') {
            try {
              dbg('fileIO', 'pickFileViaSAF 尝试 plus.io.resolveLocalFileSystemURL(contentUri)')
              plus.io.resolveLocalFileSystemURL(uriStr, (entry) => {
                try {
                  entry.file((file) => {
                    try {
                      // 5+ Runtime 的 plus.io.FileReader.readAsDataURL 是同步 API，直接返回 String
                      let dataURL
                      let usedAsync = false
                      try {
                        const reader = new plus.io.FileReader()
                        dataURL = reader.readAsDataURL(file, 'UTF-8')
                        if (dataURL == null) {
                          // 异步 API
                          usedAsync = true
                          reader.onloadend = (evt) => {
                            try {
                              const r = evt && evt.target && evt.target.result
                              const s2 = String(r || '')
                              const c2 = s2.indexOf(',')
                              const b2 = c2 >= 0 ? s2.slice(c2 + 1) : s2
                              if (!b2) {
                                dbg('fileIO', 'pickFileViaSAF resolveLocalFileSystemURL 路径异步 readAsDataURL 返回空，回退 NIO ByteBuffer')
                                return nioByteBufferFallback()
                              }
                              dbg('fileIO', 'pickFileViaSAF 成功（contentUri 异步）base64Len=', b2.length, 'name=', file.name || name, 'size=', file.size || size)
                              finish(() => resolve({
                                name: file.name || name || 'unknown',
                                size: file.size || size,
                                type: mimeType || '*/*',
                                base64Content: b2,
                              }))
                            } catch (e) {
                              dbg('fileIO', 'pickFileViaSAF resolveLocalFileSystemURL 路径异步 onloadend 失败，回退 NIO ByteBuffer:', (e && e.message ? e.message : e))
                              nioByteBufferFallback()
                            }
                          }
                          reader.onerror = (errEvt) => {
                            dbg('fileIO', 'pickFileViaSAF resolveLocalFileSystemURL ���径异步 readAsDataURL 失败，回退 NIO ByteBuffer:', (errEvt && errEvt.target && errEvt.target.error ? JSON.stringify(errEvt.target.error) : 'unknown'))
                            nioByteBufferFallback()
                          }
                          reader.readAsDataURL(file, 'UTF-8')
                        }
                      } catch (syncErr) {
                        // 同步 API 抛错，回退 NIO ByteBuffer
                        dbg('fileIO', 'pickFileViaSAF resolveLocalFileSystemURL 路��同步 readAsDataURL 抛错，回退 NIO ByteBuffer:', (syncErr && syncErr.message ? syncErr.message : syncErr))
                        nioByteBufferFallback()
                        return
                      }
                      if (usedAsync) return
                      const s = String(dataURL || '')
                      const comma = s.indexOf(',')
                      const base64 = comma >= 0 ? s.slice(comma + 1) : s
                      if (!base64) {
                        dbg('fileIO', 'pickFileViaSAF resolveLocalFileSystemURL 路径同步 readAsDataURL 返回空，回退 NIO ByteBuffer')
                        return nioByteBufferFallback()
                      }
                      dbg('fileIO', 'pickFileViaSAF 成功（contentUri 同步）name=', file.name || name, 'size=', file.size || size, 'base64Len=', base64.length)
                      finish(() => resolve({
                        name: file.name || name || 'unknown',
                        size: file.size || size,
                        type: mimeType || '*/*',
                        base64Content: base64,
                      }))
                    } catch (e) {
                      dbg('fileIO', 'pickFileViaSAF entry.file callback 失败，回退 NIO ByteBuffer:', (e && e.message ? e.message : e))
                      nioByteBufferFallback()
                    }
                  }, (fileErr) => {
                    dbg('fileIO', 'pickFileViaSAF entry.file 失败，回退 NIO ByteBuffer:', (fileErr && fileErr.message ? fileErr.message : fileErr))
                    nioByteBufferFallback()
                  })
                } catch (e) {
                  dbg('fileIO', 'pickFileViaSAF resolveLocalFileSystemURL callback 失败，回退 NIO ByteBuffer:', (e && e.message ? e.message : e))
                  nioByteBufferFallback()
                }
              }, (resolveErr) => {
                dbg('fileIO', 'pickFileViaSAF plus.io.resolveLocalFileSystemURL(contentUri) 失败，回退 NIO ByteBuffer:', (resolveErr && resolveErr.message ? resolveErr.message : resolveErr))
                nioByteBufferFallback()
              })
              return
            } catch (e) {
              dbg('fileIO', 'pickFileViaSAF plus.io.resolveLocalFileSystemURL 调用抛错，回退 NIO ByteBuffer:', (e && e.message ? e.message : e))
              // fall through to NIO ByteBuffer
            }
          } else {
            dbg('fileIO', 'pickFileViaSAF plus.io.FileReader 不存在，直接走 transferFrom 路径')
          }

          // ===== 回退路径：FileChannel.transferFrom + readAsDataURL(cache) =====
          // 如果主路径的 error callback 还没触发 nioByteBufferFallback，这里触发
          nioByteBufferFallback()

          function nioByteBufferFallback() {
            // 防止双重调用（主路径错误回调 + 外层委托可能同时触发）
            if (nioStarted) {
              dbg('fileIO', 'pickFileViaSAF nioByteBufferFallback 跳过（已启动）')
              return
            }
            nioStarted = true
            dbg('fileIO', 'pickFileViaSAF >>> nioByteBufferFallback 入口 <<<')
            // 用 main.getCacheDir() 拿缓存目录（同步，/data/data/<pkg>/cache，内部存储，不需要权限）
            let cacheDir
            try {
              cacheDir = main.getCacheDir()
              if (!cacheDir) {
                // 回退到 getExternalCacheDir
                const ctx = main.getApplicationContext()
                cacheDir = ctx.getExternalCacheDir()
              }
              dbg('fileIO', 'pickFileViaSAF cacheDir=', cacheDir ? String(cacheDir) : 'null')
            } catch (e) {
              finish(() => reject(new Error('获取缓存目录失败：' + (e && e.message ? e.message : e))))
              return
            }
            if (!cacheDir) {
              finish(() => reject(new Error('获取缓存目录失败：cacheDir 为 null')))
              return
            }
            try { cacheDir.mkdirs() } catch (e) { /* 可能已存在 */ }
            copyAndRead({ docsDir: cacheDir })
          }

            function copyAndRead({ docsDir }) {
              dbg('fileIO', 'pickFileViaSAF >>> copyAndRead 入口 deep <<<')
              const File = plus.android.importClass('java.io.File')
              const safeName = (name || 'pm-import-' + Date.now() + '.txt').replace(/[\\/:*?"<>|]/g, '_')
              const javaFileName = 'pm-import-' + Date.now() + '-' + safeName
              const outFile = new File(docsDir, javaFileName)
              dbg('fileIO', 'pickFileViaSAF outFile=', String(outFile))
              const outPath = String(outFile)

              let input = null
              try {
                dbg('fileIO', 'pickFileViaSAF 打开 InputStream ...')
                input = resolver.openInputStream(uri)
                plus.android.importClass(input)
                dbg('fileIO', 'pickFileViaSAF InputStream 打开成功')
              } catch (e) {
                dbg('fileIO', 'pickFileViaSAF 打开 InputStream 失败:', (e && e.message ? e.message : e))
                finish(() => reject(new Error('打开源文件失败：' + (e && e.message ? e.message : e))))
                return
              }

              // ===== 第 1 步：FileChannel.transferFrom 把 content:// 拷到 _doc 临时文件 =====
              // // v7 失败根因：错用了 ReadableByteChannel.transferTo（接口根本没这方法）。
              // 正确方法：FileChannel.transferFrom(ReadableByteChannel src, long position, long count)
              // - outputChannel 是 FileChannel（FileOutputStream.getChannel() 返回 FileChannel）
              // - inputChannel 是 ReadableByteChannel（Channels.newChannel(input) 返回）
              // - 参数全 long 值类型，5+ Runtime 桥层不代理任何 byte[]
              // - NIO 内部用 sendfile/splice 系统调用，所有字节流在 Java native 层完成
              // **完全绕开 v1-v8 失败的 byte[] 写回陷阱 / int 替换 / Files.copy stub 等 bug**
              let total = 0
              let inputChannel = null
              let outputChannel = null
              let output = null
              try {
                dbg('fileIO', 'pickFileViaSAF >>> FileChannel.transferFrom 开始 size=', size, ' <<<')
                const FileOutputStream = plus.android.importClass('java.io.FileOutputStream')
                output = new FileOutputStream(outFile)
                const Channels = plus.android.importClass('java.nio.channels.Channels')
                inputChannel = Channels.newChannel(input)
                outputChannel = output.getChannel()  // FileChannel
                const Long = plus.android.importClass('java.lang.Long')
                dbg('fileIO', 'pickFileViaSAF transferFrom Channels 创建成功')
                // 分块 transferFrom，每块最多 64MB（避免一次传 Long.MAX_VALUE 桥层报错）
                const CHUNK_SIZE = 64 * 1024 * 1024
                let pos = 0
                let safety = 1024  // 最多循环 1024 次防死循环
                while (safety-- > 0) {
                  const posLong = Long.valueOf(pos)
                  const countLong = Long.valueOf(CHUNK_SIZE)
                  const transferred = outputChannel.transferFrom(inputChannel, posLong, countLong)
                  let tx
                  if (typeof transferred === 'number') tx = transferred
                  else if (transferred && typeof transferred.longValue === 'function') tx = transferred.longValue()
                  else tx = Number(transferred) || 0
                  if (tx <= 0) break
                  total += tx
                  pos += tx
                  if (size > 0 && total >= size) break
                }
                outputChannel.close()
                inputChannel.close()
                output.close()
                dbg('fileIO', 'pickFileViaSAF FileChannel.transferFrom 完成 total=', total, 'expectedSize=', size, 'outFile=', String(outFile))
              } catch (eB) {
                // FileChannel.transferFrom 不可用（5+ Runtime 桥层把 FileChannel 降级为 WritableByteChannel 接口，该接口没 transferFrom）
                dbg('fileIO', 'pickFileViaSAF FileChannel.transferFrom 失败，回退 ByteBuffer:', (eB && eB.message ? eB.message : eB))
                try { inputChannel ? inputChannel.close() : null } catch (err) {}
                try { outputChannel ? outputChannel.close() : null } catch (err) {}
                try { output ? output.close() : null } catch (err) {}
                try { input.close() } catch (err) {}
                try { outFile.delete() } catch (err) {}
                // 重新打开 InputStream，用 NIO ByteBuffer 拷贝
                try {
                  input = resolver.openInputStream(uri)
                  plus.android.importClass(input)
                  const FileOutputStream2 = plus.android.importClass('java.io.FileOutputStream')
                  const output2 = new FileOutputStream2(outFile)
                  const ByteBuffer = plus.android.importClass('java.nio.ByteBuffer')
                  const Channels2 = plus.android.importClass('java.nio.channels.Channels')
                  const inputChannel2 = Channels2.newChannel(input)
                  const outputChannel2 = Channels2.newChannel(output2)
                  const CHUNK = 64 * 1024
                  const buf = ByteBuffer.allocate(CHUNK)
                  let read
                  total = 0
                  while ((read = inputChannel2.read(buf)) !== -1) {
                    buf.flip()
                    const written = outputChannel2.write(buf)
                    if (typeof written === 'number') total += written
                    else if (written && typeof written.longValue === 'function') total += written.longValue()
                    buf.clear()
                    if (size > 0 && total >= size) break
                  }
                  inputChannel2.close()
                  outputChannel2.close()
                  output2.close()
                  dbg('fileIO', 'pickFileViaSAF ByteBuffer 回退复制完成 total=', total, 'expectedSize=', size)
                } catch (eBB) {
                  try { input.close() } catch (err) {}
                  try { outFile.delete() } catch (err) {}
                  finish(() => reject(new Error('ByteBuffer 回退复制也失败 (transferFrom: ' + (eB && eB.message ? eB.message : eB) + ') (ByteBuffer: ' + (eBB && eBB.message ? eBB.message : eBB) + ')')))
                  return
                }
              }

              try { input.close() } catch (e) { /* noop */ }

              if (size > 0 && total === 0) {
                try { outFile.delete() } catch (e) {}
                finish(() => reject(new Error('拷贝得到 0 字节，期望 size=' + size + '。SAF provider 不支持')))
                return
              }

              // ===== 第 2 步：plus.io.FileReader.readAsDataURL 读缓存区临时文件 =====
              // 用 file:// 绝对路径（缓存目录是 /data/data/<pkg>/cache，内部存储不被 Scoped Storage 限制）
              const fileURL = 'file://' + outPath
              dbg('fileIO', 'pickFileViaSAF >>> readAsDataURL fileURL=', fileURL, ' <<<')
              try {
                let dataURL
                let usedAsync = false
                try {
                  const reader = new plus.io.FileReader()
                  // 同步 API: readAsDataURL(path, encoding) 直接返回 String
                  dbg('fileIO', 'pickFileViaSAF 调用 readAsDataURL(同步) ...')
                  dataURL = reader.readAsDataURL(fileURL, 'UTF-8')
                  dbg('fileIO', 'pickFileViaSAF readAsDataURL 返回 dataURL=', dataURL ? (dataURL.length > 60 ? dataURL.substring(0,60)+'...' : dataURL) : 'null')
                  if (dataURL == null) {
                    // 异步 API
                    usedAsync = true
                    dbg('fileIO', 'pickFileViaSAF readAsDataURL 返回 null，尝试异步 onloadend')
                    reader.onloadend = (evt) => {
                      try {
                        const r = evt && evt.target && evt.target.result
                        const s2 = String(r || '')
                        const c2 = s2.indexOf(',')
                        const b2 = c2 >= 0 ? s2.slice(c2 + 1) : s2
                        if (!b2) {
                          dbg('fileIO', 'pickFileViaSAF 异步 readAsDataURL 返回空，回退 baos.toString')
                          try { outFile.delete() } catch (e) {}
                          readWithBaos()
                          return
                        }
                        dbg('fileIO', 'pickFileViaSAF 成功（异步）base64Len=', b2.length, 'name=', name, 'size=', size)
                        try { outFile.delete() } catch (e) {}
                        finish(() => resolve({
                          name: name || 'unknown',
                          size: size,
                          type: mimeType || '*/*',
                          base64Content: b2,
                        }))
                      } catch (e) {
                        dbg('fileIO', 'pickFileViaSAF 异步 onloadend 异常，回退 baos.toString:', (e && e.message ? e.message : e))
                        try { outFile.delete() } catch (err) {}
                        readWithBaos()
                      }
                    }
                    reader.onerror = (errEvt) => {
                      dbg('fileIO', 'pickFileViaSAF 异步 readAsDataURL 失败，回退 baos.toString:', (errEvt && errEvt.target && errEvt.target.error ? JSON.stringify(errEvt.target.error) : 'unknown'))
                      try { outFile.delete() } catch (e) {}
                      readWithBaos()
                    }
                    reader.readAsDataURL(fileURL, 'UTF-8')
                  }
                } catch (syncErr) {
                  // 同步抛错，回退 baos.toString
                  dbg('fileIO', 'pickFileViaSAF readAsDataURL 同步抛错，回退 baos.toString:', (syncErr && syncErr.message ? syncErr.message : syncErr))
                  readWithBaos()
                  return
                }
                if (usedAsync) return
                const s = String(dataURL || '')
                const comma = s.indexOf(',')
                const base64 = comma >= 0 ? s.slice(comma + 1) : s
                if (!base64) {
                  dbg('fileIO', 'pickFileViaSAF readAsDataURL 同步返回空，回退 baos.toString')
                  readWithBaos()
                  return
                }
                dbg('fileIO', 'pickFileViaSAF 成功（同步）base64Len=', base64.length, 'name=', name, 'size=', size)
                try { outFile.delete() } catch (e) {}
                finish(() => resolve({
                  name: name || 'unknown',
                  size: size,
                  type: mimeType || '*/*',
                  base64Content: base64,
                }))
              } catch (e) {
                dbg('fileIO', 'pickFileViaSAF readAsDataURL 处理异常，回退 baos.toString:', (e && e.message ? e.message : e))
                try { outFile.delete() } catch (err) {}
                readWithBaos()
              }

              // ===== 备份：baos.toString('UTF-8') 读字符串 + JS btoa 转 base64 =====
              function readWithBaos() {
                dbg('fileIO', 'pickFileViaSAF >>> readWithBaos 入口 <<<')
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
                  dbg('fileIO', 'pickFileViaSAF baos.toString 完成 text.length=', text.length, 'expectedSize=', size, 'ffdCount=', (text.match(/\uFFFD/g) || []).length)
                } catch (eC) {
                  try { outFile.delete() } catch (e) {}
                  finish(() => reject(new Error('baos.toString 读取失败：' + (eC && eC.message ? eC.message : eC))))
                  return
                }

                try { outFile.delete() } catch (e) { /* noop */ }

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

                dbg('fileIO', 'pickFileViaSAF 成功（baos.toString 回退）name=', name, 'size=', size, 'textLen=', text.length, 'base64Len=', base64.length)
                finish(() => resolve({
                  name: name || 'unknown',
                  size: size,
                  type: mimeType || '*/*',
                  base64Content: base64,
                }))
              }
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

